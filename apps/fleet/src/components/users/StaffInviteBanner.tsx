import React, { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { api } from '../../services/api';
import { toast } from 'sonner';
import { PhoneAlertSheet } from '../phone/PhoneAlertSheet';

export function StaffInviteBanner({
  onAccepted,
  invite: seeded,
}: {
  onAccepted?: () => void;
  invite?: { id: string; role: string; organizationName: string } | null;
}) {
  const [invites, setInvites] = useState<Array<{ id: string; role: string; organizationName: string }>>(
    seeded ? [seeded] : [],
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (seeded) return;
    void api.myStaffInvites().then((r) => setInvites(r.invites || [])).catch(() => setInvites([]));
  }, [seeded]);

  if (!invites.length) return null;
  const invite = invites[0];
  const roleLabel = invite.role.replace(/_/g, ' ');

  return (
    <PhoneAlertSheet id="staff-invite" tone="info" title={`${invite.organizationName} invited you to the dashboard`}>
    <div className="flex flex-col gap-2 max-md:gap-4 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-950 max-md:border-0 max-md:bg-transparent max-md:p-0 max-md:text-[15px] sm:flex-row sm:items-center sm:justify-between">
      <p>{invite.organizationName} invited you to the dashboard as {roleLabel}. Your Roam login stays the same.</p>
      <Button
        size="sm"
        className="max-md:h-12 max-md:rounded-[14px] max-md:bg-gradient-to-r max-md:from-[#4f46e5] max-md:to-[#0ea5e9] max-md:text-[15px]"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void api.acceptStaffInvite(invite.id)
            .then(() => {
              toast.success('You accepted the invite.');
              setInvites((rows) => rows.filter((r) => r.id !== invite.id));
              onAccepted?.();
            })
            .catch((e) => toast.error(e instanceof Error ? e.message : 'Could not accept'))
            .finally(() => setBusy(false));
        }}
      >
        Accept
      </Button>
    </div>
    </PhoneAlertSheet>
  );
}
