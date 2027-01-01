import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { TabPage } from './BottomBar';
import { BUS_LINE, BusRow, BusSign, BusWay, cheapest, firstThree, inOrder, type BusTrip } from './buses';
import { farLabel, metresTo, money, type Pack, type Pin } from './country';
import { kindOf } from './kinds';
import { AreaMap, MiniMap } from './map';
import { useSettled } from './Opening';
import { Btn, Failed, Icon, LinkBtn, Marked, Pill, Round, Say, Screen, SearchField, Tile, toast, useSheet, Waiting } from './parts';
import { useSaved, useSavedThings } from './saved';
import { shareLink } from './share';
import { agoLabel, useServer } from './spots';
import { wayTo } from './settings';
import { centreOf, keep, locate, read, usePackOf, useRoad, type Town } from './store';
import { byDistance, checkedOn, ends, fareLines, FareWrong, lineOf, onlyOne, standLine, StandPhotos, Stops, SuggestRoute, TaxiTile, TripRow, tripPath, type Stop, type Trip } from './trips';
import { photoUrl } from '../live/photo';

/** Go: where to, which taxi, where to get it and the usual fare. */
type Fared = Town & { fare: number | null };
type GoBody = { near: Town | null; from: Town | null; to: (Fared & { trip: string })[]; /** Towns a bus goes to. An older server doesn't send them. */ buses?: (Fared & { trip: string; number: string })[] };
const pointOf = (at: Pin | null) => (at ? `&lat=${at.lat.toFixed(2)}&lng=${at.lng.toFixed(2)}` : '');
export const goAsk = (code: string, from: string | null, at: Pin | null) => `/go?country=${code}&buses=1${from ? `&from=${from}` : ''}${pointOf(at)}`;
const q = (o: Record<string, string | null | undefined>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v) p.set(k, v); return p.toString(); };
const findPath = (what: 'from' | 'to', o: { from?: string | null; to?: string | null } = {}) => `/go/find?${q({ for: what, ...o })}`;
const waysPath = (from: string, to: string) => `/go/ways?${q({ from, to })}`;
/** A trip on the ground: which way to go is for the phone's own maps. */
const mapsTo = (to: Pin, from?: Pin | null) => wayTo(to, { from });

const RECENT = 'plug-recent-towns';
const recent = (code: string | null) => (read<(Town & { code: string })[]>(RECENT) || []).filter((t) => t.code === code);
const remember = (town: Town, code: string) => keep(RECENT, [{ id: town.id, name: town.name, area: town.area, lat: town.lat, lng: town.lng, code }, ...(read<(Town & { code: string })[]>(RECENT) || []).filter((t) => t.id !== town.id)].slice(0, 8));

/** Any page here can be the first one opened. */
function useWhere() {
  const road = useRoad(); const navigate = useNavigate(); const { code, countries, countriesFailed, fixState } = road; const { pathname, search } = useLocation(); const here = pathname + search;
  useEffect(() => { if (fixState === 'idle') void locate(); }, [fixState]);
  const lost = !code && fixState === 'off' && Boolean(countries || countriesFailed);
  useEffect(() => { if (lost) navigate('/country', { replace: true, state: { to: here } }); }, [lost, navigate, here]);
  return { ...road, at: centreOf(road) };
}

