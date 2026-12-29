import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useOpen } from './account';
import { farLabel, howFar, howFarLabel, money, type Pack } from './country';
import { FIRST, KINDS, kindOf, lookOf, ROW, HERE_LOOK } from './kinds';
import { NearbyMap } from './map';
import { Btn, Face, Failed, Icon, Pill, Round, Say, ServiceBtn, Sheet, Tick, Tile, toast, useKeepsPlace, useSheet, Waiting } from './parts';
import { BottomBar } from './BottomBar';
import { agoLabel, filtersOn, fuelSigns, MUST, readFind, useNearby, writeFind, type Find, type Seen } from './spots';
import { centreOf, chooseCountry, locate, setDriving, setTown, stayHere, useRoad } from './store';

export const OpenChip = ({ open }: { open: { open: boolean } }) => <span className={`rp-chip ${open.open ? 'good dot' : 'bad'}`}>{open.open ? 'Open' : 'Closed'}</span>;
/** One place in a list: its picture, name, whether it's open, one useful fact and how far. */
export function SpotRow({ spot, pack, show = [], onClick }: { spot: Omit<Seen, 'metres'> & { metres: number | null }; pack: Pack | null; show?: string[]; onClick: () => void }) {
  const fuel = spot.type === 'gas_station' ? fuelSigns(spot)[0] : null;
  // Looking for a restroom and this is a gas station that has one: say so.
  const why = show.map(kindOf).find((k) => k && !k.types.includes(spot.type) && (k.has.some((h) => spot.has.includes(h)) || k.types.some((t) => spot.here?.includes(t))));
  const fact = why ? `${why.label} here` : fuel ? `${fuel.name} · ${money(fuel.price, pack, true)}` : spot.at ? `At ${spot.at.name}` : spot.open ? spot.open.more : spot.address || lookOf(spot.type).label;
  return (
    <button type="button" className="rp-row" data-live-row="place" data-live-name={spot.name} onClick={onClick}>
      <Face look={lookOf(spot.type)} logo={spot.logo} />
      <span className="mid"><span className="rp-name">{spot.name}</span><span className="rp-sub">{spot.open ? <OpenChip open={spot.open} /> : null}<span>{fact}</span></span></span>
      {spot.metres != null ? <span className="rp-far">{farLabel(spot.metres, pack?.distanceUnit)}</span> : null}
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
export const ModeSwitch = ({ onChange }: { onChange?: () => void }) => {
  const { driving } = useRoad();
  return <div className="rp-switch" role="group" aria-label="How you're travelling">{([[false, 'On foot', 'running-shoe'], [true, 'Driving', 'automobile']] as const).map(([mode, label, icon]) => <button key={label} type="button" aria-pressed={driving === mode} onClick={() => { if (mode !== driving) { setDriving(mode); onChange?.(); } }}><img src={`${import.meta.env.BASE_URL}icons/places/${icon}.svg`} alt="" />{label}</button>)}</div>;
};

export function NearbyScreen() {
  const road = useRoad(); const { driving, code, pack, town, fix, fixState, away, moved, countries, countriesFailed } = road;
  const [params, setParams] = useSearchParams(); const navigate = useNavigate(); const sheet = useSheet<'filter'>(); const open = useOpen();
  const find = useMemo(() => readFind(params), [params]); const picked = params.get('p');
  const centre = centreOf(road);
  const ask = useNearby(code, centre, find, driving, pack, 'plug-nearby-last');
  const [turn, setTurn] = useState(0); const [full, setFull] = useState(false); const [drag, setDrag] = useState<number | null>(null);
  /** The tap that ends a drag isn't a tap. */
  const dragged = useRef(false);
  const area = useRef<HTMLDivElement>(null); const from = useRef<{ y: number; h: number; moved: boolean } | null>(null);
  const keeps = useKeepsPlace(Boolean(ask.rows));
  const go = params.get('go');
  useEffect(() => { if (go) { setDriving(go === 'driving'); const next = new URLSearchParams(params); next.delete('go'); setParams(next, { replace: true }); } }, [go]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (fixState === 'idle') void locate(); }, [fixState]);
  // Location off and no country known, or the phone is somewhere that isn't live.
  const lost = (away && !town) || (!code && fixState === 'off' && (countries || countriesFailed));
  useEffect(() => { if (lost) navigate('/country', { replace: true }); }, [lost, navigate]);

  const rows = ask.rows || []; const one = picked ? rows.find((r) => r.id === picked) : null; const list = one ? [one] : rows;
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
      <header className="rp-top">
        <h1>Nearby</h1>
        {ask.saved ? <Round icon="cloud_off" label="No signal" onClick={() => toast(`No signal. Saved ${agoLabel(ask.saved!)}`)} /> : null}
        <Round icon="search" label="Search" onClick={() => navigate('/search')} />
        <Round icon="notifications" label="Alerts" onClick={() => open('/inbox', 'Sign in to get alerts', 'notifications')} />
      </header>
      <div className="rp-near-top">
        <ModeSwitch onChange={() => change({ ...find, show: [], far: 0 })} />
        <div className="rp-services" role="group" aria-label="What to look for">
          {ROW[driving ? 'drive' : 'foot'].map((id) => { const on = find.show.includes(id); return <ServiceBtn key={id} look={kindOf(id)!} on={on} onClick={() => change({ ...find, show: on ? [] : [id] })} />; })}
          <button type="button" className="rp-service" aria-label={count ? `More, ${count} on` : 'More'} onClick={() => sheet.show('filter')}><span className="rp-tile s56" style={{ background: 'var(--app-raised)', fontSize: 28 }}><Icon name="tune" /></span>More{count || (find.show.length === 1 && !ROW[driving ? 'drive' : 'foot'].includes(find.show[0])) ? <Tick /> : null}</button>
        </div>
      </div>
      <div className="rp-near" ref={area}>
        <NearbyMap spots={rows} me={fix} centre={centre} box={pack?.box || null} picked={one ? picked : null} onPick={pick} covered={full ? 0.56 : share} turn={turn} />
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
                  : list.length ? <>{list.map((s) => <SpotRow key={s.id} spot={s} pack={pack} show={find.show} onClick={() => navigate(`/places/${encodeURIComponent(s.id)}`)} />)}{one ? <div style={{ paddingTop: 12 }}><Btn kind="second wide" onClick={() => pick(null)}>Show all</Btn></div> : null}</>
                    : <Say look={find.show.length === 1 ? kindOf(find.show[0]) : { icon: 'round-pushpin', tint: 'blue' }} title={count ? 'Nothing matches' : 'Know a good one?'}>{count ? <Btn kind="second" icon="close" onClick={() => change({ show: find.show.slice(0, 1), open: false, far: 0, must: [] })}>Clear filters</Btn> : null}<Btn kind={count ? 'second' : ''} icon="add" onClick={() => navigate('/add')}>Add a place</Btn></Say>}
          </div>
        </section>
      </div>
      <BottomBar on="nearby" />
      {sheet.open === 'filter' ? <Filter find={find} onDone={(next) => { const to = writeFind(params, next).toString(); sheet.close(); window.setTimeout(() => navigate(`/nearby${to ? `?${to}` : ''}`, { replace: true }), 0); }} onClose={sheet.close} /> : null}
      {moved ? <Sheet title={`You're in ${moved.name}`} onClose={stayHere} foot={<><Btn kind="second" onClick={stayHere}>Not now</Btn><Btn onClick={() => chooseCountry(moved.code)}>Show {moved.name}</Btn></>}><Tile look={{ icon: 'globe-with-meridians', tint: 'blue' }} size="s64" /></Sheet> : null}
    </div>
  );
}

