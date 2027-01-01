import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { pumpFor } from './carBook';
import { farLabel, fuelFar, howFar, howFarLabel, money, type Pack } from './country';
import { buttonOf, FIND_PART, useParts } from './homeStore';
import { KINDS, kindOf, lookOf, HERE_LOOK } from './kinds';
import { NearbyMap } from './map';
import { Btn, Face, Failed, Icon, Pill, Round, Say, ServiceBtn, Sheet, Tick, Tile, toast, useBack, useKeepsPlace, useSheet, Waiting } from './parts';
import { BottomBar } from './BottomBar';
import { agoLabel, filtersOn, fuelReach, fuelSigns, MUST, oldLabel, onlyFuel, readFind, rowSigns, showing, useNearby, writeFind, type Find, type Seen } from './spots';
import { centreOf, chooseCountry, followPhone, locate, setTown, stayHere, useRoad } from './store';
import { useVehicle } from './Vehicle';

export const OpenChip = ({ open }: { open: { open: boolean } }) => <span className={`rp-chip ${open.open ? 'good dot' : 'bad'}`}>{open.open ? 'Open' : 'Closed'}</span>;
/** What each fuel costs there. Theirs stands out; one over a week old is faded, with its age. */
function Prices({ signs, pack, mine }: { signs: ReturnType<typeof rowSigns>; pack: Pack | null; mine: string | null }) {
  return <span className="rp-prices">{signs.map((f) => <span key={f.grade} data-live-row="price" className={`rp-fuelprice g${f.name} ${f.old ? 'old' : ''} ${f.grade === mine ? 'mine' : ''}`}><b>{f.name}</b><span>{money(f.price, pack, true)}</span>{f.old && f.days != null ? <small>{oldLabel(f.days)}</small> : null}</span>)}</span>;
}
/** One place in a list: its picture, name, whether it's open, one useful fact and how far. */
export function SpotRow({ spot, pack, show = [], mine = null, onClick }: { spot: Omit<Seen, 'metres'> & { metres: number | null }; pack: Pack | null; show?: string[]; /** The fuel their car takes. */ mine?: string | null; onClick: () => void }) {
  const signs = spot.type === 'gas_station' ? rowSigns(spot, mine) : [];
  // Looking for a restroom and this is a gas station that has one: say so.
  const why = show.map(kindOf).find((k) => k && !k.types.includes(spot.type) && (k.has.some((h) => spot.has.includes(h)) || k.types.some((t) => spot.here?.includes(t))));
  const fact = why ? `${why.label} here` : signs.length ? spot.open?.more : spot.at ? `At ${spot.at.name}` : spot.open ? spot.open.more : spot.address || lookOf(spot.type).label;
  return (
    <button type="button" className="rp-row" data-live-row="place" data-live-name={spot.name} onClick={onClick}>
      <Face look={lookOf(spot.type)} logo={spot.logo} />
      <span className="mid"><span className="rp-namefar"><span className="rp-name">{spot.name}</span>{signs.length && spot.metres != null ? <span className="rp-far">{farLabel(spot.metres, pack?.distanceUnit)}</span> : null}</span>{spot.open || fact ? <span className="rp-sub">{spot.open ? <OpenChip open={spot.open} /> : null}{fact ? <span>{fact}</span> : null}</span> : null}{signs.length ? <Prices signs={signs} pack={pack} mine={mine} /> : null}</span>
      {spot.metres != null && !signs.length ? <span className="rp-far">{farLabel(spot.metres, pack?.distanceUnit)}</span> : null}
    </button>
  );
}

export function NoLocation({ noTown }: { noTown?: boolean }) {
  const navigate = useNavigate(); const { fixState } = useRoad();
  return <Say look={{ icon: 'round-pushpin', tint: 'blue' }} title="Where are you?"><Btn icon="my_location" busy={fixState === 'asking'} onClick={() => { void locate().then((ok) => { if (!ok) toast("Location is off. Turn it on in your phone's settings"); }); }}>Use my location</Btn>{noTown ? null : <Btn kind="second" onClick={() => navigate('/town')}>Choose a town</Btn>}</Say>;
}

