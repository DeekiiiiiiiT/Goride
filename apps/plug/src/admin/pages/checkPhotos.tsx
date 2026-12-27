import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { useOnline, usePhone } from '../lib/device';
import { conditionName, count } from '../lib/format';
import { photoUrl } from '../lib/photo';
import { pages } from '../lib/queries';
import { useMe, useSave } from '../lib/session';
import type { Condition } from '../lib/types';
import { useFilters, useSheet } from '../lib/url';
import { Page } from '../frame';
import { Button, Choice, cx, Icon, Problem, RoundButton, Spinner, Tag, TextField } from '../ui/kit';
import { Menu, Sheet, useToast } from '../ui/overlay';
import { ListState, LoadFailed, Loading, ShowMore, State } from '../ui/states';

type Photo = { id: string; key: string; small: string; businessId: string; business: string; shop: string; /** Nothing for a shop front. */ name: string | null; brand: string | null; number: string | null; condition: Condition | null; why?: string | null };
type Answer = { id: string; yes: boolean; why?: string; was?: 'yes' | 'no' };
type Saved = { saved: number; gone: number; already: number };
type Seen = 'loading' | 'ok' | 'bad';
const REASONS = ['Not this part', 'A person or a face', 'A phone number, price or advert', 'Too dark or blurry', "Not the shop's own photo"];
const nameOf = (p: Photo) => p.name ?? 'Shop front'; const lineOf = (p: Photo) => [p.brand, p.number, p.condition && conditionName[p.condition]].filter(Boolean).join(' · '); const placeOf = (p: Photo) => [...new Set([p.business, p.shop])].join(', ');
const said = (r: Saved, done: string) => [r.saved ? done : null, r.already ? `${count(r.already)} ${r.already === 1 ? 'was' : 'were'} already answered` : null, r.gone ? `${count(r.gone)} ${r.gone === 1 ? 'was' : 'were'} deleted by the store` : null].filter(Boolean).join('. ') || done;

