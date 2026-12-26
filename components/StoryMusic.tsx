"use client";
import { useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { Music, Pause, Play, Search, Upload, Volume2, VolumeX, X } from "lucide-react";

export type StoryMusic = { title: string; artist: string; streamUrl: string; pageUrl: string };
type Track = StoryMusic & { id: string; duration: number };

// Story music picker: Jamendo search (free Creative Commons catalog via
// /api/music/search) + upload your own audio. Instagram/Malayalam film
// songs are label-licensed, so they are not offered.
export function StoryMusicPicker({ user, selected, onSelect, onUploadAudio }: {
  user: User;
  selected: StoryMusic | null;
  onSelect: (music: StoryMusic | null) => void;
  onUploadAudio: (file: File) => Promise<StoryMusic | null>;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [tracks, setTracks] = useState<Track[]>([]);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [previewId, setPreviewId] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => () => { audioRef.current?.pause(); audioRef.current = null; }, []);

  async function search(q: string) {
    setBusy(true); setMsg("");
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/music/search?q=${encodeURIComponent(q)}`, { headers: { authorization: `Bearer ${token}` } });
      const data = (await res.json().catch(() => ({}))) as { configured?: boolean; tracks?: Track[]; error?: string };
      setConfigured(data.configured !== false);
      setTracks(data.tracks || []);
      if (data.error) setMsg(data.error);
      else if (data.configured !== false && !(data.tracks || []).length) setMsg("പാട്ട് കിട്ടിയില്ല — വേറെ പേര് try ചെയ്യൂ / No songs found, try another search.");
    } catch {
      setMsg("Music search failed — വീണ്ടും try ചെയ്യൂ / try again.");
    } finally { setBusy(false); }
  }

  function preview(track: Track) {
    if (previewId === track.id) { audioRef.current?.pause(); setPreviewId(""); return; }
    if (!audioRef.current) audioRef.current = new Audio();
    const audio = audioRef.current;
    audio.onended = () => setPreviewId("");
    audio.onerror = () => { setPreviewId(""); setMsg("Preview play ചെയ്യാൻ പറ്റിയില്ല / Preview could not play."); };
    audio.src = track.streamUrl;
    audio.play().then(() => setPreviewId(track.id)).catch(() => { setPreviewId(""); setMsg("Preview play ചെയ്യാൻ പറ്റിയില്ല / Preview could not play."); });
  }

  if (selected) {
    return (
      <div className="story-music-selected" role="status">
        <span className="inline-icon"><Music size={15} aria-hidden="true" /> <strong>{selected.title}</strong> · {selected.artist}</span>
        <button type="button" className="profile-btn" onClick={() => { audioRef.current?.pause(); setPreviewId(""); onSelect(null); }}>
          <X size={15} aria-hidden="true" /> Music മാറ്റൂ / Remove
        </button>
      </div>
    );
  }
  return (
    <div className="story-music-picker">
      <button
        type="button"
        className="profile-btn profile-btn-wide"
        aria-expanded={open}
        onClick={() => { setOpen((v) => !v); if (!open && configured === null) void search(""); }}
      >
        <Music size={15} aria-hidden="true" />
        <span>Story-ക്ക് music ചേർക്കൂ · Add music</span>
      </button>
      {open && (
        <div className="story-music-drawer">
          {configured === false ? (
            <p style={{ color: "var(--muted)", lineHeight: 1.6, margin: 0 }}>
              Free music search setup ചെയ്തിട്ടില്ല. Owner: developer.jamendo.com-ൽ free client_id എടുത്ത് Vercel env-ൽ <b>JAMENDO_CLIENT_ID</b> ചേർക്കൂ.
              അതുവരെ നിങ്ങളുടെ സ്വന്തം audio file upload ചെയ്യാം. / Music search is not set up yet — upload your own audio below.
            </p>
          ) : (
            <>
              <span style={{ display: "flex", gap: 8 }}>
                <input
                  aria-label="Search story music"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") void search(query); }}
                  placeholder="പാട്ട് search ചെയ്യൂ… / Search songs"
                  style={{ flex: 1 }}
                />
                <button type="button" className="profile-btn" disabled={busy} onClick={() => void search(query)}>
                  {busy ? "…" : <><Search size={15} aria-hidden="true" /> Search</>}
                </button>
              </span>
              <div style={{ display: "grid", gap: 6, maxHeight: 260, overflowY: "auto" }}>
                {tracks.map((t) => (
                  <div key={t.id} className="story-music-row">
                    <button type="button" className="profile-btn" aria-label={previewId === t.id ? `Pause ${t.title}` : `Preview ${t.title}`} onClick={() => preview(t)}>
                      {previewId === t.id ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
                    </button>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <strong>{t.title}</strong><br />
                      <small style={{ color: "var(--muted)" }}>{t.artist}{t.duration ? ` · ${Math.floor(t.duration / 60)}:${String(t.duration % 60).padStart(2, "0")}` : ""}</small>
                    </span>
                    <button type="button" className="profile-btn" onClick={() => { audioRef.current?.pause(); setPreviewId(""); onSelect({ title: t.title, artist: t.artist, streamUrl: t.streamUrl, pageUrl: t.pageUrl }); }}>
                      Use
                    </button>
                  </div>
                ))}
              </div>
              <small style={{ color: "var(--muted)" }}>Free Creative Commons music via Jamendo — artist credit story-യിൽ കാണിക്കും.</small>
            </>
          )}
          {msg && <p role="status" style={{ color: "var(--muted)", margin: 0, lineHeight: 1.6 }}>{msg}</p>}
          <input
            ref={fileRef}
            type="file"
            accept="audio/*"
            style={{ display: "none" }}
            aria-label="Upload your own story music"
            onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = "";
              if (!f) return;
              setBusy(true); setMsg("");
              try { const music = await onUploadAudio(f); if (music) onSelect(music); }
              catch (err) { setMsg(err instanceof Error ? err.message : "Audio upload failed."); }
              finally { setBusy(false); }
            }}
          />
          <button type="button" className="profile-btn profile-btn-wide" disabled={busy} onClick={() => fileRef.current?.click()}>
            <Upload size={15} aria-hidden="true" />
            <span>എന്റെ audio upload ചെയ്യൂ · Upload my audio (free, 5 MB)</span>
          </button>
        </div>
      )}
    </div>
  );
}

// Plays the story's music while the story is open; stops on story change /
// close (unmount). Shows artist credit + Jamendo backlink, with mute toggle.
export function StoryMusicPlayer({ music, storyKey, resolveUrl }: {
  music: StoryMusic;
  storyKey: string;
  resolveUrl: (url: string) => Promise<string>;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [muted, setMuted] = useState(false);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const audio = new Audio();
    audio.loop = true;
    audioRef.current = audio;
    setBlocked(false);
    resolveUrl(music.streamUrl)
      .then((src) => { if (!cancelled && src) { audio.src = src; return audio.play(); } })
      .catch(() => { if (!cancelled) setBlocked(true); });
    return () => { cancelled = true; audio.pause(); audio.removeAttribute("src"); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyKey, music.streamUrl]);

  return (
    <div className="story-music-bar">
      <button
        type="button"
        className="story-music-mute"
        aria-label={blocked ? "Play story music" : muted ? "Unmute story music" : "Mute story music"}
        onClick={() => {
          const audio = audioRef.current; if (!audio) return;
          if (blocked || audio.paused) { audio.muted = false; setMuted(false); audio.play().then(() => setBlocked(false)).catch(() => setBlocked(true)); }
          else { audio.muted = !audio.muted; setMuted(audio.muted); }
        }}
      >
        {blocked ? <Play size={16} aria-hidden="true" /> : muted ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
      </button>
      <span className="story-music-credit">
        {blocked ? "Music കേൾക്കാൻ play തൊടൂ · " : ""}<strong>{music.title}</strong> · {music.artist}
        {music.pageUrl?.startsWith("https://") && <> · <a href={music.pageUrl} target="_blank" rel="noreferrer">Jamendo</a></>}
      </span>
    </div>
  );
}
