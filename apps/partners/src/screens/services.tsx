import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useActions } from '../lib/actions';
import { api, messageOf } from '../lib/api';
import { usePhone } from '../lib/device';
import { count } from '../lib/format';
import { useServices } from '../lib/queries';
import { STEPS } from '../lib/sections';
import { fee, PARTS, priceLine, problemLine, serviceIcon, SIZES, type OrderSettings, type Service, type ShopServices } from '../lib/services';
import { useBusiness, useSave } from '../lib/session';
import { Page } from '../shell/frame';
import { Badge, Button, cx, Icon, IconTile, Notice, Stepper, Switch } from '../ui/kit';
import { useToast } from '../ui/overlay';
import { LoadFailed, Loading, StateCard } from '../ui/states';

/** What one shop does, what it costs, and whether it takes orders. Plan: docs/plans/plug-mechanics.md §9.2, P15. */
export function Services() {
  const phone = usePhone(); const { shop, isManager, sells } = useBusiness(); const q = useServices(shop?.id ?? null); const d = q.data;
  return (
    <Page title="Services" back={phone && sells ? { to: '/more', label: 'More' } : undefined}>
      {!shop ? <StateCard icon="storefront" title="No shops yet" />
        : !d ? q.isError ? <LoadFailed what="your services" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={6} />
          : <div key={d.shopId} className="flex flex-col gap-3 md:gap-6">
            <Settings d={d} />
            {isManager ? null : <p className="text-[14px] text-muted">Owners and managers can change these.</p>}
            {phone ? <ul aria-label="Services" className="flex flex-col gap-2.5">{d.services.map((s) => <PhoneRow key={s.service} s={s} shop={d.shopId} />)}</ul> : <Table d={d} />}
          </div>}
    </Page>
  );
}

