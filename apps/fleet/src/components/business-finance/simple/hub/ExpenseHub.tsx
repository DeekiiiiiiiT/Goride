/**
 * Expense Hub — Stitch file 13 phone screens 8–12 (desktop keeps its layout, new colours).
 * Three tabs: Expenses · Approvals · Renewals. One primary button per tab.
 * Phone: Business Finance pill strip, period button (Period sheet) + ⋯ (More actions sheet),
 * segmented tabs, a floating "＋ New expense" / "＋ Add a renewal" pill.
 * Data: fleet-ops /expense-hub/* (expenseHubService). Permissions + expense_hub_v1 flag kept.
 */
import React from 'react';
import { CalendarDays, ChevronDown, Info, PieChart, Plus, ReceiptText, RefreshCw, MoreHorizontal } from 'lucide-react';
import { usePermissions } from '../../../../hooks/usePermissions';
import { useExpenseHubFlag } from '../../../../hooks/useExpenseHub';
import { HubDenied } from '../../expense-hub/HubStates';
import { jamaicaDay, periodContaining, rangeLabel, type ReportPeriod } from '@roam/finance-core';
import type { SimplePeriod } from '../DateFilter';
import { PeriodPicker, periodFromRange } from '../../PeriodPicker';
import { btn, headingFont, MoneyPopup } from '../../bfLook';
import { BusinessFinanceStrip } from '../../../fleet-financials/settlements/settlementsLook';
import { cn } from '../../../ui/utils';
import { hub } from './hubParts';
import { FloatingAction, IconBtn, SheetAction, hubPage, quiet } from './hubLook';
import { useHubDocuments, useRefreshHub } from './hubData';
import { ExpensesTab } from './ExpensesTab';
import { ApprovalsTab } from './ApprovalsTab';
import { RenewalForm, RenewalsTab } from './RenewalsTab';
import { ExpenseDetailPanel } from './ExpenseDetailPanel';
import { NewExpenseWizard } from './NewExpenseWizard';
import { BarIcon, NotOnPhone, PhoneActions, PhoneAlert, PhoneFixed, usePhoneFrame } from '../../../phone/PhoneFrame';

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

