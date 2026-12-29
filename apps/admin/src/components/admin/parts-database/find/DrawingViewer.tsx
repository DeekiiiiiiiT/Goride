// Stitch "Drawing full screen" (web + phone, 29 Dec): the drawing on white paper with zoom, drag and pinch.
import { useCallback, useEffect, useRef, useState } from "react";
import { PIcon, useEsc } from "../kit/pdbKit";
import type { Drawing } from "./catalogueApi";

const MAX = 6;
const clamp = (n: number) => Math.min(MAX, Math.max(1, n));

export function DrawingViewer({ drawings, index, title, number, onIndex, onClose }: {
  drawings: Drawing[];
  index: number;
  title: string;
  number: string | null;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  useEsc(onClose);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const [failed, setFailed] = useState(false);
  const paper = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const drawing = drawings[index];
  const many = drawings.length > 1;

  const zoom = useCallback((by: number) => setView((v) => {
    const scale = clamp(v.scale * by);
    return scale === 1 ? { scale, x: 0, y: 0 } : { scale, x: (v.x * scale) / v.scale, y: (v.y * scale) / v.scale };
  }), []);
  const step = useCallback((by: number) => onIndex((index + by + drawings.length) % drawings.length), [index, drawings.length, onIndex]);

  useEffect(() => { setView({ scale: 1, x: 0, y: 0 }); setFailed(false); }, [index, drawing?.url]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "+" || e.key === "=") zoom(1.4);
      else if (e.key === "-") zoom(1 / 1.4);
      else if (many && e.key === "ArrowRight") step(1);
      else if (many && e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [zoom, step, many]);
  // The wheel must not scroll the page behind, so it can't be a passive React handler.
  useEffect(() => {
    const el = paper.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoom]);

  const spread = () => {
    const [a, b] = [...touches.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  function move(e: React.PointerEvent) {
    const was = touches.current.get(e.pointerId);
    if (!was) return;
    const before = spread();
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.current.size === 2 && before) zoom(spread() / before);
    else if (touches.current.size === 1) setView((v) => (v.scale === 1 ? v : { ...v, x: v.x + e.clientX - was.x, y: v.y + e.clientY - was.y }));
  }
  const lift = (e: React.PointerEvent) => touches.current.delete(e.pointerId);

  const round = "flex h-12 w-12 items-center justify-center rounded-full bg-[#ffffff] text-[#1a1837] shadow-lg md:h-11 md:w-11 disabled:opacity-40";
  return (
    <div role="dialog" aria-modal="true" aria-label={`Drawing: ${title}`} data-testid="fp-drawing-viewer" className="pdb fixed inset-x-0 bottom-0 top-[var(--dv-bar,0px)] z-[75] flex flex-col gap-3 bg-[#120f26] p-4 md:p-6">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 text-[#ffffff]">
          <h2 className="pdb-head text-[20px] font-bold leading-6">{title}</h2>
          <p className="pdb-num text-[14px] text-[#bdb6df]" data-testid="fp-drawing-count">{[number, many ? `${index + 1} of ${drawings.length}` : ""].filter(Boolean).join(" · ")}</p>
        </div>
        <button ref={closeButton} type="button" aria-label="Close drawing" onClick={onClose} className={round}><PIcon name="close" className="text-[22px]" /></button>
      </div>
      <div className="relative min-h-0 flex-1">
        <div
          ref={paper}
          data-testid="fp-drawing-paper"
          onPointerDown={(e) => { touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={move}
          onPointerUp={lift}
          onPointerCancel={lift}
          onDoubleClick={() => (view.scale > 1 ? setView({ scale: 1, x: 0, y: 0 }) : zoom(2.5))}
          className={`flex h-full w-full touch-none select-none items-center justify-center overflow-hidden rounded-[24px] bg-[#ffffff] ${view.scale > 1 ? "cursor-grab active:cursor-grabbing" : ""}`}
        >
          {drawing?.url && !failed ? (
            <img
              src={drawing.url}
              alt={`Drawing of ${title}`}
              draggable={false}
              onError={() => setFailed(true)}
              className="h-full w-full object-contain p-3"
              style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
            />
          ) : <p className="text-[15px] font-semibold text-[#484556]">Drawing couldn't load</p>}
        </div>
        {many ? (
          <>
            <button type="button" aria-label="Previous drawing" onClick={() => step(-1)} className={`${round} absolute left-2 top-1/2 -translate-y-1/2 border border-[#e2ddf8]`}><PIcon name="chevron_left" className="text-[24px]" /></button>
            <button type="button" aria-label="Next drawing" onClick={() => step(1)} className={`${round} absolute right-2 top-1/2 -translate-y-1/2 border border-[#e2ddf8]`}><PIcon name="chevron_right" className="text-[24px]" /></button>
          </>
        ) : null}
      </div>
      <div className="mx-auto flex items-center gap-1 rounded-full bg-[#ffffff] p-1.5 text-[#1a1837]">
        <button type="button" aria-label="Zoom out" disabled={view.scale <= 1} onClick={() => zoom(1 / 1.4)} className="flex h-12 w-12 items-center justify-center rounded-full bg-[#f6f2ff] disabled:opacity-40 md:h-11 md:w-11"><PIcon name="remove" className="text-[22px]" /></button>
        <span className="pdb-num w-16 text-center text-[14px] font-semibold" aria-live="polite">{Math.round(view.scale * 100)}%</span>
        <button type="button" aria-label="Zoom in" disabled={view.scale >= MAX} onClick={() => zoom(1.4)} className="flex h-12 w-12 items-center justify-center rounded-full bg-[#f6f2ff] disabled:opacity-40 md:h-11 md:w-11"><PIcon name="add" className="text-[22px]" /></button>
        <button type="button" onClick={() => setView({ scale: 1, x: 0, y: 0 })} className="h-12 rounded-full bg-[#f6f2ff] px-5 text-[14px] font-semibold text-[#5427e6] md:h-11">Fit</button>
      </div>
    </div>
  );
}
