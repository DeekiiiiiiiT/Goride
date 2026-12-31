import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { useOnline } from '../lib/device';
import { dayOf, money, time } from '../lib/format';
import { agreedJobs, atTime, billOf, CANCEL, carName, jobIcon, midTime, NO, NOT_DONE, orderNo, PAID, readyBody, shortTime, type Job, type PaidHow, type Said } from '../lib/jobs';
import { useJob, useJobTimes } from '../lib/queries';
import { fee, serviceIcon } from '../lib/services';
import { useBusiness, useSave } from '../lib/session';
import { Badge, Button, Chips, cx, Field, Icon, IconTile, MoneyField, Notice, RoundButton, Segments } from '../ui/kit';
import { Sheet, useToast } from '../ui/overlay';
import { LoadFailed, Loading } from '../ui/states';

type P = { id: string; onClose: () => void };
export type Step = 'yes' | 'no' | 'time' | 'arrived' | 'start' | 'ready' | 'not-ready' | 'paid' | 'didnt-come' | 'cancel';
/** One step of a job. The same tap again after a lost answer has the same key, so it counts once. */
export function useStep(id: string, step: Step, done: (body: unknown) => void) {
  const { path } = useBusiness();
  return useSave<unknown>((body, key) => api(path(`/orders/${id}/${step}`), { method: 'POST', key, body: body ?? {} }), (_r, body) => done(body));
}
/** A button without a sheet: what went wrong is said in a pop-up. */
export function useQuickStep(id: string, step: Step, said: string) {
  const toast = useToast(); const s = useStep(id, step, () => toast(said));
  useEffect(() => { if (s.error) toast(s.error.message, true); }, [s.error]); // eslint-disable-line react-hooks/exhaustive-deps
  return s;
}
/** The job a sheet is about, or what to show until it's here. `ok`: it can still be done. */
function useSheetJob({ id, onClose }: P, title: string, ok: (o: Job) => boolean, busy: boolean) {
  const q = useJob(id); const o = q.data?.order; const was = useRef<Job | null>(null); if (o && ok(o)) was.current = o;
  // While it's being saved the sheet stays as it is.
  const show = o && (ok(o) || busy) ? (ok(o) ? o : was.current) : null;
  const instead = show ? null : <Sheet title={title} onClose={onClose} footer={o ? <Button look="primary" onClick={onClose}>OK</Button> : undefined}>{o ? <p>This job has moved on.</p> : q.isError ? <LoadFailed what="this job" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={2} />}</Sheet>;
  return { o: show, instead };
}
const Car = ({ o, children }: { o: Job; children?: ReactNode }) => <div className="flex items-center gap-3"><IconTile name={jobIcon(o)} /><span className="min-w-0 flex-1"><span className="block break-words font-semibold">{carName(o.car)}</span><span className="block text-[14px] text-muted">{children ?? atTime(o.comeAt)}</span></span></div>;
const Bad = ({ s }: { s: { error: { message: string } | null } }) => (s.error ? <Notice look="out">{s.error.message}</Notice> : null);

