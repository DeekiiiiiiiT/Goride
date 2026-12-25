import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { useOnline, usePhone } from '../lib/device';
import { conditionName, count } from '../lib/format';
import { photoUrl } from '../lib/photoUrl';
import { pages } from '../lib/queries';
import { useSave } from '../lib/session';
import type { Condition, Photo } from '../lib/types';
import { Slide } from '../sheets/photos';
import { Button, cx, Icon, RoundButton, Spinner, TextField } from '../ui/kit';
import { Sheet, useToast } from '../ui/overlay';
import { LoadFailed, Loading, LoadMore, StateCard } from '../ui/states';
import { useSheet } from './sheet';

type CheckPhoto = Photo & { businessId: string; business: string; shop: string; /** None of these for a shop front. */ item_id: string | null; name: string | null; brand: string | null; number: string | null; condition: Condition | null };
type ToCheck = { waiting: number; photos: CheckPhoto[] };
type Answer = { id: string; yes: boolean; why?: string; was?: 'yes' | 'no' };
type Saved = { saved: number; gone: number; already: number };
const REASONS = ['Not this part', 'A person or a face', 'A phone number, price or advert', 'Too dark or blurry', "Not the shop's own photo"];
const OTHER = 'Something else';
const nameOf = (p: CheckPhoto) => p.name ?? 'Shop front';
const lineOf = (p: CheckPhoto) => [p.brand, p.number, p.condition && conditionName[p.condition]].filter(Boolean).join(' · ');

/** The oldest 24 of approved, open shops. */
export const usePhotosToCheck = () => useQuery({ queryKey: ['admin', 'photos-to-check'], refetchOnWindowFocus: false, queryFn: ({ signal }) => api<ToCheck>('/admin/photos-to-check', { signal }) });
export const waitingText = (n: number) => (n >= 1000 ? '1,000+' : count(n));
const said = (r: Saved, done: string) => [r.saved ? done : null, r.already ? `${count(r.already)} ${r.already === 1 ? 'was' : 'were'} already answered` : null, r.gone ? `${count(r.gone)} ${r.gone === 1 ? 'was' : 'were'} deleted by the store` : null].filter(Boolean).join('. ');

/** The whole picture, never cropped: what's at the edge counts too. In its corner the small one, which customers see in lists: the store sends it by itself, so it could be another picture. */
function Picture({ p, onState, children }: { p: CheckPhoto; onState?: (s: 'ok' | 'bad' | 'loading') => void; /** Under Try again. */ children?: ReactNode }) {
  const [state, setState] = useState<'loading' | 'ok' | 'bad'>('loading'); const [go, setGo] = useState(0); const put = (s: typeof state) => { setState(s); onState?.(s); };
  const got = useRef({ big: false, small: false }); const came = (which: 'big' | 'small') => { got.current[which] = true; if (got.current.big && got.current.small) put('ok'); }; const src = (k: string) => photoUrl(k) + (go ? `?again=${go}` : '');
  return <>{state === 'bad' ? <span className="absolute inset-0 grid place-items-center p-2 text-center text-[13px]"><span className="flex flex-col items-center gap-2">{children ? null : <Icon name="broken_image" size={28} className="text-muted" />}Couldn't load<button type="button" onClick={() => { got.current = { big: false, small: false }; put('loading'); setGo(go + 1); }} className="chip"><Icon name="refresh" size={18} />Try again</button>{children}</span></span>
    : <>{state === 'loading' ? <span className="absolute inset-0 grid place-items-center text-primary"><Spinner /></span> : null}<img key={go} src={src(p.key)} alt="" draggable={false} onLoad={() => came('big')} onError={() => put('bad')} className="absolute inset-0 h-full w-full object-contain" />
      <img key={`s${go}`} src={src(p.small)} alt="" data-testid="small-one" draggable={false} onLoad={() => came('small')} onError={() => put('bad')} className="absolute bottom-2 left-2 h-14 w-14 rounded-lg border-2 border-canvas bg-canvas object-cover" /></>}</>;
}
function Words({ p, inside }: { p: CheckPhoto; inside?: boolean }) { return <span className="block min-w-0 text-[13px] text-muted"><span className="block break-words text-[15px] font-semibold text-ink">{nameOf(p)}</span>{lineOf(p) ? <span className="block break-words">{lineOf(p)}</span> : null}<span className="block break-words">{inside ? p.shop : [...new Set([p.shop, p.business])].join(', ')}</span></span>; }
const Bigger = ({ p, open }: { p: CheckPhoto; open: (s: string) => void }) => <RoundButton icon="zoom_in" label={`Make it bigger: ${nameOf(p)}`} className="!absolute right-1.5 top-1.5" onClick={() => open(`big:${p.id}`)} />;
const grid = 'grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4 xl:grid-cols-6'; const frame = 'relative aspect-square overflow-hidden rounded-xl border border-line bg-raised';

