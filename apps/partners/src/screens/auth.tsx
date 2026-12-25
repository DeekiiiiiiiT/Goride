import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { clearNewPassword, onAuthReturn, redirectTo, rememberNext, supabase, takeLinkError, takeNext } from '../lib/auth';
import { useTitle } from '../lib/device';
import { isApp, openOver, STORE_PAGE } from '../lib/phone';
import { readWaiting } from '../lib/waitingSales';
import { plural, roleName } from '../lib/format';
import { useSave, useSession } from '../lib/session';
import { appleSignInEnabled, signInOrder, thisSignInDevice, type SignInMethod } from '../lib/signInOrder';
import type { Me, Role } from '../lib/types';
import { BoltTile } from '../shell/frame';
import { Badge, Button, Icon, Notice, PasswordField, RoundButton, TextField } from '../ui/kit';
import { useToast } from '../ui/overlay';
import { LoadFailed, Loading, StateCard } from '../ui/states';

export function AuthPage({ title, sub, children, back, tile }: { title: string; sub?: ReactNode; children: ReactNode; back?: () => void; tile?: ReactNode }) {
  useTitle(title);
  return (
    <div className="auth-glow relative flex min-h-dvh flex-col items-center px-4 pb-10 pt-[max(16px,var(--safe-t))] md:justify-center">
      {back ? <div className="w-full max-w-[440px] md:mb-4"><RoundButton icon="arrow_back" label="Back" onClick={back} /></div> : null}
      <main className="flex w-full max-w-[440px] flex-1 flex-col justify-center gap-6 md:flex-none">
        <header className="flex flex-col items-center gap-3 text-center">{tile ?? <BoltTile size={52} />}<h1>{title}</h1>{sub ? <p className="text-muted">{sub}</p> : null}</header>
        {children}
      </main>
    </div>
  );
}
const Or = () => <div className="flex items-center gap-3 text-[13px] text-muted"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>;
const passwordRules = [{ label: '8 characters or more', ok: (p: string) => p.length >= 8 }, { label: 'A number', ok: (p: string) => /\d/.test(p) }, { label: 'A capital letter', ok: (p: string) => /[A-Z]/.test(p) }];
const passwordOk = (p: string) => passwordRules.every((r) => r.ok(p));
const Rules = ({ value }: { value: string }) => <ul className="flex flex-col gap-1.5">{passwordRules.map((r) => { const ok = r.ok(value); return <li key={r.label} className={`flex items-center gap-2 text-[13px] ${ok ? 'text-ink' : 'text-muted'}`}><Icon name={ok ? 'check_circle' : 'circle'} size={18} className={ok ? 'text-success' : 'text-control'} />{r.label}<span className="sr-only">{ok ? ' done' : ''}</span></li>; })}</ul>;

function Providers({ look, onError, email, before }: { look: 'primary' | 'secondary'; onError: (m: string) => void; /** Google suggests this account. */ email?: string; before?: () => void }) {
  const layout = signInOrder(thisSignInDevice(), appleSignInEnabled()); const [more, setMore] = useState(false);
  const start = async (provider: SignInMethod) => { before?.(); const { data, error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: redirectTo(), skipBrowserRedirect: isApp, ...(provider === 'google' ? { queryParams: email ? { login_hint: email } : { prompt: 'select_account' } } : {}) /* never quietly the last Google account */ } }); const no = () => onError("That sign-in didn't start. Try again."); if (error) no(); else if (isApp) await openOver(data.url!).catch(no); };
  const one = (m: SignInMethod, l: 'primary' | 'secondary') => <Button key={m} look={l} className="w-full" onClick={() => void start(m)}><span className="flex items-center gap-2.5"><span aria-hidden="true" className="num grid h-6 w-6 place-items-center rounded-full border border-current text-[13px]">{m === 'google' ? 'G' : 'A'}</span>Continue with {m === 'google' ? 'Google' : 'Apple'}</span></Button>;
  return <>{layout.primary.map((m) => one(m, look))}{layout.more.length ? <><Button className="w-full" icon={more ? 'expand_less' : 'expand_more'} aria-expanded={more} onClick={() => setMore(!more)}>More ways to sign in</Button>{more ? layout.more.map((m) => one(m, 'secondary')) : null}</> : null}</>;
}

