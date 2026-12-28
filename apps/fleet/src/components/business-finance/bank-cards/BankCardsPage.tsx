/**
 * Business Finance → Bank & Cards (page id `fleet-financials`, was "Bank Deposits").
 * docs/bank-and-cards-plan.md · Stitch Business Finance phone screens 13–17 (desktop keeps its layout).
 * Tabs: Transactions · Deposits · Statements · Accounts.
 */
import React from 'react';
import { Landmark, MoreHorizontal, SearchX, Plus, RefreshCw, Sparkles, Upload } from 'lucide-react';
import { usePermissions } from '../../../hooks/usePermissions';
import { periodFor, type SimplePeriod } from '../simple/DateFilter';
import { PeriodWeekDropdown } from '../../ui/PeriodWeekDropdown';
import { ExpenseDetailPanel } from '../simple/hub/ExpenseDetailPanel';
import { useExpenseHubFlag } from '../../../hooks/useExpenseHub';
import { cn } from '../../ui/utils';
import { BusinessFinanceStrip } from '../../fleet-financials/settlements/settlementsLook';
import type { MoneyAccount } from '../../../services/bankCardsService';
import { useAccounts, useNotSeen, useRefreshBankCards } from './bankCardsData';
import { TransactionsTab } from './TransactionsTab';
import { DepositsTab } from './DepositsTab';
import { StatementsTab } from './StatementsTab';
import { AccountDialog, AccountsTab } from './AccountsTab';
import { LinePanel } from './LinePanel';
import { NotSeenPanel } from './NotSeenPanel';
import { UploadWizard } from './UploadWizard';
import { BcSheet, bc, btn, headingFont } from './bcLook';
import { BarIcon, NotOnPhone, PageAlerts, PhoneActions, PhoneFixed, PhoneFooter, PhonePartsOff, usePhoneFrame } from '../../phone/PhoneFrame';

type Tab = 'transactions' | 'deposits' | 'statements' | 'accounts';

