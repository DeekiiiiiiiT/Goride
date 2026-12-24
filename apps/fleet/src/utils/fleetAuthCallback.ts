import { createPhoneAuthReturn } from '@roam/auth-client/phoneAuthReturn';
import { supabase } from './supabase/client';

/** Google and Apple links that come back into the phone app. */
export const fleetAuthReturn = createPhoneAuthReturn({
  app: 'roam-fleet',
  storageKey: () => (supabase.auth as unknown as { storageKey: string }).storageKey,
  swap: async code => (await supabase.auth.exchangeCodeForSession(code)).error,
});
