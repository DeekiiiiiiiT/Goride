import { useState } from 'react';
import { api } from '../lib/api';
import { addDays, dayOf, plural } from '../lib/format';
import { useServices } from '../lib/queries';
import { formOf, PARTS, serviceIcon, SIZES, toSend, type Service, type ServiceForm, type ShopServices } from '../lib/services';
import { useBusiness, useSave } from '../lib/session';
import { useErrors } from '../lib/useErrors';
import { Button, Field, fromMoney, Icon, MoneyField, Notice, RoundButton, Segments, Switch, TextField, toMoney } from '../ui/kit';
import { Sheet, useToast } from '../ui/overlay';
import { LoadFailed, Loading } from '../ui/states';

type P = { shop: string; onClose: () => void };
function useShopServices(shop: string) { const q = useServices(shop); return { d: q.data, wait: q.isError ? <LoadFailed what="your services" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={2} /> }; }

/** P16: off, a set price, or a look first. */
export function ServiceSheet({ shop, service, onClose }: P & { service: string }) {
  const { d, wait } = useShopServices(shop); const s = d?.services.find((x) => x.service === service);
  if (!s) return <Sheet title="Service" icon="build" onClose={onClose}>{d ? <p className="text-muted">Roam took this service off the list.</p> : wait}</Sheet>;
  return <OneService key={service} s={s} shop={shop} onClose={onClose} />;
}
function OneService({ s, shop, onClose }: P & { s: Service }) {
  const { path, canSave } = useBusiness(); const toast = useToast(); const [f, set] = useState<ServiceForm>(() => { const x = formOf(s); return x.mode === 'off' && !s.mode ? { ...x, mode: 'set' } : x; }); const [errors, setErrors] = useErrors(f);
  const save = useSave<Record<string, unknown>>((body, key) => api(path(`/shops/${shop}/services`), { method: 'PUT', key, body: { services: [body] } }), (_r, body) => { onClose(); toast(body.on ? `${s.name} is on` : `${s.name} is off`); });
  const go = () => { const r = toSend(s.service, f); setErrors(r.errors); if (r.body && !Object.keys(r.errors).length) void save.run(r.body); };
  // The first size they fill in goes for all, when they say it's the same.
  const same = (on: boolean) => { const v = f.car || f.suv || f.pickup; set({ ...f, same: on, car: on ? v : f.car, suv: on ? f.suv : f.suv || v, pickup: on ? f.pickup : f.pickup || v }); };
  return (
    <Sheet title={s.name} icon={serviceIcon(s.service)} onClose={onClose} onSubmit={go} footer={<><Button className="max-md:hidden" onClick={onClose}>Cancel</Button><Button look="primary" type="submit" busy={save.busy} disabled={!canSave}>Save</Button></>}>
      <Segments label="How it's priced" value={f.mode} options={[{ value: 'off', label: 'Off' }, { value: 'set', label: 'Set price' }, { value: 'look', label: 'Look first' }]} onChange={(mode) => set({ ...f, mode })} />
      {f.mode === 'off' ? <p className="text-[14px] text-muted">Customers don't see it.</p> : f.mode === 'look' ? <p className="text-[14px] text-muted">Customers see “Price after a look”.</p> : <>
        <div className="flex min-h-12 items-center justify-between gap-3"><span className="font-medium">Same price for every size</span><Switch label="Same price for every size" on={f.same} onChange={same} /></div>
        {f.same ? <MoneyField label="Price" tip="The full price the customer pays, with tax." value={f.car} error={errors.car} onValue={(car) => set({ ...f, car })} />
          : <div className="grid gap-3 md:grid-cols-3">{SIZES.map((z) => <MoneyField key={z.key} label={z.name} tip={z.key === 'car' ? "The full price the customer pays, with tax. Leave a size empty if you don't do it." : undefined} value={f[z.key]} error={errors[z.key]} onValue={(v) => set({ ...f, [z.key]: v })} />)}</div>}
        <div><Segments label="Parts" value={f.parts ?? ('' as never)} options={PARTS.map(({ value, label }) => ({ value, label }))} onChange={(parts) => set({ ...f, parts })} />{errors.parts ? <p role="alert" className="mt-1.5 flex items-start gap-1.5 text-[13px] text-danger"><Icon name="error" size={16} className="mt-0.5" />{errors.parts}</p> : null}</div>
      </>}
      {f.mode === 'off' ? null : <TextField label="Note" placeholder={f.mode === 'set' ? 'e.g. 4 litres, 5W-30' : ''} maxLength={80} value={f.note} error={errors.note} hint={f.note.length > 60 ? `${80 - f.note.length} left` : undefined} onChange={(e) => set({ ...f, note: e.target.value })} />}
      {save.error && !Object.keys(save.error.fieldErrors ?? {}).length ? <Notice look="out">{save.error.message}</Notice> : save.error?.fieldErrors?.note ? <Notice look="out">{save.error.fieldErrors.note}</Notice> : null}
    </Sheet>
  );
}

