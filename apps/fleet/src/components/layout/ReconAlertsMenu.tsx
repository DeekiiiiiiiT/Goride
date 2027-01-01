/**
 * Week Reconciliation bell (WRA-31, WRA-38). Separate from the maintenance bell.
 *  - Requests waiting for you to approve (Approve / Open week)
 *  - Your own requests: waiting, or out of date (Open week)
 *  - Open week alerts from the calculator (Acknowledge)
 */
import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck } from 'lucide-react';
import { ListSkeleton } from '../ui/LoadingSkeletons';
import { toast } from 'sonner';
import {
  acknowledgeReconAlert,
  approveRequest,
  fetchReconAlerts,
  type ReconApprovalItem,
} from '../../services/reconApi';
import { approvalErrorMessage, useReconApprovals } from '../fleet-financials/recon/useReconApprovals';
import { formatWeekRange } from '../fleet-financials/recon/weekListFormat';
import { Button } from '../ui/button';
import { useServiceLineScope } from '../../contexts/ServiceLineScopeContext';
import { usePermissions } from '../../hooks/usePermissions';
import { useAuth } from '../auth/AuthContext';
import { noticeWords, openCheckPayment, useDriverNotices } from '../fleet-financials/settlements/DriverNotices';
import { BellContent, BellLabel, BellMenu, BellSeparator, BellTrigger, useBellClose, useBellCompact } from './BellMenu';

export const RECON_ALERTS_KEY = ['recon-alerts'] as const;

