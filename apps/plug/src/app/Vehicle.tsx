import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { plugSend } from '../api';
import { isMine, readQueue, type OfflineJob } from '../offline';
import { errText, useMechanics, useOpen } from './account';
import { TabPage } from './BottomBar';
import { CarPic, useComingPicture } from './CarPic';
import { setHasCar } from './car';
import { money } from './country';
import { LabelRow } from './Label';
import { AddPaid } from './Cost';
import { NeedsAccount } from './Me';
import { monthOfJob, withWaiting } from './Spending';
import { changed, useMine } from './mine';
import { Btn, Failed, Field, Icon, Round, Say, Screen, Sheet, Tile, toast, useSheet, Waiting } from './parts';
import { kmLabel, type Unit } from './settings';
import { useRoad } from './store';
import { carCheck, carLine, carName, dayLabel, dayOf, daysTo, dueChip, jobLook, months, monthShort, ours, paidIn, paperChip, paperName, type Due, type Mine, type MyVehicle } from './carBook';

export const useVehicle = () => useMine<MyVehicle>('/my-vehicle', 'vehicle');
export const useUnit = (): Unit => useRoad().pack?.distanceUnit || 'km';
/** Fills still on this phone: waiting for signal, or refused and waiting to be put right. */
export function useWaitingFills(vehicleId?: string): OfflineJob[] {
  const look = () => readQueue().filter((j) => j.path === '/fuel-logs' && isMine(j) && (!vehicleId || (j.body as { vehicleId?: string }).vehicleId === vehicleId));
  const [jobs, setJobs] = useState(look);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const tell = () => setJobs(look()); tell(); window.addEventListener('plug-waiting', tell); return () => window.removeEventListener('plug-waiting', tell); }, [vehicleId]);
  return jobs;
}
const CAR = { icon: 'automobile', tint: 'blue' } as const;
const NoCar = () => { const navigate = useNavigate(); return <Say look={CAR} title="Add your vehicle"><p>Have your fitness and registration with you</p><Btn icon="add" onClick={() => navigate('/garage/add')}>Add your vehicle</Btn></Say>; };
/** What they get for adding it. The button is fixed at the bottom of the page. */
const EmptyCar = () => (
  <section className="rp-card rp-emptycar" aria-label="What you get">
    <svg className="rp-art" viewBox="0 0 326 168" fill="none" aria-hidden="true">
      <path d="M32 126C72 126 78 52 134 52C190 52 194 114 248 114C278 114 290 88 298 62" stroke="#1456f0" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
      <g fill="#fff" stroke="#1456f0" strokeWidth="5">{[[48, 124], [144, 54], [288, 82]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="14" />)}</g>
      <g transform="translate(172 62)"><path d="M10 26L18 10C20 6 24 4 30 4H62C68 4 72 6 75 11L84 26L94 28C98 29 100 32 100 36V46C100 49 98 51 95 51H6C3 51 1 49 1 46V35C1 30 4 27 10 26Z" fill="#dc2626" /><path d="M22 10H44V24H15ZM50 10H65L76 24H50Z" fill="#dbeafe" />{[24, 77].map((x) => <g key={x}><circle cx={x} cy="51" r="11" fill="#0c1630" /><circle cx={x} cy="51" r="4.5" fill="#fff" /></g>)}</g>
    </svg>
    <ul className="rp-get">{([['Your next service', 'wrench', 'slate'], ['Your km per litre', 'fuel-pump', 'red'], ['When your papers end', 'identification-card', 'blue']] as const).map(([words, icon, tint]) => <li key={words}><Tile look={{ icon, tint }} /><b className="rp-name">{words}</b></li>)}</ul>
  </section>
);
/** A page about the vehicle: signed out, no vehicle, couldn't load and loading are the same on each. */
export function CarScreen({ name, title, at, right, foot, back = '/garage', children }: { name: string; title: string; at: string; right?: (mine: Mine) => ReactNode; foot?: (mine: Mine) => ReactNode; back?: string; children: (mine: Mine) => ReactNode }) {
  const got = useVehicle(); const mine = got.data?.vehicle ? got.data as Mine : null; const ready = Boolean(got.data || got.failed || got.out);
  return (
    <Screen name={name} title={title} back={back} ready={ready} right={mine ? right?.(mine) : undefined} foot={mine ? foot?.(mine) : undefined}>
      {got.out ? <NeedsAccount at={at} title="Sign in to see your vehicle" icon="directions_car" /> : mine ? <>{got.saved ? <Old /> : null}{children(mine)}</> : got.data ? <NoCar /> : got.failed ? <Failed title="Couldn't load your vehicle" again={got.again} /> : <Waiting label="Loading your vehicle" tall={84} />}
    </Screen>
  );
}
const Old = () => <p className="rp-chip" role="status" style={{ marginBottom: 12 }}><Icon name="cloud_off" />No signal. This is what we saved</p>;

