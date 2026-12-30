import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { plugSend, plugSendForm } from '../api';
import { COPY } from '../mineCopy';
import { errText, NO_SIGNAL } from './account';
import { setHasCar, useHasCar } from './car';
import { fuelDone, fuelNext, isFuelNext, showCar } from './homeStore';
import { NeedsAccount } from './Me';
import { changed } from './mine';
import { LabelStep, type Why } from './Label';
import { Btn, Field, Icon, Round, Say, Screen, Tile, toast } from './parts';
import { paperFile, PickBtn } from './photo';
import { scanOdometer } from './odometer';
import { toKm } from './settings';
import { keep, read, useRoad } from './store';
import { dayLabel, dayOf, daysTo, PAPER, typed } from './carBook';

type Paper = 'fitness' | 'registration';
type Fields = { plate: string; make: string; model: string; year: string; color: string; chassis: string; ends: string };
type Scan = { id: string; fields: Fields; check: string[]; at: number };
type Car = { make: string; model: string; year: number; plate: string; fuel: string; fitness_ends: string; registration_ends: string };
/** Kept on the phone until the vehicle is added, so a lost signal or a closed app never means starting over. Signing out clears it. */
type Draft = { key: string; fitness: Scan | null; registration: Scan | null; tries: Record<Paper, number>; car: Car | null; /** The one car the papers can be. Nobody is asked to choose. */ found: string | null; /** The papers don't say the same plate. */ plates: Record<Paper, string> | null; plateOn: Paper | null; /** The ID label, or why there isn't one. */ label: { id: string; at: number } | { why: Why } | null; odometer: string; nickname: string };
const KEY = `${COPY}add`;
const empty = (): Draft => ({ key: crypto.randomUUID(), fitness: null, registration: null, tries: { fitness: 0, registration: 0 }, car: null, found: null, plates: null, plateOn: null, label: null, odometer: '', nickname: '' });
const NONE: Fields = { plate: '', make: '', model: '', year: '', color: '', chassis: '', ends: '' };
/** The server forgets a scan after a day. */
const fresh = <T extends { at: number }>(s: T | null) => (s && Date.now() - s.at < 23 * 3600_000 ? s : null);
const NO_CAR = { car: null, found: null, plates: null, plateOn: null };
const load = (): Draft => { const d = { ...empty(), ...read<Draft>(KEY) }; const fitness = fresh(d.fitness), registration = fresh(d.registration), label = d.label && 'id' in d.label ? fresh(d.label) : d.label; return { ...d, fitness, registration, label, ...(fitness && registration ? {} : NO_CAR) }; };

const STOPS = ['Fitness', 'Registration', 'ID label', 'Odometer'];
export const Line = ({ at, stops, dark }: { at: number; stops: string[]; dark?: boolean }) => <ol className={`rp-line4 ${dark ? 'dark' : ''}`} aria-label={`Step ${at} of ${stops.length}: ${stops[at - 1]}`}>{stops.map((words, n) => <li key={words} className={n + 1 < at ? 'done' : n + 1 === at ? 'now' : ''}><i aria-hidden="true">{n + 1 < at ? <Icon name="check" /> : null}</i><span aria-hidden="true">{words}</span></li>)}</ol>;
export const Plate = ({ children }: { children: string }) => <span className="rp-plate" aria-label={`Plate ${children}`}>{children}</span>;
const ROWS: [keyof Fields, string][] = [['plate', 'Plate'], ['make', 'Make'], ['model', 'Model'], ['year', 'Year'], ['color', 'Colour'], ['chassis', 'Chassis'], ['ends', 'Ends on']];
/** What must be filled in before going on. A registration can leave out what the fitness already said. */
function missing(paper: Paper, f: Fields, fitness: Fields | null): string | null {
  const has = (k: keyof Fields) => Boolean(f[k].trim() || (paper === 'registration' && k !== 'ends' && fitness?.[k].trim()));
  for (const [k, words] of [['plate', 'Type the plate'], ['make', 'Type the make'], ['model', 'Type the model'], ['year', 'Type the year'], ['chassis', 'Type the chassis number']] as const) if (!has(k)) return words;
  if (f.year && !/^(19|20)\d\d$/.test(f.year.trim())) return 'Check the year';
  return /^\d{4}-\d{2}-\d{2}$/.test(f.ends) ? null : `Say when the ${paper} ends`;
}

