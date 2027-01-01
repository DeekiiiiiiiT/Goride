/** The steps both Hand over and Take back use: six photos, km and fuel, and marks on the car. */
import React, { useId, useRef, useState } from 'react';
import { Camera, Check as Tick, CloudOff, Gauge, Minus, PenLine, Plus, Trash2 } from 'lucide-react';
import { cn } from '../ui/utils';
import type { Rental } from '../../services/rentalsService';
import { FileButton } from './FileButton';
import { SIDES, SIDE_NAME, unsent, type Check, type CheckMark, type Pic, type Side } from './checkStore';
import { SavedPhoto, btn, cardCls, headingFont, Note, roundBtn, RSheet, smallBtn, Tag, TextField } from './rentalLook';
import { FUEL, rNumber, whenText } from './rentalTime';

export type Change = (c: Partial<Check> | ((x: Check) => Partial<Check>)) => void;
export const newPic = (f: Blob): Pic => ({ blob: f, url: URL.createObjectURL(f) });

export function JobPass({ rental: r, due }: { rental: Rental; due?: boolean }) {
  return (
    <div className={cn(cardCls, '!rounded-[20px] !p-4')}>
      <div className="text-[16px] font-bold leading-6 text-[#0b1026]">{rNumber(r.number)} · {r.renter.name}</div>
      <div className="text-[14px] leading-5 text-[#475569]">{r.car.plate} · {r.car.name} {r.car.year}</div>
      <div className="text-[14px] leading-5 text-[#475569]">{due ? 'Due' : 'Back'} {whenText(r.dueAt)}</div>
    </div>
  );
}
export const Waiting = ({ on, problem }: { on: boolean; problem?: string }) => (problem ? <Note role="alert" tone="rose">{problem}</Note> : on ? <Note role="status" tone="violet" icon={CloudOff}>Not sent yet. It is safe on this device and goes when the signal is back.</Note> : null);

const firstOpen = (c: Check) => SIDES.find((s) => !c.photos[s]);
export function PhotosStep({ check: c, change, heading = true }: { check: Check; change: Change; heading?: boolean }) {
  const next = firstOpen(c), n = SIDES.filter((s) => c.photos[s]).length;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">{heading ? <h2 className="text-[20px] font-bold leading-7" style={headingFont}>Six photos</h2> : <span />}<Tag tone={n === 6 ? 'emerald' : 'slate'}>{n} of 6</Tag></div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {SIDES.map((s) => {
          const p = c.photos[s];
          return (
            <FileButton key={s} camera label={p ? `${SIDE_NAME[s]}, taken. Take it again` : `Take photo: ${SIDE_NAME[s]}`} onPicked={(f) => change((x) => ({ photos: { ...x.photos, [s]: newPic(f) } }))}
              className={cn('relative overflow-hidden rounded-[20px] border-2 bg-white p-2 text-center', s === next ? 'border-dashed border-[#4f46e5]' : 'border-[#eef0f6]')}>
              <span className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-2xl bg-[#f1f3fb] text-[#475569]">
                {p?.url ? <img src={p.url} alt="" className="h-full w-full object-cover" /> : <Camera className={cn('h-7 w-7', s === next && 'text-[#4f46e5]')} aria-hidden />}
                {p ? <span aria-hidden className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-[#047857] text-white"><Tick className="h-4 w-4" /></span> : null}
                {unsent(p) ? <span className="absolute bottom-1.5 left-1.5 rounded-full bg-[#ede9fe] px-2 py-0.5 text-[12px] font-semibold text-[#5b21b6]">Not sent yet</span> : null}
              </span>
              <span className={cn('block py-1.5 text-[15px] font-semibold', s === next ? 'text-[#3730a3]' : 'text-[#0b1026]')}>{SIDE_NAME[s]}</span>
            </FileButton>
          );
        })}
      </div>
    </div>
  );
}
/** The main button while photos are missing: takes the next one. */
export function NextPhoto({ check: c, change }: { check: Check; change: Change }) {
  const s = firstOpen(c) as Side;
  return <FileButton camera className={btn.primary} onPicked={(f) => change((x) => ({ photos: { ...x.photos, [s]: newPic(f) } }))}><Camera className="h-5 w-5" aria-hidden />Take photo: {SIDE_NAME[s]}</FileButton>;
}

