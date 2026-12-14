/**
 * Expense Hub (Stitch Screens 2, 7, 15, 19, 21) — docs/business-finance-simplify-review.md §3, §5, §8.
 * Three tabs: Expenses · Approvals · Renewals. One primary button per tab.
 * Data: fleet-ops /expense-hub/* (expenseHubService). Permissions + expense_hub_v1 flag kept.
 */
import React from 'react';
import { Info, Plus, ReceiptText, RefreshCw } from 'lucide-react';
import { usePermissions } from '../../../../hooks/usePermissions';
import { useExpenseHubFlag } from '../../../../hooks/useExpenseHub';
import { HubDenied } from '../../expense-hub/HubStates';
import { bf } from '../bfUi';
import { jamaicaDay, periodContaining, rangeLabel, type ReportPeriod } from '@roam/finance-core';
import type { SimplePeriod } from '../DateFilter';
import { PeriodPicker, periodFromRange } from '../../PeriodPicker';
import { hub } from './hubParts';
import { useHubDocuments, useRefreshHub } from './hubData';
import { ExpensesTab } from './ExpensesTab';
import { ApprovalsTab } from './ApprovalsTab';
import { RenewalForm, RenewalsTab } from './RenewalsTab';
import { ExpenseDetailPanel } from './ExpenseDetailPanel';
import { NewExpenseWizard } from './NewExpenseWizard';

export type HubTab = 'expenses' | 'approvals' | 'recurring';
type Nav = (page: string, periodHint?: { startYmd: string; endYmd: string }) => void;

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The dates the hub lists. Month / Quarter / Year run to the end of the period, so bills
 * dated later this month still show (as the old This month button did); Custom is as picked.
 */
function hubDates(p: ReportPeriod, today: string): SimplePeriod {
  const to = p.kind === 'custom' ? p.to : p.fullTo;
  const thisMonth = p.kind === 'month' && p.from <= today && today <= p.fullTo;
  return { preset: thisMonth ? 'this_month' : 'custom', from: p.from, to };
}

function readOpening(today: string, initialStart?: string, initialEnd?: string): ReportPeriod {
  const qs = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const from = String(initialStart || qs?.get('from') || '').slice(0, 10);
  const to = String(initialEnd || qs?.get('to') || '').slice(0, 10);
  if (YMD.test(from) && YMD.test(to) && from <= to) return periodFromRange(from, to, today);
  return periodContaining('month', today, today);
}

export function tabFromSubview(sub?: string, vehicleId?: string): HubTab {
  if (sub === 'approvals') return 'approvals';
  if (sub === 'recurring') return 'recurring';
  if (sub === 'overview' || sub === 'register' || vehicleId) return 'expenses';
  return 'expenses';
}

