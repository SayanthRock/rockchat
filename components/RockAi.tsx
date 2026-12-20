"use client";
import { useEffect, useRef, useState } from "react";
import { Image as ImageIcon, Send, Sparkles, Video } from "lucide-react";
import type { User } from "firebase/auth";
import { addDoc, collection, limit, onSnapshot, orderBy, query, serverTimestamp, type Timestamp } from "firebase/firestore";
import { db } from "../lib/firebase";

type AiMsg = { id: string; text: string; senderId: string; imageUrl?: string; createdAt?: Timestamp | null };
type Mode = "chat" | "image" | "video";

// Reply-language picker: Auto detects any language; the list covers major
// world + Indian languages in their native names. AI replies in the chosen
// language; UI text stays as-is.
const LANGUAGES = ["Auto (detect language)","English","മലയാളം (Malayalam)","हिन्दी (Hindi)","தமிழ் (Tamil)","తెలుగు (Telugu)","ಕನ್ನಡ (Kannada)","বাংলা (Bengali)","मराठी (Marathi)","ਪੰਜਾਬੀ (Punjabi)","ગુજરાતી (Gujarati)","ଓଡ଼ିଆ (Odia)","অসমীয়া (Assamese)","اردو (Urdu)","العربية (Arabic)","Español (Spanish)","Français (French)","Deutsch (German)","Português (Portuguese)","Русский (Russian)","中文 (Chinese)","日本語 (Japanese)","한국어 (Korean)","Italiano (Italian)","Türkçe (Turkish)","Bahasa Indonesia","Tiếng Việt (Vietnamese)","ไทย (Thai)","فارسی (Persian)","Kiswahili (Swahili)"];