/** From an invite: who was invited, and the business they're joining. */
type Prefill = { email?: string; joining?: string; /** From Admin's sign-in page: back to it. */ admin?: boolean } | null;
const usePrefill = () => { const p = useLocation().state as Prefill; return { given: p?.email ?? '', joining: p?.joining }; };
const AdminTile = () => <span className="grid h-16 w-16 place-items-center rounded-full border-2 border-accent text-accent"><Icon name="admin_panel_settings" size={30} /></span>;
/** Admin's own sign-in is shown at /admin itself: `staff` is the page they asked for. */
export function SignIn({ staff }: { staff?: string }) {
  const nav = useNavigate(); const { given, joining } = usePrefill();
  const [email, setEmail] = useState(given); const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(() => takeLinkError()); const [busy, setBusy] = useState(false);
  useEffect(() => onAuthReturn(() => setError(takeLinkError())), []);
  const submit = async () => {
    setError(null);
    if (!email.trim() || !password) { setError('Enter your email and password.'); return; }
    setBusy(true); if (staff) rememberNext(staff);
    const { error: e } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (e) setError(e.status === 429 ? 'Too many tries. Wait a minute, then try again.' : !e.status || e.status >= 500 || e.name === 'AuthRetryableFetchError' ? "We couldn't reach Roam. Check your connection and try again." : 'Email or password is wrong.');
  };
  return (
    <AuthPage title={staff ? 'Partners Admin' : 'Roam Plug Partners'} tile={staff ? <AdminTile /> : undefined} sub={staff ? 'Sign in with your Roam staff account' : joining ? `Sign in to join ${joining}` : 'Sign in to your business'}>
      <form noValidate className="card flex flex-col gap-4 p-4 md:p-6" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Providers look="primary" onError={setError} email={joining ? given : undefined} before={staff ? () => rememberNext(staff) : undefined} /><Or />
        <TextField label="Email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <PasswordField label="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error ? <Notice look="out">{error}</Notice> : null}
        <Button type="submit" busy={busy} className="w-full">Sign in</Button>
        <div className="grid grid-cols-2 gap-3"><Button className="!px-2" onClick={() => { if (staff) rememberNext(staff); nav('/reset', { state: { email, joining, admin: !!staff } }); }}>Forgot password</Button>{staff ? <Button className="!px-2" onClick={() => { takeNext(); nav('/sign-in'); }}>Business sign-in</Button> : <Button className="!px-2" onClick={() => nav('/create-account', { state: { email, joining } })}>Create an account</Button>}</div>
      </form>
    </AuthPage>
  );
}

export function CreateAccount() {
  const nav = useNavigate(); const { given, joining } = usePrefill();
  const [name, setName] = useState(''); const [email, setEmail] = useState(given); const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null); const [tried, setTried] = useState(false); const [busy, setBusy] = useState(false); const [sent, setSent] = useState(false);
  const submit = async () => {
    setTried(true); setError(null);
    if (name.trim().length < 2 || !/^\S+@\S+\.\S+$/.test(email.trim()) || !passwordOk(password)) return;
    setBusy(true);
    const { data, error: e } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { full_name: name.trim() }, emailRedirectTo: redirectTo() } });
    setBusy(false);
    if (e) setError(e.code === 'user_already_exists' ? 'That email already has an account. Sign in instead.' : e.status === 429 ? 'Too many tries. Wait a minute, then try again.' : e.code === 'weak_password' ? 'Choose a stronger password.' : "We couldn't make your account. Try again.");
    else if (!data.session) setSent(true);
  };
  if (sent) return <AuthPage title="Check your email" sub={<>We sent a link to {email.trim()}. Open it on this {isApp ? 'phone' : 'device'} to finish.</>}><Button className="w-full" onClick={() => nav('/sign-in')}>I have an account</Button></AuthPage>;
  return (
    <AuthPage title="Create your account" sub={joining ? `Then you can join ${joining}` : undefined}>
      <form noValidate className="card flex flex-col gap-4 p-4 md:p-6" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <TextField label="Your name" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} error={tried && name.trim().length < 2 ? 'Enter your name.' : null} />
        <TextField label="Email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} error={tried && !/^\S+@\S+\.\S+$/.test(email.trim()) ? 'Enter your email.' : null} />
        <PasswordField label="Password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={tried && !passwordOk(password) ? 'Your password needs all three.' : null} />
        <Rules value={password} />
        {error ? <Notice look="out">{error}</Notice> : null}
        <Button look="primary" type="submit" busy={busy} className="w-full">Create account</Button><Or />
        <Providers look="secondary" onError={setError} email={joining ? given : undefined} />
        <Button className="w-full" onClick={() => nav('/sign-in', { state: { email, joining } })}>I have an account</Button>
      </form>
    </AuthPage>
  );
}

