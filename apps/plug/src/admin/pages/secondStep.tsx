import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/auth';
import { usePhone } from '../lib/device';
import { useSession } from '../lib/session';
import type { Me } from '../lib/types';
import { Wall } from '../frame';
import { Avatar, Button, cx, Problem, RoundButton, Spinner, Thing } from '../ui/kit';
import { Sheet, useToast } from '../ui/overlay';

const NAME = 'Roam Plug Admin';
/** Six boxes that are one field, so pasting and the phone's own suggestion work. */
function Six({ value, onValue, busy, focus }: { value: string; onValue: (v: string) => void; busy: boolean; focus: number }) {
  const box = useRef<HTMLInputElement>(null); useEffect(() => { box.current?.focus({ preventScroll: true }); }, [focus]);
  return <label className="relative block"><span className="mb-2 block text-[14px] font-semibold">Type the 6 numbers</span>
    <input ref={box} data-autofocus readOnly={busy} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={value} onChange={(e) => onValue(e.target.value.replace(/\D/g, '').slice(0, 6))} className="peer absolute inset-x-0 bottom-0 z-10 h-14 w-full cursor-text opacity-0" />
    <span aria-hidden="true" className="group grid grid-cols-6 gap-2">{[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className={cx('num grid h-14 place-items-center rounded-xl border-[1.5px] bg-surface text-[24px] font-extrabold', i === Math.min(value.length, 5) ? 'border-primary shadow-[0_0_0_3px_color-mix(in_srgb,var(--app-primary)_30%,transparent)]' : 'border-control')}>{value[i] ?? ''}</span>)}</span></label>;
}
type SetUp = { id: string; uri: string; secret: string };
/** Starts a new code, or finds the one they have. `fresh`: always a new one, to put in place of the old. */
function useFactor(fresh?: boolean) {
  const [factor, setFactor] = useState<string | null>(null); const [setup, setSetup] = useState<SetUp | null>(null); const [failed, setFailed] = useState(false); const started = useRef(false);
  const begin = useCallback(async () => {
    setFailed(false);
    try {
      const { data, error } = await supabase.auth.mfa.listFactors(); if (error) throw error;
      const ready = data.totp.find((f) => f.status === 'verified'); if (ready && !fresh) { setFactor(ready.id); return; }
      // A set-up that was never finished can't be shown again: start a new one.
      for (const f of data.all.filter((x) => x.factor_type === 'totp' && x.status !== 'verified')) await supabase.auth.mfa.unenroll({ factorId: f.id });
      const { data: made, error: no } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `${NAME} ${Date.now()}`, issuer: NAME }); if (no) throw no;
      setFactor(made.id); setSetup({ id: made.id, uri: made.totp.uri, secret: made.totp.secret });
    } catch { setFailed(true); }
  }, [fresh]);
  useEffect(() => { if (!started.current) { started.current = true; void begin(); } }, [begin]);
  return { factor, setup, failed, begin };
}
function useCode(factor: string | null, done: () => Promise<void>) {
  const [code, setCode] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [tries, setTries] = useState(0);
  const confirm = async () => {
    if (!factor || busy) return; if (code.length !== 6) { setError('Type all 6 numbers.'); return; }
    setBusy(true); setError('');
    try {
      const { data: ask, error: a } = await supabase.auth.mfa.challenge({ factorId: factor }); if (a) throw a;
      const { error: v } = await supabase.auth.mfa.verify({ factorId: factor, challengeId: ask.id, code }); if (v) throw v;
      await done();
    } catch (e) { const s = (e as { status?: number }).status; setError(s === 429 ? 'Too many tries. Wait a minute, then try again.' : !s || s >= 500 ? "Roam didn't answer. Try again." : "Those numbers didn't work. Try the next ones."); setCode(''); setTries((n) => n + 1); } finally { setBusy(false); }
  };
  return { code, setCode: (v: string) => { setError(''); setCode(v); }, error, busy, confirm, tries };
}
/** The picture to scan on a computer; on a phone the code app is on the same phone, so a button opens it. */
function HowTo({ s }: { s: SetUp }) {
  const phone = usePhone(); const toast = useToast(); const [typed, setTyped] = useState(false);
  const key = <div className="soft flex items-center gap-3 py-2 pl-4 pr-2"><span className="min-w-0 flex-1"><span className="block text-[13px] text-muted">Key</span><code className="num block break-all text-[16px] font-bold tracking-wide">{s.secret.replace(/(.{4})(?=.)/g, '$1 ')}</code></span><RoundButton icon="content_copy" label="Copy the key" onClick={() => void navigator.clipboard.writeText(s.secret).then(() => toast('Copied'), () => toast("Couldn't copy it. Type it instead.", true))} /></div>;
  if (phone) return <><a href={s.uri} className="btn btn-secondary">Open my code app</a>{key}</>;
  return <><div className="flex items-center gap-6"><div className="shrink-0 rounded-2xl border border-line bg-white p-3"><QRCodeSVG value={s.uri} size={160} title="Picture to scan" /></div>
    <ol className="relative flex flex-col gap-5 before:absolute before:bottom-4 before:left-[13px] before:top-4 before:w-[3px] before:bg-signal before:content-['']">{['Open your code app', 'Scan this', 'Type the 6 numbers'].map((t, i) => <li key={t} className="relative flex items-center gap-3 font-semibold"><span className="num grid h-[29px] w-[29px] place-items-center rounded-full bg-signal text-[14px] font-extrabold text-deep">{i + 1}</span>{t}</li>)}</ol></div>
    {typed ? key : <Button onClick={() => setTyped(true)}>Can't scan it</Button>}</>;
}

/** Every sign-in: type the code. The first time: set it up. */
export function SecondStep({ me }: { me: Me }) {
  const qc = useQueryClient(); const { signOut } = useSession(); const f = useFactor(); const c = useCode(f.factor, async () => { await supabase.auth.refreshSession(); await qc.invalidateQueries({ queryKey: ['me'] }); });
  const other = <Button onClick={() => void signOut()}>Use another account</Button>; const title = f.setup ? 'Set up your second step' : 'Enter your code'; const wrap = (children: ReactNode) => <Wall title={title} wide={!!f.setup} picture={<Thing name="staff" />}>{children}</Wall>;
  if (f.failed) return wrap(<><Problem>We couldn't start this step.</Problem><Button look="primary" icon="refresh" onClick={() => void f.begin()}>Try again</Button>{other}</>);
  if (!f.factor) return wrap(<span role="status" aria-label="Loading" className="grid place-items-center py-10 text-primary"><Spinner /></span>);
  return wrap(<form noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void c.confirm(); }}>
    {f.setup ? <HowTo s={f.setup} /> : <div className="flex items-center gap-3"><Avatar name={me.name} /><span className="min-w-0"><span className="block font-semibold">{me.name}</span><span className="block truncate text-[14px] text-muted">{me.email}</span></span></div>}
    <Six value={c.code} onValue={c.setCode} busy={c.busy} focus={c.tries} />{c.error ? <Problem>{c.error}</Problem> : null}
    <Button look="primary" type="submit" busy={c.busy}>{f.setup ? 'Turn on' : 'Continue'}</Button>{other}</form>);
}
/** From My account: a new code app takes the old one's place. The old one works until the new one does. */
export function ChangeSecondStep({ onClose }: { onClose: () => void }) {
  const toast = useToast(); const f = useFactor(true);
  const c = useCode(f.factor, async () => {
    const { data } = await supabase.auth.mfa.listFactors(); let left = false;
    for (const old of data?.totp.filter((x) => x.id !== f.factor) ?? []) { const { error } = await supabase.auth.mfa.unenroll({ factorId: old.id }); if (error) left = true; }
    await supabase.auth.refreshSession(); toast(left ? "The new one works. The old one couldn't be turned off." : 'Second step changed', left); onClose();
  });
  return <Sheet title="Change your second step" thing="staff" onClose={onClose} onSubmit={() => void c.confirm()} footer={<><Button onClick={onClose}>Not now</Button><Button look="primary" type="submit" busy={c.busy} disabled={!f.factor}>Turn on</Button></>}>
    {f.failed ? <><Problem>We couldn't start this step.</Problem><Button icon="refresh" onClick={() => void f.begin()}>Try again</Button></> : f.setup ? <><HowTo s={f.setup} /><Six value={c.code} onValue={c.setCode} busy={c.busy} focus={c.tries} />{c.error ? <Problem>{c.error}</Problem> : null}</> : <span role="status" aria-label="Loading" className="grid place-items-center py-10 text-primary"><Spinner /></span>}</Sheet>;
}
