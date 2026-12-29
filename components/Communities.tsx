"use client";
import { trackEvent } from "@/lib/analytics";
// ROCK CHAT Community (v2.9.41): a community holds existing groups plus an
// announcement board. Real Firestore data only — `communities/{id}` and
// `communities/{id}/announcements/{id}`, enforced by firestore.rules:
// signed-in users can discover a community (name/members) and join/leave
// themselves; announcements are member-only to read and community
// admin/owner (or the global Admin, who can do everything) to post.
// Gmail addresses are never shown: profiles arrive without email and any
// legacy email-as-name is displayed as "ROCK CHAT user".
import { useEffect, useMemo, useState } from "react";
import type { User } from "firebase/auth";
import {
  addDoc, arrayRemove, arrayUnion, collection, deleteDoc, deleteField, doc,
  getDoc, getDocs, limit, onSnapshot, orderBy, query, serverTimestamp, Timestamp, updateDoc,
} from "firebase/firestore";
import { db } from "../lib/firebase";
import { rockConfirm } from "./RockDialog";
import {
  ArrowLeft, BadgeCheck, Crown, LogIn, LogOut, Megaphone, Pencil, Plus,
  Search, Send, ShieldCheck, Trash2, UserPlus, Users, X,
} from "lucide-react";

export type CommunityProfile = { uid: string; displayName?: string; username?: string; photoURL?: string; verified?: boolean };
export type CommunityGroup = {
  id: string; title: string; type: string; members: string[];
  admins?: string[]; createdBy?: string; description?: string; photoURL?: string;
};
type GroupRef = { id: string; title: string; photoURL?: string };
type Community = {
  id: string; name: string; description?: string; photoURL?: string;
  createdBy: string; members: string[]; admins: string[];
  groupIds?: string[]; groupRefs?: GroupRef[];
  createdAt?: Timestamp | null; updatedAt?: Timestamp | null;
};
type Announcement = {
  id: string; text: string; senderId: string; senderName?: string;
  senderPhoto?: string; createdAt?: Timestamp | null;
};

const safeName = (name?: string) => {
  const n = (name || "").trim();
  // Never show a Gmail/email address as a name.
  if (!n || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(n)) return "ROCK CHAT user";
  return n;
};
const photoOk = (url: string) => url === "" || /^https:\/\/[^\s]{4,500}$/.test(url);
const fmtAt = (ts?: Timestamp | null) => {
  if (!ts?.toDate) return "";
  try { return ts.toDate().toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); }
  catch { return ""; }
};

// Uploaded profile/group photos are stored as "firestore-upload:<id>"
// (free Firestore-chunk uploads), not a real URL — a raw <img src> of
// that value is a broken image. Resolve chunks to a blob URL, exactly
// like the main app Avatar does; fall back to initials on any error.
const communityUploadCache = new Map<string, Promise<string>>();
function resolveCommunityPhoto(photo: string): Promise<string> {
  if (!photo.startsWith("firestore-upload:")) return Promise.resolve(photo);
  const id = photo.slice("firestore-upload:".length);
  const cached = communityUploadCache.get(id);
  if (cached) return cached;
  const task = (async () => {
    if (!db) throw new Error("Firebase not configured");
    const metaSnap = await getDoc(doc(db, "uploads", id));
    if (!metaSnap.exists()) throw new Error("Upload not found");
    const meta = metaSnap.data() as { type?: string; chunkCount?: number };
    const chunkSnap = await getDocs(query(collection(db, "uploads", id, "chunks"), orderBy("index", "asc")));
    const chunks = chunkSnap.docs.map(d => d.data() as { index: number; data: string }).sort((a, b) => a.index - b.index);
    if (!chunks.length || chunks.length !== meta.chunkCount) throw new Error("Upload is incomplete");
    const parts: Uint8Array[] = [];
    for (const chunk of chunks) { const bin = atob(chunk.data); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); parts.push(bytes); }
    return URL.createObjectURL(new Blob(parts as BlobPart[], { type: meta.type || "image/jpeg" }));
  })();
  communityUploadCache.set(id, task);
  task.catch(() => communityUploadCache.delete(id));
  return task;
}
function CommunityAvatar({ name, photo, size = 44 }: { name: string; photo?: string; size?: number }) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true; setFailed(false); setSrc("");
    if (photo) resolveCommunityPhoto(photo).then(u => { if (live) setSrc(u); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [photo]);
  return (
    <span aria-hidden="true" style={{
      width: size, height: size, flex: "none", display: "grid", placeItems: "center",
      borderRadius: "50%", overflow: "hidden", background: "var(--accent, #00a884)",
      color: "#fff", fontWeight: 800, fontSize: Math.round(size * 0.36),
    }}>
      {src && !failed ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        : (name || "C").slice(0, 2).toUpperCase()}
    </span>
  );
}

