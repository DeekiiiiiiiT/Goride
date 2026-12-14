/**
 * Bank & Cards → Transactions (Stitch screens 1, 5, 17). Totals come from the database
 * (fleet.bank_cards_summary); the list is one page of 10 at a time.
 */
import React from 'react';
import { toast } from 'sonner';
import { ArrowDownLeft, ArrowUpRight, ChevronDown, ClipboardList, Search, Sparkles } from 'lucide-react';
import {
  bankCardsService,
  type LineStatus,
  type MoneyAccount,
  type StatementLine,
} from '../../../services/bankCardsService';
import { bf, dayLabel, jmd } from '../simple/bfUi';
import { HubDialog, ListError, Pill, RowsSkeleton, hub } from '../simple/hub/hubParts';
import type { SimplePeriod } from '../simple/DateFilter';
import { PAGE_SIZE, useLines, useSummary } from './bankCardsData';
import { LinePill, SignedMoney, accountKindLabel, accountShort, errText, lineHint, rowButtonLabel } from './bcParts';

type Filter = '' | LineStatus;

const FILTERS: Array<[Filter, string]> = [
  ['', 'All'],
  ['to_review', 'To review'],
  ['suggested', 'Suggested'],
  ['linked', 'Linked'],
  ['recorded', 'Recorded'],
  ['transfer', 'Transfers'],
  ['not_business', 'Not business'],
  ['income', 'Income'],
];