export function GoScreen() {
  const { code, pack, at, fix, fixState, town } = useWhere(); const [params] = useSearchParams(); const navigate = useNavigate(); const sheet = useSheet<'suggest'>(); const picked = params.get('from');
  const ask = useServer<GoBody>(code && (picked || at) ? goAsk(code, picked, picked ? null : at) : null, 'plug-go-last'); const { kept } = useSavedThings();
  const from = ask.data?.from || null; const looking = Boolean(!ask.data && !ask.failed && (picked || at || fixState === 'asking' || fixState === 'idle'));
  const sub = !from ? null : picked || town ? from.area : ask.data?.near?.id === from.id ? 'My location' : 'Nearest to you';
  const towns = ask.data ? cheapest(ask.data.to, ask.data.buses || []) : []; const keptTrips = kept ? [...kept.routes.map((t) => <TripRow key={t.id} trip={t} pack={pack} />), ...kept.buses.map((b) => <BusRow key={b.id} bus={b} pack={pack} />)] : [];
  return (
    <>
      <TabPage tab="go" name="go" title="Go" ready={!looking} right={ask.saved ? <Round icon="cloud_off" label="No signal" onClick={() => toast(`No signal. Saved ${agoLabel(ask.saved!)}`)} /> : <Round icon="search" label="Search" onClick={() => navigate('/search')} />}>
        <section className="rp-card rp-ask-trip" aria-label="Your trip">
          <button type="button" className="rp-end" onClick={() => navigate(findPath('from'))} aria-label={from ? `From ${from.name}. Change it` : 'Where from?'}>
            {from ? <><b>{from.name}</b><small>{sub}</small></> : <b className="soft">{looking ? 'Finding where you are' : 'Where from?'}</b>}</button>
          <button type="button" className="rp-end to" onClick={() => navigate(findPath('to', { from: from?.id }))}>Where to?</button>
          {from ? <span className="swap"><Round icon="swap_vert" label={`Go to ${from.name} instead`} kind="soft" onClick={() => navigate(findPath('from', { to: from.id }))} /></span> : null}
        </section>
        {keptTrips.length ? <><h2 className="rp-group">Saved</h2><div className="rp-card rp-list" style={{ padding: '4px 16px' }}>{keptTrips.slice(0, 3)}</div></> : null}
        {ask.failed ? <div style={{ marginTop: 12 }}><Failed title={ask.status === 429 ? 'Wait a minute, then try again' : "Couldn't load routes"} again={ask.again} /></div>
          : from && towns.length ? <><h2 className="rp-group">From {from.name}</h2><div className="rp-grid2">{towns.map((t) => <button key={t.id} type="button" className="rp-town" data-live-row="route" data-live-name={t.name} style={{ ['--c' as string]: 'number' in t ? BUS_LINE : lineOf(t.trip.split('.')[0]) }} onClick={() => navigate(waysPath(from.id, t.id))}><b>{t.name}</b><strong>{'number' in t ? <><span className="sr">Bus {t.number} </span><BusSign number={t.number} /></> : null}{money(t.fare, pack)}</strong></button>)}</div></>
            : looking && !fix ? null : looking ? <div style={{ marginTop: 20 }}><Waiting rows={2} tall={90} label="Loading routes" /></div>
              : <div className="rp-stack" style={{ marginTop: 16 }}><Btn kind="second wide" icon="location_on" onClick={() => navigate('/nearby?show=taxi')}>Find a taxi stand</Btn>{pack ? <Btn kind="second wide" icon="add" onClick={() => sheet.show('suggest')}>Suggest a route</Btn> : null}</div>}
      </TabPage>
      {sheet.open === 'suggest' ? <SuggestRoute from={from?.name || ''} to="" pack={pack} onClose={sheet.close} /> : null}
    </>
  );
}

const TownLine = ({ town, words = '', fare, onClick }: { town: Town; words?: string; fare?: string; onClick: () => void }) => (
  <button type="button" className="rp-row" data-live-row="town" data-live-name={town.name} onClick={onClick}><Tile look={{ icon: 'cityscape', tint: 'blue' }} /><span className="mid"><span className="rp-name"><Marked text={town.name} q={words} /></span>{town.area ? <span className="rp-sub">{town.area}</span> : null}</span>{fare ? <span className="rp-fare">{fare}</span> : null}</button>
);
const box = { padding: '4px 16px' };

