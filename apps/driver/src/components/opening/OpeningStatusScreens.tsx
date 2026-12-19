import React, { useState } from 'react';
import { AlertTriangle, Car, CloudOff, Wrench } from 'lucide-react';
import { DRIVER_HELP_HREF } from '../../utils/driverPasswordReset';
import { EmeraldLoading, IconTile, Notice, PrimaryButton, SecondaryButton, StatusPage, TextButton } from './OpeningKit';

export function DriverLoadingScreen() {
  return <EmeraldLoading text="Loading Roam Driver…" />;
}

/** Shown on the opening screens when the phone or browser is offline. */
export function NoConnectionScreen({ onRetry }: { onRetry: () => Promise<boolean> }) {
  const [checking, setChecking] = useState(false);
  const [stillOffline, setStillOffline] = useState(false);

  // Phone checklist (18 Dec): one real check of the server; a good answer moves on at once.
  const retry = async () => {
    setChecking(true);
    setStillOffline(false);
    const ok = await onRetry().catch(() => false);
    setChecking(false);
    if (!ok) setStillOffline(true);
  };

  return (
    <StatusPage
      actions={
        <PrimaryButton onClick={retry} loading={checking} loadingText="Checking…">
          Try again
        </PrimaryButton>
      }
    >
      <IconTile circle size={72} icon={<CloudOff size={32} />} />
      <h1 className="ro-title" style={{ marginTop: 20 }}>
        No connection
      </h1>
      <p className="ro-body" style={{ color: 'var(--ro-muted)' }}>
        You&apos;re offline. Check your internet connection and we&apos;ll try again as soon as you&apos;re back online.
      </p>
      <p className="ro-helper" style={{ marginTop: 12 }}>
        Your details are safe. Use Wi-Fi or mobile data to sign in.
      </p>
      <div aria-live="polite" style={{ marginTop: stillOffline ? 16 : 0, width: '100%' }}>
        {stillOffline && <Notice tone="warm">Still offline. Turn on Wi-Fi or mobile data, then try again.</Notice>}
      </div>
    </StatusPage>
  );
}

/**
 * P0.3 (plan 4.2 step 6, Stitch opening_no_saved_copy_no_signal): a signed-in driver with no saved
 * account on this phone and no working signal. Never setup, never a spinner, never a sign-in
 * attempt that cannot work. Try again checks the signal; the app moves on by itself once it can.
 */
export function OpenOnceWithSignalScreen({ onRetry }: { onRetry: () => Promise<boolean> }) {
  const [checking, setChecking] = useState(false);
  const retry = async () => {
    setChecking(true);
    await onRetry().catch(() => false);
    setChecking(false);
  };
  return (
    <StatusPage
      actions={
        <>
          <PrimaryButton onClick={retry} loading={checking} loadingText="Checking…">
            Try again
          </PrimaryButton>
          <TextButton block onClick={() => window.open(DRIVER_HELP_HREF, '_self')}>
            Help
          </TextButton>
        </>
      }
    >
      <IconTile circle size={72} icon={<CloudOff size={32} />} />
      <h1 className="ro-title" style={{ marginTop: 20 }}>
        Open once with signal
      </h1>
      <p className="ro-body" style={{ color: 'var(--ro-muted)' }}>
        Needs signal — open once with signal to save your account on this phone.
      </p>
      <p className="ro-helper" style={{ marginTop: 12 }}>
        Your account is not set up on this phone yet.
      </p>
    </StatusPage>
  );
}

export function SomethingWentWrongScreen({
  hasActiveTrip,
  onTryAgain,
  onGoHome,
}: {
  hasActiveTrip: boolean;
  onTryAgain: () => void;
  onGoHome: () => void;
}) {
  const reload = () => window.location.reload();
  return (
    <StatusPage
      actions={
        hasActiveTrip ? (
          <>
            <TextButton block onClick={reload}>
              Reload app
            </TextButton>
            <SecondaryButton onClick={onGoHome}>Go to home screen</SecondaryButton>
            <PrimaryButton onClick={onTryAgain}>Try again</PrimaryButton>
          </>
        ) : (
          <>
            <TextButton block onClick={() => window.open(DRIVER_HELP_HREF, '_self')}>
              Get help
            </TextButton>
            <SecondaryButton onClick={reload}>Reload app</SecondaryButton>
            <PrimaryButton onClick={onTryAgain}>Try again</PrimaryButton>
          </>
        )
      }
    >
      <IconTile
        circle
        size={72}
        icon={hasActiveTrip ? <Car size={32} /> : <Wrench size={30} />}
        badge={hasActiveTrip ? <AlertTriangle size={13} strokeWidth={2.5} /> : undefined}
      />
      <h1 className="ro-title" style={{ marginTop: 20 }} role="alert">
        Something went wrong
      </h1>
      {hasActiveTrip ? (
        <>
          <p className="ro-body" style={{ color: 'var(--ro-muted)' }}>
            We couldn&apos;t open this screen.
          </p>
          <div style={{ marginTop: 20, width: '100%' }}>
            <Notice tone="info" icon={<Car size={18} aria-hidden />}>
              Your active trip is saved on this phone. Try again to pick up where you left off. If you go to the home
              screen, your trip stays saved.
            </Notice>
          </div>
        </>
      ) : (
        <p className="ro-body" style={{ color: 'var(--ro-muted)' }}>
          We couldn&apos;t open this screen. Try again. If it keeps happening, contact Roam Driver support.
        </p>
      )}
    </StatusPage>
  );
}
