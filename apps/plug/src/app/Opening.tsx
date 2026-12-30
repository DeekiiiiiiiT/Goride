import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ROAM_LEGAL } from '@roam/business-config/legalUrls.ts';
import { useAuth } from '../auth';
import { plugSend } from '../api';
import { appleSignInEnabled, clearNewPassword, hasSavedSignIn, plugAuthReturn, signInOrder, takeAuthLinkError, thisSignInDevice, type SignInMethod } from '../authClient';
import { errText, forget, useSend, wanted } from './account';
import { Btn, Failed, Field, Icon, LinkBtn, Marked, Say, Screen, SearchField, Tile, toast, useBack, Waiting } from './parts';
import { useServer } from './spots';
import { oweSheet, saidHow, startHome, type Started } from './homeStore';
import { chooseCountry, keep, loadCountries, locate, read, setTown, useRoad, type Town } from './store';

const GLOBE = { icon: 'globe-with-meridians', tint: 'blue' } as const;
export const started = () => read<boolean>('plug-started') === true || hasSavedSignIn();
/** Asked once. It only fills in the Home they start with. */
export const PICKS: [Started, string, string][] = [['drive', 'Driver', 'automobile'], ['foot', 'Pedestrian', 'running-shoe']];
/** The first time in, it asks: driver or pedestrian. Neither is chosen for them. */
export const Door = () => <Navigate to={started() && saidHow() ? '/home' : '/welcome'} replace />;

/** Lines of a made-up network, with a few of the things the app finds as stops. */
function Lines() {
  const icons: [string, number, number, string][] = [['taxi', 70, 150, 'amber'], ['fork-and-knife-with-plate', 196, 96, 'orange'], ['fuel-pump', 322, 214, 'red'], ['toilet', 196, 300, 'cyan'], ['hospital', 70, 392, 'red'], ['p-button', 322, 392, 'blue']];
  return (
    <svg className="rp-map-art" viewBox="0 0 393 480" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <g fill="none" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round">
        <path stroke="var(--app-chart-1)" d="M-10 150H120L196 96H290L410 30" /><path stroke="var(--app-chart-2)" d="M322 -10V214L250 286V500" /><path stroke="var(--app-chart-4)" d="M-10 330H40L70 300H196L282 214H410" />
        <path stroke="var(--app-chart-3)" d="M70 -10V392L140 462V500" /><path stroke="var(--app-chart-5)" d="M-10 440L38 392H410" /><path stroke="var(--app-chart-6)" d="M196 -10V300L322 392V500" />
      </g>
      <g fill="var(--app-surface)" stroke="var(--app-text)" strokeWidth="3">{[[120, 150], [250, 392], [322, 96], [140, 300], [70, 40], [250, 440], [196, 214]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="7" />)}</g>
      {icons.map(([icon, x, y, tint]) => <g key={icon}><rect x={x - 29} y={y - 29} width="58" height="58" rx="17" fill={`var(--${tint})`} stroke="var(--app-surface)" strokeWidth="4" /><image href={`${import.meta.env.BASE_URL}icons/places/${icon}.svg`} x={x - 18} y={y - 18} width="36" height="36" /></g>)}
    </svg>
  );
}
export function WelcomeScreen() {
  const navigate = useNavigate(); const { cutOff, retry, retrying, signedIn } = useAuth();
  const start = (how: Started) => { startHome(how); if (how === 'drive') oweSheet(); keep('plug-started', true); navigate('/home', { replace: true }); };
  return (
    <div className="rp-screen" data-plug-screen="welcome" data-filled="1">
      <Lines />
      <main style={{ flex: 'none', padding: '20px 16px calc(16px + var(--safe-bottom))', display: 'grid', gap: 12 }}>
        <div style={{ marginBottom: 8 }}><h1 style={{ fontSize: 34 }}>Roam Plug</h1><p style={{ color: 'var(--app-muted)', marginTop: 6 }}>Find your way on any road</p></div>
        <h2 id="rp-who" style={{ margin: 0 }}>Are you a driver or a pedestrian?</h2>
        <div className="rp-grid2" role="group" aria-labelledby="rp-who">{PICKS.map(([how, label, icon]) => <button key={label} type="button" className="rp-pick rp-who" onClick={() => start(how)}><Tile look={{ icon, tint: 'blue' }} size="s64" />{label}</button>)}</div>
        {signedIn && !cutOff ? null : <Btn kind="second" busy={retrying} onClick={() => { if (cutOff) retry(); else navigate('/signin'); }}>Sign in</Btn>}
      </main>
    </div>
  );
}

