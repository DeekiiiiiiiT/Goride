/** Getting the car back, in six steps (S6). */
import React, { useEffect, useState } from 'react';
import { Brush, CarFront, Check as Tick, Clock, Fuel, Gauge, KeyRound, Pencil, Plus, Trash2, TriangleAlert, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import type { BackSums, Handover, Rental } from '../../services/rentalsService';
import { usePermissions } from '../../hooks/usePermissions';
import { cn } from '../ui/utils';
import { StateError, StateLoading } from '../vehicles/maintenance-logging/maintLook';
import { JobPass, KmFuelStep, MarkList, NextPhoto, partAt, PhotosStep, PicButton, Waiting, WherePick } from './CarCheckSteps';
import { endCheck, send, SIDES, SIDE_NAME, sixTaken, useCheck, type Damage, type Draft, type Pic, type Side } from './checkStore';
import { JobFrame } from './JobFrame';
import { SavedPhoto, btn, Busy, Choices, headingFont, Initials, MoneyField, Note, Pass, Problem, ReasonField, Row, RSheet, smallBtn, StatusChip, Tag, TextField, WhenField } from './rentalLook';
import { dayText, initials, minorOf, money, rNumber, timeText, typedOf, whenText } from './rentalTime';
import { useLater, useRental, useSave } from './rentalUse';

const STEPS = ['Time', 'Photos', 'Km and fuel', 'Compare', 'Charges', 'Where next'];
const NAMES = { late: 'Late', km: 'Extra km', fuel: 'Fuel' } as const;

export function TakeBack({ rental: r, onClose, onDone }: { rental: Rental; onClose: () => void; onDone: (next: 'ready' | 'clean' | 'shop') => void }) {
  const { can } = usePermissions();
  const job = useCheck(r, r.car.id, 'in'), c = job.check;
  const went = r.handovers.find((h) => h.kind === 'out' && h.doneAt && !h.undoneAt && h.car.id === r.car.id);
  const { save, busy, error, clearError } = useSave('take_back');
  const [sending, setSending] = useState(false), [side, setSide] = useState<Side>('front'), [damage, setDamage] = useState<Damage | 'new' | null>(null), [lower, setLower] = useState<BackSums['charges'][number] | null>(null);
  const at = c?.draft.at ?? null, km = c?.km ? Number(c.km) : null;
  const ask = useLater(JSON.stringify({ id: r.id, at, km, fuelEighths: c?.fuel ?? null }), 300);
  const numbers = Boolean(c?.km) && c?.fuel !== null && km! >= (went?.km ?? 0);
  const sums = useRental('back_sums', { ...JSON.parse(ask), at: at ?? new Date(Math.floor(Date.now() / 300_000) * 300_000).toISOString() }, { on: Boolean(c) && numbers, keep: true });
  // The server found the km too high for the days: back to that step to say it is right.
  const change = job.change;
  useEffect(() => { if (error?.code === 'km_high') { change({ step: 3 }); clearError(); } }, [error, change, clearError]);
  const [now] = useState(() => new Date().toISOString());
  if (!c) return <StateLoading label="Opening the take back" />;
  const setDraft = (d: Partial<Draft>) => job.change((x) => ({ draft: { ...x.draft, ...d } }));
  const step = Math.min(6, c.step), shown = at ?? now, late = Date.parse(shown) > Date.parse(r.dueAt) + r.freeMinutes * 60_000;
  const timeOk = !at || (Date.parse(at) <= Date.now() + 60_000 && Date.parse(at) > Date.parse(r.outAt ?? r.startAt) && (Date.now() - Date.parse(at) < 15 * 60_000 || Boolean(c.draft.timeReason?.trim())));
  const high = (sums.data?.kmADay ?? 0) > 1500;
  const changed = c.draft.changed ?? {}, worked = sums.data?.charges ?? [], money_ = can('rentals.money');
  const minorNow = (x: BackSums['charges'][number]) => { const v = changed[x.kind]; return v && v.amountMinor < x.amountMinor ? v.amountMinor : x.amountMinor; };
  const total = worked.reduce((a, x) => a + minorNow(x), 0) + c.damage.reduce((a, d) => a + (d.come ? 0 : minorOf(d.amount) ?? 0), 0);
  const ready: Record<number, boolean> = { 1: timeOk, 2: sixTaken(c), 3: numbers && (!high || Boolean(c.draft.kmIsRight)), 4: true, 5: true, 6: Boolean(c.draft.nextUse) };
  const canOpen = (n: number) => Array.from({ length: n - 1 }, (_, i) => ready[i + 1]).every(Boolean);
  const to = (n: number) => { clearError(); job.change({ step: n }); };
  const finish = async () => {
    setSending(true);
    const sent = await send(job.key);
    setSending(false);
    if (!sent) return;
    const live = Object.fromEntries(worked.filter((x) => changed[x.kind] && changed[x.kind]!.amountMinor < x.amountMinor).map((x) => [x.kind, changed[x.kind]]));
    const out = await save({
      id: r.id, version: r.version, ...(at ? { at, timeReason: c.draft.timeReason ?? '' } : {}), nextUse: c.draft.nextUse, ...(c.draft.kmIsRight ? { kmIsRight: true } : {}), ...(Object.keys(live).length ? { changed: live } : {}),
      damage: c.damage.map((d) => ({ note: d.note, place: d.place, files: [d.pic.file], ...(d.come ? { costToCome: true, amountMinor: 0 } : { amountMinor: minorOf(d.amount) ?? 0 }) })),
    });
    if (!out) return;
    const next = c.draft.nextUse!;
    void endCheck(job.key);
    toast.success(`${r.car.plate ?? 'The car'} is back.`);
    onDone(next);
  };
  const next = step === 2 && !ready[2] ? <NextPhoto check={c} change={job.change} />
    : step < 6 ? <button type="button" className={btn.primary} disabled={!ready[step]} onClick={() => to(step + 1)}>Next</button>
      : <button type="button" className={btn.primary} disabled={busy || sending || !canOpen(6) || !ready[6]} onClick={() => void finish()}><Busy on={busy || sending}><KeyRound className="h-5 w-5" aria-hidden />Take back car</Busy></button>;
  const pass = <Pass car={r.car} chip={<StatusChip status={r.overdue ? 'overdue' : 'out'} />} startAt={r.outAt ?? r.startAt} dueAt={r.dueAt} days={r.days}><div className="flex items-center gap-3"><Initials className="h-10 w-10">{initials(r.renter.name)}</Initials><span className="text-[16px] font-bold">{r.renter.name}<span className="block text-[13px] font-normal text-[#475569]">{rNumber(r.number)}</span></span></div></Pass>;
  return (
    <>
      <JobFrame title="Take back" testId="take-back" steps={STEPS} step={step} canOpen={canOpen} onStep={to} onClose={onClose} back={step > 1 ? () => to(step - 1) : undefined} next={next} pass={pass} under={step === 1 ? <JobPass rental={r} due /> : null} extra={step === 5 ? <Row label="Extra charges" big>{money(total)}</Row> : null}>
        <Waiting on={job.waiting} problem={job.problem?.message} />
        {step === 1 ? (
          <div className="space-y-4">
            <h2 className="text-[20px] font-bold leading-7" style={headingFont}>Back when?</h2>
            <div className="space-y-2 rounded-[20px] border border-[#eef0f6] bg-white p-6 text-center">
              <div className="text-[15px] text-[#475569]">{dayText(shown)}</div><div className="text-[36px] font-extrabold leading-[44px] tabular-nums" style={headingFont}>{timeText(shown)}</div>
              {late ? <Tag tone="rose" icon={Clock}>Late: due {whenText(r.dueAt)}</Tag> : <Tag tone="emerald" icon={Tick}>On time</Tag>}
            </div>
            {at === null ? <button type="button" className={cn(btn.secondary, 'w-full')} onClick={() => setDraft({ at: new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString() })}><Clock className="h-5 w-5" aria-hidden />It came back earlier</button> : (
              <><WhenField label="It came back" value={at} onChange={(v) => setDraft({ at: v })} error={Date.parse(at) > Date.now() + 60_000 ? "The return can't be after now." : Date.parse(at) <= Date.parse(r.outAt ?? r.startAt) ? 'The return has to be after the hand over.' : null} />
                <ReasonField label="Why the earlier time?" value={c.draft.timeReason ?? ''} onChange={(v) => setDraft({ timeReason: v })} picks={['Keys dropped off', 'Added late']} />
                <button type="button" className={smallBtn} onClick={() => setDraft({ at: null, timeReason: '' })}>It came back now</button></>
            )}
          </div>
        ) : step === 2 ? <PhotosStep check={c} change={job.change} />
          : step === 3 ? (
            <><h2 className="text-[20px] font-bold leading-7" style={headingFont}>Km and fuel</h2><KmFuelStep check={c} change={(x) => job.change((y) => ({ ...(typeof x === 'function' ? x(y) : x), draft: { ...y.draft, kmIsRight: false } }))} was={{ km: went?.km ?? null, fuel: went?.fuelEighths ?? null }} />
              {numbers && high ? <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-[#fef3c7] p-4 text-[14px] text-[#92400e]"><input type="checkbox" checked={Boolean(c.draft.kmIsRight)} onChange={(e) => setDraft({ kmIsRight: e.target.checked })} className="mt-0.5 h-5 w-5 shrink-0 accent-[#92400e]" /><span><strong className="block">{(km! - (went?.km ?? 0)).toLocaleString('en-US')} km is more than 1,500 a day</strong>I looked again and it is right</span></label> : null}</>
          ) : step === 4 ? (
            <div className="space-y-4">
              <div role="tablist" aria-label="Side" className="flex gap-1 overflow-x-auto rounded-2xl bg-[#eef0fb] p-1 [scrollbar-width:none]">{SIDES.map((s) => <button key={s} type="button" role="tab" aria-selected={side === s} onClick={() => setSide(s)} className={cn('min-h-12 flex-1 whitespace-nowrap rounded-xl px-1.5 text-[13px] font-semibold md:min-h-11 md:px-3 md:text-[14px]', side === s ? 'bg-white text-[#3730a3] shadow-sm' : 'text-[#475569]')}>{s === 'dashboard' ? 'Dash' : SIDE_NAME[s]}</button>)}</div>
              <div className="grid gap-3 md:grid-cols-2"><SidePhoto label={`Pickup, ${dayText(went?.at ?? r.startAt)}`} url={photoOf(went, side)} /><SidePhoto label="Return" url={c.photos[side]?.url} /></div>
              {c.marks.length ? <details className="rounded-[20px] border border-[#e2e6f0] bg-white px-4 py-1"><summary className="flex min-h-12 cursor-pointer items-center text-[15px] font-semibold">Marks from before ({c.marks.filter((m) => m.old).length})</summary><div className="pb-3"><MarkList marks={c.marks.filter((m) => m.old)} /></div></details> : null}
              <h3 className="text-[18px] font-bold" style={headingFont}>New damage</h3>
              {c.damage.length ? <ul className="space-y-2">{c.damage.map((d) => <li key={d.id}><button type="button" onClick={() => setDamage(d)} className="flex w-full items-center gap-3 rounded-2xl border border-[#e2e6f0] bg-white p-3 text-left"><span className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-[#f1f3fb]">{d.pic.url ? <img src={d.pic.url} alt="" className="h-full w-full object-cover" /> : null}</span><span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">{d.note}, {d.place.toLowerCase()}</span><span className="text-[14px] text-[#475569]">{d.come ? 'Cost to come' : money(minorOf(d.amount))}</span></span><Pencil className="h-4 w-4" aria-hidden /></button></li>)}</ul> : <p className="text-[15px] text-[#475569]">None.</p>}
              <button type="button" className={cn(btn.secondary, 'w-full')} onClick={() => setDamage('new')}><Plus className="h-5 w-5" aria-hidden />Add new damage</button>
            </div>
          ) : step === 5 ? (
            <div className="space-y-4">
              <h2 className="text-[20px] font-bold leading-7" style={headingFont}>Extra charges</h2>
              {sums.isError ? <><StateError title="The charges didn't load" message={sums.error.message} onRetry={() => void sums.refetch()} /><Note tone="amber">You can carry on. They are worked out when the car is taken back.</Note></> : !sums.data ? <StateLoading label="Working it out" /> : (
                <ul className="rounded-[20px] border border-[#eef0f6] bg-white px-4">
                  {worked.map((x) => {
                    const Icon = { late: Clock, km: Gauge, fuel: Fuel }[x.kind], v = minorNow(x);
                    return <li key={x.kind} className="flex items-center gap-3 border-b border-[#f1f3f9] py-3 last:border-b-0"><span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef0ff] text-[#4338ca]"><Icon className="h-5 w-5" /></span><span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">{NAMES[x.kind]}</span><span className={cn('block text-[13px]', x.missing ? 'font-semibold text-[#92400e]' : 'text-[#475569]')}>{x.sum}</span>{v !== x.amountMinor ? <span className="block text-[13px] text-[#475569]">Was {money(x.amountMinor)}: {changed[x.kind]?.reason}</span> : null}</span><span className="text-[15px] font-bold tabular-nums">{money(v)}</span>{x.amountMinor > 0 && money_ ? <button type="button" aria-label={`Lower ${NAMES[x.kind]}`} className={cn(smallBtn, '!w-12 !px-0')} onClick={() => setLower(x)}><Pencil className="h-4 w-4" aria-hidden /></button> : null}</li>;
                  })}
                  {c.damage.map((d) => <li key={d.id} className="flex items-center gap-3 border-b border-[#f1f3f9] py-3 last:border-b-0"><span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#ffe4e6] text-[#be123c]"><CarFront className="h-5 w-5" /></span><span className="min-w-0 flex-1 text-[15px] font-bold">Damage, {d.place.toLowerCase()}<span className="block text-[13px] font-normal text-[#475569]">{d.note}</span></span><span className="text-[15px] font-bold tabular-nums">{d.come ? 'To come' : money(minorOf(d.amount))}</span><button type="button" aria-label={`Change damage, ${d.place}`} className={cn(smallBtn, '!w-12 !px-0')} onClick={() => setDamage(d)}><Pencil className="h-4 w-4" aria-hidden /></button></li>)}
                  {r.charges.filter((x) => ['toll', 'ticket'].includes(x.kind) && !x.undone && !x.undoes).length ? <li className="py-3"><Note tone="violet">Tolls and tickets are already on the bill.</Note></li> : null}
                </ul>
              )}
              <p className="text-[13px] text-[#475569]">Tickets, cleaning and other charges can be added after, on the rental.</p>
            </div>
          ) : (
            <div className="space-y-4">
              <h2 className="text-[20px] font-bold leading-7" style={headingFont}>Where does the car go next?</h2>
              <Choices big hideLabel columns={1} label="Where next" value={c.draft.nextUse ?? null} onChange={(nextUse) => setDraft({ nextUse })} items={[{ id: 'ready', name: 'Ready to rent', icon: KeyRound, look: 'bg-[#d1fae5] text-[#047857]' }, { id: 'clean', name: 'Needs cleaning', icon: Brush, look: 'bg-[#e0f2fe] text-[#0369a1]' }, { id: 'shop', name: 'To the shop', icon: Wrench, look: 'bg-[#fef3c7] text-[#92400e]' }]} />
              <Problem fail={error} onRetry={() => void finish()} />
            </div>
          )}
      </JobFrame>
      {damage ? <DamageSheet damage={damage === 'new' ? null : damage} money={money_} onClose={() => setDamage(null)} onRemove={(id) => { job.change((x) => ({ damage: x.damage.filter((d) => d.id !== id), marks: x.marks.filter((m) => m.id !== id) })); setDamage(null); }}
        onSave={(d) => { job.change((x) => ({ damage: x.damage.some((y) => y.id === d.id) ? x.damage.map((y) => (y.id === d.id ? d : y)) : [...x.damage, d], marks: [...x.marks.filter((m) => m.id !== d.id), { id: d.id, x: d.x, y: d.y, note: d.note, pic: d.pic }] })); setDamage(null); }} /> : null}
      {lower ? <LowerSheet name={NAMES[lower.kind]} was={lower.amountMinor} now={changed[lower.kind]} onClose={() => setLower(null)} onSave={(v) => { const { [lower.kind]: _, ...rest } = changed; setDraft({ changed: v ? { ...rest, [lower.kind]: v } : rest }); setLower(null); }} /> : null}
    </>
  );
}
const photoOf = (h: Handover | undefined, s: Side) => h?.photos.find((p) => p.side === s)?.fileUrl;
const SidePhoto = ({ label, url }: { label: string; url?: string }) => <figure><figcaption className="mb-1.5 text-[14px] font-semibold text-[#334155]">{label}</figcaption>{url ? <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open: ${label}`} className="block aspect-[16/10] overflow-hidden rounded-[20px] bg-[#f1f3fb]"><SavedPhoto src={url} alt={label} className="h-full w-full object-cover" /></a> : <span className="flex aspect-[16/10] items-center justify-center rounded-[20px] bg-[#f1f3fb] text-[14px] text-[#475569]">No photo</span>}</figure>;

function DamageSheet({ damage: d, money: canMoney, onSave, onRemove, onClose }: { damage: Damage | null; money: boolean; onSave: (d: Damage) => void; onRemove: (id: string) => void; onClose: () => void }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(d), [note, setNote] = useState(d?.note ?? ''), [pic, setPic] = useState<Pic | null>(d?.pic ?? null), [come, setCome] = useState(d?.come ?? !canMoney), [amount, setAmount] = useState(d?.amount ?? '');
  const minor = minorOf(amount) ?? 0;
  return (
    <RSheet title="New damage" icon={TriangleAlert} tone="rose" onClose={onClose} testId="damage-sheet"
      footer={<>{d ? <button type="button" className={cn(btn.secondary, '!text-[#be123c]')} onClick={() => onRemove(d.id)}><Trash2 className="h-5 w-5" aria-hidden />Take off</button> : <button type="button" className={btn.secondary} onClick={onClose}>Cancel</button>}<button type="button" className={btn.primary} disabled={!at || !note.trim() || !pic || (!come && minor <= 0)} onClick={() => onSave({ id: d?.id ?? crypto.randomUUID(), x: at!.x, y: at!.y, place: partAt(at!.x, at!.y), note: note.trim(), pic: pic!, come, amount: come ? '' : typedOf(minor) })}>Save damage</button></>}>
      <PicButton pic={pic} onPic={setPic} label="Photo of the damage" />
      <WherePick at={at} onPick={(x, y) => setAt({ x, y })} />
      <TextField label="What is it?" value={note} onChange={setNote} maxLength={120} />
      {canMoney ? <Choices label="Cost" value={come ? 'come' : 'now'} onChange={(v) => setCome(v === 'come')} items={[{ id: 'now', name: 'Cost now' }, { id: 'come', name: 'Cost to come' }]} /> : <Note tone="amber">Someone who handles money adds the cost later.</Note>}
      {come ? null : <MoneyField label="Cost" value={amount} onChange={setAmount} />}
    </RSheet>
  );
}
function LowerSheet({ name, was, now, onSave, onClose }: { name: string; was: number; now?: { amountMinor: number; reason: string }; onSave: (v: { amountMinor: number; reason: string } | null) => void; onClose: () => void }) {
  const [amount, setAmount] = useState(typedOf(now?.amountMinor ?? was)), [reason, setReason] = useState(now?.reason ?? '');
  const minor = minorOf(amount);
  return (
    <RSheet title={`Lower ${name.toLowerCase()}`} icon={Pencil} about={`Worked out: ${money(was)}`} onClose={onClose} footer={<>{now ? <button type="button" className={btn.secondary} onClick={() => onSave(null)}>Put it back</button> : <button type="button" className={btn.secondary} onClick={onClose}>Cancel</button>}<button type="button" className={btn.primary} disabled={minor === null || minor >= was || !reason.trim()} onClick={() => onSave({ amountMinor: minor!, reason: reason.trim() })}>Save</button></>}>
      <MoneyField label="Charge instead" value={amount} onChange={setAmount} error={(minor ?? 0) > was ? 'It can be lowered, not raised.' : null} />
      <button type="button" className={smallBtn} onClick={() => setAmount('0')}>Charge nothing</button>
      <ReasonField value={reason} onChange={setReason} picks={['Agreed with the renter', 'Our mistake', 'Good customer']} />
    </RSheet>
  );
}
