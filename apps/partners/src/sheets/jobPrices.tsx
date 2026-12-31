import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { newKey } from '../lib/api';
import { usePhone } from '../lib/device';
import { draftKey, useDraft } from '../lib/drafts';
import { MOST_JOB_PHOTOS, useJobPhotos } from '../lib/jobPhotos';
import { agreedJobs, areaOf, CONDITION, MOST_PRICES, openList, priceErrors, URGENCY, type Job, type OrderPhoto, type PriceDraft } from '../lib/jobs';
import { useJob, useJobKinds } from '../lib/queries';
import { fee, serviceIcon } from '../lib/services';
import { useBusiness } from '../lib/session';
import { Button, Chips, cx, Icon, MoneyField, Notice, RoundButton, SelectField, Spinner, TextField } from '../ui/kit';
import { Menu, Sheet, useToast } from '../ui/overlay';
import { PickFiles } from '../ui/photos';
import { LoadFailed, Loading } from '../ui/states';

export function usePriceDraft(order: string) { const { me, business } = useBusiness(); return useDraft<PriceDraft[]>(draftKey(me.id, business.id, `prices-${order}`), () => []); }
const FROM_AREA: Record<string, string> = { ac: 'ac_gas', lights: 'lights_wipers', tyres: 'tyre_repair', gearbox: 'gearbox_oil', wont_start: 'battery', warning_light: 'computer_check' };
type P = { id: string; onClose: () => void };

