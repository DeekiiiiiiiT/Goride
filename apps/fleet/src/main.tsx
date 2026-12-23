import './instrument';

import { createRoot } from 'react-dom/client';
import * as Sentry from '@sentry/react';
import App from './App';
import { AccountDeletedNotice } from '@roam/ui';
import { initFleetNative } from './capacitor-native';
import './index.css';

void initFleetNative();
// Load the icon letters now, so a page opened after the signal drops shows icons, not their names.
void document.fonts?.load("24px 'Material Symbols Outlined'").catch(() => {});

createRoot(document.getElementById('root')!).render(
  <Sentry.ErrorBoundary fallback={<p>Something went wrong. Please refresh the page.</p>}>
    <App />
    <AccountDeletedNotice look="roam-fleet" />
  </Sentry.ErrorBoundary>,
);
