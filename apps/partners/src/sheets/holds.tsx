import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useActions } from '../lib/actions';
import { api } from '../lib/api';
import { addDays, count, dayTime, isoDay, money } from '../lib/format';
import { dayProblem, freeOf, holdText, isMissing, LAST_DAY, mostFrom, untilBody, untilText, untilWords, UNTILS, type Until } from '../lib/holds';
import { niceNumber } from '../lib/holdAsks';
import { useHolds, useItem } from '../lib/queries';
import { orderLink, phoneNumber } from '../lib/reorder';
import { useBusiness, useSave } from '../lib/session';
import type { Counts, Hold, Item } from '../lib/types';
import { Badge, Button, Chips, Field, Icon, Notice, PartTile, Row, Stepper, TextField } from '../ui/kit';
import { Menu, Sheet, useToast } from '../ui/overlay';
import { PickItem } from '../ui/search';
import { LoadFailed, Loading } from '../ui/states';
import { ItemHead } from './stock';

type P = { onClose: () => void };
const TITLE = { title: 'Hold for a customer', icon: 'bookmark' };
const Ended = ({ onClose }: P) => <Sheet {...TITLE} onClose={onClose} footer={<Button look="primary" onClick={onClose}>OK</Button>}><p>This hold has ended.</p></Sheet>;

/** A new hold. From the Holds page it asks for the part first. */
export function HoldSheet({ item, onClose }: P & { item?: string }) {
  const [id, setId] = useState(item); const q = useItem(id);
  if (!id) return <Sheet {...TITLE} onClose={onClose}><PickItem label="Scan a barcode or search parts" onPick={(i) => setId(i.id)} focus /></Sheet>;
  if (!q.data) return <Sheet {...TITLE} onClose={onClose}>{q.isError ? <LoadFailed what="this part" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={2} />}</Sheet>;
  return <HoldForm key={id} i={q.data} again={() => void q.refetch()} onClose={onClose} change={item ? undefined : () => setId(undefined)} />;
}
export function ChangeHoldSheet({ id, onClose }: P & { id: string }) {
  const list = useHolds(); const found = list.data?.holds.find((h) => h.id === id); const [h] = useState(found); const now = h ?? found; const q = useItem(now?.itemId);
  if (!now) return list.data ? <Ended onClose={onClose} /> : <Sheet {...TITLE} onClose={onClose}>{list.isError ? <LoadFailed what="this hold" error={list.error} retry={() => void list.refetch()} /> : <Loading rows={2} />}</Sheet>;
  if (!q.data) return <Sheet {...TITLE} onClose={onClose}>{q.isError ? <LoadFailed what="this part" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={2} />}</Sheet>;
  return <HoldForm key={now.id} i={q.data} h={now} again={() => void q.refetch()} onClose={onClose} />;
}
function HoldForm({ i, h, again, change, onClose }: P & { i: Item; /** Being changed, or held again after it ran out. */ h?: Hold; again: () => void; change?: () => void }) {
  const { canSave, path } = useBusiness(); const toast = useToast(); const back = !!h?.ranOut;
  const [qty, setQty] = useState(h?.qty ?? 1); const [name, setName] = useState(h?.customer ?? ''); const [phone, setPhone] = useState(h?.phone ?? ''); const [tried, setTried] = useState(false);
  const [until, setUntil] = useState<Until | null>(h && !back ? null : 'tomorrow'); const [picked, setPicked] = useState('');
  const own = h && !h.ranOut ? h.qty : 0; const free = Math.max(mostFrom(i, h ?? null), own); const many = qty > free;
  const problem = { name: !name.trim() ? "Enter the customer's name." : null, phone: phone.trim() && !phoneNumber(phone) ? 'Check this phone number.' : null, day: until === 'day' ? dayProblem(picked) : null };
  const save = useSave<void, Counts>((_a, key) => api(path(h ? `/holds/${h.id}` : '/holds'), { method: h ? 'PATCH' : 'POST', key, body: { ...(h ? {} : { itemId: i.id }), qty, name: name.trim(), phone: phone.trim() || null, ...(until ? untilBody(until, picked) : {}) } }),
    () => { onClose(); toast(h && !back ? 'Hold saved' : `${count(qty)} held for ${name.trim()}`); });
  useEffect(() => { if (save.error?.code === 'not_free') again(); }, [save.error]); // eslint-disable-line react-hooks/exhaustive-deps
  const say = until ? untilWords(until, picked) : h ? `Until ${untilText(h)}` : null; const none = free === 0;
  return (
    <Sheet title={back ? 'Hold it again' : h ? 'Change the hold' : TITLE.title} icon="bookmark" onClose={onClose} onSubmit={() => { setTried(true); if (canSave && !none && !many && !problem.name && !problem.phone && !problem.day) void save.run(); }}
      footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" icon="bookmark" busy={save.busy} disabled={!canSave || none || many}>{h && !back ? 'Save' : `Hold ${count(qty)}`}</Button></>}>
      <ItemHead i={i} onChange={change} />
      {none ? <Notice look="out">None are free to hold.</Notice> : <>
        <Field label="How many" error={many ? `Only ${count(free)} free to hold.` : null}>{() => <div className="w-fit"><Stepper value={qty} max={free} onChange={(n) => { setQty(n); save.setError(null); }} /></div>}</Field>
        <div className="grid gap-4 md:grid-cols-2 md:gap-3"><TextField label="Customer's name" autoComplete="off" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} error={tried ? problem.name : null} />
          <TextField label="Phone" type="tel" autoComplete="off" placeholder="Optional" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} error={tried ? problem.phone : null} /></div>
        <Field label="Until">{() => <Chips label="Until" value={until} onChange={setUntil} options={UNTILS} />}</Field>
        {until === 'day' ? <Field label="Day" error={picked || tried ? problem.day : null}>{(p) => <input {...p} ref={(e) => { if (e && !e.dataset.seen) { e.dataset.seen = '1'; e.closest('form')?.querySelector('.overflow-y-auto')?.scrollTo({ top: 9999 }); } }} type="date" className="field" min={isoDay()} max={addDays(isoDay(), LAST_DAY)} value={picked} onChange={(e) => setPicked(e.target.value)} />}</Field> : null}
        {say && !problem.day ? <p aria-live="polite" className="flex items-center gap-2 text-[14px] text-muted"><Icon name="schedule" size={18} />{say}</p> : null}</>}
      {save.error && !(save.error.code === 'not_free' && (many || none)) ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}