export function PhotosToCheck({ canAct }: { canAct: boolean }) {
  const q = usePhotosToCheck(); const online = useOnline(); const toast = useToast(); const phone = usePhone(); const { sheet, open, close } = useSheet(); const top = useRef<HTMLDivElement>(null);
  // The 24 on screen stay until they're saved: a photo that came in meanwhile is never answered unseen.
  const [batch, setBatch] = useState<ToCheck | null>(null); const used = useRef(0); const [no, setNo] = useState<Record<string, string>>({}); const [seen, setSeen] = useState<Record<string, 'ok' | 'bad' | 'loading'>>({});
  useEffect(() => { if (!batch && q.data && !q.isFetching && q.dataUpdatedAt !== used.current) { used.current = q.dataUpdatedAt; setBatch(q.data); setNo({}); setSeen({}); } }, [batch, q.data, q.isFetching, q.dataUpdatedAt]);
  const save = useSave<Answer[], Saved>((answers, key) => api('/admin/photos-to-check', { method: 'POST', key, body: { answers } }), (r) => { setBatch(null); toast(said(r, 'Saved') || 'Saved', !r.saved); top.current?.scrollIntoView({ block: 'end' }); });
  useEffect(() => { if (save.error) toast(save.error.message, true); }, [save.error]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!batch) return q.isError && !q.isFetching ? <LoadFailed what="the photos" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={4} />;
  const list = batch.photos; if (!list.length) return <StateCard icon="verified_user" title="No photos to check" />;
  // Nobody saw a photo that didn't load, so it never gets a yes. A no is possible: else 24 broken ones would hold up everybody's.
  const loading = list.some((p) => (seen[p.id] ?? 'loading') === 'loading'); const ready = list.filter((p) => seen[p.id] === 'ok' || no[p.id]); const refused = ready.filter((p) => no[p.id]).length;
  const at = list.find((p) => sheet === `big:${p.id}` || sheet === `why:${p.id}`); const undo = (id: string) => setNo(({ [id]: _gone, ...rest }) => rest);
  const send = () => void save.run(ready.map((p) => (no[p.id] ? { id: p.id, yes: false, why: no[p.id] } : { id: p.id, yes: true })));
  return (
    <>
      <div ref={top} className="-mt-4 scroll-mt-0" />
      <ul className={grid}>{list.map((p) => { const why = no[p.id]; const bad = seen[p.id] === 'bad'; const mark = <span aria-hidden="true" className={cx('absolute bottom-2 right-2 grid h-7 w-7 place-items-center rounded-full border bg-canvas', why ? 'border-danger text-danger' : 'border-success text-success')}><Icon name={why ? 'close' : 'check'} size={18} /></span>; return (
        <li key={p.id} data-testid="to-check" className={cx('card flex min-w-0 flex-col gap-2.5 p-2.5', why && '!border-danger')}>
          <div className={frame}>
            <Picture p={p} onState={(s) => setSeen((x) => ({ ...x, [p.id]: s }))}>{canAct ? <button type="button" className="chip" disabled={save.busy} onClick={() => (why ? undo(p.id) : open(`why:${p.id}`))}>{why ? 'Leave it' : 'Say no'}</button> : null}</Picture>
            {canAct && !bad ? <button type="button" aria-label={`${nameOf(p)}, ${p.shop}: ${why ? `no, ${why}. Change to yes` : 'yes. Change to no'}`} disabled={save.busy} onClick={() => (why ? undo(p.id) : open(`why:${p.id}`))} className="absolute inset-0 rounded-xl">{mark}</button> : null}
            {bad ? null : <Bigger p={p} open={open} />}
          </div>
          <Words p={p} />
          {why ? <button type="button" aria-label={`Reason: ${why}. Change it`} disabled={save.busy} onClick={() => open(`why:${p.id}`)} className="badge-out mt-auto flex min-h-12 items-center gap-1 rounded-xl border px-2.5 text-left text-[13px]"><span className="min-w-0 flex-1 break-words">{why}</span><Icon name="expand_more" size={18} /></button> : null}
        </li>); })}</ul>
      {canAct ? <><div className="h-16" /><div className={cx('fixed right-0 z-20 flex items-center justify-between gap-4 border-t border-line bg-canvas/95 backdrop-blur-md', phone ? 'bottom-[calc(56px+var(--safe-b))] left-0 px-4 py-3' : 'bottom-0 left-[84px] px-6 py-3')}>
        <span className="shrink-0 text-[14px] text-muted">{waitingText(batch.waiting)} left</span>
        <Button look="primary" className={phone ? 'flex-1' : ''} busy={save.busy} disabled={!online || loading || !ready.length} onClick={send}>{loading ? 'Loading photos' : `Save ${ready.length}: ${ready.length - refused} yes, ${refused} no`}</Button></div></> : null}
      {at && sheet!.startsWith('big:') ? <Big p={at} onClose={close} /> : null}
      {at && canAct && sheet!.startsWith('why:') ? <Why p={at} was={no[at.id]} onClose={close} onPick={(why) => { setNo({ ...no, [at.id]: why }); close(); }} /> : null}
    </>
  );
}

