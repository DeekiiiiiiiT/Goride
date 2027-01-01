import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { ROAM_LEGAL } from '@roam/business-config/legalUrls.ts';
import { useAuth } from '../auth';
import { plugSend } from '../api';
import { OPEN_DELETE_ACCOUNT_EVENT } from '../PlugDeleteAccount';
import { clearAlerts } from '../phoneAlerts';
import { errText, useOpen } from './account';
import { TabPage } from './BottomBar';
import { useHasCar } from './car';
import { kindOf, lookOf, TYPE_LOOK, type Look } from './kinds';
import { changed, useMine } from './mine';
import { PhoneAlerts } from './PhoneAlerts';
import { Btn, Failed, Field, Icon, LinkBtn, Pill, Round, Say, Screen, Sheet, Tick, Tile, toast, useSheet, Waiting } from './parts';
import { choose, useChosen, type Maps, type Theme } from './settings';
import { shareFile } from './share';
import { useRoad } from './store';
import { MAP_LICENCE } from '@roam/street-map';
import { plainMoney, whatsappLink } from './country';

type Pic = Pick<Look, 'icon' | 'tint'>;
const pic = (icon: string, tint: Pic['tint']): Pic => ({ icon, tint });
const list = { padding: '4px 16px' };
export const dayMonth = (iso: string, year = false) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
export const Row = ({ look, label, sub, onClick }: { look: Pic; label: string; sub?: string; onClick: () => void }) => <button type="button" className="rp-row" onClick={onClick}><Tile look={look} /><span className="mid"><span className="rp-name">{label}</span>{sub ? <span className="rp-sub">{sub}</span> : null}</span><Icon name="chevron_right" /></button>;

type Summary = { unread: number; saved: number; reports: number };
/** The bell, with how many alerts are new. */
export function Bell() {
  const navigate = useNavigate(); const { signedIn, cutOff } = useAuth(); const { data } = useMine<Summary>('/me/summary', 'summary'); const n = data?.unread || 0;
  return signedIn || cutOff ? <span className="rp-bell"><Round icon="notifications" kind="soft" label={n ? `Alerts, ${n} new` : 'Alerts'} onClick={() => navigate('/me/alerts')} />{n ? <b aria-hidden="true">{n > 99 ? '99+' : n}</b> : null}</span> : null;
}

