import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { KINDS, onMap, TYPE_LOOK } from './kinds';
import { plugSend } from '../api';
import { errText, useMechanics, useOpen } from './account';
import { metresTo, openLine } from './country';
import { NoPoint, SpotRow } from './Nearby';
import { TownRow, useSettled } from './Opening';
import { Btn, Failed, Icon, Pill, Round, Say, Screen, SearchField, ServiceBtn, Tile, toast, Waiting } from './parts';
import { BusRow, busName } from './buses';
import { useSavedThings, without, type SavedKind } from './saved';
import { useServer, type Spot } from './spots';
import { centreOf, locate, useRoad, type Town } from './store';
import { ends, TripRow, type Trip } from './trips';
import { useEffect, useState, type ReactNode } from 'react';

/** Towns, taxis, places and parts from one box. */
export function SearchScreen() {
  const mechanics = useMechanics();
  const [params, setParams] = useSearchParams(); const navigate = useNavigate(); const road = useRoad(); const { code, pack, fix, fixState } = road; const at = centreOf(road);
  // Places are only found near them, so it needs to know where that is.
  useEffect(() => { if (fixState === 'idle') void locate(); }, [fixState]);
  const text = params.get('q') || ''; const q = useSettled(text); const enough = q.length >= 2;
  const ask = useServer<{ towns: Town[]; places: Spot[]; taxis?: Trip[] }>(code && enough ? `/search?country=${code}&q=${encodeURIComponent(q)}${at ? `&lat=${at.lat.toFixed(2)}&lng=${at.lng.toFixed(2)}` : ''}` : null);
  const typing = text.trim() !== q; const low = q.toLowerCase();
  const kinds = enough ? KINDS.filter((k) => k.id !== 'parts').filter((k) => `${k.label} ${k.words || ''}`.toLowerCase().split(' ').some((w) => w.startsWith(low)) || k.label.toLowerCase() === low).slice(0, 4) : [];
  const show = (id: string) => navigate(id === 'mechanic' ? mechanics.at() : `/nearby?show=${id}`);
  const { towns = [], places = [], taxis = [] } = ask.data || {};
  return (
    <Screen name="search" back="/home" top={<SearchField label="Search" value={text} onChange={(v) => setParams(v ? { q: v } : {}, { replace: true })} />} ready={Boolean(!enough || ask.data || ask.failed)}>
      {!text.trim() ? <div className="rp-grid4">{onMap().map((k) => <ServiceBtn key={k.id} look={k} on={false} onClick={() => show(k.id)} />)}</div> : (
        <>
          {kinds.length ? <><h2 className="rp-group">Near you</h2><div className="rp-card rp-list" style={{ padding: '4px 16px' }}>{kinds.map((k) => <button key={k.id} type="button" className="rp-row" onClick={() => show(k.id)}><Tile look={k} /><span className="mid"><span className="rp-name">{k.label}</span></span><Icon name="chevron_right" /></button>)}</div></> : null}
          {ask.failed ? <Failed title={ask.status === 429 ? 'Wait a minute, then try again' : "Couldn't search"} again={ask.again} /> : !ask.data && enough ? <Waiting rows={3} label="Searching" /> : null}
          {towns.length ? <><h2 className="rp-group">Towns</h2><div className="rp-card rp-list" style={{ padding: '4px 16px' }}>{towns.map((t) => <TownRow key={t.id} town={t} q={q} onClick={() => navigate(`/go/find?for=from&to=${encodeURIComponent(t.id)}`)} />)}</div></> : null}
          {taxis.length ? <><h2 className="rp-group">Taxis</h2><div className="rp-card rp-list" style={{ padding: '4px 16px' }}>{taxis.map((t) => <TripRow key={t.id} trip={t} pack={pack} />)}</div></> : null}
          {places.length ? <><h2 className="rp-group">Places</h2><div className="rp-card rp-list" style={{ padding: '4px 16px' }}>{places.map((s) => <SpotRow key={s.id} spot={{ ...s, metres: fix ? metresTo(fix, s) : null, open: openLine(s.hours, pack?.timeZone) }} pack={pack} onClick={() => navigate(`/places/${encodeURIComponent(s.id)}`)} />)}</div></> : null}
          {ask.data && !typing && !towns.length && !places.length && !taxis.length && !kinds.length ? !at ? <NoPoint /> : <Say icon="search" title="Nothing found near you"><Btn kind="second" icon="add" onClick={() => navigate('/add')}>Add a place</Btn></Say> : null}
          {enough ? <><h2 className="rp-group">Parts</h2><div className="rp-card" style={{ padding: '4px 16px' }}><button type="button" className="rp-row" onClick={() => navigate(`/parts?q=${encodeURIComponent(q)}`)}><Tile look={TYPE_LOOK.parts_store} /><span className="mid"><span className="rp-name">Search your car's parts for “{q}”</span></span><Icon name="chevron_right" /></button></div></> : null}
        </>
      )}
    </Screen>
  );
}

const list = { padding: '4px 16px' };

/** Each one with its own bookmark, to take it off the list. */
const Kept = ({ name, onDrop, children }: { name: string; onDrop: () => void; children: ReactNode }) => <div className="rp-helprow" style={{ padding: 0 }}>{children}<Round icon="bookmark" fill label={`Remove ${name} from Saved`} onClick={onDrop} /></div>;
export function SavedScreen() {
  const auth = useAuth(); const navigate = useNavigate(); const road = useRoad(); const { fix, pack } = road; const saved = useSavedThings(); const open = useOpen(); const [only, setOnly] = useState<'all' | 'places' | 'routes'>('all');
  const out = auth.ready && !auth.signedIn && !auth.cutOff; const trips = (saved.kept?.routes.length || 0) + (saved.kept?.buses.length || 0);
  const drop = async (kind: SavedKind, id: string) => {
    try { await plugSend(`/saved/${kind}/${encodeURIComponent(id)}`, 'DELETE'); saved.setKept((k) => (k ? without(k, kind, id) : k)); toast('Removed from Saved'); } catch (err) { toast(errText(err)); }
  };
  return (
    <Screen name="saved" title="Saved" back="/me" ready={Boolean(out || saved.kept || saved.failed)}>
      {out ? <Say icon="bookmark" title="Sign in to keep things here"><Btn onClick={() => open('/saved', 'Sign in to see what you saved', 'bookmark')}>Sign in</Btn></Say>
        : saved.kept ? (saved.kept.places.length + trips ? <>
          {saved.kept.places.length && trips ? <div className="rp-pills" role="group" aria-label="Show" style={{ marginBottom: 12 }}>{([['all', 'All'], ['places', 'Places'], ['routes', 'Routes']] as const).map(([id, label]) => <Pill key={id} on={only === id} onClick={() => setOnly(id)}>{label}</Pill>)}</div> : null}
          <div className="rp-card rp-list" style={list}>
            {only === 'places' ? null : saved.kept.routes.map((t) => <Kept key={t.id} name={`${ends(t).from.name} – ${ends(t).to.name}`} onDrop={() => { void drop('route', t.id); }}><TripRow trip={t} pack={pack} /></Kept>)}
            {only === 'places' ? null : saved.kept.buses.map((b) => <Kept key={b.id} name={busName(b)} onDrop={() => { void drop('bus', b.id); }}><BusRow bus={b} pack={pack} /></Kept>)}
            {only === 'routes' ? null : saved.kept.places.map((s) => <Kept key={s.id} name={s.name} onDrop={() => { void drop('place', s.id); }}><SpotRow spot={{ ...s, metres: fix ? metresTo(fix, s) : null, open: openLine(s.hours, pack?.timeZone) }} pack={pack} onClick={() => navigate(`/places/${encodeURIComponent(s.id)}`)} /></Kept>)}
          </div></> : <Say icon="bookmark" title="Nothing saved yet"><Btn kind="second" icon="location_on" onClick={() => navigate('/nearby')}>See what's near</Btn></Say>)
          : saved.failed || auth.cutOff ? <Failed title="Couldn't load what you saved" again={saved.again} /> : <Waiting label="Loading what you saved" />}
    </Screen>
  );
}

export function PausedScreen() {
  const navigate = useNavigate();
  return <Screen name="paused" title="Paused for now" back="/me"><Say icon="hourglass_top" title="This part will be back"><Btn kind="second" onClick={() => navigate('/me')}>Go to Me</Btn></Say></Screen>;
}