const TILE = 'card flex min-w-0 p-4 md:min-h-[132px] md:flex-col md:justify-between md:gap-3 md:p-5';
/** Saves one thing at a time and shows it at once; the server's own answer takes over when it's here. */
function useSet<K extends keyof OrderSettings>(d: ShopServices, k: K, said?: (v: OrderSettings[K]) => string) {
  const { path } = useBusiness(); const toast = useToast(); const [want, setWant] = useState<OrderSettings[K] | null>(null); const now = d.orders[k];
  useEffect(() => setWant(null), [now]);
  const save = useSave<OrderSettings[K]>((v, key) => api(path(`/shops/${d.shopId}/orders`), { method: 'PUT', key, body: { [k]: v } }), (_r, v) => { if (said) toast(said(v)); });
  useEffect(() => { if (save.error) { setWant(null); toast(save.error.message, true); } }, [save.error]); // eslint-disable-line react-hooks/exhaustive-deps
  return { value: want ?? now, busy: save.busy, put: (v: OrderSettings[K]) => { setWant(v); void save.run(v); }, setWant };
}
function Settings({ d }: { d: ShopServices }) {
  const { isManager, canSave } = useBusiness(); const { open } = useActions(); const nav = useNavigate(); const o = d.orders; const may = isManager && canSave;
  const on = useSet(d, 'on', (v) => (v ? 'Orders are on' : 'Orders are off'));
  const left = d.checklist.filter((s) => s.state !== 'done' && s.key !== 'orders');
  const phone = usePhone(); const arrow = isManager ? <Icon name="chevron_right" className="text-muted" /> : null; const days = <b className="num text-[20px] md:text-[22px]">{count(o.closedDays.length)}</b>;
  const flip = isManager ? <Switch label="Taking orders" on={on.value} disabled={!may || on.busy || o.byRoam} onChange={on.put} /> : <Badge look={on.value ? 'ok' : 'plain'}>{on.value ? 'On' : 'Off'}</Badge>;
  const signal = <IconTile name="sensors" className={on.value ? '' : '!text-muted'} />; const taking = <h2 className="min-w-0 flex-1 !text-[17px] md:flex-none">Taking orders</h2>;
  const warn = <IconTile name="warning" className={o.problems ? '!text-warning' : '!text-muted'} />; const problems = <span className="min-w-0 flex-1 md:flex-none"><span className="block font-semibold">Something's wrong</span><span className="block text-[13px] text-muted">{problemLine(o)}</span></span>;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        <section aria-label="Taking orders" className={cx(TILE, 'col-span-2 items-center gap-3 md:col-span-1 md:items-stretch', on.value && 'card-hero')}>
          {phone ? <>{signal}{taking}{flip}</> : <><span className="flex items-center justify-between">{signal}{flip}</span>{taking}</>}
        </section>
        <CarsAnHour d={d} may={may} />
        <Tap label="Closed days" disabled={!isManager} onClick={() => open({ do: 'closed-days', shop: d.shopId })} className={cx(TILE, 'flex-col justify-between gap-2')}>
          {phone ? <><Small icon="calendar_today">Closed days</Small><span className="flex min-h-12 w-full items-center justify-between">{days}{arrow}</span></> : <><span className="flex w-full items-center justify-between"><IconTile name="calendar_today" /><span className="flex items-center gap-2">{days}{arrow}</span></span><span className="font-semibold">Closed days</span></>}
        </Tap>
        <Tap label={`Something's wrong: ${problemLine(o)}`} disabled={!isManager} onClick={() => open({ do: 'problem-fee', shop: d.shopId })} className={cx(TILE, 'col-span-2 items-center gap-3 md:col-span-1 md:items-stretch')}>
          {phone ? <>{warn}{problems}{arrow}</> : <><span className="flex w-full items-center justify-between">{warn}{arrow}</span>{problems}</>}
        </Tap>
      </div>
      {o.byRoam ? <Notice icon="block">Roam turned orders off for this shop. Orders you already have go on.</Notice> : o.offAt && !o.on ? <Notice icon="hourglass_top">Orders turned off by themselves: 3 in a row got no answer.</Notice>
        : o.on && !o.taking && left.length ? <Notice icon="hourglass_top" action={isManager ? <Button onClick={() => nav('/')}>See what's left</Button> : undefined}>No orders yet. Still to do: {left.map((s) => STEPS[s.key]?.name.toLowerCase()).filter(Boolean).join(', ')}.</Notice> : null}
    </>
  );
}
const Small = ({ icon, children }: { icon: string; children: string }) => <span className="flex items-center gap-2 text-[13px] font-medium"><Icon name={icon} className="text-primary" size={18} />{children}</span>;
const Tap = ({ label, disabled, onClick, className, children }: { label: string; disabled?: boolean; onClick: () => void; className: string; children: React.ReactNode }) => (disabled ? <section aria-label={label} className={className}>{children}</section> : <button type="button" aria-label={label} onClick={onClick} className={cx(className, 'text-left hover:border-primary')}>{children}</button>);
function CarsAnHour({ d, may }: { d: ShopServices; may: boolean }) {
  const phone = usePhone(); const { path } = useBusiness(); const toast = useToast(); const saved = d.orders.carsAnHour; const [n, setN] = useState(saved);
  /** What they set, what the server has, and whether one is on its way. */
  const at = useRef({ want: saved, has: saved, going: false, timer: 0 });
  const save = useSave<number>((v, key) => api(path(`/shops/${d.shopId}/orders`), { method: 'PUT', key, body: { carsAnHour: v } }).catch((e) => { toast(messageOf(e), true); throw e; }), (_r, v) => { at.current.has = v; });
  const send = async () => {
    const a = at.current; window.clearTimeout(a.timer); a.timer = 0; if (a.going) return; a.going = true;
    // Changed again while it was going: that one goes too.
    while (a.want !== a.has) { const v = a.want; await save.run(v); if (a.has !== v) { save.forget(); a.want = a.has; setN(a.has); } }
    a.going = false;
  };
  const latest = useRef(send); latest.current = send;
  // A few quick taps are one save. Leaving the page sends it at once.
  const change = (v: number) => { setN(v); const a = at.current; a.want = v; window.clearTimeout(a.timer); a.timer = window.setTimeout(() => void latest.current(), 700); };
  useEffect(() => () => void latest.current(), []);
  useEffect(() => { const a = at.current; if (a.going || a.timer) return; a.want = a.has = saved; setN(saved); }, [saved]);
  const step = may ? <Stepper tight={phone} label="Cars an hour" value={n} min={1} max={20} onChange={change} /> : <b className="num flex min-h-12 items-center text-[20px] md:text-[22px]">{n}</b>;
  return (
    <section aria-label="Cars an hour" className={cx(TILE, 'flex-col justify-between gap-2')}>
      {phone ? <><Small icon="directions_car">Cars an hour</Small><span className="*:justify-between">{step}</span></> : <><span className="flex items-center justify-between"><IconTile name="directions_car" />{step}</span><span className="font-semibold">Cars an hour</span></>}
    </section>
  );
}

const tone = (s: Service) => (!s.on ? 'text-muted' : s.mode === 'look' ? 'text-primary' : '');
function PhoneRow({ s, shop }: { s: Service; shop: string }) {
  const { isManager } = useBusiness(); const { open } = useActions();
  const inside = <><IconTile name={serviceIcon(s.service)} className={s.on ? '' : '!text-muted'} /><span className={cx('min-w-0 flex-1 break-words font-medium', !s.on && 'text-muted')}>{s.name}</span><span className={cx('num shrink-0 text-[14px]', tone(s))}>{priceLine(s)}</span></>;
  const box = 'card flex min-h-[60px] w-full items-center gap-3 px-3 py-2 text-left';
  return <li data-service={s.service}>{isManager ? <button type="button" onClick={() => open({ do: 'service', shop, service: s.service })} className={cx(box, 'active:border-primary')}>{inside}<Icon name="chevron_right" className="text-muted" /></button> : <div className={box}>{inside}</div>}</li>;
}
function Table({ d }: { d: ShopServices }) {
  const { isManager } = useBusiness(); const { open } = useActions(); const th = 'whitespace-nowrap px-3 py-3 text-left text-[13px] font-medium text-muted first:pl-5 last:pr-5'; const td = 'px-3 py-2.5 first:pl-5 last:pr-5';
  return (
    <section aria-label="Services" className="card overflow-hidden">
      <table className="w-full text-[14px]">
        <thead><tr className="border-b border-line"><th className={th}>Service</th>{SIZES.map((z) => <th key={z.key} className={th}>{z.name}</th>)}<th className={th}>Parts</th>{isManager ? <th className={th}><span className="sr-only">Change</span></th> : null}</tr></thead>
        <tbody>{d.services.map((s) => { const go = () => open({ do: 'service', shop: d.shopId, service: s.service }); return (
          <tr key={s.service} data-service={s.service} onClick={isManager ? go : undefined} className={cx('border-b border-line last:border-0', isManager && 'cursor-pointer hover:bg-raised', !s.on && 'text-muted')}>
            <td className={td}><span className="flex items-center gap-3"><IconTile name={serviceIcon(s.service)} className={s.on ? '' : '!text-muted'} /><span className="font-medium">{s.name}{s.on && s.note ? <span className="block text-[13px] font-normal text-muted [overflow-wrap:anywhere]">{s.note}</span> : null}</span></span></td>
            {!s.on ? <td className={td} colSpan={4}><Badge>Off</Badge></td> : s.mode === 'look' ? <td className={td} colSpan={4}><Badge look="cyan">Look first</Badge></td>
              : <>{SIZES.map((z) => <td key={z.key} className={cx(td, 'num whitespace-nowrap')}>{s[z.key] === null ? '–' : fee(s[z.key])}</td>)}<td className={td}>{PARTS.find((p) => p.value === s.parts)?.short}</td></>}
            {isManager ? <td className={cx(td, 'w-0 text-right')}><button type="button" aria-label={`Change ${s.name}`} onClick={(e) => { e.stopPropagation(); go(); }} className="grid h-11 w-11 place-items-center rounded-full text-muted hover:text-primary"><Icon name="chevron_right" /></button></td> : null}
          </tr>); })}</tbody>
      </table>
    </section>
  );
}
