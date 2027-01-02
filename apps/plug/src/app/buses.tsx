import { useMemo, useState, type CSSProperties } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { errText, useSend } from './account';
import { farLabel, metresTo, money, shownSign, type Pack, type Pin } from './country';
import { kindOf } from './kinds';
import { LineMap } from './map';
import { Btn, Failed, Field, Icon, LinkBtn, Pill, Round, Say, Screen, Sheet, toast, useSheet, Waiting } from './parts';
import { useSaved } from './saved';
import { shareLink } from './share';
import { agoLabel, useServer } from './spots';
import { usePackOf, useRoad } from './store';
import { dayLine, Stops, type Trip } from './trips';

/** Buses: a guide to the bus company's routes and fares (docs/plans/jutc-buses.md). We only show them: nothing here runs, books or changes a bus. */
export type BusStop = Pin & { id: string; name: string; type: string; how?: string | null; town?: string | null };
type Fares = { number: string; kind: 'city' | 'express' | 'premium' | 'country'; company: string; country: string; currency: string; loop: boolean; cash: number | null; card: number | null; checked: string | null; from: string; to: string };
/** Between two towns: where to get on and off, and the fare for that. Null when only the whole way has one. */
export type BusTrip = Fares & { id: string; fare: number | null; stops: number; on: BusStop; off: BusStop };
export type Bus = Fares & { id: string; back: string | null; stops: BusStop[] };

export const BUS_LINE = 'var(--app-chart-1)';
export const busPath = (id: string, on?: string, off?: string) => `/buses/${encodeURIComponent(id)}${on && off ? `?on=${encodeURIComponent(on)}&off=${encodeURIComponent(off)}` : ''}`;
export const busName = (b: Pick<Fares, 'number'>) => `Bus ${b.number}`;
export const busWay = (b: Pick<Fares, 'from' | 'to' | 'loop'>) => (b.loop ? `${b.from}, and back round` : `${b.from} – ${b.to}`);
const KIND: Record<Fares['kind'], string> = { city: 'Bus', express: 'Express bus', premium: 'Premium bus', country: 'Country bus' };
/** The fare in big letters, and the words under it. */
export function fareWords(b: Fares, fare: number | null, pack: Pack | null): { big: string; small: string; part: boolean } {
  const card = b.kind === 'premium' || b.cash == null, whole = card ? b.card : b.cash;
  if (fare == null) return { big: 'Ask the fare', small: `Full trip ${money(whole, pack)}. Ask the fare to your stop`, part: true };
  return { big: money(fare, pack), small: b.kind === 'premium' ? 'SmartFare card only' : card ? 'With a SmartFare card' : b.card != null ? `Cash. ${money(b.card, pack)} with a SmartFare card` : 'Cash', part: false };
}
/** Straight trips cheapest first, buses and taxis together; then buses without a fare for your stop; then taxis with a change. */
export function inOrder(taxis: Trip[], buses: BusTrip[]): ({ taxi: Trip } | { bus: BusTrip })[] {
  const straight = [...taxis.filter((t) => t.legs.length === 1).map((taxi) => ({ taxi, fare: taxi.total })), ...buses.filter((b) => b.fare != null).map((bus) => ({ bus, fare: bus.fare! }))].sort((a, b) => a.fare - b.fare);
  return [...straight, ...buses.filter((b) => b.fare == null).map((bus) => ({ bus })), ...taxis.filter((t) => t.legs.length > 1).map((taxi) => ({ taxi }))];
}
const same = (b: BusTrip) => [b.fare, b.on.id, b.off.id].join();
/** After three buses with the same stops and fare, the rest wait behind a button. */
export function firstThree(buses: BusTrip[]): { shown: BusTrip[]; more: number } {
  const seen = new Map<string, number>(); const shown = buses.filter((b) => { const n = (seen.get(same(b)) || 0) + 1; seen.set(same(b), n); return n <= 3; });
  return { shown, more: buses.length - shown.length };
}
/** The cheapest way to each town. Both lists come busiest first, so they take turns. */
export function cheapest<T extends { id: string; fare: number | null }, B extends { id: string; fare: number | null }>(taxis: T[], buses: B[], most = 12): (T | B)[] {
  const best = new Map<string, T | B>();
  for (let n = 0; n < Math.max(taxis.length, buses.length); n += 1) for (const t of [taxis[n], buses[n]]) { if (!t) continue; const had = best.get(t.id); if (!had || (t.fare != null && (had.fare == null || t.fare < had.fare))) best.set(t.id, t); }
  return [...best.values()].slice(0, most);
}

