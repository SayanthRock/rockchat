"use client";
import { useEffect, useRef, useState } from "react";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, Timestamp, where } from "firebase/firestore";
import { db } from "../lib/firebase";
import { Download, FileText, Image as ImageIcon, MessageCircle, RefreshCw, Video, X } from "lucide-react";

// Recent media (v2.9.68): a catch-up list of media RECEIVED in chats, so it
// can be found without opening each conversation. It is deliberately not a
// gallery/archive:
// - media the user sent never appears;
// - disappearing media never appears — view-once, Zaps, and any message
//   carrying an expiry (expiresAtMs) are excluded before anything about
//   them (name, caption, thumbnail) is rendered;
// - deleted-for-me / deleted-for-everyone, cleared-chat, blocked-sender,
//   archived-chat and Saved Messages media never appears;
// - only rooms the user is a member of (plus the signed-in Lobby) are
//   read — discoverable channels/groups the user has not joined are not
//   scanned even though their preview is readable elsewhere;
// - bounded reads, only when opened (no listener): the 25 most recently
//   active chats, the newest 30 messages in each, last 30 days only,
//   at most 60 items shown. Thumbnails resolve lazily when scrolled into
//   view, so opening the hub does not download every file.
// Captions are never shown: 1-1 DM captions are end-to-end encrypted.
// No Firestore rules change: this reads the same room messages and upload
// chunks the user could already read by opening those chats.

export type RecentMediaRoom = { id: string; title: string; type: string; lastAtMs: number };

type Attachment = { name?: string; url?: string; type?: string; size?: number; sticker?: boolean };
type RawMsg = {
  senderId?: string; senderName?: string; attachment?: Attachment;
  deletedFor?: string[]; deletedEveryone?: boolean;
  viewOnce?: boolean; zap?: boolean; expiresAtMs?: number;
  createdAt?: Timestamp | null;
};
type Item = {
  key: string; roomId: string; roomTitle: string; senderName: string;
  name: string; url: string; type: string; size: number; atMs: number;
};

const MAX_ROOMS = 25;
const PER_ROOM = 30;
const MAX_ITEMS = 60;
const WINDOW_MS = 30 * 24 * 3600 * 1000;

const resolvedCache = new Map<string, Promise<{ url: string; type: string }>>();
function resolveAttachment(url: string, fallbackType: string): Promise<{ url: string; type: string }> {
  const id = url.startsWith("firestore-upload:") ? url.slice("firestore-upload:".length) : "";
  if (!id) return Promise.resolve({ url, type: fallbackType });
  const cached = resolvedCache.get(id);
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
    for (const chunk of chunks) {
      const bin = atob(chunk.data);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      parts.push(bytes);
    }
    const type = meta.type || fallbackType || "application/octet-stream";
    return { url: URL.createObjectURL(new Blob(parts as BlobPart[], { type })), type };
  })();
  resolvedCache.set(id, task);
  task.catch(() => resolvedCache.delete(id));
  return task;
}

function useResolved(item: Item | null, enabled: boolean) {
  const [resolved, setResolved] = useState<{ url: string; type: string } | null | "error">(null);
  useEffect(() => {
    let live = true;
    setResolved(null);
    if (!item || !enabled) return;
    resolveAttachment(item.url, item.type)
      .then(r => { if (live) setResolved(r); })
      .catch(() => { if (live) setResolved("error"); });
    return () => { live = false; };
  }, [item, enabled]);
  return resolved;
}

function Thumb({ item }: { item: Item }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;
    if (typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { setVisible(true); io.disconnect(); }
    }, { rootMargin: "160px" });
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);
  const isVisual = item.type.startsWith("image/") || item.type.startsWith("video/");
  const resolved = useResolved(isVisual ? item : null, visible);
  return (
    <span ref={ref} aria-hidden="true" style={{ width: 54, height: 54, flex: "none", borderRadius: 12, overflow: "hidden", display: "grid", placeItems: "center", background: "rgba(127,127,127,.18)", color: "var(--muted)" }}>
      {resolved && resolved !== "error" && item.type.startsWith("image/")
        ? <img src={resolved.url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        : resolved && resolved !== "error" && item.type.startsWith("video/")
          ? <video src={resolved.url} muted playsInline preload="metadata" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
          : item.type.startsWith("video/") ? <Video size={20} /> : item.type.startsWith("image/") ? <ImageIcon size={20} /> : <FileText size={20} />}
    </span>
  );
}

function fmtArrival(atMs: number): string {
  const d = new Date(Math.min(atMs, Date.now()));
  const day = d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
  const time = d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
  return `${day}, ${time} IST`;
}

function kindLabel(type: string): string {
  if (type.startsWith("image/")) return "Photo";
  if (type.startsWith("video/")) return "Video";
  return "File";
}

