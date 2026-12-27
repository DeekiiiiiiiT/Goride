import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, messageOf } from '../lib/api';
import { clearNewPassword, redirectTo, rememberNext, supabase, takeLinkError } from '../lib/auth';
import { accessIcon, accessName, accessWhat } from '../lib/format';
import { useSave, useSession } from '../lib/session';
import type { Access, Me } from '../lib/types';
import { Tower, Wall } from '../frame';
import { Button, Icon, Note, PasswordField, Problem, Spinner, TextField, Thing } from '../ui/kit';
import { useToast } from '../ui/overlay';

const isEmail = (v: string) => /^\S+@\S+\.\S+$/.test(v.trim());
const RULES = [{ label: '8 characters or more', ok: (p: string) => p.length >= 8 }, { label: 'A number', ok: (p: string) => /\d/.test(p) }, { label: 'A capital letter', ok: (p: string) => /[A-Z]/.test(p) }];
const strong = (p: string) => RULES.every((r) => r.ok(p));
const Rules = ({ value }: { value: string }) => <ul className="flex flex-col gap-1">{RULES.map((r) => { const ok = r.ok(value); return <li key={r.label} className="flex items-center gap-2 text-[14px]"><Icon name={ok ? 'check_circle' : 'radio_button_unchecked'} size={18} fill={ok} className={ok ? 'text-success' : 'text-muted'} />{r.label}<span className="sr-only">{ok ? ', done' : ''}</span></li>; })}</ul>;
const lost = (e: { status?: number; name?: string }) => !e.status || e.status >= 500 || e.name === 'AuthRetryableFetchError';
const NO_ANSWER = "We couldn't reach Roam. Check your connection and try again."; const TOO_MANY = 'Too many tries. Wait a minute, then try again.';
const who = (email: string) => <p className="text-center text-muted">Signed in as <span className="font-semibold text-ink">{email}</span></p>;

/** `next`: the page they asked for. It opens after they're in, also when Google or an email link brings them back. */
export function SignIn({ next, title, lead, onCreate }: { next: string; title?: string; lead?: ReactNode; onCreate?: () => void }) {
  const nav = useNavigate(); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [link] = useState(takeLinkError);
  const google = async () => { setError(null); rememberNext(next); const { error: e } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirectTo(), queryParams: { prompt: 'select_account' } } }); if (e) setError("That sign-in didn't start. Try again."); };
  const submit = async () => {
    setError(null); if (!email.trim() || !password) { setError('Type your email and password.'); return; }
    setBusy(true); rememberNext(next); const { error: e } = await supabase.auth.signInWithPassword({ email: email.trim(), password }); setBusy(false);
    if (e) setError(e.status === 429 ? TOO_MANY : lost(e) ? NO_ANSWER : 'Email or password is wrong.');
  };
  return (
    <Wall title={title ?? 'Roam Plug Admin'} picture={title ? <Thing name="staff" /> : <Tower />}>
      <form noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {lead}
        <Button onClick={() => void google()}><span className="flex items-center gap-2.5"><span aria-hidden="true" className="num grid h-6 w-6 place-items-center rounded-full border border-current text-[13px]">G</span>Continue with Google</span></Button>
        <div className="flex items-center gap-3 text-[14px] text-muted"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
        <TextField label="Email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <PasswordField label="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error ?? link ? <Problem>{error ?? link}</Problem> : null}
        <Button look="primary" type="submit" busy={busy}>Sign in</Button>
        <Button onClick={() => { rememberNext(next); nav('/reset', { state: { email } }); }}>Forgot password</Button>
        {onCreate ? <Button onClick={onCreate}>Create an account</Button> : null}
      </form>
    </Wall>
  );
}
export function ResetPassword({ given }: { given: string }) {
  const nav = useNavigate(); const [email, setEmail] = useState(given); const [busy, setBusy] = useState(false); const [sent, setSent] = useState(false); const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setError(null); setSent(false); if (!isEmail(email)) { setError('Check this email.'); return; }
    setBusy(true); const { error: e } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirectTo() }); setBusy(false);
    // The same answer whether or not the email has an account. Only a lost connection is different.
    if (e && lost(e)) setError(NO_ANSWER); else setSent(true);
  };
  return <Wall title="Forgot password" picture={<Thing name="lock" />}><form noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
    <TextField label="Email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={error} />
    {sent ? <Note icon="mail">If that email has an account, we sent a link. Open it in this browser.</Note> : null}
    <Button look="primary" type="submit" busy={busy}>Send link</Button><Button onClick={() => nav('/', { replace: true })}>Back to sign in</Button></form></Wall>;
}
export function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState(''); const [tried, setTried] = useState(false); const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false); const toast = useToast();
  const submit = async () => {
    setTried(true); setError(null); if (!strong(password)) return;
    setBusy(true); const { error: e } = await supabase.auth.updateUser({ password }); setBusy(false);
    if (e) { setError(e.code === 'same_password' ? "Choose a password you haven't used before." : lost(e) ? NO_ANSWER : "We couldn't save that password. Try again."); return; }
    clearNewPassword(); toast('Password saved'); onDone();
  };
  return <Wall title="Set a new password" picture={<Thing name="lock" />}><form noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
    <PasswordField label="New password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={tried && !strong(password) ? 'Your password needs all three.' : error} /><Rules value={password} />
    <Button look="primary" type="submit" busy={busy}>Save</Button></form></Wall>;
}
export function NoAccess({ email }: { email: string }) {
  const { signOut } = useSession();
  return <Wall title="This page is for Roam staff" big picture={<Thing name="lock" size={72} />}>{who(email)}<Button look="primary" onClick={() => void signOut()}>Use another account</Button><Button onClick={() => window.location.assign('/')}>Open Roam Plug</Button></Wall>;
}

