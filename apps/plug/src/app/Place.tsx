import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { farLabel, metresTo, money, shownSign, openLine, telLink, type Pack, type Pin } from './country';
import { errText, useSend } from './account';
import { BY_CAR, HERE_LOOK, lookOf, ownKind } from './kinds';
import { MiniMap } from './map';
import { OpenChip } from './Nearby';
import { Btn, Face, Failed, Field, Icon, LinkBtn, Pill, Round, Say, Screen, Sheet, Tick, Tile, toast, useSheet, Waiting } from './parts';
import { useSaved } from './saved';
import { share } from './share';
import { standLine, StandPhotos, SuggestRoute, TripRow } from './trips';
import { ShopPage } from './Shop';
import { photoUrl } from '../live/photo';
import { fuelSigns, useServer, type Spot, type Toll } from './spots';
import { wayTo } from './settings';
import { getRoad, locate, read, usePackOf, useRoad } from './store';

/** The phone's own maps: they know the real way and the real time. */
/** On foot when it's close and a place people walk to. Their maps app can change it. */
export const onFoot = (to: Pin & { type?: string }, from: Pin | null) => Boolean(from && !BY_CAR.includes(to.type || '') && metresTo(from, to) < 1000);
export const directions = (to: Pin & { type?: string }, from: Pin | null) => wayTo(to, { walk: onFoot(to, from) });
export const Gone = ({ shop }: { shop?: boolean }) => { const navigate = useNavigate(); return <Screen name="place-gone" title={shop ? 'Shop' : 'Place'} back="/home"><Say look={shop ? lookOf('parts_store') : { icon: 'round-pushpin', tint: 'slate' }} title={shop ? "This shop isn't on Roam Plug" : "This place isn't on Roam Plug"}><Btn kind="second" onClick={() => navigate(shop ? '/nearby?show=parts' : '/nearby')}>{shop ? 'See parts stores' : "See what's near"}</Btn></Say></Screen>; };

/** The photo at the top. Without one, or when it can't load, there is no box for it. */
export function Front({ src, alt }: { src: string; alt: string }) { const [bad, setBad] = useState(''); return bad === src ? null : <div className="rp-hero photo"><img src={src} alt={alt} decoding="async" onError={() => setBad(src)} /></div>; }

/** The plus code: the exact spot, to paste in any map. */
export function PlusCode({ code }: { code?: string | null }) {
  if (!code) return null;
  const copy = async () => { try { await navigator.clipboard.writeText(code); toast('Copied'); } catch { toast(code); } };
  return <div className="rp-usual" style={{ marginTop: 12 }}><span><span className="rp-sub" style={{ display: 'block' }}>Plus code</span><b>{code}</b></span><Round icon="content_copy" label="Copy the plus code" onClick={() => { void copy(); }} /></div>;
}
/** The phone's own spot, sent by someone standing at the place. */
export function AtDoor({ spot, pack, onClose }: { spot: Pick<Spot, 'id' | 'name' | 'type' | 'lat' | 'lng'>; pack: Pack | null; onClose: () => void }) {
  const { fix: last } = useRoad(); const at = useLocation(); const send = useSend(); const [key] = useState(() => crypto.randomUUID());
  const [found, setFound] = useState<boolean | null>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const look = () => { setFound(null); setError(''); void locate(true).then(setFound); };
  useEffect(look, []);
  // Only where they are now: an old spot would be the wrong one.
  const fix = found ? last : null; const isWeak = (f: { accuracy: number }) => f.accuracy > 50, isFar = (f: Pin) => metresTo(f, spot) > 2000; const weak = Boolean(fix && isWeak(fix)), far = Boolean(fix && isFar(fix));
  const go = async () => {
    setBusy(true); setError('');
    // They opened this on the street and walked to the door: send the door.
    const here = await locate(true); const fix = getRoad().fix;
    if (!here || !fix) { setFound(false); setBusy(false); return; }
    if (isWeak(fix) || isFar(fix)) { setBusy(false); return; }
    try { if (await send({ title: `Sign in to send where ${spot.name} is`, icon: 'my_location', path: `/places/${encodeURIComponent(spot.id)}/spot`, body: { key, lat: fix.lat, lng: fix.lng, accuracyM: fix.accuracy }, done: 'Thank you', at: at.pathname + at.search }, { later: true, replace: true })) onClose(); } catch (err) { setError(errText(err)); } finally { setBusy(false); }
  };
  const again = <Btn icon="my_location" onClick={look}>Try again</Btn>;
  return (
    <Sheet title="I'm here" sub={spot.name} onClose={onClose} foot={!fix ? null : weak || far ? again : <Btn icon="my_location" busy={busy} onClick={() => { void go(); }}>Send this spot</Btn>}>
      {!fix ? (found === false ? <Say look={{ icon: 'round-pushpin', tint: 'blue' }} title="Couldn't find where you are">{again}</Say> : <Waiting rows={2} tall={90} label="Finding where you are" />) : <>
        <MiniMap at={fix} type={spot.type} name="where you are" />
        <h3 style={{ margin: 0 }}>{far ? "You're too far from it" : weak ? 'Move outside, then try again' : 'Stand at the door, then send'}</h3>
        <p className="rp-sub">Within {farLabel(fix.accuracy, pack?.distanceUnit)}</p>
        {error ? <p role="alert" className="rp-error"><Icon name="error" />{error}</p> : null}
      </>}
    </Sheet>
  );
}

