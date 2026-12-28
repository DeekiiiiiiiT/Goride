import { KeyRound } from 'lucide-react';
import type { PasswordRecoveryView } from '@roam/auth-client';
import { VaultGate, VaultGo, VaultHead, VaultNote, VaultOpening, VaultPassword } from '../vault/VaultGate';

/** Dominion's look for the screen behind the emailed reset link. */
export function VaultRecovery({ phase, error, submitting, password, confirm, setPassword, setConfirm, submit, signInHref }: PasswordRecoveryView) {
  if (phase === 'loading') return <VaultOpening />;
  if (phase !== 'form') {
    const done = phase === 'done';
    return (
      <VaultGate mood="locked" error={done ? null : error}>
        <div className="dv-mid">
          <h1>{done ? 'Password saved' : 'This link has expired'}</h1>
          {done ? null : <p>Ask for a new one from the sign-in screen.</p>}
          <a className="dv-btn is-go" href={signInHref}>{done ? 'Sign in' : 'Back to sign in'}</a>
        </div>
      </VaultGate>
    );
  }
  return (
    <VaultGate mood="locked" busy={submitting} error={error} onSubmit={submit}>
      <VaultHead title="New password" />
      {error ? <VaultNote kind="bad">{error}</VaultNote> : null}
      <VaultPassword first id="new-password" label="New password (8 or more characters)" autoComplete="new-password" value={password} onChange={setPassword} invalid={!!error} />
      <VaultPassword id="confirm-password" label="Type it again" autoComplete="new-password" value={confirm} onChange={setConfirm} invalid={!!error} />
      <VaultGo busy={submitting} busyText="Saving" icon={<KeyRound size={19} aria-hidden />}>Save password</VaultGo>
    </VaultGate>
  );
}
