// Stitch: Roam Fleet sign-in flow — screen 19 (Wrong app)
// Never name or link the product this login belongs to: only say it can't be used here.
import React from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { PRODUCT_LINE } from '../../config/productLine';
import { AuthCardShell, SecondaryButton, StatusIcon } from './fleet-auth/AuthKit';

type Props = {
  message?: string;
  /** Kept for callers; not shown. */
  expectedProductLine?: 'fleet' | 'enterprise';
  email?: string | null;
  onSignOut: () => Promise<void>;
};

export function WrongProductLineGate({ message, email, onSignOut }: Props) {
  const hereLabel = PRODUCT_LINE === 'fleet' ? 'Roam Fleet' : 'Roam Enterprise';

  return (
    <AuthCardShell showTopBar productName={hereLabel}>
      <StatusIcon tone="rose">
        <ArrowLeftRight className="h-6 w-6" aria-hidden />
      </StatusIcon>
      <h1 className="text-[24px] font-semibold tracking-tight text-[#0f172a] dark:text-[#f8fafc]">
        This account can&apos;t be used here
      </h1>
      <p className="mt-3 text-[15px] leading-relaxed text-[#475569] dark:text-[#a1a1aa]">
        {message || (
          <>
            {email ? <span className="font-medium text-[#0f172a] dark:text-[#f8fafc]">{email}</span> : 'This account'} can&apos;t
            sign in to {hereLabel}. Sign out and use a different account.
          </>
        )}
      </p>
      <div className="mt-8 space-y-3">
        <SecondaryButton type="button" onClick={() => void onSignOut()}>
          Sign out
        </SecondaryButton>
      </div>
    </AuthCardShell>
  );
}