/** Which country. Asked only when the phone can't say, or it says one that isn't live. Also opened from Me. */
export function CountryScreen() {
  const { countries, countriesFailed, away, fixState, code } = useRoad(); const navigate = useNavigate(); const [q, setQ] = useState(''); const send = useSend(); const [told, setTold] = useState(false); const [busy, setBusy] = useState(false); const [params] = useSearchParams();
  // On to what they tapped before we had to ask.
  const to = (useLocation().state as { to?: string } | null)?.to || '/home';
  const pick = (next: string) => { chooseCountry(next); keep('plug-started', true); navigate(to, { replace: true }); };
  const find = async () => { const ok = await locate(); if (!ok) toast("Location is off. Turn it on in your phone's settings"); };
  // Their phone found a live country: nothing left to ask, unless they came to change it.
  const change = params.get('change') === '1';
  useEffect(() => { if (!change && code && !away && fixState === 'on') navigate(to, { replace: true }); }, [change, code, away, fixState, navigate, to]);
  if (away && !change) {
    const name = away.name || 'this country'; const other = countries?.[0];
    const tell = async () => {
      setBusy(true);
      try { if (await send({ title: `Sign in and we'll tell you when Roam Plug is in ${name}`, icon: 'notifications', path: `/country-interest/${away.code}`, method: 'PUT', done: "We'll tell you", at: '/country' })) setTold(true); } catch (err) { toast(errText(err)); } finally { setBusy(false); }
    };
    return (
      <Screen name="country-not-yet" title={away.name || 'Not here yet'} back="/" plain foot={<>{away.code && !told ? <Btn icon="notifications" busy={busy} onClick={() => { void tell(); }}>Tell me when it is</Btn> : null}{other ? <Btn kind={told || !away.code ? '' : 'second'} icon="map" onClick={() => pick(other.code)}>Look around {other.name}</Btn> : null}</>} col>
        <div className="rp-say" style={{ margin: 'auto 0' }}>
          <Tile look={GLOBE} size="s64" />
          <svg viewBox="0 0 280 24" width="280" aria-hidden="true"><path d="M12 12H140" stroke="var(--app-primary)" strokeWidth="6" strokeLinecap="round" /><path d="M150 12H262" stroke="var(--app-primary)" strokeWidth="4" strokeDasharray="7 7" /><circle cx="12" cy="12" r="8" fill="var(--app-primary)" /><circle cx="266" cy="12" r="9" fill="var(--app-surface)" stroke="var(--app-primary)" strokeWidth="4" /></svg>
          <h2 style={{ fontSize: 24 }}>Roam Plug isn't in {name} yet</h2>
        </div>
      </Screen>
    );
  }
  const list = (countries || []).filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Screen name="country" title={change ? 'Country' : 'Where are you?'} back={change ? '/me' : '/'} ready={Boolean(countries || countriesFailed)}>
      <div className="rp-card"><div className="rp-hero" style={{ background: 'var(--green)' }}><Tile look={GLOBE} /></div><Btn kind="wide" icon="my_location" busy={fixState === 'asking'} onClick={() => { void find(); }}>Use my location</Btn></div>
      <p className="rp-or">or</p>
      {(countries?.length || 0) > 5 ? <div style={{ display: 'flex', marginBottom: 12 }}><SearchField label="Search for your country" value={q} onChange={setQ} /></div> : null}
      {countries ? list.map((c) => <div key={c.code} className="rp-card" style={{ padding: '4px 16px' }}><button type="button" className="rp-row" onClick={() => pick(c.code)}><Tile look={GLOBE} /><span className="mid"><span className="rp-name">{c.name}</span></span>{c.code === code ? <span className="rp-chip good"><Icon name="check" />Chosen</span> : null}<Icon name="chevron_right" /></button></div>)
        : countriesFailed ? <Failed title="Couldn't load the countries" again={() => { void loadCountries(); }} /> : <Waiting rows={1} label="Loading countries" />}
      {countries && !list.length ? <Say icon="search" title="Not here yet" /> : null}
    </Screen>
  );
}