export function PlaceScreen() {
  const id = useParams().id || ''; const [params] = useSearchParams();
  const ask = useServer<{ place: Spot | null }>(`/place-page/${encodeURIComponent(id)}`);
  // No signal: what the list said last time is still true enough to walk to it.
  const old = useMemo(() => read<{ data?: { rows?: Spot[] } }>('plug-nearby-last')?.data?.rows?.find((r) => r.id === id) || null, [id]);
  const place = ask.data ? ask.data.place : ask.failed ? old : null; const pack = usePackOf(place?.country);
  if (ask.data && !place) return <Gone shop={params.has('item') || params.has('q')} />;
  if (place) return place.shop || place.garage ? <ShopPage key={id} spot={place} pack={pack} /> : <PlacePage key={id} spot={place} pack={pack} />;
  return <Screen name="place" title="Place" back="/home" ready={ask.failed}>{ask.failed ? <Failed title={ask.status === 429 ? 'Wait a minute, then try again' : "Couldn't load this place"} again={ask.again} /> : <Waiting label="Loading the place" />}</Screen>;
}

/** What a toll charges: each kind of vehicle, and from here to another toll where it's charged that way. */
function TollCard({ toll, pack }: { toll: Toll; pack: Pack | null }) {
  const names = [...new Map(toll.trips.map((t) => [t.to, toll.trips.filter((x) => x.to === t.to)])).entries()];
  if (!toll.prices.length && !names.length) return <p style={{ color: 'var(--app-muted)' }}>No prices yet</p>;
  return <>
    {toll.prices.map((p) => <div key={p.id} className="rp-tollrow"><span className="mid"><b>{p.who || p.label}</b><small>{p.about}</small></span>{p.cash ? <span><small>Cash</small><strong>{money(p.cash, pack, true)}</strong></span> : null}{p.tag ? <span><small>Tag</small><strong>{money(p.tag, pack, true)}</strong></span> : null}</div>)}
    {names.map(([to, list]) => <div key={to}><h3>To {to}</h3>{list.map((t) => <div key={t.class} className="rp-tollrow"><span className="mid"><b>{t.who || t.label}</b></span><strong>{money(t.price, pack, true)}</strong></div>)}</div>)}
  </>;
}

