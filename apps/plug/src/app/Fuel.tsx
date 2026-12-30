import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { plugSend } from '../api';
import { COPY } from '../mineCopy';
import { enqueue } from '../offline';
import { Line, OdoBox } from './AddVehicle';
import { errText } from './account';
import { setHasCar } from './car';
import { farLabel, money } from './country';
import { fuelSpot } from './fuelSpot';
import { NeedsAccount } from './Me';
import { changed } from './mine';
import { scanOdometer } from './odometer';
import { Btn, Failed, Field, Icon, Round, Screen, Sheet, Tick, Tile, toast, useSheet, Waiting } from './parts';
import { PickBtn } from './photo';
import { darkPage, fromKm, kmLabel, toKm } from './settings';
import { fuelSigns, gradeName, useNearby, type Seen } from './spots';
import { keep, locate, read, useRoad } from './store';
import { useUnit, useVehicle } from './Vehicle';
import { dayLabel, dayOf, dueChip, ours, perLitre, rateLabel, rateOf, typed, type Due, type Mine } from './carBook';

type Draft = { key: string; odometer: string; grade: string; paid: string; litres: string; station: { id: string; name: string } | null; /** They said it's none of the ones listed. */ none: boolean };
const KEY = `${COPY}fuel`;
const empty = (): Draft => ({ key: crypto.randomUUID(), odometer: '', grade: '', paid: '', litres: '', station: null, none: false });
const LOOK = { icon: 'fuel-pump', tint: 'red' } as const;
const STOPS = ['Odometer', 'Check', 'Fuel'];
const GRADES = ['e10_87', 'e10_90', 'diesel'];
const FIND = { show: ['fuel'], open: false, far: 0, must: [] };
/** Standing at it: the phone's own spot is only so good. */
const HERE = 250;
type Done = { station: string | null; amount: number; litres: number; grade: string; km: number | null; rate: number | null; usual: number | null; next: Pick<Due, 'name' | 'leftKm' | 'dueOn' | 'state'> | null; later: boolean };
const SAVED = 'plug-fuel-saved';

