import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { plugSend } from '../api';
import { askFirst, errText, NO_SIGNAL } from './account';
import type { Pin } from './country';
import { ADD_LABEL, ADD_TYPES, asksBrand, ASK_HERE, brandsOf, HERE_LOOK, lookOf } from './kinds';
import { PinMap } from './map';
import { NoLocation } from './Nearby';
import { Btn, Field, Icon, Pill, Round, Screen, Tick, Tile, toast, Waiting } from './parts';
import { smaller } from './photo';
import { getRoad, keep, locate, read, useRoad } from './store';

/** What has been filled in so far. It stays on the phone until it's sent, through a lost signal, a sign-in or closing the app. */
type Draft = { key: string; type: string; brand?: string; pin: Pin | null; accuracy: number; name: string; open: 'all' | 'hours' | 'unsure'; days: string[]; from: string; to: string; has: string[]; note: string; send?: boolean };
const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
const empty = (): Draft => ({ key: crypto.randomUUID(), type: '', pin: null, accuracy: 0, name: '', open: 'unsure', days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], from: '08:00', to: '17:00', has: [], note: '' });
/** The server takes a pin only from someone who is there. */
const CLOSE_ENOUGH = 100;
let photoHeld: string | null = null;
const label = (type: string) => ADD_LABEL[type] || lookOf(type).label;

const Steps = ({ at }: { at: number }) => <div className="rp-steps" role="img" aria-label={`Step ${at} of 3`}>{[1, 2, 3].map((n) => [n > 1 ? <u key={`l${n}`} className={n <= at ? 'done' : ''} /> : null, <i key={n} className={`${n <= at ? 'done' : ''} ${n === at ? 'now' : ''}`} />])}</div>;

