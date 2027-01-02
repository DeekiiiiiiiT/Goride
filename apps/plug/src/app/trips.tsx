import { useState, type CSSProperties } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { errText, useSend } from './account';
import { metresTo, money, shownSign, type Pack, type Pin } from './country';
import { Btn, Field, Icon, Pill, Round, Sheet, Tile } from './parts';
import { type Town } from './store';
import { photoUrl } from '../live/photo';

/** Taxi routes: what the server gives, how one looks everywhere, and the two things people send about them. */
export type Stand = Pin & { id: string; name: string; type: string; /** How to find it. */ how?: string | null; /** The taxi park it's in. */ park?: string | null; photo?: string | null; photo2?: string | null };
export type Leg = { route: string; way: 'ab' | 'ba'; type: string; icon: string; via: string | null; fare: number; checked: string; /** What it should be, where the Transport Authority says so. */ officialFare?: number | null; from: Town; to: Town; stands: Stand[]; arrives: Stand[]; /** Taxis stop anywhere in the community: no stand. */ anywhere?: boolean };
/** One taxi, or two with one change. */
export type Trip = { id: string; country: string; total: number; currency: string; /** The same trip the other way, when people said it goes back too. */ back: string | null; legs: Leg[]; /** On its own page: the edge of the community it leaves from, when we know it. */ border?: GeoJSON.MultiPolygon | null };

