import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { lookOf, type Look, KINDS, kindOf } from './kinds';
import { useOpen } from './account';
import { BottomBar, type Tab } from './BottomBar';
import { useHasCar } from './car';
import { metresTo, openLine } from './country';
import { SpotRow } from './Nearby';
import { TownRow, useSettled } from './Opening';
import { Btn, Failed, Icon, Say, Screen, SearchField, ServiceBtn, Tile, Waiting } from './parts';
import { useSavedPlaces } from './saved';
import { useServer, type Spot } from './spots';
import { centreOf, setTown, useRoad, type Town } from './store';
import type { ReactNode } from 'react';

/** Pages that are a tab of their own. */
const TabPage = ({ tab, name, title, right, children }: { tab: Tab; name: string; title: string; right?: ReactNode; children: ReactNode }) => (
  <div className="rp-screen" data-plug-screen={name} data-filled="1"><header className="rp-top"><h1>{title}</h1>{right}</header><main className="rp-body">{children}</main><BottomBar on={tab} /></div>
);

/** Towns, places and parts from one box. */
export function SearchScreen() {
  const [params, setParams] = useSearchParams(); const navigate = useNavigate(); const road = useRoad(); const { code, pack, fix } = road; const at = centreOf(road);
  const text = params.get('q') || ''; const q = useSettled(text); const enough = q.length >= 2;
  const ask = useServer<{ towns: Town[]; places: Spot[] }>(code && enough ? `/search?country=${code}&q=${encodeURIComponent(q)}${at ? `&lat=${at.lat.toFixed(2)}&lng=${at.lng.toFixed(2)}` : ''}` : null);
  const typing = text.trim() !== q; const low = q.toLowerCase();
  const kinds = enough ? KINDS.filter((k) => `${k.label} ${k.words || ''}`.toLowerCase().split(' ').some((w) => w.startsWith(low)) || k.label.toLowerCase() === low).slice(0, 4) : [];
  const show = (id: string) => navigate(`/nearby?show=${id}`);
  const { towns = [], places = [] } = ask.data || {};
  return (
    <Screen name="search" back="/nearby" top={<SearchField label="Search" value={text} onChange={(v) => setParams(v ? { q: v } : {}, { replace: true })} />} ready={Boolean(!enough || ask.data || ask.failed)}>
      {!text.trim() ? <div className="rp-grid4">{KINDS.map((k) => <ServiceBtn key={k.id} look={k} on={false} onClick={() => show(k.id)} />)}</div> : (
        <>
          {kinds.length ? <><h2 className="rp-group">Near you</h2><div className="rp-card rp-list" style={{ padding: '4px 16px' }}>{kinds.map((k) => <button key={k.id} type="button" className="rp-row" onClick={() => show(k.id)}><Tile look={k} /><span className="mid"><span className="rp-name">{k.label}</span></span><Icon name="chevron_right" /></button>)}</div></> : null}
          {ask.failed ? <Failed title={ask.status === 429 ? 'Wait a minute, then try again' : "Couldn't search"} again={ask.again} /> : !ask.data && enough ? <Waiting rows={3} label="Searching" /> : null}
          {towns.length ? <><h2 className="rp-group">Towns</h2><div className="rp-card rp-list" style={{ padding: '4px 16px' }}>{towns.map((t) => <TownRow key={t.id} town={t} q={q} onClick={() => { setTown(t); navigate('/nearby'); }} />)}</div></> : null}
          {places.length ? <><h2 className="rp-group">Places</h2><div className="rp-card rp-list" style={{ padding: '4px 16px' }}>{places.map((s) => <SpotRow key={s.id} spot={{ ...s, metres: fix ? metresTo(fix, s) : null, open: openLine(s.hours, pack?.timeZone) }} pack={pack} onClick={() => navigate(`/places/${encodeURIComponent(s.id)}`)} />)}</div></> : null}
          {ask.data && !typing && !towns.length && !places.length && !kinds.length ? <Say icon="search" title="Nothing found"><Btn kind="second" icon="add" onClick={() => navigate('/add')}>Add a place</Btn></Say> : null}
          {enough ? <><h2 className="rp-group">Parts</h2><div className="rp-card" style={{ padding: '4px 16px' }}><button type="button" className="rp-row" onClick={() => navigate(`/parts/find?q=${encodeURIComponent(q)}`)}><Tile look={kindOf('parts')!} /><span className="mid"><span className="rp-name">Search parts for “{q}”</span></span><Icon name="chevron_right" /></button></div></> : null}
        </>
      )}
    </Screen>
  );
}

const Row = ({ look, icon, label, sub, onClick }: { look?: Pick<Look, 'icon' | 'tint'>; icon?: string; label: string; sub?: string; onClick: () => void }) => <button type="button" className="rp-row" onClick={onClick}>{look ? <Tile look={look} /> : <span className="rp-tile" style={{ background: 'var(--app-raised)', fontSize: 24 }}><Icon name={icon!} /></span>}<span className="mid"><span className="rp-name">{label}</span>{sub ? <span className="rp-sub">{sub}</span> : null}</span><Icon name="chevron_right" /></button>;
const list = { padding: '4px 16px' };