/** P11: one job and its price. */
export function JobPriceSheet({ id, job, onClose }: P & { job?: string }) {
  const q = useJob(id); const kinds = useJobKinds(); const o = q.data?.order; const all = kinds.data?.kinds; const title = job ? 'Change the price' : 'Add a job'; const bad = q.isError && !o ? q : kinds.isError && !all ? kinds : null;
  if (!o || !all) return <Sheet title={title} onClose={onClose}>{bad ? <LoadFailed what="this job" error={bad.error} retry={() => void bad.refetch()} /> : <Loading rows={3} />}</Sheet>;
  if ((o.state !== 'at_shop' && o.state !== 'working') || openList(o)) return <Sheet title={title} onClose={onClose} footer={<Button look="primary" onClick={onClose}>OK</Button>}><p>{openList(o) ? 'They have your prices now. Take them back to change one.' : 'This job has moved on.'}</p></Sheet>;
  return <OnePrice o={o} kinds={all} job={job} title={title} onClose={onClose} />;
}
function OnePrice({ o, kinds, job, title, onClose }: { o: Job; kinds: { kind: string; name: string }[]; job?: string; title: string; onClose: () => void }) {
  const phone = usePhone(); const toast = useToast(); const { canSave } = useBusiness(); const [list, setList] = usePriceDraft(o.id); const nameOf = (k: string) => kinds.find((x) => x.kind === k)?.name ?? '';
  // Starts on what they came for that has no price yet.
  const first = (have: PriceDraft[]): PriceDraft => {
    const asked = [...o.wants.map((w) => w.kind), ...(o.problem ? [FROM_AREA[o.problem.area] ?? o.problem.area] : [])]; const kind = asked.find((k) => kinds.some((x) => x.kind === k) && !have.some((d) => d.kind === k) && !o.jobs.some((j) => j.kind === k && j.list)) ?? '';
    return { key: newKey(), kind, words: nameOf(kind), price: '', part: '', work: '', condition: null, urgency: 'soon', instead: null, photos: [] };
  };
  const [d, setD] = useState<PriceDraft>(() => list.find((x) => x.key === job) ?? first(list)); const [errors, setErrors] = useState<Record<string, string>>({}); const [find, setFind] = useState<string | null>(null); const [more, setMore] = useState(() => !!(d.part || d.condition || d.instead || d.photos.length)); const top = useRef<HTMLDivElement>(null);
  const put = (n: Partial<PriceDraft>) => { setD((was) => ({ ...was, ...n })); setErrors({}); };
  const photos = useJobPhotos(o.id, MOST_JOB_PHOTOS - d.photos.length, (p) => setD((was) => ({ ...was, photos: [...was.photos, p] })), (m) => toast(m, true)); const take = useRef<HTMLInputElement>(null); const sending = photos.making || photos.going.some((g) => g.state === 'sending');
  const pick = (kind: string) => { const words = d.words.trim(); put({ kind, words: !words || words === nameOf(d.kind) ? nameOf(kind) : d.words }); setFind(null); };
  const save = (another: boolean) => {
    const e = priceErrors(d); setErrors(e); if (e.part || e.work) setMore(true); if (Object.keys(e).length) return;
    const next = list.some((x) => x.key === d.key) ? list.map((x) => (x.key === d.key ? d : x)) : [...list, d]; setList(next);
    if (!another) { onClose(); return; }
    photos.going.forEach((g) => photos.drop(g.key)); setD(first(next)); setMore(false); toast('Added'); top.current?.scrollIntoView({ block: 'nearest' });
  };
  const words = (find ?? '').trim().toLowerCase(); const shown = kinds.filter((k) => !words || k.name.toLowerCase().includes(words)); const chosen = kinds.find((k) => k.kind === d.kind); const row = chosen ? [chosen, ...kinds.filter((k) => k !== chosen)] : kinds;
  const free = agreedJobs(o).filter((j) => j.id === d.instead || !list.some((x) => x.key !== d.key && x.instead === j.id)); const full = !job && list.length >= MOST_PRICES - 1;
  const tile = (k: { kind: string; name: string }, wide?: boolean) => <button key={k.kind} type="button" aria-pressed={d.kind === k.kind} onClick={() => pick(k.kind)} className={cx('flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-card border px-2 py-2 text-center text-[13px] font-medium leading-tight', wide ? 'min-w-0' : 'w-[104px] shrink-0', d.kind === k.kind ? 'border-primary bg-primary/15' : 'border-control bg-surface hover:border-primary')}><Icon name={serviceIcon(k.kind)} size={24} className="text-primary" />{k.name}</button>;
  return (
    <Sheet title={title} wide onClose={onClose} onSubmit={() => save(false)} footer={<>{job || full ? null : <Button icon="add" disabled={sending} onClick={() => save(true)}>Add another</Button>}<Button look="primary" type="submit" busy={sending}>{job ? 'Save' : 'Add'}</Button></>}>
      <div ref={top} className="flex flex-col gap-2">
        {find === null ? <div role="group" aria-label="Kind of job" className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 md:-mx-6 md:px-6"><button type="button" onClick={() => setFind('')} className="flex min-h-[84px] w-[84px] shrink-0 flex-col items-center justify-center gap-1.5 rounded-card border border-control bg-raised text-[13px] font-medium hover:border-primary"><Icon name="search" size={24} className="text-primary" />Find</button>{row.map((k) => tile(k))}</div>
          : <><label className="relative block"><Icon name="search" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input type="search" aria-label="Find a kind of job" autoFocus maxLength={40} className="field !pl-10" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (shown.length) pick(shown[0].kind); } }} /></label>
            {shown.length ? <div role="group" aria-label="Kind of job" className="grid grid-cols-3 gap-2 md:grid-cols-5">{shown.map((k) => tile(k, true))}</div> : <p className="py-4 text-center text-muted">Nothing like that. Pick Other repair.</p>}</>}
        {errors.kind ? <p role="alert" className="flex items-center gap-1.5 text-[13px] text-danger"><Icon name="error" size={16} />{errors.kind}</p> : null}
      </div>
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_220px]">
        <TextField label="What you'll do" maxLength={120} value={d.words} error={errors.words} onChange={(e) => put({ words: e.target.value })} />
        <MoneyField label="Price" tip="The full price the customer pays, with tax." value={d.price} error={errors.price} className="!text-[22px] font-bold" onValue={(price) => put({ price })} />
      </div>
      <div role="group" aria-label="How urgent" className="grid grid-cols-3 gap-1 rounded-card border border-line p-1">{URGENCY.map((u) => { const on = d.urgency === u.value; return <button key={u.value} type="button" aria-pressed={on} onClick={() => put({ urgency: u.value })} className={cx('min-h-12 rounded-xl border px-1 text-[14px] font-medium leading-tight md:min-h-11', on ? (u.value === 'unsafe' ? 'border-danger-line bg-danger/15 text-ink' : 'border-primary bg-primary/15 text-ink') : 'border-transparent text-muted hover:text-ink')}>{u.label}</button>; })}</div>
      <section className="card flex shrink-0 flex-col px-3 md:px-4"><button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="flex min-h-14 items-center justify-between font-semibold">More<Icon name={more ? 'expand_less' : 'expand_more'} /></button>
        {more ? <div className="flex flex-col gap-4 pb-4">
          <div className="grid grid-cols-2 gap-3"><MoneyField label="Part" value={d.part} error={errors.part} onValue={(part) => put({ part })} /><MoneyField label="Work" value={d.work} error={errors.work} onValue={(work) => put({ work })} /></div>
          <Chips label="The part" value={d.condition} options={CONDITION} clearable onChange={(condition) => put({ condition })} />
          {free.length ? <SelectField label="Instead of" value={d.instead ?? ''} onChange={(e) => put({ instead: e.target.value || null })}><option value="">Nothing, it's extra</option>{free.map((j) => <option key={j.id} value={j.id}>{`${j.words}, ${fee(j.price)}`}</option>)}</SelectField> : null}
          <ul aria-label="Photos" className="flex flex-wrap gap-3">
            {d.photos.map((p, n) => <li key={p.id} className="relative"><Thumb src={p.thumb} /><RoundButton icon="close" label={`Remove photo ${n + 1}`} className="!absolute -right-5 -top-5 !border-0 !bg-transparent *:grid *:h-7 *:w-7 *:place-items-center *:rounded-full *:border *:border-control *:bg-canvas *:!text-[18px]" onClick={() => put({ photos: d.photos.filter((x) => x.id !== p.id) })} /></li>)}
            {photos.going.map((g) => <li key={g.key}>{g.state === 'sending' ? <span role="status" aria-label="Sending the photo" className="tile relative grid h-[76px] w-[76px] place-items-center overflow-hidden"><img src={g.thumb} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" /><span className="relative text-primary"><Spinner /></span></span>
              : <Menu label="Photo not sent" trigger={<button type="button" aria-label="Photo not sent. Try again or remove it" className="tile relative grid h-[76px] w-[76px] place-items-center overflow-hidden !border-danger-line text-danger"><img src={g.thumb} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" /><Icon name="error" className="relative" /></button>} items={[{ label: 'Try again', icon: 'refresh', onPick: () => photos.retry(g.key) }, { label: 'Remove', icon: 'close', onPick: () => photos.drop(g.key) }]} />}</li>)}
            {photos.room ? <PickFiles onFiles={(f) => void photos.add(f)}>{(choose) => <>{phone ? <li><input ref={take} type="file" accept="image/*" capture="environment" className="hidden" aria-hidden="true" tabIndex={-1} data-testid="photo-take" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void photos.add(f); }} /><AddPhoto icon="photo_camera" off={!canSave} onClick={() => take.current?.click()}>Take photo</AddPhoto></li> : null}<li><AddPhoto icon="add_a_photo" off={!canSave} onClick={choose}>{phone ? 'Pictures' : 'Photo'}</AddPhoto></li></>}</PickFiles> : null}
          </ul>
        </div> : null}
      </section>
    </Sheet>
  );
}
const AddPhoto = ({ icon, off, onClick, children }: { icon: string; off: boolean; onClick: () => void; children: string }) => <button type="button" disabled={off} onClick={onClick} className="grid h-[76px] w-[76px] place-items-center content-center gap-1 rounded-xl border border-dashed border-control text-[12px] text-ink hover:border-primary disabled:opacity-45"><Icon name={icon} className="text-primary" />{children}</button>;
export function Thumb({ src, className }: { src: string; className?: string }) { const [bad, setBad] = useState(false); return bad ? <span className={cx('tile grid h-[76px] w-[76px] place-items-center text-muted', className)}><Icon name="image" /></span> : <img src={src} alt="" loading="lazy" onError={() => setBad(true)} className={cx('h-[76px] w-[76px] rounded-xl border border-line object-cover', className)} />; }

/** Photos of the problem, or of one job, over the whole page. */
export function JobPhotosSheet({ id, job, at = 0, onClose }: P & { job?: string; at?: number }) {
  const q = useJob(id); const o = q.data?.order; const line = job ? o?.lists?.flatMap((l) => l.jobs).find((j) => j.id === job) : null; const all: OrderPhoto[] | undefined = o && (job ? line?.photos ?? [] : o.photos ?? []); const title = job ? line?.words ?? 'Photos' : o?.problem ? areaOf(o.problem.area).name : 'Photos';
  const [n, setN] = useState(at); const p = all?.[Math.min(n, all.length - 1)]; const [state, setState] = useState<'wait' | 'ok' | 'bad'>('wait'); useEffect(() => setState('wait'), [p?.id]);
  const step = (by: number) => setN((was) => Math.max(0, Math.min((all?.length ?? 1) - 1, was + by))); const from = useRef<number | null>(null);
  return (
    <Dialog.Root open onOpenChange={(v) => { if (!v) onClose(); }}><Dialog.Portal><Dialog.Overlay className="fade-in fixed inset-0 z-50 bg-overlay backdrop-blur-[3px]" />
      <Dialog.Content aria-describedby={undefined} onKeyDown={(e) => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); }} className="fixed inset-0 z-50 flex flex-col bg-canvas pb-[var(--safe-b)] pt-[var(--safe-t)] focus:outline-none md:inset-8 md:rounded-[20px] md:border md:border-line">
        <header className="flex min-h-16 items-center gap-3 px-4 py-2"><Dialog.Title className="min-w-0 flex-1 break-words !text-[18px]">{title}</Dialog.Title>{all && all.length > 1 ? <span aria-live="polite" className="num text-muted">{Math.min(n, all.length - 1) + 1} of {all.length}</span> : null}<Dialog.Close asChild><RoundButton icon="close" label="Close" /></Dialog.Close></header>
        <div className="relative grid min-h-0 flex-1 place-items-center overflow-hidden px-2 pb-4" onPointerDown={(e) => { from.current = e.clientX; }} onPointerUp={(e) => { const by = from.current === null ? 0 : e.clientX - from.current; from.current = null; if (Math.abs(by) > 50) step(by > 0 ? -1 : 1); }}>
          {!o ? (q.isError ? <LoadFailed what="the photos" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={1} />) : !p ? <Notice look="link">These photos are gone.</Notice> : state === 'bad' ? <LoadFailed what="this photo" error={null} retry={() => { setState('wait'); void q.refetch(); }} />
            : <>{state === 'wait' ? <span className="absolute text-primary"><Spinner /></span> : null}<img key={p.big} src={p.big} alt={`${title}, photo ${n + 1}`} draggable={false} onLoad={() => setState('ok')} onError={() => setState('bad')} className="h-full max-h-full w-full select-none object-contain" /></>}
          {all && all.length > 1 ? <><RoundButton icon="chevron_left" label="Photo before" disabled={n <= 0} className="!absolute left-3 disabled:opacity-0" onClick={() => step(-1)} /><RoundButton icon="chevron_right" label="Next photo" disabled={n >= all.length - 1} className="!absolute right-3 disabled:opacity-0" onClick={() => step(1)} /></> : null}
        </div>
      </Dialog.Content></Dialog.Portal></Dialog.Root>
  );
}