/** "Something's wrong": does the shop look at problems, and what looking costs (R11). */
export function ProblemFeeSheet({ shop, onClose }: P) {
  const { d, wait } = useShopServices(shop);
  return d ? <ProblemFee key={d.shopId} d={d} onClose={onClose} /> : <Sheet title="Something's wrong" icon="warning" onClose={onClose}>{wait}</Sheet>;
}
function ProblemFee({ d, onClose }: { d: ShopServices; onClose: () => void }) {
  const o = d.orders; const { path, canSave } = useBusiness(); const toast = useToast(); const [on, setOn] = useState(o.problems); const [v, setV] = useState(fromMoney(o.fee)); const [off, setOff] = useState(o.feeOff); const [bad, setBad] = useState('');
  const save = useSave<void>((_a, key) => api(path(`/shops/${d.shopId}/orders`), { method: 'PUT', key, body: on ? { problems: true, fee: toMoney(v), feeOff: off } : { problems: false } }), () => { onClose(); toast('Saved'); });
  const go = () => { const n = toMoney(v); const e = !on ? '' : n === null ? 'Enter the fee, or 0 for a free check' : n > 9_999_999.99 ? "That's too much" : ''; setBad(e); if (!e) void save.run(); };
  return (
    <Sheet title="Something's wrong" icon="warning" onClose={onClose} onSubmit={go} footer={<><Button className="max-md:hidden" onClick={onClose}>Cancel</Button><Button look="primary" type="submit" busy={save.busy} disabled={!canSave}>Save</Button></>}>
      <div className="flex min-h-12 items-center justify-between gap-3"><span className="font-medium">Look at a car with a problem</span><Switch label="Look at a car with a problem" on={on} onChange={setOn} /></div>
      {on ? <>
        <MoneyField label="Checking fee" tip="What a customer pays for you to find the problem. 0 is a free check." value={v} error={bad} onValue={(x) => { setV(x); setBad(''); }} />
        <div className="flex min-h-12 items-center justify-between gap-3"><span className="font-medium">Take the fee off if we fix the problem</span><Switch label="Take the fee off if we fix the problem" on={off} onChange={setOff} /></div>
      </> : null}
      {save.error ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}

/** Days with no cars, by the shop's own calendar (R16b). */
export function ClosedDaysSheet({ shop, onClose }: P) {
  const { d, wait } = useShopServices(shop);
  return d ? <ClosedDays key={d.shopId} d={d} onClose={onClose} /> : <Sheet title="Closed days" icon="calendar_today" onClose={onClose}>{wait}</Sheet>;
}
function ClosedDays({ d, onClose }: { d: ShopServices; onClose: () => void }) {
  const { path, canSave } = useBusiness(); const toast = useToast(); const { today } = d.orders; const [days, setDays] = useState(d.orders.closedDays); const [pick, setPick] = useState(''); const [bad, setBad] = useState('');
  const save = useSave<void, { jobsThatDay?: number }>((_a, key) => api(path(`/shops/${d.shopId}/orders`), { method: 'PUT', key, body: { closedDays: days } }), (r) => { onClose(); toast(r.jobsThatDay ? `Saved. ${plural(r.jobsThatDay, 'job is', 'jobs are')} booked on a closed day` : 'Saved'); });
  const add = (v: string) => { if (!v) return; const e = v < today ? 'Pick today or later' : v > addDays(today, 366) ? 'Pick a day within a year' : days.length >= 60 ? '60 days at most' : ''; setBad(e); if (e) return; setDays([...new Set([...days, v])].sort()); setPick(''); };
  const same = JSON.stringify(days) === JSON.stringify(d.orders.closedDays);
  return (
    <Sheet title="Closed days" icon="calendar_today" onClose={onClose} onSubmit={() => { if (pick) add(pick); else if (same) onClose(); else void save.run(); }} footer={<><Button className="max-md:hidden" onClick={onClose}>Cancel</Button><Button look="primary" type="submit" busy={save.busy} disabled={!canSave || same || !!pick}>Save</Button></>}>
      <Field label="Add a day" error={bad}>{(p) => <div className="flex gap-2"><input {...p} type="date" min={today} max={addDays(today, 366)} className="field min-w-0 flex-1" value={pick} onChange={(e) => { setPick(e.target.value); setBad(''); }} /><Button icon="add" disabled={!pick} onClick={() => add(pick)}>Add</Button></div>}</Field>
      {days.length ? <ul aria-label="Closed days" className="card">{days.map((x) => <li key={x} className="flex min-h-14 items-center justify-between gap-3 border-b border-line pl-4 pr-1 last:border-0"><span className="font-medium">{dayOf(x, x.slice(0, 4) !== today.slice(0, 4))}</span><RoundButton icon="close" label={`Open on ${dayOf(x)}`} className="!border-transparent !bg-transparent" onClick={() => setDays(days.filter((y) => y !== x))} /></li>)}</ul> : <p className="text-[14px] text-muted">Your weekly hours count for every other day.</p>}
      {save.error ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}