export default function RockAi({ user }: { user: User }) {
  const [msgs, setMsgs] = useState<AiMsg[]>([]);
  const [text, setText] = useState("");
  const [mode, setMode] = useState<Mode>("chat");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState(""); const [bannerOff, setBannerOff] = useState(false);
  const [videoUrl, setVideoUrl] = useState("");
  const [language, setLanguage] = useState(() => { try { return localStorage.getItem("rock-ai-language") || LANGUAGES[0]; } catch { return LANGUAGES[0]; } });
  const [status, setStatus] = useState<{chat:boolean;image:boolean;video:boolean;freeChat:boolean}|null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!db) return;
    const q = query(collection(db, "aiRooms", user.uid, "messages"), orderBy("createdAt", "desc"), limit(100));
    return onSnapshot(q, (s) => setMsgs(s.docs.map((d) => ({ id: d.id, ...d.data() } as AiMsg)).reverse()), () => {});
  }, [user.uid]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, busy, videoUrl]);
  useEffect(() => { api("/api/ai/status").then(setStatus).catch(() => setStatus(null)); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function api(path: string, init: RequestInit = {}) {
    const token = await user.getIdToken();
    const res = await fetch(path, {
      ...init,
      headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...(init.headers || {}) },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || `ROCK AI error ${res.status}`);
    return data;
  }

  async function save(senderId: string, msgText: string) {
    if (!db) return;
    try {
      await addDoc(collection(db, "aiRooms", user.uid, "messages"), {
        text: msgText.slice(0, 8000), senderId, createdAt: serverTimestamp(),
      });
    } catch { /* history is best-effort until the new firestore.rules are published */ }
  }

  async function send() {
    const prompt = text.trim();
    if (!prompt || busy) return;
    setText(""); setError(""); setVideoUrl("");
    await save(user.uid, prompt);
    try {
      if (mode === "chat") {
        setBusy("ROCK AI is thinking…");
        const history = [...msgs.slice(-10).map((m) => ({ role: m.senderId === "rock-ai" ? "assistant" : "user", text: m.text })), { role: "user", text: prompt }];
        const data = await api("/api/ai", { method: "POST", body: JSON.stringify({ messages: history, language }) });
        await save("rock-ai", data.text);
        if (!db) setMsgs((m) => [...m, { id: `local-${Date.now()}`, text: data.text, senderId: "rock-ai" }]);
      } else if (mode === "image") {
        setBusy("ROCK AI is creating your image…");
        const data = await api("/api/ai/image", { method: "POST", body: JSON.stringify({ prompt }) });
        setMsgs((m) => [...m, { id: `img-${Date.now()}`, text: prompt, senderId: "rock-ai", imageUrl: data.dataUrl }]);
        await save("rock-ai", `🖼️ Image created for: ${prompt}`);
      } else {
        setBusy("ROCK AI video started. This can take a few minutes…");
        const job = await api("/api/ai/video", { method: "POST", body: JSON.stringify({ prompt, aspectRatio: "9:16" }) });
        for (let i = 0; i < 60; i++) {
          await new Promise((r) => setTimeout(r, 10000));
          const state = await api(`/api/ai/video?operation=${encodeURIComponent(job.operation)}`);
          if (state.status === "done") {
            const token = await user.getIdToken();
            const res = await fetch(state.videoUrl, { headers: { authorization: `Bearer ${token}` } });
            if (!res.ok) throw new Error("Video finished but download failed. Try again.");
            setVideoUrl(URL.createObjectURL(await res.blob()));
            await save("rock-ai", `🎬 Video created for: ${prompt}`);
            break;
          }
          if (i === 59) throw new Error("Video is taking too long. Try again later.");
        }
      }
    } catch (e) {
      const raw = e instanceof Error ? e.message : "";
      setError(/not configured|API_KEY/i.test(raw) ? "🤖 ROCK AI setup ആയിട്ടില്ല / ROCK AI isn't set up yet — free key Vercel-ൽ add ചെയ്ത് redeploy ചെയ്യൂ. Key chat-ൽ അയക്കരുത്."
        : /permission|insufficient/i.test(raw) ? "🤖 Permission പ്രശ്നം / Permission problem — latest firestore.rules publish ചെയ്ത് reload ചെയ്യൂ."
        : /quota|limit/i.test(raw) && !raw.includes("കഴിഞ്ഞു") ? "🤖 Free limit കഴിഞ്ഞു / Free limit reached — കുറച്ച് കഴിഞ്ഞ് try ചെയ്യൂ."
        : raw || "ROCK AI failed. Try again.");
    } finally { setBusy(""); }
  }

  const placeholder = mode === "chat" ? "Ask ROCK AI anything… (any language 🌍)"
    : mode === "image" ? "Describe the image to create…" : "Describe the video to create…";

  return (
    <section className="conversation-panel">
      <header className="conversation-header">
        <span className="avatar small blue">AI<i /></span>
        <div className="contact-heading"><strong>ROCK AI</strong><span>Chat · Image · Video — your private AI room</span></div>
      </header>
      <div style={{ display: "flex", gap: 8, padding: "10px 16px 0" }}>
        {([["chat", Sparkles, "Chat"], ["image", ImageIcon, "Image"], ["video", Video, "Video"]] as const).map(([m, Icon, label]) => (
          <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m}
            className={`ai-mode-btn ${mode === m ? "active" : ""}`}>
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>
      <div style={{ padding: "8px 16px 0" }}><label style={{ fontSize: 13, color: "var(--muted)" }}>🌍 Reply language{" "}
        <select aria-label="ROCK AI reply language" value={language} onChange={(e) => { setLanguage(e.target.value); try { localStorage.setItem("rock-ai-language", e.target.value); } catch {} }} style={{ maxWidth: "70%", padding: "6px 8px", borderRadius: 10 }}>
          {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
        </select></label></div>

      {status && !status.chat && !bannerOff && <div role="alert" className="ai-setup-banner"><span>🤖 ROCK AI ഇപ്പോൾ setup ആയിട്ടില്ല / ROCK AI is not set up yet. Free API key (Gemini / Groq / OpenRouter) Vercel-ൽ add ചെയ്ത് redeploy ചെയ്താൽ chat work ചെയ്യും. Key chat-ൽ അയക്കരുത് — Vercel Environment Variables-ൽ മാത്രം. (docs/AI.md)</span><button aria-label="Dismiss AI setup banner" title="Dismiss" onClick={() => setBannerOff(true)}>✕</button></div>}
      {status?.chat && <div className="ai-status-line">{status.freeChat ? "Free AI connected" : "AI connected"} · Chat ✓ · Image ✓ (free) · Video {status.video ? "✓ (paid Veo)" : "— needs Gemini key"}</div>}
      <div className="message-area">
        {msgs.length === 0 && !busy && (
          <div className="empty-search">👋 ഞാൻ ROCK AI. എന്തും ചോദിക്കൂ, image ഉണ്ടാക്കാം, video-യും try ചെയ്യാം.<br />Ask me anything, create an image, or try a video.
            <div className="ai-quick-row">{["ഒരു ചെറിയ കഥ പറയൂ","Explain photosynthesis simply","Write a birthday wish"].map(q => <button key={q} className="ai-quick-btn" onClick={() => setText(q)}>{q}</button>)}</div>
          </div>
        )}
        {msgs.map((m) => (
          <div key={m.id} className={`message-row ${m.senderId === user.uid ? "mine" : ""}`}>
            <div className="bubble-wrap">
              {m.senderId === "rock-ai" && <div className="message-meta">ROCK AI</div>}
              <div className="bubble" style={{ whiteSpace: "pre-wrap" }}>{m.text}
                {m.imageUrl && <a href={m.imageUrl} download="rock-ai-image.png" className="ai-download">Download image</a>}{m.imageUrl && <img src={m.imageUrl} alt={m.text} style={{ display: "block", maxWidth: "100%", borderRadius: 12, marginTop: 8 }} />}
              </div>
            </div>
          </div>
        ))}
        {videoUrl && <video src={videoUrl} controls style={{ maxWidth: "100%", borderRadius: 12 }} />}
        {busy && <div role="status" style={{ padding: "8px 16px", color: "var(--muted)" }}>{busy}</div>}
        {error && <div role="alert" style={{ padding: "8px 16px", color: "#ff9a9a", lineHeight: 1.6 }}>{error}</div>}
        <div ref={endRef} />
      </div>
      <div className="composer-wrap">
        <div className="composer">
          <input value={text} maxLength={4000} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") send(); }} placeholder={placeholder} aria-label={placeholder} />
          <button className="send-btn" onClick={send} disabled={!!busy || !text.trim()} aria-label="Send to ROCK AI"><Send size={17} /></button>
        </div>
        <div className="composer-hint"><span>Enter to send</span><span>AI can make mistakes — check important answers</span></div>
      </div>
    </section>
  );
}