export function ResetPassword() {
  const nav = useNavigate(); const from = useLocation().state as Prefill; const signIn = from?.admin ? '/admin' : '/sign-in'; const [email, setEmail] = useState(from?.email ?? ''); const [busy, setBusy] = useState(false); const [sent, setSent] = useState(false); const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setError(null); setSent(false);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setError('Enter your email.'); return; }
    setBusy(true);
    const { error: e } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirectTo() });
    setBusy(false);
    // Same answer whether or not the email has an account. Only a lost connection is different.
    if (e && (!e.status || e.name === 'AuthRetryableFetchError')) setError("We couldn't reach Roam. Check your connection and try again."); else setSent(true);
  };
  return (
    <AuthPage title="Reset your password" back={() => nav(signIn)} tile={<span className="grid h-16 w-16 place-items-center rounded-full border-2 border-primary text-primary"><Icon name="key" size={30} /></span>}>
      <form noValidate className="card flex flex-col gap-4 p-4 md:p-6" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <TextField label="Email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} error={error} />
        <Button look="primary" type="submit" busy={busy} className="w-full">Send link</Button>
        {sent ? <Notice look="cyan" icon="mail">If that email has an account, we sent a link.{isApp ? ' Open it on this phone.' : ''}</Notice> : null}
        <Button className="w-full" onClick={() => nav(signIn)}>Back to sign in</Button>
      </form>
    </AuthPage>
  );
}

export function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState(''); const [tried, setTried] = useState(false); const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false); const toast = useToast();
  const submit = async () => {
    setTried(true); setError(null); if (!passwordOk(password)) return;
    setBusy(true); const { error: e } = await supabase.auth.updateUser({ password }); setBusy(false);
    if (e) { setError(e.code === 'same_password' ? 'Choose a password you haven’t used before.' : "We couldn't save that password. Try again."); return; }
    clearNewPassword(); toast('Password saved'); onDone();
  };
  return (
    <AuthPage title="Choose a new password" tile={<span className="grid h-16 w-16 place-items-center rounded-full border-2 border-primary text-primary"><Icon name="key" size={30} /></span>}>
      <form noValidate className="card flex flex-col gap-4 p-4 md:p-6" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <PasswordField label="New password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={tried && !passwordOk(password) ? 'Your password needs all three.' : error} /><Rules value={password} />
        <Button look="primary" type="submit" busy={busy} className="w-full">Save password</Button>
      </form>
    </AuthPage>
  );
}

