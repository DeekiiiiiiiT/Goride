import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, ApiError } from '../lib/api';
import { draftKey, useDraft } from '../lib/drafts';
import { conditionName, count, dayTime, money, plural } from '../lib/format';
import { useActions } from '../lib/actions';
import { freeOf, mostFrom } from '../lib/holds';
import { useOnline, usePhone } from '../lib/device';
import { useCanSell, useSellItem } from '../lib/offline';
import { keepStorage } from '../lib/keepApp';
import { addWaiting } from '../lib/waitingSales';
import { pages, useHolds, useHome, useItem, useMoves } from '../lib/queries';
import { useBusiness, useSave } from '../lib/session';
import type { CatalogPart, Counts, Hold, Item, Move } from '../lib/types';
import { Badge, Button, Chips, cx, Field, fromMoney, Icon, MoneyField, Notice, OptionCard, PartTile, SelectField, Stepper, TextField, toMoney } from '../ui/kit';
import { Sheet, useToast } from '../ui/overlay';
import { PartPicker, emptyPicker, LinkedTo } from '../ui/partPicker';
import type { Said } from '../ui/camera';
import { PickItem, subline } from '../ui/search';
import { LoadFailed, Loading } from '../ui/states';
import { SupplierSelect } from './reorder';
import { isOnline } from '../lib/link';

type P = { onClose: () => void };
type Moved = Counts & { moveId?: string };

export function ItemHead({ i, onChange, extra }: { i: Item; onChange?: () => void; extra?: ReactNode }) {
  const { shop, shopName } = useBusiness();
  return (
    <div className="card flex items-center gap-3 p-3"><PartTile name={i.name} photo={i.photo} />
      <span className="min-w-0 flex-1"><span className="block font-semibold">{i.name}</span><span className="block text-[13px] text-muted">{i.held ? subline(i) : [subline(i), `${count(i.onHand)} in stock`].filter(Boolean).join(' · ')}</span>{i.held ? <span className="block text-[13px] text-muted">{count(i.onHand)} in stock · {count(i.held)} held · <span className="font-medium text-primary">{count(freeOf(i))} free</span></span> : null}
        {i.shelfSpot || i.shopId !== shop?.id ? <span className="flex items-center gap-1 text-[13px] text-muted"><Icon name="location_on" size={15} className="text-primary" />{[i.shopId !== shop?.id ? shopName(i.shopId) : null, i.shelfSpot].filter(Boolean).join(' · ')}</span> : null}{extra}</span>
      {onChange ? <Button className="!px-4" onClick={onChange}>Change</Button> : null}</div>
  );
}
/** Load the part a sheet is about. The sheet draws once it's here. */
function WithItem({ id, title, icon, onClose, children }: P & { id: string; title: string; icon: string; children: (i: Item) => ReactNode }) {
  const q = useItem(id);
  if (q.data) return <>{children(q.data)}</>;
  return <Sheet title={title} icon={icon} onClose={onClose}>{q.isError ? <LoadFailed what="this part" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={2} />}</Sheet>;
}
const Failed = ({ error }: { error: { message: string } | null }) => (error ? <Notice look="out">{error.message}</Notice> : null);
const After = ({ children }: { children: ReactNode }) => <p aria-live="polite" className="text-[14px] text-muted">{children}</p>;

