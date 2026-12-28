import { useSyncExternalStore } from 'react';

const subscribe = (tell: () => void) => {
  window.addEventListener('online', tell);
  window.addEventListener('offline', tell);
  return () => {
    window.removeEventListener('online', tell);
    window.removeEventListener('offline', tell);
  };
};

/** False when the device says it has no internet. True doesn't promise a working connection. */
export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine);

export const CANNOT_REACH = 'Can’t reach Dominion. Check your signal and try again.';

/** The browser's own words for "the request never got an answer" (Chrome, Firefox, Safari, and the 15-second limit in utils/supabase/client.ts). */
export const isNoAnswer = (message: string | undefined) => /failed to fetch|networkerror|load failed|network request failed|aborted/i.test(message ?? '');