export function OpenHoldSheet({ id, onClose }: P & { id: string }) {
  const { business, canSave, shopName, openShops } = useBusiness(); const { open } = useActions(); const list = useHolds(); const h = list.data?.holds.find((x) => x.id === id);
  if (!h) return list.data ? <Ended onClose={onClose} /> : <Sheet {...TITLE} onClose={onClose}>{list.isError ? <LoadFailed what="this hold" error={list.error} retry={() => void list.refetch()} /> : <Loading rows={2} />}</Sheet>;
  const to = phoneNumber(h.phone);
  return (
    <Sheet title={h.customer} icon="bookmark" onClose={onClose} menu={<Menu items={holdMenu(h, canSave, open)} />}
      footer={<>{h.ranOut ? <Button icon="bookmark" disabled={!canSave} onClick={() => open({ do: 'hold-edit', id: h.id })}>Hold again</Button> : null}<Button look="primary" icon="shopping_cart" disabled={!canSave || h.onHand === 0} onClick={() => open({ do: 'sell', item: h.itemId, hold: h.id })}>Sell</Button></>}>
      <Link to={`/stock/${h.itemId}`} replace className="card flex items-center gap-3 p-3 hover:border-primary"><PartTile name={h.name} photo={h.photo} /><span className="min-w-0 flex-1"><span className="block font-semibold">{h.name}</span><span className="block text-[13px] text-muted">{[h.brand, openShops.length > 1 ? shopName(h.shopId) : null].filter(Boolean).join(' · ')}</span></span><Icon name="chevron_right" className="text-muted" /></Link>
      {isMissing(h) ? <Notice look="out">Only {count(h.onHand)} in stock, and {count(h.held)} {h.held === 1 ? 'is' : 'are'} held.</Notice> : null}
      <dl><Row label="How many"><span className="num">{count(h.qty)}</span></Row><Row label="Price each"><span className="num">{money(h.price)}</span></Row><Row label={h.ranOut ? 'Ran out' : 'Until'}>{untilText(h)}</Row><Row label="Phone"><span className="num">{h.phone ? niceNumber(h.phone) : '—'}</span></Row>{h.asked ? <Row label="From">Roam Plug</Row> : null}<Row label="Held by">{h.who} · {dayTime(h.at)}</Row></dl>
      {to ? <div className="flex gap-3 *:flex-1"><a href={`tel:+${to}`} className="btn btn-secondary"><Icon name="call" /><span>Call</span></a><a href={orderLink(holdText(h, business.name), h.phone)} target="_blank" rel="noopener noreferrer" className="btn btn-secondary"><Icon name="chat" /><span>WhatsApp</span></a></div> : null}
    </Sheet>
  );
}
export const holdMenu = (h: Hold, canSave: boolean, open: ReturnType<typeof useActions>['open']) => [
  { label: h.ranOut ? 'Hold again' : 'Change', icon: h.ranOut ? 'bookmark' : 'edit', disabled: !canSave, onPick: () => open({ do: 'hold-edit', id: h.id }) },
  { label: 'Let it go', icon: 'bookmark_remove', danger: true, disabled: !canSave, onPick: () => open({ do: 'let-go', id: h.id }) },
];
export function LetGoSheet({ id, onClose }: P & { id: string }) {
  const { canSave, path } = useBusiness(); const toast = useToast(); const list = useHolds(); const h = list.data?.holds.find((x) => x.id === id);
  const save = useSave<void>((_a, key) => api(path(`/holds/${id}`), { method: 'DELETE', key }), () => { onClose(); toast('Let go'); });
  if (!h) return list.data && !save.busy ? <Ended onClose={onClose} /> : <Sheet {...TITLE} onClose={onClose}>{list.isError ? <LoadFailed what="this hold" error={list.error} retry={() => void list.refetch()} /> : <Loading rows={1} />}</Sheet>;
  return (
    <Sheet title="Let it go?" icon="bookmark_remove" danger onClose={onClose} onSubmit={() => canSave && void save.run()} footer={<><Button onClick={onClose}>Cancel</Button><Button look="danger" type="submit" busy={save.busy} disabled={!canSave}>Let it go</Button></>}>
      <p>{h.ranOut ? '' : `${count(h.qty)} ${h.name} can be sold to anyone again. `}{h.customer}'s details are erased{h.asked && !h.ranOut ? ', and they are told' : ''}.</p>
      {save.error ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}
/** On a part's page. */
export function PartHolds({ i }: { i: Item }) {
  const { open } = useActions(); const list = useHolds(i.held > 0); const mine = (list.data?.holds ?? []).filter((h) => h.itemId === i.id);
  if (!i.held) return null;
  return (
    <section className="card flex flex-col gap-1 p-4 md:p-6"><div className="mb-1 flex items-center gap-3"><h2 className="flex-1">Held for customers</h2>{i.held > i.onHand ? <Badge look="out">Only {count(i.onHand)} in stock</Badge> : <span className="text-[13px] text-muted">{count(freeOf(i))} free</span>}</div>
      {!list.data ? list.isError ? <LoadFailed what="the holds" error={list.error} retry={() => void list.refetch()} /> : <Loading rows={1} />
        : <ul>{mine.map((h) => <li key={h.id} className="border-b border-line last:border-0"><button type="button" onClick={() => open({ do: 'hold-open', id: h.id })} className="flex min-h-14 w-full items-center gap-3 py-2 text-left hover:text-primary"><Icon name="bookmark" className="text-primary" /><span className="min-w-0 flex-1"><span className="block font-medium">{h.customer}</span><span className="block text-[13px] text-muted">{h.ranOut ? 'Ran out' : `Until ${untilText(h)}`}</span></span><span className="num font-bold">{count(h.qty)}</span><Icon name="chevron_right" className="text-muted" /></button></li>)}</ul>}
    </section>
  );
}