export function TransactionsTab({
  period,
  accounts,
  canEdit,
  canRecord,
  onOpenLine,
  onUpload,
  refreshKey,
}: {
  period: SimplePeriod;
  accounts: MoneyAccount[];
  canEdit: boolean;
  canRecord: boolean;
  onOpenLine: (id: string) => void;
  onUpload: (accountId?: string) => void;
  refreshKey: number;
}) {
  const [account, setAccount] = React.useState('');
  const [filter, setFilter] = React.useState<Filter>('');
  const [text, setText] = React.useState('');
  const [q, setQ] = React.useState('');
  const [page, setPage] = React.useState(0);
  const [acceptOpen, setAcceptOpen] = React.useState(false);
  // Ticked payments, kept across pages; cleared when the list changes.
  const [picked, setPicked] = React.useState<Map<string, StatementLine>>(new Map());
  React.useEffect(() => setPicked(new Map()), [period.from, period.to, account, filter, q]);

  React.useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  React.useEffect(() => setPage(0), [period.from, period.to, account, filter, q]);

  const summary = useSummary(period.from, period.to, account);
  const lines = useLines({ from: period.from, to: period.to, status: filter, account, q, page });
  React.useEffect(() => {
    if (refreshKey) {
      void summary.refetch();
      void lines.refetch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh on demand only
  }, [refreshKey]);

  const s = summary.data;
  const counts = s?.counts;
  const total = filter ? counts?.[filter] ?? 0 : s?.total ?? 0;
  const items = lines.data || [];
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const suggestedCount = counts?.suggested ?? 0;
  const togglePick = (line: StatementLine) =>
    setPicked((prev) => {
      const n = new Map(prev);
      if (n.has(line.id)) n.delete(line.id);
      else n.set(line.id, line);
      return n;
    });
  const pageAllPicked = items.length > 0 && items.every((l) => picked.has(l.id));
  const togglePage = () =>
    setPicked((prev) => {
      const n = new Map(prev);
      if (pageAllPicked) items.forEach((l) => n.delete(l.id));
      else items.forEach((l) => n.set(l.id, l));
      return n;
    });
  const afterBulk = () => {
    setPicked(new Map());
    void summary.refetch();
    void lines.refetch();
  };

  return (
    <div className="space-y-6">
      {/* Account strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" aria-label="Your accounts">
        {accounts
          .filter((a) => a.isActive)
          .map((a) => (
            <article key={a.id} className={`${bf.card} p-4 flex items-center justify-between gap-3`}>
              <div className="min-w-0">
                <p className={`text-[15px] font-semibold truncate ${bf.text}`}>{a.nickname}</p>
                <p className={`${bf.small} ${bf.muted}`}>
                  {accountKindLabel(a)}
                  {a.last4 ? ` · ••${a.last4}` : ''}
                </p>
                <p className={`${bf.small} ${bf.muted} mt-1`}>
                  {a.statementUpTo ? `Statement up to ${dayLabel(a.statementUpTo)}` : 'No statement yet'}
                </p>
              </div>
              {canEdit ? (
                <button type="button" className={`${bf.btn} shrink-0`} onClick={() => onUpload(a.id)}>
                  Upload
                </button>
              ) : null}
            </article>
          ))}
      </section>

      {/* Four cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        <Kpi
          tone="indigo"
          label="Money in"
          icon={<ArrowDownLeft className="w-5 h-5" aria-hidden />}
          value={s ? jmd(s.moneyIn) : null}
          hint={s ? `${s.payoutCount} platform payout${s.payoutCount === 1 ? '' : 's'}` : ''}
          loading={summary.isLoading}
          error={summary.isError}
          onRetry={() => void summary.refetch()}
        />
        <Kpi
          tone="red"
          label="Money out"
          icon={<ArrowUpRight className="w-5 h-5" aria-hidden />}
          value={s ? jmd(s.moneyOut) : null}
          hint={s ? `Spending on ${s.accountsWithSpending} account${s.accountsWithSpending === 1 ? '' : 's'}, transfers left out` : ''}
          loading={summary.isLoading}
          error={summary.isError}
          onRetry={() => void summary.refetch()}
        />
        <Kpi
          tone="amber"
          label="To review"
          icon={<ClipboardList className="w-5 h-5" aria-hidden />}
          value={counts ? String(counts.to_review) : null}
          hint={
            s
              ? `${jmd(s.toReviewAmount)} not in your books yet${
                  s.openAge?.over90
                    ? ` · ${s.openAge.over90} over 90 days old`
                    : s.openAge?.over60
                      ? ` · ${s.openAge.over60} over 60 days old`
                      : s.openAge?.over30
                        ? ` · ${s.openAge.over30} over 30 days old`
                        : ''
                }`
              : ''
          }
          loading={summary.isLoading}
          error={summary.isError}
          onRetry={() => void summary.refetch()}
        />
        <Kpi
          tone="primary"
          label="Suggested"
          icon={<Sparkles className="w-5 h-5" aria-hidden />}
          value={counts ? String(suggestedCount) : null}
          hint="Roam knows what these are"
          loading={summary.isLoading}
          error={summary.isError}
          onRetry={() => void summary.refetch()}
          action={
            canEdit && canRecord && suggestedCount > 0 ? (
              <button type="button" className={`${bf.btnPrimary} w-full mt-3`} onClick={() => setAcceptOpen(true)}>
                Accept all suggested
              </button>
            ) : null
          }
        />
      </section>

      {/* List */}
      <section className={`${bf.card} overflow-hidden`}>
        <div className={`px-4 sm:px-6 py-4 border-b ${bf.divider} space-y-3`}>
          <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Show">
            {FILTERS.map(([id, label]) => {
              const n = id ? counts?.[id] : s?.total;
              if (id === 'income' && !n) return null;
              return (
                <Pill key={id || 'all'} on={filter === id} onClick={() => setFilter(id)}>
                  {label}
                  {n != null ? <span className="ml-1.5 tabular-nums opacity-80">{n}</span> : null}
                </Pill>
              );
            })}
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative sm:w-[260px]">
              <label htmlFor="bc-account" className="sr-only">Account</label>
              <select id="bc-account" value={account} onChange={(e) => setAccount(e.target.value)} className={`${hub.input} appearance-none pr-10`}>
                <option value="">All accounts</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.nickname}</option>
                ))}
              </select>
              <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
            </div>
            <div className="relative flex-1">
              <Search className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] ${bf.muted}`} aria-hidden />
              <label htmlFor="bc-search" className="sr-only">Search payments</label>
              <input id="bc-search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search payments" className={`${hub.input} pl-11`} />
            </div>
          </div>
        </div>

        {lines.isLoading ? (
          <RowsSkeleton rows={5} />
        ) : lines.isError ? (
          <ListError message={errText(lines.error, "Couldn't load payments.")} onRetry={() => void lines.refetch()} />
        ) : items.length === 0 ? (
          <p className={`px-6 py-12 text-center ${bf.body} ${bf.muted}`}>
            {filter || q || account ? 'No payments match.' : 'No payments in these dates. Upload a statement to see them here.'}
          </p>
        ) : (
          <>
            {canEdit ? (
              <label className={`px-4 sm:px-6 py-2 border-b ${bf.divider} flex items-center gap-3 min-h-[44px] cursor-pointer ${bf.small} ${bf.muted}`}>
                <input type="checkbox" className="w-5 h-5 accent-[#4f46e5]" checked={pageAllPicked} onChange={togglePage} />
                Pick all on this page
              </label>
            ) : null}
            <ul className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
              {items.map((line) => (
                <LineRow
                  key={line.id}
                  line={line}
                  account={byId.get(line.accountId)}
                  onOpen={() => onOpenLine(line.id)}
                  picked={canEdit ? picked.has(line.id) : undefined}
                  onPick={() => togglePick(line)}
                />
              ))}
            </ul>
          </>
        )}

        {canEdit && picked.size > 0 ? (
          <BulkBar picked={[...picked.values()]} canRecord={canRecord} onClear={() => setPicked(new Map())} onDone={afterBulk} />
        ) : null}

        <div className={`px-4 sm:px-6 py-3 border-t ${bf.divider} flex items-center justify-between gap-3`}>
          <p className={`${bf.small} ${bf.muted}`}>
            {items.length ? `Showing ${page * PAGE_SIZE + 1}–${page * PAGE_SIZE + items.length}${q ? '' : ` of ${total}`}` : ''}
          </p>
          <div className="flex gap-2">
            <button type="button" className={bf.btn} disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
              Previous
            </button>
            <button type="button" className={bf.btn} disabled={items.length < PAGE_SIZE || (!q && (page + 1) * PAGE_SIZE >= total)} onClick={() => setPage((p) => p + 1)}>
              Next
            </button>
          </div>
        </div>
      </section>

      {acceptOpen ? (
        <AcceptAllDialog
          period={period}
          account={account}
          accounts={accounts}
          onClose={() => setAcceptOpen(false)}
          onDone={() => {
            setAcceptOpen(false);
            void summary.refetch();
            void lines.refetch();
          }}
        />
      ) : null}
    </div>
  );
}

function LineRow({
  line,
  account,
  onOpen,
  picked,
  onPick,
}: {
  line: StatementLine;
  account?: MoneyAccount;
  onOpen: () => void;
  /** undefined = no tick box (view only). */
  picked?: boolean;
  onPick: () => void;
}) {
  const hint = lineHint(line);
  const primary = line.status === 'to_review' || line.status === 'suggested';
  return (
    <li className={`px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center gap-3 ${picked ? 'bg-[#f3f2ff] dark:bg-[#1e1b4b]/40' : ''}`}>
      {picked !== undefined ? (
        <label className="hidden sm:flex items-center justify-center w-11 h-11 -ml-3 shrink-0 cursor-pointer">
          <input type="checkbox" className="w-5 h-5 accent-[#4f46e5]" checked={picked} onChange={onPick} aria-label={`Pick ${line.displayText}`} />
        </label>
      ) : null}
      <div className="flex-1 min-w-0 flex items-start gap-3">
        {picked !== undefined ? (
          <input type="checkbox" className="sm:hidden w-5 h-5 mt-0.5 accent-[#4f46e5] shrink-0" checked={picked} onChange={onPick} aria-label={`Pick ${line.displayText}`} />
        ) : null}
        <div className="min-w-0">
        <p className={`text-[15px] font-semibold truncate ${bf.text}`}>{line.displayText}</p>
        <p className={`${bf.small} ${bf.muted}`}>
          {dayLabel(line.postedOn)} · {accountShort(account)}
        </p>
        </div>
      </div>
      <div className="sm:w-[150px] sm:text-right text-[15px]">
        <SignedMoney amount={line.amount} />
      </div>
      <div className="sm:w-[220px] min-w-0 flex flex-col gap-1">
        <LinePill status={line.status} />
        {hint ? <p className={`${bf.small} ${bf.muted} truncate`}>{hint}</p> : null}
      </div>
      <button type="button" className={`${primary ? bf.btnPrimary : bf.btn} sm:w-[110px] shrink-0`} onClick={onOpen}>
        {rowButtonLabel(line)}
      </button>
    </li>
  );
}

function Kpi({
  tone,
  label,
  icon,
  value,
  hint,
  loading,
  error,
  onRetry,
  action,
}: {
  tone: 'indigo' | 'red' | 'amber' | 'primary';
  label: string;
  icon: React.ReactNode;
  value: string | null;
  hint: string;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  action?: React.ReactNode;
}) {
  const border = tone === 'amber' ? 'border-t-4 border-t-[#d97706]' : bf.topBorder[tone];
  const tile = tone === 'primary' ? bf.tone.blue : bf.tone[tone];
  return (
    <article className={`${bf.card} ${border} p-4 sm:p-6 flex flex-col justify-between`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className={`${bf.label} ${bf.muted}`}>{label}</p>
          {value != null ? <p className={`${bf.kpi} ${bf.text} mt-2`}>{value}</p> : null}
        </div>
        <div className={`w-10 h-10 rounded-full hidden sm:flex items-center justify-center shrink-0 ${tile}`}>{icon}</div>
      </div>
      {loading ? (
        <div className="space-y-2 mt-3" aria-hidden>
          <div className={`${bf.skeleton} h-8 w-28`} />
          <div className={`${bf.skeleton} h-3 w-36`} />
        </div>
      ) : error ? (
        <div className="mt-3">
          <p className={`${bf.small} ${bf.red}`}>Couldn't load.</p>
          <button type="button" className={`${bf.btn} mt-2`} onClick={onRetry}>Try again</button>
        </div>
      ) : (
        <>
          {hint ? <p className={`${bf.small} ${bf.muted} mt-3`}>{hint}</p> : null}
          {action}
        </>
      )}
    </article>
  );
}

/* ───────────────────────────── Accept all (screen 5) ───────────────────────────── */

function AcceptAllDialog({
  period,
  account,
  accounts,
  onClose,
  onDone,
}: {
  period: SimplePeriod;
  account: string;
  accounts: MoneyAccount[];
  onClose: () => void;
  onDone: () => void;
}) {
  const list = useLines({ from: period.from, to: period.to, status: 'suggested', account, page: 0, size: 100 });
  const [left, setLeft] = React.useState<Set<string>>(new Set());
  const [busy, setBusy] = React.useState(false);
  const items = list.data || [];
  const picked = items.filter((l) => !left.has(l.id));
  const bills = picked.filter((l) => l.suggestion?.type === 'record').length;
  const links = picked.length - bills;
  const sum = picked.reduce((t, l) => t + Math.abs(l.amount), 0);
  const byId = new Map(accounts.map((a) => [a.id, a]));

  const accept = async () => {
    setBusy(true);
    try {
      const r = await bankCardsService.acceptSuggested(picked.map((l) => l.id));
      if (r.done.length) toast.success(`${r.done.length} payment${r.done.length === 1 ? '' : 's'} done`);
      if (r.failed.length) toast.error(`${r.failed.length} could not be done: ${r.failed[0].error}`);
      onDone();
    } catch (e) {
      toast.error(errText(e, 'That did not work. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <HubDialog labelledBy="bc-accept-title" onClose={onClose} busy={busy} width="max-w-[720px]">
      <h2 id="bc-accept-title" className={`${bf.h2} ${bf.text}`}>Accept all suggested</h2>
      <p className={`${bf.body} ${bf.muted} mt-2`}>
        {bills} paid bill{bills === 1 ? '' : 's'} will be added to Expense Hub and {links} payment{links === 1 ? '' : 's'} linked. Leave out any you're not sure about.
      </p>
      <div className={`mt-5 border ${bf.divider} rounded-xl max-h-[50vh] overflow-y-auto`}>
        {list.isLoading ? (
          <RowsSkeleton rows={4} />
        ) : list.isError ? (
          <ListError message="Couldn't load the suggestions." onRetry={() => void list.refetch()} />
        ) : (
          <ul className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
            {items.map((l) => {
              const out = left.has(l.id);
              return (
                <li key={l.id} className={`px-4 py-3 flex items-center gap-3 ${out ? 'opacity-50' : ''}`}>
                  <div className="flex-1 min-w-0">
                    <p className={`text-[14px] font-semibold truncate ${bf.text} ${out ? 'line-through' : ''}`}>{l.displayText}</p>
                    <p className={`${bf.small} ${bf.muted} truncate`}>
                      {dayLabel(l.postedOn)} · {accountShort(byId.get(l.accountId))} · {l.suggestion?.type === 'record' ? `Record: ${lineHint(l)}` : `Link: ${lineHint(l)}`}
                    </p>
                  </div>
                  <SignedMoney amount={l.amount} className="text-[14px]" />
                  <button
                    type="button"
                    className={`${bf.btn} shrink-0`}
                    onClick={() =>
                      setLeft((prev) => {
                        const n = new Set(prev);
                        if (n.has(l.id)) n.delete(l.id);
                        else n.add(l.id);
                        return n;
                      })
                    }
                  >
                    {out ? 'Put back' : 'Leave out'}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
        <p className={`${bf.body} ${bf.text}`}>
          Total <strong className="tabular-nums">{jmd(sum, true)}</strong>
        </p>
        <div className="flex flex-col-reverse sm:flex-row gap-3">
          <button type="button" className={bf.btn} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className={bf.btnPrimary} disabled={busy || picked.length === 0} onClick={() => void accept()}>
            Accept {picked.length}
          </button>
        </div>
      </div>
    </HubDialog>
  );
}

/* ───────────────────────────── Bulk actions ───────────────────────────── */

const isOpen = (l: StatementLine) => l.status === 'to_review' || l.status === 'suggested';

/** Runs one action per payment, one after another, and says how many worked. */
async function runEach(lines: StatementLine[], fn: (l: StatementLine) => Promise<unknown>, doneWord: string) {
  let done = 0;
  const failed: string[] = [];
  for (const l of lines) {
    try {
      await fn(l);
      done += 1;
    } catch (e) {
      failed.push(`${l.displayText}: ${errText(e, 'did not work')}`);
    }
  }
  if (done) toast.success(`${done} payment${done === 1 ? '' : 's'} ${doneWord}`);
  if (failed.length) toast.error(`${failed.length} could not be done. ${failed[0]}`);
}

function BulkBar({
  picked,
  canRecord,
  onClear,
  onDone,
}: {
  picked: StatementLine[];
  canRecord: boolean;
  onClear: () => void;
  onDone: () => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const [askReason, setAskReason] = React.useState(false);
  const open = picked.filter(isOpen);
  const moneyIn = open.filter((l) => l.amount > 0);
  const gas = open.filter((l) => l.looksLikeGasTopup);
  const suggested = picked.filter((l) => l.status === 'suggested');
  const settled = picked.filter((l) => !isOpen(l));
  const left = picked.length - open.length;

  const go = async (lines: StatementLine[], fn: (l: StatementLine) => Promise<unknown>, word: string) => {
    setBusy(true);
    try {
      await runEach(lines, fn, word);
    } finally {
      setBusy(false);
      onDone();
    }
  };

  const accept = async () => {
    setBusy(true);
    try {
      const r = await bankCardsService.acceptSuggested(suggested.map((l) => l.id));
      if (r.done.length) toast.success(`${r.done.length} payment${r.done.length === 1 ? '' : 's'} done`);
      if (r.failed.length) toast.error(`${r.failed.length} could not be done: ${r.failed[0].error}`);
    } catch (e) {
      toast.error(errText(e, 'That did not work. Try again.'));
    } finally {
      setBusy(false);
      onDone();
    }
  };

  return (
    <div
      // Pinned to the bottom of the screen (no transform, so the reason dialog still covers the page).
      className={`fixed z-40 left-4 right-4 bottom-20 sm:bottom-6 mx-auto max-w-[1040px] px-4 sm:px-6 py-3 rounded-xl border ${bf.divider} bg-[#ffffff] dark:bg-[#16161f] shadow-[0_8px_24px_rgba(0,0,0,0.12)] flex flex-col lg:flex-row lg:items-center gap-3`}
      role="region"
      aria-label="Picked payments"
    >
      <p className={`${bf.body} ${bf.text} font-semibold shrink-0`}>
        {picked.length} picked
        {left ? <span className={`${bf.small} ${bf.muted} font-normal`}> · {left} already sorted</span> : null}
      </p>
      <div className="flex flex-wrap gap-2 lg:ml-auto">
        {suggested.length && canRecord ? (
          <button type="button" className={bf.btnPrimary} disabled={busy} onClick={() => void accept()}>
            Accept suggestion ({suggested.length})
          </button>
        ) : null}
        {gas.length ? (
          <button
            type="button"
            className={bf.btn}
            disabled={busy}
            onClick={() => void go(gas, (l) => bankCardsService.gasTopup(l.id), 'saved as gas card top-ups')}
          >
            Gas card top-up ({gas.length})
          </button>
        ) : null}
        <button type="button" className={bf.btn} disabled={busy || !open.length} onClick={() => setAskReason(true)}>
          Not business ({open.length})
        </button>
        <button
          type="button"
          className={bf.btn}
          disabled={busy || !moneyIn.length}
          onClick={() => void go(moneyIn, (l) => bankCardsService.income(l.id), 'marked as business income')}
        >
          Business income ({moneyIn.length})
        </button>
        {settled.length ? (
          <button
            type="button"
            className={bf.btn}
            disabled={busy}
            onClick={() => void go(settled, (l) => bankCardsService.restore(l.id), 'sent back to To review')}
          >
            Back to To review ({settled.length})
          </button>
        ) : null}
        <button type="button" className={bf.btn} disabled={busy} onClick={onClear}>
          Clear
        </button>
      </div>

      {askReason ? (
        <ReasonDialog
          count={open.length}
          busy={busy}
          onClose={() => setAskReason(false)}
          onSave={(reason) => {
            setAskReason(false);
            void go(open, (l) => bankCardsService.ignore(l.id, reason), 'marked not business');
          }}
        />
      ) : null}
    </div>
  );
}

function ReasonDialog({
  count,
  busy,
  onClose,
  onSave,
}: {
  count: number;
  busy: boolean;
  onClose: () => void;
  onSave: (reason: string) => void;
}) {
  const [reason, setReason] = React.useState('');
  const ok = reason.trim().length >= 3;
  return (
    <HubDialog labelledBy="bc-bulk-reason" onClose={onClose} busy={busy}>
      <h2 id="bc-bulk-reason" className={`${bf.h2} ${bf.text}`}>
        {count} payment{count === 1 ? '' : 's'} not business
      </h2>
      <p className={`${bf.body} ${bf.muted} mt-2`}>They stay out of your books. Say why once, for all of them.</p>
      <label htmlFor="bc-bulk-reason-input" className={`block mt-5 ${bf.label} ${bf.text}`}>Why</label>
      <input
        id="bc-bulk-reason-input"
        autoFocus
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && ok && onSave(reason.trim())}
        placeholder="e.g. personal transfer"
        className={`${hub.input} mt-2`}
      />
      <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        <button type="button" className={bf.btn} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={bf.btnPrimary} disabled={busy || !ok} onClick={() => onSave(reason.trim())}>
          Mark {count} not business
        </button>
      </div>
    </HubDialog>
  );
}
