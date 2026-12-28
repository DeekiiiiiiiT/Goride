// Design: docs/stitch/dominion-vault/sample
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, LockOpen, LogOut, RefreshCw } from 'lucide-react';
import { supabase } from '../../utils/supabase/client';
import { TESTCOPY_OWNER_EMAIL, testcopyTotpSecret, totpNow } from './testcopyCode';
import { VaultCode, VaultGate, VaultGo, VaultHead, VaultNoSignal, VaultNote, VaultOpening } from '../vault/VaultGate';
import { CANNOT_REACH, isNoAnswer, useOnline } from '../vault/useOnline';
import { vault } from '../vault/vaultControl';

const ENROLL_NAME = 'Roam Dominion';
const ISSUER = 'Roam Dominion';

type EnrollState = { factorId: string; otpUri: string; secret: string };
type Mode = 'loading' | 'enroll' | 'verify';

function formatMfaError(error: { message?: string } | null | undefined): string {
  const message = error?.message ?? 'Something went wrong. Try again.';
  if (/enroll.*disabled|totp.*disabled/i.test(message)) {
    return 'Authenticator setup is turned off for this login. Ask an engineer to turn on TOTP in Supabase Authentication.';
  }
  if (/already exists/i.test(message)) {
    return 'A previous setup was left unfinished. Try again and scan the new code.';
  }
  if (isNoAnswer(message)) return CANNOT_REACH;
  // Signing in somewhere else with the same account ends a half-finished sign-in.
  if (/session (is )?missing|session.*not.*(found|exist)|jwt.*expired/i.test(message)) return 'This sign-in ended. Sign out and start again.';
  return message;
}

