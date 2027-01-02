/** One package's money: the lower price for more vehicles, and what 1 to 50 vehicles come to (A2). */
import React, { useEffect, useState } from 'react';
import { Button, cx, Icon } from '../revamp/ui';
import { jmd } from '../../plan/planLook';
import { usePlans, type Band, type PackageRow } from './packagesApi';
import { Foot, IconBadge, NumberField, Pop, Problem, SmallHead, toCount } from './packagesUi';

/** A step as typed. */
export type Step = { from: string; percent: string };
export const MOST_STEPS = 5;
export const stepsOf = (bands: Band[]): Step[] => bands.map((b) => ({ from: String(b.from), percent: String(b.percent) }));
/** Fewest vehicles first, whatever order they were added in. */
export const inOrder = (steps: Step[]) => [...steps].sort((a, b) => (toCount(a.from) ?? 0) - (toCount(b.from) ?? 0));
/** What is wrong with the steps, in words, or null. The same rules as the database's plan_bands_right. */
export function stepsWrong(steps: Step[]): string | null {
  let from = 1, less = 0;
  for (const s of inOrder(steps)) {
    const f = toCount(s.from), p = toCount(s.percent);
    if (f === null || p === null) return 'Fill in both numbers, or take the step out.';
    if (f < 2 || f > 10_000) return 'A step starts at 2 vehicles or more.';
    if (p < 1 || p > 90) return 'Take off between 1% and 90%.';
    if (f <= from || p <= less) return 'Each step has to start at more vehicles and take more off than the one before.';
    from = f; less = p;
  }
  return null;
}
export const bandsOf = (steps: Step[]): Band[] => inOrder(steps).map((s) => ({ from: toCount(s.from) ?? 0, percent: toCount(s.percent) ?? 0 }));

const box = 'fa-nums h-11 rounded-[12px] border bg-white text-center text-[15px] font-semibold text-[#0f172a] outline-none focus:border-[#0d9488] focus:ring-2 focus:ring-[#0d9488]/30 disabled:bg-[#f8fafc]';
export function Steps({ steps, onChange, error, priceMinor, readOnly, phone }: { steps: Step[]; onChange: (s: Step[]) => void; error?: string | null; priceMinor: number | null | undefined; readOnly: boolean; phone: boolean }) {
  const [open, setOpen] = useState<number | null>(null); // on a phone, the step in the sheet; one past the end is a new one
  const set = (i: number, x: Partial<Step>) => onChange(steps.map((s, n) => (n === i ? { ...s, ...x } : s)));
  const out = (i: number) => onChange(steps.filter((_, n) => n !== i));
  const wrong = error ? <p role="alert" className="flex items-center gap-1.5 text-[14px] font-semibold text-[#be123c]"><Icon name="error" className="text-[18px]" />{error}</p> : null;
  const add = !readOnly && steps.length < MOST_STEPS ? <Button className={phone ? 'w-full !h-[52px]' : ''} onClick={() => (phone ? setOpen(steps.length) : onChange([...steps, { from: '', percent: '' }]))}>Add a step</Button> : null;
  return (
    <div className="space-y-3" role="group" aria-label="Lower price for more vehicles">
      <SmallHead>Lower price for more vehicles</SmallHead>
      {phone ? (
        <ul className="divide-y divide-[#e2e8f0]">
          {steps.map((s, i) => (
            <li key={i}>
              <button type="button" disabled={readOnly} onClick={() => setOpen(i)} className="flex min-h-[56px] w-full items-center gap-3 text-left text-[15px] text-[#0f172a]">
                <span className="flex-1">{`From ${s.from} vehicles`}</span>
                <b className="fa-nums text-[#0f766e]">{`${s.percent}% less`}</b>
                {readOnly ? null : <Icon name="chevron_right" />}
              </button>
            </li>
          ))}
        </ul>
      ) : steps.map((s, i) => (
        <div key={i} className="flex items-center gap-1.5 text-[15px] text-[#475569] min-[1400px]:gap-2">
          <span>From</span>
          <input aria-label={`Step ${i + 1}: from how many vehicles`} inputMode="numeric" autoComplete="off" maxLength={6} disabled={readOnly} value={s.from} onChange={(e) => set(i, { from: e.target.value.replace(/[^\d,]/g, '') })} className={cx(box, 'w-[60px] min-[1400px]:w-16', error ? 'border-[#e11d48]' : 'border-[#cbd5e1]')} />
          <span>vehicles,</span>
          <span className="relative">
            <input aria-label={`Step ${i + 1}: how much less, percent`} inputMode="numeric" autoComplete="off" maxLength={2} disabled={readOnly} value={s.percent} onChange={(e) => set(i, { percent: e.target.value.replace(/\D/g, '') })} className={cx(box, 'w-[72px] pr-5', error ? 'border-[#e11d48]' : 'border-[#cbd5e1]')} />
            <span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-semibold">%</span>
          </span>
          <span>less</span>
          {readOnly ? null : (
            <button type="button" aria-label={`Take step ${i + 1} out`} onClick={() => out(i)} className="ml-auto inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#cbd5e1] bg-white text-[#334155] hover:border-[#e11d48] hover:text-[#be123c]"><Icon name="delete" className="text-[20px]" /></button>
          )}
        </div>
      ))}
      {!steps.length ? <p className="text-[14px] text-[#64748b]">Every vehicle pays the full price.</p> : null}
      {wrong}
      {add}
      {open !== null ? (
        <StepSheet start={steps[open] ?? { from: '', percent: '' }} isNew={open >= steps.length} priceMinor={priceMinor} onClose={() => setOpen(null)}
          wrongWith={(s) => stepsWrong(open < steps.length ? steps.map((x, n) => (n === open ? s : x)) : [...steps, s])}
          onDone={(s) => { onChange(inOrder(open < steps.length ? steps.map((x, n) => (n === open ? s : x)) : [...steps, s])); setOpen(null); }} onOut={() => { out(open); setOpen(null); }} />
      ) : null}
    </div>
  );
}