export function AddVehicleScreen() {
  const [params] = useSearchParams(); const navigate = useNavigate(); const auth = useAuth(); const has = useHasCar(); const { pack } = useRoad(); const unit = pack?.distanceUnit || 'km';
  const [d, setD] = useState<Draft>(load); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [fixing, setFixing] = useState(false); const running = useRef<AbortController | null>(null);
  const latest = useRef(d); latest.current = d;
  const change = (next: Partial<Draft>) => { const now = { ...latest.current, ...next }; latest.current = now; keep(KEY, now); setD(now); setError(''); };
  // On the way to log fuel: this comes first, then the fuel with the odometer already in. Remembered, also when the app is closed half way.
  const forFuel = params.get('then') === 'fuel'; useEffect(() => { if (forFuel) fuelNext(); }, [forFuel]);
  const onward = (odometer?: string) => {
    // The last answer said there was none.
    keep(`${COPY}vehicle`, null); showCar(); const fuel = isFuelNext(); fuelDone();
    if (fuel && odometer) keep(`${COPY}fuel`, { ...read<Record<string, unknown>>(`${COPY}fuel`), key: crypto.randomUUID(), odometer });
    navigate(!fuel ? '/home' : odometer ? '/fuel?step=2' : '/fuel', { replace: true });
  };
  const asked = params.get('step') || 'fitness', settled = d.car && (!d.plates || d.plateOn);
  const step = asked === 'fitness' ? 'fitness' : asked === 'fitness-check' && d.fitness ? asked : !d.fitness ? 'fitness' : asked === 'registration' ? asked : asked === 'registration-check' && d.registration ? asked : !d.registration ? 'registration' : asked === 'plate' && d.car && d.plates ? asked : asked === 'odometer' && settled && d.label ? asked : (asked === 'label' || asked === 'odometer') && settled ? 'label' : 'registration-check';
  const go = (to: string, replace = false) => { setError(''); setFixing(false); navigate(`/garage/add?step=${to}`, { replace }); };
  const close = () => { running.current?.abort(); if (d.fitness) toast('Kept for later'); navigate('/home', { replace: true }); };
  const paper: Paper = step.startsWith('registration') ? 'registration' : 'fitness'; const scan = d[paper]; const f = scan?.fields || NONE;

  const scanPaper = async (file: File) => {
    setError('');
    if (!navigator.onLine || auth.cutOff === 'offline') { setError('You need signal to read your papers'); return; }
    setBusy(true); const stop = new AbortController(); running.current = stop;
    try {
      const form = new FormData(); let ready: File;
      try { ready = await paperFile(file); } catch { throw new Error("We couldn't open that file. Take a photo instead"); }
      if (ready.size > 8 * 1024 * 1024) throw new Error('That photo is too big');
      form.append('paper', paper); form.append('file', ready);
      const got = await plugSendForm<{ id: string; fields: Fields; check: string[] }>('/vehicle-papers/read', form, stop.signal);
      change({ [paper]: { id: got.id, fields: got.fields, check: got.check, at: Date.now() }, tries: { ...latest.current.tries, [paper]: 0 }, ...NO_CAR, label: null });
      go(`${paper}-check`);
    } catch (err) {
      if (stop.signal.aborted) return;
      const said = (err as { body?: { code?: string; id?: string; fields?: Fields } }).body;
      if (said?.code === 'unreadable') {
        const tries = latest.current.tries[paper] + 1; change({ tries: { ...latest.current.tries, [paper]: tries } });
        // After two tries they type the rest themselves.
        if (tries >= 2 && said.id) { change({ [paper]: { id: said.id, fields: { ...NONE, ...said.fields }, check: [], at: Date.now() }, ...NO_CAR, label: null }); go(`${paper}-check`); setFixing(true); toast("We couldn't read it. Type what's there"); return; }
        setError("We couldn't read it. Lay it flat in good light");
      } else setError(errText(err) === NO_SIGNAL ? 'You need signal to read your papers' : errText(err));
    } finally { if (running.current === stop) { running.current = null; setBusy(false); } }
  };
  const next = async () => {
    const wrong = missing(paper, f, paper === 'registration' ? d.fitness!.fields : null);
    if (wrong) { setError(wrong); setFixing(true); return; }
    if (paper === 'fitness') { go(fresh(d.registration) ? 'registration-check' : 'registration'); return; }
    setBusy(true);
    try {
      const got = await plugSend<{ car: Car; matches: { id: string }[]; plates?: Record<Paper, string> }>('/vehicle-papers/check', 'POST', sent(latest.current));
      change({ car: got.car, found: got.matches.length === 1 ? got.matches[0].id : null, plates: got.plates || null, plateOn: null }); go(got.plates ? 'plate' : 'label');
    } catch (err) { if (!lost(err)) setError(errText(err)); } finally { setBusy(false); }
  };
  /** A scan that can't be used any more is scanned again, from the start of that paper. */
  const lost = (err: unknown) => {
    const code = (err as { body?: { code?: string } }).body?.code;
    if (code === 'papers') { change({ fitness: null, registration: null, label: null, ...NO_CAR }); go('fitness', true); toast('Scan your papers again'); return true; }
    // What the papers match changed since they were checked: checked again.
    if (code === 'car') { change(NO_CAR); go('registration-check', true); toast('Check your papers again'); return true; }
    return false;
  };
  const add = async () => {
    const km = typed(d.odometer);
    if (km == null || km < 0 || km >= 3_000_000) { setError('Type the odometer'); return; }
    setBusy(true); setError('');
    try {
      await plugSend('/vehicles', 'POST', { ...sent(d), key: d.key, catalogId: d.found, label: d.label && ('id' in d.label ? { id: d.label.id } : d.label), odometer: toKm(km, unit), nickname: d.nickname.trim() });
      keep(KEY, null); sessionStorage.removeItem('plug-vehicle'); setHasCar(true); changed(); onward(d.odometer); toast('Vehicle added');
    } catch (err) { if ((err as { body?: { code?: string } }).body?.code === 'one') { keep(KEY, null); setHasCar(true); onward(); toast(errText(err)); } else if (!lost(err)) setError(errText(err)); setBusy(false); }
  };
  const bad = error ? <p role="alert" className="rp-error"><Icon name="error" />{error}</p> : null;
  const top = { title: 'Add a vehicle', back: step === 'fitness' ? '/home' : undefined, right: <Round icon="close" label="Close" onClick={close} /> };
  const back = top.back || (() => { running.current?.abort(); setBusy(false); setError(''); setFixing(false); if (Number(window.history.state?.idx) > 0) navigate(-1); else go('fitness', true); });

  if (auth.ready && !auth.signedIn && !auth.cutOff) return <Screen name="add-vehicle" title={top.title} back="/home"><NeedsAccount at="/garage/add" title="Sign in to add your vehicle" icon="directions_car" /></Screen>;
  // Back, after it was added: those steps are done.
  if (has && !busy && params.has('step')) return <Navigate to="/home" replace />;
  if (has && !busy) return <Screen name="add-vehicle" title={top.title} back="/garage"><Say look={{ icon: 'automobile', tint: 'blue' }} title="You already have a vehicle"><p>It's one for each person. Remove it first to change cars.</p><Btn onClick={() => navigate('/garage')}>See my vehicle</Btn></Say></Screen>;

  if (step === 'fitness' || step === 'registration') return (
    <Screen name={`add-vehicle-${step}`} title={top.title} back={back} right={top.right} under={<Line at={step === 'fitness' ? 1 : 2} stops={STOPS} />} col
      foot={busy ? <Btn busy>Reading it…</Btn> : <><PickBtn icon="photo_camera" label="Take a photo" camera onFile={(file) => { void scanPaper(file); }}>Take a photo</PickBtn><PickBtn icon="upload_file" kind="second" label="Upload a file" pdf onFile={(file) => { void scanPaper(file); }}>Upload a file</PickBtn></>}>
      <div className={`rp-frame ${busy ? 'busy' : ''}`} aria-hidden="true"><Tile look={PAPER[step].look} size="s64" /></div>
      <div style={{ textAlign: 'center' }}><h2 style={{ fontSize: 22, margin: '20px 0 8px' }}>Scan your {step}</h2><p className="rp-sub" style={{ justifyContent: 'center' }}><Icon name="lock" />We keep the details, not the picture</p></div>
      <div style={{ marginTop: 20 }} role="status">{busy ? <p style={{ textAlign: 'center' }}>Reading it…</p> : null}</div>{bad}
      {scan && !busy ? <Btn kind="second wide" onClick={() => go(`${step}-check`)}>Use the one I scanned</Btn> : null}
    </Screen>
  );
  if (step === 'fitness-check' || step === 'registration-check') {
    const put = (k: keyof Fields) => (v: string) => change({ [paper]: { ...scan!, fields: { ...f, [k]: v }, check: scan!.check.filter((c) => c !== k) }, ...NO_CAR, ...(k === 'chassis' || k === 'make' ? { label: null } : {}) });
    const chip = daysTo(f.ends || dayOf()) < 0;
    return (
      <Screen name={`add-vehicle-${step}`} title={top.title} back={back} right={top.right} under={<Line at={paper === 'fitness' ? 1 : 2} stops={STOPS} />} foot={<Btn busy={busy} onClick={() => { void next(); }}>Yes, next</Btn>}>
        <h2 className="rp-ask">Is this right?</h2>
        <article className="rp-card rp-ticket" style={{ '--c1': 'var(--app-primary)', '--c2': 'var(--app-primary)' } as React.CSSProperties} aria-label={PAPER[paper].label}>
          <header><Tile look={PAPER[paper].look} size="s28" /><span style={{ flex: 1 }}>{PAPER[paper].label}</span><span className="rp-chip good">Read</span></header>
          {fixing ? <div style={{ padding: 16 }}>{ROWS.map(([k, label]) => <Field key={k} label={label} type={k === 'ends' ? 'date' : 'text'} mode={k === 'year' ? 'decimal' : undefined} value={f[k]} onChange={put(k)} max={k === 'year' ? 4 : 40} bad={scan!.check.includes(k)} />)}</div>
            : <div style={{ padding: '16px 16px 6px' }}>{f.plate ? <p style={{ textAlign: 'center', marginBottom: 12 }}><Plate>{f.plate}</Plate></p> : null}<dl className="rp-facts">{ROWS.filter(([k]) => k !== 'plate' || !f.plate).map(([k, label]) => { const look = scan!.check.includes(k); return <div key={k} className={look ? 'look' : ''}><dt>{label}{look ? <span className="rp-chip wait">Check this</span> : null}</dt><dd>{k === 'ends' ? (f.ends ? <>{dayLabel(f.ends)}{chip ? <span className="rp-chip bad">Ended</span> : null}</> : '–') : f[k] || '–'}</dd></div>; })}</dl></div>}
        </article>
        <div style={{ marginTop: 12 }}>{bad}</div>
        <div className="rp-grid2">{fixing ? <Btn kind="second" icon="check" onClick={() => setFixing(false)}>Done</Btn> : <Btn kind="second" icon="edit" onClick={() => setFixing(true)}>Fix it</Btn>}<Btn kind="second" icon="photo_camera" onClick={() => go(paper)}>Scan again</Btn></div>
      </Screen>
    );
  }
  const car = d.car!; const name = `${car.year} ${car.make} ${car.model}`;
  if (step === 'plate') return (
    <Screen name="add-vehicle-plate" title={top.title} back={back} right={top.right} under={<Line at={2} stops={STOPS} />} col foot={<><Btn onClick={() => { if (!d.plateOn) { setError('Tap the plate on your car'); return; } go('label'); }}>Next</Btn><Btn kind="second" icon="edit" onClick={() => { go(`${d.plateOn || 'registration'}-check`); setFixing(true); }}>Fix a plate</Btn></>}>
      <h2 className="rp-ask">Which plate is on your car?</h2>
      <div className="rp-stack" role="radiogroup" aria-label="Which plate is on your car?">{(['fitness', 'registration'] as const).map((p) => <button key={p} type="button" role="radio" aria-checked={d.plateOn === p} aria-label={`${PAPER[p].label}, ${d.plates![p]}`} className="rp-card rp-choice rp-whichplate" onClick={() => change({ plateOn: p })}><span className="top"><Tile look={PAPER[p].look} /><b className="rp-name">{PAPER[p].label}</b><i aria-hidden="true">{d.plateOn === p ? <Icon name="check" /> : null}</i></span><span className="rp-plate">{d.plates![p]}</span></button>)}</div>
      <div style={{ marginTop: 12 }}>{bad}</div>
    </Screen>
  );
  if (step === 'label') return (
    <LabelStep adding title={top.title} back={back} right={top.right} under={<Line at={3} stops={STOPS} />} form={(form) => form.append('papers', JSON.stringify(sent(d)))} used={Boolean(d.label && 'id' in d.label)} onUse={() => go('odometer')}
      onGot={(got) => { change({ label: { id: got.id!, at: Date.now() } }); go('odometer'); }} onWhy={(why, sheet) => { change({ label: { why } }); go('odometer', sheet); }} onLost={lost} />
  );
  return (
    <Screen name="add-vehicle-odometer" title={top.title} back={back} right={top.right} under={<Line at={4} stops={STOPS} />} foot={<Btn busy={busy} onClick={() => { void add(); }}>Add vehicle</Btn>}>
      <div className="rp-card rp-drive"><Tile look={{ icon: 'automobile', tint: 'blue' }} /><b className="rp-name">{name}</b></div>
      <h2 className="rp-ask" style={{ marginTop: 20 }}>What's on the odometer?</h2>
      <div className="rp-card"><OdoBox value={d.odometer} unit={unit} onChange={(odometer) => change({ odometer })} /><div style={{ marginTop: 12 }}><ScanIt onRead={(n) => change({ odometer: String(n) })} /></div></div>
      <div className="rp-card" style={{ paddingBottom: 0 }}><Field label="Nickname" hint="Optional" value={d.nickname} onChange={(nickname) => change({ nickname })} max={40} /></div>
      <div style={{ marginTop: 12 }}>{bad}</div>
    </Screen>
  );
}
const sent = (d: Draft) => ({ fitness: { id: d.fitness!.id, fields: d.fitness!.fields }, registration: { id: d.registration!.id, fields: d.registration!.fields }, ...(d.plates && d.plateOn ? { plateOn: d.plateOn } : {}) });

/** The odometer's own dark window, with the number to type. */
export const OdoBox = ({ value, unit, onChange, label = 'Odometer' }: { value: string; unit: string; onChange: (v: string) => void; label?: string }) => <label className="rp-odo"><input inputMode="numeric" autoComplete="off" aria-label={label} maxLength={9} placeholder="0" value={value === '' ? '' : Number(value).toLocaleString('en-US')} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 7))} /><span>{unit}</span><Icon name="edit" /></label>;
export function ScanIt({ onRead }: { onRead: (n: number) => void }) {
  const [busy, setBusy] = useState(false);
  return <PickBtn icon="photo_camera" kind="second wide" label="Scan it" camera busy={busy} onFile={(file) => { setBusy(true); void scanOdometer(file).then((r) => { if (r.reading == null) toast(r.why); else onRead(r.reading); }).finally(() => setBusy(false)); }}>{busy ? 'Reading it…' : 'Scan it'}</PickBtn>;
}
