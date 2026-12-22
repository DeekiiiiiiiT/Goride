import React, { useState } from 'react';
import { Ban, Building2, CircleCheck, Mail, Tag, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { CockpitSheet } from '../cockpit/CockpitSheet';
import { CockpitEmpty, CockpitLoadingRows } from '../cockpit/CockpitState';
import { InfoTip } from '../cockpit/InfoTip';
import { jmd } from '../cockpit/money';
import { Chip } from './expenses/ExpenseListParts';
import { CK_INPUT } from './expenses/ExpenseStepParts';
import { Screen, ScreenTabs, TabPanel } from '../frame/Screen';
import type { WorkforceInviteMineDto } from '@roam/types';
import {
  acceptFleetInviteById,
  declineFleetInviteById,
  leaveDriverFleet,
  previewLeaveFleet,
} from '../../lib/driverRoamTagService';
import { DRIVER_INVITES_REFRESH, useSavedInvites } from '../../hooks/useSavedProfileBits';
import { SavedCopyNote } from '../offline/SavedCopyNote';
import { useDriver } from '../../contexts/DriverContext';
import { actionErrorText, NeedsSignalNote, useNeedsSignal } from '../offline/NeedsSignal';

type Props = {
  onBack: () => void;
};

export function DriverFleetInvitesPage({ onBack }: Props) {
  const { refreshProfile, isFleetDriver, fleet, profile } = useDriver();
  const fleetName = fleet?.name || profile?.fleetName || null;
  const [leaving, setLeaving] = useState(false);
  const [chosenTab, setTab] = useState<'fleet' | 'invites' | null>(null);
  // G3-04: accept / decline / leave need signal. null = the list couldn't be loaded (never a fake empty list).
  const needsSignal = useNeedsSignal();
  // Driver offline L5 (G2-17): the list is a saved copy (14 days, max 20); actions stay greyed offline.
  const block = useSavedInvites();
  const invites: WorkforceInviteMineDto[] | null = block.data?.invites ?? null;
  const loading = block.state === 'loading';
  const [actingId, setActingId] = useState<string | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveName, setLeaveName] = useState('');
  const [leaveReport, setLeaveReport] = useState<
    | { failed: true }
    | { failed: false; displayName: string; blockers: Array<{ label: string; amount?: number }> }
    | null
  >(null);

  // Every open copy of the list reads again, the bell's too.
  const readAgain = () => window.dispatchEvent(new Event(DRIVER_INVITES_REFRESH));
  const waiting = invites?.length ?? 0;
  // In a fleet with nothing waiting it opens on the fleet; otherwise on the invites.
  const tab = !isFleetDriver ? 'invites' : chosenTab ?? (waiting > 0 ? 'invites' : 'fleet');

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
    setLeaving(true);
    const result = await leaveDriverFleet(leaveName).catch((e: unknown) => ({ ok: false as const, error: actionErrorText(e, "Couldn't leave the fleet. Try again.") }));
    setLeaving(false);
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
      readAgain();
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
      readAgain();
    } else {
      toast.error(result.error);
    }
  };

  const blockers = leaveReport && !leaveReport.failed ? leaveReport.blockers : [];
  const nameOk =
    !!leaveReport &&
    !leaveReport.failed &&
    (blockers.length === 0 || leaveName.trim().toLowerCase() === leaveReport.displayName.trim().toLowerCase());
  const leaveTitle = fleetName ? `Leave ${fleetName}?` : 'Leave this fleet?';

  return (
    <Screen
      title="Fleet invites"
      onBack={onBack}
      scrollKey={tab}
      fixed={
        isFleetDriver ? (
          <ScreenTabs
            label="Fleet invites"
            idBase="invites"
            tabs={[
              { id: 'fleet', label: 'My fleet' },
              { id: 'invites', label: 'Invites', count: waiting },
            ]}
            value={tab}
            onChange={setTab}
          />
        ) : null
      }
    >
      <TabPanel idBase="invites" tab={tab} className="gap-3">
      {tab === 'fleet' ? (
        <section className="ck-glass rounded-3xl p-5" aria-label="Your fleet">
          <div className="flex items-center justify-between gap-3">
            <Chip tone="mint" icon={Building2}>You're in a fleet</Chip>
            <InfoTip
              label="What your fleet can see"
              text="Your fleet sees your name, photo, phone, email, trips and earnings. Your Roam login stays yours, and you can leave anytime."
            />
          </div>
          {fleetName ? <p className="ck-head mt-3 text-[24px] font-bold ck-text">{fleetName}</p> : null}
          <button type="button" className="ck-btn ck-btn-secondary mt-4 w-full" disabled={needsSignal} onClick={() => void startLeave()}>
            Leave fleet
          </button>
          {needsSignal ? <NeedsSignalNote className="mt-2 flex justify-center" /> : null}
        </section>
      ) : (
      <section aria-label="Invites for you" className="flex flex-1 flex-col gap-3">
        {invites !== null ? <SavedCopyNote blocks={[block]} /> : null}
        {loading ? (
          <div role="status" aria-label="Loading">
            <CockpitLoadingRows rows={2} />
          </div>
        ) : invites === null ? (
          <div className="flex flex-1 flex-col" data-testid="invites-not-loaded">
            <SavedCopyNote blocks={[block]} />
          </div>
        ) : invites.length === 0 ? (
          <CockpitEmpty title="No pending invites" icon={Mail} />
        ) : (
          invites.map((inv) => (
            <div key={inv.id} className="ck-glass rounded-3xl p-5">
              <p className="text-[20px] font-semibold ck-text">{inv.organization_name || 'A fleet'}</p>
              <div className="mt-2">
                <Chip tone="neutral" icon={Tag}>Roam Tag invite</Chip>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  className="ck-btn ck-btn-primary w-full"
                  disabled={needsSignal || actingId === inv.id}
                  onClick={() => void onAccept(inv.id)}
                >
                  {actingId === inv.id ? 'Working…' : 'Accept invite'}
                </button>
                <button
                  type="button"
                  className="ck-btn ck-btn-secondary w-full"
                  disabled={needsSignal || actingId === inv.id}
                  onClick={() => void onDecline(inv.id)}
                >
                  Decline
                </button>
              </div>
              {needsSignal ? <NeedsSignalNote className="mt-2 flex justify-center" /> : null}
            </div>
          ))
        )}
      </section>
      )}
      </TabPanel>

      <CockpitSheet
        open={leaveOpen}
        onOpenChange={(o) => (!o ? setLeaveOpen(false) : undefined)}
        title={leaveTitle}
        tall
        dismissible={!leaving}
        footer={
          <>
            <button type="button" className="ck-btn ck-btn-secondary w-full" disabled={leaving} onClick={() => setLeaveOpen(false)}>
              Keep me in this fleet
            </button>
            {leaveReport?.failed ? (
              <button type="button" className="ck-btn ck-btn-primary w-full" onClick={() => void startLeave()}>
                Try again
              </button>
            ) : (
              <button
                type="button"
                className="ck-btn ck-btn-danger w-full"
                disabled={needsSignal || !nameOk || leaving}
                onClick={() => void leaveThisFleet()}
              >
                {leaving ? 'Leaving…' : 'Leave fleet'}
              </button>
            )}
            {leaveReport && !leaveReport.failed && blockers.length > 0 && !nameOk ? (
              <p className="text-center text-[14px] ck-muted">Enter your name.</p>
            ) : null}
          </>
        }
      >
        <div className="space-y-5">
          {!leaveReport ? (
            <div role="status" aria-label="Checking">
              <CockpitLoadingRows rows={2} />
            </div>
          ) : leaveReport.failed ? (
            <p className="rounded-2xl border border-[var(--ck-danger-border)] px-4 py-3 text-[15px] text-[var(--ck-danger)]" role="alert">
              We couldn't confirm what's still open. Try again.
            </p>
          ) : (
            <>
              {blockers.length ? (
                <div className="rounded-3xl border border-[var(--ck-gold)] p-4" data-testid="leave-blockers">
                  <p className="flex items-center gap-2 text-[16px] font-medium ck-gold">
                    <TriangleAlert className="h-5 w-5 shrink-0" aria-hidden />
                    Still open
                  </p>
                  <ul className="mt-2 divide-y divide-[var(--ck-raised-border)]">
                    {blockers.map((b) => (
                      <li key={b.label} className="flex min-h-12 items-center justify-between gap-3 py-2 text-[15px] ck-text">
                        <span>{b.label}</span>
                        {typeof b.amount === 'number' ? <span className="ck-num ck-gold">{jmd(b.amount)}</span> : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <ul className="divide-y divide-[var(--ck-raised-border)] rounded-3xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-4">
                <li className="flex min-h-14 items-center gap-3 text-[16px] ck-text">
                  <Ban className="h-5 w-5 shrink-0 text-[var(--ck-danger)]" aria-hidden />
                  Fleet access ends
                </li>
                <li className="flex min-h-14 items-center gap-3 text-[16px] ck-text">
                  <CircleCheck className="h-5 w-5 shrink-0 ck-accent" aria-hidden />
                  Roam account stays
                </li>
              </ul>
              {blockers.length ? (
                <div className="space-y-2">
                  <label htmlFor="leave-name" className="block text-[16px] font-medium ck-text">
                    Type your name to confirm
                  </label>
                  <input
                    id="leave-name"
                    className={CK_INPUT}
                    placeholder={leaveReport.displayName}
                    value={leaveName}
                    autoComplete="off"
                    onChange={(e) => setLeaveName(e.target.value)}
                  />
                </div>
              ) : null}
            </>
          )}
        </div>
      </CockpitSheet>
    </Screen>
  );
}
