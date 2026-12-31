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
import { Bell, NeedsAccount } from './Me';
import { changed, useMine } from './mine';
import { Btn, Failed, Field, Icon, Round, Say, Screen, Sheet, Tile, toast, useSheet, Waiting } from './parts';
import { kmLabel, type Unit } from './settings';
import { useRoad } from './store';
import { carCheck, carLine, carName, dayOf, daysTo, dueChip, months, ours, paperChip, rateLabel, type Mine, type MyVehicle } from './carBook';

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
const CheckChip = ({ car }: { car: Mine['vehicle'] }) => { const check = carCheck(car); if (!check) return null; const [kind, icon, words] = CHECK[check]; return <span className={`rp-chip ${kind}`}><Icon name={icon} />{words}</span>; };

export function VehicleScreen() {
  const mechanics = useMechanics();
  const navigate = useNavigate(); const got = useVehicle(); const mine = got.data?.vehicle ? got.data as Mine : null; const sheet = useSheet<'edit' | 'remove'>(); const open = useOpen(); const { cutOff } = useAuth(); const { pack } = useRoad(); const unit = useUnit(); const waiting = useWaitingFills(mine?.vehicle.id);
  useComingPicture(got);
  useEffect(() => { if (got.data && !got.saved) setHasCar(Boolean(got.data.vehicle)); }, [got.data, got.saved]);
  const right = <><Bell />{mine && !cutOff ? <Round icon="more_vert" kind="soft" label="Edit or remove" onClick={() => sheet.show('edit')} /> : null}</>;
  const body = () => {
    if (got.failed) return <Failed title="Couldn't load your vehicle" again={got.again} />;
    if (!got.data && !got.out) return <Waiting label="Loading your vehicle" tall={100} />;
    if (!mine) return <EmptyCar />;
    const car = mine.vehicle, month = months(mine, pack?.money.sign).get(dayOf().slice(0, 7)), first = mine.papers.filter((p) => p.due_on).sort((a, b) => a.due_on!.localeCompare(b.due_on!))[0], chip = first && daysTo(first.due_on!) <= 30 ? paperChip(first.due_on) : null, refused = waiting.filter((j) => j.refused).length;
    return <>
      {got.saved ? <Old /> : null}
      <section className="rp-card" aria-label="Your vehicle"><div className="rp-drive"><CarPic picture={car.picture} big /><span className="mid"><h2 className="rp-name" style={{ fontSize: 20, margin: 0 }} data-live-name="">{carName(car)}</h2>{car.nickname ? <span className="rp-sub">{carLine(car)}</span> : null}<span className="rp-carfacts"><span className="rp-km">{car.odometer == null ? 'No odometer yet' : kmLabel(car.odometer, unit)}</span><CheckChip car={car} /></span></span></div>{car.finish ? <LabelRow /> : null}</section>
      {waiting.length ? <button type="button" className="rp-card rp-alert" onClick={() => navigate('/garage/history')}><Tile look={{ icon: 'fuel-pump', tint: refused ? 'red' : 'amber' }} /><span className="mid"><span className="rp-name">{refused ? `${refused} ${refused === 1 ? 'fill needs' : 'fills need'} fixing` : `${waiting.length} ${waiting.length === 1 ? 'fill' : 'fills'} waiting for signal`}</span></span><Icon name="chevron_right" /></button> : null}
      <section className="rp-card" aria-label="Next up"><h2>Next up</h2>
        {mine.plan.length ? <><ol className="rp-next">{mine.plan.slice(0, 3).map((d) => { const c = dueChip(d, unit); return <li key={d.code} className={d.state}><i aria-hidden="true" /><button type="button" onClick={() => navigate(`/garage/plan/${d.code}`)}><b>{ours(d.name)}</b><span className={`rp-chip ${c.kind}`}>{c.text}</span></button></li>; })}</ol><Btn kind="second wide" onClick={() => navigate('/garage/plan')}>{car.general ? 'General service plan' : 'Service plan'}</Btn></> : <p className="rp-sub">There's no service plan for this car yet</p>}
      </section>
      <button type="button" className="rp-card rp-alert" onClick={() => navigate('/garage/spending')}><Tile look={{ icon: 'fuel-pump', tint: 'red' }} size="s56" /><span className="mid"><span className="rp-sub" style={{ margin: 0 }}>Fuel this month</span><b className="rp-big">{money(month?.fuel || 0, pack)}</b><span className="rp-sub">{month?.fills ? `${month.fills} ${month.fills === 1 ? 'fill' : 'fills'}${month.rate ? ` · ${rateLabel(month.rate, unit)} ${unit} per litre` : ''}` : 'No fills yet'}</span></span></button>
      <div className="rp-grid3" style={{ margin: '12px 0' }}>{([['History', 'receipt', 'slate', '/garage/history'], ['Spending', 'bar-chart', 'blue', '/garage/spending'], ['Papers', 'identification-card', 'green', '/garage/papers']] as const).map(([label, icon, tint, to]) => <button key={label} type="button" className="rp-card rp-topic" onClick={() => navigate(to)}><Tile look={{ icon, tint }} />{label}{label === 'Papers' && chip ? <span className={`rp-chip ${chip.kind}`}>{chip.text}</span> : null}</button>)}</div>
      <div className="rp-stack"><Btn kind="second wide" icon="build" onClick={() => navigate(mechanics.at())}>{mechanics.on ? 'Book a service' : 'Find a mechanic'}</Btn><Btn kind="second wide" icon="search" onClick={() => navigate(car.catalogId ? '/parts' : '/parts/find')}>Find a part</Btn></div>
      {sheet.open === 'edit' ? <EditSheet mine={mine} onClose={sheet.close} onRemove={() => sheet.show('remove')} /> : sheet.open === 'remove' ? <RemoveSheet mine={mine} onClose={sheet.close} /> : null}
    </>;
  };
  return <TabPage tab="vehicle" name="vehicle" title="Vehicle" right={right} ready={Boolean(got.data || got.failed || got.out)} foot={mine ? <><Btn icon="local_gas_station" onClick={() => navigate('/fuel')}>Log fuel</Btn><Btn kind="second" onClick={() => navigate('/garage/service')}>Log service</Btn></> : got.out || (got.data && !mine) ? <Btn icon="add" onClick={() => open('/garage/add', 'Sign in to add your vehicle', 'directions_car')}>Add your vehicle</Btn> : undefined}>{body()}</TabPage>;
}
function EditSheet({ mine, onClose, onRemove }: { mine: Mine; onClose: () => void; onRemove: () => void }) {
  const [name, setName] = useState(mine.vehicle.nickname || ''); const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await plugSend(`/vehicles/${mine.vehicle.id}`, 'PATCH', { nickname: name.trim() }); changed(); toast('Saved'); onClose(); } catch (err) { toast(errText(err)); setBusy(false); } };
  return <Sheet title="Edit vehicle" onClose={onClose} foot={<Btn busy={busy} onClick={() => { void save(); }}>Save</Btn>}><div className="rp-usual" style={{ marginBottom: 16, justifyContent: 'flex-start', padding: 12 }}><Tile look={CAR} /><b style={{ padding: 0 }}>{carLine(mine.vehicle) || 'My vehicle'}</b></div><Field label="Nickname" value={name} onChange={setName} max={40} /><Btn kind="danger wide" icon="delete" onClick={onRemove}>Remove vehicle</Btn></Sheet>;
}
function RemoveSheet({ mine, onClose }: { mine: Mine; onClose: () => void }) {
  const navigate = useNavigate(); const [busy, setBusy] = useState(false);
  const remove = async () => { setBusy(true); try { await plugSend(`/vehicles/${mine.vehicle.id}`, 'DELETE'); setHasCar(false); changed(); navigate('/me', { replace: true }); toast('Vehicle removed'); } catch (err) { toast(errText(err)); setBusy(false); } };
  return <Sheet title={`Remove ${carName(mine.vehicle)}?`} onClose={onClose} foot={<><Btn kind="second" onClick={onClose}>Keep it</Btn><Btn kind="danger" busy={busy} onClick={() => { void remove(); }}>Remove</Btn></>}><p>Its reminders stop. Your fuel history stays.</p></Sheet>;
}
