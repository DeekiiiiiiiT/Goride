import { createPhoneAuthReturn } from '@roam/auth-client/phoneAuthReturn';
import { signalMonitor } from '../services/offline/signal';
import { swapSignInCode } from './driverSignInSecret';
import { supabase } from './supabase/client';

/** Google, Apple and email-confirm links that come back into the phone app. */
export const driverAuthReturn = createPhoneAuthReturn({
  app: 'roam-driver',
  storageKey: () => (supabase.auth as unknown as { storageKey: string }).storageKey,
  swap: async code => {
    // Back from the browser the app may still think there is no signal, and would refuse the swap
    // without trying. The code works once, so look for real first.
    if (signalMonitor.getState().status === 'offline') await signalMonitor.checkNow();
    return swapSignInCode(code);
  },
});