export function KmFuelStep({ check: c, change, was, error, showPhoto = true }: { check: Check; change: Change; /** At pickup. */ was?: { km: number | null; fuel: number | null }; error?: string | null; showPhoto?: boolean }) {
  const dash = c.photos.dashboard?.url, less = was?.km != null && c.km && Number(c.km) < was.km;
  return (
    <div className="space-y-4">
      {showPhoto ? <div className="flex h-36 items-center justify-center overflow-hidden rounded-[20px] bg-[#eef0fb] text-[#475569] md:h-52">{dash ? <a href={dash} target="_blank" rel="noopener noreferrer" aria-label="Open the dashboard photo" className="h-full w-full"><img src={dash} alt="Dashboard" className="h-full w-full object-contain" /></a> : <Gauge className="h-8 w-8" aria-hidden />}</div> : null}
      <TextField label="Km on the car" inputMode="numeric" value={c.km ? Number(c.km).toLocaleString('en-US') : ''} onChange={(v) => change({ km: v.replace(/\D/g, '').slice(0, 7) })} error={less ? `It went out with ${was!.km!.toLocaleString('en-US')} km. The km now can't be less.` : error} hint={was?.km != null ? `Went out with ${was.km.toLocaleString('en-US')} km` : undefined} />
      <FuelDial value={c.fuel} onChange={(fuel) => change({ fuel })} was={was?.fuel ?? null} />
    </div>
  );
}

export function FuelDial({ value, onChange, was }: { value: number | null; onChange: (n: number) => void; was?: number | null }) {
  const id = useId(), n = value ?? 0, turn = Math.PI * (1 - n / 8), x = 100 - -Math.cos(turn) * 62, y = 100 - Math.sin(turn) * 62;
  const arc = (k: number) => { const t = Math.PI * (1 - k / 8); return `${100 + Math.cos(t) * 78} ${100 - Math.sin(t) * 78}`; };
  return (
    <div className="rounded-[20px] border border-[#eef0f6] bg-white p-4">
      <div id={id} className="text-[14px] font-semibold text-[#0b1026]">Fuel</div>
      <div className="flex items-center justify-between gap-2">
        <button type="button" aria-label="Less fuel" className={roundBtn} disabled={value === 0} onClick={() => onChange(Math.max(0, value === null ? 0 : n - 1))}><Minus className="h-5 w-5" aria-hidden /></button>
        <svg viewBox="0 0 200 118" className="h-[118px] w-[200px]" role="img" aria-labelledby={id}>
          <defs><linearGradient id={`${id}g`}><stop stopColor="#4f46e5" /><stop offset="1" stopColor="#0ea5e9" /></linearGradient></defs>
          <path d={`M ${arc(0)} A 78 78 0 0 1 ${arc(8)}`} fill="none" stroke="#e4e8f5" strokeWidth="16" strokeLinecap="round" />
          {value ? <path d={`M ${arc(0)} A 78 78 0 0 1 ${arc(n)}`} fill="none" stroke={`url(#${id}g)`} strokeWidth="16" strokeLinecap="round" /> : null}
          {value !== null ? <><path d={`M 100 100 L ${x} ${y}`} stroke="#0b1026" strokeWidth="4" strokeLinecap="round" /><circle cx="100" cy="100" r="7" fill="#0b1026" /></> : null}
        </svg>
        <button type="button" aria-label="More fuel" className={roundBtn} disabled={value === 8} onClick={() => onChange(value === null ? 8 : Math.min(8, n + 1))}><Plus className="h-5 w-5" aria-hidden /></button>
      </div>
      <output aria-live="polite" className="block text-center text-[17px] font-bold">{value === null ? 'Not set' : FUEL[value]}</output>
      {was != null ? <p className="text-center text-[13px] text-[#475569]">Went out with {FUEL[was]}</p> : null}
    </div>
  );
}