function Filter({ find, onDone, onClose }: { find: Find; onDone: (f: Find) => void; onClose: () => void }) {
  const road = useRoad(); const { driving, code, pack } = road; const [f, setF] = useState(find);
  const ask = useNearby(code, centreOf(road), f, driving, pack); const unit = pack?.distanceUnit;
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const n = ask.rows?.length;
  const first = FIRST[driving ? 'drive' : 'foot'];
  const kinds = [...KINDS].sort((a, b) => Number(!first.includes(a.id)) - Number(!first.includes(b.id)));
  return (
    <Sheet title="Filter" onClose={onClose} foot={<><button type="button" className="rp-btn second" style={{ flex: 'none' }} onClick={() => setF({ show: [], open: false, far: 0, must: [] })}>Clear</button><Btn onClick={() => onDone(f)}>{n == null ? 'Show places' : n >= 200 ? 'Show 200+ places' : `Show ${n} ${n === 1 ? 'place' : 'places'}`}</Btn></>}>
      <div style={{ display: 'flex', alignItems: 'center' }}><h3 style={{ flex: 1, margin: 0 }}>Open now</h3><button type="button" role="switch" aria-checked={f.open} aria-label="Open now" className="rp-toggle" onClick={() => setF({ ...f, open: !f.open })}><span /></button></div>
      <h3 style={{ marginTop: 8 }}>How far</h3>
      <div className="rp-pills" role="group" aria-label="How far">{howFar(driving, unit).map((m) => <Pill key={m} on={f.far === m} onClick={() => setF({ ...f, far: m })}>{howFarLabel(m, unit)}</Pill>)}</div>
      <h3>What are you looking for?</h3>
      <div className="rp-grid4">{kinds.map((k) => <ServiceBtn key={k.id} look={k} on={f.show.includes(k.id)} onClick={() => setF({ ...f, show: flip(f.show, k.id) })} />)}</div>
      <h3>It must have</h3>
      <div className="rp-pills" role="group" aria-label="It must have">{MUST.map((id) => <Pill key={id} on={f.must.includes(id)} look={HERE_LOOK[id]} onClick={() => setF({ ...f, must: flip(f.must, id) })}>{HERE_LOOK[id].label}</Pill>)}</div>
    </Sheet>
  );
}
