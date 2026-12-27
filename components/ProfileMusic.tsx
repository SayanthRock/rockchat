"use client";
import { useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { Music, Pause, Play, Trash2, X } from "lucide-react";
import { StoryMusicPicker, type StoryMusic } from "./StoryMusic";

// Profile music: the owner picks a song and their favourite part of it
// (start/end seconds, 3-60s). Visitors tap Play on the profile and hear
// only that part, looping. Copyright-safe sources only: Jamendo Creative
// Commons tracks (artist credit + backlink shown) or the owner's own
// uploaded audio after they confirm they own / may use it. Label-licensed
// film songs are never offered.
export type ProfileMusic = StoryMusic & {
  startSec: number;
  endSec: number;
  source: "jamendo" | "own";
};

export const PROFILE_MUSIC_MIN_SEC = 3;
export const PROFILE_MUSIC_MAX_SEC = 60;

export function clampProfileMusicTrim(start: number, end: number, duration: number) {
  const max = Number.isFinite(duration) && duration > 0 ? duration : 3600;
  let s = Math.max(0, Math.min(Math.floor(start) || 0, Math.max(0, max - PROFILE_MUSIC_MIN_SEC)));
  let e = Math.floor(end) || s + 30;
  e = Math.max(s + PROFILE_MUSIC_MIN_SEC, Math.min(e, s + PROFILE_MUSIC_MAX_SEC, max));
  if (e - s < PROFILE_MUSIC_MIN_SEC) s = Math.max(0, e - PROFILE_MUSIC_MIN_SEC);
  return { startSec: s, endSec: e };
}

function fmt(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function ProfileMusicPlayer({ music, resolveUrl }: {
  music: ProfileMusic;
  resolveUrl: (url: string) => Promise<string>;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => () => { audioRef.current?.pause(); audioRef.current = null; }, [music.streamUrl]);

  async function toggle() {
    try {
      if (!audioRef.current) {
        const audio = new Audio();
        audio.preload = "metadata";
        audio.ontimeupdate = () => {
          if (audio.currentTime >= music.endSec) audio.currentTime = music.startSec;
        };
        audio.onpause = () => setPlaying(false);
        audio.onplay = () => setPlaying(true);
        audio.onerror = () => { setPlaying(false); setError(true); };
        audio.src = await resolveUrl(music.streamUrl);
        audioRef.current = audio;
      }
      const audio = audioRef.current;
      if (playing) { audio.pause(); return; }
      setError(false);
      if (audio.currentTime < music.startSec || audio.currentTime >= music.endSec) {
        audio.currentTime = music.startSec;
      }
      await audio.play();
    } catch { setPlaying(false); setError(true); }
  }

  return (
    <div className="profile-music-bar" role="group" aria-label={`Profile music: ${music.title}`}>
      <button type="button" className="profile-music-play" onClick={toggle}
        aria-label={playing ? `Pause ${music.title}` : `Play favourite part of ${music.title}`}>
        {playing ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
      </button>
      <span className="profile-music-credit">
        <Music size={14} aria-hidden="true" /> <strong>{music.title}</strong> · {music.artist}
        <small>ഇഷ്ട ഭാഗം {fmt(music.startSec)}–{fmt(music.endSec)}
          {music.source === "jamendo" && music.pageUrl?.startsWith("https://") &&
            <> · <a href={music.pageUrl} target="_blank" rel="noreferrer">Jamendo</a></>}
        </small>
        {error && <small role="status">Play ചെയ്യാൻ പറ്റിയില്ല / Could not play.</small>}
      </span>
    </div>
  );
}

export function ProfileMusicEditor({ user, current, resolveUrl, onUploadAudio, onSave, onRemove }: {
  user: User;
  current: ProfileMusic | null;
  resolveUrl: (url: string) => Promise<string>;
  onUploadAudio: (file: File) => Promise<StoryMusic | null>;
  onSave: (music: ProfileMusic) => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const [picked, setPicked] = useState<(StoryMusic & { source: "jamendo" | "own" }) | null>(null);
  const [rights, setRights] = useState(false);
  const [duration, setDuration] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(30);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => { audioRef.current?.pause(); audioRef.current = null; }, []);

  async function choose(music: StoryMusic | null, source: "jamendo" | "own") {
    audioRef.current?.pause(); setPreviewing(false);
    if (!music) { setPicked(null); return; }
    setPicked({ ...music, source });
    setDuration(0); setStart(0); setEnd(30); setMsg("");
    try {
      const audio = new Audio();
      audio.preload = "metadata";
      audio.src = await resolveUrl(music.streamUrl);
      audioRef.current = audio;
      await new Promise<void>((resolve) => {
        audio.onloadedmetadata = () => resolve();
        audio.onerror = () => resolve();
        setTimeout(resolve, 8000);
      });
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        const d = Math.floor(audio.duration);
        setDuration(d);
        const t = clampProfileMusicTrim(0, Math.min(30, d), d);
        setStart(t.startSec); setEnd(t.endSec);
      }
    } catch { /* duration unknown: sliders still bounded by rules */ }
  }

  async function preview() {
    const audio = audioRef.current;
    if (!audio || !picked) return;
    if (previewing) { audio.pause(); setPreviewing(false); return; }
    const t = clampProfileMusicTrim(start, end, duration || end);
    audio.ontimeupdate = () => { if (audio.currentTime >= t.endSec) audio.currentTime = t.startSec; };
    audio.onpause = () => setPreviewing(false);
    audio.currentTime = t.startSec;
    try { await audio.play(); setPreviewing(true); }
    catch { setMsg("Preview play ചെയ്യാൻ പറ്റിയില്ല / Preview could not play."); }
  }

  const maxSec = duration > 0 ? duration : 600;
  const trim = clampProfileMusicTrim(start, end, duration || end);

  return (
    <div className="profile-music-editor">
      <p className="profile-note">
        Profile-ൽ നിങ്ങളുടെ ഇഷ്ട പാട്ടിന്റെ ഇഷ്ട ഭാഗം വെക്കാം. Free Creative Commons പാട്ടുകളോ,
        നിങ്ങൾക്ക് അവകാശമുള്ള സ്വന്തം audio-യോ മാത്രം. / Add your favourite part of a song
        to your profile — free Creative Commons tracks or your own audio only.
      </p>
      {current && !picked && (
        <>
          <ProfileMusicPlayer music={current} resolveUrl={resolveUrl} />
          <button type="button" className="profile-btn inline-icon" disabled={busy}
            onClick={async () => { setBusy(true); try { await onRemove(); } finally { setBusy(false); } }}>
            <Trash2 size={15} aria-hidden="true" /> Profile music നീക്കൂ · Remove
          </button>
        </>
      )}
      <label className="profile-music-rights">
        <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
        <span>സ്വന്തം audio upload ചെയ്യുമ്പോൾ: ഈ audio ഉപയോഗിക്കാൻ എനിക്ക് അവകാശമുണ്ട്. /
          For my own upload: I own this audio or have permission to use it.</span>
      </label>
      <StoryMusicPicker
        user={user}
        selected={picked}
        onSelect={(m) => void choose(m, m && m.pageUrl ? "jamendo" : "own")}
        onUploadAudio={async (file) => {
          if (!rights) throw new Error("ആദ്യം അവകാശം ഉറപ്പാക്കുന്ന box tick ചെയ്യൂ / Tick the rights box first.");
          const music = await onUploadAudio(file);
          if (music) await choose(music, "own");
          return null; // editor already holds it; avoid picker re-select as jamendo
        }}
      />
      {picked && (
        <div className="profile-music-trim">
          <strong className="inline-icon"><Music size={15} aria-hidden="true" /> {picked.title} · {picked.artist}</strong>
          <label>തുടക്കം / Start: {fmt(trim.startSec)}
            <input type="range" aria-label="Favourite part start seconds" min={0} max={Math.max(0, maxSec - PROFILE_MUSIC_MIN_SEC)}
              value={trim.startSec} onChange={(e) => { const v = Number(e.target.value); setStart(v); if (end < v + PROFILE_MUSIC_MIN_SEC) setEnd(v + PROFILE_MUSIC_MIN_SEC); }} />
          </label>
          <label>അവസാനം / End: {fmt(trim.endSec)} ({trim.endSec - trim.startSec}s)
            <input type="range" aria-label="Favourite part end seconds" min={PROFILE_MUSIC_MIN_SEC} max={maxSec}
              value={trim.endSec} onChange={(e) => setEnd(Number(e.target.value))} />
          </label>
          <span className="invite-share-row">
            <button type="button" className="profile-btn inline-icon" onClick={preview}>
              {previewing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
              {previewing ? "Pause" : "ഇഷ്ട ഭാഗം കേൾക്കൂ · Preview part"}
            </button>
            <button type="button" className="profile-btn profile-btn-primary" disabled={busy}
              onClick={async () => {
                setBusy(true); setMsg("");
                try {
                  await onSave({ ...picked, ...trim });
                  audioRef.current?.pause(); setPreviewing(false); setPicked(null);
                  setMsg("Profile music set ചെയ്തു / Saved.");
                } catch (err) { setMsg(err instanceof Error ? err.message : "Save failed."); }
                finally { setBusy(false); }
              }}>
              Save profile music
            </button>
            <button type="button" className="profile-btn inline-icon" disabled={busy}
              onClick={() => { audioRef.current?.pause(); setPreviewing(false); setPicked(null); }}>
              <X size={15} aria-hidden="true" /> Cancel
            </button>
          </span>
        </div>
      )}
      {msg && <p role="status" className="profile-note">{msg}</p>}
    </div>
  );
}