export function MeScreen() {
  const auth = useAuth(); const navigate = useNavigate(); const open = useOpen(); const { pack } = useRoad(); const car = useHasCar(); const sheet = useSheet<'name' | 'map'>(); const inside = auth.signedIn || auth.cutOff;
  const sum = useMine<Summary>('/me/summary', 'summary').data; const email = auth.session?.user?.email || ''; const name = auth.displayName || '';
  const letters = (name || email || 'R').split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
  const addCar = car ? null : <Row look={pic('automobile', 'blue')} label="Add a vehicle" onClick={() => open('/garage/add', 'Sign in to add your vehicle', 'directions_car')} />;
  return (
    <TabPage tab="me" name="me" title="Me" right={<Bell />}>
      {inside ? <>
        <section className="rp-card rp-idcard" aria-label="Your account"><span className="face" aria-hidden="true">{letters}</span><span className="mid"><h2 data-live-name="">{name || 'My account'}</h2>{email ? <p className="rp-sub">{email}</p> : null}</span>{auth.signedIn ? <Round icon="edit" kind="soft" label="Change your name" onClick={() => sheet.show('name')} /> : null}</section>
        {auth.suspended ? <section role="status" className="rp-card" style={{ marginTop: 12, display: 'grid', gap: 12 }}><div className="rp-drive"><Tile look={pic('locked', 'orange')} /><span className="mid"><h2 className="rp-name" style={{ margin: 0 }}>Your account is suspended</h2><span className="rp-sub">{auth.suspended}. You can look around, but not save or send.</span></span></div><Btn kind="second" onClick={() => navigate('/me/support')}>Ask support</Btn></section> : null}
        <div className="rp-grid2" style={{ margin: '12px 0' }}>
          <button type="button" className="rp-card rp-count" onClick={() => navigate('/saved')}><Tile look={pic('star', 'amber')} /><b data-live-row="">{sum ? sum.saved : '–'}</b><span>Saved</span></button>
          <button type="button" className="rp-card rp-count" onClick={() => navigate('/me/reports')}><Tile look={pic('megaphone', 'blue')} /><b>{sum ? sum.reports : '–'}</b><span>My reports</span></button>
        </div>
        <div className="rp-card rp-list" style={list}>{addCar}<Row look={pic('wrench', 'slate')} label="My orders" onClick={() => navigate('/me/orders')} /><Row look={pic('toolbox', 'red')} label="My holds" onClick={() => navigate('/me/holds')} /><Row look={pic('bell', 'amber')} label="Alert settings" onClick={() => navigate('/me/alert-settings')} /><Row look={pic('gear', 'slate')} label="Settings" sub={pack?.name} onClick={() => navigate('/me/settings')} /><Row look={TYPE_LOOK.parts_store} label="Find a part" onClick={() => navigate('/parts/find')} /><Row look={pic('locked', 'orange')} label="Privacy" onClick={() => navigate('/me/privacy')} /><Row look={pic('speech-balloon', 'violet')} label="Support" onClick={() => navigate('/me/support')} /><Row look={pic('world-map', 'green')} label="Map data" onClick={() => sheet.show('map')} /></div>
        <div style={{ marginTop: 12 }}><Btn kind="second wide" icon="logout" onClick={() => { void auth.signOut(); }}>Sign out</Btn></div>
      </> : <>
        <section className="rp-card rp-invite">
          <ol>{([[pic('star', 'amber'), 'Save places'], [pic('automobile', 'blue'), 'Add your vehicle'], [pic('megaphone', 'violet'), 'Add a place']] as const).map(([look, words]) => <li key={words}><Tile look={look} size="s56" /><i aria-hidden="true" /><span>{words}</span></li>)}</ol>
          <Btn kind="wide" onClick={() => navigate('/signin')}>Sign in</Btn>
        </section>
        <div className="rp-card rp-list" style={list}>{addCar}<Row look={pic('star', 'amber')} label="Saved" onClick={() => navigate('/saved')} /><Row look={pic('gear', 'slate')} label="Settings" sub={pack?.name} onClick={() => navigate('/me/settings')} /><Row look={TYPE_LOOK.parts_store} label="Find a part" onClick={() => navigate('/parts/find')} /><Row look={pic('locked', 'orange')} label="Privacy" onClick={() => navigate('/me/privacy')} /><Row look={pic('speech-balloon', 'violet')} label="Support" onClick={() => navigate('/me/support')} /><Row look={pic('world-map', 'green')} label="Map data" onClick={() => sheet.show('map')} /></div>
      </>}
      {sheet.open === 'map' ? <Sheet title="Map data" onClose={sheet.close} foot={<LinkBtn kind="second wide" icon="policy" href={MAP_LICENCE}>See the licence</LinkBtn>}><p style={{ margin: 0 }}>The streets on our maps come from OpenStreetMap, made by people all over the world.</p><p className="rp-sub">© OpenStreetMap contributors</p></Sheet> : null}
      {sheet.open === 'name' && auth.signedIn ? <NameSheet was={name} onClose={sheet.close} /> : null}
    </TabPage>
  );
}
function NameSheet({ was, onClose }: { was: string; onClose: () => void }) {
  const { setDisplayName } = useAuth(); const [name, setName] = useState(was); const [bad, setBad] = useState(''); const [busy, setBusy] = useState(false);
  const save = async () => {
    if (name.trim().length < 2) { setBad('Type your name'); return; }
    setBusy(true);
    try { const b = await plugSend<{ displayName: string }>('/me/name', 'PUT', { name }); setDisplayName(b.displayName); toast('Saved'); onClose(); } catch (err) { setBad(errText(err)); setBusy(false); }
  };
  return <Sheet title="Your name" onClose={onClose} foot={<Btn busy={busy} onClick={() => { void save(); }}>Save</Btn>}><Field label="Name" value={name} onChange={(v) => { setName(v); setBad(''); }} auto="name" max={60} bad={Boolean(bad)} focus />{bad ? <p role="alert" className="rp-error"><Icon name="error" />{bad}</p> : null}</Sheet>;
}

/** Pages that need an account say so in the same words. */
export const NeedsAccount = ({ at, title, icon }: { at: string; title: string; icon: string }) => { const open = useOpen(); return <Say icon={icon} title={title}><Btn onClick={() => open(at, title, icon)}>Sign in</Btn></Say>; };

