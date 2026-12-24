"use client";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Copy, Image as ImageIcon, Mic, MoreVertical, Send, Settings2, Sparkles, Square, Trash2, Volume2, VolumeX } from "lucide-react";
import type { User } from "firebase/auth";
import { addDoc, collection, deleteDoc, doc, getDocs, limit, onSnapshot, orderBy, query, serverTimestamp, writeBatch, type Timestamp } from "firebase/firestore";
import { db } from "../lib/firebase";
import "./rock-ai-voice.css";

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
type AiMsg = { id: string; text: string; senderId: string; imageUrl?: string; mode?: Mode; createdAt?: Timestamp | null };
type Mode = "chat" | "image";

// Reply-language picker: Auto detects any language; the list covers major
// world + Indian languages in their native names. AI replies in the chosen
// language; UI text stays as-is.
const LANGUAGES = ["Auto (detect language)","English","മലയാളം (Malayalam)","हिन्दी (Hindi)","தமிழ் (Tamil)","తెలుగు (Telugu)","ಕನ್ನಡ (Kannada)","বাংলা (Bengali)","मराठी (Marathi)","ਪੰਜਾਬੀ (Punjabi)","ગુજરાતી (Gujarati)","ଓଡ଼ିଆ (Odia)","অসমীয়া (Assamese)","اردو (Urdu)","العربية (Arabic)","Español (Spanish)","Français (French)","Deutsch (German)","Português (Portuguese)","Русский (Russian)","中文 (Chinese)","日本語 (Japanese)","한국어 (Korean)","Italiano (Italian)","Türkçe (Turkish)","Bahasa Indonesia","Tiếng Việt (Vietnamese)","ไทย (Thai)","فارسی (Persian)","Kiswahili (Swahili)","සිංහල (Sinhala)","नेपाली (Nepali)","پښتو (Pashto)","سنڌي (Sindhi)","कोंकणी (Konkani)","മലയാളം Manglish","Hinglish","Nederlands (Dutch)","Polski (Polish)","Українська (Ukrainian)","Ελληνικά (Greek)","Čeština (Czech)","Svenska (Swedish)","Dansk (Danish)","Suomi (Finnish)","Magyar (Hungarian)","Română (Romanian)","Български (Bulgarian)","Hrvatski (Croatian)","Српски (Serbian)","Bahasa Melayu (Malay)","Filipino (Tagalog)","isiZulu (Zulu)","አማርኛ (Amharic)","မြန်မာ (Burmese)","ខ្មែរ (Khmer)","ລາວ (Lao)","ქართული (Georgian)","Հայերեն (Armenian)","עברית (Hebrew)"];

// Model picker catalog — mirrors the server allowlist in lib/ai-server.ts.
// Live-tested 2026-12-23 in Malayalam/English/Hindi/Tamil/Telugu/Kannada.
// Only providers that are actually ready are shown (no-key routes always;
// keyed routes only when a key is configured). Gemini was removed by the
// owner (key not working). Best free open-source first: Gemma 4 via Kilo.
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