function Why({ p, was, busy, error, onClose, onPick }: { p: CheckPhoto; was?: string; busy?: boolean; error?: string; onClose: () => void; onPick: (why: string) => void }) {
  const typed = was && !REASONS.includes(was) ? was : ''; const [other, setOther] = useState(!!typed); const [text, setText] = useState(typed); const [tried, setTried] = useState(false);
  const row = 'tile flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left font-medium hover:border-primary disabled:opacity-45';
  return <Sheet title="Why not?" icon="visibility_off" danger onClose={onClose} onSubmit={() => { if (!other) return; setTried(true); if (text.trim()) onPick(text.trim()); }} footer={other ? <><Button onClick={() => setOther(false)}>Back</Button><Button look="danger" type="submit" busy={busy}>Say no</Button></> : undefined}>
    <p className="text-[14px] text-muted">{nameOf(p)}. The store sees the reason.</p>
    {other ? <TextField data-autofocus autoFocus label="Reason" maxLength={200} value={text} onChange={(e) => setText(e.target.value)} error={tried && !text.trim() ? 'Say why.' : null} />
      : <div className="flex flex-col gap-2 pb-3">{REASONS.map((r) => <button key={r} type="button" disabled={busy} onClick={() => onPick(r)} className={cx(row, was === r && '!border-primary')}><span className="flex-1">{r}</span>{was === r ? <Icon name="check" className="text-primary" /> : null}</button>)}<button type="button" disabled={busy} onClick={() => setOther(true)} className={row}><span className="flex-1">{OTHER}</span><Icon name="chevron_right" className="text-muted" /></button></div>}
    {error ? <p role="alert" className="text-[14px] text-danger">{error}</p> : null}
  </Sheet>;
}
function Big({ p, onClose }: { p: CheckPhoto; onClose: () => void }) {
  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}><Dialog.Portal>
      <Dialog.Overlay className="fade-in fixed inset-0 z-50 bg-overlay backdrop-blur-[3px]" />
      <Dialog.Content aria-describedby={undefined} className="fade-in fixed inset-0 z-50 flex flex-col bg-canvas pt-[var(--safe-t)] focus:outline-none md:inset-6 md:rounded-[20px] md:border md:border-line">
        <header className="flex shrink-0 items-start gap-3 px-4 py-3 md:px-6"><span className="min-w-0 flex-1"><Dialog.Title className="break-words !text-[20px]">{nameOf(p)}</Dialog.Title><span className="block break-words text-[13px] text-muted">{[lineOf(p), p.shop, p.business].filter(Boolean).join(' · ')}</span></span><Dialog.Close asChild><RoundButton icon="close" label="Close" /></Dialog.Close></header>
        <div className="pb-safe mx-4 flex min-h-0 flex-1 md:mx-6" style={{ touchAction: 'pinch-zoom' }}><Slide src={photoUrl(p.key)} alt={`${nameOf(p)}, ${p.shop}`} /></div>
      </Dialog.Content></Dialog.Portal></Dialog.Root>
  );
}

