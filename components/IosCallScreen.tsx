"use client";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  ChevronDown,
  Headphones,
  Maximize,
  Mic,
  MicOff,
  MonitorUp,
  MoreHorizontal,
  Phone,
  PhoneOff,
  PictureInPicture2,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
  X,
} from "lucide-react";
import { enterSmallestPip } from "../lib/pip";

type PipCorner = "top-right" | "top-left" | "bottom-right" | "bottom-left";

type CallLabels = {
  mute: string;
  unmute: string;
  cameraOn: string;
  cameraOff: string;
  flipCamera: string;
  shareScreen: string;
  speaker: string;
  earpiece: string;
  fullScreen: string;
  accept: string;
  reject: string;
  endCall: string;
};

export interface IosCallScreenProps {
  peerName: string;
  video: boolean;
  status: string;
  incoming?: boolean;
  callSecs: number;
  muted: boolean;
  camOff: boolean;
  speaker: boolean;
  callVol: number;
  callSwap: boolean;
  facing: "user" | "environment";
  labels: CallLabels;
  remoteVideoRef: RefObject<HTMLVideoElement | null>;
  localVideoRef: RefObject<HTMLVideoElement | null>;
  onMinimize: () => void;
  onSwap: () => void;
  onToggleMute: () => void;
  onToggleCam: () => void;
  onFlipCamera: () => void;
  onShareScreen: () => void;
  onToggleSpeaker: () => void;
  onChangeVol: (val: number) => void;
  onFullScreen: () => void;
  onAccept: () => void;
  onEnd: (reject: boolean) => void;
}

