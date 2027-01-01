import React, { useEffect, useState } from 'react';
import { Clock, Loader2 } from 'lucide-react';
import { api } from '../../services/api';
import { toast } from 'sonner';
import { usePermissions } from '../../hooks/usePermissions';
import { useAuth } from '../auth/AuthContext';
import { cn } from '../ui/utils';
import { btn, SCard } from './settingsLook';
import { SettingsHead } from './SettingsHead';

type StaffOption = { id: string; name: string; role: string; status: string; isOwner: boolean };

const ROLE_WORDS: Record<string, string> = {
  fleet_manager: 'Manager',
  fleet_accountant: 'Accountant',
  fleet_rental_desk: 'Rental desk',
  fleet_viewer: 'Viewer',
  fleet_dispatcher: 'Dispatcher',
};

/** "fleet_manager" → "Manager"; unknown roles → plain words ("fleet_x_y" → "X y"). */
export function roleWords(role: string): string {
  if (ROLE_WORDS[role]) return ROLE_WORDS[role];
  const words = role.replace(/^fleet_/, '').replace(/_/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Team member';
}

export function OwnerSecurityCard() {
  const { can } = usePermissions();
  const { teamAccess, refreshSession } = useAuth();
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [toUserId, setToUserId] = useState('');
  const [busy, setBusy] = useState(false);
  /** Name of the person picked when this screen started a transfer (the server only returns its id). */
  const [pending, setPending] = useState<{ name: string; transferId: string | null } | null>(null);

  // Depend on the yes/no answer, not on `can` itself: `can` is a new function on every render, so
  // the list was fetched again after each answer (an endless loop of team/staff calls on Settings).
  const canEditSettings = can('settings.edit');
  useEffect(() => {
    if (!canEditSettings) return;
    let live = true;
    void api.getTeamDirectory()
      .then((res) => {
        if (!live) return;
        const seats = (res.seats || []) as StaffOption[];
        setStaff(seats.filter((seat) => seat.status === 'active' && !seat.isOwner && seat.role !== 'fleet_owner'));
      })
      .catch(() => {
        if (live) setStaff([]);
      });
    return () => {
      live = false;
    };
  }, [canEditSettings]);

  // Pin the picked name to the transfer the server made, so a transfer changed elsewhere shows no wrong name.
  const liveTransferId = teamAccess?.outgoingTransfer?.id ?? null;
  useEffect(() => {
    if (!pending) return;
    if (pending.transferId === null && liveTransferId) setPending({ ...pending, transferId: liveTransferId });
    else if (pending.transferId !== null && pending.transferId !== liveTransferId) setPending(null);
  }, [pending, liveTransferId]);

  if (!can('settings.edit')) return null;

  const waiting = Boolean(teamAccess?.outgoingTransfer);
  const outgoingId = teamAccess?.outgoingTransfer?.id ?? null;
  // The name only belongs to the transfer this screen started (first id seen after starting it).
  const pendingName = pending && (pending.transferId === null || pending.transferId === outgoingId) ? pending.name : null;
  const noOne = staff.length === 0;

  return (
    <SCard>
      <SettingsHead title="Ownership">
        Hand the fleet to someone who is already on the team. They must accept before anything changes.
      </SettingsHead>
      <div className="space-y-3">
        <label htmlFor="transfer-user" className="block text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">
          New owner
        </label>
        <div className="relative md:max-w-[420px]">
          <select
            id="transfer-user"
            className="h-[52px] w-full appearance-none rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white pl-4 pr-10 text-[15px] text-[#0b1026] outline-none focus:border-[#4f46e5] focus:ring-[3px] focus:ring-[#4f46e5]/20 disabled:bg-[#f1f5f9] md:h-12 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
            value={toUserId}
            disabled={busy || noOne}
            onChange={(e) => setToUserId(e.target.value)}
          >
            <option value="">{noOne ? 'No one else on the team yet' : 'Choose a team member'}</option>
            {staff.map((seat) => (
              <option key={seat.id} value={seat.id}>
                {seat.name} · {roleWords(seat.role)}
              </option>
            ))}
          </select>
          <svg aria-hidden viewBox="0 0 20 20" className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748b]">
            <path d="M5 7.5 10 12.5 15 7.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <button
          type="button"
          className={cn(btn.secondary, 'w-full md:w-auto')}
          disabled={busy || !toUserId}
          onClick={() => {
            const picked = staff.find((s) => s.id === toUserId);
            setBusy(true);
            void api.startOwnershipTransfer(toUserId)
              .then(() => {
                toast.success('Transfer started. They must accept.');
                setPending(picked?.name ? { name: picked.name, transferId: null } : null);
                setToUserId('');
                void refreshSession();
              })
              .catch((e) => toast.error(e instanceof Error ? e.message : 'Could not start transfer'))
              .finally(() => setBusy(false));
          }}
        >
          {busy && toUserId ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          Start ownership transfer
        </button>
        {!toUserId ? (
          <p className="text-[13px] text-[#64748b] dark:text-slate-400">
            {noOne ? 'Invite someone in User Management first.' : 'Choose a team member first.'}
          </p>
        ) : null}

        {waiting ? (
          <>
            <div className="flex items-center gap-3 rounded-2xl bg-[#eef2ff] px-4 py-3 text-[14px] text-[#0b1026] md:max-w-[420px] dark:bg-indigo-950/40 dark:text-slate-100">
              <Clock className="h-5 w-5 shrink-0 text-[#4f46e5]" aria-hidden />
              <span>
                {pendingName ? `Waiting for ${pendingName} to accept the transfer.` : 'Waiting for the new owner to accept the transfer.'}
              </span>
            </div>
            <button
              type="button"
              className={cn(btn.secondary, 'w-full md:w-auto')}
              disabled={busy}
              onClick={() => {
                const id = teamAccess?.outgoingTransfer?.id;
                if (!id) return;
                setBusy(true);
                void api.cancelOwnershipTransfer(id)
                  .then(() => {
                    toast.success('Transfer cancelled');
                    setPending(null);
                    void refreshSession();
                  })
                  .catch((e) => toast.error(e instanceof Error ? e.message : 'Could not cancel'))
                  .finally(() => setBusy(false));
              }}
            >
              Cancel pending transfer
            </button>
          </>
        ) : null}
      </div>
    </SCard>
  );
}