export function LogFuelScreen() {
  const [params] = useSearchParams(); const navigate = useNavigate(); const got = useVehicle(); const mine = got.data?.vehicle ? got.data as Mine : null; const unit = useUnit(); const { fix, pack, code } = useRoad(); const { cutOff, signedIn } = useAuth();
  const [d, setD] = useState<Draft>(() => ({ ...empty(), ...read<Draft>(KEY) })); const [photo, setPhoto] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [ask, setAsk] = useState(''); const sheet = useSheet<'station'>(); const once = useRef(false);
  const change = (next: Partial<Draft>) => { setD((was) => { const now = { ...was, ...next }; keep(KEY, now); return now; }); setError(''); setAsk(''); };
  // No vehicle on the account: it's added from its papers first, whatever this phone remembers.
  const bare = Boolean(got.data && !got.saved && !got.data.vehicle); useEffect(() => { if (bare) setHasCar(false); }, [bare]);
  useEffect(() => { if (!once.current) { once.current = true; void locate(); } }, []);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);
  const near = useNearby(code, fix, FIND, pack, 'plug-fuel-near'); const rows = near.rows; const closest = rows?.[0] && rows[0].metres <= HERE + Math.min(150, fix?.accuracy || 0) ? rows[0] : null;
  // Only what they picked themself. Roam's server names the station when it's sure; the one nearest only decides which fuels to offer.
  const station = d.none ? null : d.station; const spot = rows?.find((r) => r.id === (d.none ? undefined : station?.id || closest?.id));
  const gps = useRef<ReturnType<typeof fuelSpot> | null>(null); const listening = Boolean(mine);
  useEffect(() => { if (!listening) return undefined; const g = fuelSpot(); gps.current = g; return () => { g.stop(); gps.current = null; }; }, [listening]);
  const last = mine?.vehicle.odometer ?? null; const km = typed(d.odometer) == null ? null : toKm(typed(d.odometer)!, unit);
  const asked = Number(params.get('step')) || 1; const step = asked > 1 && km != null ? Math.min(3, asked) : asked > 1 ? 2 : 1;
  const grades = useMemo(() => { const priced = spot ? fuelSigns(spot).map((s) => s.grade) : []; return [...new Set([...(priced.length ? priced : GRADES)])]; }, [spot]);
  const grade = d.grade && grades.includes(d.grade) ? d.grade : (mine?.vehicle.grade && grades.includes(mine.vehicle.grade) ? mine.vehicle.grade : mine?.fills.find((f) => f.grade && grades.includes(f.grade))?.grade || '');
  useEffect(() => { if (step === 3 && listening) gps.current?.numbersOpen(); }, [step, listening]);
  const paid = typed(d.paid), litres = typed(d.litres);
  const go = (to: number, replace = false) => { setError(''); setAsk(''); navigate(`/fuel?step=${to}`, { replace }); };
  const close = () => { if (d.odometer || d.paid) toast('Kept for later'); if (step === 1 && Number(window.history.state?.idx) > 0) navigate(-1); else navigate('/home', { replace: true }); };
  const camera = Boolean(mine) && step === 1;
  useEffect(() => (camera ? darkPage() : undefined), [camera]);
  const back = () => { if (step === 1) close(); else if (Number(window.history.state?.idx) > 0) navigate(-1); else go(step - 1, true); };
  const scan = async (file: File) => {
    setBusy(true); setPhoto(URL.createObjectURL(file)); gps.current?.photoTaken();
    const r = await scanOdometer(file); setBusy(false);
    change({ odometer: r.reading == null ? '' : String(r.reading) }); if (r.reading == null) toast(r.why); go(2);
  };
  const next = () => {
    if (km == null || !km) { setError('Type the number'); return; }
    if (last != null && km < last) { setError(`That's less than your last one, ${kmLabel(last, unit)}`); return; }
    if (last != null && km > last + 1500 && !ask) { setAsk(`That's ${kmLabel(km - last, unit)} since last time`); return; }
    go(3);
  };
  const save = async () => {
    if (!mine || km == null) return;
    if (!grade) { setError('Choose the fuel'); return; }
    if (paid == null || paid <= 0) { setError('Type what you paid'); return; }
    if (litres == null || litres <= 0) { setError('Type the litres'); return; }
    if (litres > 200 && !ask) { setAsk(`That's ${litres} litres`); return; }
    setBusy(true); setError('');
    const job = { vehicleId: mine.vehicle.id, clientId: d.key, odometer: km, amount: paid, litres, grade, stationId: station?.id, filledAt: new Date().toISOString(), confirmed: Boolean(ask) || (last != null && km > last + 1500), ...(d.none ? { stationNone: true } : {}), gpsLog: gps.current?.log() };
    const rates = [...perLitre(mine.fills).values()], since = last != null ? km - last : null;
    const done = (later: boolean, server?: { station: string | null; previousOdometer: number | null; nextService: Done['next'] }) => {
      const prev = server ? server.previousOdometer : last, run = mine.fills.length && prev != null && km > prev ? km - prev : null;
      sessionStorage.setItem(SAVED, JSON.stringify({ station: (server ? server.station : station?.name) || null, amount: paid, litres, grade, km: later ? (mine.fills.length ? since : null) : run, rate: run ? run / litres : null, usual: rateOf(rates), next: server?.nextService || null, later } satisfies Done));
      keep(KEY, null); changed(); navigate('/fuel/saved', { replace: true });
    };
    if (!navigator.onLine || cutOff || !signedIn) { enqueue('/fuel-logs', job); done(true); return; }
    try { done(false, await plugSend('/fuel-logs', 'POST', job)); } catch (err) {
      const said = err as { status?: number; body?: { issues?: { severity: string; message: string }[] } }; const issue = said.body?.issues?.[0];
      if (!said.status) { enqueue('/fuel-logs', job); done(true); return; }
      if (issue && !said.body!.issues!.some((i) => i.severity === 'block')) setAsk(issue.message); else setError(errText(err));
      setBusy(false);
    }
  };
  const bad = <>{error ? <p role="alert" className="rp-error"><Icon name="error" />{error}</p> : null}{ask ? <p role="alert" className="rp-error warn"><Icon name="error" />{ask}. If that's right, tap again</p> : null}</>;

  if (!mine) return bare ? <Navigate to="/garage/add?then=fuel" replace /> : <Screen name="log-fuel" title="Log fuel" back="/home" ready={got.out || got.failed || Boolean(got.saved)}>{got.out ? <NeedsAccount at="/fuel" title="Sign in to log fuel" icon="local_gas_station" /> : got.failed || got.saved ? <Failed title="Couldn't load your vehicle" again={got.again} /> : <Waiting label="Loading your vehicle" />}</Screen>;
  if (step === 1) return (
    <div className="rp-screen rp-cam" data-plug-screen="log-fuel-1" data-filled="1">
      <header className="rp-top"><Round icon="close" label="Close" onClick={close} /><h1>Log fuel</h1></header><Line at={1} stops={STOPS} dark />
      <main className="rp-body plain"><div className={`rp-frame ${busy ? 'busy' : ''}`}><b aria-hidden="true">{last == null ? '00 000' : fromKm(last, unit).toLocaleString('en-US').replace(/,/g, ' ')}</b></div><p role="status">{busy ? 'Reading it…' : 'Fit the numbers in the frame'}</p>
        <PickBtn icon="photo_camera" kind="shutter" label="Take a photo of the odometer" camera busy={busy} onFile={(file) => { void scan(file); }} />
        <Btn kind="second wide" icon="keyboard" onClick={() => { setPhoto(null); gps.current?.photoGone(); go(2); }}>Type it instead</Btn></main>
    </div>
  );
  if (step === 2) return (
    <Screen name="log-fuel-2" title="Log fuel" back={back} right={<Round icon="close" label="Close" onClick={close} />} under={<Line at={2} stops={STOPS} />} foot={<Btn onClick={next}>{ask ? "Yes, that's right" : 'Yes, next'}</Btn>}>
      <h2 className="rp-ask">{photo && d.odometer ? 'Is this right?' : "What's on the odometer?"}</h2>
      {photo ? <div className="rp-hero" style={{ height: 120 }}><img src={photo} alt="Your odometer" /></div> : null}
      <OdoBox value={d.odometer} unit={unit} onChange={(odometer) => change({ odometer })} /><div style={{ marginTop: 12 }}>{bad}</div>
      {last != null ? <div className="rp-card rp-since"><b>{km != null && km >= last ? `+${kmLabel(km - last, unit)}` : 'Since last time'}</b><i aria-hidden="true" /><div><span><strong>{kmLabel(last, unit)}</strong><small>{mine.fills[0] ? dayLabel(dayOf(mine.fills[0].created_at)) : 'Last time'}</small></span><span><strong>{km == null ? '–' : kmLabel(km, unit)}</strong><small>Today</small></span></div></div> : null}
      <div style={{ marginTop: 12 }}><PickBtn icon="photo_camera" kind="second wide" label={photo ? 'Scan again' : 'Scan it'} camera busy={busy} onFile={(file) => { void scan(file); }}>{busy ? 'Reading it…' : photo ? 'Scan again' : 'Scan it'}</PickBtn></div>
    </Screen>
  );
  return (
    <Screen name="log-fuel-3" title="Log fuel" back={back} right={<Round icon="close" label="Close" onClick={close} />} under={<Line at={3} stops={STOPS} />} foot={<Btn busy={busy} onClick={() => { void save(); }}>{ask ? "Yes, save it" : 'Save'}</Btn>}>
      <div className="rp-card rp-drive"><Tile look={LOOK} /><span className="mid"><b className="rp-name">{station?.name || 'Station'}</b><span className="rp-sub">{station ? (spot && spot.metres <= HERE + 150 ? "You're here" : spot ? farLabel(spot.metres, unit) : null) : d.none ? 'Not listed' : "Added when we're sure"}</span></span><Btn kind="second small" label="Change station" onClick={() => sheet.show('station')}>{station ? 'Change' : 'Choose'}</Btn></div>
      <h2 className="rp-set">Fuel</h2>
      <div className="rp-grid3" role="radiogroup" aria-label="Fuel">{grades.map((g) => <button key={g} type="button" role="radio" aria-checked={grade === g} className={`rp-pick rp-grade g${gradeName(g)}`} onClick={() => change({ grade: g })}>{gradeName(g)}{grade === g ? <Tick /> : null}</button>)}</div>
      <div className="rp-grid2" style={{ marginTop: 16 }}><Field label="You paid" prefix={pack?.money.sign} mode="decimal" value={d.paid} onChange={(v) => change({ paid: v })} max={12} /><Field label="Litres" mode="decimal" value={d.litres} onChange={(v) => change({ litres: v })} max={8} /></div>
      {paid && litres ? <p className="rp-card rp-perlitre" role="status">{money(paid / litres, pack, true)} a litre</p> : null}
      <div style={{ marginTop: 12 }}>{bad}</div>
      {sheet.open ? <StationSheet rows={rows} failed={near.failed || !fix} unit={unit} now={station?.id || null} onClose={sheet.close} onPick={(s) => { change(s ? { station: { id: s.id, name: s.name }, none: false } : { station: null, none: true }); sheet.close(); }} /> : null}
    </Screen>
  );
}
function StationSheet({ rows, failed, unit, now, onPick, onClose }: { rows: Seen[] | null; failed: boolean; unit: 'km' | 'mi'; now: string | null; onPick: (s: Seen | null) => void; onClose: () => void }) {
  const [q, setQ] = useState(''); const low = q.trim().toLowerCase(); const shown = (rows || []).filter((r) => !low || `${r.name} ${r.address || ''}`.toLowerCase().includes(low)).slice(0, 30);
  return <Sheet title="Where did you fill up?" onClose={onClose}>
    {rows?.length ? <Field label="Station" value={q} onChange={setQ} mode="search" placeholder="Name or road" /> : null}
    {!rows && !failed ? <Waiting rows={3} label="Loading stations" /> : !rows?.length ? <p style={{ marginBottom: 12 }}>We can't see stations near you right now.</p> : null}
    <div className="rp-list">{shown.map((r) => <button key={r.id} type="button" className="rp-row" aria-pressed={now === r.id} onClick={() => onPick(r)}><Tile look={LOOK} /><span className="mid"><span className="rp-name">{r.name}</span>{r.address ? <span className="rp-sub">{r.address}</span> : null}</span><span className="rp-far">{farLabel(r.metres, unit)}</span></button>)}</div>
    <div style={{ marginTop: 12 }}><Btn kind="second wide" onClick={() => onPick(null)}>It's not listed</Btn></div>
  </Sheet>;
}

export function FuelSavedScreen() {
  const navigate = useNavigate(); const unit = useUnit(); const { pack } = useRoad(); let s: Done | null = null;
  try { s = JSON.parse(sessionStorage.getItem(SAVED) || 'null'); } catch { /* opened by its address */ }
  if (!s) return <Navigate to="/garage" replace />;
  const better = s.rate && s.usual ? s.rate - s.usual : null; const done = () => navigate('/garage', { replace: true }); const next = s.next ? dueChip({ ...s.next, code: '', km: null, months: null, lastOn: null, lastKm: null, dueKm: null, leftDays: s.next.dueOn ? Math.round((Date.parse(s.next.dueOn) - Date.parse(dayOf())) / 86_400_000) : null }, unit) : null;
  return (
    <div className="rp-screen" data-plug-screen="fuel-saved" data-filled="1">
      <header className="rp-top bare"><h1 className="sr">Fuel saved</h1><Round icon="close" label="Close" kind="soft" onClick={done} /></header>
      <main className="rp-body plain" style={{ justifyContent: 'center' }}>
        <article className="rp-card rp-ticket" style={{ '--c1': 'var(--app-primary)', '--c2': 'var(--app-primary)', flex: 'none' } as React.CSSProperties}><header><Tile look={LOOK} size="s28" /><span style={{ flex: 1 }}>{s.station || 'Fuel'}</span><span className="rp-okmark"><Icon name="check" /></span></header>
          <div style={{ textAlign: 'center', padding: '22px 16px 10px' }}><b className="rp-huge">{money(s.amount, pack)}</b><p className="rp-sub" style={{ justifyContent: 'center' }}>{s.litres.toFixed(1)} L of {gradeName(s.grade)}</p></div>
          {s.km ? <><div className="cut" /><div className="rp-two">{s.rate ? <span><b>{rateLabel(s.rate, unit)}</b><small>{unit} per litre</small></span> : null}<span><b>{kmLabel(s.km, unit)}</b><small>since last fill</small></span></div></> : <div style={{ height: 12 }} />}
        </article>
        {s.later ? <p className="rp-card rp-drive" role="status" style={{ flex: 'none' }}><Icon name="cloud_off" /><span>No signal. It will send by itself</span></p> : null}
        {better != null && Math.abs(better) >= 0.1 ? <p className="rp-card rp-drive" style={{ flex: 'none' }}><span className={`rp-chip ${better > 0 ? 'good' : 'wait'}`} style={{ padding: 8, fontSize: 18 }}><Icon name={better > 0 ? 'arrow_upward' : 'arrow_downward'} /></span><span>{better > 0 ? 'Better' : 'Less'} than your usual {rateLabel(s.usual!, unit)}</span></p> : null}
        {s.next && next ? <button type="button" className="rp-card rp-alert" style={{ flex: 'none' }} onClick={() => navigate('/garage/plan', { replace: true })}><Tile look={{ icon: 'wrench', tint: 'slate' }} /><span className="mid"><span className="rp-name">{ours(s.next.name)}</span></span><span className={`rp-chip ${next.kind}`}>{next.text}</span></button> : null}
      </main>
      <footer className="rp-foot" style={{ background: 'none', border: 0 }}><Btn onClick={done}>Done</Btn></footer>
    </div>
  );
}
