import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useActions } from '../lib/actions';
import { api } from '../lib/api';
import { useOnline, usePhone } from '../lib/device';
import { count, dayTime, money, plural, sign } from '../lib/format';
import { usePriceDraft } from '../lib/priceDraft';
import { cleanAmount, isBlank, newPrice, ROUNDS, ruleProblem, whyText, type PricePart, type Result } from '../lib/prices';
import { pages, usePriceChange, usePriceChanges, usePriceParts } from '../lib/queries';
import { useBusiness, useSave } from '../lib/session';
import type { PriceChange, PriceChangeItem } from '../lib/types';
import { Page } from '../shell/frame';
import { Badge, Button, cx, Icon, IconTile, Notice, PartTile, RoundButton, Segments } from '../ui/kit';
import { Menu, useToast } from '../ui/overlay';
import { LoadFailed, Loading, LoadMore, StateCard } from '../ui/states';

type RowT = { p: PricePart; r: Result; /** Its price when this page opened, if someone changed it since. */ was?: number | null };
type Show = 'all' | 'below' | 'same';
const PICK = '/stock?pick=prices'; const STEP = 100;
export const changeText = (p: PriceChange) => { const by = p.percent !== null ? `${p.percent}%` : money(p.amount); return p.how === 'raise' ? `Raised ${by}` : p.how === 'lower' ? `Lowered ${by}` : p.how === 'typed' ? 'Typed by hand' : 'Put back'; };
const diff = (a: number | null, b: number) => (a === null ? '' : `${b > a ? '+' : '−'}${money(Math.abs(Math.round((b - a) * 100) / 100))}`);

/** The picked parts with their new prices. Shared with the New price sheet. */
export function usePriceList() {
  const draft = usePriceDraft(); const { d, rule } = draft; const q = usePriceParts(d.picked, d.ids); const data = q.data?.parts;
  const rows = useMemo<RowT[]>(() => { const on = new Set(d.ids); return (data ?? []).filter((p) => on.has(p.id)).map((p) => ({ p, r: newPrice(p, rule, d.typed[p.id]) })); }, [data, d.ids, rule, d.typed]);
  return { draft, q, rows };
}