export default function IosCallScreen({
  peerName,
  video,
  status,
  incoming,
  callSecs,
  muted,
  camOff,
  speaker,
  callVol,
  callSwap,
  facing,
  labels,
  remoteVideoRef,
  localVideoRef,
  onMinimize,
  onSwap,
  onToggleMute,
  onToggleCam,
  onFlipCamera,
  onShareScreen,
  onToggleSpeaker,
  onChangeVol,
  onFullScreen,
  onAccept,
  onEnd,
}: IosCallScreenProps) {
  const [controlsHidden, setControlsHidden] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [pipCorner, setPipCorner] = useState<PipCorner>("top-right");
  const [pipDrag, setPipDrag] = useState<{ x: number; y: number } | null>(null);
  const dragSuppressClickRef = useRef(0);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isConnected = status === "Connected";
  const isReconnecting = /reconnecting/i.test(status);
  const isFailed = /failed/i.test(status);
  const showAmbient = !video || (!isConnected && !isReconnecting && !isFailed);
  const canAutoHide = video && isConnected && !incoming && !moreOpen;

  const timer = `${String(Math.floor(callSecs / 60)).padStart(2, "0")}:${String(
    callSecs % 60
  ).padStart(2, "0")}`;
  const initial = (peerName || "R").trim().slice(0, 1).toUpperCase();

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(() => {
    clearHideTimer();
    if (!canAutoHide) return;
    hideTimerRef.current = setTimeout(() => {
      setControlsHidden(true);
    }, 5500);
  }, [canAutoHide, clearHideTimer]);

  // Keep controls visible whenever we leave connected video state or open More.
  useEffect(() => {
    if (!canAutoHide) {
      clearHideTimer();
      setControlsHidden(false);
      return;
    }
    scheduleHide();
    return clearHideTimer;
  }, [canAutoHide, scheduleHide, clearHideTimer]);

  useEffect(() => {
    if (!video || !isConnected || incoming) return;
    const onVis = () => { if (document.visibilityState === "hidden") void enterSmallestPip(remoteVideoRef.current); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [video, isConnected, incoming, remoteVideoRef]);

  // Escape closes the More sheet first, or reveals hidden controls.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (moreOpen) {
        e.stopPropagation();
        setMoreOpen(false);
      } else if (controlsHidden) {
        setControlsHidden(false);
        scheduleHide();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moreOpen, controlsHidden, scheduleHide]);

  const handleStageClick = () => {
    if (moreOpen) {
      setMoreOpen(false);
      return;
    }
    if (!canAutoHide) return;
    setControlsHidden((hidden) => {
      const next = !hidden;
      if (!next) scheduleHide();
      else clearHideTimer();
      return next;
    });
  };

  const bumpControls = () => {
    if (controlsHidden) setControlsHidden(false);
    scheduleHide();
  };

  const handlePipPointerDown = (e: React.PointerEvent<HTMLVideoElement>) => {
    e.stopPropagation();
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const offsetX = startX - rect.left;
    const offsetY = startY - rect.top;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 8) return;
      moved = true;
      const x = Math.min(Math.max(12, ev.clientX - offsetX), window.innerWidth - rect.width - 12);
      const y = Math.min(Math.max(12, ev.clientY - offsetY), window.innerHeight - rect.height - 12);
      setPipDrag({ x, y });
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (moved) {
        dragSuppressClickRef.current = Date.now();
        const isRight = ev.clientX >= window.innerWidth / 2;
        const isBottom = ev.clientY >= window.innerHeight / 2;
        setPipCorner(
          isBottom
            ? isRight
              ? "bottom-right"
              : "bottom-left"
            : isRight
              ? "top-right"
              : "top-left"
        );
        setPipDrag(null);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handlePipClick = (e: React.MouseEvent<HTMLVideoElement>) => {
    e.stopPropagation();
    if (Date.now() - dragSuppressClickRef.current < 320) return;
    onSwap();
    bumpControls();
  };

  const remoteIsPip = video && callSwap;
  const localIsPip = video && !callSwap;
  const pipStyle = pipDrag
    ? { left: pipDrag.x, top: pipDrag.y, right: "auto", bottom: "auto", transition: "none" }
    : undefined;

  const statusText = incoming
    ? video
      ? "Incoming video call"
      : "Incoming voice call"
    : isConnected
      ? timer
      : status || (video ? "Video calling…" : "Calling…");

  const volPct = Math.round(Math.max(0, Math.min(1, callVol)) * 100);

  return (
    <div
      role="dialog"
      aria-label={incoming ? `Incoming call from ${peerName}` : `Call with ${peerName}`}
      className={`call-screen ios-call-screen${controlsHidden ? " ios-chrome-hidden" : ""}${
        video ? " ios-is-video" : " ios-is-voice"
      }${incoming ? " ios-is-incoming" : ""}`}
      data-pip-corner={pipCorner}
    >
      {/* Video layer: both <video> elements stay mounted so WebRTC srcObject never drops */}
      <div className="ios-call-stage" onClick={handleStageClick}>
        {video ? (
          <>
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              tabIndex={remoteIsPip ? 0 : undefined}
              role={remoteIsPip ? "button" : undefined}
              onPointerDown={remoteIsPip ? handlePipPointerDown : undefined}
              onClick={remoteIsPip ? handlePipClick : undefined}
              onKeyDown={
                remoteIsPip
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSwap();
                        bumpControls();
                      }
                    }
                  : undefined
              }
              className={remoteIsPip ? "ios-video-pip" : "ios-video-main"}
              style={remoteIsPip ? pipStyle : undefined}
              aria-label={remoteIsPip ? "Caller video, tap to switch or drag to move" : "Caller video"}
            />
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              tabIndex={localIsPip ? 0 : undefined}
              role={localIsPip ? "button" : undefined}
              onPointerDown={localIsPip ? handlePipPointerDown : undefined}
              onClick={localIsPip ? handlePipClick : undefined}
              onKeyDown={
                localIsPip
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSwap();
                        bumpControls();
                      }
                    }
                  : undefined
              }
              className={localIsPip ? "ios-video-pip" : "ios-video-main"}
              style={{
                ...(localIsPip ? pipStyle : undefined),
                transform: facing === "user" ? "scaleX(-1)" : "none",
                opacity: camOff ? 0 : 1,
              }}
              aria-label={localIsPip ? "Your video, tap to switch or drag to move" : "Your video"}
            />
          </>
        ) : (
          <>
            <video ref={remoteVideoRef} autoPlay playsInline className="ios-hidden-media" />
            <video ref={localVideoRef} autoPlay playsInline muted className="ios-hidden-media" />
          </>
        )}

        {/* Friendly camera-off indicator inside the self PiP corner (never obscures video element) */}
        {video && localIsPip && camOff && (
          <div className="ios-pip-cam-off" style={pipStyle} aria-hidden="true">
            <VideoOff size={22} />
            <span>Cam off</span>
          </div>
        )}

        {/* Ambient backdrop + large avatar for voice calls, incoming, or pre-connect video */}
        {showAmbient && (
          <div className={`ios-call-ambient${incoming || !isConnected ? " is-ringing" : ""}`}>
            <div className="ios-call-avatar-wrap" aria-hidden="true">
              <span className="ios-pulse-ring" />
              <span className="ios-pulse-ring ios-pulse-ring-2" />
              <div className="ios-call-avatar">{initial}</div>
            </div>
            {!video && <span className="ios-ambient-kind">Voice call</span>}
            {video && !isConnected && (
              <span className="ios-ambient-kind">
                {incoming ? "Video call" : "Starting video…"}
              </span>
            )}
          </div>
        )}

        {/* Full-screen self-camera-off message when user swapped self to main */}
        {video && isConnected && !localIsPip && camOff && (
          <div className="ios-main-cam-off" aria-hidden="true">
            <VideoOff size={34} />
            <span>Camera is off</span>
          </div>
        )}

        {/* Soft edge vignettes for crisp readability over bright video */}
        <div className="ios-call-scrim-top" aria-hidden="true" />
        <div className="ios-call-scrim-bottom" aria-hidden="true" />
      </div>

      {/* Top Floating Bar */}
      <header className="ios-call-top" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="ios-top-btn"
          onClick={onMinimize}
          aria-label="Minimize call to chat"
          title="Minimize · ചെറുതാക്കൂ"
        >
          <ChevronDown size={24} aria-hidden="true" />
        </button>

        <div className="ios-call-identity">
          <strong className="ios-call-name">{peerName}</strong>
          <span className="ios-call-status" role="status" aria-live="polite">
            {(isConnected || isReconnecting || isFailed) && (
              <i
                className={`ios-live-dot${isReconnecting ? " is-warn" : isFailed ? " is-fail" : ""}`}
                aria-hidden="true"
              />
            )}
            {statusText}
            {video && isConnected ? " · Video" : ""}
          </span>
        </div>

        {video && !incoming ? (
          <button
            type="button"
            className="ios-top-btn"
            onClick={() => {
              onFlipCamera();
              bumpControls();
            }}
            aria-label={labels.flipCamera}
            title={labels.flipCamera}
          >
            <SwitchCamera size={20} aria-hidden="true" />
          </button>
        ) : (
          <span className="ios-top-spacer" aria-hidden="true" />
        )}
      </header>

      {/* Hint pill when connected video call starts */}
      {video && isConnected && !incoming && !controlsHidden && !moreOpen && (
        <div className="ios-call-tip" aria-hidden="true">
          Tap video to hide controls · Drag preview to move
        </div>
      )}

      {/* Expandable "More" frosted sheet */}
      {moreOpen && !incoming && (
        <div
          className="ios-more-sheet"
          role="dialog"
          aria-label="More call controls"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="ios-more-head">
            <span>Call controls</span>
            <button
              type="button"
              className="ios-more-close"
              onClick={() => setMoreOpen(false)}
              aria-label="Close call controls"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <div className="ios-more-grid">
            {video && (
              <>
                <button
                  type="button"
                  className="ios-more-tile"
                  onClick={() => {
                    onFlipCamera();
                    setMoreOpen(false);
                  }}
                >
                  <SwitchCamera size={22} aria-hidden="true" />
                  <span>{labels.flipCamera}</span>
                </button>
                <button
                  type="button"
                  className="ios-more-tile"
                  onClick={() => {
                    onShareScreen();
                    setMoreOpen(false);
                  }}
                >
                  <MonitorUp size={22} aria-hidden="true" />
                  <span>{labels.shareScreen}</span>
                </button>
              </>
            )}
            {video && (
              <button
                type="button"
                className="ios-more-tile"
                onClick={async () => {
                  const ok = await enterSmallestPip(remoteVideoRef.current);
                  setMoreOpen(false);
                  if (!ok) onMinimize();
                }}
              >
                <PictureInPicture2 size={22} aria-hidden="true" />
                <span>PiP · ചെറുത്</span>
              </button>
            )}
            <button
              type="button"
              className="ios-more-tile"
              onClick={() => {
                onFullScreen();
                setMoreOpen(false);
              }}
            >
              <Maximize size={22} aria-hidden="true" />
              <span>{labels.fullScreen}</span>
            </button>
          </div>

          <label className="ios-volume-row">
            <Volume2 size={18} aria-hidden="true" />
            <input
              aria-label="Call volume"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={callVol}
              onChange={(e) => onChangeVol(Number(e.target.value))}
            />
            <span>{volPct}%</span>
          </label>

          <p className="ios-more-note">
            Chat works on any network. Calls use WebRTC; some strict VPN/NAT networks may need TURN relay.
          </p>
        </div>
      )}

      {/* Bottom Floating Glass Dock */}
      <footer className="ios-call-bottom" onClick={(e) => e.stopPropagation()}>
        {incoming ? (
          <div className="ios-incoming-actions">
            <div className="ios-action-item">
              <button
                type="button"
                className="ios-ring-btn ios-btn-end"
                onClick={() => onEnd(true)}
                aria-label={labels.reject}
              >
                <PhoneOff size={28} aria-hidden="true" />
              </button>
              <span>{labels.reject}</span>
            </div>
            <div className="ios-action-item">
              <button
                type="button"
                className="ios-ring-btn ios-btn-accept"
                onClick={onAccept}
                aria-label={labels.accept}
              >
                {video ? (
                  <Video size={28} aria-hidden="true" />
                ) : (
                  <Phone size={28} aria-hidden="true" />
                )}
              </button>
              <span>{labels.accept}</span>
            </div>
          </div>
        ) : (
          <div className="ios-call-dock" role="toolbar" aria-label="Call actions">
            <button
              type="button"
              className={`ios-dock-btn${!speaker ? " is-active" : ""}`}
              aria-pressed={speaker}
              aria-label={speaker ? labels.speaker : labels.earpiece}
              title={speaker ? labels.speaker : labels.earpiece}
              onClick={() => {
                onToggleSpeaker();
                bumpControls();
              }}
            >
              <span className="ios-dock-circle">
                {speaker ? (
                  <Volume2 size={22} aria-hidden="true" />
                ) : (
                  <Headphones size={22} aria-hidden="true" />
                )}
              </span>
              <span className="ios-dock-label">{speaker ? "Audio" : "Quiet"}</span>
            </button>

            {(
              <button
                type="button"
                className={`ios-dock-btn${camOff ? " is-active" : ""}`}
                aria-pressed={camOff}
                aria-label={camOff ? "Video on — switch to video call / Video ON ചെയ്യൂ" : labels.cameraOff}
                title={camOff ? "📹 Video ON ചെയ്യൂ" : "📞 Voice ആക്കൂ"}
                onClick={() => {
                  onToggleCam();
                  bumpControls();
                }}
              >
                <span className="ios-dock-circle">
                  {camOff ? (
                    <VideoOff size={22} aria-hidden="true" />
                  ) : (
                    <Video size={22} aria-hidden="true" />
                  )}
                </span>
                <span className="ios-dock-label">{camOff ? "Video" : "Cam"}</span>
              </button>
            )}

            <button
              type="button"
              className={`ios-dock-btn${muted ? " is-active" : ""}`}
              aria-pressed={muted}
              aria-label={muted ? labels.unmute : labels.mute}
              title={muted ? labels.unmute : labels.mute}
              onClick={() => {
                onToggleMute();
                bumpControls();
              }}
            >
              <span className="ios-dock-circle">
                {muted ? (
                  <MicOff size={22} aria-hidden="true" />
                ) : (
                  <Mic size={22} aria-hidden="true" />
                )}
              </span>
              <span className="ios-dock-label">{muted ? "Muted" : "Mute"}</span>
            </button>

            <button
              type="button"
              className={`ios-dock-btn${moreOpen ? " is-active" : ""}`}
              aria-expanded={moreOpen}
              aria-label="More call controls"
              title="More"
              onClick={() => setMoreOpen((open) => !open)}
            >
              <span className="ios-dock-circle">
                <MoreHorizontal size={22} aria-hidden="true" />
              </span>
              <span className="ios-dock-label">More</span>
            </button>

            <button
              type="button"
              className="ios-dock-btn ios-dock-end"
              aria-label={labels.endCall}
              title={labels.endCall}
              onClick={() => onEnd(false)}
            >
              <span className="ios-dock-circle">
                <PhoneOff size={23} aria-hidden="true" />
              </span>
              <span className="ios-dock-label">End</span>
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}
