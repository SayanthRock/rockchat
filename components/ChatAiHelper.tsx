"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Copy, FileText, MessageSquare, Pencil, Send, Sparkles, X } from "lucide-react";
import type { User } from "firebase/auth";

type Action = "replies" | "rewrite" | "summarize";
type ChatMessage = { author: string; text: string };
type Result = { action: Action; items: string[] };

export default function ChatAiHelper({
  user, roomId, roomName, messages, draft, uiLang, onUseText,
}: {
  user: User;
  roomId: string;
  roomName: string;
  messages: ChatMessage[];
  draft: string;
  uiLang: string;
  onUseText: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<Action | "">("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [copied, setCopied] = useState("");
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ml = uiLang.toLowerCase().startsWith("ml");

  useEffect(() => {
    setOpen(false); setResult(null); setError(""); setBusy(""); setCopied("");
  }, [roomId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);

  function applyText(value: string) {
    onUseText(value);
    setOpen(false);
    setResult(null);
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(""), 1800);
    } catch {
      setError(ml ? "Copy ചെയ്യാൻ പറ്റിയില്ല." : "Could not copy.");
    }
  }

  async function run(action: Action) {
    if (busy) return;
    setError("");
    if (action === "rewrite" && !draft.trim()) {
      setError(ml ? "ആദ്യം ഒരു സന്ദേശം എഴുതൂ, ശേഷം Rewrite തൊടൂ." : "Type a draft message first, then tap Rewrite.");
      return;
    }
    if (action !== "rewrite" && !messages.length) {
      setError(ml ? "ഈ chat-ൽ ഇപ്പോൾ സന്ദേശങ്ങൾ ഇല്ല." : "No messages in this chat yet.");
      return;
    }
    setBusy(action);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/ai/compose", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({
          action,
          draft: draft.slice(0, 2000),
          chatTitle: roomName.slice(0, 80),
          messages: action === "rewrite" ? [] : messages.slice(-12),
        }),
        signal: AbortSignal.timeout(35_000),
      });
      const data = (await res.json().catch(() => ({}))) as { items?: unknown; error?: unknown };
      if (!res.ok) throw new Error(typeof data.error === "string" && data.error ? data.error : (ml ? "AI ഇപ്പോൾ പ്രവർത്തിക്കുന്നില്ല." : "AI is not available right now."));
      const items = Array.isArray(data.items)
        ? data.items.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, 3)
        : [];
      if (!items.length) throw new Error(ml ? "AI മറുപടി തന്നില്ല — വീണ്ടും try ചെയ്യൂ." : "AI returned no suggestion — please try again.");
      setResult({ action, items });
    } catch (e) {
      const raw = e instanceof Error ? e.message : "";
      const friendly = /failed to fetch|network|timeout|abort/i.test(raw)
        ? (ml ? "AI ഇപ്പോൾ പ്രവർത്തിക്കുന്നില്ല — വീണ്ടും try ചെയ്യൂ." : "AI is not available right now — please try again.")
        : raw || (ml ? "AI ഇപ്പോൾ പ്രവർത്തിക്കുന്നില്ല." : "AI is not available right now.");
      setError(friendly);
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="chat-ai-helper">
      <button
        type="button"
        className={`chat-ai-trigger${open ? " is-open" : ""}`}
        aria-label={ml ? "AI സഹായം — smart replies, rewrite, summarize" : "AI help — smart replies, rewrite, summarize"}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="AI Compose — free"
        onClick={() => { setOpen((v) => !v); setError(""); }}
      >
        <Sparkles size={18} aria-hidden="true" />
      </button>
      {open && (
        <div className="chat-ai-panel" role="dialog" aria-label="AI Compose">
          <div className="chat-ai-panel-head">
            <strong className="inline-icon"><Sparkles size={15} aria-hidden="true" /> AI Compose</strong>
            <button type="button" className="chat-ai-close" aria-label="Close AI Compose" onClick={() => setOpen(false)}>
              <X size={15} aria-hidden="true" />
            </button>
          </div>
          <p className="chat-ai-sub">
            {ml ? "മറുപടി നിർദ്ദേശം, നിങ്ങളുടെ ഡ്രാഫ്റ്റ് മെച്ചപ്പെടുത്തൽ, chat summary — സൗജന്യം." : "Smart replies, rewrite your draft, or summarize this chat — free."}
          </p>
          <div className="chat-ai-actions" role="group" aria-label="AI Compose actions">
            <button type="button" onClick={() => run("replies")} disabled={!!busy} aria-busy={busy === "replies"}>
              <MessageSquare size={15} aria-hidden="true" /> {busy === "replies" ? "…" : "Smart replies"}
            </button>
            <button type="button" onClick={() => run("rewrite")} disabled={!!busy} aria-busy={busy === "rewrite"}>
              <Pencil size={15} aria-hidden="true" /> {busy === "rewrite" ? "…" : "Rewrite"}
            </button>
            <button type="button" onClick={() => run("summarize")} disabled={!!busy} aria-busy={busy === "summarize"}>
              <FileText size={15} aria-hidden="true" /> {busy === "summarize" ? "…" : "Summarize"}
            </button>
          </div>
          {error && <p role="alert" className="chat-ai-error">{error}</p>}
          {result?.action === "replies" && (
            <div className="chat-ai-suggestions" role="group" aria-label="Suggested replies">
              {result.items.map((item, i) => (
                <button key={i} type="button" className="chat-ai-suggestion" onClick={() => applyText(item)} aria-label={`Use reply: ${item}`}>
                  <Send size={14} aria-hidden="true" /> <span>{item}</span>
                </button>
              ))}
            </div>
          )}
          {(result?.action === "rewrite" || result?.action === "summarize") && result.items[0] && (
            <div className="chat-ai-result">
              <p className="chat-ai-result-text">{result.items[0]}</p>
              <div className="chat-ai-result-actions">
                {result.action === "rewrite" && (
                  <button type="button" className="chat-ai-use" onClick={() => applyText(result.items[0])}>
                    <Check size={14} aria-hidden="true" /> {ml ? "ഇത് ഉപയോഗിക്കൂ · Use this" : "Use this"}
                  </button>
                )}
                <button type="button" onClick={() => copy(result.items[0])}>
                  {copied === result.items[0] ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {copied === result.items[0] ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
