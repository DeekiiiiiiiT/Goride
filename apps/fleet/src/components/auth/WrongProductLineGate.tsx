// Stitch: Roam Fleet sign-in flow — screen 19 (Wrong app)
import React from 'react';
import { ArrowLeftRight, ArrowUpRight } from 'lucide-react';
import { FLEET_PUBLIC_URL, ENTERPRISE_PUBLIC_URL, PRODUCT_LINE } from '../../config/productLine';
import { AuthCardShell, PrimaryButton, SecondaryButton, StatusIcon } from './fleet-auth/AuthKit';

type Props = {
  message?: string;
  expectedProductLine?: 'fleet' | 'enterprise';
  email?: string | null;
  onSignOut: () => Promise<void>;
};

export function WrongProductLineGate({ message, expectedProductLine, email, onSignOut }: Props) {
  const isFleetPortal = PRODUCT_LINE === 'fleet';
  const targetUrl =
    expectedProductLine === 'enterprise' || (!expectedProductLine && !isFleetPortal)
      ? ENTERPRISE_PUBLIC_URL
      : FLEET_PUBLIC_URL;
  const targetLabel = targetUrl.includes('enterprise') ? 'Roam Enterprise' : 'Roam Fleet';
  const hereLabel = isFleetPortal ? 'Roam Fleet' : 'Roam Enterprise';

  return (
    <AuthCardShell showTopBar productName={hereLabel}>
      <StatusIcon tone="rose">
        <ArrowLeftRight className="h-6 w-6" aria-hidden />
      </StatusIcon>
      <h1 className="text-[24px] font-semibold tracking-tight text-[#0f172a] dark:text-[#f8fafc]">Wrong app</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-[#475569] dark:text-[#a1a1aa]">
        {message || (
          <>
            {email ? <span className="font-medium text-[#0f172a] dark:text-[#f8fafc]">{email}</span> : 'This account'} is set
            up on {targetLabel}, not {hereLabel}. Open {targetLabel} to see your dashboard.
          </>
        )}
      </p>
      <div className="mt-8 space-y-3">
        <PrimaryButton type="button" onClick={() => { window.location.href = targetUrl; }}>
          Open {targetLabel}
          <ArrowUpRight className="h-4 w-4" aria-hidden />
        </PrimaryButton>
        <SecondaryButton type="button" onClick={() => void onSignOut()}>
          Sign out
        </SecondaryButton>
      </div>
    </AuthCardShell>
  );
}
