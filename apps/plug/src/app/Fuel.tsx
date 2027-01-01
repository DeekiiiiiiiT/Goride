import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { plugSend } from '../api';
import { COPY } from '../mineCopy';
import { enqueue } from '../offline';
import { Line } from './AddVehicle';
import { errText } from './account';
import { setHasCar } from './car';
import { farLabel, money, shownSign } from './country';
import { fuelSpot } from './fuelSpot';
import { NeedsAccount } from './Me';
import { changed } from './mine';
import { scanOdometer } from './odometer';
import { Btn, Face, Failed, Field, Icon, Picture, Round, Screen, Sheet, Tick, Tile, toast, useSheet, Waiting } from './parts';
import { PickBtn } from './photo';
import { oddPrice, scanPump } from './pump';
import { darkPage, fromKm, kmLabel, toKm } from './settings';
import { fuelSigns, gradeName, useNearby, type Seen } from './spots';
import { keep, locate, read, useRoad } from './store';
import { useUnit, useVehicle } from './Vehicle';
import { dayOf, daysTo, jobLook, ours, perLitre, rateLabel, rateOf, typed, type Mine } from './carBook';

type Draft = { key: string; odometer: string; grade: string; paid: string; litres: string; station: { id: string; name: string } | null; /** They said it's none of the ones listed. */ none: boolean };
const KEY = `${COPY}fuel`;
const empty = (): Draft => ({ key: crypto.randomUUID(), odometer: '', grade: '', paid: '', litres: '', station: null, none: false });
const LOOK = { icon: 'fuel-pump', tint: 'red' } as const;
const STOPS = ['Odometer', 'Pump', 'Check'];
const GRADES = ['e10_87', 'e10_90', 'diesel'];
/** As far as the server tells: they may be logging it later. */
const FIND = { show: ['fuel'], open: false, far: 6000, must: [] };
/** Standing at it: the phone's own spot is only so good. */
const HERE = 250;
type Done = { station: string | null; logo?: string | null; amount: number; litres: number; grade: string; km: number | null; rate: number | null; usual: number | null; next: { /** Missing from a server of before this. */ code?: string; every?: number | null; name: string; leftKm: number | null; dueOn: string | null; state: 'late' | 'soon' | 'ok' } | null; later: boolean };
const SAVED = 'plug-fuel-saved';

