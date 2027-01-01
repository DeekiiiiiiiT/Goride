import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useActions, type Action } from '../lib/actions';
import { useOnline } from '../lib/device';
import { draftKey, useDraft } from '../lib/drafts';
import { count, plural } from '../lib/format';
import { NO_PERMISSION, nowTold, readyPhone, testPhone, useAllowed } from '../lib/alerts';
import { isApp, openPhoneSettings } from '../lib/phone';
import { useMorningAlerts, useReorder, useSuppliers } from '../lib/queries';
import { amountOf, groupsOf, orderLink, orderText, phoneNumber, tooLong, type Amounts } from '../lib/reorder';
import { useBusiness, useSave } from '../lib/session';
import type { ReorderItem, Supplier, SupplierRef } from '../lib/types';
import { useErrors } from '../lib/useErrors';
import { useReorderFilters } from '../screens/reorder';
import { Button, Icon, IconTile, Notice, PartTile, SelectField, Switch, TextField } from '../ui/kit';
import { Menu, Sheet, useToast } from '../ui/overlay';
import { LoadFailed, Loading } from '../ui/states';

type P = { onClose: () => void };
type Sent = { text: string; lines: { itemId: string; qty: number }[] };
type Kept = { at: number; amounts: Amounts; /** Lists that were opened or copied and not answered yet. */ sent: Record<string, Sent> };
const DAY = 24 * 3600000;
/** Amounts that were changed, on this device for a day (plan §16.8, State). */
export function useAmounts() {
  const { me, business } = useBusiness(); const [kept, set] = useDraft<Kept>(draftKey(me.id, business.id, 'reorder'), () => ({ at: 0, amounts: {}, sent: {} }));
  const live: Kept = Date.now() - kept.at < DAY ? kept : { at: 0, amounts: {}, sent: {} };
  const change = (f: (k: Kept) => Partial<Kept>) => set((k) => { const now = Date.now() - k.at < DAY ? k : { at: 0, amounts: {}, sent: {} }; return { ...now, ...f(now), at: Date.now() }; });
  const without = <T,>(o: Record<string, T>, ids: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !ids.includes(k)));
  return {
    amounts: live.amounts, sent: live.sent,
    setAmount: (id: string, n: number) => change((k) => ({ amounts: { ...k.amounts, [id]: n } })),
    drop: (ids: string[]) => change((k) => ({ amounts: without(k.amounts, ids) })),
    setSent: (supplier: string, s: Sent | null) => change((k) => ({ sent: s && s.lines.length ? { ...k.sent, [supplier]: s } : without(k.sent, [supplier]) })),
  };
}
/** Marks parts as ordered. Someone else got there first: their parts leave the list, and the rest can still be marked. */
export function useMarkOrdered(done: (n: number) => void, left?: (gone: string[]) => void) {
  const { path, business } = useBusiness(); const { drop } = useAmounts(); const toast = useToast(); const qc = useQueryClient();
  const save = useSave<{ itemId: string; qty: number }[]>((items, key) => api(path('/reorder/ordered'), { method: 'POST', key, body: { items } }), (_r, items) => { drop(items.map((i) => i.itemId)); toast(`${plural(items.length, 'part')} marked as ordered`); done(items.length); });
  const at = useRef(left); at.current = left;
  useEffect(() => {
    if (save.error?.status !== 409) return;
    const gone = ((save.error.body.lines ?? []) as { itemId: string }[]).map((l) => l.itemId);
    void qc.invalidateQueries({ queryKey: ['b', business.id] }); at.current?.(gone);
  }, [save.error]); // eslint-disable-line react-hooks/exhaustive-deps
  return save;
}

