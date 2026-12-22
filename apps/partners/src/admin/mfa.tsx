import { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/auth';
import { useTitle } from '../lib/device';
import { useSession } from '../lib/session';
import { BoltTile } from '../shell/frame';
import { Badge, Button, Icon, Notice, Spinner } from '../ui/kit';
import { useToast } from '../ui/overlay';

const ISSUER = 'Roam Plug Admin';
/** The second sign-in step for Roam staff (same steps as Dominion's PlatformStaffMfaStep). */
export function SecondStep() {
  useTitle('One more step'); const { signOut } = useSession(); const qc = useQueryClient(); const toast = useToast(); const started = useRef(false); const box = useRef<HTMLInputElement>(null);
  const [factor, setFactor] = useState<string | null>(null); const [setup, setSetup] = useState<{ uri: string; secret: string } | null>(null); const [code, setCode] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(true); const [stuck, setStuck] = useState(false);
  const begin = useCallback(async () => {
    setBusy(true); setError(''); setStuck(false);
    try {
      const { data, error: e } = await supabase.auth.mfa.listFactors(); if (e) throw e;
      const ready = data.totp.find((f) => f.status === 'verified'); if (ready) { setFactor(ready.id); return; }
      // A set-up that was never finished can't be shown again: start a new one.
      for (const f of data.all.filter((x) => x.factor_type === 'totp' && x.status !== 'verified')) await supabase.auth.mfa.unenroll({ factorId: f.id });
      const { data: made, error: no } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `${ISSUER} ${Date.now()}`, issuer: ISSUER }); if (no) throw no;
      setFactor(made.id); setSetup({ uri: made.totp.uri, secret: made.totp.secret });
    } catch { setStuck(true); setError("We couldn't start this step. Try again."); } finally { setBusy(false); }
  }, []);
  useEffect(() => { if (!started.current) { started.current = true; void begin(); } }, [begin]);
  const confirm = async () => {
    if (!factor || busy) return; if (code.length !== 6) { setError('Enter all 6 numbers.'); return; }
    setBusy(true); setError('');
    try {
      const { data: ask, error: a } = await supabase.auth.mfa.challenge({ factorId: factor }); if (a) throw a;
      const { error: v } = await supabase.auth.mfa.verify({ factorId: factor, challengeId: ask.id, code }); if (v) throw v;
      await supabase.auth.refreshSession(); await qc.invalidateQueries({ queryKey: ['me'] });
    } catch (e) { setError((e as { status?: number }).status === 429 ? 'Too many tries. Wait a minute, then try again.' : "That code didn't work. Try the next one."); setCode(''); box.current?.focus(); } finally { setBusy(false); }
  };
  return (
    <div className="glow flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10">
      <div className="flex items-center gap-3"><BoltTile size={36} /><span className="num font-bold">Roam Plug Partners</span><Badge look="link">Admin</Badge></div>
      <form noValidate className="card flex w-full max-w-[440px] flex-col items-center gap-5 p-6 text-center" onSubmit={(e) => { e.preventDefault(); void confirm(); }}>
        <span className="grid h-16 w-16 place-items-center rounded-full border-2 border-primary text-primary shadow-[var(--app-shadow-glow)]"><Icon name="shield_lock" size={30} /></span>
        <div><h1>One more step</h1><p className="mt-1 text-muted">{setup ? 'Scan this with your authenticator app, then enter the 6-digit code.' : 'Enter the 6-digit code from your authenticator app.'}</p></div>
        {!factor && busy ? <Spinner /> : null}
        {setup ? <><div className="rounded-xl bg-white p-3"><QRCodeSVG value={setup.uri} size={176} /></div><div className="flex w-full items-center gap-3"><code className="num min-w-0 flex-1 break-all text-[13px]">{setup.secret}</code><Button onClick={() => void navigator.clipboard.writeText(setup.secret).then(() => toast('Copied'))}>Copy key</Button></div></> : null}
        {factor ? <label className="relative block w-full"><span className="sr-only">6-digit code</span>
          <input ref={box} autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => { setError(''); setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); }} className="peer absolute inset-0 z-10 h-full w-full cursor-text opacity-0" />
          <span aria-hidden="true" className="grid grid-cols-6 gap-2">{[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className={`num grid h-14 place-items-center rounded-xl border bg-raised text-[22px] font-bold ${i === Math.min(code.length, 5) ? 'border-primary' : 'border-control'}`}>{code[i] ?? ''}</span>)}</span></label> : null}
        {error ? <div className="w-full text-left"><Notice look="out">{error}</Notice></div> : null}
        <div className="flex w-full flex-col gap-3">{stuck ? <Button look="primary" icon="refresh" busy={busy} onClick={() => void begin()}>Try again</Button> : <Button look="primary" type="submit" busy={busy && !!factor} disabled={!factor}>Confirm</Button>}<Button onClick={() => void signOut()}>Sign out</Button></div>
      </form>
    </div>
  );
}
