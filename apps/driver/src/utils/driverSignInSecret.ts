import { supabase } from './supabase/client';

/**
 * The secret that goes with a one-time sign-in code (phone app). The auth client keeps only one, and
 * wipes it when a sign-out finishes late or an email is not sent again, although the browser or the
 * first email can still bring back a good code. So keep our own copy until a code is swapped.
 */
const KEPT = 'roam-driver-sign-in-secret';
const clientKey = () => `${(supabase.auth as unknown as { storageKey: string }).storageKey}-code-verifier`;

/** Call once Google or Apple is about to open, or the email was really sent. */
export function keepSignInSecret(): void {
  try {
    const secret = localStorage.getItem(clientKey());
    if (secret) localStorage.setItem(KEPT, secret);
  } catch {
    /* no storage: the client's own copy is all there is */
  }
}

/** Swap the code with the kept secret. Gives back the error, or null when signed in. */
export async function swapSignInCode(code: string): Promise<unknown> {
  // Waits its turn behind a sign-out that is still finishing: that one wipes the secret at its end.
  await supabase.auth.getSession().catch(() => undefined);
  const kept = localStorage.getItem(KEPT);
  if (kept) localStorage.setItem(clientKey(), kept);
  localStorage.removeItem(KEPT);
  return (await supabase.auth.exchangeCodeForSession(code)).error;
}
