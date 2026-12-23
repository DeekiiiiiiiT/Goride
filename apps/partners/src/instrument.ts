import * as Sentry from '@sentry/react';
import { Capacitor } from '@capacitor/core';

const dsn = import.meta.env.VITE_SENTRY_DSN;
/** Invite and sign-in links carry a secret in the address: it never goes into a report. */
const plain = (url: unknown) => (typeof url === 'string' ? url.replace(/#.*$/, '').replace(/([?&]code=)[^&]*/g, '$1') : url);
const clean = <E extends { request?: { url?: string } }>(e: E): E => { if (e.request?.url) e.request.url = plain(e.request.url) as string; return e; };
if (dsn) {
  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    tracesSampleRate: 0.1,
    tracePropagationTargets: ['localhost', /^\//],
    beforeBreadcrumb: (b) => { for (const k of ['from', 'to', 'url']) if (b.data?.[k]) b.data[k] = plain(b.data[k]); return b; },
    beforeSend: clean, beforeSendTransaction: clean,
  });
  if (Capacitor.isNativePlatform()) {
    Sentry.setTag('app', 'android');
    void import('@capacitor/app').then(({ App }) => App.getInfo()).then((i) => Sentry.setTag('app_version', `${i.version} (${i.build})`)).catch(() => undefined);
  }
}
