import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useActions } from '../lib/actions';
import { canScan } from '../lib/device';
import { numberOf, shelfKey, useCountCheck, useCounting, useCountPart, type Sent } from '../lib/counting';
import { count as n, plural, when } from '../lib/format';
import { useBusiness, useSave } from '../lib/session';
import type { CountPart, Item } from '../lib/types';
import { Camera, useCamera } from '../ui/camera';
import { Button, Chips, cx, Icon, Notice, PartTile, RoundButton, Stepper } from '../ui/kit';
import { Menu, Sheet, useToast } from '../ui/overlay';
import { PickItem, subline } from '../ui/search';
import { LoadFailed, Loading } from '../ui/states';

type P = { onClose: () => void };
const MAX = 10_000_000;

/** − number +, empty until someone counts. */
export function CountBox({ value, onChange, label }: { value: number | null; onChange: (v: number | null) => void; label: string }) {
  // It comes after the part has loaded, so the sheet can't put the cursor here itself. A phone's keyboard waits for a tap.
  const box = useRef<HTMLInputElement>(null); useEffect(() => { if (!canScan()) box.current?.focus(); }, []);
  return (
    <div role="group" aria-label={label} className="flex items-center justify-center gap-5">
      <RoundButton icon="remove" label={`${label}: less`} disabled={value === 0} onClick={() => onChange(Math.max(0, (value ?? 1) - 1))} />
      <input ref={box} aria-label={label} inputMode="numeric" autoComplete="off" placeholder="—" value={value ?? ''} onFocus={(e) => e.target.select()} onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 9); onChange(v === '' ? null : Number(v)); }}
        className="num h-16 w-36 rounded-card border border-control bg-raised text-center !text-[36px] font-bold text-ink placeholder:text-muted focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary" />
      <RoundButton icon="add" label={`${label}: more`} disabled={(value ?? 0) >= MAX} onClick={() => onChange((value ?? 0) + 1)} />
    </div>
  );
}
const Head = ({ p, shelf }: { p: Pick<CountPart, 'name' | 'photo' | 'brand' | 'partNumber' | 'faulty' | 'shelf'>; shelf?: string }) => (
  <div className="card flex items-center gap-3 p-3"><PartTile name={p.name} photo={p.photo} /><span className="min-w-0 flex-1"><span className="block font-semibold">{p.name}</span><span className="block text-[13px] text-muted">{subline(p)}</span>
    {p.shelf && (shelf === undefined || shelfKey(shelf) !== shelfKey(p.shelf)) ? <span className="flex items-center gap-1 text-[13px] text-muted"><Icon name="location_on" size={15} className="text-primary" />Kept on {p.shelf}</span> : null}
    {p.faulty > 0 ? <span className="block text-[13px] text-warning">{n(p.faulty)} faulty. Don't count {p.faulty === 1 ? 'it' : 'them'}.</span> : null}</span></div>
);

/** Count one part: picked from a list, or found here first (a computer, or a code the camera didn't know). */
export function CountPartSheet({ count, shop, item, find, shelf, onClose }: P & { count: string; shop: string; item?: string; find?: string; shelf?: string }) {
  const [picked, setPicked] = useState<string | null>(item ?? null); const [last, setLast] = useState<{ name: string; qty: number } | null>(null); const toast = useToast();
  if (picked) return <OnePart key={picked} count={count} item={picked} shelf={shelf} onClose={onClose} onSaved={(name, qty, waiting) => { if (item) { onClose(); toast(waiting ? 'Kept on this device. It saves when you\'re connected.' : `${name}: ${n(qty)}`); } else { setLast({ name, qty }); setPicked(null); } }} back={item ? undefined : () => setPicked(null)} />;
  return (
    <Sheet title="Count a part" icon="qr_code_scanner" onClose={onClose} footer={<Button look="primary" onClick={onClose}>Done</Button>}>
      <PickItem key={last ? last.name + last.qty : 'first'} label="Scan or search for a part" focus={!canScan() || !!find} start={last ? '' : find} allowEmpty hideCount action="Count" shopId={shop} onPick={(i) => setPicked(i.id)} />
      {last ? <p role="status" className="flex items-center gap-2 text-[14px]"><Icon name="check_circle" className="text-success" />{last.name}: {n(last.qty)}</p> : null}
    </Sheet>
  );
}
function OnePart({ count, item, shelf, onClose, onSaved, back }: P & { count: string; item: string; shelf?: string; onSaved: (name: string, qty: number, waiting: boolean) => void; back?: () => void }) {
  const q = useCountPart(count, item); const c = useCounting(); const w = c.of(count, item); const { readOnly, path } = useBusiness(); const qc = useQueryClient(); const toast = useToast();
  const p = q.data?.items[0]; const now = w ? numberOf(w) : p?.qty ?? null; const [how, setHow] = useState<'add' | 'set' | null>(null); const [v, setV] = useState<number | null>(null); const [busy, setBusy] = useState(false); const [wrong, setWrong] = useState<string | null>(null);
  const clear = useSave<void>((_a, key) => api(path(`/counts/${count}/parts/${item}`), { method: 'DELETE', key }), () => { onClose(); toast('Back to not counted'); });
  const title = { title: 'Count a part', icon: 'fact_check', onClose };
  if (!p) return <Sheet {...title}>{w ? <p>{w.name}</p> : null}{q.isError ? <LoadFailed what="this part" error={q.error} retry={() => void q.refetch()} /> : q.data ? <Notice look="out">This part isn't in this shop's stock any more.</Notice> : <Loading rows={1} />}</Sheet>;
  const problem = w?.problem; const mine = w && problem ? w : null; const counted = now !== null && !mine;
  const run = async (body: { set?: number; add?: number }, was: number | null, at?: number) => {
    setBusy(true); setWrong(null); const r: Sent = await c.save({ count, item, name: p.name, ...body, was, at }); setBusy(false);
    if (typeof r === 'string') onSaved(p.name, body.set ?? (was ?? 0) + (body.add ?? 0), r === 'waiting');
    else if (r.code === 'count_ended') { onClose(); toast(r.message, true); }
    else if (!['counted_already', 'stock_moved'].includes(r.code)) { c.drop(count, item); setWrong(r.message); }
  };
  if (mine && problem) {
    // Someone else counted it, or its stock moved: never settled silently.
    const theirs = problem.qty ?? p.qty; const my = numberOf(mine); const moved = problem.code === 'stock_moved';
    const other = () => { c.drop(count, item); void qc.invalidateQueries({ queryKey: ['b'] }); if (moved || theirs === null) { setHow('set'); setV(null); } else onClose(); };
    return (
      <Sheet {...title} footer={moved ? <Button look="primary" onClick={other}>Count again</Button> : <><Button onClick={other}>{theirs === null ? 'Leave it' : `Use ${n(theirs)}`}</Button><Button look="primary" busy={busy} disabled={readOnly} onClick={() => void run({ set: my }, theirs, mine.at)}>{theirs === null ? 'Save' : 'Replace with'} {n(my)}</Button></>}>
        <Head p={p} shelf={shelf} /><Notice>{problem.message}</Notice>{moved ? null : <p className="text-[14px] text-muted">You counted {n(my)}.</p>}
      </Sheet>
    );
  }
  const mode = counted ? how ?? 'add' : 'set'; const tooMany = v !== null && (mode === 'add' ? (now ?? 0) + v : v) > MAX; const ok = v !== null && !tooMany && !(mode === 'add' && v === 0) && !readOnly;
  const total = (mode === 'add' ? now ?? 0 : 0) + (v ?? 0);
  const submit = () => { if (!ok || busy) return; if (counted && mode === 'set' && v === now) onSaved(p.name, v, false); else void run(mode === 'add' ? { add: v! } : { set: v! }, w ? now : p.qty); };
  return (
    <Sheet {...title} onSubmit={submit} menu={counted && !w ? <Menu items={[{ label: 'Back to not counted', icon: 'undo', disabled: clear.busy || readOnly, onPick: () => void clear.run() }]} /> : null}
      footer={<><Button onClick={back ?? onClose}>{back ? 'Back' : 'Cancel'}</Button><Button look="primary" type="submit" busy={busy} disabled={!ok}>Save</Button></>}>
      <Head p={p} shelf={shelf} />
      {counted ? <><p className="text-center text-[14px] text-muted">Counted <b className="num text-ink">{n(now!)}</b>{w ? ' · Not saved yet' : p.by && p.at ? ` · ${p.by} · ${when(p.at)}` : ''}</p>
        <Chips label="What to do" value={mode} onChange={(m) => { setHow(m); setV(null); }} options={[{ value: 'add', label: 'Add more' }, { value: 'set', label: 'Change it' }]} /></> : null}
      <CountBox label={mode === 'add' ? 'How many more' : 'How many on the shelf'} value={v} onChange={setV} />
      {p.held > 0 ? v !== null && total < p.held ? <Notice>Fewer than the {n(p.held)} held for customers.</Notice> : <p className="text-center text-[14px] text-muted">{p.held === 1 ? '1 is held. Count it too.' : `${n(p.held)} are held. Count them too.`}</p> : null}
      {mode === 'add' && v ? <p aria-live="polite" className="text-center text-[14px] text-muted">That makes {n((now ?? 0) + v)}</p> : null}
      {tooMany ? <Notice look="out">That's too many. Check the number.</Notice> : wrong ?? clear.error?.message ? <Notice look="out">{wrong ?? clear.error?.message}</Notice> : null}
    </Sheet>
  );
}

/** "None left": names them first. */
export function CountNoneSheet({ count, shelf, items, onClose }: P & { count: string; shelf: string; items: { id: string; name: string }[] }) {
  const { path, canSave } = useBusiness(); const toast = useToast();
  const save = useSave<void, { set: number; skipped: number }>((_a, key) => api(path(`/counts/${count}/none`), { method: 'POST', key, body: { items: items.map((i) => i.id) } }), (r) => { onClose(); toast(r.skipped ? `${n(r.set)} set to 0. ${n(r.skipped)} counted meanwhile ${r.skipped === 1 ? 'stays' : 'stay'}.` : `${n(r.set)} set to 0`); });
  return (
    <Sheet title={`Set ${items.length === 1 ? 'this part' : `these ${n(items.length)}`} to 0?`} icon="fact_check" onClose={onClose} onSubmit={() => { if (canSave) void save.run(); }} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" busy={save.busy} disabled={!canSave}>Set to 0</Button></>}>
      <p className="text-muted">None of {items.length === 1 ? 'it is' : 'them are'} on {shelf}.</p>
      <ul className="card px-4">{items.map((i) => <li key={i.id} className="flex min-h-12 items-center border-b border-line py-2 font-medium last:border-0">{i.name}</li>)}</ul>{save.error ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}

export function FinishCountSheet({ count, onClose }: P & { count: string }) {
  const { path, canSave } = useBusiness(); const toast = useToast(); const qc = useQueryClient(); const q = useCountCheck(count, 'different'); const c = q.data?.pages[0]; const waiting = useCounting().inCount(count).length;
  const save = useSave<string, { changed: number }>((asOf, key) => api(path(`/counts/${count}/finish`), { method: 'POST', key, body: { asOf } }), (r) => { onClose(); toast(r.changed ? `Count finished · ${n(r.changed)} changed` : 'Count finished · nothing changed'); });
  useEffect(() => { if (save.error && save.error.status === 409) { void qc.invalidateQueries({ queryKey: ['b'] }); onClose(); toast(save.error.message, true); } }, [save.error]); // eslint-disable-line react-hooks/exhaustive-deps
  const title = { title: 'Finish count?', icon: 'fact_check', onClose };
  if (!c) return <Sheet {...title}>{q.isError ? <LoadFailed what="this count" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={1} />}</Sheet>;
  const stay = [c.again ? `${plural(c.again, 'part')} to count again` : null, c.notCounted ? `${n(c.notCounted)} not counted` : null].filter(Boolean); const one = c.again + c.notCounted === 1;
  return (
    <Sheet {...title} onSubmit={() => { if (canSave && !waiting) void save.run(c.asOf); }} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" busy={save.busy} disabled={!canSave || !!waiting}>Finish count</Button></>}>
      <p>{c.different ? `Change ${plural(c.different, 'count')}?` : 'No counts to change.'}{stay.length ? ` ${stay.join(' and ')} ${one ? 'stays as it is' : 'stay as they are'}.` : ''}</p>
      {save.busy ? <p role="status" className="text-[14px] text-muted">Finishing… stay on this page.</p> : null}
      {waiting ? <Notice>{plural(waiting, 'number')} not saved yet. Save {waiting === 1 ? 'it' : 'them'} first.</Notice> : save.error ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}
export function DropCountSheet({ count, counted, onClose }: P & { count: string; counted: number }) {
  const { path, canSave } = useBusiness(); const toast = useToast(); const nav = useNavigate(); const { dropCount } = useCounting();
  const save = useSave<void>((_a, key) => api(path(`/counts/${count}`), { method: 'DELETE', key }), () => { dropCount(count); nav('/counts', { replace: true }); toast('Count thrown away'); });
  return (
    <Sheet title="Throw away this count?" icon="delete" danger onClose={onClose} onSubmit={() => { if (canSave) void save.run(); }} footer={<><Button onClick={onClose}>Keep it</Button><Button look="danger" type="submit" busy={save.busy} disabled={!canSave}>Throw away</Button></>}>
      <p>{counted ? `${plural(counted, 'counted part')} will be lost. ` : ''}Your stock won't change.</p>{save.error ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}

// ─── Counting with the camera ────────────────────────────────────────────────
/** `sent` of these the server has (or this device keeps for it); `base` was there before this look. */
type Now = { item: Item; mode: 'set' | 'add'; value: number; base: number | null; sent: number | null; /** When it was counted. */ at: number; ask?: number; problem?: Exclude<Sent, string>; faulty: number };
/** The button, and the camera behind it. A computer gets the box to scan or type into. */
export function ScanPart({ count, shop, shelf, look, className }: { count: string; shop: string; shelf?: string; look?: 'primary' | 'secondary'; className?: string }) {
  const camera = useCamera(); const box = useRef<HTMLInputElement>(null); const { open } = useActions(); const { readOnly } = useBusiness();
  return <><Button look={look} icon="qr_code_scanner" className={className} disabled={readOnly} onClick={() => (canScan() ? camera.show() : open({ do: 'count-part', count, shop, shelf }))}>Scan a part</Button>{camera.on ? <CountCamera {...{ count, shop, shelf, box }} onClose={camera.hide} /> : null}</>;
}
function CountCamera({ count, shop, shelf, box, onClose }: P & { count: string; shop: string; shelf?: string; box: React.RefObject<HTMLInputElement | null> }) {
  const c = useCounting(); const { path, isManager, canSave } = useBusiness(); const { open } = useActions(); const nav = useNavigate(); const toast = useToast();
  const [now, setNow] = useState<Now | null>(null); const live = useRef<Now | null>(null); const timer = useRef(0); const save = useRef(c.save); save.current = c.save; const alive = useRef(true);
  const put = (x: Now | null) => { live.current = x; if (alive.current) setNow(x); };
  /** Save what isn't saved yet. After it, the next look starts from there. */
  const keep = useRef(async () => {
    clearTimeout(timer.current); const x = live.current; if (!x || x.ask !== undefined || x.problem || x.value === x.sent) return;
    const body: { set?: number; add?: number; was: number | null } = x.mode === 'add' ? { add: x.value - (x.sent ?? 0), was: (x.base ?? 0) + (x.sent ?? 0) } : { set: x.value, was: x.sent ?? x.base };
    if (body.add !== undefined && body.add < 1) { Object.assign(body, { set: (x.base ?? 0) + x.value }); delete body.add; } // made smaller again
    put({ ...x, sent: x.value }); const r = await save.current({ count, item: x.item.id, name: x.item.name, at: x.at, ...body });
    if (typeof r === 'string') return;
    if (r.code === 'count_ended') { toast(r.message, true); if (alive.current) onClose(); return; }
    if (alive.current && live.current?.item.id === x.item.id) put({ ...live.current, problem: r }); else toast(`${x.item.name}: ${r.message}`, true, { label: 'Look', icon: 'fact_check', onPick: () => open({ do: 'count-part', count, shop, item: x.item.id }) });
  });
  const later = () => { clearTimeout(timer.current); timer.current = window.setTimeout(() => void keep.current(), 2000); };
  useEffect(() => { alive.current = true; const f = keep; return () => { alive.current = false; void f.current(); }; }, []);
  const set = (value: number) => { const x = live.current; if (x) { put({ ...x, value, at: Date.now() }); later(); } };
  const onItem = async (i: Item) => {
    const x = live.current;
    if (x?.item.id === i.id) { if (x.ask === undefined && !x.problem) set(x.value + 1); return; }
    void keep.current(); put(null);
    const r = await api<{ items: CountPart[] }>(path(`/counts/${count}/parts?item=${i.id}`)); if (!alive.current) return; /* closed while it was looking: nobody saw it, so nothing is counted */ const p = r.items[0]; const w = c.of(count, i.id); const had = w && !w.problem ? numberOf(w) : p?.qty ?? null;
    put({ item: i, mode: 'set', value: 1, base: had, sent: null, at: Date.now(), ...(had === null ? {} : { ask: had }), faulty: p?.faulty ?? 0 }); if (had === null) later();
  };
  const x = now; const amber = !!x && (x.ask !== undefined || !!x.problem);
  const settle = (value: number, base: number | null) => { if (!live.current) return; const n2: Now = { ...live.current, mode: 'set', value, base, sent: null, ask: undefined, problem: undefined }; put(n2); void keep.current(); };
  const extra = x ? (
    <div className={cx('flex flex-col gap-3 rounded-card border bg-surface p-3', amber ? 'border-warning' : 'border-success')}>
      <div className="flex items-center gap-3"><PartTile name={x.item.name} /><span className="min-w-0 flex-1"><span className="block font-semibold">{x.item.name}</span><span className="block text-[13px] text-muted">{subline(x.item)}</span>
        {x.item.shelfSpot && (shelf === undefined || shelfKey(shelf) !== shelfKey(x.item.shelfSpot)) ? <span className="block text-[13px] text-muted">Kept on {x.item.shelfSpot}</span> : null}
        {x.faulty > 0 ? <span className="block text-[13px] text-warning">{n(x.faulty)} faulty. Don't count {x.faulty === 1 ? 'it' : 'them'}.</span> : null}</span>
        {amber ? <Icon name="warning" size={24} className="text-warning" /> : null}</div>
      {x.problem ? <><p className="text-[14px]">{x.problem.message}</p><div className="flex gap-3 *:flex-1">{x.problem.code === 'stock_moved'
        ? <Button onClick={() => { c.drop(count, x.item.id); put({ ...x, mode: 'set', value: 1, base: x.problem!.qty, sent: null, at: Date.now(), problem: undefined }); later(); }}>Count again from 1</Button>
        : x.problem.code === 'counted_already' ? <><Button onClick={() => { c.drop(count, x.item.id); put(null); }}>{x.problem.qty === null ? 'Leave it' : `Use ${n(x.problem.qty)}`}</Button><Button onClick={() => settle(x.mode === 'add' ? (x.base ?? 0) + x.value : x.value, x.problem!.qty)}>Replace with {n(x.mode === 'add' ? (x.base ?? 0) + x.value : x.value)}</Button></>
        : <Button onClick={() => { c.drop(count, x.item.id); put(null); }}>OK</Button>}</div></>
        : x.ask !== undefined ? <><p className="text-[14px]">Counted already: {n(x.ask)}</p><div className="flex gap-3 *:flex-1"><Button onClick={() => { put({ ...x, mode: 'add', ask: undefined, base: x.ask!, at: Date.now() }); later(); }}>Add to {n(x.ask)}</Button><Button onClick={() => { put({ ...x, mode: 'set', ask: undefined, base: x.ask!, at: Date.now() }); later(); }}>Start again</Button></div></>
        : <><Stepper value={x.value} min={0} max={999999} label={`Count ${x.item.name}`} onChange={set} />{x.mode === 'add' ? <p className="text-center text-[13px] text-muted">{n(x.value)} more makes {n((x.base ?? 0) + x.value)}</p> : null}</>}
    </div>
  ) : null;
  return <Camera box={box} shop={shop} many extra={extra} onClose={onClose} onItem={onItem} onType={() => open({ do: 'count-part', count, shop, shelf })} onSearch={(code) => open({ do: 'count-part', count, shop, shelf, find: code })}
    onAdd={isManager && canSave ? (code) => nav('/stock/new', { replace: true, state: { barcode: code } }) : undefined} />;
}