type Report = { kind: 'place' | 'report' | 'fare' | 'route' | 'bus'; id: string; title: string; what: string | null; type: string; created_at: string; state: 'waiting' | 'live' | 'not_used'; reason: string | null; link: string | null };
const WHAT: Record<string, string> = { closed: 'is closed', not_here: "isn't there", moved: 'has moved', hours: 'has other hours', price: 'has another price' };
const BUS_WHAT: Record<string, string> = { fare: 'has another fare', stop: 'has a stop wrong', not_running: "doesn't run" };
const reportTitle = (r: Report) => (r.kind === 'bus' ? `${r.title} ${BUS_WHAT[r.what || ''] || 'needs fixing'}` : r.kind === 'report' ? `${r.title} ${WHAT[r.what || ''] || 'needs fixing'}` : r.kind === 'fare' ? `Fare: ${r.title}` : r.title);
const Progress = ({ state }: { state: Report['state'] }) => (
  <ol className={`rp-progress ${state}`} aria-label={state === 'live' ? 'Live' : state === 'waiting' ? 'With Roam' : 'Not used'}>{['Sent', 'With Roam', 'Live'].map((words, n) => <li key={words} className={state === 'live' || n < 1 ? 'done' : n === 1 ? 'now' : ''}><i aria-hidden="true">{state === 'live' && n === 2 ? <Icon name="check" /> : null}</i><span>{words}</span></li>)}</ol>
);
export function ReportsScreen() {
  const navigate = useNavigate(); const mine = useMine<{ rows: Report[] }>('/me/reports'); const sheet = useSheet<'back'>(); const [pick, setPick] = useState<Report | null>(null); const [busy, setBusy] = useState(false);
  const rows = mine.data?.rows;
  const takeBack = async () => {
    if (!pick) return;
    setBusy(true);
    try { await plugSend(`/me/reports/${pick.kind}/${encodeURIComponent(pick.id)}`, 'DELETE'); mine.set({ rows: rows!.filter((r) => r !== pick && r.id !== pick.id) }); toast('Taken back'); } catch (err) { toast(errText(err)); mine.again(); } finally { setBusy(false); sheet.close(); }
  };
  return (
    <Screen name="reports" title="My places and reports" back="/me" ready={Boolean(rows || mine.failed || mine.out)} foot={mine.out ? undefined : <Btn icon="add" onClick={() => navigate('/add')}>Add a place</Btn>}>
      {mine.out ? <NeedsAccount at="/me/reports" title="Sign in to see what you sent" icon="location_on" /> : mine.failed ? <Failed title="Couldn't load what you sent" again={mine.again} /> : !rows ? <Waiting rows={3} tall={150} label="Loading what you sent" />
        : !rows.length ? <Say look={pic('megaphone', 'blue')} title="Nothing sent yet" /> : rows.map((r) => (
          <article key={r.kind + r.id} className="rp-card" data-live-row="" aria-label={reportTitle(r)}>
            <div className="rp-drive"><Tile look={r.kind === 'route' ? pic('bus-stop', 'blue') : lookOf(r.type)} /><span className="mid"><h2 className="rp-name" style={{ margin: 0 }}>{reportTitle(r)}</h2><span className="rp-sub">Sent {isToday(r.created_at) ? 'today' : dayMonth(r.created_at)}</span></span></div>
            <Progress state={r.state} />
            {r.state === 'not_used' ? <p className="rp-drive" style={{ marginTop: 12 }}><span className="rp-chip bad">Not used</span><span className="rp-sub" style={{ margin: 0 }}>{r.reason}</span></p> : null}
            {r.state === 'waiting' ? <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}><Btn kind="second small" label={`Take back ${reportTitle(r)}`} onClick={() => { setPick(r); sheet.show('back'); }}>Take back</Btn></div>
              : r.state === 'live' && r.link ? <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}><Btn kind="second small" label={`See ${r.title}`} onClick={() => navigate(r.link!)}>See it</Btn></div> : null}
          </article>))}
      {sheet.open && pick ? <Sheet title="Take it back?" sub={reportTitle(pick)} onClose={sheet.close} foot={<><Btn kind="second" onClick={sheet.close}>Keep it</Btn><Btn busy={busy} kind="danger" onClick={() => { void takeBack(); }}>Take back</Btn></>}><p>We'll stop checking it and delete it.</p></Sheet> : null}
    </Screen>
  );
}

