import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Loader2, Smartphone, Sparkles } from 'lucide-react';
import { Drawer as DrawerPrimitive } from 'vaul';
import { Drawer, DrawerOverlay, DrawerPortal } from '@roam/ui';
import { useRideDispatchContext } from '../../contexts/RideDispatchContext';
import { checkForUpdate, saidLater, sayLater, startUpdate, type UpdateOffer } from '../../services/appUpdate';
import { isWaitingWork } from '../../services/offline/outboxRules';
import { unsavedTripIds } from '../../services/offline/tripLink';
import { useSignalStatus } from '../../services/offline/signal';
import { RoamDriverMark } from '../opening/OpeningKit';
import { useOffline } from '../providers/OfflineProvider';

const ASK_AGAIN_MS = 60 * 60 * 1000;

/**
 * Asks the driver to update when the store has a newer version. Never over a trip, while online for rides,
 * with no signal, or over a step the driver is in (fuel, hand-over); it waits and shows after.
 */
export function AppUpdateGate({ home, busy }: { home: boolean; busy: boolean }) {
  const { activeRide, online, goingOnline } = useRideDispatchContext();
  const offline = useSignalStatus() === 'offline';
  const [offer, setOffer] = useState<UpdateOffer | null>(null);
  const [later, setLater] = useState(saidLater);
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
    if (offline || !Capacitor.isNativePlatform()) return;
    void ask();
    const on = () => {
      if (document.visibilityState === 'visible') void ask();
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [ask, offline]);

  const wanted = Boolean(offer) && !offline && !busy && !activeRide && !online && !goingOnline && (offer!.must || (home && !later));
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

/** Waits for a Start Trip trip (running, or waiting for its fare) and any sheet the driver has open, then stays true. */
function useNothingElseOpen(wanted: boolean): boolean {
  const [clear, setClear] = useState(false);
  useEffect(() => {
    if (!wanted) {
      setClear(false);
      return;
    }
    if (clear) return;
    const look = () => {
      if (!unsavedTripIds().size && !document.querySelector('[role="dialog"],[role="alertdialog"]')) setClear(true);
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
          <p role="alert" className="text-center text-[14px] text-[var(--ck-danger)]">
            Couldn't open the store. Try again.
          </p>
        ) : null}
        <button type="button" onClick={press} disabled={busy} aria-busy={busy || undefined} className="ck-btn ck-btn-primary w-full">
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : null}
          Update
        </button>
      </>
    ),
    busy,
  };
}

function Hero({ size }: { size: number }) {
  return (
    <div className="ck-update-hero relative mx-auto flex items-center justify-center" style={{ width: size, height: size }} aria-hidden>
      <svg viewBox="0 0 220 220" className="absolute inset-0 h-full w-full overflow-visible">
        <defs>
          <linearGradient id="ck-update-arc" x1="0%" x2="100%" y1="100%" y2="0%">
            <stop offset="0%" stopColor="#00a86b" />
            <stop offset="100%" stopColor="var(--ck-mint)" />
          </linearGradient>
        </defs>
        <g stroke="var(--ck-tick)" strokeWidth="1.2" strokeLinecap="round">
          {Array.from({ length: 19 }, (_, i) => (
            <line key={i} x1="110" x2="110" y1="8" y2={i % 3 === 0 ? 16 : 13} transform={`rotate(${-135 + i * 15} 110 110)`} />
          ))}
        </g>
        <path d="M 47.8 172.2 A 88 88 0 1 1 172.2 172.2" fill="none" stroke="var(--ck-track)" strokeWidth="3" strokeLinecap="round" />
        <path d="M 47.8 172.2 A 88 88 0 1 1 172.2 172.2" fill="none" stroke="url(#ck-update-arc)" strokeWidth="4" strokeLinecap="round" pathLength={1} className="ck-arc-fill ck-update-sweep" />
      </svg>
      <span className="ck-update-tile relative flex items-center justify-center" style={{ width: size * 0.4, height: size * 0.4 }}>
        <RoamDriverMark size={Math.round(size * 0.26)} />
      </span>
    </div>
  );
}

function NewVersion({ whatsNew, onLater }: { whatsNew: string[]; onLater: () => void }) {
  const update = useUpdateButton();
  return (
    <Drawer open onOpenChange={(o) => (o || update.busy ? undefined : onLater())} autoFocus>
      <DrawerPortal>
        <DrawerOverlay className="fixed inset-0 bg-black/60 backdrop-blur-md" style={{ zIndex: 70 }} />
        <DrawerPrimitive.Content
          aria-describedby={undefined}
          data-testid="app-update-panel"
          className="ck-canvas fixed inset-x-0 bottom-0 mx-auto flex max-h-[92dvh] w-full max-w-lg flex-col overflow-y-auto rounded-t-[28px] border-t border-[var(--ck-glass-border)] px-6 pt-3 outline-none"
          style={{ zIndex: 70, paddingBottom: 'calc(var(--safe-b) + 1.5rem)' }}
        >
          <div className="mx-auto h-1.5 w-12 shrink-0 rounded-full bg-[var(--ck-raised-border)]" aria-hidden />
          <Hero size={200} />
          <DrawerPrimitive.Title className="ck-head text-center text-[24px] font-bold leading-tight ck-text">A new version is ready</DrawerPrimitive.Title>
          {whatsNew.length ? (
            <ul className="mt-4 divide-y divide-[var(--ck-glass-border)] border-y border-[var(--ck-glass-border)]" aria-label="What's new">
              {whatsNew.map((line) => (
                <li key={line} className="flex min-h-12 items-center gap-3 text-[15px] ck-text">
                  <Sparkles className="h-5 w-5 shrink-0 ck-accent" aria-hidden />
                  {line}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="mt-6 space-y-3">
            {update.button}
            <button type="button" onClick={onLater} disabled={update.busy} className="ck-btn ck-btn-secondary w-full">
              Later
            </button>
          </div>
        </DrawerPrimitive.Content>
      </DrawerPortal>
    </Drawer>
  );
}

function MustUpdate() {
  const update = useUpdateButton();
  const { items, queue } = useOffline();
  const saved = (items ?? queue).filter(isWaitingWork).length;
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
      onKeyDown={(e) => {
        // One button on this screen: Tab stays on it, never on the page behind.
        if (e.key === 'Tab') {
          e.preventDefault();
          page.current?.querySelector('button')?.focus();
        }
      }}
      className="ck-canvas fixed inset-0 z-[140] flex flex-col px-6 outline-none"
      style={{ paddingTop: 'max(1rem, var(--safe-t))', paddingBottom: 'calc(var(--safe-b) + 1.5rem)' }}
    >
      <div className="flex flex-1 flex-col items-center justify-center">
        <Hero size={236} />
        <h1 id="must-update" className="ck-head mt-6 text-center text-[26px] font-bold leading-tight ck-text">
          Update to keep going
        </h1>
        {saved ? (
          <p className="ck-glass mt-4 inline-flex items-center gap-2 rounded-full px-4 py-2 text-[14px] ck-muted">
            <Smartphone className="h-5 w-5 ck-accent" aria-hidden />
            {saved === 1 ? '1 saved item stays on this phone' : `${saved} saved items stay on this phone`}
          </p>
        ) : null}
      </div>
      <div className="mx-auto w-full max-w-lg space-y-3">{update.button}</div>
    </div>
  );
}