export default function RecentMedia({ uid, rooms, blocked, clearedRooms, lang = "en", onClose, onOpenChat }: {
  uid: string;
  rooms: RecentMediaRoom[];
  blocked: string[];
  clearedRooms: Record<string, number>;
  lang?: string;
  onClose: () => void;
  onOpenChat: (roomId: string) => void;
}) {
  const isMl = lang === "ml";
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [partial, setPartial] = useState(false);
  const [selected, setSelected] = useState<Item | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  // Snapshot the inputs at open time: the hub is a catch-up list, not a
  // live listener, and room-list churn behind the sheet must not reload it.
  const inputsRef = useRef({ rooms, blocked, clearedRooms });
  const selectedResolved = useResolved(selected, !!selected);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { if (selected) setSelected(null); else onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, selected]);

  useEffect(() => {
    let live = true;
    (async () => {
      if (!db) { if (live) { setError(isMl ? "Firebase configure ചെയ്തിട്ടില്ല." : "Firebase is not configured."); setLoading(false); } return; }
      setLoading(true); setError(""); setPartial(false);
      const { rooms: allRooms, blocked: blockedList, clearedRooms: cleared } = inputsRef.current;
      const blockedSet = new Set(blockedList);
      const now = Date.now();
      const sinceMs = now - WINDOW_MS;
      const scan = allRooms
        .filter(r => r.type !== "saved" && (r.id === "lobby" || r.lastAtMs >= sinceMs))
        .sort((a, b) => b.lastAtMs - a.lastAtMs)
        .slice(0, MAX_ROOMS);
      const results = await Promise.allSettled(scan.map(async room => {
        const snap = await getDocs(query(
          collection(db!, "rooms", room.id, "messages"),
          where("createdAt", ">=", Timestamp.fromMillis(sinceMs)),
          orderBy("createdAt", "desc"),
          limit(PER_ROOM),
        ));
        const found: Item[] = [];
        for (const d of snap.docs) {
          const m = d.data() as RawMsg;
          const att = m.attachment;
          // Exclusions first: nothing about excluded media is rendered.
          if (!att?.url || !att.type || att.sticker) continue;
          if (!m.senderId || m.senderId === uid) continue; // sent by me
          if (m.viewOnce || m.zap || m.expiresAtMs) continue; // disappearing
          if (m.deletedEveryone || (m.deletedFor || []).includes(uid)) continue;
          if (blockedSet.has(m.senderId)) continue;
          const atMs = m.createdAt?.toMillis() || 0;
          if (!atMs || atMs < sinceMs) continue;
          if (cleared[room.id] && atMs <= cleared[room.id]) continue;
          const type = att.type;
          const isMedia = type.startsWith("image/") || type.startsWith("video/")
            || type === "application/pdf" || type === "text/plain"
            || type === "application/zip" || type === "application/x-zip-compressed";
          if (!isMedia) continue; // voice notes/audio, stickers, polls, location stay out
          const rawSender = (m.senderName || "").trim();
          found.push({
            key: `${room.id}:${d.id}`,
            roomId: room.id,
            roomTitle: room.title || "Chat",
            senderName: !rawSender || rawSender.includes("@") ? "Member" : rawSender.slice(0, 60),
            name: (att.name || kindLabel(type)).slice(0, 120),
            url: att.url,
            type,
            size: typeof att.size === "number" ? att.size : 0,
            atMs,
          });
        }
        return found;
      }));
      if (!live) return;
      const ok = results.filter((r): r is PromiseFulfilledResult<Item[]> => r.status === "fulfilled");
      const merged = ok.flatMap(r => r.value).sort((a, b) => b.atMs - a.atMs).slice(0, MAX_ITEMS);
      setItems(merged);
      setPartial(ok.length > 0 && ok.length < results.length);
      if (!ok.length && results.length) setError(isMl ? "Recent media load ആയില്ല — വീണ്ടും ശ്രമിക്കൂ." : "Recent media could not load — please retry.");
      setLoading(false);
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey, uid]);

  return (
    <div role="dialog" aria-modal="true" aria-label="Recent media" className="photo-lightbox" onClick={onClose}>
      <div className="share-sheet" style={{ width: "min(560px,100%)" }} onClick={e => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <strong className="inline-icon" style={{ flex: 1, minWidth: 0 }}><ImageIcon size={17} aria-hidden="true" /> Recent media{isMl ? " · വന്ന media" : ""}</strong>
          <button type="button" className="profile-btn inline-icon" aria-label="Refresh recent media" disabled={loading} onClick={() => setRefreshKey(k => k + 1)}><RefreshCw size={14} aria-hidden="true" /> {isMl ? "വീണ്ടും" : "Refresh"}</button>
          <button type="button" className="profile-btn inline-icon" aria-label="Close recent media" autoFocus onClick={onClose}><X size={15} aria-hidden="true" /> {isMl ? "അടയ്ക്കൂ" : "Close"}</button>
        </div>
        <p className="profile-note" style={{ margin: 0 }}>
          {isMl
            ? "കഴിഞ്ഞ 30 ദിവസം നിങ്ങൾക്ക് വന്ന photo, video, file മാത്രം. നിങ്ങൾ അയച്ചതും view-once, Zap, disappearing media-യും ഇവിടെ വരില്ല."
            : "Photos, videos and files received in the last 30 days. Media you sent, view-once, Zaps and disappearing media never appear here."}
        </p>
        {loading && <p role="status" style={{ margin: 0 }}>{isMl ? "Recent media നോക്കുന്നു…" : "Loading recent media…"}</p>}
        {error && <p role="alert" className="ai-error-note" style={{ margin: 0 }}>{error}</p>}
        {partial && !loading && <p role="status" style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>{isMl ? "ചില chats load ആയില്ല — കിട്ടിയത് കാണിക്കുന്നു." : "Some chats could not load — showing what was found."}</p>}
        {!loading && !error && items.length === 0 && (
          <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.6 }}>
            {isMl ? "അടുത്തിടെ വന്ന media ഒന്നുമില്ല." : "No recent received media."}
          </p>
        )}
        <div className="share-sheet-list">
          {items.map(item => (
            <button key={item.key} type="button" className="conversation" style={{ minHeight: 66, alignItems: "center" }}
              aria-label={`${kindLabel(item.type)} ${item.name}, from ${item.senderName} in ${item.roomTitle}, ${fmtArrival(item.atMs)}`}
              onClick={() => setSelected(item)}>
              <Thumb item={item} />
              <span className="conversation-copy">
                <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.name}</strong>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.roomTitle} · {item.senderName}</span>
                <span>{fmtArrival(item.atMs)}{item.size > 0 ? ` · ${(item.size / 1024 / 1024).toFixed(2)} MB` : ""}</span>
              </span>
            </button>
          ))}
        </div>
        <p style={{ margin: 0, color: "var(--muted)", fontSize: 12.5, lineHeight: 1.55 }}>
          {isMl
            ? "ഏറ്റവും പുതിയ 25 chats-ലെ അവസാന messages മാത്രമാണ് നോക്കുന്നത് — ഇത് storage/gallery അല്ല."
            : "Only the latest messages in your 25 most recent chats are checked — this is a catch-up list, not storage."}
        </p>
      </div>

      {selected && (
        <div role="dialog" aria-modal="true" aria-label={`${kindLabel(selected.type)}: ${selected.name}`} className="photo-lightbox" style={{ zIndex: 95 }} onClick={e => { e.stopPropagation(); setSelected(null); }}>
          <button type="button" aria-label="Close media" className="photo-lightbox-close" autoFocus onClick={() => setSelected(null)}><X size={26} /></button>
          <figure onClick={e => e.stopPropagation()}>
            {selectedResolved === "error"
              ? <figcaption>{isMl ? "Media ലഭ്യമല്ല." : "Media unavailable."}</figcaption>
              : !selectedResolved
                ? <figcaption>{isMl ? "Media load ചെയ്യുന്നു…" : "Loading media…"}</figcaption>
                : selected.type.startsWith("image/")
                  ? <img src={selectedResolved.url} alt={selected.name} referrerPolicy="no-referrer" />
                  : selected.type.startsWith("video/")
                    ? <video src={selectedResolved.url} controls playsInline />
                    : <figcaption><FileText size={34} aria-hidden="true" /></figcaption>}
            <figcaption>
              <strong>{selected.name}</strong><br />
              {selected.roomTitle} · {selected.senderName}<br />
              <small>{fmtArrival(selected.atMs)}{selected.size > 0 ? ` · ${(selected.size / 1024 / 1024).toFixed(2)} MB` : ""}</small>
            </figcaption>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
              {selectedResolved && selectedResolved !== "error" && (
                <a className="profile-btn inline-icon" href={selectedResolved.url} target="_blank" rel="noreferrer" download={selected.name}>
                  <Download size={15} aria-hidden="true" /> {isMl ? "Download / തുറക്കൂ" : "Download / open"}
                </a>
              )}
              <button type="button" className="profile-btn inline-icon" onClick={() => onOpenChat(selected.roomId)}>
                <MessageCircle size={15} aria-hidden="true" /> {isMl ? "Chat തുറക്കൂ" : "Open chat"}
              </button>
            </div>
          </figure>
        </div>
      )}
    </div>
  );
}