// ─── Sell ────────────────────────────────────────────────────────────────────
type SellLine = { id: string; name: string; /** For the receipt of a sale made offline. */ number?: string | null; qty: number; price: string; /** Its id only: a customer's name is never kept on the device. */ hold?: string };
type Short = Record<string, Pick<Counts, 'onHand' | 'held'> & { free: number }>;
type SellDraft = { lines: SellLine[]; note: string };
export function SellSheet({ item, hold, onClose }: P & { item?: string; hold?: string }) {
  const first = useSellItem(item); const holds = useHolds(!!hold); const found = holds.data?.holds.find((h) => h.id === hold); const kept = useRef(found); kept.current ??= found; /* it leaves the list while the sale is being saved */ const { shop } = useBusiness();
  if (item && !first.data) return <Sheet title="Sell" icon="shopping_cart" onClose={onClose}>{first.isError ? <LoadFailed what="this part" error={first.error} retry={() => void first.refetch()} /> : <Loading rows={2} />}</Sheet>;
  if (hold && !kept.current) return <Sheet title="Sell" icon="shopping_cart" onClose={onClose}>{holds.data ? <p>This hold has ended.</p> : holds.isError ? <LoadFailed what="this hold" error={holds.error} retry={() => void holds.refetch()} /> : <Loading rows={2} />}</Sheet>;
  const shopId = first.data?.shopId ?? shop?.id;
  return shopId ? <SellList key={shopId} shopId={shopId} first={first.data} hold={kept.current} onClose={onClose} /> : null;
}
function SellList({ shopId, first, hold, onClose }: P & { shopId: string; first?: Item; hold?: Hold }) {
  const { me, business, path, shop, shopName } = useBusiness(); const toast = useToast(); const online = useOnline(); const canSell = useCanSell(); const phone = usePhone(); const key = draftKey(me.id, business.id, `sell:${shopId}`);
  const [d, set, clear] = useDraft<SellDraft>(key, () => ({ lines: [], note: '' })); const { open } = useActions(); const lines = useRef(d.lines); lines.current = d.lines;
  const [short, setShort] = useState<Short>({}); const [adding, setAdding] = useState(!first && !d.lines.length);
  const line = (i: Item): SellLine => ({ id: i.id, name: i.name, number: i.partNumber, qty: 1, price: fromMoney(i.price) }); const from = (h: Hold, i: Item) => ({ hold: h.id, qty: h.qty, price: fromMoney(h.price ?? i.price) });
  const put = (id: string, p: Partial<SellLine>) => { save.setError(null); setShort((s) => { const { [id]: _gone, ...rest } = s; return rest; }); set((v) => ({ ...v, lines: v.lines.map((l) => (l.id === id ? { ...l, ...p } : l)) })); };
  const drop = (i: Item) => set((v) => (v.lines.some((l) => l.id === i.id) ? { ...v, lines: v.lines.map((l) => (l.id === i.id ? { ...l, qty: l.qty + 1 } : l)) } : { ...v, lines: [...v.lines, line(i)] }));
  const add = (i: Item) => { setAdding(false); drop(i); };
  /** The camera stays open for the next part, so it says here what happened to this one. */
  const scanned = (i: Item): Said => {
    const had = lines.current.find((l) => l.id === i.id);
    if (isOnline() && i.onHand === 0) return { bad: true, item: i.name, title: `${i.name}: none in stock` };
    if (!had && lines.current.length >= 50) return { bad: true, item: i.name, title: 'This sale is full (50 parts)' };
    drop(i); return { item: i.name, title: `${i.name} added`, text: [i.brand, `${count((had?.qty ?? 0) + 1)} in this sale`].filter(Boolean).join(' · ') };
  };
  const started = useRef(false);
  useEffect(() => { if (started.current || !first) return; started.current = true; const had = d.lines.find((l) => l.id === first.id); if (hold) { if (had?.hold !== hold.id) set((v) => ({ ...v, lines: had ? v.lines.map((l) => (l.id === first.id ? { ...l, ...from(hold, first) } : l)) : [...v.lines, { ...line(first), ...from(hold, first) }] })); } else if (!had) set((v) => ({ ...v, lines: [...v.lines, line(first)] })); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const total = d.lines.reduce((s, l) => s + Math.round((toMoney(l.price) ?? 0) * 100) * l.qty, 0) / 100;
  type Body = { shopId: string; lines: { itemId: string; qty: number; price: number | null; holdId?: string }[]; note: string | null };
  /** On this device until the server has it. */
  const keep = async (body: Body, k: string): Promise<Kept | null> => {
    const kept = body.lines.map((l) => { const d = lines.current.find((x) => x.id === l.itemId); return { itemId: l.itemId, qty: l.qty, price: l.price ?? 0, name: d?.name ?? '', partNumber: d?.number ?? null }; });
    const sum = kept.reduce((s, l) => s + Math.round(l.price * 100) * l.qty, 0) / 100;
    keepStorage();
    return await addWaiting(me.id, { key: k, business: business.id, shopId: body.shopId, lines: kept, note: body.note, at: Date.now(), total: sum }) ? { kept: k, total: sum } : null;
  };
  const save = useSave<Body, { saleId: string; total: number; items: Moved[] } | Kept>(async (body, k) => {
    const held = body.lines.some((l) => l.holdId); // a customer's part is only sold with a connection
    if (!isOnline() && !held) { const r = await keep(body, k); if (!r) throw new ApiError(507, 'device_full', "This device is full. The sale wasn't saved."); return r; }
    try { return await api(path('/sales'), { method: 'POST', body, key: k, ...(held ? {} : { wait: 12000 }) }); } catch (e) { const r = !held && e instanceof ApiError && e.noAnswer ? await keep(body, k) : null; if (r) return r; throw e; }
  }, (r, body) => {
    clear(); onClose();
    if ('kept' in r) toast(`Saved on this ${phone ? 'phone' : 'device'} · ${money(r.total)}`, false, { label: 'Receipt', icon: 'receipt_long', onPick: () => open({ do: 'receipt', sale: `kept:${r.kept}` }) });
    else toast(body.lines.length === 1 ? `Sold ${count(body.lines[0].qty)} · ${count(r.items[0].onHand)} left` : `Sold ${body.lines.length} parts · ${money(r.total)}`, false, { label: 'Receipt', icon: 'receipt_long', onPick: () => open({ do: 'receipt', sale: r.saleId }) });
  }, { keep: key });
  useEffect(() => { const b = save.error?.body; if (b?.lines) setShort(Object.fromEntries((b.lines as (Counts & { free: number })[]).map((l) => [l.itemId, l]))); else if (b?.itemId && typeof b.onHand === 'number') setShort({ [b.itemId]: { onHand: b.onHand, held: 0, free: b.onHand } }); }, [save.error]);
  const noPrice = d.lines.some((l) => toMoney(l.price) === null);
  const heldNow = !online && d.lines.some((l) => l.hold); const can = canSell && !!d.lines.length && !noPrice && !heldNow;
  const submit = () => { if (can) void save.run({ shopId, lines: d.lines.map((l) => ({ itemId: l.id, qty: l.qty, price: toMoney(l.price), ...(l.hold ? { holdId: l.hold } : {}) })), note: d.note.trim() || null }); };
  return (
    <Sheet title="Sell" icon="shopping_cart" onClose={onClose} onSubmit={submit} footer={<>{d.lines.length ? <Button onClick={() => { clear(); save.forget(); save.setError(null); setShort({}); setAdding(true); }}>Clear list</Button> : <Button onClick={onClose}>Cancel</Button>}<Button look="primary" type="submit" icon="shopping_cart" busy={save.busy} disabled={!can}>{online ? 'Record sale' : 'Save sale'}</Button></>}>
      {shopId !== shop?.id ? <div><Badge icon="location_on">{shopName(shopId)}</Badge></div> : null}
      {d.lines.length ? <ul className="flex flex-col gap-3">{d.lines.map((l) => <Line key={l.id} l={l} online={online} short={short[l.id]} from={from} put={(p) => put(l.id, p)} remove={() => { set((v) => ({ ...v, lines: v.lines.filter((x) => x.id !== l.id) })); if (d.lines.length === 1) { save.forget(); setAdding(true); } }} />)}</ul> : null}
      {adding || !d.lines.length ? <PickItem label="Scan a barcode or search parts" action="Add" offline allowEmpty={!online} shopId={shopId} onOthers={(i) => open({ do: 'swaps', item: i.id, shop: shopId, back: { item: d.lines[0]?.id } })} onPick={add} onScanned={scanned} onScanDone={() => { if (lines.current.length) setAdding(false); }} focus /> : d.lines.length < 50 ? <Button icon="add" onClick={() => setAdding(true)}>Add another part</Button> : null}
      {d.lines.length ? <><TextField label="Note" placeholder="Optional" maxLength={500} value={d.note} onChange={(e) => set({ ...d, note: e.target.value })} />
        <div className="flex items-center justify-between border-t border-line pt-3"><span className="text-muted">Total</span><span className="num text-[24px] font-bold" data-testid="sale-total">{money(total)}</span></div></> : null}
      {save.error && !Object.keys(short).length ? <Failed error={save.error} /> : null}
    </Sheet>
  );
}
type Kept = { kept: string; total: number };
function Line({ l, online, short, from, put, remove }: { l: SellLine; online: boolean; short?: Short[string]; from: (h: Hold, i: Item) => Partial<SellLine>; put: (p: Partial<SellLine>) => void; remove: () => void }) {
  const q = useSellItem(l.id); const i = q.data; const left = short?.onHand ?? i?.onHand;
  const list = useHolds(!!i?.held || !!l.hold); const mine = (list.data?.holds ?? []).filter((h) => h.itemId === l.id && (h.id === l.hold || (!h.ranOut && online))); const h = mine.find((x) => x.id === l.hold); const gone = !!l.hold && !!list.data && !h;
  const most = short ? short.free : i ? mostFrom(i, h ?? null) : undefined; const others = short ? short.held : i ? i.held - (h && !h.ranOut ? h.qty : 0) : 0;
  const problem = i?.archived || (q.isError && (q.error as { status?: number }).status === 404) ? 'No longer in your stock. Remove it.' : !online ? (l.hold ? 'Held for a customer. Connect to sell it.' : null) /* the count here is a guide: the part is in their hand */ : gone ? 'Pick who it\'s for.' : l.hold && !h ? null : most !== undefined && l.qty > most ? (most < left! ? `${count(most)} free to sell. ${count(others)} held.` : `Only ${count(left!)} in stock`) : null;
  return (
    <li className={cx('card flex flex-col gap-3 p-3', problem && '!border-danger-line')}>
      <div className="flex items-center gap-3"><PartTile name={l.name} photo={i?.photo} /><span className="min-w-0 flex-1"><span className="block font-semibold">{i?.name ?? l.name}</span><span className="block text-[13px] text-muted">{i ? [subline(i), `${count(left ?? i.onHand)} in stock`, i.held ? `${count(i.held)} held` : null, i.shelfSpot].filter(Boolean).join(' · ') : ' '}</span></span>
        <button type="button" aria-label={`Remove ${l.name}`} title="Remove" onClick={remove} className="btn btn-secondary btn-round shrink-0"><Icon name="delete" /></button></div>
      {i && (mine.length || gone) ? <SelectField label="Take from" value={gone ? 'gone' : l.hold ?? ''} onChange={(e) => { const to = mine.find((x) => x.id === e.target.value); put(to ? from(to, i) : { hold: undefined, qty: 1, price: fromMoney(i.price) }); }}>{gone ? <option value="gone" disabled>This hold has ended</option> : null}<option value="">Free ({count(freeOf(i))})</option>{mine.map((x) => <option key={x.id} value={x.id}>{x.customer} · {count(x.qty)}</option>)}</SelectField> : null}
      <div className="grid grid-cols-[auto_1fr] items-end gap-3"><Field label="How many">{() => <Stepper value={l.qty} onChange={(qty) => put({ qty })} label={`How many ${l.name}`} />}</Field><MoneyField label="Price each" value={l.price} onValue={(price) => put({ price })} error={toMoney(l.price) === null ? 'Enter a price.' : null} /></div>
      <div className="flex items-center justify-between text-[14px]">{problem ? <span role="alert" className="flex items-center gap-1.5 text-danger"><Icon name="error" size={18} />{problem}</span> : <span />}<span className="num font-semibold">{money(Math.round((toMoney(l.price) ?? 0) * 100) * l.qty / 100)}</span></div>
    </li>
  );
}

// ─── Receive ─────────────────────────────────────────────────────────────────
/** Sheets that start with "which part?" when they weren't opened from one. */
function Chosen({ item, title, icon, onClose, allowEmpty, children }: P & { item?: string; title: string; icon: string; allowEmpty?: boolean; children: (i: Item, change?: () => void) => ReactNode }) {
  const [id, setId] = useState(item);
  if (!id) return <Sheet title={title} icon={icon} onClose={onClose}><PickItem label="Scan a barcode or search parts" onPick={(i) => setId(i.id)} allowEmpty={allowEmpty} focus /></Sheet>;
  return <WithItem key={id} {...{ id, title, icon, onClose }}>{(i) => children(i, item ? undefined : () => setId(undefined))}</WithItem>;
}
export const ReceiveSheet = ({ item, qty, onClose }: P & { item?: string; qty?: number }) => <Chosen {...{ item, onClose }} allowEmpty title="Receive stock" icon="move_to_inbox">{(i, change) => <Receive i={i} first={qty} change={change} onClose={onClose} />}</Chosen>;
function Receive({ i, first = 1, change, onClose }: P & { i: Item; /** Opened from what was ordered. */ first?: number; change?: () => void }) {
  const { isManager, canSave, path } = useBusiness(); const toast = useToast();
  const [qty, setQty] = useState(first); const [supplier, setSupplier] = useState(i.supplier?.id ?? ''); const [cost, setCost] = useState(fromMoney(i.cost)); const [note, setNote] = useState('');
  const save = useSave<void, Moved>((_a, key) => api(path('/moves'), { method: 'POST', key, body: { kind: 'received', itemId: i.id, qty, ...(isManager && toMoney(cost) !== null ? { cost: toMoney(cost) } : {}), supplierId: supplier || null, note: note.trim() || null } }), (r) => { onClose(); toast(`Received ${count(qty)} · ${count(r.onHand)} in stock`); });
  return (
    <Sheet title="Receive stock" icon="move_to_inbox" onClose={onClose} onSubmit={() => canSave && void save.run()} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" icon="move_to_inbox" busy={save.busy} disabled={!canSave}>Record delivery</Button></>}>
      <ItemHead i={i} onChange={change} />
      <Field label="How many arrived">{() => <div className="w-fit"><Stepper value={qty} onChange={setQty} label="How many arrived" /></div>}</Field>
      <SupplierSelect value={supplier} now={i.supplier} onChange={setSupplier} />
      {isManager ? <MoneyField label="Cost each" tip="Only owners and managers see this." value={cost} onValue={setCost} placeholder="Optional" /> : null}
      <TextField label="Note" placeholder="Invoice number" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      <After>After this: {count(i.onHand + qty)} in stock</After><Failed error={save.error} />
    </Sheet>
  );
}

// ─── Customer return ─────────────────────────────────────────────────────────
export const ReturnSheet = ({ item, move, onClose }: P & { item?: string; move?: Move }) => <Chosen {...{ item, onClose }} allowEmpty title="Customer return" icon="undo">{(i, change) => <Return i={i} move={move} change={change} onClose={onClose} />}</Chosen>;
const RETURN_REASONS = ['Wrong part', 'Not needed', 'Faulty', 'Other'];
function Return({ i, move, change, onClose }: P & { i: Item; move?: Move; change?: () => void }) {
  const { canSave, path } = useBusiness(); const toast = useToast(); const sales = useMoves({ item: i.id, kinds: 'sold', limit: 20 });
  const recent = pages(sales.data, (p) => p.moves); // the sale this was opened from can be older than those
  const open = (move && !recent.some((m) => m.id === move.id) ? [...recent, move] : recent).filter((m) => !m.undoneAt && Number(m.returned ?? 0) < -m.qty);
  const [sale, setSale] = useState(move?.id ?? ''); const [qty, setQty] = useState(1); const [reason, setReason] = useState<string | null>(null); const [sellable, setSellable] = useState(true); const [note, setNote] = useState(''); const [tried, setTried] = useState(false);
  const from = open.find((m) => m.id === sale); const max = from ? -from.qty - Number(from.returned ?? 0) : 100000;
  const save = useSave<void, Moved>((_a, key) => api(path('/moves'), { method: 'POST', key, body: { kind: 'returned', itemId: i.id, qty: Math.min(qty, max), reason, sellable, returnsMoveId: sale || null, note: note.trim() || null } }), (r) => { onClose(); toast(sellable ? `Back in stock · ${count(r.onHand)} for sale` : 'Kept apart as faulty'); });
  const submit = () => { setTried(true); if (canSave && reason && !(reason === 'Other' && !note.trim())) void save.run(); };
  return (
    <Sheet title="Customer return" icon="undo" onClose={onClose} onSubmit={submit} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" busy={save.busy} disabled={!canSave}>Record return</Button></>}>
      <ItemHead i={i} onChange={change} />
      <SelectField label="From sale" tip="Pick the sale, and the return uses the price the customer paid." value={from ? sale : ''} onChange={(e) => setSale(e.target.value)} disabled={sales.isPending && !move}>
        <option value="">I don't know which sale</option>{open.map((m) => <option key={m.id} value={m.id}>{`${dayTime(m.at)} · ${count(-m.qty)} at ${money(m.price)}`}</option>)}</SelectField>
      <Field label="How many">{() => <div className="w-fit"><Stepper value={Math.min(qty, max)} max={max} onChange={setQty} /></div>}</Field>
      <Field label="Why" error={tried && !reason ? 'Pick a reason.' : null}>{() => <Chips label="Why" value={reason} onChange={(r) => { setReason(r); setSellable(r !== 'Faulty'); }} options={RETURN_REASONS.map((r) => ({ value: r, label: r }))} />}</Field>
      <Field label="Can it be sold again?">{() => <Chips label="Can it be sold again?" value={sellable ? 'yes' : 'no'} onChange={(v) => setSellable(v === 'yes')} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No, keep it apart' }]} />}</Field>
      <TextField label="Note" placeholder={reason === 'Other' ? 'What happened' : 'Optional'} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} error={tried && reason === 'Other' && !note.trim() ? 'Say what happened.' : null} />
      <Failed error={save.error} />
    </Sheet>
  );
}

// ─── Transfer ────────────────────────────────────────────────────────────────
export const TransferSheet = ({ item, onClose }: P & { item?: string }) => <Chosen {...{ item, onClose }} title="Move to another shop" icon="swap_horiz">{(i, change) => <Transfer i={i} change={change} onClose={onClose} />}</Chosen>;
function Transfer({ i, change, onClose }: P & { i: Item; change?: () => void }) {
  const { canSave, openShops, shopName, path } = useBusiness(); const toast = useToast(); const others = openShops.filter((s) => s.id !== i.shopId);
  const [to, setTo] = useState(others.length === 1 ? others[0].id : ''); const [qty, setQty] = useState(1); const [tried, setTried] = useState(false);
  const save = useSave<void, { from: Counts; to: Counts }>((_a, key) => api(path('/transfers'), { method: 'POST', key, body: { itemId: i.id, toShopId: to, qty } }), () => { onClose(); toast(`Moved ${count(qty)} to ${shopName(to)}`); });
  const free = freeOf(i); const none = free === 0;
  return (
    <Sheet title="Move to another shop" icon="swap_horiz" onClose={onClose} onSubmit={() => { setTried(true); if (canSave && to && !none) void save.run(); }} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" icon="swap_horiz" busy={save.busy} disabled={!canSave || none}>Move stock</Button></>}>
      <ItemHead i={i} onChange={change} />
      <div className="flex flex-col gap-1"><Field label="From">{(p) => <div {...{ id: p.id }} className="field flex items-center gap-2 text-muted"><Icon name="location_on" className="text-primary" />{shopName(i.shopId)}</div>}</Field>
        <Icon name="arrow_downward" className="mx-auto pt-2 text-primary" />
        <SelectField label="To" value={to} onChange={(e) => setTo(e.target.value)} error={tried && !to ? 'Choose a shop.' : null}><option value="" disabled>Choose a shop</option>{others.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField></div>
      {none ? <Notice look="out">{i.held && i.onHand ? 'None free to move. The rest are held for customers.' : 'None in stock to move.'}</Notice> : <><Field label="How many">{() => <div className="w-fit"><Stepper value={qty} max={free} onChange={setQty} /></div>}</Field>
        <After>After this: {count(i.onHand - qty)} at {shopName(i.shopId)}{to ? `, ${count(qty)} more at ${shopName(to)}` : ''}</After></>}
      <Failed error={save.error} />
    </Sheet>
  );
}

// ─── Correct the count ───────────────────────────────────────────────────────
export const CorrectSheet = ({ item, onClose }: P & { item: string }) => <WithItem id={item} title="Correct the count" icon="edit" onClose={onClose}>{(i) => <Correct i={i} onClose={onClose} />}</WithItem>;
const COUNT_REASONS = ['Counted the shelf', 'Damaged', 'Lost', 'Other'];
function Correct({ i, onClose }: P & { i: Item }) {
  const counting = !!useHome(i.shopId).data?.count;
  const { canSave, path } = useBusiness(); const toast = useToast();
  // The count this sheet showed, held still: if it moves before saving, the server refuses.
  const [expected, setExpected] = useState(i.onHand); const [real, setReal] = useState(''); const [reason, setReason] = useState<string | null>('Counted the shelf'); const [note, setNote] = useState(''); const [tried, setTried] = useState(false);
  const save = useSave<void, Moved>((_a, key) => api(path('/moves'), { method: 'POST', key, body: { kind: 'correction', itemId: i.id, qty: Number(real), expected, reason, note: note.trim() || null } }), (r) => { onClose(); toast(`Count saved · ${count(r.onHand)} in stock`); });
  const changed = save.error?.code === 'stock_changed'; const now = Number(save.error?.body.onHand ?? i.onHand); const diff = real === '' ? null : Number(real) - expected;
  return (
    <Sheet title="Correct the count" icon="edit" onClose={onClose} onSubmit={() => { setTried(true); if (canSave && real !== '' && reason && diff !== 0 && !(reason === 'Other' && !note.trim())) void save.run(); }} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" busy={save.busy} disabled={!canSave || changed}>Save count</Button></>}>
      <ItemHead i={{ ...i, onHand: expected }} />
      {counting ? <Notice look="cyan">This shop is being counted.</Notice> : null}
      <div className="grid grid-cols-2 gap-3">
        <div className="card flex flex-col items-center gap-1 p-4 text-center"><span className="text-[13px] text-muted">Count now</span><span className="num text-[32px] font-bold">{count(expected)}</span></div>
        <label className="card card-hero flex flex-col items-center gap-1 p-4 text-center"><span className="text-[13px] text-muted">On the shelf</span><input data-autofocus inputMode="numeric" aria-label="On the shelf" placeholder="—" value={real} onChange={(e) => setReal(e.target.value.replace(/\D/g, '').slice(0, 6))} className="num w-full bg-transparent text-center !text-[32px] font-bold text-primary placeholder:text-control focus:outline-none" /></label>
      </div>
      <After>{diff === null ? 'Type what you counted' : diff === 0 ? 'Same as now. Nothing to save.' : `Difference: ${diff > 0 ? '+' : '−'}${count(Math.abs(diff))}`}</After>
      {i.held ? real !== '' && Number(real) < i.held ? <Notice>Fewer than the {count(i.held)} held for customers.</Notice> : <p className="text-[14px] text-muted">{i.held === 1 ? '1 is held. Count it too.' : `${count(i.held)} are held. Count them too.`}</p> : null}
      {changed ? <Notice action={<Button onClick={() => { setExpected(now); save.setError(null); }}>Use {count(now)}</Button>}>Stock changed. It's now {count(now)}. Check the shelf again.</Notice> : <Failed error={save.error} />}
      <Field label="Why" error={tried && !reason ? 'Pick a reason.' : null}>{() => <Chips label="Why" value={reason} onChange={setReason} options={COUNT_REASONS.map((r) => ({ value: r, label: r }))} />}</Field>
      <TextField label="Note" placeholder={reason === 'Other' ? 'What happened' : 'Optional'} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} error={tried && reason === 'Other' && !note.trim() ? 'Say what happened.' : null} />
    </Sheet>
  );
}

// ─── Faulty parts ────────────────────────────────────────────────────────────
type Outcome = 'sent_back' | 'thrown_away' | 'fixed';
export const FaultySheet = ({ item, onClose }: P & { item: string }) => <WithItem id={item} title="Sort out faulty parts" icon="build" onClose={onClose}>{(i) => <Faulty i={i} onClose={onClose} />}</WithItem>;
function Faulty({ i, onClose }: P & { i: Item }) {
  const { canSave, path } = useBusiness(); const toast = useToast(); const [qty, setQty] = useState(Math.max(1, i.faulty)); const [outcome, setOutcome] = useState<Outcome | null>(null); const [note, setNote] = useState(''); const [tried, setTried] = useState(false);
  const save = useSave<void, Counts>((_a, key) => api(path(`/stock/${i.id}/faulty`), { method: 'POST', key, body: { qty: Math.min(qty, i.faulty), outcome, note: note.trim() || null } }), (r) => { onClose(); toast(outcome === 'fixed' ? `Back in stock · ${count(r.onHand)} for sale` : `Done · ${count(r.faulty)} faulty left`); });
  const card = (o: Outcome, icon: string, title: string) => <OptionCard group="outcome" icon={icon} on={outcome === o} onPick={() => setOutcome(o)} title={title} />;
  return (
    <Sheet title="Sort out faulty parts" icon="build" onClose={onClose} onSubmit={() => { setTried(true); if (canSave && outcome && i.faulty) void save.run(); }} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" busy={save.busy} disabled={!canSave || !i.faulty}>Save</Button></>}>
      <ItemHead i={i} extra={<Badge look="out">{count(i.faulty)} faulty</Badge>} />
      <Field label="How many">{() => <div className="w-fit"><Stepper value={Math.min(qty, Math.max(1, i.faulty))} max={Math.max(1, i.faulty)} onChange={setQty} /></div>}</Field>
      <Field label="What happened" error={tried && !outcome ? 'Pick one.' : null}>{() => <div className="flex flex-col gap-2">{card('sent_back', 'local_shipping', 'Sent back to supplier')}{card('thrown_away', 'delete', 'Thrown away')}{card('fixed', 'build', 'Fixed, sell it again')}</div>}</Field>
      <TextField label="Note" placeholder="Optional" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /><Failed error={save.error} />
    </Sheet>
  );
}

// ─── Archive ─────────────────────────────────────────────────────────────────
export const ArchiveSheet = ({ item, onClose }: P & { item: string }) => <WithItem id={item} title="Archive this item?" icon="inventory_2" onClose={onClose}>{(i) => <Archive i={i} onClose={onClose} />}</WithItem>;
function Archive({ i, onClose }: P & { i: Item }) {
  const { canSave, path } = useBusiness(); const toast = useToast(); const left = i.onHand + i.faulty > 0;
  const save = useSave<void>((_a, key) => api(path(`/stock/${i.id}/archive`), { method: 'POST', key, body: {} }), () => { onClose(); toast('Archived'); });
  return (
    <Sheet title="Archive this item?" icon="inventory_2" danger onClose={onClose} onSubmit={() => !left && canSave && void save.run()} footer={<><Button onClick={onClose}>Cancel</Button><Button look="danger" type="submit" busy={save.busy} disabled={!canSave || left}>Archive item</Button></>}>
      <ItemHead i={i} />{left ? <Notice look="out">{i.onHand ? `${count(i.onHand)} still in stock` : `${plural(i.faulty, 'faulty part')} left`}. Sell, correct or move the stock first.</Notice> : <p>It leaves your stock list. Its history is kept, and you can restore it from Archived.</p>}<Failed error={save.error} />
    </Sheet>
  );
}

// ─── Link to a part ──────────────────────────────────────────────────────────
export const LinkSheet = ({ item, onClose }: P & { item: string }) => <WithItem id={item} title="Link to a part" icon="link" onClose={onClose}>{(i) => <LinkItem i={i} onClose={onClose} />}</WithItem>;
function LinkItem({ i, onClose }: P & { i: Item }) {
  const { canSave, path } = useBusiness(); const toast = useToast(); const [state, set] = useState(() => emptyPicker(i.linked ? '' : i.partNumber ?? '')); const [part, setPart] = useState<CatalogPart | null>(null);
  const save = useSave<string | null>((id, key) => api(path(`/stock/${i.id}`), { method: 'PATCH', key, body: { partMasterId: id } }), (_r, id) => { onClose(); toast(id ? 'Linked' : 'Link removed'); });
  return (
    <Sheet wide title="Link to a part" icon="link" onClose={onClose} onSubmit={() => part && canSave && void save.run(part.id)} footer={<>{i.linked ? <Button look="danger" disabled={!canSave} busy={save.busy} onClick={() => void save.run(null)}>Remove link</Button> : <Button onClick={onClose}>Cancel</Button>}<Button look="primary" type="submit" icon="link" busy={save.busy} disabled={!canSave || !part}>Link</Button></>}>
      <ItemHead i={i} extra={<span className="text-[13px] text-muted">{conditionName[i.condition]}</span>} />{i.part ? <LinkedTo part={i.part} /> : null}
      <PartPicker compact focus state={state} set={set} chosen={part} onChoose={setPart} /><Failed error={save.error} />
    </Sheet>
  );
}
