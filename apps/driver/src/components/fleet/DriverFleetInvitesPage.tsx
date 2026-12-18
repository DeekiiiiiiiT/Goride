import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Building2, Mail } from 'lucide-react';
import { toast } from 'sonner';
import { Button, cn } from '@roam/ui';
import type { WorkforceInviteMineDto } from '@roam/types';
import {
  acceptFleetInviteById,
  declineFleetInviteById,
  loadMyFleetInvitesOrNull,
  leaveDriverFleet,
  previewLeaveFleet,
} from '../../lib/driverRoamTagService';
import { useDriver } from '../../contexts/DriverContext';
import { actionErrorText, NeedsSignalNote, useNeedsSignal } from '../offline/NeedsSignal';

type Props = {
  onBack: () => void;
};

export function DriverFleetInvitesPage({ onBack }: Props) {
  const { refreshProfile, isFleetDriver } = useDriver();
  // G3-04: accept / decline / leave need signal. null = the list couldn't be loaded (never a fake empty list).
  const needsSignal = useNeedsSignal();
  const [invites, setInvites] = useState<WorkforceInviteMineDto[] | null>([]);
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveName, setLeaveName] = useState('');
  const [leaveReport, setLeaveReport] = useState<
    | { failed: true }
    | { failed: false; displayName: string; blockers: Array<{ label: string; amount?: number }> }
    | null
  >(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    const rows = await loadMyFleetInvitesOrNull();
    setInvites(rows);
    setLoading(false);
    return rows;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const startLeave = async () => {
    setLeaveOpen(true);
    setLeaveName('');
    setLeaveReport(null);
    const preview = await previewLeaveFleet().catch(() => ({ ok: false as const }));
    if (!preview.ok) setLeaveReport({ failed: true });
    else setLeaveReport({ failed: false, displayName: preview.displayName, blockers: preview.blockers });
  };

  const leaveThisFleet = async () => {
    if (!leaveReport || leaveReport.failed) return;
    const result = await leaveDriverFleet(leaveName).catch((e: unknown) => ({ ok: false as const, error: actionErrorText(e, "Couldn't leave the fleet. Try again.") }));
    if (result.ok) {
      toast.success('You left the fleet');
      setLeaveOpen(false);
      await refreshProfile();
    } else {
      toast.error(result.error);
    }
  };

  const onAccept = async (id: string) => {
    setActingId(id);
    const result = await acceptFleetInviteById(id).catch((e: unknown) => ({ ok: false as const, error: actionErrorText(e, "Couldn't join. Try again.") }));
    setActingId(null);
    if (result.ok) {
      toast.success('Joined fleet');
      await refreshProfile();
      await refresh();
    } else {
      toast.error(result.error);
    }
  };

  const onDecline = async (id: string) => {
    setActingId(id);
    const result = await declineFleetInviteById(id).catch((e: unknown) => ({ ok: false as const, error: actionErrorText(e, "Couldn't decline. Try again.") }));
    setActingId(null);
    if (result.ok) {
      toast.success('Invite declined');
      void refresh();
    } else {
      toast.error(result.error);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm dark:bg-slate-900"
          aria-label="Back"
        >
          <ArrowLeft className="h-5 w-5 text-slate-700 dark:text-slate-200" />
        </button>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Fleet invites</h1>
      </div>

      {isFleetDriver ? (
        <div className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-100 dark:bg-indigo-950/40">
              <Building2 className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
            </div>
            <div>
              <p className="font-semibold text-slate-900 dark:text-white">You’re in a fleet</p>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                This fleet can see your name, photo, phone, email, trips, and earnings. Your login stays yours. You can leave anytime.
              </p>
              <button
                type="button"
                className="mt-3 flex min-h-[44px] items-center justify-center rounded-xl border border-rose-300 px-4 text-sm font-semibold text-rose-700 disabled:opacity-60 dark:border-rose-800 dark:text-rose-300"
                disabled={needsSignal}
                onClick={() => void startLeave()}
              >
                Leave fleet
              </button>
              {needsSignal ? <NeedsSignalNote className="mt-2 flex" /> : null}
              {leaveOpen && (
                <div className="mt-3 space-y-2 text-sm">
                  <p>
                    {leaveReport?.failed
                      ? "We couldn't confirm what's still open. Try again."
                      : leaveReport && !leaveReport.failed && leaveReport.blockers.length
                        ? 'Something is still open. Type your name to leave. Your Roam login stays.'
                        : 'Leave this fleet? Your Roam login stays. Past weeks stay on the fleet’s history.'}
                  </p>
                  {leaveReport && !leaveReport.failed && leaveReport.blockers.map((b) => (
                    <p key={b.label}>
                      {b.label}{typeof b.amount === 'number' ? ` — J$${b.amount.toFixed(2)}` : ''}
                    </p>
                  ))}
                  {leaveReport && !leaveReport.failed && leaveReport.blockers.length > 0 && (
                    <input
                      className="w-full rounded-md border px-3 py-2"
                      placeholder={`Type ${leaveReport.displayName}`}
                      value={leaveName}
                      onChange={(e) => setLeaveName(e.target.value)}
                    />
                  )}
                  <button
                    type="button"
                    className="flex min-h-[44px] items-center justify-center rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
                    disabled={
                      needsSignal ||
                      !leaveReport ||
                      leaveReport.failed ||
                      (leaveReport.failed === false &&
                        leaveReport.blockers.length > 0 &&
                        leaveName.trim().toLowerCase() !== leaveReport.displayName.trim().toLowerCase())
                    }
                    onClick={() => void leaveThisFleet()}
                  >
                    Confirm leave
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : invites === null ? (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-center" data-testid="invites-not-loaded">
          <p className="text-base font-medium text-slate-900 dark:text-white">
            {needsSignal ? 'Needs signal to load your invites' : "Couldn't load your invites."}
          </p>
          {needsSignal ? null : (
            <Button type="button" variant="outline" onClick={() => void refresh()}>
              Try again
            </Button>
          )}
        </div>
      ) : invites.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800">
            <Mail className="h-7 w-7 text-slate-400" />
          </div>
          <p className="text-base font-medium text-slate-900 dark:text-white">No pending invites</p>
          <p className="max-w-xs text-sm text-slate-500">
            When a fleet invites you by Roam Tag, it will show up here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {invites.map((inv) => (
            <div
              key={inv.id}
              className={cn(
                'rounded-[24px] border border-slate-200 bg-white p-4 shadow-sm',
                'dark:border-slate-800 dark:bg-slate-900',
              )}
            >
              <p className="text-base font-semibold text-slate-900 dark:text-white">
                {inv.organization_name || 'A fleet'}
              </p>
              <p className="mt-0.5 text-sm text-slate-500">Invited you to join as a driver</p>
              <div className="mt-3 flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  disabled={needsSignal || actingId === inv.id}
                  onClick={() => void onDecline(inv.id)}
                >
                  Decline
                </Button>
                <Button
                  type="button"
                  className="flex-1 bg-[#004ac6] hover:bg-[#003da3]"
                  disabled={needsSignal || actingId === inv.id}
                  onClick={() => void onAccept(inv.id)}
                >
                  {actingId === inv.id ? 'Working…' : 'Accept'}
                </Button>
              </div>
              {needsSignal ? <NeedsSignalNote className="mt-2 flex justify-center" /> : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