function openWeekUrl(line: string, weekKey: string) {
  const qs = new URLSearchParams({ line, week: weekKey, step: 'close' });
  window.history.pushState({ page: 'week-reconciliation', line, week: weekKey }, '', `/week-reconciliation?${qs.toString()}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** Which bell group a request belongs to, for this viewer. Exported for tests. */
export function bellGroup(
  item: ReconApprovalItem,
  me: string | null,
  canApprove: boolean,
): 'to_approve' | 'mine_waiting' | 'mine_stale' | null {
  const mine = !!me && item.preparedBy === me;
  if (mine) return item.status === 'stale' ? 'mine_stale' : 'mine_waiting';
  if (canApprove && item.status === 'pending_approval') return 'to_approve';
  return null;
}

export function useCanSeeReconAlerts(): boolean {
  const { permissions } = usePermissions();
  // A company that only rents cars out has no driver weeks to reconcile.
  const { rideshareVisible, rushVisible } = useServiceLineScope();
  return (rideshareVisible || rushVisible) && permissions.some((p) => String(p) === 'recon.view' || String(p) === 'recon.approve' || String(p) === 'recon.prepare');
}

/** Desktop top bar. Shown only to people who can see Week Reconciliation. Phones and tablets have one bell (PhoneTopBar). */
export function ReconAlertsMenu({ onNavigate }: { onNavigate?: (page: string) => void }) {
  return useCanSeeReconAlerts() ? <ReconAlertsMenuInner onNavigate={onNavigate} /> : null;
}

/** What waits for this person in Week Reconciliation. Use only when useCanSeeReconAlerts() is true. */
export function useReconBell(onNavigate?: (page: string) => void) {
  const openWeek = (line: string, weekKey: string) => {
    openWeekUrl(line, weekKey);
    onNavigate?.('week-reconciliation');
  };
  const approvals = useReconApprovals();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const alertsQuery = useQuery({
    queryKey: RECON_ALERTS_KEY,
    queryFn: fetchReconAlerts,
    refetchInterval: 120_000,
    staleTime: 60_000,
    retry: false,
  });
  const alerts = (alertsQuery.data ?? []).filter((a) => !a.acknowledgedAt);
  const grouped = approvals.items
    .map((i) => ({ item: i, group: bellGroup(i, approvals.me, approvals.canApprove) }))
    .filter((g) => g.group !== null);
  // Drivers who say they sent money, and a change to the account drivers pay into (F16).
  const { user } = useAuth();
  const drivers = useDriverNotices();
  const [seenChange, setSeenChange] = useState('');
  const changed = drivers.data?.accountChange ?? null;
  const changeKey = `roam:pay-account-change:${user?.id ?? ''}`;
  const accountChange = changed && changed.at !== seenChange && changed.at !== readSeen(changeKey) ? changed : null;
  const dismissChange = () => {
    if (!changed) return;
    setSeenChange(changed.at);
    try {
      localStorage.setItem(changeKey, changed.at);
    } catch {
      /* private window: hidden until the page is loaded again */
    }
  };
  const count = grouped.filter((g) => g.group !== 'mine_waiting').length + alerts.length + drivers.items.length + (accountChange ? 1 : 0);

  const act = async (key: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      await fn();
      toast.success(done);
    } catch (e) {
      toast.error(approvalErrorMessage(e));
    } finally {
      setBusy(null);
      approvals.refresh();
      void qc.invalidateQueries({ queryKey: RECON_ALERTS_KEY });
    }
  };

  const wordsFor = (group: string, i: ReconApprovalItem) =>
    group === 'to_approve'
      ? `${i.label} — waiting for your approval`
      : group === 'mine_stale'
        ? `Your ${i.label.toLowerCase()} request is out of date — prepare it again`
        : `Your ${i.label.toLowerCase()} request is waiting for approval`;

  return {
    approvals,
    alertsQuery,
    grouped,
    alerts,
    notices: drivers.items,
    accountChange,
    dismissChange,
    count,
    busy,
    act,
    wordsFor,
    openWeek,
    hasAny: grouped.length + alerts.length + drivers.items.length > 0 || Boolean(accountChange),
  };
}

function readSeen(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function ReconAlertsMenuInner({ onNavigate }: { onNavigate?: (page: string) => void }) {
  const bell = useReconBell(onNavigate);
  const { count } = bell;
  return (
    <BellMenu>
      <BellTrigger>
        <Button type="button" variant="ghost" size="icon" className="relative h-9 w-9" aria-label="Week reconciliation alerts" data-testid="recon-bell">
          <ClipboardCheck className="h-5 w-5" />
          {count > 0 ? (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#ba1a1a] px-1 text-[10px] font-bold text-white">
              {count > 99 ? '99+' : count}
            </span>
          ) : null}
        </Button>
      </BellTrigger>
      <BellContent title="Week reconciliation" className="max-h-[70vh] w-96 max-w-[calc(100vw-1.5rem)] overflow-y-auto p-2" data-testid="recon-bell-menu">
        <ReconBellList bell={bell} />
      </BellContent>
    </BellMenu>
  );
}

/** The list inside the bell. On a phone it is left out when there is nothing in it. */
export function ReconBellList({ bell }: { bell: ReturnType<typeof useReconBell> }) {
  const { approvals, alertsQuery, grouped, alerts, notices, accountChange, dismissChange, busy, act, wordsFor, openWeek, hasAny } = bell;
  const close = useBellClose();
  const compact = useBellCompact();
  if (compact && !hasAny) return null;
  return (
    <>
        <BellLabel>Week reconciliation</BellLabel>
        <BellSeparator />

        {approvals.loading || alertsQuery.isLoading ? (
          <ListSkeleton rows={3} itemClassName="h-14 rounded-xl" className="space-y-2 px-2 py-2" />
        ) : !hasAny ? (
          <p className="px-2 py-2 text-sm text-[#47464c]">Nothing needs you right now.</p>
        ) : null}
        <ul className="space-y-2">
          {accountChange ? (
            <li className="rounded-xl bg-[#fff8f0] p-3 text-sm" data-testid="recon-bell-account">
              <p className="font-semibold text-[#0b1c30]">
                {accountChange.on && accountChange.nickname
                  ? `Drivers now pay into ${accountChange.nickname}${accountChange.last4 ? ` ••${accountChange.last4}` : ''}`
                  : 'Drivers no longer see an account to pay into'}
              </p>
              <p className="text-[12px] text-[#47464c]">
                Changed{accountChange.by ? ` by ${accountChange.by}` : ''} {new Date(accountChange.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              </p>
              <button type="button" onClick={dismissChange} className="mt-2 min-h-[48px] rounded-xl border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[13px] font-semibold text-[#0b1c30]">
                Got it
              </button>
            </li>
          ) : null}
          {notices.map((n) => (
            <li key={n.id} className="rounded-xl bg-[#f0f9ff] p-3 text-sm" data-testid="recon-bell-notice">
              <p className="font-semibold text-[#0b1c30]">{n.driverName} says they sent {noticeWords(n)}</p>
              <button
                type="button"
                onClick={() => {
                  close();
                  openCheckPayment(n);
                }}
                className="mt-2 min-h-[48px] rounded-xl bg-gradient-to-r from-indigo-600 to-sky-500 px-4 text-[13px] font-semibold text-white"
              >
                Check payment
              </button>
            </li>
          ))}
          {grouped.map(({ item, group }) => (
            <li key={String(item.requestId)} className="rounded-xl bg-[#f8f9ff] p-3 text-sm" data-testid={`recon-bell-${group}`}>
              <p className="font-semibold text-[#0b1c30]">{wordsFor(group!, item)}</p>
              <p className="text-[12px] text-[#47464c]">
                Week of {formatWeekRange(item.weekKey)}{item.reason ? ` · “${item.reason}”` : ''}
              </p>
              <div className="mt-2 flex gap-2">
                {group === 'to_approve' ? (
                  <button
                    type="button"
                    disabled={busy === String(item.requestId)}
                    onClick={() => void act(String(item.requestId), () => approveRequest(item.requestId), `${item.label} approved`)}
                    className="min-h-[44px] rounded-xl bg-gradient-to-r from-indigo-600 to-sky-500 px-4 text-[13px] font-semibold text-white disabled:opacity-60"
                  >
                    Approve
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => { close(); openWeek(item.line, item.weekKey); }}
                  className="min-h-[44px] rounded-xl border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[13px] font-semibold text-[#0b1c30]"
                >
                  Open week
                </button>
              </div>
            </li>
          ))}
          {alerts.map((a) => (
            <li key={a.id} className="rounded-xl bg-[#fff8f0] p-3 text-sm" data-testid="recon-bell-alert">
              <p className="font-semibold text-[#0b1c30]">{a.title}</p>
              <p className="text-[12px] text-[#47464c]">Raised {new Date(a.raisedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={busy === a.id}
                  onClick={() => void act(a.id, () => acknowledgeReconAlert(a.id), 'Alert acknowledged')}
                  className="min-h-[44px] rounded-xl border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[13px] font-semibold text-[#0b1c30] disabled:opacity-60"
                >
                  Acknowledge
                </button>
              </div>
            </li>
          ))}
        </ul>
    </>
  );
}