function StepSheet({ start, isNew, priceMinor, wrongWith, onDone, onOut, onClose }: { start: Step; isNew: boolean; priceMinor: number | null | undefined; wrongWith: (s: Step) => string | null; onDone: (s: Step) => void; onOut: () => void; onClose: () => void }) {
  const [s, setS] = useState(start);
  const [wrong, setWrong] = useState<string | null>(null);
  const put = (x: Partial<Step>) => { setS({ ...s, ...x }); setWrong(null); };
  const less = toCount(s.percent);
  const done = () => { const w = wrongWith(s); if (w) setWrong(w); else onDone(s); };
  return (
    <Pop title="Lower price" lead={<IconBadge icon="sell" tone="teal" />} onClose={onClose}
      footer={<Foot main={<Button kind="primary" onClick={done}>Done</Button>} other={isNew ? <Button onClick={onClose}>Cancel</Button> : <Button kind="danger" onClick={onOut}>Take this step out</Button>} />}>
      <div className="grid grid-cols-2 gap-3">
        <NumberField label="From how many" value={s.from} onChange={(from) => put({ from })} />
        <NumberField label="How much less, %" value={s.percent} onChange={(percent) => put({ percent: percent.replace(/,/g, '') })} />
      </div>
      {priceMinor && less && less <= 90 ? <p className="fa-nums rounded-[16px] bg-[#d1fae5] px-4 py-3.5 text-center text-[16px] font-semibold text-[#065f46]">{`Each of these vehicles: ${jmd(Math.floor((priceMinor * (100 - less)) / 100))}`}</p> : null}
      <Problem say={wrong} />
    </Pop>
  );
}