export function AddScreen() {
  const [params] = useSearchParams(); const navigate = useNavigate(); const auth = useAuth(); const { fix, fixState } = useRoad();
  const [d, setD] = useState<Draft>(() => ({ ...empty(), ...read<Draft>('plug-add') })); const [photo, setPhoto] = useState<string | null>(() => photoHeld || read<string>('plug-add-photo'));
  const [turn, setTurn] = useState(0); const [busy, setBusy] = useState(false); const [error, setError] = useState<{ on: 'name' | 'hours' | 'all'; text: string } | null>(null);
  const change = useCallback((next: Partial<Draft>) => { setD((was) => { const now = { ...was, send: false, ...next }; keep('plug-add', now); return now; }); setError(null); toast(''); }, []);
  const hold = (next: string | null) => { photoHeld = next; keep('plug-add-photo', next); setPhoto(next); };
  let step = Math.min(3, Math.max(1, Number(params.get('step')) || 1)); if (step > 1 && !d.type) step = 1; if (step > 2 && !d.pin) step = 2;
  useEffect(() => { if (step === 2 && fixState !== 'asking') void locate(); }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => { if (d.type || d.name) toast('Kept for later'); navigate('/nearby', { replace: true }); };
  const weak = Boolean(fix && fix.accuracy > CLOSE_ENOUGH);

  const send = useCallback(async (from: Draft) => {
    setBusy(true); setError(null);
    try {
      if (!navigator.onLine || auth.cutOff) throw new Error(NO_SIGNAL);
      const opening = from.open === 'unsure' ? null : Object.fromEntries(DAYS.map(([day]) => [day, from.open === 'all' ? ['00:00', '24:00'] : from.days.includes(day) ? [from.from, from.to] : null]));
      await plugSend('/pins', 'POST', { key: from.key, name: from.name.trim(), placeType: from.type, brand: from.brand || null, lat: from.pin!.lat, lng: from.pin!.lng, accuracyM: from.accuracy, services: from.has, opening, note: from.note.trim() || null, photo: photoHeld || read<string>('plug-add-photo') });
      sessionStorage.setItem('plug-sent', JSON.stringify({ name: from.name.trim(), type: from.type }));
      keep('plug-add', null); photoHeld = null; keep('plug-add-photo', null);
      navigate('/add/sent', { replace: true });
    } catch (err) { setError({ on: 'all', text: errText(err) }); setBusy(false); }
  }, [auth.cutOff, navigate]);
  // They signed in to send it: it goes by itself.
  const once = useRef(false);
  // They came back without signing in: it waits for Send again.
  useEffect(() => { if (d.send && auth.ready && !auth.signedIn) change({ send: false }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (d.send && auth.signedIn && auth.joined && !once.current) { once.current = true; change({ send: false }); void send(d); } }, [auth.joined, auth.signedIn, change, d, send]);
  /** The bank names the machine, until they type something else. */
  const pickBrand = (brand: string) => { const filled = (b?: string) => (b ? `${b} ${label(d.type)}` : ''); change({ brand, ...(!d.name.trim() || d.name === filled(d.brand) ? { name: filled(brand) } : {}) }); };
  const word = asksBrand(d.type), banks = word ? brandsOf(d.type) : [];
  const press = () => {
    if (!d.name.trim()) return setError({ on: 'name', text: 'Give it a name' });
    if (d.open === 'hours' && (!d.days.length || !d.from || !d.to || d.from === d.to)) return setError({ on: 'hours', text: 'Check the hours' });
    if (!auth.signedIn && !auth.cutOff) { change({ send: true }); askFirst({ title: `Sign in to send ${d.name.trim()}`, icon: 'add_location_alt', at: '/add?step=3' }, true); navigate('/signin'); return undefined; }
    void send(d); return undefined;
  };
  const next = () => navigate(`/add?step=${step + 1}`);
  const Bad = ({ on }: { on: string }) => (error?.on === on ? <p role="alert" className="rp-error"><Icon name="error" />{error.text}</p> : null);

  return (
    <Screen name={`add-${step}`} title="Add a place" back="/nearby" right={<Round icon="close" label="Close" onClick={close} />} under={<Steps at={step} />}
      foot={step === 1 ? <Btn onClick={() => { if (d.type) next(); else toast('Choose what it is'); }}>Next</Btn>
        : step === 2 ? (fix || d.pin ? <Btn onClick={() => { if (!fix && !d.accuracy) return; if (weak && !(d.accuracy > 0 && d.accuracy <= CLOSE_ENOUGH)) { toast('Move outside for a better pin'); void locate(); return; } if (!d.pin) change({ pin: fix, accuracy: fix!.accuracy }); next(); }}>Next</Btn> : null)
          : <Btn busy={busy} onClick={press}>Send</Btn>}>
      {step === 1 ? (
        <><h2 className="rp-ask">What is it?</h2><div className="rp-grid3" role="radiogroup" aria-label="What is it?">{ADD_TYPES.map((type) => <button key={type} type="button" role="radio" aria-checked={d.type === type} className="rp-pick" onClick={() => change({ type, ...(type === d.type ? {} : { brand: '' }) })}><Tile look={lookOf(type)} />{label(type)}{d.type === type ? <Tick /> : null}</button>)}</div></>
      ) : step === 2 ? (
        <>
          <h2 className="rp-ask">Where is it?</h2>
          {fix || d.pin ? (
            <>
              <div className="rp-pinmap">
                <PinMap start={turn ? fix || d.pin! : d.pin || fix!} turn={turn} onMove={(pin) => change({ pin, accuracy: getRoad().fix?.accuracy || d.accuracy })} />
                <span className="say"><span role="status">{weak ? 'Move outside for a better pin' : 'Move the map to place the pin'}</span></span>
                <span className="cross"><Tile look={lookOf(d.type)} /></span>
                <Round icon="my_location" label="My location" kind="float" onClick={() => { void locate().then((ok) => { if (ok) setTurn((n) => n + 1); else toast("Location is off. Turn it on in your phone's settings"); }); }} />
              </div>
              <div className="rp-photo" style={{ marginTop: 16 }}>
                {photo ? <img src={photo} alt="The place" /> : <><Icon name="photo_camera" />Add photo</>}
                <input type="file" accept="image/*" aria-label={photo ? 'Change the photo' : 'Add photo'} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void smaller(file).then(hold).catch(() => toast("Couldn't read that photo")); }} />
                {photo ? <Round icon="close" label="Remove the photo" kind="float" onClick={() => hold(null)} /> : null}
              </div>
            </>
          ) : fixState === 'off' ? <NoLocation noTown /> : <Waiting rows={1} tall={300} label="Finding where you are" />}
        </>
      ) : (
        <div className="rp-card">
          {banks.length ? <><h2 style={{ fontSize: 16 }}>Which {word.toLowerCase()}?</h2><div className="rp-pills" role="group" aria-label={`Which ${word.toLowerCase()}?`} style={{ marginBottom: 16 }}>{banks.map((b) => <Pill key={b.name} look={lookOf(d.type)} logo={b.logo} on={d.brand === b.name} onClick={() => pickBrand(b.name)}>{b.name}</Pill>)}</div></> : null}
          <Field label="Name" value={d.name} onChange={(name) => change({ name })} bad={error?.on === 'name'} /><Bad on="name" />
          <h2 style={{ fontSize: 16 }}>Open</h2>
          <div className="rp-pills" role="group" aria-label="Open">{([['all', 'All day'], ['hours', 'Set hours'], ['unsure', 'Not sure']] as const).map(([id, words]) => <Pill key={id} on={d.open === id} onClick={() => change({ open: id })}>{words}</Pill>)}</div>
          {d.open === 'hours' ? (
            <div style={{ marginTop: 12 }}>
              <div className="rp-grid2"><Field label="Opens" type="time" value={d.from} onChange={(from) => change({ from })} /><Field label="Closes" type="time" value={d.to} onChange={(to) => change({ to })} /></div>
              <div className="rp-pills" role="group" aria-label="Which days">{DAYS.map(([id, words]) => <Pill key={id} on={d.days.includes(id)} onClick={() => change({ days: d.days.includes(id) ? d.days.filter((x) => x !== id) : [...d.days, id] })}>{words}</Pill>)}</div>
            </div>
          ) : null}
          <div style={{ marginTop: 12 }}><Bad on="hours" /></div>
          <h2 style={{ fontSize: 16, marginTop: 8 }}>What's there?</h2>
          <div className="rp-pills" role="group" aria-label="What's there?" style={{ marginBottom: 20 }}>{ASK_HERE.filter((h) => HERE_LOOK[h].icon !== lookOf(d.type).icon).map((h) => <Pill key={h} on={d.has.includes(h)} look={HERE_LOOK[h]} onClick={() => change({ has: d.has.includes(h) ? d.has.filter((x) => x !== h) : [...d.has, h] })}>{HERE_LOOK[h].label}</Pill>)}</div>
          <Field label="Anything else?" hint="Optional" value={d.note} onChange={(note) => change({ note })} max={300} />
          <Bad on="all" />
        </div>
      )}
    </Screen>
  );
}