export default function Communities({
  user, myName, myPhoto = "", isAdmin, lang = "en", profiles, groups,
  onOpenGroup, onNotice, onError,
}: {
  user: User; myName: string; myPhoto?: string; isAdmin: boolean; lang?: string;
  profiles: CommunityProfile[]; groups: CommunityGroup[];
  onOpenGroup: (g: CommunityGroup) => void;
  onNotice: (s: string) => void; onError: (s: string) => void;
}) {
  void lang;
  // Bilingual "Malayalam · English" labels, same pattern as the rest of the
  // app; lib/ui-language.ts keeps only the chosen language on screen.
  const L = (ml: string, en: string) => `${ml} · ${en}`;
  const [list, setList] = useState<Community[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadErr, setLoadErr] = useState("");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState("");
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [busy, setBusy] = useState("");
  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [cName, setCName] = useState(""); const [cDesc, setCDesc] = useState(""); const [cPhoto, setCPhoto] = useState("");
  // Edit form (for the open community)
  const [editing, setEditing] = useState(false);
  const [eName, setEName] = useState(""); const [eDesc, setEDesc] = useState(""); const [ePhoto, setEPhoto] = useState("");
  const [annText, setAnnText] = useState("");
  const [addMemberSel, setAddMemberSel] = useState("");
  const [addGroupSel, setAddGroupSel] = useState("");

  useEffect(() => {
    if (!db) return;
    return onSnapshot(
      query(collection(db, "communities"), orderBy("createdAt", "desc"), limit(50)),
      s => {
        setList(s.docs.map(d => {
          const x = d.data() as Partial<Community>;
          return {
            id: d.id, name: x.name || "Community", description: x.description || "",
            photoURL: x.photoURL || "", createdBy: x.createdBy || "",
            members: Array.isArray(x.members) ? x.members : [],
            admins: Array.isArray(x.admins) ? x.admins : [],
            groupIds: Array.isArray(x.groupIds) ? x.groupIds : [],
            groupRefs: Array.isArray(x.groupRefs) ? x.groupRefs : [],
            createdAt: x.createdAt || null, updatedAt: x.updatedAt || null,
          } as Community;
        }));
        setLoaded(true); setLoadErr("");
      },
      () => { setLoaded(true); setLoadErr(L("കമ്മ്യൂണിറ്റികൾ load ആയില്ല, വീണ്ടും ശ്രമിക്കൂ", "Could not load communities, please retry")); },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = list.find(c => c.id === openId) || null;
  const iAmMember = !!open && open.members.includes(user.uid);
  const iAmOwner = !!open && open.createdBy === user.uid;
  const iAmCommAdmin = !!open && (iAmOwner || open.admins.includes(user.uid));
  const canManage = !!open && (iAmCommAdmin || isAdmin); // global Admin can do everything

  useEffect(() => {
    setAnnouncements([]); setEditing(false); setAnnText(""); setAddMemberSel(""); setAddGroupSel("");
    if (!db || !openId || !(iAmMember || isAdmin)) return;
    return onSnapshot(
      query(collection(db, "communities", openId, "announcements"), orderBy("createdAt", "desc"), limit(50)),
      s => setAnnouncements(s.docs.map(d => ({ id: d.id, ...(d.data() as object) } as Announcement))),
      () => {},
    );
  }, [openId, iAmMember, isAdmin]);

  const profileOf = (uid: string) => profiles.find(p => p.uid === uid);
  const nameOf = (uid: string) => uid === user.uid ? safeName(myName) : safeName(profileOf(uid)?.displayName);

  const myGroups = useMemo(() => {
    const seen = new Set<string>(); const out: CommunityGroup[] = [];
    for (const g of groups) {
      if (g.type !== "group" || seen.has(g.id)) continue;
      seen.add(g.id); out.push(g);
    }
    return out;
  }, [groups]);
  // Groups I may add: ones I own/admin (global Admin: any listed group).
  const addableGroups = open
    ? myGroups.filter(g => !(open.groupIds || []).includes(g.id)
        && (isAdmin || g.createdBy === user.uid || (g.admins || []).includes(user.uid)))
    : [];
  const addablePeople = open
    ? profiles.filter(p => p.uid !== user.uid && !open.members.includes(p.uid))
        .sort((a, b) => safeName(a.displayName).localeCompare(safeName(b.displayName)))
    : [];

  async function run(key: string, fn: () => Promise<void>, okMsg?: string) {
    if (!db || busy) return;
    setBusy(key);
    try { await fn(); if (okMsg) onNotice(okMsg); }
    catch { onError(L("ചെയ്യാൻ പറ്റിയില്ല, വീണ്ടും ശ്രമിക്കൂ", "Could not do that, please retry")); }
    finally { setBusy(""); }
  }

  const createCommunity = () => run("create", async () => {
    const name = cName.trim().slice(0, 80);
    const photoURL = cPhoto.trim();
    if (!name) { onError(L("കമ്മ്യൂണിറ്റിക്ക് പേര് വേണം", "Community name is needed")); return; }
    if (!photoOk(photoURL)) { onError(L("Photo URL https:// ആയിരിക്കണം", "Photo URL must start with https://")); return; }
    const r = await addDoc(collection(db!, "communities"), {
      name, description: cDesc.trim().slice(0, 300), photoURL,
      createdBy: user.uid, members: [user.uid], admins: [user.uid],
      groupIds: [], groupRefs: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    trackEvent("community_created"); setCName(""); setCDesc(""); setCPhoto(""); setShowCreate(false); setOpenId(r.id);
  }, L("കമ്മ്യൂണിറ്റി ഉണ്ടാക്കി", "Community created"));

  const joinLeave = async (c: Community, join: boolean) => {
    if (!join && !(await rockConfirm(L("ഈ കമ്മ്യൂണിറ്റിയിൽ നിന്ന് പോകണോ?", "Leave this community?"), { danger: true }))) return;
    void run(`join-${c.id}`, async () => {
      await updateDoc(doc(db!, "communities", c.id), join
        ? { members: arrayUnion(user.uid), updatedAt: serverTimestamp() }
        : { members: arrayRemove(user.uid), admins: arrayRemove(user.uid), updatedAt: serverTimestamp() });
      if (!join && openId === c.id) setOpenId("");
    }, join ? L("കമ്മ്യൂണിറ്റിയിൽ ചേർന്നു", "Joined the community") : L("കമ്മ്യൂണിറ്റിയിൽ നിന്ന് പോയി", "Left the community"));
  };

  const saveEdit = () => {
    if (!open) return;
    const name = eName.trim().slice(0, 80); const photoURL = ePhoto.trim();
    if (!name) { onError(L("പേര് വേണം", "Name is needed")); return; }
    if (!photoOk(photoURL)) { onError(L("Photo URL https:// ആയിരിക്കണം", "Photo URL must start with https://")); return; }
    void run("edit", async () => {
      await updateDoc(doc(db!, "communities", open.id), {
        name, description: eDesc.trim().slice(0, 300), photoURL, updatedAt: serverTimestamp(),
      });
      setEditing(false);
    }, L("കമ്മ്യൂണിറ്റി സേവ് ചെയ്തു", "Community saved"));
  };

  const deleteCommunity = async () => {
    if (!open) return;
    if (!(await rockConfirm(L(`"${open.name}" കമ്മ്യൂണിറ്റി delete ചെയ്യണോ? ഗ്രൂപ്പുകൾ delete ആകില്ല.`, `Delete community "${open.name}"? Its groups are not deleted.`), { danger: true }))) return;
    void run("delete", async () => {
      // Best-effort: unlink groups so members can no longer self-join via it.
      for (const gid of open.groupIds || []) {
        await updateDoc(doc(db!, "rooms", gid), { communityId: deleteField() }).catch(() => {});
      }
      await deleteDoc(doc(db!, "communities", open.id));
      setOpenId("");
    }, L("കമ്മ്യൂണിറ്റി delete ചെയ്തു", "Community deleted"));
  };

  const postAnnouncement = () => {
    if (!open) return;
    const text = annText.trim().slice(0, 2000);
    if (!text) return;
    void run("announce", async () => {
      await addDoc(collection(db!, "communities", open.id, "announcements"), {
        text, senderId: user.uid, senderName: safeName(myName),
        senderPhoto: myPhoto || "", createdAt: serverTimestamp(),
      });
      setAnnText("");
    }, L("അറിയിപ്പ് ഇട്ടു", "Announcement posted"));
  };

  const deleteAnnouncement = async (a: Announcement) => {
    if (!open || !(await rockConfirm(L("ഈ അറിയിപ്പ് delete ചെയ്യണോ?", "Delete this announcement?"), { danger: true }))) return;
    void run(`ann-${a.id}`, async () => {
      await deleteDoc(doc(db!, "communities", open.id, "announcements", a.id));
    }, L("അറിയിപ്പ് delete ചെയ്തു", "Announcement deleted"));
  };

  const addGroup = () => {
    if (!open || !addGroupSel) return;
    const g = myGroups.find(x => x.id === addGroupSel);
    if (!g) return;
    void run("add-group", async () => {
      // Link the room first: rules only allow this for the group's
      // owner/admins (or global Admin), which proves the right to add it
      // and lets community members self-join the group afterwards.
      await updateDoc(doc(db!, "rooms", g.id), { communityId: open.id });
      await updateDoc(doc(db!, "communities", open.id), {
        groupIds: arrayUnion(g.id),
        groupRefs: arrayUnion({ id: g.id, title: (g.title || "Group").slice(0, 80), photoURL: g.photoURL || "" }),
        updatedAt: serverTimestamp(),
      });
      setAddGroupSel("");
    }, L("ഗ്രൂപ്പ് ചേർത്തു", "Group added"));
  };

  const removeGroup = async (ref: GroupRef) => {
    if (!open || !(await rockConfirm(L(`"${ref.title}" ഈ കമ്മ്യൂണിറ്റിയിൽ നിന്ന് നീക്കണോ?`, `Remove "${ref.title}" from this community?`), { danger: true }))) return;
    void run(`rm-group-${ref.id}`, async () => {
      await updateDoc(doc(db!, "communities", open.id), {
        groupIds: arrayRemove(ref.id),
        groupRefs: (open.groupRefs || []).filter(x => x.id !== ref.id),
        updatedAt: serverTimestamp(),
      });
      // Best-effort unlink; rules also re-check groupIds, so a stale
      // communityId on the room cannot let anyone join after removal.
      await updateDoc(doc(db!, "rooms", ref.id), { communityId: deleteField() }).catch(() => {});
    }, L("ഗ്രൂപ്പ് നീക്കി", "Group removed"));
  };

  const openGroup = (ref: GroupRef) => {
    const known = myGroups.find(g => g.id === ref.id);
    if (known && known.members.includes(user.uid)) { onOpenGroup(known); return; }
    if (!open) return;
    // Not in the group yet: community members may self-join it (rules).
    void run(`open-group-${ref.id}`, async () => {
      await updateDoc(doc(db!, "rooms", ref.id), { members: arrayUnion(user.uid) });
      onOpenGroup({
        id: ref.id, title: ref.title, type: "group",
        members: known ? [...known.members, user.uid] : [user.uid],
        admins: known?.admins || [], createdBy: known?.createdBy,
        description: known?.description || "", photoURL: ref.photoURL || known?.photoURL || "",
      });
    });
  };

  const addMember = () => {
    if (!open || !addMemberSel) return;
    void run("add-member", async () => {
      await updateDoc(doc(db!, "communities", open.id), {
        members: arrayUnion(addMemberSel), updatedAt: serverTimestamp(),
      });
      setAddMemberSel("");
    }, L("അംഗത്തെ ചേർത്തു", "Member added"));
  };

  const removeMember = async (uid: string) => {
    if (!open || !(await rockConfirm(L(`${nameOf(uid)}-നെ നീക്കണോ?`, `Remove ${nameOf(uid)}?`), { danger: true }))) return;
    void run(`rm-member-${uid}`, async () => {
      await updateDoc(doc(db!, "communities", open.id), {
        members: arrayRemove(uid), admins: arrayRemove(uid), updatedAt: serverTimestamp(),
      });
    }, L("അംഗത്തെ നീക്കി", "Member removed"));
  };

  const toggleAdmin = (uid: string, make: boolean) => {
    if (!open) return;
    void run(`admin-${uid}`, async () => {
      await updateDoc(doc(db!, "communities", open.id), {
        admins: make ? arrayUnion(uid) : arrayRemove(uid), updatedAt: serverTimestamp(),
      });
    }, make ? L("കമ്മ്യൂണിറ്റി അഡ്മിൻ ആക്കി", "Made community admin") : L("അഡ്മിൻ നീക്കി", "Admin removed"));
  };

  const q = search.trim().toLowerCase();
  const visible = list.filter(c => !q || `${c.name} ${c.description || ""}`.toLowerCase().includes(q));
  const mine = visible.filter(c => c.members.includes(user.uid) || isAdmin);
  const discover = visible.filter(c => !c.members.includes(user.uid) && !isAdmin);

  const avatar = (name: string, photo?: string, size = 44) => (
    <CommunityAvatar name={name} photo={photo} size={size} />
  );

  const communityRow = (c: Community) => {
    const member = c.members.includes(user.uid);
    return (
      <div key={c.id} className="glass-card" style={{ display: "flex", gap: 12, alignItems: "center", padding: 12, flexWrap: "wrap" }}>
        <button type="button" onClick={() => setOpenId(c.id)} style={{ display: "flex", gap: 12, alignItems: "center", flex: "1 1 220px", minWidth: 0, background: "none", border: 0, color: "inherit", textAlign: "left", cursor: "pointer", padding: 0 }}>
          {avatar(c.name, c.photoURL)}
          <span style={{ minWidth: 0 }} data-user-content>
            <strong style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</strong>
            <small style={{ color: "var(--muted)" }}>
              {c.members.length} {L("അംഗങ്ങൾ", "members")} · {(c.groupIds || []).length} {L("ഗ്രൂപ്പുകൾ", "groups")}
              {c.createdBy === user.uid ? ` · ${L("നിങ്ങളുടേത്", "Yours")}` : c.admins.includes(user.uid) ? ` · ${L("അഡ്മിൻ", "Admin")}` : ""}
            </small>
            {c.description && <small style={{ display: "block", color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.description}</small>}
          </span>
        </button>
        {member
          ? (c.createdBy !== user.uid && (
            <button type="button" className="profile-btn" disabled={!!busy} onClick={() => joinLeave(c, false)}>
              <LogOut size={15} aria-hidden="true" /> {L("പോകൂ", "Leave")}
            </button>))
          : (
            <button type="button" className="profile-btn profile-btn-primary" disabled={!!busy} onClick={() => joinLeave(c, true)}>
              <LogIn size={15} aria-hidden="true" /> {L("ചേരൂ", "Join")}
            </button>)}
      </div>
    );
  };

  if (open) {
    const refs = open.groupRefs || [];
    return (
      <section className="conversation-panel">
        <header className="conversation-header">
          <button type="button" className="profile-btn" aria-label={L("തിരികെ", "Back")} onClick={() => setOpenId("")}>
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
          {avatar(open.name, open.photoURL, 40)}
          <div className="contact-heading" data-user-content>
            <strong>{open.name}</strong>
            <span>{open.members.length} {L("അംഗങ്ങൾ", "members")} · {refs.length} {L("ഗ്രൂപ്പുകൾ", "groups")}</span>
          </div>
        </header>
        <div className="panel-scroll" style={{ padding: 16, display: "grid", gap: 16, maxWidth: 680, width: "100%", margin: "0 auto", overflowY: "auto", alignContent: "start" }}>
          {open.description && <p data-user-content style={{ margin: 0, lineHeight: 1.6 }}>{open.description}</p>}

          {!iAmMember && !isAdmin && (
            <button type="button" className="profile-btn profile-btn-primary" disabled={!!busy} onClick={() => joinLeave(open, true)}>
              <LogIn size={15} aria-hidden="true" /> {L("കമ്മ്യൂണിറ്റിയിൽ ചേരൂ", "Join community")}
            </button>
          )}
          {iAmMember && !iAmOwner && (
            <div><button type="button" className="profile-btn" disabled={!!busy} onClick={() => joinLeave(open, false)}>
              <LogOut size={15} aria-hidden="true" /> {L("കമ്മ്യൂണിറ്റിയിൽ നിന്ന് പോകൂ", "Leave community")}
            </button></div>
          )}

          {/* Announcements */}
          <div style={{ display: "grid", gap: 10 }}>
            <h3 className="inline-icon" style={{ margin: 0 }}><Megaphone size={17} aria-hidden="true" /> {L("അറിയിപ്പുകൾ", "Announcements")}</h3>
            {canManage && (
              <div style={{ display: "grid", gap: 8 }}>
                <textarea value={annText} maxLength={2000} rows={3} onChange={e => setAnnText(e.target.value)}
                  placeholder={L("എല്ലാ അംഗങ്ങൾക്കും അറിയിപ്പ് എഴുതൂ…", "Write an announcement for all members…")}
                  aria-label={L("അറിയിപ്പ്", "Announcement")} style={{ width: "100%", padding: 12, borderRadius: 12, fontSize: 16 }} />
                <div><button type="button" className="profile-btn profile-btn-primary" disabled={!annText.trim() || !!busy} onClick={postAnnouncement}>
                  <Send size={15} aria-hidden="true" /> {L("അറിയിപ്പ് ഇടൂ", "Post announcement")}
                </button></div>
              </div>
            )}
            {!iAmMember && !isAdmin && <p style={{ margin: 0, color: "var(--muted)" }}>{L("അറിയിപ്പുകൾ കാണാൻ കമ്മ്യൂണിറ്റിയിൽ ചേരൂ", "Join the community to see announcements")}</p>}
            {(iAmMember || isAdmin) && announcements.length === 0 && (
              <p style={{ margin: 0, color: "var(--muted)" }}>{L("ഇതുവരെ അറിയിപ്പില്ല", "No announcements yet")}</p>
            )}
            {announcements.map(a => (
              <article key={a.id} className="glass-card" style={{ padding: 12, display: "grid", gap: 6 }}>
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  {avatar(safeName(a.senderName), a.senderPhoto, 34)}
                  <span style={{ flex: 1, minWidth: 0 }} data-user-content>
                    <strong>{safeName(a.senderName)}</strong>
                    <small style={{ display: "block", color: "var(--muted)" }}>{fmtAt(a.createdAt)}</small>
                  </span>
                  {(a.senderId === user.uid || canManage) && (
                    <button type="button" className="profile-btn profile-btn-danger" disabled={!!busy}
                      aria-label={L("അറിയിപ്പ് delete ചെയ്യൂ", "Delete announcement")} onClick={() => deleteAnnouncement(a)}>
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <p data-user-content style={{ margin: 0, lineHeight: 1.6, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{a.text}</p>
              </article>
            ))}
          </div>

          {/* Groups */}
          <div style={{ display: "grid", gap: 10 }}>
            <h3 className="inline-icon" style={{ margin: 0 }}><Users size={17} aria-hidden="true" /> {L("ഗ്രൂപ്പുകൾ", "Groups")}</h3>
            {refs.length === 0 && <p style={{ margin: 0, color: "var(--muted)" }}>{L("ഇതുവരെ ഗ്രൂപ്പില്ല", "No groups yet")}</p>}
            {refs.map(ref => {
              const known = myGroups.find(g => g.id === ref.id);
              const inGroup = !!known && known.members.includes(user.uid);
              return (
                <div key={ref.id} className="glass-card" style={{ display: "flex", gap: 12, alignItems: "center", padding: 12, flexWrap: "wrap" }}>
                  {avatar(ref.title, ref.photoURL, 40)}
                  <span style={{ flex: "1 1 160px", minWidth: 0 }} data-user-content>
                    <strong style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{ref.title}</strong>
                    <small style={{ color: "var(--muted)" }}>{inGroup ? L("നിങ്ങൾ അംഗമാണ്", "You are a member") : L("തൊട്ടാൽ ഗ്രൂപ്പിൽ ചേരും", "Tap to join this group")}</small>
                  </span>
                  {(iAmMember || isAdmin) && (
                    <button type="button" className="profile-btn profile-btn-primary" disabled={!!busy} onClick={() => openGroup(ref)}>
                      {inGroup ? L("തുറക്കൂ", "Open") : L("ചേർന്ന് തുറക്കൂ", "Join & open")}
                    </button>
                  )}
                  {canManage && (
                    <button type="button" className="profile-btn profile-btn-danger" disabled={!!busy}
                      aria-label={L("ഗ്രൂപ്പ് നീക്കൂ", "Remove group")} onClick={() => removeGroup(ref)}>
                      <X size={15} aria-hidden="true" /> {L("നീക്കൂ", "Remove")}
                    </button>
                  )}
                </div>
              );
            })}
            {canManage && (
              addableGroups.length > 0 ? (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <select value={addGroupSel} onChange={e => setAddGroupSel(e.target.value)}
                    aria-label={L("ചേർക്കേണ്ട ഗ്രൂപ്പ്", "Group to add")} style={{ flex: "1 1 200px", minHeight: 44, padding: "0 10px", borderRadius: 12, fontSize: 15 }}>
                    <option value="">{L("നിങ്ങളുടെ ഗ്രൂപ്പ് തിരഞ്ഞെടുക്കൂ…", "Choose your group…")}</option>
                    {addableGroups.map(g => <option key={g.id} value={g.id}>{g.title || "Group"}</option>)}
                  </select>
                  <button type="button" className="profile-btn profile-btn-primary" disabled={!addGroupSel || !!busy} onClick={addGroup}>
                    <Plus size={15} aria-hidden="true" /> {L("ഗ്രൂപ്പ് ചേർക്കൂ", "Add group")}
                  </button>
                </div>
              ) : (
                <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>
                  {L("ചേർക്കാൻ നിങ്ങൾ owner/admin ആയ ഗ്രൂപ്പില്ല. ആദ്യം Contacts-ൽ ഗ്രൂപ്പ് ഉണ്ടാക്കൂ.", "No group you own/admin to add. Create a group in Contacts first.")}
                </p>
              )
            )}
          </div>

          {/* Members */}
          <div style={{ display: "grid", gap: 10 }}>
            <h3 className="inline-icon" style={{ margin: 0 }}><Users size={17} aria-hidden="true" /> {L("അംഗങ്ങൾ", "Members")} ({open.members.length})</h3>
            {open.members.map(uid => {
              const p = profileOf(uid);
              const isOwner = uid === open.createdBy;
              const isCommAdmin = open.admins.includes(uid);
              return (
                <div key={uid} className="glass-card" style={{ display: "flex", gap: 12, alignItems: "center", padding: 10, flexWrap: "wrap" }}>
                  {avatar(nameOf(uid), uid === user.uid ? myPhoto : p?.photoURL, 38)}
                  <span style={{ flex: "1 1 150px", minWidth: 0 }} data-user-content>
                    <strong className="inline-icon" style={{ gap: 4 }}>
                      {nameOf(uid)}{uid === user.uid ? ` (${L("നിങ്ങൾ", "You")})` : ""}
                      {p?.verified && <BadgeCheck size={15} aria-label="Verified" />}
                    </strong>
                    <small style={{ display: "block", color: "var(--muted)" }}>
                      {p?.username ? `@${p.username} · ` : ""}
                      {isOwner ? L("ഉടമ", "Owner") : isCommAdmin ? L("കമ്മ്യൂണിറ്റി അഡ്മിൻ", "Community admin") : L("അംഗം", "Member")}
                    </small>
                  </span>
                  {canManage && !isOwner && uid !== user.uid && (
                    <>
                      <button type="button" className="profile-btn" disabled={!!busy} onClick={() => toggleAdmin(uid, !isCommAdmin)}>
                        <ShieldCheck size={15} aria-hidden="true" /> {isCommAdmin ? L("അഡ്മിൻ നീക്കൂ", "Remove admin") : L("അഡ്മിൻ ആക്കൂ", "Make admin")}
                      </button>
                      <button type="button" className="profile-btn profile-btn-danger" disabled={!!busy} onClick={() => removeMember(uid)}>
                        <X size={15} aria-hidden="true" /> {L("നീക്കൂ", "Remove")}
                      </button>
                    </>
                  )}
                  {isOwner && <span className="inline-icon" style={{ color: "var(--muted)", fontSize: 13 }}><Crown size={15} aria-hidden="true" /> {L("ഉടമ", "Owner")}</span>}
                </div>
              );
            })}
            {canManage && addablePeople.length > 0 && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <select value={addMemberSel} onChange={e => setAddMemberSel(e.target.value)}
                  aria-label={L("ചേർക്കേണ്ട ആൾ", "Person to add")} style={{ flex: "1 1 200px", minHeight: 44, padding: "0 10px", borderRadius: 12, fontSize: 15 }}>
                  <option value="">{L("ആളെ തിരഞ്ഞെടുക്കൂ…", "Choose a person…")}</option>
                  {addablePeople.map(p => (
                    <option key={p.uid} value={p.uid}>{safeName(p.displayName)}{p.username ? ` (@${p.username})` : ""}</option>
                  ))}
                </select>
                <button type="button" className="profile-btn profile-btn-primary" disabled={!addMemberSel || !!busy} onClick={addMember}>
                  <UserPlus size={15} aria-hidden="true" /> {L("അംഗത്തെ ചേർക്കൂ", "Add member")}
                </button>
              </div>
            )}
          </div>

          {/* Edit / delete */}
          {canManage && (
            <div style={{ display: "grid", gap: 10 }}>
              {!editing ? (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="profile-btn" onClick={() => {
                    setEName(open.name); setEDesc(open.description || ""); setEPhoto(open.photoURL || ""); setEditing(true);
                  }}>
                    <Pencil size={15} aria-hidden="true" /> {L("കമ്മ്യൂണിറ്റി edit ചെയ്യൂ", "Edit community")}
                  </button>
                  {(iAmOwner || isAdmin) && (
                    <button type="button" className="profile-btn profile-btn-danger" disabled={!!busy} onClick={deleteCommunity}>
                      <Trash2 size={15} aria-hidden="true" /> {L("കമ്മ്യൂണിറ്റി delete ചെയ്യൂ", "Delete community")}
                    </button>
                  )}
                </div>
              ) : (
                <div className="glass-card" style={{ padding: 14, display: "grid", gap: 10 }}>
                  <label style={{ display: "grid", gap: 6 }}>{L("പേര്", "Name")}
                    <input value={eName} maxLength={80} onChange={e => setEName(e.target.value)} style={{ padding: 12, borderRadius: 12, fontSize: 16 }} />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>{L("വിവരണം", "Description")}
                    <textarea value={eDesc} maxLength={300} rows={3} onChange={e => setEDesc(e.target.value)} style={{ padding: 12, borderRadius: 12, fontSize: 16 }} />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>{L("Photo URL (വേണമെങ്കിൽ)", "Photo URL (optional)")}
                    <input value={ePhoto} maxLength={500} inputMode="url" placeholder="https://…" onChange={e => setEPhoto(e.target.value)} style={{ padding: 12, borderRadius: 12, fontSize: 16 }} />
                  </label>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button type="button" className="profile-btn profile-btn-primary" disabled={!!busy} onClick={saveEdit}>{L("സേവ് ചെയ്യൂ", "Save")}</button>
                    <button type="button" className="profile-btn" onClick={() => setEditing(false)}>{L("റദ്ദാക്കൂ", "Cancel")}</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="conversation-panel">
      <header className="conversation-header">
        <div className="contact-heading">
          <strong>{L("കമ്മ്യൂണിറ്റി", "Community")}</strong>
          <span>{L("ഗ്രൂപ്പുകളും അറിയിപ്പുകളും ഒരിടത്ത്", "Groups and announcements in one place")}</span>
        </div>
        <button type="button" className="profile-btn profile-btn-primary" onClick={() => setShowCreate(v => !v)}>
          <Plus size={15} aria-hidden="true" /> {L("പുതിയത്", "New")}
        </button>
      </header>
      <div className="panel-scroll" style={{ padding: 16, display: "grid", gap: 14, maxWidth: 680, width: "100%", margin: "0 auto", overflowY: "auto", alignContent: "start" }}>
        {showCreate && (
          <div className="glass-card" style={{ padding: 14, display: "grid", gap: 10 }}>
            <strong className="inline-icon"><Users size={16} aria-hidden="true" /> {L("കമ്മ്യൂണിറ്റി ഉണ്ടാക്കൂ", "Create community")}</strong>
            <label style={{ display: "grid", gap: 6 }}>{L("പേര്", "Name")}
              <input value={cName} maxLength={80} onChange={e => setCName(e.target.value)}
                placeholder={L("ഉദാ: ഞങ്ങളുടെ നാട്", "e.g. Our town")} style={{ padding: 12, borderRadius: 12, fontSize: 16 }} />
            </label>
            <label style={{ display: "grid", gap: 6 }}>{L("വിവരണം", "Description")}
              <textarea value={cDesc} maxLength={300} rows={3} onChange={e => setCDesc(e.target.value)}
                placeholder={L("ഈ കമ്മ്യൂണിറ്റി എന്തിനാണ്?", "What is this community for?")} style={{ padding: 12, borderRadius: 12, fontSize: 16 }} />
            </label>
            <label style={{ display: "grid", gap: 6 }}>{L("Photo URL (വേണമെങ്കിൽ)", "Photo URL (optional)")}
              <input value={cPhoto} maxLength={500} inputMode="url" placeholder="https://…" onChange={e => setCPhoto(e.target.value)} style={{ padding: 12, borderRadius: 12, fontSize: 16 }} />
            </label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="profile-btn profile-btn-primary" disabled={!cName.trim() || !!busy} onClick={createCommunity}>
                <Plus size={15} aria-hidden="true" /> {L("ഉണ്ടാക്കൂ", "Create")}
              </button>
              <button type="button" className="profile-btn" onClick={() => setShowCreate(false)}>{L("റദ്ദാക്കൂ", "Cancel")}</button>
            </div>
          </div>
        )}

        <label className="inline-icon" style={{ gap: 8 }}>
          <Search size={16} aria-hidden="true" />
          <input value={search} onChange={e => setSearch(e.target.value)} maxLength={80}
            placeholder={L("കമ്മ്യൂണിറ്റി തിരയൂ…", "Search communities…")}
            aria-label={L("കമ്മ്യൂണിറ്റി തിരയൂ", "Search communities")}
            style={{ flex: 1, minWidth: 0, padding: 12, borderRadius: 12, fontSize: 16 }} />
        </label>

        {loadErr && <p role="alert" style={{ margin: 0 }}>{loadErr}</p>}
        {!loaded && <p style={{ margin: 0, color: "var(--muted)" }}>{L("Load ചെയ്യുന്നു…", "Loading…")}</p>}

        <h3 style={{ margin: 0 }}>{L("എന്റെ കമ്മ്യൂണിറ്റികൾ", "My communities")}</h3>
        {loaded && mine.length === 0 && (
          <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.6 }}>
            {L("ഇതുവരെ കമ്മ്യൂണിറ്റിയില്ല. മുകളിൽ New തൊട്ട് ഉണ്ടാക്കൂ, അല്ലെങ്കിൽ താഴെ നിന്ന് ഒന്നിൽ ചേരൂ.",
               "No community yet. Tap New above to create one, or join one below.")}
          </p>
        )}
        {mine.map(communityRow)}

        {discover.length > 0 && <h3 style={{ margin: 0 }}>{L("ചേരാവുന്ന കമ്മ്യൂണിറ്റികൾ", "Communities to join")}</h3>}
        {discover.map(communityRow)}
      </div>
    </section>
  );
}