/** Where to? and Where from?, one page. */
export function FindTownScreen() {
  const { code, pack, fix, at } = useWhere(); const [params, setParams] = useSearchParams(); const navigate = useNavigate();
  const to = params.get('for') !== 'from'; const from = params.get('from'); const going = params.get('to'); const text = params.get('q') || ''; const words = useSettled(text);
  const ask = useServer<{ rows: Fared[] }>(code ? `/towns?country=${code}&q=${encodeURIComponent(words)}${to && from ? `&from=${from}&buses=1` : ''}` : null);
  const rows = ask.data?.rows.filter((t) => t.id !== (to ? from : going)); const before = to && !words ? recent(code).filter((t) => t.id !== from).slice(0, 4) : [];
  const pick = (town: Town) => {
    if (to) remember(town, code!);
    const a = to ? from : town.id, b = to ? town.id : going;
    navigate(a && b ? waysPath(a, b) : b ? findPath('from', { to: b }) : `/go?${q({ from: a })}`, { replace: true });
  };
  // Where the phone is, as a town: the server knows which one taxis and buses leave from.
  const here = useServer<GoBody>(!to && code && fix && at ? goAsk(code, null, fix) : null); const mine = here.data?.from;
  return (
    <Screen name="go-find" back="/go" top={<SearchField label={to ? 'Where to?' : 'Where from?'} value={text} onChange={(v) => { const next = new URLSearchParams(params); if (v) next.set('q', v); else next.delete('q'); setParams(next, { replace: true }); }} />} ready={Boolean(rows || ask.failed)}>
      {mine && !words && mine.id !== going ? <div className="rp-card" style={{ ...box, marginBottom: 12 }}><button type="button" className="rp-row" onClick={() => pick(mine)}><span className="rp-tile" style={{ background: 'var(--blue)', color: 'var(--app-primary)', fontSize: 24 }}><Icon name="my_location" /></span><span className="mid"><span className="rp-name">{mine.name}</span><span className="rp-sub">Nearest to you</span></span></button></div> : null}
      {before.length ? <><h2 className="rp-group">Recent</h2><div className="rp-card rp-list" style={box}>{before.map((t) => <button key={t.id} type="button" className="rp-row" style={{ minHeight: 56 }} onClick={() => pick(t)}><span style={{ fontSize: 24, color: 'var(--app-muted)', display: 'flex' }}><Icon name="schedule" /></span><span className="mid"><span className="rp-name">{t.name}</span></span></button>)}</div></> : null}
      {ask.failed ? <Failed title={ask.status === 429 ? 'Wait a minute, then try again' : "Couldn't load towns"} again={ask.again} /> : !rows ? <Waiting label="Loading towns" /> : rows.length ? (
        <>{before.length ? <h2 className="rp-group">{rows.some((t) => t.fare != null) ? 'From here' : 'Towns'}</h2> : null}<div className="rp-card rp-list" style={box}>{rows.map((t) => <TownLine key={t.id} town={t} words={words} fare={money(t.fare, pack)} onClick={() => pick(t)} />)}</div></>
      ) : <Say look={{ icon: 'cityscape', tint: 'blue' }} title={words ? 'No town by that name' : 'Type a town'} />}
    </Screen>
  );
}

const farTo = (stand: Pin | null, fix: Pin | null, pack: Pack | null) => (stand && fix ? `${farLabel(metresTo(fix, stand), pack?.distanceUnit)} away` : null);
/** The whole trip as stops on a line. */
function stopsOf(trip: Trip, fix: Pin | null, pack: Pack | null): Stop[] {
  const stops: Stop[] = []; const two = trip.legs.length > 1; const last = trip.legs[trip.legs.length - 1];
  trip.legs.forEach((leg, n) => {
    const stand = onlyOne(leg.stands); const at = leg.anywhere ? leg.from.name : stand?.name || (leg.stands.length ? `${leg.stands.length} stands` : 'Stand coming soon'); const line = lineOf(leg.route);
    stops.push({ name: n ? `Change in ${leg.from.name}` : leg.from.name, sub: [leg.anywhere ? null : at, n ? null : farTo(stand, fix, pack), two ? leg.type : null].filter(Boolean).join(' · ') || null, line, kind: n ? 'change' : undefined, right: two ? money(leg.fare, pack) : undefined });
    if (leg.via) stops.push({ name: `Via ${leg.via}`, line, kind: 'small' });
  });
  return [...stops, { name: last.to.name, sub: onlyOne(last.arrives)?.name, kind: 'end' }];
}

