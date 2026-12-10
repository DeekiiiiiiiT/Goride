/**
 * Business Finance → Bank & Cards (page id `fleet-financials`, was "Bank Deposits").
 * docs/bank-and-cards-plan.md · Stitch "Roam Fleet Bank & Cards" (17 screens).
 * Tabs: Transactions · Deposits · Statements · Accounts.
 */
import React from 'react';
import { Landmark, Plus, RefreshCw, Upload } from 'lucide-react';
import { usePermissions } from '../../../hooks/usePermissions';
import { bf } from '../simple/bfUi';
import { periodFor, type SimplePeriod } from '../simple/DateFilter';
import { PeriodWeekDropdown } from '../../ui/PeriodWeekDropdown';
import { hub } from '../simple/hub/hubParts';
import { ExpenseDetailPanel } from '../simple/hub/ExpenseDetailPanel';
import { useExpenseHubFlag } from '../../../hooks/useExpenseHub';
import type { MoneyAccount } from '../../../services/bankCardsService';
import { useAccounts, useRefreshBankCards } from './bankCardsData';
import { TransactionsTab } from './TransactionsTab';
import { DepositsTab } from './DepositsTab';
import { StatementsTab } from './StatementsTab';
import { AccountDialog, AccountsTab } from './AccountsTab';
import { LinePanel } from './LinePanel';
import { UploadWizard } from './UploadWizard';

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
  onNavigate?: (page: string) => void;
}) {
  const { can } = usePermissions();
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
    if (!accounts.some((a) => a.isActive)) setAccountDialog({ editing: null });
    else setUpload({ accountId });
  };

  return (
    <div className={bf.page}>
      <main className={`${bf.main} pb-28 sm:pb-8`}>
        <section className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${bf.tone.indigo}`}>
              <Landmark className="w-6 h-6" aria-hidden />
            </div>
            <div>
              <h1 className={`${bf.h1} ${bf.text}`}>Bank &amp; Cards</h1>
              <p className={`${bf.body} ${bf.muted} mt-0.5`}>Every payment in and out of your bank account and business cards.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-start gap-3">
            {tab === 'transactions' && !firstVisit ? (
              // Same week/period picker as the rest of Roam Fleet; Custom range picks a whole month.
              <PeriodWeekDropdown
                selectedStart={period.from}
                selectedEnd={period.to}
                onSelect={(w) => pickPeriod({ preset: 'custom', from: w.startDate, to: w.endDate })}
                allowCustomRange
                menuAlign="end"
                placeholder="Select week period"
                buttonClassName="h-11 min-h-11 rounded-xl text-sm"
              />
            ) : null}
            <button type="button" className={`${bf.btn} h-11 px-4 rounded-xl`} onClick={refresh}>
              <RefreshCw className={`w-[18px] h-[18px] ${accountsQ.isFetching ? 'animate-spin' : ''}`} aria-hidden />
              <span>Refresh</span>
            </button>
            {canEdit ? (
              <button type="button" className={`${bf.btnPrimary} h-11 rounded-xl hidden sm:inline-flex`} onClick={() => openUpload()}>
                <Upload className="w-[18px] h-[18px]" aria-hidden />
                Upload statement
              </button>
            ) : null}
          </div>
        </section>

        <nav aria-label="Bank & Cards sections">
          <div className="sm:hidden grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#eceef0] dark:bg-[#1f1f2a]">
            {tabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => setTab(id)}
                className={`min-h-[44px] rounded-lg inline-flex items-center justify-center gap-1 text-[13px] font-medium ${
                  tab === id ? 'bg-[#ffffff] text-[#3525cd] shadow-sm dark:bg-[#16161f] dark:text-[#a5b4fc]' : bf.muted
                }`}
              >
                {label}
                {id === 'deposits' && waitingWeeks ? <span className={hub.amberBubble}>{waitingWeeks}</span> : null}
              </button>
            ))}
          </div>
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
                {id === 'deposits' && waitingWeeks ? <span className={hub.amberBubble}>{waitingWeeks}</span> : null}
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
              onUpload={openUpload}
              refreshKey={refreshKey}
            />
          )
        ) : null}
        {/* Kept mounted so the waiting-weeks bubble on the tab stays right. */}
        <div hidden={tab !== 'deposits'}>
          <DepositsTab
            canEdit={canEdit}
            initialWeekFrom={weekHint.from}
            initialWeekTo={weekHint.to}
            focusWeek={focusWeek}
            onWaitingCount={setWaitingWeeks}
          />
        </div>
        {tab === 'statements' ? <StatementsTab accounts={accounts} canEdit={canEdit} onUpload={() => openUpload()} /> : null}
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

      {canEdit ? (
        <button
          type="button"
          onClick={() => openUpload()}
          className="sm:hidden fixed right-4 bottom-6 z-40 inline-flex items-center gap-2 min-h-[56px] px-6 rounded-full bg-[#4f46e5] text-[#ffffff] text-[17px] font-semibold shadow-[0_8px_24px_rgba(79,70,229,0.35)]"
        >
          <Upload className="w-5 h-5" aria-hidden />
          Upload
        </button>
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
            goTo: (page) => onNavigate?.(page),
          }}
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

function FirstVisit({ canEdit, onAdd, onUpload }: { canEdit: boolean; onAdd: () => void; onUpload: () => void }) {
  const steps = ['Add your accounts', 'Upload a statement', 'Review what Roam found'];
  return (
    <section className={`${bf.card} px-6 py-12 text-center`}>
      <div className={`w-14 h-14 mx-auto rounded-2xl flex items-center justify-center ${bf.tone.indigo}`}>
        <Landmark className="w-7 h-7" aria-hidden />
      </div>
      <h2 className={`mt-4 text-[22px] leading-[30px] font-semibold ${bf.text}`}>See every payment in one place</h2>
      <p className={`mt-2 ${bf.body} ${bf.muted} max-w-[460px] mx-auto`}>
        Add your bank account and business cards, then upload a statement. Roam sorts every payment for you.
      </p>
      {canEdit ? (
        <div className="mt-6 flex flex-col sm:flex-row justify-center gap-3">
          <button type="button" className={bf.btnPrimary} onClick={onAdd}>
            <Plus className="w-[18px] h-[18px]" aria-hidden />
            Add account
          </button>
          <button type="button" className={bf.btn} onClick={onUpload}>
            Upload statement
          </button>
        </div>
      ) : null}
      <ol className="mt-8 flex flex-col sm:flex-row justify-center gap-4 sm:gap-8">
        {steps.map((s, i) => (
          <li key={s} className={`flex items-center gap-2 ${bf.body} ${bf.text}`}>
            <span className={`w-7 h-7 rounded-full flex items-center justify-center text-[13px] font-semibold ${bf.tone.indigo}`}>{i + 1}</span>
            {s}
          </li>
        ))}
      </ol>
    </section>
  );
}