/** A route has one colour everywhere, worked out from its own id. */
export const lineOf = (route: string) => `var(--app-chart-${([...route].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7) % 6) + 1})`;
export const tripPath = (t: Pick<Trip, 'id'>) => `/routes/${encodeURIComponent(t.id)}`;
export const ends = (t: Trip) => ({ from: t.legs[0].from, to: t.legs[t.legs.length - 1].to });
/** The only stand. With several, nobody but the person can say which one: null. */
export const onlyOne = (stands: Stand[]) => (stands.length === 1 ? stands[0] : null);
export const byDistance = (stands: Stand[], fix: Pin | null) => (fix ? [...stands].sort((a, b) => metresTo(fix, a) - metresTo(fix, b)) : stands);
export const standLine = (s: Pick<Stand, 'how' | 'park'>) => [s.how, s.park ? `In ${s.park}` : null].filter(Boolean).join(' · ') || null;
/** What to call the fare, and the official one under it when it's another price. With two taxis, only when both have one. */
export const fareLines = (t: Trip) => {
  const all = t.legs.every((l) => Number(l.officialFare) > 0), official = all ? Math.round(t.legs.reduce((n, l) => n + Number(l.officialFare), 0) * 100) / 100 : null, same = official !== null && official === Number(t.total);
  return { label: `${same ? 'Official fare' : 'Usual fare'}${t.legs.length > 1 ? ', both taxis' : ''}`, official: same ? null : official };
};
export const dayLine = (day: string) => { const [y, m, d] = day.split('-').map(Number); return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`; };
/** The oldest check on any part: "12 Dec 2026". */
export const checkedOn = (t: Trip) => dayLine(t.legs.map((l) => l.checked).sort()[0]);
/** A step that makes sense for a fare that size, in any money. */
export const stepFor = (fare: number) => (fare >= 100 ? 10 : fare >= 10 ? 1 : 0.1);
export const farOff = (amount: number, usual: number) => amount < usual / 4 || amount > usual * 4;
const css = (v: Record<string, string>) => v as CSSProperties;

export const LineMark = ({ trip }: { trip: Trip }) => <span aria-hidden="true" className="rp-linemark" style={css({ '--c1': lineOf(trip.legs[0].route), '--c2': lineOf(trip.legs[trip.legs.length - 1].route) })} />;
export function TripRow({ trip, pack, from = true, card }: { trip: Trip; pack: Pack | null; /** Off on a stand's own page: they all leave from there. */ from?: boolean; card?: boolean }) {
  const navigate = useNavigate(); const end = ends(trip);
  return (
    <button type="button" className={`rp-row ${card ? 'rp-card' : ''}`} style={card ? { padding: '12px 14px' } : undefined} data-live-row="route" data-live-name={`${end.from.name} – ${end.to.name}`} onClick={() => navigate(tripPath(trip))}>
      <LineMark trip={trip} />
      <span className="mid"><span className="rp-name">{from ? `${end.from.name} – ${end.to.name}` : end.to.name}</span><span className="rp-sub">{[trip.legs.length > 1 ? '2 taxis, 1 change' : trip.legs[0].type, trip.legs.length === 1 && trip.legs[0].via ? `via ${trip.legs[0].via}` : null].filter(Boolean).join(' · ')}</span></span>
      <span className="rp-fare">{money(trip.total, pack)}</span>
    </button>
  );
}

export type Stop = { name: string; sub?: string | null; right?: string; /** The line to the next stop. */ line?: string; kind?: 'change' | 'small' | 'end' };
/** Stops on one line, drawn like a subway map. */
export const Stops = ({ stops }: { stops: Stop[] }) => (
  <ol className="rp-stops">{stops.map((s, n) => { const c = s.line || stops[n - 1]?.line || 'var(--app-primary)'; return <li key={`${s.name}-${n}`} className={s.kind || ''} style={css({ '--c': c })}><i aria-hidden="true" /><span className="mid"><b>{s.name}</b>{s.sub ? <small>{s.sub}</small> : null}</span>{s.right ? <strong>{s.right}</strong> : null}</li>; })}</ol>
);

/** "What did you pay?" It never changes the fare by itself: a person checks it. */
export function FareWrong({ trip, pack, onClose }: { trip: Trip; pack: Pack | null; onClose: () => void }) {
  const at = useLocation(); const send = useSend(); const [n, setN] = useState(0); const leg = trip.legs[n]; const step = stepFor(leg.fare);
  const [text, setText] = useState(String(leg.fare)); const [paid, setPaid] = useState('today'); const [error, setError] = useState(''); const [sure, setSure] = useState(false); const [busy, setBusy] = useState(false);
  const put = (v: string) => { setText(v); setError(''); setSure(false); };
  const value = Number(text.replace(/,/g, '')); const move = (by: number) => put(String(Math.max(step, Math.round(((value || 0) + by) * 100) / 100)));
  const go = async () => {
    if (!(value > 0) || value >= 1e6) return setError('Check the amount');
    if (value === leg.fare) return setError("That's the usual fare");
    if (farOff(value, leg.fare) && !sure) { setSure(true); return setError(`That's far from ${money(leg.fare, pack)}. Are you sure?`); }
    setBusy(true); setError('');
    try { if (await send({ title: `Sign in to tell us the fare to ${leg.to.name}`, icon: 'flag', path: '/fare-reports', body: { route: leg.route, way: leg.way, amount: value, paid }, done: 'Thank you', at: at.pathname + at.search }, { later: true, replace: true })) onClose(); } catch (err) { setError(errText(err)); } finally { setBusy(false); }
    return undefined;
  };
  return (
    <Sheet title="Fare is wrong" sub={`${leg.from.name} – ${leg.to.name}`} onClose={onClose} foot={<Btn busy={busy} onClick={() => { void go(); }}>{sure ? 'Yes, send it' : 'Send'}</Btn>}>
      {trip.legs.length > 1 ? <div className="rp-pills" role="group" aria-label="Which taxi" style={{ marginBottom: 12 }}>{trip.legs.map((l, i) => <Pill key={l.route} on={i === n} onClick={() => { setN(i); put(String(l.fare)); }}>To {l.to.name}</Pill>)}</div> : null}
      <div className="rp-usual"><span>Usual fare</span><b>{money(leg.fare, pack)}</b></div>
      <h3>What did you pay?</h3>
      <div className="rp-step"><Round icon="remove" label="Less" kind="float" onClick={() => move(-step)} />
        <label><span>{shownSign(pack?.money.sign)}</span><input className="price" aria-label="What did you pay?" aria-invalid={Boolean(error) || undefined} inputMode="decimal" maxLength={9} size={Math.max(2, text.length)} value={text} onChange={(e) => put(e.target.value)} /></label>
        <Round icon="add" label="More" kind="float" onClick={() => move(step)} /></div>
      <h3>When?</h3>
      <div className="rp-pills" role="group" aria-label="When">{([['today', 'Today'], ['week', 'This week'], ['before', 'Before']] as const).map(([id, label]) => <Pill key={id} on={paid === id} onClick={() => setPaid(id)}>{label}</Pill>)}</div>
      {error ? <p role="alert" className="rp-error" style={{ marginTop: 16 }}><Icon name="error" />{error}</p> : null}
    </Sheet>
  );
}

