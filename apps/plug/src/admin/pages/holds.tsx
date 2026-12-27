import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useOnline, usePhone } from '../lib/device';
import { count, dayWord } from '../lib/format';
import { useHolds, type HoldShop, type OffShop } from '../lib/queries';
import { useMe, useSave } from '../lib/session';
import { useFilters, useSheet } from '../lib/url';
import { Page } from '../frame';
import { Button, Problem, Thing } from '../ui/kit';
import { Board } from '../ui/board';
import { Sheet, useToast } from '../ui/overlay';
import { LoadFailed, Loading, State } from '../ui/states';
import { DaysPick, daysOf } from './wanted';

/** How asking a shop to hold a part goes. Only numbers by shop: never a customer. */
export function Holds() {
  const { canAct } = useMe(); const [p, put] = useFilters(); const phone = usePhone(); const days = daysOf(p); const q = useHolds(days); const d = q.data; const { sheet, open, close } = useSheet(); const [shop, setShop] = useState<OffShop | null>(null); const pick = <DaysPick value={days} onPick={(v) => put({ days: v })} />;
  const to = (s: { businessId: string }) => `/businesses/${s.businessId}/shops`; const share = (s: HoldShop) => <span aria-hidden="true" className="mt-2 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-raised">{([[s.yes, '#1fa463'], [s.no, '#9aa0c3'], [s.missed, '#ffb020']] as const).map(([n, c]) => (n ? <span key={c} style={{ width: `${(n / s.asked) * 100}%`, background: c }} /> : null))}</span>;
  return (
    <Page title="Holds" back={phone ? '/more' : undefined} actions={pick}>{phone ? pick : null}
      {q.isPending ? <Loading rows={5} /> : !d ? <LoadFailed what="the holds" error={q.error} retry={() => void q.refetch()} /> : <>
        <Board numbers label={`${days} days`} stations={[{ key: 'asked', icon: 'hourglass_top', label: 'Asked', value: count(d.asked) }, { key: 'yes', icon: 'check', label: 'Yes', value: count(d.yes) }, { key: 'no', icon: 'close', label: 'No', value: count(d.no) }, { key: 'missed', icon: 'schedule', label: 'No answer', value: count(d.missed) }]} />
        {d.off.map((s) => <div key={s.id} data-testid="off" className="card flex flex-wrap items-center gap-3 !border-2 !border-signal p-4 md:gap-4"><Thing name="hold" /><span className="min-w-0 flex-1"><Link to={to(s)} className="flex min-h-12 items-center font-semibold leading-snug hover:text-primary md:min-h-11">{s.business}, {s.shop}</Link><span className="block text-[14px] text-muted">Missed 3 in a row. Asking is off since {dayWord(s.offAt).replace(/^[TY]/, (c) => c.toLowerCase())}.</span></span>{canAct ? <Button onClick={() => { setShop(s); open('turn-on'); }} aria-label={`Turn on, ${s.business}, ${s.shop}`}>Turn on</Button> : null}</div>)}
        {!d.shops.length ? <State thing="hold" title={`Nobody asked in ${days} days`} /> : phone
          ? <ul className="card px-4 py-1">{d.shops.map((s) => <li key={s.id} data-testid="holds" className="border-t border-line first:border-0"><Link to={to(s)} className="flex items-center gap-3 py-4"><Thing name="shop" /><span className="min-w-0 flex-1"><span className="flex items-baseline gap-3"><span className="min-w-0 flex-1 break-words font-semibold leading-snug">{s.shop}<span className="block text-[14px] font-normal text-muted">{s.business}</span></span><span className="num text-[22px] font-extrabold">{count(s.asked)}</span></span>{share(s)}<span className="mt-1.5 block text-[14px] text-muted">{count(s.yes)} yes · {count(s.no)} no · {count(s.missed)} no answer</span></span></Link></li>)}</ul>
          : <div className="card overflow-x-auto"><table className="board"><thead><tr><th>Shop</th><th className="!text-right">Asked</th><th className="!text-right">Yes</th><th className="!text-right">No</th><th className="!text-right">No answer</th></tr></thead><tbody>{d.shops.map((s) => <tr key={s.id} data-testid="holds"><td><Link to={to(s)} className="flex min-h-11 items-center gap-3 font-semibold hover:text-primary"><Thing name="shop" /><span className="min-w-0">{s.shop}<span className="block text-[14px] font-normal text-muted">{s.business}</span></span></Link></td>{[s.asked, s.yes, s.no, s.missed].map((n, i) => <td key={i} className="num text-right text-[17px] font-bold">{count(n)}</td>)}</tr>)}</tbody></table></div>}
        {d.allShops > d.shops.length ? <p className="text-[14px] text-muted">The {count(d.shops.length)} shops asked most, of {count(d.allShops)}.</p> : null}</>}
      {sheet === 'turn-on' && shop && canAct ? <TurnOn shop={shop} onClose={close} /> : null}
    </Page>
  );
}
function TurnOn({ shop, onClose }: { shop: OffShop; onClose: () => void }) {
  const toast = useToast(); const online = useOnline(); const save = useSave<void>((_a, key) => api(`/explorer/plug-admin/holds/shops/${shop.id}/turn-on`, { method: 'POST', key, body: {} }), () => { onClose(); toast('Asking is on'); });
  return <Sheet title="Turn asking on?" thing="hold" onClose={onClose} onSubmit={() => { if (online) void save.run(); }} footer={<><Button onClick={onClose}>Not now</Button><Button look="primary" type="submit" busy={save.busy} disabled={!online}>Turn on</Button></>}><p><span className="font-semibold">{shop.business}, {shop.shop}</span> missed 3 in a row, so asking turned itself off.</p><p>Customers will be able to ask it to hold parts again.</p>{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}