function FareLines({ trip, pack }: { trip: Trip; pack: Pack | null }) {
  const { label, official } = fareLines(trip);
  return <><b>{money(trip.total, pack)}</b><small>{label}</small>{official === null ? null : <small className="rp-official">Official fare: {money(official, pack)}</small>}</>;
}

/** One way there by taxi: what it is, where it leaves from and the fare. Its own page has the rest. */
function TaxiWay({ trip, fix, pack, name, onClick }: { trip: Trip; fix: Pin | null; pack: Pack | null; name: string; onClick: () => void }) {
  const [leg, then] = trip.legs, stand = onlyOne(leg.stands), { official } = fareLines(trip);
  const at = leg.anywhere ? leg.from.name : stand ? [stand.name, fix ? farLabel(metresTo(fix, stand), pack?.distanceUnit) : null].filter(Boolean).join(' · ') : leg.stands.length ? `${leg.stands.length} stands` : 'Stand coming soon';
  return <button type="button" className="rp-card rp-way" data-live-row="way" data-live-name={name} onClick={onClick}><TaxiTile icon={leg.icon} /><span className="mid"><b className="rp-name">{then ? '2 taxis' : leg.type}</b><span className="rp-sub">{at}</span>{then ? <span className="rp-sub">Change in {then.from.name}</span> : null}{official === null ? null : <span className="rp-sub">Official fare {money(official, pack)}</span>}</span><strong>{money(trip.total, pack)}</strong><Icon name="chevron_right" /></button>;
}
export function WaysScreen() {
  const { code, pack, fix, at } = useWhere(); const [params] = useSearchParams(); const navigate = useNavigate(); const sheet = useSheet<'suggest'>(); const a = params.get('from') || '', b = params.get('to') || '';
  const ask = useServer<{ from: Town | null; to: Town | null; ways: Trip[]; near: Fared[]; buses?: BusTrip[] }>(code && a && b ? `/ways?country=${code}&buses=1&from=${a}&to=${b}${pointOf(at)}` : null, 'plug-ways-last');
  const { from = null, to = null, ways: taxis = [], near = [], buses: allBuses = [] } = ask.data || {}; const [only, setOnly] = useState<'all' | 'taxi' | 'bus'>('all'); const [every, setEvery] = useState(false);
  const both = Boolean(taxis.length && allBuses.length); const show = both ? only : 'all'; const three = firstThree(allBuses); const more = every || show === 'taxi' ? 0 : three.more;
  const list = inOrder(show === 'bus' ? [] : taxis, show === 'taxi' ? [] : every ? allBuses : three.shown); const lines = !list[0] ? null : 'bus' in list[0] ? [BUS_LINE, BUS_LINE] : [lineOf(list[0].taxi.legs[0].route), lineOf(list[0].taxi.legs[list[0].taxi.legs.length - 1].route)];
  // A link with half a trip, or a town that isn't there any more.
  const half = !a || !b || (ask.data && (!from || !to));
  useEffect(() => { if (half) navigate('/go', { replace: true }); }, [half, navigate]);
  return (
    <>
      <Screen name="ways" title={to ? `To ${to.name}` : 'Ways to get there'} back="/go" ready={Boolean(ask.data || ask.failed)} right={<>{ask.saved ? <Round icon="cloud_off" label="No signal" onClick={() => toast(`No signal. Saved ${agoLabel(ask.saved!)}`)} /> : null}{from && to ? <Round icon="swap_horiz" label="Swap" kind="soft" onClick={() => navigate(waysPath(b, a), { replace: true })} /> : null}</>}>
        {ask.failed ? <Failed title={ask.status === 429 ? 'Wait a minute, then try again' : "Couldn't load ways to get there"} again={ask.again} /> : !from || !to ? <Waiting rows={2} tall={150} label="Loading ways to get there" /> : (
          <>
            <div className="rp-card rp-between"><button type="button" aria-label={`From ${from.name}. Change it`} onClick={() => navigate(findPath('from', { to: b }))}>{from.name}</button><span aria-hidden="true" className="track" style={{ ['--c1' as string]: lines ? lines[0] : 'var(--app-control-border)', ['--c2' as string]: lines ? lines[1] : 'var(--app-control-border)' }} /><button type="button" aria-label={`To ${to.name}. Change it`} onClick={() => navigate(findPath('to', { from: a }))}>{to.name}</button></div>
            {both ? <div className="rp-pills rp-ways" role="group" aria-label="Show">{([['all', 'All'], ['taxi', 'Taxi'], ['bus', 'Bus']] as const).map(([id, label]) => <Pill key={id} on={only === id} onClick={() => setOnly(id)}>{label}</Pill>)}</div> : null}
            {list.length ? <div className="rp-stack rp-waylist">{list.map((way) => ('bus' in way ? <BusWay key={way.bus.id} bus={way.bus} fix={fix} pack={pack} /> : <TaxiWay key={way.taxi.id} trip={way.taxi} fix={fix} pack={pack} name={`${from.name} – ${to.name}`} onClick={() => navigate(tripPath(way.taxi))} />))}</div> : null}
            {more ? <Btn kind="second wide" onClick={() => setEvery(true)}>Show all {allBuses.length} buses</Btn> : null}
            {list.length ? null : <><Say look={kindOf('taxi')} title="No taxi or bus found for that trip"><Btn kind="second" icon="add" onClick={() => sheet.show('suggest')}>Suggest a route</Btn></Say>
              {near.length ? <><h2 className="rp-group">Near {to.name}</h2><div className="rp-card rp-list" style={box}>{near.map((t) => <TownLine key={t.id} town={t} fare={money(t.fare, pack)} onClick={() => navigate(waysPath(a, t.id))} />)}</div></> : null}</>}
            <div className="rp-card rp-drive"><Tile look={{ icon: 'automobile', tint: 'red' }} /><span className="mid"><b className="rp-name">Drive or walk there</b><small className="rp-sub">{farLabel(metresTo(from, to), pack?.distanceUnit)}</small></span><LinkBtn kind={list.length ? 'second small' : 'small'} label={`Directions to ${to.name}`} href={mapsTo(to, fix && metresTo(fix, from) < 15_000 ? null : from)}>Directions</LinkBtn></div>
          </>
        )}
      </Screen>
      {sheet.open === 'suggest' && from && to ? <SuggestRoute from={from.name} to={to.name} pack={pack} onClose={sheet.close} /> : null}
    </>
  );
}

