import React, { useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';

type Props = {
  label: string;
  onComplete: () => void;
  disabled?: boolean;
};

export function SwipeToStart({ label, onComplete, disabled = false }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragXRef = useRef(0);
  const draggingRef = useRef(false);
  const completedRef = useRef(false);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const maxDrag = () => {
    const track = trackRef.current;
    if (!track) return 200;
    return Math.max(120, track.clientWidth - 64);
  };

  const dragFromClientX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    return Math.min(maxDrag(), Math.max(0, clientX - rect.left - 32));
  };

  const finishIfNeeded = (x: number) => {
    draggingRef.current = false;
    setDragging(false);
    if (x >= maxDrag() * 0.85) {
      if (completedRef.current) return;
      completedRef.current = true;
      dragXRef.current = maxDrag();
      setDragX(maxDrag());
      onComplete();
      window.setTimeout(() => {
        completedRef.current = false;
        dragXRef.current = 0;
        setDragX(0);
      }, 400);
    } else {
      dragXRef.current = 0;
      setDragX(0);
    }
  };

  return (
    <div
      ref={trackRef}
      // Cockpit rail (Stitch arrived_at_pickup_rendezvous_hud). Keyboard: focus it and press Enter.
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-disabled={disabled}
      onKeyDown={(e) => {
        if (disabled || completedRef.current) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          finishIfNeeded(maxDrag());
        }
      }}
      className={`ck-rail relative h-16 overflow-hidden rounded-full select-none touch-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--ck-mint)] ${
        disabled ? 'opacity-50 pointer-events-none' : ''
      }`}
      onPointerDown={(e) => {
        if (disabled || completedRef.current) return;
        draggingRef.current = true;
        setDragging(true);
        trackRef.current?.setPointerCapture(e.pointerId);
        const x = dragFromClientX(e.clientX);
        dragXRef.current = x;
        setDragX(x);
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current || disabled) return;
        const x = dragFromClientX(e.clientX);
        dragXRef.current = x;
        setDragX(x);
      }}
      onPointerUp={(e) => {
        if (!draggingRef.current) return;
        finishIfNeeded(dragXRef.current);
        try {
          trackRef.current?.releasePointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      }}
      onPointerCancel={(e) => {
        finishIfNeeded(dragXRef.current);
        try {
          trackRef.current?.releasePointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      }}
    >
      <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center pl-12 text-[15px] font-semibold ck-muted">
        {label}
      </span>
      <div
        aria-hidden
        className="absolute left-1 top-1 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--ck-mint)] text-[#04130e] shadow-[0_0_18px_rgba(133,248,196,0.45)]"
        style={{
          transform: `translateX(${dragX}px)`,
          transition: dragging ? 'none' : 'transform 0.2s ease-out',
        }}
      >
        <ArrowRight className="h-6 w-6" />
      </div>
    </div>
  );
}
