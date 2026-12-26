import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Car, Loader2, Sparkles } from 'lucide-react';
import { checkForUpdate, saidLater, sayLater, startUpdate, type UpdateOffer } from '../../utils/appUpdate';
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogTitle } from '../ui/responsive-dialog';

const ASK_AGAIN_MS = 60 * 60 * 1000;

/**
 * Installed app only: asks to update when the store has a newer version. It shows on the Dashboard, where the app
 * always opens, with nothing else open and with a signal, so it never lands on a payment or a week being closed.
 */
export function AppUpdateGate({ home }: { home: boolean }) {
  const [offer, setOffer] = useState<UpdateOffer | null>(null);
  const [later, setLater] = useState(saidLater);
  const [signal, setSignal] = useState(() => navigator.onLine);
  const askedAt = useRef(0);

  const ask = useCallback(async () => {
    if (Date.now() - askedAt.current < ASK_AGAIN_MS) return;
    askedAt.current = Date.now();
    const next = await checkForUpdate();
    // Couldn't ask, or updated meanwhile: try again on the next return to the app.
    if (!next) askedAt.current = 0;
    setOffer(next);
    setLater(saidLater());
  }, []);

  useEffect(() => {
    const on = () => setSignal(navigator.onLine);
    window.addEventListener('online', on);
    window.addEventListener('offline', on);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', on);
    };
  }, []);

  useEffect(() => {
    if (!signal || !Capacitor.isNativePlatform()) return;
    void ask();
    const on = () => {
      if (document.visibilityState === 'visible') void ask();
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [ask, signal]);

  const wanted = Boolean(offer) && signal && home && (offer!.must || !later);
  const clear = useNothingElseOpen(wanted);
  if (!offer || !wanted || !clear) return null;
  return offer.must ? (
    <MustUpdate />
  ) : (
    <NewVersion
      whatsNew={offer.whatsNew}
      onLater={() => {
        sayLater();
        setLater(true);
      }}
    />
  );
}

/** Waits for any sheet, menu or pop-up to be closed, then stays true. */
function useNothingElseOpen(wanted: boolean): boolean {
  const [clear, setClear] = useState(false);
  useEffect(() => {
    if (!wanted) {
      setClear(false);
      return;
    }
    if (clear) return;
    const look = () => {
      if (!document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"]')) setClear(true);
    };
    look();
    const t = setInterval(look, 1000);
    return () => clearInterval(t);
  }, [wanted, clear]);
  return clear;
}

function useUpdateButton() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const press = async () => {
    setBusy(true);
    setFailed(false);
    await startUpdate().catch(() => setFailed(true));
    setBusy(false);
  };
  return {
    button: (
      <>
        {failed ? (
          <p role="alert" className="text-center text-[14px] text-[#be123c]">
            Couldn't open the store. Try again.
          </p>
        ) : null}
        <button
          type="button"
          onClick={press}
          disabled={busy}
          aria-busy={busy || undefined}
          className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#4f46e5] to-[#0369a1] text-[16px] font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.28)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] disabled:opacity-70"
        >
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : null}
          Update
        </button>
      </>
    ),
    busy,
  };
}

/** The app's tile inside a dusk ring that draws itself once. */
function Hero({ size }: { /** A CSS length: short screens get a smaller one. */ size: string }) {
  return (
    <div className="relative mx-auto flex shrink-0 items-center justify-center" style={{ width: size, height: size }} aria-hidden>
      <span className="absolute inset-[-12%] rounded-full bg-[radial-gradient(circle,rgba(79,70,229,0.16)_0%,rgba(14,165,233,0.10)_45%,transparent_70%)]" />
      <svg viewBox="0 0 220 220" className="absolute inset-0 h-full w-full -rotate-90">
        <defs>
          <linearGradient id="fleet-update-ring" x1="0%" x2="100%" y1="0%" y2="100%">
            <stop offset="0%" stopColor="#4f46e5" />
            <stop offset="100%" stopColor="#0ea5e9" />
          </linearGradient>
        </defs>
        <circle cx="110" cy="110" r="88" fill="none" stroke="#e0e7ff" strokeWidth="6" />
        <circle cx="110" cy="110" r="88" fill="none" stroke="url(#fleet-update-ring)" strokeWidth="6" strokeLinecap="round" pathLength={1} className="fleet-update-sweep" />
      </svg>
      <span
        className="relative flex items-center justify-center rounded-[28%] bg-gradient-to-br from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_14px_32px_rgba(79,70,229,0.35)]"
        style={{ width: '42%', height: '42%' }}
      >
        <Car className="h-1/2 w-1/2" />
      </span>
    </div>
  );
}

function NewVersion({ whatsNew, onLater }: { whatsNew: string[]; onLater: () => void }) {
  const update = useUpdateButton();
  return (
    <ResponsiveDialog open onOpenChange={(o: boolean) => (o || update.busy ? undefined : onLater())}>
      <ResponsiveDialogContent aria-describedby={undefined} hideCloseButton data-testid="app-update-panel" className="bg-white md:max-w-[420px]">
        <div className="px-5 pb-2 pt-4">
          <Hero size="min(176px, 24dvh)" />
          <ResponsiveDialogTitle className="mt-3 text-center text-[22px] font-bold leading-tight text-[#0f172a]">A new version is ready</ResponsiveDialogTitle>
          {whatsNew.length ? (
            <ul className="mt-4 divide-y divide-[#e9ecf5] border-y border-[#e9ecf5]" aria-label="What's new">
              {whatsNew.map((line) => (
                <li key={line} className="flex min-h-12 items-center gap-3 text-[15px] text-[#0f172a]">
                  <Sparkles className="h-5 w-5 shrink-0 text-[#4f46e5]" aria-hidden />
                  {line}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="sticky bottom-0 mt-3 space-y-3 bg-white pb-1 pt-2">
            {update.button}
            <button
              type="button"
              onClick={onLater}
              disabled={update.busy}
              className="flex h-12 w-full items-center justify-center rounded-2xl border-[1.5px] border-[#d7dbe8] bg-white text-[16px] font-semibold text-[#334155] focus-visible:outline-2 focus-visible:outline-[#4f46e5] disabled:opacity-60"
            >
              Later
            </button>
          </div>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function MustUpdate() {
  const update = useUpdateButton();
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => page.current?.focus(), []);
  return (
    <div
      ref={page}
      role="dialog"
      aria-modal="true"
      aria-labelledby="must-update"
      tabIndex={-1}
      data-testid="app-update-must"
      // The phone's Back button leaves the app here (pressPhoneBack): there is nothing to go back to.
      data-back-leaves=""
      onKeyDown={(e) => {
        // One button on this screen: Tab stays on it, never on the page behind.
        if (e.key === 'Tab') {
          e.preventDefault();
          page.current?.querySelector('button')?.focus();
        }
      }}
      className="fixed inset-0 z-[140] flex flex-col bg-[linear-gradient(180deg,#eef2ff_0%,#f6f7fc_45%,#e0f2fe_100%)] px-6 outline-none"
      style={{ paddingTop: 'max(1rem, var(--safe-t))', paddingBottom: 'calc(var(--safe-b) + 1.5rem)' }}
    >
      <div className="flex flex-1 flex-col items-center justify-center">
        <Hero size="min(220px, 34dvh)" />
        <h1 id="must-update" className="mt-6 text-center text-[26px] font-bold leading-tight text-[#0f172a]">
          Update to keep going
        </h1>
      </div>
      <div className="mx-auto w-full max-w-[420px] space-y-3">{update.button}</div>
    </div>
  );
}