/** No point to look from yet: location is off, the phone is in another country, or it's still finding out. */
export function NoPoint() {
  const navigate = useNavigate(); const { fix, fixState, pack } = useRoad();
  if (fixState === 'off') return <NoLocation />;
  return fix && pack ? <Say look={{ icon: 'cityscape', tint: 'blue' }} title={`Where in ${pack.name}?`}><Btn onClick={() => navigate('/town')}>Choose a town</Btn></Say> : <Waiting label="Finding where you are" />;
}

export function NearbyScreen() {
  const road = useRoad(); const { code, pack, town, fix, fixState, away, moved, countries, countriesFailed } = road;
  const [params, setParams] = useSearchParams(); const navigate = useNavigate(); const sheet = useSheet<'filter'>(); const back = useBack(); const buttons = useParts().ids.filter((id) => id !== FIND_PART);
  const find = useMemo(() => readFind(params), [params]); const picked = params.get('p');
  const centre = centreOf(road);
  const ask = useNearby(code, centre, find, pack, 'plug-nearby-last');
  const [turn, setTurn] = useState(0); const [full, setFull] = useState(false); const [drag, setDrag] = useState<number | null>(null);
  /** The tap that ends a drag isn't a tap. */
  const dragged = useRef(false);
  const area = useRef<HTMLDivElement>(null); const from = useRef<{ y: number; h: number; moved: boolean } | null>(null);
  const keeps = useKeepsPlace(Boolean(ask.rows));
  useEffect(() => { if (fixState === 'idle') void locate(); }, [fixState]);
  // The dot, the distances and the nearest stations keep up while they drive. Only on this page, and only while it's on screen.
  const follow = fixState === 'on' && !town;
  useEffect(() => (follow ? followPhone() : undefined), [follow]);
  const car = useVehicle().data?.vehicle, grade = pumpFor(car);
  // Location off and no country known, or the phone is somewhere that isn't live.
  const lost = (away && !town) || (!code && fixState === 'off' && (countries || countriesFailed));
  useEffect(() => { if (lost) navigate('/country', { replace: true, state: { to: `/nearby${String(params) ? `?${params}` : ''}` } }); }, [lost, navigate]); // eslint-disable-line react-hooks/exhaustive-deps -- params are read once, at the moment the country is lost

  const rows = ask.rows || []; const one = picked ? rows.find((r) => r.id === picked) : null; const list = one ? [one] : rows;
  const pins = useMemo(() => (ask.rows || []).map(({ id, lat, lng, name, type, ...s }) => { const f = grade && type === 'gas_station' ? fuelSigns(s).find((x) => x.grade === grade) : null; return { id, lat, lng, name, type, logo: s.logo, price: f?.price ?? null, label: f ? money(f.price, pack, true) : '', old: Boolean(f?.old) }; }), [ask.rows, grade, pack]);
  const reach = fuelReach(find, pack?.distanceUnit), alone = onlyFuel(find) && !one && rows.length === 1 && rows[0].metres > reach;
  const change = (next: Find) => setParams(writeFind(params, next), { replace: true });
  const pick = (id: string | null) => { if (id === picked) return; const next = new URLSearchParams(params); if (id) next.set('p', id); else next.delete('p'); setParams(next, { replace: true }); if (id) setFull(false); };
  const share = full ? 1 : one ? 0.36 : 0.56; const height = drag ?? undefined;
  const grip = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => { dragged.current = false; e.currentTarget.setPointerCapture(e.pointerId); from.current = { y: e.clientY, h: (area.current?.clientHeight || 0) * share, moved: false }; },
    onPointerMove: (e: React.PointerEvent) => { const s = from.current; if (!s) return; if (Math.abs(e.clientY - s.y) > 6) s.moved = true; if (s.moved) setDrag(Math.max(120, Math.min(area.current?.clientHeight || 0, s.h + s.y - e.clientY))); },
    onPointerUp: (e: React.PointerEvent) => { const s = from.current; from.current = null; setDrag(null); if (s?.moved) { dragged.current = true; setFull(e.clientY < s.y); } },
    onPointerCancel: () => { from.current = null; setDrag(null); },
    onClick: () => setFull((was) => !was),
  };
  const count = filtersOn(find) + (find.show.length > 1 ? 1 : 0);
  return (
    <div className="rp-screen" data-plug-screen="nearby" data-filled={ask.rows || ask.failed ? '1' : undefined}>
      <header className="rp-top back">
        <Round icon="arrow_back" label="Go back" onClick={back} />
        <h1>Nearby</h1>
        {ask.saved ? <Round icon="cloud_off" label="No signal" onClick={() => toast(`No signal. Saved ${agoLabel(ask.saved!)}`)} /> : null}
        <Round icon="search" label="Search" onClick={() => navigate('/search')} />
      </header>
      <div className="rp-near-top">
        <div className="rp-services" role="group" aria-label="What to look for">
          {buttons.length ? <div className={`own ${buttons.length > 4 ? 'many' : ''}`} style={{ flexGrow: Math.min(buttons.length, 4) }}>{buttons.map((id) => { const on = find.show.includes(id); return <ServiceBtn key={id} look={buttonOf(id)!} on={on} onClick={() => change(showing(find, on ? [] : [id]))} />; })}</div> : null}
          <button type="button" className="rp-service" aria-label={count ? `More, ${count} on` : 'More'} onClick={() => sheet.show('filter')}><span className="rp-tile s56" style={{ background: 'var(--app-raised)', fontSize: 28 }}><Icon name="tune" /></span>More{count || (find.show.length === 1 && !buttons.includes(find.show[0])) ? <Tick /> : null}</button>
        </div>
      </div>
      <div className="rp-near" ref={area}>
        <NearbyMap spots={pins} ready={Boolean(ask.rows)} asked={`${code}:${town?.id || ''}:${JSON.stringify(find)}`} sign={(n) => money(n, pack, true)} me={fix} centre={centre} box={pack?.box || null} picked={one ? picked : null} onPick={pick} covered={full ? 0.56 : share} turn={turn} />
        {full && drag == null ? null : (
          <div className="rp-over" style={{ bottom: height != null ? height + 12 : `calc(${share * 100}% + 12px)` }}>
            <Round icon="my_location" label="My location" kind="float" onClick={() => { setTown(null); void locate().then((ok) => { if (ok) setTurn((n) => n + 1); else toast("Location is off. Turn it on in your phone's settings"); }); }} />
            <Round icon="add" label="Add a place" kind="main" onClick={() => navigate('/add')} />
          </div>
        )}
        <section aria-label="Places near you" className={`rp-panel ${drag != null ? 'drag' : ''}`} style={{ height: height ?? `${share * 100}%`, borderRadius: full && drag == null ? 0 : undefined }}>
          <button type="button" className="rp-grip" aria-label={full ? 'Show the map' : 'Show the full list'} aria-expanded={full} onPointerDown={grip.onPointerDown} onPointerMove={grip.onPointerMove} onPointerUp={grip.onPointerUp} onPointerCancel={grip.onPointerCancel} onClick={(e) => { if (e.detail === 0 || !dragged.current) grip.onClick(); }}><span className="rp-grab" /></button>
          <div className="rp-list" ref={keeps.ref} onScroll={keeps.onScroll}>
            {town && !one ? <div className="rp-line" style={{ alignItems: 'center', padding: '4px 0', borderTop: 0 }}><Tile look={{ icon: 'cityscape', tint: 'blue' }} size="s28" /><b style={{ flex: 1 }}>{town.name}</b><button type="button" className="rp-btn second small" onClick={() => navigate('/town')}>Change</button></div> : null}
            {!centre ? <NoPoint />
              : ask.failed ? <Failed title="Couldn't load places" again={ask.again} />
                : !ask.rows ? <Waiting label="Loading places" />
                  : list.length ? <>{alone ? <p className="rp-group">None within {howFarLabel(reach, pack?.distanceUnit)}. The nearest:</p> : null}{list.map((s) => <SpotRow key={s.id} spot={s} pack={pack} show={find.show} mine={grade} onClick={() => navigate(`/places/${encodeURIComponent(s.id)}`)} />)}{one ? <div style={{ paddingTop: 12 }}><Btn kind="second wide" onClick={() => pick(null)}>Show all</Btn></div> : null}</>
                    : <Say look={find.show.length === 1 ? kindOf(find.show[0]) : { icon: 'round-pushpin', tint: 'blue' }} title={count ? 'Nothing matches' : 'Know a good one?'}>{count ? <Btn kind="second" icon="close" onClick={() => change({ show: find.show.slice(0, 1), open: false, far: 0, must: [] })}>Clear filters</Btn> : null}<Btn kind={count ? 'second' : ''} icon="add" onClick={() => navigate('/add')}>Add a place</Btn></Say>}
          </div>
        </section>
      </div>
      <BottomBar on="home" />
      {sheet.open === 'filter' ? <Filter find={find} onDone={(next) => { const to = writeFind(params, next).toString(); sheet.close(); window.setTimeout(() => navigate(`/nearby${to ? `?${to}` : ''}`, { replace: true }), 0); }} onClose={sheet.close} /> : null}
      {moved ? <Sheet title={`You're in ${moved.name}`} onClose={stayHere} foot={<><Btn kind="second" onClick={stayHere}>Not now</Btn><Btn onClick={() => chooseCountry(moved.code)}>Show {moved.name}</Btn></>}><Tile look={{ icon: 'globe-with-meridians', tint: 'blue' }} size="s64" /></Sheet> : null}
    </div>
  );
}