// ─── Send list ───────────────────────────────────────────────────────────────
export function SendListSheet({ supplier, onClose }: P & { supplier: string }) {
  const { cover, shop } = useReorderFilters(); const q = useReorder(cover, shop); const { business, canSave, shopName } = useBusiness(); const { open } = useActions();
  const { amounts, sent, setSent } = useAmounts(); const asked = sent[supplier]; const [noCopy, setNoCopy] = useState(false); const box = useRef<HTMLParagraphElement>(null);
  const mark = useMarkOrdered(() => { setSent(supplier, null); onClose(); }, (gone) => { if (asked) setSent(supplier, { ...asked, lines: asked.lines.filter((l) => !gone.includes(l.itemId)) }); });
  const g = q.data && groupsOf(q.data).find((x) => x.id === supplier); const items = (g?.items ?? []).map((i) => ({ ...i, qty: amountOf(i, amounts) })).filter((i) => i.qty > 0);
  const title = { title: 'Send list', icon: 'send', onClose };
  if (!q.data && !asked) return <Sheet {...title}>{q.isError ? <LoadFailed what="this list" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={2} />}</Sheet>;
  if (!asked && !items.length) return <Sheet {...title} footer={<Button onClick={onClose}>Close</Button>}>{mark.error ? <Notice look="out">{mark.error.message}</Notice> : <p className="py-4 text-center font-medium">Nothing left to send</p>}</Sheet>;
  const text = asked?.text ?? orderText(g!.name, business.name, items, shopName); const lines = asked?.lines ?? items.map((i) => ({ itemId: i.itemId, qty: i.qty })); const long = tooLong(text, lines.length);
  const ask = () => setSent(supplier, { text, lines });
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setNoCopy(false); } catch {
      setNoCopy(true); if (box.current) window.getSelection()?.selectAllChildren(box.current); // the browser said no: the words are picked out, ready to copy by hand
    }
    ask();
  };
  return (
    <Sheet {...title} onSubmit={() => { if (asked && canSave) void mark.run(asked.lines); }} footer={<div className="flex flex-col-reverse gap-3 md:contents">{asked
      ? <><Button onClick={() => { setSent(supplier, null); setNoCopy(false); }}>Not yet</Button><Button look="primary" type="submit" icon="check" busy={mark.busy} disabled={!canSave}>Mark {plural(asked.lines.length, 'part')} as ordered</Button></>
      : <><Button look={long ? 'primary' : 'secondary'} icon="content_copy" disabled={!canSave} onClick={() => void copy()}>Copy</Button>{long ? null : canSave ? <a href={orderLink(text, g?.phone ?? null)} target="_blank" rel="noopener noreferrer" onClick={ask} className="btn btn-primary"><Icon name="chat" /><span>Open WhatsApp</span></a> : <Button look="primary" icon="chat" disabled>Open WhatsApp</Button>}</>}</div>}>
      {g ? <div className="flex items-center gap-3"><IconTile name="local_shipping" /><span className="min-w-0 flex-1"><span className="block font-heading font-semibold">{g.name}</span><span className="num block text-[13px] text-muted">{g.phone ?? 'No phone saved'}</span></span>{!g.phone && !asked ? <Button className="!px-4" disabled={!canSave} onClick={() => open({ do: 'supplier', id: supplier, then: { do: 'send-list', supplier } })}>Add phone</Button> : null}</div> : null}
      <p ref={box} data-testid="order-text" className="tile whitespace-pre-line p-4 text-[15px] leading-7">{text}</p>
      {long && !asked ? <Notice>This list is too long for a WhatsApp link. Copy it, then paste it in the chat.</Notice> : null}
      {noCopy ? <Notice>Your browser didn't let us copy. Press and hold the list to copy it.</Notice> : null}
      {mark.error ? <Notice look="out">{mark.error.message}</Notice> : null}
      {asked ? <p role="status" className="font-heading text-[17px] font-semibold">Did you send it?</p> : null}
    </Sheet>
  );
}

