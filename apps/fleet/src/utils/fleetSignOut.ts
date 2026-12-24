import { supabase } from './supabase/client';

/**
 * The sign-in page shows at once after "Log out", but the auth client forgets the old sign-in only
 * when the server answers, and then wipes whatever is stored by that time: a new session, or the
 * secret that goes with a Google / Apple sign-in. The server too ends every session the account has
 * by then. So a new sign-in waits here for its turn.
 */
let ending: Promise<void> = Promise.resolve();

const storedKey = () => (supabase.auth as unknown as { storageKey: string }).storageKey;

async function signOutHere(): Promise<void> {
  const before = localStorage.getItem(storedKey());
  try {
    const { error } = await supabase.auth.signOut();
    if (!error) return;
    console.error('Error in supabase signOut:', error);
  } catch (error) {
    console.error('Error in supabase signOut:', error);
  }
  // No answer from the server: the client keeps the session then, but this device must forget it.
  if (before && localStorage.getItem(storedKey()) === before) localStorage.removeItem(storedKey());
}

export function endFleetSignIn(): Promise<void> {
  ending = signOutHere();
  return ending;
}

/** Call before a new sign-in is asked for. Never fails; at once when no sign-out is running. */
export const oldSignInEnded = (): Promise<void> => ending;
