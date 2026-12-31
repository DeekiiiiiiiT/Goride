import { useEffect, useRef, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { hasSavedSignIn } from '../authClient';
import { useMechanics, useOpen } from './account';
import { TabPage } from './BottomBar';
import { CarPic, useComingPicture } from './CarPic';
import { carName, dueChip, jobLook, ours, perLitre, rateLabel, rateOf, type Mine } from './carBook';
import { addId, buttonOf, changeHome, dropId, FIND_PART, MOST, moveId, sheetDue, sheetShown, startHome, useParts, type Started } from './homeStore';
import { KINDS, useKinds } from './kinds';
import { LabelRow } from './Label';
import { Bell } from './Me';
import { OpenOrderCard } from './Orders';
import { Btn, Icon, Round, Sheet, Tile, toast, useSheet, type SheetOf } from './parts';
import { kmLabel } from './settings';
import { COPY } from '../mineCopy';
import { agoLabel } from './spots';
import { read } from './store';
import { useUnit, useVehicle } from './Vehicle';
import { PICKS } from './Opening';

/** Home: what this person does most, one tap away. Nothing is looked up and location isn't asked for until something is tapped. docs/plans/plug-home-and-signup.md §4.2 */
type Open = 'yours' | 'again' | 'add';
const CAR = { icon: 'automobile', tint: 'blue' } as const;

function HomeBell() {
  const { signedIn, cutOff } = useAuth(); const open = useOpen();
  return signedIn || cutOff ? <Bell /> : <Round icon="notifications" kind="soft" label="Alerts" onClick={() => open('/me/alerts', 'Sign in to get alerts', 'notifications')} />;
}

const WhereTo = ({ onClick }: { onClick: () => void }) => (
  <button type="button" className="rp-whereto" aria-label="Where to?" onClick={onClick}>
    <svg viewBox="0 0 358 156" preserveAspectRatio="xMaxYMid slice" fill="none" aria-hidden="true"><path d="M-10 116H64C79.464 116 92 103.464 92 88V68C92 52.536 104.536 40 120 40H322" stroke="#fff" strokeWidth="8" strokeLinecap="round" /><g fill="#fff"><circle cx="40" cy="116" r="7" /><circle cx="152" cy="40" r="7" /><circle cx="236" cy="40" r="7" /></g><circle cx="322" cy="40" r="11" fill="#facc15" stroke="#fff" strokeWidth="3" /></svg>
    <span className="bar"><i><Icon name="route" /></i><b>Where to?</b><u><Icon name="arrow_forward" /></u></span>
  </button>
);

export function HomeScreen() {
  const mechanics = useMechanics();
  const navigate = useNavigate(); const open = useOpen(); const auth = useAuth(); const sheet = useSheet<Open>(); const { home, ids, trip, car, fuel, can } = useParts(); const got = useVehicle(); useKinds();
  // Someone who said Driver is shown how to add their vehicle, once, and only when we know they have none.
  const none = got.out || Boolean(got.data && !got.data.vehicle), has = Boolean(got.data?.vehicle), once = useRef(false);
  const show = sheet.show;
  useEffect(() => {
    // Not behind "Update to keep going": it's still owed after the update.
    if (once.current || !home || !sheetDue() || document.querySelector('.rp-must')) return;
    if (has) { sheetShown(); return; }
    if (!none || !auth.flagsLoaded || !can.garage) return;
    once.current = true; sheetShown(); show('add');
  }, [home, none, has, auth.flagsLoaded, can.garage, show]);
  if (!home) return <Navigate to="/welcome" replace />;
  const big = !car && ids.length <= 3;
  const tap = (id: string) => navigate(id === FIND_PART ? '/parts/find' : id === 'mechanic' ? mechanics.at() : `/nearby?show=${id}`);
  const scan = () => open('/garage/add', 'Sign in to add your vehicle', 'directions_car', true);
  return (
    <>
      <TabPage tab="home" name="home" title="Home" right={<>{got.saved ? <Round icon="cloud_off" label="No signal" onClick={() => toast(`No signal. Saved ${agoLabel(got.saved!)}`)} /> : null}{trip ? <Round icon="search" kind="soft" label="Search" onClick={() => navigate('/search')} /> : null}<HomeBell /></>}
        foot={fuel ? <Btn icon="local_gas_station" onClick={() => open('/fuel', 'Sign in to log fuel', 'local_gas_station')}>Log fuel</Btn> : undefined}>
        <div className="rp-home">
          {trip ? <WhereTo onClick={() => navigate('/go/find?for=to')} /> : <button type="button" className="rp-card rp-need" onClick={() => navigate('/search')}><Icon name="search" />What do you need?</button>}
          <OpenOrderCard />
          <div className={`rp-homegrid ${big ? 'big' : ''}`} role="group" aria-label="Your buttons">
            {ids.map((id) => { const look = buttonOf(id)!; return <button key={id} type="button" className="rp-card" onClick={() => tap(id)}><Tile look={look} size="s56" />{look.label}</button>; })}
            <button type="button" className="rp-card add" onClick={() => sheet.show('yours')}><i aria-hidden="true"><Icon name="add" /></i>Add</button>
          </div>
          {car ? <CarCard onAdd={() => open('/garage/add', 'Sign in to add your vehicle', 'directions_car')} /> : null}
        </div>
      </TabPage>
      {sheet.open === 'yours' ? <YourHome sheet={sheet} /> : sheet.open === 'again' ? <Again onClose={() => sheet.show('yours')} /> : sheet.open === 'add' ? <AddYourVehicle onScan={scan} onClose={sheet.close} /> : null}
    </>
  );
}

/** The vehicle on Home. Its height never changes, so nothing under a finger moves when the answer comes. */
function CarCard({ onAdd }: { onAdd: () => void }) {
  const got = useVehicle(); const navigate = useNavigate(); const mine = got.data?.vehicle ? got.data as Mine : null; const unit = useUnit();
  useComingPicture(got);
  if (mine) { const card = <OwnCar mine={mine} unit={unit} onClick={() => navigate('/garage')} />; return mine.vehicle.finish ? <section className="rp-card rp-carset" aria-label="My vehicle">{card}<LabelRow /></section> : card; }
  if (got.failed) return <section className="rp-card rp-homecar mid" role="alert"><span className="rp-drive"><Tile look={CAR} /><b className="rp-name">{navigator.onLine ? "Couldn't load your vehicle" : 'No signal'}</b></span><Btn kind="second wide" icon="refresh" onClick={got.again}>Try again</Btn></section>;
  if (!got.data && !got.out && hasSavedSignIn()) return <div role="status" aria-label="Loading your vehicle" className={`rp-bone rp-homecar ${read<{ data?: Mine }>(`${COPY}vehicle`)?.data?.vehicle?.finish ? 'tall' : ''}`} />;
  return (
    <section className="rp-card rp-homecar none" aria-label="My vehicle">
      <div className="rp-carline" aria-hidden="true"><i className="pic"><Tile look={{ ...CAR, tint: 'red' }} size="s28" /></i><i /><i /><i className="pic"><Tile look={{ icon: 'wrench', tint: 'slate' }} size="s28" /></i></div>
      <h2>Know when your next service is due</h2>
      <Btn kind="second wide" icon="add" onClick={onAdd}>Add your vehicle</Btn>
    </section>
  );
}
function OwnCar({ mine, unit, onClick }: { mine: Mine; unit: 'km' | 'mi'; onClick: () => void }) {
  const car = mine.vehicle, next = mine.plan[0], chip = next && dueChip(next, unit), left = chip?.text.endsWith(' left');
  const rates = [...perLitre(mine.fills).values()].slice(-5), rate = rates.length ? rateOf(rates) : null;
  const gone = next ? Math.min(1, Math.max(0.06, next.leftKm != null && next.km ? 1 - next.leftKm / next.km : next.state === 'late' ? 1 : next.leftDays != null && next.months ? 1 - next.leftDays / (next.months * 30.4) : 0.06)) : 0.06;
  return (
    <button type="button" className={`rp-card rp-homecar own ${next?.state || ''}`} onClick={onClick}>
      <span className="who"><CarPic picture={car.picture} /><span className="mid"><b className="rp-name" data-live-name="">{carName(car)}</b><span className="rp-km">{car.odometer == null ? 'No odometer yet' : kmLabel(car.odometer, unit)}</span></span><Icon name="chevron_right" /></span>
      <span className="road" aria-hidden="true" style={{ ['--at' as string]: gone }}><i><Tile look={{ ...CAR, tint: 'red' }} size="s28" /></i><u><Tile look={jobLook(next?.code || 'other')} size="s28" /></u></span>
      <span className="two">
        <span>{next ? <><strong>{left ? chip!.text.slice(0, -5) : chip!.text}</strong><small>{left ? 'to ' : ''}{ours(next.name)}</small></> : <><strong>–</strong><small>{car.adding ? 'Being set up' : 'No service plan yet'}</small></>}</span>
        <span><strong>{rate ? rateLabel(rate, unit) : '–'}</strong><small>{unit} per litre</small></span>
      </span>
    </button>
  );
}

const Switch = ({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) => <button type="button" role="switch" aria-checked={on} aria-label={label} className="rp-toggle" onClick={onClick}><span /></button>;
/** Which cards and buttons are on Home. Saved as it's changed. */
function YourHome({ sheet }: { sheet: SheetOf<Open> }) {
  const { home, ids, can } = useParts(); if (!home) return null;
  const full = ids.length >= MOST, more = [...KINDS.map((k) => k.id), ...(can.parts ? [FIND_PART] : [])].filter((id) => !ids.includes(id) && buttonOf(id));
  const cards: [string, ReactNode, boolean, () => void][] = [
    ...(can.go ? [['Where to?', <span key="t" className="rp-tile rp-tripsign" aria-hidden="true"><i /><i /></span>, home.trip, () => changeHome({ trip: !home.trip })] as [string, ReactNode, boolean, () => void]] : []),
    ...(can.garage ? [['My vehicle', <Tile key="c" look={{ ...CAR, tint: 'red' }} />, home.car, () => changeHome({ car: !home.car })] as [string, ReactNode, boolean, () => void]] : []),
  ];
  return (
    <Sheet title="Your Home" onClose={sheet.close} foot={<><button type="button" className="rp-btn second" style={{ flex: 'none' }} onClick={() => sheet.show('again')}><Icon name="refresh" />Start again</button><Btn onClick={sheet.close}>Done</Btn></>}>
      {cards.length ? <div className="rp-card rp-list" style={{ padding: '4px 16px' }}>{cards.map(([label, look, on, flip]) => <div key={label} className="rp-row">{look}<span className="mid rp-name">{label}</span><Switch on={on} label={label} onClick={flip} /></div>)}</div> : null}
      <h3>Buttons</h3>
      <ul className="rp-mine">{ids.map((id, n) => { const look = buttonOf(id)!; return (
        <li key={id} className="rp-card"><Tile look={look} /><b className="rp-name">{look.label}</b>
          <Round icon="arrow_upward" kind="soft" label={`Move ${look.label} up`} off={!n} onClick={() => changeHome({ ids: moveId(home.ids, ids, id, -1) })} />
          <Round icon="arrow_downward" kind="soft" label={`Move ${look.label} down`} off={n === ids.length - 1} onClick={() => changeHome({ ids: moveId(home.ids, ids, id, 1) })} />
          <Round icon="remove" kind="out" label={`Remove ${look.label}`} off={ids.length === 1} onClick={() => changeHome({ ids: dropId(home.ids, ids, id) })} /></li>); })}</ul>
      <h3 className="rp-more">Add more<small role="status">{full ? 'Remove one first' : ''}</small></h3>
      <div className="rp-grid4">{more.map((id) => { const look = buttonOf(id)!; return <button key={id} type="button" className="rp-service" aria-label={`Add ${look.label}`} disabled={full} onClick={() => changeHome({ ids: addId(home.ids, ids, id) })}><span className="rp-plus"><Tile look={look} size="s56" /><i aria-hidden="true"><Icon name="add" /></i></span>{look.label}</button>; })}</div>
    </Sheet>
  );
}
function Again({ onClose }: { onClose: () => void }) {
  const pick = (how: Started) => { startHome(how); onClose(); };
  return <Sheet title="Start again" onClose={onClose}><p className="rp-sub" style={{ marginBottom: 12 }}>This puts back the Home you started with</p><div className="rp-grid2">{PICKS.map(([how, label, icon]) => <button key={how} type="button" className="rp-pick rp-who" onClick={() => pick(how)}><Tile look={{ icon, tint: 'blue' }} size="s64" />{label}</button>)}</div></Sheet>;
}

const Paper = ({ at, children }: { at: string; children: ReactNode }) => <g transform={`translate(${at})`}>{children}</g>;
/** The car on its road, with the two papers ahead of it. */
const PapersAhead = () => (
  <svg className="rp-art papers" viewBox="0 0 360 180" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
    <circle cx="64" cy="42" r="18" fill="var(--blue)" /><circle cx="305" cy="30" r="12" fill="var(--blue)" />
    <path d="M0 132H360" stroke="#1456f0" strokeWidth="14" /><path d="M16 132H344" stroke="#fff" strokeOpacity=".7" strokeWidth="2" strokeDasharray="14 14" strokeLinecap="round" />
    <g transform="translate(88 66)"><ellipse cx="64" cy="66" rx="54" ry="6" fill="#0c1630" fillOpacity=".16" /><path d="M16 34C18 20 28 12 44 12H82C96 12 106 20 112 32L124 36C128 38 130 42 130 48V54C130 57 127 60 124 60H10C7 60 4 57 4 54V44C4 39 8 35 16 34Z" fill="#dc2626" /><path d="M36 18H60V33H24C26 24 30 18 36 18ZM66 18H82C90 18 96 24 100 33H66Z" fill="#dbeafe" /><rect x="120" y="42" width="8" height="6" rx="2" fill="#ffedd5" />{[32, 102].map((x) => <g key={x}><circle cx={x} cy="58" r="11" fill="#0c1630" /><circle cx={x} cy="58" r="5" fill="#dbeafe" /></g>)}</g>
    <Paper at="238 52"><rect width="46" height="62" rx="8" fill="#fff" stroke="#c3cbdc" strokeWidth="2" /><rect x="13" y="-5" width="20" height="10" rx="3" fill="#1456f0" /><circle cx="23" cy="28" r="11" fill="#bbf7d0" /><path d="M18 28L21.5 31.5L28.5 24.5" stroke="#0f7a43" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /><rect x="10" y="47" width="26" height="4" rx="2" fill="#dbeafe" /></Paper>
    <Paper at="296 60"><rect width="42" height="54" rx="8" fill="#fff" stroke="#c3cbdc" strokeWidth="2" /><rect x="9" y="14" width="24" height="4" rx="2" fill="#1456f0" /><rect x="9" y="24" width="20" height="4" rx="2" fill="#c3cbdc" /><rect x="9" y="34" width="16" height="4" rx="2" fill="#c3cbdc" /></Paper>
  </svg>
);
function AddYourVehicle({ onScan, onClose }: { onScan: () => void; onClose: () => void }) {
  return (
    <Sheet title="Add your vehicle" art={<PapersAhead />} onClose={onClose} col foot={<><Btn icon="photo_camera" onClick={onScan}>Scan my papers</Btn><Btn kind="second" onClick={onClose}>Later</Btn></>}>
      <h3 className="small">Have these with you</h3>
      <div className="rp-grid2">{([['Fitness', 'clipboard', 'green'], ['Registration', 'page-facing-up', 'blue']] as const).map(([label, icon, tint]) => <div key={label} className="rp-card rp-topic"><Tile look={{ icon, tint }} size="s56" />{label}</div>)}</div>
      <h3 className="small">You get</h3>
      <ul className="rp-get">{([['Your next service', 'wrench', 'slate'], ['Your km per litre', 'fuel-pump', 'red'], ['A reminder before your papers end', 'bell', 'amber']] as const).map(([words, icon, tint]) => <li key={words}><Tile look={{ icon, tint }} /><b className="rp-name">{words}</b></li>)}</ul>
    </Sheet>
  );
}