/** Where to get off: after getting on. A loop ends where it began, so that place is in the list twice. */
export const getOff = (stops: BusStop[], on: BusStop, id: string | null): BusStop | null => stops.slice(stops.indexOf(on) + 1).find((s) => s.id === id) || stops.find((s) => s.id === id) || null;

export const BusSign = ({ number, big }: { number: string; big?: boolean }) => <span className={`rp-busno ${big ? 'big' : ''}`} aria-hidden="true">{number}</span>;
export function BusRow({ bus, pack }: { bus: Bus; pack: Pack | null }) {
  const navigate = useNavigate();
  return <button type="button" className="rp-row" data-live-row="bus" data-live-name={busName(bus)} aria-label={`${busName(bus)}, ${busWay(bus)}`} onClick={() => navigate(busPath(bus.id))}><BusSign number={bus.number} /><span className="mid"><span className="rp-name">{busWay(bus)}</span><span className="rp-sub">{KIND[bus.kind]}</span></span><span className="rp-fare">{money(bus.kind === 'premium' ? bus.card : bus.cash ?? bus.card, pack)}</span></button>;
}
const away = (stop: Pin, fix: Pin | null, pack: Pack | null) => (fix ? `${farLabel(metresTo(fix, stop), pack?.distanceUnit)} away` : null);

/** One bus between two towns. Its own page has the rest. */
export function BusWay({ bus, fix, pack }: { bus: BusTrip; fix: Pin | null; pack: Pack | null }) {
  const navigate = useNavigate(), fare = fareWords(bus, bus.fare, pack), whole = bus.kind === 'premium' || bus.cash == null ? bus.card : bus.cash, far = fix ? farLabel(metresTo(fix, bus.on), pack?.distanceUnit) : null;
  return <button type="button" className="rp-card rp-way" data-live-row="way" data-live-name={busName(bus)} aria-label={`${busName(bus)}, ${busWay(bus)}. From ${[bus.on.name, far].filter(Boolean).join(', ')}. ${fare.big}. ${fare.small}`} onClick={() => navigate(busPath(bus.id, bus.on.id, bus.off.id))}><BusSign number={bus.number} /><span className="mid"><b className="rp-name">{KIND[bus.kind]}</b><span className="rp-sub">{[bus.on.name, far].filter(Boolean).join(' · ')}</span>{fare.small === 'Cash' ? null : <span className="rp-sub">{fare.part ? `Full trip ${money(whole, pack)}` : bus.kind === 'premium' || bus.cash == null ? 'SmartFare card' : `${money(bus.card, pack)} with a card`}</span>}</span><strong className={fare.part ? 'words' : ''}>{fare.big}</strong><Icon name="chevron_right" /></button>;
}