export function RouteScreen() {
  const id = useParams().id || ''; const { fix } = useRoad(); const navigate = useNavigate(); const sheet = useSheet<'fare'>(); const [chosen, setChosen] = useState('');
  const ask = useServer<{ route: Trip | null }>(`/routes/${encodeURIComponent(id)}`, 'plug-route-last');
  const trip = ask.data?.route || null; const pack = usePackOf(trip?.country);
  const item = useMemo(() => (trip ? { ...trip, name: `${ends(trip).from.name} – ${ends(trip).to.name}` } : null), [trip]); const saved = useSaved('route', item);
  if (!trip || !item) return <Screen name="route" title="Route" back="/go" ready={Boolean(ask.data || ask.failed)}>{ask.data ? <Say look={kindOf('taxi')} title="We couldn't find that route"><Btn icon="route" onClick={() => navigate('/go')}>Find another</Btn></Say> : ask.failed ? <Failed title={ask.status === 429 ? 'Wait a minute, then try again' : "Couldn't load this route"} again={ask.again} /> : <Waiting rows={3} tall={110} label="Loading the route" />}</Screen>;
  const first = trip.legs[0]; const two = trip.legs.length > 1; const stands = byDistance(first.stands, fix); const stand = onlyOne(stands) || stands.find((s) => s.id === chosen) || null; const line = stand ? standLine(stand) : null; const metres = stand && fix ? metresTo(fix, stand) : null; const walk = metres == null || metres <= 3000;
  return (
    <>
      <Screen name="route" title={`To ${ends(trip).to.name}`} back="/go"
        right={<><Round icon="bookmark" fill={saved.on} pressed={saved.on} label={saved.on ? 'Remove from Saved' : 'Save'} onClick={() => { void saved.flip(); }} /><Round icon="share" label="Share" onClick={() => { void shareLink(item.name, tripPath(trip)); }} /></>}
        foot={stand ? <LinkBtn icon="directions" href={`https://www.google.com/maps/dir/?api=1&destination=${stand.lat},${stand.lng}${walk ? '&travelmode=walking' : ''}`}>{walk ? 'Walk to the stand' : 'Directions to the stand'}</LinkBtn> : null}>
        <section className="rp-card rp-fareticket" aria-label="Fare" data-live-row="route" data-live-name={item.name}><span><FareLines trip={trip} pack={pack} /></span><i aria-hidden="true" /><span><TaxiTile icon={first.icon} /><strong>{two ? '2 taxis' : first.type}</strong><small>Updated {checkedOn(trip)}</small></span></section>
        <section className="rp-card" aria-label="The route"><Stops stops={stopsOf(trip, fix, pack)} /></section>
        {stands.length > 1 ? <section className="rp-card" aria-label="Which stand"><h2>{stands.length} stands have this taxi</h2><div className="rp-stack" role="radiogroup" aria-label="Which stand">{stands.map((s) => <button key={s.id} type="button" role="radio" aria-checked={stand?.id === s.id} className="rp-row rp-standpick" onClick={() => setChosen(s.id)}>{s.photo ? <img src={photoUrl(s.photo)} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <TaxiTile icon={first.icon} />}<span className="mid"><span className="rp-name">{s.name}</span>{standLine(s) ? <span className="rp-sub">{standLine(s)}</span> : null}</span>{fix ? <b className="rp-far">{farLabel(metresTo(fix, s), pack?.distanceUnit)}</b> : null}</button>)}</div></section> : null}
        {stand && (stand.photo || line) ? <section className="rp-card rp-standcard" aria-label="The stand"><h2>{stand.name}</h2>{stand.photo ? <StandPhotos stand={stand} /> : null}{line ? <p className="rp-line" style={{ paddingBottom: 0 }}><Icon name="location_on" /><span>{line}</span></p> : null}</section> : null}
        {stand ? <div style={{ position: 'relative' }}><MiniMap at={stand} type={stand.type} name={stand.name} />{metres != null ? <span className="rp-mappill">{farLabel(metres, pack?.distanceUnit)} away</span> : null}</div> : first.anywhere ? <AreaMap at={first.from} border={trip.border} name={first.from.name} /> : null}
        <div className={trip.back ? 'rp-grid2' : ''} style={{ marginTop: 12 }}>{trip.back ? <Btn kind="second" icon="swap_horiz" onClick={() => navigate(`/routes/${encodeURIComponent(trip.back!)}`, { replace: true })}>Other way</Btn> : null}<Btn kind="second wide" icon="flag" onClick={() => sheet.show('fare')}>Fare is wrong</Btn></div>
      </Screen>
      {sheet.open === 'fare' ? <FareWrong trip={trip} pack={pack} onClose={sheet.close} /> : null}
    </>
  );
}