function PlacePage({ spot, pack }: { spot: Spot; pack: Pack | null }) {
  const { fix } = useRoad(); const navigate = useNavigate(); const saved = useSaved('place', spot); const sheet = useSheet<'more' | 'wrong' | 'suggest' | 'door'>();
  const [tab, setTab] = useState<'routes' | 'about'>(spot.routes?.length ? 'routes' : 'about'); const stand = spot.type === 'taxi_stand';
  const tolls = useServer<{ rows: Spot[] }>(spot.type === 'toll_plaza' && spot.country ? `/toll-prices?country=${spot.country}` : null);
  const look = lookOf(spot.type); const open = openLine(spot.hours, pack?.timeZone); const call = telLink(spot.phone, pack); const fuel = fuelSigns(spot); const toll = tolls.data?.rows.find((p) => p.id === spot.id)?.toll;
  const walk = onFoot(spot, fix);
  const inside = spot.inside || [];
  // What has a page of its own is shown by name, never as a plain picture too.
  const here = [...new Set(spot.has)].filter((h) => HERE_LOOK[h] && !ownKind(h) && HERE_LOOK[h].icon !== look.icon);
  const saids = [...new Set(fuel.map((f) => f.said))];
  return (
    <>
      <Screen name="place" title={spot.name} back="/home" right={<><Round icon="bookmark" fill={saved.on} pressed={saved.on} label={saved.on ? 'Remove from Saved' : 'Save'} onClick={() => { void saved.flip(); }} /><Round icon="more_vert" label="More" onClick={() => sheet.show('more')} /></>}
        under={spot.routes?.length ? <div className="rp-tabline" role="tablist">{([['routes', 'Routes'], ['about', 'About']] as const).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>)}</div> : null}
        foot={<><LinkBtn icon="directions" href={directions(spot, fix)}>{spot.type === 'taxi_stand' && walk ? 'Walk to the stand' : 'Directions'}</LinkBtn>{call ? <a className="rp-btn second square" aria-label={`Call ${spot.name}`} href={call}><Icon name="call" /></a> : null}</>}>
        {tab === 'routes' && spot.routes ? <>{spot.photo || standLine({ how: spot.address, park: spot.park }) ? <section className="rp-card rp-standcard" aria-label="The stand">{spot.photo ? <StandPhotos stand={spot} /> : null}{standLine({ how: spot.address, park: spot.park }) ? <p className="rp-line" style={{ paddingBottom: 0 }}><Icon name="location_on" /><span>{standLine({ how: spot.address, park: spot.park })}</span></p> : null}</section> : null}<div className="rp-stack">{spot.routes.map((t) => <TripRow key={t.id} trip={t} pack={pack} from={false} card />)}</div><div style={{ marginTop: 16 }}><Btn kind="second wide" icon="add" onClick={() => sheet.show('suggest')}>Suggest a route</Btn></div></> : <>
        {spot.photo ? <Front src={photoUrl(spot.photo)} alt={spot.name} /> : null}
        <section className="rp-card" aria-label="About">
          <div className="rp-placehead"><Face look={look} logo={spot.logo} />{open ? <><OpenChip open={open} /><span style={{ color: 'var(--app-muted)' }}>{open.more}</span></> : <b className="rp-name">{look.label}</b>}{fix ? <b className="rp-far" style={{ marginLeft: 'auto' }}>{farLabel(metresTo(fix, spot), pack?.distanceUnit)}</b> : null}</div>
          {spot.at ? <button type="button" className="rp-row" aria-label={`At ${spot.at.name}`} onClick={() => navigate(`/places/${encodeURIComponent(spot.at!.id)}`)}><Tile look={lookOf(spot.at.type)} /><span className="mid"><span className="rp-sub">At</span><span className="rp-name">{spot.at.name}</span></span><Icon name="chevron_right" /></button> : null}
          {spot.address || spot.area ? <div className="rp-line" style={{ paddingBottom: 0 }}><Icon name="location_on" /><span>{[spot.address, spot.park ? `In ${spot.park}` : null, spot.area].filter((v, n, all) => v && !(n && all[0]?.includes(v))).join(', ')}</span></div> : null}
          <PlusCode code={spot.plus_code} />
        </section>
        {fuel.length ? <section className="rp-card" aria-label="Fuel prices"><h2>Fuel prices</h2><div className="rp-signs">{fuel.map((f) => <div key={f.grade} data-live-row="price" className={`rp-sign ${f.name === '87' ? 'g87' : f.name === '90' ? 'g90' : ''}`}><b>{f.name}</b><strong>{money(f.price, pack, true)}</strong>{saids.length > 1 ? <small>{f.said}</small> : <small />}</div>)}</div>{saids.length === 1 ? <p className="rp-sub">{saids[0]}</p> : null}</section> : null}
        {spot.type === 'toll_plaza' ? <section className="rp-card" aria-label="Toll prices"><h2>Toll prices</h2>{toll ? <TollCard toll={toll} pack={pack} /> : tolls.failed ? <Btn kind="second wide" icon="refresh" onClick={tolls.again}>Try again</Btn> : <p style={{ color: 'var(--app-muted)' }}>{tolls.data ? 'No prices yet' : 'Loading…'}</p>}</section> : null}
        {inside.length || here.length ? <section className="rp-card" aria-label="Also here"><h2>Also here</h2>{inside.map((p) => <button key={p.id} type="button" className="rp-row" onClick={() => navigate(`/places/${encodeURIComponent(p.id)}`)}><Face look={lookOf(p.type)} logo={p.logo} /><span className="mid"><span className="rp-name">{p.name}</span><span className="rp-sub">{lookOf(p.type).label}</span></span><Icon name="chevron_right" /></button>)}{here.length ? <div className="rp-grid4">{here.map((h) => <span key={h} className="rp-service"><Tile look={HERE_LOOK[h]} size="s56" />{HERE_LOOK[h].label}</span>)}</div> : null}</section> : null}
        {stand && !spot.routes?.length ? <div style={{ marginTop: 16 }}><Btn kind="second wide" icon="add" onClick={() => sheet.show('suggest')}>Suggest a route</Btn></div> : null}
        </>}
      </Screen>
      {sheet.open === 'more' ? <Sheet title={spot.name} onClose={sheet.close}><div className="rp-stack"><Btn kind="second wide" icon="share" onClick={() => { void share(spot.name, spot.id, spot.plus_code); sheet.close(); }}>Share</Btn><Btn kind="second wide" icon="my_location" onClick={() => sheet.show('door')}>I'm here, send this spot</Btn><Btn kind="second wide" icon="flag" onClick={() => sheet.show('wrong')}>Something's wrong</Btn></div></Sheet> : null}
      {sheet.open === 'door' ? <AtDoor spot={spot} pack={pack} onClose={sheet.close} /> : null}
      {sheet.open === 'wrong' ? <Wrong spot={spot} pack={pack} onClose={sheet.close} /> : null}
      {sheet.open === 'suggest' ? <SuggestRoute from={spot.routes?.[0]?.legs[0].from?.name || ''} to="" stand={spot.name} pack={pack} onClose={sheet.close} /> : null}
    </>
  );
}