export function SentScreen() {
  const navigate = useNavigate(); let sent: { name: string; type: string } | null = null;
  try { sent = JSON.parse(sessionStorage.getItem('plug-sent') || 'null'); } catch { /* opened by its address */ }
  useEffect(() => { toast(''); }, []);
  if (!sent) return <Navigate to="/add" replace />;
  const look = lookOf(sent.type);
  return (
    <div className="rp-screen" data-plug-screen="sent" data-filled="1">
      <main className="rp-body plain" style={{ alignItems: 'center', justifyContent: 'center', gap: 16, textAlign: 'center' }}>
        <div className="rp-stop" aria-hidden="true"><div><Tile look={look} size="s64" /><span className="ok"><Icon name="check" /></span></div></div>
        <h1 style={{ fontSize: 34 }}>Thank you</h1><p style={{ color: 'var(--app-muted)' }}>We'll tell you when it's live</p>
        <div className="rp-card" style={{ width: '100%', display: 'flex', gap: 12, alignItems: 'center', textAlign: 'left' }}><Tile look={look} /><span style={{ minWidth: 0 }}><span className="rp-name">{sent.name}</span><span className="rp-chip wait" style={{ marginTop: 6 }}><Icon name="schedule" />Sent</span></span></div>
      </main>
      <footer className="rp-foot col" style={{ background: 'none', border: 0 }}><Btn kind="second" onClick={() => navigate('/add', { replace: true })}>Add another</Btn><Btn onClick={() => navigate('/nearby', { replace: true })}>Done</Btn></footer>
    </div>
  );
}