/** One tap sends it: why not, or why it's cancelled. */
function Reasons({ all, step, title, icon, danger, said, ...p }: P & { all: { reason: string; name: string; icon: string }[]; step: 'no' | 'cancel'; title: string; icon?: string; danger?: boolean; said: string }) {
  const { canSave } = useBusiness(); const toast = useToast(); const [why, setWhy] = useState(''); const send = useStep(p.id, step, () => { p.onClose(); toast(said); });
  const { o, instead } = useSheetJob(p, title, (x) => x.state === (step === 'no' ? 'asked' : 'accepted'), send.busy);
  if (!o) return instead;
  return (
    <Sheet title={title} icon={icon} danger={danger} onClose={p.onClose}>
      <Car o={o} />
      <div className="grid gap-3 pb-2 md:grid-cols-2">{all.map((r) => { const on = send.busy && why === r.reason; return (
        <button key={r.reason} type="button" disabled={!canSave || send.busy} aria-busy={on || undefined} onClick={() => { setWhy(r.reason); void send.run({ reason: r.reason }); }} className="flex min-h-16 items-center gap-3 rounded-card border border-control bg-surface px-3 py-2.5 text-left text-[16px] font-medium hover:border-primary disabled:opacity-45">
          <Icon name={on ? 'progress_activity' : r.icon} size={24} className={cx('text-primary', on && '[animation:spin_1s_linear_infinite]')} />{r.name}</button>); })}</div>
      {!canSave ? <Notice icon="wifi_off">Connect to answer.</Notice> : null}<Bad s={send} />
    </Sheet>
  );
}
/** P8 */
export const JobNoSheet = (p: P) => <Reasons {...p} all={NO} step="no" title="Why not?" said="The customer was told" />;
/** P14 */
export const JobCancelSheet = (p: P) => <Reasons {...p} all={CANCEL} step="cancel" title="Cancel this job?" icon="event_busy" danger said="Cancelled. The customer was told" />;

/** P7: another time, as the customer picks one. The shop can go over its own cars an hour. */
export function JobTimeSheet(p: P) {
  const { canSave } = useBusiness(); const toast = useToast(); const [day_, setDay] = useState<string | null>(null); const [at, setAt] = useState<string | null>(null);
  const send = useStep(p.id, 'time', () => { p.onClose(); toast('Offered. The customer was told'); }); const { o, instead } = useSheetJob(p, 'Another time', (x) => x.state === 'asked' || (x.state === 'accepted' && !x.offer), send.busy);
  const q = useJobTimes(o?.shopId ?? null, day_); const t = q.data;
  if (!o) return instead;
  const times = t?.times.filter((x) => Date.parse(x.at) !== Date.parse(o.comeAt)) ?? []; const picked = times.find((x) => x.at === at) ?? null;
  return (
    <Sheet title="Another time" onClose={p.onClose} onSubmit={() => { if (picked && canSave) void send.run({ at: picked.at, ...(picked.free ? {} : { over: true }) }); }} footer={<Button look="primary" type="submit" busy={send.busy} disabled={!canSave || !picked}>{picked ? `Offer ${shortTime(picked.at)}` : 'Pick a time'}</Button>}>
      <p className="flex items-center gap-2 text-[14px] text-muted"><Icon name="schedule" size={18} />{o.state === 'asked' ? 'They asked for' : 'Booked for'} {midTime(o.comeAt)}</p>
      {!t ? (q.isError ? <LoadFailed what="the times" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={2} />) : <>
        <div role="group" aria-label="Day" className="no-bar -mx-4 flex shrink-0 gap-2 overflow-x-auto px-4 md:-mx-6 md:px-6">{t.days.map((d) => { const on = d.day === (day_ ?? t.day); return (
          <button key={d.day} type="button" aria-pressed={on} aria-label={dayOf(d.day)} disabled={!d.open} onClick={() => { setDay(d.day); setAt(null); }} className={cx('flex min-h-16 w-[68px] shrink-0 flex-col items-center justify-center rounded-xl border disabled:border-line disabled:opacity-40', on ? 'border-primary bg-primary/15' : 'border-control bg-surface hover:border-primary')}><span className="text-[13px] text-muted">{dayOf(d.day).slice(0, 3)}</span><span className="num text-[18px] font-bold">{Number(d.day.slice(8))}</span></button>); })}</div>
        {q.isPlaceholderData ? <Loading rows={2} /> : times.length ? <div role="group" aria-label="Time" className="grid grid-cols-3 gap-2">{times.map((x) => { const on = x.at === at; return (
          <button key={x.at} type="button" aria-pressed={on} onClick={() => setAt(x.at)} className={cx('num flex min-h-[52px] flex-col items-center justify-center rounded-xl border text-[15px] font-medium', on ? 'border-primary bg-primary text-on-primary' : 'border-control bg-surface hover:border-primary', !x.free && !on && 'text-muted')}>{time(x.at)}{x.free ? null : <span className={cx('text-[12px] font-normal', on ? '' : 'text-warning')}>Full</span>}</button>); })}</div>
          : <p className="py-4 text-center text-muted">No times left on this day.</p>}
      </>}
      {picked && !picked.free ? <Notice icon="group">That hour is full. You can still offer it.</Notice> : null}<Bad s={send} />
    </Sheet>
  );
}