export function LogFuelScreen() {
  const [params] = useSearchParams(); const navigate = useNavigate(); const got = useVehicle(); const mine = got.data?.vehicle ? got.data as Mine : null; const unit = useUnit(); const { fix, pack, code } = useRoad(); const { cutOff, signedIn } = useAuth();
  const [d, setD] = useState<Draft>(() => ({ ...empty(), ...read<Draft>(KEY) })); const [busy, setBusy] = useState(false); const [reading, setReading] = useState<'odometer' | 'pump' | null>(null); const [error, setError] = useState(''); const [ask, setAsk] = useState(''); const sheet = useSheet<'station'>(); const once = useRef(false);
  const change = (next: Partial<Draft>) => { setD((was) => { const now = { ...was, ...next }; keep(KEY, now); return now; }); setError(''); setAsk(''); };
  // No vehicle on the account: it's added from its papers first, whatever this phone remembers.
  const bare = Boolean(got.data && !got.saved && !got.data.vehicle); useEffect(() => { if (bare) setHasCar(false); }, [bare]);
  useEffect(() => { if (!once.current) { once.current = true; void locate(); } }, []);
  const near = useNearby(code, fix, FIND, pack, 'plug-fuel-near'); const rows = near.rows; const closest = rows?.[0] && rows[0].metres <= HERE + Math.min(150, fix?.accuracy || 0) ? rows[0] : null;
  // Only what they picked themself. Roam's server names the station when it's sure; the one nearest only decides which fuels to offer.
  const station = d.none ? null : d.station; const spot = rows?.find((r) => r.id === (d.none ? undefined : station?.id || closest?.id));
  const gps = useRef<ReturnType<typeof fuelSpot> | null>(null); const listening = Boolean(mine);
  useEffect(() => { if (!listening) return undefined; const g = fuelSpot(); gps.current = g; return () => { g.stop(); gps.current = null; }; }, [listening]);
  const last = mine?.vehicle.odometer ?? null; const km = typed(d.odometer) == null ? null : toKm(typed(d.odometer)!, unit);
  const step = Math.min(3, Math.max(1, Math.floor(Number(params.get('step')) || 1)));
  const grades = useMemo(() => { const priced = spot ? fuelSigns(spot).map((s) => s.grade) : []; return [...new Set([...(priced.length ? priced : GRADES)])]; }, [spot]);
  const grade = d.grade && grades.includes(d.grade) ? d.grade : (mine?.vehicle.pump && grades.includes(mine.vehicle.pump) ? mine.vehicle.pump : mine?.fills.find((f) => f.grade && grades.includes(f.grade))?.grade || '');
  useEffect(() => { if (step >= 2 && listening) gps.current?.numbersOpen(); }, [step, listening]);
  const paid = typed(d.paid), litres = typed(d.litres);
  // A photo still being read is forgotten once they've moved on: it never moves the page or changes a number under them.
  const turn = useRef(0); const forget = () => { turn.current += 1; if (reading === 'odometer') gps.current?.photoGone(); setReading(null); };
  const type = (next: Partial<Draft>) => { forget(); change(next); }; useEffect(() => () => { turn.current += 1; }, []);
  const go = (to: number, replace = false) => { forget(); setError(''); setAsk(''); navigate(`/fuel?step=${to}`, { replace }); };
  const close = () => { forget(); if (d.odometer || d.paid || d.litres) toast('Kept for later'); if (step === 1 && Number(window.history.state?.idx) > 0) navigate(-1); else navigate('/home', { replace: true }); };
  const camera = Boolean(mine) && step < 3;
  useEffect(() => (camera ? darkPage() : undefined), [camera]);
  // The phone's own Back changes the step too, so a photo is forgotten here as well. Nothing can read one with no signal: they type, and Back from there leaves.
  const was = useRef(step);
  useEffect(() => { const from = was.current; was.current = step; if (from !== step) forget(); if (camera && !navigator.onLine) { if (from === 3) close(); else { toast('No signal. Type the numbers'); navigate('/fuel?step=3', { replace: true }); } } }, [camera, step]); // eslint-disable-line react-hooks/exhaustive-deps -- forget and close are new on every draw; this runs only when the step changes
  const back = () => { forget(); if (step === 1 || !navigator.onLine) close(); else if (Number(window.history.state?.idx) > 0) navigate(-1); else go(step - 1, true); };
  const scanOdo = async (file: File) => {
    const mineNow = turn.current += 1; setReading('odometer'); setError(''); gps.current?.photoTaken();
    const r = await scanOdometer(file); if (mineNow !== turn.current) return;
    setReading(null);
    if (r.reading != null) { change({ odometer: String(r.reading) }); if (step === 1) go(2); return; }
    gps.current?.photoGone();
    if (step === 1 && r.again) { setError("We couldn't read it. Try again or type it"); return; }
    toast(r.why); if (step === 1) go(2);
  };
  const scanThePump = async (file: File) => {
    const mineNow = turn.current += 1; setReading('pump'); setError('');
    const r = await scanPump(file, code); if (mineNow !== turn.current) return;
    setReading(null);
    if (r.again) { if (step === 2) setError(r.why!); else toast(r.why!); return; }
    // A photo with nothing read leaves what was there alone. One that was read replaces both, so old and new never mix.
    if (r.amount != null || r.litres != null) change({ paid: r.amount == null ? '' : r.amount.toLocaleString('en-US', { maximumFractionDigits: 2 }), litres: r.litres == null ? '' : r.litres.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 3 }) });
    if (r.why) toast(r.why); if (step === 2) go(3);
  };
  const save = async () => {
    if (!mine) return; forget();
    if (km == null || !km) { setError('Type the odometer'); return; }
    if (last != null && km < last) { setError(`That's less than your last odometer, ${kmLabel(last, unit)}`); return; }
    if (paid == null || paid <= 0) { setError('Type what you paid'); return; }
    if (litres == null || litres <= 0) { setError('Type the litres'); return; }
    if (!grade) { setError('Choose the fuel'); return; }
    const odd = [last != null && km > last + 1500 ? `That's ${kmLabel(km - last, unit)} since last time` : '', oddPrice(paid, litres, pack?.fuel) ? 'Check the amount and litres' : litres > 200 ? `That's ${litres} litres` : ''].filter(Boolean);
    if (odd.length && !ask) { setAsk(odd.join('. ')); return; }
    setBusy(true); setError('');
    const job = { vehicleId: mine.vehicle.id, clientId: d.key, odometer: km, amount: paid, litres, grade, stationId: station?.id, filledAt: new Date().toISOString(), confirmed: Boolean(ask), ...(d.none ? { stationNone: true } : {}), gpsLog: gps.current?.log() };
    const rates = [...perLitre(mine.fills).values()], since = last != null ? km - last : null;
    const done = (later: boolean, server?: { station: string | null; previousOdometer: number | null; nextService: Done['next'] }) => {
      const prev = server ? server.previousOdometer : last, run = mine.fills.length && prev != null && km > prev ? km - prev : null;
      sessionStorage.setItem(SAVED, JSON.stringify({ station: (server ? server.station : station?.name) || null, logo: rows?.find((r) => r.name === (server ? server.station : station?.name))?.logo || null, amount: paid, litres, grade, km: later ? (mine.fills.length ? since : null) : run, rate: run ? run / litres : null, usual: rateOf(rates), next: server?.nextService || null, later } satisfies Done));
      keep(KEY, null); changed(); navigate('/fuel/saved', { replace: true });
    };
    if (!navigator.onLine || cutOff || !signedIn) { enqueue('/fuel-logs', job); done(true); return; }
    try { done(false, await plugSend('/fuel-logs', 'POST', job)); } catch (err) {
      const said = err as { status?: number; body?: { issues?: { severity: string; message: string }[] } }; const issue = said.body?.issues?.[0];
      if (!said.status) { enqueue('/fuel-logs', job); done(true); return; }
      if (issue && !said.body!.issues!.some((i) => i.severity === 'block')) setAsk(issue.message.replace(/\.$/, '')); else setError(errText(err));
      setBusy(false);
    }
  };

  if (!mine) return bare ? <Navigate to="/garage/add?then=fuel" replace /> : <Screen name="log-fuel" title="Log fuel" back="/home" ready={got.out || got.failed || Boolean(got.saved)}>{got.out ? <NeedsAccount at="/fuel" title="Sign in to log fuel" icon="local_gas_station" /> : got.failed || got.saved ? <Failed title="Couldn't load your vehicle" again={got.again} /> : <Waiting label="Loading your vehicle" />}</Screen>;
  if (step < 3) { const pump = step === 2; return (
    <div className="rp-screen rp-cam" data-plug-screen={`log-fuel-${step}`} data-filled="1">
      <header className="rp-top"><Round icon={pump ? 'arrow_back' : 'close'} label={pump ? 'Go back' : 'Close'} onClick={back} /><h1>Log fuel</h1>{pump ? <Round icon="close" label="Close" onClick={close} /> : null}</header><Line at={step} stops={STOPS} dark />
      <main className="rp-body plain">
        {pump ? <div className={`rp-pumpframe ${reading ? 'busy' : ''}`}><span aria-hidden="true"><i /><i /><i /><i /><b>6244</b><b>35.0</b></span><p role="status">{reading ? 'Reading it…' : 'The pump or the receipt'}</p></div>
          : <><div className={`rp-frame ${reading ? 'busy' : ''}`}><b aria-hidden="true">{last == null ? '00 000' : fromKm(last, unit).toLocaleString('en-US').replace(/,/g, ' ')}</b></div><p role="status">{reading ? 'Reading it…' : 'Fit the numbers in the frame'}</p></>}
        {error ? <p role="alert" className="rp-camerror"><Icon name="error" />{error}</p> : null}
        <PickBtn icon="photo_camera" kind="shutter" label={pump ? 'Take a photo of the pump' : 'Take a photo of the odometer'} camera busy={Boolean(reading)} onFile={(file) => { void (pump ? scanThePump : scanOdo)(file); }} />
        <Btn kind="second wide" icon="keyboard" onClick={() => { if (!pump) gps.current?.photoGone(); go(step + 1); }}>Type it instead</Btn></main>
    </div>
  ); }
  const since = km != null && last != null && km >= last ? `+${kmLabel(km - last, unit)}` : null;
  return (
    <Screen name="log-fuel-3" title="Log fuel" back={back} right={<Round icon="close" label="Close" onClick={close} />} under={<Line at={3} stops={STOPS} />} foot={<Btn busy={busy} onClick={() => { void save(); }}>{ask ? 'Yes, save it' : 'Save'}</Btn>}>
      <section className="rp-card rp-ticket rp-fillcard" aria-label="Your numbers">
        <div className="top"><div className="rp-odo"><label><input inputMode="numeric" autoComplete="off" aria-label="Odometer" maxLength={9} placeholder="Odometer" style={{ width: d.odometer ? `${Number(d.odometer).toLocaleString('en-US').length * 0.55 + 0.2}em` : undefined }} value={d.odometer === '' ? '' : Number(d.odometer).toLocaleString('en-US')} onChange={(e) => type({ odometer: e.target.value.replace(/\D/g, '').slice(0, 7) })} />{d.odometer ? <span>{unit}</span> : null}</label>{since ? <span className="since">{since}</span> : null}<PickBtn icon="photo_camera" kind="round" label={d.odometer ? 'Scan the odometer again' : 'Scan the odometer'} camera busy={Boolean(reading)} onFile={(file) => { void scanOdo(file); }} /></div></div>
        <div className="cut" />
        <div className="low"><div className="head"><h2>Pump or receipt</h2><PickBtn icon="photo_camera" kind="round" label={d.paid || d.litres ? 'Scan the pump again' : 'Scan the pump'} camera busy={Boolean(reading)} onFile={(file) => { void scanThePump(file); }} /></div>
          <div className="rp-grid2"><Field label="You paid" prefix={shownSign(pack?.money.sign)} mode="decimal" value={d.paid} onChange={(v) => type({ paid: v })} max={12} /><Field label="Litres" mode="decimal" value={d.litres} onChange={(v) => type({ litres: v })} max={8} /></div>
          {reading ? <p className="rp-sub" role="status">Reading it…</p> : paid && litres ? <p className="rp-sub" role="status">{money(paid / litres, pack, true)} a litre</p> : null}</div>
      </section>
      {error ? <p role="alert" className="rp-error"><Icon name="error" />{error}</p> : null}{ask ? <p role="alert" className="rp-error warn"><Icon name="error" />{ask}. If that's right, tap again</p> : null}
      <h2 className="rp-set">Fuel</h2>
      <div className="rp-grid3" role="radiogroup" aria-label="Fuel">{grades.map((g) => <button key={g} type="button" role="radio" aria-checked={grade === g} className={`rp-pick rp-grade g${gradeName(g)}`} onClick={() => change({ grade: g })}>{gradeName(g)}{grade === g ? <Tick /> : null}</button>)}</div>
      <div className="rp-card rp-drive" style={{ marginTop: 16 }}><Face look={LOOK} logo={station && spot?.logo} /><span className="mid"><b className="rp-name">{station?.name || 'Station'}</b><span className="rp-sub">{station ? (spot && spot.metres <= HERE + 150 ? "You're here" : spot ? farLabel(spot.metres, unit) : null) : d.none ? 'Not listed' : "Added when we're sure"}</span></span><Btn kind="second small" label="Change station" onClick={() => sheet.show('station')}>{station ? 'Change' : 'Choose'}</Btn></div>
      {sheet.open ? <StationSheet rows={rows} failed={near.failed || !fix} unit={unit} now={station?.id || null} onClose={sheet.close} onPick={(s) => { change(s ? { station: { id: s.id, name: s.name }, none: false } : { station: null, none: true }); sheet.close(); }} /> : null}
    </Screen>
  );
}
function StationSheet({ rows, failed, unit, now, onPick, onClose }: { rows: Seen[] | null; failed: boolean; unit: 'km' | 'mi'; now: string | null; onPick: (s: Seen | null) => void; onClose: () => void }) {
  const [q, setQ] = useState(''); const low = q.trim().toLowerCase(); const shown = (rows || []).filter((r) => !low || `${r.name} ${r.address || ''}`.toLowerCase().includes(low)).slice(0, 30);
  return <Sheet title="Where did you fill up?" onClose={onClose}>
    {rows?.length ? <Field label="Station" value={q} onChange={setQ} mode="search" placeholder="Name or road" /> : null}
    {!rows && !failed ? <Waiting rows={3} label="Loading stations" /> : !rows?.length ? <p style={{ marginBottom: 12 }}>We can't see stations near you right now.</p> : null}
    <div className="rp-list">{shown.map((r) => <button key={r.id} type="button" className="rp-row" aria-pressed={now === r.id} onClick={() => onPick(r)}><Face look={LOOK} logo={r.logo} /><span className="mid"><span className="rp-name">{r.name}</span>{r.address ? <span className="rp-sub">{r.address}</span> : null}</span><span className="rp-far">{farLabel(r.metres, unit)}</span></button>)}</div>
    <div style={{ marginTop: 12 }}><Btn kind="second wide" onClick={() => onPick(null)}>It's not listed</Btn></div>
  </Sheet>;
}

/** "12 days", "1 day", "Today". */
const daysWords = (n: number) => (n === 0 ? 'Today' : `${Math.abs(n)} ${Math.abs(n) === 1 ? 'day' : 'days'}`);
export function FuelSavedScreen() {
  const navigate = useNavigate(); const unit = useUnit(); const { pack } = useRoad(); let s: Done | null = null;
  try { s = JSON.parse(sessionStorage.getItem(SAVED) || 'null'); } catch { /* opened by its address */ }
  if (!s) return <Navigate to="/garage" replace />;
  const done = () => navigate('/garage', { replace: true }), plan = () => navigate('/garage/plan', { replace: true });
  const next = s.next, left = next?.leftKm ?? null, job = next ? ours(next.name) : '', days = next?.dueOn ? daysTo(next.dueOn, dayOf()) : null, over = left != null && left < 0;
  // The same choice the service plan makes: kilometres over, then days late, then whichever comes first.
  const late = over || (days != null && days < 0), byDay = !over && days != null && (days < 0 || (left != null && next?.state === 'soon' && days <= 14 && left > Math.min(500, (next.every ?? 0) / 5))), big = left != null || byDay;
  const better = s.rate && s.usual ? s.rate - s.usual : null;
  const usual = better == null ? null : <span className={`usual ${better < -0.05 ? 'less' : ''}`}>{Math.abs(better) >= 0.05 ? <Icon name={better > 0 ? 'arrow_upward' : 'arrow_downward'} /> : null}Usual {rateLabel(s.usual!, unit)}</span>;
  // How far along the road the car is: the nearer the service, the nearer the last stop.
  const along = late ? 78 : byDay ? 74 : left == null ? 60 : Math.min(74, Math.max(4, next?.every ? (1 - left / next.every) * 78 : 60));
  return (
    <div className="rp-screen" data-plug-screen="fuel-saved" data-filled="1">
      <header className="rp-top bare"><h1 className="sr">Fuel saved</h1><Round icon="close" label="Close" kind="edge" onClick={done} /></header>
      <main className="rp-body plain rp-savedfuel">
        {next && big ? <button type="button" className={`big ${late ? 'late' : ''}`} onClick={plan}>
          <span className="road" aria-hidden="true"><i style={{ left: `${along}%` }}><RedCar /></i><u><Picture icon={jobLook(next.code || '').icon} /></u></span>
          <b>{byDay ? daysWords(days!) : kmLabel(Math.abs(left!), unit)}</b><span className="to">{late ? 'late for' : byDay && days === 0 ? '' : 'to'} {job}<Icon name="chevron_right" /></span></button>
          : s.rate ? <section className="big"><b>{rateLabel(s.rate, unit)}</b><span className="to">{unit} per litre</span>{usual}</section> : null}
        <div className="rp-grid2">
          {s.rate && big ? <div className="rp-card"><b>{rateLabel(s.rate, unit)}</b><small>{unit} per litre</small>{usual}</div> : null}
          {s.km ? <div className="rp-card"><b>{kmLabel(s.km, unit)}</b><small>since last fill</small></div> : null}
          {next && days != null && !big ? <button type="button" className="rp-card" onClick={plan}><b>{daysWords(days)}</b><small>{days === 0 ? '' : 'to'} {job}</small></button> : null}
        </div>
        {!s.rate && !s.later && !s.km ? <p className="rp-card rp-drive"><Tile look={LOOK} /><span>Log your next fill to see your {unit} per litre.</span></p> : null}
        <article className="rp-card slip"><Face look={LOOK} logo={s.logo} /><span className="mid"><span className="rp-name">{s.station || 'Fuel'}</span><span className="rp-sub">{s.litres.toFixed(1)} L of {gradeName(s.grade)}</span></span><b>{money(s.amount, pack)}</b><span className="ok"><Icon name="check" /></span></article>
        {s.later ? <p className="rp-card rp-drive" role="status"><Icon name="cloud_off" /><span>No signal. It will send by itself</span></p> : null}
      </main>
      <footer className="rp-foot" style={{ background: 'none', border: 0 }}><Btn onClick={done}>Done</Btn></footer>
    </div>
  );
}
const RedCar = () => <svg viewBox="0 0 46 24" width="46" height="24" fill="none"><path d="M7 14L11.5 5.5C12.3 4 13.8 3 15.5 3H28.5C30.4 3 32.1 4.1 32.9 5.8L36 12H40.5C42.4 12 44 13.6 44 15.5V17.5C44 18.6 43.1 19.5 42 19.5H3.5C2.7 19.5 2 18.8 2 18V16.5C2 15.1 3.1 14 4.5 14Z" fill="#e11d48" /><path d="M13 6H27.5C28.8 6 29.9 6.7 30.5 7.8L32.5 11.5H10.5Z" fill="#ffe4e7" />{[12.5, 33.5].map((x) => <circle key={x} cx={x} cy="19.5" r="3.5" fill="#0d1b33" stroke="#fff" strokeWidth="1.5" />)}</svg>;
