// Stitch: Roam Fleet sign-in flow — screen 18 (You've been invited)
import React, { useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { useForgotPassword } from '@roam/auth-client';
import { api } from '../../../services/api';
import { fleetResetAppLink } from '../../../utils/fleetPasswordReset';
import { IS_ENTERPRISE_PRODUCT } from '../../../config/productLine';

const PRODUCT_NAME = IS_ENTERPRISE_PRODUCT ? 'Roam Enterprise' : 'Roam Fleet';
import { AuthCardShell, ErrorBox, PrimaryButton, RoamFleetLogo, SecondaryButton } from './AuthKit';

const ROLE_COPY: Record<string, { label: string; line: string }> = {
  fleet_manager: { label: 'Manager', line: "Runs day-to-day work. Can't invite staff or remove drivers." },
  fleet_accountant: { label: 'Accountant', line: 'Sees money, reports and exports.' },
  fleet_rental_desk: { label: 'Rental desk', line: 'Books rentals, hands cars over and takes payments.' },
  fleet_viewer: { label: 'Viewer', line: 'Can look at the dashboard only.' },
};

function initials(text: string): string {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return ((parts[0][0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : parts[0][1] ?? '')).toUpperCase();
}

export function StaffInvitePage({
  invite,
  user,
  onAccepted,
  onSignOut,
}: {
  invite: { id: string; role: string; organizationName: string };
  user: User;
  onAccepted: () => void;
  onSignOut: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set when the server needs to see that this mailbox is theirs.
  const [prove, setProve] = useState<'ask' | 'sent' | null>(null);
  const { sendResetEmail, forgotLoading } = useForgotPassword(IS_ENTERPRISE_PRODUCT ? 'enterprise' : 'fleet', { signInHref: '/', appLink: fleetResetAppLink() });

  const role = ROLE_COPY[invite.role] ?? {
    label: invite.role.replace(/^fleet_/, '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()),
    line: '',
  };
  const personName =
    (user.user_metadata?.name as string) || (user.user_metadata?.full_name as string) || user.email || '';

  const accept = () => {
    setBusy(true);
    setError(null);
    void api
      .acceptStaffInvite(invite.id)
      .then(() => onAccepted())
      .catch((e) => {
        if ((e as { code?: string })?.code === 'prove_email') {
          setProve('ask');
          return;
        }
        setError(e instanceof Error ? e.message : 'Could not accept the invite. Try again.');
      })
      .finally(() => setBusy(false));
  };

  const emailLink = () => {
    setError(null);
    void sendResetEmail(user.email ?? '').then((problem) => (problem ? setError(problem) : setProve('sent')));
  };

  return (
    <AuthCardShell>
      <div className="mb-6 flex justify-center">
        <RoamFleetLogo name={PRODUCT_NAME} />
      </div>
      <div className="mx-auto mb-6 flex h-[72px] w-[72px] items-center justify-center rounded-full bg-[#e0e7ff] text-2xl font-semibold text-[#4338ca] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]">
        {initials(invite.organizationName)}
      </div>
      <h1 className="text-center text-[28px] font-semibold tracking-tight text-[#0f172a] dark:text-[#f8fafc]">
        Join {invite.organizationName}
      </h1>
      <p className="mt-2 text-center text-[15px] text-[#475569] dark:text-[#a1a1aa]">
        You've been invited to help run this fleet on {PRODUCT_NAME}.
      </p>

      <div className="mt-8 rounded-[16px] border border-[#e0e7ff] bg-[#eef2ff] p-5 dark:border-[#312e81] dark:bg-[#1e1b4b]">
        <p className="text-[13px] text-[#475569] dark:text-[#a1a1aa]">Your role</p>
        <p className="mt-1 text-[17px] font-semibold text-[#0f172a] dark:text-[#f8fafc]">{role.label}</p>
        {role.line ? <p className="mt-1 text-[14px] text-[#475569] dark:text-[#c7d2fe]">{role.line}</p> : null}
      </div>

      <div className="mt-6 flex items-center gap-3 rounded-[16px] border border-[#e2e8f0] bg-[#f8fafc] px-4 py-3 dark:border-[#2a2a35] dark:bg-[#0b0b14]">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#e2e8f0] text-sm font-semibold text-[#334155] dark:bg-[#2a2a35] dark:text-[#e2e8f0]">
          {initials(personName)}
        </span>
        <div className="min-w-0">
          {personName !== user.email ? (
            <p className="truncate text-[15px] font-medium text-[#0f172a] dark:text-[#f8fafc]">{personName}</p>
          ) : null}
          <p className="truncate text-[14px] text-[#475569] dark:text-[#a1a1aa]">{user.email}</p>
        </div>
      </div>

      <div className="mt-8 space-y-3">
        {error ? <ErrorBox title={error} /> : null}
        {prove ? (
          <>
            <p role="status" className="text-center text-[15px] text-[#475569] dark:text-[#a1a1aa]">
              {prove === 'ask'
                ? "One last check: open a link in your email and choose your password. Then you're in."
                : `Sent to ${user.email}. Open the link to finish.`}
            </p>
            <PrimaryButton type="button" loading={forgotLoading} onClick={emailLink}>
              {prove === 'ask' ? 'Email me the link' : 'Send it again'}
            </PrimaryButton>
          </>
        ) : (
          <PrimaryButton type="button" loading={busy} onClick={accept}>
            Accept and continue
          </PrimaryButton>
        )}
        <SecondaryButton type="button" disabled={busy} onClick={() => void onSignOut()}>
          Use a different account
        </SecondaryButton>
      </div>
    </AuthCardShell>
  );
}
