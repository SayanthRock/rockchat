"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, RefreshCw, Send, Square, Video, X, Zap } from "lucide-react";

// Zaps: in-chat camera only (no gallery picker anywhere in this flow).
// Photo, or video up to 12 seconds. The parent uploads through the
// existing free Firestore-chunk upload and sends a message that expires
// after 24 hours; receivers may replay it until that expiry.
//
// Honest limit: a web page cannot truly block screenshots or screen
// recording. We only deter casual saving (no download link, no
// right-click/drag, preview hides when the tab loses focus) and say so
// in the UI. Never claim screenshot-proof here.
export const ZAP_MAX_VIDEO_SECS = 12;

type Preview = { url: string; blob: Blob; kind: "photo" | "video" };

export default function ZapCamera({ open, roomLabel, onClose, onSend }: {
  open: boolean;
  roomLabel: string;
  onClose: () => void;
  onSend: (blob: Blob, kind: "photo" | "video") => Promise<boolean>;
}) {
  const [facing, setFacing] = useState<"user" | "environment">("environment");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [recording, setRecording] = useState(false);
  const [recSecs, setRecSecs] = useState(0);
  const [sending, setSending] = useState(false);
  const [hidden, setHidden] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewRef = useRef<Preview | null>(null);
  previewRef.current = preview;

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    setReady(false);
  }, []);

  const clearPreview = useCallback(() => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current.url);
    setPreview(null);
  }, []);

  const start = useCallback(async (mode: "user" | "environment") => {
    stopStream();
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("ഈ browser-ൽ camera ലഭ്യമല്ല / Camera is not available in this browser.");
      return;
    }
    const video = { facingMode: { ideal: mode }, width: { ideal: 1280 }, height: { ideal: 720 } };
    try {
      // Sound for video Zaps; fall back to camera-only if mic is denied.
      streamRef.current = await navigator.mediaDevices.getUserMedia({ video, audio: true })
        .catch(() => navigator.mediaDevices.getUserMedia({ video }));
    } catch {
      setError("Camera permission കിട്ടിയില്ല — browser settings-ൽ camera allow ചെയ്ത് വീണ്ടും ശ്രമിക്കൂ. / Camera permission was denied — allow the camera in browser settings and try again.");
      return;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
    setReady(true);
  }, [stopStream]);

  useEffect(() => {
    if (!open) return;
    void start(facing);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (stopRef.current) clearTimeout(stopRef.current);
      if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
      stopStream();
      clearPreview();
      setRecording(false);
      setRecSecs(0);
      setSending(false);
    };
    // Restart only when opened or flipped; preview keeps the same stream.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, facing]);

  // Deter casual capture of the preview: hide it when focus is lost.
  // This does NOT block screenshots — the UI says so plainly.
  useEffect(() => {
    if (!open) return;
    const hide = () => setHidden(true);
    const show = () => { if (!document.hidden) setHidden(false); };
    const onVis = () => setHidden(document.hidden);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !recording && !sending) onClose(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", hide);
    window.addEventListener("focus", show);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", hide);
      window.removeEventListener("focus", show);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, recording, sending, onClose]);

  if (!open) return null;

  const takePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) { setError("Camera തയ്യാറായില്ല — ഒരു നിമിഷം കാത്തിരിക്കൂ / Camera is not ready yet."); return; }
    const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) { setError("Photo എടുക്കാൻ പറ്റിയില്ല / Could not take the photo."); return; }
    if (facing === "user") { ctx.translate(canvas.width, 0); ctx.scale(-1, 1); }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(blob => {
      if (!blob) { setError("Photo എടുക്കാൻ പറ്റിയില്ല / Could not take the photo."); return; }
      clearPreview();
      setPreview({ url: URL.createObjectURL(blob), blob, kind: "photo" });
    }, "image/jpeg", 0.86);
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
  };

  const startRecording = () => {
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === "undefined") {
      setError("ഈ browser-ൽ video record ചെയ്യാൻ പറ്റില്ല — photo അയയ്ക്കാം. / Video recording is not available in this browser — you can still send a photo.");
      return;
    }
    const mime = ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
      .find(m => typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(m)) || "";
    let rec: MediaRecorder;
    try {
      // Bitrate caps keep 12s well inside the free 5 MB upload limit.
      rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 900000, audioBitsPerSecond: 64000 });
    } catch {
      setError("Video record തുടങ്ങാൻ പറ്റിയില്ല / Could not start video recording.");
      return;
    }
    chunksRef.current = [];
    rec.ondataavailable = e => { if (e.data && e.data.size > 0) chunksRef.current.push(e.data); };
    rec.onstop = () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (stopRef.current) clearTimeout(stopRef.current);
      setRecording(false);
      setRecSecs(0);
      const type = (rec.mimeType || mime || "video/webm").split(";")[0];
      const blob = new Blob(chunksRef.current, { type });
      if (blob.size < 1000) { setError("Video വളരെ ചെറുതാണ് — വീണ്ടും record ചെയ്യൂ / Video too short — record again."); return; }
      clearPreview();
      setPreview({ url: URL.createObjectURL(blob), blob, kind: "video" });
    };
    recorderRef.current = rec;
    rec.start(250);
    setRecording(true);
    setRecSecs(0);
    timerRef.current = setInterval(() => setRecSecs(n => Math.min(ZAP_MAX_VIDEO_SECS, n + 1)), 1000);
    stopRef.current = setTimeout(stopRecording, ZAP_MAX_VIDEO_SECS * 1000);
  };

  const send = async () => {
    if (!preview || sending) return;
    setSending(true);
    try {
      const ok = await onSend(preview.blob, preview.kind);
      if (ok) onClose();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Zap camera" onContextMenu={e => e.preventDefault()}>
      <div className="modal-card" style={{ maxWidth: 520, width: "100%" }}>
        <h2><Zap size={19} aria-hidden="true" /> Zap — {roomLabel}</h2>
        <p>Camera-യിൽ നിന്ന് മാത്രം · Gallery ഇല്ല. Photo അല്ലെങ്കിൽ {ZAP_MAX_VIDEO_SECS} sec വരെ video. 24 മണിക്കൂറിൽ മറയും, അതുവരെ വീണ്ടും കാണാം. / Camera only, no gallery. Photo or up to {ZAP_MAX_VIDEO_SECS}s video, gone in 24 hours, replayable until then.</p>
        <div style={{ position: "relative", borderRadius: 18, overflow: "hidden", background: "#000", aspectRatio: "4 / 3", userSelect: "none", WebkitUserSelect: "none" }}>
          <video ref={videoRef} autoPlay muted playsInline aria-label="Camera preview"
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", transform: facing === "user" ? "scaleX(-1)" : undefined }} />
          {preview && (preview.kind === "photo"
            ? <img src={preview.url} alt="Zap photo preview" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
            : <video src={preview.url} autoPlay muted loop controls playsInline controlsList="nodownload" disablePictureInPicture aria-label="Zap video preview" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />)}
          {hidden && <div style={{ position: "absolute", inset: 0, background: "#000", color: "#fff", display: "grid", placeItems: "center", padding: 16, textAlign: "center" }}>മറച്ചിരിക്കുന്നു · Hidden while the app is not in focus</div>}
          {recording && <div role="status" style={{ position: "absolute", top: 10, left: 10, background: "rgba(0,0,0,.65)", color: "#fff", borderRadius: 999, padding: "4px 10px", fontWeight: 800, display: "flex", gap: 6, alignItems: "center" }}><span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: "50%", background: "#ff4d6d" }} /> {recSecs}s / {ZAP_MAX_VIDEO_SECS}s</div>}
          {!ready && !error && !preview && <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#fff" }}>Camera തുറക്കുന്നു… / Opening camera…</div>}
        </div>
        {error && <p role="alert" style={{ color: "#e11d48" }}>{error}</p>}
        <p style={{ fontSize: 12 }}>Screenshot web-ൽ പൂർണ്ണമായി തടയാൻ പറ്റില്ല — download link ഇല്ല, focus പോയാൽ preview മറയും, അത്രമാത്രം. / Screenshots cannot be fully blocked on the web; there is no download link and the preview hides when focus is lost.</p>
        {preview ? (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="profile-btn inline-icon" style={{ flex: 1, minHeight: 48 }} disabled={sending} onClick={clearPreview}><RefreshCw size={16} aria-hidden="true" /> വീണ്ടും എടുക്കൂ · Retake</button>
            <button type="button" className="profile-btn profile-btn-primary inline-icon" style={{ flex: 1, minHeight: 48 }} disabled={sending} onClick={() => void send()}><Send size={16} aria-hidden="true" /> {sending ? "അയയ്ക്കുന്നു… / Sending…" : "Zap അയയ്ക്കൂ · Send Zap"}</button>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="profile-btn inline-icon" style={{ minHeight: 48 }} disabled={!ready || recording} onClick={() => setFacing(f => f === "user" ? "environment" : "user")} aria-label="Flip camera / ക്യാമറ മാറ്റൂ"><RefreshCw size={16} aria-hidden="true" /> Flip</button>
            <button type="button" className="profile-btn profile-btn-primary inline-icon" style={{ flex: 1, minHeight: 48 }} disabled={!ready || recording} onClick={takePhoto}><Camera size={17} aria-hidden="true" /> Photo</button>
            {recording
              ? <button type="button" className="profile-btn inline-icon" style={{ flex: 1, minHeight: 48, background: "#e11d48", color: "#fff" }} onClick={stopRecording}><Square size={16} aria-hidden="true" /> നിർത്തൂ · Stop ({recSecs}s)</button>
              : <button type="button" className="profile-btn inline-icon" style={{ flex: 1, minHeight: 48 }} disabled={!ready} onClick={startRecording}><Video size={17} aria-hidden="true" /> Video ({ZAP_MAX_VIDEO_SECS}s)</button>}
          </div>
        )}
        <button type="button" className="profile-btn inline-icon" style={{ minHeight: 44 }} disabled={recording || sending} onClick={onClose}><X size={16} aria-hidden="true" /> അടയ്ക്കൂ · Close</button>
      </div>
    </div>
  );
}