export function ExpenseHub({
  onNavigate,
  initialVehicleId,
  initialSubview,
  initialStart,
  initialEnd,
}: {
  onNavigate?: Nav;
  initialVehicleId?: string;
  initialSubview?: string;
  initialStart?: string;
  initialEnd?: string;
}) {
  const { can, role } = usePermissions();
  const flag = useExpenseHubFlag();
  const hubEnabled = flag.data?.enabled === true;
  const refreshHub = useRefreshHub();
  const today = jamaicaDay(new Date().toISOString());
  const [picked, setPicked] = React.useState<ReportPeriod>(() => readOpening(today, initialStart, initialEnd));
  const period = React.useMemo(() => hubDates(picked, today), [picked, today]);
  const [tab, setTab] = React.useState<HubTab>(() => tabFromSubview(initialSubview, initialVehicleId));
  const [detailId, setDetailId] = React.useState<string | null>(null);
  const [newOpen, setNewOpen] = React.useState(false);
  const [billOpen, setBillOpen] = React.useState(false);

  const canCreate = can('expenses.create') && hubEnabled;
  const canManageRules = can('expenses.manage_rules') && hubEnabled;
  const waiting = useHubDocuments({ status: 'submitted', limit: 500 });
  const waitingCount = waiting.data?.total ?? 0;

  React.useEffect(() => {
    if (typeof window === 'undefined' || !window.location.pathname.includes('expense-hub')) return;
    const qs = new URLSearchParams(window.location.search);
    qs.set('from', period.from);
    qs.set('to', period.to);
    const next = `${window.location.pathname}?${qs.toString()}`;
    if (`${window.location.pathname}${window.location.search}` !== next) {
      window.history.replaceState(window.history.state, '', next);
    }
  }, [period.from, period.to]);

  if (!can('expenses.view')) {
    return <HubDenied what="Business Finance expenses" role={role} missingPermission="expenses.view" />;
  }

  const fetching = waiting.isFetching && !waiting.isLoading;
  const primary =
    tab === 'recurring'
      ? canManageRules
        ? { label: 'Add a renewal', onClick: () => setBillOpen(true) }
        : null
      : canCreate
        ? { label: 'New expense', onClick: () => setNewOpen(true) }
        : null;

  const tabs: Array<[HubTab, string]> = [
    ['expenses', 'Expenses'],
    ['approvals', 'Approvals'],
    ['recurring', 'Renewals'],
  ];

  return (
    <div className={bf.page}>
      <main className={`${bf.main} pb-28 sm:pb-8`}>
        <section className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${bf.tone.indigo}`}>
              <ReceiptText className="w-6 h-6" aria-hidden />
            </div>
            <div>
              <h1 className={`${bf.h1} ${bf.text}`}>Expense Hub</h1>
              <p className={`${bf.body} ${bf.muted} mt-0.5`}>Add, approve and pay your business bills.</p>
            </div>
          </div>
          <div className="flex flex-col items-start lg:items-end gap-2">
          <div className="flex flex-wrap items-center lg:justify-end gap-2.5">
            {tab !== 'recurring' ? (
              <PeriodPicker period={picked} today={today} onChange={setPicked} testId="expense-hub-period" applyLabel="Show expenses" />
            ) : null}
            <button type="button" className={`${bf.btn} h-11 px-4 rounded-xl`} onClick={refreshHub}>
              <RefreshCw className={`w-[18px] h-[18px] ${fetching ? 'animate-spin' : ''}`} aria-hidden />
              <span>Refresh</span>
            </button>
            {primary ? (
              <button type="button" className={`${bf.btnPrimary} h-11 rounded-xl hidden sm:inline-flex`} onClick={primary.onClick}>
                <Plus className="w-[18px] h-[18px]" aria-hidden />
                {primary.label}
              </button>
            ) : null}
          </div>
          {tab !== 'recurring' ? <span className={`${bf.small} ${bf.muted}`}>{rangeLabel(period.from, period.to)}</span> : null}
          </div>
        </section>

        {!flag.isLoading && !hubEnabled ? (
          <p className="flex items-start gap-2 rounded-xl border border-[#fcd34d] bg-[#fef3c7] px-4 py-3 text-[14px] text-[#92400e] dark:bg-[#3a2a0a] dark:border-[#92400e] dark:text-[#fcd34d]">
            <Info className="w-[18px] h-[18px] mt-0.5 shrink-0" aria-hidden />
            Adding, approving and paying bills is switched off for your company (expense_hub_v1). You can still look at
            everything here.
          </p>
        ) : null}

        <nav aria-label="Expense Hub sections">
          {/* Phone: segmented tabs (Screen 21) */}
          <div className="sm:hidden grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#eceef0] dark:bg-[#1f1f2a]">
            {tabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => setTab(id)}
                className={`min-h-[44px] rounded-lg inline-flex items-center justify-center gap-1.5 text-[15px] font-medium ${
                  tab === id ? 'bg-[#ffffff] text-[#3525cd] shadow-sm dark:bg-[#16161f] dark:text-[#a5b4fc]' : bf.muted
                }`}
              >
                {label}
                {id === 'approvals' && waitingCount > 0 ? <span className={hub.amberBubble}>{waitingCount}</span> : null}
              </button>
            ))}
          </div>
          {/* Desktop: underlined tabs (Screens 2, 7, 15) */}
          <div className={`hidden sm:flex items-end gap-8 border-b ${bf.divider}`}>
            {tabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => setTab(id)}
                className={`min-h-[44px] pb-2 -mb-px border-b-2 inline-flex items-center gap-2 text-[16px] font-medium transition-colors ${
                  tab === id
                    ? 'border-[#3525cd] text-[#3525cd] dark:border-[#a5b4fc] dark:text-[#a5b4fc]'
                    : `border-transparent ${bf.text} hover:text-[#3525cd]`
                }`}
              >
                {label}
                {id === 'approvals' && waitingCount > 0 ? <span className={hub.amberBubble}>{waitingCount}</span> : null}
              </button>
            ))}
          </div>
        </nav>

        {tab === 'expenses' ? (
          <ExpensesTab
            period={period}
            initialVehicleId={initialVehicleId}
            canCreate={canCreate}
            onNewExpense={() => setNewOpen(true)}
            onOpenDetail={setDetailId}
            onReviewWaiting={() => setTab('approvals')}
            onNavigate={onNavigate}
          />
        ) : null}
        {tab === 'approvals' ? (
          <ApprovalsTab canAct={can('expenses.approve') && hubEnabled} onOpenDetail={setDetailId} onChanged={refreshHub} />
        ) : null}
        {tab === 'recurring' ? (
          <RenewalsTab canManage={canManageRules} onAdd={() => setBillOpen(true)} onChanged={refreshHub} />
        ) : null}
      </main>

      {/* Phone: labelled pill button (Screen 21) */}
      {primary ? (
        <button
          type="button"
          onClick={primary.onClick}
          className="sm:hidden fixed right-4 bottom-6 z-40 inline-flex items-center gap-2 min-h-[56px] px-6 rounded-full bg-[#4f46e5] text-[#ffffff] text-[17px] font-semibold shadow-[0_8px_24px_rgba(79,70,229,0.35)]"
        >
          <Plus className="w-5 h-5" aria-hidden />
          {primary.label}
        </button>
      ) : null}

      {detailId ? (
        <ExpenseDetailPanel
          documentId={detailId}
          writesEnabled={hubEnabled}
          onClose={() => setDetailId(null)}
          onChanged={refreshHub}
        />
      ) : null}
      {newOpen ? (
        <NewExpenseWizard
          onClose={() => setNewOpen(false)}
          onCreated={() => {
            setNewOpen(false);
            refreshHub();
          }}
        />
      ) : null}
      {billOpen ? (
        <RenewalForm
          mode={{ kind: 'new' }}
          onClose={() => setBillOpen(false)}
          onDone={() => {
            setBillOpen(false);
            refreshHub();
          }}
        />
      ) : null}
    </div>
  );
}