/** P9: is it the right car? */
export function JobInSheet(p: P) {
  const { canSave } = useBusiness(); const toast = useToast(); const [km, setKm] = useState(''); const [bad, setBad] = useState('');
  const send = useStep(p.id, 'arrived', () => { p.onClose(); toast('Checked in'); }); const { o, instead } = useSheetJob(p, 'Car is here', (x) => x.state === 'accepted', send.busy);
  if (!o) return instead;
  const go = () => { const n = km.trim() === '' ? null : Number(km); const e = n !== null && n > 5_000_000 ? 'Check the odometer' : ''; setBad(e); if (!e && canSave) void send.run({ odometer: n }); };
  return (
    <Sheet title="Car is here" onClose={p.onClose} onSubmit={go} footer={<Button look="primary" type="submit" icon="check" busy={send.busy} disabled={!canSave}>Check in</Button>}>
      <div className="card card-hero flex flex-col items-center gap-3 p-5 text-center"><span className="grid h-12 w-12 place-items-center rounded-full border border-line bg-raised text-primary"><Icon name="directions_car" size={26} /></span><span className="break-words text-[22px] font-bold">{carName(o.car)}</span>
        {o.plate ? <span className="num rounded-xl border-2 border-primary bg-canvas px-6 py-2 text-[34px] font-bold leading-none tracking-wide text-primary">{o.plate}</span> : null}<span className="text-[14px] text-muted">{[o.customer, `Order ${orderNo(o.code)}`].filter(Boolean).join(', ')}</span></div>
      <Field label="Odometer" error={bad || send.error?.fieldErrors?.odometer}>{(f) => <span className="relative block"><input {...f} className="field pr-12" inputMode="numeric" placeholder="Optional" maxLength={7} value={km} onChange={(e) => { setKm(e.target.value.replace(/\D/g, '')); setBad(''); }} /><span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted">km</span></span>}</Field>
      {send.error && !send.error.fieldErrors?.odometer ? <Bad s={send} /> : null}
    </Sheet>
  );
}

/** P12: what was done, and the bill. */
export function JobReadySheet(p: P) {
  const online = useOnline(); const toast = useToast(); const [said, setSaid] = useState<Record<string, Said>>({}); const [errors, setErrors] = useState<Record<string, string>>({}); const [editing, setEditing] = useState<string | null>(null);
  const send = useStep(p.id, 'ready', () => { p.onClose(); toast('Car is ready. The customer was told'); }); const { o, instead } = useSheetJob(p, 'What was done?', (x) => x.state === 'at_shop' || x.state === 'working', send.busy);
  if (!o) return instead;
  const jobs = agreedJobs(o); const of = (id: string): Said => said[id] ?? { done: true, why: null, price: '' }; const all = Object.fromEntries(jobs.map((j) => [j.id, of(j.id)])); const bill = billOf(o, all);
  const set = (id: string, s: Partial<Said>) => { setSaid({ ...said, [id]: { ...of(id), ...s } }); setErrors({}); };
  const go = () => { const r = readyBody(o, all); setErrors(r.errors);
    // A wrong price says so inside its own box: that one is opened.
    const wrong = jobs.find((j) => r.errors[j.id] && of(j.id).done); if (wrong) setEditing(wrong.id);
    if (r.jobs && online) void send.run({ jobs: r.jobs }); };
  return (
    <Sheet title={jobs.length ? 'What was done?' : 'Car is ready?'} wide onClose={p.onClose} onSubmit={go} footer={<Button look="primary" type="submit" icon="check" busy={send.busy} disabled={!online}>Car is ready</Button>}>
      {jobs.length ? <ul className="flex flex-col gap-3">{jobs.map((j) => { const s = of(j.id); const lower = s.price.trim() !== '' && Number(s.price) !== j.price; return (
        <li key={j.id} data-job={j.kind} className={cx('card flex flex-col gap-3 p-3', !s.done && '!border-warning/60')}>
          <div className="flex items-center gap-3"><IconTile name={serviceIcon(j.kind)} /><span className="min-w-0 flex-1"><span className="block break-words font-semibold">{j.words}</span><span className="num block text-[15px]">{!s.done ? <span className="text-muted">Not on the bill</span> : lower ? <><s className="text-muted">{money(j.price)}</s> {money(Number(s.price))}</> : fee(j.price)}</span></span>
            {s.done && j.price > 0 ? <RoundButton icon="edit" label={`Lower the price of ${j.words}`} onClick={() => setEditing(editing === j.id ? null : j.id)} /> : null}</div>
          <Segments label={`${j.words}: done?`} value={s.done ? 'yes' : 'no'} options={[{ value: 'yes', label: 'Done' }, { value: 'no', label: 'Not done' }]} onChange={(v) => set(j.id, { done: v === 'yes' })} />
          {editing === j.id && s.done ? <MoneyField label="Charge less" value={s.price} placeholder={String(j.price)} error={errors[j.id]} onValue={(price) => set(j.id, { price })} /> : null}
          {s.done ? null : <><Chips label="Why not?" value={s.why} options={NOT_DONE} onChange={(why) => set(j.id, { why })} />{errors[j.id] ? <p role="alert" className="flex items-center gap-1.5 text-[13px] text-danger"><Icon name="error" size={16} />{errors[j.id]}</p> : null}</>}
        </li>); })}</ul> : <Car o={o}>{o.fee ? 'Only the checking fee' : 'Nothing to pay'}</Car>}
      <div className="flex flex-col gap-2 border-t border-line pt-3">
        {o.fee !== null ? <div className="flex flex-wrap items-center justify-between gap-2"><span className="flex flex-wrap items-center gap-2">Checking fee{bill.feeOff ? <Badge look="ok">Off, you fixed it</Badge> : null}</span><span className="num">{bill.feeOff ? fee(0) : fee(o.fee)}</span></div> : null}
        <div className="flex items-baseline justify-between gap-3"><span className="text-[16px] font-semibold">Bill</span><span data-bill className="num text-[30px] font-bold leading-tight">{money(bill.total)}</span></div>
      </div>
      <Bad s={send} />
    </Sheet>
  );
}

/** P13: how they paid. One tap finishes. */
export function JobPaidSheet(p: P) {
  const online = useOnline(); const toast = useToast(); const [how, setHow] = useState<PaidHow | null>(null);
  const send = useStep(p.id, 'paid', () => { p.onClose(); toast('Finished'); }); const { o, instead } = useSheetJob(p, 'Paid and collected', (x) => x.state === 'ready', send.busy);
  if (!o) return instead;
  return (
    <Sheet title="Paid and collected" onClose={p.onClose}>
      <div className="text-center"><span className="block text-muted">{carName(o.car)}</span><span className="num block text-[40px] font-bold leading-tight text-success">{money(o.bill)}</span></div>
      <div className="grid grid-cols-2 gap-3 pb-2">{PAID.map((x) => { const on = send.busy && how === x.how; return (
        <button key={x.how} type="button" disabled={!online || send.busy} aria-busy={on || undefined} onClick={() => { setHow(x.how); void send.run({ how: x.how }); }} className="flex min-h-[92px] flex-col items-center justify-center gap-2 rounded-card border border-control bg-surface text-[16px] font-medium hover:border-primary disabled:opacity-45"><Icon name={on ? 'progress_activity' : x.icon} size={26} className={cx('text-primary', on && '[animation:spin_1s_linear_infinite]')} />{x.name}</button>); })}</div>
      {!online ? <Notice icon="wifi_off">Connect to finish.</Notice> : null}<Bad s={send} />
    </Sheet>
  );
}
