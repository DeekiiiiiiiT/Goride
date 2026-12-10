// Stitch: Roam Fleet sign-in flow — screen 21 (Under maintenance)
import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw, Sparkles, Wrench } from 'lucide-react';
import { API_ENDPOINTS } from '../services/apiConfig';
import { PillButton, RoamFleetLogo, SecondaryButton, SUPPORT_EMAIL } from './auth/fleet-auth/AuthKit';

interface PlatformMaintenanceSplashProps {
  message?: string;
  platformName?: string;
  onStatusChange?: () => void;
}

/** Platform-wide "Under Maintenance" takeover — not vehicle maintenance UI. */
export function PlatformMaintenanceSplash({
  message,
  platformName = 'Roam Fleet',
  onStatusChange,
}: PlatformMaintenanceSplashProps) {
  const [checking, setChecking] = useState(false);

  const checkStatus = useCallback(async () => {
    setChecking(true);
    try {
      const res = await fetch(`${API_ENDPOINTS.fleetCore}/platform-status`);
      const data = await res.json();
      if (!data.maintenanceMode) {
        onStatusChange?.();
        window.location.reload();
      }
    } catch {
      // ignore — try again on the next check
    } finally {
      setChecking(false);
    }
  }, [onStatusChange]);

  // Keep checking quietly every 30 seconds so the page opens by itself when the upgrade ends.
  useEffect(() => {
    const timer = setInterval(() => void checkStatus(), 30_000);
    return () => clearInterval(timer);
  }, [checkStatus]);

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-[#f8f8fe] px-4 py-10 safe-t safe-x safe-b dark:bg-[#0b0b14]">
      <div className="w-full max-w-[560px] rounded-[20px] border border-[#e2e8f0]/80 bg-[#ffffff] px-8 py-10 text-center shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(15,23,42,0.06)] sm:px-12 dark:border-[#2a2a35] dark:bg-[#16161f]">
        <div className="mb-8 flex justify-center">
          <RoamFleetLogo name={platformName} />
        </div>
        <div className="relative mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-[#e0e7ff] dark:bg-[#1e1b4b]">
          <Wrench className="h-8 w-8 text-[#4338ca] dark:text-[#a5b4fc]" aria-hidden />
          <span className="absolute -right-1 -top-1 flex h-7 w-7 items-center justify-center rounded-full bg-[#ffffff] shadow-sm dark:bg-[#16161f]">
            <Sparkles className="h-4 w-4 text-[#4f46e5] dark:text-[#a5b4fc]" aria-hidden />
          </span>
        </div>
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-[#0f172a] dark:text-[#f8fafc]">
          We're making {platformName} better
        </h1>
        <p className="mx-auto mt-3 max-w-[400px] text-[15px] leading-relaxed text-[#475569] dark:text-[#a1a1aa]">
          {message || `${platformName} is down for a short upgrade. Your data is safe.`}
        </p>
        <span className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#e0e7ff] px-4 py-1.5 text-sm font-medium text-[#3730a3] dark:bg-[#1e1b4b] dark:text-[#c7d2fe]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#4f46e5]" aria-hidden />
          Back soon — this page opens by itself
        </span>
        <div className="mx-auto mt-8 max-w-[220px]">
          <SecondaryButton type="button" loading={checking} onClick={() => void checkStatus()}>
            {!checking ? <RefreshCw className="h-4 w-4" aria-hidden /> : null}
            {checking ? 'Checking…' : 'Check again'}
          </SecondaryButton>
        </div>
        <div className="mt-8 border-t border-[#e2e8f0] pt-6 text-[13px] text-[#475569] dark:border-[#2a2a35] dark:text-[#a1a1aa]">
          <p>
            Questions? Email{' '}
            <a className="font-medium text-[#4f46e5] dark:text-[#a5b4fc]" href={`mailto:${SUPPORT_EMAIL}`}>
              {SUPPORT_EMAIL}
            </a>
          </p>
          <div className="mt-4">
            <PillButton onClick={() => { window.location.href = '/admin'; }}>Roam staff sign-in</PillButton>
          </div>
        </div>
      </div>
    </main>
  );
}

/** @deprecated Use PlatformMaintenanceSplash — name collided with vehicle maintenance. */
export const MaintenancePage = PlatformMaintenanceSplash;