export function BusScreen() {
  const id = useParams().id || ''; const [params] = useSearchParams(); const { fix } = useRoad(); const navigate = useNavigate(); const sheet = useSheet<'wrong'>();
  const ask = useServer<{ bus: Bus | null }>(`/buses/${encodeURIComponent(id)}`, 'plug-bus-last');
  const bus = ask.data?.bus || null; const pack = usePackOf(bus?.country);
  const item = useMemo(() => (bus ? { ...bus, name: busName(bus) } : null), [bus]); const saved = useSaved('bus', item);
  if (!bus || !item) return <Screen name="bus" title="Bus" back="/go" ready={Boolean(ask.data || ask.failed)}>{ask.data ? <Say look={kindOf('bus')} title="We couldn't find that bus"><Btn icon="route" onClick={() => navigate('/go')}>Find another</Btn></Say> : ask.failed ? <Failed title={ask.status === 429 ? 'Wait a minute, then try again' : "Couldn't load this bus"} again={ask.again} /> : <Waiting rows={3} tall={110} label="Loading the bus" />}</Screen>;
  const on = bus.stops.find((s) => s.id === params.get('on')) || null; const off = on ? getOff(bus.stops, on, params.get('off')) : null;
  const nearest = fix ? bus.stops.reduce((best, s) => (metresTo(fix, s) < metresTo(fix, best) ? s : best)) : null;
  // Where to wait: the stop the trip begins at, or else the nearest one.
  const stop = on || nearest; const metres = stop && fix ? metresTo(fix, stop) : null; const walk = metres == null || metres <= 3000;
  const whole = bus.kind === 'premium' || bus.cash == null ? bus.card : bus.cash; const fare = fareWords(bus, whole, pack); const card = bus.kind !== 'premium' && bus.cash != null ? bus.card : null;
  const mark = (s: BusStop) => (s === on ? 'Get on here' : s === off ? 'Get off here' : s === nearest ? 'Nearest to you' : null);
  const stops = bus.stops.map((s, n) => ({ name: s.name, sub: [mark(s), s === stop || s === nearest ? away(s, fix, pack) : null, s.town && s.town !== s.name ? s.town : null].filter(Boolean).join(' · ') || null, line: BUS_LINE, kind: s === on || s === off || (!on && s === nearest) ? ('change' as const) : n === bus.stops.length - 1 ? ('end' as const) : undefined }));
  return (
    <>
      <Screen name="bus" title={busName(bus)} back="/go"
        right={<>{ask.saved ? <Round icon="cloud_off" label="No signal" onClick={() => toast(`No signal. Saved ${agoLabel(ask.saved!)}`)} /> : null}<Round icon="bookmark" fill={saved.on} pressed={saved.on} label={saved.on ? 'Remove from Saved' : 'Save'} onClick={() => { void saved.flip(); }} /><Round icon="share" label="Share" onClick={() => { void shareLink(`${busName(bus)}, ${busWay(bus)}`, busPath(bus.id)); }} /></>}
        foot={stop ? <LinkBtn icon="directions" href={`https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lng}${walk ? '&travelmode=walking' : ''}`}>{walk ? 'Walk to the stop' : 'Directions to the stop'}</LinkBtn> : null}>
        <section className="rp-card rp-busname" aria-label="The bus" data-live-row="bus" data-live-name={item.name}><BusSign number={bus.number} big /><span className="mid"><h2>{busWay(bus)}</h2><small>{KIND[bus.kind]}</small></span></section>
        <section className="rp-card rp-fareticket" aria-label="Fare"><span><b>{fare.big}</b><small>{bus.kind === 'premium' ? 'SmartFare card only' : `${bus.kind === 'country' ? 'Full trip, ' : ''}${bus.cash == null ? 'with a SmartFare card' : 'cash'}`.replace(/^./, (c) => c.toUpperCase())}</small></span>
          {card != null || bus.checked ? <><i aria-hidden="true" /><span>{card != null ? <><b className="less">{money(card, pack)}</b><small>With a SmartFare card</small></> : null}{bus.checked ? <small>Updated {dayLine(bus.checked)}</small> : null}</span></> : null}</section>
        {bus.kind === 'country' ? <p className="rp-credit rp-partway">Getting on or off part-way? Ask the fare to your stop.</p> : null}
        <section className="rp-card" aria-label="Main stops"><h2>{bus.loop ? 'Main stops, one way round' : 'Main stops'}</h2><Stops stops={stops} />{bus.loop ? <p className="rp-sub">At the end it starts again.</p> : null}</section>
        <LineMap stops={bus.stops} on={stop} name={`${busName(bus)}'s main stops`} />
        <div className={bus.back ? 'rp-grid2' : ''} style={{ marginTop: 12 }}>{bus.back ? <Btn kind="second" icon="swap_horiz" onClick={() => navigate(busPath(bus.back!), { replace: true })}>Other way</Btn> : null}<Btn kind="second wide" icon="flag" onClick={() => sheet.show('wrong')}>Something's wrong</Btn></div>
        <p className="rp-credit">Bus information: {bus.company}</p>
      </Screen>
      {sheet.open === 'wrong' ? <BusWrong bus={bus} pack={pack} onClose={sheet.close} /> : null}
    </>
  );
}