export function MeScreen() {
  const auth = useAuth(); const navigate = useNavigate(); const open = useOpen(); const { pack } = useRoad(); const car = useHasCar(); const inside = auth.signedIn || auth.cutOff;
  return (
    <TabPage tab="me" name="me" title="Me">
      {inside ? <div className="rp-card" style={{ display: 'flex', gap: 14, alignItems: 'center' }}><span className="rp-tile s56" style={{ background: 'var(--blue)', color: 'var(--app-primary)', font: '700 24px/1 var(--app-font-heading)' }}>{(auth.displayName || auth.session?.user?.email || 'R')[0].toUpperCase()}</span><span style={{ minWidth: 0 }}><h2 style={{ margin: 0, overflowWrap: 'anywhere' }}>{auth.displayName || 'My account'}</h2><p className="rp-sub" style={{ overflowWrap: 'anywhere' }}>{auth.session?.user?.email}</p></span></div>
        : <Btn kind="wide" icon="login" onClick={() => navigate('/signin')}>Sign in</Btn>}
      <div className="rp-card rp-list" style={{ ...list, marginTop: 12 }}>
        <Row icon="bookmark" label="Saved" onClick={() => navigate('/saved')} />
        <Row look={{ icon: 'automobile', tint: 'blue' }} label={car ? 'My vehicle' : 'Add a vehicle'} onClick={() => open(car ? '/garage' : '/garage/add', 'Sign in to add your vehicle', 'directions_car')} />
        <Row look={kindOf('parts')} label="Find a part" onClick={() => navigate('/parts/find')} />
        <Row icon="add_location_alt" label="My places" onClick={() => open('/contributions', 'Sign in to see your places', 'location_on')} />
        <Row icon="notifications" label="Alerts" onClick={() => open('/inbox', 'Sign in to get alerts', 'notifications')} />
      </div>
      <div className="rp-card rp-list" style={list}>
        <Row look={{ icon: 'globe-with-meridians', tint: 'blue' }} label="Country" sub={pack?.name} onClick={() => navigate('/country?change=1')} />
        <Row icon="settings" label="Settings" onClick={() => navigate('/settings')} />
        <Row icon="lock" label="Privacy and data" onClick={() => open('/account/privacy', 'Sign in to see your data', 'lock')} />
        <Row icon="support" label="Support" onClick={() => navigate('/help')} />
      </div>
      {inside ? <div style={{ marginTop: 12 }}><Btn kind="second wide" icon="logout" onClick={() => { void auth.signOut(); }}>Sign out</Btn></div> : null}
    </TabPage>
  );
}

export function SavedScreen() {
  const auth = useAuth(); const navigate = useNavigate(); const road = useRoad(); const { fix, pack } = road; const saved = useSavedPlaces(); const open = useOpen();
  const out = auth.ready && !auth.signedIn && !auth.cutOff;
  return (
    <Screen name="saved" title="Saved" back="/me" ready={Boolean(out || saved.rows || saved.failed)}>
      {out ? <Say icon="bookmark" title="Sign in to keep places here"><Btn onClick={() => open('/saved', 'Sign in to see what you saved', 'bookmark')}>Sign in</Btn></Say>
        : saved.rows ? (saved.rows.length ? <div className="rp-card rp-list" style={list}>{saved.rows.map((s) => <SpotRow key={s.id} spot={{ ...s, metres: fix ? metresTo(fix, s) : null, open: openLine(s.hours, pack?.timeZone) }} pack={pack} onClick={() => navigate(`/places/${encodeURIComponent(s.id)}`)} />)}</div> : <Say icon="bookmark" title="Nothing saved yet"><Btn kind="second" icon="location_on" onClick={() => navigate('/nearby')}>See what's near</Btn></Say>)
          : saved.failed || auth.cutOff ? <Failed title="Couldn't load what you saved" again={saved.again} /> : <Waiting label="Loading what you saved" />}
    </Screen>
  );
}

/** Go is the next thing being built. Until then this page says so, and still helps. */
export function GoScreen() {
  const navigate = useNavigate();
  return <TabPage tab="go" name="go" title="Go"><Say look={kindOf('taxi')} title="Routes and fares are coming"><Btn icon="location_on" onClick={() => navigate('/nearby?show=taxi&go=foot')}>Find a taxi stand</Btn></Say></TabPage>;
}
export function HelpScreen() {
  const navigate = useNavigate();
  const signs: [string, Pick<Look, 'icon' | 'tint'>, string][] = [['Hospital', kindOf('hospital')!, 'hospital&go=foot'], ['Police', kindOf('police')!, 'police&go=foot'], ['Pharmacy', kindOf('pharmacy')!, 'pharmacy&go=foot'], ['Mechanic', kindOf('mechanic')!, 'mechanic&go=driving'], ['Fuel', kindOf('fuel')!, 'fuel&go=driving'], ['Air', lookOf('tyre_shop'), 'air&go=driving']];
  return <TabPage tab="help" name="help" title="Help"><h2 className="rp-group">What do you need?</h2><div className="rp-grid2">{signs.map(([label, look, show]) => <button key={label} type="button" className="rp-pick" style={{ minHeight: 132 }} onClick={() => navigate(`/nearby?show=${show}`)}><Tile look={look} size="s64" />{label}</button>)}</div></TabPage>;
}
export function PausedScreen() {
  const navigate = useNavigate();
  return <Screen name="paused" title="Paused for now" back="/me"><Say icon="hourglass_top" title="This part will be back"><Btn kind="second" onClick={() => navigate('/me')}>Go to Me</Btn></Say></Screen>;
}