export function BankCardsPage({
  initialWeekFrom,
  initialWeekTo,
  onPeriodHintConsumed,
  onNavigate,
}: {
  initialWeekFrom?: string;
  initialWeekTo?: string;
  onBackToBusinessFinance?: () => void;
  onPeriodHintConsumed?: () => void;
  onNavigate?: (page: string, opts?: { weekKey: string; step: string; line: 'rideshare' }) => void;
}) {
  const { can } = usePermissions();
  const onPhone = usePhoneFrame() !== null;
  const canEdit = can('transactions.edit');
  const canRecord = can('expenses.create');
  const hubFlag = useExpenseHubFlag();
  const accountsQ = useAccounts();
  const refreshAll = useRefreshBankCards();
  const accounts = accountsQ.data || [];

  // A handoff from the Overview / Settlements opens the Deposits tab on those weeks.
  const [tab, setTab] = React.useState<Tab>(initialWeekFrom || initialWeekTo ? 'deposits' : 'transactions');
  const [weekHint] = React.useState({ from: initialWeekFrom, to: initialWeekTo });
  React.useEffect(() => {
    if (initialWeekFrom || initialWeekTo) onPeriodHintConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- consume the handoff once
  }, []);

  const [period, setPeriod] = React.useState<SimplePeriod>(() => periodFor('this_month'));
  // If the newest statement ends before the dates shown, open on that statement's month,
  // so an upload never looks empty. Stops once the user picks dates themself.
  const userPickedPeriod = React.useRef(false);
  const pickPeriod = React.useCallback((p: SimplePeriod) => {
    userPickedPeriod.current = true;
    setPeriod(p);
  }, []);
  const newestStatement = accounts.reduce<string | null>(
    (best, a) => (a.statementUpTo && (!best || a.statementUpTo > best) ? a.statementUpTo : best),
    null,
  );
  React.useEffect(() => {
    if (userPickedPeriod.current || !newestStatement || newestStatement >= period.from) return;
    const [y, m] = newestStatement.slice(0, 10).split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mm = String(m).padStart(2, '0');
    setPeriod({ preset: 'custom', from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` });
  }, [newestStatement, period.from]);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [lineId, setLineId] = React.useState<string | null>(null);
  const [billId, setBillId] = React.useState<string | null>(null);
  const [focusWeek, setFocusWeek] = React.useState<string | null>(null);
  const [upload, setUpload] = React.useState<{ accountId?: string } | null>(null);
  const [accountDialog, setAccountDialog] = React.useState<{ editing: MoneyAccount | null } | null>(null);
  const [waitingWeeks, setWaitingWeeks] = React.useState<number | null>(null);
  // Phone: the ⋯ sheet, Select mode (hides the Upload pill) and "Accept all suggested" moved behind ⋯.
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [selecting, setSelecting] = React.useState(false);
  const [suggested, setSuggested] = React.useState<{ count: number; canAccept: boolean }>({ count: 0, canAccept: false });
  const [acceptKey, setAcceptKey] = React.useState(0);

  // F9: shown when there is one, or when Roam couldn't tell (the panel then offers Try again).
  const notSeen = useNotSeen();
  const [notSeenOpen, setNotSeenOpen] = React.useState(false);
  const notSeenCount = notSeen.data?.count ?? 0;
  const showNotSeen = notSeenCount > 0 || notSeen.isError;
  const notSeenLabel = `Not seen in the bank${notSeenCount ? ` (${notSeenCount})` : ''}`;

  const refresh = () => {
    refreshAll();
    setRefreshKey((k) => k + 1);
  };

  const firstVisit = !accountsQ.isLoading && !accountsQ.isError && accounts.length === 0;
  const tabs: Array<[Tab, string]> = [
    ['transactions', 'Transactions'],
    ['deposits', 'Deposits'],
    ['statements', 'Statements'],
    ['accounts', 'Accounts'],
  ];

  const openUpload = (accountId?: string) => {
    if (accountsQ.isLoading) return; // not known yet whether there is an account
    if (!accounts.some((a) => a.isActive)) setAccountDialog({ editing: null });
    else setUpload({ accountId });
  };
  const fromMore = (fn: () => void) => () => {
    setMoreOpen(false);
    fn();
  };
  const openDriverWeek = (week: string) => onNavigate?.('week-reconciliation', { weekKey: week, step: 'settlement_preview', line: 'rideshare' });
  const resultsNav = {
    openLine: (id: string) => {
      setUpload(null);
      setLineId(id);
    },
    openNotSeen: () => {
      setUpload(null);
      setNotSeenOpen(true);
    },
  };
  const showPill = canEdit && !(tab === 'transactions' && (selecting || firstVisit));

  return (
    <div className={bc.page}>
      <main className={cn(bc.main, 'pb-40 lg:pb-8')}>
        <BusinessFinanceStrip current="fleet-financials" onNavigate={onNavigate ? (p) => onNavigate(p) : undefined} />

        <section className="flex flex-col gap-4 max-md:hidden lg:flex-row lg:items-center lg:justify-between">
          <NotOnPhone>
          <div className="flex items-center gap-4">
            <span
              aria-hidden
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[#e0e7ff] text-[#4f46e5] dark:bg-indigo-950/60 dark:text-indigo-300"
            >
              <Landmark className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <h1
                className={cn('text-[28px] font-extrabold leading-9 tracking-[-0.02em] lg:text-[36px] lg:leading-[44px]', bc.ink)}
                style={headingFont}
              >
                Bank &amp; Cards
              </h1>
            </div>
            <div className="min-w-0 max-lg:ml-auto">
              <PageAlerts />
            </div>
          </div>
          </NotOnPhone>
          <div className="flex min-w-0 items-center gap-3 lg:justify-end">
            {tab === 'transactions' && !firstVisit ? (
              // Same week/period picker as the rest of Roam Fleet; Custom range picks a whole month.
              <PhoneFixed>
              <div className="min-w-0 flex-1 lg:flex-none">
                <PeriodWeekDropdown
                  selectedStart={period.from}
                  selectedEnd={period.to}
                  onSelect={(w) => pickPeriod({ preset: 'custom', from: w.startDate, to: w.endDate })}
                  allowCustomRange
                  menuAlign="end"
                  placeholder="Select week period"
                  className="w-full lg:w-auto"
                  buttonClassName="h-[52px] min-h-[52px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-[15px] font-semibold text-[#0b1026] lg:h-12 lg:min-h-12 lg:w-auto dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              </PhoneFixed>
            ) : (
              <div className="flex-1 lg:hidden" />
            )}
            <NotOnPhone>
            <button
              type="button"
              aria-label="More Bank & Cards actions"
              onClick={() => setMoreOpen(true)}
              className={cn(btn.secondary, '!w-[52px] shrink-0 !px-0 lg:hidden')}
            >
              <MoreHorizontal className="h-5 w-5" aria-hidden />
            </button>
            </NotOnPhone>
            <button type="button" className={cn(btn.secondary, 'hidden lg:inline-flex')} onClick={refresh}>
              <RefreshCw className={cn('h-[18px] w-[18px]', accountsQ.isFetching && 'animate-spin')} aria-hidden />
              <span>Refresh</span>
            </button>
            {canEdit && !(tab === 'transactions' && firstVisit) ? (
              <button type="button" className={cn(btn.primary, 'hidden lg:inline-flex')} disabled={accountsQ.isLoading} onClick={() => openUpload()}>
                <Upload className="h-[18px] w-[18px]" aria-hidden />
                Upload statement
              </button>
            ) : null}
          </div>
        </section>


        <nav aria-label="Bank & Cards sections" className="max-md:hidden">
          <PhoneFixed>
          <div role="group" aria-label="Bank & Cards sections" className="grid grid-cols-4 gap-1 rounded-[16px] bg-[#eef0f6] p-1 lg:hidden dark:bg-slate-800">
            {tabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => setTab(id)}
                className={cn(
                  'inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl px-1 text-[13px] font-semibold transition',
                  tab === id
                    ? 'bg-white text-[#4338ca] shadow-[0_4px_12px_-6px_rgba(79,70,229,0.35)] dark:bg-slate-900 dark:text-indigo-300'
                    : 'text-[#475569] dark:text-slate-300',
                )}
              >
                {label}
                {id === 'deposits' && waitingWeeks ? <WaitBubble n={waitingWeeks} /> : null}
              </button>
            ))}
          </div>
          </PhoneFixed>
          <div className={cn('hidden items-end gap-8 border-b lg:flex', bc.line)}>
            {tabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => setTab(id)}
                className={cn(
                  '-mb-px inline-flex min-h-[44px] items-center gap-2 border-b-[3px] pb-2 text-[16px] font-semibold transition-colors',
                  tab === id
                    ? 'border-[#4f46e5] text-[#4338ca] dark:border-indigo-400 dark:text-indigo-300'
                    : 'border-transparent text-[#475569] hover:text-[#4338ca] dark:text-slate-300',
                )}
              >
                {label}
                {id === 'deposits' && waitingWeeks ? <WaitBubble n={waitingWeeks} /> : null}
              </button>
            ))}
          </div>
        </nav>

        {tab === 'transactions' ? (
          firstVisit ? (
            <FirstVisit canEdit={canEdit} onAdd={() => setAccountDialog({ editing: null })} onUpload={() => openUpload()} />
          ) : (
            <TransactionsTab
              period={period}
              accounts={accounts}
              canEdit={canEdit}
              canRecord={canRecord}
              onOpenLine={setLineId}
              refreshKey={refreshKey}
              onSelectingChange={setSelecting}
              onSuggested={setSuggested}
              acceptKey={acceptKey}
              notSeen={showNotSeen ? { label: notSeenLabel, count: notSeenCount, open: () => setNotSeenOpen(true) } : null}
            />
          )
        ) : null}
        {/* Kept mounted so the waiting-weeks bubble on the tab stays right. */}
        <div hidden={tab !== 'deposits'}>
          <PhonePartsOff off={tab !== 'deposits'}><DepositsTab
            canEdit={canEdit}
            initialWeekFrom={weekHint.from}
            initialWeekTo={weekHint.to}
            focusWeek={focusWeek}
            onWaitingCount={setWaitingWeeks}
          /></PhonePartsOff>
        </div>
        {tab === 'statements' ? <StatementsTab accounts={accounts} canEdit={canEdit} onUpload={() => openUpload()} nav={resultsNav} /> : null}
        {tab === 'accounts' ? (
          <AccountsTab
            accounts={accounts}
            loading={accountsQ.isLoading}
            error={accountsQ.error}
            onRetry={() => void accountsQ.refetch()}
            canEdit={canEdit}
            onAdd={() => setAccountDialog({ editing: null })}
            onEdit={(a) => setAccountDialog({ editing: a })}
            onChanged={refresh}
          />
        ) : null}
      </main>

      {showPill ? (
        <PhoneFooter>
        <button
          type="button"
          disabled={accountsQ.isLoading}
          onClick={() => (onPhone && tab === 'accounts' ? setAccountDialog({ editing: null }) : openUpload())}
          style={{ bottom: 'calc(var(--safe-b) + 92px)' }}
          className="inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full max-md:min-h-[52px] max-md:w-full max-md:rounded-2xl md:fixed md:right-4 md:z-40 bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] px-6 text-[16px] font-semibold text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.55)] active:scale-[0.98] lg:hidden"
        >
          <Plus className="h-5 w-5" aria-hidden />
          {!onPhone ? 'Upload' : tab === 'accounts' ? 'Add account' : 'Upload statement'}
        </button>
        </PhoneFooter>
      ) : null}

      <PhoneActions key={tab} order={6}>
        <BarIcon label="More Bank & Cards actions" icon={MoreHorizontal} aria-haspopup="dialog" onClick={() => setMoreOpen(true)} />
      </PhoneActions>
      {moreOpen ? (
        <BcSheet onClose={() => setMoreOpen(false)} title="More actions" testId="bc-more-sheet">
          <div className="flex flex-col gap-3">
            <button type="button" className={cn(btn.secondary, 'w-full !justify-start')} onClick={fromMore(refresh)}>
              <RefreshCw className="h-[18px] w-[18px]" aria-hidden />
              Refresh
            </button>
            {canEdit ? (
              <button type="button" className={cn(btn.secondary, 'w-full !justify-start')} onClick={fromMore(() => openUpload())}>
                <Upload className="h-[18px] w-[18px]" aria-hidden />
                Upload statement
              </button>
            ) : null}
            {tab === 'transactions' && !firstVisit && showNotSeen ? (
              <button type="button" className={cn(btn.secondary, 'w-full !justify-start')} onClick={fromMore(() => setNotSeenOpen(true))}>
                <SearchX className="h-[18px] w-[18px]" aria-hidden />
                {notSeenLabel}
              </button>
            ) : null}
            {tab === 'transactions' && suggested.canAccept && suggested.count > 0 ? (
              <button type="button" className={cn(btn.secondary, 'w-full !justify-start')} onClick={fromMore(() => setAcceptKey((k) => k + 1))}>
                <Sparkles className="h-[18px] w-[18px]" aria-hidden />
                Accept all suggested ({suggested.count})
              </button>
            ) : null}
            {canEdit ? (
              <button
                type="button"
                className={cn(btn.secondary, 'w-full !justify-start')}
                onClick={fromMore(() => setAccountDialog({ editing: null }))}
              >
                <Plus className="h-[18px] w-[18px]" aria-hidden />
                Add account
              </button>
            ) : null}
          </div>
        </BcSheet>
      ) : null}

      {lineId ? (
        <LinePanel
          lineId={lineId}
          accounts={accounts}
          canEdit={canEdit}
          onClose={() => setLineId(null)}
          onChanged={refresh}
          nav={{
            openBill: (id) => {
              setLineId(null);
              setBillId(id);
            },
            openWeek: (week) => {
              setLineId(null);
              setFocusWeek(week);
              setTab('deposits');
            },
            openDriverWeek,
            goTo: (page) => onNavigate?.(page),
          }}
        />
      ) : null}
      {notSeenOpen ? (
        <NotSeenPanel
          accounts={accounts}
          canEdit={canEdit}
          onClose={() => setNotSeenOpen(false)}
          onChanged={refresh}
          onOpenLine={(id) => {
            setNotSeenOpen(false);
            setLineId(id);
          }}
          onOpenWeek={openDriverWeek}
        />
      ) : null}
      {billId ? (
        <ExpenseDetailPanel documentId={billId} writesEnabled={hubFlag.data?.enabled === true} onClose={() => setBillId(null)} onChanged={refresh} />
      ) : null}
      {upload ? (
        <UploadWizard
          accounts={accounts}
          initialAccountId={upload.accountId}
          onClose={() => setUpload(null)}
          onSaved={refresh}
          nav={resultsNav}
          onAddAccount={() => {
            setUpload(null);
            setAccountDialog({ editing: null });
          }}
        />
      ) : null}
      {accountDialog ? (
        <AccountDialog
          accounts={accounts}
          editing={accountDialog.editing}
          onClose={() => setAccountDialog(null)}
          onSaved={() => {
            setAccountDialog(null);
            void accountsQ.refetch();
          }}
        />
      ) : null}
    </div>
  );
}

function WaitBubble({ n }: { n: number }) {
  return (
    <span className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-[#fef3c7] px-1.5 text-[12px] font-bold tabular-nums text-[#b45309] dark:bg-amber-950/60 dark:text-amber-300">
      {n}
    </span>
  );
}

function FirstVisit({ canEdit, onAdd, onUpload }: { canEdit: boolean; onAdd: () => void; onUpload: () => void }) {
  const onPhone = usePhoneFrame() !== null;
  const steps = ['Add your accounts', 'Upload a statement', 'Review what Roam found'];
  return (
    <section className={cn(bc.card, 'px-6 py-12 text-center max-md:py-8')}>
      <span
        aria-hidden
        className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-[#e0e7ff] to-[#e0f2fe] text-[#4f46e5]"
      >
        <Landmark className="h-7 w-7" />
      </span>
      <h2 className={cn('mt-4', bc.h2)} style={headingFont}>
        See your fleet's bank payments in one place
      </h2>
      <p className={cn('mx-auto mt-2 max-w-[460px]', bc.text, bc.body)}>
        {onPhone ? 'Roam keeps only the payments for your fleet.' : 'Add your bank account and business cards, then upload a statement. Roam keeps only the payments for your fleet, never the file.'}
      </p>
      {canEdit ? (
        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
          <button type="button" className={btn.primary} onClick={onAdd}>
            <Plus className="h-[18px] w-[18px]" aria-hidden />
            Add account
          </button>
          <button type="button" className={btn.secondary} onClick={onUpload}>
            Upload statement
          </button>
        </div>
      ) : null}
      <ol className="mt-8 flex flex-col justify-center gap-4 sm:flex-row sm:gap-8">
        {steps.map((s, i) => (
          <li key={s} className={cn('flex items-center gap-2', bc.text, bc.ink)}>
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#e0e7ff] text-[13px] font-bold text-[#4338ca]">{i + 1}</span>
            {s}
          </li>
        ))}
      </ol>
    </section>
  );
}