function buildOtpAuthUri(secret: string, accountLabel: string): string {
  const label = encodeURIComponent(`${ISSUER}:${accountLabel}`);
  const issuer = encodeURIComponent(ISSUER);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}`;
}

async function listTotpFactors() {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw new Error(formatMfaError(error));
  return data?.totp ?? [];
}

async function clearUnverifiedFactors(): Promise<void> {
  const factors = await listTotpFactors();
  await Promise.all(
    factors
      .filter((factor) => factor.status !== 'verified')
      .map(async (factor) => {
        const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
        if (error && !/not found/i.test(error.message ?? '')) {
          throw new Error(formatMfaError(error));
        }
      }),
  );
}

async function enrollTotp(): Promise<EnrollState> {
  await clearUnverifiedFactors();
  const names = [ENROLL_NAME, `${ENROLL_NAME} ${Date.now()}`];
  let lastError: { message?: string } | null = null;
  for (const friendlyName of names) {
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName,
    });
    if (!error && data?.id && data.totp) {
      const { data: sessionData } = await supabase.auth.getSession();
      const account = sessionData.session?.user.email ?? 'owner';
      return {
        factorId: data.id,
        otpUri: data.totp.uri || buildOtpAuthUri(data.totp.secret, account),
        secret: data.totp.secret,
      };
    }
    lastError = error;
    if (!/already exists/i.test(error?.message ?? '')) {
      throw new Error(formatMfaError(error));
    }
  }
  throw new Error(formatMfaError(lastError));
}

/** Google or password sign-in is only the first step. Dominion stays locked until this account is at the second step. */
export function StaffMfaStep({
  onCancel,
  onVerified,
}: {
  onCancel: () => void;
  onVerified: () => void;
}) {
  const [mode, setMode] = useState<Mode>('loading');
  const [enroll, setEnroll] = useState<EnrollState | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const started = useRef(false);
  const [fromSignIn] = useState(() => vault.signingIn());
  const online = useOnline();

  const beginEnroll = useCallback(async () => {
    const next = await enrollTotp();
    setEnroll(next);
    setFactorId(next.factorId);
    setMode('enroll');
  }, []);

  const begin = useCallback(async () => {
    setMode('loading');
    setError('');
    try {
      const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (data?.currentLevel === 'aal2') {
        onVerified();
        return;
      }
      const verified = (await listTotpFactors()).find((factor) => factor.status === 'verified');
      if (verified) {
        setFactorId(verified.id);
        setMode('verify');
        // Local test copy only: type the test owner's code for them (see testcopyCode.ts).
        // Only for the test owner (other accounts have their own key), and once more with a fresh
        // code if the first one was made just before the 30-second switch.
        const testSecret = testcopyTotpSecret();
        const { data: who } = await supabase.auth.getUser();
        if (testSecret && who.user?.email?.toLowerCase() === TESTCOPY_OWNER_EMAIL) {
          for (const wait of [0, 1500]) {
            if (wait) await new Promise((r) => setTimeout(r, wait));
            const testCode = await totpNow(testSecret);
            setCode(testCode);
            if (await verifyCode(verified.id, testCode)) break;
          }
        }
        return;
      }
      await beginEnroll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the second step.');
      setMode('verify');
    }
  }, [beginEnroll, onVerified]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void begin();
  }, [begin]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!factorId) return;
    const trimmed = code.trim();
    if (!/^\d{6}$/.test(trimmed)) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    await verifyCode(factorId, trimmed);
  };

  async function verifyCode(factorId: string, trimmed: string): Promise<boolean> {
    setBusy(true);
    setError('');
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId });
      if (challengeError || !challenge?.id) throw new Error(formatMfaError(challengeError));
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code: trimmed,
      });
      if (verifyError) throw new Error(isNoAnswer(verifyError.message) ? CANNOT_REACH : 'That code was not accepted. Try the next one.');
      await supabase.auth.refreshSession();
      const { data: level } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (level?.currentLevel !== 'aal2') {
        throw new Error('That code was not accepted. Try the next one.');
      }
      onVerified();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That code was not accepted.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  const copyKey = async (secret: string) => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Couldn’t copy. Type the key by hand.');
    }
  };

  const restart = async () => {
    setBusy(true);
    setError('');
    setCode('');
    setEnroll(null);
    setFactorId(null);
    try {
      await beginEnroll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start a new code.');
    } finally {
      setBusy(false);
    }
  };

  // A saved session is being checked: nothing to fill in yet, so only the door.
  if (mode === 'loading' && !fromSignIn) return <VaultOpening onSignOut={onCancel} />;

  const working = busy || mode === 'loading';
  // Still setting up while a new code is on its way, or when it didn't come: "New code" must stay.
  const setup = mode === 'enroll';
  const stuck = !!error && !factorId;
  return (
    <VaultGate mood={online ? 'half' : 'offline'} busy={working} error={error} wide={setup} onSubmit={(event) => void submit(event)}>
      <VaultHead title={setup ? 'Set up your code' : 'Authenticator code'} step={2} />
      <VaultNoSignal />
      {error ? <VaultNote kind="bad">{error}</VaultNote> : null}
      {setup && enroll ? (
        <div className="dv-qr">
          <div className="dv-qr-pic"><QRCodeSVG value={enroll.otpUri} level="M" title="Code to scan with your authenticator app" /></div>
          <div>
            Scan with your authenticator app, or type this key
            <code>{enroll.secret}</code>
            <button type="button" className="dv-btn" onClick={() => void copyKey(enroll.secret)}>
              {copied ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />}{copied ? 'Copied' : 'Copy key'}
            </button>
          </div>
        </div>
      ) : null}
      <VaultCode value={code} onChange={setCode} invalid={!!error && !!factorId} />
      <VaultGo busy={working} disabled={!factorId} icon={<LockOpen size={19} aria-hidden />}>{setup ? 'Finish setup' : 'Unlock'}</VaultGo>
      <div className={`dv-pair${setup || stuck ? '' : ' is-one'}`}>
        {setup ? <button type="button" className="dv-btn" disabled={busy} onClick={() => void restart()}><RefreshCw size={18} aria-hidden />New code</button> : null}
        {stuck && !setup ? <button type="button" className="dv-btn" disabled={working} onClick={() => void begin()}><RefreshCw size={18} aria-hidden />Try again</button> : null}
        <button type="button" className="dv-btn" onClick={onCancel}><LogOut size={18} aria-hidden />Sign out</button>
      </div>
    </VaultGate>
  );
}