export function ChangePrices() {
  const phone = usePhone(); const nav = useNavigate(); const toast = useToast(); const { open } = useActions(); const { path, canSave, business, shopName } = useBusiness();
  const { draft, q, rows: plain } = usePriceList(); const { d, key, rule, put, drop, type, clear } = draft; const [show, setShow] = useState<Show>('all'); const [most, setMost] = useState(STEP); const [gone, setGone] = useState(0);
  // What each part cost when this page opened: someone else's change since then is marked.
  const first = useRef(new Map<string, number | null>()); const at = useRef(0); if (at.current !== d.picked) { at.current = d.picked; first.current = new Map(); }
  for (const p of q.data?.parts ?? []) if (!first.current.has(p.id)) first.current.set(p.id, p.price);
  const rows = plain.map((x) => (first.current.has(x.p.id) && first.current.get(x.p.id) !== x.p.price ? { ...x, was: first.current.get(x.p.id) } : x)); const moved = rows.filter((x) => x.was !== undefined).length;
  // Archived, or its shop closed: it leaves the list.
  useEffect(() => { if (!q.data || q.isFetching) return; const here = new Set(q.data.parts.map((p) => p.id)); const off = d.ids.filter((id) => !here.has(id)); if (off.length) { drop(off); setGone((n) => n + off.length); } }, [q.data, q.isFetching]); // eslint-disable-line react-hooks/exhaustive-deps

  const problem = ruleProblem(rule); const going = rows.filter((x) => x.r.to !== null); const active = problem === null || rows.some((x) => x.r.typed);
  const up = going.filter((x) => x.p.price === null || x.r.to! > x.p.price).length; const down = going.length - up; const same = rows.length - going.length; const below = going.filter((x) => x.r.belowCost).length;
  const say = !active ? plural(rows.length, 'part') : !going.length ? 'Nothing would change' : [up ? `${count(up)} ${up === 1 ? 'goes' : 'go'} up` : '', down ? `${count(down)} ${down === 1 ? 'goes' : 'go'} down` : '', same ? `${count(same)} ${same === 1 ? 'stays' : 'stay'} the same` : ''].filter(Boolean).join(' · ');
  const on: Show = (show === 'below' && !below) || (show === 'same' && !(active && same)) ? 'all' : show; const listed = on === 'below' ? going.filter((x) => x.r.belowCost) : on === 'same' ? rows.filter((x) => x.r.to === null) : rows;

  // An answer that got lost: the very same request goes again, so prices never change twice.
  const sent = useRef<{ for: string; body: unknown } | null>(null); const asked = JSON.stringify([d.ids, d.typed, rule]);
  const save = useSave<void, { id: string; parts: number }>((_a, k) => {
    if (sent.current?.for !== asked) {
      const byHand = going.every((x) => x.r.typed); const by = Number(rule.by);
      sent.current = { for: asked, body: { how: byHand ? 'typed' : rule.how, percent: byHand || rule.unit !== '%' ? null : by, amount: byHand || rule.unit !== 'J$' ? null : by, round: byHand ? null : rule.round, items: going.map((x) => ({ id: x.p.id, was: x.p.price, price: x.r.to })) } };
    }
    return api(path('/prices'), { method: 'POST', key: k, body: sent.current.body });
  }, (r) => { clear(); toast(`${plural(r.parts, 'price')} changed`); nav(`/prices/changes/${r.id}`, { replace: true, state: { saved: true } }); }, { keep: key });
  useEffect(() => {
    const e = save.error; if (!e) return; if (e.status !== 0 && e.status < 500) sent.current = null;
    if (e.code === 'prices_moved') void q.refetch();
    // The first try did save, and the list was changed after it.
    if (e.code === 'request_changed') { clear(); toast('Your last price change was already saved.'); nav('/prices/changes', { replace: true }); return; }
    window.scrollTo(0, 0);
  }, [save.error]); // eslint-disable-line react-hooks/exhaustive-deps
  const wipe = () => { clear(); save.forget(); sent.current = null; };

  const back = { to: PICK, label: 'Pick parts' };
  const menu = <Menu items={[{ label: 'Past changes', icon: 'history', onPick: () => nav('/prices/changes') }, d.ids.length > 0 && { label: 'Clear the list', icon: 'delete', danger: true, disabled: save.busy, onPick: wipe }]} />;
  if (!d.ids.length) return <Page key={business.id} title="Change prices" back={{ to: '/stock', label: 'Stock', straight: true }} menu={menu}>{gone ? <Notice>{gone === 1 ? '1 part is no longer in stock.' : `${count(gone)} parts are no longer in stock.`}</Notice> : null}<StateCard icon="sell" title="Pick the parts first"><Button look="primary" icon="done_all" onClick={() => nav(PICK)}>Pick parts</Button></StateCard></Page>;
  if (!q.data) return <Page key={business.id} title="Change prices" back={back} menu={menu}>{q.isError ? <LoadFailed what="these parts" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={6} />}</Page>;

  const go = <Button look="primary" icon="check" busy={save.busy} disabled={!canSave || !going.length || (!!problem && !isBlank(rule.by))} onClick={() => void save.run()}>{going.length ? `Change ${plural(going.length, 'price')}` : 'Change prices'}</Button>;
  const how = (
    <section aria-label="The change" className="card card-hero flex flex-col gap-4 p-4 md:p-6">
      <Segments label="Raise or lower" value={d.how} onChange={(v) => put({ how: v })} options={[{ value: 'raise', label: 'Raise', icon: 'arrow_upward' }, { value: 'lower', label: 'Lower', icon: 'arrow_downward' }]} />
      <div className="flex flex-col gap-1.5"><div className="flex gap-3"><input aria-label="By how much" aria-invalid={!!problem || undefined} aria-describedby={problem ? 'by-wrong' : undefined} inputMode="decimal" autoComplete="off" placeholder="0" value={d.by} onChange={(e) => put({ by: cleanAmount(e.target.value) })} className="field num !min-h-[58px] min-w-0 flex-1 !text-[24px] !font-bold md:!min-h-[54px]" />
        <Segments label={`Percent or ${sign()}`} className="w-[136px] shrink-0" value={d.unit} onChange={(v) => put({ unit: v })} options={[{ value: '%', label: '%' }, { value: 'J$', label: sign() }]} /></div>
        {problem ? <p id="by-wrong" role="alert" className="flex items-center gap-1.5 text-[13px] text-danger"><Icon name="error" size={16} />{problem}</p> : null}</div>
      <div className="flex flex-col gap-2"><span className="text-[13px] font-medium text-muted">Round to</span><div role="group" aria-label="Round to" className="grid grid-cols-4 gap-2">{ROUNDS.map((n) => <button key={n} type="button" aria-pressed={d.round === n} onClick={() => put({ round: n })} className="chip num !min-h-12 justify-center !px-0 md:!min-h-11">J${n}</button>)}</div></div>
      {phone ? null : <><p className="num border-t border-line pt-4 text-[17px] font-bold" data-testid="price-total">{say}</p>{go}</>}
    </section>
  );
  const chip = (v: Show, label: string, n: number) => <button key={v} type="button" className="chip" aria-pressed={on === v} onClick={() => { setShow(v); setMost(STEP); }}>{label} {count(n)}</button>;
  const chips = below || (active && same) ? <div className="flex flex-wrap gap-x-2 gap-y-3">{chip('all', 'All', rows.length)}{below ? chip('below', 'Below cost', below) : null}{active && same ? chip('same', 'Not changing', same) : null}</div> : null;
  const shops = new Set(rows.map((x) => x.p.shopId)).size > 1; const seen = listed.slice(0, most); const where = (p: PricePart) => (shops ? shopName(p.shopId) : null);
  const notes = <>{save.error ? <Notice look="out">{save.error.message}</Notice> : moved ? <Notice>{moved === 1 ? '1 price' : `${count(moved)} prices`} changed since you opened this. Check the list.</Notice> : null}{gone && save.error?.code !== 'prices_moved' ? <Notice>{gone === 1 ? '1 part is no longer in stock.' : `${count(gone)} parts are no longer in stock.`}</Notice> : null}</>;
  const more = listed.length > most ? <Button className="w-full md:mx-auto md:w-auto" onClick={() => setMost((n) => n + STEP)}>Show more</Button> : null;
  return (
    <Page key={business.id} title="Change prices" back={back} menu={menu} bottom={phone ? go : null}>
      {notes}
      {phone ? <>{how}<p className="num text-[17px] font-bold" data-testid="price-total">{say}</p>{chips}<ul className="flex flex-col gap-2.5">{seen.map((x) => <PhoneRow key={x.p.id} x={x} active={active} shop={where(x.p)} onOpen={() => open({ do: 'new-price', item: x.p.id })} />)}</ul>{more}</>
        : <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]"><div className="order-2 flex min-w-0 flex-col gap-4 lg:order-1">{chips}<Table rows={seen} active={active} typed={d.typed} where={where} type={type} drop={(id) => drop([id])} />{more}</div><div className="order-1 lg:sticky lg:top-[92px] lg:order-2">{how}</div></div>}
    </Page>
  );
}
const Old = ({ v }: { v: number | null }) => <s className="num text-[13px] text-muted"><span className="sr-only">Was </span>{money(v)}</s>;
const Said = ({ x, active, bare }: { x: RowT; active: boolean; bare?: boolean }) => <>
  {x.r.belowCost ? <Badge look="low">Below cost{bare ? '' : ` ${money(x.p.cost)}`}</Badge> : null}{x.was !== undefined ? <Badge look="link">Was {x.was === null ? 'no price' : money(x.was)}</Badge> : null}{active && !bare && x.r.to === null && x.r.why && x.r.why !== 'waiting' ? <Badge>{whyText[x.r.why]}</Badge> : null}