/** On one business's page: what Roam answered, and changing it. */
export function BusinessPhotos({ business, canAct }: { business: string; canAct: boolean }) {
  const [answer, setAnswer] = useState<'yes' | 'no'>('yes'); const online = useOnline(); const toast = useToast(); const { sheet, open, close } = useSheet(); type Part = { photos: CheckPhoto[]; next: number | null };
  const q = useInfiniteQuery({ queryKey: ['admin', 'photos', business, answer], initialPageParam: null as number | null, queryFn: ({ signal, pageParam }) => api<Part>(`/admin/photos-to-check${qs({ business, answer, after: pageParam })}`, { signal }), getNextPageParam: (p) => p.next });
  const list = pages(q.data, (p) => p.photos).filter((p, n, all) => all.findIndex((x) => x.id === p.id) === n); const at = list.find((p) => sheet === `big:${p.id}` || sheet === `why:${p.id}`);
  const save = useSave<Answer, Saved>((a, key) => api('/admin/photos-to-check', { method: 'POST', key, body: { answers: [a] } }), (r, a) => { if (!a.yes) close(); toast(said(r, a.yes ? 'Customers can see it' : 'Taken down')); });
  useEffect(() => { if (save.error && sheet === null) toast(save.error.message, true); }, [save.error]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section aria-label="Photos on Roam Plug" className="card flex flex-col gap-4 p-4 md:p-6"><h2>Photos on Roam Plug</h2>
      <div role="group" aria-label="Which photos" className="flex gap-2">{(['yes', 'no'] as const).map((a) => <button key={a} type="button" className="chip" aria-pressed={answer === a} onClick={() => setAnswer(a)}>{a === 'yes' ? 'Roam said yes' : 'Roam said no'}</button>)}</div>
      {q.isPending ? <Loading rows={2} /> : q.isError && !list.length ? <LoadFailed what="the photos" error={q.error} retry={() => void q.refetch()} /> : !list.length ? <p className="py-3 text-muted">None</p>
        : <ul className={grid}>{list.map((p) => <li key={p.id} data-testid="answered" className="flex min-w-0 flex-col gap-2.5"><div className={frame}><Picture p={p} /><Bigger p={p} open={open} /></div><Words p={p} inside />{p.why ? <span className="break-words text-[13px] text-danger">{p.why}</span> : null}
          {canAct ? answer === 'yes' ? <Button look="danger" icon="visibility_off" className="mt-auto !px-3" disabled={!online || save.busy} onClick={() => { save.setError(null); open(`why:${p.id}`); }}>Take down</Button> : <Button icon="visibility" className="mt-auto !px-3" disabled={!online || save.busy} onClick={() => void save.run({ id: p.id, yes: true, was: 'no' })}>Change to yes</Button> : null}</li>)}</ul>}
      <LoadMore more={!!q.hasNextPage && list.length > 0} busy={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
      {at && sheet!.startsWith('big:') ? <Big p={at} onClose={close} /> : null}
      {at && canAct && sheet!.startsWith('why:') ? <Why p={at} busy={save.busy} error={save.error?.message} onClose={close} onPick={(why) => void save.run({ id: at.id, yes: false, why, was: 'yes' })} /> : null}
    </section>
  );
}