/** "October 2026" for a month, else the date range. */
function periodButtonLabel(p: ReportPeriod, from: string, to: string): string {
  if (p.kind === 'month') {
    const [y, m] = p.from.split('-').map(Number);
    return new Date(y!, (m ?? 1) - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }
  return rangeLabel(from, to);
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
  const onPhone = usePhoneFrame() !== null;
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
  const [periodOpen, setPeriodOpen] = React.useState(false);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [summaryOpen, setSummaryOpen] = React.useState(false);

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
  const periodLabelText = periodButtonLabel(picked, period.from, period.to);
  const openMore = () => setMoreOpen(true);

  return (
    <div className={hubPage}>
      <main className="relative mx-auto max-w-[1200px] space-y-5 max-md:space-y-4 max-md:!p-0 px-4 pb-44 pt-4 sm:px-8 lg:space-y-6 lg:py-8">
        <BusinessFinanceStrip current="expense-hub" onNavigate={onNavigate ? (p) => onNavigate(p) : undefined} />

        <section className="flex flex-col gap-4 max-md:hidden lg:flex-row lg:items-start lg:justify-between">
          <NotOnPhone>
          <div className="flex items-start gap-3.5">
            <span aria-hidden className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[#e0e7ff] text-[#4f46e5] dark:bg-indigo-950/60 dark:text-indigo-300">
              <ReceiptText className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <h1 className="text-[28px] font-extrabold leading-9 tracking-[-0.02em] text-[#0b1026] lg:text-[36px] lg:leading-[44px] dark:text-slate-50" style={headingFont}>
                Expense Hub
              </h1>
              <p className="mt-0.5 text-[15px] leading-[22px] text-[#475569] dark:text-slate-300">Add, approve and pay your business bills.</p>
            </div>
          </div>
          </NotOnPhone>

          {/* Phone + tablet: period button and ⋯ (Stitch screen 8). */}
          <PhoneFixed className="lg:hidden">
          <div className="flex items-center gap-3 lg:hidden">
            {/* Approvals show every waiting bill, whatever its date, so a phone leaves the dates out there. */}
            {tab !== 'recurring' && !(onPhone && tab === 'approvals') ? (
              <button
                type="button"
                onClick={() => setPeriodOpen(true)}
                className={cn(btn.secondary, 'min-w-0 flex-1 !justify-between !px-4')}
                aria-label={`Period: ${periodLabelText}. Change`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <CalendarDays className="h-5 w-5 shrink-0 text-[#4f46e5]" aria-hidden />
                  <span className="truncate">{periodLabelText}</span>
                </span>
                <ChevronDown className="h-5 w-5 shrink-0 text-[#64748b]" aria-hidden />
              </button>
            ) : (
              <span className="flex-1 max-md:hidden" />
            )}
            <NotOnPhone><IconBtn kind="more" label="More Expense Hub actions" onClick={openMore} /></NotOnPhone>
          </div>
          </PhoneFixed>

          {/* Desktop: period picker, Refresh and the one primary button. */}
          <div className="hidden flex-col items-end gap-2 lg:flex">
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              {tab !== 'recurring' ? (
                <PeriodPicker period={picked} today={today} onChange={setPicked} testId="expense-hub-period" applyLabel="Show expenses" />
              ) : null}
              <button type="button" className={btn.secondary} onClick={refreshHub}>
                <RefreshCw className={`h-[18px] w-[18px] ${fetching ? 'animate-spin' : ''}`} aria-hidden />
                <span>Refresh</span>
              </button>
              {primary ? (
                <button type="button" className={btn.primary} onClick={primary.onClick}>
                  <Plus className="h-[18px] w-[18px]" aria-hidden />
                  {primary.label}
                </button>
              ) : null}
            </div>
            {tab !== 'recurring' ? <span className={cn('text-[13px]', quiet)}>{rangeLabel(period.from, period.to)}</span> : null}
          </div>
        </section>

        {!flag.isLoading && !hubEnabled ? (
          <PhoneAlert id="expense-hub-off" tone="warning" title="Adding, approving and paying bills is switched off for your company." body="You can still look at everything here.">
          <p className="flex items-start gap-2 rounded-2xl bg-[#fef3c7] px-4 py-3 text-[14px] text-[#92400e] dark:bg-amber-950/40 dark:text-amber-200">
            <Info className="mt-0.5 h-[18px] w-[18px] shrink-0" aria-hidden />
            Adding, approving and paying bills is switched off for your company. You can still look at everything here.
          </p>
          </PhoneAlert>
        ) : null}

        <nav aria-label="Expense Hub sections" className="max-md:hidden">
          {/* Phone + tablet: segmented tabs (Stitch screen 8) */}
          <PhoneFixed>
          <div role="group" aria-label="Expense Hub sections" className="grid grid-cols-3 gap-1 rounded-[14px] bg-[#eceefb] p-1 lg:hidden dark:bg-slate-800">
            {tabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => setTab(id)}
                className={cn(
                  'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[10px] text-[14px] font-semibold transition',
                  tab === id
                    ? 'bg-white text-[#4338ca] shadow-[0_4px_12px_-4px_rgba(79,70,229,0.35)] dark:bg-slate-900 dark:text-indigo-300'
                    : 'text-[#475569] hover:text-[#0b1026] dark:text-slate-300',
                )}
              >
                {label}
                {id === 'approvals' && waitingCount > 0 ? <span className={hub.amberBubble}>{waitingCount}</span> : null}
              </button>
            ))}
          </div>
          </PhoneFixed>
          {/* Desktop: text tabs with a gradient underline */}
          <div className="hidden items-end gap-8 border-b border-[#e9ecf5] lg:flex dark:border-slate-800">
            {tabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => setTab(id)}
                className={cn(
                  'relative -mb-px inline-flex min-h-[44px] items-center gap-2 pb-2 text-[16px] font-semibold transition-colors',
                  tab === id ? 'text-[#4338ca] dark:text-indigo-300' : 'text-[#475569] hover:text-[#0b1026] dark:text-slate-300',
                )}
              >
                {label}
                {id === 'approvals' && waitingCount > 0 ? <span className={hub.amberBubble}>{waitingCount}</span> : null}
                {tab === id ? <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] rounded-full bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9]" /> : null}
              </button>
            ))}
          </div>
        </nav>

        {tab === 'expenses' ? (
          <ExpensesTab
            period={period}
            periodText={periodLabelText}
            initialVehicleId={initialVehicleId}
            canCreate={canCreate}
            onNewExpense={() => setNewOpen(true)}
            onOpenDetail={setDetailId}
            onReviewWaiting={() => setTab('approvals')}
            onNavigate={onNavigate}
            onMore={openMore}
            summaryOpen={summaryOpen}
            onSummaryOpenChange={setSummaryOpen}
          />
        ) : null}
        {tab === 'approvals' ? (
          <ApprovalsTab canAct={can('expenses.approve') && hubEnabled} onOpenDetail={setDetailId} onChanged={refreshHub} />
        ) : null}
        {tab === 'recurring' ? (
          <RenewalsTab canManage={canManageRules} onAdd={() => setBillOpen(true)} onChanged={refreshHub} />
        ) : null}
      </main>

      {/* Phone: the one main action as a floating pill above the bottom bar */}
      {primary ? <FloatingAction label={primary.label} onClick={primary.onClick} icon={<Plus className="h-5 w-5" aria-hidden />} /> : null}

      <MoneyPopup
        open={periodOpen}
        onOpenChange={setPeriodOpen}
        title="Period"
        description={`Showing ${rangeLabel(period.from, period.to)}`}
        footer={
          <button type="button" className={cn(btn.secondary, 'w-full md:w-auto')} onClick={() => setPeriodOpen(false)}>
            Done
          </button>
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <PeriodPicker period={picked} today={today} onChange={setPicked} applyLabel="Show expenses" />
        </div>
      </MoneyPopup>

      <PhoneActions key={tab} order={6}>
        <BarIcon label="More Expense Hub actions" icon={MoreHorizontal} aria-haspopup="dialog" onClick={openMore} />
      </PhoneActions>
      <MoneyPopup
        open={moreOpen}
        onOpenChange={setMoreOpen}
        title="More actions"
        footer={
          <button type="button" className={cn(btn.secondary, 'w-full md:w-auto')} onClick={() => setMoreOpen(false)}>
            Close
          </button>
        }
      >
        <div className="space-y-1">
          <SheetAction
            icon={<RefreshCw className={`h-5 w-5 ${fetching ? 'animate-spin' : ''}`} aria-hidden />}
            label="Refresh"
            hint="Load the latest bills and renewals"
            onClick={() => {
              refreshHub();
              setMoreOpen(false);
            }}
          />
          {tab === 'expenses' ? (
            <SheetAction
              icon={<PieChart className="h-5 w-5" aria-hidden />}
              label="Spending summary"
              hint="By category and spent each week"
              onClick={() => {
                setMoreOpen(false);
                setSummaryOpen(true);
              }}
            />
          ) : null}
        </div>
      </MoneyPopup>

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
