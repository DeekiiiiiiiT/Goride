import React, { useEffect, useState } from 'react';
import { ROAM_LEGAL } from '@roam/business-config/legalUrls';
import { DRIVER_HELP_HREF } from '../../utils/driverPasswordReset';
import { DRIVER_PLAY_STORE_URL, hasUnsentDriverWork } from '../../utils/driverWebHost';
import { BrandTile, EmeraldLoading, OpeningPage, Wordmark } from './OpeningKit';

export function GetAppButton() {
  return (
    <a className="ro-btn ro-btn--primary" href={DRIVER_PLAY_STORE_URL}>
      Get it on Google Play
    </a>
  );
}

/** roamdriver.co for drivers: the app lives on the phone now. */
export function GetAppPage() {
  return (
    <OpeningPage
      nav={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
          <BrandTile size={36} />
          <Wordmark />
        </span>
      }
      actions={<GetAppButton />}
    >
      <div className="ro-center ro-center--fill">
        <BrandTile size={88} />
        <h1 className="ro-title" style={{ marginTop: 24 }}>
          Get the Roam Driver app
        </h1>
        <p className="ro-body">Install it on your Android phone and sign in with the same account.</p>
        <nav className="ro-footlinks" aria-label="Help and legal">
          <a className="ro-outlink" href={DRIVER_HELP_HREF}>
            Help
          </a>
          <a className="ro-outlink" href={ROAM_LEGAL.privacyPolicyUrl} target="_blank" rel="noopener noreferrer">
            Privacy
          </a>
          <a className="ro-outlink" href={ROAM_LEGAL.termsOfServiceUrl} target="_blank" rel="noopener noreferrer">
            Terms
          </a>
        </nav>
      </div>
    </OpeningPage>
  );
}

/** Work saved in this browser and not sent yet keeps the driver screens open, so nothing is lost. */
export function DriverWebsiteGate({ children }: { children: React.ReactNode }) {
  const [unsent, setUnsent] = useState<boolean | null>(null);
  useEffect(() => {
    void hasUnsentDriverWork().then(setUnsent);
  }, []);
  if (unsent === null) return <EmeraldLoading text="Opening…" />;
  return unsent ? <>{children}</> : <GetAppPage />;
}
