"use client";
// Group events (web): create an event with time + place inside a group,
// members RSVP (Going / Maybe / Can't), and a reminder fires in-app (and
// as a browser notification when permission is granted) while ROCK CHAT is
// open. There is no server push sender on the free plan, so a closed app
// cannot be woken — the .ics download lets members put it in their phone
// calendar for a guaranteed alarm. Data: rooms/{roomId}/events/{eventId},
// shared with the native app; Firestore rules enforce member-only access,
// own-RSVP-only updates, and creator/group-admin/app-admin moderation.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  addDoc, collection, deleteDoc, deleteField, doc, onSnapshot, orderBy,
  query, serverTimestamp, updateDoc, type Firestore, type Timestamp,
} from "firebase/firestore";
import { Bell, CalendarClock, CalendarPlus, Check, MapPin, Pencil, Trash2, X } from "lucide-react";

export type GroupEvent = {
  id: string;
  title: string;
  description?: string;
  place?: string;
  startsAtMs: number;
  endsAtMs?: number;
  reminderMins?: number;
  createdBy: string;
  createdByName?: string;
  cancelled?: boolean;
  rsvps?: Record<string, string>;
  rsvpNames?: Record<string, string>;
  createdAt?: Timestamp | null;
};

type Props = {
  db: Firestore;
  roomId: string;
  roomTitle: string;
  uid: string;
  myName: string;
  canModerate: boolean; // group creator/admin or app Admin
  onNotice: (text: string) => void;
  onError: (text: string) => void;
  announce?: (text: string) => Promise<void>;
};

const REMINDERS: { mins: number; label: string }[] = [
  { mins: 0, label: "Reminder ഇല്ല / No reminder" },
  { mins: 15, label: "15 മിനിറ്റ് മുമ്പ് / 15 min before" },
  { mins: 60, label: "1 മണിക്കൂർ മുമ്പ് / 1 hour before" },
  { mins: 1440, label: "1 ദിവസം മുമ്പ് / 1 day before" },
];

export function formatEventWhen(ms: number): string {
  return new Date(ms).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short",
    year: "numeric", hour: "2-digit", minute: "2-digit",
  }) + " IST";
}

function toLocalInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function icsEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}
function icsDate(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export default function GroupEvents({ db, roomId, roomTitle, uid, myName, canModerate, onNotice, onError, announce }: Props) {
  const [events, setEvents] = useState<GroupEvent[]>([]);
  const [loadError, setLoadError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [title, setTitle] = useState("");
  const [place, setPlace] = useState("");
  const [description, setDescription] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [reminderMins, setReminderMins] = useState(60);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const remindedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const q = query(collection(db, "rooms", roomId, "events"), orderBy("startsAtMs", "asc"));
    const unsub = onSnapshot(q,
      snap => { setEvents(snap.docs.map(d => ({ id: d.id, ...d.data() } as GroupEvent))); setLoadError(""); },
      err => setLoadError(err.message || "Events load ആയില്ല / Could not load events."));
    return unsub;
  }, [db, roomId]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const upcoming = useMemo(
    () => events.filter(e => !e.cancelled && e.startsAtMs >= now - 2 * 60 * 60 * 1000),
    [events, now],
  );
  const past = useMemo(
    () => events.filter(e => e.cancelled || e.startsAtMs < now - 2 * 60 * 60 * 1000).slice(-5).reverse(),
    [events, now],
  );

  // Reminder: fires once per event+start time while the app is open, for
  // members who RSVP'd Going/Maybe (or created it). Honest limit: no
  // server push on the free plan, so a fully closed app gets no wake-up.
  useEffect(() => {
    for (const e of upcoming) {
      const mins = e.reminderMins || 0;
      if (!mins) continue;
      const mine = e.rsvps?.[uid];
      if (mine !== "going" && mine !== "maybe" && e.createdBy !== uid) continue;
      const fireAt = e.startsAtMs - mins * 60000;
      const key = `${roomId}:${e.id}:${e.startsAtMs}:${mins}`;
      if (now < fireAt || now >= e.startsAtMs || remindedRef.current.has(key)) continue;
      try {
        if (localStorage.getItem(`rockchat-event-reminded-${key}`)) { remindedRef.current.add(key); continue; }
        localStorage.setItem(`rockchat-event-reminded-${key}`, "1");
      } catch { /* private mode: in-memory guard still applies */ }
      remindedRef.current.add(key);
      const text = `Event ഓർമ്മപ്പെടുത്തൽ / Reminder: ${e.title} — ${formatEventWhen(e.startsAtMs)}${e.place ? ` · ${e.place}` : ""} (${roomTitle})`;
      onNotice(text);
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        try { new Notification("ROCK CHAT event", { body: text, icon: "/icon.svg", tag: key }); } catch { /* ignore */ }
      }
    }
  }, [upcoming, now, uid, roomId, roomTitle, onNotice]);

  function resetForm() {
    setEditingId(""); setTitle(""); setPlace(""); setDescription("");
    setStartsAt(""); setEndsAt(""); setReminderMins(60); setShowForm(false);
  }

  function startEdit(e: GroupEvent) {
    setEditingId(e.id); setTitle(e.title); setPlace(e.place || "");
    setDescription(e.description || ""); setStartsAt(toLocalInput(e.startsAtMs));
    setEndsAt(e.endsAtMs ? toLocalInput(e.endsAtMs) : "");
    setReminderMins(e.reminderMins ?? 60); setShowForm(true);
  }

  async function saveEvent() {
    const cleanTitle = title.trim().slice(0, 120);
    const startMs = startsAt ? new Date(startsAt).getTime() : NaN;
    const endMs = endsAt ? new Date(endsAt).getTime() : 0;
    if (!cleanTitle) { onError("Event-ന് പേര് വേണം / Give the event a title."); return; }
    if (!Number.isFinite(startMs)) { onError("Event സമയം തിരഞ്ഞെടുക്കൂ / Choose the event date and time."); return; }
    if (!editingId && startMs < Date.now() - 60000) { onError("സമയം കഴിഞ്ഞുപോയി — ഭാവിയിലെ സമയം തിരഞ്ഞെടുക്കൂ / That time has passed, pick a future time."); return; }
    if (endMs && endMs <= startMs) { onError("അവസാന സമയം തുടക്കത്തിന് ശേഷം വേണം / End time must be after the start."); return; }
    if (busy) return;
    setBusy(true);
    try {
      const fields = {
        title: cleanTitle,
        description: description.trim().slice(0, 500),
        place: place.trim().slice(0, 200),
        startsAtMs: startMs,
        endsAtMs: endMs || deleteField(),
        reminderMins,
        updatedAt: serverTimestamp(),
      };
      if (editingId) {
        await updateDoc(doc(db, "rooms", roomId, "events", editingId), fields);
        onNotice("Event update ചെയ്തു / Event updated.");
      } else {
        await addDoc(collection(db, "rooms", roomId, "events"), {
          ...fields,
          endsAtMs: endMs || 0,
          createdBy: uid,
          createdByName: myName.slice(0, 80),
          cancelled: false,
          rsvps: { [uid]: "going" },
          rsvpNames: { [uid]: myName.slice(0, 80) },
          createdAt: serverTimestamp(),
        });
        onNotice("Event ഉണ്ടാക്കി / Event created. അംഗങ്ങൾക്ക് RSVP ചെയ്യാം.");
        if (announce) {
          const lines = [
            `📅 Event: ${cleanTitle}`,
            `🕐 ${formatEventWhen(startMs)}`,
            place.trim() ? `📍 ${place.trim().slice(0, 200)}` : "",
            description.trim() ? description.trim().slice(0, 500) : "",
            "Group settings → Events-ൽ Going / Maybe / Can't എന്ന് RSVP ചെയ്യൂ.",
          ].filter(Boolean).join("\n");
          await announce(lines).catch(() => { /* event itself is saved */ });
        }
      }
      resetForm();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Event save ആയില്ല / Could not save the event.");
    } finally { setBusy(false); }
  }

  async function rsvp(e: GroupEvent, value: "going" | "maybe" | "no") {
    try {
      await updateDoc(doc(db, "rooms", roomId, "events", e.id), {
        [`rsvps.${uid}`]: value,
        [`rsvpNames.${uid}`]: myName.slice(0, 80),
        updatedAt: serverTimestamp(),
      });
      onNotice(value === "going" ? "Going എന്ന് mark ചെയ്തു / Marked as Going."
        : value === "maybe" ? "Maybe എന്ന് mark ചെയ്തു / Marked as Maybe."
        : "Can't എന്ന് mark ചെയ്തു / Marked as Can't.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "RSVP save ആയില്ല / Could not save RSVP.");
    }
  }

  async function cancelEvent(e: GroupEvent) {
    try {
      await updateDoc(doc(db, "rooms", roomId, "events", e.id), { cancelled: true, updatedAt: serverTimestamp() });
      onNotice("Event cancel ചെയ്തു / Event cancelled.");
    } catch (err) { onError(err instanceof Error ? err.message : "Cancel ആയില്ല."); }
  }

  async function deleteEvent(e: GroupEvent) {
    try {
      await deleteDoc(doc(db, "rooms", roomId, "events", e.id));
      onNotice("Event delete ചെയ്തു / Event deleted.");
    } catch (err) { onError(err instanceof Error ? err.message : "Delete ആയില്ല."); }
  }

  function downloadIcs(e: GroupEvent) {
    const end = e.endsAtMs && e.endsAtMs > e.startsAtMs ? e.endsAtMs : e.startsAtMs + 60 * 60000;
    const lines = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ROCK CHAT//Group Events//EN",
      "BEGIN:VEVENT",
      `UID:${roomId}-${e.id}@rockchat`,
      `DTSTAMP:${icsDate(Date.now())}`,
      `DTSTART:${icsDate(e.startsAtMs)}`,
      `DTEND:${icsDate(end)}`,
      `SUMMARY:${icsEscape(e.title)}`,
      e.place ? `LOCATION:${icsEscape(e.place)}` : "",
      `DESCRIPTION:${icsEscape([e.description || "", `${roomTitle} (ROCK CHAT)`].filter(Boolean).join("\n"))}`,
      e.reminderMins ? "BEGIN:VALARM" : "",
      e.reminderMins ? `TRIGGER:-PT${e.reminderMins}M` : "",
      e.reminderMins ? "ACTION:DISPLAY" : "",
      e.reminderMins ? `DESCRIPTION:${icsEscape(e.title)}` : "",
      e.reminderMins ? "END:VALARM" : "",
      "END:VEVENT", "END:VCALENDAR",
    ].filter(Boolean).join("\r\n");
    const url = URL.createObjectURL(new Blob([lines], { type: "text/calendar" }));
    const a = document.createElement("a");
    a.href = url; a.download = `${e.title.replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || "event"}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    onNotice("Calendar file download ചെയ്തു — phone calendar-ൽ add ചെയ്താൽ alarm കിട്ടും / Calendar file downloaded.");
  }

  function renderEvent(e: GroupEvent) {
    const rsvps = e.rsvps || {};
    const names = e.rsvpNames || {};
    const going = Object.keys(rsvps).filter(u => rsvps[u] === "going");
    const maybe = Object.keys(rsvps).filter(u => rsvps[u] === "maybe");
    const no = Object.keys(rsvps).filter(u => rsvps[u] === "no");
    const mine = rsvps[uid];
    const canEdit = e.createdBy === uid || canModerate;
    const nameList = (uids: string[]) => uids.map(u => u === uid ? "You" : names[u] || "Member").join(", ");
    return (
      <article key={e.id} style={{ border: "1px solid var(--line)", borderRadius: 16, padding: 12, display: "grid", gap: 8, opacity: e.cancelled ? 0.65 : 1 }}>
        <strong style={{ overflowWrap: "anywhere" }}>📅 {e.title}{e.cancelled ? " · Cancelled" : ""}</strong>
        <span className="inline-icon" style={{ fontSize: 13 }}><CalendarClock size={14} aria-hidden="true" /> {formatEventWhen(e.startsAtMs)}{e.endsAtMs ? ` → ${formatEventWhen(e.endsAtMs)}` : ""}</span>
        {e.place && <span className="inline-icon" style={{ fontSize: 13, overflowWrap: "anywhere" }}><MapPin size={14} aria-hidden="true" /> {e.place}</span>}
        {e.description && <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, overflowWrap: "anywhere" }}>{e.description}</p>}
        <small style={{ color: "var(--muted)" }}>
          ഉണ്ടാക്കിയത് / By {e.createdBy === uid ? "You" : e.createdByName || "Member"}
          {e.reminderMins ? <> · <Bell size={11} style={{ verticalAlign: -1 }} aria-hidden="true" /> {e.reminderMins >= 1440 ? "1 day" : e.reminderMins >= 60 ? "1 hour" : `${e.reminderMins} min`} മുമ്പ് reminder (app തുറന്നിരിക്കുമ്പോൾ)</> : null}
        </small>
        <div style={{ fontSize: 13, display: "grid", gap: 2 }}>
          <span>✅ Going ({going.length}){going.length ? `: ${nameList(going)}` : ""}</span>
          <span>🤔 Maybe ({maybe.length}){maybe.length ? `: ${nameList(maybe)}` : ""}</span>
          <span>❌ Can&apos;t ({no.length}){no.length ? `: ${nameList(no)}` : ""}</span>
        </div>
        {!e.cancelled && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }} role="group" aria-label={`RSVP for ${e.title}`}>
            {(["going", "maybe", "no"] as const).map(v => (
              <button key={v} type="button" className="profile-btn" aria-pressed={mine === v}
                style={mine === v ? { fontWeight: 800, outline: "2px solid var(--accent, #6ea8fe)" } : undefined}
                onClick={() => rsvp(e, v)}>
                {v === "going" ? "✅ Going" : v === "maybe" ? "🤔 Maybe" : "❌ Can't"}
              </button>
            ))}
            <button type="button" className="profile-btn inline-icon" onClick={() => downloadIcs(e)}>
              <CalendarPlus size={14} aria-hidden="true" /> Calendar
            </button>
          </div>
        )}
        {canEdit && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {!e.cancelled && <button type="button" className="profile-btn inline-icon" onClick={() => startEdit(e)}><Pencil size={14} aria-hidden="true" /> Edit</button>}
            {!e.cancelled && <button type="button" className="profile-btn inline-icon" onClick={() => cancelEvent(e)}><X size={14} aria-hidden="true" /> Cancel event</button>}
            <button type="button" className="profile-btn inline-icon" onClick={() => deleteEvent(e)}><Trash2 size={14} aria-hidden="true" /> Delete</button>
          </div>
        )}
      </article>
    );
  }

  return (
    <section aria-label="Group events" style={{ display: "grid", gap: 10, width: "min(560px,100%)" }}>
      <h3 className="inline-icon" style={{ margin: "8px 0 0" }}>
        <CalendarClock size={16} aria-hidden="true" /> Events · പരിപാടികൾ ({upcoming.length})
      </h3>
      {loadError && <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>{loadError} (Firestore rules publish ചെയ്ത ശേഷം മാത്രം events work ചെയ്യും / Events need the updated Firestore rules published.)</p>}
      {!showForm && (
        <button type="button" className="profile-btn profile-btn-primary inline-icon" style={{ minHeight: 48, fontWeight: 800 }}
          onClick={() => { setShowForm(true); if (!startsAt) setStartsAt(toLocalInput(Date.now() + 60 * 60000)); }}>
          <CalendarPlus size={16} aria-hidden="true" /> Event ഉണ്ടാക്കൂ · Create event
        </button>
      )}
      {showForm && (
        <div style={{ display: "grid", gap: 10, border: "1px solid var(--line)", borderRadius: 16, padding: 12 }}>
          <strong>{editingId ? "Event edit ചെയ്യൂ · Edit event" : "പുതിയ event · New event"}</strong>
          <label>പേര് · Title
            <input value={title} onChange={e => setTitle(e.target.value)} maxLength={120}
              placeholder="ഉദാ: Team meet / Birthday" aria-label="Event title" style={{ width: "100%", marginTop: 6 }} />
          </label>
          <label>സമയം · Date &amp; time
            <input type="datetime-local" value={startsAt} onChange={e => setStartsAt(e.target.value)}
              aria-label="Event date and time" style={{ width: "100%", marginTop: 6 }} />
          </label>
          <label>അവസാന സമയം (വേണമെങ്കിൽ) · End time (optional)
            <input type="datetime-local" value={endsAt} onChange={e => setEndsAt(e.target.value)}
              aria-label="Event end time" style={{ width: "100%", marginTop: 6 }} />
          </label>
          <label>സ്ഥലം · Place
            <input value={place} onChange={e => setPlace(e.target.value)} maxLength={200}
              placeholder="ഉദാ: Kochi / Online" aria-label="Event place" style={{ width: "100%", marginTop: 6 }} />
          </label>
          <label>വിവരണം · Description
            <textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={500} rows={3}
              aria-label="Event description" style={{ width: "100%", marginTop: 6 }} />
          </label>
          <label>Reminder
            <select value={reminderMins} onChange={e => setReminderMins(Number(e.target.value))}
              aria-label="Event reminder" style={{ width: "100%", marginTop: 6, minHeight: 44 }}>
              {REMINDERS.map(r => <option key={r.mins} value={r.mins}>{r.label}</option>)}
            </select>
          </label>
          <small style={{ color: "var(--muted)" }}>
            Reminder app തുറന്നിരിക്കുമ്പോൾ കിട്ടും. Phone calendar alarm-ന് event-ലെ Calendar button ഉപയോഗിക്കൂ.
            / The reminder fires while ROCK CHAT is open; use the Calendar button for a phone-calendar alarm.
          </small>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="profile-btn profile-btn-primary inline-icon" disabled={busy}
              style={{ minHeight: 48, fontWeight: 800 }} onClick={saveEvent}>
              <Check size={16} aria-hidden="true" /> {busy ? "Save ചെയ്യുന്നു…" : editingId ? "Update event" : "Event ഉണ്ടാക്കൂ"}
            </button>
            <button type="button" className="profile-btn" disabled={busy} onClick={resetForm}>വേണ്ട · Cancel</button>
          </div>
        </div>
      )}
      {upcoming.length === 0 && !loadError && (
        <p style={{ margin: 0, color: "var(--muted)", fontSize: 13 }}>
          ഇനി വരാനുള്ള events ഇല്ല. മുകളിലെ button കൊണ്ട് ഉണ്ടാക്കൂ. / No upcoming events yet.
        </p>
      )}
      {upcoming.map(renderEvent)}
      {past.length > 0 && (
        <>
          <h4 style={{ margin: "4px 0 0", color: "var(--muted)" }}>കഴിഞ്ഞ / Cancelled events</h4>
          {past.map(renderEvent)}
        </>
      )}
    </section>
  );
}
