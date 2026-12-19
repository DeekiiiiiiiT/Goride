import './instrument';
// P0.2: the real signal watcher, before anything makes network calls.
import './services/offline/startSignal';
import { reportPriorWebViewCrashIfAny } from './instrument';

import { createRoot } from 'react-dom/client';
import * as Sentry from '@sentry/react';
import App from './App';
import { initCapacitorNative } from './capacitor-native';
import { setDispatchAuthClient } from '@roam/hauler-dispatch';
import { supabase } from './utils/supabase/client';
import './icons.css';
import './index.css';

setDispatchAuthClient(supabase);

void initCapacitorNative()
  .then(() => reportPriorWebViewCrashIfAny())
  .finally(() => {
    createRoot(document.getElementById('root')!).render(
      <Sentry.ErrorBoundary fallback={<p>Something went wrong. Please refresh the page.</p>}>
        <App />
      </Sentry.ErrorBoundary>,
    );
  });
