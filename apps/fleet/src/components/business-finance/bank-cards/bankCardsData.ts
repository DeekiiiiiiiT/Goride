/**
 * Bank & Cards — data hooks. Statement data comes from fleet-ops /bank-cards (added up in the
 * database). Deposit weeks keep the exact sums the old Bank Deposits page used
 * (utils/fleetBankReceive), so Driver Settlements and the Overview still agree with this page.
 */
import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, format, parseISO } from 'date-fns';
import { api } from '../../../services/api';
import { bankCardsService } from '../../../services/bankCardsService';
import {
  aggregateExpectedBankByWeek,
  aggregateRoamCardExpectedByWeek,
  mergeBankReceiveConfirms,
  mergeFleetBankExpectedRows,
  type FleetBankReceiveRow,
} from '../../../utils/fleetBankReceive';
import { useFleetTimezone } from '../../../utils/timezoneDisplay';
import { lastNStatementWeeks } from '../../../contexts/LedgerPeriodContext';
import { useAuth } from '../../auth/AuthContext';

export const bcKeys = {
  all: ['bank-cards'] as const,
  accounts: ['bank-cards', 'accounts'] as const,
  summary: (from: string, to: string, account: string) => ['bank-cards', 'summary', from, to, account] as const,
  lines: (p: Record<string, unknown>) => ['bank-cards', 'lines', p] as const,
  line: (id: string) => ['bank-cards', 'line', id] as const,
  statements: ['bank-cards', 'statements'] as const,
  rules: ['bank-cards', 'rules'] as const,
  notSeen: ['bank-cards', 'not-seen'] as const,
  driverResults: (uploadId: string) => ['bank-cards', 'driver-results', uploadId] as const,
};

export function useAccounts() {
  return useQuery({ queryKey: bcKeys.accounts, queryFn: async () => (await bankCardsService.accounts()).items });
}

export function useSummary(from: string, to: string, account = '') {
  return useQuery({
    queryKey: bcKeys.summary(from, to, account),
    queryFn: async () => (await bankCardsService.summary(from, to, account || undefined)).data,
  });
}

export const PAGE_SIZE = 10;

export function useLines(p: { from: string; to: string; status?: string; account?: string; q?: string; page: number; size?: number }) {
  const size = p.size ?? PAGE_SIZE;
  const params = { from: p.from, to: p.to, status: p.status || '', account: p.account || '', q: p.q || '', page: p.page, size };
  return useQuery({
    queryKey: bcKeys.lines(params),
    queryFn: async () =>
      (
        await bankCardsService.lines({
          from: p.from,
          to: p.to,
          status: p.status || undefined,
          account: p.account || undefined,
          q: p.q || undefined,
          limit: size,
          offset: p.page * size,
        })
      ).items,
    placeholderData: (prev) => prev,
  });
}

export function useLine(id: string | null) {
  return useQuery({
    queryKey: bcKeys.line(id || ''),
    queryFn: async () => (await bankCardsService.line(id!)).data,
    enabled: Boolean(id),
  });
}

export function useStatements() {
  return useQuery({ queryKey: bcKeys.statements, queryFn: () => bankCardsService.statements() });
}

export function useRules() {
  return useQuery({ queryKey: bcKeys.rules, queryFn: async () => (await bankCardsService.rules()).items });
}

/** Bank payments logged with drivers that the statements should show but don't (F9). */
export function useNotSeen() {
  return useQuery({ queryKey: bcKeys.notSeen, queryFn: async () => (await bankCardsService.notSeen()).data });
}

/** What one upload says about each driver payment. */
export function useDriverResults(uploadId: string) {
  return useQuery({ queryKey: bcKeys.driverResults(uploadId), queryFn: async () => (await bankCardsService.driverResults(uploadId)).data.items });
}

export function useRefreshBankCards() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: bcKeys.all });
    void qc.invalidateQueries({ queryKey: ['fleet-bank-confirms'] });
    void qc.invalidateQueries({ queryKey: ['fleet-bank-expected'] });
    void qc.invalidateQueries({ queryKey: ['fleet-roam-card-expected'] });
  };
}

/* ───────────────────────── deposit weeks (old Bank Deposits sums) ───────────────────────── */

export const DEPOSIT_STEP_WEEKS = 12;

export function mondayToSunday(mondayYmd: string): string {
  try {
    return format(addDays(parseISO(mondayYmd), 6), 'yyyy-MM-dd');
  } catch {
    return mondayYmd;
  }
}

export function defaultDepositBounds(weekCount: number): { fromMonday: string; toMonday: string } {
  const range = lastNStatementWeeks(weekCount);
  const toMonday = format(addDays(parseISO(range.endDate), -6), 'yyyy-MM-dd');
  return { fromMonday: range.startDate, toMonday };
}

async function fetchAllPayoutBankEvents(startDate: string, endDate: string) {
  const all: Record<string, unknown>[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 40; i++) {
    const page = await api.getCanonicalLedgerEvents({ eventTypes: 'payout_bank', startDate, endDate, limit: 200, cursor });
    const chunk = page.data || [];
    all.push(...chunk);
    if (!page.hasMore || chunk.length === 0 || !page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return all;
}

/** Expected platform deposits per week, with what was confirmed. Mondays in, rows out. */
export function useDepositWeeks(fromMonday: string, toMonday: string) {
  const fleetTz = useFleetTimezone();
  const { organizationId } = useAuth();
  const endDate = mondayToSunday(toMonday);

  const bankQuery = useQuery({
    queryKey: ['fleet-bank-expected', fromMonday, endDate],
    queryFn: () => fetchAllPayoutBankEvents(fromMonday, endDate),
  });
  const roamTripsQuery = useQuery({
    queryKey: ['fleet-roam-card-expected', organizationId, fromMonday, endDate],
    queryFn: async () => {
      const res = await api.getTripsFiltered({
        platform: 'Roam',
        organizationId: organizationId || undefined,
        startDate: fromMonday,
        endDate,
        limit: 2000,
      });
      return (res.data ?? []).filter((t) => String(t.paymentMethod || '').toLowerCase() === 'card');
    },
    enabled: Boolean(organizationId),
  });
  const confirmsQuery = useQuery({ queryKey: ['fleet-bank-confirms'], queryFn: () => api.getFleetBankConfirms() });

  const rows: FleetBankReceiveRow[] = React.useMemo(() => {
    const uberIndrive = aggregateExpectedBankByWeek(bankQuery.data, fleetTz);
    const roam = aggregateRoamCardExpectedByWeek(roamTripsQuery.data, fleetTz);
    return mergeBankReceiveConfirms(mergeFleetBankExpectedRows(uberIndrive, roam), confirmsQuery.data?.data, organizationId).filter(
      (r) => r.weekStartYmd >= fromMonday && r.weekStartYmd <= toMonday,
    );
  }, [bankQuery.data, roamTripsQuery.data, confirmsQuery.data, fleetTz, organizationId, fromMonday, toMonday]);

  return {
    rows,
    isLoading: bankQuery.isLoading || confirmsQuery.isLoading,
    isFetching: bankQuery.isFetching || confirmsQuery.isFetching || roamTripsQuery.isFetching,
    error: (bankQuery.error || confirmsQuery.error) as Error | null,
    refetch: () => {
      void bankQuery.refetch();
      void roamTripsQuery.refetch();
      void confirmsQuery.refetch();
    },
  };
}