// ---- Voice (free browser Web Speech API, no key, no server) ----
// Speech-to-text: SpeechRecognition (Chrome/Android Chrome; Safari/iOS and
// Firefox may not support it — honest fallback message shown then).
// Spoken reply: speechSynthesis with a voice matching the reply language
// where the device has one (Malayalam ml-IN included where available).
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
  const [countdown, setCountdown] = useState(0); // image waiting time, counts backwards
  const [error, setError] = useState(""); const [bannerOff, setBannerOff] = useState(false);
  const [language, setLanguage] = useState(() => { try { return localStorage.getItem("rock-ai-language") || LANGUAGES[0]; } catch { return LANGUAGES[0]; } });
  const [chatModel, setChatModel] = useState(() => { try { const v = localStorage.getItem("rock-ai-chat-model") || "auto"; return CHAT_MODELS.some((m) => m.value === v) ? v : "auto"; } catch { return "auto"; } });
  const [imageModel, setImageModel] = useState(() => { try { return localStorage.getItem("rock-ai-image-model") || "auto"; } catch { return "auto"; } });
  const [status, setStatus] = useState<{chat:boolean;image:boolean;video:boolean;freeChat:boolean;providers?:Record<string,boolean>}|null>(null);
  const [listening, setListening] = useState(false);
  const [voiceReply, setVoiceReply] = useState(() => { try { return localStorage.getItem("rock-ai-voice-reply") === "1"; } catch { return false; } });
  const [speakingId, setSpeakingId] = useState(""); const [copiedId, setCopiedId] = useState(""); const [clearing, setClearing] = useState(false); const [settingsOpen, setSettingsOpen] = useState(false);
  const recRef = useRef<SpeechRec | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const speakSeqRef = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!db) return;
    const q = query(collection(db, "aiRooms", user.uid, "messages"), orderBy("createdAt", "desc"), limit(100));
    return onSnapshot(q, (s) => {
      const saved = s.docs.map((d) => ({ id: d.id, ...d.data() } as AiMsg)).reverse();
      setMsgs((prev) => [...saved, ...prev.filter((m) => m.id.startsWith("local-") && !saved.some((x) => x.senderId === m.senderId && x.text === m.text))]);
    }, () => {});
  }, [user.uid]);
  useEffect(() => () => { try { recRef.current?.stop(); } catch {} stopSpeaking(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (msgs.length) endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, busy]);
  // Waiting-time countdown: 20 -> 19 -> ... -> 0 while the image is created.
  useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [countdown]);
  useEffect(() => { api("/api/ai/status").then(setStatus).catch(() => setStatus(null)); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function api(path: string, init: RequestInit = {}, timeoutMs = 35_000) {
    const token = await user.getIdToken();
    try {
      const res = await fetch(path, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...(init.headers || {}) },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `ROCK AI error ${res.status}`);
      return data;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "ROCK AI failed";
      throw new Error(/timeout|abort/i.test(msg) ? "ROCK AI മറുപടി വൈകുന്നു — വീണ്ടും try ചെയ്യൂ / ROCK AI timed out, please try again." : msg);
    }
  }

  async function save(senderId: string, msgText: string, msgMode: Mode = mode) {
    if (!db) return;
    try {
      await addDoc(collection(db, "aiRooms", user.uid, "messages"), {
        text: msgText.slice(0, 8000), senderId, mode: msgMode, createdAt: serverTimestamp(),
      });
    } catch { /* history is best-effort until the new firestore.rules are published */ }
  }


  function stopSpeaking() {
    speakSeqRef.current += 1;
    try { (window as unknown as { RockChatNative?: { stopSpeaking?: () => void } }).RockChatNative?.stopSpeaking?.(); } catch {}
    try { window.speechSynthesis?.cancel(); } catch {}
    try { audioRef.current?.pause(); audioRef.current = null; } catch {}
    setSpeakingId("");
  }

  // Voice reply works inside the app itself: 1) native Android TTS bridge
  // (APK v27+), 2) browser speechSynthesis where present, 3) free in-app
  // audio from /api/ai/tts played in the WebView. Never sends user to Chrome.
  async function speak(msgText: string, id: string) {
    if (speakingId === id) { stopSpeaking(); return; }
    stopSpeaking();
    const seq = speakSeqRef.current;
    const clean = cleanAiText(msgText).slice(0, 1200);
    if (!clean) return;
    const lang = voiceLangFor(language);
    setError("");
    const w = window as unknown as { RockChatNative?: { speak?: (t: string, l: string) => unknown }; __rockTtsDone?: () => void };
    try {
      if (w.RockChatNative?.speak) {
        w.__rockTtsDone = () => { if (speakSeqRef.current === seq) setSpeakingId(""); };
        const ok = w.RockChatNative.speak(clean, lang);
        if (ok !== false && ok !== "false") { setSpeakingId(id); return; }
      }
    } catch {}
    try {
      const synth = window.speechSynthesis;
      if (synth) {
        const utter = new SpeechSynthesisUtterance(clean);
        utter.lang = lang;
        const voices = synth.getVoices();
        const score = (v: SpeechSynthesisVoice) => (v.lang.toLowerCase() === lang.toLowerCase() ? 4 : v.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()) ? 2 : 0) + (/google|natural|neural|premium|enhanced/i.test(v.name) ? 3 : 0);
        const voice = [...voices].sort((a, b) => score(b) - score(a))[0];
        if (voice && score(voice) > 0) utter.voice = voice;
        utter.rate = 0.95; utter.pitch = 1.02; utter.volume = 1;
        utter.onend = () => { if (speakSeqRef.current === seq) setSpeakingId(""); };
        utter.onerror = () => { if (speakSeqRef.current === seq) setSpeakingId(""); };
        setSpeakingId(id);
        synth.speak(utter);
        return;
      }
    } catch {}
    // In-app audio fallback (Android WebView path).
    try {
      setSpeakingId(id);
      const chunks: string[] = [];
      let rest = clean;
      while (rest.length > 170) {
        let cut = rest.lastIndexOf(". ", 170);
        if (cut < 60) cut = rest.lastIndexOf(" ", 170);
        if (cut < 60) cut = 170;
        chunks.push(rest.slice(0, cut + 1).trim());
        rest = rest.slice(cut + 1).trim();
      }
      if (rest) chunks.push(rest);
      const token = await user.getIdToken();
      for (const chunk of chunks) {
        if (speakSeqRef.current !== seq) return;
        const res = await fetch("/api/ai/tts", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
          body: JSON.stringify({ text: chunk, lang }),
        });
        if (!res.ok) throw new Error("tts");
        const url = URL.createObjectURL(await res.blob());
        await new Promise<void>((resolve, reject) => {
          const audio = new Audio(url);
          audioRef.current = audio;
          audio.onended = () => { URL.revokeObjectURL(url); resolve(); };
          audio.onerror = () => { URL.revokeObjectURL(url); reject(new Error("tts")); };
          audio.play().catch(reject);
        });
      }
      if (speakSeqRef.current === seq) setSpeakingId("");
    } catch {
      if (speakSeqRef.current === seq) {
        setSpeakingId("");
        setError("🔊 Voice reply ഇപ്പോൾ കേൾക്കാൻ പറ്റിയില്ല — വീണ്ടും speaker tap ചെയ്യൂ. / Could not play the voice reply just now — tap the speaker again.");
      }
    }
  }

  function toggleMic() {
    if (listening) { try { recRef.current?.stop(); } catch {} setListening(false); return; }
    const Ctor = speechRecognitionCtor();
    if (!Ctor) {
      setError("🎤 Voice typing ഈ browser-ൽ support ഇല്ല / Voice typing isn't supported in this browser — Chrome (Android) ഉപയോഗിക്കൂ, അല്ലെങ്കിൽ type ചെയ്യൂ.");
      return;
    }
    setError("");
    const rec = new Ctor();
    rec.lang = voiceLangFor(language);
    rec.interimResults = true;
    rec.continuous = false;
    const base = text.trim() ? text.trim() + " " : "";
    rec.onresult = (e) => {
      let heard = "";
      for (let i = e.resultIndex; i < e.results.length; i++) heard += e.results[i][0].transcript;
      if (heard) setText((base + heard).slice(0, 4000));
    };
    rec.onerror = (e) => {
      setListening(false);
      setError(e.error === "not-allowed" || e.error === "service-not-allowed"
        ? "🎤 Mic permission വേണം / Microphone permission is needed — browser-ൽ mic Allow ചെയ്യൂ."
        : e.error === "no-speech"
          ? "🎤 ഒന്നും കേട്ടില്ല / Nothing heard — വീണ്ടും mic tap ചെയ്ത് സംസാരിക്കൂ."
          : "🎤 Voice typing failed — വീണ്ടും try ചെയ്യൂ, അല്ലെങ്കിൽ type ചെയ്യൂ.");
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    try { rec.start(); setListening(true); } catch { setListening(false); }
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
    } catch { setError("Clear ചെയ്യാൻ പറ്റിയില്ല / Could not clear — latest firestore.rules publish ചെയ്ത് reload ചെയ്യൂ."); }
    finally { setClearing(false); }
  }

  async function send() {
    const prompt = text.trim();
    if (!prompt || busy) return;
    setText(""); setError(""); stopSpeaking();
    setMsgs((m) => [...m, { id: `local-${Date.now()}-u`, text: prompt, senderId: user.uid, mode }]);
    void save(user.uid, prompt);
    try {
      if (mode === "chat") {
        setBusy("ROCK AI ആലോചിക്കുന്നു… / Thinking…");
        const history = [...msgs.filter((m) => msgMode(m) === "chat").slice(-10).map((m) => ({ role: m.senderId === "rock-ai" ? "assistant" : "user", text: m.text })), { role: "user", text: prompt }];
        const data = await api("/api/ai", { method: "POST", body: JSON.stringify({ messages: history, language, model: chatModel }) });
        if (!data?.text) throw new Error("ROCK AI മറുപടി തന്നില്ല — വീണ്ടും try ചെയ്യൂ / ROCK AI returned no reply, please try again.");
        setMsgs((m) => [...m, { id: `local-${Date.now()}-a`, text: data.text, senderId: "rock-ai", mode: "chat" as Mode }]);
        void save("rock-ai", data.text);
        if (voiceReply) speak(cleanAiText(data.text), "latest");
      } else if (mode === "image") {
        setBusy("ചിത്രം ഉണ്ടാക്കുന്നു… / Creating your image…");
        setCountdown(20);
        const data = await api("/api/ai/image", { method: "POST", body: JSON.stringify({ prompt, model: imageModel }) }, 55_000);
        setMsgs((m) => [...m, { id: `local-${Date.now()}-i`, text: prompt, senderId: "rock-ai", imageUrl: data.dataUrl, mode: "image" as Mode }]);
        void save("rock-ai", `Image created for: ${prompt}`);
      }
    } catch (e) {
      const raw = e instanceof Error ? e.message : "";
      setError(/not configured|API_KEY/i.test(raw) ? "🤖 ROCK AI setup ആയിട്ടില്ല / ROCK AI isn't set up yet — free key Vercel-ൽ add ചെയ്ത് redeploy ചെയ്യൂ. Key chat-ൽ അയക്കരുത്."
        : /permission|insufficient/i.test(raw) ? "🤖 Permission പ്രശ്നം / Permission problem — latest firestore.rules publish ചെയ്ത് reload ചെയ്യൂ."
        : /quota|limit/i.test(raw) && !raw.includes("കഴിഞ്ഞു") ? "🤖 Free limit കഴിഞ്ഞു / Free limit reached — കുറച്ച് കഴിഞ്ഞ് try ചെയ്യൂ."
        : raw || "ROCK AI failed. Try again.");
    } finally { setBusy(""); setCountdown(0); }
  }

  const msgMode = (m: AiMsg): Mode => m.mode === "image" || m.imageUrl || m.text.startsWith("🖼️ Image created") || m.text.startsWith("Image created") ? "image" : "chat";
  const visibleMsgs = msgs.filter((m) => msgMode(m) === mode);
  const placeholder = mode === "chat" ? "ROCK AI-യോട് ചോദിക്കൂ…" : "ചിത്രം വിവരിക്കൂ…";

  return (
    <section className="conversation-panel ai-panel">
      <header className="conversation-header">
        <span className="avatar small blue">AI<i /></span>
        <div className="contact-heading"><strong>ROCK AI</strong><span>Chat · Image</span></div>
        <button className="ai-mode-btn ai-clear-btn" style={{ marginLeft: "auto", minHeight: 44 }} disabled={clearing || msgs.length === 0} onClick={clearHistory} aria-label="Clear ROCK AI history / AI chat clear ചെയ്യൂ" title="Clear history"><Trash2 size={15} /> {clearing ? "…" : "Clear"}</button>
        <button type="button" className="dots-btn" aria-label="എല്ലാ ഓപ്ഷനുകളും / All options" aria-expanded={settingsOpen} title="എല്ലാ ഓപ്ഷനുകളും / All options" onClick={() => setSettingsOpen((v) => !v)}><MoreVertical size={20} /></button>
      </header>
      <div className="ai-toolbar">
        <div className="ai-mode-switch" role="group" aria-label="ROCK AI mode">
          {([["chat", Sparkles, "Chat"], ["image", ImageIcon, "Image"]] as const).map(([m, Icon, label]) => (
            <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m}
              className={`ai-mode-btn ${mode === m ? "active" : ""}`}>
              <Icon size={15} /> {label}
            </button>
          ))}
        </div>
        <button className={`ai-settings-btn ${settingsOpen ? "active" : ""}`} aria-expanded={settingsOpen}
          aria-label="AI settings / ക്രമീകരണങ്ങൾ" onClick={() => setSettingsOpen((v) => !v)}>
          <Settings2 size={16} /> Settings <ChevronDown size={15} className={settingsOpen ? "ai-chevron-open" : ""} />
        </button>
      </div>
      {settingsOpen && (
      <div className="ai-settings-panel">
      <div className="ai-help-card"><strong style={{ color: "var(--text)" }}>എങ്ങനെ ഉപയോഗിക്കാം / How to use:</strong> 1. Chat അല്ലെങ്കിൽ Image തിരഞ്ഞെടുക്കൂ · 2. താഴെ എഴുതൂ അല്ലെങ്കിൽ mic ഉപയോഗിക്കൂ · 3. Send തൊടൂ. മറുപടിക്ക് താഴെ Copy, കേൾക്കാൻ speaker, മുകളിൽ Clear.</div>
      <div role="status" className="ai-mode-note">{mode === "chat" ? "Chat mode — സാധാരണ message പോലെ മറുപടി" : "Image mode — ചിത്രം വിവരിച്ച് എഴുതൂ, ചിത്രം ഉണ്ടാക്കാം"}</div>
      <div className="ai-setting-row"><label>🌍 Reply language{" "}
        <select aria-label="ROCK AI reply language" value={language} onChange={(e) => { setLanguage(e.target.value); try { localStorage.setItem("rock-ai-language", e.target.value); } catch {} }}>
          {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
        </select></label>
        <button className={`ai-mode-btn ${voiceReply ? "active" : ""}`} aria-pressed={voiceReply}
          title="Speak ROCK AI replies aloud inside the app"
          onClick={() => { const v = !voiceReply; setVoiceReply(v); try { localStorage.setItem("rock-ai-voice-reply", v ? "1" : "0"); } catch {} if (!v) stopSpeaking(); }}>
          {voiceReply ? <Volume2 size={15} /> : <VolumeX size={15} />} Voice reply
        </button></div>
      <div className="ai-setting-row">
        <label>🤖 Model തിരഞ്ഞെടുക്കൂ / Model{" "}
          <select aria-label="ROCK AI model" value={(mode === "image" ? IMAGE_MODELS : CHAT_MODELS).some((m) => m.value === (mode === "image" ? imageModel : chatModel)) ? (mode === "image" ? imageModel : chatModel) : "auto"}
            onChange={(e) => { const v = e.target.value; if (mode === "image") { setImageModel(v); try { localStorage.setItem("rock-ai-image-model", v); } catch {} } else { setChatModel(v); try { localStorage.setItem("rock-ai-chat-model", v); } catch {} } }}>
            {(mode === "image" ? IMAGE_MODELS : CHAT_MODELS)
              .filter((m) => m.provider === "auto" || !status?.providers || status.providers[m.provider])
              .map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select></label>
      </div>
      {status?.chat && <div className="ai-status-line">{status.freeChat ? "Free AI connected" : "AI connected"} · Chat ✓ · Image ✓ (free){status.providers ? ` · Ready: ${Object.entries(status.providers).filter(([,v]) => v).map(([k]) => k).join(", ")}` : ""}</div>}
      </div>
      )}
      {status && !status.chat && !bannerOff && <div role="alert" className="ai-setup-banner"><span>🤖 ROCK AI ഇപ്പോൾ setup ആയിട്ടില്ല / ROCK AI is not set up yet. Free no-key models ആണ് ഉപയോഗിക്കുന്നത്, key വേണ്ട. കുറച്ച് കഴിഞ്ഞ് വീണ്ടും try ചെയ്യൂ. (docs/AI.md)</span><button aria-label="Dismiss AI setup banner" title="Dismiss" onClick={() => setBannerOff(true)}>✕</button></div>}
      <div className="message-area ai-message-area">
        {visibleMsgs.length === 0 && !busy && (
          <div className="empty-search">ഞാൻ ROCK AI. ROCK CHAT ഉണ്ടാക്കിയത് Sayanth Rock ആണ്. എന്തും ചോദിക്കൂ, ചിത്രവും ഉണ്ടാക്കാം.<br />Ask me anything, or create an image.
            <div className="ai-quick-row">{["ഒരു ചെറിയ കഥ പറയൂ","Explain photosynthesis simply","Write a birthday wish"].map(q => <button key={q} className="ai-quick-btn" onClick={() => setText(q)}>{q}</button>)}</div>
          </div>
        )}
        {visibleMsgs.map((m) => (
          <div key={m.id} className={`message-row ${m.senderId === user.uid ? "mine" : ""}`}>
            <div className="bubble-wrap">
              {m.senderId === "rock-ai" && <div className="message-meta">ROCK AI{" "}
                <button aria-label={speakingId === m.id ? "Stop speaking" : "Listen to this reply"} title="Listen / കേൾക്കൂ"
                  onClick={() => speak(cleanAiText(m.text), m.id)}
                  style={{ background: "none", border: "none", cursor: "pointer", color: "inherit", padding: 2, verticalAlign: "middle" }}>
                  {speakingId === m.id ? <Square size={13} /> : <Volume2 size={13} />}
                </button>
                <button className="ai-copy-btn" aria-label="Copy this reply / മറുപടി copy ചെയ്യൂ" title="Copy / Copy ചെയ്യൂ" onClick={() => copyReply(m)}>
                  {copiedId === m.id ? <Check size={14} /> : <Copy size={14} />}{copiedId === m.id ? " Copied" : " Copy"}
                </button></div>}
              <div className="bubble" style={{ whiteSpace: "pre-wrap" }}>{m.senderId === "rock-ai" ? cleanAiText(m.text) : m.text}
                {m.imageUrl && <a href={m.imageUrl} download="rock-ai-image.png" className="ai-download">ചിത്രം Download ചെയ്യൂ / Download image</a>}{m.imageUrl && <img src={m.imageUrl} alt={m.text} style={{ display: "block", width: "100%", height: "auto", objectFit: "contain", borderRadius: 12, marginTop: 8 }} />}
              </div>
            </div>
          </div>
        ))}
        {busy && <div role="status" aria-live="polite" style={{ padding: "8px 16px", color: "var(--muted)" }}>
          {busy}
          {countdown > 0 && <>
            <span style={{ display: "block", fontSize: 28, fontWeight: 800, color: "var(--text)", lineHeight: 1.2 }}>{countdown} <span style={{ fontSize: 13, fontWeight: 600 }}>seconds ബാക്കി / left</span></span>
            <span style={{ display: "block", height: 6, borderRadius: 999, background: "rgba(127,127,127,.25)", overflow: "hidden", marginTop: 6 }}>
              <span style={{ display: "block", height: "100%", width: `${(countdown / 20) * 100}%`, background: "#00a86b", borderRadius: 999, transition: "width 1s linear" }} />
            </span>
          </>}
          {busy.includes("ചിത്രം") && countdown === 0 && <span style={{ display: "block", marginTop: 4 }}>കുറച്ചുകൂടി കാത്തിരിക്കൂ… / Almost there…</span>}
        </div>}
        {error && <div role="alert" style={{ padding: "8px 16px", color: "#ff9a9a", lineHeight: 1.6 }}>{error}</div>}
        <div ref={endRef} />
      </div>
      <div className="composer-wrap">
        <div className="composer">
          <input value={text} maxLength={4000} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") send(); }} placeholder={placeholder} aria-label={placeholder} />
          <button className={`send-btn ${listening ? "active" : ""}`} onClick={toggleMic} disabled={!!busy}
            aria-label={listening ? "Stop voice typing" : "Voice typing — speak instead of typing"}
            aria-pressed={listening} title={listening ? "Listening… tap to stop" : "🎤 സംസാരിക്കൂ / Speak"}>
            {listening ? <Square size={17} /> : <Mic size={17} />}
          </button>
          <button className="send-btn" onClick={send} disabled={!!busy || !text.trim()} aria-label="Send to ROCK AI"><Send size={17} /></button>
        </div>
        <div className="composer-hint"><span>{listening ? "🎤 Listening… സംസാരിക്കൂ" : "Enter to send · 🎤 voice typing"}</span><span>AI can make mistakes — check important answers</span></div>
      </div>
    </section>
  );
}
