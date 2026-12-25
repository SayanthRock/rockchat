"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

// Instagram-style story zoom: pinch to zoom, double-tap to zoom in/out,
// drag to pan while zoomed. Reports zoomed state so the viewer can pause
// auto-advance and ignore navigation gestures while zoomed.
export default function StoryZoom({ resetKey, onZoomChange, children }: {
  resetKey: string;
  onZoomChange?: (zoomed: boolean) => void;
  children: ReactNode;
}) {
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ dist: number; scale: number; x: number; y: number; cx: number; cy: number } | null>(null);
  const lastTap = useRef(0);
  const moved = useRef(false);
  const zoomed = view.scale > 1.01;

  useEffect(() => { setView({ scale: 1, x: 0, y: 0 }); pointers.current.clear(); gesture.current = null; }, [resetKey]);
  useEffect(() => { onZoomChange?.(zoomed); }, [zoomed, onZoomChange]);

  const clamp = (scale: number, x: number, y: number, el: HTMLElement) => {
    const s = Math.min(4, Math.max(1, scale));
    const maxX = (el.clientWidth * (s - 1)) / 2;
    const maxY = (el.clientHeight * (s - 1)) / 2;
    return { scale: s, x: Math.min(maxX, Math.max(-maxX, x)), y: Math.min(maxY, Math.max(-maxY, y)) };
  };

  return (
    <div
      className="story-zoom"
      style={{ touchAction: "none", overflow: "hidden", position: "absolute", inset: 0, display: "grid", placeItems: "center", cursor: zoomed ? "grab" : "zoom-in", WebkitUserSelect: "none", userSelect: "none" }}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        moved.current = false;
        if (pointers.current.size === 2) {
          const [a, b] = [...pointers.current.values()];
          gesture.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, scale: view.scale, x: view.x, y: view.y, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
        } else {
          gesture.current = { dist: 0, scale: view.scale, x: view.x, y: view.y, cx: e.clientX, cy: e.clientY };
        }
      }}
      onPointerMove={(e) => {
        if (!pointers.current.has(e.pointerId) || !gesture.current) return;
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const g = gesture.current;
        if (pointers.current.size === 2) {
          const [a, b] = [...pointers.current.values()];
          const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
          moved.current = true;
          setView(clamp(g.scale * (dist / g.dist), g.x + ((a.x + b.x) / 2 - g.cx), g.y + ((a.y + b.y) / 2 - g.cy), e.currentTarget as HTMLElement));
        } else if (view.scale > 1.01) {
          const dx = e.clientX - g.cx, dy = e.clientY - g.cy;
          if (Math.abs(dx) + Math.abs(dy) > 6) moved.current = true;
          setView(clamp(view.scale, g.x + dx, g.y + dy, e.currentTarget as HTMLElement));
        }
      }}
      onPointerUp={(e) => {
        const wasPinch = pointers.current.size >= 2;
        pointers.current.delete(e.pointerId);
        if (pointers.current.size === 0) gesture.current = null;
        if (wasPinch || moved.current) return;
        const now = Date.now();
        if (now - lastTap.current < 450) {
          lastTap.current = 0;
          setView((v) => (v.scale > 1.01 ? { scale: 1, x: 0, y: 0 } : clamp(2.5, 0, 0, e.currentTarget as HTMLElement)));
        } else {
          lastTap.current = now;
        }
      }}
      onPointerCancel={(e) => { pointers.current.delete(e.pointerId); if (!pointers.current.size) gesture.current = null; }}
      onDoubleClick={(e) => { e.preventDefault(); setView((v) => (v.scale > 1.01 ? { scale: 1, x: 0, y: 0 } : clamp(2.5, 0, 0, e.currentTarget as HTMLElement))); }}
    >
      <div style={{
        transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
        transition: pointers.current.size ? "none" : "transform .22s ease",
        willChange: "transform", width: "100%", height: "100%", display: "grid", placeItems: "center",
      }}>
        {children}
      </div>
    </div>
  );
}
