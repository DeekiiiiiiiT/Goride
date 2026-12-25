import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

/**
 * Cockpit arc gauge: a 240° arc with a 3px track, a mint fill and faint ticks.
 * The read-out text is drawn inside the arc and shrinks to fit, so the arc never
 * cuts through the label or the number (part 1 check: the Stitch arc did).
 */

const CX = 80;
const CY = 72;
const R = 62;
const SWEEP = 240;
const CIRC = 2 * Math.PI * R;
const ARC_LEN = (SWEEP / 360) * CIRC;

/** Shrinks an SVG text's font size until it fits `maxWidth` (viewBox units). */
function FitText({
  x,
  y,
  maxWidth,
  fontSize,
  className,
  children,
}: {
  x: number;
  y: number;
  maxWidth: number;
  fontSize: number;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<SVGTextElement>(null);
  // Measure again once the web fonts (Manrope) have loaded: the first pass may use the fallback font.
  const [fontsTick, setFontsTick] = useState(0);
  useEffect(() => {
    let alive = true;
    document.fonts?.ready.then(() => {
      if (alive) setFontsTick((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.setAttribute('font-size', String(fontSize));
    let width = 0;
    try {
      width = el.getComputedTextLength();
    } catch {
      return;
    }
    if (width > maxWidth && width > 0) {
      el.setAttribute('font-size', String(Math.max(9, (fontSize * maxWidth) / width)));
    }
  }, [children, fontSize, maxWidth, fontsTick]);
  return (
    <text ref={ref} x={x} y={y} textAnchor="middle" fontSize={fontSize} className={className}>
      {children}
    </text>
  );
}

type Props = {
  /** 0–1 share of the gauge's scale; null = no figure (track only). */
  value: number | null;
  label: string;
  readout: string;
  sub?: string;
  /** Spoken description, e.g. "Today's earnings J$4,820.00, 6 trips". */
  ariaLabel: string;
  className?: string;
  /** Gold instead of mint: little is left. */
  low?: boolean;
};

export function ArcGauge({ value, label, readout, sub, ariaLabel, className, low = false }: Props) {
  const gradId = useId().replace(/:/g, '');
  const fill = value == null ? 0 : Math.min(1, Math.max(0, value));
  const ticks = Array.from({ length: 9 }, (_, i) => {
    const deg = 150 + (SWEEP / 8) * i;
    const rad = (deg * Math.PI) / 180;
    const r1 = R + 6;
    const r2 = R + 10;
    return {
      x1: CX + r1 * Math.cos(rad),
      y1: CY + r1 * Math.sin(rad),
      x2: CX + r2 * Math.cos(rad),
      y2: CY + r2 * Math.sin(rad),
    };
  });

  return (
    <div className={className} role="img" aria-label={ariaLabel}>
      <svg viewBox="0 0 160 136" className="h-auto w-full overflow-visible" aria-hidden>
        <defs>
          <linearGradient id={gradId} x1="0%" x2="100%" y1="100%" y2="0%">
            <stop offset="0%" stopColor={low ? 'var(--ck-gold)' : '#00a86b'} />
            <stop offset="100%" stopColor={low ? 'var(--ck-gold)' : 'var(--ck-mint)'} />
          </linearGradient>
        </defs>
        <g stroke="var(--ck-tick)" strokeWidth="1" opacity="0.7">
          {ticks.map((t, i) => (
            <line key={i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} />
          ))}
        </g>
        <circle
          cx={CX}
          cy={CY}
          r={R}
          fill="none"
          stroke="var(--ck-track)"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={`${ARC_LEN} ${CIRC}`}
          transform={`rotate(150 ${CX} ${CY})`}
        />
        {fill > 0 ? (
          <circle
            cx={CX}
            cy={CY}
            r={R}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray={`${Math.max(0.5, ARC_LEN * fill)} ${CIRC}`}
            transform={`rotate(150 ${CX} ${CY})`}
            className="ck-arc-fill ck-arc-fill-anim"
          />
        ) : null}
        <FitText x={CX} y={CY - 20} maxWidth={88} fontSize={11} className="fill-[var(--ck-muted)] font-medium">
          {label}
        </FitText>
        <FitText x={CX} y={CY + 10} maxWidth={104} fontSize={24} className="ck-num fill-[var(--ck-text)] font-extrabold">
          {readout}
        </FitText>
        {sub ? (
          <FitText x={CX} y={CY + 30} maxWidth={84} fontSize={12} className="fill-[var(--ck-accent)]">
            {sub}
          </FitText>
        ) : null}
      </svg>
    </div>
  );
}
