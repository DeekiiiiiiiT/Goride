import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { money } from '../lib/format';
import { markOf, PAD, pagesOf, PER_SHEET, SIZES, spot, type LabelRow, type LabelSize } from '../lib/labels';

/** One label in real millimetres: the same drawing on screen and on paper (plan §16.10, P1-29). */
export function Label({ r, size, price }: { r: LabelRow; size: LabelSize; price: boolean }) {
  const s = SIZES[size]; const code = r.code ?? ''; const mark = markOf(code, size); const cost = price && r.price !== null ? <b className="label-price">{money(r.price)}</b> : null;
  const text = <><b className="label-name">{r.name}</b><span className="label-sub">{[r.brand, r.partNumber].filter(Boolean).join(' · ')}</span></>;
  const box: CSSProperties = { width: `${s.w}mm`, height: `${s.h}mm`, padding: `${PAD}mm` };
  if (mark.is === 'square') return (
    <div className="label label-square" data-label={code} style={box}><QRCodeSVG value={code} level="M" marginSize={4} bgColor="#fff" fgColor="#000" style={{ width: '21.4mm', height: '21.4mm', flexShrink: 0 }} />
      <div className="label-words">{text}<span className="label-code">{code}</span>{cost}</div></div>
  );
  const w = mark.bars.width * mark.unit;
  return (
    <div className="label" data-label={code} style={box}>{text}
      <svg aria-hidden="true" shapeRendering="crispEdges" viewBox={`0 0 ${mark.bars.width} 10`} preserveAspectRatio="none" style={{ width: `${w}mm`, height: '7.6mm' }}>{mark.bars.bars.map(([x, n]) => <rect key={x} x={x} y={0} width={n} height={10} fill="#000" />)}</svg>
      <div className="label-foot"><span className="label-code">{code}</span>{cost}</div></div>
  );
}
export function LabelPages({ rows, size, start, price, only }: { rows: LabelRow[]; size: LabelSize; start: number; price: boolean; only?: number }) {
  return <>{pagesOf(rows, size, start, only).map((page, p) => size === 'roll'
    ? page.map((r) => r && <div key={p} className="label-page" style={{ width: '50.8mm', height: '25.4mm' }}><Label r={r} size={size} price={price} /></div>)
    : <div key={p} className="label-page" style={{ width: '215.9mm', height: '279.4mm' }}>{page.map((r, i) => r && <div key={i} style={{ position: 'absolute', left: `${spot(i).left}mm`, top: `${spot(i).top}mm` }}><Label r={r} size={size} price={price} /></div>)}</div>)}</>;
}
const PX = 96 / 25.4;
/** Paper on screen, as wide as its space. */
function Fit({ w, h, max, children }: { w: number; h: number; max?: number; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null); const [wide, setWide] = useState(0);
  useEffect(() => { const o = new ResizeObserver(([e]) => setWide(e.contentRect.width)); o.observe(box.current!); return () => o.disconnect(); }, []);
  const k = Math.min(wide / (w * PX), max ?? 9);
  return <div ref={box} aria-hidden="true" className="flex w-full justify-center overflow-hidden" style={{ height: h * PX * k }}><div style={{ width: w * PX * k, height: h * PX * k }}><div style={{ width: `${w}mm`, height: `${h}mm`, transform: `scale(${k})`, transformOrigin: '0 0' }}>{children}</div></div></div>;
}
export const OneLabel = ({ r, size, price }: { r: LabelRow; size: LabelSize; price: boolean }) => <Fit w={SIZES[size].w} h={SIZES[size].h} max={1.5}><Label r={r} size={size} price={price} /></Fit>;
/** The first sheet, with the used-up places marked. */
export const OneSheet = ({ rows, start, price }: { rows: LabelRow[]; start: number; price: boolean }) => (
  <Fit w={215.9} h={279.4}><div className="relative h-full w-full bg-white">
    <LabelPages rows={rows} size="sheet" start={start} price={price} only={1} />
    {Array.from({ length: PER_SHEET }, (_, i) => <span key={i} className={i < start - 1 ? 'bg-[#e6e9ef]' : ''} style={{ position: 'absolute', left: `${spot(i).left}mm`, top: `${spot(i).top}mm`, width: `${SIZES.sheet.w}mm`, height: '25.4mm', border: '0.5mm solid #b9c2d2', borderRadius: '2mm' }} />)}
</div></Fit>
);