// ─── Suppliers ───────────────────────────────────────────────────────────────
/** Add or change one supplier. `onDone` gets the one that was saved, or the one that already has this name. */
export function SupplierForm({ s, onClose, onDone, useExisting }: P & { s?: Supplier; onDone: (id: string) => void; /** Picking one: the supplier with the same name will do. */ useExisting?: boolean }) {
  const { canSave, path } = useBusiness(); const toast = useToast(); const [f, set] = useState({ name: s?.name ?? '', phone: s?.phone ?? '', note: s?.note ?? '' }); const [errors, setErrors] = useErrors(f); const [removing, setRemoving] = useState(false);
  const save = useSave<void, { supplierId: string }>((_a, key) => api(path(`/suppliers${s ? `/${s.id}` : ''}`), { method: s ? 'PATCH' : 'POST', key, body: { name: f.name.trim(), phone: f.phone.trim() || null, note: f.note.trim() || null } }), (r) => { toast(s ? 'Saved' : 'Supplier added'); onDone(r.supplierId); });
  const remove = useSave<void>((_a, key) => api(path(`/suppliers/${s!.id}`), { method: 'DELETE', key }), () => { toast('Supplier removed'); onClose(); });
  useEffect(() => { const e = save.error; if (e) setErrors(e.code === 'duplicate_supplier' ? { name: e.message } : e.fieldErrors); }, [save.error]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = () => {
    const e: Record<string, string> = {}; if (!f.name.trim()) e.name = 'Enter a name.'; if (f.phone.trim() && !phoneNumber(f.phone)) e.phone = 'Check this phone number.';
    setErrors(e); if (!Object.keys(e).length && canSave) void save.run();
  };
  if (removing && s) return (
    <Sheet title="Remove this supplier?" icon="delete" danger onClose={onClose} onSubmit={() => canSave && void remove.run()} footer={<><Button onClick={() => setRemoving(false)}>Cancel</Button><Button look="danger" type="submit" busy={remove.busy} disabled={!canSave}>Remove supplier</Button></>}>
      <p><strong>{s.name}</strong> leaves your list{s.parts ? ` and comes off ${plural(s.parts, 'part')}` : ''}. Old deliveries keep the name.</p>{remove.error ? <Notice look="out">{remove.error.message}</Notice> : null}
    </Sheet>
  );
  const box = (k: keyof typeof f) => ({ value: f[k], error: errors[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ ...f, [k]: e.target.value }) });
  const twin = save.error?.code === 'duplicate_supplier' && errors.name ? (save.error.body.supplierId as string) : null;
  return (
    <Sheet title={s ? 'Supplier' : 'Add supplier'} icon="local_shipping" onClose={onClose} onSubmit={submit} menu={s ? <Menu items={[{ label: 'Remove supplier', icon: 'delete', danger: true, disabled: !canSave, onPick: () => setRemoving(true) }]} /> : null}
      footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" busy={save.busy} disabled={!canSave}>Save</Button></>}>
      <TextField label="Name" maxLength={80} data-autofocus={!s || undefined} {...box('name')} />{twin && useExisting ? <Button className="w-fit" onClick={() => onDone(twin)}>Use that one</Button> : null}
      <TextField label="Phone (WhatsApp)" type="tel" autoComplete="off" maxLength={40} placeholder="876-555-0142" {...box('phone')} /><TextField label="Note" maxLength={300} placeholder="Optional" {...box('note')} />
      {save.error && !Object.keys(save.error.fieldErrors).length && save.error.code !== 'duplicate_supplier' ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}
export function SupplierSheet({ id, then, onClose }: P & { id?: string; then?: Action }) {
  const q = useSuppliers(); const { open } = useActions(); const s = q.data?.suppliers.find((x) => x.id === id); const [first, setFirst] = useState(s);
  useEffect(() => { if (!first && s) setFirst(s); }, [first, s]); // held still while it's being changed
  const done = () => (then ? open(then) : onClose());
  if (id && !first) return <Sheet title="Supplier" icon="local_shipping" onClose={onClose}>{q.isError || q.data ? <LoadFailed what="this supplier" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={2} />}</Sheet>;
  return <SupplierForm key={first?.id ?? 'new'} s={first} onClose={onClose} onDone={done} />;
}
/** A list to pick from. Managers can add one without leaving the form they're in. */
export function SupplierSelect({ value, now, onChange, label = 'Supplier', none = 'No supplier', error }: { value: string; /** The part's own supplier, to show while the list loads. */ now?: SupplierRef | null; onChange: (id: string) => void; label?: string; none?: string; error?: string | null }) {
  const { isManager, canSave } = useBusiness(); const q = useSuppliers(); const [adding, setAdding] = useState(false); const [added, setAdded] = useState<string | null>(null);
  const list: SupplierRef[] = q.data?.suppliers ?? (now ? [now] : []);
  // Removed meanwhile: what the box shows and what is saved stay the same.
  useEffect(() => { if (q.data && !q.isFetching && value && value !== added && !q.data.suppliers.some((s) => s.id === value)) onChange(''); }, [q.data, q.isFetching, value, added]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <SelectField label={label} error={error} value={list.some((s) => s.id === value) ? value : ''} onChange={(e) => (e.target.value === '+' ? setAdding(true) : onChange(e.target.value))}>
        <option value="">{none}</option>{list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}{isManager && canSave ? <option value="+">+ Add supplier</option> : null}</SelectField>
      {adding ? <SupplierForm useExisting onClose={() => setAdding(false)} onDone={(id) => { setAdded(id); setAdding(false); onChange(id); }} /> : null}
    </>
  );
}
/** One part, or everything under "No supplier yet". */
export function PickSupplierSheet({ item, onClose }: P & { item?: string }) {
  const { cover, shop } = useReorderFilters(); const q = useReorder(cover, shop);
  if (!q.data) return <Sheet title={item ? 'Change supplier' : 'Pick supplier'} icon="local_shipping" onClose={onClose}>{q.isError ? <LoadFailed what="your list" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={2} />}</Sheet>;
  return <PickSupplier item={item} items={q.data.items} onClose={onClose} />;
}
function PickSupplier({ item, items, onClose }: P & { item?: string; items: ReorderItem[] }) {
  const { canSave, path } = useBusiness(); const toast = useToast();
  const [parts] = useState(() => items.filter((i) => (item ? i.itemId === item : !i.supplierId))); const [off, setOff] = useState<string[]>([]); const was = item ? parts[0]?.supplierId ?? '' : '';
  const [to, setTo] = useState(was); const [tried, setTried] = useState(false); const ids = parts.map((p) => p.itemId).filter((x) => !off.includes(x));
  const save = useSave<void>((_a, key) => api(path('/reorder/supplier'), { method: 'POST', key, body: { itemIds: ids, supplierId: to || null } }), () => { onClose(); toast('Supplier saved'); });
  const wrong = !to && !was;
  return (
    <Sheet title={item ? 'Change supplier' : 'Pick supplier'} icon="local_shipping" onClose={onClose} onSubmit={() => { setTried(true); if (to === was) { if (was) onClose(); return; } if (!wrong && ids.length && canSave) void save.run(); }}
      footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" busy={save.busy} disabled={!canSave || !ids.length}>Save</Button></>}>
      {parts.length === 1 ? <div className="card flex items-center gap-3 p-3"><PartTile name={parts[0].name} /><span className="min-w-0"><span className="block font-semibold">{parts[0].name}</span><span className="block text-[13px] text-muted">{parts[0].brand}</span></span></div> : null}
      <SupplierSelect value={to} onChange={setTo} none={was ? 'No supplier' : 'Choose a supplier'} error={tried && wrong ? 'Pick a supplier.' : null} />
      {parts.length > 1 ? <fieldset className="flex flex-col"><legend className="pb-1 text-[13px] font-medium text-muted">For these parts</legend>{parts.map((p) => <label key={p.itemId} className="flex min-h-12 cursor-pointer items-center gap-3 border-b border-line py-1 last:border-0"><input type="checkbox" checked={!off.includes(p.itemId)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== p.itemId) : [...off, p.itemId])} className="h-6 w-6 shrink-0" /><span className="min-w-0"><span className="block font-medium">{p.name}</span>{p.brand ? <span className="block text-[13px] text-muted">{p.brand}</span> : null}</span></label>)}</fieldset> : null}
      {!parts.length ? <p className="text-muted">Every part has a supplier.</p> : null}
      {save.error ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}

// ─── Morning alerts ──────────────────────────────────────────────────────────
/** Turning the phone's switch on starts with Android: its question, then this phone's own details. */
function usePhoneSwitch(done: (on: boolean) => void) {
  const { path } = useBusiness();
  return useSave<boolean>(async (push, key) => { if (push && isApp) await readyPhone('reorder'); return api(path('/morning-alerts'), { method: 'PATCH', key, body: { push } }); }, (_r, on) => done(on));
}
/** Sent to the phone's settings from here: back with it allowed, the switch goes on by itself. */
function useWanted(allowed: string | null, turnOn: () => void) {
  const wanted = useRef(false);
  useEffect(() => { if (allowed === 'yes' && wanted.current) { wanted.current = false; turnOn(); } }, [allowed]); // eslint-disable-line react-hooks/exhaustive-deps
  return wanted;
}
const OffHere = ({ onOpen }: { onOpen?: () => void }) => <Notice action={<Button onClick={() => { onOpen?.(); void openPhoneSettings('alerts'); }}>Open settings</Button>}>Notifications are off for this app.</Notice>;

export function MorningAlertsSheet({ onClose }: P) {
  const q = useMorningAlerts(); const { path } = useBusiness(); const online = useOnline(); const toast = useToast(); const [allowed, look] = useAllowed('reorder');
  const mail = useSave<boolean>((on, key) => api(path('/morning-email'), { method: 'PATCH', key, body: { on } }), (_r, on) => toast(on ? 'Morning email is on' : 'Morning email is off'));
  const phone = usePhoneSwitch((on) => { void look(); toast(on ? 'Phone alerts are on' : 'Phone alerts are off'); });
  const test = useSave<void>(() => testPhone(), () => toast('Sent. It should arrive in a few seconds.'));
  const wanted = useWanted(allowed, () => void phone.run(true));
  const off = isApp && (allowed === 'no' || phone.error?.code === NO_PERMISSION);
  const on = !!q.data?.push && (!isApp || allowed === 'yes'); const busy = phone.busy || mail.busy;
  const flip = (next: boolean) => { if (next && allowed === 'no') { wanted.current = true; void openPhoneSettings('alerts'); } else void phone.run(next); };
  const error = mail.error ?? (phone.error?.code === NO_PERMISSION ? null : phone.error) ?? test.error;
  return (
    <Sheet title="Morning alerts" icon="notifications" onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}>
      {q.data ? <>
        <div className="flex items-center gap-4"><span className="min-w-0 flex-1"><span className="block font-medium">Alert my phone</span>{isApp || q.data.phones ? null : <span className="block text-[13px] text-muted">Sign in on the Android app to use this.</span>}</span>{isApp || q.data.phones ? <Switch label="Alert my phone" on={phone.busy ? !on : on} disabled={!online || busy || (isApp && !allowed)} onChange={flip} /> : null}</div>
        {off ? <OffHere onOpen={() => { wanted.current = true; }} /> : null}
        {isApp && on ? <Button icon="notifications_active" busy={test.busy} disabled={!online || busy} onClick={() => void test.run()}>Send a test</Button> : null}
        <div className="flex items-center gap-4 border-t border-line pt-4"><span className="min-w-0 flex-1 font-medium">Email me what to reorder</span><Switch label="Morning email" on={mail.busy ? !q.data.email : q.data.email} disabled={!online || busy} onChange={(v) => void mail.run(v)} /></div>
        <p className="text-[13px] text-muted">From 7:00 am, only when there's something new.</p>
      </> : q.isError ? <LoadFailed what="this setting" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={2} />}
      {error ? <Notice look="out">{error.message}</Notice> : null}
    </Sheet>
  );
}

/** Shown once on a phone, over Reorder with something on the list. Android's own question comes only after Turn on (P1-105). */
export function PhoneAlertsSheet({ onClose }: P) {
  const online = useOnline(); const toast = useToast(); useEffect(nowTold, []);
  const save = usePhoneSwitch(() => { toast('Phone alerts are on'); onClose(); }); const [allowed, look] = useAllowed('reorder'); const wanted = useWanted(allowed, () => void save.run(true));
  return (
    <Sheet title="Alerts on your phone" icon="notifications" onClose={onClose} onSubmit={() => void save.run(true)}
      footer={<><Button onClick={onClose}>Not now</Button><Button look="primary" type="submit" busy={save.busy} disabled={!online}>Turn on</Button></>}>
      <div className="card flex items-center gap-3 p-4" role="img" aria-label="An alert: Time to reorder, 5 new parts on your list"><IconTile name="bolt" /><span className="min-w-0 flex-1"><span className="flex justify-between gap-2 text-[13px] text-muted"><span>Plug Partners</span><span>7:00 am</span></span><span className="block font-semibold">Time to reorder</span><span className="block text-muted">5 new parts on your list</span></span></div>
      <p>At 7:00 am, only when there's something new.</p>
      {save.error?.code === NO_PERMISSION ? <OffHere onOpen={() => { wanted.current = true; void look(); }} /> : save.error ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}
