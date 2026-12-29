"use client";
// ROCK CHAT in-app dialogs (v2.9.75): replaces the browser's native
// confirm/alert/prompt, whose title shows the site domain
// ("rockchat-sigma.vercel.app says"). These dialogs show only
// "ROCK CHAT", match the app theme (dark/light/custom), and keep the
// exact same behaviour: Cancel / Escape / backdrop tap does nothing,
// OK runs the action, prompts return the typed text or null on cancel.
import { useEffect, useRef, useState } from "react";

type DialogKind = "confirm" | "prompt" | "alert";
type DialogOptions = {
  danger?: boolean;
  okLabel?: string;
  cancelLabel?: string;
  inputType?: "text" | "password" | "tel";
  inputMode?: "text" | "numeric" | "tel";
  maxLength?: number;
  placeholder?: string;
};
type DialogRequest = {
  id: number;
  kind: DialogKind;
  message: string;
  defaultValue: string;
  options: DialogOptions;
  resolve: (value: boolean | string | null) => void;
};

let nextId = 1;
const queue: DialogRequest[] = [];
const listeners = new Set<() => void>();
function notify() { listeners.forEach((fn) => fn()); }

function enqueue(kind: DialogKind, message: string, defaultValue: string, options: DialogOptions) {
  return new Promise<boolean | string | null>((resolve) => {
    queue.push({ id: nextId++, kind, message, defaultValue, options, resolve });
    notify();
  });
}

/** Ask the user to confirm. Resolves true only when OK is tapped. */
export function rockConfirm(message: string, options: DialogOptions = {}): Promise<boolean> {
  return enqueue("confirm", message, "", options).then((v) => v === true);
}

/** Ask the user to type something. Resolves the text, or null on cancel. */
export function rockPrompt(message: string, defaultValue = "", options: DialogOptions = {}): Promise<string | null> {
  return enqueue("prompt", message, defaultValue, options).then((v) => (typeof v === "string" ? v : null));
}

/** Show a message with a single OK button. */
export function rockAlert(message: string, options: DialogOptions = {}): Promise<void> {
  return enqueue("alert", message, "", options).then(() => undefined);
}

export default function RockDialogHost() {
  const [, setTick] = useState(0);
  const [value, setValue] = useState("");
  const cardRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const current = queue[0] as DialogRequest | undefined;
  const currentId = current?.id;

  useEffect(() => {
    const fn = () => setTick((t) => t + 1);
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }, []);

  useEffect(() => {
    if (!current) return;
    setValue(current.defaultValue);
    restoreFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => {
      if (current.kind === "prompt") { inputRef.current?.focus(); inputRef.current?.select(); }
      else if (current.kind === "confirm" && current.options.danger) cancelRef.current?.focus();
      else okRef.current?.focus();
    }, 30);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = prevOverflow;
      restoreFocusRef.current?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId]);

  if (!current) return null;

  const finish = (result: boolean | string | null) => {
    queue.shift();
    current.resolve(result);
    notify();
  };
  const cancel = () => finish(current.kind === "prompt" ? null : false);
  const ok = () => finish(current.kind === "prompt" ? value : true);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); cancel(); return; }
    if (e.key !== "Tab") return;
    const focusables = cardRef.current?.querySelectorAll<HTMLElement>("button, input");
    if (!focusables || focusables.length === 0) return;
    const list = Array.from(focusables);
    const first = list[0];
    const last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  return (
    <div className="rock-dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) cancel(); }}>
      <div
        ref={cardRef}
        className="rock-dialog-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="rock-dialog-title"
        aria-describedby="rock-dialog-message"
        onKeyDown={onKeyDown}
      >
        <div className="rock-dialog-head">
          <span className="rock-dialog-mark" aria-hidden="true">R</span>
          <strong id="rock-dialog-title" className="rock-dialog-title">ROCK CHAT</strong>
        </div>
        <p id="rock-dialog-message" className="rock-dialog-message">{current.message}</p>
        {current.kind === "prompt" && (
          <form onSubmit={(e) => { e.preventDefault(); ok(); }}>
            <input
              ref={inputRef}
              className="rock-dialog-input"
              type={current.options.inputType || "text"}
              inputMode={current.options.inputMode}
              maxLength={current.options.maxLength}
              placeholder={current.options.placeholder}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              aria-label="ROCK CHAT"
              autoComplete="off"
            />
          </form>
        )}
        <div className="rock-dialog-actions">
          {current.kind !== "alert" && (
            <button ref={cancelRef} type="button" className="rock-dialog-btn rock-dialog-btn-cancel" onClick={cancel}>
              {current.options.cancelLabel || "Cancel"}
            </button>
          )}
          <button
            ref={okRef}
            type="button"
            className={`rock-dialog-btn rock-dialog-btn-ok${current.options.danger ? " rock-dialog-btn-danger" : ""}`}
            onClick={ok}
          >
            {current.options.okLabel || "OK"}
          </button>
        </div>
      </div>
    </div>
  );
}