/** Waits until the typing stops. */
export function useSettled(value: string, wait = 350) {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const t = window.setTimeout(() => setSettled(value), wait); return () => window.clearTimeout(t); }, [value, wait]);
  return settled.trim();
}
export function TownScreen() {
  const { code, pack } = useRoad(); const [text, setText] = useState(''); const q = useSettled(text); const back = useBack(); const navigate = useNavigate();
  const ask = useServer<{ rows: Town[] }>(code ? `/towns?country=${code}&q=${encodeURIComponent(q)}` : null);
  const rows = ask.data?.rows;
  useEffect(() => { if (!code) navigate('/country', { replace: true }); }, [code, navigate]);
  return (
    <Screen name="town" back="/nearby" top={<SearchField label="Choose a town" value={text} onChange={setText} />} ready={Boolean(rows || ask.failed)}>
      {ask.failed ? <Failed title="Couldn't load towns" again={ask.again} /> : !rows ? <Waiting label="Loading towns" /> : rows.length ? (
        <div className="rp-card rp-list" style={{ padding: '4px 16px' }}>{rows.map((t) => <TownRow key={t.id} town={t} q={q} onClick={() => { setTown(t); back(); }} />)}</div>
      ) : <Say look={{ icon: 'cityscape', tint: 'blue' }} title={q ? 'No town by that name' : `No towns${pack ? ` in ${pack.name}` : ''} yet`} />}
    </Screen>
  );
}
export const TownRow = ({ town, q, onClick }: { town: Town; q: string; onClick: () => void }) => <button type="button" className="rp-row" data-live-row="town" onClick={onClick}><Tile look={{ icon: 'cityscape', tint: 'blue' }} /><span className="mid"><span className="rp-name"><Marked text={town.name} q={q} /></span>{town.area ? <span className="rp-sub">{town.area}</span> : null}</span><Icon name="chevron_right" /></button>;

const Google = () => <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" /><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" /><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" /><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" /></svg>;
const Apple = () => <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01ZM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25Z" /></svg>;
const WRONG = 'Wrong email or password. Signed up with Google or Apple? Use that button';

