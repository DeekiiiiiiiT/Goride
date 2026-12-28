/** What the driver can pay their fleet, and the payments they said they sent. In memory only (never saved on the phone). */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { useDriver } from '../contexts/DriverContext';
import { api } from '../services/api';
import { useSignalStatus } from '../services/offline/signal';
import type { DriverPayInfo, DriverPayNotice } from '../types/driverPay';

/** Under J$1.00 there is nothing worth sending. */
export const MIN_PAY = 1;

export function useDriverPay() {
  const { user } = useAuth();
  const { isFleetDriver } = useDriver();
  const offline = useSignalStatus() === 'offline';
  const qc = useQueryClient();
  const key = ['driver-pay-info', user?.id ?? ''];
  const query = useQuery({
    queryKey: key,
    queryFn: () => api.getDriverPayInfo(),
    enabled: Boolean(user?.id) && isFleetDriver && !offline,
    refetchInterval: 5 * 60_000,
    staleTime: 30_000,
    retry: 1,
  });
  const put = (info: DriverPayInfo) => qc.setQueryData(key, info);
  /** The driver opened these: gone from the bell now, and on their other phone once it is saved. */
  const markSeen = (noticeIds: string[], accountVersion: number | null = null) => {
    if (!noticeIds.length && accountVersion == null) return;
    qc.setQueryData<DriverPayInfo>(key, (now) =>
      now
        ? {
            ...now,
            notices: now.notices.map((n) => (noticeIds.includes(n.id) ? { ...n, seen: true } : n)),
            account: now.account && accountVersion === now.account.version ? { ...now.account, isNew: false } : now.account,
          }
        : now,
    );
    // If it can't be saved now, the bell shows it again later: nothing is lost.
    api.markDriverPaySeen(noticeIds, accountVersion).catch(() => {});
  };
  return { query, info: query.data ?? null, offline, put, markSeen };
}

export const waitingFor = (info: DriverPayInfo | null, week: string): DriverPayNotice | undefined =>
  info?.notices.find((n) => n.status === 'sent' && n.weeks.some((w) => w.week === week));

/** Weeks the driver can pay now: what they owe, leaving out weeks they already told their fleet about. */
export function payableWeeks(info: DriverPayInfo | null, only?: string[]) {
  return (info?.weeks ?? []).filter((w) => w.owed > 0 && !waitingFor(info, w.week) && (!only || only.includes(w.week)));
}
/** Weeks that will likely owe, but the fleet is still reconciling: shown as Pending, never with an amount. */
export function pendingToPay(info: DriverPayInfo | null, only?: string[]) {
  return (info?.pendingWeeks ?? []).filter((w) => w.toPay && !waitingFor(info, w.week) && (!only || only.includes(w.week)));
}
export const totalOf = (weeks: Array<{ owed: number }>) => Math.round(weeks.reduce((t, w) => t + w.owed, 0) * 100) / 100;

/** What to send for these weeks: what they owe, less the money the fleet already keeps for them. */
export function toSend(info: DriverPayInfo | null, weeks: Array<{ owed: number }>) {
  const owed = totalOf(weeks);
  const kept = Math.min(owed, Math.max(0, info?.keptFree ?? 0));
  return { owed, kept, due: Math.round((owed - kept) * 100) / 100 };
}

/** How far what arrived is from what they said: minus = less came. 0 when it is the same or not known. */
export function arrivedGap(n: Pick<DriverPayNotice, 'status' | 'amount' | 'arrived'>): number {
  return n.status === 'received' && n.amount != null && n.arrived != null ? Math.round((n.arrived - n.amount) * 100) / 100 : 0;
}