const WHATS = [['closed', "It's closed", 'block'], ['moved', 'It moved', 'edit_location'], ['hours', 'Wrong hours', 'schedule'], ['price', 'Wrong price', 'sell'], ['not_here', "It isn't here", 'location_off'], ['other', 'Something else', 'chat']] as const;
const GRADES = [['e10_87', '87'], ['e10_90', '90'], ['diesel', 'Diesel'], ['ulsd', 'ULSD']];
/** Tells Roam what's wrong. It never changes the page by itself: a person looks at it. */
export function Wrong({ spot, pack, onClose }: { spot: Pick<Spot, 'id' | 'name' | 'type' | 'prices' | 'jaa_prices' | 'price_updated_at'>; pack: Pack | null; onClose: () => void }) {
  const at = useLocation(); const send = useSend(); const [key] = useState(() => crypto.randomUUID());
  const [what, setWhat] = useState(''); const priced = fuelSigns(spot).map((f) => [f.grade, f.name]); const grades = spot.type === 'gas_station' ? (priced.length ? priced : GRADES.slice(0, 3)) : [];
  const [grade, setGrade] = useState(grades[0]?.[0] || ''); const [price, setPrice] = useState(''); const [note, setNote] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!what) return setError("Choose what's wrong");
    const amount = price.trim() ? Number(price.replace(/,/g, '')) : null;
    if (what === 'price' && amount != null && !(amount > 0)) return setError('Check the price');
    if (what === 'other' && !note.trim()) return setError("Say what's wrong");
    setBusy(true); setError('');
    try {
      const done = await send({ title: `Sign in to tell us about ${spot.name}`, icon: 'flag', path: `/places/${encodeURIComponent(spot.id)}/report`, body: { key, what, grade: what === 'price' ? grade || null : null, price: what === 'price' ? amount : null, note: what !== 'price' ? note.trim() || null : null }, done: 'Thank you', at: at.pathname + at.search }, { later: true, replace: true });
      if (done) onClose();
    } catch (err) { setError(errText(err)); } finally { setBusy(false); }
    return undefined;
  };
  return (
    <Sheet title="Something's wrong" sub={spot.name} onClose={onClose} foot={<Btn busy={busy} onClick={() => { void go(); }}>Send</Btn>}>
      <div className="rp-grid2" role="group" aria-label="What's wrong">{WHATS.filter(([id]) => id !== 'price' || ['gas_station', 'toll_plaza', 'parts_store'].includes(spot.type)).map(([id, label, icon]) => <button key={id} type="button" aria-pressed={what === id} className="rp-pick flat" onClick={() => { setWhat(id); setError(''); }}><Icon name={icon} />{label}{what === id ? <Tick /> : null}</button>)}</div>
      <div style={{ marginTop: 16 }}>
        {what === 'price' ? <>{grades.length ? <div className="rp-pills" role="group" aria-label="Which fuel" style={{ marginBottom: 12 }}>{grades.map(([id, name]) => <Pill key={id} on={grade === id} onClick={() => setGrade(id)}>{name}</Pill>)}</div> : null}<Field label="What's the right price?" hint="Optional" prefix={shownSign(pack?.money.sign)} mode="decimal" value={price} onChange={(v) => { setPrice(v); setError(''); }} max={12} /></> : null}
        {what && !['price', 'closed', 'not_here'].includes(what) ? <Field label={what === 'moved' ? 'Where is it now?' : what === 'hours' ? 'What are the right hours?' : "What's wrong?"} hint={what === 'other' ? undefined : 'Optional'} value={note} onChange={(v) => { setNote(v); setError(''); }} max={300} /> : null}
        {error ? <p role="alert" className="rp-error"><Icon name="error" />{error}</p> : null}
      </div>
    </Sheet>
  );
}
