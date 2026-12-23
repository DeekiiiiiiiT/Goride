import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, messageOf, qs } from '../lib/api';
import { useActions } from '../lib/actions';
import { useOnline, usePhone } from '../lib/device';
import { draftKey, readDraft, useDraft, writeDraft } from '../lib/drafts';
import { count, plural } from '../lib/format';
import { addRows, markOf, MAX_LABELS, pagesFor, PER_SHEET, prints, SIZES, type LabelRow, type LabelSize } from '../lib/labels';
import { NO_PRINT, printPage } from '../lib/phone';
import { useShelves, type LabelsPage } from '../lib/queries';
import { useBusiness } from '../lib/session';
import type { Item } from '../lib/types';
import { Page } from '../shell/frame';
import { Button, cx, Icon, Notice, PartTile, RoundButton, Segments, Stepper, Switch, Tip } from '../ui/kit';
import { LabelPages, OneLabel, OneSheet } from '../ui/label';
import { Menu, Sheet, useToast } from '../ui/overlay';
import { PickItem } from '../ui/search';
import { LoadFailed, Loading, StateCard } from '../ui/states';

type Draft = { rows: LabelRow[]; start: number; price: boolean; at: number; /** A price change with more parts than fit: where its next labels start. */ next?: { change: string; after: number } };
const DAY = 24 * 3600 * 1000; const SIZE = 'partners-label-size';
/** The list being made, for this person, business and shop. It goes after a day. */
function useLabels() {
  const { me, business, shop } = useBusiness(); const key = draftKey(me.id, business.id, `labels:${shop?.id ?? '-'}`);
  useMemo(() => { const old = readDraft<Draft>(key); if (old && !(Date.now() - old.at < DAY && Array.isArray(old.rows))) writeDraft(key, null); }, [key]);
  const [d, set] = useDraft<Draft>(key, () => ({ rows: [], start: 1, price: false, at: Date.now() })); const now = useRef(d); now.current = d;
  const put = (p: Partial<Draft>) => { now.current = { ...now.current, ...p, at: Date.now() }; set(now.current); };
  return { d, put, now };
}
const fits = (rows: LabelRow[]) => rows.reduce((t, r) => t + r.n, 0);
/** Adds every part of a shelf, or of a price change, 100 at a time, until the list is full. */
async function addMany(path: (p: string) => string, shop: string, f: Record<string, string | boolean>, now: ReturnType<typeof useLabels>['now'], put: ReturnType<typeof useLabels>['put'], going = () => true, from = 0) {
  let rows = now.current.rows; const more: LabelsPage['labels'] = []; let missed = 0; let after: number | null = from; /** The first one that didn't fit. */ let stop: number | null = null;
  while (after !== null) {
    const r: LabelsPage = await api<LabelsPage>(path(`/labels${qs({ shop, ...f, after: after || null })}`)); if (!going()) return { added: 0, missed: 0, stop };
    for (const [n, l] of r.labels.entries()) { if (rows.some((x) => x.itemId === l.itemId)) continue; if (fits(rows) >= MAX_LABELS) { missed++; stop ??= (after ?? 0) + n; continue; } rows = addRows(rows, [l], false); more.push(l); }
    if (fits(rows) >= MAX_LABELS && r.next !== null) { missed += r.total - r.next; stop ??= r.next; break; } after = r.next;
  }
  put({ rows: addRows(now.current.rows, more, false) }); return { added: more.length, missed, stop };
}
const manyText = ({ added, missed }: { added: number; missed: number }) => (missed ? `${count(added)} added. ${count(missed)} didn't fit: ${MAX_LABELS} at a time.` : added ? `${plural(added, 'part')} added` : 'They are all on the list');

