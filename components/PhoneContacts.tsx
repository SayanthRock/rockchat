"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Lock, MessageCircle, Search, Trash2, UserCheck } from "lucide-react";
import { collection, deleteDoc, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where } from "firebase/firestore";
import { db } from "../lib/firebase";
import { MAX_CONTACT_NUMBERS, normalizePhone, parsePastedNumbers, parseVcfNumbers, phoneCandidates, phoneHash } from "../lib/phone-contacts";

// Find friends from phone contacts — privacy-first, opt-in only.
// - Nothing runs until the user taps. The Contact Picker is asked for
//   telephone numbers ONLY (no names), and only on that tap.
// - Numbers are hashed on this device; only hashes are sent for matching.
//   Raw names/numbers are never uploaded or stored.
// - Only people who opted in with their own number can be found.
// - Web limit: the Contact Picker exists only in some browsers (Chrome on
//   Android). Elsewhere the user can pick a .vcf file or paste numbers;
//   both are parsed locally the same way.

type Match = { uid: string; displayName: string; username: string; photoURL: string };

type ContactPickerNavigator = Navigator & {
  contacts?: {
    select: (props: string[], opts?: { multiple?: boolean }) => Promise<Array<{ tel?: string[] }>>;
    getProperties?: () => Promise<string[]>;
  };
};