export function SignInScreen() {
  const auth = useAuth(); const back = useBack();
  const [mode, setMode] = useState<'in' | 'new' | 'forgot'>('in');
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(() => read<boolean>('plug-agreed') === true); const asks = useRef(!agreed);
  const [error, setError] = useState<{ on: 'agree' | 'name' | 'email' | 'password' | 'all'; text: string } | null>(() => { const text = takeAuthLinkError(); return text ? { on: 'all', text } : null; });
  const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  const want = useMemo(wanted, []); const layout = signInOrder(thisSignInDevice(), appleSignInEnabled());
  // The phone app: Google, Apple or an email link came back without signing in.
  useEffect(() => plugAuthReturn.listen(({ tone, text }) => { setError(tone === 'error' ? { on: 'all', text } : null); setNotice(tone === 'success' ? text : ''); }), []);
  const waiting = auth.signedIn && !auth.joined;
  const close = () => { forget(); back(); };
  const turn = (next: typeof mode) => { setMode(next); setError(null); setNotice(''); };
  /** Without this tick nothing is sent anywhere. */
  const agree = () => { if (agreed) { keep('plug-agreed', true); return true; } setError({ on: 'agree', text: 'Tick the box to go on' }); return false; };
  const provider = (method: SignInMethod) => { setError(null); if (agree()) void (method === 'apple' ? auth.continueWithApple() : auth.continueWithGoogle()).catch((err) => setError({ on: 'all', text: errText(err) })); };
  const submit = async () => {
    setError(null); setNotice('');
    const address = email.trim();
    if (mode === 'new' && !name.trim()) return setError({ on: 'name', text: 'Type your name' });
    if (!/^\S+@\S+\.\S+$/.test(address)) return setError({ on: 'email', text: 'Type your email' });
    if (mode !== 'forgot' && !password) return setError({ on: 'password', text: 'Type your password' });
    if (mode === 'new' && password.length < 8) return setError({ on: 'password', text: 'Use at least 8 characters' });
    if (mode !== 'forgot' && !agree()) return undefined;
    setBusy(true);
    try {
      if (mode === 'forgot') { await auth.sendPasswordReset(address); setNotice('Check your email. Open the link on this phone'); }
      else if (mode === 'new') { if (await auth.signUpWithEmail(address, password, name.trim()) === 'confirm') setNotice('Check your email. Open the link on this phone'); }
      else await auth.signInWithEmail(address, password);
    } catch (err) {
      const status = (err as { status?: number }).status || 0;
      setError({ on: 'all', text: mode === 'in' && status >= 400 && status < 500 && status !== 429 ? WRONG : status === 429 ? 'Wait a minute, then try again' : errText(err) });
    } finally { setBusy(false); }
    return undefined;
  };
  const Bad = ({ on }: { on: NonNullable<typeof error>['on'] }) => (error?.on === on ? <p role="alert" className="rp-error"><Icon name="error" />{error.text}</p> : null);
  return (
    <Screen name="signin" title={mode === 'new' ? 'Create account' : mode === 'forgot' ? 'Forgot password' : 'Sign in'} back={mode === 'in' ? close : () => turn('in')}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {want && mode !== 'forgot' ? <div className="rp-card" style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 16 }}><span className="rp-tile" style={{ background: 'var(--blue)', fontSize: 24, color: 'var(--app-primary)' }}><Icon name={want.icon} /></span><h2 style={{ margin: 0, fontSize: 17, minWidth: 0, overflowWrap: 'anywhere' }}>{want.title}</h2></div> : null}
        {mode === 'forgot' ? null : (
          <>
            {asks.current ? <><div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
              <button type="button" role="checkbox" aria-checked={agreed} className="rp-check" onClick={() => { setAgreed(!agreed); setError(null); }}><span><Icon name="check" /></span><span>I agree to the privacy rules</span></button>
              <LinkBtn kind="second small" label="Read the privacy rules" href={ROAM_LEGAL.privacyPolicyUrl}>Read</LinkBtn></div><Bad on="agree" /></> : null}
            <div className="rp-stack">{[...layout.primary, ...layout.more].map((m) => <button key={m} type="button" className="rp-btn second wide" onClick={() => provider(m)}>{m === 'apple' ? <Apple /> : <Google />}Continue with {m === 'apple' ? 'Apple' : 'Google'}</button>)}</div>
            <p className="rp-or">or</p>
          </>
        )}
        {mode === 'new' ? <><Field label="Name" value={name} onChange={setName} auto="name" bad={error?.on === 'name'} /><Bad on="name" /></> : null}
        <Field label="Email" type="email" mode="email" auto="email" placeholder="you@example.com" value={email} onChange={setEmail} max={200} bad={error?.on === 'email'} /><Bad on="email" />
        {mode === 'forgot' ? null : <><Field label="Password" type="password" auto={mode === 'new' ? 'new-password' : 'current-password'} value={password} onChange={setPassword} max={200} bad={error?.on === 'password'} /><Bad on="password" /></>}
        <Bad on="all" />
        {notice ? <p role="status" className="rp-card" style={{ marginBottom: 12, fontWeight: 600 }}>{notice}</p> : null}
        <Btn submit kind="wide" busy={busy || waiting}>{mode === 'new' ? 'Create account' : mode === 'forgot' ? 'Send the link' : 'Sign in'}</Btn>
        {mode === 'in' ? <div className="rp-grid2" style={{ marginTop: 16 }}><Btn kind="second small" onClick={() => turn('new')}>Create account</Btn><Btn kind="second small" onClick={() => turn('forgot')}>Forgot password</Btn></div> : null}
      </form>
    </Screen>
  );
}

/** The tick on the sign-in page is kept with the account the first time it opens. */
export function KeepsAgreement() {
  const { joined, session } = useAuth(); const id = session?.user?.id;
  useEffect(() => {
    if (!joined || !id || read<boolean>('plug-agreed') !== true || read<string>('plug-agreed-by') === id) return;
    void plugSend('/consent', 'PUT').then(() => keep('plug-agreed-by', id)).catch(() => undefined);
  }, [joined, id]);
  return null;
}

export function ResetScreen() {
  const auth = useAuth(); const navigate = useNavigate(); const [password, setPassword] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const save = async () => {
    if (password.length < 8) return setError('Use at least 8 characters');
    setBusy(true); setError('');
    try { await auth.setPassword(password); clearNewPassword(); toast('Password saved'); navigate('/', { replace: true }); } catch (err) { setError(errText(err)); } finally { setBusy(false); }
    return undefined;
  };
  return (
    <Screen name="reset" title="New password" back={() => { clearNewPassword(); navigate('/home', { replace: true }); }}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {auth.ready && !auth.signedIn && !auth.cutOff ? <Say icon="link" title="Open the link in your email again"><Btn kind="second" onClick={() => navigate('/signin', { replace: true })}>Sign in</Btn></Say> : (
          <><Field label="New password" type="password" auto="new-password" value={password} onChange={setPassword} max={200} bad={Boolean(error)} focus />{error ? <p role="alert" className="rp-error"><Icon name="error" />{error}</p> : null}<Btn submit kind="wide" busy={busy}>Save password</Btn></>
        )}
      </form>
    </Screen>
  );
}