export function Labels() { const { shop } = useBusiness(); return shop ? <LabelList key={shop.id} shopId={shop.id} /> : <Page title="Print labels" back={useWay()}><StateCard icon="storefront" title="No open shop" /></Page>; }
const useWay = () => (usePhone() ? { to: '/more', label: 'More' } : { to: '/stock', label: 'Stock' });
function LabelList({ shopId }: { shopId: string }) {
  const { path, business, shop, openShops } = useBusiness(); const phone = usePhone(); const back = useWay(); const online = useOnline(); const { open, action } = useActions(); const toast = useToast(); const { d, put, now } = useLabels(); const { rows, start, price } = d;
  const [size, setSize] = useState<LabelSize>(() => (localStorage.getItem(SIZE) === 'roll' ? 'roll' : 'sheet')); const pick = (s: LabelSize) => { localStorage.setItem(SIZE, s); setSize(s); };
  const [paper, setPaper] = useState(false); const [p, setP] = useSearchParams(); const from = p.get('item'); const change0 = p.get('change'); const [busy, setBusy] = useState(false);
  const get = (ids: string[]) => api<LabelsPage>(path(`/labels${qs({ shop: shopId, ids: ids.join() })}`));
  /** A part from the box. What's on its label comes from the server, which knows if another part has the same code. */
  const add = async (i: Pick<Item, 'id'> & { name?: string }, again = true) => {
    if (fits(now.current.rows) >= MAX_LABELS) { toast(`${MAX_LABELS} at a time`, true); return false; }
    setBusy(true); try { const r = await get([i.id]); if (!r.labels.length) { toast("That part isn't in this shop's stock.", true); return false; } put({ rows: addRows(now.current.rows, r.labels, again) }); return true; } catch (e) { toast(messageOf(e), true); return false; } finally { setBusy(false); }
  };
  useEffect(() => { if (!from) return; setP({}, { replace: true }); void add({ id: from }, false); }, [from]); // eslint-disable-line react-hooks/exhaustive-deps
  // The parts of a price change: their shelf labels are wrong now, so the price shows. What didn't fit last time comes first.
  useEffect(() => { if (!change0) return; setP({}, { replace: true }); setBusy(true); addMany(path, shopId, { change: change0 }, now, put, undefined, now.current.next?.change === change0 ? now.current.next.after : 0).then((r) => { put({ price: true, next: r.stop === null ? undefined : { change: change0, after: r.stop } }); toast(manyText(r), !!r.missed); }, (e) => toast(messageOf(e), true)).finally(() => setBusy(false)); }, [change0]); // eslint-disable-line react-hooks/exhaustive-deps
  // Prices, names and codes as they are now, each time the page opens.
  const first = useRef(rows.map((r) => r.itemId)); const fresh = useQuery({
    queryKey: ['b', business.id, 'labels', 'again', shopId, first.current.join()], enabled: !!first.current.length, staleTime: 0, gcTime: 0,
    queryFn: async () => { const all: LabelsPage['labels'] = []; for (let i = 0; i < first.current.length; i += 100) all.push(...(await get(first.current.slice(i, i + 100))).labels); return all; },
  });
  useEffect(() => {
    if (!fresh.data) return; const by = new Map(fresh.data.map((l) => [l.itemId, l])); const asked = new Set(first.current); const kept = now.current.rows.filter((r) => by.has(r.itemId) || !asked.has(r.itemId)); const gone = now.current.rows.length - kept.length;
    const next = kept.map((r) => ({ ...r, ...by.get(r.itemId) })); if (JSON.stringify(next) !== JSON.stringify(now.current.rows)) put({ rows: next }); if (gone) toast(`${plural(gone, 'part')} no longer in this shop`, true);
  }, [fresh.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const labels = prints(rows); const total = fits(rows); const over = total > MAX_LABELS; const sheets = pagesFor(labels, size, start); const square = rows.some((r) => r.code && r.n && markOf(r.code, size).is === 'square'); const sample = rows.find((r) => r.code && r.n);
  const change = (id: string, n: number) => put({ rows: now.current.rows.map((r) => (r.itemId === id ? { ...r, n } : r)) }); const remove = (id: string) => put({ rows: now.current.rows.filter((r) => r.itemId !== id) });
  useEffect(() => setPaper(false), [d, size, action]); // the last print's paper goes when anything changes or opens: a receipt has its own
  const print = () => { flushSync(() => setPaper(true)); void printPage('Labels', size === 'roll' ? 'label' : 'letter').catch(() => toast(NO_PRINT, true)); };
  const say = labels ? size === 'sheet' ? `${plural(labels, 'label')} · ${plural(sheets, 'sheet')}` : plural(labels, 'label') : 'No labels yet';
  const summary = <span className="flex min-w-0 items-center gap-1.5"><span className={cx('num text-[14px] font-bold md:text-[15px]', over && 'text-danger')} data-testid="label-total">{over ? `${MAX_LABELS} at a time` : say}</span><Tip label="About printing">Pick your label paper and 100% size in the print window.</Tip></span>;
  const go = <Button look="primary" icon="print" disabled={!labels || over} onClick={print}>Print</Button>;
  const box = <div className="flex flex-col gap-3 md:flex-row md:items-start *:md:first:flex-1"><PickItem label="Scan or search for a part" allowEmpty action="Add" shopId={shopId} onPick={(i) => void add(i)} onScanned={async (i) => ((await add(i)) ? { item: i.name, title: `${i.name} added`, text: plural(now.current.rows.find((r) => r.itemId === i.id)?.n ?? 1, 'label') } : { bad: true, item: i.name, title: `${i.name} wasn't added` })} /><Button icon="playlist_add" disabled={!online} onClick={() => open({ do: 'labels-many' })}>Add many</Button></div>;
  const menu = rows.length ? <Menu items={[{ label: 'One for each in stock', icon: 'inventory_2', onPick: () => put({ rows: rows.map((r) => ({ ...r, n: Math.min(MAX_LABELS, r.onHand) })) }) }, { label: 'Clear the list', icon: 'delete', danger: true, onPick: () => put({ rows: [], start: 1 }) }]} /> : null;
  const how = (rest?: React.ReactNode) => (
    <section aria-label="How it prints" className="card flex flex-col gap-3 p-4 md:p-6">
      <Segments label="Label paper" value={size} onChange={pick} options={[{ value: 'sheet', label: 'Sheet of 30' }, { value: 'roll', label: 'Label roll' }]} />
      <p className="text-[13px] text-muted">{size === 'sheet' ? 'Letter paper, 2⅝ × 1 in labels' : '2 × 1 in labels'}</p>
      <div className="flex min-h-12 items-center justify-between gap-3"><span>Show the price</span><Switch label="Show the price" on={price} onChange={(v) => put({ price: v })} /></div>
      {size === 'sheet' ? <div className="flex min-h-12 items-center justify-between gap-3"><span className="flex items-center gap-1.5">Start at label<Tip label="About Start at label">For a sheet that's part used. Labels go left to right.</Tip></span><Stepper label="Start at label" value={start} min={1} max={PER_SHEET} onChange={(n) => put({ start: n })} /></div> : null}
      {square ? <Notice look="low">Long codes print as a square. Some hand scanners can't read those.</Notice> : null}
      {rest}
    </section>
  );
  const preview = !sample ? null : phone || size === 'roll' ? <section aria-label="Preview" className="overflow-hidden rounded-card border border-line bg-white p-2"><OneLabel r={sample} size={size} price={price} /></section> : <section aria-label="Preview" className="overflow-hidden rounded-card border border-line bg-white"><OneSheet rows={rows} start={start} price={price} /></section>;
  const list = rows.length ? phone ? <ul className="flex flex-col gap-3">{rows.map((r) => <PhoneRow key={r.itemId} r={r} change={change} remove={remove} />)}</ul> : <Table rows={rows} change={change} remove={remove} />
    : <StateCard icon="label" title={busy ? 'Adding…' : 'Scan or search for a part'} text="Each one gets a label you can print." />;
  return (
    <Page title="Print labels" back={back} sub={phone && openShops.length > 1 ? shop?.name : undefined} menu={menu} bottom={phone && rows.length ? <>{summary}{go}</> : null}>
      {phone ? <>{box}{list}{rows.length ? <>{how()}{preview}</> : null}</> : <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px]"><div className="flex min-w-0 flex-col gap-4">{box}{list}</div>{how(<>{preview}<div className="sticky bottom-0 -mx-4 -mb-4 flex flex-col items-center gap-2 rounded-b-card border-t border-line bg-canvas p-4 *:last:w-full md:-mx-6 md:-mb-6 md:px-6">{summary}{go}</div></>)}</div>}
      {paper ? createPortal(<div className="label-print" aria-hidden="true"><style>{`@page { size: ${SIZES[size].page}; margin: 0; }`}</style><LabelPages rows={rows} size={size} start={start} price={price} /></div>, document.body) : null}
    </Page>
  );
}
type RowP = { r: LabelRow; change: (id: string, n: number) => void; remove: (id: string) => void };
const NoCode = () => <span className="block text-[13px] text-warning">Another part has the same codes. Change its barcode or SKU to print a label.</span>;
const Off = ({ r, remove }: Omit<RowP, 'change'>) => <RoundButton icon="close" label={`Remove ${r.name}`} onClick={() => remove(r.itemId)} />;
function PhoneRow({ r, change, remove }: RowP) {
  return <li className="card flex flex-col gap-2 p-3"><div className="flex items-center gap-3"><PartTile name={r.name} /><span className="min-w-0 flex-1"><span className="block font-semibold">{r.name}</span>{r.brand ? <span className="block text-[13px] text-muted">{r.brand}</span> : null}{r.code ? <span className="num block text-[13px] text-muted">{r.code}</span> : <NoCode />}</span></div><div className="flex items-center justify-between pl-[56px]"><Stepper label={`Labels for ${r.name}`} value={r.n} min={0} max={MAX_LABELS} onChange={(n) => change(r.itemId, n)} /><Off r={r} remove={remove} /></div></li>;
}
function Table({ rows, change, remove }: { rows: LabelRow[] } & Omit<RowP, 'r'>) {
  const th = 'px-3 py-3 text-left text-[12px] font-medium text-muted first:pl-5 last:pr-5'; const td = 'px-3 py-2.5 first:pl-5 last:pr-5';
  return <div className="card overflow-hidden"><table className="w-full text-[14px]"><thead><tr className="border-b border-line"><th className={th}>Part</th><th className={th}>Code</th><th className={cx(th, 'w-[190px] !text-center')}>Labels</th><th className={cx(th, 'w-14')}><span className="sr-only">Remove</span></th></tr></thead>
    <tbody>{rows.map((r) => <tr key={r.itemId} className="border-b border-line last:border-0"><td className={td}><span className="flex min-h-11 items-center gap-3"><PartTile name={r.name} /><span className="min-w-0"><span className="block font-medium">{r.name}</span><span className="block text-[13px] text-muted">{r.brand}</span></span></span></td><td className={cx(td, 'num text-muted')}>{r.code ?? <NoCode />}</td><td className={td}><Stepper label={`Labels for ${r.name}`} value={r.n} min={0} max={MAX_LABELS} onChange={(n) => change(r.itemId, n)} /></td><td className={td}><Off r={r} remove={remove} /></td></tr>)}</tbody></table></div>;
}

/** Every part with no barcode, or everything on one shelf. */
export function AddManySheet({ onClose }: { onClose: () => void }) {
  const { shop, path } = useBusiness(); const q = useShelves(shop?.id ?? null); const { put, now } = useLabels(); const toast = useToast(); const online = useOnline(); const [busy, setBusy] = useState<string | null>(null); const [wrong, setWrong] = useState<string | null>(null);
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const add = async (key: string, f: Record<string, string | boolean>) => {
    if (busy || !shop) return; setBusy(key); setWrong(null);
    try {
      const r = await addMany(path, shop.id, f, now, put, () => alive.current); if (!alive.current) return;
      onClose(); toast(manyText(r), !!r.missed);
    } catch (e) { if (alive.current) setWrong(messageOf(e)); } finally { if (alive.current) setBusy(null); }
  };
  const row = (key: string, icon: string, name: string, n: number, f: Record<string, string | boolean>, none?: string) => <li key={key} className="border-b border-line last:border-0"><button type="button" disabled={!n || !!busy || !online} onClick={() => void add(key, f)} className="flex min-h-14 w-full items-center gap-3 px-3 text-left hover:bg-raised disabled:opacity-50"><Icon name={busy === key ? 'progress_activity' : icon} className={cx('text-primary', busy === key && '[animation:spin_1s_linear_infinite]')} /><span className="min-w-0 flex-1 font-medium">{n || !none ? name : none}</span>{n ? <span className="num text-muted">{count(n)}</span> : null}<Icon name="add" className="text-primary" /></button></li>;
  return (
    <Sheet title="Add many" icon="playlist_add" onClose={onClose}>
      {!q.data ? q.isError ? <LoadFailed what="the shelves" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={3} /> : <>
        <ul className="card overflow-hidden">{row('none', 'barcode', 'Parts with no barcode', q.data.noBarcode, { noBarcode: true }, 'Every part has a barcode')}</ul>
        {q.data.shelves.length ? <><h3>One shelf</h3><ul className="card overflow-hidden">{q.data.shelves.map((s) => row(`s:${s.shelf}`, 'shelves', s.shelf ?? 'No shelf spot', s.parts, s.shelf ? { shelf: s.shelf } : { noShelf: true }))}</ul></> : <p className="text-muted">No stock yet</p>}
      </>}{wrong ? <Notice look="out">{wrong}</Notice> : null}
    </Sheet>
  );
}
