import React, { useState } from 'react';
import { Smartphone } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useOffline } from '../providers/OfflineProvider';
import { CockpitSheet } from '../cockpit/CockpitSheet';
import { DriverLoginPage } from '../auth/DriverLoginPage';

export const SIGN_IN_AGAIN_TITLE = 'Sign in again to send';
export const SIGN_IN_AGAIN_BODY = 'Sign in again to send. You can still save — your items stay on this phone.';

export function savedOnPhoneLine(n: number): string | null {
  if (n <= 0) return null;
  return n === 1 ? '1 item is saved on this phone.' : `${n} items are saved on this phone.`;
}

/**
 * P0.3 sending lock (plan 4.2). Urgent, so it opens over the page; nothing on the page moves. The
 * saved copy and every Save keep working; only sending waits. "Not now" closes it for this visit
 * and the bell keeps it.
 */
export function SignInAgainPopup() {
  const { sendLocked, openSignInAgain } = useAuth();
  const { queue } = useOffline();
  const [hidden, setHidden] = useState(false);
  const line = savedOnPhoneLine(queue.length);
  return (
    <CockpitSheet
      open={sendLocked && !hidden}
      onOpenChange={(o) => (!o ? setHidden(true) : undefined)}
      title={SIGN_IN_AGAIN_TITLE}
      layer={130}
      footer={
        <>
          <button type="button" onClick={() => setHidden(true)} className="ck-btn ck-btn-secondary w-full">
            Not now
          </button>
          <button
            type="button"
            onClick={() => {
              setHidden(true);
              openSignInAgain();
            }}
            className="ck-btn ck-btn-primary w-full"
          >
            Sign in again
          </button>
        </>
      }
    >
      <p className="text-[16px] leading-snug ck-text">You can still save. Your items stay on this phone.</p>
      {line ? (
        <p className="mt-3 flex items-center gap-2 text-[15px] ck-muted">
          <Smartphone className="h-5 w-5 shrink-0" aria-hidden />
          {line}
        </p>
      ) : null}
    </CockpitSheet>
  );
}

/**
 * The sign-in screen opened from the card. Nothing is wiped: the same driver signing in unlocks
 * and sends; another driver signing in sees none of the first driver's work (it stays locked).
 */
export function SignInAgainScreen() {
  const { user, closeSignInAgain } = useAuth();
  return <DriverLoginPage signInAgain={{ email: user?.email ?? undefined, onBack: closeSignInAgain }} />;
}