export default function PhoneContacts({
  uid,
  onOpenProfile,
  onMessage,
}: {
  uid: string;
  onOpenProfile: (uid: string) => void;
  onMessage: (uid: string, name?: string) => void;
}) {
  const [myHash, setMyHash] = useState<string | null>(null);
  const [ownNumber, setOwnNumber] = useState("");
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [checked, setChecked] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const pickerSupported = typeof navigator !== "undefined" && !!(navigator as ContactPickerNavigator).contacts?.select;

  const refreshMine = useCallback(async () => {
    if (!db) return;
    try {
      const snap = await getDocs(query(collection(db, "phoneIndex"), where("uid", "==", uid), limit(1)));
      setMyHash(snap.empty ? null : snap.docs[0].id);
    } catch {
      // Rules not published yet: status stays unknown, actions explain.
      setMyHash(null);
    }
  }, [uid]);

  useEffect(() => { void refreshMine(); }, [refreshMine]);

  const rulesHint = "Firestore rules publish ചെയ്ത ശേഷം വീണ്ടും ശ്രമിക്കൂ / Publish the new Firestore rules in Firebase, then try again.";

  async function optIn() {
    if (!db || busy) return;
    const normalized = normalizePhone(ownNumber);
    if (!normalized) {
      setNote("ശരിയായ നമ്പർ country code-ഓടെ കൊടുക്കൂ, ഉദാ: +91 98765 43210 / Enter your number with country code, e.g. +91 98765 43210.");
      return;
    }
    setBusy("optin"); setNote("");
    try {
      const hash = await phoneHash(normalized);
      const existing = await getDoc(doc(db, "phoneIndex", hash));
      if (existing.exists() && existing.data().uid !== uid) {
        setNote("ഈ നമ്പർ മറ്റൊരു അക്കൗണ്ട് ഇതിനകം ചേർത്തിട്ടുണ്ട്. SMS verification ഇല്ലാത്തതിനാൽ ആദ്യം ചേർത്തത് നിലനിൽക്കും. / This number is already claimed by another account. Without SMS verification the first claim stands.");
        return;
      }
      if (myHash && myHash !== hash) await deleteDoc(doc(db, "phoneIndex", myHash)).catch(() => {});
      await setDoc(doc(db, "phoneIndex", hash), { uid, createdAt: serverTimestamp() });
      setMyHash(hash);
      setOwnNumber("");
      setNote("ON ആയി. നിങ്ങളുടെ നമ്പർ save ചെയ്ത സുഹൃത്തുക്കൾക്ക് ഇനി നിങ്ങളെ കണ്ടെത്താം. നമ്പർ തന്നെ സൂക്ഷിച്ചിട്ടില്ല, hash മാത്രം. / You are now findable by friends who saved your number. Only a hash is stored, not the number.");
    } catch {
      setNote(rulesHint);
    } finally { setBusy(""); }
  }

  async function optOut() {
    if (!db || busy || !myHash) return;
    setBusy("optout"); setNote("");
    try {
      await deleteDoc(doc(db, "phoneIndex", myHash));
      setMyHash(null);
      setNote("OFF ആയി. ഇനി നമ്പർ വെച്ച് ആർക്കും നിങ്ങളെ കണ്ടെത്താൻ പറ്റില്ല. / Removed. Nobody can find you by number now.");
    } catch {
      setNote(rulesHint);
    } finally { setBusy(""); }
  }

  async function matchNumbers(rawNumbers: string[]) {
    if (!db) return;
    const capped = rawNumbers.slice(0, MAX_CONTACT_NUMBERS);
    const candidates = new Set<string>();
    for (const raw of capped) for (const c of phoneCandidates(raw)) candidates.add(c);
    if (!candidates.size) {
      setNote("ശരിയായ നമ്പറുകൾ കിട്ടിയില്ല. / No valid numbers found.");
      setMatches([]);
      return;
    }
    setBusy("find"); setNote(""); setMatches(null); setChecked(0);
    try {
      const hashes = await Promise.all([...candidates].map(phoneHash));
      const foundUids = new Set<string>();
      // Small batches so a big address book does not fire 500 reads at once.
      for (let i = 0; i < hashes.length; i += 25) {
        const batch = hashes.slice(i, i + 25);
        const snaps = await Promise.all(batch.map(h => getDoc(doc(db!, "phoneIndex", h)).catch(() => null)));
        for (const snap of snaps) {
          if (snap?.exists()) {
            const foundUid = String(snap.data().uid || "");
            if (foundUid && foundUid !== uid) foundUids.add(foundUid);
          }
        }
        setChecked(Math.min(i + 25, hashes.length));
      }
      const people: Match[] = [];
      for (const foundUid of foundUids) {
        const profile = await getDoc(doc(db, "users", foundUid)).catch(() => null);
        const data = profile?.exists() ? profile.data() : {};
        if (data.deactivated) continue;
        people.push({
          uid: foundUid,
          displayName: String(data.displayName || "ROCK CHAT user"),
          username: String(data.username || ""),
          photoURL: String(data.photoURL || ""),
        });
      }
      people.sort((a, b) => a.displayName.localeCompare(b.displayName));
      setMatches(people);
      if (!people.length) {
        setNote("ഈ നമ്പറുകളിൽ ആരും ROCK CHAT-ൽ number-find ON ചെയ്തിട്ടില്ല. സുഹൃത്തിനോട് Contacts-ൽ അവരുടെ നമ്പർ ചേർക്കാൻ പറയൂ, അല്ലെങ്കിൽ invite link അയക്കൂ. / Nobody in these numbers has turned on find-by-number yet. Ask your friend to add their number in Contacts, or send an invite link.");
      }
    } catch {
      setNote(rulesHint);
    } finally { setBusy(""); }
  }

  async function pickFromPhone() {
    const nav = navigator as ContactPickerNavigator;
    if (!nav.contacts?.select) return;
    try {
      // Telephone numbers only — names are not even requested.
      const picked = await nav.contacts.select(["tel"], { multiple: true });
      const numbers = picked.flatMap(c => c.tel || []);
      if (!numbers.length) { setNote("ഒരു contact-ഉം തിരഞ്ഞെടുത്തില്ല. / No contacts selected."); return; }
      await matchNumbers(numbers);
    } catch {
      setNote("Contact picker തുറന്നില്ല അല്ലെങ്കിൽ റദ്ദാക്കി. .vcf file അല്ലെങ്കിൽ paste ഉപയോഗിക്കാം. / The contact picker was cancelled or blocked. Use a .vcf file or paste numbers instead.");
    }
  }

  async function onVcfFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    await matchNumbers(parseVcfNumbers(text));
  }

  return (
    <section className="invite-card" aria-label="Find friends from phone contacts">
      <h3 className="inline-icon"><UserCheck size={16} aria-hidden="true" /> Phone contacts-ൽ നിന്ന് സുഹൃത്തുക്കളെ കണ്ടെത്തൂ · Find friends</h3>
      <p>
        നിങ്ങൾ tap ചെയ്യുമ്പോൾ മാത്രമേ contacts നോക്കൂ. പേരുകളോ നമ്പറുകളോ upload ചെയ്യില്ല —
        നമ്പർ ഈ phone-ൽ തന്നെ hash ആക്കി, hash മാത്രം match ചെയ്യാൻ അയക്കും. സ്വന്തം നമ്പർ
        ചേർത്ത് ON ചെയ്തവരെ മാത്രമേ കണ്ടെത്താൻ പറ്റൂ.
      </p>
      <p style={{ fontSize: 13 }}>
        <Lock size={13} aria-hidden="true" /> Honest limit: a phone-number hash can be guessed by trying
        likely numbers, and there is no SMS verification (that needs a paid service), so only add your
        number if you are comfortable being findable. Remove it any time below. Gmail is never shown.
      </p>

      <div style={{ display: "grid", gap: 8 }}>
        <strong style={{ fontSize: 14 }}>
          1) നിങ്ങളെ കണ്ടെത്താൻ അനുവദിക്കൂ · Let friends find you {myHash ? "— ON ✓" : "— OFF"}
        </strong>
        {!myHash && (
          <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input
              value={ownNumber}
              onChange={e => setOwnNumber(e.target.value)}
              placeholder="+91 98765 43210"
              inputMode="tel"
              autoComplete="tel"
              aria-label="Your phone number with country code"
              style={{ flex: 1, minWidth: 180, minHeight: 44, borderRadius: 12, padding: "0 12px" }}
            />
            <button type="button" className="send-btn" style={{ width: "auto", padding: "0 16px", fontWeight: 800 }} disabled={!!busy || !ownNumber.trim()} onClick={optIn}>
              {busy === "optin" ? "ചേർക്കുന്നു…" : "ON ചെയ്യൂ"}
            </button>
          </span>
        )}
        {myHash && (
          <button type="button" className="profile-btn inline-icon" style={{ justifySelf: "start" }} disabled={!!busy} onClick={optOut}>
            <Trash2 size={14} aria-hidden="true" /> {busy === "optout" ? "നീക്കുന്നു…" : "നമ്പർ നീക്കൂ · Remove my number"}
          </button>
        )}
      </div>

      <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
        <strong style={{ fontSize: 14 }}>2) സുഹൃത്തുക്കളെ തിരയൂ · Find your friends</strong>
        {pickerSupported ? (
          <button type="button" className="send-btn group-create-btn" disabled={!!busy} onClick={pickFromPhone}>
            <Search size={17} aria-hidden="true" /> {busy === "find" ? `തിരയുന്നു… ${checked}` : "Phone contacts തിരഞ്ഞെടുക്കൂ"}
          </button>
        ) : (
          <p style={{ fontSize: 13, margin: 0 }}>
            ഈ browser-ൽ contact picker ഇല്ല (Chrome Android-ൽ ഉണ്ട്). Contacts app-ൽ നിന്ന് .vcf
            export ചെയ്ത് ഇവിടെ തിരഞ്ഞെടുക്കൂ, അല്ലെങ്കിൽ നമ്പറുകൾ paste ചെയ്യൂ — രണ്ടും ഈ
            phone-ൽ തന്നെ വായിക്കും. / This browser has no contact picker (Chrome on Android does).
            Pick an exported .vcf file or paste numbers — both are read only on this device.
          </p>
        )}
        <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="profile-btn" disabled={!!busy} onClick={() => fileRef.current?.click()}>
            .vcf file തിരഞ്ഞെടുക്കൂ
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".vcf,text/vcard,text/x-vcard"
            style={{ display: "none" }}
            aria-label="Choose a .vcf contacts file"
            onChange={e => { void onVcfFile(e.target.files?.[0]); e.target.value = ""; }}
          />
        </span>
        <textarea
          value={paste}
          onChange={e => setPaste(e.target.value)}
          rows={3}
          placeholder={"+91 98765 43210\n+91 91234 56789"}
          aria-label="Paste phone numbers, one per line"
          style={{ borderRadius: 12, padding: 12 }}
        />
        <button
          type="button"
          className="profile-btn inline-icon"
          style={{ justifySelf: "start" }}
          disabled={!!busy || !paste.trim()}
          onClick={() => { void matchNumbers(parsePastedNumbers(paste)); }}
        >
          <Search size={14} aria-hidden="true" /> {busy === "find" ? `തിരയുന്നു… ${checked}` : "Paste ചെയ്ത നമ്പറുകൾ തിരയൂ"}
        </button>
      </div>

      {note && <p role="status" style={{ fontSize: 13 }}>{note}</p>}
      {matches && matches.length > 0 && (
        <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
          <strong style={{ fontSize: 14 }}>കിട്ടിയ സുഹൃത്തുക്കൾ · Found ({matches.length})</strong>
          {matches.map(m => (
            <span key={m.uid} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <button type="button" className="conversation" style={{ flex: 1, minWidth: 200 }} onClick={() => onOpenProfile(m.uid)}>
                <span className="avatar green">{m.displayName.slice(0, 2).toUpperCase()}</span>
                <span className="conversation-copy">
                  <strong>{m.displayName}</strong>
                  <span>{m.username ? `@${m.username}` : "ROCK CHAT"}</span>
                </span>
              </button>
              <button type="button" className="profile-btn inline-icon" onClick={() => onMessage(m.uid, m.displayName)}>
                <MessageCircle size={14} aria-hidden="true" /> Message
              </button>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