function Filter({ find, onDone, onClose }: { find: Find; onDone: (f: Find) => void; onClose: () => void }) {
  const road = useRoad(); const { code, pack } = road; const [f, setF] = useState(find); const first = useParts().ids;
  const ask = useNearby(code, centreOf(road), f, pack); const unit = pack?.distanceUnit;
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const n = ask.rows?.length;
  const kinds = [...KINDS].sort((a, b) => Number(!first.includes(a.id)) - Number(!first.includes(b.id)));
  return (
    <Sheet title="Filter" onClose={onClose} foot={<><button type="button" className="rp-btn second" style={{ flex: 'none' }} onClick={() => setF({ show: [], open: false, far: 0, must: [] })}>Clear</button><Btn onClick={() => onDone(f)}>{n == null ? 'Show places' : n >= 200 ? 'Show 200+ places' : `Show ${n} ${n === 1 ? 'place' : 'places'}`}</Btn></>}>
      <div style={{ display: 'flex', alignItems: 'center' }}><h3 style={{ flex: 1, margin: 0 }}>Open now</h3><button type="button" role="switch" aria-checked={f.open} aria-label="Open now" className="rp-toggle" onClick={() => setF({ ...f, open: !f.open })}><span /></button></div>
      <h3 style={{ marginTop: 8 }}>How far</h3>
      <div className="rp-pills" role="group" aria-label="How far">{onlyFuel(f) ? fuelFar(unit).map((m, i) => <Pill key={m} on={fuelReach(f, unit) === m} onClick={() => setF({ ...f, far: i === 1 ? 0 : m })}>{howFarLabel(m, unit)}</Pill>) : howFar(unit).map((m) => <Pill key={m} on={f.far === m} onClick={() => setF({ ...f, far: m })}>{howFarLabel(m, unit)}</Pill>)}</div>
      <h3>What are you looking for?</h3>
      <div className="rp-grid4">{kinds.map((k) => <ServiceBtn key={k.id} look={k} on={f.show.includes(k.id)} onClick={() => setF(showing(f, flip(f.show, k.id)))} />)}</div>
      <h3>It must have</h3>
      <div className="rp-pills" role="group" aria-label="It must have">{MUST.map((id) => <Pill key={id} on={f.must.includes(id)} look={HERE_LOOK[id]} onClick={() => setF({ ...f, must: flip(f.must, id) })}>{HERE_LOOK[id].label}</Pill>)}</div>
    </Sheet>
  );
}