export function SuggestRoute({ from, to, stand = '', pack, onClose }: { from: string; to: string; stand?: string; pack: Pack | null; onClose: () => void }) {
  const at = useLocation(); const send = useSend(); const [key] = useState(() => crypto.randomUUID());
  const [f, setF] = useState({ from, to, type: '', fare: '', stand }); const [error, setError] = useState<{ on: string; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const put = (part: Partial<typeof f>) => { setF({ ...f, ...part }); setError(null); };
  const bad = (on: string) => (error?.on === on ? <p role="alert" className="rp-error"><Icon name="error" />{error.text}</p> : null);
  const go = async () => {
    const a = f.from.trim(), b = f.to.trim(), fare = f.fare.trim() ? Number(f.fare.replace(/,/g, '')) : null;
    if (a.length < 2) return setError({ on: 'from', text: 'Say where it leaves from' });
    if (b.length < 2) return setError({ on: 'to', text: 'Say where it goes' });
    if (a.toLowerCase() === b.toLowerCase()) return setError({ on: 'to', text: 'Choose two different towns' });
    if (fare != null && !(fare > 0 && fare < 1e6)) return setError({ on: 'fare', text: 'Check the fare' });
    setBusy(true); setError(null);
    try { if (await send({ title: `Sign in to suggest ${a} – ${b}`, icon: 'route', path: '/route-suggestions', body: { key, country: pack?.code, from: a, to: b, type: f.type || null, fare, stand: f.stand.trim() || null }, done: 'Thank you', at: at.pathname + at.search }, { later: true, replace: true })) onClose(); } catch (err) { setError({ on: 'all', text: errText(err) }); } finally { setBusy(false); }
    return undefined;
  };
  return (
    <Sheet title="Suggest a route" onClose={onClose} foot={<Btn busy={busy} onClick={() => { void go(); }}>Send</Btn>}>
      <div className="rp-routeform"><Field label="From" value={f.from} onChange={(v) => put({ from: v })} bad={error?.on === 'from'} />{bad('from')}<Field label="To" value={f.to} onChange={(v) => put({ to: v })} bad={error?.on === 'to'} />{bad('to')}</div>
      {pack?.transport?.length ? <><h3 style={{ marginTop: 4 }}>Which taxi?</h3><div className="rp-pills" role="group" aria-label="Which taxi" style={{ marginBottom: 16 }}>{pack.transport.map((t) => <Pill key={t.id} on={f.type === t.id} onClick={() => put({ type: t.id })}>{t.name}</Pill>)}<Pill on={!f.type} onClick={() => put({ type: '' })}>Not sure</Pill></div></> : null}
      <Field label="Usual fare" hint="Optional" prefix={shownSign(pack?.money.sign)} mode="decimal" max={9} value={f.fare} onChange={(v) => put({ fare: v })} bad={error?.on === 'fare'} />{bad('fare')}
      <Field label="Where do you get it?" hint="Optional" value={f.stand} onChange={(v) => put({ stand: v })} />{bad('all')}
    </Sheet>
  );
}
export const StandPhotos = ({ stand }: { stand: Pick<Stand, 'name' | 'photo' | 'photo2'> }) => <div className="rp-standphotos">{[stand.photo, stand.photo2].map((key, n) => (key ? <img key={key} src={photoUrl(key)} alt={n ? `Sign or landmark at ${stand.name}` : `The stand at ${stand.name}`} decoding="async" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : null))}</div>;
export const TaxiTile = ({ icon, size }: { icon: string; size?: 's28' }) => <Tile look={{ icon, tint: 'amber' }} size={size} />;