</>;
function PhoneRow({ x, active, shop, onOpen }: { x: RowT; active: boolean; shop: string | null; onOpen: () => void }) {
  const { p, r } = x;
  return (
    <li><button type="button" onClick={onOpen} className="card flex w-full items-center gap-3 p-3 text-left active:border-primary">
      <PartTile name={p.name} /><span className="flex min-w-0 flex-1 flex-col items-start gap-1"><span className="block font-medium">{p.name}</span>{p.brand || shop ? <span className="block text-[13px] text-muted">{[p.brand, shop].filter(Boolean).join(' · ')}</span> : null}{r.belowCost || x.was !== undefined ? <span className="flex flex-wrap gap-1"><Said x={x} active={false} /></span> : null}</span>
      <span className="flex shrink-0 flex-col items-end gap-0.5">{r.to !== null ? <>{p.price === null ? null : <Old v={p.price} />}<span className="num text-[20px] font-bold leading-6 text-primary">{money(r.to)}</span></> : <><span className="num text-[16px] font-medium text-muted">{money(p.price)}</span>{active && r.why && r.why !== 'waiting' ? <Badge>{whyText[r.why]}</Badge> : null}</>}{r.typed ? <span className="text-[12px] text-muted">Typed</span> : null}</span>
    </button></li>
  );
}
const th = 'px-3 py-3 text-left text-[12px] font-medium text-muted first:pl-5 last:pr-5'; const td = 'px-3 py-2.5 first:pl-5 last:pr-5';
function Table({ rows, active, typed, where, type, drop }: { rows: RowT[]; active: boolean; typed: Record<string, string>; where: (p: PricePart) => string | null; type: (id: string, v: string | null) => void; drop: (id: string) => void }) {
  return (
    <div className="card overflow-hidden"><table className="w-full text-[14px]">
      <thead><tr className="border-b border-line"><th className={th}>Part</th><th className={cx(th, '!text-right')}>Cost</th><th className={cx(th, '!text-right')}>Now</th><th className={cx(th, 'w-[160px]')}>New</th><th className={th}>Change</th><th className={cx(th, 'w-14')}><span className="sr-only">Take off</span></th></tr></thead>
      <tbody>{rows.map((x) => { const { p, r } = x; return (
        <tr key={p.id} className="border-b border-line last:border-0">
          <td className={td}><span className="flex min-h-11 items-center gap-3"><PartTile name={p.name} /><span className="min-w-0"><span className="block font-medium">{p.name}</span><span className="block text-[13px] text-muted">{[p.brand, where(p)].filter(Boolean).join(' · ')}</span></span></span></td>
          <td className={cx(td, 'num whitespace-nowrap text-right text-muted')}>{money(p.cost)}</td><td className={cx(td, 'num whitespace-nowrap text-right')}>{money(p.price)}</td>
          <td className={td}><NewBox x={x} typed={typed[p.id]} type={type} /></td>
          <td className={td}><span className="flex flex-col items-start gap-1">{r.to !== null ? <span className="num whitespace-nowrap font-medium text-primary">{diff(p.price, r.to) || 'New price'}</span> : active && r.why && r.why !== 'waiting' ? <span className="text-muted">{whyText[r.why]}</span> : null}<Said x={x} active={active} bare /></span></td>
          <td className={td}><RoundButton icon="close" label={`Take ${p.name} off the list`} onClick={() => drop(p.id)} /></td>
        </tr>); })}</tbody>
    </table></div>
  );
}
const withCommas = (v: string) => { const [a, ...b] = v.split('.'); return [a.replace(/\B(?=(\d{3})+$)/g, ','), ...b].join('.'); };
/** While it's being typed in, the box keeps what's typed; emptied, the worked-out price comes back. */
function NewBox({ x, typed, type }: { x: RowT; typed: string | undefined; type: (id: string, v: string | null) => void }) {
  const { p, r } = x; const [text, setText] = useState<string | null>(null); const shown = r.to ?? p.price; const plain = typed ?? (shown === null ? '' : String(shown));
  return (
    <span className="relative block"><input aria-label={`New price for ${p.name}`} inputMode="decimal" autoComplete="off" placeholder="—" value={text ?? withCommas(plain)} onFocus={(e) => { const box = e.target; flushSync(() => setText(plain)); box.select(); }} onBlur={() => setText(null)}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onChange={(e) => { const v = cleanAmount(e.target.value); setText(v); type(p.id, isBlank(v) ? null : v); }} className={cx('field num !min-h-11', r.typed && '!border-primary !pr-11')} />
      {r.typed ? <button type="button" aria-label={`Reset the price of ${p.name}`} title="Reset" onMouseDown={(e) => e.preventDefault()} onClick={() => { setText(null); type(p.id, null); (document.activeElement as HTMLElement | null)?.blur(); }} className="absolute right-0 top-0 grid h-11 w-11 place-items-center text-muted hover:text-primary"><Icon name="undo" /></button> : null}</span>
  );
}

