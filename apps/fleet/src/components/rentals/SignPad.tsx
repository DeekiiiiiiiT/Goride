/** Signing with a finger, a pen or a mouse. Gives back a PNG. */
import React, { useEffect, useRef, useState } from 'react';
import { PenLine } from 'lucide-react';
import { btn } from './rentalLook';

export function SignPad({ name, onSign }: { name: string; onSign: (png: Blob) => void }) {
  const ref = useRef<HTMLCanvasElement>(null), down = useRef(false), last = useRef<[number, number] | null>(null), ink = useRef(0);
  const [has, setHas] = useState(false);
  const clear = () => {
    const c = ref.current;
    if (!c) return;
    const b = c.getBoundingClientRect(), k = Math.min(3, window.devicePixelRatio || 1);
    c.width = Math.round(b.width * k);
    c.height = Math.round(b.height * k);
    const x = c.getContext('2d')!;
    x.scale(k, k);
    Object.assign(x, { lineWidth: 2.6, lineCap: 'round', lineJoin: 'round', strokeStyle: '#1e1b4b' });
    ink.current = 0;
    setHas(false);
  };
  useEffect(clear, []);
  const at = (e: React.PointerEvent): [number, number] => { const b = ref.current!.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  return (
    <div>
      <div className="relative">
        <canvas ref={ref} role="img" aria-label={`Where ${name} signs`} className="h-40 w-full touch-none rounded-2xl border-2 border-dashed border-[#a5b4fc] bg-white"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); down.current = true; last.current = at(e); }}
          onPointerMove={(e) => {
            if (!down.current || !last.current) return;
            const x = ref.current!.getContext('2d')!, [a, b] = at(e), [p, q] = last.current;
            x.beginPath(); x.moveTo(p, q); x.lineTo(a, b); x.stroke();
            ink.current += Math.hypot(a - p, b - q);
            last.current = [a, b];
            if (!has && ink.current > 40) setHas(true);
          }}
          onPointerUp={() => { down.current = false; }} onPointerCancel={() => { down.current = false; }} />
        {!has ? <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-[15px] text-[#64748b]"><PenLine className="h-5 w-5" />Sign here</span> : null}
      </div>
      <div className="mt-2.5 grid grid-cols-2 gap-2.5"><button type="button" className={btn.secondary} onClick={clear}>Clear</button><button type="button" className={btn.primary} disabled={!has} onClick={() => ref.current!.toBlob((b) => b && onSign(b), 'image/png')}>Sign</button></div>
    </div>
  );
}
