"use client";
import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  Cpu,
  Download,
  Globe,
  Image as ImageIcon,
  Mic,
  MoreVertical,
  Send,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { User } from "firebase/auth";
import { addDoc, collection, deleteDoc, doc, getDocs, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc, writeBatch, type Timestamp } from "firebase/firestore";
import { db } from "../lib/firebase";
import RockAiAvatar from "./RockAiAvatar";

// AI replies must read like a real chat message: no emojis, no markdown stars.
export function cleanAiText(text: string): string {
  return (text || "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/`{1,3}([^`]*)`{1,3}/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
type AiMsg = { id: string; text: string; senderId: string; imageUrl?: string; mode?: Mode; reactions?: string; createdAt?: Timestamp | null };
type Mode = "chat" | "image";

const LANGUAGES = ["Auto (detect language)","English","മലയാളം (Malayalam)","हिन्दी (Hindi)","தமிழ் (Tamil)","తెలుగు (Telugu)","ಕನ್ನಡ (Kannada)","বাংলা (Bengali)","मराठी (Marathi)","ਪੰਜਾਬੀ (Punjabi)","ગુજરાતી (Gujarati)","ଓଡ଼ିଆ (Odia)","অসমীয়া (Assamese)","اردو (Urdu)","العربية (Arabic)","Español (Spanish)","Français (French)","Deutsch (German)","Português (Portuguese)","Русский (Russian)","中文 (Chinese)","日本語 (Japanese)","한국어 (Korean)","Italiano (Italian)","Türkçe (Turkish)","Bahasa Indonesia","Tiếng Việt (Vietnamese)","ไทย (Thai)","فارسی (Persian)","Kiswahili (Swahili)","සිංහල (Sinhala)","नेपाली (Nepali)","پښتو (Pashto)","سنڌي (Sindhi)","कोंकणी (Konkani)","മലയാളം Manglish","Hinglish","Nederlands (Dutch)","Polski (Polish)","Українська (Ukrainian)","Ελληνικά (Greek)","Čeština (Czech)","Svenska (Swedish)","Dansk (Danish)","Suomi (Finnish)","Magyar (Hungarian)","Română (Romanian)","Български (Bulgarian)","Hrvatski (Croatian)","Српски (Serbian)","Bahasa Melayu (Malay)","Filipino (Tagalog)","isiZulu (Zulu)","አማርኛ (Amharic)","မြန်မာ (Burmese)","ខ្មែរ (Khmer)","ລາວ (Lao)","ქართული (Georgian)","Հայերեն (Armenian)","עברית (Hebrew)"];

const CHAT_MODELS: { value: string; label: string; provider: string }[] = [
  { value: "auto", label: "Auto — best free available (ശുപാർശ)", provider: "auto" },
  { value: "kilo:kilo-auto/small", label: "Gemma 4 26B via Kilo (free, എല്ലാ ഭാഷയും)", provider: "kilo" },
  { value: "freeai:qwen3-8b", label: "Qwen3 30B via Free.ai (free)", provider: "freeai" },
  { value: "kilo:nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", label: "Nemotron 3 Nano Omni via Kilo (free)", provider: "kilo" },
  { value: "ovh:Qwen3.5-9B", label: "OVHcloud Qwen3.5 9B (no key)", provider: "ovh" },
  { value: "ovh:gemma-4-26b-a4b", label: "OVHcloud Gemma 4 26B (no key)", provider: "ovh" },
  { value: "ovh:gpt-oss-120b", label: "OVHcloud GPT-OSS 120B (no key)", provider: "ovh" },
  { value: "pollinations:openai-fast", label: "Pollinations Nemotron Lightning (no key)", provider: "pollinations" },
  { value: "aihorde:koboldcpp/gemma-4-E4B-it", label: "AI Horde Gemma 4 (free, slow)", provider: "aihorde" },
  { value: "flm:auto", label: "flm Auto (free, slow)", provider: "flm" },
  { value: "groq:openai/gpt-oss-120b", label: "Groq GPT-OSS 120B (free key)", provider: "groq" },
  { value: "openrouter:openrouter/free", label: "OpenRouter Free router (free key)", provider: "openrouter" },
  { value: "cloudflare:@cf/meta/llama-3.3-70b-instruct-fp8-fast", label: "Cloudflare Llama 3.3 70B (free key)", provider: "cloudflare" },
  { value: "zai:glm-4.7-flash", label: "Z.AI GLM-4.7 Flash (free key)", provider: "zai" },
  { value: "sambanova:gpt-oss-120b", label: "SambaNova GPT-OSS 120B (free key)", provider: "sambanova" },
  { value: "nvidia:nvidia/nemotron-3.5-lightning-30b-a3b", label: "NVIDIA Nemotron Lightning (free key)", provider: "nvidia" },
];
const IMAGE_MODELS: { value: string; label: string; provider: string }[] = [
  { value: "auto", label: "Auto — free image (recommended / നിർദ്ദേശം)", provider: "auto" },
  { value: "pollinations:sana", label: "Pollinations Sana (no key)", provider: "pollinations" },
  { value: "cloudflare:@cf/black-forest-labs/flux-1-schnell", label: "Cloudflare FLUX.1 schnell (free key)", provider: "cloudflare" },
];

const VOICE_LANG: Record<string, string> = {
  "English": "en-IN", "മലയാളം (Malayalam)": "ml-IN", "മലയാളം Manglish": "ml-IN",
  "हिन्दी (Hindi)": "hi-IN", "Hinglish": "hi-IN", "தமிழ் (Tamil)": "ta-IN",
  "తెలుగు (Telugu)": "te-IN", "ಕನ್ನಡ (Kannada)": "kn-IN", "বাংলা (Bengali)": "bn-IN",
  "मराठी (Marathi)": "mr-IN", "ਪੰਜਾਬੀ (Punjabi)": "pa-IN", "ગુજરાતી (Gujarati)": "gu-IN",
  "ଓଡ଼ିଆ (Odia)": "or-IN", "অসমীয়া (Assamese)": "as-IN", "اردو (Urdu)": "ur-IN",
  "العربية (Arabic)": "ar-SA", "Español (Spanish)": "es-ES", "Français (French)": "fr-FR",
  "Deutsch (German)": "de-DE", "Português (Portuguese)": "pt-BR", "Русский (Russian)": "ru-RU",
  "中文 (Chinese)": "zh-CN", "日本語 (Japanese)": "ja-JP", "한국어 (Korean)": "ko-KR",
  "Italiano (Italian)": "it-IT", "Türkçe (Turkish)": "tr-TR", "Bahasa Indonesia": "id-ID",
  "Tiếng Việt (Vietnamese)": "vi-VN", "ไทย (Thai)": "th-TH", "فارسی (Persian)": "fa-IR",
  "Kiswahili (Swahili)": "sw-KE", "සිංහල (Sinhala)": "si-LK", "नेपाली (Nepali)": "ne-NP",
  "Nederlands (Dutch)": "nl-NL", "Polski (Polish)": "pl-PL", "Українська (Ukrainian)": "uk-UA",
  "Ελληνικά (Greek)": "el-GR", "Čeština (Czech)": "cs-CZ", "Svenska (Swedish)": "sv-SE",
  "Dansk (Danish)": "da-DK", "Suomi (Finnish)": "fi-FI", "Magyar (Hungarian)": "hu-HU",
  "Română (Romanian)": "ro-RO", "Български (Bulgarian)": "bg-BG", "Hrvatski (Croatian)": "hr-HR",
  "Српски (Serbian)": "sr-RS", "Bahasa Melayu (Malay)": "ms-MY", "Filipino (Tagalog)": "fil-PH",
  "isiZulu (Zulu)": "zu-ZA", "አማርኛ (Amharic)": "am-ET", "မြန်မာ (Burmese)": "my-MM",
  "ខ្មែរ (Khmer)": "km-KH", "ລາວ (Lao)": "lo-LA", "ქართული (Georgian)": "ka-GE",
  "Հայերեն (Armenian)": "hy-AM", "עברית (Hebrew)": "he-IL", "پښتو (Pashto)": "ps-AF",
  "سنڌي (Sindhi)": "sd-IN", "कोंकणी (Konkani)": "kok-IN",
};
function voiceLangFor(language: string): string {
  if (VOICE_LANG[language]) return VOICE_LANG[language];
  try { return navigator.language || "ml-IN"; } catch { return "ml-IN"; }
}

// ROCK AI voice choice. Default is the free server Malayalam voice (a natural
// Malayalam girl voice, same on every phone, needs internet). Device voices
// are the real voices installed on this phone/browser — the picker lists
// them by their real name, nothing is faked or pitch-shifted.
export const SERVER_ML_GIRL_VOICE = "server-ml-girl";
export const DEVICE_AUTO_VOICE = "device-auto";
const FEMALE_VOICE_HINT = /sobhana|meera|female|woman|girl|veena|priya|ananya|kavya|aria|jenny|zira|sonia|nila|thara|anjali/i;
const MALE_VOICE_HINT = /midhun|arjun|male|\bman\b|david|george|ravi/i;
export function scoreDeviceVoice(v: { name: string; lang: string; localService?: boolean }, lang: string): number {
  const vlang = v.lang.toLowerCase().replace("_", "-");
  const want = lang.toLowerCase();
  let score = vlang === want ? 40 : vlang.startsWith(want.slice(0, 2)) ? 28 : vlang === "en-in" ? 10 : vlang.startsWith("en") ? 4 : 0;
  if (FEMALE_VOICE_HINT.test(v.name)) score += 18;
  if (MALE_VOICE_HINT.test(v.name)) score -= 18;
  if (/natural|neural|premium|enhanced/i.test(v.name)) score += 6;
  if (/google|microsoft/i.test(v.name)) score += 3;
  if (v.localService === false) score += 1;
  return score;
}
export function hasMalayalamScript(text: string): boolean {
  return /[\u0D00-\u0D7F]/.test(text);
}
type SpeechRec = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void; stop: () => void;
};
function speechRecognitionCtor(): (new () => SpeechRec) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export default function RockAi({ user }: { user: User }) {
  const [msgs, setMsgs] = useState<AiMsg[]>([]);
  const [text, setText] = useState("");
  const [mode, setMode] = useState<Mode>("chat");
  const [busy, setBusy] = useState("");
  const [countdown, setCountdown] = useState(0);
  const [error, setError] = useState("");
  const [bannerOff, setBannerOff] = useState(false);
  const [language, setLanguage] = useState(() => { try { return localStorage.getItem("rock-ai-language") || LANGUAGES[0]; } catch { return LANGUAGES[0]; } });
  const [chatModel, setChatModel] = useState(() => { try { const v = localStorage.getItem("rock-ai-chat-model") || "auto"; return CHAT_MODELS.some((m) => m.value === v) ? v : "auto"; } catch { return "auto"; } });
  const [imageModel, setImageModel] = useState(() => { try { return localStorage.getItem("rock-ai-image-model") || "auto"; } catch { return "auto"; } });
  const [status, setStatus] = useState<{chat:boolean;image:boolean;video:boolean;freeChat:boolean;providers?:Record<string,boolean>}|null>(null);
  const [listening, setListening] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recStreamRef = useRef<MediaStream | null>(null);
  const recTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [voiceReply, setVoiceReply] = useState(() => { try { return localStorage.getItem("rock-ai-voice-reply") === "1"; } catch { return false; } });
  const [voiceChoice, setVoiceChoice] = useState(() => { try { return localStorage.getItem("rock-ai-voice-choice") || SERVER_ML_GIRL_VOICE; } catch { return SERVER_ML_GIRL_VOICE; } });
  const [deviceVoices, setDeviceVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [speakingId, setSpeakingId] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [aiReactions, setAiReactions] = useState<Record<string, string>>(() => { try { return JSON.parse(localStorage.getItem("rock-ai-reactions") || "{}") as Record<string, string>; } catch { return {}; } });
  const [clearing, setClearing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const recRef = useRef<SpeechRec | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef("");
  const endRef = useRef<HTMLDivElement>(null);

  function stopAudio() {
    try { audioRef.current?.pause(); } catch {}
    audioRef.current = null;
    if (audioUrlRef.current) { try { URL.revokeObjectURL(audioUrlRef.current); } catch {} audioUrlRef.current = ""; }
  }

  useEffect(() => {
    if (!db) return;
    const q = query(collection(db, "aiRooms", user.uid, "messages"), orderBy("createdAt", "desc"), limit(100));
    return onSnapshot(q, (s) => {
      setHistoryError("");
      const saved = s.docs.map((d) => ({ id: d.id, ...d.data() } as AiMsg)).reverse();
      setMsgs((prev) => [...saved, ...prev.filter((m) => m.id.startsWith("local-") && !saved.some((x) => x.senderId === m.senderId && x.text === m.text))]);
    }, () => setHistoryError("ROCK AI history load ചെയ്യാൻ പറ്റിയില്ല — chat work ചെയ്യും, പഴയ messages കാണില്ല. / History could not load; chat still works."));
  }, [user.uid]);

  useEffect(() => () => {
    try { recRef.current?.stop(); } catch {}
    try { recorderRef.current?.stop(); } catch {}
    recStreamRef.current?.getTracks().forEach(t => t.stop());
    if (recTimerRef.current) clearTimeout(recTimerRef.current);
    try { window.speechSynthesis?.cancel(); } catch {}
    stopAudio();
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, busy]);

  useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  // Text shared to ROCK CHAT from another app (/share) arrives prefilled
  // here once. It was stored in localStorage but never read, so tapping
  // "ROCK AI" on the share page dropped the shared text. Stale shares
  // (over an hour old) are discarded instead of popping up later.
  useEffect(() => {
    try {
      const raw = localStorage.getItem("rockchat-shared");
      if (!raw) return;
      localStorage.removeItem("rockchat-shared");
      let value = raw;
      try {
        const parsed = JSON.parse(raw) as { value?: string; at?: number };
        if (parsed && typeof parsed.value === "string") {
          if (parsed.at && Date.now() - parsed.at > 60 * 60 * 1000) return;
          value = parsed.value;
        }
      } catch {}
      if (value.trim()) setText((prev) => prev || value.slice(0, 8000));
    } catch {}
  }, []);

  useEffect(() => {
    api("/api/ai/status").then(setStatus).catch(() => setStatus(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Real voices installed on this device, for the voice picker.
  useEffect(() => {
    const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
    if (!synth) return;
    const load = () => setDeviceVoices(synth.getVoices());
    load();
    synth.addEventListener?.("voiceschanged", load);
    return () => synth.removeEventListener?.("voiceschanged", load);
  }, []);

  function makeTimeout(ms: number): { signal: AbortSignal; clear: () => void } {
    if (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal) {
      return { signal: AbortSignal.timeout(ms), clear: () => {} };
    }
    const c = new AbortController();
    const timer = setTimeout(() => c.abort(), ms);
    return { signal: c.signal, clear: () => clearTimeout(timer) };
  }

  async function api(path: string, init: RequestInit = {}, timeoutMs = 35_000) {
    const token = await user.getIdToken();
    const { signal, clear } = makeTimeout(timeoutMs);
    try {
      const res = await fetch(path, {
        ...init,
        signal,
        headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...(init.headers || {}) },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `ROCK AI error ${res.status}`);
      return data;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "ROCK AI failed";
      throw new Error(/timeout|abort/i.test(msg) ? "ROCK AI മറുപടി വൈകുന്നു — വീണ്ടും try ചെയ്യൂ / ROCK AI timed out, please try again." : msg);
    } finally {
      clear();
    }
  }

  async function save(senderId: string, msgText: string, msgMode: Mode) {
    if (!db) return;
    try {
      await addDoc(collection(db, "aiRooms", user.uid, "messages"), {
        text: msgText.slice(0, 8000), senderId, mode: msgMode, createdAt: serverTimestamp(),
      });
    } catch {
      setHistoryError("Message history-യിൽ save ആയില്ല — reply കിട്ടും, പക്ഷേ reload ചെയ്താൽ ഈ message കാണില്ല. / This message could not be saved to history.");
    }
  }

  async function speakServer(clean: string, id: string, langOverride?: string) {
    setSpeakingId(id); setError("");
    const { signal, clear } = makeTimeout(35_000);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/ai/tts", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ text: clean, lang: langOverride || voiceLangFor(language) }),
        signal,
      });
      if (!res.ok) throw new Error("tts");
      const blob = await res.blob();
      stopAudio();
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => { setSpeakingId(""); stopAudio(); };
      audio.onerror = () => { setSpeakingId(""); stopAudio(); };
      await audio.play();
    } catch {
      setSpeakingId(""); stopAudio();
      setError("Voice reply ഇപ്പോൾ work ചെയ്യുന്നില്ല — കുറച്ച് കഴിഞ്ഞ് വീണ്ടും try ചെയ്യൂ. / Voice reply is busy right now, please try again.");
    } finally {
      clear();
    }
  }

  async function speak(msgText: string, id: string) {
    const clean = msgText.replace(/[*_#>`~]/g, "").slice(0, 1200);
    if (speakingId === id) {
      try { window.speechSynthesis?.cancel(); } catch {}
      stopAudio(); setSpeakingId(""); return;
    }
    try {
      const lang = voiceLangFor(language);
      const malayalam = lang.toLowerCase().startsWith("ml") || hasMalayalamScript(clean);
      // Default: free server Malayalam girl voice for Malayalam replies —
      // natural and the same on every phone. Other languages, or a device
      // voice picked below, use the phone/browser voice.
      if (voiceChoice === SERVER_ML_GIRL_VOICE && malayalam) { await speakServer(clean, id, "ml-IN"); return; }
      const synth = window.speechSynthesis;
      if (!synth || typeof SpeechSynthesisUtterance === "undefined") { await speakServer(clean, id); return; }
      stopAudio();
      synth.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = malayalam ? "ml-IN" : lang;
      let voices = synth.getVoices();
      if (!voices.length) {
        voices = await new Promise<SpeechSynthesisVoice[]>((resolve) => {
          const done = () => resolve(synth.getVoices());
          const timer = setTimeout(done, 800);
          synth.addEventListener?.("voiceschanged", () => { clearTimeout(timer); done(); }, { once: true });
        });
      }
      const wantLang = malayalam ? "ml-IN" : lang;
      const picked = voiceChoice.startsWith("device:")
        ? voices.find((v) => `device:${v.name}|${v.lang}` === voiceChoice)
        : undefined;
      const voice = picked || [...voices].sort((a, b) => scoreDeviceVoice(b, wantLang) - scoreDeviceVoice(a, wantLang))[0];
      if (voice && (picked || scoreDeviceVoice(voice, wantLang) > 0)) { utter.voice = voice; utter.lang = voice.lang; }
      // Natural pace/pitch — no pitch-shifting a male voice to fake a girl.
      utter.rate = 0.96; utter.pitch = 1; utter.volume = 1;
      utter.onend = () => setSpeakingId("");
      utter.onerror = (e) => { if (e.error !== "canceled" && e.error !== "interrupted") void speakServer(clean, id); else setSpeakingId(""); };
      setSpeakingId(id);
      synth.resume?.();
      synth.speak(utter);
    } catch { setSpeakingId(""); }
  }

  async function startRecordingFallback() {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        setError("Voice ഈ browser-ൽ work ചെയ്യുന്നില്ല — type ചെയ്യൂ. / Voice is not available in this browser, please type.");
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      recStreamRef.current = stream;
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || "";
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = async () => {
        if (recTimerRef.current) clearTimeout(recTimerRef.current);
        recStreamRef.current?.getTracks().forEach((t) => t.stop()); recStreamRef.current = null;
        setRecording(false);
        const blob = new Blob(chunks, { type: recorder.mimeType || mime || "audio/webm" });
        if (blob.size < 800) { setError("ഒന്നും കേട്ടില്ല — വീണ്ടും mic തൊട്ട് സംസാരിക്കൂ. / Nothing heard, tap the mic and speak again."); return; }
        setTranscribing(true); setError("");
        const { signal, clear } = makeTimeout(55_000);
        try {
          const token = await user.getIdToken();
          const form = new FormData();
          const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
          form.append("file", blob, `voice.${ext}`);
          form.append("language", language.toLowerCase().startsWith("auto") ? "ml" : voiceLangFor(language).slice(0, 2).toLowerCase());
          const res = await fetch("/api/ai/transcribe", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form, signal });
          const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
          if (!res.ok || !data.text?.trim()) throw new Error(data.error || "Voice failed");
          setText((prev) => `${prev.trim() ? `${prev.trim()} ` : ""}${data.text!.trim()}`.slice(0, 4000));
        } catch (e) {
          setError(e instanceof Error && e.message ? e.message : "Voice എഴുതാൻ പറ്റിയില്ല — വീണ്ടും try ചെയ്യൂ. / Could not write your voice, please try again.");
        } finally { clear(); setTranscribing(false); }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true); setError("");
      recTimerRef.current = setTimeout(() => { try { recorder.stop(); } catch {} }, 60_000);
    } catch (e) {
      const name = e instanceof Error ? e.name : "";
      setError(/NotAllowed|Permission/i.test(name)
        ? "Mic permission വേണം — browser-ൽ mic Allow ചെയ്യൂ. / Microphone permission is needed, allow the mic in your browser."
        : "Voice തുടങ്ങാൻ പറ്റിയില്ല — വീണ്ടും try ചെയ്യൂ. / Could not start voice, please try again.");
    }
  }

  function toggleMic() {
    if (transcribing) return;
    if (recording) { try { recorderRef.current?.stop(); } catch {} return; }
    if (listening) { try { recRef.current?.stop(); } catch {} setListening(false); return; }
    const Ctor = speechRecognitionCtor();
    if (!Ctor) { void startRecordingFallback(); return; }
    setError("");
    const rec = new Ctor();
    rec.lang = voiceLangFor(language);
    rec.interimResults = true;
    rec.continuous = false;
    const base = text.trim() ? text.trim() + " " : "";
    let heardAny = false;
    rec.onresult = (e) => {
      let heard = "";
      for (let i = e.resultIndex; i < e.results.length; i++) heard += e.results[i][0].transcript;
      if (heard) { heardAny = true; setText((base + heard).slice(0, 4000)); }
    };
    rec.onerror = (e) => {
      setListening(false);
      if (e.error !== "no-speech" && e.error !== "aborted") {
        if (!heardAny) { void startRecordingFallback(); return; }
      }
      setError(e.error === "no-speech"
        ? "ഒന്നും കേട്ടില്ല — വീണ്ടും mic തൊട്ട് സംസാരിക്കൂ. / Nothing heard, tap the mic and speak again."
        : "Voice work ചെയ്തില്ല — വീണ്ടും try ചെയ്യൂ. / Voice did not work, please try again.");
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    try { rec.start(); setListening(true); } catch { setListening(false); void startRecordingFallback(); }
  }

  async function copyReply(m: AiMsg) {
    const value = cleanAiText(m.text);
    try { await navigator.clipboard.writeText(value); }
    catch {
      const ta = document.createElement("textarea"); ta.value = value; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch { setError("Copy ചെയ്യാൻ പറ്റിയില്ല / Copy failed — text select ചെയ്ത് copy ചെയ്യൂ."); }
      ta.remove();
    }
    setCopiedId(m.id); setTimeout(() => setCopiedId(c => c === m.id ? "" : c), 2000);
  }

  async function clearHistory() {
    if (!db || clearing) return;
    if (!window.confirm("ROCK AI chat മുഴുവൻ clear ചെയ്യണോ? ഇത് തിരികെ കിട്ടില്ല. / Clear all ROCK AI history? This cannot be undone.")) return;
    setClearing(true); setError("");
    try {
      const snap = await getDocs(collection(db, "aiRooms", user.uid, "messages"));
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = writeBatch(db);
        snap.docs.slice(i, i + 400).forEach(d => batch.delete(doc(db!, "aiRooms", user.uid, "messages", d.id)));
        await batch.commit();
      }
      await deleteDoc(doc(db, "aiRooms", user.uid)).catch(() => {});
      setMsgs([]); setText("");
    } catch { setError("Clear ചെയ്യാൻ പറ്റിയില്ല / Could not clear — വീണ്ടും try ചെയ്യൂ / please try again."); }
    finally { setClearing(false); }
  }

  async function reactAi(m: AiMsg, emoji: string) {
    const next = (aiReactions[m.id] || m.reactions || "") === emoji ? "" : emoji;
    setAiReactions(prev => { const out = { ...prev, [m.id]: next }; try { localStorage.setItem("rock-ai-reactions", JSON.stringify(out)); } catch {} return out; });
    setMsgs(prev => prev.map(x => x.id === m.id ? { ...x, reactions: next } : x));
    if (db && !m.id.startsWith("local-")) { try { await updateDoc(doc(db, "aiRooms", user.uid, "messages", m.id), { reactions: next }); } catch { /* local copy kept; rules publish needed for sync */ } }
  }

  async function send() {
    const prompt = text.trim();
    if (!prompt || busy) return;
    const reqMode = mode;
    setText(""); setError("");
    try { window.speechSynthesis?.cancel(); } catch {}
    stopAudio();
    setSpeakingId("");
    const userLocalId = `local-${Date.now()}-u`;
    setMsgs((m) => [...m, { id: userLocalId, text: prompt, senderId: user.uid, mode: reqMode }]);
    void save(user.uid, prompt, reqMode);
    try {
      if (reqMode === "chat") {
        setBusy("ROCK AI ആലോചിക്കുന്നു… / Thinking…");
        const history = [...msgs.filter((m) => msgMode(m) === "chat").slice(-10).map((m) => ({ role: m.senderId === "rock-ai" ? "assistant" : "user", text: m.text })), { role: "user", text: prompt }];
        const data = await api("/api/ai", { method: "POST", body: JSON.stringify({ messages: history, language, model: chatModel }) });
        if (!data?.text) throw new Error("ROCK AI മറുപടി തന്നില്ല — വീണ്ടും try ചെയ്യൂ / ROCK AI returned no reply, please try again.");
        const replyId = `local-${Date.now()}-a`;
        setMsgs((m) => [...m, { id: replyId, text: data.text, senderId: "rock-ai", mode: "chat" as Mode }]);
        void save("rock-ai", data.text, "chat");
        if (voiceReply) void speak(cleanAiText(data.text), replyId);
      } else if (reqMode === "image") {
        setBusy("ചിത്രം ഉണ്ടാക്കുന്നു… / Creating your image…");
        setCountdown(20);
        const data = await api("/api/ai/image", { method: "POST", body: JSON.stringify({ prompt, model: imageModel }) }, 55_000);
        setMsgs((m) => [...m, { id: `local-${Date.now()}-i`, text: prompt, senderId: "rock-ai", imageUrl: data.dataUrl, mode: "image" as Mode }]);
        void save("rock-ai", `Image created for: ${prompt}`, "image");
      }
    } catch (e) {
      const raw = e instanceof Error ? e.message : "";
      setError(/not configured|API_KEY/i.test(raw) ? "ROCK AI setup ആയിട്ടില്ല / ROCK AI isn't set up yet — free key Vercel-ൽ add ചെയ്ത് redeploy ചെയ്യൂ. Key chat-ൽ അയക്കരുത്."
        : /permission|insufficient/i.test(raw) ? "Permission പ്രശ്നം / Permission problem — വീണ്ടും try ചെയ്യൂ / please try again."
        : /quota|limit/i.test(raw) && !raw.includes("കഴിഞ്ഞു") ? "Free limit കഴിഞ്ഞു / Free limit reached — കുറച്ച് കഴിഞ്ഞ് try ചെയ്യൂ."
        : raw || "ROCK AI failed. Try again.");
    } finally { setBusy(""); setCountdown(0); }
  }

  const msgMode = (m: AiMsg): Mode => m.mode === "image" || m.imageUrl || m.text.trimStart().startsWith("Image created") ? "image" : "chat";
  const visibleMsgs = msgs.filter((m) => msgMode(m) === mode);
  const placeholder = mode === "chat" ? "Ask ROCK AI… / ROCK AI-യോട് ചോദിക്കൂ…" : "Describe the image… / ചിത്രം വിവരിക്കൂ…";

  return (
    <section className="conversation-panel ai-panel">
      <header className="conversation-header ai-header">
        <RockAiAvatar size={38} />
        <div className="contact-heading">
          <strong>ROCK AI</strong>
          <span>Chat · Image</span>
        </div>
        <button className="ai-mode-btn ai-clear-btn" style={{ marginLeft: "auto", minHeight: 38 }} disabled={clearing || msgs.length === 0} onClick={clearHistory} aria-label="Clear ROCK AI history / AI chat clear ചെയ്യൂ" title="Clear history">
          <Trash2 size={15} aria-hidden="true" /> {clearing ? "…" : "Clear"}
        </button>
        <button type="button" className="dots-btn" aria-label="എല്ലാ ഓപ്ഷനുകളും / All options" aria-expanded={settingsOpen} title="എല്ലാ ഓപ്ഷനുകളും / All options" onClick={() => setSettingsOpen((v) => !v)}>
          <MoreVertical size={19} aria-hidden="true" />
        </button>
      </header>
      <div className="ai-toolbar">
        <div className="ai-mode-switch" role="group" aria-label="ROCK AI mode">
          {([["chat", Sparkles, "Chat"], ["image", ImageIcon, "Image"]] as const).map(([m, Icon, label]) => (
            <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m} className={`ai-mode-btn ${mode === m ? "active" : ""}`}>
              <Icon size={15} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
        <button className={`ai-settings-btn ${settingsOpen ? "active" : ""}`} aria-expanded={settingsOpen} aria-label="AI settings / ക്രമീകരണങ്ങൾ" onClick={() => setSettingsOpen((v) => !v)}>
          <Settings2 size={15} aria-hidden="true" /> Settings <ChevronDown size={14} className={settingsOpen ? "ai-chevron-open" : ""} aria-hidden="true" />
        </button>
      </div>
      {settingsOpen && (
        <div className="ai-settings-panel">
          <div className="ai-setting-row">
            <label>
              <Globe size={14} aria-hidden="true" /> Reply language
              <select aria-label="ROCK AI reply language" value={language} onChange={(e) => { setLanguage(e.target.value); try { localStorage.setItem("rock-ai-language", e.target.value); } catch {} }}>
                {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
            <button
              className={`ai-mode-btn ai-voice-reply-btn ${voiceReply ? "active" : ""}`}
              aria-pressed={voiceReply}
              title="Speak ROCK AI replies aloud"
              onClick={() => {
                const v = !voiceReply; setVoiceReply(v);
                try { localStorage.setItem("rock-ai-voice-reply", v ? "1" : "0"); } catch {}
                if (!v) { try { window.speechSynthesis?.cancel(); } catch {} stopAudio(); setSpeakingId(""); }
              }}
            >
              {voiceReply ? <Volume2 size={14} aria-hidden="true" /> : <VolumeX size={14} aria-hidden="true" />} Voice reply
            </button>
          </div>
          <div className="ai-setting-row">
            <label>
              <Cpu size={14} aria-hidden="true" /> Model തിരഞ്ഞെടുക്കൂ / Model
              <select
                aria-label="ROCK AI model"
                value={(mode === "image" ? IMAGE_MODELS : CHAT_MODELS).some((m) => m.value === (mode === "image" ? imageModel : chatModel)) ? (mode === "image" ? imageModel : chatModel) : "auto"}
                onChange={(e) => { const v = e.target.value; if (mode === "image") { setImageModel(v); try { localStorage.setItem("rock-ai-image-model", v); } catch {} } else { setChatModel(v); try { localStorage.setItem("rock-ai-chat-model", v); } catch {} } }}
              >
                {(mode === "image" ? IMAGE_MODELS : CHAT_MODELS)
                  .filter((m) => m.provider === "auto" || !status?.providers || status.providers[m.provider])
                  .map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </label>
          </div>
          <div className="ai-setting-row">
            <label>
              <Volume2 size={14} aria-hidden="true" /> ROCK AI voice / ശബ്ദം
              <select
                aria-label="ROCK AI voice"
                value={voiceChoice}
                onChange={(e) => { const v = e.target.value; setVoiceChoice(v); try { localStorage.setItem("rock-ai-voice-choice", v); } catch {} }}
              >
                <option value={SERVER_ML_GIRL_VOICE}>മലയാളം girl voice — natural (free, internet വേണം)</option>
                <option value={DEVICE_AUTO_VOICE}>Phone voice — Malayalam girl first (free)</option>
                {deviceVoices
                  .filter((v) => /^(ml|en)/i.test(v.lang))
                  .sort((a, b) => scoreDeviceVoice(b, "ml-IN") - scoreDeviceVoice(a, "ml-IN"))
                  .slice(0, 24)
                  .map((v) => (
                    <option key={`${v.name}|${v.lang}`} value={`device:${v.name}|${v.lang}`}>{v.name} ({v.lang})</option>
                  ))}
              </select>
            </label>
            <button
              type="button"
              className="ai-mode-btn"
              onClick={() => void speak("ഹലോ, ഞാൻ ROCK AI ആണ്. ഈ ശബ്ദം എങ്ങനെയുണ്ട്?", "voice-test")}
            >
              {speakingId === "voice-test" ? <Square size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />} Test voice / കേട്ടുനോക്കൂ
            </button>
          </div>
          <div className="ai-setting-row">
            <span style={{ fontSize: 12, color: "var(--muted)" }}>
              Server voice free ആണ്, internet വേണം, മറുപടി text മാത്രം അയക്കും. Phone voice ഈ phone-ൽ ഉള്ള യഥാർത്ഥ voice ആണ് — Malayalam voice ഇല്ലെങ്കിൽ server voice തന്നെ നല്ലത്.
            </span>
          </div>
          {status?.chat && (
            <div className="ai-status-line">
              {status.freeChat ? "Free AI connected" : "AI connected"} · Chat · Image (free)
              {status.providers ? ` · Ready: ${Object.entries(status.providers).filter(([,v]) => v).map(([k]) => k).join(", ")}` : ""}
            </div>
          )}
        </div>
      )}
      {status && !status.chat && !bannerOff && (
        <div role="alert" className="ai-setup-banner">
          <AlertCircle size={16} aria-hidden="true" />
          <span>ROCK AI ഇപ്പോൾ setup ആയിട്ടില്ല / ROCK AI is not set up yet. Free no-key models ആണ് ഉപയോഗിക്കുന്നത്, key വേണ്ട. കുറച്ച് കഴിഞ്ഞ് വീണ്ടും try ചെയ്യൂ. (docs/AI.md)</span>
          <button aria-label="Dismiss AI setup banner" title="Dismiss" onClick={() => setBannerOff(true)}><X size={16} aria-hidden="true" /></button>
        </div>
      )}
      {historyError && (
        <div role="alert" className="ai-setup-banner">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{historyError}</span>
          <button aria-label="Dismiss history warning" title="Dismiss" onClick={() => setHistoryError("")}><X size={16} aria-hidden="true" /></button>
        </div>
      )}
      <div className="message-area ai-message-area">
        {visibleMsgs.length === 0 && !busy && (
          <div className="empty-search ai-empty">
            <span className="empty-state-icon" aria-hidden="true">
              {mode === "image" ? <ImageIcon size={24} /> : <Sparkles size={24} />}
            </span>
            <strong>{mode === "image" ? "Create an image with ROCK AI" : "Ask ROCK AI anything"}</strong>
            <p style={{ margin: 0 }}>{mode === "image" ? "Describe what you want to see — Malayalam or English." : "Free AI chat in Malayalam, English & 50+ languages."}</p>
          </div>
        )}
        {visibleMsgs.map((m) => (
          <div key={m.id} className={`message-row ${m.senderId === user.uid ? "mine" : ""}`}>
            <div className="bubble-wrap">
              {m.senderId === "rock-ai" && (
                <div className="message-meta">
                  <RockAiAvatar size={18} /> ROCK AI
                  <button
                    type="button"
                    className="ai-speak-btn"
                    aria-label={speakingId === m.id ? "Stop speaking" : "Listen to this reply"}
                    title="Listen / കേൾക്കൂ"
                    onClick={() => void speak(cleanAiText(m.text), m.id)}
                  >
                    {speakingId === m.id ? <Square size={13} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
                  </button>
                  <button type="button" className="ai-copy-btn" aria-label="Copy this reply / മറുപടി copy ചെയ്യൂ" title="Copy / Copy ചെയ്യൂ" onClick={() => copyReply(m)}>
                    {copiedId === m.id ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                    <span>{copiedId === m.id ? "Copied" : "Copy"}</span>
                  </button>
                </div>
              )}
              <div className="bubble" style={{ whiteSpace: "pre-wrap" }}>
                {m.senderId === "rock-ai" ? cleanAiText(m.text) : m.text}
                {m.imageUrl && (
                  <a href={m.imageUrl} download="rock-ai-image.png" className="ai-download inline-icon">
                    <Download size={13} aria-hidden="true" /> ചിത്രം Download ചെയ്യൂ / Download image
                  </a>
                )}
                {m.imageUrl && <img src={m.imageUrl} alt={m.text} style={{ display: "block", width: "100%", height: "auto", objectFit: "contain", borderRadius: 12, marginTop: 8 }} />}
              </div>
              {m.senderId === "rock-ai" && (
                <div className="ai-react-row" role="group" aria-label="React to this ROCK AI reply">
                  {["❤️", "👍", "😂", "🔥", "👎"].map(emoji => (
                    <button key={emoji} type="button" aria-label={`React ${emoji}`} aria-pressed={(aiReactions[m.id] || m.reactions || "") === emoji} className={(aiReactions[m.id] || m.reactions || "") === emoji ? "selected" : ""} onClick={() => void reactAi(m, emoji)}>{emoji}</button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <div role="status" aria-live="polite" className="ai-busy-card">
            <span className="ai-typing-row"><RockAiAvatar size={22} /><span className="ai-typing" aria-hidden="true"><i /><i /><i /></span><span>{mode === "image" ? "ROCK AI ചിത്രം ഉണ്ടാക്കുന്നു…" : "ROCK AI typing… മറുപടി എഴുതുന്നു"}</span></span>
            <span className="inline-icon"><Sparkles size={16} aria-hidden="true" /> {busy}</span>
            {countdown > 0 && (
              <>
                <span style={{ display: "block", fontSize: 28, fontWeight: 800, color: "var(--text)", lineHeight: 1.2 }}>
                  {countdown} <span style={{ fontSize: 13, fontWeight: 600 }}>seconds ബാക്കി / left</span>
                </span>
                <span style={{ display: "block", height: 6, borderRadius: 999, background: "rgba(127,127,127,.25)", overflow: "hidden", marginTop: 6 }}>
                  <span style={{ display: "block", height: "100%", width: `${(countdown / 20) * 100}%`, background: "var(--ios-blue-grad)", borderRadius: 999, transition: "width 1s linear" }} />
                </span>
              </>
            )}
            {busy.includes("ചിത്രം") && countdown === 0 && <span style={{ display: "block", marginTop: 4 }}>കുറച്ചുകൂടി കാത്തിരിക്കൂ… / Almost there…</span>}
          </div>
        )}
        {error && (
          <div role="alert" className="ai-error-note inline-icon">
            <AlertCircle size={15} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        <div ref={endRef} />
      </div>
      <div className="composer-wrap">
        <div className="composer">
          <input
            value={text}
            maxLength={4000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") send(); }}
            placeholder={placeholder}
            aria-label={placeholder}
          />
          <button
            className={`send-btn ${listening || recording ? "active" : ""}`}
            onClick={toggleMic}
            disabled={!!busy || transcribing}
            aria-label={recording || listening ? "Stop voice" : "Voice — speak instead of typing"}
            aria-pressed={listening || recording}
            title={recording ? "സംസാരിക്കൂ… നിർത്താൻ വീണ്ടും തൊടൂ" : listening ? "Listening… tap to stop" : "സംസാരിക്കൂ / Speak"}
          >
            {listening || recording ? <Square size={17} aria-hidden="true" /> : <Mic size={17} aria-hidden="true" />}
          </button>
          <button className="send-btn" onClick={send} disabled={!!busy || !text.trim()} aria-label="Send to ROCK AI">
            <Send size={17} aria-hidden="true" />
          </button>
        </div>
        <div className="composer-hint">
          <span className="inline-icon">
            {transcribing ? "നിങ്ങളുടെ voice എഴുതുന്നു… / Writing your voice…"
              : recording ? <><Mic size={12} aria-hidden="true" /> സംസാരിക്കൂ… നിർത്താൻ mic വീണ്ടും തൊടൂ</>
              : listening ? <><Mic size={12} aria-hidden="true" /> Listening… സംസാരിക്കൂ</>
              : <>Enter to send · <Mic size={12} aria-hidden="true" /> mic</>}
          </span>
          <span>AI can make mistakes — check important answers</span>
        </div>
      </div>
    </section>
  );
}