// ── The car from above ───────────────────────────────────────────────────────────────────────────
/** Which part of the car a point is on, for its name. The front is on the left. */
export function partAt(x: number, y: number): string {
  const side = y < 0.34 ? 'right' : y > 0.66 ? 'left' : '';
  if (x < 0.13) return `Front bumper${side ? `, ${side}` : ''}`;
  if (x > 0.87) return `Back bumper${side ? `, ${side}` : ''}`;
  if (side) return x < 0.36 ? `Front ${side} wing` : x < 0.55 ? `Front ${side} door` : x < 0.72 ? `Back ${side} door` : `Back ${side} wing`;
  return x < 0.32 ? 'Bonnet' : x < 0.42 ? 'Windscreen' : x < 0.7 ? 'Roof' : x < 0.79 ? 'Back window' : 'Trunk';
}
export function CarOutline({ marks, onPick, picked, onOpen }: { marks: Array<{ id: string; x: number; y: number; old?: boolean; isNew?: boolean }>; onPick?: (x: number, y: number) => void; picked?: { x: number; y: number } | null; onOpen?: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  return (
    <div className="rounded-[20px] bg-[#f1f3fb] p-4">
      <div ref={box} className={cn('relative mx-auto aspect-[2.1] w-full max-w-[460px]', onPick && 'cursor-crosshair')}
        onClick={onPick ? (e) => { const b = box.current!.getBoundingClientRect(); onPick(Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (e.clientY - b.top) / b.height))); } : undefined}>
        <svg viewBox="0 0 420 200" className="h-full w-full" fill="none" stroke="#8b95ad" strokeWidth="3" strokeLinejoin="round" aria-hidden>
          <path d="M34 50 Q14 100 34 150 Q44 174 78 172 L330 176 Q380 176 392 150 Q406 100 392 50 Q380 24 330 24 L78 28 Q44 26 34 50Z" fill="#fff" />
          <path d="M136 40 Q118 100 136 160 L168 146 Q158 100 168 54Z" /><path d="M178 48 H282 Q292 100 282 152 H178 Q168 100 178 48Z" /><path d="M294 52 L326 42 Q340 100 326 158 L294 148 Q302 100 294 52Z" />
          <path d="M150 27 l-10 -16 h14 l8 16M150 173 l-10 16 h14 l8 -16" /><path d="M40 62 q10 -8 22 -8M40 138 q10 8 22 8M388 60 q-8 -8 -20 -8M388 140 q-8 8 -20 8" />
        </svg>
        <span aria-hidden className="absolute -bottom-3 left-0 text-[12px] font-semibold text-[#64748b]">Front</span><span aria-hidden className="absolute -bottom-3 right-0 text-[12px] font-semibold text-[#64748b]">Back</span>
        {marks.map((m, i) => (
          <button key={m.id} type="button" aria-label={`Mark ${i + 1}`} disabled={!onOpen} onClick={(e) => { e.stopPropagation(); onOpen?.(m.id); }} style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }} className="absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center">
            <span className={cn('flex h-7 w-7 items-center justify-center rounded-full text-[13px] font-bold text-white', m.isNew ? 'bg-[#be123c]' : 'bg-[#4338ca]')}>{i + 1}</span>
          </button>
        ))}
        {picked ? <span aria-hidden style={{ left: `${picked.x * 100}%`, top: `${picked.y * 100}%` }} className="absolute h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-[#be123c] bg-white/60" /> : null}
      </div>
    </div>
  );
}
/** The same place picked without pointing: for a keyboard or a screen reader. */
const PLACES: Array<[string, number, number]> = [['Front bumper', 0.07, 0.5], ['Bonnet', 0.22, 0.5], ['Windscreen', 0.36, 0.5], ['Roof', 0.55, 0.5], ['Back window', 0.74, 0.5], ['Trunk', 0.83, 0.5], ['Back bumper', 0.94, 0.5], ['Front left wing', 0.22, 0.85], ['Front left door', 0.46, 0.87], ['Back left door', 0.63, 0.87], ['Back left wing', 0.8, 0.86], ['Front right wing', 0.22, 0.15], ['Front right door', 0.46, 0.13], ['Back right door', 0.63, 0.13], ['Back right wing', 0.8, 0.14]];

export function WherePick({ at, onPick }: { at: { x: number; y: number } | null; onPick: (x: number, y: number) => void }) {
  return (
    <div className="space-y-2.5">
      <div className="text-[14px] font-semibold">Where? Tap the car</div>
      <CarOutline marks={[]} picked={at} onPick={onPick} />
      <select aria-label="Or pick the place" value={at ? partAt(at.x, at.y) : ''} onChange={(e) => { const p = PLACES.find((x) => x[0] === e.target.value); if (p) onPick(p[1], p[2]); }} className="h-12 w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[16px]">
        <option value="">Or pick the place</option>{at && !PLACES.some((p) => p[0] === partAt(at.x, at.y)) ? <option>{partAt(at.x, at.y)}</option> : null}{PLACES.map(([n]) => <option key={n}>{n}</option>)}
      </select>
    </div>
  );
}

