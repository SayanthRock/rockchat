"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Aperture,
  Archive,
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpCircle,
  ArrowUpRight,
  BadgeCheck,
  Ban,
  Bookmark,
  BarChart3,
  Bell,
  Bot,
  CalendarClock,
  Camera,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Cake,
  Copy,
  Crown,
  CornerUpRight,
  Dices,
  Download,
  Eye,
  EyeOff,
  FileText,
  Flag,
  Flame,
  Forward,
  Globe,
  Headphones,
  Heart,
  History,
  Home as HomeIcon,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  LifeBuoy,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Mic,
  MicOff,
  Music,
  MoreHorizontal,
  MoreVertical,
  Palette,
  Paperclip,
  Pencil,
  Phone,
  PhoneOff,
  PictureInPicture2,
  Pin,
  Plus,
  QrCode,
  RefreshCw,
  Reply,
  Search,
  Send,
  Settings,
  ShieldAlert,
  Share2,
  ShieldCheck,
  Sparkles,
  Smartphone,
  Smile,
  Square,
  Star,
  Timer,
  Trash2,
  Type,
  User as UserIcon,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import RockAi from "../components/RockAi";
import { applyUiLanguage } from "../lib/ui-language";
import GroupCall from "../components/GroupCall";
import GroupEvents from "../components/GroupEvents";
import IosCallScreen from "../components/IosCallScreen";
import RockExtras from "../components/RockExtras";
import DownloadApp from "../components/DownloadApp";
import RockAiAvatar from "../components/RockAiAvatar";
import TeamSupport from "../components/TeamSupport";
import Communities from "../components/Communities";
import { rockConfirm, rockPrompt } from "../components/RockDialog";
import StoryZoom from "../components/StoryZoom";
import ZapCamera from "../components/ZapCamera";
import RecentMedia from "../components/RecentMedia";
import { StoryMusicPicker, StoryMusicPlayer, type StoryMusic } from "../components/StoryMusic";
import { ProfileMusicEditor, ProfileMusicPlayer, type ProfileMusic } from "../components/ProfileMusic";
import { SettingsVersion } from "../components/UpdateBanner";
import { APP_VERSION } from "../lib/version";
import { trackEvent } from "@/lib/analytics";
import { unregisterWebPush } from "@/lib/push";

import { onAuthStateChanged, signInWithPopup, signInWithRedirect, getRedirectResult, signInWithCredential, GoogleAuthProvider, signOut, updateProfile, type User } from "firebase/auth";
import { addDoc, arrayRemove, arrayUnion, collection, count, deleteDoc, deleteField, doc, getAggregateFromServer, increment, getDoc, getDocs, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, sum, Timestamp, updateDoc, where, writeBatch, type DocumentData } from "firebase/firestore";
import { ref, uploadBytesResumable, getDownloadURL } from "firebase/storage";
import { app, auth, db, storage, firebaseConfigured, firebaseConfig, googleProvider, missingConfig, vapidKey } from "../lib/firebase";
import { applyBitrateCaps, fetchIceServers, preferVideoCodecs, startRelayStats, startAdaptiveQuality, tuneReceiver, holdWakeLock, tunedDescription, getMediaWithFallback, audioConstraints as cqAudioConstraints } from "../lib/ice";
import { videoConstraintLadder } from "../lib/call-quality";
import { estimateChunkCount, estimateUploadQuota, formatMb, MAX_UPLOAD_CHUNKS, SPARK_DAILY_WRITE_LIMIT } from "../lib/upload-guard";
import { enterSmallestPip } from "../lib/pip";
import { playEndCallSound, playNetworkPing, startCallingTone, startRingtone, stopCallLoop, unlockCallAudio } from "../lib/call-sounds";
import { applySpeakerToMedia } from "../lib/call-audio";
import {
  CURATED_ACCENTS,
  DEFAULT_DARK_PRESET,
  THEME_PRESETS,
  applyThemeToDocument,
  resolveActivePreset,
  resolveThemeMode,
  type ThemePreset,
  type ThemePresetId,
} from "../lib/themes";

type Attachment = { name: string; url: string; type: string; size: number; path: string; sticker?: boolean };
type UploadContext = { kind: "room"; roomId: string } | { kind: "profile" } | { kind: "feed" } | { kind: "story"; closeOnly: boolean; audience: string[] };
// Feed quick emoji reply: one tap posts that emoji as a real comment.
const FEED_QUICK_EMOJIS = ["❤️", "😂", "🔥", "👏", "😮", "😢", "🙏", "👍"];
const FREE_UPLOAD_MAX = 5 * 1024 * 1024; // Firestore rules cap for free chunked uploads
const STORAGE_UPLOAD_MAX = 25 * 1024 * 1024; // Firebase Storage rules cap (needs Blaze)
const UPLOAD_CHUNK_CHARS = 700000; // keep in sync with lib/upload-guard.ts + firestore.rules
const uploadCache = new Map<string, Promise<{ url: string; type: string; name: string }>>();
// In-flight free uploads by content hash + context: a double-tap or retry
// of the same file reuses the running upload instead of writing every
// chunk twice. Context is part of the key because read permission is tied
// to the room/story, so the same file in another room still uploads fresh.
const inFlightUploads = new Map<string, Promise<Attachment>>();
function firestoreUploadId(url?: string) { return url?.startsWith("firestore-upload:") ? url.slice("firestore-upload:".length) : ""; }
function uploadDayKey(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
async function resolveUpload(url: string): Promise<{ url: string; type: string; name: string }> {
  const id = firestoreUploadId(url);
  if (!id) return { url, type: /\.(mp4|webm|mov)(\?|$)/i.test(url) ? "video/mp4" : "image/jpeg", name: "file" };
  const cached = uploadCache.get(id); if (cached) return cached;
  const task = (async () => {
    if (!db) throw new Error("Firebase not configured");
    const metaSnap = await getDoc(doc(db, "uploads", id));
    if (!metaSnap.exists()) throw new Error("Upload not found");
    const meta = metaSnap.data() as { type?: string; name?: string; chunkCount?: number };
    const chunkSnap = await getDocs(query(collection(db, "uploads", id, "chunks"), orderBy("index", "asc")));
    const chunks = chunkSnap.docs.map(d => d.data() as { index: number; data: string }).sort((a, b) => a.index - b.index);
    if (!chunks.length || chunks.length !== meta.chunkCount) throw new Error("Upload is incomplete");
    const parts: Uint8Array[] = [];
    for (const chunk of chunks) { const bin = atob(chunk.data); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); parts.push(bytes); }
    const blob = new Blob(parts as BlobPart[], { type: meta.type || "application/octet-stream" });
    return { url: URL.createObjectURL(blob), type: meta.type || blob.type, name: meta.name || "file" };
  })();
  uploadCache.set(id, task);
  task.catch(() => uploadCache.delete(id));
  return task;
}

async function deleteFirestoreUpload(url?: string) {
  const id = firestoreUploadId(url);
  if (!id || !db) return;
  try {
    const metaSnap = await getDoc(doc(db, "uploads", id));
    const count = metaSnap.exists() ? Number((metaSnap.data() as { chunkCount?: number }).chunkCount || 0) : 0;
    for (let i = 0; i < count; i++) await deleteDoc(doc(db, "uploads", id, "chunks", String(i).padStart(2, "0"))).catch(() => {});
    await deleteDoc(doc(db, "uploads", id)).catch(() => {});
    uploadCache.delete(id);
  } catch { /* best-effort quota cleanup */ }
}
function useResolvedUpload(url?: string) {
  const [resolved, setResolved] = useState<{ url: string; type: string; name: string } | null | "error">(url && !firestoreUploadId(url) ? { url, type: /\.(mp4|webm|mov)(\?|$)/i.test(url) ? "video/mp4" : "image/jpeg", name: "file" } : null);
  useEffect(() => { let live = true; if (!url) { setResolved(null); return; } setResolved(firestoreUploadId(url) ? null : { url, type: /\.(mp4|webm|mov)(\?|$)/i.test(url) ? "video/mp4" : "image/jpeg", name: "file" }); resolveUpload(url).then(r => { if (live) setResolved(r); }).catch(() => { if (live) setResolved("error"); }); return () => { live = false; }; }, [url]);
  return resolved;
}
function RockLogo({ size = 48 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="ROCK CHAT logo" style={{ flex: "none", display: "block" }}>
 <defs><linearGradient id="rock-logo-g" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse"><stop stopColor="#00c853" /><stop offset=".55" stopColor="#00bfa5" /><stop offset="1" stopColor="#2979ff" /></linearGradient></defs>
 <rect width="64" height="64" rx="18" fill="url(#rock-logo-g)" />
 <path d="M13 12h38a6 6 0 0 1 6 6v22a6 6 0 0 1-6 6H31l-12 10v-10h-6a6 6 0 0 1-6-6V18a6 6 0 0 1 6-6z" fill="#fff" />
 <path d="M24 40V22h9.5a7 7 0 0 1 2.6 13.5L41 40h-6.2l-4.2-4H29v4h-5zm5-8.2h4.2a2.9 2.9 0 1 0 0-5.8H29v5.8z" fill="#00897b" />
 <circle cx="50" cy="14" r="5" fill="#00e676" stroke="#fff" strokeWidth="2.5" />
 </svg>;
}
// ROCK CHAT Lobby logo: a globe with an orbit ring and a chat bubble —
// everyone, everywhere, talking together. Same artwork as /lobby.svg,
// which roomPhoto() returns for the Lobby so every avatar shows it.
function LobbyLogo({ size = 48 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="ROCK CHAT Lobby logo" style={{ flex: "none", display: "block", borderRadius: "50%" }}>
 <defs><linearGradient id="lobby-logo-g" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse"><stop stopColor="#00c853" /><stop offset=".55" stopColor="#00bfa5" /><stop offset="1" stopColor="#2979ff" /></linearGradient></defs>
 <rect width="64" height="64" fill="url(#lobby-logo-g)" />
 <circle cx="29" cy="29" r="17" fill="#ffffff" fillOpacity=".16" stroke="#fff" strokeWidth="3" />
 <ellipse cx="29" cy="29" rx="8" ry="17" fill="none" stroke="#fff" strokeWidth="2.4" />
 <path d="M13.5 22h31M13.5 36h31" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
 <ellipse cx="29" cy="29" rx="25" ry="10" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="2" transform="rotate(-18 29 29)" />
 <circle cx="52" cy="19" r="3.4" fill="#fff" />
 <path d="M37 42h15a5 5 0 0 1 5 5v5a5 5 0 0 1-5 5h-7l-6 5v-5h-2a5 5 0 0 1-5-5v-5a5 5 0 0 1 5-5z" fill="#fff" />
 <circle cx="39" cy="49.5" r="2.2" fill="#00897b" /><circle cx="45" cy="49.5" r="2.2" fill="#00bfa5" /><circle cx="51" cy="49.5" r="2.2" fill="#2979ff" />
 </svg>;
}
function Avatar({ name, photo, className = "avatar blue", online, badge, frame }: { name: string; photo?: string; className?: string; online?: boolean; badge?: React.ReactNode; frame?: string }) {
  const resolvedRaw = useResolvedUpload(photo);
  const resolved = resolvedRaw === "error" ? null : resolvedRaw;
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [resolved?.url]);
  return <span className={`${className}${frame && frame !== "none" ? ` avatar-frame frame-${frame}` : ""}`}>{resolved?.url && !failed ? <img src={resolved.url} alt={name || "Profile photo"} referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : (name || "U").slice(0, 2).toUpperCase()}{online && <i />}{badge}</span>;
}
function VerifiedBadge({ verified }: { verified?: boolean }) {
  if (!verified) return null;
  return <span className="verified-badge" title="Verified by ROCK CHAT Admin / Admin സ്ഥിരീകരിച്ച അക്കൗണ്ട്" aria-label="Verified account"><BadgeCheck size={19} fill="currentColor" stroke="#fff" aria-hidden="true" /></span>;
}
function PreviewText({ text }: { text: string }) {
  const clean = (text || "").replace(/^\s*🔒\s*/, "");
  if (/^Encrypted message\b/.test(clean) || text === "🔒") return <span className="preview-lock"><Lock size={12} aria-hidden="true" /> {clean || "Encrypted message"}</span>;
  return <>{text}</>;
}
function ResolvedMedia({ url, alt, thumb = false, cover = false }: { url: string; alt: string; thumb?: boolean; cover?: boolean }) {
  const resolved = useResolvedUpload(url);
  if (resolved === "error") return <span className="inline-icon" style={{ color: "var(--muted)", fontSize: 12 }}><AlertCircle size={13} aria-hidden="true" /> Media unavailable / മീഡിയ ലഭ്യമല്ല</span>;
  if (!resolved) return <span style={{ color: "var(--muted)", fontSize: 12 }}>Loading media…</span>;
  return resolved.type.startsWith("video/") ? <video src={resolved.url} controls={!thumb} muted={thumb} playsInline preload="metadata" className={thumb ? "story-thumb-media" : undefined} style={{ maxWidth: "100%", borderRadius: 12 }} /> : <img src={resolved.url} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" className={thumb ? "story-thumb-media" : undefined} style={cover ? { width: "100%", height: "100%", objectFit: "cover", display: "block" } : { maxWidth: "100%", borderRadius: 12 }} />;
}
function VoiceBubble({ attachment, senderName, senderPhoto, senderFrame, mine }: { attachment: Attachment; senderName: string; senderPhoto?: string; senderFrame?: string; mine: boolean }) {
  const resolvedRaw = useResolvedUpload(attachment.url);
  const resolved = resolvedRaw === "error" ? null : resolvedRaw;
  const audioRef = useRef<HTMLAudioElement>(null);
  const [speed, setSpeed] = useState(() => { try { const v = Number(localStorage.getItem("rockchat-voice-speed") || 1); return [0.5, 1, 1.5, 2].includes(v) ? v : 1; } catch { return 1; } });
  const [playing, setPlaying] = useState(false);
  const cycleSpeed = () => { const speeds = [0.5, 1, 1.5, 2]; const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length]; setSpeed(next); try { localStorage.setItem("rockchat-voice-speed", String(next)); } catch {} if (audioRef.current) audioRef.current.playbackRate = next; };
  if (resolvedRaw === "error") return <span className="inline-icon" style={{ color: "var(--muted)", fontSize: 12 }}><AlertCircle size={13} aria-hidden="true" /> Voice note unavailable / ലഭ്യമല്ല</span>;
  return <div className={`voice-bubble ${mine ? "voice-mine" : "voice-other"}`}>
    {!mine && <Avatar name={senderName} photo={senderPhoto} className="avatar tiny blue voice-avatar" frame={senderFrame} />}
    <span className="voice-controls">
      <button type="button" className="voice-play" aria-label={playing ? "Pause voice note" : "Play voice note"} disabled={!resolved} onClick={() => { const a = audioRef.current; if (!a) return; a.playbackRate = speed; if (a.paused) void a.play().catch(() => {}); else a.pause(); }}>{playing ? "❚❚" : "▶"}</button>
      <span className="voice-wave" aria-hidden="true">{[8, 14, 20, 12, 18, 10, 16, 22, 13, 9, 15, 11].map((h, i) => <i key={i} style={{ height: h }} />)}</span>
      <button type="button" className="voice-speed" aria-label={`Voice playback speed ${speed}x, tap to change`} title="Playback speed / വേഗത" onClick={cycleSpeed}>{speed}×</button>
      {resolved && <audio ref={audioRef} src={resolved.url} preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onLoadedMetadata={e => { e.currentTarget.playbackRate = speed; }} style={{ display: "none" }} />}
      {!resolved && <span style={{ fontSize: 12 }}>Loading voice…</span>}
    </span>
    {mine && <Avatar name={senderName} photo={senderPhoto} className="avatar tiny blue voice-avatar" frame={senderFrame} />}
  </div>;
}
function AttachmentView({ attachment, viewOnce = false, senderName = "User", senderPhoto, senderFrame, mine = false }: { attachment: Attachment; viewOnce?: boolean; senderName?: string; senderPhoto?: string; senderFrame?: string; mine?: boolean }) {
  const resolvedRaw = useResolvedUpload(attachment.url);
  const resolved = resolvedRaw === "error" ? null : resolvedRaw;
  if (resolvedRaw === "error") return <span className="inline-icon" style={{ color: "var(--muted)", fontSize: 12 }}><AlertCircle size={13} aria-hidden="true" /> {attachment.name} — unavailable / ലഭ്യമല്ല</span>;
  return <div style={{ display: "grid", gap: 6 }}>
    {attachment.type.startsWith("image/") && (resolved ? <img src={resolved.url} alt={attachment.name} referrerPolicy="no-referrer" style={attachment.sticker ? { width: 180, maxWidth: "70vw", height: "auto", borderRadius: 18, display: "block" } : { maxWidth: "100%", borderRadius: 12 }} /> : <span>Loading image…</span>)}
    {attachment.type.startsWith("video/") && (resolved ? <video src={resolved.url} controls style={{ maxWidth: "100%", borderRadius: 12 }} /> : <span>Loading video…</span>)}
    {attachment.type.startsWith("audio/") && <VoiceBubble attachment={attachment} senderName={senderName} senderPhoto={senderPhoto} senderFrame={senderFrame} mine={mine} />}
    {!attachment.sticker && !viewOnce && !attachment.type.startsWith("audio/") && (resolved ? <a href={resolved.url} target="_blank" rel="noreferrer" download={attachment.name} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><FileText size={15} /> {attachment.name} ({(attachment.size / 1024 / 1024).toFixed(2)} MB) <Download size={15} /></a> : <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><FileText size={15} /> {attachment.name} ({(attachment.size / 1024 / 1024).toFixed(2)} MB)</span>)}
 </div>;
}
// Some Android pickers return an empty MIME type; infer from extension.
function fileTypeOf(file: File): string {
  if (file.type) return file.type;
  const ext: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", heic: "image/heic", heif: "image/heif", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg", wav: "audio/wav", pdf: "application/pdf", txt: "text/plain", zip: "application/zip" };
  return ext[file.name.split(".").pop()?.toLowerCase() || ""] || "";
}
async function compressImage(file: File, maxSide: number, square = false, quality = 0.92): Promise<Blob> {
  const type = fileTypeOf(file);
  if (!type.startsWith("image/") || type === "image/gif") return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = square ? maxSide : Math.max(1, Math.round(bitmap.width * scale));
  const h = square ? maxSide : Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d"); if (!ctx) return file;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, h); // transparent PNG -> white, not black JPEG
  if (square) { const side = Math.min(bitmap.width, bitmap.height); ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, w, h); }
  else ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b || file), "image/jpeg", quality));
}
// Stepped photo compression: keep full quality for normal photos, but if
// the result is still large, step down before upload. Every ~525 KB saved
// is one less Firestore chunk write now and one less read per viewer, so
// this directly protects the free daily quota. Compression always runs
// (never upload the original), which also strips EXIF/GPS metadata.
const PHOTO_SOFT_TARGET = 1536 * 1024; // 1.5 MB, about 3 chunks
async function preparePhoto(file: File): Promise<Blob> {
  let prepared = await compressImage(file, 1920);
  if (prepared.size > PHOTO_SOFT_TARGET) {
    const smaller = await compressImage(file, 1600, false, 0.85);
    if (smaller.size < prepared.size) prepared = smaller;
  }
  if (prepared.size > FREE_UPLOAD_MAX) {
    const smallest = await compressImage(file, 1024, false, 0.85);
    if (smallest.size < prepared.size) prepared = smallest;
  }
  return prepared;
}
const STORAGE_UNAVAILABLE_MSG = " Free upload 5 MB വരെ work ചെയ്യും / Free uploads work up to 5 MB. 5–25 MB file-ന് Firebase Storage (Blaze) വേണം, പരമാവധി 25 MB / Files over 5 MB need Firebase Storage (Blaze), maximum 25 MB.";
function friendlyStorageError(e: unknown): string {
  const code = (e as { code?: string })?.code || "";
  if (code.includes("quota")) return " Storage full ആണ് / Storage quota is full. Text messages still work — owner, please check Firebase Storage usage.";
  if (code.includes("canceled")) return "Upload cancelled / Upload നിർത്തി.";
  if (code.includes("unauthenticated")) return "Login വീണ്ടും ചെയ്യൂ / Please log in again, then try the upload.";
  if (code.includes("permission-denied")) return " Upload ചെയ്യാൻ പറ്റിയില്ല / Upload failed — വീണ്ടും ശ്രമിക്കൂ · Please retry.";
  return STORAGE_UNAVAILABLE_MSG;
}

// ---- End-to-end encryption for 1-1 DM text (WebCrypto ECDH P-256 + AES-GCM).
// Private key stays on this device (localStorage, per account); only the
// public key is published on the public profile. Firestore stores ciphertext.
type E2eeBlob = { v: number; iv: string; ct: string };
const b64 = (buf: ArrayBuffer | Uint8Array) => { const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf); let out = ""; bytes.forEach(b => { out += String.fromCharCode(b); }); return btoa(out); };
const unb64 = (str: string) => Uint8Array.from(atob(str), c => c.charCodeAt(0));
type E2eeKeys = { priv: JsonWebKey; pub: JsonWebKey; persisted?: boolean };
const validE2eeKeys = (k: unknown): k is E2eeKeys => { const v = k as E2eeKeys | null; return !!v?.priv?.d && !!v.pub?.x && !!v.pub?.y && v.priv.x === v.pub.x && v.priv.y === v.pub.y; };
function e2eeHistory(uid: string): E2eeKeys[] { try { const v = JSON.parse(localStorage.getItem(`rock-e2ee-history-${uid}`) || "[]"); return Array.isArray(v) ? v.filter(validE2eeKeys).slice(0, 10) : []; } catch { return []; } }
function archiveE2eeKeys(uid: string, keys: E2eeKeys) { if (!validE2eeKeys(keys)) return; try { const hist = e2eeHistory(uid).filter(k => k.pub.x !== keys.pub.x || k.pub.y !== keys.pub.y); localStorage.setItem(`rock-e2ee-history-${uid}`, JSON.stringify([{ priv: keys.priv, pub: keys.pub }, ...hist].slice(0, 10))); } catch {} }
// Peer public keys seen on this device, newest first. If either side's key
// rotates (new phone/browser/domain), old messages can still decrypt when
// this device kept the matching old private key + the peer's old public key.
function peerPubHistory(uid: string, peerUid: string, current?: JsonWebKey): JsonWebKey[] {
  const storeKey = `rock-e2ee-peer-${uid}-${peerUid}`;
  let list: JsonWebKey[] = [];
  try { const v = JSON.parse(localStorage.getItem(storeKey) || "[]"); if (Array.isArray(v)) list = v.filter((k: JsonWebKey) => k?.x && k?.y); } catch {}
  if (current?.x && current?.y && !list.some(k => k.x === current.x && k.y === current.y)) { list = [current, ...list].slice(0, 6); try { localStorage.setItem(storeKey, JSON.stringify(list)); } catch {} }
  return list.length ? list : current ? [current] : [];
}
const ownKeysCache = new Map<string, Promise<E2eeKeys>>();
function ownE2eeKeys(uid: string): Promise<E2eeKeys> {
  if (!ownKeysCache.has(uid)) ownKeysCache.set(uid, (async () => {
    const storeKey = `rock-e2ee-${uid}`;
    try { const saved = JSON.parse(localStorage.getItem(storeKey) || "null"); if (validE2eeKeys(saved)) return { ...saved, persisted: true }; if (saved?.priv?.d && saved?.priv?.x && saved?.priv?.y) archiveE2eeKeys(uid, { priv: saved.priv, pub: { kty: "EC", crv: "P-256", x: saved.priv.x, y: saved.priv.y } }); } catch {}
    const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
    const keys: E2eeKeys = { priv: await crypto.subtle.exportKey("jwk", pair.privateKey), pub: await crypto.subtle.exportKey("jwk", pair.publicKey) };
    // Only publish/use a new key if it truly persisted; an ephemeral key
    // (storage blocked/full) would make new messages undecryptable later.
    try { localStorage.setItem(storeKey, JSON.stringify(keys)); keys.persisted = validE2eeKeys(JSON.parse(localStorage.getItem(storeKey) || "null")); } catch { keys.persisted = false; }
    return keys;
  })());
  return ownKeysCache.get(uid)!;
}
const e2eeKeyCache = new Map<string, Promise<CryptoKey>>();
function sharedE2eeKey(uid: string, peerPub: JsonWebKey, priv?: JsonWebKey): Promise<CryptoKey> {
  const cacheKey = `${uid}:${priv?.x || "current"}:${peerPub.x}:${peerPub.y}`;
  if (!e2eeKeyCache.has(cacheKey)) e2eeKeyCache.set(cacheKey, (async () => {
    const privateJwk = priv || (await ownE2eeKeys(uid)).priv;
    const privateKey = await crypto.subtle.importKey("jwk", privateJwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveKey"]);
    const publicKey = await crypto.subtle.importKey("jwk", peerPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
    return crypto.subtle.deriveKey({ name: "ECDH", public: publicKey }, privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  })());
  return e2eeKeyCache.get(cacheKey)!;
}
async function encryptDmText(uid: string, peerPub: JsonWebKey, text: string): Promise<E2eeBlob> {
  const own = await ownE2eeKeys(uid);
  if (!own.persisted) throw new Error(" Browser storage blocked ആണ് — encrypted message അയച്ചില്ല, അല്ലെങ്കിൽ പിന്നീട് വായിക്കാൻ പറ്റില്ല. / Browser storage is blocked, so the encrypted message was not sent (it would be unreadable later). Allow site storage and retry.");
  const key = await sharedE2eeKey(uid, peerPub);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text));
  return { v: 1, iv: b64(iv), ct: b64(ct) };
}
async function decryptDmText(uid: string, peerUid: string, peerPub: JsonWebKey, blob: E2eeBlob): Promise<string> {
  const own = await ownE2eeKeys(uid);
  const privs = [own.priv, ...e2eeHistory(uid).map(k => k.priv)];
  const pubs = peerPubHistory(uid, peerUid, peerPub);
  let lastError: unknown = null;
  for (const priv of privs) for (const pub of pubs) {
    try { const key = await sharedE2eeKey(uid, pub, priv); const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(blob.iv) }, key, unb64(blob.ct)); return new TextDecoder().decode(plain); }
    catch (e) { lastError = e; }
  }
  throw lastError instanceof Error ? lastError : new Error("cannot decrypt");
}
// Passphrase-encrypted key backup: export on this device, restore on a new
// phone/browser so older encrypted DMs stay readable. The backup code is
// useless without the passphrase (PBKDF2 + AES-GCM); never send it to anyone.
async function backupKeyFromPassphrase(passphrase: string, salt: BufferSource): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 210000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function exportE2eeBackup(uid: string, passphrase: string): Promise<string> {
  const keys = await ownE2eeKeys(uid);
  const payload = { current: { priv: keys.priv, pub: keys.pub }, history: e2eeHistory(uid) };
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await backupKeyFromPassphrase(passphrase, salt);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(payload)));
  return b64(new TextEncoder().encode(JSON.stringify({ v: 2, salt: b64(salt), iv: b64(iv), ct: b64(ct) })));
}
async function importE2eeBackup(uid: string, passphrase: string, code: string): Promise<JsonWebKey> {
  const data = JSON.parse(new TextDecoder().decode(unb64(code.trim()))) as { v?: number; salt: string; iv: string; ct: string };
  if ((data.v !== 1 && data.v !== 2) || !data.salt || !data.iv || !data.ct) throw new Error("Backup code ശരിയല്ല / That backup code is not valid.");
  const key = await backupKeyFromPassphrase(passphrase, unb64(data.salt));
  let plain: ArrayBuffer;
  try { plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(data.iv) }, key, unb64(data.ct)); }
  catch { throw new Error("Passphrase അല്ലെങ്കിൽ backup code തെറ്റാണ് / Wrong passphrase or backup code."); }
  const parsed = JSON.parse(new TextDecoder().decode(plain)) as E2eeKeys & { current?: E2eeKeys; history?: E2eeKeys[] };
  const keys = parsed.current || parsed;
  if (!validE2eeKeys(keys)) throw new Error("Backup code ശരിയല്ല / That backup code is not valid.");
  try { const prev = JSON.parse(localStorage.getItem(`rock-e2ee-${uid}`) || "null"); if (validE2eeKeys(prev) && prev.pub.x !== keys.pub.x) archiveE2eeKeys(uid, prev); } catch {}
  (parsed.history || []).forEach(k => archiveE2eeKeys(uid, k));
  localStorage.setItem(`rock-e2ee-${uid}`, JSON.stringify({ priv: keys.priv, pub: keys.pub }));
  ownKeysCache.delete(uid);
  [...e2eeKeyCache.keys()].filter(k => k.startsWith(`${uid}:`)).forEach(k => e2eeKeyCache.delete(k));
  return keys.pub;
}
type ReplyRef = { id: string; text: string; senderName: string };
type Msg = { id: string; text: string; senderId: string; senderName?: string; senderPhoto?: string; attachment?: Attachment; replyTo?: ReplyRef; reactions?: Record<string, string | string[]>; readBy?: string[]; deletedFor?: string[]; deletedEveryone?: boolean; editedAt?: Timestamp | null; forwarded?: boolean; silent?: boolean; editHistory?: string[]; viewOnce?: boolean; zap?: boolean; viewedBy?: string[]; expiresAtMs?: number; pinned?: boolean; poll?: { question: string; options: string[]; votes?: Record<string, number> }; e2ee?: E2eeBlob; createdAt?: Timestamp | null };
type SavedPost = { id: string; uid: string; name: string; username?: string; text: string; imageUrl?: string; savedAtMs: number };
type Highlight = { id: string; uid: string; title: string; text: string; mediaUrl?: string; sourceStoryId?: string; closeOnly?: boolean; audience?: string[]; audienceCount?: number; createdAt?: Timestamp | null };
type AppNotification = { id: string; type?: string; actorId?: string; actorName?: string; actorUsername?: string; read?: boolean; createdAt?: Timestamp | null };
type Profile = { uid: string; username?: string; displayName?: string; email?: string; photoURL?: string; coverURL?: string; profileMusic?: ProfileMusic; bio?: string; verified?: boolean; deactivated?: boolean; frame?: string; callPrivacy?: string; dnd?: boolean; callWho?: string; doNotDisturb?: boolean; profileFrame?: string; frameAnimated?: boolean; birthdayMonthDay?: string; birthday?: string; birthdayPublic?: string; showBirthday?: boolean; photoPrivacy?: string; profilePhotoPrivacy?: string; photoVisibility?: string; accountPrivacy?: "public" | "private"; profilePicVisibility?: "everyone" | "friends"; followers?: string[]; blocked?: string[]; muted?: string[]; mutedUsers?: string[]; savedPosts?: (SavedPost | string)[]; following?: string[]; closeFriends?: string[]; online?: boolean; lastSeen?: Timestamp | null; wallpaper?: string; uiLanguage?: string; bgKind?: string; bgColor1?: string; bgColor2?: string; bgImageUrl?: string; notifPrefs?: { messages?: boolean; groups?: boolean; status?: boolean }; e2eePublicKey?: JsonWebKey };
type FollowRequest = { id: string; targetUid: string; requesterUid: string; status?: string; createdAt?: Timestamp | null };
type RoomInfo = { id: string; title: string; type: "lobby" | "dm" | "group" | "channel" | "saved"; members: string[]; admins?: string[]; groupVisibility?: "public" | "private"; description?: string; photoURL?: string; coverURL?: string; createdBy?: string; lastMessage?: string; lastAt?: Timestamp | null; slowModeSeconds?: number; groupStatusPermission?: "everyone" | "admins" };
// Broadcast lists (v2.9.41): owner-only users/{uid}/broadcastLists/{id}.
// A broadcast is NOT a group: the same text is sent as a separate,
// per-recipient E2EE 1-1 DM to each member, so replies stay individual.
type BroadcastList = { id: string; name: string; memberUids: string[]; createdAt?: Timestamp | null; updatedAt?: Timestamp | null };
type BroadcastResult = { uid: string; name: string; status: "sent" | "skipped" | "failed"; reason: string };
const BROADCAST_MAX_MEMBERS = 50; // also enforced in firestore.rules
const BROADCAST_MAX_LISTS = 20; // client cap, stated in the UI
type Pref = { pinned?: boolean; archived?: boolean; muted?: boolean; folder?: string; bgImage?: string; bgColor?: string; themeColor?: string; themeImageUrl?: string };
// Saved posts are one list with two historical shapes: web writes a
// snapshot map, older native wrote just the post id string. Read both
// (deduped by id) so a post saved on either platform shows on both.
function savedPostsOf(profile: Profile | null | undefined): SavedPost[] {
  const seen = new Set<string>(); const out: SavedPost[] = [];
  for (const x of profile?.savedPosts || []) {
    const sp: SavedPost = typeof x === "string" ? { id: x, uid: "", name: "Saved post", text: "", savedAtMs: 0 } : { ...x, name: x.name || "User", text: x.text || "", savedAtMs: x.savedAtMs || 0 };
    if (!sp.id || seen.has(sp.id)) continue; seen.add(sp.id); out.push(sp);
  }
  return out;
}
type StatusPost = { id: string; uid: string; name: string; text: string; mediaUrl?: string; closeOnly?: boolean; audience?: string[]; audienceCount?: number; groupId?: string; groupName?: string; reactions?: Record<string, string>; music?: StoryMusic; createdAt?: Timestamp | null; expiresAt?: Timestamp | null };

// Close-friends privacy: a close-only story/highlight/upload document
// never carries the audience list (any viewer who could read the doc
// could read the whole close-friends list from it). Each viewer gets
// one audienceGrants/{kind}_{docId}_{viewerUid} doc that only that
// viewer and the owner can read (firestore.rules), and the document
// itself carries only audienceCount. Legacy docs that still carry the
// list are migrated by the owner's app on load (grants created, list
// deleted) — see migrateLegacyAudience.
type AudienceKind = "status" | "highlight" | "upload";
function audienceViewers(closeOnly: boolean, audience: string[], selfUid: string): string[] {
  return closeOnly ? [...new Set(audience.filter(u => !!u && u !== selfUid))].slice(0, 500) : [];
}
function audienceCountOf(x: { audience?: string[]; audienceCount?: number }): number {
  return typeof x.audienceCount === "number" ? x.audienceCount : (x.audience || []).length;
}
function grantRef(kind: AudienceKind, docId: string, viewerUid: string) {
  return doc(db!, "audienceGrants", `${kind}_${docId}_${viewerUid}`);
}
async function writeAudienceGrants(kind: AudienceKind, docId: string, ownerUid: string, viewers: string[]) {
  for (let i = 0; i < viewers.length; i += 400) {
    const batch = writeBatch(db!);
    viewers.slice(i, i + 400).forEach(viewerUid => batch.set(grantRef(kind, docId, viewerUid), { kind, docId, ownerUid, viewerUid, createdAt: serverTimestamp() }));
    await batch.commit();
  }
}
// Create the document and its per-viewer grants together (first batch
// carries the doc + up to 399 grants; any rest follow immediately).
async function createWithAudienceGrants(kind: AudienceKind, collectionName: string, data: DocumentData, ownerUid: string, viewers: string[]) {
  const ref = doc(collection(db!, collectionName));
  const batch = writeBatch(db!);
  batch.set(ref, data);
  viewers.slice(0, 399).forEach(viewerUid => batch.set(grantRef(kind, ref.id, viewerUid), { kind, docId: ref.id, ownerUid, viewerUid, createdAt: serverTimestamp() }));
  await batch.commit();
  if (viewers.length > 399) await writeAudienceGrants(kind, ref.id, ownerUid, viewers.slice(399));
  return ref;
}
async function audienceViewersOf(kind: AudienceKind, docId: string, ownerUid: string): Promise<string[]> {
  const snap = await getDocs(query(collection(db!, "audienceGrants"), where("ownerUid", "==", ownerUid), where("kind", "==", kind), where("docId", "==", docId), limit(500)));
  return snap.docs.map(d => String((d.data() as { viewerUid?: string }).viewerUid || "")).filter(Boolean);
}
async function deleteAudienceGrants(kind: AudienceKind, docId: string, ownerUid: string) {
  try {
    const snap = await getDocs(query(collection(db!, "audienceGrants"), where("ownerUid", "==", ownerUid), where("kind", "==", kind), where("docId", "==", docId), limit(500)));
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = writeBatch(db!);
      snap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
      await batch.commit();
    }
  } catch { /* orphan grants reveal nothing to anyone but owner/viewer */ }
}
// Migrate one legacy document that still stores the audience list:
// create the per-viewer grants and delete the list in the same batch,
// and do the same for its story-media upload. Owner-only (rules).
async function migrateLegacyAudience(kind: AudienceKind, collectionName: string, id: string, ownerUid: string, legacyAudience: string[], closeOnly: boolean, mediaUrl?: string) {
  const viewers = audienceViewers(closeOnly, legacyAudience, ownerUid);
  const batch = writeBatch(db!);
  viewers.slice(0, 398).forEach(viewerUid => batch.set(grantRef(kind, id, viewerUid), { kind, docId: id, ownerUid, viewerUid, createdAt: serverTimestamp() }));
  batch.update(doc(db!, collectionName, id), { audience: deleteField(), audienceCount: legacyAudience.length });
  await batch.commit();
  if (viewers.length > 398) await writeAudienceGrants(kind, id, ownerUid, viewers.slice(398));
  const uploadId = firestoreUploadId(mediaUrl);
  if (uploadId) {
    try {
      const snap = await getDoc(doc(db!, "uploads", uploadId));
      const meta = snap.exists() ? snap.data() as { uid?: string; audience?: string[]; closeOnly?: boolean } : null;
      if (meta && meta.uid === ownerUid && (meta.audience || []).length) {
        await migrateLegacyAudience("upload", "uploads", uploadId, ownerUid, meta.audience || [], !!meta.closeOnly);
      }
    } catch { /* upload migration retries on next load */ }
  }
}
type Post = { id: string; uid: string; name: string; username?: string; text: string; imageUrl?: string; likes?: string[]; editedAt?: Timestamp | null; createdAt?: Timestamp | null };
type Comment = { id: string; uid: string; name: string; text: string; createdAt?: Timestamp | null };
// Wallpapers are theme-aware: a dark wallpaper (e.g. sunset maroon) must
// not sit between a white light-theme header and composer. Each wallpaper
// has a matching light variant so the whole chat screen stays consistent
// and message text/notes stay readable in both modes.
const WALLPAPERS: Record<string, { dark: string; light: string }> = {
  default: { dark: "", light: "" },
  midnight: { dark: "radial-gradient(circle at 18% 12%, rgba(10,132,255,.22), transparent 55%), linear-gradient(165deg,#070b14,#0f1930)", light: "radial-gradient(circle at 18% 12%, rgba(0,122,255,.14), transparent 55%), linear-gradient(165deg,#eef2fc,#e0e8f8)" },
  forest: { dark: "radial-gradient(circle at 82% 14%, rgba(48,209,88,.18), transparent 52%), linear-gradient(165deg,#05100c,#0b2318)", light: "radial-gradient(circle at 82% 14%, rgba(31,157,76,.14), transparent 52%), linear-gradient(165deg,#eaf6ef,#d9eee2)" },
  sunset: { dark: "radial-gradient(circle at 22% 18%, rgba(255,94,126,.22), transparent 54%), linear-gradient(165deg,#180c14,#2d161b)", light: "radial-gradient(circle at 22% 18%, rgba(255,159,67,.16), transparent 54%), linear-gradient(165deg,#fdf1ed,#faebd7)" },
  ocean: { dark: "radial-gradient(circle at 75% 8%, rgba(0,199,190,.20), transparent 56%), linear-gradient(165deg,#061522,#0a263a)", light: "radial-gradient(circle at 75% 8%, rgba(48,176,199,.18), transparent 56%), linear-gradient(165deg,#e8f4f8,#d8edf5)" },
  plain: { dark: "#000000", light: "#f2f2f7" },
};
type UiLang = "en"|"ml"|"hi"|"ta"|"te"|"kn";
const UI_LANGS: {code: UiLang; label: string}[] = [
  {code:"en",label:"English"},{code:"ml",label:"മലയാളം"},{code:"hi",label:"हिन्दी"},
  {code:"ta",label:"தமிழ்"},{code:"te",label:"తెలుగు"},{code:"kn",label:"ಕನ್ನಡ"},
];
const STR: Record<UiLang, Record<string,string>> = {
 en:{broadcast:"Broadcast lists",broadcastSend:"Send broadcast",broadcastNew:"New broadcast list",calls:"Calls",home:"Home",chats:"Chats",chat:"Chat",contacts:"Contacts",status:"Status",feed:"Feed",settings:"Settings",profile:"Profile",logout:"Logout",admin:"Admin",personal:"Personal messages",explore:"Explore",lobby:"Lobby",onlineNow:"online now",yourStory:"Your story",noStories:"No stories yet — tap Your story to post one.",noPersonal:"No personal messages yet. Open Contacts and tap a person to start one.",settingsPrivacy:"Settings & Privacy",privateAccount:"Private account",editProfile:"Edit profile",displayName:"Display name",username:"Username (@handle)",setUsername:"Set username",photoUrl:"Photo URL",bio:"Bio",appearance:"Appearance",themeMode:"Theme mode",system:"System",dark:"Dark",light:"Light",themeColour:"Theme colour",appLogo:"App logo (Settings only)",chatWallpaper:"Chat wallpaper / theme",themeBackground:"Theme background (whole app)",bgDefault:"Default",bgColour:"Colour",bgGradient:"Gradient",bgImage:"Image URL",bgImageUrl:"Background image URL (https)",removeBg:"Remove background",language:"Language",appLanguage:"App language",saveSettings:"Save settings",notifications:"Notifications",blockedUsers:"Blocked users",noBlocked:"No one blocked.",unblock:"Unblock",complete:"complete",personalChats:"Personal chats",stories:"Stories",posts:"Posts",emailPrivate:"Your email is private — it is never shown in Contacts.",chooseLanguage:"Choose your language / ഭാഷ തിരഞ്ഞെടുക്കൂ",loginGoogle:"Login with Google",loginHelp:"Chat, call, story and ROCK AI — free, for everyone.",welcome:"Welcome to ROCK CHAT",helpTitle:"New here? Start in 4 easy steps",help1:"1. Tap Chats and open a person or the Lobby",help2:"2. Create a group from Chats → Create group",help3:"3. Tap Story to post a photo or text",help4:"4. Tap AI to ask ROCK AI anything",helpClose:"Hide help",openSource:"Open source on GitHub (MIT)",story:"Story",savedMessages:"Saved Messages",everyoneSignedIn:"Everyone signed in",adminPanel:"Admin Panel",adminOnly:"Admin-only · enforced by Firestore rules, not just UI",searchAdmin:"Search users, rooms, messages, posts…",reports:"Reports — ban or dismiss",usersAdmin:"Users — ban, reset or delete profile",recentMessages:"Recent messages — delete",storiesAdmin:"Stories — delete or ban author",ban:"Ban",unban:"Unban",banUser:"Ban user",dismiss:"Dismiss",delete:"Delete",accept:"Accept",reject:"Reject",endCall:"End call",mute:"Mute",unmute:"Unmute",cameraOn:"Camera on",cameraOff:"Camera off",flipCamera:"Flip camera",shareScreen:"Share screen",speaker:"Speaker",earpiece:"Earpiece",fullScreen:"Full screen",voiceCall:"Voice call",videoCall:"Video call",messageDm:"Message / DM",close:"Close",previous:"Previous",next:"Next",highlight:"Highlight",peopleGroups:"People, groups, channels",postsReels:"Posts and reels",storiesHighlights:"Stories, highlights, close friends",privateNotes:"Your private cloud notes",reportsUsers:"Reports, users, moderation",adminCheck:"Admin access check",feedSub:"Posts from ROCK CHAT users",writePost:"Write a post…",postBtn:"Post",noPosts:"No posts yet. Write the first post above.",statusSub:"Text status, visible for 24 hours",writeStatus:"Write a status…",postStatus:"Post status",closeFriendsOnly:"Close friends only",noStatus:"No status yet. Post the first one above.",contactsSub:"Tap a person to start a direct message",channels:"Channels",channelName:"Channel name",createChannel:"Create channel",people:"People",searchChats:"Search chats",archivedChats:"Archived chats",backToChats:"Back to chats",noChatsMatch:"No chats match. Clear search or open Contacts.",noArchived:"No archived chats.",clearSearch:"Clear search",openContacts:"Open Contacts",groupSettings:"Group settings",members:"Members",member:"member",creator:"Creator",groupAdmin:"Group admin",makeAdmin:"Make admin",removeAdmin:"Remove admin",removeMember:"Remove",addMember:"Add member",groupName:"Group name",groupDesc:"Group description",saveGroup:"Save group",changePhoto:"Upload / change group photo",onlyAdminsEdit:"Only the creator and group admins can edit this group.",you:"You"},
 ml:{broadcast:"ബ്രോഡ്കാസ്റ്റ് ലിസ്റ്റുകൾ",broadcastSend:"ബ്രോഡ്കാസ്റ്റ് അയക്കൂ",broadcastNew:"പുതിയ ബ്രോഡ്കാസ്റ്റ് ലിസ്റ്റ്",calls:"കോളുകൾ",home:"ഹോം",chats:"ചാറ്റുകൾ",chat:"ചാറ്റ്",contacts:"കോൺടാക്ടുകൾ",status:"സ്റ്റാറ്റസ്",feed:"ഫീഡ്",settings:"സെറ്റിംഗ്സ്",profile:"പ്രൊഫൈൽ",logout:"ലോഗൗട്ട്",admin:"അഡ്മിൻ",personal:"വ്യക്തിഗത സന്ദേശങ്ങൾ",explore:"കണ്ടെത്തൂ",lobby:"ലോബി",onlineNow:"ഇപ്പോൾ ഓൺലൈൻ",yourStory:"നിങ്ങളുടെ സ്റ്റോറി",noStories:"സ്റ്റോറികൾ ഇല്ല — പോസ്റ്റ് ചെയ്യാൻ Your story തൊടൂ.",noPersonal:"വ്യക്തിഗത സന്ദേശങ്ങൾ ഇല്ല. Contacts തുറന്ന് ഒരാളെ തൊടൂ.",settingsPrivacy:"സെറ്റിംഗ്സും സ്വകാര്യതയും",privateAccount:"സ്വകാര്യ അക്കൗണ്ട്",editProfile:"പ്രൊഫൈൽ എഡിറ്റ് ചെയ്യൂ",displayName:"പ്രദർശന പേര്",username:"യൂസർനെയിം (@handle)",setUsername:"യൂസർനെയിം സെറ്റ് ചെയ്യൂ",photoUrl:"ഫോട്ടോ URL",bio:"ബയോ",appearance:"രൂപം",themeMode:"തീം മോഡ്",system:"സിസ്റ്റം",dark:"ഡാർക്ക്",light:"ലൈറ്റ്",themeColour:"തീം നിറം",appLogo:"ആപ്പ് ലോഗോ (സെറ്റിംഗ്സിൽ മാത്രം)",chatWallpaper:"ചാറ്റ് വാൾപേപ്പർ / തീം",themeBackground:"തീം പശ്ചാത്തലം (മുഴുവൻ ആപ്പ്)",bgDefault:"ഡിഫോൾട്ട്",bgColour:"നിറം",bgGradient:"ഗ്രേഡിയന്റ്",bgImage:"ചിത്ര URL",bgImageUrl:"പശ്ചാത്തല ചിത്ര URL (https)",removeBg:"പശ്ചാത്തലം നീക്കൂ",language:"ഭാഷ",appLanguage:"ആപ്പ് ഭാഷ",saveSettings:"സെറ്റിംഗ്സ് സേവ് ചെയ്യൂ",notifications:"അറിയിപ്പുകൾ",blockedUsers:"ബ്ലോക്ക് ചെയ്തവർ",noBlocked:"ആരെയും ബ്ലോക്ക് ചെയ്തിട്ടില്ല.",unblock:"അൺബ്ലോക്ക്",complete:"പൂർത്തിയായി",personalChats:"വ്യക്തിഗത ചാറ്റുകൾ",stories:"സ്റ്റോറികൾ",posts:"പോസ്റ്റുകൾ",emailPrivate:"നിങ്ങളുടെ ഇമെയിൽ സ്വകാര്യമാണ് — Contacts-ൽ കാണിക്കില്ല.",chooseLanguage:"ഭാഷ തിരഞ്ഞെടുക്കൂ / Choose your language",loginGoogle:"Google ഉപയോഗിച്ച് ലോഗിൻ ചെയ്യൂ",loginHelp:"ചാറ്റ്, കോൾ, സ്റ്റോറി, ROCK AI — എല്ലാവർക്കും സൗജന്യം.",welcome:"ROCK CHAT-ലേക്ക് സ്വാഗതം",helpTitle:"പുதிய ആളാണോ? 4 എളുപ്പ steps",help1:"1. ചാറ്റ് തൊട്ട് ഒരാളെയോ Lobby-യോ തുറക്കൂ",help2:"2. ചാറ്റിൽ നിന്ന് ഗ്രൂപ്പ് ഉണ്ടാക്കൂ",help3:"3. സ്റ്റോറി തൊട്ട് ഫോട്ടോയോ എഴുത്തോ പോസ്റ്റ് ചെയ്യൂ",help4:"4. AI തൊട്ട് ROCK AI-യോട് എന്തും ചോദിക്കൂ",helpClose:"സഹായം മറയ്ക്കൂ",openSource:"GitHub-ൽ Open source (MIT)",story:"സ്റ്റോറി",savedMessages:"സേവ് ചെയ്ത സന്ദേശങ്ങൾ",everyoneSignedIn:"ലോഗിൻ ചെയ്ത എല്ലാവരും",adminPanel:"അഡ്മിൻ പാനൽ",adminOnly:"അഡ്മിൻ മാത്രം · Firestore rules കൊണ്ട് സുരക്ഷിതം",searchAdmin:"ഉപയോക്താക്കൾ, റൂമുകൾ, സന്ദേശങ്ങൾ തിരയൂ…",reports:"റിപ്പോർട്ടുകൾ — ബാൻ അല്ലെങ്കിൽ ഒഴിവാക്കൂ",usersAdmin:"ഉപയോക്താക്കൾ — ബാൻ, റീസെറ്റ്, ഡിലീറ്റ്",recentMessages:"സമീപ സന്ദേശങ്ങൾ — ഡിലീറ്റ്",storiesAdmin:"സ്റ്റോറികൾ — ഡിലീറ്റ് അല്ലെങ്കിൽ ബാൻ",ban:"ബാൻ",unban:"അൺബാൻ",banUser:"ഉപയോക്താവിനെ ബാൻ ചെയ്യൂ",dismiss:"ഒഴിവാക്കൂ",delete:"ഡിലീറ്റ്",accept:"സ്വീകരിക്കൂ",reject:"നിരസിക്കൂ",endCall:"കോൾ അവസാനിപ്പിക്കൂ",mute:"മ്യൂട്ട്",unmute:"അൺമ്യൂട്ട്",cameraOn:"ക്യാമറ ഓൺ",cameraOff:"ക്യാമറ ഓഫ്",flipCamera:"ക്യാമറ മാറ്റൂ",shareScreen:"സ്ക്രീൻ പങ്കിടൂ",speaker:"സ്പീക്കർ",earpiece:"ഇയർപീസ്",fullScreen:"ഫുൾ സ്ക്രീൻ",voiceCall:"വോയ്സ് കോൾ",videoCall:"വീഡിയോ കോൾ",messageDm:"സന്ദേശം / DM",close:"അടയ്ക്കൂ",previous:"മുമ്പത്തെ",next:"അടുത്തത്",highlight:"ഹൈലൈറ്റ്",peopleGroups:"ആളുകൾ, ഗ്രൂപ്പുകൾ, ചാനലുകൾ",postsReels:"പോസ്റ്റുകളും റീലുകളും",storiesHighlights:"സ്റ്റോറികൾ, ഹൈലൈറ്റുകൾ, അടുത്ത സുഹൃത്തുക്കൾ",privateNotes:"നിങ്ങളുടെ സ്വകാര്യ കുറിപ്പുകൾ",reportsUsers:"റിപ്പോർട്ടുകൾ, ഉപയോക്താക്കൾ",adminCheck:"അഡ്മിൻ ആണോ എന്ന് പരിശോധിക്കൂ",feedSub:"ROCK CHAT ഉപയോക്താക്കളുടെ പോസ്റ്റുകൾ",writePost:"പോസ്റ്റ് എഴുതൂ…",postBtn:"പോസ്റ്റ് ചെയ്യൂ",noPosts:"പോസ്റ്റുകൾ ഇല്ല. മുകളിൽ ആദ്യ പോസ്റ്റ് എഴുതൂ.",statusSub:"24 മണിക്കൂർ കാണുന്ന സ്റ്റാറ്റസ്",writeStatus:"സ്റ്റാറ്റസ് എഴുതൂ…",postStatus:"സ്റ്റാറ്റസ് പോസ്റ്റ് ചെയ്യൂ",closeFriendsOnly:"അടുത്ത സുഹൃത്തുക്കൾക്ക് മാത്രം",noStatus:"സ്റ്റാറ്റസ് ഇല്ല. മുകളിൽ ആദ്യത്തേത് പോസ്റ്റ് ചെയ്യൂ.",contactsSub:"DM തുടങ്ങാൻ ഒരാളെ തൊടൂ",channels:"ചാനലുകൾ",channelName:"ചാനൽ പേര്",createChannel:"ചാനൽ ഉണ്ടാക്കൂ",people:"ആളുകൾ",searchChats:"ചാറ്റുകൾ തിരയൂ",archivedChats:"ആർക്കൈവ് ചെയ്ത ചാറ്റുകൾ",backToChats:"ചാറ്റുകളിലേക്ക് മടങ്ങൂ",noChatsMatch:"ചാറ്റുകൾ കിട്ടിയില്ല. Search മായ്ക്കൂ അല്ലെങ്കിൽ Contacts തുറക്കൂ.",noArchived:"ആർക്കൈവ് ചെയ്ത ചാറ്റുകൾ ഇല്ല.",clearSearch:"Search മായ്ക്കൂ",openContacts:"Contacts തുറക്കൂ",groupSettings:"ഗ്രൂപ്പ് സെറ്റിംഗ്സ്",members:"അംഗങ്ങൾ",member:"അംഗം",creator:"ഉണ്ടാക്കിയ ആൾ",groupAdmin:"ഗ്രൂപ്പ് അഡ്മിൻ",makeAdmin:"അഡ്മിൻ ആക്കൂ",removeAdmin:"അഡ്മിൻ നീക്കൂ",removeMember:"നീക്കൂ",addMember:"അംഗത്തെ ചേർക്കൂ",groupName:"ഗ്രൂപ്പ് പേര്",groupDesc:"ഗ്രൂപ്പ് വിവരണം",saveGroup:"ഗ്രൂപ്പ് സേവ് ചെയ്യൂ",changePhoto:"ഗ്രൂപ്പ് ഫോട്ടോ upload / മാറ്റൂ",onlyAdminsEdit:"ഉണ്ടാക്കിയ ആൾക്കും ഗ്രൂപ്പ് അഡ്മിൻമാർക്കും മാത്രമേ edit ചെയ്യാൻ പറ്റൂ.",you:"നിങ്ങൾ"},
 hi:{home:"होम",chats:"चैट",chat:"चैट",contacts:"संपर्क",status:"स्टेटस",feed:"फ़ीड",settings:"सेटिंग्स",profile:"प्रोफ़ाइल",logout:"लॉगआउट",admin:"एडमिन",personal:"निजी संदेश",explore:"खोजें",lobby:"लॉबी",onlineNow:"अभी ऑनलाइन",yourStory:"आपकी स्टोरी",noStories:"अभी कोई स्टोरी नहीं।",noPersonal:"अभी कोई निजी संदेश नहीं। Contacts खोलें।",settingsPrivacy:"सेटिंग्स और गोपनीयता",privateAccount:"निजी खाता",editProfile:"प्रोफ़ाइल संपादित करें",displayName:"प्रदर्शन नाम",username:"उपयोगकर्ता नाम (@handle)",setUsername:"उपयोगकर्ता नाम सेट करें",photoUrl:"फ़ोटो URL",bio:"बायो",appearance:"रूप",themeMode:"थीम मोड",system:"सिस्टम",dark:"डार्क",light:"लाइट",themeColour:"थीम रंग",appLogo:"ऐप लोगो (केवल सेटिंग्स)",chatWallpaper:"चैट वॉलपेपर / थीम",themeBackground:"थीम पृष्ठभूमि (पूरा ऐप)",bgDefault:"डिफ़ॉल्ट",bgColour:"रंग",bgGradient:"ग्रेडिएंट",bgImage:"छवि URL",bgImageUrl:"पृष्ठभूमि छवि URL (https)",removeBg:"पृष्ठभूमि हटाएँ",language:"भाषा",appLanguage:"ऐप भाषा",saveSettings:"सेटिंग्स सहेजें",notifications:"सूचनाएँ",blockedUsers:"ब्लॉक किए गए",noBlocked:"कोई ब्लॉक नहीं है।",unblock:"अनब्लॉक",complete:"पूर्ण",personalChats:"निजी चैट",stories:"स्टोरी",posts:"पोस्ट",emailPrivate:"आपका ईमेल निजी है।",broadcast:"ब्रॉडकास्ट सूची",broadcastSend:"ब्रॉडकास्ट भेजें",broadcastNew:"नई ब्रॉडकास्ट सूची",calls:"कॉल",chooseLanguage:"अपनी भाषा चुनें",loginGoogle:"Google से लॉगिन करें",loginHelp:"चैट, कॉल, स्टोरी और ROCK AI — सबके लिए मुफ़्त।",welcome:"ROCK CHAT में स्वागत है",helpTitle:"नए हैं? 4 आसान चरणों में शुरू करें",help1:"1. चैट खोलें और किसी व्यक्ति या लॉबी को खोलें",help2:"2. चैट → समूह बनाएँ से समूह बनाएँ",help3:"3. फ़ोटो या टेक्स्ट पोस्ट करने के लिए स्टोरी दबाएँ",help4:"4. ROCK AI से कुछ भी पूछने के लिए AI दबाएँ",helpClose:"सहायता छिपाएँ",openSource:"GitHub पर ओपन सोर्स (MIT)",story:"स्टोरी",savedMessages:"सहेजे गए संदेश",everyoneSignedIn:"साइन इन किए सभी लोग",adminPanel:"एडमिन पैनल",adminOnly:"केवल एडमिन · Firestore नियमों से लागू",searchAdmin:"उपयोगकर्ता, रूम, संदेश, पोस्ट खोजें…",reports:"रिपोर्ट — बैन करें या हटाएँ",usersAdmin:"उपयोगकर्ता — बैन, रीसेट या प्रोफ़ाइल हटाएँ",recentMessages:"हाल के संदेश — हटाएँ",storiesAdmin:"स्टोरी — हटाएँ या लेखक को बैन करें",ban:"बैन करें",unban:"बैन हटाएँ",banUser:"उपयोगकर्ता बैन करें",dismiss:"हटाएँ",delete:"मिटाएँ",accept:"स्वीकार करें",reject:"अस्वीकार करें",endCall:"कॉल समाप्त करें",mute:"म्यूट",unmute:"अनम्यूट",cameraOn:"कैमरा चालू",cameraOff:"कैमरा बंद",flipCamera:"कैमरा बदलें",shareScreen:"स्क्रीन साझा करें",speaker:"स्पीकर",earpiece:"ईयरपीस",fullScreen:"पूरी स्क्रीन",voiceCall:"वॉइस कॉल",videoCall:"वीडियो कॉल",messageDm:"संदेश / DM",close:"बंद करें",previous:"पिछला",next:"अगला",highlight:"हाइलाइट",peopleGroups:"लोग, समूह, चैनल",postsReels:"पोस्ट और रील",storiesHighlights:"स्टोरी, हाइलाइट, करीबी दोस्त",privateNotes:"आपके निजी क्लाउड नोट्स",reportsUsers:"रिपोर्ट, उपयोगकर्ता, मॉडरेशन",adminCheck:"एडमिन पहुँच जाँच",feedSub:"ROCK CHAT उपयोगकर्ताओं की पोस्ट",writePost:"पोस्ट लिखें…",postBtn:"पोस्ट करें",noPosts:"अभी कोई पोस्ट नहीं। ऊपर पहली पोस्ट लिखें।",statusSub:"टेक्स्ट स्टेटस, 24 घंटे दिखेगा",writeStatus:"स्टेटस लिखें…",postStatus:"स्टेटस पोस्ट करें",closeFriendsOnly:"केवल करीबी दोस्त",noStatus:"अभी कोई स्टेटस नहीं। ऊपर पहला पोस्ट करें।",contactsSub:"सीधा संदेश शुरू करने के लिए व्यक्ति दबाएँ",channels:"चैनल",channelName:"चैनल नाम",createChannel:"चैनल बनाएँ",people:"लोग",searchChats:"चैट खोजें",archivedChats:"आर्काइव चैट",backToChats:"चैट पर वापस",noChatsMatch:"कोई चैट नहीं मिली। खोज साफ़ करें या संपर्क खोलें।",noArchived:"कोई आर्काइव चैट नहीं।",clearSearch:"खोज साफ़ करें",openContacts:"संपर्क खोलें",groupSettings:"समूह सेटिंग्स",members:"सदस्य",member:"सदस्य",creator:"निर्माता",groupAdmin:"समूह एडमिन",makeAdmin:"एडमिन बनाएँ",removeAdmin:"एडमिन हटाएँ",removeMember:"हटाएँ",addMember:"सदस्य जोड़ें",groupName:"समूह नाम",groupDesc:"समूह विवरण",saveGroup:"समूह सहेजें",changePhoto:"समूह फ़ोटो अपलोड / बदलें",onlyAdminsEdit:"केवल निर्माता और समूह एडमिन इस समूह को बदल सकते हैं।",you:"आप"},
 ta:{home:"முகப்பு",chats:"அரட்டைகள்",chat:"அரட்டை",contacts:"தொடர்புகள்",status:"நிலை",feed:"ஊட்டம்",settings:"அமைப்புகள்",profile:"சுயவிவரம்",logout:"வெளியேறு",admin:"நிர்வாகி",personal:"தனிப்பட்ட செய்திகள்",explore:"ஆராயுங்கள்",lobby:"லாபி",onlineNow:"இப்போது ஆன்லைன்",yourStory:"உங்கள் கதை",noStories:"இன்னும் கதைகள் இல்லை.",noPersonal:"தனிப்பட்ட செய்திகள் இல்லை. Contacts திறக்கவும்.",settingsPrivacy:"அமைப்புகள் & தனியுரிமை",privateAccount:"தனிப்பட்ட கணக்கு",editProfile:"சுயவிவரத்தைத் திருத்து",displayName:"காட்சிப் பெயர்",username:"பயனர் பெயர் (@handle)",setUsername:"பயனர் பெயரை அமை",photoUrl:"புகைப்பட URL",bio:"சுயவிவரக் குறிப்பு",appearance:"தோற்றம்",themeMode:"தீம் பயன்முறை",system:"கணினி",dark:"இருண்ட",light:"ஒளி",themeColour:"தீம் நிறம்",appLogo:"ஆப் லோகோ (அமைப்புகளில் மட்டும்)",chatWallpaper:"அரட்டை வால்பேப்பர் / தீம்",themeBackground:"தீம் பின்னணி (முழு ஆப்)",bgDefault:"இயல்புநிலை",bgColour:"நிறம்",bgGradient:"சாய்வு",bgImage:"பட URL",bgImageUrl:"பின்னணி பட URL (https)",removeBg:"பின்னணியை நீக்கு",language:"மொழி",appLanguage:"ஆப் மொழி",saveSettings:"அமைப்புகளைச் சேமி",notifications:"அறிவிப்புகள்",blockedUsers:"தடுக்கப்பட்டவர்கள்",noBlocked:"யாரும் தடுக்கப்படவில்லை.",unblock:"தடை நீக்கு",complete:"முடிந்தது",personalChats:"தனிப்பட்ட அரட்டைகள்",stories:"கதைகள்",posts:"பதிவுகள்",emailPrivate:"உங்கள் மின்னஞ்சல் தனிப்பட்டது.",broadcast:"ஒளிபரப்பு பட்டியல்கள்",broadcastSend:"ஒளிபரப்பை அனுப்பு",broadcastNew:"புதிய ஒளிபரப்பு பட்டியல்",calls:"அழைப்புகள்",chooseLanguage:"உங்கள் மொழியைத் தேர்ந்தெடுக்கவும்",loginGoogle:"Google மூலம் உள்நுழைக",loginHelp:"அரட்டை, அழைப்பு, கதை மற்றும் ROCK AI — அனைவருக்கும் இலவசம்.",welcome:"ROCK CHAT-க்கு வரவேற்கிறோம்",helpTitle:"புதியவரா? 4 எளிய படிகளில் தொடங்கவும்",help1:"1. அரட்டைகளைத் தட்டி ஒரு நபரை அல்லது லாபியைத் திறக்கவும்",help2:"2. அரட்டைகள் → குழுவை உருவாக்கு என்பதில் குழுவை உருவாக்கவும்",help3:"3. புகைப்படம் அல்லது உரை இடுகையிட கதையைத் தட்டவும்",help4:"4. ROCK AI-இடம் எதையும் கேட்க AI-ஐத் தட்டவும்",helpClose:"உதவியை மறை",openSource:"GitHub-இல் திறந்த மூலம் (MIT)",story:"கதை",savedMessages:"சேமித்த செய்திகள்",everyoneSignedIn:"உள்நுழைந்த அனைவரும்",adminPanel:"நிர்வாகக் குழு",adminOnly:"நிர்வாகி மட்டும் · Firestore விதிகளால் செயல்படுத்தப்படுகிறது",searchAdmin:"பயனர்கள், அறைகள், செய்திகள், இடுகைகளைத் தேடவும்…",reports:"புகார்கள் — தடை செய் அல்லது நீக்கு",usersAdmin:"பயனர்கள் — தடை, மீட்டமை அல்லது சுயவிவரத்தை நீக்கு",recentMessages:"சமீபத்திய செய்திகள் — நீக்கு",storiesAdmin:"கதைகள் — நீக்கு அல்லது எழுத்தாளரைத் தடை செய்",ban:"தடை செய்",unban:"தடை நீக்கு",banUser:"பயனரைத் தடை செய்",dismiss:"நீக்கு",delete:"அழி",accept:"ஏற்றுக்கொள்",reject:"நிராகரி",endCall:"அழைப்பை முடி",mute:"ஒலியடக்கு",unmute:"ஒலியை இயக்கு",cameraOn:"கேமரா இயக்கு",cameraOff:"கேமரா அணை",flipCamera:"கேமராவை மாற்று",shareScreen:"திரையைப் பகிர்",speaker:"ஸ்பீக்கர்",earpiece:"காது ஒலிபெருக்கி",fullScreen:"முழுத் திரை",voiceCall:"குரல் அழைப்பு",videoCall:"வீடியோ அழைப்பு",messageDm:"செய்தி / DM",close:"மூடு",previous:"முந்தைய",next:"அடுத்த",highlight:"சிறப்பம்சம்",peopleGroups:"மக்கள், குழுக்கள், சேனல்கள்",postsReels:"இடுகைகள் மற்றும் ரீல்கள்",storiesHighlights:"கதைகள், சிறப்பம்சங்கள், நெருங்கிய நண்பர்கள்",privateNotes:"உங்கள் தனிப்பட்ட கிளவுட் குறிப்புகள்",reportsUsers:"புகார்கள், பயனர்கள், மிதமாக்கல்",adminCheck:"நிர்வாக அணுகல் சோதனை",feedSub:"ROCK CHAT பயனர்களின் இடுகைகள்",writePost:"இடுகை எழுதவும்…",postBtn:"இடுகையிடு",noPosts:"இன்னும் இடுகைகள் இல்லை. மேலே முதல் இடுகையை எழுதவும்.",statusSub:"உரை நிலை, 24 மணி நேரம் தெரியும்",writeStatus:"நிலை எழுதவும்…",postStatus:"நிலையை இடுகையிடு",closeFriendsOnly:"நெருங்கிய நண்பர்கள் மட்டும்",noStatus:"இன்னும் நிலை இல்லை. மேலே முதலாவதை இடுகையிடவும்.",contactsSub:"நேரடிச் செய்தியைத் தொடங்க நபரைத் தட்டவும்",channels:"சேனல்கள்",channelName:"சேனல் பெயர்",createChannel:"சேனலை உருவாக்கு",people:"மக்கள்",searchChats:"அரட்டைகளைத் தேடு",archivedChats:"காப்பக அரட்டைகள்",backToChats:"அரட்டைகளுக்குத் திரும்பு",noChatsMatch:"அரட்டைகள் இல்லை. தேடலை அழிக்கவும் அல்லது தொடர்புகளைத் திறக்கவும்.",noArchived:"காப்பக அரட்டைகள் இல்லை.",clearSearch:"தேடலை அழி",openContacts:"தொடர்புகளைத் திற",groupSettings:"குழு அமைப்புகள்",members:"உறுப்பினர்கள்",member:"உறுப்பினர்",creator:"உருவாக்கியவர்",groupAdmin:"குழு நிர்வாகி",makeAdmin:"நிர்வாகியாக்கு",removeAdmin:"நிர்வாகியை நீக்கு",removeMember:"நீக்கு",addMember:"உறுப்பினரைச் சேர்",groupName:"குழுப் பெயர்",groupDesc:"குழு விளக்கம்",saveGroup:"குழுவைச் சேமி",changePhoto:"குழு புகைப்படத்தைப் பதிவேற்று / மாற்று",onlyAdminsEdit:"உருவாக்கியவரும் குழு நிர்வாகிகளும் மட்டுமே இந்தக் குழுவைத் திருத்த முடியும்.",you:"நீங்கள்"},
 te:{home:"హోమ్",chats:"చాట్‌లు",chat:"చాట్",contacts:"కాంటాక్ట్‌లు",status:"స్టేటస్",feed:"ఫీడ్",settings:"సెట్టింగ్‌లు",profile:"ప్రొఫైల్",logout:"లాగౌట్",admin:"అడ్మిన్",personal:"వ్యక్తిగత సందేశాలు",explore:"అన్వేషించండి",lobby:"లాబీ",onlineNow:"ఇప్పుడు ఆన్‌లైన్",yourStory:"మీ స్టోరీ",noStories:"ఇంకా స్టోరీలు లేవు.",noPersonal:"వ్యక్తిగత సందేశాలు లేవు. Contacts తెరవండి.",settingsPrivacy:"సెట్టింగ్‌లు & గోప్యత",privateAccount:"ప్రైవేట్ ఖాతా",editProfile:"ప్రొఫైల్ సవరించండి",displayName:"ప్రదర్శన పేరు",username:"వినియోగదారు పేరు (@handle)",setUsername:"వినియోగదారు పేరు సెట్ చేయండి",photoUrl:"ఫోటో URL",bio:"బయో",appearance:"రూపం",themeMode:"థీమ్ మోడ్",system:"సిస్టమ్",dark:"డార్క్",light:"లైట్",themeColour:"థీమ్ రంగు",appLogo:"యాప్ లోగో (సెట్టింగ్‌లలో మాత్రమే)",chatWallpaper:"చాట్ వాల్‌పేపర్ / థీమ్",themeBackground:"థీమ్ నేపథ్యం (మొత్తం యాప్)",bgDefault:"డిఫాల్ట్",bgColour:"రంగు",bgGradient:"గ్రేడియంట్",bgImage:"చిత్ర URL",bgImageUrl:"నేపథ్య చిత్ర URL (https)",removeBg:"నేపథ్యం తీసివేయండి",language:"భాష",appLanguage:"యాప్ భాష",saveSettings:"సెట్టింగ్‌లు సేవ్ చేయండి",notifications:"నోటిఫికేషన్‌లు",blockedUsers:"బ్లాక్ చేసినవారు",noBlocked:"ఎవరూ బ్లాక్ చేయలేదు.",unblock:"అన్‌బ్లాక్",complete:"పూర్తయింది",personalChats:"వ్యక్తిగత చాట్‌లు",stories:"స్టోరీలు",posts:"పోస్ట్‌లు",emailPrivate:"మీ ఇమెయిల్ ప్రైవేట్.",broadcast:"బ్రాడ్‌కాస్ట్ జాబితాలు",broadcastSend:"బ్రాడ్‌కాస్ట్ పంపండి",broadcastNew:"కొత్త బ్రాడ్‌కాస్ట్ జాబితా",calls:"కాల్స్",chooseLanguage:"మీ భాషను ఎంచుకోండి",loginGoogle:"Googleతో లాగిన్ చేయండి",loginHelp:"చాట్, కాల్, స్టోరీ మరియు ROCK AI — అందరికీ ఉచితం.",welcome:"ROCK CHATకు స్వాగతం",helpTitle:"కొత్తవారా? 4 సులభ దశల్లో ప్రారంభించండి",help1:"1. చాట్స్ నొక్కి వ్యక్తిని లేదా లాబీని తెరవండి",help2:"2. చాట్స్ → గ్రూప్ సృష్టించండి నుండి గ్రూప్ సృష్టించండి",help3:"3. ఫోటో లేదా టెక్స్ట్ పోస్ట్ చేయడానికి స్టోరీ నొక్కండి",help4:"4. ROCK AIని ఏదైనా అడగడానికి AI నొక్కండి",helpClose:"సహాయం దాచండి",openSource:"GitHubలో ఓపెన్ సోర్స్ (MIT)",story:"స్టోరీ",savedMessages:"సేవ్ చేసిన సందేశాలు",everyoneSignedIn:"సైన్ ఇన్ చేసిన అందరూ",adminPanel:"అడ్మిన్ ప్యానెల్",adminOnly:"అడ్మిన్ మాత్రమే · Firestore నియమాల ద్వారా అమలు",searchAdmin:"వినియోగదారులు, రూమ్‌లు, సందేశాలు, పోస్ట్‌లు వెతకండి…",reports:"నివేదికలు — బ్యాన్ చేయండి లేదా తీసివేయండి",usersAdmin:"వినియోగదారులు — బ్యాన్, రీసెట్ లేదా ప్రొఫైల్ తొలగించండి",recentMessages:"ఇటీవలి సందేశాలు — తొలగించండి",storiesAdmin:"స్టోరీలు — తొలగించండి లేదా రచయితను బ్యాన్ చేయండి",ban:"బ్యాన్ చేయండి",unban:"బ్యాన్ తీసివేయండి",banUser:"వినియోగదారుని బ్యాన్ చేయండి",dismiss:"తీసివేయండి",delete:"తొలగించండి",accept:"అంగీకరించండి",reject:"తిరస్కరించండి",endCall:"కాల్ ముగించండి",mute:"మ్యూట్",unmute:"అన్‌మ్యూట్",cameraOn:"కెమెరా ఆన్",cameraOff:"కెమెరా ఆఫ్",flipCamera:"కెమెరా మార్చండి",shareScreen:"స్క్రీన్ భాగస్వామ్యం చేయండి",speaker:"స్పీకర్",earpiece:"ఇయర్‌పీస్",fullScreen:"పూర్తి స్క్రీన్",voiceCall:"వాయిస్ కాల్",videoCall:"వీడియో కాల్",messageDm:"సందేశం / DM",close:"మూసివేయండి",previous:"మునుపటి",next:"తదుపరి",highlight:"హైలైట్",peopleGroups:"వ్యక్తులు, గ్రూపులు, ఛానెల్‌లు",postsReels:"పోస్ట్‌లు మరియు రీల్స్",storiesHighlights:"స్టోరీలు, హైలైట్‌లు, సన్నిహిత స్నేహితులు",privateNotes:"మీ ప్రైవేట్ క్లౌడ్ నోట్స్",reportsUsers:"నివేదికలు, వినియోగదారులు, మోడరేషన్",adminCheck:"అడ్మిన్ యాక్సెస్ తనిఖీ",feedSub:"ROCK CHAT వినియోగదారుల పోస్ట్‌లు",writePost:"పోస్ట్ రాయండి…",postBtn:"పోస్ట్ చేయండి",noPosts:"ఇంకా పోస్ట్‌లు లేవు. పైన మొదటి పోస్ట్ రాయండి.",statusSub:"టెక్స్ట్ స్టేటస్, 24 గంటలు కనిపిస్తుంది",writeStatus:"స్టేటస్ రాయండి…",postStatus:"స్టేటస్ పోస్ట్ చేయండి",closeFriendsOnly:"సన్నిహిత స్నేహితులు మాత్రమే",noStatus:"ఇంకా స్టేటస్ లేదు. పైన మొదటిది పోస్ట్ చేయండి.",contactsSub:"ప్రత్యక్ష సందేశం ప్రారంభించడానికి వ్యక్తిని నొక్కండి",channels:"ఛానెల్‌లు",channelName:"ఛానెల్ పేరు",createChannel:"ఛానెల్ సృష్టించండి",people:"వ్యక్తులు",searchChats:"చాట్‌లు వెతకండి",archivedChats:"ఆర్కైవ్ చాట్‌లు",backToChats:"చాట్‌లకు తిరిగి",noChatsMatch:"చాట్‌లు లేవు. శోధన క్లియర్ చేయండి లేదా కాంటాక్ట్స్ తెరవండి.",noArchived:"ఆర్కైవ్ చాట్‌లు లేవు.",clearSearch:"శోధన క్లియర్ చేయండి",openContacts:"కాంటాక్ట్స్ తెరవండి",groupSettings:"గ్రూప్ సెట్టింగ్స్",members:"సభ్యులు",member:"సభ్యుడు",creator:"సృష్టికర్త",groupAdmin:"గ్రూప్ అడ్మిన్",makeAdmin:"అడ్మిన్ చేయండి",removeAdmin:"అడ్మిన్ తీసివేయండి",removeMember:"తీసివేయండి",addMember:"సభ్యుని జోడించండి",groupName:"గ్రూప్ పేరు",groupDesc:"గ్రూప్ వివరణ",saveGroup:"గ్రూప్ సేవ్ చేయండి",changePhoto:"గ్రూప్ ఫోటో అప్‌లోడ్ / మార్చండి",onlyAdminsEdit:"సృష్టికర్త మరియు గ్రూప్ అడ్మిన్‌లు మాత్రమే ఈ గ్రూప్‌ను సవరించగలరు.",you:"మీరు"},
 kn:{home:"ಹೋಮ್",chats:"ಚಾಟ್‌ಗಳು",chat:"ಚಾಟ್",contacts:"ಸಂಪರ್ಕಗಳು",status:"ಸ್ಟೇಟಸ್",feed:"ಫೀಡ್",settings:"ಸೆಟ್ಟಿಂಗ್‌ಗಳು",profile:"ಪ್ರೊಫೈಲ್",logout:"ಲಾಗೌಟ್",admin:"ಅಡ್ಮಿನ್",personal:"ವೈಯಕ್ತಿಕ ಸಂದೇಶಗಳು",explore:"ಅನ್ವೇಷಿಸಿ",lobby:"ಲಾಬಿ",onlineNow:"ಈಗ ಆನ್‌ಲೈನ್",yourStory:"ನಿಮ್ಮ ಸ್ಟೋರಿ",noStories:"ಇನ್ನೂ ಸ್ಟೋರಿಗಳಿಲ್ಲ.",noPersonal:"ವೈಯಕ್ತಿಕ ಸಂದೇಶಗಳಿಲ್ಲ. Contacts ತೆರೆಯಿರಿ.",settingsPrivacy:"ಸೆಟ್ಟಿಂಗ್‌ಗಳು & ಗೌಪ್ಯತೆ",privateAccount:"ಖಾಸಗಿ ಖಾತೆ",editProfile:"ಪ್ರೊಫೈಲ್ ಸಂಪಾದಿಸಿ",displayName:"ಪ್ರದರ್ಶನ ಹೆಸರು",username:"ಬಳಕೆದಾರ ಹೆಸರು (@handle)",setUsername:"ಬಳಕೆದಾರ ಹೆಸರು ಹೊಂದಿಸಿ",photoUrl:"ಫೋಟೋ URL",bio:"ಬಯೋ",appearance:"ನೋಟ",themeMode:"ಥೀಮ್ ಮೋಡ್",system:"ಸಿಸ್ಟಮ್",dark:"ಡಾರ್ಕ್",light:"ಲೈಟ್",themeColour:"ಥೀಮ್ ಬಣ್ಣ",appLogo:"ಆಪ್ ಲೋಗೋ (ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಮಾತ್ರ)",chatWallpaper:"ಚಾಟ್ ವಾಲ್‌ಪೇಪರ್ / ಥೀಮ್",themeBackground:"ಥೀಮ್ ಹಿನ್ನೆಲೆ (ಇಡೀ ಆಪ್)",bgDefault:"ಡಿಫಾಲ್ಟ್",bgColour:"ಬಣ್ಣ",bgGradient:"ಗ್ರೇಡಿಯಂಟ್",bgImage:"ಚಿತ್ರ URL",bgImageUrl:"ಹಿನ್ನೆಲೆ ಚಿತ್ರ URL (https)",removeBg:"ಹಿನ್ನೆಲೆ ತೆಗೆದುಹಾಕಿ",language:"ಭಾಷೆ",appLanguage:"ಆಪ್ ಭಾಷೆ",saveSettings:"ಸೆಟ್ಟಿಂಗ್‌ಗಳನ್ನು ಉಳಿಸಿ",notifications:"ಅಧಿಸೂಚನೆಗಳು",blockedUsers:"ಬ್ಲಾಕ್ ಮಾಡಿದವರು",noBlocked:"ಯಾರನ್ನೂ ಬ್ಲಾಕ್ ಮಾಡಿಲ್ಲ.",unblock:"ಅನ್‌ಬ್ಲಾಕ್",complete:"ಪೂರ್ಣ",personalChats:"ವೈಯಕ್ತಿಕ ಚಾಟ್‌ಗಳು",stories:"ಸ್ಟೋರಿಗಳು",posts:"ಪೋಸ್ಟ್‌ಗಳು",emailPrivate:"ನಿಮ್ಮ ಇಮೇಲ್ ಖಾಸಗಿ.",broadcast:"ಪ್ರಸಾರ ಪಟ್ಟಿಗಳು",broadcastSend:"ಪ್ರಸಾರ ಕಳುಹಿಸಿ",broadcastNew:"ಹೊಸ ಪ್ರಸಾರ ಪಟ್ಟಿ",calls:"ಕರೆಗಳು",chooseLanguage:"ನಿಮ್ಮ ಭಾಷೆಯನ್ನು ಆರಿಸಿ",loginGoogle:"Google ಮೂಲಕ ಲಾಗಿನ್ ಮಾಡಿ",loginHelp:"ಚಾಟ್, ಕರೆ, ಸ್ಟೋರಿ ಮತ್ತು ROCK AI — ಎಲ್ಲರಿಗೂ ಉಚಿತ.",welcome:"ROCK CHATಗೆ ಸ್ವಾಗತ",helpTitle:"ಹೊಸಬರೇ? 4 ಸುಲಭ ಹಂತಗಳಲ್ಲಿ ಪ್ರಾರಂಭಿಸಿ",help1:"1. ಚಾಟ್‌ಗಳನ್ನು ಒತ್ತಿ ವ್ಯಕ್ತಿ ಅಥವಾ ಲಾಬಿಯನ್ನು ತೆರೆಯಿರಿ",help2:"2. ಚಾಟ್‌ಗಳು → ಗುಂಪು ರಚಿಸಿ ಇಂದ ಗುಂಪು ರಚಿಸಿ",help3:"3. ಫೋಟೋ ಅಥವಾ ಪಠ್ಯ ಪೋಸ್ಟ್ ಮಾಡಲು ಸ್ಟೋರಿ ಒತ್ತಿರಿ",help4:"4. ROCK AIಗೆ ಏನನ್ನಾದರೂ ಕೇಳಲು AI ಒತ್ತಿರಿ",helpClose:"ಸಹಾಯ ಮರೆಮಾಡಿ",openSource:"GitHubನಲ್ಲಿ ಮುಕ್ತ ಮೂಲ (MIT)",story:"ಸ್ಟೋರಿ",savedMessages:"ಉಳಿಸಿದ ಸಂದೇಶಗಳು",everyoneSignedIn:"ಸೈನ್ ಇನ್ ಮಾಡಿದ ಎಲ್ಲರೂ",adminPanel:"ನಿರ್ವಾಹಕ ಫಲಕ",adminOnly:"ನಿರ್ವಾಹಕ ಮಾತ್ರ · Firestore ನಿಯಮಗಳಿಂದ ಜಾರಿ",searchAdmin:"ಬಳಕೆದಾರರು, ಕೊಠಡಿಗಳು, ಸಂದೇಶಗಳು, ಪೋಸ್ಟ್‌ಗಳನ್ನು ಹುಡುಕಿ…",reports:"ವರದಿಗಳು — ನಿಷೇಧಿಸಿ ಅಥವಾ ತೆಗೆದುಹಾಕಿ",usersAdmin:"ಬಳಕೆದಾರರು — ನಿಷೇಧ, ಮರುಹೊಂದಿಸಿ ಅಥವಾ ಪ್ರೊಫೈಲ್ ಅಳಿಸಿ",recentMessages:"ಇತ್ತೀಚಿನ ಸಂದೇಶಗಳು — ಅಳಿಸಿ",storiesAdmin:"ಸ್ಟೋರಿಗಳು — ಅಳಿಸಿ ಅಥವಾ ಲೇಖಕರನ್ನು ನಿಷೇಧಿಸಿ",ban:"ನಿಷೇಧಿಸಿ",unban:"ನಿಷೇಧ ತೆಗೆದುಹಾಕಿ",banUser:"ಬಳಕೆದಾರರನ್ನು ನಿಷೇಧಿಸಿ",dismiss:"ತೆಗೆದುಹಾಕಿ",delete:"ಅಳಿಸಿ",accept:"ಸ್ವೀಕರಿಸಿ",reject:"ತಿರಸ್ಕರಿಸಿ",endCall:"ಕರೆ ಮುಗಿಸಿ",mute:"ಮ್ಯೂಟ್",unmute:"ಅನ್‌ಮ್ಯೂಟ್",cameraOn:"ಕ್ಯಾಮೆರಾ ಆನ್",cameraOff:"ಕ್ಯಾಮೆರಾ ಆಫ್",flipCamera:"ಕ್ಯಾಮೆರಾ ಬದಲಾಯಿಸಿ",shareScreen:"ಪರದೆ ಹಂಚಿಕೊಳ್ಳಿ",speaker:"ಸ್ಪೀಕರ್",earpiece:"ಇಯರ್‌ಪೀಸ್",fullScreen:"ಪೂರ್ಣ ಪರದೆ",voiceCall:"ಧ್ವನಿ ಕರೆ",videoCall:"ವೀಡಿಯೊ ಕರೆ",messageDm:"ಸಂದೇಶ / DM",close:"ಮುಚ್ಚಿ",previous:"ಹಿಂದಿನ",next:"ಮುಂದಿನ",highlight:"ಹೈಲೈಟ್",peopleGroups:"ಜನರು, ಗುಂಪುಗಳು, ಚಾನೆಲ್‌ಗಳು",postsReels:"ಪೋಸ್ಟ್‌ಗಳು ಮತ್ತು ರೀಲ್‌ಗಳು",storiesHighlights:"ಸ್ಟೋರಿಗಳು, ಹೈಲೈಟ್‌ಗಳು, ಆಪ್ತ ಸ್ನೇಹಿತರು",privateNotes:"ನಿಮ್ಮ ಖಾಸಗಿ ಕ್ಲೌಡ್ ಟಿಪ್ಪಣಿಗಳು",reportsUsers:"ವರದಿಗಳು, ಬಳಕೆದಾರರು, ಮಧ್ಯಸ್ಥಿಕೆ",adminCheck:"ನಿರ್ವಾಹಕ ಪ್ರವೇಶ ಪರಿಶೀಲನೆ",feedSub:"ROCK CHAT ಬಳಕೆದಾರರ ಪೋಸ್ಟ್‌ಗಳು",writePost:"ಪೋಸ್ಟ್ ಬರೆಯಿರಿ…",postBtn:"ಪೋಸ್ಟ್ ಮಾಡಿ",noPosts:"ಇನ್ನೂ ಪೋಸ್ಟ್‌ಗಳಿಲ್ಲ. ಮೇಲೆ ಮೊದಲ ಪೋಸ್ಟ್ ಬರೆಯಿರಿ.",statusSub:"ಪಠ್ಯ ಸ್ಥಿತಿ, 24 ಗಂಟೆ ಕಾಣಿಸುತ್ತದೆ",writeStatus:"ಸ್ಥಿತಿ ಬರೆಯಿರಿ…",postStatus:"ಸ್ಥಿತಿ ಪೋಸ್ಟ್ ಮಾಡಿ",closeFriendsOnly:"ಆಪ್ತ ಸ್ನೇಹಿತರು ಮಾತ್ರ",noStatus:"ಇನ್ನೂ ಸ್ಥಿತಿ ಇಲ್ಲ. ಮೇಲೆ ಮೊದಲನೆಯದನ್ನು ಪೋಸ್ಟ್ ಮಾಡಿ.",contactsSub:"ನೇರ ಸಂದೇಶ ಪ್ರಾರಂಭಿಸಲು ವ್ಯಕ್ತಿಯನ್ನು ಒತ್ತಿರಿ",channels:"ಚಾನೆಲ್‌ಗಳು",channelName:"ಚಾನೆಲ್ ಹೆಸರು",createChannel:"ಚಾನೆಲ್ ರಚಿಸಿ",people:"ಜನರು",searchChats:"ಚಾಟ್‌ಗಳನ್ನು ಹುಡುಕಿ",archivedChats:"ಆರ್ಕೈವ್ ಚಾಟ್‌ಗಳು",backToChats:"ಚಾಟ್‌ಗಳಿಗೆ ಹಿಂತಿರುಗಿ",noChatsMatch:"ಚಾಟ್‌ಗಳಿಲ್ಲ. ಹುಡುಕಾಟ ತೆರವುಗೊಳಿಸಿ ಅಥವಾ ಸಂಪರ್ಕಗಳನ್ನು ತೆರೆಯಿರಿ.",noArchived:"ಆರ್ಕೈವ್ ಚಾಟ್‌ಗಳಿಲ್ಲ.",clearSearch:"ಹುಡುಕಾಟ ತೆರವುಗೊಳಿಸಿ",openContacts:"ಸಂಪರ್ಕಗಳನ್ನು ತೆರೆಯಿರಿ",groupSettings:"ಗುಂಪು ಸೆಟ್ಟಿಂಗ್‌ಗಳು",members:"ಸದಸ್ಯರು",member:"ಸದಸ್ಯ",creator:"ರಚನೆಕಾರ",groupAdmin:"ಗುಂಪು ನಿರ್ವಾಹಕ",makeAdmin:"ನಿರ್ವಾಹಕ ಮಾಡಿ",removeAdmin:"ನಿರ್ವಾಹಕ ತೆಗೆದುಹಾಕಿ",removeMember:"ತೆಗೆದುಹಾಕಿ",addMember:"ಸದಸ್ಯರನ್ನು ಸೇರಿಸಿ",groupName:"ಗುಂಪಿನ ಹೆಸರು",groupDesc:"ಗುಂಪಿನ ವಿವರಣೆ",saveGroup:"ಗುಂಪನ್ನು ಉಳಿಸಿ",changePhoto:"ಗುಂಪು ಫೋಟೋ ಅಪ್‌ಲೋಡ್ / ಬದಲಾಯಿಸಿ",onlyAdminsEdit:"ರಚನೆಕಾರ ಮತ್ತು ಗುಂಪು ನಿರ್ವಾಹಕರು ಮಾತ್ರ ಈ ಗುಂಪನ್ನು ಸಂಪಾದಿಸಬಹುದು.",you:"ನೀವು"},
};
// Single IST conversion only (no manual offset = no double shift). Pending
// server timestamps can read slightly in the future; clamp those to now.
const fmtTime = (t?: Timestamp | null) => { if (!t) return ""; const ms = Math.min(t.toMillis(), Date.now()); return new Date(ms).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }); };
const storyAgo = (t?: Timestamp | null) => { if (!t) return ""; const sec = Math.max(0, Math.floor((Date.now() - Math.min(t.toMillis(), Date.now())) / 1000)); if (sec < 60) return "just now"; const m = Math.floor(sec / 60); if (m < 60) return `${m}m ago`; const h = Math.floor(m / 60); return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`; };
const istDay = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
// Presence heartbeat is every 30s (web) / 45s (native). A crashed or
// closed tab can leave online=true behind forever, so readers must also
// require a fresh lastSeen — never trust the boolean alone.
const PRESENCE_FRESH_MS = 120000;
function isOnline(p?: Profile | null, now: number = Date.now()): boolean {
  if (!p?.online || !p.lastSeen) return false;
  const seen = Math.min(p.lastSeen.toMillis(), now);
  return now - seen < PRESENCE_FRESH_MS;
}
function lastSeenText(p?: Profile | null, now: number = Date.now()) {
  if (!p) return "";
  if (isOnline(p, now)) return "online now";
  if (!p.lastSeen) return "offline";
  const seenMs = Math.min(p.lastSeen.toMillis(), now);
  const mins = Math.floor((now - seenMs) / 60000);
  if (mins < 1) return "last seen just now";
  if (mins < 60) return `last seen ${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `last seen ${hours}h ago`;
  const d = new Date(seenMs);
  return `last seen ${istDay(d)} ${fmtTime(p.lastSeen)}`;
}

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(!firebaseConfigured);
  const [msgs, setMsgs] = useState<Msg[]>([]); const [rawMsgs, setRawMsgs] = useState<Msg[]>([]);
  const [pinnedCursor, setPinnedCursor] = useState("");
  const [text, setText] = useState(""); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [profiles, setProfiles] = useState<Profile[]>([]); const [myProfile, setMyProfile] = useState<Profile | null>(null); const [presenceNow, setPresenceNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setPresenceNow(Date.now()), 30000); return () => clearInterval(id); }, []);
  const [incomingFollowReqs, setIncomingFollowReqs] = useState<FollowRequest[]>([]); const [outgoingFollowReqs, setOutgoingFollowReqs] = useState<FollowRequest[]>([]); const followSyncRef = useRef<Set<string>>(new Set());
  // Account privacy (shared web/native model): users/{uid}.accountPrivacy
  // 'public'|'private' (absent = public), profilePicVisibility
  // 'everyone'|'friends' (absent = everyone), followers = approved follower
  // uids on the public doc. 'Friends' for the profile photo = approved
  // followers of the owner, or the owner themself.
  const profileOf = (uid?: string | null): Profile | undefined => !uid ? undefined : uid === user?.uid ? (myProfile || undefined) : profiles.find(p => p.uid === uid);
  const isApprovedFollower = (ownerUid: string) => !!user && (ownerUid === user.uid || (profileOf(ownerUid)?.followers || []).includes(user.uid));
  const canSeeFullProfile = (ownerUid: string) => profileOf(ownerUid)?.accountPrivacy !== "private" || isApprovedFollower(ownerUid);
  const visiblePhoto = (ownerUid: string | null | undefined, photo?: string): string | undefined => {
    if (!photo) return undefined;
    if (!ownerUid || ownerUid === user?.uid) return photo;
    const owner = profileOf(ownerUid);
    if (owner?.profilePicVisibility === "friends" && !(owner.followers || []).includes(user?.uid || "")) return undefined;
    return photo;
  };
  const followStateOf = (uid: string): "following" | "requested" | "none" => {
    const target = profileOf(uid);
    if ((target?.followers || []).includes(user?.uid || "")) return "following";
    if ((myProfile?.following || []).includes(uid) && target?.accountPrivacy !== "private") return "following";
    if (outgoingFollowReqs.some(r => r.targetUid === uid)) return "requested";
    return "none";
  };
  const followLabel = (uid: string) => followStateOf(uid) === "following" ? "Following · പിന്തുടരുന്നു" : followStateOf(uid) === "requested" ? "Requested · അഭ്യർത്ഥിച്ചു" : "Follow · പിന്തുടരൂ";

  const [room, setRoom] = useState<RoomInfo>({ id: "lobby", title: "ROCK CHAT Lobby", type: "lobby", members: [] });
  const [myRooms, setMyRooms] = useState<RoomInfo[]>([]);
  const [prefs, setPrefs] = useState<Record<string, Pref>>({}); const [clearTarget, setClearTarget] = useState<{ id: string; title: string } | null>(null); const [clearBusy, setClearBusy] = useState(false); const [clearedRooms, setClearedRooms] = useState<Record<string, number>>({});
  const [starred, setStarred] = useState<Set<string>>(new Set());
  const [statuses, setStatuses] = useState<StatusPost[]>([]); const [statusText, setStatusText] = useState("");
  const [storyView, setStoryView] = useState<number | null>(null); const [storyZoomed, setStoryZoomed] = useState(false); const [storyMusic, setStoryMusic] = useState<StoryMusic | null>(null); const [storyProgress, setStoryProgress] = useState(0); const storyProgressRef = useRef(0); const [storyHeld, setStoryHeld] = useState(false); const [storyReplyFocus, setStoryReplyFocus] = useState(false); const [profileView, setProfileView] = useState<string | null>(null);
  const [storyReplyText, setStoryReplyText] = useState(""); const [storyReplyBusy, setStoryReplyBusy] = useState(false); const [storyReplySentId, setStoryReplySentId] = useState(""); const [storyEmoji, setStoryEmoji] = useState<{ id: string; emoji: string } | null>(null); const [storyReplyError, setStoryReplyError] = useState<{ id: string; text: string; message: string } | null>(null); const [callMiniPos, setCallMiniPos] = useState<{ x: number; y: number } | null>(null); const storyReplyBusyRef = useRef(false); const busyActionsRef = useRef<Set<string>>(new Set()); const claimAction = (k: string) => { if (busyActionsRef.current.has(k)) return false; busyActionsRef.current.add(k); return true; }; const releaseAction = (k: string) => busyActionsRef.current.delete(k);
  useEffect(() => { const hide = () => { if (document.hidden) { setOpenedOnce(new Set()); setOpenedZap(new Set()); } }; document.addEventListener("visibilitychange", hide); window.addEventListener("blur", hide); return () => { document.removeEventListener("visibilitychange", hide); window.removeEventListener("blur", hide); }; }, []);
  useEffect(() => { if (!notice) return; const tm = setTimeout(() => setNotice(""), 4000); return () => clearTimeout(tm); }, [notice]);
  useEffect(() => { setStoryReplyText(""); setStoryReplySentId(""); storyProgressRef.current = 0; setStoryProgress(0); setStoryHeld(false); setStoryReplyFocus(false); setStoryMenuOpen(false); setStoryViewers(null); setStoryViewersFor(""); setStoryViewersError(""); }, [storyView]);
  const storyOpen = storyView !== null;
  useEffect(() => { if (!storyOpen) return; window.history.pushState({ rockStory: true }, ""); const onPop = () => setStoryView(null); window.addEventListener("popstate", onPop); return () => window.removeEventListener("popstate", onPop); }, [storyOpen]);
  useEffect(() => { const vv = window.visualViewport; if (!vv) return; const apply = () => { const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop); document.documentElement.style.setProperty("--kb-inset", `${kb}px`); document.documentElement.dataset.keyboard = kb > 120 ? "1" : ""; }; apply(); vv.addEventListener("resize", apply); vv.addEventListener("scroll", apply); return () => { vv.removeEventListener("resize", apply); vv.removeEventListener("scroll", apply); delete document.documentElement.dataset.keyboard; }; }, []);
  const [themeMode, setThemeMode] = useState<"system"|"dark"|"light">("system"); const [resolvedTheme, setResolvedTheme] = useState<"dark"|"light">("dark");
  const [presetId, setPresetId] = useState<ThemePresetId>(DEFAULT_DARK_PRESET);
  const [accent, setAccent] = useState("#0a84ff");
  const [uiLang, setUiLang] = useState<UiLang>("en"); const t = { ...STR.en, ...STR[uiLang] }; const [showHelp, setShowHelp] = useState(() => { try { return localStorage.getItem("rockchat-help-dismissed") !== "1"; } catch { return true; } }); const dismissHelp = () => { setShowHelp(false); try { localStorage.setItem("rockchat-help-dismissed", "1"); } catch {} };
  useEffect(() => { if (!showHelp) return; const tm = setTimeout(dismissHelp, 3000); const onPop = () => dismissHelp(); window.addEventListener("popstate", onPop); return () => { clearTimeout(tm); window.removeEventListener("popstate", onPop); }; }, [showHelp]); const [loginBusy, setLoginBusy] = useState(false);
  const [bgKind, setBgKind] = useState<"default"|"colour"|"gradient"|"image">("default");
  const [bgColor1, setBgColor1] = useState("#241047"); const [bgColor2, setBgColor2] = useState("#0b3b4d"); const [bgImageUrl, setBgImageUrl] = useState("");
  const [dotsOpen, setDotsOpen] = useState(""); const [composerMoreOpen, setComposerMoreOpen] = useState(false); const [panel, setPanel] = useState<"home" | "chats" | "community" | "contacts" | "calls" | "settings" | "ai" | "status" | "feed" | "admin" | "support">("home");
  useEffect(() => { const params = new URLSearchParams(window.location.search); const q = params.get("panel"); if (q && ["home","chats","community","contacts","calls","settings","ai","status","feed","admin","support"].includes(q)) setPanel(q as typeof panel); const invite = (params.get("invite") || params.get("user") || "").replace(/^@/, "").trim(); if (invite) { setSearch(invite); setPanel("contacts"); setNotice(`@${invite} — Contacts-ൽ തിരയുന്നു / Find @${invite} in Contacts below.`); } }, []);
  useEffect(() => { document.querySelectorAll(".home-scroll,.profile-page,.status-scroll,.admin-scroll,.panel-scroll").forEach(el => { (el as HTMLElement).scrollTop = 0; }); }, [panel]);
  const [mobileList, setMobileList] = useState(false); const [search, setSearch] = useState(""); const [msgSearch, setMsgSearch] = useState(""); const [showMsgSearch, setShowMsgSearch] = useState(false); const [showArchived, setShowArchived] = useState(false); const [recentMediaOpen, setRecentMediaOpen] = useState(false);
  const [bulkSelect, setBulkSelect] = useState(false); const [selectedChats, setSelectedChats] = useState<string[]>([]); const [bulkBusy, setBulkBusy] = useState(false); const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const [formName, setFormName] = useState(""); const [formPhoto, setFormPhoto] = useState(""); const [formBio, setFormBio] = useState(""); const [formCover, setFormCover] = useState(""); const coverRef = useRef<HTMLInputElement>(null); 
  const [activeMsgId, setActiveMsgId] = useState(""); const msgPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [replyTo, setReplyTo] = useState<Msg | null>(null); const [editing, setEditing] = useState<Msg | null>(null); const [forwardMsg, setForwardMsg] = useState<Msg | null>(null);
  const [typingNames, setTypingNames] = useState<string[]>([]);
  const [groupTitle, setGroupTitle] = useState(""); const [groupDesc, setGroupDesc] = useState(""); const [groupSel, setGroupSel] = useState<Set<string>>(new Set()); const [groupSearch, setGroupSearch] = useState(""); const [groupPhotoFile, setGroupPhotoFile] = useState<File | null>(null); const [groupPhotoPreview, setGroupPhotoPreview] = useState(""); const [groupInfo, setGroupInfo] = useState(false); const [editGroupName, setEditGroupName] = useState(""); const [editGroupDesc, setEditGroupDesc] = useState(""); const [groupVisibility, setGroupVisibility] = useState<"public" | "private">("private"); const [editGroupVisibility, setEditGroupVisibility] = useState<"public" | "private">("private"); const [publicGroups, setPublicGroups] = useState<RoomInfo[]>([]); const [groupJoinRequests, setGroupJoinRequests] = useState<{ uid: string; name: string }[]>([]); const [inviteGroupId, setInviteGroupId] = useState(""); const [requestedGroups, setRequestedGroups] = useState<Set<string>>(new Set()); const groupPhotoRef = useRef<HTMLInputElement>(null); const changeGroupPhotoRef = useRef<HTMLInputElement>(null); const changeGroupCoverRef = useRef<HTMLInputElement>(null);
  // Group invite link (?group=<roomId>) opens the invite card in Contacts.
  useEffect(() => { const gid = (new URLSearchParams(window.location.search).get("group") || "").trim(); if (/^[A-Za-z0-9_-]{1,128}$/.test(gid)) { setInviteGroupId(gid); setPanel("contacts"); } }, []);
  // Group cover editor: crop frame is 16:7; x/y = focal point %, zoom 1-3.
  const [groupCoverEdit, setGroupCoverEdit] = useState<{ file: File; url: string; zoom: number; x: number; y: number; busy: boolean } | null>(null);
  const groupCoverDragRef = useRef<{ px: number; py: number; x: number; y: number; w: number; h: number } | null>(null);
  const [addSel, setAddSel] = useState(""); const [groupStatusText, setGroupStatusText] = useState(""); const [groupStatusBusy, setGroupStatusBusy] = useState(false);
  const [formUsername, setFormUsername] = useState(""); const [channelTitle, setChannelTitle] = useState("");
  const [folderFilter, setFolderFilter] = useState("All"); const [silent, setSilent] = useState(false);
  const [scheduleAt, setScheduleAt] = useState(""); const [showPoll, setShowPoll] = useState(false);
  const [pollQ, setPollQ] = useState(""); const [pollOpts, setPollOpts] = useState("Yes\nNo");
  const [showEvents, setShowEvents] = useState(false);
  const [posts, setPosts] = useState<Post[]>([]); const [postText, setPostText] = useState("");
  const [comments, setComments] = useState<Record<string, Comment[]>>({}); const [commentText, setCommentText] = useState<Record<string, string>>({});
  const [highlights, setHighlights] = useState<Highlight[]>([]); const [archivedStories, setArchivedStories] = useState<StatusPost[]>([]); const [highlightPickerOpen, setHighlightPickerOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]); const [profileViewsCount, setProfileViewsCount] = useState<number | null>(null);
  const [fetchedProfile, setFetchedProfile] = useState<Profile | null>(null); const [profilePosts, setProfilePosts] = useState<Post[]>([]); const [profileHighlights, setProfileHighlights] = useState<Highlight[]>([]);
  const [myFollowers, setMyFollowers] = useState<string[]>([]); const [profileFollows, setProfileFollows] = useState<{ followers: string[]; following: string[] }>({ followers: [], following: [] }); const [profileList, setProfileList] = useState<"posts" | "followers" | "following" | null>(null);
  const [photoEdit, setPhotoEdit] = useState<{ file: File; url: string; rotate: number; crop: string; filter: string; brightness: number } | null>(null);
  const [sharePost, setSharePost] = useState<Post | null>(null); const [chatThemeOpen, setChatThemeOpen] = useState(false); const chatThemeFileRef = useRef<HTMLInputElement>(null);
  const [photoView, setPhotoView] = useState<{ url: string; name: string } | null>(null); const [highlightView, setHighlightView] = useState<Highlight | null>(null); const [highlightList, setHighlightList] = useState<Highlight[]>([]); const storyTouchX = useRef<number | null>(null); const highlightTouchX = useRef<number | null>(null); const storySwipeAt = useRef(0); const highlightSwipeAt = useRef(0); const [exportBusy, setExportBusy] = useState(false);
  const [storyAudienceMode, setStoryAudienceMode] = useState<"everyone" | "close" | "selected">("everyone"); const [storySelected, setStorySelected] = useState<Set<string>>(new Set()); const [storyPickSearch, setStoryPickSearch] = useState("");
  const [seenStories, setSeenStories] = useState<Set<string>>(new Set()); const [storyMenuOpen, setStoryMenuOpen] = useState(false);
  const [storyViewers, setStoryViewers] = useState<{ uid: string; name: string; seenAt?: Timestamp | null }[] | null>(null); const [storyAudienceNames, setStoryAudienceNames] = useState<{ storyId: string; uids: string[] }>({ storyId: "", uids: [] }); const audienceMigratingRef = useRef<Set<string>>(new Set()); const [storyViewersFor, setStoryViewersFor] = useState(""); const [storyViewersError, setStoryViewersError] = useState(""); const [storyViewersOpen, setStoryViewersOpen] = useState(false);
  useEffect(() => { try { const raw = localStorage.getItem("rockchat-seen-stories"); if (raw) setSeenStories(new Set(JSON.parse(raw) as string[])); const aud = JSON.parse(localStorage.getItem("rockchat-story-audience") || "null") as { mode?: string; selected?: string[] } | null; if (aud && (aud.mode === "close" || aud.mode === "selected" || aud.mode === "everyone")) { setStoryAudienceMode(aud.mode); setStorySelected(new Set(aud.selected || [])); } } catch {} }, []);
  useEffect(() => { try { localStorage.setItem("rockchat-story-audience", JSON.stringify({ mode: storyAudienceMode, selected: [...storySelected] })); } catch {} }, [storyAudienceMode, storySelected]); const [channels, setChannels] = useState<RoomInfo[]>([]); const postPhotoRef = useRef<HTMLInputElement>(null); const storyPhotoRef = useRef<HTMLInputElement>(null); const storyCameraRef = useRef<HTMLInputElement>(null); const storyMultiRef = useRef<HTMLInputElement>(null); const [uploadStage, setUploadStage] = useState(""); const [postMenuId, setPostMenuId] = useState(""); const [editingPostId, setEditingPostId] = useState(""); const [editPostText, setEditPostText] = useState(""); const [profileTab, setProfileTab] = useState<"posts" | "photos">("posts"); const [profilePhotoPostId, setProfilePhotoPostId] = useState(""); const [editSlowMode, setEditSlowMode] = useState(0); const slowLastSentRef = useRef<Record<string, number>>({}); const [devices, setDevices] = useState<{ id: string; label?: string; platform?: string; lastActiveAt?: Timestamp | null; createdAt?: Timestamp | null }[]>([]); const [myDeviceId, setMyDeviceId] = useState("");
  const [isAdmin, setIsAdmin] = useState(false); const [adminChecked, setAdminChecked] = useState(false); const [banned, setBanned] = useState(false);
  const [adminReports, setAdminReports] = useState<{ id: string; reporterId: string; reportedUid: string; reason?: string; kind?: string; note?: string; snapshotText?: string; mediaUrl?: string; roomId?: string; messageId?: string; storyId?: string; reportedName?: string }[]>([]); const [adminDetailUid, setAdminDetailUid] = useState(""); const [stickerSearch, setStickerSearch] = useState("");
  const [adminBans, setAdminBans] = useState<Set<string>>(new Set());
  const [adminMsgs, setAdminMsgs] = useState<(Msg & { roomId: string })[]>([]);
  const [adminStatuses, setAdminStatuses] = useState<StatusPost[]>([]);
  const [adminRooms, setAdminRooms] = useState<RoomInfo[]>([]);
  const [adminComments, setAdminComments] = useState<(Comment & { postId: string })[]>([]);
  const [adminHighlights, setAdminHighlights] = useState<Highlight[]>([]);
  const [adminSearch, setAdminSearch] = useState("");
  const [appConfig, setAppConfig] = useState<{ announcement?: string; maintenance?: boolean; aiEnabled?: boolean; feedEnabled?: boolean; storiesEnabled?: boolean; updateNotice?: string }>({});
  const [adminUploads, setAdminUploads] = useState<{ uploadsToday: number; chunksToday: number; bytesToday: number } | null>(null); const [adminUploadsError, setAdminUploadsError] = useState(false);
  const [adminAudit, setAdminAudit] = useState<{ id: string; action?: string; detail?: string; byName?: string; createdAt?: Timestamp | null }[]>([]);
  const [aiStatusText, setAiStatusText] = useState("");
  const [scheduled, setScheduled] = useState<{ id: string; roomId: string; text: string; e2ee?: E2eeBlob; sendAt?: Timestamp | null }[]>([]);
  const [broadcastLists, setBroadcastLists] = useState<BroadcastList[]>([]); const [broadcastLoadError, setBroadcastLoadError] = useState(false);
  const [broadcastEditId, setBroadcastEditId] = useState<string | null>(null); const [broadcastFormOpen, setBroadcastFormOpen] = useState(false);
  const [broadcastName, setBroadcastName] = useState(""); const [broadcastSel, setBroadcastSel] = useState<Set<string>>(new Set()); const [broadcastSearch, setBroadcastSearch] = useState("");
  const [broadcastTargetId, setBroadcastTargetId] = useState(""); const [broadcastText, setBroadcastText] = useState("");
  const [broadcastBusy, setBroadcastBusy] = useState(false); const [broadcastResults, setBroadcastResults] = useState<BroadcastResult[]>([]);
  const endRef = useRef<HTMLDivElement>(null); const msgAreaRef = useRef<HTMLDivElement>(null); const nearBottomRef = useRef(true); const initialScrollRoomRef = useRef(""); const initialScrollUntilRef = useRef(0); const lastMsgKeyRef = useRef(""); const fileRef = useRef<HTMLInputElement>(null); const photoRef = useRef<HTMLInputElement>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null); const [storageDown, setStorageDown] = useState(false); const [notifState, setNotifState] = useState(""); const [msgLimit, setMsgLimit] = useState(100); const [seenRooms, setSeenRooms] = useState<Record<string, number>>({}); const [backupPass, setBackupPass] = useState(""); const [backupCode, setBackupCode] = useState(""); const [restoreCode, setRestoreCode] = useState(""); const [backupMsg, setBackupMsg] = useState(""); const [viewOnceNext, setViewOnceNext] = useState(false); const [disappear, setDisappear] = useState(false); const [locked, setLocked] = useState(false); const [pinInput, setPinInput] = useState(""); const [openedOnce, setOpenedOnce] = useState<Set<string>>(new Set()); const [zapOpen, setZapOpen] = useState(false); const [openedZap, setOpenedZap] = useState<Set<string>>(new Set()); const zapCleanupRef = useRef<Set<string>>(new Set());
  const [recording, setRecording] = useState(false);
  // Zaps expire after 24h: visibleMsgs already hides expired ones for
  // everyone. The sender's client also best-effort deletes the expired
  // message + its free-upload chunks so the media does not linger in
  // Firestore. Rules only let the sender/admin delete, so if the sender
  // never returns the doc stays hidden in the UI but is not erased.
  useEffect(() => {
    if (!db || !user) return;
    for (const m of msgs) {
      if (!m.zap || m.senderId !== user.uid || !m.expiresAtMs || m.expiresAtMs >= Date.now()) continue;
      const key = `${room.id}:${m.id}`;
      if (zapCleanupRef.current.has(key)) continue;
      zapCleanupRef.current.add(key);
      void deleteFirestoreUpload(m.attachment?.url);
      void deleteDoc(doc(db, "rooms", room.id, "messages", m.id)).catch(() => {});
    }
  }, [msgs, room.id, user]); const [recSecs, setRecSecs] = useState(0); const recorderRef = useRef<MediaRecorder | null>(null); const chunksRef = useRef<Blob[]>([]); const recTimerRef = useRef<ReturnType<typeof setInterval> | null>(null); const recCancelRef = useRef(false);
  // Calls (WebRTC 1-1, Firestore signalling)
  const [callMin, setCallMin] = useState(false);
  const [groupCall, setGroupCall] = useState<{ active: boolean; mini: boolean }>({ active: false, mini: false });
  const [groupCtx, setGroupCtx] = useState<{ id: string; title: string; members: string[] } | null>(null);
  const [callState, setCallState] = useState<{ id: string; peerName: string; video: boolean; status: string; incoming?: boolean } | null>(null);
  const [callHistory, setCallHistory] = useState<{ id: string; caller: string; callee: string; callerName?: string; video?: boolean; status?: string; createdAt?: Timestamp | null }[]>([]);
  const swipeRef = useRef<{ id: string; x: number; y: number; t: number } | null>(null); const suppressChatClickRef = useRef(0); const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null); const localStreamRef = useRef<MediaStream | null>(null);
  const [muted, setMuted] = useState(false); const [callSwap, setCallSwap] = useState(false); const [stickers, setStickers] = useState(false); const [customStickers, setCustomStickers] = useState<string[]>(() => { try { const v = JSON.parse(localStorage.getItem("rockchat-custom-stickers") || "[]"); return Array.isArray(v) ? v.filter(x => typeof x === "string").slice(0, 24) : []; } catch { return []; } }); const stickerFileRef = useRef<HTMLInputElement | null>(null); const [speaker, setSpeaker] = useState(true); const [callVol, setCallVol] = useState(1); const [camOff, setCamOff] = useState(false); const [callSecs, setCallSecs] = useState(0); const facingRef = useRef<"user" | "environment">("user"); const [facing, setFacing] = useState<"user" | "environment">("user"); const lastConnStateRef = useRef<RTCPeerConnectionState | null>(null); const endedCallSoundIdRef = useRef<string | null>(null); const iceQueueRef = useRef<RTCIceCandidateInit[]>([]); const remoteSetRef = useRef(false);
  const callUnsubsRef = useRef<(() => void)[]>([]);
  const callMetaRef = useRef<{ id: string; mine: "caller" | "callee" } | null>(null);
  const myVideoRef = useRef(false); const peerVideoRef = useRef(false); const videoBusyRef = useRef(false);
  const localVideoRef = useRef<HTMLVideoElement>(null); const remoteVideoRef = useRef<HTMLVideoElement>(null); const remoteStreamRef = useRef<MediaStream | null>(null);
  useEffect(() => {
    const savedMode = localStorage.getItem("rockchat-theme") as typeof themeMode | null;
    const savedPreset = localStorage.getItem("rockchat-preset") as ThemePresetId | null;
    const savedAccent = localStorage.getItem("rockchat-accent"); localStorage.removeItem("rockchat-logo");
    if (savedMode === "system" || savedMode === "dark" || savedMode === "light") setThemeMode(savedMode);
    if (savedPreset && THEME_PRESETS.some(p => p.id === savedPreset)) setPresetId(savedPreset);
    if (savedAccent) setAccent(savedAccent);
    const sl = localStorage.getItem("rockchat-ui-lang") as UiLang | null; if (sl && STR[sl]) setUiLang(sl);
    const bk = localStorage.getItem("rockchat-bg-kind"); if (bk === "colour" || bk === "gradient" || bk === "image") setBgKind(bk);
    const b1 = localStorage.getItem("rockchat-bg-1"); if (b1) setBgColor1(b1);
    const b2 = localStorage.getItem("rockchat-bg-2"); if (b2) setBgColor2(b2);
    const bi = localStorage.getItem("rockchat-bg-image"); if (bi) setBgImageUrl(bi);
  }, []);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const apply = () => {
      const r = resolveThemeMode(themeMode, mq.matches);
      setResolvedTheme(r);
      applyThemeToDocument({ mode: themeMode, resolved: r, presetId, accent });
      try {
        localStorage.setItem("rockchat-theme", themeMode);
        localStorage.setItem("rockchat-preset", presetId);
        localStorage.setItem("rockchat-accent", accent);
      } catch {}
    };
    apply();
    mq.addEventListener("change", apply);
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === "rockchat-theme" && (ev.newValue === "system" || ev.newValue === "dark" || ev.newValue === "light")) setThemeMode(ev.newValue);
      if (ev.key === "rockchat-preset" && ev.newValue && THEME_PRESETS.some(p => p.id === ev.newValue)) setPresetId(ev.newValue as ThemePresetId);
      if (ev.key === "rockchat-accent" && ev.newValue && /^#[0-9a-fA-F]{3,8}$/.test(ev.newValue)) setAccent(ev.newValue);
    };
    window.addEventListener("storage", onStorage);
    return () => { mq.removeEventListener("change", apply); window.removeEventListener("storage", onStorage); };
  }, [themeMode, presetId, accent]);
  useEffect(() => {
    const onThemeChange = (e: Event) => {
      const detail = (e as CustomEvent<{ mode?: string; accent?: string; presetId?: string }>).detail;
      if (detail?.mode === "system" || detail?.mode === "dark" || detail?.mode === "light") setThemeMode(detail.mode);
      if (detail?.presetId && THEME_PRESETS.some(p => p.id === detail.presetId)) setPresetId(detail.presetId as ThemePresetId);
      if (detail?.accent && /^#[0-9a-fA-F]{3,8}$/.test(detail.accent)) setAccent(detail.accent);
    };
    window.addEventListener("rockchat-theme-change", onThemeChange);
    return () => window.removeEventListener("rockchat-theme-change", onThemeChange);
  }, []);
  const applyThemeTransition = (fn: () => void) => {
    const reduce = typeof window !== "undefined" && (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.lite === "1");
    const docVT = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (!reduce && typeof docVT.startViewTransition === "function") {
      docVT.startViewTransition(fn);
    } else {
      fn();
    }
  };
  const selectThemePreset = (tp: ThemePreset) => {
    applyThemeTransition(() => {
      setThemeMode(tp.mode);
      setPresetId(tp.id);
      setAccent(tp.accent);
      window.dispatchEvent(new CustomEvent("rockchat-theme-change", { detail: { mode: tp.mode, accent: tp.accent, presetId: tp.id } }));
    });
    setNotice(`${tp.name} theme applied`);
  };
  const activeThemePreset = resolveActivePreset(presetId, resolvedTheme);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (clearTarget && !clearBusy) setClearTarget(null);
      else if (groupInfo) setGroupInfo(false);
      else if (profileView) setProfileView(null);
      else if (storyView !== null) setStoryView(null);
      else if (dotsOpen) setDotsOpen("");
      else if (composerMoreOpen) setComposerMoreOpen(false);
      else if (activeMsgId) setActiveMsgId("");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [clearTarget, clearBusy, groupInfo, profileView, storyView, dotsOpen, composerMoreOpen, activeMsgId]);
  useEffect(() => {
    document.documentElement.lang = uiLang; localStorage.setItem("rockchat-ui-lang", uiLang);
    const stopLangFilter = applyUiLanguage(uiLang);
    localStorage.setItem("rockchat-bg-kind", bgKind); localStorage.setItem("rockchat-bg-1", bgColor1);
    localStorage.setItem("rockchat-bg-2", bgColor2); localStorage.setItem("rockchat-bg-image", bgImageUrl);
    const root = document.documentElement;
    const safeImage = /^https:\/\/[^\s"'()]+$/i.test(bgImageUrl.trim());
    const bg = bgKind === "colour" ? bgColor1
      : bgKind === "gradient" ? `linear-gradient(160deg, ${bgColor1}, ${bgColor2})`
      : bgKind === "image" && safeImage ? `linear-gradient(rgba(5,8,16,.45),rgba(5,8,16,.45)), url("${bgImageUrl.trim()}") center / cover no-repeat`
      : "";
    if (bg) { root.dataset.customBg = "1"; root.style.setProperty("--app-bg", bg); }
    else { delete root.dataset.customBg; root.style.removeProperty("--app-bg"); }
    return stopLangFilter;
  }, [uiLang, bgKind, bgColor1, bgColor2, bgImageUrl]);
  // Restore language/background saved in private profile (other devices), once.
  const prefsInitRef = useRef(false);
  useEffect(() => {
    if (prefsInitRef.current || !myProfile) return;
    if (myProfile.uiLanguage && STR[myProfile.uiLanguage as UiLang]) { prefsInitRef.current = true; setUiLang(myProfile.uiLanguage as UiLang); }
    if (myProfile.bgKind === "colour" || myProfile.bgKind === "gradient" || myProfile.bgKind === "image") setBgKind(myProfile.bgKind);
    if (myProfile.bgColor1) setBgColor1(myProfile.bgColor1);
    if (myProfile.bgColor2) setBgColor2(myProfile.bgColor2);
    if (myProfile.bgImageUrl) setBgImageUrl(myProfile.bgImageUrl);
    if (myProfile.uiLanguage || myProfile.bgKind) prefsInitRef.current = true;
  }, [myProfile]);
  const blocked = useMemo(() => new Set(myProfile?.blocked || []), [myProfile]);
  const mutedUsers = useMemo(() => new Set([...(myProfile?.mutedUsers || []), ...(myProfile?.muted || [])]), [myProfile]);
  const chatBgResolved = useResolvedUpload(prefs[room.id]?.bgImage);
  // Story auto-advance: 5s per story, pause on hold / typing reply, stop at last.
  useEffect(() => {
    if (storyView === null || !user) return;
    const list = statuses.filter(x => !blocked.has(x.uid) && !mutedUsers.has(x.uid) && canSeeFullProfile(x.uid) && !profiles.find(pr => pr.uid === x.uid)?.deactivated && (!x.closeOnly || x.uid === user.uid || (x.audience || []).includes(user.uid))).sort((a, b) => (a.createdAt?.toMillis() || 0) - (b.createdAt?.toMillis() || 0));
    if (!list.length || storyView >= list.length - 1) { if (list.length && storyView >= list.length - 1) { storyProgressRef.current = 1; setStoryProgress(1); } return; }
    if (storyHeld || storyZoomed || storyMenuOpen || storyReplyFocus || storyReplyText.trim() || storyReplyBusy || storyEmoji || storyReplyError) return;
    const iv = window.setInterval(() => {
      storyProgressRef.current = Math.min(1, storyProgressRef.current + 0.05 / 5);
      setStoryProgress(storyProgressRef.current);
      if (storyProgressRef.current >= 1) { window.clearInterval(iv); storyProgressRef.current = 0; setStoryView(v => (v === null ? v : v + 1)); }
    }, 50);
    return () => window.clearInterval(iv);
  }, [storyView, storyHeld, storyZoomed, storyMenuOpen, storyReplyFocus, storyReplyText, storyReplyBusy, storyEmoji, storyReplyError, statuses, blocked, mutedUsers, profiles, user]);
  // Seen state: remember on this phone + record a viewer doc so the story
  // owner can see who viewed (statuses/{id}/views/{viewerUid}, rules-guarded).
  useEffect(() => {
    if (storyView === null || !user) return;
    const list = statuses.filter(x => !blocked.has(x.uid) && !mutedUsers.has(x.uid) && canSeeFullProfile(x.uid) && (!x.closeOnly || x.uid === user.uid || (x.audience || []).includes(user.uid))).sort((a, b) => (a.createdAt?.toMillis() || 0) - (b.createdAt?.toMillis() || 0));
    const cur = list[Math.min(storyView, list.length - 1)]; if (!cur || cur.uid === user.uid) return;
    const alreadySeen = seenStories.has(cur.id);
    setSeenStories(prev => { if (prev.has(cur.id)) return prev; const next = new Set(prev); next.add(cur.id); try { localStorage.setItem("rockchat-seen-stories", JSON.stringify([...next].slice(-500))); } catch {} return next; });
    if (db && !alreadySeen) setDoc(doc(db, "statuses", cur.id, "views", user.uid), { uid: user.uid, name: myName(), seenAt: serverTimestamp() }, { merge: true }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyView, statuses, blocked, mutedUsers, user]);
  useEffect(() => { if (room.type !== "group" && room.type !== "channel") return; const fresh = [...myRooms, ...channels].find(r => r.id === room.id); if (fresh && (fresh.title !== room.title || fresh.description !== room.description || fresh.photoURL !== room.photoURL || fresh.coverURL !== room.coverURL || JSON.stringify(fresh.members) !== JSON.stringify(room.members) || JSON.stringify(fresh.admins || []) !== JSON.stringify(room.admins || []) || fresh.groupStatusPermission !== room.groupStatusPermission || fresh.slowModeSeconds !== room.slowModeSeconds || fresh.groupVisibility !== room.groupVisibility)) setRoom(prev => prev.id === fresh.id ? { ...prev, title: fresh.title || prev.title, description: fresh.description || "", photoURL: fresh.photoURL || "", coverURL: fresh.coverURL || "", members: fresh.members, admins: fresh.admins || [], createdBy: fresh.createdBy || prev.createdBy, groupStatusPermission: fresh.groupStatusPermission === "admins" ? "admins" : "everyone", slowModeSeconds: fresh.slowModeSeconds || 0, groupVisibility: fresh.groupVisibility || prev.groupVisibility } : prev); }, [myRooms, channels]);
  const otherUid = room.type === "dm" ? room.members.find(m => m !== user?.uid) : undefined;
  const otherProfile = profiles.find(p => p.uid === otherUid);
  const panelRef = useRef(panel); panelRef.current = panel;
  // User-facing errors stay short and friendly — never tell users to
  // publish Firebase rules (that is an owner/admin task, not theirs).
  const fail = (e: unknown, fallback: string) => { const code = (e as { code?: string })?.code || ""; setError(code.includes("permission-denied") ? "ചിലത് load ചെയ്യാൻ പറ്റിയില്ല / Something could not load — വീണ്ടും ശ്രമിക്കൂ · Please retry." : e instanceof Error ? e.message : fallback); };
  // Toasts auto-dismiss so they never block the page (e.g. Settings).
  useEffect(() => { if (!error && !notice) return; const t = setTimeout(() => { setError(""); setNotice(""); }, 6000); return () => clearTimeout(t); }, [error, notice]);

  useEffect(() => { if (!auth) return; getRedirectResult(auth).then(r => { try { if (r?.user) sessionStorage.removeItem("rockchat-redirect-login"); else if (sessionStorage.getItem("rockchat-redirect-login")) { sessionStorage.removeItem("rockchat-redirect-login"); setError("Login പൂർത്തിയായില്ല / Login did not complete — Google button വീണ്ടും തൊടൂ, account തിരഞ്ഞെടുക്കൂ."); } } catch {} }).catch(e => { try { sessionStorage.removeItem("rockchat-redirect-login"); } catch {} authFail(e, "Google login failed"); }); return onAuthStateChanged(auth, u => { setUser(u); setReady(true); }); }, []);
  // Native APK (v12+): phone Google account picker hands an ID token to the web session.
  useEffect(() => { if (!auth) return; const a = auth; const w = window as unknown as Record<string, unknown>;
    w.__rockNativeGoogleToken = async (idToken: string) => { try { setError(""); await signInWithCredential(a, GoogleAuthProvider.credential(idToken)); trackEvent("login", "google"); } catch (e) { authFail(e, "Google login failed"); } finally { setLoginBusy(false); } };
    w.__rockNativeGoogleError = (msg: string) => { setLoginBusy(false); if (msg) setError(msg); };
    return () => { delete w.__rockNativeGoogleToken; delete w.__rockNativeGoogleError; }; }, []);
  // Admin = custom claim `admin:true` OR admins/{uid} doc (created in Console/Admin SDK only).
  useEffect(() => {
    if (!db || !user) { setIsAdmin(false); setBanned(false); return; }
    let claimAdmin = false, docAdmin = false;
    const syncAdmin = () => setIsAdmin(claimAdmin || docAdmin);
    user.getIdTokenResult().then(r => { claimAdmin = r.claims.admin === true; syncAdmin(); }).catch(() => {});
    const u1 = onSnapshot(doc(db, "admins", user.uid), s => { docAdmin = s.exists(); syncAdmin(); setAdminChecked(true); }, () => setAdminChecked(true));
    const u2 = onSnapshot(doc(db, "bannedUsers", user.uid), s => setBanned(s.exists()), () => {});
    return () => { u1(); u2(); };
  }, [user]);
  useEffect(() => { if (panel === "admin" && adminChecked && !isAdmin) setPanel("home"); }, [panel, adminChecked, isAdmin]);
  useEffect(() => {
    if (!db || !user || !isAdmin) return;
    const u1 = onSnapshot(query(collection(db, "reports"), orderBy("createdAt", "desc"), limit(50)), s => setAdminReports(s.docs.map(d => ({ id: d.id, ...d.data() } as typeof adminReports[number]))), () => {});
    const u2 = onSnapshot(collection(db, "bannedUsers"), s => setAdminBans(new Set(s.docs.map(d => d.id))), () => {});
    // No collectionGroup query: it also matches private aiRooms/messages, which
    // rules rightly deny, failing the whole query. Read rooms, then each room.
    const u3 = onSnapshot(query(collection(db, "rooms"), limit(50)), async s => {
      setAdminRooms(s.docs.map(d => ({ id: d.id, title: "", type: "group", members: [], ...d.data() } as RoomInfo)));
      const perRoom = await Promise.all(s.docs.map(async r => {
        try { const ms = await getDocs(query(collection(db!, "rooms", r.id, "messages"), orderBy("createdAt", "desc"), limit(5))); return ms.docs.map(d => ({ id: d.id, roomId: r.id, ...d.data() } as Msg & { roomId: string })); } catch { return []; }
      }));
      setAdminMsgs(perRoom.flat().sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0)).slice(0, 50));
    }, () => {});
    const u4 = onSnapshot(query(collection(db, "statuses"), orderBy("createdAt", "desc"), limit(50)), s => setAdminStatuses(s.docs.map(d => ({ id: d.id, ...(d.data() as Record<string, unknown>) } as unknown as StatusPost))), () => {});
    const u5 = onSnapshot(query(collection(db, "highlights"), orderBy("createdAt", "desc"), limit(50)), s => setAdminHighlights(s.docs.map(d => ({ id: d.id, ...d.data() } as Highlight))), () => {});
    const u6 = onSnapshot(query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(20)), async s => {
      const perPost = await Promise.all(s.docs.map(async post => {
        try { const cs = await getDocs(query(collection(db!, "posts", post.id, "comments"), orderBy("createdAt", "desc"), limit(5))); return cs.docs.map(d => ({ id: d.id, postId: post.id, ...d.data() } as Comment & { postId: string })); } catch { return []; }
      }));
      setAdminComments(perPost.flat().slice(0, 50));
    }, () => {});
    // Quota estimate data: today's upload totals via ONE aggregate query
    // (count + sums), fetched once. Reading every upload doc or keeping a
    // live listener would spend the very quota this is meant to protect.
    const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
    // Read the daily counter doc first: an aggregate over `uploads` cannot be
    // proven against the per-doc read rules (private room/story uploads), so
    // Firestore denies the whole query. The counter holds totals only — no
    // file or user details — so admin never reads private upload docs.
    getDoc(doc(db, "uploadDaily", uploadDayKey()))
      .then(async snap => {
        if (snap.exists()) { const v = snap.data() as { uploads?: number; chunks?: number; bytes?: number }; setAdminUploads({ uploadsToday: Number(v.uploads || 0), chunksToday: Number(v.chunks || 0), bytesToday: Number(v.bytes || 0) }); setAdminUploadsError(false); return; }
        // No counter yet today (e.g. rules just published): fall back to the
        // aggregate, and if rules deny it, show zero instead of an error —
        // counting starts with the next upload.
        try {
          const s2 = await getAggregateFromServer(query(collection(db!, "uploads"), where("createdAt", ">=", Timestamp.fromMillis(dayStart.getTime()))), { uploadsToday: count(), chunksToday: sum("chunkCount"), bytesToday: sum("size") });
          const v = s2.data(); setAdminUploads({ uploadsToday: v.uploadsToday, chunksToday: v.chunksToday, bytesToday: v.bytesToday });
        } catch { setAdminUploads({ uploadsToday: 0, chunksToday: 0, bytesToday: 0 }); }
        setAdminUploadsError(false);
      })
      .catch(() => { setAdminUploads(null); setAdminUploadsError(true); });
    return () => { u1(); u2(); u3(); u4(); u5(); u6(); };
  }, [user, isAdmin]);
  useEffect(() => { if (!db || !user) return; return onSnapshot(doc(db, "appConfig", "public"), s2 => setAppConfig((s2.data() || {}) as typeof appConfig), () => {}); }, [user]);
  useEffect(() => { if (!db || !user || !isAdmin) return; return onSnapshot(query(collection(db, "adminActions"), orderBy("createdAt", "desc"), limit(30)), s2 => setAdminAudit(s2.docs.map(d => ({ id: d.id, ...d.data() } as (typeof adminAudit)[number]))), () => {}); }, [user, isAdmin]);
  const logAdmin = async (action: string, detail: string) => { if (!db || !user) return; try { await addDoc(collection(db, "adminActions"), { action, detail: detail.slice(0, 300), by: user.uid, byName: myName(), createdAt: serverTimestamp() }); } catch {} };
  // Profile + presence (online / last seen)
  useEffect(() => {
    if (!db || !user) return;
    const uref = doc(db, "users", user.uid);
    const pref = doc(db, "users", user.uid, "private", "profile");
    getDoc(uref).then(async snap => {
      if (!snap.exists()) await setDoc(uref, { displayName: user.displayName || user.email?.split("@")[0] || "ROCK CHAT user", photoURL: user.photoURL || "", bio: "", accountPrivacy: "public", profilePicVisibility: "everyone", followers: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      // Privacy migration: move legacy private fields out of the public doc.
      const d = snap.data() || {}; const priv: Record<string, unknown> = {};
      for (const k of ["email", "blocked", "fcmTokens", "following", "closeFriends", "wallpaper", "notifPrefs"]) if (k in d) priv[k] = d[k];
      if (user.email && !priv.email) priv.email = user.email;
      if (Object.keys(priv).length) await setDoc(pref, priv, { merge: true });
      const publicKeys = ["displayName", "photoURL", "coverURL", "profileMusic", "bio", "online", "lastSeen", "username", "createdAt", "updatedAt", "e2eePublicKey", "verified", "deactivated", "frame", "callPrivacy", "dnd", "callWho", "doNotDisturb", "profileFrame", "frameAnimated", "birthdayMonthDay", "birthdayPublic", "showBirthday", "accountPrivacy", "profilePicVisibility", "followers", "profileViewsCount"];
      const legacy = Object.keys(d).filter(k => !publicKeys.includes(k));
      if (legacy.length) await updateDoc(uref, Object.fromEntries([...legacy.map(k => [k, deleteField()]), ["updatedAt", serverTimestamp()]]));
      try { const own = await ownE2eeKeys(user.uid); const pub = own.pub; const existing = (snap.data() || {}).e2eePublicKey as JsonWebKey | undefined; if (own.persisted && (!existing || existing.x !== pub.x || existing.y !== pub.y)) await updateDoc(uref, { e2eePublicKey: pub, updatedAt: serverTimestamp() }); } catch {}
    }).catch(e => fail(e, "Profile failed"));
    const beat = () => { if (document.visibilityState !== "visible") return; updateDoc(uref, { online: true, lastSeen: serverTimestamp() }).catch(() => {}); };
    const goOffline = () => updateDoc(uref, { online: false, lastSeen: serverTimestamp() }).catch(() => {});
    beat(); const iv = setInterval(beat, 30000);
    const onVis = () => { if (document.visibilityState === "visible") beat(); else goOffline(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", goOffline);
    let pub: Profile = { uid: user.uid }; let priv: Partial<Profile> = {}; let formInit = false;
    const merge = () => { const p = { ...pub, ...priv, uid: user.uid } as Profile; setMyProfile(p); if (!formInit && (p.displayName || p.username || p.bio || p.coverURL)) { formInit = true; setFormName(p.displayName || ""); setFormPhoto(p.photoURL || ""); setFormBio(p.bio || ""); setFormUsername(p.username || ""); setFormCover(p.coverURL || ""); } };
    const unsub = onSnapshot(uref, s => { pub = { uid: user.uid, ...(s.data() || {}) } as Profile; merge(); }, () => {});
    const unsubPriv = onSnapshot(pref, s => { priv = (s.data() || {}) as Partial<Profile>; merge(); }, () => {});
    return () => { clearInterval(iv); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("pagehide", goOffline); goOffline(); unsub(); unsubPriv(); };
  }, [user]);
  useEffect(() => {
    if (!db || !user) { setProfiles([]); return; }
    return onSnapshot(query(collection(db, "users"), limit(500)), s => { const list = s.docs.map(d => { const x = d.data() as Profile; return { uid: d.id, displayName: x.displayName, username: x.username, photoURL: x.photoURL, coverURL: x.coverURL, profileMusic: x.profileMusic, bio: x.bio, verified: x.verified, deactivated: x.deactivated, frame: x.frame, callPrivacy: x.callPrivacy, dnd: x.dnd, callWho: x.callWho, doNotDisturb: x.doNotDisturb, profileFrame: x.profileFrame, frameAnimated: x.frameAnimated, birthdayMonthDay: x.birthdayMonthDay, birthdayPublic: x.birthdayPublic, showBirthday: x.showBirthday, photoPrivacy: x.photoPrivacy, profilePhotoPrivacy: x.profilePhotoPrivacy, photoVisibility: x.photoVisibility, accountPrivacy: x.accountPrivacy, profilePicVisibility: x.profilePicVisibility, followers: x.followers, online: x.online, lastSeen: x.lastSeen, e2eePublicKey: x.e2eePublicKey } as Profile; }); list.forEach(p => { if (p.uid !== user.uid && p.e2eePublicKey) peerPubHistory(user.uid, p.uid, p.e2eePublicKey); }); setProfiles(list.filter(p => p.uid !== user.uid).sort((a, b) => (a.displayName || "").localeCompare(b.displayName || ""))); }, () => {});
  }, [user]);

  // In-app notifications (follow) + own profile-view count. Both are
  // owner-only reads in rules; until new rules publish these stay empty.
  useEffect(() => {
    if (!db || !user) { setNotifications([]); setProfileViewsCount(null); return; }
    const u1 = onSnapshot(query(collection(db, "notifications", user.uid, "items"), orderBy("createdAt", "desc"), limit(50)), snap => setNotifications(snap.docs.map(d => ({ id: d.id, ...d.data() } as AppNotification))), () => setNotifications([]));
    const u2 = onSnapshot(collection(db, "users", user.uid, "profileViews"), snap => setProfileViewsCount(snap.size), () => setProfileViewsCount(null));
    return () => { u1(); u2(); };
  }, [user]);
  // Profile view: one doc per viewer (repeat views only refresh the time).
  // Only the profile owner can read the collection, and the UI shows the
  // owner a count only — never a viewer list.
  useEffect(() => {
    if (!db || !user || !profileView || profileView === user.uid) return;
    setDoc(doc(db, "users", profileView, "profileViews", user.uid), { viewerId: user.uid, seenAt: serverTimestamp() }, { merge: true }).catch(() => {});
  }, [profileView, user]);

  // Real followers/following edges (follows/{follower}_{following}).
  useEffect(() => {
    if (!db || !user) { setMyFollowers([]); return; }
    return onSnapshot(query(collection(db, "follows"), where("followingId", "==", user.uid), limit(500)), snap => setMyFollowers(snap.docs.map(d => (d.data() as { followerId?: string }).followerId || "").filter(Boolean)), () => setMyFollowers([]));
  }, [user]);
  const followsBackfillRef = useRef(false);
  useEffect(() => {
    if (!db || !user || followsBackfillRef.current || !myProfile?.following?.length) return;
    followsBackfillRef.current = true;
    (async () => { for (const uid of (myProfile.following || []).slice(0, 200)) { try { const ref = doc(db, "follows", `${user.uid}_${uid}`); if (!(await getDoc(ref)).exists()) await setDoc(ref, { followerId: user.uid, followingId: uid, createdAt: serverTimestamp() }); } catch {} } })();
  }, [user, myProfile?.following]);
  useEffect(() => {
    if (!db || !user || !profileView) { setFetchedProfile(null); setProfilePosts([]); setProfileHighlights([]); return; }
    let live = true;
    (async () => {
      try {
        const [profSnap, postSnap, hlSnap] = await Promise.all([
          getDoc(doc(db!, "users", profileView)),
          getDocs(query(collection(db!, "posts"), where("uid", "==", profileView), limit(100))),
          getDocs(query(collection(db!, "highlights"), where("uid", "==", profileView), where("closeOnly", "==", false), limit(100))),
        ]);
        if (!live) return;
        if (profSnap.exists()) { const x = profSnap.data() as Profile; setFetchedProfile({ uid: profileView, displayName: x.displayName, username: x.username, photoURL: x.photoURL, coverURL: x.coverURL, profileMusic: x.profileMusic, bio: x.bio, verified: x.verified, deactivated: x.deactivated, frame: x.frame, callPrivacy: x.callPrivacy, dnd: x.dnd, callWho: x.callWho, doNotDisturb: x.doNotDisturb, profileFrame: x.profileFrame, frameAnimated: x.frameAnimated, birthdayMonthDay: x.birthdayMonthDay, birthdayPublic: x.birthdayPublic, showBirthday: x.showBirthday, accountPrivacy: x.accountPrivacy, profilePicVisibility: x.profilePicVisibility, followers: x.followers, online: x.online, lastSeen: x.lastSeen }); }
        setProfilePosts(postSnap.docs.map(d => ({ id: d.id, ...d.data() } as Post)).sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0)));
        setProfileHighlights(hlSnap.docs.map(d => ({ id: d.id, ...d.data() } as Highlight)).sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0)));
      } catch { /* fall back to the already-loaded lists */ }
    })();
    return () => { live = false; };
  }, [profileView, user]);
  useEffect(() => {
    setProfileList(null); if (!db || !user || !profileView) { setProfileFollows({ followers: [], following: [] }); return; }
    let live = true;
    (async () => {
      try {
        const [a, b] = await Promise.all([
          getDocs(query(collection(db, "follows"), where("followingId", "==", profileView), limit(500))),
          getDocs(query(collection(db, "follows"), where("followerId", "==", profileView), limit(500))),
        ]);
        if (live) setProfileFollows({ followers: a.docs.map(d => (d.data() as { followerId?: string }).followerId || "").filter(Boolean), following: b.docs.map(d => (d.data() as { followingId?: string }).followingId || "").filter(Boolean) });
      } catch { if (live) setProfileFollows({ followers: [], following: [] }); }
    })();
    return () => { live = false; };
  }, [profileView, user]);
  // Username QR / invite link (?user=name or ?invite=@name) opens that
  // public profile once after profiles load.
  const qrOpenedRef = useRef(false);
  const qrLookupRef = useRef(false);
  useEffect(() => {
    if (!user || qrOpenedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const wanted = (params.get("user") || params.get("invite") || "").trim().toLowerCase().replace(/^@/, "");
    if (!wanted) { qrOpenedRef.current = true; return; }
    const found = profiles.find(x => x.username === wanted);
    if (found) { qrOpenedRef.current = true; setProfileView(found.uid); return; }
    if (myProfile?.username === wanted) { qrOpenedRef.current = true; setProfileView(user.uid); return; }
    // The profiles list is capped and excludes self, so also resolve through
    // the usernames/{name} registry doc maintained on username save.
    if (db && !qrLookupRef.current) {
      qrLookupRef.current = true;
      getDoc(doc(db, "usernames", wanted)).then(snap => {
        const uid = snap.exists() ? (snap.data() as { uid?: string }).uid : "";
        if (uid && !qrOpenedRef.current) { qrOpenedRef.current = true; setProfileView(uid); }
      }).catch(() => {});
    }
    if (profiles.length > 0 && qrLookupRef.current) {
      const t = setTimeout(() => { if (!qrOpenedRef.current) { qrOpenedRef.current = true; setNotice(`@${wanted} കണ്ടെത്തിയില്ല / @${wanted} not found.`); } }, 4000);
      return () => clearTimeout(t);
    }
  }, [user, profiles, myProfile]);
  // Follow requests for private accounts: incoming (to me) + outgoing (mine).
  // Until the followRequests Firestore rules are published these listeners
  // are denied and the lists stay empty (handled silently, like devices).
  useEffect(() => {
    if (!db || !user) { setIncomingFollowReqs([]); setOutgoingFollowReqs([]); return; }
    const mapReqs = (s: { docs: { id: string; data: () => Record<string, unknown> }[] }) => s.docs.map(d => ({ id: d.id, ...(d.data() as Record<string, unknown>) } as unknown as FollowRequest)).filter(r => !r.status || r.status === "pending");
    const u1 = onSnapshot(query(collection(db, "followRequests"), where("targetUid", "==", user.uid), limit(100)), s => setIncomingFollowReqs(mapReqs(s)), () => setIncomingFollowReqs([]));
    const u2 = onSnapshot(query(collection(db, "followRequests"), where("requesterUid", "==", user.uid), limit(100)), s => setOutgoingFollowReqs(mapReqs(s)), () => setOutgoingFollowReqs([]));
    return () => { u1(); u2(); };
  }, [user]);
  // Keep the two follow records in step: (a) an accepted request puts me in
  // the owner's public followers, so mirror it into my private following;
  // (b) legacy instant follows of public accounts predate the followers
  // array, so backfill my own uid there. Private accounts are never
  // backfilled — only the owner's accept adds a follower.
  useEffect(() => {
    if (!db || !user || !myProfile) return;
    const following = myProfile.following || [];
    profiles.forEach(p => {
      if ((p.followers || []).includes(user.uid) && !following.includes(p.uid)) {
        const key = `${p.uid}:in`; if (followSyncRef.current.has(key)) return; followSyncRef.current.add(key);
        setDoc(doc(db!, "users", user.uid, "private", "profile"), { following: arrayUnion(p.uid), updatedAt: serverTimestamp() }, { merge: true }).catch(() => followSyncRef.current.delete(key));
        setDoc(doc(db!, "follows", `${user.uid}_${p.uid}`), { followerId: user.uid, followingId: p.uid, createdAt: serverTimestamp() }, { merge: true }).catch(() => {});
      } else if ((p.followers || []).includes(user.uid) && following.includes(p.uid)) {
        // Approved earlier (edge may be missing): backfill my own edge once.
        const key = `${p.uid}:edge`; if (followSyncRef.current.has(key)) return; followSyncRef.current.add(key);
        setDoc(doc(db!, "follows", `${user.uid}_${p.uid}`), { followerId: user.uid, followingId: p.uid, createdAt: serverTimestamp() }, { merge: true }).catch(() => followSyncRef.current.delete(key));
      } else if (p.accountPrivacy !== "private" && following.includes(p.uid) && !(p.followers || []).includes(user.uid)) {
        const key = `${p.uid}:out`; if (followSyncRef.current.has(key)) return; followSyncRef.current.add(key);
        updateDoc(doc(db!, "users", p.uid), { followers: arrayUnion(user.uid), updatedAt: serverTimestamp() }).catch(() => followSyncRef.current.delete(key));
        setDoc(doc(db!, "follows", `${user.uid}_${p.uid}`), { followerId: user.uid, followingId: p.uid, createdAt: serverTimestamp() }, { merge: true }).catch(() => {});
      }
    });
  }, [user, myProfile, profiles]);
  // Linked devices registry (owner-only users/{uid}/devices). Coarse
  // browser/platform label from the user agent only — no fingerprinting,
  // no email stored or shown. Until the new Firestore rules are published
  // these writes are denied and the list stays empty (handled silently).
  useEffect(() => {
    if (!db || !user) return;
    let deviceId = "";
    try { deviceId = localStorage.getItem("rockchat-device-id") || ""; if (!deviceId) { deviceId = (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`); localStorage.setItem("rockchat-device-id", deviceId); } } catch { deviceId = "web-device"; }
    setMyDeviceId(deviceId);
    const ua = navigator.userAgent || "";
    const platform = /Android/i.test(ua) ? "Android" : /iPhone/i.test(ua) ? "iPhone" : /iPad/i.test(ua) ? "iPad" : /Windows/i.test(ua) ? "Windows" : /Macintosh|Mac OS/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux" : "Web";
    const browser = /Edg\//i.test(ua) ? "Edge" : /SamsungBrowser/i.test(ua) ? "Samsung Internet" : /Firefox\//i.test(ua) ? "Firefox" : /Chrome\//i.test(ua) ? "Chrome" : /Safari\//i.test(ua) ? "Safari" : "Browser";
    const deviceRef = doc(db, "users", user.uid, "devices", deviceId);
    getDoc(deviceRef).then(snap => setDoc(deviceRef, { label: `${browser} on ${platform}`, platform, lastActiveAt: serverTimestamp(), createdAt: snap.exists() && snap.data().createdAt ? snap.data().createdAt : serverTimestamp() }, { merge: true })).catch(() => {});
    return onSnapshot(collection(db, "users", user.uid, "devices"), snap => setDevices(snap.docs.map(d => ({ id: d.id, ...(d.data() as Record<string, unknown>) } as { id: string; label?: string; platform?: string; lastActiveAt?: Timestamp | null; createdAt?: Timestamp | null })).sort((a, b) => (b.lastActiveAt?.toMillis() || 0) - (a.lastActiveAt?.toMillis() || 0))), () => setDevices([]));
  }, [user]);
  // My chats (DMs + groups), prefs, starred, status
  useEffect(() => {
    if (!db || !user) return;
    const u1 = onSnapshot(query(collection(db, "rooms"), where("members", "array-contains", user.uid), limit(100)), s => setMyRooms(s.docs.map(d => { const x = d.data(); return { id: d.id, type: x.type || "dm", members: x.members || [], admins: x.admins || [], description: x.description || "", photoURL: x.photoURL || "", coverURL: x.coverURL || "", groupVisibility: x.groupVisibility === "public" ? "public" : "private", title: x.title || "", createdBy: x.createdBy, lastMessage: x.lastMessage, lastAt: x.lastAt, slowModeSeconds: typeof x.slowModeSeconds === "number" ? x.slowModeSeconds : 0, groupStatusPermission: x.groupStatusPermission === "admins" ? "admins" : "everyone" } as RoomInfo; })), () => {});
    const u2 = onSnapshot(collection(db, "users", user.uid, "chatPrefs"), s => { const m: Record<string, Pref> = {}; s.docs.forEach(d => { const v = d.data() as Pref; m[d.id] = { ...v, bgImage: v.bgImage || v.themeImageUrl || "", bgColor: v.bgColor || v.themeColor || "" }; }); setPrefs(m); }, () => {});
    const u3 = onSnapshot(collection(db, "users", user.uid, "starred"), s => setStarred(new Set(s.docs.map(d => d.id))), () => {});
    const statusParts: Record<string, StatusPost[]> = {};
    const mergeStatuses = () => { const all = new Map<string, StatusPost>(); Object.values(statusParts).flat().forEach(x => all.set(x.id, x)); setStatuses([...all.values()].filter(x => !x.expiresAt || x.expiresAt.toMillis() > Date.now()).sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0)).slice(0, 50)); };
    // Owner migration: my legacy stories/highlights that still carry the
    // audience list get per-viewer grants and the list is deleted, so
    // viewers can no longer read the whole close-friends list.
    const migrateMine = (kind: AudienceKind, collectionName: string, docs: { id: string; uid: string; closeOnly?: boolean; audience?: string[]; mediaUrl?: string }[]) => {
      docs.forEach(x => {
        if (x.uid !== user.uid || !(x.audience || []).length) return;
        const key = `${kind}_${x.id}`;
        if (audienceMigratingRef.current.has(key)) return;
        audienceMigratingRef.current.add(key);
        migrateLegacyAudience(kind, collectionName, x.id, user.uid, x.audience || [], !!x.closeOnly, x.mediaUrl).catch(() => { audienceMigratingRef.current.delete(key); });
      });
    };
    // Close-friends stories shared with me arrive via my audienceGrants
    // (one grant doc per viewer; the story doc has no audience list).
    // Each granted story is listened to individually so reactions and
    // deletion stay live. The legacy audience query below only covers
    // pre-fix stories whose owner has not migrated them yet.
    const grantedListener = <T extends { id: string; closeOnly?: boolean; audience?: string[] }>(kind: AudienceKind, collectionName: string, cap: number, publish: (docs: T[]) => void) => {
      const docListeners = new Map<string, () => void>();
      const grantedDocs = new Map<string, T>();
      const onGrants = (snap: { docs: { data: () => Record<string, unknown> }[] }) => {
        const ids = [...new Set(snap.docs.map(d => String(d.data().docId || "")).filter(Boolean))].slice(0, cap);
        docListeners.forEach((unsub, id) => { if (!ids.includes(id)) { unsub(); docListeners.delete(id); grantedDocs.delete(id); } });
        ids.forEach(id => {
          if (docListeners.has(id)) return;
          docListeners.set(id, onSnapshot(doc(db!, collectionName, id), ds => {
            if (ds.exists()) { const x = { id: ds.id, ...(ds.data() as Record<string, unknown>) } as unknown as T; if (x.closeOnly) x.audience = [user.uid]; grantedDocs.set(id, x); }
            else { grantedDocs.delete(id); deleteDoc(grantRef(kind, id, user.uid)).catch(() => {}); }
            publish([...grantedDocs.values()]);
          }, () => { grantedDocs.delete(id); publish([...grantedDocs.values()]); }));
        });
        publish([...grantedDocs.values()]);
      };
      let unsubGrants = onSnapshot(query(collection(db!, "audienceGrants"), where("viewerUid", "==", user.uid), where("kind", "==", kind), orderBy("createdAt", "desc"), limit(cap)), onGrants, () => {
        // Index not deployed yet: unordered grants still work.
        unsubGrants = onSnapshot(query(collection(db!, "audienceGrants"), where("viewerUid", "==", user.uid), where("kind", "==", kind), limit(500)), onGrants, () => {});
      });
      return () => { unsubGrants(); docListeners.forEach(unsub => unsub()); };
    };
    const statusQuery = (key: string, q: ReturnType<typeof query>) => onSnapshot(q, s => { statusParts[key] = s.docs.map(d => ({ id: d.id, ...(d.data() as Record<string, unknown>) } as unknown as StatusPost)); if (key === "mine") { setArchivedStories([...statusParts[key]].sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0))); migrateMine("status", "statuses", statusParts[key]); } mergeStatuses(); }, () => {});
    const u4a = statusQuery("public", query(collection(db, "statuses"), where("closeOnly", "==", false), orderBy("createdAt", "desc"), limit(50)));
    const u4b = statusQuery("mine", query(collection(db, "statuses"), where("uid", "==", user.uid), orderBy("createdAt", "desc"), limit(50)));
    const u4c = statusQuery("close", query(collection(db, "statuses"), where("audience", "array-contains", user.uid), orderBy("createdAt", "desc"), limit(50)));
    const u4d = grantedListener<StatusPost>("status", "statuses", 100, docs => { statusParts.grants = docs; mergeStatuses(); });
    const u5 = onSnapshot(collection(db, "users", user.uid, "scheduled"), s2 => setScheduled(s2.docs.map(d => ({ id: d.id, ...d.data() } as { id: string; roomId: string; text: string; e2ee?: E2eeBlob; sendAt?: Timestamp | null }))), () => {});
    // Broadcast lists: owner-only. Until the new firestore.rules are
    // published this listener errors and the UI says so honestly.
    const u6b = onSnapshot(collection(db, "users", user.uid, "broadcastLists"), s2 => { setBroadcastLoadError(false); setBroadcastLists(s2.docs.map(d => { const x = d.data() as Partial<BroadcastList>; return { id: d.id, name: typeof x.name === "string" ? x.name : "Broadcast list", memberUids: Array.isArray(x.memberUids) ? x.memberUids.filter((u): u is string => typeof u === "string") : [], createdAt: x.createdAt || null, updatedAt: x.updatedAt || null }; }).sort((a, b) => a.name.localeCompare(b.name))); }, () => { setBroadcastLoadError(true); setBroadcastLists([]); });
    const u6 = onSnapshot(query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(100)), s2 => setPosts(s2.docs.map(d => ({ id: d.id, ...d.data() } as Post))), () => {});
    const u8 = onSnapshot(query(collection(db, "rooms"), where("type", "==", "channel"), limit(50)), s2 => setChannels(s2.docs.map(d => { const x = d.data(); return { id: d.id, type: "channel", members: x.members || [], admins: x.admins || [], description: x.description || "", photoURL: x.photoURL || "", coverURL: x.coverURL || "", title: x.title || "Channel", createdBy: x.createdBy, lastMessage: x.lastMessage, lastAt: x.lastAt } as RoomInfo; })), () => {});
    const uPublicGroups = onSnapshot(query(collection(db, "rooms"), where("type", "==", "group"), where("groupVisibility", "==", "public"), limit(50)), s2 => setPublicGroups(s2.docs.map(d => { const x = d.data(); return { id: d.id, type: "group", members: x.members || [], admins: x.admins || [], groupVisibility: "public", description: x.description || "", photoURL: x.photoURL || "", coverURL: x.coverURL || "", title: x.title || "Group", createdBy: x.createdBy, lastMessage: x.lastMessage, lastAt: x.lastAt, slowModeSeconds: typeof x.slowModeSeconds === "number" ? x.slowModeSeconds : 0, groupStatusPermission: x.groupStatusPermission === "admins" ? "admins" : "everyone" } as RoomInfo; })), () => {});
    // Highlights: split like statuses — an unfiltered query cannot prove the
    // close-friends audience rule, so Firestore denies the whole query.
    const hlParts: Record<string, Highlight[]> = {};
    const mergeHighlights = () => { const all = new Map<string, Highlight>(); Object.values(hlParts).flat().forEach(x => all.set(x.id, x)); setHighlights([...all.values()].sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0)).slice(0, 100)); };
    const hlQuery = (key: string, q: ReturnType<typeof query>) => onSnapshot(q, s2 => { hlParts[key] = s2.docs.map(d => ({ id: d.id, ...(d.data() as Record<string, unknown>) } as unknown as Highlight)); if (key === "mine") migrateMine("highlight", "highlights", hlParts[key]); mergeHighlights(); }, () => {});
    const u7a = hlQuery("public", query(collection(db, "highlights"), where("closeOnly", "==", false), limit(100)));
    const u7b = hlQuery("mine", query(collection(db, "highlights"), where("uid", "==", user.uid), limit(100)));
    const u7c = hlQuery("close", query(collection(db, "highlights"), where("audience", "array-contains", user.uid), limit(100)));
    const u7d = grantedListener<Highlight>("highlight", "highlights", 100, docs => { hlParts.grants = docs; mergeHighlights(); });
    return () => { u1(); u2(); u3(); u4a(); u4b(); u4c(); u4d(); u5(); u6(); u7a(); u7b(); u7c(); u7d(); u8(); u6b(); uPublicGroups(); };
  }, [user]);
  useEffect(() => {
    if (!db || !user) { setRawMsgs([]); setMsgs([]); return; }
    const q = query(collection(db, "rooms", room.id, "messages"), orderBy("createdAt", "desc"), limit(msgLimit));
    // Background listener: a denied room (removed member / deleted room)
    // must not pop an error over Settings/Home — only surface it in Chats.
    return onSnapshot(q, s => setRawMsgs(s.docs.map(d => ({ id: d.id, ...d.data() } as Msg)).reverse()), e => { setRawMsgs([]); if (panelRef.current === "chats") fail(e, "Could not load messages"); });
  }, [user, room.id, msgLimit]);
  // Long-term use: reset history window + restore this room draft + mark seen.
  useEffect(() => { setActiveMsgId(""); setComposerMoreOpen(false); setMsgLimit(100); try { setText(localStorage.getItem(`rockchat-draft-${room.id}`) || ""); } catch {} }, [room.id]);
  useEffect(() => { try { const raw = localStorage.getItem("rockchat-seen-rooms"); if (raw) setSeenRooms(JSON.parse(raw)); const cleared = localStorage.getItem("rockchat-cleared-rooms"); if (cleared) setClearedRooms(JSON.parse(cleared)); } catch {} }, []);
  useEffect(() => { if (!myRooms.length) return; try { if (!localStorage.getItem("rockchat-seen-rooms")) { const base: Record<string, number> = {}; myRooms.forEach(r => { base[r.id] = Date.now(); }); localStorage.setItem("rockchat-seen-rooms", JSON.stringify(base)); setSeenRooms(base); } } catch {} }, [myRooms]);
  const getDraft = (roomId: string) => { try { return localStorage.getItem(`rockchat-draft-${roomId}`) || ""; } catch { return ""; } };
  useEffect(() => { if (panel !== "chats" || mobileList) return; const now = Date.now(); setSeenRooms(prev => { const next = { ...prev, [room.id]: now }; try { localStorage.setItem("rockchat-seen-rooms", JSON.stringify(next)); } catch {} return next; }); }, [room.id, msgs.length, panel, mobileList]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!user || room.type !== "dm") { if (!cancelled) setMsgs(rawMsgs); return; }
      const peerUid = room.members.find(m => m !== user.uid);
      const peerPub = profiles.find(p => p.uid === peerUid)?.e2eePublicKey;
      const out = await Promise.all(rawMsgs.map(async m => {
        if (!m.e2ee || m.deletedEveryone) return m;
        if (!peerPub || !peerUid) return { ...m, text: "Encrypted message (waiting for key…)" };
        const cacheKey = `${m.id}:${m.e2ee.ct}`;
        const cached = decryptCacheRef.current.get(cacheKey);
        if (cached) return { ...m, text: cached };
        try { const text = await decryptDmText(user.uid, peerUid, peerPub, m.e2ee); decryptCacheRef.current.set(cacheKey, text); return { ...m, text }; }
        catch { return { ...m, text: "Encrypted message (old key not on this device)" }; }
      }));
      if (!cancelled) setMsgs(out);
    })();
    return () => { cancelled = true; };
  }, [rawMsgs, profiles, user, room]);
  // Typing indicator
  useEffect(() => {
    if (!db || !user) return;
    return onSnapshot(collection(db, "rooms", room.id, "typing"), s => setTypingNames(s.docs.filter(d => d.id !== user.uid && Date.now() - ((d.data().at as Timestamp | undefined)?.toMillis() || 0) < 7000).map(d => d.data().name || "Someone")), () => {});
  }, [user, room.id]);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null); const decryptCacheRef = useRef<Map<string, string>>(new Map());
  useEffect(() => () => {
    if (typingTimer.current) clearTimeout(typingTimer.current);
    if (msgPressRef.current) clearTimeout(msgPressRef.current);
    if (longPressRef.current) clearTimeout(longPressRef.current);
    if (recTimerRef.current) clearInterval(recTimerRef.current);
  }, []);
  useEffect(() => () => { if (groupPhotoPreview) URL.revokeObjectURL(groupPhotoPreview); }, [groupPhotoPreview]);
  const sendingScheduledRef = useRef<Set<string>>(new Set());
  const lastTypingWrite = useRef(0);
  function onType(v: string) {
    setText(v); try { if (v) localStorage.setItem(`rockchat-draft-${room.id}`, v); else localStorage.removeItem(`rockchat-draft-${room.id}`); } catch {} if (!db || !user) return;
    if (Date.now() - lastTypingWrite.current > 2500) { lastTypingWrite.current = Date.now();
      setDoc(doc(db, "rooms", room.id, "typing", user.uid), { name: myProfile?.displayName || user.displayName || "User", at: serverTimestamp() }).catch(() => {}); }
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => { if (db && user) deleteDoc(doc(db, "rooms", room.id, "typing", user.uid)).catch(() => {}); }, 4000);
  }
  // Read receipts: mark others' messages read when viewing
  useEffect(() => {
    if (!db || !user || panel !== "chats" || (room.id !== "lobby" && !room.members.includes(user.uid))) return;
    const unread = msgs.filter(m => m.senderId !== user.uid && !(m.readBy || []).includes(user.uid)).slice(0, 40);
    if (unread.length) { const batch = writeBatch(db); unread.forEach(m => batch.update(doc(db!, "rooms", room.id, "messages", m.id), { readBy: arrayUnion(user.uid) })); batch.commit().catch(() => {}); }
  }, [msgs, user, room.id, panel]);
  // Open/switch chat at the last message; afterwards only follow new
  // messages when already near the bottom (or own message), never yank
  // the user down while reading older messages.
  useEffect(() => { if (panel === "chats" && !mobileList) { initialScrollRoomRef.current = room.id; nearBottomRef.current = true; lastMsgKeyRef.current = ""; } }, [room.id, panel, mobileList]);
  useEffect(() => {
    if (panel !== "chats" || mobileList || !msgs.length) return;
    const last = msgs[msgs.length - 1]; const key = `${room.id}:${last?.id || ""}`;
    const toBottom = (behavior: ScrollBehavior) => { const el = msgAreaRef.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior }); };
    if (initialScrollRoomRef.current === room.id) {
      initialScrollRoomRef.current = ""; initialScrollUntilRef.current = Date.now() + 2500; lastMsgKeyRef.current = key;
      const timers = [0, 100, 300, 700, 1400, 2400].map(ms => window.setTimeout(() => { if (Date.now() <= initialScrollUntilRef.current && nearBottomRef.current) toBottom("auto"); }, ms));
      requestAnimationFrame(() => toBottom("auto"));
      return () => timers.forEach(clearTimeout);
    }
    if (key !== lastMsgKeyRef.current) { const follow = nearBottomRef.current || Date.now() <= initialScrollUntilRef.current || last?.senderId === user?.uid; lastMsgKeyRef.current = key; if (follow) requestAnimationFrame(() => toBottom("smooth")); }
  }, [msgs, panel, mobileList, room.id, user?.uid]);
  useEffect(() => {
    if (!app || !user || !vapidKey || typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    let unsub = () => {};
    import("firebase/messaging").then(async ({ getMessaging, isSupported, onMessage }) => {
      if (!(await isSupported())) return;
      unsub = onMessage(getMessaging(app!), payload => { const kind = (payload.data?.type || "messages") as "messages" | "groups" | "status"; if (myProfile?.notifPrefs?.[kind] === false) return; const title = payload.notification?.title || "ROCK CHAT"; const body = payload.notification?.body || "പുതിയ സന്ദേശം / New message"; setNotice(`${title}: ${body}`); if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.hidden) { try { new Notification(title, { body, icon: "/icon.svg", tag: payload.data?.roomId || "rockchat" }); } catch {} } });
    }).catch(() => {});
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const myName = () => myProfile?.displayName || user?.displayName || "ROCK CHAT user";
  // dmPeerUid: pass for a 1-1 DM whose room may not be in myRooms yet
  // (broadcast / story reply to a brand-new DM). Without it a not-yet-loaded
  // DM room would look like a non-DM room and text could go unencrypted;
  // with it the exact same per-recipient E2EE path below always runs.
  async function sendToRoom(roomId: string, payload: DocumentData, dmPeerUid?: string) {
    if (!db || !user) return;
    const target = room.id === roomId ? room : myRooms.find(r => r.id === roomId);
    const isDm = target?.type === "dm" || !!dmPeerUid;
    let finalPayload = payload; let preview = String(payload.text || payload.attachment?.name || "Attachment");
    // Disappearing / view-once / Zap content must not live on in the room
    // lastMessage preview (chat list + search) after it expires or is
    // opened once: the preview is a generic label, never caption/file name.
    if (payload.zap) preview = "Zap";
    else if (payload.viewOnce) preview = "View-once photo";
    else if (payload.expiresAtMs) preview = "Disappearing message";
    if (isDm && payload.e2ee) preview = "Encrypted message";
    else if (isDm && typeof payload.text === "string" && payload.text && !payload.poll) {
      const peerUid = dmPeerUid || target?.members.find(m => m !== user.uid);
      const peerPub = profiles.find(p => p.uid === peerUid)?.e2eePublicKey;
      if (!peerPub) throw new Error("End-to-end encryption: മറ്റേയാൾ പുതിയ version ഒരിക്കൽ തുറക്കണം / The other person must open the updated ROCK CHAT once so their encryption key is ready. Message not sent unencrypted.");
      const e2ee = await encryptDmText(user.uid, peerPub, payload.text);
      const quote = payload.replyTo as ReplyRef | undefined;
      const safeQuote = quote && !((quote.text || "").startsWith("Story:") || quote.text === "Story photo/video") ? { ...quote, text: "🔒" } : quote;
      finalPayload = { ...payload, text: "🔒", e2ee, ...(safeQuote ? { replyTo: safeQuote } : {}) };
      preview = "Encrypted message";
    }
    const slowSecs = target?.type === "group" ? (target.slowModeSeconds || 0) : 0;
    const slowExempt = !target || target.createdBy === user.uid || (target.admins || []).includes(user.uid) || isAdmin;
    const msgData = { senderId: user.uid, senderName: myName(), senderPhoto: myProfile?.photoURL || user.photoURL || "", readBy: [user.uid], createdAt: serverTimestamp(), ...finalPayload };
    if (slowSecs > 0 && !slowExempt) {
      const waitMs = slowSecs * 1000 - (Date.now() - (slowLastSentRef.current[roomId] || 0));
      if (slowLastSentRef.current[roomId] && waitMs > 0) throw new Error(`Slow mode ON ആണ് — ${Math.ceil(waitMs / 1000)} സെക്കൻഡ് കഴിഞ്ഞ് അയക്കൂ. / Slow mode is on — wait ${Math.ceil(waitMs / 1000)}s before sending again.`);
      const batch = writeBatch(db);
      batch.set(doc(collection(db, "rooms", roomId, "messages")), msgData);
      batch.set(doc(db, "rooms", roomId, "slowMode", user.uid), { lastAt: serverTimestamp() });
      try { await batch.commit(); } catch (e) { if (((e as { code?: string })?.code || "").includes("permission-denied")) throw new Error(`Slow mode ON ആണ് — ${slowSecs} സെക്കൻഡ് ഇടവേള വേണം. കുറച്ച് കഴിഞ്ഞ് അയക്കൂ. / Slow mode: wait ${slowSecs}s between messages.`); throw e; }
      slowLastSentRef.current[roomId] = Date.now();
    } else {
      await addDoc(collection(db, "rooms", roomId, "messages"), msgData);
      if (slowSecs > 0) slowLastSentRef.current[roomId] = Date.now();
    }
    trackEvent("message_sent", roomId === "lobby" ? "lobby" : target?.type === "group" ? "group" : target?.type === "channel" ? "channel" : target?.type === "saved" ? "saved" : "dm");
    if (roomId !== "lobby") updateDoc(doc(db, "rooms", roomId), { lastMessage: preview.slice(0, 120), lastAt: serverTimestamp() }).catch(() => {});
  }
  async function enableNotifications() {
    if (!app || !db || !user) return;
    if (!vapidKey) { setNotifState("Push setup needed: add NEXT_PUBLIC_FIREBASE_VAPID_KEY in Vercel, then redeploy."); return; }
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    const isIos = /iPhone|iPad|iPod/.test(ua) || (typeof navigator !== "undefined" && navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isStandalone = typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
    if (isIos && !isStandalone) {
      setNotifState("iPhone-ൽ notifications കിട്ടാൻ: Safari → Share → Add to Home Screen ചെയ്ത് Home Screen icon-ൽ നിന്ന് തുറക്കൂ (iOS 16.4+ വേണം). / On iPhone, add ROCK CHAT to your Home Screen from Safari and open it there first (iOS 16.4+).");
      return;
    }
    if (typeof Notification === "undefined") {
      setNotifState("Push notifications are not supported in this browser.");
      return;
    }
    try {
      const { getMessaging, getToken, isSupported } = await import("firebase/messaging");
      if (!(await isSupported())) { setNotifState(isIos ? "iOS 16.4+ Home Screen app-ൽ മാത്രമേ push notifications പ്രവർത്തിക്കൂ / Push notifications require iOS 16.4+ opened from the Home Screen." : "Push notifications are not supported in this browser."); return; }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setNotifState("അറിയിപ്പ് permission ഈ browser-ൽ off ആണ് — Settings-ൽ allow ചെയ്യൂ / Notifications permission was not granted."); return; }
      const params = new URLSearchParams(Object.entries(firebaseConfig).filter(([, v]) => !!v) as [string, string][]);
      const registration = await navigator.serviceWorker.register(`/firebase-messaging-sw.js?${params.toString()}`, { scope: "/", updateViaCache: "none" });
      const token = await getToken(getMessaging(app!), { vapidKey, serviceWorkerRegistration: registration });
      if (!token) { setNotifState("No push token was returned. Check the VAPID key."); return; }
      await setDoc(doc(db, "users", user.uid, "private", "profile"), { fcmTokens: arrayUnion(token), updatedAt: serverTimestamp() }, { merge: true });
      setNotifState("അറിയിപ്പുകൾ ഈ phone-ൽ ON ആയി / Push notifications enabled on this device. (Background messages also require a server push sender.)");
    } catch (e) { setNotifState(e instanceof Error ? e.message : "Could not enable notifications"); }
  }
  async function uploadViaStorage(file: File | Blob, fileName: string, contentType: string): Promise<Attachment> {
    if (!storage || !user) throw new Error("Storage not configured");
    const safe = fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
    const path = `uploads/${user.uid}/${Date.now()}-${safe}`;
    setUploadPct(0);
    try {
      const task = uploadBytesResumable(ref(storage, path), file, { contentType });
      await new Promise<void>((resolve, reject) => task.on("state_changed", snap => setUploadPct(Math.round((snap.bytesTransferred / snap.totalBytes) * 100)), reject, () => resolve()));
      const url = await getDownloadURL(task.snapshot.ref);
      return { name: fileName.slice(0, 200), url, type: contentType, size: file.size, path };
    } finally { setUploadPct(null); }
  }
  // Free upload without Blaze/secrets: files up to 5 MB (Firestore rules
  // cap, <=10 chunks) are split into base64 chunks in Firestore (Spark).
  // Rules restrict reads to room members / story audience / signed-in
  // users for profile+feed. Larger files try Firebase Storage (needs
  // Blaze) up to the 25 MB Storage rules cap.
  async function uploadToStorage(file: File | Blob, fileName: string, contentType: string, context: UploadContext = { kind: "feed" }): Promise<Attachment> {
    if (!db || !user) throw new Error("Login required");
    // Pre-flight checks before any Firestore write is spent.
    if (file.size <= 0) throw new Error("File is empty (0 bytes) — choose another file. / ഫയൽ ഒഴിഞ്ഞതാണ്, വേറെ ഫയൽ തിരഞ്ഞെടുക്കൂ.");
    if (file.size > STORAGE_UPLOAD_MAX) throw new Error(`File is too large (${formatMb(file.size)}). Free upload is 5 MB; maximum with Storage is 25 MB.`);
    if (file.size > FREE_UPLOAD_MAX) return uploadViaStorage(file, fileName, contentType);
    const estChunks = estimateChunkCount(file.size);
    if (estChunks > MAX_UPLOAD_CHUNKS) throw new Error(`File needs ${estChunks} chunks (${formatMb(file.size)}), over the free limit of ${MAX_UPLOAD_CHUNKS} chunks / 5 MB. Try a smaller file.`);
    const buffer = new Uint8Array(await file.arrayBuffer());
    // Duplicate guard: same content + same context already uploading.
    let dedupeKey = "";
    try {
      const digest = await crypto.subtle.digest("SHA-256", buffer);
      dedupeKey = `${user.uid}|${context.kind}|${context.kind === "room" ? context.roomId : context.kind === "story" ? `${context.closeOnly}:${[...context.audience].sort().join(",")}` : ""}|${Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("")}`;
      const running = inFlightUploads.get(dedupeKey);
      if (running) return running;
    } catch { dedupeKey = ""; /* no WebCrypto: upload normally, no dedupe */ }
    const task = uploadFreeChunks(buffer, file, fileName, contentType, context);
    if (dedupeKey) { inFlightUploads.set(dedupeKey, task); task.catch(() => {}).finally(() => inFlightUploads.delete(dedupeKey)); }
    return task;
  }
  async function uploadFreeChunks(buffer: Uint8Array, file: File | Blob, fileName: string, contentType: string, context: UploadContext): Promise<Attachment> {
    if (!db || !user) throw new Error("Login required");
    let binary = "";
    for (let i = 0; i < buffer.length; i += 32768) binary += String.fromCharCode(...buffer.subarray(i, i + 32768));
    const base64 = btoa(binary);
    const chunks: string[] = [];
    for (let i = 0; i < base64.length; i += UPLOAD_CHUNK_CHARS) chunks.push(base64.slice(i, i + UPLOAD_CHUNK_CHARS));
    const meta: DocumentData = { uid: user.uid, name: fileName.slice(0, 200), type: contentType, size: file.size, chunkCount: chunks.length, context: context.kind, createdAt: serverTimestamp() };
    if (context.kind === "room") meta.roomId = context.roomId;
    const storyViewers = context.kind === "story" ? audienceViewers(context.closeOnly, context.audience, user.uid) : [];
    if (context.kind === "story") { meta.closeOnly = context.closeOnly; if (context.closeOnly) meta.audienceCount = storyViewers.length; else meta.audience = []; }
    setUploadPct(0);
    let uploadId = "";
    try {
      const metaRef = storyViewers.length ? await createWithAudienceGrants("upload", "uploads", meta, user.uid, storyViewers) : await addDoc(collection(db, "uploads"), meta);
      uploadId = metaRef.id;
      for (let i = 0; i < chunks.length; i++) {
        await setDoc(doc(db, "uploads", uploadId, "chunks", String(i).padStart(2, "0")), { index: i, data: chunks[i] });
        setUploadPct(Math.round(((i + 1) / chunks.length) * 100));
      }
      // Daily totals counter for the admin quota estimate (totals only, no
      // file/user details). Best-effort: until the new rules are published
      // this write is denied and must not fail the upload itself.
      try { await setDoc(doc(db, "uploadDaily", uploadDayKey()), { uploads: increment(1), chunks: increment(chunks.length), bytes: increment(file.size), updatedAt: serverTimestamp() }, { merge: true }); } catch {}
      return { name: fileName.slice(0, 200), url: `firestore-upload:${uploadId}`, type: contentType, size: file.size, path: `uploads/${user.uid}/firestore/${uploadId}` };
    } catch (e) {
      if (uploadId) { for (let i = 0; i < chunks.length; i++) deleteDoc(doc(db, "uploads", uploadId, "chunks", String(i).padStart(2, "0"))).catch(() => {}); deleteDoc(doc(db, "uploads", uploadId)).catch(() => {}); if (storyViewers.length) void deleteAudienceGrants("upload", uploadId, user.uid); }
      throw e;
    } finally { setUploadPct(null); }
  }
  async function addCustomSticker(file: File) {
    const ft = fileTypeOf(file);
    if (!ft.startsWith("image/") || ft === "image/svg+xml") { setError("Sticker-ന് photo തിരഞ്ഞെടുക്കൂ / Choose a photo for the sticker."); return; }
    try {
      const blob = await compressImage(file, 320);
      if (blob.size > 500 * 1024) { setError("Sticker photo വലുതാണ്, ചെറിയ photo തിരഞ്ഞെടുക്കൂ / Sticker photo is too large."); return; }
      const dataUrl = await new Promise<string>((resolve) => { const img = new Image(); const fallback = () => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.readAsDataURL(blob); }; img.onload = () => { try { const c = document.createElement("canvas"); const scale = Math.min(1, 320 / Math.max(img.width, img.height)); c.width = Math.max(1, Math.round(img.width * scale)); c.height = Math.max(1, Math.round(img.height * scale)); const ctx = c.getContext("2d")!; ctx.drawImage(img, 0, 0, c.width, c.height); const id = ctx.getImageData(0, 0, c.width, c.height); const d = id.data; const corners = [0, (c.width - 1) * 4, (c.height - 1) * c.width * 4, d.length - 4]; const bg = [0, 1, 2].map(i => corners.reduce((a, o) => a + d[o + i], 0) / 4); for (let i = 0; i < d.length; i += 4) { const dist = Math.hypot(d[i] - bg[0], d[i + 1] - bg[1], d[i + 2] - bg[2]); if (dist < 42) d[i + 3] = 0; else if (dist < 80) d[i + 3] = Math.round(d[i + 3] * (dist - 42) / 38); } ctx.putImageData(id, 0, 0); resolve(c.toDataURL("image/png")); } catch { fallback(); } }; const objUrl = URL.createObjectURL(blob); const done = (fn: () => void) => () => { URL.revokeObjectURL(objUrl); fn(); }; const origLoad = img.onload; img.onload = done(() => origLoad?.call(img, new Event("load"))); img.onerror = done(fallback); img.src = objUrl; });
      setCustomStickers(prev => { const next = [dataUrl, ...prev.filter(x => x !== dataUrl)].slice(0, 24); try { localStorage.setItem("rockchat-custom-stickers", JSON.stringify(next)); } catch { setError("Phone storage നിറഞ്ഞു / Phone storage is full."); } return next; });
      setNotice("Sticker add ചെയ്തു / Sticker added. താഴെ tap ചെയ്ത് അയയ്ക്കൂ.");
    } catch (e) { fail(e, "Sticker add failed"); } finally { if (stickerFileRef.current) stickerFileRef.current.value = ""; }
  }
  async function sendCustomSticker(dataUrl: string) {
    if (!claimAction("custom-sticker")) return;
    try {
      const blob = await (await fetch(dataUrl)).blob();
      const attachment = await uploadToStorage(blob, blob.type === "image/png" ? "sticker.png" : "sticker.webp", blob.type || "image/webp", { kind: "room", roomId: room.id });
      await sendToRoom(room.id, { text: "", attachment: { ...attachment, sticker: true } });
      setStickers(false);
    } catch (e) { fail(e, "Sticker failed"); } finally { releaseAction("custom-sticker"); }
  }
  function removeCustomSticker(dataUrl: string) { setCustomStickers(prev => { const next = prev.filter(x => x !== dataUrl); try { localStorage.setItem("rockchat-custom-stickers", JSON.stringify(next)); } catch {} return next; }); }
  function openPhotoEditor(file: File) {
    setPhotoEdit({ file, url: URL.createObjectURL(file), rotate: 0, crop: "original", filter: "none", brightness: 100 });
  }
  async function sendEditedPhoto() {
    if (!db || !user || !photoEdit || !claimAction("photo-edit-send")) return;
    try {
      const bitmap = await createImageBitmap(photoEdit.file);
      const filters: Record<string, string> = { none: "", bw: "grayscale(1)", sepia: "sepia(.7)", vivid: "saturate(1.6) contrast(1.1)", warm: "sepia(.35) saturate(1.3)", cool: "hue-rotate(18deg) saturate(1.2)" };
      let sw = bitmap.width, sh = bitmap.height, sx = 0, sy = 0;
      const ratios: Record<string, number> = { square: 1, "4:3": 4 / 3, "16:9": 16 / 9, "3:4": 3 / 4 };
      const ratio = ratios[photoEdit.crop];
      if (ratio) { if (sw / sh > ratio) { const w = Math.round(sh * ratio); sx = Math.round((sw - w) / 2); sw = w; } else { const h = Math.round(sw / ratio); sy = Math.round((sh - h) / 2); sh = h; } }
      const scale = Math.min(1, 1920 / Math.max(sw, sh));
      const dw = Math.max(1, Math.round(sw * scale)), dh = Math.max(1, Math.round(sh * scale));
      const rotated = photoEdit.rotate % 180 !== 0;
      const canvas = document.createElement("canvas"); canvas.width = rotated ? dh : dw; canvas.height = rotated ? dw : dh;
      const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("Photo edit failed");
      ctx.filter = `${filters[photoEdit.filter] || ""} brightness(${photoEdit.brightness}%)`.trim();
      ctx.translate(canvas.width / 2, canvas.height / 2); ctx.rotate((photoEdit.rotate * Math.PI) / 180);
      ctx.drawImage(bitmap, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
      bitmap.close();
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error("Photo edit failed")), "image/jpeg", 0.92));
      if (blob.size > FREE_UPLOAD_MAX) { setError(`Edited photo വലുതാണ് (${formatMb(blob.size)}, free limit 5 MB).`); return; }
      const attachment = await uploadToStorage(blob, "photo.jpg", "image/jpeg", { kind: "room", roomId: room.id });
      await sendToRoom(room.id, { text: text.trim().slice(0, 2000), attachment, ...(viewOnceNext ? { viewOnce: true, viewedBy: [] } : {}), ...(replyTo ? { replyTo: { id: replyTo.id, text: (replyTo.text || "").slice(0, 200), senderName: replyTo.senderName || "User" } } : {}) });
      URL.revokeObjectURL(photoEdit.url); setPhotoEdit(null); setText(""); setReplyTo(null); setViewOnceNext(false);
      setNotice("Edited photo അയച്ചു / Edited photo sent.");
    } catch (e) { fail(e, "Photo edit send failed"); }
    finally { releaseAction("photo-edit-send"); }
  }
  async function uploadFile(file: File) {
    if (!db || !user) return;
    const fileType = fileTypeOf(file);
    const okType = /^(image\/|video\/|audio\/|application\/pdf$|text\/plain$|application\/zip$|application\/x-zip-compressed$)/.test(fileType);
    if (!okType || fileType === "image/svg+xml") { setError("Only image (not SVG), video, audio, PDF, text or ZIP files are allowed."); return; }
    if (file.size > STORAGE_UPLOAD_MAX && !fileType.startsWith("image/")) { setError("File is too large. Free upload is 5 MB; maximum with Storage is 25 MB."); return; }
    setError("");
    try {
      // Always compress photos so phone photos fit the free 5 MB upload
      // instead of failing on Firebase Storage/Blaze.
      let prepared: Blob = file;
      if (fileType.startsWith("image/") && fileType !== "image/gif") {
        prepared = await preparePhoto(file);
        if (prepared.size > FREE_UPLOAD_MAX) { setError(`Photo is too large even after compression (${formatMb(prepared.size)}, free limit 5 MB). Try a smaller photo.`); return; }
      }
      const preparedType = prepared.type || fileType;
      const attachment = await uploadToStorage(prepared, preparedType === "image/jpeg" && fileType !== "image/jpeg" ? file.name.replace(/\.[^.]+$/, "") + ".jpg" : file.name, preparedType, { kind: "room", roomId: room.id });
      await sendToRoom(room.id, { text: text.trim().slice(0, 2000), attachment, ...(viewOnceNext && fileType.startsWith("image/") ? { viewOnce: true, viewedBy: [] } : {}), ...(replyTo ? { replyTo: { id: replyTo.id, text: (replyTo.text || "").slice(0, 200), senderName: replyTo.senderName || "User" } } : {}) });
      setText(""); setReplyTo(null); setViewOnceNext(false); setNotice(viewOnceNext ? "View-once photo sent — screenshot തടയാൻ പറ്റില്ല." : "File shared.");
    } catch (e) { if (file.size > FREE_UPLOAD_MAX && !fileType.startsWith("image/")) setStorageDown(true); setError(friendlyStorageError(e)); }
    finally { if (fileRef.current) fileRef.current.value = ""; }
  }
  // Zaps: camera-only photo / <=12s video from ZapCamera (no gallery in
  // that flow). Reuses the free chunked upload; the message carries
  // zap:true + expiresAtMs = now+24h (rules validate that shape and cap
  // the expiry), viewedBy tracks who opened it, and receivers may replay
  // until expiry. Text stays empty so DM E2EE text rules are untouched.
  async function sendZap(blob: Blob, kind: "photo" | "video"): Promise<boolean> {
    if (!db || !user) return false;
    if (room.type !== "dm" && room.type !== "group") { setError("Zap DM-ലും group-ലും മാത്രം / Zaps are for DMs and groups only."); return false; }
    if (blob.size > FREE_UPLOAD_MAX) { setError(`Zap വലുതാണ് (${formatMb(blob.size)}, free limit 5 MB) — വീണ്ടും എടുക്കൂ / Zap is too large for the free 5 MB upload — retake it.`); return false; }
    if (!claimAction("zap-send")) return false;
    try {
      const ext = kind === "photo" ? "jpg" : blob.type.includes("mp4") ? "mp4" : "webm";
      const attachment = await uploadToStorage(blob, `zap.${ext}`, blob.type || (kind === "photo" ? "image/jpeg" : "video/webm"), { kind: "room", roomId: room.id });
      await sendToRoom(room.id, { text: "", attachment, zap: true, viewedBy: [], expiresAtMs: Date.now() + 24 * 3600 * 1000 });
      setNotice("Zap അയച്ചു — 24 മണിക്കൂറിൽ മറയും. Screenshot web-ൽ പൂർണ്ണമായി തടയാൻ പറ്റില്ല. / Zap sent — it disappears in 24 hours. Screenshots cannot be fully blocked on the web.");
      return true;
    } catch (e) { setError(friendlyStorageError(e)); return false; }
    finally { releaseAction("zap-send"); }
  }
  // Voice notes (MediaRecorder -> Storage; honest error if Storage not enabled)
  function cancelRecording() { recCancelRef.current = true; recorderRef.current?.stop(); }
  async function toggleRecording() {
    if (recording) { recCancelRef.current = false; recorderRef.current?.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const preferredMime = typeof MediaRecorder.isTypeSupported === "function"
        ? (["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find(m => MediaRecorder.isTypeSupported(m)) || "")
        : "";
      const rec = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      recCancelRef.current = false; chunksRef.current = [];
      rec.ondataavailable = e => { if (e.data && e.data.size > 0) chunksRef.current.push(e.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop()); setRecording(false); if (recTimerRef.current) { clearInterval(recTimerRef.current); recTimerRef.current = null; } setRecSecs(0);
        if (recCancelRef.current) { recCancelRef.current = false; setNotice("Voice note ഒഴിവാക്കി / Voice note cancelled — അയച്ചില്ല."); return; }
        const mime = (rec.mimeType || preferredMime || "audio/webm").split(";")[0];
        const ext = mime.includes("mp4") || mime.includes("m4a") || mime.includes("aac") ? "m4a" : "webm";
        const blob = new Blob(chunksRef.current, { type: mime });
        if (blob.size < 1000) { setError("Voice note വളരെ ചെറുതാണ് — കുറച്ച് കൂടി സംസാരിക്കൂ / Voice note too short."); return; }
        try { const attachment = await uploadToStorage(blob, `voice-note.${ext}`, mime, { kind: "room", roomId: room.id }); await sendToRoom(room.id, { text: "", attachment }); setNotice("Voice note അയച്ചു / Voice note sent."); }
        catch (e) { if (blob.size > FREE_UPLOAD_MAX) setStorageDown(true); setError(friendlyStorageError(e)); }
      };
      recorderRef.current = rec; rec.start(); setRecording(true); setRecSecs(0); if (recTimerRef.current) clearInterval(recTimerRef.current); recTimerRef.current = setInterval(() => setRecSecs(n => n + 1), 1000); setNotice("Voice note record ചെയ്യുന്നു — അയയ്ക്കാൻ Send, ഒഴിവാക്കാൻ Cancel തൊടൂ.");
    } catch { setError("Microphone permission denied or not available."); }
  }
  function authFail(e: unknown, fallback: string) {
    const code = (e as { code?: string })?.code || "";
    const msg = code.includes("operation-not-allowed") ? "ഈ login രീതി enable ചെയ്തിട്ടില്ല / This login method is not enabled yet."
      : code.includes("unauthorized-domain") ? "ഈ domain Firebase-ൽ authorised അല്ല / This domain is not authorised in Firebase — owner: Authentication → Settings → Authorized domains-ൽ ഈ Vercel domain add ചെയ്യൂ."
      : code.includes("network-request-failed") ? "Network പ്രശ്നം / Network problem — connection check ചെയ്ത് വീണ്ടും try ചെയ്യൂ."
      : code.includes("popup-closed") || code.includes("cancelled-popup") ? "Login window അടഞ്ഞു / Login window was closed — വീണ്ടും try ചെയ്യൂ."
      : e instanceof Error ? `${e.message}${code ? ` (${code})` : ""}` : fallback;
    setError(msg);
  }
  async function providerLogin(provider: typeof googleProvider, label: string) {
    if (!auth || loginBusy) return; setError(""); setNotice(""); setLoginBusy(true);
    const ua = navigator.userAgent;
    const isIosInApp = /Instagram|FBAN|FBAV|Line\/|Twitter|MicroMessenger|WhatsApp|Snapchat|TikTok/i.test(ua);
    if (isIosInApp) {
      setError("Google login ഇവിടുത്തെ in-app browser-ൽ block ആണ് — Safari-ൽ (⋯ → Open in Safari) തുറന്ന് login ചെയ്യൂ. / Google blocks login inside in-app browsers — open this link in Safari to sign in.");
      setLoginBusy(false);
      return;
    }
    const inApp = typeof window !== "undefined" && (new URLSearchParams(window.location.search).has("app") || /RockChatApp|; wv\)/.test(ua));
    try { provider.setCustomParameters({ prompt: "select_account" }); } catch {}
    const nativeBridge = (window as unknown as { RockAndroid?: { googleSignIn?: () => void } }).RockAndroid;
    if (nativeBridge?.googleSignIn) { try { nativeBridge.googleSignIn(); setTimeout(() => setLoginBusy(false), 120000); return; } catch { /* fall through */ } }
    // Popup first on every real browser (mobile too): redirect login breaks
    // when the Firebase authDomain differs from the site domain because
    // browsers partition third-party storage, causing a login loop back to
    // this screen. Redirect is only a fallback / in-app WebView path.
    const redirectLogin = async () => { try { sessionStorage.setItem("rockchat-redirect-login", "1"); } catch {} await signInWithRedirect(auth!, provider); };
    try { if (inApp) { await redirectLogin(); return; } await signInWithPopup(auth, provider); trackEvent("login", "google"); try { sessionStorage.removeItem("rockchat-redirect-login"); } catch {} }
    catch (e) { const code = (e as { code?: string })?.code || "";
      if (code.includes("popup-blocked") || code.includes("operation-not-supported")) { try { await redirectLogin(); return; } catch (e2) { authFail(e2, `${label} login failed`); return; } }
      authFail(e, `${label} login failed`); }
    finally { setLoginBusy(false); }
  }
  async function googleLogin() { await providerLogin(googleProvider, "Google"); }
  async function logout() {
    if (db && user) await updateDoc(doc(db, "users", user.uid), { online: false, lastSeen: serverTimestamp() }).catch(() => {});
    // Remove this browser's push token from the account before sign-out:
    // afterwards rules (owner-only) make it impossible, and the token
    // would keep pointing at this device for the signed-out account.
    if (user) await unregisterWebPush(user.uid).catch(() => {});
    try { (window as unknown as { RockAndroid?: { googleSignOut?: () => void } }).RockAndroid?.googleSignOut?.(); } catch { /* ignore */ }
    if (auth) await signOut(auth);
  }
  async function send() {
    const t = text.trim(); if (!t || !db || !user) return;
    if (editing) {
      if (!claimAction("send")) return;
      try {
        if (room.type === "dm") {
          const peerPub = profiles.find(p => p.uid === room.members.find(m => m !== user.uid))?.e2eePublicKey;
          if (!peerPub) throw new Error("End-to-end encryption key ready അല്ല / Encryption key not ready yet.");
          const e2ee = await encryptDmText(user.uid, peerPub, t.slice(0, 2000));
          await updateDoc(doc(db, "rooms", room.id, "messages", editing.id), { text: "🔒", e2ee, editedAt: serverTimestamp(), editHistory: arrayUnion("🔒") });
        } else await updateDoc(doc(db, "rooms", room.id, "messages", editing.id), { text: t.slice(0, 2000), editedAt: serverTimestamp(), editHistory: arrayUnion(editing.text || "") });
        setEditing(null); setText("");
      }
      catch (e) { fail(e, "Edit failed"); } finally { releaseAction("send"); }
      return;
    }
    if (scheduleAt) {
      const when = new Date(scheduleAt).getTime();
      if (!when || when <= Date.now()) { setError("Pick a future date/time to schedule."); return; }
      if (!claimAction("send")) return;
      try {
        // DM scheduled text is encrypted now, not stored as plaintext.
        let schedText = t.slice(0, 2000); let schedE2ee: E2eeBlob | undefined;
        if (room.type === "dm") {
          const peerPub = profiles.find(p => p.uid === room.members.find(m => m !== user.uid))?.e2eePublicKey;
          if (!peerPub) throw new Error("End-to-end encryption: മറ്റേയാൾ പുതിയ version ഒരിക്കൽ തുറക്കണം / The other person must open the updated ROCK CHAT once so their encryption key is ready. Message not scheduled unencrypted.");
          schedE2ee = await encryptDmText(user.uid, peerPub, schedText); schedText = "🔒";
        }
        await addDoc(collection(db, "users", user.uid, "scheduled"), { roomId: room.id, text: schedText, ...(schedE2ee ? { e2ee: schedE2ee } : {}), sendAt: Timestamp.fromMillis(when) });
        setText(""); try { localStorage.removeItem(`rockchat-draft-${room.id}`); } catch {} setScheduleAt(""); setNotice("Scheduled. It sends when ROCK CHAT is open at that time (no server sender yet).");
      }
      catch (e) { fail(e, "Schedule failed"); } finally { releaseAction("send"); }
      return;
    }
    setText(""); try { localStorage.removeItem(`rockchat-draft-${room.id}`); } catch {}
    try {
      await sendToRoom(room.id, { text: t.slice(0, 2000), ...(disappear ? { expiresAtMs: Date.now() + 3600000 } : {}), ...(silent ? { silent: true } : {}), ...(replyTo ? { replyTo: { id: replyTo.id, text: (replyTo.text || "").slice(0, 200), senderName: replyTo.senderName || "User" } } : {}) });
      setReplyTo(null); deleteDoc(doc(db, "rooms", room.id, "typing", user.uid)).catch(() => {});
    } catch (e) { fail(e, "Send failed"); setText(t); }
  }
  function roomTitle(r: RoomInfo) {
    if (r.type === "lobby") return "ROCK CHAT Lobby";
    if (r.title) return r.title;
    const o = profiles.find(p => p.uid === r.members.find(m => m !== user?.uid));
    return o?.displayName || "Direct message";
  }
  async function ensureDmRoom(p: Profile): Promise<string | null> {
    if (!db || !user) return null;
    if (blocked.has(p.uid)) { setError("You blocked this user. Unblock in Settings to message."); return null; }
    const id = [user.uid, p.uid].sort().join("_");
    // Older published rules denied getDoc on a not-yet-created room
    // (resource.data on a missing doc); fall back to creating it.
    let exists = false;
    try { exists = (await getDoc(doc(db, "rooms", id))).exists(); } catch { exists = false; }
    if (!exists) { try { await setDoc(doc(db, "rooms", id), { type: "dm", members: [user.uid, p.uid], createdBy: user.uid, createdAt: serverTimestamp() }); } catch (e) { if (!((e as { code?: string })?.code || "").includes("permission-denied")) throw e; /* room may already exist unreadable under old rules; opening it still lets member message rules decide */ } }
    return id;
  }
  async function startDm(p: Profile) {
    if (!user) return;
    try {
      const id = await ensureDmRoom(p);
      if (id) { setRoom({ id, title: p.displayName || "Direct message", type: "dm", members: [user.uid, p.uid] }); setPanel("chats"); }
    } catch (e) { fail(e, "Could not open DM"); }
  }
  async function sendStoryReply(s: StatusPost, raw: string) {
    const reply = raw.trim().slice(0, 1000);
    if (!reply || !db || !user || s.uid === user.uid || storyReplyBusyRef.current) return;
    storyReplyBusyRef.current = true; setStoryReplyBusy(true); setError(""); setStoryReplyError(null);
    try {
      const author = profiles.find(p => p.uid === s.uid) || ({ uid: s.uid, displayName: s.name } as Profile);
      const roomId = await ensureDmRoom(author);
      if (!roomId) { setStoryReplyError({ id: s.id, text: reply, message: "DM തുറക്കാൻ പറ്റിയില്ല — blocked ആണോ എന്ന് നോക്കൂ." }); return; }
      // Reuse the existing replyTo quote field: no firestore.rules change or
      // republish is needed, and the DM shows which story was replied to.
      await sendToRoom(roomId, { text: reply, replyTo: { id: s.id, text: (s.text ? `Story: ${s.text}` : "Story photo/video").slice(0, 200), senderName: s.name || "User" } }, s.uid);
      setStoryReplyText(""); setStoryReplySentId(s.id); if (reply.length <= 4) { setStoryEmoji({ id: s.id, emoji: reply }); window.setTimeout(() => setStoryEmoji(cur => cur?.id === s.id ? null : cur), 2600); } if (navigator.vibrate) navigator.vibrate(20);
      setNotice(`Story reply DM-ലേക്ക് അയച്ചു / Story reply sent to ${s.name}'s DM.`);
    } catch (e) { const msg = e instanceof Error ? e.message : "Story reply failed"; setStoryReplyError({ id: s.id, text: reply, message: msg }); fail(e, "Story reply failed"); }
    finally { storyReplyBusyRef.current = false; setStoryReplyBusy(false); }
  }
  function openDmByUid(uid: string, name?: string) {
    if (!user || uid === user.uid) return;
    const p = profiles.find(x => x.uid === uid) || ({ uid, displayName: name || "Direct message" } as Profile);
    void startDm(p);
  }
  // ---- Broadcast lists: create/edit/delete + send as individual DMs ----
  function startBroadcastEdit(list: BroadcastList | null) {
    setBroadcastEditId(list?.id || null);
    setBroadcastName(list?.name || "");
    setBroadcastSel(new Set(list?.memberUids || []));
    setBroadcastSearch("");
    setBroadcastFormOpen(true);
  }
  function toggleBroadcastMember(uid: string) {
    if (broadcastSel.has(uid)) { const n = new Set(broadcastSel); n.delete(uid); setBroadcastSel(n); return; }
    if (broadcastSel.size >= BROADCAST_MAX_MEMBERS) { setError(uiLang === "ml" ? `ഒരു ലിസ്റ്റിൽ പരമാവധി ${BROADCAST_MAX_MEMBERS} പേർ മാത്രം.` : `Maximum ${BROADCAST_MAX_MEMBERS} people per list.`); return; }
    setBroadcastSel(new Set([...broadcastSel, uid]));
  }
  async function saveBroadcastList() {
    if (!db || !user) return;
    const name = broadcastName.trim().slice(0, 60);
    const memberUids = [...broadcastSel].filter(uid => uid !== user.uid).slice(0, BROADCAST_MAX_MEMBERS);
    if (!name) { setError(uiLang === "ml" ? "ബ്രോഡ്കാസ്റ്റ് ലിസ്റ്റിന് പേര് എഴുതൂ." : "Give the broadcast list a name."); return; }
    if (memberUids.length === 0) { setError(uiLang === "ml" ? "ഒരാളെയെങ്കിലും തിരഞ്ഞെടുക്കൂ." : "Select at least one person."); return; }
    if (!broadcastEditId && broadcastLists.length >= BROADCAST_MAX_LISTS) { setError(uiLang === "ml" ? `പരമാവധി ${BROADCAST_MAX_LISTS} ബ്രോഡ്കാസ്റ്റ് ലിസ്റ്റുകൾ മാത്രം. ആദ്യം ഒന്ന് ഡിലീറ്റ് ചെയ്യൂ.` : `Maximum ${BROADCAST_MAX_LISTS} broadcast lists. Delete one first.`); return; }
    if (!claimAction("broadcast-save")) return;
    try {
      if (broadcastEditId) {
        await updateDoc(doc(db, "users", user.uid, "broadcastLists", broadcastEditId), { name, memberUids, updatedAt: serverTimestamp() });
        setNotice(uiLang === "ml" ? "ബ്രോഡ്കാസ്റ്റ് ലിസ്റ്റ് സേവ് ചെയ്തു." : "Broadcast list saved.");
      } else {
        const ref = await addDoc(collection(db, "users", user.uid, "broadcastLists"), { name, memberUids, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        setBroadcastTargetId(ref.id);
        setNotice(uiLang === "ml" ? "ബ്രോഡ്കാസ്റ്റ് ലിസ്റ്റ് ഉണ്ടാക്കി." : "Broadcast list created.");
      }
      setBroadcastFormOpen(false); setBroadcastEditId(null); setBroadcastName(""); setBroadcastSel(new Set());
    } catch (e) { if (((e as { code?: string })?.code || "").includes("permission-denied")) setError(uiLang === "ml" ? "ബ്രോഡ്കാസ്റ്റ് ലിസ്റ്റ് സേവ് ആയില്ല — പുതിയ Firestore rules Firebase-ൽ publish ചെയ്തിട്ടുണ്ടോ എന്ന് നോക്കൂ." : "Broadcast list could not be saved — check the new Firestore rules are published in Firebase."); else fail(e, "Broadcast list save failed"); }
    finally { releaseAction("broadcast-save"); }
  }
  async function deleteBroadcastList(list: BroadcastList) {
    if (!db || !user) return;
    if (!(await rockConfirm(uiLang === "ml" ? `"${list.name}" ബ്രോഡ്കാസ്റ്റ് ലിസ്റ്റ് ഡിലീറ്റ് ചെയ്യണോ? അയച്ച സന്ദേശങ്ങൾ ഡിലീറ്റ് ആകില്ല.` : `Delete broadcast list "${list.name}"? Messages already sent stay in each DM.`, { danger: true }))) return;
    try {
      await deleteDoc(doc(db, "users", user.uid, "broadcastLists", list.id));
      if (broadcastTargetId === list.id) setBroadcastTargetId("");
      if (broadcastEditId === list.id) { setBroadcastFormOpen(false); setBroadcastEditId(null); }
      setNotice(uiLang === "ml" ? "ബ്രോഡ്കാസ്റ്റ് ലിസ്റ്റ് ഡിലീറ്റ് ചെയ്തു." : "Broadcast list deleted.");
    } catch (e) { if (((e as { code?: string })?.code || "").includes("permission-denied")) setError(uiLang === "ml" ? "ഡിലീറ്റ് ആയില്ല — പുതിയ Firestore rules publish ചെയ്തിട്ടുണ്ടോ എന്ന് നോക്കൂ." : "Delete failed — check the new Firestore rules are published."); else fail(e, "Broadcast list delete failed"); }
  }
  // One text -> separate E2EE 1-1 DM per member (same room id scheme and
  // sendToRoom encryption as a normal DM; never a group, no broadcast flag
  // on the message). Sequential, with an honest per-person result: a person
  // is only "sent" after their DM write succeeds.
  async function sendBroadcast() {
    if (!db || !user || broadcastBusy) return;
    const list = broadcastLists.find(x => x.id === broadcastTargetId) || broadcastLists[0];
    const message = broadcastText.trim().slice(0, 2000);
    if (!list) { setError(uiLang === "ml" ? "ആദ്യം ബ്രോഡ്കാസ്റ്റ് ലിസ്റ്റ് ഉണ്ടാക്കൂ." : "Create a broadcast list first."); return; }
    if (!message) { setError(uiLang === "ml" ? "അയക്കേണ്ട സന്ദേശം എഴുതൂ." : "Write the broadcast message first."); return; }
    setBroadcastBusy(true); setBroadcastResults([]); setError("");
    const results: BroadcastResult[] = [];
    const push = (r: BroadcastResult) => { results.push(r); setBroadcastResults([...results]); };
    try {
      for (const uid of list.memberUids.slice(0, BROADCAST_MAX_MEMBERS)) {
        const profile = profiles.find(x => x.uid === uid);
        const name = profile?.displayName || "ROCK CHAT user";
        if (uid === user.uid) { push({ uid, name, status: "skipped", reason: uiLang === "ml" ? "നിങ്ങൾ തന്നെ" : "yourself" }); continue; }
        if (!profile) { push({ uid, name, status: "skipped", reason: uiLang === "ml" ? "അക്കൗണ്ട് കിട്ടിയില്ല" : "account not found" }); continue; }
        if (blocked.has(uid)) { push({ uid, name, status: "skipped", reason: uiLang === "ml" ? "നിങ്ങൾ ബ്ലോക്ക് ചെയ്ത ആൾ" : "you blocked this person" }); continue; }
        if (profile.deactivated) { push({ uid, name, status: "skipped", reason: uiLang === "ml" ? "അക്കൗണ്ട് deactivated ആണ്" : "account deactivated" }); continue; }
        // Private accounts: same as a normal DM from Contacts (message
        // allowed; only profile details stay hidden). No extra exposure.
        if (!profile.e2eePublicKey) { push({ uid, name, status: "skipped", reason: uiLang === "ml" ? "encryption key ready അല്ല — അവർ പുതിയ version ഒരിക്കൽ തുറക്കണം; plaintext അയച്ചില്ല" : "encryption key not ready — they must open the updated app once; nothing sent unencrypted" }); continue; }
        try {
          const roomId = await ensureDmRoom(profile);
          if (!roomId) { push({ uid, name, status: "skipped", reason: uiLang === "ml" ? "DM തുറക്കാൻ പറ്റിയില്ല (blocked ആകാം)" : "DM could not be opened (may be blocked)" }); continue; }
          await sendToRoom(roomId, { text: message }, uid);
          push({ uid, name, status: "sent", reason: uiLang === "ml" ? "DM-ലേക്ക് അയച്ചു" : "sent to their DM" });
        } catch (e) {
          const code = (e as { code?: string })?.code || "";
          // The other direction of a block is private, so it can only show
          // up as a rules permission-denied on the DM write.
          if (code.includes("permission-denied")) push({ uid, name, status: "skipped", reason: uiLang === "ml" ? "blocked അല്ലെങ്കിൽ DM അനുവദനീയമല്ല" : "blocked or DM not allowed" });
          else push({ uid, name, status: "failed", reason: e instanceof Error ? e.message : "send failed" });
        }
      }
    } finally { setBroadcastBusy(false); }
    const sent = results.filter(r => r.status === "sent").length;
    const skipped = results.filter(r => r.status === "skipped").length;
    const failed = results.filter(r => r.status === "failed").length;
    if (sent > 0) setBroadcastText("");
    setNotice(uiLang === "ml" ? `ബ്രോഡ്കാസ്റ്റ് കഴിഞ്ഞു: ${sent} അയച്ചു, ${skipped} ഒഴിവാക്കി, ${failed} പരാജയപ്പെട്ടു. മറുപടികൾ ഓരോ DM-ലും വരും.` : `Broadcast done: ${sent} sent, ${skipped} skipped, ${failed} failed. Replies come in each person's DM.`);
  }
  const isGroupCreator = room.type === "group" && !!user && room.createdBy === user.uid;
  const isGroupAdmin = room.type === "group" && !!user && (isGroupCreator || (room.admins || []).includes(user.uid) || isAdmin);
  async function uploadGroupPhoto(file: File): Promise<string> {
    const photoType = fileTypeOf(file);
    if (!photoType.startsWith("image/") || photoType === "image/svg+xml") throw new Error("Group photo must be an image (not SVG). / ഗ്രൂപ്പ് ഫോട്ടോ image ആയിരിക്കണം.");
    const prepared = await compressImage(file, 1024, true);
    const a = await uploadToStorage(prepared, "group-photo.jpg", prepared.type || "image/jpeg", { kind: "profile" });
    return a.url;
  }
  function pickGroupPhoto(file: File | null) { setGroupPhotoFile(file); setGroupPhotoPreview(file ? URL.createObjectURL(file) : ""); }
  useEffect(() => {
    if (!db || !user || !groupInfo || room.type !== "group" || !isGroupAdmin) { setGroupJoinRequests([]); return; }
    return onSnapshot(collection(db, "rooms", room.id, "joinRequests"), snap => setGroupJoinRequests(snap.docs.map(d => ({ uid: d.id, name: String(d.data().name || "User").slice(0, 80) }))), () => setGroupJoinRequests([]));
  }, [db, user, groupInfo, room.id, room.type, isGroupAdmin]);
  async function createGroup() {
    if (!db || !user) return;
    if (!groupTitle.trim() || groupSel.size === 0) { setError("ഗ്രൂപ്പിന് പേരും ഒരാളെങ്കിലും വേണം. / Give the group a name and select at least one member."); return; }
    if (!claimAction("group")) return;
    try {
      const members = [user.uid, ...groupSel];
      const photoURL = groupPhotoFile ? await uploadGroupPhoto(groupPhotoFile) : "";
      const description = groupDesc.trim().slice(0, 300);
      const r = await addDoc(collection(db, "rooms"), { type: "group", title: groupTitle.trim().slice(0, 80), description, photoURL, admins: [user.uid], members, groupVisibility, createdBy: user.uid, createdAt: serverTimestamp(), lastMessage: "Group created", lastAt: serverTimestamp() });
      trackEvent("group_created"); setRoom({ id: r.id, title: groupTitle.trim(), description, photoURL, admins: [user.uid], groupVisibility, type: "group", members, createdBy: user.uid }); setGroupTitle(""); setGroupVisibility("private"); setGroupDesc(""); setGroupSel(new Set()); pickGroupPhoto(null); if (groupPhotoRef.current) groupPhotoRef.current.value = ""; setPanel("chats"); setMobileList(false); setNotice(photoURL ? "ഫോട്ടോയോടെ ഗ്രൂപ്പ് ഉണ്ടാക്കി. / Group created with photo." : "ഗ്രൂപ്പ് ഉണ്ടാക്കി. / Group created.");
    } catch (e) { fail(e, "Group creation failed"); } finally { releaseAction("group"); }
  }
  async function changeGroupPhoto(file: File) {
    if (!db || !user || room.type !== "group" || !isGroupAdmin) return;
    if (!claimAction("group-photo")) return;
    try {
      const oldPhoto = room.photoURL;
      const photoURL = await uploadGroupPhoto(file);
      await updateDoc(doc(db, "rooms", room.id), { photoURL });
      setRoom(prev => ({ ...prev, photoURL }));
      if (oldPhoto && oldPhoto !== photoURL) await deleteFirestoreUpload(oldPhoto);
      setNotice("ഗ്രൂപ്പ് ഫോട്ടോ മാറ്റി. / Group photo updated.");
    } catch (e) { fail(e, "Group photo change failed"); }
    finally { releaseAction("group-photo"); if (changeGroupPhotoRef.current) changeGroupPhotoRef.current.value = ""; }
  }
  function pickGroupCover(file: File | null) {
    if (!file || room.type !== "group" || !isGroupAdmin) return;
    const type = fileTypeOf(file);
    if (!type.startsWith("image/") || type === "image/svg+xml") { setError("Group cover image ആയിരിക്കണം (SVG അല്ല). / Group cover must be an image (not SVG)."); return; }
    setGroupCoverEdit(prev => { if (prev) URL.revokeObjectURL(prev.url); return { file, url: URL.createObjectURL(file), zoom: 1, x: 50, y: 50, busy: false }; });
  }
  function closeGroupCoverEdit() { setGroupCoverEdit(prev => { if (prev) URL.revokeObjectURL(prev.url); return null; }); if (changeGroupCoverRef.current) changeGroupCoverRef.current.value = ""; }
  // Bake crop/position/zoom into a 1600x700 (16:7) JPEG before upload, so
  // every client (web + native) shows exactly what the admin framed.
  async function saveGroupCover() {
    if (!db || !user || room.type !== "group" || !isGroupAdmin || !groupCoverEdit || groupCoverEdit.busy) return;
    if (!claimAction("group-cover")) return;
    setGroupCoverEdit(prev => prev ? { ...prev, busy: true } : prev);
    try {
      const bitmap = await createImageBitmap(groupCoverEdit.file);
      const aspect = 16 / 7;
      const baseW = Math.min(bitmap.width, bitmap.height * aspect);
      const cropW = baseW / groupCoverEdit.zoom;
      const cropH = cropW / aspect;
      const sx = Math.min(Math.max(bitmap.width * groupCoverEdit.x / 100 - cropW / 2, 0), Math.max(bitmap.width - cropW, 0));
      const sy = Math.min(Math.max(bitmap.height * groupCoverEdit.y / 100 - cropH / 2, 0), Math.max(bitmap.height - cropH, 0));
      const canvas = document.createElement("canvas"); canvas.width = 1600; canvas.height = 700;
      const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("Cover edit failed");
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, 1600, 700);
      ctx.drawImage(bitmap, sx, sy, cropW, cropH, 0, 0, 1600, 700);
      bitmap.close();
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error("Cover edit failed")), "image/jpeg", 0.9));
      const oldCover = room.coverURL;
      const a = await uploadToStorage(blob, "group-cover.jpg", "image/jpeg", { kind: "profile" });
      await updateDoc(doc(db, "rooms", room.id), { coverURL: a.url });
      setRoom(prev => ({ ...prev, coverURL: a.url }));
      if (oldCover && oldCover !== a.url) await deleteFirestoreUpload(oldCover);
      closeGroupCoverEdit();
      setNotice("ഗ്രൂപ്പ് cover സേവ് ചെയ്തു. / Group cover saved.");
    } catch (e) { setGroupCoverEdit(prev => prev ? { ...prev, busy: false } : prev); fail(e, "Group cover save failed"); }
    finally { releaseAction("group-cover"); }
  }
  async function removeGroupCover() {
    if (!db || !user || room.type !== "group" || !isGroupAdmin || !room.coverURL) return;
    if (!claimAction("group-cover-remove")) return;
    try {
      const oldCover = room.coverURL;
      await updateDoc(doc(db, "rooms", room.id), { coverURL: "" });
      setRoom(prev => ({ ...prev, coverURL: "" }));
      if (oldCover) await deleteFirestoreUpload(oldCover);
      setNotice("ഗ്രൂപ്പ് cover നീക്കി. / Group cover removed.");
    } catch (e) { fail(e, "Group cover remove failed"); }
    finally { releaseAction("group-cover-remove"); }
  }
  async function saveGroupEdit() {
    if (!db || !user || room.type !== "group" || !isGroupAdmin) return;
    if (!editGroupName.trim()) { setError("ഗ്രൂപ്പ് പേര് വേണം. / Group name is needed."); return; }
    try { await updateDoc(doc(db, "rooms", room.id), { title: editGroupName.trim().slice(0, 80), description: editGroupDesc.trim().slice(0, 300), slowModeSeconds: editSlowMode, groupVisibility: editGroupVisibility }); setRoom(prev => ({ ...prev, title: editGroupName.trim(), description: editGroupDesc.trim(), slowModeSeconds: editSlowMode, groupVisibility: editGroupVisibility })); setNotice("ഗ്രൂപ്പ് സേവ് ചെയ്തു. / Group saved."); }
    catch (e) { fail(e, "Group save failed"); }
  }
  async function addMember() {
    if (!db || !user || !addSel || room.type !== "group" || !isGroupAdmin) return;
    try { await updateDoc(doc(db, "rooms", room.id), { members: arrayUnion(addSel) }); setRoom({ ...room, members: room.members.includes(addSel) ? room.members : [...room.members, addSel] }); setAddSel(""); setNotice("അംഗത്തെ ചേർത്തു. / Member added."); }
    catch (e) { fail(e, "Add member failed"); }
  }
  async function removeGroupMember(uid: string) {
    if (!db || !user || room.type !== "group" || !isGroupAdmin || uid === room.createdBy) return;
    try { await updateDoc(doc(db, "rooms", room.id), { members: arrayRemove(uid), admins: arrayRemove(uid) }); setRoom(prev => ({ ...prev, members: prev.members.filter(m => m !== uid), admins: (prev.admins || []).filter(m => m !== uid) })); setNotice("അംഗത്തെ നീക്കി. / Member removed."); }
    catch (e) { fail(e, "Remove member failed"); }
  }
  async function toggleGroupAdmin(uid: string, make: boolean) {
    if (!db || !user || room.type !== "group" || !isGroupCreator || uid === room.createdBy) return;
    const nextAdmins = [...new Set([room.createdBy || user.uid, ...(room.admins || []).filter(m => m !== uid), ...(make ? [uid] : [])])];
    try { await updateDoc(doc(db, "rooms", room.id), { admins: nextAdmins }); setRoom(prev => ({ ...prev, admins: nextAdmins })); setNotice(make ? "ഗ്രൂപ്പ് അഡ്മിൻ ആക്കി. / Made group admin." : "അഡ്മിൻ നീക്കി. / Admin removed."); }
    catch (e) { fail(e, "Admin change failed"); }
  }
  // Group status: admin chooses who may post (Everyone / Only admins).
  // Members can always view + react, even when posting is admin-only.
  // Firestore rules enforce the same split server-side.
  const groupStatusPerm = room.groupStatusPermission === "admins" ? "admins" : "everyone";
  const canPostGroupStatus = room.type === "group" && !!user && room.members.includes(user.uid) && (groupStatusPerm === "everyone" || isGroupAdmin);
  async function setGroupStatusPermission(perm: "everyone" | "admins") {
    if (!db || !user || room.type !== "group" || !isGroupAdmin) return;
    try { await updateDoc(doc(db, "rooms", room.id), { groupStatusPermission: perm }); setRoom(prev => ({ ...prev, groupStatusPermission: perm })); setNotice(perm === "admins" ? "Group status: admin-ന് മാത്രം post ചെയ്യാം. / Only admins can post group status." : "Group status: എല്ലാ അംഗങ്ങൾക്കും post ചെയ്യാം. / Everyone can post group status."); }
    catch (e) { fail(e, "Group status permission failed"); }
  }
  async function postGroupStatus() {
    if (!db || !user || room.type !== "group" || !canPostGroupStatus || groupStatusBusy) return;
    const text = groupStatusText.trim().slice(0, 300);
    if (!text) { setError("Group status എഴുതൂ. / Write a group status."); return; }
    setGroupStatusBusy(true);
    try {
      const viewers = audienceViewers(true, room.members, user.uid);
      const groupData = { uid: user.uid, name: myName(), text, closeOnly: true, ...(viewers.length ? { audienceCount: viewers.length } : { audience: [] as string[] }), groupId: room.id, groupName: room.title.slice(0, 80), createdAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 24 * 3600 * 1000) };
      if (viewers.length) await createWithAudienceGrants("status", "statuses", groupData, user.uid, viewers); else await addDoc(collection(db, "statuses"), groupData);
      setGroupStatusText(""); setNotice("Group status post ചെയ്തു — 24 മണിക്കൂർ. / Group status posted for 24 hours.");
    } catch (e) { fail(e, "Group status post failed"); }
    finally { setGroupStatusBusy(false); }
  }
  async function reactGroupStatus(st: StatusPost, emoji: string) {
    if (!db || !user || room.type !== "group" || !room.members.includes(user.uid)) return;
    try { await updateDoc(doc(db, "statuses", st.id), { [`reactions.${user.uid}`]: emoji }); }
    catch (e) { fail(e, "Reaction failed"); }
  }
  async function saveSettings() {
    if (!db || !user || !auth?.currentUser) return; setError("");
    try {
      await updateProfile(auth.currentUser, { displayName: formName.trim() || null, ...(/^https?:\/\//.test(formPhoto.trim()) || !formPhoto.trim() ? { photoURL: formPhoto.trim() || null } : {}) });
      await updateDoc(doc(db, "users", user.uid), { displayName: formName.trim().slice(0, 80), photoURL: formPhoto.trim().slice(0, 500), coverURL: formCover.trim() ? formCover.trim().slice(0, 500) : (myProfile?.coverURL || ""), bio: formBio.trim().slice(0, 300), updatedAt: serverTimestamp() });
      await setDoc(doc(db, "users", user.uid, "private", "profile"), { ...(user.email ? { email: user.email } : {}), uiLanguage: uiLang, bgKind, bgColor1, bgColor2, bgImageUrl: /^https:\/\//.test(bgImageUrl.trim()) ? bgImageUrl.trim().slice(0, 500) : "", updatedAt: serverTimestamp() }, { merge: true });
      setNotice("സെറ്റിംഗ്സ് സേവ് ആയി / Settings saved.");
    } catch (e) { fail(e, "Save failed"); }
  }
  async function uploadPhoto(file: File) {
    if (!db || !user) return;
    const photoType = fileTypeOf(file);
    if (!photoType.startsWith("image/") || photoType === "image/svg+xml") { setError("Profile photo must be an image (not SVG)."); return; }
    try { const oldPhoto = myProfile?.photoURL; const prepared = await compressImage(file, 1024, true); const a = await uploadToStorage(prepared, "profile-photo.jpg", prepared.type || "image/jpeg", { kind: "profile" }); setFormPhoto(a.url); await updateDoc(doc(db, "users", user.uid), { photoURL: a.url, updatedAt: serverTimestamp() }); if (oldPhoto && oldPhoto !== a.url) await deleteFirestoreUpload(oldPhoto); setNotice("Profile photo updated — free upload, no Blaze needed."); }
    catch (e) { setError(friendlyStorageError(e) + " Photo URL paste ചെയ്തും profile photo set ചെയ്യാം."); }
    finally { if (photoRef.current) photoRef.current.value = ""; }
  }
  async function uploadCover(file: File) {
    if (!db || !user) return;
    const coverType = fileTypeOf(file);
    if (!coverType.startsWith("image/") || coverType === "image/svg+xml") { setError("Cover photo must be an image (not SVG)."); return; }
    setUploadStage("Checking your photo — file type and size only");
    try { const oldCover = myProfile?.coverURL; const prepared = await compressImage(file, 1600, true); if (prepared.size > FREE_UPLOAD_MAX) { setError(`Cover photo is too large even after compression (${formatMb(prepared.size)}, free limit 5 MB). Try a smaller photo.`); return; } const a = await uploadToStorage(prepared, "cover-photo.jpg", prepared.type || "image/jpeg", { kind: "profile" }); setFormCover(a.url); await updateDoc(doc(db, "users", user.uid), { coverURL: a.url, updatedAt: serverTimestamp() }); if (oldCover && oldCover !== a.url) await deleteFirestoreUpload(oldCover); setNotice("Cover photo updated — free upload, no Blaze needed."); }
    catch (e) { setError(friendlyStorageError(e) + " Cover URL paste ചെയ്തും set ചെയ്യാം."); }
    finally { setUploadStage(""); if (coverRef.current) coverRef.current.value = ""; }
  }
  async function reportContent(kind: string, reportedUid: string, reportedName: string, extra: { roomId?: string; messageId?: string; storyId?: string; snapshotText?: string; mediaUrl?: string }) {
    if (!db || !user) return;
    const reason = await rockPrompt("എന്തുകൊണ്ട് report? നമ്പർ എഴുതൂ / Why? Type a number:\n1 Spam / സ്പാം\n2 Abuse / ചീത്ത വാക്ക്\n3 Photo leak / ഫോട്ടോ leak (private photo)\n4 Other / മറ്റെന്തെങ്കിലും", extra.mediaUrl ? "3" : "2", { inputMode: "numeric", maxLength: 1 });
    if (reason === null) return;
    const reasons: Record<string, string> = { "1": "Spam / സ്പാം", "2": "Abuse / ചീത്ത വാക്ക്", "3": "Photo leak / ഫോട്ടോ leak", "4": "Other / മറ്റെന്തെങ്കിലും" };
    const note = ((await rockPrompt("കുറിപ്പ് (optional) / Note (optional)", "")) || "").slice(0, 300);
    try {
      await addDoc(collection(db, "reports"), { reporterId: user.uid, reportedUid, reportedName: reportedName.slice(0, 80), kind, reason: reasons[reason.trim()] || reasons["4"], note, snapshotText: (extra.snapshotText || "").slice(0, 500), ...(extra.mediaUrl ? { mediaUrl: extra.mediaUrl.slice(0, 2000) } : {}), ...(extra.roomId ? { roomId: extra.roomId } : {}), ...(extra.messageId ? { messageId: extra.messageId } : {}), ...(extra.storyId ? { storyId: extra.storyId } : {}), createdAt: serverTimestamp() });
      setNotice("Report അയച്ചു — Admin നോക്കും. / Reported. Thank you.");
    } catch (e) { fail(e, "Report failed"); }
  }
  async function adminDeleteEverywhere(r: typeof adminReports[number]) {
    if (!db || !(await rockConfirm("ഈ content എല്ലായിടത്തും delete ചെയ്യട്ടെ? / Delete this content everywhere in the app?", { danger: true }))) return;
    let n = 0; let failed = 0; const del = async (ref: Parameters<typeof deleteDoc>[0]) => { try { await deleteDoc(ref); n++; } catch { failed++; } };
    try {
      if (r.roomId && r.messageId) await del(doc(db, "rooms", r.roomId, "messages", r.messageId));
      if (r.storyId) await del(doc(db, "statuses", r.storyId));
      if (r.mediaUrl) {
        const hid = Array.from(r.mediaUrl).reduce((a, c) => ((a * 31 + c.charCodeAt(0)) >>> 0), 7).toString(16);
        await setDoc(doc(db, "blockedMedia", hid), { mediaUrl: r.mediaUrl, by: user?.uid || "", createdAt: serverTimestamp() }).catch(() => {});
        for (const room of adminRooms) {
          try { const ms = await getDocs(query(collection(db, "rooms", room.id, "messages"), limit(200))); for (const d of ms.docs) { if ((d.data() as Msg).attachment?.url === r.mediaUrl) await del(d.ref); } } catch {}
        }
        for (const st of adminStatuses) if (st.mediaUrl === r.mediaUrl) await del(doc(db, "statuses", st.id));
        for (const po of posts) if ((po as { imageUrl?: string }).imageUrl === r.mediaUrl) await del(doc(db, "posts", po.id));
      }
      if (!failed) await deleteDoc(doc(db, "reports", r.id)).catch(() => {});
      void logAdmin("delete-everywhere", `${r.kind || "report"} ${n} copies, ${failed} failed`);
      setNotice(failed ? `${n} delete ചെയ്തു, ${failed} പറ്റിയില്ല — report സൂക്ഷിച്ചു. / Deleted ${n}, ${failed} failed — report kept.` : `Delete ചെയ്തു — ${n} copy എല്ലായിടത്തും നീക്കി. / Deleted everywhere (${n}).`);
    } catch (e) { fail(e, "Delete everywhere failed"); }
  }
  async function adminBan(uid: string, ban: boolean) { void logAdmin(ban ? "ban" : "unban", uid);
    if (!db || !user || !isAdmin) return;
    try {
      if (ban) await setDoc(doc(db, "bannedUsers", uid), { bannedBy: user.uid, reason: "admin", createdAt: serverTimestamp() });
      else await deleteDoc(doc(db, "bannedUsers", uid));
      setNotice(ban ? "User banned. Rules now block them everywhere." : "User unbanned.");
    } catch (e) { fail(e, "Ban failed"); }
  }
  async function adminDelete(path: string[], label: string) { void logAdmin("delete", `${label}: ${path.join("/")}`);
    if (!db || !isAdmin) return;
    try { await deleteDoc(doc(db, path[0], ...path.slice(1))); setNotice(`${label} deleted.`); }
    catch (e) { fail(e, `Delete ${label} failed`); }
  }
  async function adminRemoveMember(roomId: string, uid: string) {
    if (!db || !isAdmin) return;
    try { await updateDoc(doc(db, "rooms", roomId), { members: arrayRemove(uid) }); setNotice("Member removed by admin."); }
    catch (e) { fail(e, "Remove member failed"); }
  }
  async function adminResetProfile(u: Profile) {
    if (!db || !isAdmin) return;
    try {
      if (u.username) await deleteDoc(doc(db, "usernames", u.username));
      await updateDoc(doc(db, "users", u.uid), { username: "", photoURL: "", coverURL: "", bio: "", updatedAt: serverTimestamp() });
      setNotice("Profile reset (username/photo/bio cleared). Account still exists — ban to block access.");
    } catch (e) { fail(e, "Profile reset failed"); }
  }
  async function reportUser(uid: string) {
    if (!db || !user) return;
    try { await addDoc(collection(db, "reports"), { reporterId: user.uid, reportedUid: uid, reason: "user-report", createdAt: serverTimestamp() }); setNotice("Reported. Thank you — the report is private."); }
    catch (e) { fail(e, "Report failed"); }
  }
  async function toggleBlock(uid: string, block: boolean) {
    if (!db || !user) return;
    try { await setDoc(doc(db, "users", user.uid, "private", "profile"), { blocked: block ? arrayUnion(uid) : arrayRemove(uid), updatedAt: serverTimestamp() }, { merge: true }); }
    catch (e) { fail(e, "Block failed"); }
  }
  async function setPref(roomId: string, patch: Pref) {
    if (!db || !user) return;
    const full: Pref = { ...patch, ...("bgImage" in patch ? { themeImageUrl: patch.bgImage } : {}), ...("bgColor" in patch ? { themeColor: patch.bgColor } : {}) };
    try { await setDoc(doc(db, "users", user.uid, "chatPrefs", roomId), full, { merge: true }); } catch (e) { fail(e, "Could not save chat option — new Firestore rules publish ചെയ്തിട്ടുണ്ടോ എന്ന് നോക്കൂ"); }
  }
  function exitBulkSelect() { setBulkSelect(false); setSelectedChats([]); setBulkDeleteConfirm(false); }
  function toggleChatSelected(roomId: string) { setSelectedChats(prev => prev.includes(roomId) ? prev.filter(id => id !== roomId) : [...prev, roomId]); }
  // Bulk archive/mute: same per-user chatPrefs as the single-chat options,
  // written for every selected chat in batches.
  async function bulkApplyPref(patch: Pref, doneNotice: string) {
    if (!db || !user || bulkBusy || selectedChats.length === 0) return;
    const firestore = db; const uid = user.uid;
    setBulkBusy(true);
    try {
      for (let i = 0; i < selectedChats.length; i += 400) {
        const batch = writeBatch(firestore);
        selectedChats.slice(i, i + 400).forEach(id => batch.set(doc(firestore, "users", uid, "chatPrefs", id), patch, { merge: true }));
        await batch.commit();
      }
      setNotice(doneNotice);
      exitBulkSelect();
    } catch (e) { fail(e, "Bulk chat option failed — new Firestore rules publish ചെയ്തിട്ടുണ്ടോ എന്ന് നോക്കൂ"); } finally { setBulkBusy(false); }
  }
  // Bulk delete: same "clear chat for me only" as the single-chat option —
  // every message in each selected chat is marked deletedFor me. Other
  // people keep their copy. Only runs after the confirmation dialog.
  async function bulkDeleteChats() {
    if (!db || !user || bulkBusy || selectedChats.length === 0) return;
    setBulkBusy(true);
    try {
      for (const roomId of selectedChats) {
        const snap = await getDocs(collection(db, "rooms", roomId, "messages"));
        const docs = snap.docs.filter(d => !(((d.data().deletedFor || []) as string[]).includes(user.uid)));
        for (let i = 0; i < docs.length; i += 400) {
          const batch = writeBatch(db);
          docs.slice(i, i + 400).forEach(d => batch.update(d.ref, { deletedFor: arrayUnion(user.uid) }));
          await batch.commit();
        }
      }
      const now = Date.now();
      setClearedRooms(prev => { const next = { ...prev }; selectedChats.forEach(id => { next[id] = now; }); try { localStorage.setItem("rockchat-cleared-rooms", JSON.stringify(next)); } catch {} return next; });
      setSeenRooms(prev => { const next = { ...prev }; selectedChats.forEach(id => { next[id] = now; }); try { localStorage.setItem("rockchat-seen-rooms", JSON.stringify(next)); } catch {} return next; });
      setNotice(`${selectedChats.length} chat delete ചെയ്തു — നിങ്ങൾക്ക് മാത്രം; മറ്റുള്ളവർക്ക് അവരുടെ copy ഉണ്ടാകും. / Deleted for you only.`);
      exitBulkSelect();
    } catch (e) { fail(e, "Bulk delete failed"); } finally { setBulkBusy(false); }
  }
  async function setChatThemeImage(file: File) {
    if (!db || !user) return;
    const ft = fileTypeOf(file);
    if (!ft.startsWith("image/") || ft === "image/svg+xml") { setError("Theme photo image ആയിരിക്കണം (SVG പറ്റില്ല) / Choose an image (not SVG)."); return; }
    try {
      const old = prefs[room.id]?.bgImage;
      const prepared = await compressImage(file, 1600);
      if (prepared.size > FREE_UPLOAD_MAX) { setError(`Photo വലുതാണ് (${formatMb(prepared.size)}, free limit 5 MB) / Photo too large.`); return; }
      const a = await uploadToStorage(prepared, "chat-theme.jpg", prepared.type || "image/jpeg", { kind: "room", roomId: room.id });
      await setPref(room.id, { bgImage: a.url, bgColor: "" });
      if (old && old !== a.url) await deleteFirestoreUpload(old);
      setNotice("ഈ chat-ന് മാത്രം theme photo set ആയി / Theme photo set for this chat only.");
    } catch (e) { fail(e, "Chat theme photo failed"); }
    finally { if (chatThemeFileRef.current) chatThemeFileRef.current.value = ""; }
  }
  async function resetChatTheme() {
    const old = prefs[room.id]?.bgImage;
    await setPref(room.id, { bgImage: "", bgColor: "" });
    if (old) await deleteFirestoreUpload(old);
    setNotice("Chat theme reset ആയി / Chat theme removed.");
  }
  // Clear chat (for me only): every message in the room is marked deletedFor
  // me, so it disappears from my phone/account. Other people keep their copy.
  async function clearChat() {
    if (!db || !user || !clearTarget || clearBusy) return;
    setClearBusy(true);
    try {
      const snap = await getDocs(collection(db, "rooms", clearTarget.id, "messages"));
      const docs = snap.docs.filter(d => !(((d.data().deletedFor || []) as string[]).includes(user.uid)));
      for (let i = 0; i < docs.length; i += 400) {
        const batch = writeBatch(db);
        docs.slice(i, i + 400).forEach(d => batch.update(d.ref, { deletedFor: arrayUnion(user.uid) }));
        await batch.commit();
      }
      const now = Date.now();
      setClearedRooms(prev => { const next = { ...prev, [clearTarget.id]: now }; try { localStorage.setItem("rockchat-cleared-rooms", JSON.stringify(next)); } catch {} return next; });
      setSeenRooms(prev => { const next = { ...prev, [clearTarget.id]: now }; try { localStorage.setItem("rockchat-seen-rooms", JSON.stringify(next)); } catch {} return next; });
      setNotice(`Chat cleared — ${clearTarget.title}. നിങ്ങൾക്ക് മാത്രം clear ആയി; മറ്റുള്ളവർക്ക് അവരുടെ copy ഉണ്ടാകും. / Cleared for you only.`);
      setClearTarget(null);
    } catch (e) { fail(e, "Clear chat failed"); } finally { setClearBusy(false); }
  }
  async function toggleMessageReaction(m: Msg, emoji: string) {
    if (!db || !user || m.deletedEveryone) return;
    try {
      const current = m.reactions?.[user.uid];
      await updateDoc(doc(db, "rooms", room.id, "messages", m.id), {
        [`reactions.${user.uid}`]: current === emoji ? deleteField() : emoji,
      });
    } catch (e) { fail(e, "Reaction failed"); }
  }
  async function msgAction(m: Msg, action: string) {
    if (!db || !user) return;
    const mref = doc(db, "rooms", room.id, "messages", m.id);
    try {
      if (action === "deleteMe") await updateDoc(mref, { deletedFor: arrayUnion(user.uid) });
      else if (action === "deleteEveryone" && m.senderId === user.uid) { await updateDoc(mref, { text: "", attachment: deleteField(), e2ee: deleteField(), replyTo: deleteField(), poll: deleteField(), deletedEveryone: true }); await deleteFirestoreUpload(m.attachment?.url); }
      else if (action === "pin") await updateDoc(mref, { pinned: !m.pinned });
      else if (action === "star") { const sref = doc(db, "users", user.uid, "starred", `${room.id}_${m.id}`); if (starred.has(`${room.id}_${m.id}`)) await deleteDoc(sref); else await setDoc(sref, { roomId: room.id, messageId: m.id, text: m.e2ee ? "Encrypted message" : (m.text || "").slice(0, 500), senderName: m.senderName || "", at: serverTimestamp() }); }
    } catch (e) { fail(e, "Action failed"); }
  }
  async function doForward(target: RoomInfo) {
    if (!forwardMsg) return;
    try {
      let attachment = forwardMsg.attachment;
      if (attachment && firestoreUploadId(attachment.url)) {
        const resolved = await resolveUpload(attachment.url);
        const blob = await (await fetch(resolved.url)).blob();
        attachment = await uploadToStorage(blob, attachment.name, attachment.type, { kind: "room", roomId: target.id });
      }
      await sendToRoom(target.id, { text: forwardMsg.text || "", forwarded: true, ...(attachment ? { attachment } : {}) }); setForwardMsg(null); setNotice(`Forwarded to ${roomTitle(target)}.`); }
    catch (e) { fail(e, "Forward failed"); }
  }
  const storyAudience = () => storyAudienceMode === "selected" ? { closeOnly: true, audience: [...storySelected] } : storyAudienceMode === "close" ? { closeOnly: true, audience: myProfile?.closeFriends || [] } : { closeOnly: false, audience: [] as string[] };
  const storyAudienceReady = () => { const a = storyAudience(); if (a.closeOnly && a.audience.length === 0) { setError(storyAudienceMode === "selected" ? "Select at least one person for this story, or choose Everyone. / ഒരാളെയെങ്കിലും തിരഞ്ഞെടുക്കൂ." : "No close friends yet — add close friends in Contacts, or choose Selected people. / അടുത്ത സുഹൃത്തുക്കൾ ഇല്ല."); return false; } return true; };
  async function loadStoryViewers(storyId: string) {
    if (!db) return; setStoryViewersFor(storyId); setStoryViewers(null); setStoryViewersError("");
    try { const snap = await getDocs(query(collection(db, "statuses", storyId, "views"), orderBy("seenAt", "desc"), limit(100))); setStoryViewers(snap.docs.map(d => ({ uid: d.id, ...(d.data() as Record<string, unknown>) } as { uid: string; name: string; seenAt?: Timestamp | null }))); }
    catch { setStoryViewers([]); setStoryViewersError("കണ്ടവരുടെ list load ചെയ്യാൻ പറ്റിയില്ല / Could not load viewers — വീണ്ടും ശ്രമിക്കൂ."); }
  }
  async function loadStoryAudience(st: StatusPost) {
    if (!db || !user || st.uid !== user.uid || !st.closeOnly) return;
    if ((st.audience || []).length) { setStoryAudienceNames({ storyId: st.id, uids: st.audience || [] }); return; }
    try { setStoryAudienceNames({ storyId: st.id, uids: await audienceViewersOf("status", st.id, user.uid) }); } catch { setStoryAudienceNames({ storyId: st.id, uids: [] }); }
  }
  async function deleteStory(st: StatusPost) {
    if (!db || !user || st.uid !== user.uid) return;
    if (!(await rockConfirm("Delete this story? / ഈ story delete ചെയ്യണോ?", { danger: true }))) return;
    try { await deleteDoc(doc(db, "statuses", st.id)); void deleteAudienceGrants("status", st.id, user.uid); setStoryMenuOpen(false); setStoryView(null); setNotice("Story deleted. / Story delete ചെയ്തു."); } catch (e) { fail(e, "Delete failed"); }
  }
  async function postStatus() {
    if (!db || !user || (!statusText.trim() && !storyMusic) || !storyAudienceReady() || !claimAction("status")) return;
    const aud = storyAudience();
    const viewers = audienceViewers(aud.closeOnly, aud.audience, user.uid);
    try { const data = { uid: user.uid, name: myName(), text: statusText.trim().slice(0, 300) || "Music story", closeOnly: aud.closeOnly, ...(aud.closeOnly ? { audienceCount: viewers.length } : { audience: [] as string[] }), ...(storyMusic ? { music: storyMusic } : {}), createdAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 24 * 3600 * 1000) }; if (viewers.length) await createWithAudienceGrants("status", "statuses", data, user.uid, viewers); else await addDoc(collection(db, "statuses"), data); setStatusText(""); setStoryMusic(null); setNotice(aud.closeOnly ? `Story posted for ${viewers.length} selected ${viewers.length === 1 ? "person" : "people"} only — 24 hours.` : "Status posted for 24 hours."); trackEvent("story_created", "text"); }
    catch (e) { fail(e, storyMusic ? "Music story save ആയില്ല / Music story could not be saved" : "Status failed"); } finally { releaseAction("status"); }
  }

  async function createChannel() {
    if (!db || !user || !channelTitle.trim()) { setError("Give the channel a name."); return; }
    if (!claimAction("channel")) return;
    try {
      const r = await addDoc(collection(db, "rooms"), { type: "channel", title: channelTitle.trim().slice(0, 80), members: [user.uid], createdBy: user.uid, createdAt: serverTimestamp(), lastMessage: "Channel created", lastAt: serverTimestamp() });
      trackEvent("channel_created"); setRoom({ id: r.id, title: channelTitle.trim(), type: "channel", members: [user.uid], createdBy: user.uid }); setChannelTitle(""); setPanel("chats"); setNotice("Channel created. Only you (admin) can post; others join to read.");
    } catch (e) { fail(e, "Channel creation failed"); } finally { releaseAction("channel"); }
  }
  async function joinRoom(r: RoomInfo) {
    if (!db || !user) return;
    try { await updateDoc(doc(db, "rooms", r.id), { members: arrayUnion(user.uid) }); setRoom({ ...r, members: r.members.includes(user.uid) ? r.members : [...r.members, user.uid], title: roomTitle(r) }); setPanel("chats"); }
    catch (e) { fail(e, "Join failed"); }
  }
  async function requestGroupJoin(roomId: string) {
    if (!db || !user || !roomId) return;
    try { await setDoc(doc(db, "rooms", roomId, "joinRequests", user.uid), { uid: user.uid, name: myName().slice(0, 80), createdAt: serverTimestamp() }); setRequestedGroups(prev => new Set(prev).add(roomId)); setNotice("Join request അയച്ചു. Admin approve ചെയ്താൽ group തുറക്കും. / Request sent — a group admin must approve."); }
    catch (e) { fail(e, "Join request failed — you may already be a member, or the invite is invalid."); }
  }
  async function decideGroupJoin(uid: string, approve: boolean) {
    if (!db || !user || room.type !== "group" || !isGroupAdmin) return;
    try { const batch = writeBatch(db); if (approve) batch.update(doc(db, "rooms", room.id), { members: arrayUnion(uid) }); batch.delete(doc(db, "rooms", room.id, "joinRequests", uid)); await batch.commit(); if (approve) setRoom(prev => ({ ...prev, members: prev.members.includes(uid) ? prev.members : [...prev.members, uid] })); setNotice(approve ? "Join request approve ചെയ്തു. / Approved." : "Join request reject ചെയ്തു. / Rejected."); }
    catch (e) { fail(e, "Join request decision failed"); }
  }
  async function openSaved() {
    if (!db || !user) return;
    const id = `saved_${user.uid}`;
    try { let exists = false; try { exists = (await getDoc(doc(db, "rooms", id))).exists(); } catch { exists = false; }
      if (!exists) { try { await setDoc(doc(db, "rooms", id), { type: "saved", title: "Saved Messages", members: [user.uid], createdBy: user.uid, createdAt: serverTimestamp() }); } catch (e) { if (!((e as { code?: string })?.code || "").includes("permission-denied")) throw e; } }
      setRoom({ id, title: "Saved Messages", type: "saved", members: [user.uid], createdBy: user.uid }); setPanel("chats"); }
    catch (e) { fail(e, "Saved Messages failed"); }
  }
  async function saveUsername() {
    if (!db || !user) return;
    const u = formUsername.trim().toLowerCase().replace(/^@/, "");
    if (u && !/^[a-z0-9_]{3,30}$/.test(u)) { setError("Username: 3-30 letters, numbers or underscore."); return; }
    if (u && profiles.some(p => p.username === u)) { setError(`@${u} is already taken.`); return; }
    if (u && ["admin", "rockchat", "rock_ai", "support", "official", "system"].includes(u)) { setError(`@${u} is reserved.`); return; }
    try {
      const oldU = myProfile?.username;
      if (u && u !== oldU) {
        const taken = await getDoc(doc(db, "usernames", u));
        if (taken.exists() && taken.data().uid !== user.uid) { setError(`@${u} is already taken — വേറെ പേര് നോക്കൂ / choose another.`); return; }
        if (!taken.exists()) await setDoc(doc(db, "usernames", u), { uid: user.uid, createdAt: serverTimestamp() });
      }
      await updateDoc(doc(db, "users", user.uid), { username: u || deleteField(), updatedAt: serverTimestamp() });
      if (oldU && oldU !== u) await deleteDoc(doc(db, "usernames", oldU)).catch(() => {});
      setNotice(u ? `Username set: @${u}` : "Username removed.");
    }
    catch (e) { const code = (e as { code?: string })?.code || ""; if (code.includes("permission-denied")) setError(`@${u} is already taken — വേറെ പേര് നോക്കൂ / choose another.`); else fail(e, "Username failed"); }
  }
  async function sendPoll() {
    const options = pollOpts.split("\n").map(x => x.trim()).filter(Boolean).slice(0, 10);
    if (!pollQ.trim() || options.length < 2) { setError("Poll needs a question and at least 2 options (one per line)."); return; }
    if (!claimAction("poll")) return;
    try { await sendToRoom(room.id, { text: pollQ.trim().slice(0, 300), poll: { question: pollQ.trim().slice(0, 300), options, votes: {} } }); setPollQ(""); setShowPoll(false); }
    catch (e) { fail(e, "Poll failed"); } finally { releaseAction("poll"); }
  }
  async function vote(m: Msg, idx: number) {
    if (!db || !user) return;
    try { await updateDoc(doc(db, "rooms", room.id, "messages", m.id), { [`poll.votes.${user.uid}`]: idx }); } catch (e) { fail(e, "Vote failed"); }
  }
  async function toggleFollow(uid: string) {
    if (!db || !user || uid === user.uid) return;
    const state = followStateOf(uid);
    try {
      if (state === "requested") {
        await deleteDoc(doc(db, "followRequests", `${uid}_${user.uid}`));
        setNotice("Follow request cancel ചെയ്തു / Follow request cancelled.");
        return;
      }
      if (state === "following") {
        await setDoc(doc(db, "users", user.uid, "private", "profile"), { following: arrayRemove(uid), updatedAt: serverTimestamp() }, { merge: true });
        await updateDoc(doc(db, "users", uid), { followers: arrayRemove(user.uid), updatedAt: serverTimestamp() }).catch(() => {});
        await deleteDoc(doc(db, "follows", `${user.uid}_${uid}`)).catch(() => {});
        // Unfollow marks the follow notification read so it stops counting as new.
        await setDoc(doc(db, "notifications", uid, "items", `follow_${user.uid}`), { type: "follow", actorId: user.uid, actorName: myName().slice(0, 80), actorUsername: (myProfile?.username || "").slice(0, 30), read: true, createdAt: serverTimestamp() }, { merge: true }).catch(() => {});
        return;
      }
      if (profileOf(uid)?.accountPrivacy === "private") {
        await setDoc(doc(db, "followRequests", `${uid}_${user.uid}`), { targetUid: uid, requesterUid: user.uid, status: "pending", createdAt: serverTimestamp() });
        trackEvent("follow_request_sent"); setNotice("Follow request അയച്ചു / Follow request sent. അവർ accept ചെയ്താൽ അവരുടെ profile മുഴുവൻ കാണാം.");
        return;
      }
      await setDoc(doc(db, "users", user.uid, "private", "profile"), { following: arrayUnion(uid), updatedAt: serverTimestamp() }, { merge: true });
      await updateDoc(doc(db, "users", uid), { followers: arrayUnion(user.uid), updatedAt: serverTimestamp() }).catch(() => {});
      await setDoc(doc(db, "follows", `${user.uid}_${uid}`), { followerId: user.uid, followingId: uid, createdAt: serverTimestamp() }).catch(() => {});
      // Real in-app follow notification: one doc per follower
      // (notifications/{uid}/items/follow_{myUid}, rules-guarded).
      await setDoc(doc(db, "notifications", uid, "items", `follow_${user.uid}`), { type: "follow", actorId: user.uid, actorName: myName().slice(0, 80), actorUsername: (myProfile?.username || "").slice(0, 30), read: false, createdAt: serverTimestamp() }, { merge: true }).catch(() => {});
      trackEvent("follow"); setNotice("Follow ചെയ്തു — അവർക്ക് അറിയിപ്പ് പോയി / Following. They got an in-app notification.");
    } catch (e) { fail(e, "Follow failed"); }
  }
  async function respondFollowRequest(req: FollowRequest, accept: boolean) {
    if (!db || !user) return;
    try {
      if (accept) {
        await updateDoc(doc(db, "users", user.uid), { followers: arrayUnion(req.requesterUid), updatedAt: serverTimestamp() });
        await setDoc(doc(db, "follows", `${req.requesterUid}_${user.uid}`), { followerId: req.requesterUid, followingId: user.uid, createdAt: serverTimestamp() }, { merge: true }).catch(() => {});
      }
      await deleteDoc(doc(db, "followRequests", req.id));
      setNotice(accept ? "Follow request accept ചെയ്തു / Accepted — അവർക്ക് ഇനി നിങ്ങളുടെ profile കാണാം." : "Follow request reject ചെയ്തു / Follow request rejected.");
    } catch (e) { fail(e, "Follow request failed"); }
  }
  async function savePrivacy(patch: { accountPrivacy?: "public" | "private"; profilePicVisibility?: "everyone" | "friends" }) {
    if (!db || !user) return;
    try { await updateDoc(doc(db, "users", user.uid), { ...patch, updatedAt: serverTimestamp() }); setNotice("Privacy setting save ചെയ്തു / Privacy saved."); }
    catch (e) { fail(e, "Privacy setting failed"); }
  }
  async function toggleMuteUser(uid: string) {
    if (!db || !user || uid === user.uid) return;
    const is = mutedUsers.has(uid);
    try { await setDoc(doc(db, "users", user.uid, "private", "profile"), { mutedUsers: is ? arrayRemove(uid) : arrayUnion(uid), muted: is ? arrayRemove(uid) : arrayUnion(uid), updatedAt: serverTimestamp() }, { merge: true }); setNotice(is ? "Mute നീക്കി / Unmuted — their posts and stories show again." : "Mute ചെയ്തു / Muted — their posts and stories are hidden for you. They are not told."); } catch (e) { fail(e, "Mute failed"); }
  }
  async function toggleSavedPost(post: Post) {
    if (!db || !user) return;
    const matching = (myProfile?.savedPosts || []).filter(x => (typeof x === "string" ? x : x.id) === post.id);
    try {
      if (matching.length) await setDoc(doc(db, "users", user.uid, "private", "profile"), { savedPosts: arrayRemove(...matching), updatedAt: serverTimestamp() }, { merge: true });
      else {
        if (savedPostsOf(myProfile).length >= 200) { setError("Saved posts limit 200 ആണ് — പഴയത് നീക്കൂ / Saved-post limit is 200; remove an old one first."); return; }
        const snap: SavedPost = { id: post.id, uid: post.uid, name: (post.name || "User").slice(0, 80), username: (post.username || "").slice(0, 30), text: (post.text || "").slice(0, 1000), ...(post.imageUrl ? { imageUrl: post.imageUrl } : {}), savedAtMs: Date.now() };
        await setDoc(doc(db, "users", user.uid, "private", "profile"), { savedPosts: arrayUnion(snap), updatedAt: serverTimestamp() }, { merge: true });
      }
      setNotice(matching.length ? "Saved post നീക്കി / Removed from saved posts." : "Post save ചെയ്തു / Saved — Settings → Saved posts-ൽ കാണാം.");
    } catch (e) { fail(e, "Save post failed"); }
  }
  async function adminSetVerified(uid: string, verified: boolean) {
    if (!db || !user) return;
    if (!isAdmin) { setError("Admin-ന് മാത്രമേ Verified badge കൊടുക്കാൻ പറ്റൂ / Only Admin can grant the verified badge."); return; }
    void logAdmin(verified ? "verify" : "unverify", uid);
    const prevProfiles = profiles; const prevMine = myProfile;
    // Show the tick immediately, then confirm from Firestore read-back.
    setProfiles(list => list.map(x => x.uid === uid ? { ...x, verified } : x));
    if (uid === user.uid) setMyProfile(prev => prev ? { ...prev, verified } : prev);
    try {
      await updateDoc(doc(db, "users", uid), { verified, updatedAt: serverTimestamp() });
      const back = await getDoc(doc(db, "users", uid));
      if ((back.data()?.verified === true) !== verified) throw new Error("Verified badge save ആയില്ല — വീണ്ടും ശ്രമിക്കൂ / Badge did not save, please retry.");
      setNotice(verified ? "Verified tick കൊടുത്തു ✓ / Verified badge granted." : "Verified tick നീക്കി / Verified badge removed.");
    } catch (e) {
      setProfiles(prevProfiles); setMyProfile(prevMine);
      fail(e, "Verified tick മാറ്റാൻ പറ്റിയില്ല — Admin ആണോ, Firestore rules publish ആയോ എന്ന് നോക്കൂ / Could not change the verified tick.");
    }
  }
  async function setDeactivated(deactivated: boolean) {
    if (!db || !user) return;
    if (deactivated && !(await rockConfirm("Account deactivate ചെയ്യണോ? നിങ്ങളുടെ profile, posts, stories മറ്റുള്ളവർക്ക് കാണില്ല. എപ്പോൾ വേണമെങ്കിലും login ചെയ്ത് reactivate ചെയ്യാം. / Deactivate? Your profile, posts and stories hide from others. You can reactivate any time.", { danger: true }))) return;
    try { await updateDoc(doc(db, "users", user.uid), { deactivated, online: false, updatedAt: serverTimestamp() }); setNotice(deactivated ? "Account deactivated." : "Account വീണ്ടും active ആയി / Account reactivated. Welcome back!"); }
    catch (e) { fail(e, "Deactivate failed — new Firestore rules publish ചെയ്തിട്ടുണ്ടോ എന്ന് നോക്കൂ"); }
  }
  // Own-data export (JSON download). Own public+private profile, posts,
  // stories, highlights, saved posts, lists, rooms, own sent messages
  // (E2EE DM text stays encrypted in the file), own ROCK AI history,
  // starred, devices, notifications. Email is never included.
  async function exportMyData() {
    if (!db || !user || exportBusy) return; setExportBusy(true);
    try {
      const ts = (v: unknown) => { const t = v as Timestamp | null | undefined; return t && typeof t.toMillis === "function" ? new Date(t.toMillis()).toISOString() : null; };
      const fdb = db; const grab = async (path: string[]) => { try { const snap = await getDocs(collection(fdb, path[0], ...path.slice(1))); return snap.docs.map(d => ({ id: d.id, ...d.data() })); } catch { return []; } };
      const mySent: Record<string, unknown>[] = [];
      for (const r of myRooms.slice(0, 50)) {
        try { const snap = await getDocs(query(collection(fdb, "rooms", r.id, "messages"), where("senderId", "==", user.uid), limit(200))); snap.docs.forEach(d => { const m = d.data() as Msg; mySent.push({ roomId: r.id, roomTitle: r.title, id: d.id, text: m.e2ee ? "(end-to-end encrypted — not decrypted in export)" : (m.text || ""), attachmentName: m.attachment?.name || null, createdAt: ts(m.createdAt) }); }); } catch {}
      }
      const data = {
        app: "ROCK CHAT", exportedAt: new Date().toISOString(),
        note: "Your own data only. Email/Gmail is not included. 1-1 DM text is end-to-end encrypted and is not decrypted in this file. Limits: 50 rooms, 200 own messages per room.",
        profile: { uid: user.uid, displayName: myProfile?.displayName || "", username: myProfile?.username || "", bio: myProfile?.bio || "", photoURL: myProfile?.photoURL || "", coverURL: myProfile?.coverURL || "", verified: !!myProfile?.verified, deactivated: !!myProfile?.deactivated },
        privateLists: { following: myProfile?.following || [], closeFriends: myProfile?.closeFriends || [], blocked: myProfile?.blocked || [], mutedUsers: [...mutedUsers], savedPosts: myProfile?.savedPosts || [] },
        profileViewsCount: profileViewsCount,
        myPosts: posts.filter(x => x.uid === user.uid).map(x => ({ id: x.id, text: x.text, imageUrl: x.imageUrl || null, likes: (x.likes || []).length, createdAt: ts(x.createdAt) })),
        myStories: statuses.filter(x => x.uid === user.uid).map(x => ({ id: x.id, text: x.text, mediaUrl: x.mediaUrl || null, closeOnly: !!x.closeOnly, audienceCount: audienceCountOf(x), createdAt: ts(x.createdAt) })),
        myHighlights: highlights.filter(x => x.uid === user.uid).map(x => ({ id: x.id, title: x.title, text: x.text, mediaUrl: x.mediaUrl || null, closeOnly: !!x.closeOnly, createdAt: ts(x.createdAt) })),
        rooms: myRooms.map(r => ({ id: r.id, title: r.title, type: r.type, members: r.members.length })),
        mySentMessages: mySent,
        starred: await grab(["users", user.uid, "starred"]),
        devices: devices.map(d => ({ label: d.label || "", platform: d.platform || "", lastActiveAt: ts(d.lastActiveAt) })),
        notifications: notifications.map(n => ({ type: n.type || "", actorName: n.actorName || "", actorUsername: n.actorUsername || "", read: !!n.read, createdAt: ts(n.createdAt) })),
        rockAiHistory: (await grab(["aiRooms", user.uid, "messages"])).map(m => { const x = m as { text?: string; senderId?: string; createdAt?: Timestamp | null }; return { senderId: x.senderId || "", text: x.text || "", createdAt: ts(x.createdAt) }; }),
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob); const a = document.createElement("a");
      a.href = url; a.download = "rockchat-my-data.json"; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("നിങ്ങളുടെ data download ആയി / Your data file downloaded (rockchat-my-data.json).");
    } catch (e) { fail(e, "Data download failed"); } finally { setExportBusy(false); }
  }
  async function toggleCloseFriend(uid: string) {
    if (!db || !user) return;
    const is = (myProfile?.closeFriends || []).includes(uid);
    try { await setDoc(doc(db, "users", user.uid, "private", "profile"), { closeFriends: is ? arrayRemove(uid) : arrayUnion(uid), updatedAt: serverTimestamp() }, { merge: true }); } catch (e) { fail(e, "Close friends failed"); }
  }
  async function createPost(imageFile?: File) {
    if (!db || !user) return;
    if (!postText.trim() && !imageFile) { setError("Write something or add a photo."); return; }
    if (!claimAction("post")) return;
    if (imageFile) setUploadStage("Checking your photo — file type and size only");
    try {
      let imageUrl = "";
      if (imageFile) { const ft = fileTypeOf(imageFile); if (!ft.startsWith("image/") || ft === "image/svg+xml") { setError("Feed photo must be an image (not SVG)."); return; } const prepared: Blob = await preparePhoto(imageFile); if (prepared.size > FREE_UPLOAD_MAX) { setError(`Photo is too large even after compression (${formatMb(prepared.size)}, free limit 5 MB). Try a smaller photo.`); return; } const a = await uploadToStorage(prepared, imageFile.name, prepared.type || ft, { kind: "feed" }); imageUrl = a.url; }
      await addDoc(collection(db, "posts"), { uid: user.uid, name: myName(), username: myProfile?.username || "", text: postText.trim().slice(0, 1000), ...(imageUrl ? { imageUrl } : {}), likes: [], createdAt: serverTimestamp() });
      trackEvent("post_created", imageUrl ? "photo" : "text"); setPostText(""); setNotice("Posted to feed.");
    } catch (e) { setError(imageFile ? friendlyStorageError(e) + " Text post work ചെയ്യും." : "Post failed — try again."); }
    finally { releaseAction("post"); setUploadStage(""); if (postPhotoRef.current) postPhotoRef.current.value = ""; }
  }
  async function savePostEdit(post: Post) {
    if (!db || !user || post.uid !== user.uid) return;
    const nextText = editPostText.trim().slice(0, 1000);
    if (!nextText && !post.imageUrl) { setError("Post text empty ആക്കാൻ പറ്റില്ല / Post text cannot be empty."); return; }
    try { await updateDoc(doc(db, "posts", post.id), { text: nextText, editedAt: serverTimestamp() }); setEditingPostId(""); setPostMenuId(""); setNotice("Post edited. / പോസ്റ്റ് മാറ്റി."); }
    catch (e) { fail(e, "Edit post failed — new Firestore rules publish ചെയ്തിട്ടുണ്ടോ എന്ന് നോക്കൂ"); }
  }
  async function deleteMyPost(post: Post) {
    if (!db || !user || post.uid !== user.uid) return;
    if (!(await rockConfirm("Delete my post? / എന്റെ പോസ്റ്റ് delete ചെയ്യണോ?", { danger: true }))) return;
    try { await deleteDoc(doc(db, "posts", post.id)); await deleteFirestoreUpload(post.imageUrl); setPostMenuId(""); setNotice("Post deleted. / പോസ്റ്റ് delete ചെയ്തു."); }
    catch (e) { fail(e, "Delete failed"); }
  }
  async function likePost(post: Post) {
    if (!db || !user || !claimAction(`like:${post.id}`)) return;
    const liked = (post.likes || []).includes(user.uid);
    try { await updateDoc(doc(db, "posts", post.id), { likes: liked ? arrayRemove(user.uid) : arrayUnion(user.uid) }); }
    catch (e) { const code = (e as { code?: string })?.code || ""; if (code.includes("permission-denied")) setError("Like save ആയില്ല — Firestore rules publish ചെയ്തിട്ടുണ്ടോ എന്ന് നോക്കൂ / Like was denied; check published Firestore rules."); else fail(e, "Like failed"); }
    finally { releaseAction(`like:${post.id}`); }
  }
  const commentUnsubsRef = useRef<Record<string, () => void>>({});
  useEffect(() => () => { Object.values(commentUnsubsRef.current).forEach(u => u()); commentUnsubsRef.current = {}; }, [user?.uid]);
  function loadComments(postId: string) {
    if (!db || commentUnsubsRef.current[postId]) return;
    commentUnsubsRef.current[postId] = onSnapshot(query(collection(db, "posts", postId, "comments"), orderBy("createdAt", "asc"), limit(100)),
      s => setComments(prev => ({ ...prev, [postId]: s.docs.map(d => ({ id: d.id, ...d.data() } as Comment)) })), () => {});
  }
  async function addComment(postId: string, preset?: string) {
    const text = (preset ?? commentText[postId] ?? "").trim().slice(0, 500);
    if (!db || !user || !text || (preset !== undefined && !FEED_QUICK_EMOJIS.includes(preset))) return;
    // Private respect: never comment on a post this user cannot see in Feed
    // (private author not followed, blocked/muted, or deactivated author).
    const post = posts.find(x => x.id === postId);
    if (!post || blocked.has(post.uid) || mutedUsers.has(post.uid)
      || profiles.find(pr => pr.uid === post.uid)?.deactivated
      || !canSeeFullProfile(post.uid)) return;
    if (!claimAction(`comment:${postId}`)) return;
    try { await addDoc(collection(db, "posts", postId, "comments"), { uid: user.uid, name: myName(), text, createdAt: serverTimestamp() }); if (preset === undefined) setCommentText(prev => ({ ...prev, [postId]: "" })); loadComments(postId); trackEvent("comment_created"); }
    catch (e) { fail(e, "Comment failed"); } finally { releaseAction(`comment:${postId}`); }
  }
  async function storyPhoto(file: File, opts?: { caption?: string; label?: string }): Promise<boolean> {
    if (!db || !user || !storyAudienceReady()) return false;
    const prefix = opts?.label ? `${opts.label} — ` : "";
    setUploadStage(`${prefix}Checking your file — file type and size only`);
    const storyType = fileTypeOf(file);
    if (!/^(image\/|video\/)/.test(storyType) || storyType === "image/svg+xml") { setError("Story must be an image or video."); setUploadStage(""); return false; }
    if (storyType.startsWith("video/") && file.size > FREE_UPLOAD_MAX) { setError("Story video is over 5 MB — free upload limit is 5 MB each. Try a shorter video."); setUploadStage(""); return false; }
    try { const prepared: Blob = storyType.startsWith("image/") ? await preparePhoto(file) : file;
      if (prepared.size > FREE_UPLOAD_MAX) { setError(`Story photo is too large even after compression (${formatMb(prepared.size)}, free limit 5 MB each). Try a smaller photo.`); return false; }
      if (!storyAudienceReady()) return false;
      const aud = storyAudience();
      const a = await uploadToStorage(prepared, file.name, prepared.type || storyType, { kind: "story", closeOnly: aud.closeOnly, audience: aud.audience });
      const viewers = audienceViewers(aud.closeOnly, aud.audience, user.uid);
      const data = { uid: user.uid, name: myName(), text: (opts?.caption ?? statusText).trim().slice(0, 300) || "Story", mediaUrl: a.url, closeOnly: aud.closeOnly, ...(aud.closeOnly ? { audienceCount: viewers.length } : { audience: [] as string[] }), ...(storyMusic ? { music: storyMusic } : {}), createdAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 24 * 3600 * 1000) };
      if (viewers.length) await createWithAudienceGrants("status", "statuses", data, user.uid, viewers); else await addDoc(collection(db, "statuses"), data);
      trackEvent("story_created", storyType.startsWith("video/") ? "video" : "photo"); if (!opts?.label) { setStatusText(""); setStoryMusic(null); setNotice("Story posted for 24 hours — free upload, no Blaze needed."); }
      return true; }
    catch (e) { setError(friendlyStorageError(e) + " Text status work ചെയ്യും."); return false; }
    finally { setUploadStage(""); if (storyPhotoRef.current) storyPhotoRef.current.value = ""; if (storyCameraRef.current) storyCameraRef.current.value = ""; if (storyMultiRef.current) storyMultiRef.current.value = ""; }
  }
  async function storyPhotos(files: File[]) {
    const picked = files.slice(0, 10);
    if (!picked.length) return;
    if (files.length > 10) setNotice("ആദ്യത്തെ 10 എണ്ണം മാത്രം / Only the first 10 were taken.");
    if (!claimAction("story-multi")) return;
    let done = 0;
    try {
      for (let i = 0; i < picked.length; i++) {
        const ok = await storyPhoto(picked[i], { caption: i === 0 ? statusText : "Story", label: `Story ${i + 1} of ${picked.length}` });
        if (ok) done++;
      }
      if (done > 0) { setStatusText(""); setStoryMusic(null); setNotice(`${done} ${done === 1 ? "story" : "stories"} posted for 24 hours — free upload, 5 MB each.`); }
    } finally { releaseAction("story-multi"); setUploadStage(""); }
  }
  async function saveHighlight(s: StatusPost) {
    if (!db || !user || !claimAction(`highlight:${s.id}`)) return;
    try {
      const existing = highlights.find(h => h.uid === user.uid && (h.sourceStoryId ? h.sourceStoryId === s.id : !!s.mediaUrl && (h.mediaUrl || "") === s.mediaUrl && (h.text || "") === (s.text || "").slice(0, 300)));
      if (existing) { setHighlightView(existing); setNotice("ഈ story ഇതിനകം Highlights-ൽ ഉണ്ട് / Already in your Highlights."); return; }
      const title = ((s.text || "").replace(/^\s*(?:\u{1F4F7}|\u{1F3B5}|\u{1F3A5}|\u{1F3AC})\s*/u, "").trim().slice(0, 40) || "Highlights");
      // Same audience as the story, as per-viewer grants — never the
      // list on the highlight doc. Legacy stories still carrying the
      // list fall back to it here (migration removes it from the story).
      let viewers: string[] = [];
      if (s.closeOnly) {
        viewers = await audienceViewersOf("status", s.id, user.uid).catch(() => [] as string[]);
        if (!viewers.length) viewers = audienceViewers(true, s.audience || [], user.uid);
      }
      const hlData = { uid: user.uid, title, text: (s.text || "").slice(0, 300), ...(s.mediaUrl ? { mediaUrl: s.mediaUrl } : {}), closeOnly: !!s.closeOnly, ...(s.closeOnly ? { audienceCount: viewers.length } : { audience: [] as string[] }), createdAt: serverTimestamp() };
      // sourceStoryId needs the updated rules; retry without it if the
      // published rules are older so Highlights never break on deploy order.
      const createHighlight = (data: DocumentData) => viewers.length ? createWithAudienceGrants("highlight", "highlights", data, user.uid, viewers) : addDoc(collection(db!, "highlights"), data);
      const ref = await createHighlight({ ...hlData, sourceStoryId: s.id }).catch(async (e) => {
        if (!String((e as { code?: string })?.code || "").includes("permission-denied") || viewers.length) throw e;
        return createHighlight(hlData);
      });
      setHighlightView({ id: ref.id, uid: user.uid, title, text: (s.text || "").slice(0, 300), mediaUrl: s.mediaUrl, sourceStoryId: s.id, closeOnly: !!s.closeOnly, audienceCount: viewers.length });
      setNotice("Highlight save ആയി / Saved to Highlights — profile-ലും Story page-ലും കാണാം.");
    } catch (e) { const code = (e as { code?: string })?.code || ""; if (code.includes("permission-denied")) setError("Highlight save ആയില്ല — പുതിയ Firestore rules publish ചെയ്തിട്ടുണ്ടോ എന്ന് നോക്കൂ / Highlight was denied; publish the new Firestore rules."); else fail(e, "Highlight failed"); }
    finally { releaseAction(`highlight:${s.id}`); }
  }
  async function sharePostTo(post: Post, target: RoomInfo) {
    if (!db || !user) return;
    try {
      let attachment: Attachment | undefined;
      if (post.imageUrl) {
        if (firestoreUploadId(post.imageUrl)) { const resolved = await resolveUpload(post.imageUrl); const blob = await (await fetch(resolved.url)).blob(); attachment = await uploadToStorage(blob, "post-photo.jpg", blob.type || "image/jpeg", { kind: "room", roomId: target.id }); }
        else attachment = { name: "post-photo.jpg", url: post.imageUrl, type: "image/jpeg", size: 0, path: "" };
      }
      await sendToRoom(target.id, { text: `Shared post by ${post.name}${post.username ? ` @${post.username}` : ""}: ${post.text || "(photo post)"}`.slice(0, 2000), forwarded: true, ...(attachment ? { attachment } : {}) });
      setSharePost(null); setNotice(`Post ${roomTitle(target)}-ലേക്ക് share ചെയ്തു / Post shared to ${roomTitle(target)}.`);
    } catch (e) { fail(e, "Share post failed"); }
  }
  // ---- WebRTC calls ----
  const relayStatsStopRef = useRef<(() => Promise<void>) | null>(null);
  const adaptiveStopRef = useRef<(() => void) | null>(null);
  const wakeReleaseRef = useRef<(() => void) | null>(null);
  const iceRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iceRestartAttemptsRef = useRef(0);
  const cleanupCall = useCallback(() => {
    void relayStatsStopRef.current?.(); relayStatsStopRef.current = null;
    adaptiveStopRef.current?.(); adaptiveStopRef.current = null;
    wakeReleaseRef.current?.(); wakeReleaseRef.current = null;
    if (iceRestartTimerRef.current) clearTimeout(iceRestartTimerRef.current); iceRestartTimerRef.current = null; iceRestartAttemptsRef.current = 0;
    callUnsubsRef.current.forEach(u => u()); callUnsubsRef.current = [];
    stopCallLoop(); lastConnStateRef.current = null; iceQueueRef.current = []; remoteSetRef.current = false; setMuted(false); setCamOff(false); setCallSecs(0);
    pcRef.current?.close(); pcRef.current = null;
    localStreamRef.current?.getTracks().forEach(t => t.stop()); localStreamRef.current = null; remoteStreamRef.current = null; setCallSwap(false); callMetaRef.current = null; myVideoRef.current = false; peerVideoRef.current = false;
  }, []);
  // 1080p30 capture ideal (encoder scales down adaptively), full mic
  // processing; constraint ladder falls back rung by rung on weak
  // cameras instead of failing the call. See lib/call-quality.ts.
  const videoConstraints = (facing: "user" | "environment"): MediaTrackConstraints => videoConstraintLadder(facing, "one")[0];
  const audioConstraints: MediaTrackConstraints = cqAudioConstraints();
  async function grabCamera(facing: "user" | "environment"): Promise<MediaStream> {
    return getMediaWithFallback(false, facing, "one");
  }
  const mediaError = (e: unknown, what: string) => {
    const name = e instanceof Error ? e.name : "";
    return new Error(/NotAllowed|Permission/i.test(name)
      ? `${what} permission വേണം — browser settings-ൽ Allow ചെയ്യൂ. / ${what} permission is needed, allow it in your browser settings.`
      : /NotFound|DevicesNotFound/i.test(name)
        ? `${what} കിട്ടിയില്ല — ഈ phone-ൽ ${what.toLowerCase()} ഇല്ലേ എന്ന് നോക്കൂ. / No ${what.toLowerCase()} found on this device.`
        : `${what} തുടങ്ങാൻ പറ്റിയില്ല — വീണ്ടും try ചെയ്യൂ. / Could not start the ${what.toLowerCase()}, please try again.`);
  };
  function syncCallVideo() {
    const video = myVideoRef.current || peerVideoRef.current;
    setCamOff(!myVideoRef.current);
    setCallState(c => c ? { ...c, video } : c);
  }
  function sendCallSignal(type: string, extra: Record<string, unknown> = {}) {
    const meta = callMetaRef.current;
    if (!db || !meta) return;
    // Signal docs ride the existing candidate collections, so mid-call
    // video switch works with the already-published Firestore rules.
    addDoc(collection(db, "calls", meta.id, meta.mine === "caller" ? "callerCandidates" : "calleeCandidates"), { signal: { type, ...extra, at: Date.now() } }).catch(() => {});
  }
  async function makePc(callId: string, mine: "caller" | "callee", video: boolean) {
    callMetaRef.current = { id: callId, mine };
    // Fetch ICE/TURN in parallel with camera/mic startup instead of after
    // it — call setup latency is part of perceived quality.
    const icePromise = user ? fetchIceServers(user) : Promise.resolve(null);
    let stream: MediaStream;
    try {
      stream = video
        ? await getMediaWithFallback(true, facingRef.current, "one")
        : await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    } catch (e) {
      if (!video) throw mediaError(e, "Mic");
      // Camera blocked/busy must not kill the call: retry voice-only and
      // let the user turn video on later with the camera button.
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints }); }
      catch (e2) { throw mediaError(e2, "Mic"); }
      setNotice("Camera കിട്ടിയില്ല — voice call ആയി തുടങ്ങി. Camera button തൊട്ട് പിന്നീട് video on ചെയ്യാം. / Camera unavailable, started as voice; tap the camera button to add video.");
    }
    stream.getVideoTracks().forEach(t => { t.contentHint = "motion"; });
    myVideoRef.current = stream.getVideoTracks().length > 0;
    peerVideoRef.current = video;
    setCamOff(!myVideoRef.current);
    localStreamRef.current = stream;
    if (localVideoRef.current) localVideoRef.current.srcObject = stream;
    const ice = await icePromise; if (ice?.message) setNotice(ice.message);
    const pc = new RTCPeerConnection({ iceTransportPolicy: "all", bundlePolicy: "max-bundle", rtcpMuxPolicy: "require", iceCandidatePoolSize: 4, iceServers: ice?.iceServers });
    // ICE restart only works with a fresh offer (iceRestart: true) sent
    // over signalling — pc.restartIce() alone never renegotiates, which
    // is why dropped calls used to stay dropped. Caller offers; callee
    // asks the caller to offer (avoids glare). Backoff, max 5 tries.
    const scheduleIceRestart = (immediate: boolean) => {
      if (iceRestartTimerRef.current || iceRestartAttemptsRef.current >= 5) return;
      const delay = immediate ? 0 : Math.min(8000, 2000 * 2 ** iceRestartAttemptsRef.current);
      iceRestartTimerRef.current = setTimeout(() => {
        iceRestartTimerRef.current = null;
        if (pcRef.current !== pc || pc.connectionState === "connected" || pc.connectionState === "closed") return;
        iceRestartAttemptsRef.current += 1;
        if (mine === "caller") {
          void (async () => {
            try {
              if (pc.signalingState !== "stable") return;
              const offer = tunedDescription(await pc.createOffer({ iceRestart: true }), "one");
              await pc.setLocalDescription(offer);
              sendCallSignal("reneg-offer", { sdp: offer.sdp });
            } catch { scheduleIceRestart(false); }
          })();
        } else {
          sendCallSignal("ice-restart-request");
          scheduleIceRestart(false);
        }
      }, delay);
    };
    const onConnState = () => {
      const st = pc.connectionState;
      const prev = lastConnStateRef.current;
      if (st === "connected") {
        iceRestartAttemptsRef.current = 0;
        if (iceRestartTimerRef.current) { clearTimeout(iceRestartTimerRef.current); iceRestartTimerRef.current = null; }
        playNetworkPing(prev === "disconnected" || prev === "failed" ? "recovered" : "connected");
      } else if (st === "disconnected" || st === "failed") {
        scheduleIceRestart(st === "failed");
        playNetworkPing("warning");
      }
      lastConnStateRef.current = st;
      setCallState(c => c ? { ...c, status: st === "connected" ? "Connected" : st === "disconnected" ? "Reconnecting…" : st === "failed" ? "Reconnecting…" : c.status } : c);
    };
    pc.onconnectionstatechange = onConnState;
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === "failed") scheduleIceRestart(true);
      else if (pc.iceConnectionState === "disconnected") scheduleIceRestart(false);
    };
    pcRef.current = pc;
    stream.getTracks().forEach(t => pc.addTrack(t, stream));
    // Voice call: pre-negotiate a video m-line so switching to video
    // mid-call is a replaceTrack, no renegotiation needed (caller side).
    if (mine === "caller" && !stream.getVideoTracks().length) { try { pc.addTransceiver("video", { direction: "sendrecv" }); } catch {} }
    preferVideoCodecs(pc); applyBitrateCaps(pc, "one");
    adaptiveStopRef.current?.(); adaptiveStopRef.current = startAdaptiveQuality(pc, "one");
    wakeReleaseRef.current?.(); wakeReleaseRef.current = holdWakeLock();
    if (user && ice) relayStatsStopRef.current = startRelayStats(pc, user, ice.iceServers);
    pc.ontrack = e => {
      tuneReceiver(e.receiver);
      const remote = e.streams[0] || remoteStreamRef.current || new MediaStream();
      if (!remote.getTracks().some(t => t.id === e.track.id)) remote.addTrack(e.track);
      remoteStreamRef.current = remote;
      if (e.track.kind === "video") { peerVideoRef.current = true; syncCallVideo(); }
      if (remoteVideoRef.current) { if (remoteVideoRef.current.srcObject !== remote) remoteVideoRef.current.srcObject = remote; remoteVideoRef.current.play().catch(() => {}); }
    };
    pc.onicecandidate = e => { if (e.candidate && db) addDoc(collection(db, "calls", callId, mine === "caller" ? "callerCandidates" : "calleeCandidates"), e.candidate.toJSON()).catch(() => {}); };
    return pc;
  }
  function watchCandidates(callId: string, other: "caller" | "callee") {
    if (!db) return () => {};
    return onSnapshot(collection(db, "calls", callId, other === "caller" ? "callerCandidates" : "calleeCandidates"), s => {
      s.docChanges().filter(c => c.type === "added").forEach(c => {
        const data = c.doc.data() as { signal?: { type?: string; sdp?: string } } & RTCIceCandidateInit;
        if (data.signal?.type) { void handleCallSignal(data.signal); return; }
        const init = data as RTCIceCandidateInit;
        if (remoteSetRef.current) pcRef.current?.addIceCandidate(new RTCIceCandidate(init)).catch(() => {}); else iceQueueRef.current.push(init);
      });
    }, () => {});
  }
  async function handleCallSignal(signal: { type?: string; sdp?: string }) {
    const pc = pcRef.current; if (!pc) return;
    try {
      if (signal.type === "ice-restart-request") {
        // Callee lost the path; caller re-offers with fresh ICE.
        if (callMetaRef.current?.mine === "caller" && pc.signalingState === "stable") {
          const offer = tunedDescription(await pc.createOffer({ iceRestart: true }), "one");
          await pc.setLocalDescription(offer);
          sendCallSignal("reneg-offer", { sdp: offer.sdp });
        }
      }
      else if (signal.type === "video-on") { peerVideoRef.current = true; syncCallVideo(); setNotice("മറുവശത്ത് video ON ആയി / Video turned on"); }
      else if (signal.type === "video-off") { peerVideoRef.current = false; syncCallVideo(); }
      else if (signal.type === "reneg-offer" && signal.sdp) {
        // Older app version without a pre-negotiated video m-line.
        if (pc.signalingState === "have-local-offer") await pc.setLocalDescription({ type: "rollback" }).catch(() => {});
        await pc.setRemoteDescription(new RTCSessionDescription({ type: "offer", sdp: signal.sdp }));
        preferVideoCodecs(pc); applyBitrateCaps(pc, "one");
        const answer = tunedDescription(await pc.createAnswer(), "one"); await pc.setLocalDescription(answer);
        sendCallSignal("reneg-answer", { sdp: answer.sdp });
        await flushIce();
      } else if (signal.type === "reneg-answer" && signal.sdp) {
        if (pc.signalingState !== "stable") { await pc.setRemoteDescription(new RTCSessionDescription({ type: "answer", sdp: signal.sdp })); await flushIce(); }
      }
    } catch { /* keep the call alive; user can tap camera again */ }
  }
  async function flushIce() { remoteSetRef.current = true; const q = iceQueueRef.current; iceQueueRef.current = []; for (const init of q) await pcRef.current?.addIceCandidate(new RTCIceCandidate(init)).catch(() => {}); }
  async function toggleSpeaker() {
    const next = !speaker; setSpeaker(next);
    const isIos = typeof navigator !== "undefined" && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
    const vol = next ? Math.max(callVol, 0.9) : callVol;
    if (next) setCallVol(vol);
    const els = remoteVideoRef.current ? [remoteVideoRef.current] : [];
    const routed = await applySpeakerToMedia(els, next, vol);
    setNotice(isIos
      ? "iPhone: side volume buttons അല്ലെങ്കിൽ Control Center / AirPods ഉപയോഗിച്ച് speaker/volume മാറ്റൂ / Use iPhone volume buttons or Control Center for audio."
      : next ? "Speaker ON — ശബ്ദം ഉച്ചത്തിൽ" : routed ? "Speaker OFF — earpiece" : "Speaker OFF — ശബ്ദം കുറച്ചു (ഈ phone browser-ൽ earpiece മാറ്റാൻ പറ്റില്ല, volume മാത്രം മാറും)");
  }
  function changeCallVol(x: number) { setCallVol(x); const v = remoteVideoRef.current; if (v) { v.muted = false; v.volume = speaker ? x : Math.min(x, 0.3); } }
  function sendDice() { const faces = ["⚀","⚁","⚂","⚃","⚄","⚅"]; const n = 1 + Math.floor(Math.random() * 6); sendToRoom(room.id, { text: `${faces[n-1]} ${n}` }).catch(e => fail(e, "Dice failed")); }
  async function translateMsg(m: Msg) { try { const r = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent((m.text || "").slice(0, 400))}&langpair=autodetect|ml`); const j = await r.json(); setNotice(j?.responseData?.translatedText || "Translation unavailable"); } catch { setError("Translation failed."); } }
  function shareLocation() { if (!navigator.geolocation) { setError("Location not available on this device."); return; } navigator.geolocation.getCurrentPosition(pos => { const { latitude, longitude } = pos.coords; sendToRoom(room.id, { text: `Location: https://maps.google.com/?q=${latitude},${longitude}` }).then(() => setNotice("Location sent.")).catch(e => fail(e, "Location send failed")); }, () => setError("Location permission denied.")); }
  async function attachLocalVideo(track: MediaStreamTrack) {
    const pc = pcRef.current;
    const sender = pc?.getTransceivers().find(tr => tr.sender.track?.kind === "video" || tr.receiver.track?.kind === "video")?.sender
      || pc?.getSenders().find(x => x.track?.kind === "video");
    if (sender) await sender.replaceTrack(track);
    const old = localStreamRef.current;
    const audio = old?.getAudioTracks() || [];
    old?.getVideoTracks().forEach(t => { if (t !== track) { old.removeTrack(t); t.stop(); } });
    const next = new MediaStream([...audio, track]);
    localStreamRef.current = next;
    if (localVideoRef.current) { localVideoRef.current.srcObject = next; await localVideoRef.current.play().catch(() => {}); }
  }
  async function shareScreen() { try { const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 30 } } }); const track = stream.getVideoTracks()[0]; if (track) track.contentHint = "detail"; await attachLocalVideo(track); if (pcRef.current) applyBitrateCaps(pcRef.current, "one"); track.onended = () => { setNotice("Screen share stopped — camera back on."); switchCamera(true).catch(() => {}); }; setNotice("Sharing screen."); } catch { setError("Screen share not available here."); } }
  function toggleMute() { const t = localStreamRef.current?.getAudioTracks()[0]; if (t) { t.enabled = !t.enabled; setMuted(!t.enabled); } }
  // Camera button = voice <-> video switch mid-call. Turning on adds the
  // camera track (replaceTrack on the pre-negotiated m-line, or
  // renegotiation for older peers); turning off stops the camera fully.
  async function toggleVideoCall() {
    const pc = pcRef.current;
    if (!pc || videoBusyRef.current) return;
    videoBusyRef.current = true;
    try {
      if (myVideoRef.current) {
        const tr = pc.getTransceivers().find(x => x.sender.track?.kind === "video" || x.receiver.track?.kind === "video");
        await tr?.sender.replaceTrack(null).catch(() => {});
        localStreamRef.current?.getVideoTracks().forEach(t => { localStreamRef.current?.removeTrack(t); t.stop(); });
        myVideoRef.current = false; syncCallVideo();
        sendCallSignal("video-off");
        setNotice("Voice call ആയി / Back to voice call");
        return;
      }
      let camStream: MediaStream;
      try { camStream = await grabCamera(facingRef.current); }
      catch (e) { setError(mediaError(e, "Camera").message); return; }
      const track = camStream.getVideoTracks()[0];
      if (!track) { setError("Camera കിട്ടിയില്ല / No camera track."); return; }
      track.contentHint = "motion";
      const tr = pc.getTransceivers().find(x => x.sender.track?.kind === "video" || x.receiver.track?.kind === "video");
      if (tr) {
        tr.direction = "sendrecv";
        await tr.sender.replaceTrack(track);
      } else {
        pc.addTrack(track, localStreamRef.current || new MediaStream([track]));
        preferVideoCodecs(pc);
        const offer = tunedDescription(await pc.createOffer(), "one"); await pc.setLocalDescription(offer);
        sendCallSignal("reneg-offer", { sdp: offer.sdp });
      }
      const audio = localStreamRef.current?.getAudioTracks() || [];
      localStreamRef.current = new MediaStream([...audio, track]);
      if (localVideoRef.current) { localVideoRef.current.srcObject = localStreamRef.current; localVideoRef.current.play().catch(() => {}); }
      preferVideoCodecs(pc); applyBitrateCaps(pc, "one");
      myVideoRef.current = true; syncCallVideo();
      sendCallSignal("video-on");
      setNotice("Video ON ആയി / Video is on");
    } catch {
      setError("Video on ചെയ്യാൻ പറ്റിയില്ല — വീണ്ടും try ചെയ്യൂ. / Could not turn video on, please try again.");
    } finally { videoBusyRef.current = false; }
  }
  function toggleCam() { void toggleVideoCall(); }
  const flippingRef = useRef(false); const callBusyRef = useRef(false);
  async function switchCamera(keepFacing = false) {
    if (flippingRef.current) return; flippingRef.current = true;
    const prevFacing = facingRef.current;
    const nextFacing = keepFacing ? prevFacing : (prevFacing === "user" ? "environment" : "user");
    const wasOff = camOff;
    if (!localStreamRef.current?.getVideoTracks().length) { flippingRef.current = false; void toggleVideoCall(); return; }
    const grab = async (facing: "user" | "environment") => {
      try { return await navigator.mediaDevices.getUserMedia({ video: { ...videoConstraints(facing), facingMode: { exact: facing } } }); }
      catch { return grabCamera(facing); }
    };
    try {
      let stream: MediaStream;
      try { stream = await grab(nextFacing); }
      catch {
        // Android Chrome often cannot open the other camera while the first is live: release it, then retry.
        localStreamRef.current?.getVideoTracks().forEach(t => t.stop());
        stream = await grab(nextFacing);
      }
      const track = stream.getVideoTracks()[0];
      if (!track) throw new Error("no camera track");
      track.contentHint = "motion";
      track.enabled = !wasOff;
      facingRef.current = nextFacing; setFacing(nextFacing);
      await attachLocalVideo(track);
      setCamOff(wasOff);
      setNotice(nextFacing === "environment" ? "Back camera on." : "Front camera on.");
    } catch {
      facingRef.current = prevFacing; setFacing(prevFacing);
      // Fallback: restart the previous camera so the call never stays black.
      try { const stream = await grab(prevFacing); const track = stream.getVideoTracks()[0]; if (track) { track.enabled = !wasOff; await attachLocalVideo(track); } } catch { /* keep call alive */ }
      setError("Camera മാറ്റാൻ പറ്റിയില്ല — പഴയ camera തിരികെ വെച്ചു. / Camera switch failed, previous camera restored.");
    } finally { flippingRef.current = false; }
  }
  async function startCall(video: boolean) {
    if (!otherUid) { setError("Calls work in 1-1 direct messages. Open a DM first."); return; }
    return startCallWith(otherUid, otherProfile?.displayName || room.title, room.id, video);
  }
  async function startCallTo(p: Profile, video: boolean) {
    if (callState || callBusyRef.current) { setError("Already in a call. / ഇപ്പോൾ ഒരു കോൾ നടക്കുന്നു."); return; }
    callBusyRef.current = true;
    try { const id = await ensureDmRoom(p); if (!id) return; setRoom({ id, title: p.displayName || "Direct message", type: "dm", members: [user!.uid, p.uid] }); setPanel("chats"); setMobileList(false); await startCallWith(p.uid, p.displayName || "User", id, video, true); }
    catch (e) { fail(e, "Call failed"); }
    finally { callBusyRef.current = false; }
  }
  const playEndOnce = useCallback((id?: string) => {
    const key = id || "__call__";
    if (endedCallSoundIdRef.current === key) return;
    endedCallSoundIdRef.current = key;
    playEndCallSound();
  }, []);
  async function startCallWith(peerUid: string, peerName: string, roomId: string, video: boolean, alreadyClaimed = false) {
    if (callState || (callBusyRef.current && !alreadyClaimed)) { setError("Already in a call."); return; } if (!db || !user) { setError("Calls work in 1-1 direct messages. Open a DM first."); return; }
    if (!alreadyClaimed) callBusyRef.current = true;
    const peer = profiles.find(x => x.uid === peerUid);
    if (peer?.dnd || peer?.doNotDisturb || peer?.callPrivacy === "nobody" || peer?.callWho === "nobody") { setError(`${peerName} ഇപ്പോൾ calls സ്വീകരിക്കുന്നില്ല (Do not disturb) / ${peerName} is not accepting calls right now.`); if (!alreadyClaimed) callBusyRef.current = false; return; }
    if ((peer?.callPrivacy === "following" || peer?.callWho === "following") && !(peer.followers || []).includes(user.uid) && !(myProfile?.following || []).includes(peerUid) && !myFollowers.includes(peerUid) && !(myProfile?.followers || []).includes(peerUid)) { setError(`${peerName} follow ചെയ്യുന്നവരുടെ calls മാത്രം സ്വീകരിക്കും / ${peerName} only accepts calls from people they follow.`); if (!alreadyClaimed) callBusyRef.current = false; return; }
    unlockCallAudio();
    try {
      const callRef = doc(collection(db, "calls"));
      endedCallSoundIdRef.current = null;
      const pc = await makePc(callRef.id, "caller", video);
      const offer = tunedDescription(await pc.createOffer(), "one"); await pc.setLocalDescription(offer);
      await setDoc(callRef, { caller: user.uid, callerName: myName(), callee: peerUid, roomId, video, status: "ringing", offer: { type: offer.type, sdp: offer.sdp }, createdAt: serverTimestamp() });
      trackEvent("call_started", video ? "video" : "voice"); setCallState({ id: callRef.id, peerName, video, status: "Calling…" });
      sendToRoom(roomId, { text: video ? "Video call വിളിച്ചു" : "Voice call വിളിച്ചു" }).catch(() => {});
      callUnsubsRef.current.push(watchCandidates(callRef.id, "callee"));
      callUnsubsRef.current.push(onSnapshot(callRef, async s => {
        const d = s.data(); if (!d) return;
        if (d.answer && pc.signalingState !== "stable") { await pc.setRemoteDescription(new RTCSessionDescription(d.answer)).catch(() => {}); await flushIce(); setCallState(c => c && c.id === callRef.id ? { ...c, status: "Connected" } : c); }
        if (d.status === "rejected" || d.status === "ended") { playEndOnce(callRef.id); setNotice(d.status === "rejected" ? "Call declined." : "Call ended."); cleanupCall(); setCallState(null); }
      }));
    } catch (e) { cleanupCall(); setCallState(null); const code = (e as { code?: string })?.code || ""; setError(code.includes("permission-denied") ? `${peerName} ഇപ്പോൾ calls സ്വീകരിക്കുന്നില്ല / ${peerName} is not accepting calls right now (call privacy).` : e instanceof Error ? e.message : "Call failed — വീണ്ടും try ചെയ്യൂ / please try again."); }
    finally { if (!alreadyClaimed) callBusyRef.current = false; }
  }
  async function acceptCall() {
    if (!db || !user || !callState || callBusyRef.current) return;
    callBusyRef.current = true;
    unlockCallAudio();
    endedCallSoundIdRef.current = null;
    try {
      const snap = await getDoc(doc(db, "calls", callState.id)); const d = snap.data(); if (!d?.offer || d.status !== "ringing") { setCallState(null); setNotice("Call ended."); return; }
      const pc = await makePc(callState.id, "callee", !!d.video);
      await pc.setRemoteDescription(new RTCSessionDescription(d.offer)); await flushIce();
      preferVideoCodecs(pc); applyBitrateCaps(pc, "one");
      const answer = tunedDescription(await pc.createAnswer(), "one"); await pc.setLocalDescription(answer);
      await updateDoc(doc(db, "calls", callState.id), { answer: { type: answer.type, sdp: answer.sdp }, status: "connected" });
      callUnsubsRef.current.push(watchCandidates(callState.id, "caller"));
      setCallState({ ...callState, status: "Connected", incoming: false });
      const acceptedId = callState.id;
      callUnsubsRef.current.push(onSnapshot(doc(db, "calls", acceptedId), s => { if (s.data()?.status === "ended") { playEndOnce(acceptedId); cleanupCall(); setCallState(null); setNotice("Call ended."); } }));
    } catch (e) { cleanupCall(); setError(e instanceof Error ? e.message : "Could not accept call"); }
    finally { callBusyRef.current = false; }
  }
  async function endCall(reject = false) {
    unlockCallAudio();
    playEndOnce(callState?.id);
    setCallMin(false);
    const endId = callState?.id; cleanupCall(); setCallState(null);
    if (db && endId) updateDoc(doc(db, "calls", endId), { status: reject ? "rejected" : "ended" }).catch(() => {});
  }
  useEffect(() => {
    const unlock = () => unlockCallAudio();
    const onVis = () => { if (!document.hidden) unlockCallAudio(); };
    window.addEventListener("pointerup", unlock, { passive: true });
    window.addEventListener("touchend", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("pointerup", unlock);
      window.removeEventListener("touchend", unlock);
      window.removeEventListener("keydown", unlock);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);
  useEffect(() => {
    if (!db || !user) return;
    const iv = setInterval(() => {
      scheduled.filter(x => x.sendAt && x.sendAt.toMillis() <= Date.now() && !sendingScheduledRef.current.has(x.id)).forEach(async x => {
        sendingScheduledRef.current.add(x.id);
        try { await deleteDoc(doc(db!, "users", user.uid, "scheduled", x.id)); await sendToRoom(x.roomId, { text: x.text, ...(x.e2ee ? { e2ee: x.e2ee } : {}) }); setNotice("Scheduled message sent."); } catch { /* retry next tick */ } finally { sendingScheduledRef.current.delete(x.id); }
      });
    }, 15000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduled, user]);
  useEffect(() => { try { window.history.pushState({ rock: panel }, ""); } catch {} }, [panel]);
  useEffect(() => { if (room.type === "group") setGroupCtx({ id: room.id, title: room.title, members: room.members }); }, [room.id, room.type, room.title, room.members]);
  // History guard: while a 1-1 call is full-screen, push an entry so the
  // phone/browser Back button pops it and minimizes to the small pop-up
  // (chat usable, call continues) instead of leaving the app / ending it.
  useEffect(() => {
    if (!callState || callMin) return;
    try { window.history.pushState({ rockCall: true }, ""); } catch { /* ignore */ }
  }, [callState?.id, callMin]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onPop = () => {
      if (callState && !callMin) { setCallMin(true); return; }
      // Group call full-screen: GroupCall's own Back handler minimizes it;
      // do not also navigate away here.
      if (groupCall.active && !groupCall.mini) return;
      if (profileView) { setProfileView(null); return; }
      if (groupInfo) { setGroupInfo(false); return; }
      // Back from an open chat goes to the chat list first (call pop-up,
      // if any, stays and keeps running).
      if (panel === "chats" && !mobileList) { setMobileList(true); return; }
      if (panel !== "home") setPanel("home");
    };
    window.addEventListener("popstate", onPop); return () => window.removeEventListener("popstate", onPop);
  }, [callState, callMin, groupCall, profileView, groupInfo, panel, mobileList]);
  useEffect(() => { if (!callState) return; if (localVideoRef.current && localStreamRef.current && localVideoRef.current.srcObject !== localStreamRef.current) { localVideoRef.current.srcObject = localStreamRef.current; localVideoRef.current.play().catch(() => {}); } const rv = remoteVideoRef.current; if (rv && remoteStreamRef.current) { if (rv.srcObject !== remoteStreamRef.current) rv.srcObject = remoteStreamRef.current; rv.muted = false; rv.volume = speaker ? callVol : Math.min(callVol, 0.3); rv.play().catch(() => {}); } }, [callState, callSwap, callMin, speaker, callVol, camOff]);
  useEffect(() => { if (!callState || callState.status !== "Connected") return; const iv = setInterval(() => setCallSecs(x => x + 1), 1000); return () => clearInterval(iv); }, [callState?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!callState || callState.incoming || callState.status !== "Calling…") return; const id = callState.id; const tm = setTimeout(() => { playEndOnce(id); if (db) updateDoc(doc(db, "calls", id), { status: "ended" }).catch(() => {}); cleanupCall(); setCallState(null); setNotice("No answer — call ended."); }, 45000); return () => clearTimeout(tm); }, [callState?.id, callState?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (callState?.incoming) {
      startRingtone();
    } else if (callState?.status === "Calling…") {
      startCallingTone();
    } else {
      stopCallLoop();
    }
    return () => {
      stopCallLoop();
    };
  }, [callState?.incoming, callState?.status]);
  // Incoming calls
  useEffect(() => {
    if (!db || !user) return;
    return onSnapshot(query(collection(db, "calls"), where("callee", "==", user.uid), orderBy("createdAt", "desc"), limit(20)), s => {
      const ringing = s.docs.map(d => ({ id: d.id, ...d.data() } as DocumentData & { id: string })).find(c => c.status === "ringing" && Date.now() - ((c.createdAt as Timestamp | undefined)?.toMillis() || 0) < 60000);
      if (ringing) setCallState(prev => prev ? prev : { id: ringing.id, peerName: ringing.callerName || "Caller", video: !!ringing.video, status: "Incoming call", incoming: true });
      else setCallState(prev => prev?.incoming ? null : prev);
    }, () => {});
  }, [user]);
  // Recent calls (real Firestore call docs, both directions; empty if rules deny)
  useEffect(() => {
    if (!db || !user) return;
    const parts: Record<string, typeof callHistory> = {};
    const mergeCalls = () => { const all = new Map<string, (typeof callHistory)[number]>(); Object.values(parts).flat().forEach(c => all.set(c.id, c)); setCallHistory([...all.values()].sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0)).slice(0, 40)); };
    const sub = (key: string, field: string) => onSnapshot(query(collection(db!, "calls"), where(field, "==", user.uid), limit(60)), s => { parts[key] = s.docs.map(d => ({ id: d.id, ...d.data() } as (typeof callHistory)[number])); mergeCalls(); }, () => {});
    const u1 = sub("out", "caller"); const u2 = sub("in", "callee");
    return () => { u1(); u2(); };
  }, [user]);

  const langPicker = <div className="lang-picker" role="group" aria-label={t.chooseLanguage}>
 <strong>{t.chooseLanguage}</strong>
 <div className="lang-row">{UI_LANGS.map(l => <button key={l.code} type="button" aria-pressed={uiLang === l.code} className={`lang-btn ${uiLang === l.code ? "active" : ""}`} onClick={() => setUiLang(l.code)}>{l.label}</button>)}</div>
 </div>;
  const openSourceLink = <p className="open-source-link"><a href="https://github.com/SayanthRock/rockchat" target="_blank" rel="noreferrer" className="inline-icon"><Globe size={13} aria-hidden="true" /> {t.openSource}</a></p>;
  if (!firebaseConfigured) return <main className="app-shell" style={{ display: "grid", placeItems: "center", gridTemplateColumns: "1fr", padding: 20 }}><section className="auth-glass-card"><div className="auth-logo-wrap"><RockLogo size={68} /></div><span className="rock-status-badge inline-icon"><Wrench size={13} aria-hidden="true" /> Setup needed</span><h1>ROCK CHAT setup needed</h1><p style={{ color: "var(--muted)", lineHeight: 1.7 }}>Firebase is not connected yet. Add the Firebase Web App config in Vercel Environment Variables, enable Google in Firebase Authentication, publish firestore.rules, then redeploy.</p><p style={{ color: "var(--muted)", fontSize: 13 }}>Missing: {missingConfig.join(", ")}</p></section></main>;
  if (!ready) return <main className="app-shell" style={{ display: "grid", placeItems: "center", gridTemplateColumns: "1fr" }}><div role="status" aria-label="Loading ROCK CHAT" className="rock-loading"><RockLogo size={72} /><strong>ROCK CHAT തുറക്കുന്നു…</strong><span>Loading your chats…</span><i className="rock-loading-bar" aria-hidden="true" /></div></main>;
  if (!user) return <main className="app-shell" style={{ display: "grid", placeItems: "center", gridTemplateColumns: "1fr", padding: 20 }}>
 <section className="auth-glass-card">
 <div className="auth-logo-wrap"><RockLogo size={86} /></div>
 <h1>ROCK CHAT</h1><p style={{ color: "var(--muted)", lineHeight: 1.65 }}>{t.welcome} · {t.loginHelp}</p>{langPicker}
      {error && <p role="alert" className="ai-error-note" style={{ width: "100%" }}>{error}</p>}{notice && <p role="status" className="login-notice">{notice}</p>}
 <div style={{ display: "grid", gap: 10, justifyItems: "center", width: "100%" }}>
 <button className="send-btn auth-google-btn" disabled={loginBusy} aria-busy={loginBusy} onClick={googleLogin}>{loginBusy ? <><RefreshCw size={17} aria-hidden="true" /> ലോഗിൻ ചെയ്യുന്നു… / Logging in…</> : <><LogIn size={17} aria-hidden="true" /> {uiLang === "en" ? t.loginGoogle : `${t.loginGoogle} / Login with Google`}</>}</button>
 <p style={{ color: "var(--muted)", lineHeight: 1.65, margin: 0, fontSize: 13.5 }}>1. ഭാഷ തിരഞ്ഞെടുക്കൂ · 2. Google button തൊടൂ · 3. നിങ്ങളുടെ Google account തിരഞ്ഞെടുക്കൂ<br />Choose language, tap the Google button, pick your account. നിങ്ങളുടെ Gmail മറ്റുള്ളവർക്ക് കാണിക്കില്ല.</p>
 </div>
 <DownloadApp />
      {openSourceLink}</section></main>;

  if (banned && !isAdmin) return <main className="app-shell" style={{ display: "grid", placeItems: "center", gridTemplateColumns: "1fr", padding: 20 }}>
 <section className="rock-status-card"><div className="rock-status-logo"><RockLogo size={64} /></div><span className="rock-status-badge inline-icon"><ShieldAlert size={14} aria-hidden="true" /> Account banned</span><h1>Account banned</h1>
 <p style={{ color: "var(--muted)", lineHeight: 1.7 }}>An admin has banned this account. Firestore rules block reading and sending.</p>
 <button className="send-btn inline-icon" style={{ width: "auto", height: 46, padding: "0 24px", fontWeight: 800 }} onClick={logout}><LogOut size={16} aria-hidden="true" /> Logout</button></section></main>;
  if (myProfile?.deactivated) return <main className="rock-status-screen"><section className="rock-status-card" role="status" aria-label="Account deactivated"><div className="rock-status-logo"><RockLogo size={76} /></div><span className="rock-status-badge inline-icon"><EyeOff size={14} aria-hidden="true" /> Deactivated</span><h1>Account deactivated ആണ്</h1><p>നിങ്ങളുടെ profile, posts, stories മറ്റുള്ളവർക്ക് കാണില്ല. Data ഒന്നും delete ആയിട്ടില്ല. / Your profile, posts and stories are hidden. Nothing was deleted.</p><div className="rock-status-actions"><button type="button" className="rock-status-primary inline-icon" onClick={() => setDeactivated(false)}><RefreshCw size={15} aria-hidden="true" /> Reactivate ചെയ്യൂ · Reactivate</button><button type="button" className="rock-status-ghost inline-icon" disabled={exportBusy} onClick={exportMyData}><Download size={15} aria-hidden="true" /> എന്റെ data download</button><button type="button" className="rock-status-ghost inline-icon" onClick={logout}><LogOut size={15} aria-hidden="true" /> Logout</button></div>{notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}</section></main>;
  if (appConfig.maintenance && !isAdmin && adminChecked) return <main className="rock-status-screen"><section className="rock-status-card" role="status" aria-label="Maintenance"><div className="rock-status-logo"><RockLogo size={76} /></div><span className="rock-status-badge inline-icon"><Wrench size={14} aria-hidden="true" /> Maintenance · അറ്റകുറ്റപ്പണി</span><h1>കുറച്ച് നേരം കാത്തിരിക്കൂ</h1><p>{appConfig.announcement || "ROCK CHAT കുറച്ച് നേരം maintenance-ൽ ആണ്. ഉടൻ തിരികെ വരും."}</p><p className="rock-status-note">നിങ്ങളുടെ chat-ഉം account-ഉം സുരക്ഷിതമാണ്. കുറച്ച് കഴിഞ്ഞ് വീണ്ടും നോക്കൂ.</p><div className="rock-status-actions"><button type="button" className="rock-status-primary inline-icon" onClick={() => window.location.reload()}><RefreshCw size={15} aria-hidden="true" /> വീണ്ടും നോക്കൂ · Retry</button><button type="button" className="rock-status-ghost inline-icon" onClick={logout}><LogOut size={15} aria-hidden="true" /> Logout</button></div></section></main>;
  const myFollowerUids = [...new Set([...myFollowers, ...(myProfile?.followers || [])])];
  const visibleProfiles = profiles.filter(p => !p.deactivated && `${p.displayName || ""} @${p.username || ""}`.toLowerCase().includes(search.toLowerCase())).sort((a, b) => Number(isOnline(b, presenceNow)) - Number(isOnline(a, presenceNow)) || (a.displayName || "").localeCompare(b.displayName || ""));
  const lobby: RoomInfo = { id: "lobby", title: "ROCK CHAT Lobby", type: "lobby", members: [] };
  const dedupeSaved = (rooms: RoomInfo[]) => { const seen = new Set<string>(); return rooms.filter(r => { if (r.type !== "saved") return true; const key = r.createdBy || r.members.slice().sort().join(","); if (seen.has(key)) return false; seen.add(key); return true; }); };
  const adminRoomTitle = (r: RoomInfo) => r.id === "lobby" ? "ROCK CHAT Lobby" : r.type === "saved" ? "Saved Messages" : r.type === "dm" ? (r.members.map(m => m === user.uid ? (myProfile?.displayName || "You") : profiles.find(x => x.uid === m)?.displayName || "User").join(" / ") || "Direct message") : (r.title || (r.type === "group" ? "Group" : r.type === "channel" ? "Channel" : "Room"));
  const adminRoomsDeduped = dedupeSaved(adminRooms);
  const adminQ = adminSearch.trim().toLowerCase();
  const adminMatch = (...parts: (string | undefined)[]) => !adminQ || parts.join(" ").toLowerCase().includes(adminQ);
  const chatList = dedupeSaved([lobby, ...myRooms])
    .filter(r => showArchived ? prefs[r.id]?.archived : !prefs[r.id]?.archived)
    .filter(r => folderFilter === "All" || (folderFilter === "Unread" ? !!(r.lastAt && r.lastAt.toMillis() > (seenRooms[r.id] || 0) && r.id !== room.id) : folderFilter === "Groups" ? r.type === "group" : folderFilter === "Channels" ? r.type === "channel" : folderFilter === "Personal" ? r.type === "dm" || r.type === "saved" : prefs[r.id]?.folder === folderFilter))
    .filter(r => roomTitle(r).toLowerCase().includes(search.toLowerCase()) || (r.lastMessage || "").toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => Number(!!prefs[b.id]?.pinned) - Number(!!prefs[a.id]?.pinned) || (b.lastAt?.toMillis() || 0) - (a.lastAt?.toMillis() || 0));
  if (locked) return <main className="app-shell" style={{ display: "grid", placeItems: "center", gridTemplateColumns: "1fr", padding: 20 }}><section className="rock-lock-card"><div className="empty-state-icon"><Lock size={24} aria-hidden="true" /></div><h1 style={{ margin: 0, fontSize: 22 }}>ROCK CHAT locked</h1><input type="password" inputMode="numeric" aria-label="Chat lock PIN" value={pinInput} onChange={e => setPinInput(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { if (btoa(pinInput) === localStorage.getItem("rockchat-lock-pin")) { setLocked(false); setPinInput(""); } else setError("PIN തെറ്റാണ്"); } }} placeholder="PIN" style={{ width: "100%", padding: 14, fontSize: 20, textAlign: "center", letterSpacing: 4 }} /><button className="profile-btn profile-btn-primary inline-icon" style={{ width: "100%", marginTop: 8 }} onClick={() => { if (btoa(pinInput) === localStorage.getItem("rockchat-lock-pin")) { setLocked(false); setPinInput(""); } else setError("PIN തെറ്റാണ്"); }}><Lock size={15} aria-hidden="true" /> Unlock / തുറക്കൂ</button>{error && <p role="alert" className="ai-error-note">{error}</p>}</section></main>;
  const unreadRooms = dedupeSaved([lobby, ...myRooms]).filter(r => !prefs[r.id]?.muted && !prefs[r.id]?.archived && r.id !== room.id && r.lastAt && r.lastAt.toMillis() > (seenRooms[r.id] || 0)).length;
  const msgQuery = msgSearch.trim().toLowerCase();
  const visibleMsgs = msgs.filter(m => !(m.deletedEveryone && msgQuery) && !(m.expiresAtMs && m.expiresAtMs < Date.now()) && !blocked.has(m.senderId) && !(m.deletedFor || []).includes(user.uid) && (!msgQuery || (m.text || "").toLowerCase().includes(msgQuery)));
  const headerSub = typingNames.length ? `${typingNames.join(", ")} typing…`
    : room.type === "dm" ? `${lastSeenText(otherProfile)} · സ്വകാര്യ ചാറ്റ്`
    : room.type === "group" ? (room.description || `${room.members.length} ${t.members} · ${t.groupSettings}`)
    : room.type === "channel" ? `${room.members.length} ${room.members.length === 1 ? "subscriber" : "subscribers"}`
    : room.type === "saved" ? "Private · only you"
    : "Real-time · Everyone signed in";
  const profileChecks = [myProfile?.displayName, myProfile?.username, myProfile?.photoURL || user.photoURL, myProfile?.bio, myProfile?.wallpaper];
  const profilePct = Math.round((profileChecks.filter(Boolean).length / profileChecks.length) * 100);
  const myStories = statuses.filter(x => x.uid === user.uid).length;
  const myPostList = posts.filter(x => x.uid === user.uid);
  const myPosts = myPostList.length;
  const myPhotoPosts = myPostList.filter(x => !!x.imageUrl);
  const likesReceived = myPostList.reduce((n, x) => n + (x.likes || []).length, 0);
  const rockPoints = myPosts * 10 + likesReceived * 2 + myStories * 5;
  const inviteLink = myProfile?.username ? `https://rockchat-app.vercel.app/?invite=@${myProfile.username}` : "https://rockchat-app.vercel.app/";
  const inviteText = myProfile?.username ? `ROCK CHAT-ൽ എന്നെ കണ്ടെത്തൂ @${myProfile.username} — chat, call, story, ROCK AI. സൗജന്യം! ${inviteLink}` : `ROCK CHAT — chat, call, story, ROCK AI. സൗജന്യം! ${inviteLink}`;
  const copyInvite = async () => { try { await navigator.clipboard.writeText(inviteLink); setNotice("Invite link copy ചെയ്തു / Invite link copied."); } catch { setNotice(inviteLink); } };
  const shareInvite = async () => { try { if (navigator.share) { await navigator.share({ title: "ROCK CHAT", text: inviteText, url: inviteLink }); return; } throw new Error("no-share"); } catch { await copyInvite(); } };
  const uploadProgress = uploadStage ? <div className="upload-progress" role="status" aria-live="polite"><span>{uploadPct !== null ? `Uploading ${uploadPct}%` : uploadStage}</span><div className="upload-bar"><i style={{ width: `${uploadPct ?? 8}%` }} /></div><small>Checking = file type and size only. No content scan. / ഫയൽ type-ഉം size-ഉം മാത്രം നോക്കുന്നു.</small></div> : null;
  const inviteCard = <section className="invite-card" aria-label="Invite a friend">
    <h3 className="inline-icon"><Share2 size={16} aria-hidden="true" /> Invite a friend · സുഹൃത്തിനെ ക്ഷണിക്കൂ</h3>
    {myProfile?.username ? <p>സുഹൃത്ത് ഈ link തുറന്നാൽ Contacts-ൽ <strong>@{myProfile.username}</strong> തിരഞ്ഞ് കാണിക്കും. അല്ലെങ്കിൽ അവർ Contacts search-ൽ <strong>@{myProfile.username}</strong> എന്ന് തിരഞ്ഞാലും മതി.</p> : <p>ആദ്യം Settings-ൽ @username set ചെയ്യൂ — അപ്പോൾ നിങ്ങളുടെ സ്വന്തം invite link ഇവിടെ വരും. ഇപ്പോൾ app link share ചെയ്യാം.</p>}
    <div className="invite-link-row"><input readOnly value={inviteLink} aria-label="Invite link" onFocus={e => e.target.select()} /><button type="button" className="profile-btn inline-icon" onClick={copyInvite}><Copy size={14} aria-hidden="true" /> Copy</button><button type="button" className="profile-btn profile-btn-primary inline-icon" onClick={shareInvite}><Share2 size={14} aria-hidden="true" /> Share</button></div>
    <div className="invite-share-row">
      <a className="profile-btn" href={`https://wa.me/?text=${encodeURIComponent(inviteText)}`} target="_blank" rel="noreferrer">WhatsApp</a>
      <a className="profile-btn" href={`https://t.me/share/url?url=${encodeURIComponent(inviteLink)}&text=${encodeURIComponent(inviteText)}`} target="_blank" rel="noreferrer">Telegram</a>
      <a className="profile-btn" href={`sms:?body=${encodeURIComponent(inviteText)}`}>SMS</a>
      <a className="profile-btn" href={`mailto:?subject=${encodeURIComponent("ROCK CHAT")}&body=${encodeURIComponent(inviteText)}`}>Email</a>
    </div>
    <div className="invite-qr"><img alt="Invite QR code" width={150} height={150} loading="lazy" src={`https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=10&data=${encodeURIComponent(inviteLink)}`} /><small className="inline-icon"><QrCode size={13} aria-hidden="true" /> QR scan ചെയ്താൽ invite link തുറക്കും</small></div>
  </section>;
  const personalRooms = myRooms.filter(r => r.type === "dm");
  const onlinePeople = profiles.filter(x => !x.deactivated && !blocked.has(x.uid) && isOnline(x, presenceNow)).sort((a, b) => (a.displayName || "").localeCompare(b.displayName || ""));
  const onlineCount = onlinePeople.length + 1;
  const onlineNowSection = (
 <section className="online-now" aria-label="Online now">
 <h2 className="home-title online-now-title"><span className="online-now-dot" aria-hidden="true" /> ഇപ്പോൾ Online · Online now ({onlinePeople.length})</h2>
 {onlinePeople.length === 0 ? <p className="home-note">ഇപ്പോൾ മറ്റാരും online അല്ല. / Nobody else is online right now.</p> : (
 <div className="online-now-row">
 {onlinePeople.map(p => (
 <button type="button" key={p.uid} className="online-now-person" onClick={() => setProfileView(p.uid)} title={`Online now: ${p.displayName || "User"}`} aria-label={`Online now, open profile: ${p.displayName || "User"}`}>
 <Avatar name={p.displayName || "U"} photo={visiblePhoto(p.uid, p.photoURL)} className="avatar lavender" online frame={p.frame} />
 <span className="online-now-name">{p.displayName || "ROCK CHAT user"}<VerifiedBadge verified={p.verified} /></span>
 <span className="online-now-sub">{p.username ? `@${p.username}` : "online now"}</span>
 </button>))}
 </div>)}
 </section>);
  const storyAllSeen = (uid: string) => { const mine = statuses.filter(x => x.uid === uid && (!x.closeOnly || (x.audience || []).includes(user.uid))); return mine.length > 0 && mine.every(x => seenStories.has(x.id)); };
  const storyPeople = [...new Map(statuses.filter(x => x.uid !== user.uid && !blocked.has(x.uid) && canSeeFullProfile(x.uid) && (!x.closeOnly || (x.audience || []).includes(user.uid))).map(x => [x.uid, x])).values()].sort((a, b) => Number(storyAllSeen(a.uid)) - Number(storyAllSeen(b.uid)));
  const visibleStories = statuses.filter(x => !blocked.has(x.uid)).length;
  const viewableStories = statuses.filter(x => !blocked.has(x.uid) && !mutedUsers.has(x.uid) && canSeeFullProfile(x.uid) && !profiles.find(pr => pr.uid === x.uid)?.deactivated && (!x.closeOnly || x.uid === user.uid || (x.audience || []).includes(user.uid))).sort((a, b) => (a.createdAt?.toMillis() || 0) - (b.createdAt?.toMillis() || 0));
  const openStory = (uid: string) => { const i = viewableStories.findIndex(x => x.uid === uid); if (i >= 0) setStoryView(i); else setPanel("status"); };
  const openHighlight = (h: Highlight, list: Highlight[]) => { setHighlightList(list.length ? list : [h]); setHighlightView(h); };
  const storyCards = (onAdd: () => void) => (
 <div className="story-rail story-cards" aria-label="Stories">
 <button type="button" className="story-card story-card-add" onClick={onAdd} aria-label={myStories > 0 ? "Open your story" : "Add status"}>
 <Avatar name={myName()} photo={myProfile?.photoURL || user.photoURL || undefined} className="story-card-avatar add" badge={<i><Plus size={13} strokeWidth={3} aria-hidden="true" /></i>} />
 <span className="story-card-name">{myStories > 0 ? `${t.yourStory} (${myStories})` : "Add status"}</span>
 </button>
      {storyPeople.map(x => { const latest = statuses.filter(st => st.uid === x.uid).sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0))[0] || x; return (
 <button type="button" key={x.id} className={`story-card${storyAllSeen(x.uid) ? " story-card-seen" : ""}`} onClick={() => openStory(x.uid)} aria-label={`Open story by ${x.name || "User"}${storyAllSeen(x.uid) ? " (seen)" : ""}`}>
 <span className="story-card-preview">{latest.mediaUrl ? <ResolvedMedia url={latest.mediaUrl} alt="" thumb /> : <span className="story-card-text">{latest.text || "Story"}</span>}</span>
 <span className="story-card-shade" aria-hidden="true" />
 <Avatar name={x.name} photo={visiblePhoto(x.uid, profiles.find(pr => pr.uid === x.uid)?.photoURL)} className="story-card-avatar" />
 <span className="story-card-name">{x.name || "User"}<VerifiedBadge verified={profiles.find(pr => pr.uid === x.uid)?.verified} />{storyAllSeen(x.uid) ? <> · <Check size={11} aria-hidden="true" /> Seen</> : null}</span>
 </button>); })}
 </div>
  );
  const roomProfile = (r: RoomInfo) => r.type === "dm" ? profiles.find(p => p.uid === r.members.find(m => m !== user.uid)) : r.type === "saved" ? myProfile || undefined : undefined;
  const roomPhoto = (r: RoomInfo) => r.type === "lobby" || r.id === "lobby" ? "/lobby.svg" : r.type === "dm" ? visiblePhoto(roomProfile(r)?.uid, roomProfile(r)?.photoURL) : r.photoURL || roomProfile(r)?.photoURL || (r.type === "saved" ? user.photoURL || undefined : undefined);
  const railBtn = (p: typeof panel, label: string, icon: React.ReactNode) => (
 <button className={`rail-btn ${panel === p ? "selected" : ""}`} aria-label={label} title={label} onClick={() => { setPanel(p); if (p === "chats") setMobileList(true); }} style={{ height: "auto", padding: "6px 2px", fontSize: 9, gap: 2 }}>{icon}<span>{label}</span></button>
  );


  const dotsMenu = (id: string, extra?: React.ReactNode) => (
 <span className="dots-wrap">
 <button type="button" className="dots-btn" aria-label="ചാറ്റ് ഓപ്ഷനുകൾ / Chat options" aria-haspopup="menu" aria-expanded={dotsOpen === id}
        title="ചാറ്റ് ഓപ്ഷനുകൾ / Chat options" onClick={() => setDotsOpen(dotsOpen === id ? "" : id)}><MoreVertical size={20} /></button>
      {dotsOpen === id && <>
 <button type="button" className="dots-backdrop" aria-label="Close menu / മെനു അടയ്ക്കൂ" onClick={() => setDotsOpen("")} />
 <span className="dots-pop" role="menu">{extra}</span>
 </>}
 </span>
  );

  return <main className={`app-shell${panel === "chats" && !mobileList ? " chat-open" : ""}`} style={{ gridTemplateColumns: "76px 1fr" }}><RockExtras lockOnly />
 <aside className="rail"><button aria-label="ROCK CHAT home" title="ROCK CHAT" onClick={() => setPanel("home")} style={{ background: "none", border: 0, padding: 0, minWidth: 52, minHeight: 52, display: "grid", placeItems: "center" }}><RockLogo size={48} /><span style={{ fontSize: 9, fontWeight: 900, letterSpacing: .4, color: "inherit" }}>ROCK CHAT</span></button>
      {railBtn("home", t.home, <HomeIcon />)}
      {railBtn("chats", t.chats, <MessageCircle />)}
      {railBtn("community", "കമ്മ്യൂണിറ്റി · Community", <Globe />)}
      {railBtn("contacts", t.contacts, <Users />)}
      {railBtn("calls", "കോളുകൾ · Calls", <Phone />)}
      {railBtn("status", t.status, <Aperture />)}
      {railBtn("feed", t.feed, <LayoutGrid />)}
      {railBtn("ai", "ROCK AI", <Bot />)}
      {railBtn("settings", t.settings, <Settings />)}
      {isAdmin && railBtn("admin", t.admin, <ShieldCheck />)}
 <div className="rail-spacer" />
 <button className="rail-btn" aria-label="Logout" title="Logout" onClick={logout} style={{ height: "auto", padding: "6px 2px", fontSize: 9, gap: 2 }}><LogOut /><span>{t.logout}</span></button>
 <span title={myName()}><Avatar name={myName()} photo={myProfile?.photoURL || user.photoURL || undefined} className="mini-avatar" /></span></aside>

    {panel === "home" && <section className="conversation-panel home-panel">
 <header className="conversation-header home-header"><div className="brand-lockup"><RockLogo size={46} /><div className="contact-heading"><strong>ROCK CHAT</strong><span>{onlineCount} {t.onlineNow}</span></div></div>
 <button className="ember-pill" onClick={() => setPanel("status")}><Flame size={15} /> {visibleStories} {visibleStories === 1 ? "story" : "stories"}</button></header>
 <div className="home-scroll">
        {(appConfig.announcement || appConfig.updateNotice) && <section className="glass-card" role="status" style={{ padding: "14px 18px", lineHeight: 1.65 }}>{appConfig.announcement && <p style={{ margin: 0 }}><Megaphone size={16} /> <strong>{appConfig.announcement}</strong></p>}{appConfig.updateNotice && <p className="inline-icon" style={{ margin: "4px 0 0" }}><ArrowUpCircle size={15} aria-hidden="true" /> <span>{appConfig.updateNotice}</span></p>}</section>}
        {showHelp && <section className="glass-card help-card" aria-label={t.helpTitle}>
 <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}><strong>{t.helpTitle}</strong>
 <button type="button" aria-label={t.helpClose} title={t.helpClose} onClick={dismissHelp} style={{ minWidth: 40, minHeight: 40, padding: 0 }}><X size={16} /></button></div>
 <ol className="help-steps"><li>{t.help1}</li><li>{t.help2}</li><li>{t.help3}</li><li>{t.help4}</li><li className="inline-icon"><Settings size={13} aria-hidden="true" /> <span>Settings: പ്രൊഫൈൽ, privacy, app download · Profile, privacy, download app</span></li></ol>
 <div className="help-actions">
 <button type="button" onClick={() => { setPanel("chats"); setMobileList(true); }}><MessageCircle size={15} /> {t.chats}</button>
 <button type="button" onClick={() => setPanel("status")}><Aperture size={15} /> {t.story}</button>
 <button type="button" onClick={() => setPanel("ai")}><Bot size={15} /> ROCK AI</button>
 <button type="button" onClick={() => setPanel("settings")}><Settings size={15} /> Settings</button>
 </div>
 </section>}
        {storyCards(() => myStories > 0 ? openStory(user.uid) : setPanel("status"))}
        {onlineNowSection}
        {visibleStories === 0 && <p className="home-note">{t.noStories}</p>}
 <h2 className="home-title">{t.personal}</h2>
        {personalRooms.length === 0 && <div className="glass-card home-note"><p style={{margin:"0 0 10px"}}>{t.noPersonal}</p><button className="profile-btn" onClick={() => setPanel("contacts")}>{t.openContacts}</button></div>}
        {personalRooms.slice(0,8).map(r => <button key={r.id} className="conversation glass-row" onClick={() => { setRoom({ ...r, title: roomTitle(r) }); setPanel("chats"); }}>
 <Avatar name={roomTitle(r)} photo={roomPhoto(r)} className="avatar ember" online={isOnline(roomProfile(r), presenceNow)} />
 <span className="conversation-copy"><strong>{roomTitle(r)}</strong><span><PreviewText text={r.lastMessage || lastSeenText(profiles.find(x => x.uid === r.members.find(m => m !== user.uid)))} /></span></span>
          {r.lastAt && <time className="home-time">{fmtTime(r.lastAt)}</time>}</button>)}
 <h2 className="home-title">{t.explore}</h2>
 <div className="home-grid">
 <button className="glass-card" onClick={() => { setRoom(lobby); setPanel("chats"); }}><LobbyLogo size={34} /><strong>{t.lobby}</strong><span>{t.everyoneSignedIn}</span></button>
 <button className="glass-card" onClick={() => setPanel("calls")}><Phone /><strong>കോളുകൾ · Calls</strong><span>Voice · Video — ഒരാളെ തൊട്ട് വിളിക്കൂ</span></button>
 <button className="glass-card" onClick={() => { setFolderFilter("Unread"); setPanel("chats"); setMobileList(true); }}><MessageCircle /><strong>വായിക്കാത്തത് · Unread{unreadRooms ? ` (${unreadRooms})` : ""}</strong><span>പുതിയ സന്ദേശങ്ങളുള്ള ചാറ്റുകൾ</span></button>
 <button className="glass-card" onClick={() => setPanel("contacts")}><Users /><strong>{t.contacts}</strong><span>{t.peopleGroups}</span></button>
 <button className="glass-card" onClick={() => setPanel("community")}><Globe /><strong>കമ്മ്യൂണിറ്റി · Community</strong><span>ഗ്രൂപ്പുകളും അറിയിപ്പുകളും · Groups + announcements</span></button>
 <button className="glass-card" onClick={() => setPanel("feed")}><LayoutGrid /><strong>{t.feed}</strong><span>{t.postsReels}</span></button>
 <button className="glass-card" onClick={() => setPanel("ai")}><RockAiAvatar size={40} /><strong>ROCK AI</strong><span>Chat · Image / ചാറ്റ് · ചിത്രം</span></button>
 <button className="glass-card" onClick={() => setPanel("status")}><Aperture /><strong>{t.status}</strong><span>{t.storiesHighlights}</span></button>
 <button className="glass-card" onClick={openSaved}><Star /><strong>{t.savedMessages}</strong><span>{t.privateNotes}</span></button>
          {isAdmin && <button className="glass-card" onClick={() => setPanel("admin")}><ShieldCheck /><strong>{t.admin}</strong><span>{t.reportsUsers}</span></button>}
 </div>
 </div></section>}

    {panel === "support" && <TeamSupport user={user} myName={myName()} lang={uiLang} />}
    {panel === "community" && <Communities user={user} myName={myName()} myPhoto={myProfile?.photoURL || user.photoURL || ""} isAdmin={isAdmin} lang={uiLang} profiles={profiles.filter(p => !p.deactivated).map(p => ({ uid: p.uid, displayName: p.displayName, username: p.username, photoURL: visiblePhoto(p.uid, p.photoURL), verified: p.verified }))} groups={isAdmin ? [...myRooms, ...adminRooms] : myRooms} onOpenGroup={g => { setRoom({ ...g, type: "group" }); setPanel("chats"); setMobileList(false); }} onNotice={setNotice} onError={setError} />}
    {panel === "ai" && (appConfig.aiEnabled === false && !isAdmin ? <section className="conversation-panel"><header className="conversation-header"><div className="contact-heading"><strong>ROCK AI</strong><span>{uiLang === "ml" ? "ഇപ്പോൾ OFF ആണ്" : "Currently off"}</span></div></header><div className="empty-search"><div className="empty-state-icon"><Bot size={24} aria-hidden="true" /></div>{uiLang === "ml" ? "ROCK AI owner താൽക്കാലികമായി OFF ചെയ്തിരിക്കുന്നു. പിന്നീട് വരൂ." : "ROCK AI is temporarily turned off by the owner. Please check back later."}</div></section> : <RockAi user={user} />)}


    {panel === "feed" && appConfig.feedEnabled === false && !isAdmin && <section className="conversation-panel"><div className="empty-search"><div className="empty-state-icon"><Ban size={24} aria-hidden="true" /></div>{uiLang === "ml" ? "Feed owner താൽക്കാലികമായി OFF ചെയ്തിരിക്കുന്നു." : "Feed is temporarily turned off by the owner."}</div></section>}
    {panel === "feed" && (appConfig.feedEnabled !== false || isAdmin) && <section className="conversation-panel">
 <header className="conversation-header"><div className="contact-heading"><strong>{t.feed}</strong><span>{t.feedSub}</span></div></header>
 <div className="panel-scroll" style={{ padding: 16, display: "grid", gap: 14, maxWidth: 620, width: "100%", margin: "0 auto", overflowY: "auto" }}>
 <div className="feed-composer">
 <Avatar name={myName()} photo={myProfile?.photoURL || user.photoURL || undefined} className="avatar blue" />
 <input value={postText} maxLength={1000} onChange={e => setPostText(e.target.value)} id="feed-post-input" placeholder="What's new? · എന്താ പുതിയത്?" aria-label={t.writePost} onKeyDown={e => { if (e.key === "Enter") createPost(); }} />
 <input ref={postPhotoRef} type="file" accept="image/*" style={{ display: "none" }} aria-label="Post photo" onChange={e => { const f = e.target.files?.[0]; if (f) createPost(f); }} />
 <button type="button" className="feed-photo-btn inline-icon" onClick={() => postPhotoRef.current?.click()} aria-label="Add photo (free, 5 MB)"><Camera size={17} aria-hidden="true" /> Photo</button>
 <button className="send-btn feed-post-btn" onClick={() => createPost()}>{t.postBtn}</button>
 </div>
 <p className="profile-note">Photo free upload — 5 MB വരെ. Checking = file type and size only.</p>
 {uploadProgress}
 {inviteCard}
        {posts.filter(post => !blocked.has(post.uid) && !mutedUsers.has(post.uid) && !profiles.find(pr => pr.uid === post.uid)?.deactivated && canSeeFullProfile(post.uid)).length === 0 && <div className="empty-search"><p>{t.noPosts}</p><button className="profile-btn" onClick={() => document.getElementById("feed-post-input")?.focus()}>{t.writePost}</button></div>}
        {posts.filter(post => !blocked.has(post.uid) && !mutedUsers.has(post.uid) && !profiles.find(pr => pr.uid === post.uid)?.deactivated && canSeeFullProfile(post.uid)).map(post => <article key={post.id} className="bubble feed-post" style={{ maxWidth: 560 }}>
 <button className="feed-author" onClick={() => setProfileView(post.uid)} title="Open public profile" aria-label={`Open public profile: ${post.name}`} style={{ fontWeight: 700, padding: 0, display: "inline-flex", gap: 8, alignItems: "center" }}><Avatar name={post.name} photo={visiblePhoto(post.uid, profiles.find(p => p.uid === post.uid)?.photoURL || (post.uid === user.uid ? myProfile?.photoURL || user.photoURL || undefined : undefined))} className="avatar tiny blue" />{post.name}<VerifiedBadge verified={profiles.find(p => p.uid === post.uid)?.verified || (post.uid === user.uid ? myProfile?.verified : false)} />{(post as Post & { username?: string }).username && <span style={{ color: "var(--muted)", fontWeight: 400 }}> @{(post as Post & { username?: string }).username}</span>}</button>
 {editingPostId === post.id ? <div className="post-edit"><input value={editPostText} maxLength={1000} onChange={e => setEditPostText(e.target.value)} aria-label="Edit post text" autoFocus onKeyDown={e => { if (e.key === "Enter") savePostEdit(post); }} /><div className="invite-share-row"><button type="button" className="profile-btn profile-btn-primary" onClick={() => savePostEdit(post)}>Save · സേവ് ചെയ്യൂ</button><button type="button" className="profile-btn" onClick={() => setEditingPostId("")}>Cancel</button></div></div> : <div style={{ margin: "8px 0" }}>{post.text}{post.editedAt && <span className="message-meta"> · edited</span>}</div>}
          {post.imageUrl && <ResolvedMedia url={post.imageUrl} alt="Post" />}
 <div className="feed-actions">
 <button className="feed-action-btn" aria-label={(post.likes || []).includes(user.uid) ? "Unlike post" : "Like post"} aria-pressed={(post.likes || []).includes(user.uid)} onClick={() => likePost(post)}><Heart size={15} fill={(post.likes || []).includes(user.uid) ? "currentColor" : "none"} /> {(post.likes || []).length}</button>
 <button className="inline-icon feed-action-btn" aria-label="Share post to chat" title="Share to chat / ചാറ്റിലേക്ക് share ചെയ്യൂ" onClick={() => setSharePost(post)}><Share2 size={15} aria-hidden="true" /> Share</button>
 <button className="inline-icon feed-action-btn" onClick={() => loadComments(post.id)}><MessageSquare size={15} aria-hidden="true" /> Comments</button>
 <button className="inline-icon feed-action-btn" aria-pressed={savedPostsOf(myProfile).some(x => x.id === post.id)} aria-label={savedPostsOf(myProfile).some(x => x.id === post.id) ? "Remove saved post" : "Save post"} title="Save post / സേവ് ചെയ്യൂ" onClick={() => toggleSavedPost(post)}><Bookmark size={15} fill={savedPostsOf(myProfile).some(x => x.id === post.id) ? "currentColor" : "none"} aria-hidden="true" /> {savedPostsOf(myProfile).some(x => x.id === post.id) ? "Saved" : "Save"}</button>
 <span className="message-meta feed-time">{fmtTime(post.createdAt)}</span>
            {post.uid === user.uid && <span className="post-menu-wrap"><button type="button" aria-label="Post options" aria-haspopup="menu" aria-expanded={postMenuId === post.id} onClick={() => setPostMenuId(postMenuId === post.id ? "" : post.id)}><MoreHorizontal size={18} aria-hidden="true" /></button>{postMenuId === post.id && <span className="post-menu" role="menu"><button type="button" role="menuitem" className="inline-icon" onClick={() => { setEditingPostId(post.id); setEditPostText(post.text || ""); setPostMenuId(""); }}><Pencil size={14} aria-hidden="true" /> Edit post</button><button type="button" role="menuitem" className="inline-icon post-menu-danger" onClick={() => deleteMyPost(post)}><Trash2 size={14} aria-hidden="true" /> Delete my post</button><button type="button" role="menuitem" onClick={() => setPostMenuId("")}>Cancel</button></span>}</span>}
 </div>
          {comments[post.id]?.map(c => <div key={c.id} style={{ fontSize: 12, marginTop: 6 }}><button onClick={() => setProfileView(c.uid)} title="Open public profile" aria-label={`Open public profile: ${c.name}`} style={{ fontWeight: 700, padding: 0 }}>{c.name}</button> <span style={FEED_QUICK_EMOJIS.includes(c.text.trim()) ? { fontSize: 22, verticalAlign: "middle" } : undefined}>{c.text}</span> <span className="message-meta">{fmtTime(c.createdAt)}</span></div>)}
 <div className="feed-quick" role="group" aria-label="Quick emoji reply">
 <span className="message-meta">Quick reply · പെട്ടെന്ന് reply:</span>
 {FEED_QUICK_EMOJIS.map(emoji => <button key={emoji} type="button" title={`Emoji comment ${emoji}`} aria-label={`Post emoji comment ${emoji}`} style={{ fontSize: 20, lineHeight: 1, padding: "4px 6px", borderRadius: 999 }} onClick={() => addComment(post.id, emoji)}>{emoji}</button>)}
 </div>
 <div className="feed-comment-row">
 <input className="feed-comment-input" value={commentText[post.id] || ""} maxLength={500} onChange={e => setCommentText(prev => ({ ...prev, [post.id]: e.target.value }))} placeholder="Add a comment…" aria-label="Add a comment" style={{ flex: 1 }} onFocus={() => loadComments(post.id)} onKeyDown={e => { if (e.key === "Enter") addComment(post.id); }} />
 <button className="feed-comment-btn" onClick={() => addComment(post.id)}>Comment</button>
 </div>
 </article>)}
 </div></section>}

    {panel === "status" && appConfig.storiesEnabled === false && !isAdmin && <section className="conversation-panel"><div className="empty-search"><div className="empty-state-icon"><Ban size={24} aria-hidden="true" /></div>{uiLang === "ml" ? "Stories owner താൽക്കാലികമായി OFF ചെയ്തിരിക്കുന്നു." : "Stories are temporarily turned off by the owner."}</div></section>}
    {panel === "status" && (appConfig.storiesEnabled !== false || isAdmin) && <section className="conversation-panel">
 <header className="conversation-header story-header"><div className="contact-heading"><strong>{t.story}</strong><span>{t.statusSub}</span></div></header>
 <div className="status-scroll story-page-scroll" style={{ padding: 10, display: "grid", gap: 8, maxWidth: 720, width: "100%", alignContent: "start" }}>
 <div style={{ display: "flex", gap: 8 }}><input value={statusText} maxLength={300} onChange={e => setStatusText(e.target.value)} id="status-input" placeholder={t.writeStatus} aria-label={t.writeStatus} style={{ flex: 1, minHeight: 40, fontSize: 14, padding: "8px 12px" }} />
 <button className="send-btn" style={{ width: "auto", minHeight: 40, padding: "0 14px", fontSize: 14, fontWeight: 800 }} onClick={postStatus}>{t.postStatus}</button></div>
 <div className="story-chooser" aria-label="Create story">
 <input ref={storyCameraRef} type="file" accept="image/*,video/*" capture="environment" style={{ display: "none" }} aria-label="Camera story" onChange={e => { const f = e.target.files?.[0]; if (f) storyPhoto(f); }} />
 <input ref={storyMultiRef} type="file" accept="image/*,video/*" multiple style={{ display: "none" }} aria-label="Photos and videos story" onChange={e => { const fs = Array.from(e.target.files || []); if (fs.length) storyPhotos(fs); }} />
 <button type="button" className="story-chooser-card" onClick={() => storyCameraRef.current?.click()}><Camera size={22} aria-hidden="true" /><strong>Camera</strong><small>Photo / video എടുക്കൂ</small></button>
 <button type="button" className="story-chooser-card" onClick={() => storyMultiRef.current?.click()}><ImageIcon size={22} aria-hidden="true" /><strong>Photos and videos</strong><small>ഒരുമിച്ച് 10 വരെ തിരഞ്ഞെടുക്കൂ</small></button>
 <button type="button" className="story-chooser-card" onClick={() => document.getElementById("status-input")?.focus()}><Type size={22} aria-hidden="true" /><strong>Text</strong><small>മുകളിൽ എഴുതൂ</small></button>
 </div>
 <p className="profile-note">Free upload — ഓരോന്നും 5 MB വരെ (5 MB each). Checking = file type and size only, no content scan.</p>
 {uploadProgress}
 <div className="story-audience" aria-label="Who can see this story">
 <strong>{uiLang === "ml" ? "ആർക്കൊക്കെ കാണാം" : "Who can see"}</strong>
 <div className="story-audience-chips" role="radiogroup" aria-label="Story audience">
 <button type="button" role="radio" aria-checked={storyAudienceMode === "everyone"} className={storyAudienceMode === "everyone" ? "selected" : ""} onClick={() => setStoryAudienceMode("everyone")}><Globe size={14} aria-hidden="true" /> Everyone</button>
 <button type="button" role="radio" aria-checked={storyAudienceMode === "close"} className={storyAudienceMode === "close" ? "selected" : ""} onClick={() => setStoryAudienceMode("close")}><Heart size={14} aria-hidden="true" /> {`Close friends (${(myProfile?.closeFriends || []).length})`}</button>
 <button type="button" role="radio" aria-checked={storyAudienceMode === "selected"} className={storyAudienceMode === "selected" ? "selected" : ""} onClick={() => setStoryAudienceMode("selected")}><Users size={14} aria-hidden="true" /> {`Selected people (${storySelected.size})`}</button>
 </div>
          {storyAudienceMode === "selected" && <div className="story-pick">
 <div className="search-box" style={{ margin: 0 }}><Search size={16} /><input value={storyPickSearch} onChange={e => setStoryPickSearch(e.target.value)} placeholder="Search people · ആളെ തിരയൂ" aria-label="Search people for story" /></div>
 <div className="story-pick-actions"><button type="button" onClick={() => setStorySelected(new Set(myProfile?.closeFriends || []))}>Select close friends</button><button type="button" onClick={() => setStorySelected(new Set())}>Clear</button><span>{storySelected.size} selected — only they can see this story</span></div>
 <div className="story-pick-list">
              {profiles.filter(pr => !blocked.has(pr.uid) && `${pr.displayName || ""} ${pr.username || ""}`.toLowerCase().includes(storyPickSearch.trim().toLowerCase())).map(pr => { const on = storySelected.has(pr.uid); return <button type="button" key={pr.uid} className={`story-pick-row${on ? " selected" : ""}`} aria-pressed={on} onClick={() => setStorySelected(prev => { const next = new Set(prev); if (next.has(pr.uid)) next.delete(pr.uid); else next.add(pr.uid); return next; })}><Avatar name={pr.displayName || "User"} photo={visiblePhoto(pr.uid, pr.photoURL)} className="avatar tiny blue" /><span><strong>{pr.displayName || "User"}</strong>{pr.username ? <small>@{pr.username}</small> : null}</span><i>{on ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}</i></button>; })}
              {profiles.length === 0 && <span className="empty-search">No people yet — a friend must login once first.</span>}
 </div>
 </div>}
          {storyAudienceMode === "everyone" && <span className="story-audience-note">{uiLang === "ml" ? "login ചെയ്ത എല്ലാവർക്കും ഈ story കാണാം." : "Everyone signed in can see this story."}</span>}
          {storyAudienceMode === "close" && <span className="story-audience-note">{(myProfile?.closeFriends || []).length > 0 ? `Only your close friends (${(myProfile?.closeFriends || []).length}) can see this story.` : "No close friends yet — add close friends in Contacts, or choose Everyone."}</span>}
 </div>
 <div className="story-media-row">
 <input ref={storyPhotoRef} type="file" accept="image/*,video/*" style={{ display: "none" }} aria-label="Story photo" onChange={e => { const f = e.target.files?.[0]; if (f) storyPhoto(f); }} />
 <button className="story-photo-btn inline-icon" onClick={() => storyPhotoRef.current?.click()}><Camera size={16} aria-hidden="true" /> {uiLang === "ml" ? "ഫോട്ടോ / വീഡിയോ" : "Photo / Video"}</button>
 <StoryMusicPicker user={user} selected={storyMusic} onSelect={setStoryMusic} onUploadAudio={async (file) => {
          if (!/^audio\//.test(fileTypeOf(file))) throw new Error("Audio file തിരഞ്ഞെടുക്കൂ / Choose an audio file.");
          if (file.size > FREE_UPLOAD_MAX) throw new Error("Audio 5 MB-ൽ താഴെ വേണം (free limit) / Audio must be under 5 MB.");
          if (!storyAudienceReady()) throw new Error("ആദ്യം story ആർക്കൊക്കെ കാണാം എന്ന് തിരഞ്ഞെടുക്കൂ / Choose the story audience first.");
          const aud = storyAudience();
          const a = await uploadToStorage(file, file.name, fileTypeOf(file), { kind: "story", closeOnly: aud.closeOnly, audience: aud.audience });
          return { title: file.name.replace(/\.[^.]+$/, "").slice(0, 200) || "My audio", artist: myName(), streamUrl: a.url, pageUrl: "" };
        }} /></div>
        {storyCards(() => myStories > 0 ? openStory(user.uid) : document.getElementById("status-input")?.focus())}
        {highlights.some(h => !blocked.has(h.uid) && !mutedUsers.has(h.uid) && canSeeFullProfile(h.uid) && (!h.closeOnly || h.uid === user.uid || (h.audience || []).includes(user.uid))) && <div className="story-highlights"><strong className="inline-icon"><Star size={14} aria-hidden="true" /> Highlights</strong><div className="story-highlight-scroll">
          {highlights.filter(h => !blocked.has(h.uid) && !mutedUsers.has(h.uid) && canSeeFullProfile(h.uid) && (!h.closeOnly || h.uid === user.uid || (h.audience || []).includes(user.uid))).map(h => <button type="button" key={h.id} className="story-highlight-chip" onClick={() => openHighlight(h, highlights.filter(x => x.uid === h.uid && !blocked.has(x.uid) && !mutedUsers.has(x.uid) && canSeeFullProfile(x.uid) && (!x.closeOnly || x.uid === user.uid || (x.audience || []).includes(user.uid))))} aria-label={`Open highlight ${h.title || "Story"}`}><Star size={12} aria-hidden="true" /> {h.title || "Highlights"}{h.closeOnly ? <> <Lock size={11} aria-hidden="true" /></> : null} · {h.uid === user.uid ? "You" : profiles.find(pr => pr.uid === h.uid)?.displayName || "User"}</button>)}
 </div></div>}
        <div className="story-highlights"><button type="button" className="profile-btn inline-icon" aria-expanded={highlightPickerOpen} onClick={() => setHighlightPickerOpen(!highlightPickerOpen)}><Star size={14} aria-hidden="true" /> Highlight-ലേക്ക് story തിരഞ്ഞെടുക്കൂ · Pick a saved story for Highlights</button>
        {highlightPickerOpen && (archivedStories.length === 0
          ? <p className="group-hint">Saved/archived story ഇല്ല — ആദ്യം ഒരു story ഇടൂ, എന്നിട്ട് ഇവിടെ നിന്ന് Highlight-ലേക്ക് തിരഞ്ഞെടുക്കാം. / No saved stories yet — post a story first, then pick it here for Highlights.</p>
          : <div className="story-highlight-scroll">{archivedStories.map(s => { const already = highlights.some(h => h.uid === user.uid && (h.sourceStoryId ? h.sourceStoryId === s.id : !!s.mediaUrl && (h.mediaUrl || "") === s.mediaUrl && (h.text || "") === (s.text || "").slice(0, 300))); const expired = !!s.expiresAt && s.expiresAt.toMillis() <= Date.now(); return <button type="button" key={s.id} className="story-highlight-chip" disabled={already} onClick={() => saveHighlight(s)} aria-label={`Add saved story to Highlights: ${s.text || "Story"}`}><Star size={12} aria-hidden="true" /> {(s.text || "Story").slice(0, 40)} · {fmtTime(s.createdAt)} IST{expired ? " · archived" : ""}{already ? " · ഇതിനകം Highlight-ൽ ഉണ്ട്" : ""}</button>; })}</div>)}
        </div>
        {statuses.length === 0 && <div className="empty-search"><p>{t.noStatus}</p><button className="profile-btn" onClick={() => document.getElementById("status-input")?.focus()}>{t.writeStatus}</button></div>}
        {viewableStories.length > 0 && <div className="story-mini-head"><strong>Stories</strong><span>Swipe sideways · tap a card to open</span></div>}
        {viewableStories.length > 0 && <div className="story-mini-scroll" aria-label="Stories, swipe sideways">
          {[...viewableStories].map(s => { const si = viewableStories.findIndex(x => x.id === s.id); const seen = s.uid !== user.uid && seenStories.has(s.id); return <article key={s.id} className={`story-mini-card${seen ? " story-mini-seen" : ""}`}>
 <button type="button" className="story-mini-open" onClick={() => setStoryView(si)} aria-label={`Open story by ${s.name}${seen ? " (seen)" : ""}`} title="Open story">
 <span className="story-mini-media">{s.mediaUrl ? <ResolvedMedia url={s.mediaUrl} alt="Story" thumb /> : <Avatar name={s.name || "User"} photo={visiblePhoto(s.uid, profiles.find(pr => pr.uid === s.uid)?.photoURL || (s.uid === user.uid ? myProfile?.photoURL || user.photoURL || undefined : undefined))} className="story-mini-avatar" />}</span>
 <strong>{s.uid === user.uid ? "Your story" : s.name}{seen ? <> · <Check size={11} aria-hidden="true" /> Seen</> : null}</strong>
 <span className="story-mini-text">{s.text || "Story"}</span>
 <small>{storyAgo(s.createdAt)} · {fmtTime(s.createdAt)} IST{s.closeOnly ? <> · <Lock size={11} aria-hidden="true" /> {audienceCountOf(s)} people only</> : null}</small>
 </button>
 <div className="story-mini-actions">
              {s.uid !== user.uid && <button type="button" onClick={() => setProfileView(s.uid)} title="Open public profile">Profile</button>}{s.uid !== user.uid && <button type="button" onClick={() => openDmByUid(s.uid, s.name)} title="Open DM">DM</button>}
              {s.uid === user.uid && <button type="button" onClick={() => { setStoryView(si); setStoryViewersOpen(true); void loadStoryViewers(s.id); }}><Eye size={14} /> Seen</button>}
              {s.uid === user.uid && <button type="button" onClick={() => saveHighlight(s)}><Star size={14} /> Highlight</button>}
              {s.uid === user.uid && db && <button type="button" aria-label="Delete my story" onClick={() => deleteStory(s)}><Trash2 size={14} /> Delete</button>}
 </div>
 </article>; })}
 </div>}
 </div></section>}

    {panel === "calls" && <section className="conversation-panel">
 <header className="conversation-header"><div className="contact-heading"><strong>{t.calls}</strong><span>{uiLang === "ml" ? "ഒരാളെ തൊട്ട് Voice / Video വിളിക്കൂ" : "Tap a person to call"}</span></div></header>
 <div className="panel-scroll calls-scroll" style={{ padding: 16, display: "grid", gap: 10, overflowY: "auto", alignContent: "start" }}>
 <div className="search-box" style={{ margin: 0 }}><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="വിളിക്കാൻ ആളെ തിരയൂ · Search people to call" aria-label="Search people to call" />{search && <button type="button" aria-label="Clear search" onClick={() => setSearch("")}><X size={16} /></button>}</div>
        {callState && <button type="button" className="conversation glass-row" onClick={() => setCallMin(false)}><span className="avatar green"><Phone size={19} /></span><span className="conversation-copy"><strong>{callState.peerName}</strong><span>{callState.video ? "Video" : "Voice"} · {callState.status} — തൊട്ട് കോൾ തുറക്കൂ</span></span></button>}
 <h3 style={{ margin: "8px 0 0" }}>ഇപ്പോൾ വിളിക്കൂ · Call now</h3>
        {visibleProfiles.length === 0 && <div className="empty-search"><p>{uiLang === "ml" ? "ആളുകളെ കിട്ടിയില്ല. സുഹൃത്ത് ഒരിക്കൽ login ചെയ്താൽ ഇവിടെ കാണും." : "No people found yet. Ask a friend to sign in once."}</p><button className="profile-btn" onClick={() => setSearch("")}>തിരച്ചിൽ മായ്ക്കൂ · Clear search</button></div>}
        {visibleProfiles.map(pr => <div key={pr.uid} className="call-person">
 <button type="button" className="conversation" style={{ flex: 1, minWidth: 0 }} onClick={() => setProfileView(pr.uid)} title="Open public profile" aria-label={`Open public profile: ${pr.displayName || "User"}`}><Avatar name={pr.displayName || "U"} photo={visiblePhoto(pr.uid, pr.photoURL)} className="avatar lavender" online={isOnline(pr, presenceNow)} /><span className="conversation-copy"><strong>{pr.displayName || "ROCK CHAT user"}<VerifiedBadge verified={pr.verified} /></strong><span>{pr.username ? `@${pr.username} · ` : ""}{lastSeenText(pr)}</span></span></button>
 <button type="button" className="call-action" aria-label={`Voice call ${pr.displayName || "user"}`} title="Voice call / വോയ്സ് കോൾ" disabled={!!callState} onClick={() => startCallTo(pr, false)}><Phone size={20} /><span>Voice</span></button>
 <button type="button" className="call-action" aria-label={`Video call ${pr.displayName || "user"}`} title="Video call / വീഡിയോ കോൾ" disabled={!!callState} onClick={() => startCallTo(pr, true)}><Video size={20} /><span>Video</span></button>
 </div>)}
 <h3 style={{ margin: "14px 0 0" }}>അടുത്തിടെ · Recent calls</h3>
        {callHistory.length === 0 && <div className="empty-search">{uiLang === "ml" ? "ഇതുവരെ കോൾ ചരിത്രമില്ല. മുകളിൽ നിന്ന് ആദ്യ കോൾ വിളിക്കൂ." : "No call history yet — make your first call above."}</div>}
        {callHistory.map(c => { const outgoing = c.caller === user.uid; const peerUid = outgoing ? c.callee : c.caller; const peer = profiles.find(x => x.uid === peerUid); const peerName = peer?.displayName || (outgoing ? "User" : c.callerName || "User"); return <div key={c.id} className="call-person">
 <button type="button" className="conversation" style={{ flex: 1, minWidth: 0 }} onClick={() => setProfileView(peerUid)} title="Open public profile" aria-label={`Open public profile: ${peerName}`}><Avatar name={peerName} photo={visiblePhoto(peerUid, peer?.photoURL)} className="avatar blue" online={isOnline(peer, presenceNow)} /><span className="conversation-copy"><strong>{peerName}<VerifiedBadge verified={peer?.verified} /></strong><span>{outgoing ? <span className="inline-icon" style={{ gap: 3 }}><ArrowUpRight size={13} aria-hidden="true" /> വിളിച്ചു · Outgoing</span> : <span className="inline-icon" style={{ gap: 3 }}><ArrowDownLeft size={13} aria-hidden="true" /> വന്നു · Incoming</span>} · {c.video ? "Video" : "Voice"}{c.status ? ` · ${c.status}` : ""}{c.createdAt ? ` · ${fmtTime(c.createdAt)}` : ""}</span></span></button>
 <button type="button" className="call-action" aria-label={`Call back ${peerName}`} title="വീണ്ടും വിളിക്കൂ · Call back" disabled={!!callState || !peer} onClick={() => peer && startCallTo(peer, !!c.video)}>{c.video ? <Video size={20} /> : <Phone size={20} />}<span>വീണ്ടും</span></button>
 </div>; })}
 <p style={{ color: "var(--muted)", fontSize: 12.5, lineHeight: 1.6, margin: 0 }}>{uiLang === "ml" ? "Group call: ഗ്രൂപ്പ് ചാറ്റ് തുറന്ന് മുകളിലെ group-call button ഉപയോഗിക്കൂ (6 പേർ വരെ, free). ചില VPN/NAT network-ൽ call media-ക്ക് TURN വേണ്ടിവരാം." : "Group call: open a group chat and tap the group-call button at the top (up to 6 people, free). Some VPN/NAT networks may need TURN for call media."}</p>
 </div></section>}

    {panel === "contacts" && <section className="conversation-panel">
 <header className="conversation-header"><div className="contact-heading"><strong>{t.contacts}</strong><span>{visibleProfiles.length} ആളുകൾ · {profiles.filter(p=>isOnline(p, presenceNow)).length} online · ഒരാളെ തൊടൂ = profile</span></div></header>
 <div className="panel-scroll" style={{ padding: 16, display: "grid", gap: 10, overflowY: "auto", alignContent: "start" }}>
 <div className="contacts-quick"><button type="button" className="contacts-quick-btn primary" onClick={() => document.getElementById("create-group")?.scrollIntoView({behavior:"smooth",block:"start"})}><Users size={18} aria-hidden="true" /><span>ഗ്രൂപ്പ് ഉണ്ടാക്കൂ</span><small>New group</small></button><button type="button" className="contacts-quick-btn" onClick={() => document.getElementById("create-channel")?.scrollIntoView({behavior:"smooth",block:"start"})}><Megaphone size={18} aria-hidden="true" /><span>ചാനൽ</span><small>Channel</small></button><button type="button" className="contacts-quick-btn" onClick={() => setPanel("ai")}><Bot size={18} aria-hidden="true" /><span>ROCK AI</span><small>Chat · Image</small></button><button type="button" className="contacts-quick-btn" onClick={() => document.getElementById("broadcast-lists")?.scrollIntoView({behavior:"smooth",block:"start"})}><Send size={18} aria-hidden="true" /><span>{t.broadcast}</span><small>{broadcastLists.length} {uiLang === "ml" ? "ലിസ്റ്റുകൾ" : "lists"}</small></button></div>
 <div id="broadcast-lists" className="group-create-card">
 <h3 className="inline-icon"><Send size={17} aria-hidden="true" /> {t.broadcast}</h3>
 <p className="group-hint">{uiLang === "ml" ? `ഒരു സന്ദേശം ലിസ്റ്റിലെ എല്ലാവർക്കും പ്രത്യേകം DM ആയി പോകും — ഗ്രൂപ്പ് അല്ല. ഓരോ DM-ഉം end-to-end encrypted ആണ്, മറുപടികൾ ഓരോരുത്തരുടെയും DM-ൽ വരും. ഒരു ലിസ്റ്റിൽ പരമാവധി ${BROADCAST_MAX_MEMBERS} പേർ, ആകെ പരമാവധി ${BROADCAST_MAX_LISTS} ലിസ്റ്റുകൾ. ലിസ്റ്റ് നിങ്ങൾക്ക് മാത്രം കാണാം.` : `One message goes to everyone in the list as a separate DM — not a group. Each DM is end-to-end encrypted and replies stay in each person's DM. Maximum ${BROADCAST_MAX_MEMBERS} people per list, ${BROADCAST_MAX_LISTS} lists in total. Only you can see your lists.`}</p>
 {broadcastLoadError && <p className="group-hint" role="alert">{uiLang === "ml" ? "ബ്രോഡ്കാസ്റ്റ് ലിസ്റ്റുകൾ load ആയില്ല — പുതിയ Firestore rules Firebase-ൽ publish ചെയ്ത ശേഷം വീണ്ടും തുറക്കൂ." : "Broadcast lists could not load — publish the new Firestore rules in Firebase, then reopen."}</p>}
 {broadcastLists.map(list => <div key={list.id} style={{ display: "grid", gap: 6, padding: "10px 0", borderTop: "1px solid var(--border, rgba(127,127,127,.25))" }}>
  <strong>{list.name} <small style={{ color: "var(--muted)", fontWeight: 600 }}>({list.memberUids.length}/{BROADCAST_MAX_MEMBERS})</small></strong>
  <span style={{ color: "var(--muted)", fontSize: 13 }}>{list.memberUids.map(uid => profiles.find(x => x.uid === uid)?.displayName || "ROCK CHAT user").join(", ") || (uiLang === "ml" ? "ആരുമില്ല" : "No members")}</span>
  <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
   <button type="button" className="profile-btn inline-icon" onClick={() => { setBroadcastTargetId(list.id); document.getElementById("broadcast-message")?.focus(); }}><Send size={14} aria-hidden="true" /> {t.broadcastSend}</button>
   <button type="button" className="profile-btn inline-icon" onClick={() => startBroadcastEdit(list)}><Pencil size={14} aria-hidden="true" /> {uiLang === "ml" ? "തിരുത്തൂ" : "Edit"}</button>
   <button type="button" className="profile-btn inline-icon" onClick={() => deleteBroadcastList(list)}><Trash2 size={14} aria-hidden="true" /> {uiLang === "ml" ? "ഡിലീറ്റ്" : "Delete"}</button>
  </span>
 </div>)}
 {broadcastLists.length === 0 && !broadcastLoadError && <p className="group-hint">{uiLang === "ml" ? "ബ്രോഡ്കാസ്റ്റ് ലിസ്റ്റ് ഒന്നുമില്ല. ആദ്യത്തെ ലിസ്റ്റ് ഉണ്ടാക്കൂ." : "No broadcast lists yet. Create your first list."}</p>}
 {!broadcastFormOpen && <button type="button" className="send-btn group-create-btn" disabled={broadcastLists.length >= BROADCAST_MAX_LISTS} onClick={() => startBroadcastEdit(null)}><Plus size={18} aria-hidden="true" /> {t.broadcastNew}</button>}
 {broadcastFormOpen && <div style={{ display: "grid", gap: 8 }}>
  <label className="group-field">{uiLang === "ml" ? "ലിസ്റ്റ് പേര്" : "List name"} *<small>{broadcastName.length}/60</small></label>
  <input value={broadcastName} onChange={e => setBroadcastName(e.target.value)} placeholder={uiLang === "ml" ? "ഉദാ: കുടുംബം, ക്ലാസ്" : "e.g. Family, Class"} aria-label={uiLang === "ml" ? "ബ്രോഡ്കാസ്റ്റ് ലിസ്റ്റ് പേര്" : "Broadcast list name"} maxLength={60} />
  <input value={broadcastSearch} onChange={e => setBroadcastSearch(e.target.value)} placeholder={uiLang === "ml" ? "പേര് / @username തിരയൂ" : "Search name / @username"} aria-label={uiLang === "ml" ? "ബ്രോഡ്കാസ്റ്റിന് ആളെ തിരയൂ" : "Search people for broadcast"} style={{ width: "100%", minHeight: 44, borderRadius: 12, padding: "0 12px" }} />
  <div className="group-members-head"><strong>{uiLang === "ml" ? "ആളുകളെ തിരഞ്ഞെടുക്കൂ" : "Select people"}</strong><span>{broadcastSel.size}/{BROADCAST_MAX_MEMBERS} {uiLang === "ml" ? "തിരഞ്ഞെടുത്തു" : "selected"}</span>{broadcastSel.size > 0 && <button type="button" onClick={() => setBroadcastSel(new Set())}>{uiLang === "ml" ? "മായ്ക്കൂ" : "Clear"}</button>}</div>
  {broadcastSel.size > 0 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{[...broadcastSel].map(uid => { const bp = profiles.find(x => x.uid === uid); return <button type="button" key={uid} className="group-sel-chip" onClick={() => toggleBroadcastMember(uid)} aria-label={`${uiLang === "ml" ? "നീക്കൂ" : "Remove"} ${bp?.displayName || "member"}`}><span>{bp?.displayName || "ROCK CHAT user"}{bp?.deactivated ? " (deactivated)" : ""}{blocked.has(uid) ? " (blocked)" : ""}</span><X size={13} aria-hidden="true" /></button>; })}</div>}
  <div className="group-member-grid">
   {profiles.filter(pr => !pr.deactivated && `${pr.displayName || ""} @${pr.username || ""}`.toLowerCase().includes(broadcastSearch.trim().toLowerCase())).map(pr => { const isBlocked = blocked.has(pr.uid); const selected = broadcastSel.has(pr.uid); return <button type="button" key={pr.uid} aria-pressed={selected} disabled={isBlocked && !selected} className={`group-member-chip ${selected ? "selected" : ""}`} onClick={() => toggleBroadcastMember(pr.uid)}><Avatar name={pr.displayName || "U"} photo={visiblePhoto(pr.uid, pr.photoURL)} className="avatar lavender group-member-avatar" online={isOnline(pr, presenceNow)} /><span>{pr.displayName || "ROCK CHAT user"}{pr.username ? ` @${pr.username}` : ""}{isBlocked ? " · blocked" : ""}{pr.accountPrivacy === "private" ? " · private" : ""}</span></button>; })}
  </div>
  {profiles.filter(pr => !pr.deactivated && `${pr.displayName || ""} @${pr.username || ""}`.toLowerCase().includes(broadcastSearch.trim().toLowerCase())).length === 0 && <p className="group-hint">{uiLang === "ml" ? "ആളുകളെ കിട്ടിയില്ല — തിരച്ചിൽ മായ്ക്കൂ, അല്ലെങ്കിൽ സുഹൃത്തിനോട് ഒരിക്കൽ login ചെയ്യാൻ പറയൂ." : "No people match — clear the search, or ask a friend to sign in once."}</p>}
  <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
   <button type="button" className="send-btn" style={{ width: "auto", padding: "0 16px", fontWeight: 800 }} disabled={!broadcastName.trim() || broadcastSel.size === 0} onClick={saveBroadcastList}>{broadcastEditId ? (uiLang === "ml" ? "മാറ്റങ്ങൾ സേവ് ചെയ്യൂ" : "Save changes") : t.broadcastNew}</button>
   <button type="button" className="profile-btn" onClick={() => { setBroadcastFormOpen(false); setBroadcastEditId(null); }}>{uiLang === "ml" ? "റദ്ദാക്കൂ" : "Cancel"}</button>
  </span>
 </div>}
 {broadcastLists.length > 0 && <div style={{ display: "grid", gap: 8, paddingTop: 10, borderTop: "1px solid var(--border, rgba(127,127,127,.25))" }}>
  <label className="group-field" htmlFor="broadcast-list-select">{uiLang === "ml" ? "ഏത് ലിസ്റ്റിലേക്ക് അയക്കണം?" : "Send to which list?"}</label>
  <select id="broadcast-list-select" value={broadcastTargetId || broadcastLists[0].id} onChange={e => setBroadcastTargetId(e.target.value)} style={{ minHeight: 44, borderRadius: 12, padding: "0 12px" }}>
   {broadcastLists.map(list => <option key={list.id} value={list.id}>{list.name} ({list.memberUids.length})</option>)}
  </select>
  <label className="group-field" htmlFor="broadcast-message">{uiLang === "ml" ? "സന്ദേശം" : "Message"}<small>{broadcastText.length}/2000</small></label>
  <textarea id="broadcast-message" value={broadcastText} onChange={e => setBroadcastText(e.target.value.slice(0, 2000))} rows={3} maxLength={2000} placeholder={uiLang === "ml" ? "എല്ലാവർക്കും DM ആയി പോകുന്ന സന്ദേശം എഴുതൂ" : "Write the message sent as a DM to each person"} style={{ borderRadius: 12, padding: 12 }} />
  <button type="button" className="send-btn group-create-btn" disabled={broadcastBusy || !broadcastText.trim()} onClick={sendBroadcast}><Send size={18} aria-hidden="true" /> {broadcastBusy ? (uiLang === "ml" ? "അയക്കുന്നു…" : "Sending…") : t.broadcastSend}</button>
  {broadcastResults.length > 0 && <div aria-live="polite" style={{ display: "grid", gap: 4 }}>
   <strong>{uiLang === "ml" ? "ഫലം" : "Result"}: {broadcastResults.filter(r => r.status === "sent").length} {uiLang === "ml" ? "അയച്ചു" : "sent"} · {broadcastResults.filter(r => r.status === "skipped").length} {uiLang === "ml" ? "ഒഴിവാക്കി" : "skipped"} · {broadcastResults.filter(r => r.status === "failed").length} {uiLang === "ml" ? "പരാജയപ്പെട്ടു" : "failed"}</strong>
   {broadcastResults.map(r => <span key={r.uid} style={{ fontSize: 13, color: "var(--muted)" }}>{r.status === "sent" ? "✓" : r.status === "skipped" ? "–" : "✕"} {r.name} — {r.reason}</span>)}
  </div>}
 </div>}
 </div>
 {onlineNowSection}
 <div className="contacts-quick"><button type="button" className="contacts-quick-btn primary" onClick={() => document.getElementById("create-group")?.scrollIntoView({behavior:"smooth",block:"start"})}><Users size={18} aria-hidden="true" /><span>ഗ്രൂപ്പ് ഉണ്ടാക്കൂ</span><small>New group</small></button><button type="button" className="contacts-quick-btn" onClick={() => document.getElementById("create-channel")?.scrollIntoView({behavior:"smooth",block:"start"})}><Megaphone size={18} aria-hidden="true" /><span>ചാനൽ</span><small>Channel</small></button><button type="button" className="contacts-quick-btn" onClick={() => setPanel("ai")}><Bot size={18} aria-hidden="true" /><span>ROCK AI</span><small>Chat · Image</small></button></div>
 <section className="invite-card" aria-label="Find friends privacy">
 <h3 className="inline-icon"><Lock size={16} aria-hidden="true" /> Find friends · സുഹൃത്തുക്കളെ കണ്ടെത്തൂ</h3>
 <p>ROCK CHAT നിങ്ങളുടെ phone contacts upload ചെയ്യുകയോ സൂക്ഷിക്കുകയോ ഇല്ല. Phone number വെച്ച് ആളെ കണ്ടെത്തുന്ന സംവിധാനവും ഇല്ല — profile-ൽ phone number ഇല്ല. സുഹൃത്തിനെ കണ്ടെത്താൻ അവരുടെ <strong>@username</strong> താഴെ search ചെയ്യൂ, അല്ലെങ്കിൽ invite link അയക്കൂ.</p>
 <p>ROCK CHAT does not upload or store your phone contacts, and there is no phone-number matching. Find people by @username or invite link.</p>
 </section>
 {inviteCard}
 <div className="search-box contacts-search"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="പേര് / @username തിരയൂ · Search" aria-label="Search contacts" />{search && <button type="button" aria-label="Clear search" onClick={() => setSearch("")}><X size={16} /></button>}</div>
 <button className="conversation" onClick={() => setPanel("ai")}><RockAiAvatar size={44} /><span className="conversation-copy"><strong>ROCK AI</strong><span>ചാറ്റ് · ചിത്രം / Chat · Image — എന്തും ചോദിക്കൂ</span></span></button>
 <button className="conversation" onClick={() => { setRoom(lobby); setPanel("chats"); }}><Avatar name="ROCK CHAT Lobby" photo="/lobby.svg" className="avatar blue" /><span className="conversation-copy"><strong>ROCK CHAT Lobby</strong><span>{t.everyoneSignedIn}</span></span></button>
 <button className="conversation" onClick={openSaved}><span className="avatar blue"><Star size={19} /></span><span className="conversation-copy"><strong>{t.savedMessages}</strong><span>{t.privateNotes}</span></span></button>
 <h3 id="create-channel" className="contacts-section-title inline-icon"><Megaphone size={16} aria-hidden="true" /> {t.channels} · ചാനലുകൾ ({channels.length})</h3><p style={{ color: "var(--muted)", fontSize: 13, margin: 0 }}>ചാനൽ തൊട്ടാൽ സന്ദേശങ്ങൾ കാണാം. Join ചെയ്താൽ അംഗമാകും.</p>
 <div style={{ display: "flex", gap: 8 }}><input value={channelTitle} onChange={e => setChannelTitle(e.target.value)} placeholder={t.channelName} aria-label={t.channelName} maxLength={80} style={{ flex: 1 }} />
 <button className="send-btn" style={{ width: "auto", padding: "0 14px", fontWeight: 800 }} onClick={createChannel}>{t.createChannel}</button></div>
        {channels.map(c => <div key={c.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
 <button className="conversation" style={{ flex: 1 }} onClick={() => { setRoom({ ...c, title: roomTitle(c) }); setPanel("chats"); }}><span className="avatar orange"><LayoutGrid size={19} /></span><span className="conversation-copy"><strong>{c.title}</strong><span>{c.members.length}{" "}{c.members.length === 1 ? "subscriber" : "subscribers"}{c.lastMessage ? ` · ${c.lastMessage}` : ""}</span></span></button>
          {!c.members.includes(user.uid) && <button onClick={() => joinRoom(c)}>Join</button>}
 </div>)}
 <h3 className="contacts-section-title inline-icon"><Bot size={16} aria-hidden="true" /> Bots</h3>
 <button className="conversation" onClick={() => setPanel("ai")}><RockAiAvatar size={44} /><span className="conversation-copy"><strong>ROCK AI Bot</strong><span>Chat · Image / ചാറ്റ് · ചിത്രം</span></span></button>
 <p style={{ color: "var(--muted)", fontSize: 12, margin: 0 }}>Third-party bots: no bot API yet — not faked. A BotFather-style token API is a future server step.</p>
 <h3 className="contacts-section-title inline-icon"><Users size={16} aria-hidden="true" /> Public groups · പൊതു ഗ്രൂപ്പുകൾ ({publicGroups.length})</h3>
 <p className="group-hint">Public group ആർക്കും കണ്ടെത്തി നേരിട്ട് join ചെയ്യാം. Private group ഇവിടെ കാണില്ല; invite link വഴി request അയക്കണം, admin approve ചെയ്യണം.</p>
 {inviteGroupId && (() => { const pub = publicGroups.find(g => g.id === inviteGroupId); const member = !!pub && pub.members.includes(user.uid); return <div className="invite-card"><strong>Group invite</strong>{pub ? <><p>{pub.title} — Public group ആണ്, നേരിട്ട് join ചെയ്യാം.</p>{member ? <button type="button" className="profile-btn profile-btn-primary" onClick={() => { setRoom({ ...pub, title: roomTitle(pub) }); setPanel("chats"); }}>Group തുറക്കൂ · Open group</button> : <button type="button" className="profile-btn profile-btn-primary" onClick={() => joinRoom(pub)}>Join ചെയ്യൂ · Join group</button>}</> : <><p>Private group ആണെങ്കിൽ join request അയക്കൂ. Admin approve ചെയ്താൽ group തുറക്കും.</p><button type="button" className="profile-btn profile-btn-primary" disabled={requestedGroups.has(inviteGroupId)} onClick={() => requestGroupJoin(inviteGroupId)}>{requestedGroups.has(inviteGroupId) ? "Request അയച്ചു · Requested" : "Join request അയക്കൂ · Request to join"}</button></>}</div>; })()}
 {publicGroups.length === 0 && <p className="group-hint">Public groups ഇല്ല. / No public groups yet.</p>}
 {publicGroups.map(g => <div key={g.id} style={{ display: "flex", gap: 8, alignItems: "center" }}><button className="conversation" style={{ flex: 1 }} onClick={() => { if (g.members.includes(user.uid)) { setRoom({ ...g, title: roomTitle(g) }); setPanel("chats"); } }}><Avatar name={g.title} photo={g.photoURL || undefined} className="avatar blue" /><span className="conversation-copy"><strong>{g.title}</strong><span>Public · {g.members.length} members{g.description ? ` · ${g.description}` : ""}</span></span></button>{g.members.includes(user.uid) ? <span>Joined</span> : <button type="button" onClick={() => joinRoom(g)}>Join</button>}</div>)}
 <div id="create-group" className="group-create-card">
 <h3 className="inline-icon"><Users size={17} aria-hidden="true" /> ഗ്രൂപ്പ് ഉണ്ടാക്കൂ <small>New group</small></h3>
 <p className="group-steps"><b>1</b> പേര് എഴുതൂ <ArrowRight size={12} aria-hidden="true" /> <b>2</b> ആളുകളെ തിരഞ്ഞെടുക്കൂ <ArrowRight size={12} aria-hidden="true" /> <b>3</b> Create തൊടൂ</p>
 <label className="group-field">ഗ്രൂപ്പ് പേര് · Group name *<small>{groupTitle.length}/80</small></label>
 <input value={groupTitle} onChange={e => setGroupTitle(e.target.value)} placeholder="ഗ്രൂപ്പ് പേര് · Group name" aria-label="Group name" maxLength={80} />
 <label className="group-field">വിവരണം · Description <small>optional · {groupDesc.length}/300</small></label><input value={groupDesc} onChange={e => setGroupDesc(e.target.value)} placeholder="ഗ്രൂപ്പ് എന്തിനാണ്? · What is this group for?" aria-label="Group description" maxLength={300} />
 <label className="group-field">Group visibility · ആർക്കൊക്കെ join ചെയ്യാം<select aria-label="Group visibility" value={groupVisibility} onChange={e => setGroupVisibility(e.target.value as "public" | "private")} style={{ width: "100%", minHeight: 48, marginTop: 6 }}><option value="private">Private — invite link + admin approval</option><option value="public">Public — discoverable, anyone can join</option></select></label>
 <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><Avatar name={groupTitle || "Group"} photo={groupPhotoPreview || undefined} className="avatar blue" /><input ref={groupPhotoRef} type="file" accept="image/*" style={{ display: "none" }} aria-label="Group photo" onChange={e => pickGroupPhoto(e.target.files?.[0] || null)} /><button type="button" className="profile-btn inline-icon" onClick={() => groupPhotoRef.current?.click()}><Camera size={15} aria-hidden="true" /> ഗ്രൂപ്പ് ഫോട്ടോ · Group photo{groupPhotoFile ? ` — ${groupPhotoFile.name.slice(0, 30)}` : ""}</button>{groupPhotoFile && <button type="button" onClick={() => { pickGroupPhoto(null); if (groupPhotoRef.current) groupPhotoRef.current.value = ""; }}>ഫോട്ടോ നീക്കൂ · Remove photo</button>}</div>
 <input value={groupSearch} onChange={e => setGroupSearch(e.target.value)} placeholder="പേര് / @username തിരയൂ · Search people" aria-label="Search people to add to group" style={{ width: "100%", minHeight: 44, borderRadius: 12, padding: "0 12px" }} />
        {groupSel.size > 0 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{[...groupSel].map(uid => { const gp = profiles.find(x => x.uid === uid); return <button type="button" key={uid} className="group-sel-chip" onClick={() => setGroupSel(prev => { const n = new Set(prev); n.delete(uid); return n; })} aria-label={`Remove ${gp?.displayName || "member"}`}><span>{gp?.displayName || "User"}</span><X size={13} aria-hidden="true" /></button>; })}</div>}
 <div className="group-members-head"><strong>ആളുകളെ തിരഞ്ഞെടുക്കൂ · Select members</strong><span>{groupSel.size} selected</span>{groupSel.size>0 && <button type="button" onClick={() => setGroupSel(new Set())}>Clear</button>}{visibleProfiles.length>0 && <button type="button" onClick={() => setGroupSel(prev => new Set([...prev, ...visibleProfiles.map(p=>p.uid)]))}>എല്ലാവരും · All shown</button>}</div>
        {profiles.filter(pr => `${pr.displayName || ""} @${pr.username || ""}`.toLowerCase().includes(groupSearch.trim().toLowerCase())).length===0 && <p className="group-hint">ആളുകളെ കിട്ടിയില്ല — search മായ്ക്കൂ. No people match the search.</p>}
 <div className="group-member-grid">
          {profiles.filter(pr => `${pr.displayName || ""} @${pr.username || ""}`.toLowerCase().includes(groupSearch.trim().toLowerCase())).map(p => <button type="button" key={p.uid} aria-pressed={groupSel.has(p.uid)} className={`group-member-chip ${groupSel.has(p.uid)?"selected":""}`} onClick={() => setGroupSel(prev => { const n = new Set(prev); if (n.has(p.uid)) n.delete(p.uid); else n.add(p.uid); return n; })}><Avatar name={p.displayName || "U"} photo={visiblePhoto(p.uid, p.photoURL)} className="avatar lavender group-member-avatar" online={isOnline(p, presenceNow)} /><span>{p.displayName || "User"}{p.username?` @${p.username}`:""}</span><b>{groupSel.has(p.uid) ? <Check size={13} aria-hidden="true" /> : <Plus size={13} aria-hidden="true" />}</b></button>)}
 </div>
 <button className="send-btn group-create-btn" disabled={!groupTitle.trim() || groupSel.size===0} onClick={createGroup}><Users size={18} /> ഗ്രൂപ്പ് ഉണ്ടാക്കൂ · Create group ({groupSel.size})</button>
        {(!groupTitle.trim() || groupSel.size===0) && <p className="group-hint">{!groupTitle.trim() ? "ആദ്യം ഗ്രൂപ്പ് പേര് എഴുതൂ · Write a group name first" : "ഒരാളെയെങ്കിലും തിരഞ്ഞെടുക്കൂ · Select at least one person"}</p>}
 </div>
 {(() => { const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(5); const todays = profiles.filter(pr => pr.showBirthday && pr.birthdayPublic === today && !pr.deactivated); return todays.length ? <section className="invite-card" aria-label="Birthdays today"><h3 className="inline-icon"><Cake size={16} aria-hidden="true" /> ഇന്ന് birthday!</h3><p>{todays.map(pr => pr.displayName || "User").join(", ")} — profile തൊട്ട് ആശംസ അയക്കൂ.</p><span className="invite-share-row">{todays.map(pr => <button key={pr.uid} type="button" className="profile-btn" onClick={() => setProfileView(pr.uid)}>{pr.displayName || "User"}</button>)}</span></section> : null; })()}
 <h3 className="contacts-section-title inline-icon"><Users size={16} aria-hidden="true" /> {t.people} · ആളുകൾ ({visibleProfiles.length}) · online ആദ്യം</h3><p className="group-hint inline-icon" style={{ flexWrap: "wrap", gap: 6 }}>പേര് തൊടൂ = public profile · Message = private chat · <Phone size={12} aria-hidden="true" /> voice · <Video size={12} aria-hidden="true" /> video · പച്ച = online</p>
        {visibleProfiles.length === 0 && <div className="empty-search">{uiLang === "ml" ? "ആളുകളെ കിട്ടിയില്ല. പേര്/@username ശരിയാണോ എന്ന് നോക്കൂ, അല്ലെങ്കിൽ സുഹൃത്തിനോട് ഒരിക്കൽ login ചെയ്യാൻ പറയൂ — അപ്പോൾ ഇവിടെ കാണും." : "No people found. Check the name/@username, or ask a friend to sign in once."}</div>}
        {visibleProfiles.map(p => <div key={p.uid} className="contact-person-card">
 <button className="conversation" style={{ flex: "1 1 220px", minWidth: 0 }} onClick={() => setProfileView(p.uid)} title="Open public profile" aria-label={`Open public profile: ${p.displayName || "User"}`}><Avatar name={p.displayName || "U"} photo={visiblePhoto(p.uid, p.photoURL)} className="avatar lavender" online={isOnline(p, presenceNow)} frame={p.frame} /><span className="conversation-copy"><strong>{p.displayName || "ROCK CHAT user"}<VerifiedBadge verified={p.verified} /></strong><span>{p.username ? `@${p.username} · ` : ""}{lastSeenText(p)}{p.accountPrivacy === "private" ? " · Private account" : ""}{p.bio && canSeeFullProfile(p.uid) ? ` · ${p.bio}` : ""}</span></span></button>
 <button className="contact-mini-btn inline-icon" onClick={() => startDm(p)} title="Message / DM"><MessageCircle size={13} aria-hidden="true" /> Message</button><button type="button" className="call-action" aria-label={`Voice call ${p.displayName || "user"}`} title="Voice call" disabled={!!callState} onClick={() => startCallTo(p, false)}><Phone size={19} /><span>Voice</span></button><button type="button" className="call-action" aria-label={`Video call ${p.displayName || "user"}`} title="Video call" disabled={!!callState} onClick={() => startCallTo(p, true)}><Video size={19} /><span>Video</span></button><button className="contact-mini-btn" onClick={() => toggleFollow(p.uid)}>{(myProfile?.following || []).includes(p.uid) ? "Following · പിന്തുടരുന്നു" : "Follow · പിന്തുടരൂ"}</button>
 <button className="contact-mini-btn inline-icon" onClick={() => toggleCloseFriend(p.uid)} title="Close friends / അടുത്ത സുഹൃത്ത്"><Star size={13} fill={(myProfile?.closeFriends || []).includes(p.uid) ? "currentColor" : "none"} aria-hidden="true" /> അടുത്ത സുഹൃത്ത്</button>
 <button className="contact-mini-btn inline-icon" aria-pressed={mutedUsers.has(p.uid)} onClick={() => toggleMuteUser(p.uid)} title="Mute / നിശബ്ദമാക്കൂ"><VolumeX size={13} aria-hidden="true" /> {mutedUsers.has(p.uid) ? "Unmute" : "Mute"}</button>
 <button className="contact-mini-btn inline-icon" onClick={() => reportUser(p.uid)} title="Report user / റിപ്പോർട്ട് ചെയ്യൂ"><Flag size={13} aria-hidden="true" /> Report · റിപ്പോർട്ട്</button>
 <button className="contact-mini-btn" aria-label={blocked.has(p.uid) ? "Unblock" : "Block"} onClick={() => toggleBlock(p.uid, !blocked.has(p.uid))}><Ban size={14} aria-hidden="true" /> {blocked.has(p.uid) ? "Unblock · തടസ്സം നീക്കൂ" : "Block · തടയൂ"}</button>
 </div>)}
 </div></section>}

    {panel === "settings" && <section className="conversation-panel">
 <header className="conversation-header"><div className="contact-heading"><strong>{t.settings}</strong><span className="settings-sub"><span>{uiLang === "ml" ? "പ്രൊഫൈൽ ഇവിടെ മാറ്റാം" : "Your profile is inside Settings"}</span><span className="settings-chip">{myProfile?.accountPrivacy === "private" ? "Private account · സ്വകാര്യ അക്കൗണ്ട്" : "Public account · പൊതു അക്കൗണ്ട്"}</span></span></div></header>
 <div className="profile-page">
 <button type="button" className="profile-btn" style={{ minHeight: 44, margin: "0 0 10px" }} onClick={() => setPanel("support")}><LifeBuoy size={16} /> Team Support — {uiLang === "ml" ? "സഹായം ചോദിക്കൂ" : "Ask for help"}</button>
 <div className="profile-cover" aria-label="Cover photo">{(formCover || myProfile?.coverURL) ? <ResolvedMedia url={formCover || myProfile?.coverURL || ""} alt="Cover" /> : <span className="profile-cover-empty">Cover photo ഇല്ല — താഴെ My profile-ൽ ചേർക്കാം</span>}</div>
 <div className="profile-hero">
 <button type="button" className="profile-pic-btn" aria-label="View my profile photo large / ഫോട്ടോ വലുതായി കാണൂ" onClick={() => { const u = formPhoto || myProfile?.photoURL || user.photoURL || ""; if (u) setPhotoView({ url: u, name: myName() }); }}><Avatar name={myName()} photo={formPhoto || user.photoURL || undefined} className="story-ring profile-ring" frame={myProfile?.frame} /></button>
 <strong className="profile-name">{myName()}<VerifiedBadge verified={myProfile?.verified} /></strong><span className="profile-handle">{myProfile?.username ? `@${myProfile.username}` : "Google account · Gmail മറച്ചിരിക്കുന്നു / hidden"}</span>{myProfile?.bio && <span className="profile-bio">{myProfile.bio}</span>}
 <div className="profile-progress" role="progressbar" aria-valuenow={profilePct} aria-valuemin={0} aria-valuemax={100} aria-label="Profile completeness"><i style={{ width: `${profilePct}%` }} /></div>
 <span>{t.profile} {profilePct}% {t.complete}</span>
 <div className="profile-stats" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(88px,1fr))" }}><span><strong>{personalRooms.length}</strong>{t.personalChats}</span><span><strong>{myStories}</strong>{t.stories}</span><span><strong>{myPosts}</strong>{t.posts}</span><span><strong>{(myProfile?.following || []).length}</strong>Following · സുഹൃത്തുക്കൾ</span><span><strong>{(myProfile?.closeFriends || []).length}</strong>Close friends</span><span><strong>{profileViewsCount === null ? "—" : profileViewsCount}</strong>Profile views · നിങ്ങൾക്ക് മാത്രം</span></div>
 <div className="rock-points"><strong className="inline-icon"><Star size={16} aria-hidden="true" /> {rockPoints} ROCK points</strong><small>Posts {myPosts} × 10 + likes received {likesReceived} × 2 + stories {myStories} × 5. Points മാത്രം — redeem/reward ഇല്ല.</small></div><button type="button" className="profile-btn inline-icon" style={{ minHeight: 44 }} onClick={() => setProfileView(user.uid)}><UserIcon size={15} aria-hidden="true" /> എന്റെ public profile കാണൂ · View my public profile</button>
 </div>
 <nav className="settings-categories" aria-label={uiLang === "ml" ? "സെറ്റിംഗ്സ് വിഭാഗങ്ങൾ" : "Settings categories"}>
 {([
  { id: "settings-profile", Icon: UserIcon, title: uiLang === "ml" ? "പ്രൊഫൈൽ" : "Profile", preview: `${myProfile?.username ? `@${myProfile.username}` : (uiLang === "ml" ? "Username ഇല്ല" : "No username")} · ${profilePct}% ${t.complete}` },
  { id: "settings-privacy", Icon: ShieldCheck, title: uiLang === "ml" ? "സ്വകാര്യതയും സുരക്ഷയും" : "Privacy & safety", preview: myProfile?.accountPrivacy === "private" ? (uiLang === "ml" ? "സ്വകാര്യ അക്കൗണ്ട്" : "Private account") : (uiLang === "ml" ? "പൊതു അക്കൗണ്ട്" : "Public account") },
  { id: "settings-appearance", Icon: Palette, title: uiLang === "ml" ? "രൂപവും ഭാഷയും" : "Appearance & language", preview: `${activeThemePreset.name} · ${themeMode === "system" ? t.system : themeMode === "dark" ? t.dark : t.light} · ${UI_LANGS.find(l => l.code === uiLang)?.label || uiLang}` },
  { id: "settings-notifications", Icon: Bell, title: uiLang === "ml" ? "അറിയിപ്പുകൾ" : "Notifications", preview: notifications.some(n => !n.read) ? `${notifications.filter(n => !n.read).length} ${uiLang === "ml" ? "പുതിയ അറിയിപ്പുകൾ" : "new"}` : (uiLang === "ml" ? "പുതിയ അറിയിപ്പില്ല" : "No new notifications") },
  { id: "settings-people", Icon: Users, title: uiLang === "ml" ? "ആളുകളും ഉള്ളടക്കവും" : "People & content", preview: `${myFollowers.length} followers · ${(myProfile?.following || []).length} following` },
  { id: "settings-app", Icon: Smartphone, title: uiLang === "ml" ? "ആപ്പും അക്കൗണ്ടും" : "App & account", preview: `v${APP_VERSION} · ${devices.length} ${uiLang === "ml" ? "devices ബന്ധിപ്പിച്ചിരിക്കുന്നു" : "linked devices"}` },
 ] as const).map(({ id, Icon, title, preview }) => (
  <button key={id} type="button" className="settings-category-card" onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
   <span className="settings-category-icon"><Icon size={20} aria-hidden="true" /></span>
   <span className="settings-category-copy"><strong>{title}</strong><small>{preview}</small></span>
   <ChevronRight size={18} aria-hidden="true" className="settings-category-chevron" />
  </button>
 ))}
 </nav>
 <section className="profile-section" id="settings-profile"><h3 className="inline-icon"><UserIcon size={16} aria-hidden="true" /> {uiLang === "ml" ? "എന്റെ പ്രൊഫൈൽ" : "My profile"}</h3><p className="profile-note">{uiLang === "ml" ? "ഫോട്ടോ, പേര്, @username, bio/status എല്ലാം ഇവിടെ മാറ്റാം." : "Change your photo, name, @username and bio here."}</p><label>{t.displayName}<input aria-label="Display name" value={formName} onChange={e => setFormName(e.target.value)} maxLength={80} /></label>
 <label>{t.username}<span style={{ display: "flex", gap: 8 }}><input aria-label="Username" value={formUsername} onChange={e => setFormUsername(e.target.value)} placeholder="your_username" maxLength={30} style={{ flex: 1 }} /><button className="profile-btn" onClick={saveUsername}>{t.setUsername}</button></span></label>
 <label>{t.photoUrl}<input aria-label="Photo URL" value={formPhoto} onChange={e => setFormPhoto(e.target.value)} placeholder="https://…" /></label>
 <input ref={photoRef} type="file" accept="image/*" style={{ display: "none" }} aria-label="Upload profile photo" onChange={e => { const f = e.target.files?.[0]; if (f) uploadPhoto(f); }} />
 <button className="profile-btn profile-btn-wide inline-icon" onClick={() => photoRef.current?.click()}><Camera size={16} aria-hidden="true" /> പ്രൊഫൈൽ ഫോട്ടോ upload / മാറ്റൂ · Upload profile photo (free)</button>
 <label>Cover photo URL<input aria-label="Cover photo URL" value={formCover} onChange={e => setFormCover(e.target.value)} placeholder="https://…" /></label>
 <input ref={coverRef} type="file" accept="image/*" style={{ display: "none" }} aria-label="Upload cover photo" onChange={e => { const f = e.target.files?.[0]; if (f) uploadCover(f); }} />
 <span className="invite-share-row"><button type="button" className="profile-btn inline-icon" onClick={() => coverRef.current?.click()}><Camera size={15} aria-hidden="true" /> Cover photo upload / മാറ്റൂ (free, 5 MB)</button>{(formCover || myProfile?.coverURL) && <button type="button" className="profile-btn" onClick={async () => { if (!db) return; const old = myProfile?.coverURL; try { await updateDoc(doc(db, "users", user.uid), { coverURL: "", updatedAt: serverTimestamp() }); setFormCover(""); if (old) await deleteFirestoreUpload(old); setNotice("Cover photo നീക്കി / Cover removed."); } catch (e) { fail(e, "Remove cover failed"); } }}>Cover നീക്കൂ · Remove cover</button>}</span>
 <h4 className="inline-icon"><Music size={15} aria-hidden="true" /> Profile music · പ്രൊഫൈൽ പാട്ട്</h4>
 <ProfileMusicEditor user={user} current={myProfile?.profileMusic || null} resolveUrl={async (url) => (await resolveUpload(url)).url} onUploadAudio={async (file) => {
          if (!/^audio\//.test(fileTypeOf(file))) throw new Error("Audio file തിരഞ്ഞെടുക്കൂ / Choose an audio file.");
          if (file.size > FREE_UPLOAD_MAX) throw new Error("Audio 5 MB-ൽ താഴെ വേണം (free limit) / Audio must be under 5 MB.");
          const a = await uploadToStorage(file, file.name, fileTypeOf(file), { kind: "profile" });
          return { title: file.name.replace(/\.[^.]+$/, "").slice(0, 200) || "My audio", artist: myName(), streamUrl: a.url, pageUrl: "" };
        }} onSave={async (music) => { if (!db) throw new Error("Firebase not configured"); const old = myProfile?.profileMusic; await updateDoc(doc(db, "users", user.uid), { profileMusic: music, updatedAt: serverTimestamp() }); if (old?.source === "own" && old.streamUrl !== music.streamUrl) await deleteFirestoreUpload(old.streamUrl); setNotice("Profile music set ചെയ്തു — ഇഷ്ട ഭാഗം profile-ൽ play ചെയ്യാം."); }} onRemove={async () => { if (!db) return; const old = myProfile?.profileMusic; await updateDoc(doc(db, "users", user.uid), { profileMusic: deleteField(), updatedAt: serverTimestamp() }); if (old?.source === "own") await deleteFirestoreUpload(old.streamUrl); setNotice("Profile music നീക്കി / Removed."); }} />
 {uploadProgress}
 <label>{t.bio}<input aria-label="Bio" value={formBio} onChange={e => setFormBio(e.target.value)} maxLength={300} /></label>
 <p className="profile-note">{t.emailPrivate}</p></section>
  <section className="profile-section" id="settings-privacy" aria-label="Account privacy"><h3 className="inline-icon"><Lock size={16} aria-hidden="true" /> Account privacy · അക്കൗണ്ട് സ്വകാര്യത</h3>
  <p className="profile-note">Public ആണെങ്കിൽ ആർക്കും ഉടൻ follow ചെയ്യാം, profile മുഴുവൻ കാണാം. Private ആണെങ്കിൽ follow request വരും; നിങ്ങൾ accept ചെയ്തവർക്ക് മാത്രമേ posts, photos, stories, bio കാണാൻ പറ്റൂ. / Public: anyone can follow instantly and see your full profile. Private: people send a follow request, and only people you accept can see your posts, photos, stories and bio.</p>
  <label>Account · അക്കൗണ്ട്<span className="theme-mode-row">{([["public", "Public · പൊതു"], ["private", "Private · സ്വകാര്യ"]] as const).map(([k, label]) => <button key={k} type="button" aria-pressed={(myProfile?.accountPrivacy || "public") === k} className={`ai-mode-btn ${(myProfile?.accountPrivacy || "public") === k ? "active" : ""}`} onClick={() => savePrivacy({ accountPrivacy: k })}>{label}</button>)}</span></label>
  <label>Profile photo · പ്രൊഫൈൽ ഫോട്ടോ<span className="theme-mode-row">{([["everyone", "Everyone · എല്ലാവർക്കും"], ["friends", "Friends only · സുഹൃത്തുക്കൾക്ക് മാത്രം"]] as const).map(([k, label]) => <button key={k} type="button" aria-pressed={(myProfile?.profilePicVisibility || "everyone") === k} className={`ai-mode-btn ${(myProfile?.profilePicVisibility || "everyone") === k ? "active" : ""}`} onClick={() => savePrivacy({ profilePicVisibility: k })}>{label}</button>)}</span></label>
  <p className="profile-note">Friends only ആണെങ്കിൽ, നിങ്ങളെ follow ചെയ്യാൻ accept ചെയ്തവർക്കും നിങ്ങൾക്കും മാത്രമേ profile photo കാണാൻ പറ്റൂ; മറ്റുള്ളവർക്ക് പേരിന്റെ ആദ്യ അക്ഷരങ്ങൾ കാണും. / Friends only: only approved followers (and you) see your profile photo; everyone else sees your initials. Approved followers: {(myProfile?.followers || []).length}</p>
  {(myProfile?.accountPrivacy === "private" || incomingFollowReqs.length > 0) && <div aria-label="Follow requests"><h4 className="inline-icon"><Users size={15} aria-hidden="true" /> Follow requests · Follow അഭ്യർത്ഥനകൾ ({incomingFollowReqs.length})</h4>
  {incomingFollowReqs.length === 0 && <p className="profile-note">പുതിയ follow requests ഇല്ല. / No pending follow requests.</p>}
  {incomingFollowReqs.map(req => { const rp = profiles.find(x => x.uid === req.requesterUid); return <div key={req.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "6px 0" }}><Avatar name={rp?.displayName || "User"} photo={visiblePhoto(req.requesterUid, rp?.photoURL)} className="avatar tiny blue" /><span style={{ flex: "1 1 140px", minWidth: 0 }}><strong>{rp?.displayName || "ROCK CHAT user"}</strong>{rp?.username ? <small style={{ display: "block", color: "var(--muted)" }}>@{rp.username}</small> : null}</span><button type="button" className="profile-btn profile-btn-primary" onClick={() => respondFollowRequest(req, true)}>{t.accept}</button><button type="button" className="profile-btn" onClick={() => respondFollowRequest(req, false)}>{t.reject}</button></div>; })}
  </div>}
  </section>
 <section className="profile-section" id="settings-appearance"><h3 className="inline-icon"><Palette size={16} aria-hidden="true" /> {t.appearance}</h3>
 <div className="settings-field-block"><span id="theme-mode-lbl" className="settings-field-label">{t.themeMode}</span>
 <span className="theme-segmented" role="group" aria-labelledby="theme-mode-lbl">{(["system","dark","light"] as const).map(m => <button key={m} type="button" aria-pressed={themeMode===m} className={`ai-mode-btn ${themeMode===m?"active":""}`} onClick={() => applyThemeTransition(() => setThemeMode(m))}>{m==="system"?t.system:m==="dark"?t.dark:t.light}</button>)}</span>
 </div>
 <div className="settings-field-block"><span id="ios-themes-lbl" className="settings-field-label">{uiLang === "ml" ? "പുതിയ iOS തീമുകൾ · Themes" : "New iOS Themes"}</span>
 <div className="rock-theme-grid" role="group" aria-labelledby="ios-themes-lbl">
 {THEME_PRESETS.map(tp => {
   const isActive = activeThemePreset.id === tp.id;
   return (
     <button key={tp.id} type="button" className={`rock-theme-card${isActive ? " is-active" : ""}`} aria-pressed={isActive} onClick={() => selectThemePreset(tp)}>
       <span className="theme-preview-stage" style={{ background: tp.canvasBg }}>
         <span className="theme-preview-pill" style={{ background: tp.bubbleIn }} />
         <span className="theme-preview-pill is-out" style={{ background: tp.swatch }} />
         <span className="theme-preview-chrome" style={{ background: tp.panel }} />
         {isActive && <span className="theme-preview-check" aria-hidden="true"><Check size={13} strokeWidth={3} /></span>}
       </span>
       <span className="theme-card-meta"><strong>{tp.name}</strong><span className="theme-card-badge">{tp.mode}</span></span>
       <span className="theme-card-sub">{tp.ml} · {tp.tagline}</span>
     </button>
   );
 })}
 </div>
 </div>
 <div className="settings-field-block"><span id="theme-color-lbl" className="settings-field-label">{t.themeColour}</span>
 <span className="theme-mode-row" role="group" aria-labelledby="theme-color-lbl">{CURATED_ACCENTS.map(c => <button key={c} type="button" aria-label={`Theme colour ${c}`} aria-pressed={accent.toLowerCase()===c.toLowerCase()} className="accent-swatch" style={{background:c}} onClick={() => applyThemeTransition(() => setAccent(c))} />)}
 <input type="color" aria-label="Custom theme colour" value={accent} onChange={e => setAccent(e.target.value)} /></span>
 </div>
 <label>{t.chatWallpaper}
 <select aria-label="Chat wallpaper" value={myProfile?.wallpaper || "default"} onChange={e => db && setDoc(doc(db, "users", user.uid, "private", "profile"), { wallpaper: e.target.value, updatedAt: serverTimestamp() }, { merge: true }).catch(err => fail(err, "Wallpaper failed"))} style={{ display: "block", marginTop: 6 }}>
            {Object.keys(WALLPAPERS).map(k => <option key={k} value={k}>{k}</option>)}
 </select></label>
 <label>{t.themeBackground}
 <span className="theme-mode-row">{([["default",t.bgDefault],["colour",t.bgColour],["gradient",t.bgGradient],["image",t.bgImage]] as const).map(([k,label]) => <button key={k} type="button" aria-pressed={bgKind===k} className={`ai-mode-btn ${bgKind===k?"active":""}`} onClick={() => setBgKind(k)}>{label}</button>)}</span>
 </label>
        {(bgKind === "colour" || bgKind === "gradient") && <label>{t.bgColour} 1 <input type="color" aria-label="Background colour 1" value={bgColor1} onChange={e => setBgColor1(e.target.value)} /></label>}
        {bgKind === "gradient" && <label>{t.bgColour} 2 <input type="color" aria-label="Background colour 2" value={bgColor2} onChange={e => setBgColor2(e.target.value)} /></label>}
        {bgKind === "image" && <label>{t.bgImageUrl}<input aria-label="Background image URL" value={bgImageUrl} onChange={e => setBgImageUrl(e.target.value)} placeholder="https://…" maxLength={500} /></label>}
        {bgKind !== "default" && <button type="button" className="profile-btn" onClick={() => { setBgKind("default"); setBgImageUrl(""); }}>{t.removeBg}</button>}
 <h3 className="inline-icon"><Globe size={16} aria-hidden="true" /> {t.language}</h3>
        {langPicker}
 <button className="profile-btn profile-btn-primary" onClick={saveSettings}>{t.saveSettings}</button></section>
 <section className="profile-section" aria-label="My posts and photos"><h3 className="inline-icon"><LayoutGrid size={16} aria-hidden="true" /> എന്റെ പോസ്റ്റുകൾ · My profile</h3>
 <div className="profile-tabs" role="tablist" aria-label="Posts or photos"><button type="button" role="tab" aria-selected={profileTab === "posts"} className={profileTab === "posts" ? "selected" : ""} onClick={() => setProfileTab("posts")}>Posts ({myPosts})</button><button type="button" role="tab" aria-selected={profileTab === "photos"} className={profileTab === "photos" ? "selected" : ""} onClick={() => setProfileTab("photos")}>Photos ({myPhotoPosts.length})</button></div>
 {profileTab === "posts" && (myPostList.length === 0 ? <p className="profile-note">പോസ്റ്റുകൾ ഇല്ല — Feed-ൽ ആദ്യ പോസ്റ്റ് ഇടൂ. No posts yet.</p> : myPostList.map(post => <article key={post.id} className="my-post-row"><div>{post.text || "Photo post"}{post.editedAt && <span className="message-meta"> · edited</span>}</div>{post.imageUrl && <ResolvedMedia url={post.imageUrl} alt="My post" />}<small className="inline-icon"><Heart size={13} aria-hidden="true" /> {(post.likes || []).length} · {fmtTime(post.createdAt)}</small></article>))}
 {profileTab === "photos" && (myPhotoPosts.length === 0 ? <p className="profile-note">Photo പോസ്റ്റുകൾ ഇല്ല. No photo posts yet.</p> : <div className="my-photo-grid">{myPhotoPosts.map(post => <button type="button" key={post.id} className="my-photo-cell profile-photo-btn" onClick={() => { setProfilePhotoPostId(post.id); loadComments(post.id); }} aria-label={`Open my photo, ${(post.likes || []).length} likes`}>{post.imageUrl && <ResolvedMedia url={post.imageUrl} alt="My photo" thumb />}<span className="profile-post-cell-likes"><Heart size={12} aria-hidden="true" /> {(post.likes || []).length}</span></button>)}</div>)}
 </section>
 <section className="profile-section" id="settings-app" aria-label="Linked devices"><h3 className="inline-icon"><Smartphone size={16} aria-hidden="true" /> Linked devices · ബന്ധിപ്പിച്ച devices</h3>
 <p className="profile-note">Login ചെയ്ത web browser/device ഇവിടെ list ചെയ്യും. Unlink ചെയ്താൽ ആ record മാത്രം പോകും — ആ device അടുത്ത login-ൽ വീണ്ടും ചേരും. ഇത് force sign-out അല്ല.</p>
 {devices.length === 0 && <p className="profile-note">Devices ഒന്നും list-ൽ ഇല്ല. പുതിയ Firestore rules publish ചെയ്ത ശേഷം login ചെയ്താൽ ഈ device ഇവിടെ വരും.</p>}
 {devices.map(d => <div key={d.id} className="device-row"><span className="device-copy"><strong className="inline-icon"><Smartphone size={15} aria-hidden="true" /> {d.label || d.platform || "Web device"}{d.id === myDeviceId && <em className="device-this">This device · ഈ device</em>}</strong><small>Last active: {d.lastActiveAt ? `${storyAgo(d.lastActiveAt)} · ${fmtTime(d.lastActiveAt)} IST` : "—"}</small></span><button type="button" className="profile-btn" onClick={async () => { if (!db || !(await rockConfirm("Unlink this device record? / ഈ device record നീക്കണോ?", { danger: true }))) return; try { await deleteDoc(doc(db, "users", user.uid, "devices", d.id)); setNotice("Device record നീക്കി / Device unlinked. അടുത്ത login-ൽ വീണ്ടും ചേരും."); } catch (e) { fail(e, "Unlink failed"); } }}>Unlink</button></div>)}
 <div className="invite-qr"><img alt="Link a browser QR code" width={150} height={150} loading="lazy" src={`https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=10&data=${encodeURIComponent("https://rockchat-app.vercel.app/")}`} /><small>മറ്റൊരു browser/phone-ൽ QR scan ചെയ്ത് Google ഉപയോഗിച്ച് login ചെയ്യൂ — ആ device ഇവിടെ list ആകും.</small></div>
 </section>
 <section className="profile-section"><h3 className="inline-icon"><Download size={16} aria-hidden="true" /> Download App · App download ചെയ്യൂ</h3><DownloadApp /></section>
 <RockExtras username={myProfile?.username} />
 <section className="profile-section" id="settings-notifications"><h3 className="inline-icon"><Bell size={16} aria-hidden="true" /> {t.notifications}</h3>
        {(["messages", "groups", "status"] as const).map(k => <label key={k} style={{ display: "flex", gap: 8, alignItems: "center", textTransform: "capitalize" }}>
 <input type="checkbox" checked={myProfile?.notifPrefs?.[k] !== false} onChange={e => db && setDoc(doc(db, "users", user.uid, "private", "profile"), { notifPrefs: { ...(myProfile?.notifPrefs || {}), [k]: e.target.checked }, updatedAt: serverTimestamp() }, { merge: true }).catch(err => fail(err, "Notification setting failed"))} /> {k === "messages" ? "സന്ദേശങ്ങൾ" : k === "groups" ? "ഗ്രൂപ്പുകൾ" : "സ്റ്റാറ്റസ്"} അറിയിപ്പുകൾ / {k} notifications</label>)}
 <button className="profile-btn profile-btn-primary" onClick={enableNotifications}><Bell size={16} /> ഈ phone-ൽ അറിയിപ്പ് on ചെയ്യൂ · Enable push on this device</button>
        {notifState && <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>{notifState}</p>}
        {!vapidKey && <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>Setup needed: NEXT_PUBLIC_FIREBASE_VAPID_KEY is not set yet.</p>}
 </section>
 <section className="profile-section"><h3 className="inline-icon"><Lock size={16} aria-hidden="true" /> DM സുരക്ഷാ backup · Encryption key backup</h3>
 <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>1-1 DM text is end-to-end encrypted. Your key lives only on this device — create a backup code now, keep it safe with its passphrase, and restore it on a new phone/browser so old encrypted DMs stay readable. Never share the code or passphrase with anyone.</p>
 <p role="note" style={{ color: "var(--muted)", lineHeight: 1.6 }}><strong>ഈ backup code-ഉം passphrase-ഉം നിങ്ങളുടെ കൈയിൽ മാത്രമാണ്. നഷ്ടപ്പെട്ടാൽ ROCK CHAT-നോ support-നോ അത് reset ചെയ്യാനോ തിരികെ തരാനോ പറ്റില്ല.</strong> / This backup code and passphrase are held only by you. If you lose them, ROCK CHAT or support cannot reset or recover them.</p>
 <label>Backup passphrase (min 8 characters)<input type="password" aria-label="Encryption backup passphrase" value={backupPass} onChange={e => setBackupPass(e.target.value)} autoComplete="new-password" /></label>
 <button type="button" className="profile-btn" onClick={async () => { if (backupPass.length < 8) { setBackupMsg("Passphrase കുറഞ്ഞത് 8 characters വേണം / Passphrase must be at least 8 characters."); return; } try { setBackupCode(await exportE2eeBackup(user.uid, backupPass)); setBackupMsg("Backup code ready — copy it and keep it safe. Anyone with code + passphrase can read your encrypted DMs."); } catch (e) { setBackupMsg(e instanceof Error ? e.message : "Backup failed."); } }}>Backup code ഉണ്ടാക്കൂ · Create backup code</button>
        {backupCode && <><textarea aria-label="Encryption backup code" readOnly value={backupCode} rows={4} style={{ width: "100%", wordBreak: "break-all" }} />
 <button type="button" className="profile-btn" onClick={() => { if (navigator.clipboard?.writeText) navigator.clipboard.writeText(backupCode).then(() => setBackupMsg("Backup code copied — store it somewhere safe, not in chat.")).catch(() => setBackupMsg("Copy failed — select the code text manually.")); else setBackupMsg("Copy failed — select the code text manually."); }}>Copy backup code</button></>}
 <label>Restore on this device — paste backup code<textarea aria-label="Restore encryption backup code" value={restoreCode} onChange={e => setRestoreCode(e.target.value)} rows={3} style={{ width: "100%", wordBreak: "break-all" }} placeholder="Paste backup code…" /></label>
 <button type="button" className="profile-btn" onClick={async () => { if (!restoreCode.trim() || backupPass.length < 8) { setBackupMsg("Backup code-ഉം passphrase-ഉം വേണം / Enter the backup code and its passphrase."); return; } try { const pub = await importE2eeBackup(user.uid, backupPass, restoreCode); if (db) await updateDoc(doc(db, "users", user.uid), { e2eePublicKey: pub, updatedAt: serverTimestamp() }).catch(() => {}); setRestoreCode(""); setBackupMsg("Key restored on this device. Reload ROCK CHAT, then old encrypted DMs should open."); } catch (e) { setBackupMsg(e instanceof Error ? e.message : "Restore failed."); } }}>ഈ phone-ൽ restore ചെയ്യൂ · Restore key on this device</button>
        {backupMsg && <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>{backupMsg}</p>}
 </section>
 <section className="profile-section premium-section" aria-label="Premium free for everyone"><h3 className="inline-icon"><Crown size={16} aria-hidden="true" /> Premium · എല്ലാവർക്കും സൗജന്യം</h3>
        <p className="profile-note"><strong>ROCK CHAT Premium features എല്ലാവർക്കും free ആണ്.</strong> Payment ഇല്ല, card ഇല്ല, subscription ഇല്ല. / Every premium feature is free for everyone — no payment, no card, no subscription.</p>
        <ul className="premium-list">
          <li>Profile cover background + animated photo frames</li>
          <li>Story highlights + close-friends stories</li>
          <li>Saved posts, followers/following lists, follow notifications</li>
          <li>Call privacy + Do not disturb, mute/block lists</li>
          <li>Per-chat theme (gallery photo / colour), username QR</li>
          <li>Profile views count, data download, deactivate/reactivate</li>
          <li>ROCK AI chat + image, voice/video/group calls</li>
        </ul>
 </section>
 <section className="profile-section" aria-label="Profile photo frame"><h3 className="inline-icon"><Sparkles size={16} aria-hidden="true" /> Profile photo frame · നിറച്ചട്ടം</h3>
        <p className="profile-note">Frame തിരഞ്ഞെടുത്താൽ നിങ്ങളുടെ profile photo-ക്ക് ചുറ്റും നിറവും ചെറിയ animation-ഉം വരും. മറ്റുള്ളവർക്കും കാണാം.</p>
        <div className="frame-picker">
          {([["none", "None"], ["gold", "Gold"], ["rainbow", "Rainbow"], ["neon", "Neon"], ["rose", "Rose"], ["ocean", "Ocean"]] as const).map(([k, label]) => <button key={k} type="button" aria-pressed={(myProfile?.frame || "none") === k} className={`frame-option ${(myProfile?.frame || "none") === k ? "selected" : ""}`} onClick={() => db && updateDoc(doc(db, "users", user.uid), { frame: k, updatedAt: serverTimestamp() }).then(() => setNotice(`Frame: ${label}`)).catch(err => fail(err, "Frame failed — new Firestore rules publish ചെയ്തിട്ടുണ്ടോ എന്ന് നോക്കൂ"))}><Avatar name={myName()} photo={myProfile?.photoURL || user.photoURL || undefined} className="avatar blue" frame={k} /><span>{label}</span></button>)}
        </div>
 </section>
 <section className="profile-section" aria-label="Call privacy"><h3 className="inline-icon"><Phone size={16} aria-hidden="true" /> Call privacy · ആർക്കൊക്കെ വിളിക്കാം</h3>
        <div className="story-audience-chips" role="radiogroup" aria-label="Who can call me">
          {([["everyone", "Everyone · എല്ലാവരും"], ["following", "I follow · ഞാൻ follow ചെയ്യുന്നവർ"], ["nobody", "Nobody · ആരും വേണ്ട"]] as const).map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={(myProfile?.callPrivacy === "nobody" || myProfile?.callWho === "nobody" ? "nobody" : myProfile?.callPrivacy === "following" || myProfile?.callWho === "following" ? "following" : "everyone") === k} className={(myProfile?.callPrivacy === "nobody" || myProfile?.callWho === "nobody" ? "nobody" : myProfile?.callPrivacy === "following" || myProfile?.callWho === "following" ? "following" : "everyone") === k ? "selected" : ""} onClick={() => db && updateDoc(doc(db, "users", user.uid), { callPrivacy: k, callWho: k, updatedAt: serverTimestamp() }).then(() => setNotice(`Call privacy: ${label}`)).catch(err => fail(err, "Call privacy failed — new Firestore rules publish ചെയ്തിട്ടുണ്ടോ എന്ന് നോക്കൂ"))}>{label}</button>)}
        </div>
        <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10 }}><input type="checkbox" checked={!!(myProfile?.dnd || myProfile?.doNotDisturb)} onChange={e => db && updateDoc(doc(db, "users", user.uid), { dnd: e.target.checked, doNotDisturb: e.target.checked, updatedAt: serverTimestamp() }).then(() => setNotice(e.target.checked ? "Do not disturb ON — calls വരില്ല." : "Do not disturb OFF.")).catch(err => fail(err, "Do not disturb failed"))} /> Do not disturb · ശല്യപ്പെടുത്തരുത് (calls blocked while ON)</label>
        <p className="profile-note">Firestore rules തന്നെ call തടയും — app മാത്രമല്ല. / Enforced by Firestore rules, not just the app.</p>
 </section>
 <section className="profile-section" aria-label="Birthday reminder"><h3 className="inline-icon"><Cake size={16} aria-hidden="true" /> Birthday reminder · ജന്മദിനം</h3>
        <p className="profile-note">തീയതിയും മാസവും മാത്രം സൂക്ഷിക്കും, വർഷം/പ്രായം ഇല്ല. കാണിക്കണമെങ്കിൽ മാത്രം opt-in ചെയ്യൂ — അല്ലെങ്കിൽ നിങ്ങൾക്ക് മാത്രം. / Only day + month are stored, never the year or age. Shown to others only if you opt in.</p>
        <span className="invite-share-row"><input type="date" aria-label="Birthday day and month" value={myProfile?.birthday ? `2000-${myProfile.birthday}` : ""} onChange={e => { const v = e.target.value; const md = v ? v.slice(5) : ""; if (!db) return; const fdb = db; setDoc(doc(fdb, "users", user.uid, "private", "profile"), { birthday: md, updatedAt: serverTimestamp() }, { merge: true }).then(() => { if (myProfile?.showBirthday) return updateDoc(doc(fdb, "users", user.uid), { birthdayPublic: md, updatedAt: serverTimestamp() }); }).then(() => setNotice(md ? "Birthday സേവ് ആയി (day/month മാത്രം)." : "Birthday നീക്കി.")).catch(err => fail(err, "Birthday failed")); }} />
        {myProfile?.birthday && <button type="button" className="profile-btn" onClick={() => { if (!db) return; const fdb = db; setDoc(doc(fdb, "users", user.uid, "private", "profile"), { birthday: "", updatedAt: serverTimestamp() }, { merge: true }).then(() => updateDoc(doc(fdb, "users", user.uid), { birthdayPublic: "", showBirthday: false, updatedAt: serverTimestamp() })).catch(err => fail(err, "Birthday remove failed")); }}>Remove</button>}</span>
        <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10 }}><input type="checkbox" checked={!!myProfile?.showBirthday} disabled={!myProfile?.birthday} onChange={e => db && updateDoc(doc(db, "users", user.uid), { showBirthday: e.target.checked, birthdayPublic: e.target.checked ? (myProfile?.birthday || "") : "", updatedAt: serverTimestamp() }).then(() => setNotice(e.target.checked ? "Birthday മറ്റുള്ളവർക്ക് കാണാം (day/month മാത്രം)." : "Birthday മറച്ചു — നിങ്ങൾക്ക് മാത്രം.")).catch(err => fail(err, "Birthday privacy failed"))} /> എന്റെ birthday മറ്റുള്ളവർക്ക് കാണിക്കൂ · Show my birthday (opt-in)</label>
        {(() => { const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(5); const todays = profiles.filter(pr => pr.showBirthday && pr.birthdayPublic === today); return todays.length ? <p className="profile-note"><Cake size={14} aria-hidden="true" /> ഇന്ന് birthday: {todays.map(pr => pr.displayName || "User").join(", ")} — ആശംസ അയക്കൂ!</p> : <p className="profile-note">ഇന്ന് ആരുടെയും birthday ഇല്ല (opt-in ചെയ്തവരുടെ മാത്രം കാണിക്കും).</p>; })()}
 </section>
 <section className="profile-section" id="settings-people" aria-label="Followers and following"><h3 className="inline-icon"><Users size={16} aria-hidden="true" /> Followers ({myFollowerUids.length}) · Following ({(myProfile?.following || []).length})</h3>
        <strong>Followers · എന്നെ follow ചെയ്യുന്നവർ</strong>
        {myFollowerUids.length === 0 && <p className="profile-note">ഇതുവരെ followers ഇല്ല. പുതിയ follow വന്നാൽ ഇവിടെ വരും.</p>}
        {myFollowerUids.map(uid => { const pr = profiles.find(x => x.uid === uid); return <div key={`fr-${uid}`} className="manage-row"><button type="button" className="conversation" style={{ flex: 1, minWidth: 0 }} onClick={() => setProfileView(uid)}><Avatar name={pr?.displayName || "User"} photo={visiblePhoto(uid, pr?.photoURL)} className="avatar tiny blue" online={isOnline(pr, presenceNow)} frame={pr?.frame} /><span className="conversation-copy"><strong>{pr?.displayName || "User"}<VerifiedBadge verified={pr?.verified} /></strong><span>{pr?.username ? `@${pr.username}` : ""}</span></span></button>{!(myProfile?.following || []).includes(uid) && <button type="button" className="profile-btn" onClick={() => toggleFollow(uid)}>Follow back</button>}</div>; })}
        <strong>Following · ഞാൻ follow ചെയ്യുന്നവർ</strong>
        {(myProfile?.following || []).length === 0 && <p className="profile-note">ആരെയും follow ചെയ്യുന്നില്ല — Contacts-ൽ നിന്ന് follow ചെയ്യൂ.</p>}
        {(myProfile?.following || []).map(uid => { const pr = profiles.find(x => x.uid === uid); return <div key={`fg-${uid}`} className="manage-row"><button type="button" className="conversation" style={{ flex: 1, minWidth: 0 }} onClick={() => setProfileView(uid)}><Avatar name={pr?.displayName || "User"} photo={visiblePhoto(uid, pr?.photoURL)} className="avatar tiny blue" online={isOnline(pr, presenceNow)} frame={pr?.frame} /><span className="conversation-copy"><strong>{pr?.displayName || "User"}<VerifiedBadge verified={pr?.verified} /></strong><span>{pr?.username ? `@${pr.username}` : ""}</span></span></button><button type="button" className="profile-btn" onClick={() => toggleFollow(uid)}>Unfollow</button></div>; })}
 </section>
 <section className="profile-section" aria-label="Notifications"><h3 className="inline-icon"><Bell size={16} aria-hidden="true" /> അറിയിപ്പുകൾ · Notifications{notifications.some(n => !n.read) ? ` (${notifications.filter(n => !n.read).length} new)` : ""}</h3>
        {notifications.length === 0 && <p className="profile-note">അറിയിപ്പുകൾ ഇല്ല. ആരെങ്കിലും നിങ്ങളെ follow ചെയ്താൽ ഇവിടെ വരും. / No notifications yet — new followers appear here.</p>}
        {notifications.map(n => <div key={n.id} className="manage-row"><span style={{ flex: 1, minWidth: 0 }}><strong>{n.actorName || "User"}</strong>{n.actorUsername ? ` @${n.actorUsername}` : ""} {n.type === "follow" ? "നിങ്ങളെ follow ചെയ്തു · started following you" : n.type || ""}{n.createdAt ? <small style={{ display: "block", color: "var(--muted)" }}>{fmtTime(n.createdAt)} IST</small> : null}</span>
        {n.actorId && <button type="button" className="profile-btn" onClick={() => setProfileView(n.actorId || "")}>Profile</button>}
        {!n.read && <button type="button" className="profile-btn" onClick={() => db && updateDoc(doc(db, "notifications", user.uid, "items", n.id), { read: true }).catch(err => fail(err, "Mark read failed"))}>Read</button>}
        <button type="button" className="profile-btn" aria-label="Delete notification" onClick={() => db && deleteDoc(doc(db, "notifications", user.uid, "items", n.id)).catch(err => fail(err, "Delete failed"))}><Trash2 size={14} aria-hidden="true" /></button></div>)}
 </section>
 <section className="profile-section" aria-label="Saved posts"><h3 className="inline-icon"><Bookmark size={16} aria-hidden="true" /> സേവ് ചെയ്ത പോസ്റ്റുകൾ · Saved posts ({savedPostsOf(myProfile).length})</h3>
        {savedPostsOf(myProfile).length === 0 && <p className="profile-note">Feed-ൽ post-ന്റെ Save തൊട്ടാൽ ഇവിടെ സൂക്ഷിക്കും, നിങ്ങൾക്ക് മാത്രം. / Tap Save on a feed post; only you see this list.</p>}
        {[...savedPostsOf(myProfile)].sort((a, b) => b.savedAtMs - a.savedAtMs).map(sp => <article key={sp.id} className="my-post-row"><div><strong>{sp.name}</strong>{sp.username ? ` @${sp.username}` : ""}</div>{sp.text && <div>{sp.text}</div>}{sp.imageUrl && <ResolvedMedia url={sp.imageUrl} alt="Saved post" />}<span className="invite-share-row"><button type="button" className="profile-btn" onClick={() => setProfileView(sp.uid)}>Author profile</button><button type="button" className="profile-btn" onClick={() => toggleSavedPost({ id: sp.id, uid: sp.uid, name: sp.name, username: sp.username, text: sp.text, imageUrl: sp.imageUrl } as Post)}>Remove</button></span></article>)}
 </section>
 <section className="profile-section" aria-label="Close friends"><h3 className="inline-icon"><Heart size={16} aria-hidden="true" /> അടുത്ത സുഹൃത്തുക്കൾ · Close friends ({(myProfile?.closeFriends || []).length})</h3>
        <p className="profile-note">Story ഇടുമ്പോൾ &quot;Close friends&quot; തിരഞ്ഞെടുത്താൽ ഈ list-ലുള്ളവർക്ക് മാത്രം കാണാം. List മാറ്റിയാൽ പഴയ story-യുടെ audience മാറില്ല. / Close-friends stories go only to this list; changing the list does not change old stories.</p>
        {(myProfile?.closeFriends || []).length === 0 && <p className="profile-note">ആരും ഇല്ല — Contacts-ൽ അടുത്ത സുഹൃത്ത് button തൊടൂ. / None yet — add from Contacts.</p>}
        {(myProfile?.closeFriends || []).map(uid => { const pr = profiles.find(x => x.uid === uid); return <div key={uid} className="manage-row"><span style={{ flex: 1 }}>{pr?.displayName || "User"}{pr?.username ? ` @${pr.username}` : ""}</span><button type="button" className="profile-btn" onClick={() => toggleCloseFriend(uid)}>Remove</button></div>; })}
 </section>
 <section className="profile-section" aria-label="Muted and blocked"><h3 className="inline-icon"><VolumeX size={16} aria-hidden="true" /> Muted ({mutedUsers.size}) · {t.blockedUsers} ({(myProfile?.blocked || []).length})</h3>
        <p className="profile-note">Mute ചെയ്തവരുടെ posts/stories നിങ്ങൾക്ക് കാണില്ല; അവർ അറിയില്ല. Block ചെയ്തവർക്ക് message അയക്കാൻ പറ്റില്ല. / Muted people&apos;s posts and stories hide for you only. Blocked people cannot message you.</p>
        {[...mutedUsers].map(uid => { const pr = profiles.find(x => x.uid === uid); return <div key={`m-${uid}`} className="manage-row"><span style={{ flex: 1 }}>{pr?.displayName || "User"}{pr?.username ? ` @${pr.username}` : ""} · muted</span><button type="button" className="profile-btn" onClick={() => toggleMuteUser(uid)}>Unmute</button></div>; })}
        {(myProfile?.blocked || []).length === 0 && <p style={{ color: "var(--muted)" }}>{t.noBlocked}</p>}
        {(myProfile?.blocked || []).map(uid => { const pr = profiles.find(x => x.uid === uid); return <div key={`b-${uid}`} className="manage-row"><span style={{ flex: 1 }}>{pr?.displayName || "User"}{pr?.username ? ` @${pr.username}` : ""} · blocked</span><button type="button" className="profile-btn" onClick={() => toggleBlock(uid, false)}>{t.unblock}</button></div>; })}
 </section>
 <section className="profile-section" aria-label="My data and account"><h3 className="inline-icon"><Download size={16} aria-hidden="true" /> എന്റെ data · My data &amp; account</h3>
        <p className="profile-note">Profile views: <strong>{profileViewsCount === null ? "—" : profileViewsCount}</strong> പേർ നിങ്ങളുടെ profile കണ്ടു. എണ്ണം നിങ്ങൾക്ക് മാത്രം; ആരൊക്കെ എന്ന് കാണിക്കില്ല. / Only you see this count; viewers are never listed.</p>
        <p className="profile-note">Username QR മുകളിൽ RockExtras-ൽ ഉണ്ട്; scan ചെയ്താൽ നിങ്ങളുടെ profile തുറക്കും. Username മാറ്റിയാൽ പഴയത് free ആകും, ഒരേ username രണ്ടുപേർക്ക് പറ്റില്ല.</p>
        <span className="invite-share-row"><button type="button" className="profile-btn profile-btn-primary inline-icon" disabled={exportBusy} onClick={exportMyData}><Download size={15} aria-hidden="true" /> {exportBusy ? "Data തയ്യാറാക്കുന്നു…" : "എന്റെ data download ചെയ്യൂ · Download my data (JSON)"}</button>
        <button type="button" className="profile-btn profile-btn-danger" onClick={() => setDeactivated(true)}>Account deactivate ചെയ്യൂ</button></span>
        <p className="profile-note">Data file-ൽ നിങ്ങളുടെ profile, posts, stories, saved posts, lists, സ്വന്തം messages, ROCK AI history ഉണ്ടാകും. Gmail ഉണ്ടാകില്ല; encrypted DM text decrypt ചെയ്യില്ല. Deactivate ചെയ്താൽ profile/posts/stories മറ്റുള്ളവർക്ക് കാണില്ല, എപ്പോഴും reactivate ചെയ്യാം.</p>
 </section>
 <section className="profile-section"><h3 className="inline-icon"><ArrowUpCircle size={16} aria-hidden="true" /> Version · Update</h3><SettingsVersion /></section><section className="profile-section"><h3 className="inline-icon"><Info size={16} aria-hidden="true" /> About / ഉണ്ടാക്കിയത്</h3><p style={{ lineHeight: 1.7, margin: 0 }}><strong>Made by Sayanth Rock</strong><br />ROCK CHAT ഉണ്ടാക്കിയത് Sayanth Rock ആണ്.</p><a href="https://github.com/SayanthRock" target="_blank" rel="noreferrer" className="profile-btn inline-icon" style={{ textDecoration: "none" }}><svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg> GitHub-ൽ follow ചെയ്യൂ · @SayanthRock</a><p className="inline-icon" style={{ color: "var(--muted)", lineHeight: 1.6, flexWrap: "wrap", gap: 6 }}><Megaphone size={13} aria-hidden="true" /> Broadcast: Channels · <Users size={13} aria-hidden="true" /> Community: Community panel (groups + announcements) · <Clock size={13} aria-hidden="true" /> Scheduled message composer-ൽ ഉണ്ട്.</p><div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="button" className="profile-btn inline-icon" onClick={async () => { const pin = await rockPrompt("Chat lock PIN (4-8 digits) set ചെയ്യൂ", "", { inputType: "password", inputMode: "numeric", maxLength: 8 }); if (pin && /^\d{4,8}$/.test(pin)) { localStorage.setItem("rockchat-lock-pin", btoa(pin)); setNotice("Chat lock PIN set ആയി"); } else if (pin) setError("PIN 4-8 digits വേണം"); }}><Lock size={15} aria-hidden="true" /> Chat lock PIN set / മാറ്റൂ</button><button type="button" className="profile-btn inline-icon" onClick={() => { if (localStorage.getItem("rockchat-lock-pin")) setLocked(true); else setNotice("ആദ്യം PIN set ചെയ്യൂ"); }}><Lock size={15} aria-hidden="true" /> ഇപ്പോൾ lock ചെയ്യൂ</button></div></section>{openSourceLink}<button className="profile-btn profile-btn-danger" onClick={logout}><LogOut size={16} /> {t.logout}</button>
 <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>Blocked users&apos; messages are hidden for you. 1-1 DM text is end-to-end encrypted; Lobby, groups, channels, attachments and old messages are not.</p>
 </div></section>}

    {panel === "admin" && isAdmin && <section className="conversation-panel">
 <header className="conversation-header"><div className="contact-heading"><strong>{t.adminPanel}</strong><span>{t.adminOnly}</span></div></header>
<div className="admin-scroll">
 <p style={{ color: "var(--muted)", margin: 0, lineHeight: 1.6 }}>Admin active ആണ്. Permissions: users ban/reset/delete, reports dismiss, messages/stories/feed delete, rooms delete — private E2EE DM, private profile, ROCK AI history owner-only, Admin-ന് വായിക്കാൻ പറ്റില്ല. താഴെ എല്ലാം live ആണ്: ആദ്യം count, പിന്നെ search, പിന്നെ ഓരോ section-ഉം സമയത്തോടെ (IST). Photo/file ഉണ്ടെങ്കിൽ &quot;Open&quot; tap ചെയ്ത് കാണാം.</p>
 <div className="stat-grid">
 <div className="stat-chip"><span><Users size={13} aria-hidden="true" /> Users</span><strong>{profiles.length + 1}</strong></div>
 <div className="stat-chip"><span><MessageCircle size={13} aria-hidden="true" /> Messages</span><strong>{adminMsgs.length}</strong></div>
 <div className="stat-chip"><span><Aperture size={13} aria-hidden="true" /> Stories</span><strong>{adminStatuses.length}</strong></div>
 <div className="stat-chip"><span><Flag size={13} aria-hidden="true" /> Reports</span><strong>{adminReports.length}</strong></div>
 <div className="stat-chip"><span><LayoutGrid size={13} aria-hidden="true" /> Feed posts</span><strong>{posts.length}</strong></div>
 <div className="stat-chip"><span><Ban size={13} aria-hidden="true" /> Banned</span><strong>{adminBans.size}</strong></div>
 <div className="stat-chip"><span><Users size={13} aria-hidden="true" /> Rooms</span><strong>{adminRoomsDeduped.length}</strong></div>
 <div className="stat-chip"><span><MessageSquare size={13} aria-hidden="true" /> Comments</span><strong>{adminComments.length}</strong></div>
 <div className="stat-chip"><span><Star size={13} aria-hidden="true" /> Highlights</span><strong>{adminHighlights.length}</strong></div>
 </div>
 <section aria-label="Usage graph" className="admin-card">
 <strong className="inline-icon"><BarChart3 size={16} aria-hidden="true" /> ഉപയോഗം · Usage (real live data)</strong>
 <span style={{ color: "var(--muted)", fontSize: 12 }}>താഴെയുള്ള എണ്ണം ഇപ്പോൾ load ആയ യഥാർത്ഥ data ആണ്; recent messages sample മാത്രം. / Counts are the real data loaded now; recent messages are a sample.</span>
          {adminUploadsError ? <span role="alert" className="status-pill-crit inline-icon" style={{ fontSize: 13, lineHeight: 1.6, padding: "10px 12px", borderRadius: 12 }}><AlertCircle size={15} aria-hidden="true" /> Upload quota estimate load ചെയ്യാൻ പറ്റിയില്ല / Could not load upload records for the quota estimate. Firebase Console → Firestore → Usage നോക്കൂ.</span>
          : adminUploads === null ? <span style={{ color: "var(--muted)", fontSize: 13 }}>Upload quota estimate load ചെയ്യുന്നു…</span>
          : (() => { const q = estimateUploadQuota(adminUploads); const warn = q.level !== "ok"; return <span role={warn ? "alert" : "status"} className={q.level === "critical" ? "status-pill-crit" : q.level === "warn" ? "status-pill-warn" : "status-pill-ok"} style={{ fontSize: 13, lineHeight: 1.65, padding: "10px 12px", borderRadius: 12 }}>
            {q.level === "critical" ? <AlertCircle size={14} style={{ verticalAlign: -2, marginRight: 5 }} aria-hidden="true" /> : q.level === "warn" ? <AlertTriangle size={14} style={{ verticalAlign: -2, marginRight: 5 }} aria-hidden="true" /> : <CheckCircle2 size={14} style={{ verticalAlign: -2, marginRight: 5 }} aria-hidden="true" />}<strong>Upload quota (estimate · ഏകദേശം):</strong> ഇന്ന് {q.uploadsToday} upload, {formatMb(q.bytesToday)}, ഏകദേശം {q.writesToday.toLocaleString()} Firestore writes — free daily limit ({SPARK_DAILY_WRITE_LIMIT.toLocaleString()})-ന്റെ <strong>{q.writeLimitPct}%</strong>.
            {q.level === "warn" && <> 70% കഴിഞ്ഞു — വലിയ file/photo upload കുറയ്ക്കൂ, ഇല്ലെങ്കിൽ ഇന്നത്തെ free limit തീരും. / Past 70% of the estimated free daily write limit; slow down large uploads.</>}
            {q.level === "critical" && <> 90% കഴിഞ്ഞു — limit തീരാറായി, upload fail ആകാം. Text chat തുടരും. / Past 90%: uploads may start failing today; text chat keeps working.</>}
 <br /><span style={{ color: "var(--muted)" }}>Estimate മാത്രം: upload writes മാത്രം എണ്ണി, message/presence writes ഇല്ല, അതിനാൽ യഥാർത്ഥ usage കൂടുതലാണ്. കൃത്യമായ കണക്ക് Firebase Console → Firestore → Usage. / Upload writes only; real usage is higher.</span>
 </span>; })()}
          {([["Users · ഉപയോക്താക്കൾ", profiles.length + 1], ["Recent messages · സന്ദേശങ്ങൾ", adminMsgs.length], ["Stories", adminStatuses.length], ["Feed posts", posts.length], ["Groups/channels", adminRoomsDeduped.length], ["Reports", adminReports.length]] as [string, number][]).map(([label, n]) => { const max = Math.max(1, profiles.length + 1, adminMsgs.length, adminStatuses.length, posts.length, adminRoomsDeduped.length, adminReports.length); return <div key={label} style={{ display: "grid", gridTemplateColumns: "150px 1fr 36px", gap: 10, alignItems: "center", fontSize: 13 }}><span>{label}</span><span style={{ height: 14, borderRadius: 999, background: "rgba(127,127,127,.25)", overflow: "hidden" }}><span style={{ display: "block", height: "100%", width: `${Math.round((n / max) * 100)}%`, minWidth: n ? 8 : 0, borderRadius: 999, background: "linear-gradient(90deg,#00c853,#2979ff)" }} /></span><strong style={{ textAlign: "right" }}>{n}</strong></div>; })}
 <strong style={{ marginTop: 6 }}>കഴിഞ്ഞ 7 ദിവസം · Last 7 days (recent messages)</strong>
 <div style={{ display: "flex", gap: 8, alignItems: "flex-end", height: 92 }}>{Array.from({ length: 7 }, (_, i) => { const day = new Date(); day.setDate(day.getDate() - (6 - i)); const key = day.toDateString(); const n = adminMsgs.filter(m => m.createdAt && new Date(m.createdAt.toMillis()).toDateString() === key).length; const max = Math.max(1, ...Array.from({ length: 7 }, (_, j) => { const d = new Date(); d.setDate(d.getDate() - (6 - j)); return adminMsgs.filter(m => m.createdAt && new Date(m.createdAt.toMillis()).toDateString() === d.toDateString()).length; })); return <div key={key} style={{ flex: 1, display: "grid", gap: 4, justifyItems: "center", fontSize: 11 }}><strong>{n}</strong><span style={{ width: "70%", height: Math.max(4, Math.round((n / max) * 56)), borderRadius: "8px 8px 3px 3px", background: "linear-gradient(180deg,#00e676,#2979ff)" }} /><span>{day.toLocaleDateString("en-IN", { weekday: "short" })}</span></div>; })}</div>
 </section>
 <section aria-label="Owner Admin Control Center" className="admin-card">
 <strong className="inline-icon"><ShieldCheck size={16} aria-hidden="true" /> Owner Admin Control Center · പൂർണ്ണ നിയന്ത്രണം</strong>
 <span style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.65 }}>Announcement, maintenance, feature flags, AI status, audit log, export — എല്ലാം ഇവിടെ. വേറെ സുരക്ഷിത page: <Link href="/admin-control" style={{ fontWeight: 900 }}>/admin-control</Link> (PIN + timeout). Private E2EE DM / private profile / AI history വായിക്കാൻ പറ്റില്ല.</span>
 <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
 <input id="admin-announce" aria-label="Broadcast announcement" placeholder="എല്ലാവർക്കും അറിയിപ്പ്…" maxLength={300} defaultValue={appConfig.announcement || ""} style={{ flex: "1 1 220px" }} />
 <button type="button" className="profile-btn profile-btn-primary" onClick={async () => { const v = (document.getElementById("admin-announce") as HTMLInputElement | null)?.value.trim() || ""; try { await setDoc(doc(db!, "appConfig", "public"), { announcement: v, updatedAt: serverTimestamp() }, { merge: true }); await logAdmin("announcement", v || "(cleared)"); setNotice("Announcement save ചെയ്തു — എല്ലാവർക്കും Home-ൽ കാണും."); } catch (e) { fail(e, "Announcement failed — publish new firestore.rules"); } }}>Broadcast ചെയ്യൂ</button>
 <input id="admin-update" aria-label="Update notice" placeholder="Update notice (APK v23…)" maxLength={300} defaultValue={appConfig.updateNotice || ""} style={{ flex: "1 1 200px" }} />
 <button type="button" className="profile-btn" onClick={async () => { const v = (document.getElementById("admin-update") as HTMLInputElement | null)?.value.trim() || ""; try { await setDoc(doc(db!, "appConfig", "public"), { updateNotice: v, updatedAt: serverTimestamp() }, { merge: true }); await logAdmin("updateNotice", v || "(cleared)"); setNotice("Update notice save ചെയ്തു."); } catch (e) { fail(e, "Update notice failed — publish new firestore.rules"); } }}>Update notice save</button>
 </div>
 <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {([["maintenance", "Maintenance"], ["aiEnabled", "ROCK AI"], ["feedEnabled", "Feed"], ["storiesEnabled", "Stories"]] as const).map(([k, label]) => { const on = k === "maintenance" ? appConfig[k] === true : appConfig[k] !== false; const Icon = k === "maintenance" ? Wrench : k === "aiEnabled" ? Bot : k === "feedEnabled" ? LayoutGrid : Aperture; return <button key={k} type="button" className="profile-btn inline-icon" aria-pressed={on} onClick={async () => { try { await setDoc(doc(db!, "appConfig", "public"), { [k]: !on, updatedAt: serverTimestamp() }, { merge: true }); await logAdmin("config", `${k}: ${!on ? "ON" : "OFF"}`); setNotice(k === "maintenance" ? (!on ? "Maintenance ON — BLOCKED: users cannot open the app" : "Maintenance OFF — OPEN: everyone can use the app") : `${label}: ${!on ? "ON" : "OFF"}`); } catch (e) { fail(e, "Config failed — publish new firestore.rules"); } }}><Icon size={14} aria-hidden="true" /> {label}: {k === "maintenance" ? (on ? "ON — BLOCKED" : "OFF — OPEN") : (on ? "ON" : "OFF")}</button>; })}
 <button type="button" className="profile-btn inline-icon" onClick={async () => { try { const token = await user.getIdToken(); const r = await fetch("/api/ai/status", { headers: { Authorization: `Bearer ${token}` } }); const j = await r.json(); setAiStatusText(r.ok ? JSON.stringify(j) : `Error: ${j.error || r.status}`); } catch { setAiStatusText("AI status check failed."); } }}><Bot size={14} aria-hidden="true" /> AI status</button>
 <button type="button" className="profile-btn inline-icon" onClick={() => { const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), users: profiles.length + 1, rooms: adminRoomsDeduped.length, stories: adminStatuses.length, posts: posts.length, reports: adminReports.length, banned: adminBans.size, config: appConfig, publicUsers: profiles.map(u => ({ uid: u.uid, displayName: u.displayName, username: u.username, online: !!u.online })) }, null, 2)], { type: "application/json" }); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = "rockchat-admin-metadata.json"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); void logAdmin("export", "metadata JSON"); }}><Download size={14} aria-hidden="true" /> Export metadata</button>
 </div>
          {aiStatusText && <span style={{ fontSize: 13, wordBreak: "break-word" }}>{aiStatusText}</span>}
 <strong className="inline-icon"><History size={15} aria-hidden="true" /> Audit log</strong>
          {adminAudit.length === 0 && <span style={{ color: "var(--muted)", fontSize: 13 }}>ഇതുവരെ log ഇല്ല (പുതിയ rules publish ചെയ്താൽ log തുടങ്ങും).</span>}
          {adminAudit.slice(0, 15).map(a => <span key={a.id} style={{ fontSize: 13, lineHeight: 1.55 }}><strong>{a.action}</strong> · {a.detail} · {a.byName}{a.createdAt ? ` · ${fmtTime(a.createdAt)}` : ""}</span>)}
 </section>
 <div className="search-box" style={{ margin: 0 }}><Search size={17} /><input value={adminSearch} onChange={e => setAdminSearch(e.target.value)} placeholder={t.searchAdmin} aria-label={t.searchAdmin} /></div>
 <h3 style={{ margin: 0 }}>{t.reports}</h3>
        {adminReports.length === 0 && <p style={{ color: "var(--muted)", margin: 0 }}>No reports.</p>}
        {adminReports.filter(r => adminMatch(profiles.find(x => x.uid === r.reportedUid)?.displayName, r.reportedUid, r.reason)).map(r => <div key={r.id} style={{ display: "grid", gap: 4, border: "1px solid var(--line)", borderRadius: 12, padding: 10 }}>
 <span><strong>{r.reportedName || profiles.find(x => x.uid === r.reportedUid)?.displayName || r.reportedUid}</strong> · {r.kind || "user"} · {r.reason || "report"}{r.note ? ` · “${r.note}”` : ""}</span>
          {r.snapshotText && <span style={{ color: "var(--muted)", fontSize: 13 }}>{r.snapshotText.slice(0, 160)}</span>}
          {r.mediaUrl && !r.mediaUrl.startsWith("firestore-upload:") && <a href={r.mediaUrl} target="_blank" rel="noreferrer" className="inline-icon"><ImageIcon size={13} aria-hidden="true" /> Photo കാണൂ / Open photo</a>}
 <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
 <button className="inline-icon" style={{ minHeight: 40 }} onClick={() => adminDeleteEverywhere(r)}><Trash2 size={14} aria-hidden="true" /> എല്ലായിടത്തും delete · Delete everywhere</button>
 <button style={{ minHeight: 40 }} onClick={() => adminBan(r.reportedUid, true)}>{t.banUser}</button>
 <button style={{ minHeight: 40 }} onClick={() => adminDelete(["reports", r.id], "Report")}>{t.dismiss}</button></span>
 </div>)}
 <TeamSupport user={user} myName={myName()} admin lang={uiLang} />
 <h3 style={{ margin: 0 }}>{t.usersAdmin}</h3>
        {[{ uid: user.uid, displayName: myProfile?.displayName || myName(), username: myProfile?.username, photoURL: myProfile?.photoURL || user.photoURL || undefined, verified: myProfile?.verified, online: true, lastSeen: myProfile?.lastSeen } as Profile, ...profiles].filter(u => adminMatch(u.displayName, u.username, u.uid)).map(u => <div key={u.uid} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
 <button onClick={() => setAdminDetailUid(u.uid)} title="Open user detail" style={{ flex: 1, textAlign: "left", display: "flex", gap: 8, alignItems: "center", minHeight: 48 }}><Avatar name={u.displayName || "User"} photo={visiblePhoto(u.uid, u.photoURL)} className="avatar tiny blue" online={isOnline(u, presenceNow)} /><span>{u.displayName || "User"}<VerifiedBadge verified={u.verified} />{u.username ? ` @${u.username}` : ""} {u.online ? "· online" : ""}{adminBans.has(u.uid) ? " · banned" : ""}{u.deactivated ? " · deactivated" : ""}</span></button>
 <button className="inline-icon" onClick={() => openDmByUid(u.uid, u.displayName)}><MessageCircle size={13} aria-hidden="true" /> DM</button>
 <button onClick={() => adminBan(u.uid, !adminBans.has(u.uid))}>{adminBans.has(u.uid) ? t.unban : t.ban}</button>
 <button className="inline-icon" aria-pressed={!!u.verified} onClick={() => adminSetVerified(u.uid, !u.verified)}><BadgeCheck size={14} aria-hidden="true" /> {u.verified ? "Unverify" : "Verify"}</button>
 <button onClick={() => adminResetProfile(u)}>Reset profile</button>
 <button onClick={() => adminDelete(["users", u.uid], "Public profile")}>{t.delete} · {t.profile}</button>
 </div>)}
                {adminDetailUid && (() => { const u = profiles.find(x => x.uid === adminDetailUid); const name = u?.displayName || (adminDetailUid === user.uid ? myName() : adminDetailUid.slice(0, 8)); const uStories = adminStatuses.filter(st => st.uid === adminDetailUid); const uRooms = adminRoomsDeduped.filter(r => (r.members || []).includes(adminDetailUid)); const uReports = adminReports.filter(r => r.reportedUid === adminDetailUid || r.reporterId === adminDetailUid); const uMsgs = adminMsgs.filter(m => m.senderId === adminDetailUid); const uPosts = posts.filter(po => (po as { uid?: string }).uid === adminDetailUid);
          return <section style={{ display: "grid", gap: 6, border: "1px solid var(--line)", borderRadius: 14, padding: 12 }}>
 <strong>{name}{u?.username ? ` @${u.username}` : ""} {isOnline(u, presenceNow) ? "· online" : "· offline"}{adminBans.has(adminDetailUid) ? " · banned" : ""}</strong>
 <span style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.6 }}>Stories: {uStories.length} · Groups/channels: {uRooms.length} ({uRooms.map(r => adminRoomTitle(r)).slice(0, 6).join(", ") || "—"}) · Posts: {uPosts.length} · Reports: {uReports.length} · Recent public/group messages: {uMsgs.length}<br /><Lock size={12} style={{ verticalAlign: -2, marginRight: 4 }} aria-hidden="true" />Private DM എഴുത്ത് encrypted ആണ് — Admin-ന് വായിക്കാൻ പറ്റില്ല. / Private DMs are encrypted; admin cannot read them.</span>
            {uStories.slice(0, 5).map(st => <span key={st.id} style={{ fontSize: 13 }}>{(st.text || "(photo)").slice(0, 80)} <button onClick={() => adminDelete(["statuses", st.id], "Story")}>Delete</button></span>)}
            {uMsgs.slice(0, 5).map(m => <span key={m.id} style={{ fontSize: 13 }}>{(m.text || "(attachment)").slice(0, 80)} <button onClick={() => adminDelete(["rooms", m.roomId, "messages", m.id], "Message")}>Delete</button></span>)}
            {uReports.slice(0, 5).map(r => <span key={r.id} style={{ fontSize: 13 }}>{r.reason || "report"} — {(r.snapshotText || "").slice(0, 80)}</span>)}
 <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button style={{ minHeight: 40 }} onClick={() => adminBan(adminDetailUid, !adminBans.has(adminDetailUid))}>{adminBans.has(adminDetailUid) ? t.unban : t.ban}</button><button style={{ minHeight: 40 }} onClick={() => setProfileView(adminDetailUid)}>Profile</button><button style={{ minHeight: 40 }} onClick={() => setAdminDetailUid("")}>Close</button></span>
 </section>; })()}
<h3 style={{ margin: 0 }}>{t.recentMessages}</h3>
        {adminMsgs.filter(m => adminMatch(m.senderName, m.text, adminRoomTitle(adminRoomsDeduped.find(r => r.id === m.roomId) || ({ id: m.roomId, title: "", type: "group", members: [] } as RoomInfo)))).slice(0, 20).map(m => <div key={`${m.roomId}_${m.id}`} style={{ display: "flex", gap: 8, alignItems: "center" }}>
 <span style={{ flex: 1 }}><strong>{m.senderName || "User"}</strong> <small>({adminRoomTitle(adminRoomsDeduped.find(r => r.id === m.roomId) || ({ id: m.roomId, title: "", type: "group", members: [] } as RoomInfo))})</small>: {(m.text || "(attachment)").slice(0, 100)} <small>{fmtTime(m.createdAt)} IST</small>{m.attachment?.url ? <> · <a href={m.attachment.url} target="_blank" rel="noreferrer" className="inline-icon"><FileText size={12} aria-hidden="true" /> Open file</a></> : null}</span>
 <button onClick={() => adminDelete(["rooms", m.roomId, "messages", m.id], "Message")}>{t.delete}</button>
 </div>)}
 <h3 style={{ margin: 0 }}>{t.storiesAdmin}</h3>
        {adminStatuses.filter(st => adminMatch(st.name, st.text)).slice(0, 30).map(st => <div key={st.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
 <span style={{ flex: 1 }}><strong>{st.name}</strong>: {(st.text || "").slice(0, 100)} <small>{fmtTime(st.createdAt)} IST</small>{st.closeOnly ? " · close friends" : ""}{st.mediaUrl ? <> · <a href={st.mediaUrl} target="_blank" rel="noreferrer" className="inline-icon"><ImageIcon size={12} aria-hidden="true" /> Open photo/video</a></> : null}</span>
 <button onClick={() => adminDelete(["statuses", st.id], "Story")}>Delete story</button>
 <button onClick={() => adminBan(st.uid, true)}>Ban author</button>
 </div>)}
 <h3 className="inline-icon" style={{ margin: 0 }}><LayoutGrid size={16} aria-hidden="true" /> Feed posts — delete</h3>
        {posts.filter(p => adminMatch(p.name, p.text)).slice(0, 20).map(p => <div key={p.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
 <span style={{ flex: 1 }}><strong>{p.name}</strong>: {(p.text || "").slice(0, 100)} <small>{fmtTime(p.createdAt)} IST</small>{p.imageUrl ? <> · <a href={p.imageUrl} target="_blank" rel="noreferrer" className="inline-icon"><ImageIcon size={12} aria-hidden="true" /> Open photo</a></> : null}</span>
 <button onClick={() => adminDelete(["posts", p.id], "Post")}>{t.delete}</button>
 </div>)}
 <h3 className="inline-icon" style={{ margin: 0 }}><Users size={16} aria-hidden="true" /> Rooms / Groups / Channels / DMs — delete room, remove members</h3>
        {adminRoomsDeduped.filter(r => adminMatch(adminRoomTitle(r), r.title, r.type)).slice(0, 30).map(r => <div key={r.id} style={{ display: "grid", gap: 6 }}>
 <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
 <span style={{ flex: 1 }}><strong>{adminRoomTitle(r)}</strong> · {r.type} · {r.members?.length || 0}{" "}{(r.members?.length || 0) === 1 ? "member" : "members"}</span>
            {r.id !== "lobby" && <button onClick={() => adminDelete(["rooms", r.id], "Room")}>Delete room</button>}
 </div>
          {(r.members || []).length > 1 && <div className="chats-filters">{(r.members || []).map(uid => <button key={uid} style={{ fontSize: 11 }} onClick={() => adminRemoveMember(r.id, uid)}>Remove {profiles.find(x => x.uid === uid)?.displayName || uid.slice(0, 8)}</button>)}</div>}
 </div>)}
 <h3 className="inline-icon" style={{ margin: 0 }}><MessageSquare size={16} aria-hidden="true" /> Feed comments</h3>
        {adminComments.filter(c => adminMatch(c.name, c.text)).slice(0, 20).map(c => <div key={`${c.postId}_${c.id}`} style={{ display: "flex", gap: 8, alignItems: "center" }}>
 <span style={{ flex: 1 }}><strong>{c.name}</strong>: {(c.text || "").slice(0, 100)}</span>
 <button onClick={() => adminDelete(["posts", c.postId, "comments", c.id], "Comment")}>{t.delete}</button>
 </div>)}
 <h3 className="inline-icon" style={{ margin: 0 }}><Star size={16} aria-hidden="true" /> Highlights</h3>
        {adminHighlights.filter(h => adminMatch(h.title, h.text)).slice(0, 20).map(h => <div key={h.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
 <span style={{ flex: 1 }}><strong>{h.title}</strong>: {(h.text || "").slice(0, 100)}</span>
 <button onClick={() => adminDelete(["highlights", h.id], "Highlight")}>{t.delete}</button>
 </div>)}
 <p style={{ color: "var(--muted)", lineHeight: 1.6, margin: 0 }}>Deleting a room removes the room document; its old messages stay in Firestore but no one can open the room. Admins cannot read private profiles (email, FCM tokens, blocked/close-friends lists) or ROCK AI history — those stay owner-only in rules. Make an admin in Firebase Console: create <code>admins/{"{uid}"}</code> or set custom claim <code>admin: true</code>.</p>
 </div></section>}

    {panel === "chats" && <section style={{ display: "flex", minWidth: 0 }}>
 <div className={`wa-list ${mobileList ? "mobile-open" : ""}`} style={{ width: 300, flex: "none", borderRight: "1px solid var(--line)", display: "flex", flexDirection: "column", minHeight: 0 }}>
 <div className="chats-head">
 <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
 <strong style={{ fontSize: 18 }}>{t.chats}</strong>
 <button type="button" className="send-btn" aria-label="Create group / ഗ്രൂപ്പ് ഉണ്ടാക്കൂ" title="Create group" style={{ width: "auto", minHeight: 36, padding: "4px 12px", borderRadius: 999, fontWeight: 750, fontSize: 12.5, whiteSpace: "nowrap", flex: "none", display: "inline-flex", alignItems: "center", gap: 5 }} onClick={() => { setPanel("contacts"); window.setTimeout(() => document.getElementById("create-group")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80); }}><Users size={14} aria-hidden="true" /> Group <Plus size={14} aria-hidden="true" /></button>
 </div>
 <div className="search-box" style={{ margin: 0 }}><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder={t.searchChats} aria-label={t.searchChats} />{search && <button type="button" aria-label="Clear search / തിരച്ചിൽ മായ്ക്കൂ" onClick={() => setSearch("")}><X size={16} /></button>}</div>
 <div className="chats-filters">{[["All","All"],["Unread",`Unread${unreadRooms ? ` (${unreadRooms})` : ""}`],["Personal","Personal"],["Groups","Groups"],["Channels","Channels"],["Work","Work"],["Family","Family"]].map(([f, flabel]) =>
 <button key={f} type="button" aria-pressed={folderFilter === f} className="filter-chip" onClick={() => setFolderFilter(f)} style={{ borderRadius: 999, padding: "4px 12px", fontSize: 12, minHeight: 36, fontWeight: 700, whiteSpace: "nowrap" }}>{flabel}</button>)}</div><div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}><button onClick={() => setShowArchived(!showArchived)} style={{ textAlign: "left", background: "none", border: 0, color: "var(--muted)", fontSize: 12.5, padding: "2px 2px", minHeight: 32 }}><Archive size={14} /> {showArchived ? t.backToChats : t.archivedChats}</button><button type="button" onClick={() => setRecentMediaOpen(true)} aria-label="Recent media — received photos, videos and files" style={{ textAlign: "left", background: "none", border: 0, color: "var(--muted)", fontSize: 12.5, padding: "2px 2px", minHeight: 32 }}><ImageIcon size={14} /> Recent media</button><button type="button" aria-pressed={bulkSelect} onClick={() => bulkSelect ? exitBulkSelect() : setBulkSelect(true)} style={{ textAlign: "left", background: "none", border: 0, color: bulkSelect ? "var(--accent)" : "var(--muted)", fontSize: 12.5, padding: "2px 2px", minHeight: 32, fontWeight: bulkSelect ? 800 : undefined }}><Check size={14} /> {bulkSelect ? "Cancel select" : "Select chats"}</button></div>
 {bulkSelect && <div role="toolbar" aria-label="Bulk chat actions" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", paddingTop: 4 }}>
 <strong style={{ fontSize: 12.5 }}>{selectedChats.length} selected</strong>
 <button type="button" className="profile-btn inline-icon" disabled={bulkBusy || selectedChats.length === 0} onClick={() => bulkApplyPref({ archived: !showArchived }, showArchived ? `${selectedChats.length} chat archive-ൽ നിന്ന് എടുത്തു / Unarchived.` : `${selectedChats.length} chat archive ചെയ്തു — Archived-ൽ കാണാം / Archived.`)}><Archive size={14} aria-hidden="true" /> {showArchived ? "Unarchive" : "Archive"}</button>
 <button type="button" className="profile-btn inline-icon" disabled={bulkBusy || selectedChats.length === 0} onClick={() => bulkApplyPref({ muted: true }, `${selectedChats.length} chat mute ചെയ്തു / Muted.`)}><VolumeX size={14} aria-hidden="true" /> Mute</button>
 <button type="button" className="profile-btn inline-icon" disabled={bulkBusy || selectedChats.length === 0} onClick={() => setBulkDeleteConfirm(true)}><Trash2 size={14} aria-hidden="true" /> Delete</button>
 <button type="button" className="profile-btn" disabled={bulkBusy} onClick={exitBulkSelect}>Cancel</button>
 </div>}
 </div>
 <div className="chats-scroll" style={{ overflowY: "auto", flex: 1, minHeight: 0 }}>
 <button type="button" className="conversation" style={{ minHeight: 52 }} onClick={() => setPanel("support")}><span aria-hidden className="support-avatar-badge"><LifeBuoy size={22} /></span><span className="conversation-copy"><strong>Team Support</strong><span>{uiLang === "ml" ? "സഹായം ചോദിക്കൂ" : "Ask for help"}</span></span></button>
          {chatList.length === 0 && <div className="empty-search"><p>{showArchived ? t.noArchived : t.noChatsMatch}</p>{!showArchived && <div style={{display:"flex",gap:8,justifyContent:"center",flexWrap:"wrap"}}><button className="profile-btn" onClick={() => { setSearch(""); setFolderFilter("All"); }}>{t.clearSearch}</button><button className="profile-btn" onClick={() => setPanel("contacts")}>{t.openContacts}</button></div>}</div>}
          {chatList.map(r => <div key={r.id} className="chat-row"
            onTouchStart={e => { const t0 = e.touches[0]; swipeRef.current = { id: r.id, x: t0.clientX, y: t0.clientY, t: Date.now() }; }}
            onTouchMove={e => { const st = swipeRef.current; if (st && Math.hypot(e.touches[0].clientX - st.x, e.touches[0].clientY - st.y) > 12 && longPressRef.current) { clearTimeout(longPressRef.current); longPressRef.current = null; } }}
            onTouchEnd={e => { if (longPressRef.current) { clearTimeout(longPressRef.current); longPressRef.current = null; } const st = swipeRef.current; swipeRef.current = null; if (!st || st.id !== r.id) return; const dx = e.changedTouches[0].clientX - st.x; const dy = e.changedTouches[0].clientY - st.y; if (!bulkSelect && Math.abs(dx) > 72 && Math.abs(dx) > Math.abs(dy) * 1.6) { suppressChatClickRef.current = Date.now(); if (dx > 0) { setPref(r.id, { pinned: !prefs[r.id]?.pinned }); setNotice(prefs[r.id]?.pinned ? "Pin നീക്കി" : "Pin ചെയ്തു — മുകളിൽ നിൽക്കും"); } else { setPref(r.id, { archived: !prefs[r.id]?.archived }); setNotice(prefs[r.id]?.archived ? "Archive-ൽ നിന്ന് എടുത്തു" : "Archive ചെയ്തു — Archived-ൽ കാണാം"); } if (navigator.vibrate) navigator.vibrate(12); } }}>
 <button className={`conversation ${room.id === r.id ? "active" : ""}`} aria-pressed={bulkSelect ? selectedChats.includes(r.id) : undefined} onClick={() => { if (Date.now() - suppressChatClickRef.current < 450) return; if (bulkSelect) { toggleChatSelected(r.id); return; } setRoom({ ...r, title: roomTitle(r) }); setMobileList(false); }}>
 {bulkSelect && <span aria-hidden="true" style={{ width: 22, height: 22, flex: "none", display: "grid", placeItems: "center", borderRadius: 6, border: "2px solid var(--accent)", background: selectedChats.includes(r.id) ? "var(--accent)" : "transparent", color: "#fff" }}>{selectedChats.includes(r.id) && <Check size={14} strokeWidth={3} />}</span>}
 <Avatar name={roomTitle(r)} photo={roomPhoto(r)} className="avatar blue" online={isOnline(roomProfile(r), presenceNow)} />
 <span className="conversation-copy">
 <span className="chat-row-top"><strong>{prefs[r.id]?.pinned && <Pin size={12} aria-label="Pinned" />} {roomTitle(r)}<VerifiedBadge verified={r.type === "dm" ? roomProfile(r)?.verified : false} />{prefs[r.id]?.muted && <> <VolumeX size={12} aria-label="Muted" /></>}</strong>
                {r.lastAt && <time>{fmtTime(r.lastAt)}</time>}</span>
 <span className="chat-row-bottom">{(() => { const isUnread = r.id !== room.id && !!(r.lastAt && r.lastAt.toMillis() > (seenRooms[r.id] || 0)); const isMuted = !!prefs[r.id]?.muted; const draft = getDraft(r.id); const body = draft ? `Draft: ${draft}` : (r.lastAt && clearedRooms[r.id] && r.lastAt.toMillis() <= clearedRooms[r.id] ? "Chat cleared" : (r.lastMessage || (r.type === "group" ? `${r.members.length} ${r.members.length === 1 ? "member" : "members"}` : r.type === "dm" ? lastSeenText(profiles.find(p => p.uid === r.members.find(m => m !== user.uid))) : "Everyone signed in"))); return <><span className="chat-row-preview" style={isUnread && !isMuted ? { fontWeight: 700, color: "var(--text)" } : undefined}>{isUnread && !isMuted && <span className="unread-dot" aria-hidden="true" />}<PreviewText text={body} /></span>{isUnread && <span className={`unread-pill${isMuted ? " is-muted" : ""}`}>പുതിയത് · New</span>}</>; })()}</span>
 </span>
 </button>
 </div>)}
 </div>
 </div>

 <div className="conversation-panel" style={{ flex: 1, minWidth: 0 }}>
 <header className="conversation-header"><button className="back-btn" aria-label="All chats / എല്ലാ ചാറ്റുകളും" title="All chats / എല്ലാ ചാറ്റുകളും" onClick={() => setMobileList(true)}><ArrowLeft size={22} /></button><button type="button" aria-label="Open profile" onClick={() => { if (room.type === "dm" && otherUid) setProfileView(otherUid); if (room.type === "group") { setEditGroupName(room.title); setEditGroupDesc(room.description || ""); setEditSlowMode(room.slowModeSeconds || 0); setEditGroupVisibility(room.groupVisibility === "public" ? "public" : "private"); setGroupInfo(true); } }} className="chat-avatar-btn"><Avatar name={room.title} photo={roomPhoto(room)} className="avatar small blue" online={room.type === "dm" ? isOnline(otherProfile, presenceNow) : false} /></button>
 <button type="button" className="contact-heading" style={{background:"none",border:0,textAlign:"left",color:"inherit",cursor:"pointer"}} onClick={() => { if (room.type === "dm" && otherUid) setProfileView(otherUid); if (room.type === "group") { setEditGroupName(room.title); setEditGroupDesc(room.description || ""); setEditSlowMode(room.slowModeSeconds || 0); setEditGroupVisibility(room.groupVisibility === "public" ? "public" : "private"); setGroupInfo(true); } }} aria-label={room.type === "group" ? t.groupSettings : "Open profile"}><strong>{room.title}</strong><span>{headerSub}</span></button>
 <span className="header-tools">
            {showMsgSearch && <input autoFocus value={msgSearch} onChange={e => setMsgSearch(e.target.value)} placeholder="Search" aria-label="Search messages" className="header-search" />}
 <button className={showMsgSearch ? undefined : "hide-mobile-search"} aria-label={showMsgSearch ? "Close search" : "Search messages"} title="Search messages" onClick={() => { setShowMsgSearch(v => !v); if (showMsgSearch) setMsgSearch(""); }}>{showMsgSearch ? <X size={17} /> : <Search size={17} />}</button>
            {room.type === "group" && <span id="group-call-slot" style={{ display: "contents" }} />}
            {room.type === "dm" && <><button className="call-btn call-btn-labelled" aria-label="Voice call / വോയ്സ് കോൾ" title="Voice call / വോയ്സ് കോൾ" onClick={() => startCall(false)}><Phone size={20} /><span>Voice</span></button>
 <button className="call-btn call-btn-labelled" aria-label="Video call / വീഡിയോ കോൾ" title="Video call / വീഡിയോ കോൾ" onClick={() => startCall(true)}><Video size={21} /><span>Video</span></button></>}
            {dotsMenu("room", <>
              {(room.type === "dm" || room.type === "group") && <button role="menuitem" onClick={() => { setDotsOpen(""); if (room.type === "dm" && otherUid) setProfileView(otherUid); if (room.type === "group") { setEditGroupName(room.title); setEditGroupDesc(room.description || ""); setEditSlowMode(room.slowModeSeconds || 0); setEditGroupVisibility(room.groupVisibility === "public" ? "public" : "private"); setGroupInfo(true); } }}><Info size={16} /> {room.type === "group" ? "ഗ്രൂപ്പ് വിവരങ്ങൾ / Group info" : "പ്രൊഫൈൽ / Profile"}</button>}
 <button role="menuitem" onClick={() => { setDotsOpen(""); setShowMsgSearch(true); }}><Search size={16} /> സന്ദേശം തിരയൂ / Search messages</button>
              {room.type === "dm" && <><button role="menuitem" onClick={() => { setDotsOpen(""); startCall(false); }}><Phone size={16} /> വോയ്സ് കോൾ / Voice call</button>
 <button role="menuitem" onClick={() => { setDotsOpen(""); startCall(true); }}><Video size={16} /> വീഡിയോ കോൾ / Video call</button></>}
 <button role="menuitem" onClick={() => { setDotsOpen(""); setPref(room.id, { pinned: !prefs[room.id]?.pinned }); }}><Pin size={16} /> {prefs[room.id]?.pinned ? "പിൻ നീക്കൂ / Unpin chat" : "പിൻ ചെയ്യൂ / Pin chat"}</button>
 <button role="menuitem" onClick={() => { setDotsOpen(""); setPref(room.id, { muted: !prefs[room.id]?.muted }); }}><VolumeX size={16} /> {prefs[room.id]?.muted ? "ശബ്ദം ഓൺ / Unmute" : "ശബ്ദം ഓഫ് / Mute"}</button>
 <button role="menuitem" onClick={() => { setDotsOpen(""); setPref(room.id, { archived: !prefs[room.id]?.archived }); }}><Archive size={16} /> {prefs[room.id]?.archived ? "ആർക്കൈവിൽ നിന്ന് എടുക്കൂ / Unarchive" : "ആർക്കൈവ് / Archive chat"}</button>
 <button role="menuitem" onClick={() => { setDotsOpen(""); setChatThemeOpen(true); }}><Palette size={16} /> Chat theme · ഈ chat-ന്റെ നിറം/ഫോട്ടോ</button>
              <button role="menuitem" onClick={() => { setDotsOpen(""); setClearTarget({ id: room.id, title: room.title }); }}><Trash2 size={16} /> Clear chat / ചാറ്റ് clear ചെയ്യൂ</button>
 <button role="menuitem" onClick={() => { setDotsOpen(""); setMobileList(true); }}><ArrowLeft size={16} /> എല്ലാ ചാറ്റുകളും / All chats</button>
 </>)}
 </span>
 </header>
        {room.type === "group" && room.coverURL && <div aria-label="Group cover" style={{ height: 120, overflow: "hidden", borderBottom: "1px solid var(--line)" }}><ResolvedMedia url={room.coverURL} alt={`${room.title} cover`} cover /></div>}
        {room.type === "group" && <div style={{ padding: "8px 16px", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", borderBottom: "1px solid var(--line)", fontSize: 13 }}>
 <button type="button" className="profile-btn inline-icon" style={{ minHeight: 44, fontWeight: 750 }} onClick={() => { setEditGroupName(room.title); setEditGroupDesc(room.description || ""); setEditSlowMode(room.slowModeSeconds || 0); setEditGroupVisibility(room.groupVisibility === "public" ? "public" : "private"); setGroupInfo(true); }}><Users size={15} aria-hidden="true" /> {t.members} ({room.members.length}) · <Settings size={14} aria-hidden="true" /> {t.groupSettings}</button>
 <span style={{ color: "var(--muted)", overflowWrap: "anywhere" }}>{room.description || room.members.slice(0, 4).map(m => m === user.uid ? t.you : profiles.find(p => p.uid === m)?.displayName || "User").join(", ")}{room.members.length > 4 ? "…" : ""}</span>
 </div>}
            {(() => { const pinnedMsgs = msgs.filter(m => m.pinned && !m.deletedEveryone && !m.zap && !m.viewOnce && !(m.deletedFor || []).includes(user.uid) && !(m.expiresAtMs && m.expiresAtMs < Date.now())); if (!pinnedMsgs.length) return null; const cursorIdx = pinnedMsgs.findIndex(m => m.id === pinnedCursor); const shownIdx = cursorIdx >= 0 ? cursorIdx : pinnedMsgs.length - 1; const shown = pinnedMsgs[shownIdx]; const rawSender = shown.senderId === user.uid ? "You" : (profiles.find(pr => pr.uid === shown.senderId)?.displayName || shown.senderName || "Member"); const sender = rawSender.includes("@") ? "Member" : rawSender; const preview = shown.e2ee ? "Encrypted message" : shown.poll?.question ? `Poll: ${shown.poll.question}` : shown.text || (shown.attachment ? `${shown.attachment.type.startsWith("image/") ? "Photo" : shown.attachment.type.startsWith("video/") ? "Video" : shown.attachment.type.startsWith("audio/") ? "Voice/audio" : "File"}: ${shown.attachment.name}` : "Pinned message"); const go = (m: Msg) => { setPinnedCursor(m.id); const el = document.getElementById(`msg-${m.id}`); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.remove("msg-flash"); void el.offsetWidth; el.classList.add("msg-flash"); window.setTimeout(() => el.classList.remove("msg-flash"), 1800); } else setNotice("ആ pinned message ഇപ്പോൾ load ആയിട്ടില്ല — പഴയ messages load ചെയ്ത് നോക്കൂ."); }; return <div className="pinned-bar-wrap"><button type="button" className="pinned-bar" onClick={() => go(shown)} aria-label={`Pinned message ${shownIdx + 1} of ${pinnedMsgs.length} from ${sender}, go to it`}><Pin size={14} aria-hidden="true" /><span><strong>Pinned {shownIdx + 1}/{pinnedMsgs.length}</strong> · {sender}: {preview.slice(0, 90)}</span></button>{pinnedMsgs.length > 1 && <button type="button" className="pinned-next" onClick={() => go(pinnedMsgs[(shownIdx - 1 + pinnedMsgs.length) % pinnedMsgs.length])} aria-label="Next pinned message">Next ›</button>}</div>; })()}
 <div ref={msgAreaRef} className="message-area" style={(() => { const pref = prefs[room.id]; const img = chatBgResolved && chatBgResolved !== "error" ? chatBgResolved.url : ""; if (pref?.bgImage && img) return { backgroundImage: `linear-gradient(rgba(5,8,16,.55),rgba(5,8,16,.55)), url("${img}")`, backgroundSize: "cover", backgroundPosition: "center" }; if (pref?.bgColor) return { background: pref.bgColor }; const wp = WALLPAPERS[myProfile?.wallpaper || "default"]; const bg = wp ? (resolvedTheme === "light" ? wp.light : wp.dark) : ""; return bg ? { background: bg } : undefined; })()} onScroll={e => { const el = e.currentTarget; nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 180; if (!nearBottomRef.current) initialScrollUntilRef.current = 0; }} onLoadCapture={() => { const el = msgAreaRef.current; if (el && (nearBottomRef.current || Date.now() <= initialScrollUntilRef.current)) el.scrollTop = el.scrollHeight; }}>
 <div className="encryption-note"><ShieldCheck size={14} /> {room.type === "dm" ? "സ്വകാര്യ ചാറ്റ്: എഴുത്ത് സന്ദേശങ്ങൾ end-to-end encrypted ആണ് — നിങ്ങൾക്കും ഈ ആൾക്കും മാത്രം വായിക്കാം. Photo/file, poll, പഴയ സന്ദേശങ്ങൾ encrypted അല്ല. / Private chat: text is end-to-end encrypted; attachments, polls and old messages are not." : room.type === "group" ? "ഗ്രൂപ്പ് ചാറ്റ്: അംഗങ്ങൾക്ക് എല്ലാവർക്കും സന്ദേശം കാണാം, end-to-end encrypted അല്ല. / Group chat: all members can read messages; not end-to-end encrypted." : "ഈ room-ലെ സന്ദേശങ്ങൾ end-to-end encrypted അല്ല. / Messages here are not end-to-end encrypted."}</div>
          {room.type === "dm" && msgs.some(m => m.text.startsWith("Encrypted message (old key")) && <div className="e2ee-key-note" role="status"><span className="inline-icon" style={{ alignItems: "flex-start" }}><Lock size={14} style={{ marginTop: 3 }} aria-hidden="true" /> <span>ചില പഴയ encrypted messages ഈ device-ൽ തുറക്കില്ല — key മാറി (പുതിയ phone/browser/domain). പഴയ backup code ഉണ്ടെങ്കിൽ Settings → Encryption key backup-ൽ restore ചെയ്യൂ. പുതിയ messages സാധാരണ പോലെ work ചെയ്യും. / Some old encrypted messages cannot open here because the key changed (new phone/browser/domain). Restore your backup code in Settings → Encryption key backup if you have one. New messages work normally.</span></span><button type="button" onClick={() => setPanel("settings")}>Settings</button></div>}
          {rawMsgs.length >= msgLimit && <button type="button" className="profile-btn" style={{ alignSelf: "center", margin: "8px auto" }} onClick={() => setMsgLimit(n => n + 100)}><ChevronUp size={16} /> പഴയ സന്ദേശങ്ങൾ / Load older messages</button>}
          {visibleMsgs.length === 0 && <div className="empty-search">{uiLang === "ml" ? "ഇതുവരെ സന്ദേശമില്ല. താഴെ എഴുതി അയയ്ക്കൂ — അല്ലെങ്കിൽ മുകളിലെ Voice / Video button ഉപയോഗിച്ച് വിളിക്കൂ." : "No messages yet. Write below, or tap Voice / Video above to call."}</div>}
          {visibleMsgs.map((m, mi) => {
            const mine = m.senderId === user.uid;
            const readOthers = (m.readBy || []).filter(x => x !== user.uid).length;
            const reactionGroups = new Map<string, Set<string>>();
            const perUserReactions = new Map<string, string>();
            Object.entries(m.reactions || {}).forEach(([key, value]) => {
              if (typeof value === "string") perUserReactions.set(key, value);
              else if (Array.isArray(value)) value.forEach(uid => {
                if (typeof uid === "string") {
                  if (!reactionGroups.has(key)) reactionGroups.set(key, new Set());
                  reactionGroups.get(key)!.add(uid);
                }
              });
            });
            perUserReactions.forEach((emoji, uid) => {
              reactionGroups.forEach(users => users.delete(uid));
              if (!reactionGroups.has(emoji)) reactionGroups.set(emoji, new Set());
              reactionGroups.get(emoji)!.add(uid);
            });
            const dayKey = m.createdAt ? m.createdAt.toDate().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) : "";
            const prevDayKey = mi > 0 && visibleMsgs[mi - 1].createdAt ? visibleMsgs[mi - 1].createdAt!.toDate().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) : "";
            const todayKey = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
            const yKey = new Date(Date.now() - 86400000).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
            return <div key={m.id} style={{ display: "contents" }}>{dayKey && dayKey !== prevDayKey && <div className="day-divider">{dayKey === todayKey ? "Today" : dayKey === yKey ? "Yesterday" : dayKey}</div>}<div id={`msg-${m.id}`} className={`message-row ${mine ? "mine" : ""}${activeMsgId === m.id ? " actions-open" : ""}`}
                onMouseEnter={() => { if (window.matchMedia("(hover:hover) and (pointer:fine)").matches) setActiveMsgId(m.id); }}
                onContextMenu={e => { e.preventDefault(); setActiveMsgId(activeMsgId === m.id ? "" : m.id); }}
                onPointerDown={e => { if ((e.target as HTMLElement).closest("button,a,input,textarea,select,summary")) return; if (msgPressRef.current) clearTimeout(msgPressRef.current); msgPressRef.current = setTimeout(() => setActiveMsgId(m.id), 450); }}
                onPointerUp={() => { if (msgPressRef.current) clearTimeout(msgPressRef.current); }}
                onPointerLeave={() => { if (msgPressRef.current) clearTimeout(msgPressRef.current); }}
                onClick={e => { if ((e.target as HTMLElement).closest("button,a,input,textarea,select,summary,.reaction-picker-pop")) return; setActiveMsgId(activeMsgId === m.id ? "" : m.id); }}>
 <div className="bubble-wrap">{!mine && <button className="message-meta" onClick={() => setProfileView(m.senderId)} title="Open public profile" aria-label={`Open public profile: ${m.senderName || "User"}`} style={{ padding: 0, textAlign: "left", display: "inline-flex", gap: 6, alignItems: "center" }}><Avatar name={m.senderName || "User"} photo={visiblePhoto(m.senderId, profiles.find(p => p.uid === m.senderId)?.photoURL)} className="avatar tiny blue" />{m.senderName || "User"}<VerifiedBadge verified={profiles.find(p => p.uid === m.senderId)?.verified} /></button>}
 <div className="bubble">
                  {m.pinned && <span className="msg-badge"><Pin size={10} aria-hidden="true" /> Pinned</span>}{m.zap ? <span className="msg-badge"><Zap size={10} aria-hidden="true" /> Zap · 24h</span> : m.expiresAtMs ? <span className="msg-badge"><Timer size={10} aria-hidden="true" /> Disappearing</span> : null}{m.forwarded && <span className="msg-badge"><CornerUpRight size={10} aria-hidden="true" /> Forwarded</span>}{m.silent && <span className="msg-badge"><VolumeX size={10} aria-hidden="true" /> Silent</span>}
                  {m.replyTo && ((m.replyTo.text || "").startsWith("Story:") || m.replyTo.text === "Story photo/video" ? <button className="reply-quote reply-quote-btn" onClick={() => { const si = viewableStories.findIndex(x => x.id === m.replyTo!.id); if (si >= 0) setStoryView(si); else setNotice("ആ story ഇപ്പോൾ ലഭ്യമല്ല (expired/deleted). / That story is no longer available."); }} title="Open story / Story തുറക്കൂ" aria-label="Open the story this reply is about"><strong>{m.replyTo.senderName}</strong><div>{m.replyTo.text}</div><div className="inline-icon" style={{ marginTop: 2, fontWeight: 700 }}><Aperture size={12} aria-hidden="true" /> Story തുറക്കൂ / Open story</div></button> : <div className="reply-quote"><strong>{m.replyTo.senderName}</strong><div>{m.replyTo.text}</div></div>)}
                  {m.deletedEveryone ? <em className="inline-icon" style={{ opacity: .72 }}><Ban size={13} aria-hidden="true" /> This message was deleted</em> : /^Encrypted message\b/.test(m.text) ? <span className="inline-icon" style={{ opacity: .85 }}><Lock size={13} aria-hidden="true" /> {m.text}</span> : m.text}
{m.attachment && !m.deletedEveryone && (m.zap ? (mine || openedZap.has(m.id) ? <div style={{ marginTop: m.text ? 8 : 0 }} onContextMenu={e => e.preventDefault()} draggable={false}><AttachmentView attachment={m.attachment} viewOnce mine={mine} senderName={mine ? myName() : (profiles.find(pr => pr.uid === m.senderId)?.displayName || m.senderName || "User")} senderFrame={mine ? myProfile?.frame : profiles.find(pr => pr.uid === m.senderId)?.frame} senderPhoto={mine ? (myProfile?.photoURL || user.photoURL || undefined) : visiblePhoto(m.senderId, profiles.find(pr => pr.uid === m.senderId)?.photoURL || m.senderPhoto)} /><div className="inline-icon" style={{ fontSize: 11, opacity: .75, flexWrap: "wrap" }}><Zap size={11} aria-hidden="true" /> Zap{mine ? ` — ${(m.viewedBy || []).length} opened` : ""} · {Math.max(0, Math.ceil(((m.expiresAtMs || 0) - Date.now()) / 3600000))}h-ൽ മറയും / disappears · screenshot തടയാൻ പറ്റില്ല{!mine && <button type="button" className="profile-btn inline-icon" style={{ minHeight: 36, marginLeft: 6 }} onClick={() => setOpenedZap(prev => { const n = new Set(prev); n.delete(m.id); return n; })}><X size={13} aria-hidden="true" /> അടയ്ക്കൂ · Close</button>}</div></div> : <button className="profile-btn inline-icon" style={{ marginTop: 8, minHeight: 44 }} onClick={() => { setOpenedZap(prev => new Set(prev).add(m.id)); if (db) updateDoc(doc(db, "rooms", room.id, "messages", m.id), { viewedBy: arrayUnion(user.uid) }).catch(() => {}); }}><Zap size={15} aria-hidden="true" /> Zap {m.attachment.type.startsWith("video/") ? "video" : "photo"} — {(m.viewedBy || []).includes(user.uid) ? "വീണ്ടും കാണൂ · Replay" : "കാണൂ · View"} (24h-ൽ മറയും)</button>) : (m.viewOnce && !mine && (m.viewedBy || []).includes(user.uid) && !openedOnce.has(m.id) ? <div className="inline-icon" style={{ marginTop: 8, opacity: .75 }}><Eye size={14} aria-hidden="true" /> View-once photo — opened, ഇനി കാണില്ല</div> : m.viewOnce && !mine && !openedOnce.has(m.id) ? <button className="profile-btn inline-icon" style={{ marginTop: 8 }} onClick={() => { setOpenedOnce(prev => new Set(prev).add(m.id)); if (db) updateDoc(doc(db, "rooms", room.id, "messages", m.id), { viewedBy: arrayUnion(user.uid) }).catch(() => {}); setTimeout(() => setOpenedOnce(prev => { const n = new Set(prev); n.delete(m.id); return n; }), 10000); }}><Eye size={14} aria-hidden="true" /> ഒരിക്കൽ കാണൂ · View once (10 sec)</button> : <div style={{ marginTop: m.text ? 8 : 0 }} onContextMenu={m.viewOnce ? e => e.preventDefault() : undefined} draggable={!m.viewOnce}><AttachmentView attachment={m.attachment} viewOnce={!!m.viewOnce} mine={mine} senderName={mine ? myName() : (profiles.find(pr => pr.uid === m.senderId)?.displayName || m.senderName || "User")} senderFrame={mine ? myProfile?.frame : profiles.find(pr => pr.uid === m.senderId)?.frame} senderPhoto={mine ? (myProfile?.photoURL || user.photoURL || undefined) : visiblePhoto(m.senderId, profiles.find(pr => pr.uid === m.senderId)?.photoURL || m.senderPhoto)} />{m.viewOnce && <div className="inline-icon" style={{ fontSize: 11, opacity: .75 }}><Eye size={11} aria-hidden="true" /> View once{mine ? " — receiver ഒരിക്കൽ മാത്രം കാണും" : " — 10 sec-ൽ മറയും"} · screenshot തടയാൻ പറ്റില്ല</div>}</div>))}
                  {m.poll && <div className="poll-options" style={{ display: "grid", gap: 6, marginTop: 8, minWidth: 200, width: "100%" }}>
                    {m.poll.options.map((opt, i) => { const votes = Object.values(m.poll?.votes || {}); const n = votes.filter(v => v === i).length; const pct = votes.length ? Math.round((n / votes.length) * 100) : 0;
                      return <button key={i} className="poll-option" aria-pressed={m.poll?.votes?.[user.uid] === i} onClick={() => vote(m, i)} style={{ width: "100%", whiteSpace: "normal", overflowWrap: "anywhere", textAlign: "left", padding: "7px 10px", backgroundImage: `linear-gradient(90deg, ${mine ? "rgba(255,255,255,.28)" : "var(--accent-soft)"} ${pct}%, transparent ${pct}%)` }}>
                        {m.poll?.votes?.[user.uid] === i && <span className="poll-check" aria-hidden="true"><Check size={11} strokeWidth={3} /></span>}<span>{opt} · {pct}% ({n})</span></button>; })}
 <span style={{ fontSize: 10, opacity: .75 }}>{Object.keys(m.poll.votes || {}).length}{" "}{Object.keys(m.poll.votes || {}).length === 1 ? "vote" : "votes"}</span>
 </div>}
                  {reactionGroups.size > 0 && <div className="reaction-list" aria-label="Message reactions">{Array.from(reactionGroups.entries()).filter(([, users]) => users.size > 0).map(([emoji, users]) => <button key={emoji} type="button" className={`reaction-chip ${users.has(user.uid) ? "selected" : ""}`} aria-pressed={users.has(user.uid)} aria-label={`${emoji}, ${users.size} ${users.size === 1 ? "reaction" : "reactions"}${users.has(user.uid) ? ", selected by you" : ""}`} onClick={() => toggleMessageReaction(m, emoji)}>{emoji} <span>{users.size}</span></button>)}</div>}
 </div>
 <div className="message-meta"><time>{fmtTime(m.createdAt) || "Sending…"}</time>
                  {m.editedAt && <span>edited{(m.editHistory || []).length ? ` (was: ${(m.editHistory || []).join(" → ")})` : ""}</span>}
                  {mine && (readOthers > 0 ? <span className="read-tick" title={`Read by ${readOthers}`}><CheckCheck size={14} /></span> : <Check size={14} />)}
                  {!m.deletedEveryone && <button type="button" className="msg-actions-toggle" aria-label="Message options / സന്ദേശ ഓപ്ഷനുകൾ" aria-expanded={activeMsgId === m.id} title="Options / ഓപ്ഷനുകൾ" onClick={() => setActiveMsgId(activeMsgId === m.id ? "" : m.id)}><MoreHorizontal size={16} aria-hidden="true" /></button>}
                  {!m.deletedEveryone && activeMsgId === m.id && <span className="msg-actions" onClickCapture={e => { if ((e.target as HTMLElement).closest("button") && !(e.target as HTMLElement).closest(".reaction-picker")) setActiveMsgId(""); }}>
 <button aria-label="Reply / മറുപടി" title="Reply / മറുപടി" onClick={() => { setReplyTo(m); setEditing(null); }}><Reply size={13} /></button>
 <details className="reaction-picker">
 <summary aria-label="Add a reaction / റിയാക്ഷൻ" title="React / റിയാക്ഷൻ"><Smile size={16} /></summary>
 <div className="reaction-picker-pop" role="group" aria-label="Choose a reaction">
                        {["❤️", "👍", "😂", "😮", "🙏", "🔥"].map(emoji => <button key={emoji} type="button" aria-label={`React with ${emoji}`} aria-pressed={m.reactions?.[user.uid] === emoji} onClick={event => { toggleMessageReaction(m, emoji); (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); }}>{emoji}</button>)}
 </div>
 </details>
 <button aria-label="Translate / വിവർത്തനം" title="Translate / വിവർത്തനം" onClick={() => translateMsg(m)}><Globe size={16} /></button>
 <button aria-label="Message info / വിവരം" title="Info / വിവരം" onClick={() => setNotice(`Sent ${fmtTime(m.createdAt)} · Read by ${(m.readBy || []).filter(x => x !== user.uid).length} · Reactions ${Object.keys(m.reactions || {}).length}`)}><Info size={16} /></button>
 {!m.zap && !m.viewOnce && <button aria-label="Pin message / പിൻ" title="Pin / പിൻ" onClick={() => msgAction(m, "pin")}><Pin size={13} fill={m.pinned ? "currentColor" : "none"} /></button>}<button aria-label="Star / സ്റ്റാർ" title="Star / സ്റ്റാർ" onClick={() => msgAction(m, "star")}><Star size={13} fill={starred.has(`${room.id}_${m.id}`) ? "currentColor" : "none"} /></button>
                    {!m.viewOnce && !m.zap && <button aria-label="Forward / ഫോർവേഡ്" title="Forward / ഫോർവേഡ്" onClick={() => setForwardMsg(m)}><Forward size={13} /></button>}
                    {!mine && <button aria-label="Report message" title="Report / റിപ്പോർട്ട്" onClick={() => reportContent("message", m.senderId, m.senderName || "User", { roomId: room.id, messageId: m.id, snapshotText: m.text || "(photo/file)", mediaUrl: m.attachment?.url })}><Flag size={16} /></button>}
                    {mine && !m.zap && <button aria-label="Edit / തിരുത്തൂ" title="Edit / തിരുത്തൂ" onClick={() => { setEditing(m); setText(m.text || ""); setReplyTo(null); }}><Pencil size={13} /></button>}
 <button aria-label="Delete for me / എനിക്ക് delete" title="Delete for me / എനിക്ക് delete" onClick={() => msgAction(m, "deleteMe")}><Trash2 size={13} /></button>
                    {mine && <button aria-label="Delete for everyone / എല്ലാവർക്കും delete" title="Delete for everyone / എല്ലാവർക്കും delete" onClick={() => msgAction(m, "deleteEveryone")}><Ban size={13} /></button>}
 </span>}
 </div></div></div></div>;
          })}
 <div ref={endRef} /></div>
        {forwardMsg && <div style={{ padding: "10px 16px", borderTop: "1px solid var(--line)", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
 <span>Forward to:</span>
          {[lobby, ...myRooms].map(r => <button key={r.id} onClick={() => doForward(r)} style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>{r.type === "lobby" && <LobbyLogo size={22} />}{roomTitle(r)}</button>)}
 <button aria-label="Cancel forward" onClick={() => setForwardMsg(null)}><X size={14} /></button>
 </div>}
 <div className="composer-wrap">
          {(replyTo || editing) && <div style={{ padding: "6px 14px", color: "var(--muted)", fontSize: 12, display: "flex", gap: 8 }}>
 <span>{editing ? "Editing message" : `Replying to ${replyTo?.senderName || "User"}: ${(replyTo?.text || "").slice(0, 80)}`}</span>
 <button aria-label="Cancel" onClick={() => { setReplyTo(null); setEditing(null); setText(""); }}><X size={13} /></button></div>}
          {uploadPct !== null && <div role="status" style={{ padding: "6px 14px", color: "var(--muted)" }}>Uploading… {uploadPct}%<div className="upload-track"><i style={{ width: `${uploadPct}%` }} /></div></div>}
          {showPoll && <div style={{ display: "grid", gap: 8, padding: "8px 14px" }}>
 <input value={pollQ} onChange={e => setPollQ(e.target.value)} placeholder="Poll question" aria-label="Poll question" maxLength={300} />
 <textarea className="poll-textarea" value={pollOpts} onChange={e => setPollOpts(e.target.value)} aria-label="Poll options, one per line" rows={3} />
 <button className="send-btn" style={{ width: "auto", height: 40, fontWeight: 800, padding: "0 18px" }} onClick={sendPoll}>Send poll</button>
 </div>}
          {storageDown && <div role="status" className="storage-note inline-icon" style={{ flexWrap: "wrap" }}><AlertCircle size={14} aria-hidden="true" /> {uiLang === "ml" ? "Free upload 5 MB വരെ work ചെയ്യും. 5–25 MB file-ന് Storage (Blaze) വേണം, പരമാവധി 25 MB." : "Free uploads work up to 5 MB. Files from 5–25 MB need Storage (Blaze), max 25 MB."} <button onClick={() => setStorageDown(false)}>OK</button></div>}
          {composerMoreOpen && <div className="composer-more-body" role="group" aria-label="കൂടുതൽ ഓപ്ഷനുകൾ / More options">
 <button type="button" aria-pressed={showPoll} onClick={() => { setShowPoll(!showPoll); setComposerMoreOpen(false); }}><BarChart3 size={15} aria-hidden="true" /> Poll</button>
            {room.type === "group" && <button type="button" onClick={() => { setShowEvents(true); setComposerMoreOpen(false); }}><CalendarClock size={15} aria-hidden="true" /> Event · പരിപാടി</button>}
 <button type="button" onClick={() => { shareLocation(); setComposerMoreOpen(false); }}><MapPin size={15} aria-hidden="true" /> Location</button>
 <button type="button" onClick={() => { sendDice(); setComposerMoreOpen(false); }}><Dices size={15} aria-hidden="true" /> Dice</button>
 <button type="button" aria-pressed={viewOnceNext} onClick={() => { setViewOnceNext(!viewOnceNext); setNotice(!viewOnceNext ? "View once ON — ഇനി photo attach ചെയ്യൂ" : "View once OFF"); setComposerMoreOpen(false); }}><Eye size={15} aria-hidden="true" /> View once</button>
 {(room.type === "dm" || room.type === "group") && <button type="button" onClick={() => { setZapOpen(true); setComposerMoreOpen(false); }}><Zap size={15} aria-hidden="true" /> Zap camera (24h)</button>}
 <label><input type="checkbox" checked={disappear} onChange={e => setDisappear(e.target.checked)} /><Timer size={14} aria-hidden="true" /> Disappearing (1h)</label>
 <label><input type="checkbox" checked={silent} onChange={e => setSilent(e.target.checked)} /><VolumeX size={14} aria-hidden="true" /> Silent send</label>
 <label className="composer-schedule-row"><CalendarClock size={14} aria-hidden="true" /> <span>Schedule</span> <input type="datetime-local" value={scheduleAt} onChange={e => setScheduleAt(e.target.value)} aria-label="Schedule message" style={{ flex: 1, minWidth: 0 }} /></label>
 <div className="composer-search-row" style={{ display: "flex", alignItems: "center", gap: 6 }}><Search size={14} aria-hidden="true" /><input value={msgSearch} onChange={e => setMsgSearch(e.target.value)} placeholder="Message search" aria-label="Search messages in this chat" style={{ flex: 1, minWidth: 0 }} />{msgSearch && <button type="button" aria-label="Clear search" onClick={() => setMsgSearch("")}><X size={14} /></button>}</div>
            {scheduled.length > 0 && <span className="composer-search-row" style={{ color: "var(--muted)", fontSize: 12 }}>{scheduled.length} scheduled (sends while app open)</span>}
 </div>}
          {room.type === "channel" && room.createdBy !== user.uid
            ? <div className="inline-icon" style={{ padding: "12px 16px", color: "var(--muted)", flexWrap: "wrap" }}><Megaphone size={15} aria-hidden="true" /> Channel — only the admin can post.{!room.members.includes(user.uid) && <button onClick={() => joinRoom(room)} style={{ marginLeft: 8 }}>Join channel</button>}</div>
            : <div className="composer">
 <input ref={fileRef} type="file" accept="image/*,video/*,audio/*,application/pdf,text/plain,application/zip" style={{ display: "none" }} aria-label="Attach image, video or file" onChange={e => { const f = e.target.files?.[0]; if (f) { const ft = fileTypeOf(f); if (ft.startsWith("image/") && ft !== "image/gif" && ft !== "image/svg+xml") openPhotoEditor(f); else uploadFile(f); } e.target.value = ""; }} />
 <button type="button" className={`composer-tools-btn${composerMoreOpen ? " is-open" : ""}`} aria-label="കൂടുതൽ ഓപ്ഷനുകൾ / More options" aria-expanded={composerMoreOpen} title="Tools: Poll, Location, Dice, View once, Schedule" onClick={() => setComposerMoreOpen(v => !v)}>{composerMoreOpen ? <X size={17} aria-hidden="true" /> : <Plus size={18} aria-hidden="true" />}{(disappear || silent || scheduleAt || showPoll || viewOnceNext) && <span className="composer-active-dot" aria-hidden="true" />}</button>
 <button type="button" aria-label="Attach image, video or file (free up to 5 MB)" title="Attach — free up to 5 MB, up to 25 MB needs Storage/Blaze" onClick={() => fileRef.current?.click()} disabled={uploadPct !== null}><Paperclip size={18} aria-hidden="true" /></button>
 {(room.type === "dm" || room.type === "group") && <button type="button" aria-label="Zap camera — photo or 12s video, disappears in 24 hours" title="Zap — camera only, 24h-ൽ മറയും" onClick={() => setZapOpen(true)} disabled={uploadPct !== null}><Zap size={18} aria-hidden="true" /></button>}
 <button type="button" aria-label="Stickers" title="Stickers / സ്റ്റിക്കറുകൾ" onClick={() => setStickers(!stickers)}><Smile size={19} aria-hidden="true" /></button>
 <textarea value={text} maxLength={2000} rows={Math.min(5, Math.max(1, text.split("\n").length + Math.floor(text.length / 40)))} onChange={e => onType(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} placeholder={editing ? (uiLang === "ml" ? "സന്ദേശം തിരുത്തൂ…" : "Edit message…") : (uiLang === "ml" ? "സന്ദേശം എഴുതൂ…" : "Message…")} aria-label="Write a message" style={{ flex: "1 1 140px", minWidth: 0, resize: "none", maxHeight: 120, overflowY: "auto", background: "transparent", border: 0, outline: 0, color: "inherit", fontSize: 16, lineHeight: 1.4, padding: "8px 4px" }} />
            {text.trim() || editing
              ? <button className="send-btn" onClick={send} aria-label="Send message"><Send size={17} /></button>
              : <button className={`send-btn${recording ? " rec-send-btn" : ""}`} onClick={toggleRecording} aria-label={recording ? "Stop and send voice note" : "Record voice note"} title="Voice note">{recording ? <Square size={16} /> : <Mic size={17} />}</button>}
 </div>}
          {stickers && <div style={{ display: "grid", gap: 8, padding: "8px 2px" }}>
 <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
 <input ref={stickerFileRef} type="file" accept="image/*" style={{ display: "none" }} aria-label="Add sticker photo" onChange={e => { const f = e.target.files?.[0]; if (f) addCustomSticker(f); }} />
 <button type="button" className="profile-btn profile-btn-primary inline-icon" onClick={() => stickerFileRef.current?.click()}><Plus size={15} aria-hidden="true" /> Sticker add ചെയ്യൂ · Add sticker</button>
 <span style={{ color: "var(--muted)", fontSize: 12 }}>Photo തിരഞ്ഞെടുക്കൂ, sticker ആയി save ആകും · Pick a photo, saved as your sticker</span>
 </div>
            {customStickers.length > 0 && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{customStickers.map((src, i) => <span key={i} style={{ position: "relative", display: "inline-block" }}><button type="button" aria-label="Send my sticker" onClick={() => sendCustomSticker(src)} style={{ padding: 0, border: 0, background: "transparent", cursor: "pointer" }}><img src={src} alt="My sticker" style={{ width: 72, height: 72, objectFit: "cover", borderRadius: 16, display: "block" }} /></button><button type="button" aria-label="Remove sticker" onClick={() => removeCustomSticker(src)} style={{ position: "absolute", top: -6, right: -6, width: 24, height: 24, minWidth: 24, minHeight: 24, padding: 0, display: "grid", placeItems: "center", borderRadius: 999, border: 0, background: "#e11d48", color: "#fff", cursor: "pointer", lineHeight: 1 }}><X size={13} aria-hidden="true" /></button></span>)}</div>}
 <input value={stickerSearch} onChange={e => setStickerSearch(e.target.value)} placeholder="Sticker തിരയൂ · Search (happy, love, സ്നേഹം…)" aria-label="Search stickers" style={{ minHeight: 42 }} />
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>{([["😀","happy smile സന്തോഷം"],["😂","laugh funny ചിരി"],["❤️","love heart സ്നേഹം"],["👍","ok good ശരി"],["🙏","thanks please നന്ദി"],["🔥","fire super തീ"],["🎉","party congrats ആഘോഷം"],["😮","wow surprise അത്ഭുതം"],["😢","sad cry സങ്കടം"],["👏","clap great കൈയടി"],["💯","perfect best മികച്ചത്"],["🌹","rose flower പൂവ്"],["😍","love cute ഇഷ്ടം"],["🤔","think doubt സംശയം"],["😴","sleep tired ഉറക്കം"],["🥳","birthday party പിറന്നാൾ"]] as [string,string][]).filter(([,k]) => !stickerSearch.trim() || k.toLowerCase().includes(stickerSearch.trim().toLowerCase())).map(([e]) => <button key={e} style={{ fontSize: 30, background: "transparent", border: 0, cursor: "pointer" }} aria-label={`Send sticker ${e}`} onClick={() => { sendToRoom(room.id, { text: e }).catch(err => fail(err, "Sticker failed")); setStickers(false); }}>{e}</button>)}</div>
 </div>}
          {recording && <div role="status" aria-label="Recording voice note" className="rec-bar"><span aria-hidden="true" className="rec-dot" /><span className="rec-timer">Record ചെയ്യുന്നു · {Math.floor(recSecs / 60)}:{String(recSecs % 60).padStart(2, "0")}</span><button type="button" className="profile-btn" onClick={cancelRecording}><Trash2 size={16} /> ഒഴിവാക്കൂ · Cancel</button><button type="button" className="profile-btn profile-btn-primary" onClick={toggleRecording}><Send size={16} /> നിർത്തി അയയ്ക്കൂ · Stop &amp; send</button></div>}
 <div className="composer-hint"><span>{recording ? `${recSecs} sec — അയയ്ക്കാൻ Stop & send, ഒഴിവാക്കാൻ Cancel` : "Enter = അയയ്ക്കൂ / Enter to send"}</span><span>Firestore real-time</span></div></div>
 </div>
 </section>}

    <ZapCamera open={zapOpen} roomLabel={roomTitle(room)} onClose={() => setZapOpen(false)} onSend={sendZap} />
    {callState && !callMin && (
 <IosCallScreen
        peerName={callState.peerName}
        video={callState.video}
        status={callState.status}
        incoming={callState.incoming}
        callSecs={callSecs}
        muted={muted}
        camOff={camOff}
        speaker={speaker}
        callVol={callVol}
        callSwap={callSwap}
        facing={facing}
        labels={{
          mute: t.mute,
          unmute: t.unmute,
          cameraOn: t.cameraOn,
          cameraOff: t.cameraOff,
          flipCamera: t.flipCamera,
          shareScreen: t.shareScreen,
          speaker: t.speaker,
          earpiece: t.earpiece,
          fullScreen: t.fullScreen,
          accept: t.accept,
          reject: t.reject,
          endCall: t.endCall,
        }}
        remoteVideoRef={remoteVideoRef}
        localVideoRef={localVideoRef}
        onMinimize={() => setCallMin(true)}
        onSwap={() => setCallSwap(v => !v)}
        onToggleMute={toggleMute}
        onToggleCam={toggleCam}
        onFlipCamera={() => switchCamera()}
        onShareScreen={shareScreen}
        onToggleSpeaker={toggleSpeaker}
        onChangeVol={changeCallVol}
        onFullScreen={() => {
          const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
          (el.requestFullscreen?.() || el.webkitRequestFullscreen?.())?.catch?.(() => {});
        }}
        onAccept={acceptCall}
        onEnd={(reject) => endCall(reject)}
      />
    )}

    {callState && callMin && <div className="call-island call-mini" role="status" aria-label="Ongoing call, minimized"
      style={callMiniPos ? { left: callMiniPos.x, top: callMiniPos.y, right: "auto", bottom: "auto" } : undefined}
      onPointerDown={e => { if ((e.target as HTMLElement).closest(".call-mini-controls")) return; const el = e.currentTarget; const r = el.getBoundingClientRect(); const dx = e.clientX - r.left; const dy = e.clientY - r.top; let moved = false; const mv = (ev: PointerEvent) => { moved = true; setCallMiniPos({ x: Math.min(Math.max(6, ev.clientX - dx), window.innerWidth - r.width - 6), y: Math.min(Math.max(6, ev.clientY - dy), window.innerHeight - r.height - 6) }); }; const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); if (moved) suppressChatClickRef.current = Date.now(); }; window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up); }}>
 <button type="button" className="call-island-main" onClick={() => { if (Date.now() - suppressChatClickRef.current < 350) return; setCallMin(false); }} aria-label="Open call full screen / കോൾ വലുതാക്കൂ" title="തൊട്ട് വലുതാക്കൂ · വലിച്ചിടാം (drag)">
        {callState.video
          ? <span className="call-mini-stage"><video ref={remoteVideoRef} autoPlay playsInline className="call-mini-video" aria-label="Remote video" />{!camOff && <video ref={localVideoRef} autoPlay playsInline muted className="call-mini-local" aria-label="Your video" />}</span>
          : <><video ref={remoteVideoRef} autoPlay playsInline className="ios-hidden-media" /><span className="call-island-avatar">{(callState.peerName || "R").slice(0, 1).toUpperCase()}</span></>}
 <span className="call-island-copy"><strong>{callState.peerName}</strong><span>{callState.video ? "Video" : "Voice"} · {callState.status}{callState.status === "Connected" ? ` · ${String(Math.floor(callSecs / 60)).padStart(2, "0")}:${String(callSecs % 60).padStart(2, "0")}` : ""} · തൊട്ട് തുറക്കൂ</span></span>
 </button>
 <span className="call-mini-controls">
        {callState.incoming && <button type="button" aria-label="Accept call / കോൾ എടുക്കൂ" title="Accept / എടുക്കൂ" style={{ background: "#57d6a0", color: "#06281a", fontWeight: 900 }} onClick={acceptCall}><Phone size={19} /></button>}
 <button type="button" aria-label={muted ? "Unmute" : "Mute"} title={muted ? "Unmute" : "Mute"} onClick={toggleMute}>{muted ? <MicOff size={19} /> : <Mic size={19} />}</button>
 <button type="button" aria-label={camOff ? "Video on — switch to video call" : "Video off — back to voice call"} title={camOff ? "Video ON ചെയ്യൂ" : "Voice ആക്കൂ"} onClick={toggleCam}>{camOff ? <VideoOff size={19} /> : <Video size={19} />}</button>
        {callState.video && <button type="button" aria-label="Picture in picture, smallest" title="PiP · ഏറ്റവും ചെറുത്" onClick={() => void enterSmallestPip(remoteVideoRef.current)}><PictureInPicture2 size={19} /></button>}
 <button type="button" aria-label={speaker ? "Speaker on, tap to turn off" : "Speaker off, tap to turn on"} title={speaker ? "Speaker ON" : "Speaker OFF"} onClick={toggleSpeaker}>{speaker ? <Volume2 size={19} /> : <Headphones size={19} />}</button>
 <button type="button" className="call-island-end" aria-label={t.endCall} title={t.endCall} onClick={() => endCall(false)}><PhoneOff size={19} /></button>
 </span>
 </div>}
    {groupCtx && <GroupCall user={user} roomId={groupCtx.id} roomTitle={groupCtx.title} members={groupCtx.members} myName={myName()} nameOf={uid => profiles.find(x => x.uid === uid)?.displayName || "User"} disabled={!!callState} headerSlot={room.type === "group" && room.id === groupCtx.id && panel === "chats"} onNotice={setNotice} onError={setError} onCallChange={(active, mini) => setGroupCall(prev => prev.active === active && prev.mini === mini ? prev : { active, mini })} />}
 <nav className="mobile-nav" aria-label="Main">
 <button type="button" className={panel === "home" ? "selected" : ""} aria-current={panel === "home" ? "page" : undefined} onClick={() => setPanel("home")}><HomeIcon /><span>{t.home}</span></button>
 <button type="button" className={panel === "chats" ? "selected" : ""} aria-current={panel === "chats" ? "page" : undefined} onClick={() => { setPanel("chats"); setMobileList(true); }}><MessageCircle /><span>{t.chat}</span>{unreadRooms > 0 && <b className="nav-badge" aria-label={`${unreadRooms} unread chats`}>{unreadRooms > 99 ? "99+" : unreadRooms}</b>}</button>
 <button type="button" className={panel === "contacts" ? "selected" : ""} aria-current={panel === "contacts" ? "page" : undefined} onClick={() => setPanel("contacts")}><Users /><span>{t.contacts}</span></button>
 <button type="button" className={panel === "calls" ? "selected" : ""} aria-current={panel === "calls" ? "page" : undefined} onClick={() => setPanel("calls")}><Phone /><span>{t.calls}</span></button>
 <button type="button" className={panel === "status" ? "selected" : ""} aria-current={panel === "status" ? "page" : undefined} onClick={() => setPanel("status")} aria-label={t.story}><Aperture /><span>{t.story}</span></button>
 <button type="button" className={panel === "ai" ? "selected" : ""} aria-current={panel === "ai" ? "page" : undefined} onClick={() => setPanel("ai")}><Bot /><span>AI</span></button>
 <button type="button" className={panel === "feed" ? "selected" : ""} aria-current={panel === "feed" ? "page" : undefined} onClick={() => setPanel("feed")}><LayoutGrid /><span>{t.feed}</span></button>
 <button type="button" className={panel === "settings" ? "selected" : ""} aria-current={panel === "settings" ? "page" : undefined} onClick={() => setPanel("settings")}><Settings /><span>{t.settings}</span></button>
 {isAdmin && <button type="button" className={panel === "admin" ? "selected" : ""} aria-current={panel === "admin" ? "page" : undefined} onClick={() => setPanel("admin")}><ShieldCheck /><span>{t.admin}</span></button>}
 </nav>
    {error && <div className="toast" role="alert"><Info size={15} /><span>{error}</span><button aria-label={t.close} title={t.close} onClick={() => setError("")}><X size={16} /></button></div>}
    {notice && <div className="toast" role="status"><Info size={15} /><span>{notice}</span><button aria-label={t.close} title={t.close} onClick={() => setNotice("")}><X size={16} /></button></div>}
    {clearTarget && <div role="dialog" aria-modal="true" aria-label="Clear chat" className="modal-backdrop" onClick={() => { if (!clearBusy) setClearTarget(null); }}>
 <div className="modal-card" onClick={e => e.stopPropagation()}>
 <h2><Trash2 size={18} aria-hidden="true" /> Clear chat?</h2>
 <p>{clearTarget.title} — എല്ലാ സന്ദേശങ്ങളും നിങ്ങളുടെ ഫോണിൽ നിന്ന് clear ആകും. മറ്റുള്ളവർക്ക് അവരുടെ copy ഉണ്ടാകും. / All messages will be cleared for you only. Other people keep their copy.</p>
 <div className="modal-actions">
 <button type="button" className="profile-btn" disabled={clearBusy} onClick={() => setClearTarget(null)}>Cancel / വേണ്ട</button>
 <button type="button" className="profile-btn btn-danger-solid inline-icon" disabled={clearBusy} onClick={clearChat}><Trash2 size={15} aria-hidden="true" /> {clearBusy ? "Clearing…" : "Clear chat"}</button>
 </div>
 </div>
 </div>}
    {bulkDeleteConfirm && <div role="dialog" aria-modal="true" aria-label="Delete selected chats" className="modal-backdrop" onClick={() => { if (!bulkBusy) setBulkDeleteConfirm(false); }}>
 <div className="modal-card" onClick={e => e.stopPropagation()}>
 <h2><Trash2 size={18} aria-hidden="true" /> {selectedChats.length} chat delete ചെയ്യണോ?</h2>
 <p>തിരഞ്ഞെടുത്ത {selectedChats.length} chat-ലെയും എല്ലാ സന്ദേശങ്ങളും നിങ്ങളുടെ ഫോണിൽ നിന്ന് delete ആകും. മറ്റുള്ളവർക്ക് അവരുടെ copy ഉണ്ടാകും. ഇത് തിരികെ എടുക്കാൻ പറ്റില്ല. / All messages in the {selectedChats.length} selected chats will be deleted for you only. Other people keep their copy. This cannot be undone.</p>
 <div className="modal-actions">
 <button type="button" className="profile-btn" disabled={bulkBusy} onClick={() => setBulkDeleteConfirm(false)}>Cancel / വേണ്ട</button>
 <button type="button" className="profile-btn btn-danger-solid inline-icon" disabled={bulkBusy || selectedChats.length === 0} onClick={bulkDeleteChats}><Trash2 size={15} aria-hidden="true" /> {bulkBusy ? "Deleting…" : `Delete ${selectedChats.length} chats`}</button>
 </div>
 </div>
 </div>}
  
    {showEvents && room.type === "group" && db && <div role="dialog" aria-label="Group events" className="profile-full">
 <button aria-label={t.close} onClick={() => setShowEvents(false)} style={{justifySelf:"end",minWidth:48,minHeight:48}}><X size={24} /></button>
 <h2 style={{margin:0,fontSize:26,textAlign:"center",overflowWrap:"anywhere"}}>{room.title} · Events</h2>
 <GroupEvents db={db} roomId={room.id} roomTitle={room.title} uid={user.uid} myName={myName()} canModerate={isGroupAdmin} onNotice={setNotice} onError={setError} announce={async (text) => { await sendToRoom(room.id, { text }); }} />
 </div>}
    {groupInfo && room.type === "group" && <div role="dialog" aria-label={t.groupSettings} className="profile-full">
 <button aria-label={t.close} onClick={() => setGroupInfo(false)} style={{justifySelf:"end",minWidth:48,minHeight:48}}><X size={24} /></button>
      {room.coverURL && <div aria-label="Group cover" style={{ width: "min(720px,100%)", aspectRatio: "16/7", overflow: "hidden", borderRadius: 18 }}><ResolvedMedia url={room.coverURL} alt={`${room.title} cover`} cover /></div>}
      {room.photoURL ? <ResolvedMedia url={room.photoURL} alt={room.title} /> : <Avatar name={room.title} className="avatar blue" />}
 <div className="inline-icon" style={{fontWeight:800}}><Settings size={15} aria-hidden="true" /> {t.groupSettings} · Group settings</div>
 <h2 style={{margin:0,fontSize:30,textAlign:"center",overflowWrap:"anywhere"}}>{room.title}</h2>
      {room.description && <p style={{margin:0,maxWidth:560,textAlign:"center",lineHeight:1.6}}>{room.description}</p>}
 <div>{room.members.length} {t.members} · {room.groupVisibility === "public" ? "Public group" : "Private group"}</div>
 <button type="button" className="profile-btn inline-icon" onClick={async () => { const link = `${window.location.origin}/?group=${room.id}`; try { await navigator.clipboard.writeText(link); setNotice("Group invite link copy ചെയ്തു. / Group invite link copied."); } catch { setNotice(link); } }}><Copy size={14} aria-hidden="true" /> Group invite link copy ചെയ്യൂ</button>
 {isGroupAdmin && groupJoinRequests.length > 0 && <div style={{display:"grid",gap:8,width:"min(560px,100%)"}}><h3 style={{margin:0}}>Join requests ({groupJoinRequests.length})</h3>{groupJoinRequests.map(req => <div key={req.uid} style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",border:"1px solid var(--line)",borderRadius:16,padding:10}}><strong style={{flex:"1 1 180px"}}>{req.name}</strong><button type="button" className="profile-btn profile-btn-primary" onClick={() => decideGroupJoin(req.uid, true)}>Approve</button><button type="button" className="profile-btn" onClick={() => decideGroupJoin(req.uid, false)}>Reject</button></div>)}</div>}
 <input ref={changeGroupPhotoRef} type="file" accept="image/*" style={{ display: "none" }} aria-label="Change group photo" onChange={e => { const f = e.target.files?.[0]; if (f) changeGroupPhoto(f); }} />
 <input ref={changeGroupCoverRef} type="file" accept="image/*" style={{ display: "none" }} aria-label="Set group cover image" onChange={e => pickGroupCover(e.target.files?.[0] || null)} />
      {isGroupAdmin ? <div style={{display:"grid",gap:10,width:"min(560px,100%)"}}>
 <button className="profile-btn profile-btn-primary inline-icon" style={{minHeight:52,fontSize:16,fontWeight:800}} onClick={() => changeGroupPhotoRef.current?.click()}><Camera size={16} aria-hidden="true" /> {t.changePhoto}</button>
 <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button type="button" className="profile-btn inline-icon" style={{minHeight:52,flex:"1 1 200px",fontWeight:800}} onClick={() => changeGroupCoverRef.current?.click()}><Camera size={16} aria-hidden="true" /> {room.coverURL ? "Cover മാറ്റൂ / Change group cover" : "Cover വെക്കൂ / Set group cover"}</button>{room.coverURL && <button type="button" className="profile-btn inline-icon" style={{minHeight:52}} onClick={removeGroupCover}><Trash2 size={15} aria-hidden="true" /> Cover നീക്കൂ / Remove cover</button>}</div>
 <label>{t.groupName}<input value={editGroupName} onChange={e => setEditGroupName(e.target.value)} maxLength={80} style={{width:"100%",marginTop:6}} /></label>
 <label>{t.groupDesc}<textarea value={editGroupDesc} onChange={e => setEditGroupDesc(e.target.value)} maxLength={300} rows={3} style={{width:"100%",marginTop:6}} /></label>
 <label>Slow mode · സ്ലോ മോഡ് (spam കുറയ്ക്കാൻ)<select aria-label="Group slow mode" value={editSlowMode} onChange={e => setEditSlowMode(Number(e.target.value))} style={{width:"100%",marginTop:6,minHeight:48}}><option value={0}>OFF · ഓഫ്</option><option value={5}>ON · 5 സെക്കൻഡ് ഇടവേള</option><option value={10}>ON · 10 സെക്കൻഡ് ഇടവേള</option><option value={30}>ON · 30 സെക്കൻഡ് ഇടവേള</option><option value={60}>ON · 60 സെക്കൻഡ് ഇടവേള</option></select><small style={{color:"var(--muted)"}}>ON ആക്കിയാൽ admin അല്ലാത്ത അംഗങ്ങൾക്ക് ഇടവേള കഴിഞ്ഞേ വീണ്ടും message അയക്കാൻ പറ്റൂ. Admin-ന് ഇടവേള ഇല്ല.</small></label>
 <label>Group visibility<select aria-label="Edit group visibility" value={editGroupVisibility} onChange={e => setEditGroupVisibility(e.target.value as "public" | "private")} style={{width:"100%",minHeight:48,marginTop:6}}><option value="private">Private — invite + admin approval</option><option value="public">Public — discoverable + direct join</option></select></label>
 <button className="profile-btn profile-btn-primary inline-icon" style={{minHeight:52,fontWeight:800}} onClick={saveGroupEdit}><Check size={16} aria-hidden="true" /> {t.saveGroup}</button>
 <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><select aria-label={t.addMember} value={addSel} onChange={e => setAddSel(e.target.value)} style={{flex:"1 1 200px",minHeight:48}}><option value="">{t.addMember}…</option>{profiles.filter(p => !room.members.includes(p.uid)).map(p => <option key={p.uid} value={p.uid}>{p.displayName || "User"}</option>)}</select><button className="profile-btn inline-icon" disabled={!addSel} onClick={addMember}><Plus size={15} aria-hidden="true" /> {t.addMember}</button></div>
 </div> : <p style={{color:"var(--muted)",textAlign:"center",maxWidth:520}}>{t.onlyAdminsEdit}</p>}
      {db && <GroupEvents db={db} roomId={room.id} roomTitle={room.title} uid={user.uid} myName={myName()} canModerate={isGroupAdmin} onNotice={setNotice} onError={setError} announce={async (text) => { await sendToRoom(room.id, { text }); }} />}
 <div style={{display:"grid",gap:10,width:"min(560px,100%)",border:"1px solid var(--line)",borderRadius:16,padding:14}}>
 <strong>Group status · ഗ്രൂപ്പ് സ്റ്റാറ്റസ്</strong>
 <span style={{color:"var(--muted)",fontSize:13.5,lineHeight:1.5}}>{groupStatusPerm === "admins" ? "Admin-ന് മാത്രം post ചെയ്യാം. അംഗങ്ങൾക്ക് കാണാനും react ചെയ്യാനും പറ്റും. / Only admins can post. Members can view and react." : "എല്ലാ അംഗങ്ങൾക്കും post ചെയ്യാം. / Everyone in the group can post."}</span>
 {isGroupAdmin && <div style={{display:"flex",gap:8,flexWrap:"wrap"}} role="group" aria-label="Who can post group status">
 <button className="profile-btn" aria-pressed={groupStatusPerm === "everyone"} style={groupStatusPerm === "everyone" ? {fontWeight:850,outline:"2px solid var(--accent)"} : undefined} onClick={() => setGroupStatusPermission("everyone")}>Everyone · എല്ലാവരും</button>
 <button className="profile-btn" aria-pressed={groupStatusPerm === "admins"} style={groupStatusPerm === "admins" ? {fontWeight:850,outline:"2px solid var(--accent)"} : undefined} onClick={() => setGroupStatusPermission("admins")}>Only admins · Admin മാത്രം</button>
 </div>}
 {canPostGroupStatus ? <div style={{display:"grid",gap:8}}>
 <label>Group status<input value={groupStatusText} onChange={e => setGroupStatusText(e.target.value)} maxLength={300} placeholder="Group status എഴുതൂ… / Write a group status…" style={{width:"100%",marginTop:6}} /></label>
 <button className="profile-btn profile-btn-primary" style={{minHeight:48,fontWeight:800}} disabled={groupStatusBusy || !groupStatusText.trim()} onClick={postGroupStatus}>{groupStatusBusy ? "Posting…" : "Post group status · Post ചെയ്യൂ"}</button>
 </div> : <span style={{color:"var(--muted)",fontSize:13.5}}>നിങ്ങൾക്ക് post ചെയ്യാൻ പറ്റില്ല, പക്ഷേ കാണാനും react ചെയ്യാനും പറ്റും. / You cannot post, but you can view and react.</span>}
 {statuses.filter(st => st.groupId === room.id).sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0)).slice(0, 20).map(st => <div key={st.id} style={{display:"grid",gap:6,borderTop:"1px solid var(--line)",paddingTop:10}}>
 <span><strong>{st.name}</strong> · <span style={{overflowWrap:"anywhere"}}>{st.text}</span></span>
 {st.mediaUrl && <ResolvedMedia url={st.mediaUrl} alt={st.text} />}
 <span style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center"}}>
 {["❤️","👍","😂","😮","🙏"].map(emoji => <button key={emoji} className="profile-btn" aria-label={`React ${emoji}`} aria-pressed={st.reactions?.[user.uid] === emoji} style={st.reactions?.[user.uid] === emoji ? {outline:"2px solid var(--accent)"} : undefined} onClick={() => reactGroupStatus(st, emoji)}>{emoji}{Object.values(st.reactions || {}).filter(r => r === emoji).length ? ` ${Object.values(st.reactions || {}).filter(r => r === emoji).length}` : ""}</button>)}
 {st.uid === user.uid && <button className="profile-btn" onClick={() => deleteStory(st)}>Delete · ഡിലീറ്റ്</button>}
 </span>
 </div>)}
 {statuses.filter(st => st.groupId === room.id).length === 0 && <span style={{color:"var(--muted)",fontSize:13.5}}>Group status ഇല്ല. / No group status yet.</span>}
 </div>
 <h3 className="inline-icon" style={{margin:"8px 0 0"}}><Users size={16} aria-hidden="true" /> {t.members} ({room.members.length})</h3>
 <div style={{display:"grid",gap:8,width:"min(560px,100%)"}}>
        {room.members.map(m => { const mp = m === user.uid ? myProfile : profiles.find(p => p.uid === m); const mname = m === user.uid ? `${myName()} (${t.you})` : mp?.displayName || "User"; const role = m === room.createdBy ? `${t.creator}` : (room.admins || []).includes(m) ? `${t.groupAdmin}` : t.member; return <div key={m} style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",border:"1px solid var(--line)",borderRadius:16,padding:10}}>
 <button type="button" onClick={() => { setGroupInfo(false); setProfileView(m); }} aria-label={`Profile: ${mname}`} style={{display:"flex",gap:10,alignItems:"center",flex:"1 1 200px",minWidth:0,textAlign:"left",background:"transparent",border:0,color:"inherit"}}><Avatar name={mname} photo={visiblePhoto(m, mp?.photoURL || (m === user.uid ? user.photoURL || undefined : undefined))} className="avatar blue" online={isOnline(mp, presenceNow)} /><span style={{minWidth:0}}><strong style={{display:"block",overflowWrap:"anywhere"}}>{mname}<VerifiedBadge verified={mp?.verified} /></strong><small style={{color:"var(--muted)"}}>{role}{mp?.username ? ` · @${mp.username}` : ""}</small></span></button>
          {m !== user.uid && <button className="profile-btn inline-icon" onClick={() => { setGroupInfo(false); openDmByUid(m, mp?.displayName); }}><MessageCircle size={14} aria-hidden="true" /> DM</button>}
          {isGroupCreator && m !== room.createdBy && ((room.admins || []).includes(m) ? <button className="profile-btn" onClick={() => toggleGroupAdmin(m, false)}>{t.removeAdmin}</button> : <button className="profile-btn inline-icon" onClick={() => toggleGroupAdmin(m, true)}><ShieldCheck size={14} aria-hidden="true" /> {t.makeAdmin}</button>)}
          {isGroupAdmin && m !== room.createdBy && m !== user.uid && <button className="profile-btn inline-icon" onClick={() => removeGroupMember(m)}><Trash2 size={14} aria-hidden="true" /> {t.removeMember}</button>}
 </div>; })}
 </div>
 </div>}
    {groupCoverEdit && room.type === "group" && <div role="dialog" aria-modal="true" aria-label="Edit group cover" className="modal-backdrop" onClick={() => { if (!groupCoverEdit.busy) closeGroupCoverEdit(); }}>
 <div className="modal-card" style={{ width: "min(640px,100%)" }} onClick={e => e.stopPropagation()}>
 <h2>Group cover edit · crop / position / zoom</h2>
 <p style={{ color: "var(--muted)", margin: 0 }}>Photo വലിച്ചിടൂ (drag) അല്ലെങ്കിൽ slider ഉപയോഗിക്കൂ. Save ചെയ്താൽ ഈ frame-ൽ കാണുന്നതുപോലെ cover ആകും. / Drag the photo or use the sliders; what is in the frame becomes the cover.</p>
 <div role="img" aria-label="Group cover preview" style={{ position: "relative", width: "100%", aspectRatio: "16/7", overflow: "hidden", borderRadius: 16, background: "#000", touchAction: "none", cursor: "grab" }}
   onPointerDown={e => { const r = e.currentTarget.getBoundingClientRect(); groupCoverDragRef.current = { px: e.clientX, py: e.clientY, x: groupCoverEdit.x, y: groupCoverEdit.y, w: r.width, h: r.height }; e.currentTarget.setPointerCapture(e.pointerId); }}
   onPointerMove={e => { const d = groupCoverDragRef.current; if (!d) return; const nx = Math.min(100, Math.max(0, d.x - (e.clientX - d.px) / d.w * 100)); const ny = Math.min(100, Math.max(0, d.y - (e.clientY - d.py) / d.h * 100)); setGroupCoverEdit(prev => prev ? { ...prev, x: nx, y: ny } : prev); }}
   onPointerUp={() => { groupCoverDragRef.current = null; }} onPointerCancel={() => { groupCoverDragRef.current = null; }}>
  {/* eslint-disable-next-line @next/next/no-img-element */}
  <img src={groupCoverEdit.url} alt="Group cover to edit" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: `${groupCoverEdit.x}% ${groupCoverEdit.y}%`, transform: `scale(${groupCoverEdit.zoom})`, transformOrigin: `${groupCoverEdit.x}% ${groupCoverEdit.y}%`, userSelect: "none" }} />
 </div>
 <label>Zoom · വലുതാക്കൂ ({groupCoverEdit.zoom.toFixed(1)}×)<input type="range" min={100} max={300} value={Math.round(groupCoverEdit.zoom * 100)} aria-label="Cover zoom" onChange={e => setGroupCoverEdit({ ...groupCoverEdit, zoom: Number(e.target.value) / 100 })} style={{ width: "100%" }} /></label>
 <label>Left–right · ഇടത്–വലത് ({Math.round(groupCoverEdit.x)}%)<input type="range" min={0} max={100} value={Math.round(groupCoverEdit.x)} aria-label="Cover horizontal position" onChange={e => setGroupCoverEdit({ ...groupCoverEdit, x: Number(e.target.value) })} style={{ width: "100%" }} /></label>
 <label>Up–down · മുകളിൽ–താഴെ ({Math.round(groupCoverEdit.y)}%)<input type="range" min={0} max={100} value={Math.round(groupCoverEdit.y)} aria-label="Cover vertical position" onChange={e => setGroupCoverEdit({ ...groupCoverEdit, y: Number(e.target.value) })} style={{ width: "100%" }} /></label>
 <div className="modal-actions">
 <button type="button" className="profile-btn" disabled={groupCoverEdit.busy} onClick={() => setGroupCoverEdit({ ...groupCoverEdit, zoom: 1, x: 50, y: 50 })}>Reset</button>
 <button type="button" className="profile-btn" disabled={groupCoverEdit.busy} onClick={closeGroupCoverEdit}>Cancel · വേണ്ട</button>
 <button type="button" className="profile-btn profile-btn-primary inline-icon" disabled={groupCoverEdit.busy} onClick={saveGroupCover}><Check size={15} aria-hidden="true" /> {groupCoverEdit.busy ? "Saving…" : "Save cover · സേവ് ചെയ്യൂ"}</button>
 </div>
 </div>
 </div>}
    {profileView && (() => { const isMe = profileView === user.uid; const raw = profiles.find(x => x.uid === profileView) || (isMe ? myProfile : (fetchedProfile?.uid === profileView ? fetchedProfile : otherProfile)); const pp = raw ? { uid: profileView, displayName: raw.displayName, username: raw.username, photoURL: raw.photoURL, coverURL: raw.coverURL, profileMusic: raw.profileMusic, bio: raw.bio, verified: raw.verified, deactivated: raw.deactivated, frame: raw.frame, online: raw.online, lastSeen: raw.lastSeen, accountPrivacy: raw.accountPrivacy, profilePicVisibility: raw.profilePicVisibility, followers: raw.followers } : undefined; const pHighlights = [...new Map([...highlights.filter(h => h.uid === profileView && (!h.closeOnly || isMe || (h.audience || []).includes(user.uid))), ...profileHighlights].map(h => [h.id, h])).values()].sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0)); const pfFollowers = [...new Set([...profileFollows.followers, ...(pp?.followers || [])])]; const pfFollowing = [...new Set([...profileFollows.following, ...(isMe ? (myProfile?.following || []) : [])])]; const gone = !!pp?.deactivated && !isMe; const lockedProfile = !isMe && pp?.accountPrivacy === "private" && !isApprovedFollower(profileView); const hidden = gone || lockedProfile; const shownPhoto = gone ? undefined : visiblePhoto(profileView, pp?.photoURL); const pname = pp?.displayName || (isMe ? myName() : "User"); const pPosts = [...new Map([...posts.filter(x => x.uid === profileView), ...profilePosts].map(x => [x.id, x])).values()].sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0)); const pPhotos = pPosts.filter(x => !!x.imageUrl); const pStories = statuses.filter(x => x.uid === profileView && (isMe || !x.closeOnly)); const pLikes = pPosts.reduce((n, x) => n + (x.likes || []).length, 0); const pPoints = pPosts.length * 10 + pLikes * 2 + pStories.length * 5;
 return <div role="dialog" aria-label={`Public profile: ${pname}`} className="profile-full public-profile">
 <div className="profile-cover-bg">{pp?.coverURL && !hidden ? <button type="button" className="profile-cover-bg-btn" aria-label="View cover photo large" onClick={() => setPhotoView({ url: pp.coverURL || "", name: `${pname} cover` })}><ResolvedMedia url={pp.coverURL} alt="Cover" /></button> : <span className="profile-cover-bg-empty" aria-hidden="true" />}<span className="profile-cover-shade" aria-hidden="true" /><button aria-label="Close profile" className="profile-close-btn" onClick={() => setProfileView(null)}><X size={24} /></button></div>
 {shownPhoto && !gone ? <button type="button" className={`profile-pic-btn profile-pic-large${pp?.frame && pp.frame !== "none" ? ` avatar-frame frame-${pp.frame}` : ""}`} aria-label={`View ${pname} profile photo large`} onClick={() => setPhotoView({ url: shownPhoto || "", name: pname })}><ResolvedMedia url={shownPhoto} alt={pname} /></button> : <Avatar name={pname} className="avatar blue" />}
 <h2 className="public-profile-name">{pname}<VerifiedBadge verified={pp?.verified} /></h2>
 {gone && <p className="public-profile-note">ഈ account ഇപ്പോൾ deactivated ആണ്. / This account is deactivated.</p>}{lockedProfile && !gone && <p className="public-profile-note">ഈ account private ആണ്. Follow request accept ചെയ്താൽ മാത്രം profile മുഴുവൻ കാണാം. / This account is private. Follow to request access.</p>}{pp?.username && <div className="public-profile-handle">@{pp.username}</div>}<div className="inline-icon public-profile-presence">{isOnline(pp as Profile | undefined, presenceNow) ? <><span style={{ width: 8, height: 8, borderRadius: "50%", background: "#30d158", display: "inline-block" }} aria-hidden="true" /> Online</> : lastSeenText(pp || undefined)}</div>{pp?.bio && !hidden && <p style={{maxWidth:520,textAlign:"center",lineHeight:1.6,margin:0}}>{pp.bio}</p>}{isMe && <small className="public-profile-note">ഇത് മറ്റുള്ളവർ കാണുന്ന നിങ്ങളുടെ public profile ആണ്. Email/Gmail, phone, private chats ഒന്നും ഇവിടെ കാണിക്കില്ല. / This is your public profile as others see it.</small>}
 {!hidden && <div className="public-profile-main-stats" role="group" aria-label="Posts, followers and following"><button type="button" onClick={() => setProfileList("posts")} aria-label={`Posts ${pPosts.length}, open list`}><strong>{pPosts.length}</strong><span>Posts · പോസ്റ്റുകൾ</span></button><button type="button" onClick={() => setProfileList("followers")} aria-label={`Followers ${pfFollowers.length}, open list`}><strong>{pfFollowers.length}</strong><span>Followers · പിന്തുടരുന്നവർ</span></button><button type="button" onClick={() => setProfileList("following")} aria-label={`Following ${pfFollowing.length}, open list`}><strong>{pfFollowing.length}</strong><span>Following · പിന്തുടരുന്നത്</span></button></div>}
 {!hidden && <div className="public-profile-stats"><span><strong>{pPhotos.length}</strong>Photos</span><span><strong>{pStories.length}</strong>Stories</span><span><strong>{pLikes}</strong>Likes</span>{isMe && <span><strong>{profileViewsCount === null ? "—" : profileViewsCount}</strong>Profile views (only you)</span>}</div>}
 {!hidden && profileList && <div role="dialog" aria-modal="true" aria-label={profileList === "posts" ? "Posts list" : profileList === "followers" ? "Followers list" : "Following list"} className="modal-backdrop" onClick={() => setProfileList(null)}><div className="modal-card profile-list-card" onClick={e => e.stopPropagation()}><h2>{profileList === "posts" ? `Posts (${pPosts.length})` : profileList === "followers" ? `Followers (${pfFollowers.length})` : `Following (${pfFollowing.length})`}</h2>{profileList === "posts" ? (pPosts.length === 0 ? <p className="profile-note">ഇതുവരെ posts ഇല്ല. / No posts yet.</p> : pPosts.map(post => <article key={post.id} className="public-post-row profile-list-post"><div>{post.text}</div>{post.imageUrl && <ResolvedMedia url={post.imageUrl} alt="Post" />}<small className="inline-icon"><Heart size={13} aria-hidden="true" /> {(post.likes || []).length} · {fmtTime(post.createdAt)}</small></article>)) : ((profileList === "followers" ? pfFollowers : pfFollowing).length === 0 ? <p className="profile-note">{profileList === "followers" ? "ഇതുവരെ followers ഇല്ല." : "ആരെയും follow ചെയ്യുന്നില്ല."}</p> : (profileList === "followers" ? pfFollowers : pfFollowing).map(uid2 => { const pr = profiles.find(x => x.uid === uid2); const nm = pr?.displayName || "User"; return <button type="button" key={uid2} className="profile-list-row" onClick={() => { setProfileList(null); setProfileView(uid2); }} aria-label={`Open profile of ${nm}`}><Avatar name={nm} photo={visiblePhoto(uid2, pr?.photoURL)} className="avatar blue" online={isOnline(pr, presenceNow)} frame={pr?.frame} /><span><strong>{nm}<VerifiedBadge verified={pr?.verified} /></strong>{pr?.username && <small>@{pr.username}</small>}</span></button>; }))}<div className="modal-actions"><button type="button" className="profile-btn" onClick={() => setProfileList(null)}>Close · അടയ്ക്കൂ</button></div></div></div>}
 {!hidden && <div className="rock-points"><strong className="inline-icon"><Star size={16} aria-hidden="true" /> {pPoints} ROCK points</strong><small>Posts {pPosts.length} × 10 + likes received {pLikes} × 2 + stories {pStories.length} × 5</small></div>}
 {!hidden && pp?.profileMusic?.streamUrl && <ProfileMusicPlayer music={pp.profileMusic} resolveUrl={async (url) => (await resolveUpload(url)).url} />}
 {!isMe && !gone && <div style={{display:"flex",gap:10,flexWrap:"wrap",justifyContent:"center"}}><button className="profile-btn profile-btn-primary inline-icon" onClick={() => { setProfileView(null); openDmByUid(profileView, pname); }}><MessageCircle size={15} aria-hidden="true" /> {t.messageDm}</button><button className="profile-btn inline-icon" aria-pressed={followStateOf(profileView) !== "none"} onClick={() => toggleFollow(profileView)}>{followLabel(profileView)}</button><button className="profile-btn inline-icon" disabled={!!callState} onClick={() => { setProfileView(null); void startCallTo({ uid: profileView, displayName: pname, photoURL: pp?.photoURL } as Profile, false); }}><Phone size={15} aria-hidden="true" /> {t.voiceCall}</button><button className="profile-btn inline-icon" disabled={!!callState} onClick={() => { setProfileView(null); void startCallTo({ uid: profileView, displayName: pname, photoURL: pp?.photoURL } as Profile, true); }}><Video size={15} aria-hidden="true" /> {t.videoCall}</button><button className="profile-btn inline-icon" aria-pressed={(myProfile?.closeFriends || []).includes(profileView)} onClick={() => toggleCloseFriend(profileView)}><Star size={15} fill={(myProfile?.closeFriends || []).includes(profileView) ? "currentColor" : "none"} aria-hidden="true" /> Close friend</button><button className="profile-btn inline-icon" aria-pressed={mutedUsers.has(profileView)} onClick={() => toggleMuteUser(profileView)}><VolumeX size={15} aria-hidden="true" /> {mutedUsers.has(profileView) ? "Unmute" : "Mute"}</button><button className="profile-btn inline-icon" onClick={() => toggleBlock(profileView, !blocked.has(profileView))}><Ban size={15} aria-hidden="true" /> {blocked.has(profileView) ? "Unblock" : "Block"}</button></div>}
 {!hidden && pHighlights.length > 0 && <section className="public-profile-section" aria-label="Highlights"><h3>Highlights ({pHighlights.length})</h3><div className="highlight-circles">{pHighlights.map(h => <button type="button" key={h.id} className="highlight-circle" onClick={() => openHighlight(h, pHighlights)} aria-label={`Open highlight ${h.title || "Story"}`}><span className="highlight-circle-ring"><Star size={22} aria-hidden="true" /></span><span className="highlight-circle-title">{h.title || "Highlights"}{h.closeOnly ? <> <Lock size={11} aria-hidden="true" /></> : null}</span></button>)}</div></section>}
 {!hidden && <section className="public-profile-section" aria-label="Photos"><h3>Photos · ഫോട്ടോകൾ ({pPhotos.length})</h3>{pPhotos.length === 0 ? <p className="public-profile-note">ഇതുവരെ photo posts ഇല്ല. / No photo posts yet.</p> : <div className="my-photo-grid">{pPhotos.map(post => <button type="button" key={post.id} className="my-photo-cell profile-photo-btn" onClick={() => { setProfilePhotoPostId(post.id); loadComments(post.id); }} aria-label={`Open photo by ${pname}, ${(post.likes || []).length} likes`}><ResolvedMedia url={post.imageUrl || ""} alt="Post photo" thumb /><span className="profile-post-cell-likes"><Heart size={12} aria-hidden="true" /> {(post.likes || []).length}</span></button>)}</div>}</section>}
 {!hidden && <section className="public-profile-section" aria-label="Posts"><h3>Posts · പോസ്റ്റുകൾ ({pPosts.length})</h3>{pPosts.length === 0 ? <p className="public-profile-note">ഇതുവരെ posts ഇല്ല. / No posts yet.</p> : <div className="profile-posts-grid">{pPosts.map(post => <button type="button" key={post.id} className="profile-post-cell" onClick={() => { if (post.imageUrl) { setProfilePhotoPostId(post.id); loadComments(post.id); } else setProfileList("posts"); }} aria-label={`Open post: ${(post.text || "photo post").slice(0, 60)}`}>{post.imageUrl ? <ResolvedMedia url={post.imageUrl} alt="Post photo" thumb /> : <span className="profile-post-cell-text">{post.text}</span>}<span className="profile-post-cell-likes"><Heart size={12} aria-hidden="true" /> {(post.likes || []).length}</span></button>)}</div>}</section>}
 </div>; })()}
    {storyView !== null && viewableStories.length > 0 && (() => { const idx = Math.min(storyView, viewableStories.length - 1); const s = viewableStories[idx]; return <div role="dialog" aria-label={`Story by ${s.name}`} style={{ position: "fixed", inset: 0, zIndex: 60, background: "#000", display: "grid", placeItems: "stretch", padding: 0 }} onClick={() => setStoryView(null)}>
 <div className="story-viewer" onTouchStart={e => { storyTouchX.current = e.touches[0]?.clientX ?? null; }} onTouchEnd={e => { const x0 = storyTouchX.current; storyTouchX.current = null; if (x0 === null || storyZoomed || storyReplyFocus) return; const dx = (e.changedTouches[0]?.clientX ?? x0) - x0; if (dx <= -50 && idx < viewableStories.length - 1) { storySwipeAt.current = Date.now(); setStoryView(idx + 1); } else if (dx >= 50 && idx > 0) { storySwipeAt.current = Date.now(); setStoryView(idx - 1); } }} onPointerDown={() => setStoryHeld(true)} onPointerUp={() => setStoryHeld(false)} onPointerLeave={() => setStoryHeld(false)} onPointerCancel={() => setStoryHeld(false)} onContextMenu={e => e.preventDefault()} style={{ width: "100%", height: "100dvh", maxHeight: "100dvh", overflow: "hidden", background: "#000", color: "#fff", borderRadius: 0, padding: "16px 16px calc(16px + env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }} onClick={e => e.stopPropagation()}>
 <div aria-label={`Story ${idx + 1} of ${viewableStories.length}`} style={{ display: "flex", gap: 4 }}>{viewableStories.map((x, i) => <span key={x.id} style={{ flex: 1, height: 3, borderRadius: 99, background: "rgba(255,255,255,.3)", overflow: "hidden" }}><span style={{ display: "block", height: "100%", width: `${i < idx ? 100 : i === idx ? Math.round(storyProgress * 100) : 0}%`, background: "#fff", transition: "width 50ms linear" }} /></span>)}</div>
 <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
 <button aria-label="Open profile" onClick={() => setProfileView(s.uid)} style={{background:"none",border:0,padding:0}}><Avatar name={s.name} photo={visiblePhoto(s.uid, profiles.find(p => p.uid === s.uid)?.photoURL || (s.uid === user.uid ? myProfile?.photoURL || user.photoURL || undefined : undefined))} className="avatar blue" /></button>
 <span style={{ flex: 1 }}><button onClick={() => { if (s.uid !== user.uid) { setStoryView(null); openDmByUid(s.uid, s.name); } }} title="Open DM" style={{background:"none",border:0,color:"inherit",padding:0,fontWeight:800}}>{s.uid === user.uid ? "Your story" : s.name}</button><br /><span style={{ color: "var(--muted)", fontSize: 12 }}>{storyAgo(s.createdAt)} · {fmtTime(s.createdAt)} IST{s.closeOnly ? <> · <Lock size={11} style={{ verticalAlign: -1 }} aria-hidden="true" /> {audienceCountOf(s)} people only</> : null} · {idx + 1}/{viewableStories.length}</span></span>
 <span className="story-menu-wrap" onPointerDown={e => e.stopPropagation()}>
 <button type="button" aria-label="Story options" aria-haspopup="menu" aria-expanded={storyMenuOpen} title="Story options · Delete / time / details" onClick={() => { const next = !storyMenuOpen; setStoryMenuOpen(next); if (next && s.uid === user.uid) { void loadStoryAudience(s); if (storyViewersFor !== s.id) void loadStoryViewers(s.id); } }} style={{ width: 40, height: 40, minWidth: 40, minHeight: 40, flex: "none", padding: 0, display: "grid", placeItems: "center", borderRadius: "50%" }}><MoreVertical size={20} /></button>
            {storyMenuOpen && <span className="story-menu" role="menu">
 <span className="story-menu-info inline-icon"><Clock size={12} aria-hidden="true" /> Posted {storyAgo(s.createdAt)} · {fmtTime(s.createdAt)} IST</span>
 <span className="story-menu-info inline-icon">{s.closeOnly ? <><Lock size={12} aria-hidden="true" /> Private story — {audienceCountOf(s)} selected {audienceCountOf(s) === 1 ? "person" : "people"} only</> : <><Globe size={12} aria-hidden="true" /> Everyone signed in can see this story</>}</span>
              {s.uid === user.uid && s.closeOnly && storyAudienceNames.storyId === s.id && storyAudienceNames.uids.length > 0 && <span className="story-menu-info">Who: {storyAudienceNames.uids.map(uid => profiles.find(pr => pr.uid === uid)?.displayName || "User").slice(0, 12).join(", ")}{storyAudienceNames.uids.length > 12 ? "…" : ""}</span>}
              {s.uid === user.uid && <button type="button" role="menuitem" onClick={() => void loadStoryViewers(s.id)}><Eye size={15} aria-hidden="true" /> Viewers{storyViewersFor === s.id && storyViewers ? ` (${storyViewers.length})` : ""}</button>}
              {s.uid === user.uid && <button type="button" role="menuitem" onClick={() => { setStoryMenuOpen(false); saveHighlight(s); }}><Star size={15} aria-hidden="true" /> {t.highlight}</button>}
 <button type="button" role="menuitem" onClick={() => { setStoryMenuOpen(false); setProfileView(s.uid); }}><UserIcon size={15} aria-hidden="true" /> Open profile</button>
              {s.uid !== user.uid && <button type="button" role="menuitem" onClick={() => { setStoryMenuOpen(false); setStoryView(null); openDmByUid(s.uid, s.name); }}><MessageCircle size={15} aria-hidden="true" /> Open DM</button>}
              {s.uid === user.uid && <button type="button" role="menuitem" className="story-menu-danger" onClick={() => deleteStory(s)}><Trash2 size={15} /> Delete story</button>}
 </span>}
 </span>
 <button type="button" aria-label="Close story / അടയ്ക്കൂ" title="അടയ്ക്കൂ · Close" onClick={() => setStoryView(null)} style={{ width: 40, height: 40, minWidth: 40, minHeight: 40, flex: "none", padding: 0, display: "grid", placeItems: "center", borderRadius: "50%" }}><X size={20} /></button>
 </div>
        {s.uid === user.uid && <button type="button" onClick={() => { const next = !storyViewersOpen; setStoryViewersOpen(next); if (next) void loadStoryViewers(s.id); }} aria-expanded={storyViewersOpen} className="inline-icon" style={{ alignSelf: "flex-start", minHeight: 40, borderRadius: 99, padding: "0 14px", background: "rgba(255,255,255,.16)", color: "#fff", border: "1px solid rgba(255,255,255,.3)", fontWeight: 700, fontSize: 13 }}><Eye size={14} aria-hidden="true" /> കണ്ടവർ · Seen by{storyViewersFor === s.id && storyViewers ? ` (${storyViewers.length})` : ""} {storyViewersOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}</button>}
        {s.uid === user.uid && storyViewersOpen && <div className="story-viewers" onPointerDown={e => e.stopPropagation()}>
 <strong className="inline-icon"><Eye size={14} aria-hidden="true" /> കണ്ടവർ · Seen by{storyViewersFor === s.id && storyViewers ? ` · ${storyViewers.length}` : ""}</strong>
          {storyViewersError && <span className="story-viewers-note">{storyViewersError}</span>}
          {storyViewersFor === s.id && storyViewers === null && !storyViewersError && <span className="story-viewers-note">കണ്ടവരെ നോക്കുന്നു… · Loading viewers…</span>}
          {storyViewersFor === s.id && storyViewers !== null && storyViewers.length === 0 && !storyViewersError && <span className="story-viewers-note">ആരും ഇതുവരെ കണ്ടിട്ടില്ല · No one has seen this story yet.</span>}
          {storyViewersFor === s.id && (storyViewers || []).map(v => { const vp = profiles.find(pr => pr.uid === v.uid); return <button type="button" key={v.uid} className="story-viewer-row" onClick={() => { setStoryMenuOpen(false); setStoryView(null); setProfileView(v.uid); }} aria-label={`Open profile of ${vp?.displayName || v.name || "viewer"}`}><Avatar name={vp?.displayName || v.name || "User"} photo={visiblePhoto(v.uid, vp?.photoURL)} className="avatar tiny blue" /><span><strong>{vp?.displayName || v.name || "User"}</strong>{vp?.username ? <small>@{vp.username}</small> : null}</span><small>{storyAgo(v.seenAt)} · {fmtTime(v.seenAt)} IST</small></button>; })}
 </div>}
 <div className="story-media-wrap" style={{ position: "relative", flex: 1, minHeight: 0, display: "grid", placeItems: "center", alignContent: "center", gap: 12, overflow: "hidden", width: "100%" }}>
          {!storyZoomed && idx > 0 && <button type="button" aria-label="Previous story" onClick={() => { if (Date.now() - storySwipeAt.current < 500) return; setStoryView(idx - 1); }} style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: "28%", zIndex: 3, background: "transparent", border: 0, padding: 0 }} />}
          {!storyZoomed && idx < viewableStories.length - 1 && <button type="button" aria-label="Next story" onClick={() => { if (Date.now() - storySwipeAt.current < 500) return; setStoryView(idx + 1); }} style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: "28%", zIndex: 3, background: "transparent", border: 0, padding: 0 }} />}
          {s.mediaUrl
            ? <StoryZoom resetKey={s.id} onZoomChange={setStoryZoomed}><ResolvedMedia url={s.mediaUrl} alt={`Story by ${s.name}`} /></StoryZoom>
            : s.text && <p style={{ margin: 0, lineHeight: 1.6, fontSize: 20, textAlign: "center", overflowWrap: "anywhere", maxWidth: 560 }}>{s.text}</p>}
          {s.mediaUrl && s.text && <p style={{ margin: 0, lineHeight: 1.6, fontSize: 20, textAlign: "center", overflowWrap: "anywhere", maxWidth: 560 }}>{s.text}</p>}
 </div>
        {s.uid !== user.uid && <button type="button" className="profile-btn inline-icon" style={{ minHeight: 40, fontSize: 13, alignSelf: "flex-start" }} onClick={() => reportContent("story", s.uid, s.name, { storyId: s.id, snapshotText: s.text || "(story photo)", mediaUrl: s.mediaUrl })}><Flag size={14} aria-hidden="true" /> Report story / റിപ്പോർട്ട്</button>}
        {s.music?.streamUrl && <StoryMusicPlayer music={s.music} storyKey={s.id} resolveUrl={async (url) => (await resolveUpload(url)).url} />}
        {s.uid !== user.uid && <div style={{ display: "grid", gap: 8, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
 <p style={{ margin: 0, textAlign: "center", fontSize: 12.5, color: "#d7deee" }}>Emoji തൊടൂ — {s.name}-ന്റെ DM-ലേക്ക് reaction പോകും</p>{storyEmoji?.id === s.id && <div className="story-emoji-pop" role="status" aria-label={`Sent ${storyEmoji.emoji}`}>{storyEmoji.emoji}<span className="inline-icon"><Check size={13} aria-hidden="true" /> DM-ലേക്ക് അയച്ചു</span></div>}<div className="story-emoji-row" onPointerDown={e => e.stopPropagation()} style={{ display: "flex", gap: 6, justifyContent: "center", flexWrap: "wrap" }} aria-label="Quick emoji story reply">
            {["❤️", "😂", "😮", "😢", "👏", "🔥"].map(emoji => <button key={emoji} disabled={storyReplyBusy} aria-label={`Send ${emoji} to ${s.name}'s DM`} title={`Send ${emoji} to DM`} onClick={() => sendStoryReply(s, emoji)} className={storyEmoji?.id === s.id && storyEmoji.emoji === emoji ? "story-emoji-sent" : undefined} style={{ fontSize: 26, lineHeight: 1, width: 52, height: 52, flex: "0 0 52px", padding: 0, borderRadius: "50%", display: "grid", placeItems: "center", background: "rgba(255,255,255,.14)", border: "1px solid rgba(255,255,255,.25)" }}>{emoji}</button>)}
 </div>
 <div style={{ display: "flex", gap: 8 }}>
 <input onFocus={() => setStoryReplyFocus(true)} onBlur={() => setStoryReplyFocus(false)} value={storyReplyText} maxLength={1000} disabled={storyReplyBusy} onChange={e => setStoryReplyText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") sendStoryReply(s, storyReplyText); }} placeholder={`Reply to ${s.name}… / മറുപടി എഴുതൂ…`} aria-label={`Reply to ${s.name}'s story`} style={{ flex: 1, minWidth: 0 }} />
 <button className="send-btn" disabled={storyReplyBusy || !storyReplyText.trim()} aria-label="Send story reply to DM" title="Send to DM" onClick={() => sendStoryReply(s, storyReplyText)}><Send size={17} /></button>
 </div>
          {storyReplyBusy && <span role="status" style={{ color: "#d7deee", fontSize: 13, textAlign: "center" }}>DM-ലേക്ക് അയക്കുന്നു… / Sending to DM…</span>}{storyReplyError?.id === s.id && <span role="alert" style={{ color: "#ffb4b4", fontSize: 13, textAlign: "center" }}><AlertCircle size={13} style={{ verticalAlign: -2, marginRight: 4 }} aria-hidden="true" />അയക്കാൻ പറ്റിയില്ല: {storyReplyError.message} <button type="button" className="profile-btn" style={{ minHeight: 44, marginLeft: 6 }} onClick={() => sendStoryReply(s, storyReplyError.text)}>വീണ്ടും ശ്രമിക്കൂ · Retry</button></span>}
          {storyReplySentId === s.id && <span role="status" className="inline-icon" style={{ color: "#57d6a0", fontSize: 12, justifyContent: "center" }}><Check size={13} aria-hidden="true" /> DM-ലേക്ക് അയച്ചു / Sent to DM <button onClick={() => { setStoryView(null); openDmByUid(s.uid, s.name); }} style={{ marginLeft: 6 }}>Open DM</button></span>}
 </div>}
 <div style={{ display: "flex", gap: 8, justifyContent: "space-between" }}>
 <button type="button" className="profile-btn inline-icon" disabled={idx === 0} onClick={() => setStoryView(idx - 1)}><ChevronLeft size={16} aria-hidden="true" /> {t.previous}</button>
          {s.uid === user.uid && <button className="profile-btn inline-icon" onClick={() => saveHighlight(s)}><Star size={14} aria-hidden="true" /> {t.highlight}</button>}
 <button type="button" className="profile-btn inline-icon" disabled={idx >= viewableStories.length - 1} onClick={() => setStoryView(idx + 1)}>{t.next} <ChevronRight size={16} aria-hidden="true" /></button>
 </div>
 </div></div>; })()}
    {photoEdit && <div role="dialog" aria-label="Edit photo before sending" className="photo-lightbox">
 <div className="share-sheet photo-editor">
 <strong className="inline-icon"><Camera size={16} aria-hidden="true" /> Photo edit · അയക്കും മുമ്പ്</strong>
 <div className="photo-editor-preview"><img src={photoEdit.url} alt="Photo to edit" style={{ transform: `rotate(${photoEdit.rotate}deg)`, filter: `${{ none: "", bw: "grayscale(1)", sepia: "sepia(.7)", vivid: "saturate(1.6) contrast(1.1)", warm: "sepia(.35) saturate(1.3)", cool: "hue-rotate(18deg) saturate(1.2)" }[photoEdit.filter] || ""} brightness(${photoEdit.brightness}%)`, aspectRatio: photoEdit.crop === "square" ? "1" : photoEdit.crop === "4:3" ? "4/3" : photoEdit.crop === "16:9" ? "16/9" : photoEdit.crop === "3:4" ? "3/4" : undefined, objectFit: photoEdit.crop === "original" ? "contain" : "cover" }} /></div>
 <span className="invite-share-row"><button type="button" className="profile-btn" onClick={() => setPhotoEdit({ ...photoEdit, rotate: (photoEdit.rotate + 90) % 360 })}>Rotate 90° · തിരിക്കൂ</button>
 <button type="button" className="profile-btn" onClick={() => setPhotoEdit({ ...photoEdit, rotate: 0, crop: "original", filter: "none", brightness: 100 })}>Reset</button></span>
 <strong>Crop · വെട്ടൂ</strong>
 <span className="theme-mode-row">{([["original", "Original"], ["square", "Square 1:1"], ["4:3", "4:3"], ["16:9", "16:9"], ["3:4", "3:4"]] as const).map(([k, label]) => <button key={k} type="button" aria-pressed={photoEdit.crop === k} className={`ai-mode-btn ${photoEdit.crop === k ? "active" : ""}`} onClick={() => setPhotoEdit({ ...photoEdit, crop: k })}>{label}</button>)}</span>
 <strong>Filter · നിറം</strong>
 <span className="theme-mode-row">{([["none", "None"], ["vivid", "Vivid"], ["warm", "Warm"], ["cool", "Cool"], ["sepia", "Sepia"], ["bw", "B/W"]] as const).map(([k, label]) => <button key={k} type="button" aria-pressed={photoEdit.filter === k} className={`ai-mode-btn ${photoEdit.filter === k ? "active" : ""}`} onClick={() => setPhotoEdit({ ...photoEdit, filter: k })}>{label}</button>)}</span>
 <label>Brightness · വെളിച്ചം ({photoEdit.brightness}%)<input type="range" min={50} max={150} value={photoEdit.brightness} aria-label="Photo brightness" onChange={e => setPhotoEdit({ ...photoEdit, brightness: Number(e.target.value) })} style={{ width: "100%" }} /></label>
 <span className="invite-share-row"><button type="button" className="profile-btn profile-btn-primary inline-icon" onClick={sendEditedPhoto}><Send size={15} aria-hidden="true" /> Send photo · അയക്കൂ</button>
 <button type="button" className="profile-btn" onClick={() => { URL.revokeObjectURL(photoEdit.url); setPhotoEdit(null); }}>Cancel · വേണ്ട</button></span>
 </div></div>}
    {sharePost && <div role="dialog" aria-label="Share post to chat" className="photo-lightbox" onClick={() => setSharePost(null)}>
 <div className="share-sheet" onClick={e => e.stopPropagation()}>
 <strong className="inline-icon"><Share2 size={16} aria-hidden="true" /> Post share ചെയ്യൂ · Share to chat</strong>
 <p className="profile-note">{sharePost.name}: {(sharePost.text || "(photo post)").slice(0, 140)}</p>
 <div className="share-sheet-list">{[lobby, ...myRooms].map(r => <button key={r.id} type="button" className="conversation" onClick={() => sharePostTo(sharePost, r)}>{r.type === "lobby" ? <LobbyLogo size={30} /> : <Avatar name={roomTitle(r)} photo={roomPhoto(r)} className="avatar tiny blue" />}<span className="conversation-copy"><strong>{roomTitle(r)}</strong><span>{r.type}</span></span></button>)}</div>
 <button type="button" className="profile-btn" onClick={() => setSharePost(null)}>Cancel · വേണ്ട</button>
 </div></div>}
    {chatThemeOpen && <div role="dialog" aria-label="Chat theme" className="photo-lightbox" onClick={() => setChatThemeOpen(false)}>
 <div className="share-sheet" onClick={e => e.stopPropagation()}>
 <strong className="inline-icon"><Palette size={16} aria-hidden="true" /> Chat theme · ഈ chat-ന് മാത്രം</strong>
 <p className="profile-note">Gallery-യിലെ ഇഷ്ട photo അല്ലെങ്കിൽ നിറം ഈ chat-ന് മാത്രം background ആക്കൂ. നിങ്ങൾക്ക് മാത്രം കാണാം, മറ്റേ ആൾക്ക് മാറില്ല. എഴുത്ത് വായിക്കാൻ photo-ക്ക് മുകളിൽ ഇരുണ്ട shade ഉണ്ടാകും.</p>
 <input ref={chatThemeFileRef} type="file" accept="image/*" style={{ display: "none" }} aria-label="Chat theme photo from gallery" onChange={e => { const f = e.target.files?.[0]; if (f) setChatThemeImage(f); }} />
 <button type="button" className="profile-btn profile-btn-primary inline-icon" onClick={() => chatThemeFileRef.current?.click()}><ImageIcon size={15} aria-hidden="true" /> Gallery photo തിരഞ്ഞെടുക്കൂ</button>
 <strong>അല്ലെങ്കിൽ നിറം · Or a colour</strong>
 <span className="theme-mode-row">{["#0b1026", "#071a12", "#2b1020", "#06202e", "#1c1033", "#33240a", "#f2f2f7", "#e8ecfb", "#e6f4ec", "#fdeef2"].map(c => <button key={c} type="button" aria-label={`Chat background colour ${c}`} aria-pressed={prefs[room.id]?.bgColor === c} className="accent-swatch" style={{ background: c }} onClick={() => { const old = prefs[room.id]?.bgImage; void setPref(room.id, { bgColor: c, bgImage: "" }); if (old) void deleteFirestoreUpload(old); setNotice("Chat colour set ആയി."); }} />)}
 <input type="color" aria-label="Custom chat background colour" value={/^#[0-9a-f]{6}$/i.test(prefs[room.id]?.bgColor || "") ? prefs[room.id]?.bgColor : "#0b1026"} onChange={e => void setPref(room.id, { bgColor: e.target.value, bgImage: "" })} /></span>
 {(prefs[room.id]?.bgImage || prefs[room.id]?.bgColor) && <button type="button" className="profile-btn profile-btn-danger" onClick={resetChatTheme}>Theme നീക്കൂ · Remove / reset</button>}
 <button type="button" className="profile-btn" onClick={() => setChatThemeOpen(false)}>Close · അടയ്ക്കൂ</button>
 </div></div>}
    {profilePhotoPostId && (() => { const all = [...new Map([...posts, ...profilePosts].map(x => [x.id, x])).values()]; const post = all.find(x => x.id === profilePhotoPostId); if (!post || !post.imageUrl) return null; if (post.uid !== user.uid && !canSeeFullProfile(post.uid)) return null; const ownerPhotos = all.filter(x => x.uid === post.uid && !!x.imageUrl).sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0)); const idx = ownerPhotos.findIndex(x => x.id === post.id); const liked = (post.likes || []).includes(user.uid); const authorName = post.uid === user.uid ? myName() : (profiles.find(pr => pr.uid === post.uid)?.displayName || post.name || "User");
 return <div role="dialog" aria-modal="true" aria-label={`Photo by ${authorName}`} className="photo-lightbox" onClick={() => setProfilePhotoPostId("")}>
  <button type="button" aria-label="Close photo" className="photo-lightbox-close" onClick={() => setProfilePhotoPostId("")}><X size={26} /></button>
  <figure className="profile-photo-viewer" onClick={e => e.stopPropagation()}><ResolvedMedia url={post.imageUrl} alt={`Photo by ${authorName}`} />
  <figcaption><strong>{authorName}</strong>{post.text ? <> · {post.text}</> : null}<br /><small>{fmtTime(post.createdAt)} IST</small></figcaption>
  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
   <button type="button" className="profile-btn inline-icon" aria-pressed={liked} aria-label={liked ? "Unlike photo" : "Like photo"} onClick={() => likePost(post)}><Heart size={16} fill={liked ? "currentColor" : "none"} aria-hidden="true" /> {(post.likes || []).length} {liked ? "Liked · ലൈക്ക് ചെയ്തു" : "Like · ലൈക്ക്"}</button>
   <button type="button" className="profile-btn inline-icon" disabled={idx <= 0} onClick={() => { const n = ownerPhotos[idx - 1]; setProfilePhotoPostId(n.id); loadComments(n.id); }}><ChevronLeft size={16} aria-hidden="true" /> {t.previous}</button>
   <button type="button" className="profile-btn inline-icon" disabled={idx < 0 || idx >= ownerPhotos.length - 1} onClick={() => { const n = ownerPhotos[idx + 1]; setProfilePhotoPostId(n.id); loadComments(n.id); }}>{t.next} <ChevronRight size={16} aria-hidden="true" /></button>
  </div>
  <div className="profile-photo-comments" aria-label="Photo comments">
   {(comments[post.id] || []).map(c => <div key={c.id} style={{ fontSize: 13, marginTop: 6, textAlign: "left" }}><button onClick={() => { setProfilePhotoPostId(""); setProfileView(c.uid); }} aria-label={`Open public profile: ${c.name}`} style={{ fontWeight: 700, padding: 0 }}>{c.name}</button> {c.text} <span className="message-meta">{fmtTime(c.createdAt)}</span></div>)}
   <div style={{ display: "flex", gap: 8, marginTop: 10 }}><input value={commentText[post.id] || ""} maxLength={500} onChange={e => setCommentText(prev => ({ ...prev, [post.id]: e.target.value }))} onKeyDown={e => { if (e.key === "Enter") addComment(post.id); }} placeholder="Comment എഴുതൂ… / Write a comment…" aria-label="Write a comment on this photo" style={{ flex: 1, minWidth: 0 }} /><button type="button" className="send-btn" disabled={!(commentText[post.id] || "").trim()} aria-label="Send comment" onClick={() => addComment(post.id)}><Send size={17} /></button></div>
  </div></figure></div>; })()}
    {recentMediaOpen && <RecentMedia uid={user.uid} lang={uiLang} blocked={[...blocked]} clearedRooms={clearedRooms} rooms={dedupeSaved([lobby, ...myRooms]).filter(r => r.type !== "saved" && !prefs[r.id]?.archived).map(r => ({ id: r.id, title: roomTitle(r), type: r.type, lastAtMs: r.lastAt?.toMillis() || 0 }))} onClose={() => setRecentMediaOpen(false)} onOpenChat={roomId => { const r = dedupeSaved([lobby, ...myRooms]).find(x => x.id === roomId); if (r) { setRoom({ ...r, title: roomTitle(r) }); setPanel("chats"); setMobileList(false); } setRecentMediaOpen(false); }} />}
    {photoView && <div role="dialog" aria-label={`Photo: ${photoView.name}`} className="photo-lightbox" onClick={() => setPhotoView(null)}>
 <button type="button" aria-label="Close photo" className="photo-lightbox-close" onClick={() => setPhotoView(null)}><X size={26} /></button>
 <figure onClick={e => e.stopPropagation()}><ResolvedMedia url={photoView.url} alt={photoView.name} /><figcaption>{photoView.name}</figcaption></figure>
 </div>}
    {highlightView && (() => { const hlSnapshot = highlightList.length ? highlightList : [highlightView]; const hlList = hlSnapshot.map(h => highlights.find(x => x.id === h.id)).filter((h): h is Highlight => !!h && !blocked.has(h.uid) && !mutedUsers.has(h.uid) && canSeeFullProfile(h.uid) && (!h.closeOnly || h.uid === user.uid || (h.audience || []).includes(user.uid))); if (!hlList.length) return null; const hlFound = hlList.findIndex(h => h.id === highlightView.id); const hlIdx = hlFound >= 0 ? hlFound : 0; const hlCurrent = hlList[hlIdx]; const goHl = (n: number) => { const t = hlList[n]; if (t) setHighlightView(t); }; return <div role="dialog" aria-label={`Highlight: ${hlCurrent.title || "Story"}`} className="photo-lightbox" onClick={() => setHighlightView(null)}>
 <button type="button" aria-label="Close highlight" className="photo-lightbox-close" onClick={() => setHighlightView(null)}><X size={26} /></button>
 <figure onClick={e => e.stopPropagation()} onTouchStart={e => { highlightTouchX.current = e.touches[0]?.clientX ?? null; }} onTouchEnd={e => { const x0 = highlightTouchX.current; highlightTouchX.current = null; if (x0 === null) return; const dx = (e.changedTouches[0]?.clientX ?? x0) - x0; if (dx <= -50) { highlightSwipeAt.current = Date.now(); goHl(hlIdx + 1); } else if (dx >= 50) { highlightSwipeAt.current = Date.now(); goHl(hlIdx - 1); } }}>{hlCurrent.mediaUrl ? <ResolvedMedia url={hlCurrent.mediaUrl} alt={hlCurrent.title || "Highlight"} /> : null}
 <figcaption><strong className="inline-icon"><Star size={14} aria-hidden="true" /> {hlCurrent.title || "Highlights"}</strong>{hlCurrent.closeOnly ? <> · <Lock size={12} aria-hidden="true" /> Close friends only</> : null}<br />{hlCurrent.text || ""}<br /><small>{hlCurrent.uid === user.uid ? "Your highlight" : profiles.find(pr => pr.uid === hlCurrent.uid)?.displayName || "User"}{hlCurrent.createdAt ? ` · ${fmtTime(hlCurrent.createdAt)} IST` : ""} · {hlIdx + 1} / {hlList.length}</small></figcaption>
 {hlList.length > 1 && <div style={{ display: "flex", gap: 8, justifyContent: "space-between", marginTop: 8 }}><button type="button" className="profile-btn inline-icon" style={{ minHeight: 48 }} disabled={hlIdx === 0} onClick={() => { if (Date.now() - highlightSwipeAt.current < 500) return; goHl(hlIdx - 1); }}><ChevronLeft size={16} aria-hidden="true" /> {t.previous}</button><button type="button" className="profile-btn inline-icon" style={{ minHeight: 48 }} disabled={hlIdx >= hlList.length - 1} onClick={() => { if (Date.now() - highlightSwipeAt.current < 500) return; goHl(hlIdx + 1); }}>{t.next} <ChevronRight size={16} aria-hidden="true" /></button></div>}
 {hlCurrent.uid === user.uid && <button type="button" className="profile-btn profile-btn-danger inline-icon" onClick={async () => { if (!db || !(await rockConfirm("Delete this highlight? / ഈ highlight delete ചെയ്യണോ?", { danger: true }))) return; try { await deleteDoc(doc(db, "highlights", hlCurrent.id)); void deleteAudienceGrants("highlight", hlCurrent.id, user.uid); setHighlightList(hlList.filter(h => h.id !== hlCurrent.id)); setHighlightView(null); setNotice("Highlight deleted."); } catch (e) { fail(e, "Delete highlight failed"); } }}><Trash2 size={14} aria-hidden="true" /> Delete highlight</button>}
 </figure></div>; })()}
</main>;
}