const WRONG = [['fare', 'The fare'], ['stop', 'A stop'], ['not_running', "It doesn't run"], ['other', 'Something else']] as const;
/** Goes to us, to fix what we show. It never goes to the bus company, and never changes the bus by itself. */
function BusWrong({ bus, pack, onClose }: { bus: Bus; pack: Pack | null; onClose: () => void }) {
  const at = useLocation(); const send = useSend(); const [key] = useState(() => crypto.randomUUID());
  const [what, setWhat] = useState<(typeof WRONG)[number][0] | null>(null); const [paid, setPaid] = useState(''); const [stop, setStop] = useState(''); const [note, setNote] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const stops = [...new Map(bus.stops.map((s) => [s.id, s])).values()];
  const go = async () => {
    const amount = paid.trim() ? Number(paid.replace(/,/g, '')) : null;
    if (!what) return setError("Choose what's wrong");
    if (what === 'fare' && amount != null && !(amount > 0 && amount < 1e6)) return setError('Check the amount');
    if (what === 'stop' && !stop) return setError('Choose the stop');
    if (what === 'other' && note.trim().length < 3) return setError("Tell us what's wrong");
    setBusy(true); setError('');
    try { if (await send({ title: `Sign in to tell us about bus ${bus.number}`, icon: 'flag', path: '/bus-reports', body: { key, bus: bus.id, what, amount: what === 'fare' ? amount : null, stop: what === 'stop' ? stop : null, note: note.trim() || null }, done: 'Thank you', at: at.pathname + at.search }, { later: true, replace: true })) onClose(); } catch (err) { setError(errText(err)); } finally { setBusy(false); }
    return undefined;
  };
  return (
    <Sheet title="Something's wrong" sub={busName(bus)} onClose={onClose} foot={<Btn busy={busy} onClick={() => { void go(); }}>Send</Btn>}>
      <p>This goes to Roam Plug, so we can fix what we show. It isn't a complaint to {bus.company}.</p>
      <h3>What's wrong?</h3>
      <div className="rp-pills" role="group" aria-label="What's wrong" style={{ marginBottom: 16 }}>{WRONG.map(([id, label]) => <Pill key={id} on={what === id} onClick={() => { setWhat(id); setError(''); }}>{label}</Pill>)}</div>
      {what === 'fare' ? <Field label="What did you pay?" hint="Optional" prefix={shownSign(pack?.money.sign)} mode="decimal" max={9} value={paid} onChange={(v) => { setPaid(v); setError(''); }} /> : null}
      {what === 'stop' ? <><h3>Which stop?</h3><div className="rp-pills" role="group" aria-label="Which stop" style={{ marginBottom: 16 }}>{stops.map((s) => <Pill key={s.id} on={stop === s.id} onClick={() => { setStop(s.id); setError(''); }}>{s.name}</Pill>)}</div></> : null}
      {what && what !== 'fare' ? <Field label={what === 'stop' ? "What's wrong with it?" : 'Tell us more'} hint={what === 'other' ? undefined : 'Optional'} max={300} value={note} onChange={(v) => { setNote(v); setError(''); }} /> : null}
      {error ? <p role="alert" className="rp-error"><Icon name="error" />{error}</p> : null}
    </Sheet>
  );
}