const CHECK = { verified: ['good', 'verified', 'Verified'], verifying: ['wait', 'schedule', 'Verifying'], setting_up: ['wait', 'schedule', 'Being set up'] } as const;
const CheckChip = ({ car }: { car: Mine['vehicle'] }) => { const check = carCheck(car); if (!check || check === 'verified') return null; const [kind, icon, words] = CHECK[check]; return <span className={`rp-chip ${kind}`}><Icon name={icon} />{words}</span>; };

/** "3,993 km", and what it's to. */
export const nextWords = (d: Due, unit: Unit) => { const c = dueChip(d, unit), left = c.text.endsWith(' left'); return { big: left ? c.text.slice(0, -5) : c.text, small: `${left ? 'to ' : ''}${ours(d.name)}` }; };
/** The car on its way to the next service. */
function NextService({ mine, unit }: { mine: Mine; unit: Unit }) {
  const navigate = useNavigate(); const next = mine.plan[0];
  if (!next) return <p className="rp-sub" style={{ margin: '14px 0 0' }}>{mine.vehicle.adding ? "We're getting its service plan ready" : 'No service plan for this car yet'}</p>;
  const { big, small } = nextWords(next, unit), more = mine.plan.slice(1).filter((d) => d.state !== 'ok').length;
  // Whichever is further gone, the km or the days. Late is the end of the road.
  const at = next.state === 'late' ? 1 : Math.min(1, Math.max(0.06, next.leftKm != null && next.km ? 1 - next.leftKm / next.km : 0, next.leftDays != null && next.months ? 1 - next.leftDays / (next.months * 30.4) : 0));
  return <div className={`rp-nextjob ${next.state}`} role="group" aria-label="Next service">
    <div className="road" aria-hidden="true" style={{ ['--at' as string]: at }}><i><Tile look={{ ...CAR, tint: 'red' }} size="s28" /></i><u><Tile look={jobLook(next.code)} size="s28" /></u></div>
    <div className="rp-drive"><span className="mid"><strong>{big}</strong><small>{small}{more ? ` · ${more} more due` : ''}</small></span><Btn kind="second small" onClick={() => navigate('/garage/plan')}>Service plan</Btn></div>
  </div>;
}
export function VehicleScreen() {
  const mechanics = useMechanics();
  const navigate = useNavigate(); const got = useVehicle(); const mine = got.data?.vehicle ? got.data as Mine : null; const sheet = useSheet<'edit' | 'remove' | 'add'>(); const open = useOpen(); const { cutOff } = useAuth(); const { pack } = useRoad(); const unit = useUnit(); const waiting = useWaitingFills(mine?.vehicle.id);
  useComingPicture(got);
  useEffect(() => { if (got.data && !got.saved) setHasCar(Boolean(got.data.vehicle)); }, [got.data, got.saved]);
  const more = mine && !cutOff ? <Round icon="more_vert" kind="soft" label="Edit or remove" onClick={() => sheet.show('edit')} /> : null;
  const body = () => {
    if (got.failed) return <Failed title="Couldn't load your vehicle" again={got.again} />;
    if (!got.data && !got.out) return <Waiting label="Loading your vehicle" tall={100} />;
    if (!mine) return <EmptyCar />;
    const car = mine.vehicle, now = dayOf().slice(0, 7), paid = paidIn(months(withWaiting(mine, waiting), pack?.money.sign).get(now)), first = mine.papers.filter((p) => p.due_on).sort((a, b) => a.due_on!.localeCompare(b.due_on!))[0], chip = first && daysTo(first.due_on!) <= 30 ? paperChip(first.due_on) : null, refused = waiting.filter((j) => j.refused).length;
    const squares = [
      ['Spending', money(paid, pack), monthShort(now), 'bar-chart', 'blue', '/garage/spending', null],
      ['Papers', '', first ? `${paperName(first)}${chip ? '' : `, ${dayLabel(first.due_on!)}`}` : '', 'identification-card', 'green', '/garage/papers', chip],
      ['Mechanic', '', mechanics.on ? 'Book a service' : 'Find one', 'wrench', 'orange', mechanics.at(), null],
      ['Parts', '', car.catalogId ? 'That fit your car' : 'Search every shop', 'nut-and-bolt', 'slate', car.catalogId ? '/parts' : '/parts/find', null],
    ] as const;
    return <>
      {got.saved ? <Old /> : null}
      <section className="rp-card" aria-label="Your vehicle"><div className="rp-drive"><CarPic picture={car.picture} big /><span className="mid"><h2 className="rp-name rp-carname"><span data-live-name="">{carName(car)}</span>{carCheck(car) === 'verified' ? <span role="img" aria-label="Verified"><Icon name="verified" fill /></span> : null}</h2>{car.nickname ? <span className="rp-sub">{carLine(car)}</span> : null}<span className="rp-carfacts"><span className="rp-km">{car.odometer == null ? 'No odometer yet' : kmLabel(car.odometer, unit)}</span><CheckChip car={car} /></span></span></div><NextService mine={mine} unit={unit} />{car.finish ? <LabelRow /> : null}</section>
      {waiting.length ? <button type="button" className="rp-card rp-alert" onClick={() => navigate(`/garage/spending?month=${monthOfJob(waiting)}`)}><Tile look={{ icon: 'fuel-pump', tint: refused ? 'red' : 'amber' }} /><span className="mid"><span className="rp-name">{refused ? `${refused} ${refused === 1 ? 'fill needs' : 'fills need'} fixing` : `${waiting.length} ${waiting.length === 1 ? 'fill' : 'fills'} waiting for signal`}</span></span><Icon name="chevron_right" /></button> : null}
      <div className="rp-squares">{squares.map(([label, big, small, icon, tint, to, c]) => <button key={label} type="button" className="rp-card" aria-label={[label, big, small, c?.text].filter(Boolean).join(', ')} onClick={() => navigate(to)}><span className="top"><Tile look={{ icon, tint }} />{c ? <span className={`rp-chip ${c.kind}`}>{c.text}</span> : null}</span><span><b>{label}</b>{big ? <strong>{big}</strong> : null}{small ? <small>{small}</small> : null}</span></button>)}</div>
      {sheet.open === 'edit' ? <EditSheet mine={mine} onClose={sheet.close} onRemove={() => sheet.show('remove')} /> : sheet.open === 'remove' ? <RemoveSheet mine={mine} onClose={sheet.close} /> : sheet.open === 'add' ? <AddPaid onClose={sheet.close} /> : null}
    </>;
  };
  return <TabPage tab="vehicle" name="vehicle" title="Vehicle" more={more} ready={Boolean(got.data || got.failed || got.out)} foot={mine ? <><Btn icon="local_gas_station" onClick={() => navigate('/fuel')}>Log fuel</Btn><Btn kind="second square" icon="add" label="Add something you paid for" onClick={() => sheet.show('add')} /></> : got.out || (got.data && !mine) ? <Btn icon="add" onClick={() => open('/garage/add', 'Sign in to add your vehicle', 'directions_car')}>Add your vehicle</Btn> : undefined}>{body()}</TabPage>;
}
function EditSheet({ mine, onClose, onRemove }: { mine: Mine; onClose: () => void; onRemove: () => void }) {
  const [name, setName] = useState(mine.vehicle.nickname || ''); const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await plugSend(`/vehicles/${mine.vehicle.id}`, 'PATCH', { nickname: name.trim() }); changed(); toast('Saved'); onClose(); } catch (err) { toast(errText(err)); setBusy(false); } };
  return <Sheet title="Edit vehicle" onClose={onClose} foot={<Btn busy={busy} onClick={() => { void save(); }}>Save</Btn>}><div className="rp-usual" style={{ marginBottom: 16, justifyContent: 'flex-start', padding: 12 }}><Tile look={CAR} /><b style={{ padding: 0 }}>{carLine(mine.vehicle) || 'My vehicle'}</b></div><Field label="Nickname" value={name} onChange={setName} max={40} /><Btn kind="danger wide" icon="delete" onClick={onRemove}>Remove vehicle</Btn></Sheet>;
}
function RemoveSheet({ mine, onClose }: { mine: Mine; onClose: () => void }) {
  const navigate = useNavigate(); const [busy, setBusy] = useState(false);
  const remove = async () => { setBusy(true); try { await plugSend(`/vehicles/${mine.vehicle.id}`, 'DELETE'); setHasCar(false); changed(); navigate('/me', { replace: true }); toast('Vehicle removed'); } catch (err) { toast(errText(err)); setBusy(false); } };
  return <Sheet title={`Remove ${carName(mine.vehicle)}?`} onClose={onClose} foot={<><Btn kind="second" onClick={onClose}>Keep it</Btn><Btn kind="danger" busy={busy} onClick={() => { void remove(); }}>Remove</Btn></>}><p>Its reminders stop. What you logged for it is kept.</p></Sheet>;
}