export function MarksStep({ check: c, change }: { check: Check; change: Change }) {
  const [open, setOpen] = useState<CheckMark | 'new' | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h2 className="text-[20px] font-bold leading-7" style={headingFont}>Marks already there</h2><Tag tone="slate">{c.marks.length}</Tag></div>
      <CarOutline marks={c.marks} onOpen={(id) => setOpen(c.marks.find((m) => m.id === id) ?? null)} />
      <MarkList marks={c.marks} onOpen={setOpen} />
      <button type="button" className={cn(btn.secondary, 'w-full')} onClick={() => setOpen('new')}><Plus className="h-5 w-5" aria-hidden />Add a mark</button>
      {open ? <MarkSheet mark={open === 'new' ? null : open} onClose={() => setOpen(null)} onSave={(m) => { change((x) => ({ marks: x.marks.some((y) => y.id === m.id) ? x.marks.map((y) => (y.id === m.id ? m : y)) : [...x.marks, m] })); setOpen(null); }} onRemove={(id) => { change((x) => ({ marks: x.marks.filter((y) => y.id !== id) })); setOpen(null); }} /> : null}
    </div>
  );
}
export const MarkList = ({ marks, onOpen }: { marks: CheckMark[]; onOpen?: (m: CheckMark) => void }) => (marks.length ? (
  <ul className="space-y-2">{marks.map((m, i) => {
    const inside = <><span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#f1f3fb] text-[#475569]">{m.pic?.url ? <SavedPhoto src={m.pic.url} alt="" className="h-full w-full object-cover" /> : <PenLine className="h-5 w-5" aria-hidden />}</span><span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">{i + 1} · {m.note}, {partAt(m.x, m.y).toLowerCase()}</span><span className="block text-[13px] text-[#475569]">{m.old ? 'From before' : 'Added now'}</span></span></>;
    return <li key={m.id}>{onOpen ? <button type="button" onClick={() => onOpen(m)} className="flex w-full items-center gap-3 rounded-2xl border border-[#e2e6f0] bg-white p-2.5 text-left">{inside}</button> : <div className="flex items-center gap-3 rounded-2xl border border-[#e2e6f0] bg-white p-2.5">{inside}</div>}</li>;
  })}</ul>
) : <p className="text-[15px] text-[#475569]">No marks.</p>);

function MarkSheet({ mark, onSave, onRemove, onClose }: { mark: CheckMark | null; onSave: (m: CheckMark) => void; onRemove: (id: string) => void; onClose: () => void }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(mark), [note, setNote] = useState(mark?.note ?? ''), [pic, setPic] = useState<Pic | null>(mark?.pic ?? null);
  return (
    <RSheet title={mark ? 'Mark' : 'Add a mark'} icon={PenLine} onClose={onClose} testId="mark-sheet"
      footer={<>{mark ? <button type="button" className={cn(btn.secondary, '!text-[#be123c]')} onClick={() => onRemove(mark.id)}><Trash2 className="h-5 w-5" aria-hidden />{mark.old ? 'It was fixed' : 'Take off'}</button> : <button type="button" className={btn.secondary} onClick={onClose}>Cancel</button>}<button type="button" className={btn.primary} disabled={!at || !note.trim()} onClick={() => onSave({ id: mark?.id ?? crypto.randomUUID(), x: at!.x, y: at!.y, note: note.trim(), pic, old: mark?.old })}>Save mark</button></>}>
      <WherePick at={at} onPick={(x, y) => setAt({ x, y })} />
      <TextField label="What is it?" value={note} onChange={setNote} maxLength={120} />
      <div className="flex flex-wrap gap-2">{['Scratch', 'Dent', 'Chip', 'Crack'].map((w) => <button key={w} type="button" aria-pressed={note === w} onClick={() => setNote(w)} className={cn(smallBtn, '!rounded-full', note === w && '!border-[#4f46e5] !bg-[#e0e7ff] !text-[#3730a3]')}>{w}</button>)}</div>
      <PicButton pic={pic} onPic={setPic} label="Add photo (optional)" />
    </RSheet>
  );
}
export function PicButton({ pic, onPic, label }: { pic: Pic | null; onPic: (p: Pic) => void; label: string }) {
  return <FileButton camera onPicked={(f) => onPic(newPic(f))} label={pic ? 'Take the photo again' : label} className="flex h-32 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl border-2 border-dashed border-[#a5b4fc] bg-[#f7f8ff] text-[14px] font-semibold text-[#3730a3]">{pic?.url ? <img src={pic.url} alt="" className="h-full w-full object-cover" /> : <><Camera className="h-5 w-5" aria-hidden />{label}</>}</FileButton>;
}