/** Only someone with an invite makes an account here. The email they type must be the invited one: the server checks that. */
function CreateAccount({ next, onBack }: { next: string; onBack: () => void }) {
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [tried, setTried] = useState(false); const [busy, setBusy] = useState(false); const [sent, setSent] = useState(false); const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setTried(true); setError(null); if (name.trim().length < 2 || !isEmail(email) || !strong(password)) return;
    setBusy(true); rememberNext(next); const { data, error: e } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { full_name: name.trim() }, emailRedirectTo: redirectTo() } }); setBusy(false);
    if (e) setError(e.code === 'user_already_exists' ? 'That email already has an account. Sign in instead.' : e.status === 429 ? TOO_MANY : lost(e) ? NO_ANSWER : e.code === 'weak_password' ? 'Choose a stronger password.' : "We couldn't make your account. Try again.");
    else if (!data.session) setSent(true);
  };
  if (sent) return <Wall title="Check your email" picture={<Thing name="message" />}><p className="text-center">We sent a link to <span className="font-semibold">{email.trim()}</span>. Open it in this browser.</p><Button onClick={onBack}>I have an account</Button></Wall>;
  return <Wall title="Create your account" picture={<Thing name="staff" />}><form noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
    <TextField label="Your name" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} error={tried && name.trim().length < 2 ? 'Type your name.' : null} />
    <TextField label="Email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={tried && !isEmail(email) ? 'Type your email.' : null} />
    <PasswordField label="Password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={tried && !strong(password) ? 'Your password needs all three.' : null} /><Rules value={password} />
    {error ? <Problem>{error}</Problem> : null}<Button look="primary" type="submit" busy={busy}>Create account</Button><Button onClick={onBack}>I have an account</Button></form></Wall>;
}
const TOKEN = 'plug-admin-invite';
type InviteLook = { state: 'open' | 'unconfirmed' | 'other_email' | 'expired' | 'cancelled' | 'used' | 'mine' | 'staff' | 'ended'; access?: Access; by?: string };
const ENDED: Partial<Record<InviteLook['state'], string>> = { expired: 'This invite has expired', cancelled: 'This invite was cancelled', used: 'This invite was used already', ended: 'This invite has ended' };
/** The email's link keeps its secret after the #, so it never reaches a server's log. `step`: the second sign-in step, which has to come first. */
export function Invite({ me, step }: { me: Me | null; step: ReactNode }) {
  const nav = useNavigate(); const toast = useToast(); const { signOut } = useSession(); const [making, setMaking] = useState(false); const [ready, setReady] = useState(false);
  const [token] = useState(() => { const t = window.location.hash.slice(1); if (/^[0-9a-f]{64}$/i.test(t)) { sessionStorage.setItem(TOKEN, t); return t; } return sessionStorage.getItem(TOKEN) ?? ''; });
  useEffect(() => { const on = () => { if (/^#[0-9a-f]{64}$/i.test(window.location.hash)) window.location.reload(); }; window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on); }, []); // another invite, pasted over this one
  const cleaned = useRef(false); useEffect(() => { if (window.location.hash && !cleaned.current) { cleaned.current = true; nav('/invite', { replace: true }); } }, [nav]);
  const leave = () => { sessionStorage.removeItem(TOKEN); nav('/', { replace: true }); };
  const look = useQuery({ queryKey: ['invite', token, me?.id], enabled: !!token && !!me, staleTime: 0, queryFn: () => api<InviteLook>('/explorer/plug-admin/staff/look', { method: 'POST', body: { token } }) });
  const accept = useSave<void>((_a, key) => api('/explorer/plug-admin/staff/accept', { method: 'POST', key, body: { token } }), () => { sessionStorage.removeItem(TOKEN); toast('Welcome to Roam Plug Admin'); void nav('/', { replace: true }); window.dispatchEvent(new Event('plug-admin-joined')); });
  const next = `/invite#${token}`; const paper = <Thing name="staff" />;
  const over = (title: string, text?: string) => <Wall title={title} picture={paper}><p className="text-center">{text ?? 'Ask a Roam Plug Admin owner for a new one.'}</p><Button look="primary" onClick={leave}>{me?.access ? 'Open Roam Plug Admin' : 'Go to sign in'}</Button></Wall>;
  if (!token) return over('This invite has ended');
  if (!me) return making ? <CreateAccount next={next} onBack={() => setMaking(false)} /> : <SignIn next={next} title="You're invited" lead={<p>Sign in with the email that got the invite.</p>} onCreate={() => setMaking(true)} />;
  if (look.isPending) return <Wall title="You're invited" picture={paper}><span role="status" aria-label="Loading" className="grid place-items-center py-6 text-primary"><Spinner /></span></Wall>;
  if (look.isError) return <Wall title="You're invited" picture={paper}><Problem>{messageOf(look.error)}</Problem><Button look="primary" icon="refresh" busy={look.isFetching} onClick={() => void look.refetch()}>Try again</Button></Wall>;
  const v = look.data; const other = <Button onClick={() => { rememberNext(next); void signOut(); }}>Use another account</Button>;
  if (v.state === 'staff' || v.state === 'mine') return over("You're already staff", 'This sign-in opens Roam Plug Admin.');
  if (v.state === 'other_email') return <Wall title="This invite is for another email" picture={paper}>{who(me.email)}{other}</Wall>;
  if (v.state === 'unconfirmed') return <Wall title="Confirm your email first" picture={paper}><p className="text-center">Open the link we sent to <span className="font-semibold">{me.email}</span>, then try again.</p><Button look="primary" icon="refresh" busy={look.isFetching} onClick={() => void look.refetch()}>Try again</Button>{other}</Wall>;
  if (v.state !== 'open') return over(ENDED[v.state] ?? 'This invite has ended');
  if (ready && !me.secondStep) return <>{step}</>;
  return (
    <Wall title="You're invited" picture={paper}>
      <p><span className="font-semibold">{v.by}</span> invited you to Roam Plug Admin as <span className="font-semibold">{accessName[v.access!]}</span>.</p>
      <p className="soft flex min-h-14 items-center gap-3 px-4 font-semibold"><Icon name={accessIcon[v.access!]} size={22} className="text-primary" />{accessWhat[v.access!]}</p>{who(me.email)}
      {accept.error ? <Problem>{accept.error.message}</Problem> : null}
      <Button look="primary" busy={accept.busy} onClick={() => (me.secondStep ? void accept.run() : setReady(true))}>{me.secondStep ? 'Accept' : 'Next'}</Button>{other}
    </Wall>
  );
}