const COUNTS = [1, 5, 10, 30, 50];
/** What a company with this many vehicles would pay. The server works it out while the price is typed, so it is the bill's own sum. */
export function BillBoard({ token, p, price, min, steps, phone }: { token: string; p: PackageRow; price: number | null | undefined; min: number | null | undefined; steps: Step[]; phone: boolean }) {
  const right = typeof price === 'number' && min !== undefined && !stepsWrong(steps);
  const asked = right ? JSON.stringify({ priceMinor: price, minChargeMinor: min ?? undefined, bands: JSON.stringify(bandsOf(steps)) }) : null;
  const was = JSON.stringify({ priceMinor: p.priceMinor, minChargeMinor: p.minChargeMinor ?? undefined, bands: JSON.stringify(p.bands.map((b) => ({ from: b.from, percent: b.percent }))) });
  const [ask, setAsk] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setAsk(asked === was ? null : asked), 300);
    return () => clearTimeout(t);
  }, [asked, was]);
  const read = usePlans<{ sums: PackageRow['sums'] }>(token, ask ? 'sums' : null, ask ? JSON.parse(ask) : undefined);
  const settled = asked === was || (ask === asked && !read.loading && !read.error);
  const sums = asked === was ? p.sums : read.data?.sums ?? p.sums;
  const shown = COUNTS.map((n) => sums.find((s) => s.vehicles === n)).filter((s): s is { vehicles: number; minor: number } => typeof s?.minor === 'number');
  const top = Math.max(1, ...shown.map((s) => s.minor));
  const least = (s: { minor: number }) => !!min && s.minor === min;
  const long = Math.max(0, ...shown.map((s) => jmd(s.minor).length));
  const say = price === null ? 'Type a price to see it.' : !right ? 'Put the price right to see it.' : read.error && ask === asked ? read.error : null;
  return (
    <section className="fa-card p-5 md:p-6" aria-label="What it comes to" aria-busy={right && !settled}>
      <h2 className="text-[20px] font-bold text-[#0f172a]">What it comes to</h2>
      {say || !shown.length ? <div className="mt-3 space-y-3"><p role="status" className="text-[15px] text-[#475569]">{say ?? 'Type a price to see it.'}</p>{read.error && right ? <Button icon="refresh" onClick={read.reload}>Try again</Button> : null}</div> : phone ? (
        <ul className={cx('mt-4 space-y-3 transition-opacity', !settled && 'opacity-50')}>
          {shown.map((s) => (
            <li key={s.vehicles} data-testid={`sum-${s.vehicles}`} className="relative flex min-h-[72px] items-center gap-3 overflow-hidden rounded-[16px] border border-[#e2e8f0] bg-white px-3.5">
              <span aria-hidden className="absolute inset-y-0 left-0 bg-gradient-to-r from-[#ccfbf1] to-[#e0f2fe] transition-[width] duration-300" style={{ width: `${Math.max(8, (s.minor / top) * 100)}%` }} />
              <span className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[#ccfbf1] text-[#0f766e]"><Icon name="directions_car" /></span>
              <span className="relative min-w-0 flex-1 text-[15px] font-semibold text-[#0f172a]">{`${s.vehicles} ${s.vehicles === 1 ? 'vehicle' : 'vehicles'}`}{least(s) ? <Smallest /> : null}</span>
              <b className={cx('fa-head fa-nums relative text-[#0f172a]', long > 10 ? 'text-[18px]' : 'text-[24px]')}>{jmd(s.minor)}</b>
            </li>
          ))}
        </ul>
      ) : (
        <div className={cx('mt-3 transition-opacity', !settled && 'opacity-50')}>
          <svg aria-hidden viewBox="0 0 500 60" preserveAspectRatio="none" className="h-14 w-full overflow-visible">
            <defs><linearGradient id="pk-rise" x1="0" x2="1"><stop stopColor="#0d9488" /><stop offset="1" stopColor="#0ea5e9" /></linearGradient></defs>
            <path d={rise(shown.map((s, i) => [50 + i * 100, 54 - (s.minor / top) * 46]))} fill="none" stroke="url(#pk-rise)" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <ul className="grid grid-cols-5">
            {shown.map((s) => (
              <li key={s.vehicles} data-testid={`sum-${s.vehicles}`} className="flex min-w-0 flex-col items-center gap-2 text-center">
                <span className="fa-nums inline-flex h-11 min-w-11 items-center justify-center rounded-[14px] bg-gradient-to-br from-[#ccfbf1] to-[#e0f2fe] px-2 text-[16px] font-bold text-[#0f172a]"><span className="sr-only">Vehicles: </span>{s.vehicles}</span>
                <b className={cx('fa-head fa-nums text-[#0f172a]', long > 10 ? 'text-[11px]' : long > 8 ? 'text-[13px]' : 'text-[15px]')}>{jmd(s.minor)}</b>
                {least(s) ? <Smallest /> : null}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
const Smallest = () => <span className="block w-fit whitespace-nowrap rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[12px] font-semibold text-[#334155]">Smallest bill</span>;
/** A smooth line through the points. */
const rise = (pts: number[][]) => pts.reduce((d, [x, y], i) => (i ? `${d} C ${x - 50} ${pts[i - 1][1]} ${x - 50} ${y} ${x} ${y}` : `M ${x} ${y}`), '');