// ---- What was changed ----
export function PriceChanges() {
  const q = usePriceChanges(); const list = pages(q.data, (p) => p.changes);
  return (
    <Page title="Past changes" back={{ to: '/prices', label: 'Change prices' }} narrow>
      {q.isPending ? <Loading rows={5} /> : q.isError && !list.length ? <LoadFailed what="past changes" error={q.error} retry={() => void q.refetch()} /> : !list.length ? <StateCard icon="sell" title="No price changes yet" />
        : <ul className="flex flex-col gap-2.5">{list.map((c) => <li key={c.id}><Link to={`/prices/changes/${c.id}`} className="card flex items-center gap-3 p-3 hover:border-control active:border-primary md:px-4"><IconTile name={c.how === 'raise' ? 'arrow_upward' : c.how === 'lower' ? 'arrow_downward' : c.how === 'undo' ? 'undo' : 'edit'} /><span className="min-w-0 flex-1"><span className="block font-medium">{changeText(c)}</span><span className="block text-[13px] text-muted">{dayTime(c.at)} · {c.who}</span></span><span className="flex shrink-0 flex-col items-end gap-1"><span className="num text-[14px] font-medium">{plural(c.parts, 'part')}</span>{c.undone ? <Badge>Put back</Badge> : null}</span><Icon name="chevron_right" className="text-muted" /></Link></li>)}</ul>}
      <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
    </Page>
  );
}
export function OnePriceChange() {
  const { id = '' } = useParams(); const phone = usePhone(); const nav = useNavigate(); const online = useOnline(); const { open } = useActions(); const { canSave, openShops, shop, pickShop, shopName } = useBusiness(); const q = usePriceChange(id); const c = q.data?.pages[0]; const items = pages(q.data, (p) => p.items);
  const [saved] = useState(() => !!(window.history.state?.usr as { saved?: boolean } | null)?.saved); const back = saved ? { to: '/stock', label: 'Stock', straight: true } : { to: '/prices/changes', label: 'Past changes' };
  if (!c) return <Page title="Price change" back={back} hideTitle>{q.isError ? <LoadFailed what="this price change" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={5} />}</Page>;
  const many = c.shops.length > 1; const label = (s: string) => { pickShop(s); nav(`/labels?change=${c.id}`); }; const where = c.shops.filter((s) => openShops.some((o) => o.id === s)); const here = where.includes(shop?.id ?? '') ? shop!.id : where[0];
  const face = <><Icon name="label" /><span>Print labels</span></>;
  const buttons = <>{c.how !== 'undo' && !c.undone ? <Button icon="undo" disabled={!canSave} onClick={() => open({ do: 'undo-prices', change: c.id, parts: c.parts })}>Undo</Button> : null}
    {!where.length ? null : where.length > 1 ? <Menu label="Labels for which shop" items={where.map((s) => ({ label: shopName(s), icon: 'storefront', disabled: !online, onPick: () => label(s) }))} trigger={<button type="button" className="btn btn-secondary">{face}</button>} /> : <Button icon="label" disabled={!online} onClick={() => label(here)}>Print labels</Button>}</>;
  const sub = [dayTime(c.at), c.who, c.round ? `to the nearest ${money(c.round)}` : ''].filter(Boolean).join(' · ');
  return (
    <Page title={changeText(c)} note={sub} back={back} actions={phone ? null : buttons} bottom={phone && (where.length || (c.how !== 'undo' && !c.undone)) ? buttons : null}>
      {phone ? <p className="text-[14px] text-muted">{sub}</p> : null}
      {c.undone ? <Notice look="link" icon="undo" action={<Button onClick={() => nav(`/prices/changes/${c.undone!.id}`)}>See what was put back</Button>}>{c.undone.parts === c.parts ? 'Put back' : `${count(c.undone.parts)} of ${count(c.parts)} put back`} {dayTime(c.undone.at)} by {c.undone.who}</Notice> : null}
      {c.undoes ? <Notice look="link" icon="undo" action={<Button onClick={() => nav(`/prices/changes/${c.undoes!.id}`)}>See the first change</Button>}>This put back the prices of {dayTime(c.undoes.at)}.</Notice> : null}
      <h2>{plural(c.parts, 'part')}</h2>
      <ul className={phone ? 'flex flex-col gap-2.5' : 'card overflow-hidden'}>{items.map((i) => <ChangedRow key={i.itemId} i={i} phone={phone} shop={many ? shopName(i.shopId) : null} />)}</ul>
      <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
    </Page>
  );
}
function ChangedRow({ i, phone, shop }: { i: PriceChangeItem; phone: boolean; shop: string | null }) {
  return (
    <li className={phone ? '' : 'border-b border-line last:border-0'}><Link to={`/stock/${i.itemId}`} className={cx('flex items-center gap-3', phone ? 'card p-3 active:border-primary' : 'px-5 py-2.5 hover:bg-raised')}>
      <PartTile name={i.name} /><span className="min-w-0 flex-1"><span className="block font-medium">{i.name}</span>{i.brand || shop ? <span className="block text-[13px] text-muted">{[i.brand, shop].filter(Boolean).join(' · ')}</span> : null}</span>
      <span className="flex shrink-0 flex-col items-end gap-0.5">{i.old === null ? <span className="text-[13px] text-muted">No price before</span> : <Old v={i.old} />}<span className="num text-[18px] font-bold leading-6">{i.new === null ? 'No price' : money(i.new)}</span>{i.now !== i.new ? <span className="num text-[12px] text-muted">{i.now === null ? 'No price now' : `${money(i.now)} now`}</span> : null}</span>
    </Link></li>
  );
}
