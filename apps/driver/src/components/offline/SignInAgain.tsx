import React, { useState } from 'react';
import { KeyRound, Smartphone } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useOffline } from '../providers/OfflineProvider';
import { DriverLoginPage } from '../auth/DriverLoginPage';

export const SIGN_IN_AGAIN_TITLE = 'Sign in again to send';
export const SIGN_IN_AGAIN_BODY = 'Sign in again to send. You can still save — your items stay on this phone.';

export function savedOnPhoneLine(n: number): string | null {
  if (n <= 0) return null;
  return n === 1 ? '1 item is saved on this phone.' : `${n} items are saved on this phone.`;
}

/**
 * P0.3 sending lock (plan 4.2, Stitch sign_in_again_to_send_still_saving). The shell, the saved
 * copy and every Save keep working; only sending waits. "Not now" hides the card for this visit.
 */
export function SignInAgainCard() {
  const { sendLocked, openSignInAgain } = useAuth();
  const { queue } = useOffline();
  const [hidden, setHidden] = useState(false);
  if (!sendLocked || hidden) return null;
  const line = savedOnPhoneLine(queue.length);
  return (
    <div className="mx-auto w-full max-w-lg px-4 pt-3 safe-x sm:max-w-2xl md:max-w-3xl lg:max-w-4xl">
      <section
        role="status"
        aria-live="polite"
        aria-labelledby="sign-in-again-title"
        className="rounded-2xl border border-slate-200 border-l-4 border-l-amber-400 bg-white p-4 shadow-sm dark:border-slate-700/70 dark:border-l-amber-400 dark:bg-slate-900/80"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300">
            <KeyRound className="h-5 w-5" aria-hidden />
          </span>
          <h2 id="sign-in-again-title" className="text-lg font-semibold text-slate-900 dark:text-white">
            {SIGN_IN_AGAIN_TITLE}
          </h2>
        </div>
        <p className="mt-3 text-[15px] leading-snug text-slate-700 dark:text-slate-200">{SIGN_IN_AGAIN_BODY}</p>
        {line && (
          <p className="mt-2 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
            <Smartphone className="h-4 w-4 shrink-0" aria-hidden />
            {line}
          </p>
        )}
        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            onClick={openSignInAgain}
            className="min-h-[48px] flex-1 rounded-xl bg-emerald-600 px-4 text-[15px] font-semibold text-white transition-colors hover:bg-emerald-700 active:scale-[0.99] dark:bg-emerald-500 dark:text-emerald-950 dark:hover:bg-emerald-400"
          >
            Sign in again
          </button>
          <button
            type="button"
            onClick={() => setHidden(true)}
            className="min-h-[48px] rounded-xl px-4 text-[15px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
          >
            Not now
          </button>
        </div>
      </section>
    </div>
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