const INVITE = 'partners-invite';
type Look = { business: string; businessId: string; email: string; role: Role; state: 'open' | 'used' | 'ended' | 'expired' };
/** The email link carries its token after #, so it never reaches a server log. */
export function AcceptInvite({ me, onAccepted }: { me: Me | null; onAccepted: (businessId: string) => void }) {
  const nav = useNavigate(); const toast = useToast(); const { signOut } = useSession(); const loc = useLocation();
  const [token] = useState(() => { const t = loc.hash.slice(1); if (/^[0-9a-f]{64}$/i.test(t)) { sessionStorage.setItem(INVITE, t); return t; } return sessionStorage.getItem(INVITE) ?? ''; });
  const cleaned = useRef(false);
  useEffect(() => { if (loc.hash && !cleaned.current) { cleaned.current = true; nav('/invite', { replace: true }); } }, [loc.hash, nav]);
  const look = useQuery({ queryKey: ['invite', token], enabled: !!token, queryFn: () => api<Look>('/invites/look', { method: 'POST', body: { token }, signedOut: true }) });
  const forget = () => sessionStorage.removeItem(INVITE);
  const accept = useSave<void, { businessId: string }>((_a, key) => api('/invites/accept', { method: 'POST', body: { token }, key }), (r) => { forget(); toast(`You've joined ${look.data?.business}`); onAccepted(r.businessId); }, { me: true });
  const [problem, setProblem] = useState<string | null>(null);
  const comeBack = () => rememberNext(`/invite#${token}`);
  const other = (to: '/sign-in' | '/create-account') => { comeBack(); nav(to, { state: { email: look.data?.email, joining: look.data?.business } }); };
  const leave = () => { forget(); nav('/', { replace: true }); };
  const ended = <AuthPage title="This invite has ended" sub="Ask the owner for a new invite." tile={<span className="grid h-16 w-16 place-items-center rounded-full border-2 border-warning text-warning"><Icon name="mail" size={30} /></span>}><Button look="primary" className="w-full" onClick={leave}>{me ? 'Go to Home' : 'Go to sign in'}</Button></AuthPage>;
  if (!token) return ended;
  if (look.isPending) return <AuthPage title="Opening your invite"><Loading rows={2} /></AuthPage>;
  if (look.isError) return (look.error as { status?: number }).status === 404 ? ended : <LoadFailed what="your invite" error={look.error} retry={() => void look.refetch()} />;
  const v = look.data;
  if (v.state !== 'open') {
    if (v.state === 'used' && me?.businesses.some((b) => b.id === v.businessId)) return <Navigate to="/" replace />;
    return ended;
  }
  const right = me && me.email.trim().toLowerCase() === v.email.toLowerCase();
  return (
    <AuthPage title={v.business} sub={<>invited <span className="font-semibold text-ink">{v.email}</span> as {roleName[v.role]}</>} tile={<span className="grid h-20 w-20 place-items-center rounded-full border-2 border-primary text-primary shadow-[var(--app-shadow-glow)]"><Icon name="storefront" size={36} /></span>}>
      <div className="card flex flex-col gap-3 p-4 md:p-6">
        {right ? <><span className="mx-auto"><Badge look="cyan" icon="check_circle">Signed in as {me.email}</Badge></span>
          <Button look="primary" icon="check_circle" busy={accept.busy} onClick={() => void accept.run()} className="w-full">Accept invite</Button><Button className="w-full" onClick={leave}>Decline</Button>{accept.error ? <Notice look="out">{accept.error.message}</Notice> : null}</>
          : me ? <><Notice>You're signed in as <span className="font-semibold">{me.email}</span></Notice><Button look="primary" className="w-full" onClick={() => void signOut()}>Switch account</Button><Button className="w-full" onClick={leave}>Decline</Button></>
            : <><p className="text-center text-[14px] text-muted">Sign in with this email to accept.</p><Providers look="primary" onError={setProblem} email={v.email} before={comeBack} /><Button className="w-full" onClick={() => other('/sign-in')}>Use a password</Button><Button className="w-full" onClick={() => other('/create-account')}>Create an account</Button>{problem ? <Notice look="out">{problem}</Notice> : null}</>}
      </div>
    </AuthPage>
  );
}
export const AuthBusy = ({ error, retry, signOut }: { error?: unknown; retry: () => void; signOut: () => void }) => (
  <div className="glow flex min-h-dvh flex-col items-center justify-center p-4">{error ? <><LoadFailed what="your account" error={error} retry={retry} /><Button onClick={signOut} icon="logout">Sign out</Button></> : <div role="status" aria-label="Loading" className="flex flex-col items-center gap-4"><BoltTile size={56} /><span className="skeleton h-2 w-32" /></div>}</div>
);
export const Closed = ({ name, email, children }: { name: string; email: string; children: ReactNode }) => <div className="glow grid min-h-dvh place-items-center p-4"><div className="w-full"><StateCard icon="lock" title="This business is closed" text={name}>{children}</StateCard><p className="-mt-6 break-all px-4 text-center text-[13px] text-muted">Signed in as {email}</p></div></div>;

/** The Android app is older than this server works with. What waits on the phone stays there (P1-112). */
export function UpdateApp({ user }: { user: string }) {
  useTitle('Update the app'); const n = readWaiting(user).length;
  return <main className="glow flex min-h-dvh flex-col items-center justify-center p-4"><StateCard icon="system_update" title="Update to keep going" text={n ? `${plural(n, 'sale')} ${n === 1 ? 'is' : 'are'} still on this phone. ${n === 1 ? "It's" : "They're"} sent after you update.` : undefined}><Button look="primary" onClick={() => window.open(STORE_PAGE, '_blank')}>Update</Button></StateCard></main>;
}