type Alert = { id: string; title: string; body: string | null; kind: string | null; link: string | null; read_at: string | null; created_at: string };
const ALERT: Record<string, Pic> = { service: pic('wrench', 'slate'), papers: pic('clipboard', 'green'), fuel: pic('fuel-pump', 'red'), reports: pic('megaphone', 'orange'), news: pic('speech-balloon', 'violet'), holds: pic('toolbox', 'red'), orders: pic('wrench', 'blue') };
export function AlertsScreen() {
  const navigate = useNavigate(); const mine = useMine<{ rows: Alert[] }>('/me/alerts'); const rows = mine.data?.rows; const fresh = rows?.some((a) => !a.read_at);
  useEffect(() => { if (rows) clearAlerts(); }, [Boolean(rows)]); // eslint-disable-line react-hooks/exhaustive-deps
  const seen = (id?: string) => { if (rows) mine.set({ rows: rows.map((a) => (!id || a.id === id ? { ...a, read_at: a.read_at || new Date().toISOString() } : a)) }); return plugSend('/me/alerts/read', 'POST', id ? { id } : {}).then(changed); };
  const Group = ({ title, all }: { title: string; all: Alert[] }) => (all.length ? <><h2 className="rp-group">{title}</h2><div className="rp-stack">{all.map((a) => (
    <button key={a.id} type="button" className={`rp-card rp-alert ${a.read_at ? '' : 'new'}`} data-live-row="" aria-label={plainMoney(`${a.read_at ? '' : 'New. '}${a.title}. ${a.body || ''}`)} onClick={() => { if (!a.read_at) void seen(a.id).catch(() => undefined); if (a.link) navigate(a.link); }}>
      <Tile look={ALERT[a.kind || ''] || ALERT.news} /><span className="mid"><span className="rp-name">{plainMoney(a.title)}</span>{a.body ? <span className="rp-sub">{plainMoney(a.body)}</span> : null}<span className="rp-sub">{isToday(a.created_at) ? new Date(a.created_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : dayMonth(a.created_at)}</span></span>{a.link ? <Icon name="chevron_right" /> : null}
    </button>))}</div></> : null);
  return (
    <Screen name="alerts" title="Alerts" back="/me" right={mine.out ? undefined : <Round icon="settings" kind="soft" label="Alert settings" onClick={() => navigate('/me/alert-settings')} />} ready={Boolean(rows || mine.failed || mine.out)}
      foot={fresh ? <Btn kind="second" icon="done_all" onClick={() => { void seen().catch((err) => { toast(errText(err)); mine.again(); }); }}>Mark all as read</Btn> : undefined}>
      {mine.out ? <NeedsAccount at="/me/alerts" title="Sign in to get alerts" icon="notifications" /> : mine.failed ? <Failed title="Couldn't load your alerts" again={mine.again} /> : !rows ? <Waiting label="Loading your alerts" tall={76} />
        : !rows.length ? <><PhoneAlerts /><Say look={pic('bell', 'amber')} title="No alerts yet" /></> : <><PhoneAlerts /><Group title="Today" all={rows.filter((a) => isToday(a.created_at))} /><Group title="Earlier" all={rows.filter((a) => !isToday(a.created_at))} /></>}
    </Screen>
  );
}

export const Toggle = ({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) => <button type="button" role="switch" aria-checked={on} aria-label={label} className="rp-toggle" onClick={onClick}><span /></button>;
const SWITCHES = [['service', 'Service due', ALERT.service], ['papers', 'Papers ending', ALERT.papers], ['fuel', 'Fuel reminder', ALERT.fuel], ['reports', 'My places and reports', ALERT.reports], ['news', 'News from Roam Plug', ALERT.news]] as const;
export function AlertSettingsScreen() {
  const mine = useMine<Record<string, boolean>>('/me/alert-settings'); const set = mine.data;
  const flip = async (key: string) => { if (!set) return; const next = { ...set, [key]: !set[key] }; mine.set(next); try { await plugSend('/me/alert-settings', 'PUT', { [key]: next[key] }); } catch (err) { mine.set(set); toast(errText(err)); } };
  return (
    <Screen name="alert-settings" title="Alert settings" back="/me" ready={Boolean(set || mine.failed || mine.out)}>
      {mine.out ? <NeedsAccount at="/me/alert-settings" title="Sign in to choose your alerts" icon="notifications" /> : mine.failed ? <Failed title="Couldn't load your settings" again={mine.again} /> : !set ? <Waiting label="Loading your settings" /> : <>
        <PhoneAlerts settings />
        <div className="rp-card rp-list" style={list}>{SWITCHES.map(([key, label, look]) => <div key={key} className="rp-row"><Tile look={look} /><span className="mid"><span className="rp-name">{label}</span></span><Toggle on={Boolean(set[key])} label={label} onClick={() => { void flip(key); }} /></div>)}</div>
      </>}
    </Screen>
  );
}

const THEMES: [Theme, string][] = [['light', 'Light'], ['dark', 'Dark'], ['phone', 'Same as phone']];
const MAPS: [Maps, string][] = [['google', 'Google Maps'], ['waze', 'Waze'], ['apple', 'Apple Maps']];
export function SettingsScreen() {
  const navigate = useNavigate(); const { theme, maps, unit } = useChosen(); const { pack } = useRoad(); const now = unit || pack?.distanceUnit || 'km';
  return (
    <Screen name="settings" title="Settings" back="/me">
      <div className="rp-card rp-drive"><Tile look={pic('globe-with-meridians', 'blue')} /><span className="mid"><small className="rp-sub" style={{ margin: 0 }}>Country</small><b className="rp-name">{pack?.name || 'Not chosen'}</b></span><Btn kind="second small" label="Change country" onClick={() => navigate('/country?change=1')}>Change</Btn></div>
      <h2 className="rp-set">Look</h2>
      <div className="rp-grid3" role="radiogroup" aria-label="Look">{THEMES.map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={theme === id} className="rp-theme" onClick={() => choose({ theme: id })}><span className={`mini ${id}`} aria-hidden="true"><i /><i /><u /></span>{label}{theme === id ? <Tick /> : null}</button>)}</div>
      <h2 className="rp-set">Distance</h2>
      <div className="rp-switch" role="group" aria-label="Distance">{([['km', 'km'], ['mi', 'miles']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={now === id} onClick={() => choose({ unit: id })}>{label}</button>)}</div>
      <h2 className="rp-set">Open directions in</h2>
      <div className="rp-pills" role="group" aria-label="Open directions in">{MAPS.map(([id, label]) => <Pill key={id} on={maps === id} onClick={() => choose({ maps: id })}>{label}</Pill>)}</div>
    </Screen>
  );
}

const KEEP: [Pic, string][] = [[pic('identification-card', 'blue'), 'Your name, email and country'], [pic('star', 'amber'), 'What you save and send'], [pic('automobile', 'violet'), "Your vehicle and its papers' details"], [pic('fuel-pump', 'red'), 'Your fuel and service, and where you filled up'], [pic('toolbox', 'red'), 'The parts you asked a shop to hold, for 90 days'], [pic('wrench', 'orange'), 'Your orders to mechanics. Your number and plate for 30 days after'], [pic('mobile-phone', 'blue'), "Your phone's address for alerts, if you turn them on"]];
const NEVER: [Pic, string][] = [[pic('round-pushpin', 'red'), 'Where you look around from'], [pic('page-facing-up', 'slate'), 'Pictures of your papers']];
const Things = ({ title, rows, no }: { title: string; rows: [Pic, string][]; no?: boolean }) => <section className="rp-card" style={{ paddingBottom: 4 }}><h2 style={{ marginBottom: 4 }}>{title}</h2><div className="rp-list">{rows.map(([look, words]) => <div key={words} className="rp-row"><span className={no ? 'rp-never' : ''}><Tile look={look} />{no ? <Icon name="block" /> : null}</span><span className="mid"><span className="rp-name">{words}</span></span></div>)}</div></section>;
export function PrivacyScreen() {
  const { signedIn } = useAuth(); const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try { await saveFile('roam-plug-data.json', JSON.stringify(await plugSend<unknown>('/me/export', 'GET'), null, 2), 'application/json'); } catch (err) { toast(errText(err)); } finally { setBusy(false); }
  };
  return (
    <Screen name="privacy" title="Privacy" back="/me">
      <Things title="We keep" rows={KEEP} /><Things title="We never keep" rows={NEVER} no />
      <p className="rp-line" style={{ padding: '14px 4px' }}><Icon name="info" /><span>To read your papers, odometer and the pump, the photo goes to a reading service (Google or OpenAI). We don't keep it. A photo of your car's ID label is kept only if our team has to check it, 30 days at most.</span></p>
      <div className="rp-stack">
        <LinkBtn kind="second wide" icon="policy" href={ROAM_LEGAL.privacyPolicyUrl}>Read the full policy</LinkBtn>
        {signedIn ? <><Btn kind="second wide" icon="download" busy={busy} onClick={() => { void download(); }}>Download my data</Btn><Btn kind="danger wide" icon="delete" onClick={() => window.dispatchEvent(new Event(OPEN_DELETE_ACCOUNT_EVENT))}>Delete my account</Btn></> : null}
      </div>
    </Screen>
  );
}
/** Hands a file over: the phone's own Share where it takes files, else a download. */
export async function saveFile(name: string, text: string, type: string) {
  // In the phone app a page can't download: the phone's own window asks where it goes.
  if (Capacitor.isNativePlatform()) return shareFile(name, text);
  const file = new File([text], name, { type });
  if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (err) { if ((err as Error).name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file), a = document.createElement('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  toast('Downloaded');
}

const HELP: { id: string; label: string; look: Pic; asked: [string, ReactNode, string?][] }[] = [
  { id: 'taxis', label: 'Taxis and buses', look: pic('taxi', 'amber'), asked: [
    ['How do I find a taxi?', <>Open <Link to="/go">Go</Link>, then choose where you're going. You'll see the stand, the fare and where to change.</>, 'route stand'],
    ['How do I find a bus?', <>Open <Link to="/go">Go</Link>, then choose where you're going. Buses show beside the taxis, with the stop to wait at and the fare.</>, 'jutc route stop'],
    ['Does Roam Plug run the buses?', "No. The bus company does. We show you its routes, main stops and fares, so you know which one to take.", 'jutc complaint late'],
    ['Why is a fare different?', "Fares change, and a late-night or far drop-off can cost more. On the route, tap Fare is wrong and tell us what you paid.", 'price cost wrong'],
    ['Can a taxi pick me up?', "Not from this app. It shows you where taxis leave from and what they cost.", 'book ride call'] ] },
  { id: 'places', label: 'Places', look: pic('round-pushpin', 'red'), asked: [
    ['How do I add a place?', <>Go there, tap any button on <Link to="/home">Home</Link>, then the plus on the map. We tell you when it's live.</>, 'new pin map'],
    ['How do I fix a wrong place?', "Open the place, tap the three dots, then Something's wrong.", 'closed moved hours'],
    ["Where's my place?", <>See <Link to="/me/reports">My places and reports</Link>. It says if it's sent, live or not used.</>, 'pending sent'] ] },
  { id: 'vehicle', label: 'My vehicle', look: pic('automobile', 'blue'), asked: [
    ['How do I add my vehicle?', <>Go to Me, then <Link to="/garage/add">Add a vehicle</Link>. Have your fitness and registration with you.</>, 'car scan'],
    ["What if my papers can't be read?", "Lay the paper flat in good light and try again. After two tries you can type what's missing.", 'scan photo blurry'],
    ['Can I add two vehicles?', "It's one vehicle for each person. To change cars, remove the one you have, then add the new one.", 'second another'],
    ["Do you keep my papers?", 'We keep the details, like the plate and end dates. We never keep the pictures.', 'privacy photo'] ] },
  { id: 'fuel', label: 'Fuel', look: pic('fuel-pump', 'red'), asked: [
    ['How do I log fuel?', 'On Vehicle, tap Log fuel. Scan the odometer, then type what you paid and the litres.', 'gas fill petrol'],
    ['Does it work with no signal?', 'Yes. It stays on your phone and sends by itself later.', 'offline'],
    ['How do I fix a fill?', <>Open <Link to="/garage/history">History</Link>, tap the fill, then Fix it.</>, 'edit delete wrong'] ] },
  { id: 'parts', label: 'Parts', look: pic('nut-and-bolt', 'slate'), asked: [
    ['How do I find a part?', <>Open <Link to="/parts/find">Find a part</Link> and type its name or number. Call the shop before you drive.</>, 'shop store search'],
    ['How do I know it fits?', "Add your vehicle. Parts that fit it say Fits your car.", 'compatible'],
    ['How do I get a shop to hold a part?', 'Open the shop and tap Ask to hold beside the part. The shop has 30 minutes to answer. It sees your name and number.', 'reserve keep'],
    ['Can I buy in the app?', 'No. You call the shop or go there.', 'order pay'] ] },
  { id: 'account', label: 'My account', look: pic('locked', 'orange'), asked: [
    ['How do I change my name?', <>On <Link to="/me">Me</Link>, tap the pencil beside your name.</>, 'profile'],
    ['How do I stop alerts?', <>Open <Link to="/me/alert-settings">Alert settings</Link> and turn off the ones you don't want.</>, 'notifications'],
    ['How do I delete my account?', <>Open <Link to="/me/privacy">Privacy</Link>, then Delete my account.</>, 'remove close data'] ] },
];
const plain = (node: ReactNode): string => (typeof node === 'string' ? node : Array.isArray(node) ? node.map(plain).join('') : node && typeof node === 'object' && 'props' in node ? plain((node as { props: { children?: ReactNode } }).props.children) : '');
/** How to reach us in this country, from Roam Plug Admin's Settings. One that isn't set has no button. */
function useReach() { const { pack } = useRoad(); const mail = pack?.support?.email; return { whatsapp: whatsappLink(pack?.support?.whatsapp, pack), email: mail ? `mailto:${mail}` : null }; }
export function SupportScreen() {
  const reach = useReach();
  const [params, setParams] = useSearchParams(); const [q, setQ] = useState(''); const [open, setOpen] = useState(''); const about = HELP.find((h) => h.id === params.get('about')); const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  useEffect(() => { setOpen(''); }, [about, q]);
  const all = HELP.flatMap((h) => h.asked.map((a) => ({ h, a })));
  const shown = words.length ? all.filter(({ h, a }) => { const text = `${h.label} ${a[0]} ${plain(a[1])} ${a[2] || ''}`.toLowerCase(); return words.every((w) => text.includes(w)); }) : about ? all.filter(({ h }) => h === about) : all.filter(({ a }) => ['How do I add my vehicle?', 'Why is a fare different?', 'How do I fix a wrong place?'].includes(a[0]));
  return (
    <Screen name="support" title={about && !words.length ? about.label : 'Support'} back="/me" foot={reach.whatsapp || reach.email ? <>{reach.whatsapp ? <LinkBtn icon="chat" href={reach.whatsapp}>WhatsApp us</LinkBtn> : null}{reach.email ? <LinkBtn kind={reach.whatsapp ? 'second' : undefined} icon="mail" href={reach.email}>Email us</LinkBtn> : null}</> : undefined}>
      <div className="rp-input" style={{ marginBottom: 12 }}><Icon name="search" /><input type="text" inputMode="search" enterKeyHint="search" maxLength={60} autoComplete="off" aria-label="What do you need help with?" placeholder="What do you need help with?" value={q} onChange={(e) => setQ(e.target.value)} />{q ? <Round icon="close" label="Clear search" onClick={() => setQ('')} /> : null}</div>
      {!words.length && !about ? <div className="rp-grid2" style={{ marginBottom: 12 }}>{HELP.map((h) => <button key={h.id} type="button" className="rp-card rp-topic" onClick={() => setParams({ about: h.id })}><Tile look={h.look} size="s56" />{h.label}</button>)}</div> : null}
      {shown.length ? <div className="rp-card rp-list" style={list}>{shown.map(({ a: [ask, answer] }) => <div key={ask}><h2 style={{ margin: 0 }}><button type="button" className="rp-row rp-qa" aria-expanded={open === ask} onClick={() => setOpen(open === ask ? '' : ask)}><span className="mid rp-name">{ask}</span><Icon name={open === ask ? 'expand_less' : 'expand_more'} /></button></h2>{open === ask ? <p className="rp-answer">{answer}</p> : null}</div>)}</div>
        : <Say icon="search" title="Nothing found">{reach.whatsapp || reach.email ? 'Ask us below.' : 'Try other words.'}</Say>}
    </Screen>
  );
}