/** The whole picture, never cropped: what's at the edge counts too. In its corner the small one customers see in lists: the store sends it by itself, so it could be another picture. Both must load before anyone can say yes. */
function Picture({ p, onSeen, tiny }: { p: Photo; onSeen?: (s: Seen) => void; tiny?: boolean }) {
  const [state, setState] = useState<Seen>('loading'); const [go, setGo] = useState(0); const got = useRef({ big: false, small: false });
  const put = (s: Seen) => { setState(s); onSeen?.(s); }; const came = (w: 'big' | 'small') => { got.current[w] = true; if (got.current.big && got.current.small) put('ok'); }; const src = (k: string) => photoUrl(k) + (go ? `?again=${go}` : '');
  if (state === 'bad') return <span className="absolute inset-0 grid place-items-center p-2 text-center text-[14px]"><span className="flex flex-col items-center gap-2"><Icon name="broken_image" size={tiny ? 28 : 44} className="text-muted" />{tiny ? <span className="sr-only">Couldn't load</span> : "Couldn't load this photo"}{tiny ? null : <Button icon="refresh" onClick={() => { got.current = { big: false, small: false }; put('loading'); setGo(go + 1); }}>Try again</Button>}</span></span>;
  return <>{state === 'loading' ? <span className="absolute inset-0 grid place-items-center text-primary"><Spinner /></span> : null}<img key={go} src={src(p.key)} alt={tiny ? '' : `${nameOf(p)}, ${placeOf(p)}`} draggable={false} onLoad={() => came('big')} onError={() => put('bad')} className="absolute inset-0 h-full w-full object-contain" />
    <img key={`s${go}`} src={src(p.small)} alt="" data-testid="small-one" draggable={false} onLoad={() => came('small')} onError={() => put('bad')} className={cx('absolute rounded-lg border-2 border-surface bg-surface object-cover shadow', tiny ? 'bottom-1.5 left-1.5 h-9 w-9' : 'bottom-3 left-3 h-16 w-16')} /></>;
}
const Words = ({ p }: { p: Photo }) => <div className="min-w-0"><p className="break-words font-heading text-[18px] font-bold leading-tight">{nameOf(p)}</p>{lineOf(p) ? <p className="break-words text-[14px]">{lineOf(p)}</p> : null}<p className="break-words text-[14px] text-muted">{placeOf(p)}</p></div>;
const frame = 'relative w-full overflow-hidden rounded-2xl border border-line bg-raised';

/** The oldest 24 of approved, open shops. */
export function CheckPhotos() {
  const { canAct } = useMe(); const phone = usePhone(); const online = useOnline(); const toast = useToast(); const { sheet, open, close } = useSheet();
  const q = useQuery({ queryKey: ['admin', 'photos-to-check'], refetchOnWindowFocus: false, queryFn: ({ signal }) => api<{ waiting: number; photos: Photo[] }>('/partners/admin/photos-to-check', { signal }) });
  // The ones on screen stay until each is answered: a photo that came in meanwhile is never answered unseen.
  const [batch, setBatch] = useState<{ waiting: number; photos: Photo[] } | null>(null); const used = useRef(0); const [seen, setSeen] = useState<Record<string, Seen>>({}); const [at, setAt] = useState<string | null>(null); const [many, setMany] = useState<string[] | null>(null);
  useEffect(() => { if (!batch?.photos.length && q.data && !q.isFetching && q.dataUpdatedAt !== used.current) { used.current = q.dataUpdatedAt; setBatch(q.data); setSeen({}); setAt(null); setMany(null); } }, [batch, q.data, q.isFetching, q.dataUpdatedAt]);
  const save = useSave<Answer[], Saved>((answers, key) => api('/partners/admin/photos-to-check', { method: 'POST', key, body: { answers } }), (r, answers) => {
    const ids = answers.map((a) => a.id); if (sheet) close(); toast(said(r, answers[0].yes ? (ids.length > 1 ? `${ids.length} approved` : 'Approved') : ids.length > 1 ? `${ids.length} refused` : 'Refused'), !r.saved);
    setBatch((b) => { if (!b) return b; const i = b.photos.findIndex((x) => x.id === ids[0]); const photos = b.photos.filter((x) => !ids.includes(x.id)); setAt((photos[i] ?? photos[photos.length - 1])?.id ?? null); return { waiting: Math.max(photos.length, b.waiting - ids.length), photos }; }); setMany((m) => (m ? null : m));
  });
  useEffect(() => { if (save.error && !sheet) toast(save.error.message, true); }, [save.error]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = batch?.photos ?? []; const p = list.find((x) => x.id === at) ?? list[0]; const n = p ? list.indexOf(p) : 0;
  if (!p) return <Page title="Photos to check" back="/businesses">{q.isError && !q.isFetching ? <LoadFailed what="the photos" error={q.error} retry={() => void q.refetch()} /> : q.data && !q.isFetching && !q.data.photos.length ? <State thing="good" title="No photos to check" /> : <Loading rows={4} />}</Page>;
  const answer = (x: Photo[], yes: boolean, why?: string) => void save.run(x.map((y) => (yes ? { id: y.id, yes } : { id: y.id, yes, why })));
  // Nobody saw a photo that didn't load, so it never gets a yes. A no is possible.
  const chosen = many ? list.filter((x) => many.includes(x.id)) : [p]; const canYes = chosen.length > 0 && chosen.every((x) => seen[x.id] === 'ok'); const waiting = chosen.some((x) => (seen[x.id] ?? 'loading') === 'loading');
  const buttons = canAct ? <><Button look="danger" icon="close" disabled={!online || save.busy || !chosen.length} onClick={() => { save.setError(null); open('why'); }}>{many && chosen.length ? `Refuse ${chosen.length}` : 'Refuse'}</Button><Button look="primary" icon="check" busy={save.busy && !sheet} disabled={!online || save.busy || !canYes} onClick={() => answer(chosen, true)}>{many && chosen.length ? `Good ${chosen.length}` : waiting ? 'Loading' : 'Good'}</Button></> : null;
  const mark = (id: string, s: Seen) => setSeen((x) => (x[id] === s ? x : { ...x, [id]: s })); const step = (by: number) => { const x = list[n + by]; if (x) setAt(x.id); };
  const grid = (
    <ul className={cx('grid gap-3', phone ? 'grid-cols-2' : many ? 'grid-cols-3 lg:grid-cols-5' : 'grid-cols-3')}>{list.map((x) => { const on = many ? many.includes(x.id) : x.id === p.id; return (
      <li key={x.id} data-testid="to-check" className="flex min-w-0 flex-col gap-1.5"><button type="button" aria-pressed={on} aria-label={`${nameOf(x)}, ${placeOf(x)}`} onClick={() => (many ? setMany(on ? many.filter((i) => i !== x.id) : [...many, x.id]) : setAt(x.id))} className={cx(frame, 'aspect-square', on && '!border-primary shadow-[0_0_0_3px_var(--app-primary)]')}><Picture p={x} tiny onSeen={(s) => mark(x.id, s)} />{many ? <span aria-hidden="true" className={cx('absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full border-2', on ? 'border-primary bg-primary text-on-primary' : 'border-control bg-surface')}>{on ? <Icon name="check" size={18} /> : null}</span> : null}</button>
        {many ? <><span className="block break-words text-[14px] font-semibold leading-tight">{nameOf(x)}</span><Button className="!px-3" icon="zoom_in" onClick={() => open(`big:${x.id}`)}>Bigger</Button></> : null}</li>); })}</ul>
  );
  const big = list.find((x) => sheet === `big:${x.id}`);
  const select = canAct ? <Button onClick={() => setMany(many ? null : [])}>{many ? 'Stop selecting' : 'Select'}</Button> : null;
  return (
    <Page title="Photos to check" back="/businesses" tag={<Tag look="signal"><span className="num">{batch!.waiting >= 1000 ? '1,000+' : count(batch!.waiting)}</span></Tag>} actions={select} phoneActions={select} foot={phone || many ? buttons : null}>
      {many ? grid : phone ? <section aria-label={nameOf(p)} className="flex flex-col gap-3"><Swipe onStep={step}><div className={cx(frame, 'h-[min(52dvh,420px)]')}><Picture key={p.id} p={p} onSeen={(s) => mark(p.id, s)} /></div></Swipe><div className="flex items-center gap-2"><Words p={p} /><span className="ml-auto flex shrink-0 items-center"><RoundButton icon="chevron_left" label="The photo before" className="!border-transparent" disabled={!n} onClick={() => step(-1)} /><span className="num whitespace-nowrap text-[14px] font-bold">{n + 1} of {list.length}</span><RoundButton icon="chevron_right" label="The next photo" className="!border-transparent" disabled={n === list.length - 1} onClick={() => step(1)} /></span></div></section>
        : <div className="grid items-start gap-6 lg:grid-cols-2"><section aria-label={nameOf(p)} className="card flex flex-col gap-4 p-5 lg:sticky lg:top-24"><div className={cx(frame, 'h-[min(48dvh,440px)]')}><Picture key={p.id} p={p} onSeen={(s) => mark(p.id, s)} /></div><Words p={p} />{buttons ? <div className="flex gap-3 *:flex-1">{buttons}</div> : null}</section>{grid}</div>}
      {sheet === 'why' && canAct && chosen.length ? <Why name={chosen.length > 1 ? `${chosen.length} photos` : nameOf(chosen[0])} busy={save.busy} error={save.error?.message} onClose={close} onSend={(why) => answer(chosen, false, why)} /> : null}
      {big ? <Big p={big} onClose={close} /> : null}
    </Page>
  );
}
/** A sideways swipe goes to the next one. */
function Swipe({ onStep, children }: { onStep: (by: number) => void; children: ReactNode }) { const from = useRef<[number, number] | null>(null); return <div onTouchStart={(e) => { from.current = e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }} onTouchEnd={(e) => { if (!from.current) return; const x = e.changedTouches[0].clientX - from.current[0]; const y = e.changedTouches[0].clientY - from.current[1]; from.current = null; if (Math.abs(x) > 60 && Math.abs(x) > Math.abs(y) * 1.5) onStep(x < 0 ? 1 : -1); }}>{children}</div>; }

function Why({ name, busy, error, onClose, onSend }: { name: string; busy: boolean; error?: string; onClose: () => void; onSend: (why: string) => void }) {
  const [pick, setPick] = useState<string | null>(null); const [text, setText] = useState(''); const [tried, setTried] = useState(false); const other = pick === 'other'; const why = other ? text.trim() : pick;
  return <Sheet title={`Refuse ${name}?`} thing="stop" onClose={onClose} onSubmit={() => { setTried(true); if (why) onSend(why); }} footer={<><Button onClick={onClose}>Not now</Button><Button look="stop" type="submit" busy={busy}>Refuse</Button></>}>
    <fieldset className="flex flex-col gap-2.5"><legend className="mb-3 font-semibold">Why? The store sees this.</legend>{REASONS.map((r) => <Choice key={r} group="why" on={pick === r} onPick={() => setPick(r)} title={r} />)}<Choice group="why" on={other} onPick={() => setPick('other')} title="Something else" /></fieldset>
    {other ? <TextField autoFocus label="Reason" maxLength={200} value={text} onChange={(e) => setText(e.target.value)} error={tried && !text.trim() ? 'Say why.' : null} /> : null}{tried && !pick ? <Problem>Pick a reason.</Problem> : null}{error ? <Problem>{error}</Problem> : null}</Sheet>;
}
function Big({ p, onClose }: { p: Photo; onClose: () => void }) {
  return <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}><Dialog.Portal><Dialog.Overlay className="fade-in fixed inset-0 z-50 bg-overlay" /><Dialog.Content aria-describedby={undefined} className="fade-in fixed inset-0 z-50 flex flex-col bg-surface pt-[var(--safe-t)] focus:outline-none md:inset-6 md:rounded-[28px]">
    <header className="flex shrink-0 items-start gap-3 px-4 py-3 md:px-6 md:py-4"><span className="min-w-0 flex-1"><Dialog.Title className="break-words !text-[20px]">{nameOf(p)}</Dialog.Title><span className="block break-words text-[14px] text-muted">{[lineOf(p), placeOf(p)].filter(Boolean).join(' · ')}</span></span><Dialog.Close asChild><RoundButton icon="close" label="Close" /></Dialog.Close></header>
    <div className="pb-safe relative mx-4 mb-4 min-h-0 flex-1 md:mx-6" style={{ touchAction: 'pinch-zoom' }}><Picture p={p} /></div></Dialog.Content></Dialog.Portal></Dialog.Root>;
}

/** On one business's page: what Roam answered, and changing it. */
export function BusinessPhotos({ business }: { business: string }) {
  const { canAct } = useMe(); const [f, put] = useFilters(); const answer = f.get('photos') === 'refused' ? 'no' : 'yes'; const online = useOnline(); const toast = useToast(); const { sheet, open, close } = useSheet();
  const counts = useQuery({ queryKey: ['admin', 'photo-counts', business], queryFn: ({ signal }) => api<{ yes: number; no: number }>(`/partners/admin/businesses/${business}/photo-counts`, { signal }) }).data;
  const q = useInfiniteQuery({ queryKey: ['admin', 'photos', business, answer], initialPageParam: null as number | null, queryFn: ({ signal, pageParam }) => api<{ photos: Photo[]; next: number | null }>(`/partners/admin/photos-to-check${qs({ business, answer, after: pageParam })}`, { signal }), getNextPageParam: (p) => p.next });
  const list = pages(q.data, (p) => p.photos).filter((p, n, all) => all.findIndex((x) => x.id === p.id) === n); const at = list.find((p) => sheet === `big:${p.id}` || sheet === `why:${p.id}`);
  const save = useSave<Answer, Saved>((a, key) => api('/partners/admin/photos-to-check', { method: 'POST', key, body: { answers: [a] } }), (r, a) => { if (!a.yes) close(); toast(said(r, a.yes ? 'Customers can see it' : 'Taken down'), !r.saved); });
  useEffect(() => { if (save.error && !sheet) toast(save.error.message, true); }, [save.error]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div role="group" aria-label="Which photos" className="flex gap-2">{(['yes', 'no'] as const).map((a) => <button key={a} type="button" className="pill pill-signal" aria-pressed={answer === a} onClick={() => put({ photos: a === 'no' ? 'refused' : null })}>{a === 'yes' ? 'Approved' : 'Refused'}{counts ? <span className="num font-extrabold">{count(counts[a])}</span> : null}</button>)}</div>
      <ListState q={q} what="the photos" rows={list.length} empty={<State thing="photo" title={answer === 'yes' ? 'No approved photos' : 'No refused photos'} />}>
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4">{list.map((p) => <li key={p.id} data-testid="answered" className="card flex min-w-0 flex-col gap-3 p-3 md:p-4"><button type="button" aria-label={`Make it bigger: ${nameOf(p)}`} onClick={() => open(`big:${p.id}`)} className={cx(frame, 'aspect-square md:aspect-[4/3]')}><Picture p={p} tiny /></button>
          <div className="flex items-start gap-1"><span className="min-w-0 flex-1"><span className="block break-words font-semibold leading-tight">{nameOf(p)}</span><span className="block break-words text-[14px] text-muted">{p.shop}</span></span>{canAct ? <Menu label={`More for ${nameOf(p)}`} items={[answer === 'yes' ? { label: 'Take down', icon: 'visibility_off', danger: true, disabled: !online || save.busy, onPick: () => { save.setError(null); open(`why:${p.id}`); } } : { label: 'Approve it', icon: 'check', disabled: !online || save.busy, onPick: () => void save.run({ id: p.id, yes: true, was: 'no' }) }]} /> : null}</div>
          {answer === 'yes' ? <Tag look="ok" icon="check">Good</Tag> : <span className="break-words text-[14px] text-danger">{p.why}</span>}</li>)}</ul><ShowMore q={q} />
      </ListState>
      {at && sheet!.startsWith('big:') ? <Big p={at} onClose={close} /> : null}
      {at && canAct && sheet!.startsWith('why:') ? <Why name={nameOf(at)} busy={save.busy} error={save.error?.message} onClose={close} onSend={(why) => void save.run({ id: at.id, yes: false, why, was: 'yes' })} /> : null}
    </>
  );
}
