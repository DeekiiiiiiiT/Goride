/**
 * Bank & Cards → Transactions (Stitch phone screens 13, 14, 41, 42, 63). Totals come from the database
 * (fleet.bank_cards_summary); the list is one page of 10 at a time.
 * Phone: account cards slide sideways, 3 number cards, search + Filters sheet, payment cards,
 * picking behind "Select" with a bulk bar above the bottom bar. Desktop keeps its rows with tick boxes.
 */
import React from 'react';
import { toast } from 'sonner';
import { ArrowDownLeft, ArrowUpRight, Check, ClipboardList, Search, SlidersHorizontal, Sparkles, X, ListChecks, SearchX } from 'lucide-react';
import {
  bankCardsService,
  type LineStatus,
  type MoneyAccount,
  type StatementLine,
} from '../../../services/bankCardsService';
import { cn } from '../../ui/utils';
import { dayLabel, rangeLabel } from '../simple/bfUi';
import { jd } from '../bfLook';
import { TapCheckbox } from '../../fleet-financials/settlements/settlementsLook';
import type { SimplePeriod } from '../simple/DateFilter';
import { PAGE_SIZE, useLines, useSummary } from './bankCardsData';
import { LinePill, ONE_BY_ONE, SignedMoney, accountKindLabel, accountShort, errText, lineHint, needsOwnLook, rowButtonLabel } from './bcParts';
import { BcSheet, BcStep, InfoPanel, LoadError, NumberCard, SelectBox, SkeletonRows, bc, btn, inputCls, labelCls, rowBtn } from './bcLook';
import { BarIcon, NotOnPhone, OnPhone, PhoneActions, PhoneAlert, PhoneFooter, PhoneSearch, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
import { PhoneRow, PhoneRowCard } from '../PhoneRow';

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
  onSelectingChange,
  onSuggested,
  acceptKey = 0,
  notSeen = null,
}: {
  period: SimplePeriod;
  accounts: MoneyAccount[];
  canEdit: boolean;
  canRecord: boolean;
  onOpenLine: (id: string) => void;
  onUpload: (accountId?: string) => void;
  refreshKey: number;
  /** Phone: true while picking payments (the page hides its Upload pill). */
  onSelectingChange?: (selecting: boolean) => void;
  /** How many suggested payments there are, for the phone ⋯ sheet. */
  onSuggested?: (s: { count: number; canAccept: boolean }) => void;
  /** Bumped by the phone ⋯ sheet's "Accept all suggested". */
  acceptKey?: number;
  /** Driver payments no statement shows (F9): null when there is nothing to look at. */
  notSeen?: { label: string; count: number; open: () => void } | null;
}) {
  const onPhone = usePhoneFrame() !== null;
  const [account, setAccount] = React.useState('');
  const [filter, setFilter] = React.useState<Filter>('');
  const [text, setText] = React.useState('');
  const [q, setQ] = React.useState('');
  const [page, setPage] = React.useState(0);
  const [acceptOpen, setAcceptOpen] = React.useState(false);
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  /** Phone only: tick boxes show after "Select" (desktop always shows them). */
  const [selectMode, setSelectMode] = React.useState(false);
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
  const canAccept = canEdit && canRecord;

  React.useEffect(() => {
    onSuggested?.({ count: suggestedCount, canAccept });
  }, [suggestedCount, canAccept, onSuggested]);
  React.useEffect(() => {
    if (acceptKey > 0 && canAccept) setAcceptOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open once per request from the ⋯ sheet
  }, [acceptKey]);
  React.useEffect(() => {
    onSelectingChange?.(selectMode || picked.size > 0);
  }, [selectMode, picked.size, onSelectingChange]);
  React.useEffect(() => () => onSelectingChange?.(false), [onSelectingChange]);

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
    setSelectMode(false);
    void summary.refetch();
    void lines.refetch();
  };
  const clearAll = () => {
    setFilter('');
    setAccount('');
    setText('');
  };
  const filtersOn = Boolean(filter || account);
  const waitedLong = s?.openAge?.over90 ? [s.openAge.over90, 90] : s?.openAge?.over60 ? [s.openAge.over60, 60] : s?.openAge?.over30 ? [s.openAge.over30, 30] : null;
  const showing = (id: Filter) => () => setFilter((f) => (f === id ? '' : id));
  const failed = summary.isError && !s;
  const num = (text: string) => (s ? text : failed ? 'Try again' : '…');
  const again = failed ? () => void summary.refetch() : undefined;

  return (
    <div className="space-y-6">
      {/* On a bigger screen these two are the To review card and a filter in the row. */}
      <OnPhone>
      {waitedLong ? (
        <PhoneAlert
          id="bank-old-payments"
          tone="warning"
          title={`${waitedLong[0]} payment${waitedLong[0] === 1 ? '' : 's'} to review ${waitedLong[0] === 1 ? 'is' : 'are'} over ${waitedLong[1]} days old`}
          actionLabel="Show payments to review"
          onAction={() => setFilter('to_review')}
        />
      ) : null}
      {notSeen?.count ? (
        <PhoneAlert
          id="bank-not-seen"
          tone="warning"
          title={`${notSeen.count} driver payment${notSeen.count === 1 ? '' : 's'} not seen in the bank`}
          actionLabel="Show them"
          onAction={notSeen.open}
        />
      ) : null}
      </OnPhone>
      {/* Account cards: slide sideways on a tablet, a grid on desktop. On a phone they are the Accounts tab. */}
      <NotOnPhone>
      <section
        className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:-mx-8 sm:px-8 lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-4 lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden"
        aria-label="Your accounts"
      >
        {accounts
          .filter((a) => a.isActive)
          .map((a) => (
            <article key={a.id} className={cn(bc.card, 'flex w-[260px] shrink-0 flex-col gap-3 p-4 lg:w-auto lg:flex-row lg:items-center lg:justify-between')}>
              <div className="min-w-0">
                <p className={cn('truncate text-[15px] font-semibold', bc.ink)}>{a.nickname}</p>
                <p className={cn(bc.small, bc.muted)}>
                  {accountKindLabel(a)}
                  {a.last4 ? ` · ••${a.last4}` : ''}
                </p>
                <p className={cn(bc.small, bc.muted, 'mt-1')}>
                  {a.statementUpTo ? `Statement up to ${dayLabel(a.statementUpTo)}` : 'No statement yet'}
                </p>
              </div>
              {canEdit ? (
                <button type="button" className={cn(btn.secondary, '!h-11 w-full shrink-0 !text-[14px] lg:w-auto')} onClick={() => onUpload(a.id)}>
                  Upload
                </button>
              ) : null}
            </article>
          ))}
      </section>
      </NotOnPhone>

      {/* Number cards: one slim card on a phone, 3 on a tablet, 4 on desktop (Suggested + Accept all; elsewhere that's in the ⋯ sheet). */}
      <PhoneStats
        items={[
          { label: 'Money in', value: num(jd(s?.moneyIn ?? 0)), onClick: again },
          { label: 'Money out', value: num(jd(s?.moneyOut ?? 0)), onClick: again },
          { label: counts?.to_review ? `To review · ${counts.to_review}` : 'To review', value: num(jd(s?.toReviewAmount ?? 0)), tone: counts?.to_review ? 'warn' : undefined, active: filter === 'to_review', onClick: again ?? showing('to_review') },
          { label: 'Suggested', value: num(String(suggestedCount)), tone: suggestedCount ? 'brand' : undefined, active: filter === 'suggested', onClick: again ?? showing('suggested') },
        ]}
      >
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-4 lg:gap-6">
        <NumberCard
          edge="indigo"
          label="Money in"
          icon={<ArrowDownLeft className="h-5 w-5" />}
          value={s ? jd(s.moneyIn) : null}
          loading={summary.isLoading}
          error={summary.isError}
          onRetry={() => void summary.refetch()}
        />
        <NumberCard
          edge="rose"
          label="Money out"
          icon={<ArrowUpRight className="h-5 w-5" />}
          value={s ? jd(s.moneyOut) : null}
          loading={summary.isLoading}
          error={summary.isError}
          onRetry={() => void summary.refetch()}
        />
        <NumberCard
          edge="amber"
          label="To review"
          icon={<ClipboardList className="h-5 w-5" />}
          value={counts ? String(counts.to_review) : null}
          valueClass={bc.indigo}
          hint={
            s
              ? `${jd(s.toReviewAmount)} not in your books${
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
        <NumberCard
          className="hidden lg:flex"
          edge="sky"
          label="Suggested"
          icon={<Sparkles className="h-5 w-5" />}
          value={counts ? String(suggestedCount) : null}
          loading={summary.isLoading}
          error={summary.isError}
          onRetry={() => void summary.refetch()}
          action={
            canAccept && suggestedCount > 0 ? (
              <button type="button" className={cn(rowBtn.soft, 'mt-3 w-full')} onClick={() => setAcceptOpen(true)}>
                Accept all suggested
              </button>
            ) : null
          }
        />
      </section>
      </PhoneStats>

      {/* List: loose cards on a phone, one card with rows on desktop. */}
      <section className={cn('space-y-3 lg:space-y-0 lg:overflow-hidden', 'lg:rounded-[24px] lg:border lg:border-[#eef0f6] lg:bg-white lg:shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] lg:dark:border-slate-800 lg:dark:bg-slate-900')}>
        <div className={cn('space-y-3 max-md:hidden lg:border-b lg:px-6 lg:py-4', bc.line)}>
          <div className="flex gap-2 max-md:hidden lg:gap-3">
            <div className="hidden lg:block lg:w-[260px]">
              <label htmlFor="bc-account" className="sr-only">Account</label>
              <SelectBox id="bc-account" value={account} onChange={(e) => setAccount(e.target.value)}>
                <option value="">All accounts</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.nickname}</option>
                ))}
              </SelectBox>
            </div>
            <PhoneSearch value={text} onChange={setText} label="Search payments">
            <div className="relative min-w-0 flex-1">
              <Search className={cn('absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2', bc.muted)} aria-hidden />
              <label htmlFor="bc-search" className="sr-only">Search payments</label>
              <input id="bc-search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search payments" className={cn(inputCls, 'pl-11')} />
            </div>
            </PhoneSearch>
            <PhoneActions>
              <BarIcon label={filtersOn ? 'Filters (on)' : 'Filters'} icon={SlidersHorizontal} dot={filtersOn} aria-haspopup="dialog" onClick={() => setFiltersOpen(true)} />
              {canEdit ? (
                <BarIcon
                  label={selectMode ? 'Cancel select' : 'Select'}
                  icon={selectMode ? X : ListChecks}
                  active={selectMode}
                  aria-pressed={selectMode}
                  onClick={() => {
                    if (selectMode) setPicked(new Map());
                    setSelectMode((v) => !v);
                  }}
                />
              ) : null}
            </PhoneActions>
            <button
              type="button"
              aria-label={filtersOn ? 'Filters (on)' : 'Filters'}
              onClick={() => setFiltersOpen(true)}
              className={cn(btn.secondary, 'relative !w-[52px] shrink-0 !px-0 lg:hidden')}
            >
              <SlidersHorizontal className="h-5 w-5" aria-hidden />
              {filtersOn ? <span aria-hidden className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-[#4f46e5]" /> : null}
            </button>
            {canEdit ? (
              <button
                type="button"
                aria-pressed={selectMode}
                onClick={() => {
                  if (selectMode) setPicked(new Map());
                  setSelectMode((v) => !v);
                }}
                className={cn(btn.secondary, 'shrink-0 !px-4 lg:hidden')}
              >
                {selectMode ? 'Cancel' : 'Select'}
              </button>
            ) : null}
          </div>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:-mx-8 sm:px-8 lg:mx-0 lg:px-0 [&::-webkit-scrollbar]:hidden" role="group" aria-label="Show">
            {FILTERS.map(([id, label]) => {
              const n = id ? counts?.[id] : s?.total;
              if (id === 'income' && !n) return null;
              const on = filter === id;
              return (
                <button
                  key={id || 'all'}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFilter(id)}
                  className={cn(
                    'inline-flex min-h-[44px] shrink-0 items-center rounded-full px-4 text-[14px] font-semibold transition active:scale-95',
                    on
                      ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
                      : 'border border-[#e2e8f0] bg-white text-[#475569] hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                  )}
                >
                  {label}
                  {n != null ? <span className="ml-1.5 tabular-nums opacity-80">{n}</span> : null}
                </button>
              );
            })}
            {notSeen ? (
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={notSeen.open}
                data-testid="bc-not-seen-open"
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#fde68a] bg-[#fffbeb] px-4 text-[14px] font-semibold text-[#92400e] transition hover:bg-[#fef3c7] active:scale-95 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
              >
                <SearchX className="h-4 w-4" aria-hidden />
                Not seen in the bank
                {notSeen.count ? <span className="ml-0.5 tabular-nums opacity-80">{notSeen.count}</span> : null}
              </button>
            ) : null}
          </div>
        </div>

        {lines.isLoading ? (
          <div className={cn(bc.card, 'lg:rounded-none lg:border-0 lg:shadow-none')}>
            <SkeletonRows rows={5} label="Loading payments…" />
          </div>
        ) : lines.isError ? (
          <div className={cn(bc.card, 'lg:rounded-none lg:border-0 lg:shadow-none')}>
            <LoadError message={errText(lines.error, "Couldn't load payments.")} onRetry={() => void lines.refetch()} />
          </div>
        ) : items.length === 0 ? (
          <div className={cn(bc.card, 'flex flex-col items-center gap-3 px-6 py-12 text-center lg:rounded-none lg:border-0 lg:shadow-none')}>
            <p className={cn(bc.text, bc.body)}>
              {filter || q || account ? 'No payments match.' : 'No payments in these dates. Upload a statement to see them here.'}
            </p>
            {filter || text || account ? (
              <button type="button" className={btn.secondary} onClick={clearAll}>
                Clear search and filters
              </button>
            ) : null}
          </div>
        ) : (
          <>
            {canEdit ? (
              <label
                className={cn(
                  'flex min-h-[44px] cursor-pointer items-center gap-3 px-1 lg:border-b lg:px-6 lg:py-2',
                  bc.line,
                  bc.small,
                  bc.muted,
                  !selectMode && 'max-lg:hidden',
                )}
              >
                <input type="checkbox" className="h-5 w-5 accent-[#4f46e5]" checked={pageAllPicked} onChange={togglePage} />
                Pick all on this page
              </label>
            ) : null}
            {onPhone ? (
              <PhoneRowCard>
                {items.map((line) => (
                  <div key={line.id} className={cn('flex items-center', picked.has(line.id) && 'bg-[#eef2ff]')}>
                    {canEdit && selectMode ? (
                      <TapCheckbox checked={picked.has(line.id)} onCheckedChange={() => togglePick(line)} aria-label={`Pick ${line.displayText}`} className="-mr-2 ml-1" />
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <PhoneRow
                        title={line.displayText}
                        sub={[dayLabel(line.postedOn), accountShort(byId.get(line.accountId)), lineHint(line)].filter(Boolean).join(' · ')}
                        value={<SignedMoney amount={line.amount} />}
                        under={<LinePill status={line.status} />}
                        openLabel={`Open ${line.displayText}`}
                        onOpen={() => onOpenLine(line.id)}
                      />
                    </div>
                  </div>
                ))}
              </PhoneRowCard>
            ) : (
            <ul className="space-y-3 lg:space-y-0 lg:divide-y lg:divide-[#f0f2f8] lg:dark:divide-slate-800">
              {items.map((line) => (
                <LineRow
                  key={line.id}
                  line={line}
                  account={byId.get(line.accountId)}
                  onOpen={() => onOpenLine(line.id)}
                  picked={canEdit ? picked.has(line.id) : undefined}
                  phoneTicks={selectMode}
                  onPick={() => togglePick(line)}
                />
              ))}
            </ul>
            )}
          </>
        )}

        {canEdit && picked.size > 0 ? (
          <BulkBar picked={[...picked.values()]} canRecord={canRecord} onClear={() => setPicked(new Map())} onDone={afterBulk} />
        ) : null}

        <div className={cn('flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between lg:border-t lg:px-6 lg:py-3', bc.line, page === 0 && items.length < PAGE_SIZE && 'max-md:hidden')}>
          <p className={cn(bc.small, bc.muted)}>
            {items.length ? `Showing ${page * PAGE_SIZE + 1}–${page * PAGE_SIZE + items.length}${q ? '' : ` of ${total}`}` : ''}
          </p>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <button type="button" className={rowBtn.secondary} disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
              Previous
            </button>
            <button
              type="button"
              className={rowBtn.secondary}
              disabled={items.length < PAGE_SIZE || (!q && (page + 1) * PAGE_SIZE >= total)}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
        {/* Room so the bulk bar never covers the last payment or the pager on a phone. */}
        {canEdit && picked.size > 0 ? <div aria-hidden className="h-52 max-md:hidden lg:h-20" /> : null}
      </section>

      {filtersOpen ? (
        <FiltersSheet
          period={period}
          accounts={accounts}
          filter={filter}
          account={account}
          counts={counts}
          all={s?.total}
          onClose={() => setFiltersOpen(false)}
          onApply={(f, a) => {
            setFilter(f);
            setAccount(a);
            setFiltersOpen(false);
          }}
        />
      ) : null}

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
  phoneTicks,
  onPick,
}: {
  line: StatementLine;
  account?: MoneyAccount;
  onOpen: () => void;
  /** undefined = no tick box (view only). */
  picked?: boolean;
  /** Phone: tick boxes show only in Select mode. */
  phoneTicks: boolean;
  onPick: () => void;
}) {
  const hint = lineHint(line);
  const open = line.status === 'to_review' || line.status === 'suggested';
  return (
    <li
      className={cn(
        bc.card,
        'flex items-start gap-2 p-4 lg:items-center lg:rounded-none lg:border-0 lg:bg-transparent lg:px-6 lg:py-4 lg:shadow-none lg:dark:bg-transparent',
        picked && 'ring-2 ring-[#4f46e5]/40 lg:bg-[#f5f6fe] lg:ring-0 lg:dark:bg-indigo-950/30',
      )}
    >
      {picked !== undefined ? (
        <TapCheckbox
          checked={picked}
          onCheckedChange={onPick}
          aria-label={`Pick ${line.displayText}`}
          className={cn('-ml-2 -mt-2 lg:-ml-3 lg:mt-0', !phoneTicks && 'max-lg:hidden')}
        />
      ) : null}
      <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-3 lg:flex lg:items-center lg:gap-3">
        <div className="min-w-0 lg:flex-1">
          <p className={cn('line-clamp-2 text-[16px] font-semibold leading-6 lg:truncate lg:text-[15px]', bc.ink)}>{line.displayText}</p>
          <p className={cn(bc.small, bc.muted, 'mt-0.5')}>
            {dayLabel(line.postedOn)} · {accountShort(account)}
          </p>
        </div>
        <div className="text-right text-[16px] lg:w-[150px] lg:text-[15px]">
          <SignedMoney amount={line.amount} />
        </div>
        <div className="flex min-w-0 flex-col items-start gap-1.5 self-end lg:w-[220px] lg:self-auto">
          <LinePill status={line.status} />
          {hint ? <p className={cn(bc.small, bc.muted, 'max-w-full truncate')}>{hint}</p> : null}
        </div>
        <button type="button" className={cn(open ? rowBtn.soft : rowBtn.secondary, 'self-end lg:w-[110px] lg:self-auto')} onClick={onOpen}>
          {rowButtonLabel(line)}
        </button>
      </div>
    </li>
  );
}

/* ───────────────────────────── Filters (phone bottom sheet) ───────────────────────────── */

function FiltersSheet({
  period,
  accounts,
  filter,
  account,
  counts,
  all,
  onClose,
  onApply,
}: {
  period: SimplePeriod;
  accounts: MoneyAccount[];
  filter: Filter;
  account: string;
  counts?: Partial<Record<LineStatus, number>>;
  all?: number;
  onClose: () => void;
  onApply: (filter: Filter, account: string) => void;
}) {
  const [f, setF] = React.useState<Filter>(filter);
  const [a, setA] = React.useState(account);
  return (
    <BcSheet
      onClose={onClose}
      title="Filters"
      testId="bc-filters-sheet"
      footer={
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            className={btn.secondary}
            onClick={() => {
              setF('');
              setA('');
            }}
          >
            Reset filters
          </button>
          <button type="button" className={btn.primary} onClick={() => onApply(f, a)}>
            Show payments
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        <div>
          <p className={labelCls}>Show</p>
          <div role="radiogroup" aria-label="Show" className={cn(bc.panel, 'p-1.5')}>
            {FILTERS.map(([id, label]) => {
              const n = id ? counts?.[id] : all;
              if (id === 'income' && !n) return null;
              const on = f === id;
              return (
                <button
                  key={id || 'all'}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setF(id)}
                  className={cn(
                    'flex min-h-[52px] w-full items-center justify-between rounded-xl px-4 text-left text-[16px]',
                    on ? 'bg-white font-semibold shadow-sm dark:bg-slate-900' : '',
                    bc.ink,
                  )}
                >
                  <span>
                    {label}
                    {n != null && id ? <span className="ml-1.5 tabular-nums">{n}</span> : null}
                  </span>
                  {on ? <Check className="h-5 w-5 text-[#4f46e5]" aria-hidden /> : null}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <label htmlFor="bc-account-sheet" className={labelCls}>Account</label>
          <SelectBox id="bc-account-sheet" value={a} onChange={(e) => setA(e.target.value)}>
            <option value="">All accounts</option>
            {accounts.map((x) => (
              <option key={x.id} value={x.id}>{x.nickname}</option>
            ))}
          </SelectBox>
        </div>
        <div>
          <p className={labelCls}>Period</p>
          <p className={cn(bc.text, bc.body)}>
            {rangeLabel(period.from, period.to)}. Change the dates with the date button at the top of the page.
          </p>
        </div>
      </div>
    </BcSheet>
  );
}

/* ───────────────────────────── Accept all (screen 41) ───────────────────────────── */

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
  const all = list.data || [];
  const items = all.filter((l) => !needsOwnLook(l));
  const alone = all.length - items.length;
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
    <BcStep
      title="Accept all suggested"
      titleId="bc-accept-title"
      subtitle={items.length === 0 ? undefined : `${bills} paid bill${bills === 1 ? '' : 's'} will be added to Expense Hub and ${links} payment${links === 1 ? '' : 's'} linked. Leave out any you're not sure about.`}
      onClose={onClose}
      locked={busy}
      size="lg"
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>{list.isSuccess && items.length === 0 ? 'Close' : 'Cancel'}</button>
          {list.isSuccess && items.length === 0 ? null : (
            <button type="button" className={btn.primary} disabled={busy || picked.length === 0} onClick={() => void accept()}>
              {busy ? 'Saving…' : `Accept ${picked.length}`}
            </button>
          )}
        </>
      }
    >
      {list.isLoading ? (
        <SkeletonRows rows={3} label="Loading suggestions…" />
      ) : list.isError ? (
        <LoadError message="Couldn't load the suggestions." onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <p className={cn(bc.text, bc.body)} data-testid="bc-accept-none">
          {alone ? `${alone} driver payment${alone === 1 ? '' : 's'} suggested. ${ONE_BY_ONE}` : 'Nothing is suggested in these dates.'}
        </p>
      ) : (
        <>
          {alone ? (
            <InfoPanel className="mb-4" testId="bc-accept-alone">
              {alone} driver payment{alone === 1 ? ' is' : 's are'} left out. {ONE_BY_ONE}
            </InfoPanel>
          ) : null}
          <ul className="space-y-3">
            {items.map((l) => {
              const out = left.has(l.id);
              return (
                <li key={l.id} className={cn(bc.card, 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center', out && 'opacity-50')}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <p className={cn('text-[16px] font-semibold', bc.ink, out && 'line-through')}>{l.displayText}</p>
                      <SignedMoney amount={l.amount} className="text-[15px]" />
                    </div>
                    <p className={cn(bc.small, bc.muted, 'mt-0.5')}>
                      {dayLabel(l.postedOn)} · {accountShort(byId.get(l.accountId))} ·{' '}
                      {l.suggestion?.type === 'record' ? `Record: ${lineHint(l)}` : `Link: ${lineHint(l)}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={cn(rowBtn.secondary, 'shrink-0 self-end sm:self-auto')}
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
          <p className={cn('mt-4 flex items-center justify-between', bc.text, bc.ink)}>
            <span className="font-semibold">Total</span>
            <strong className="tabular-nums">{jd(sum)}</strong>
          </p>
        </>
      )}
    </BcStep>
  );
}

/* ───────────────────────────── Bulk actions (screen 14) ───────────────────────────── */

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
  const suggested = picked.filter((l) => l.status === 'suggested' && !needsOwnLook(l));
  const alone = picked.some((l) => l.status === 'suggested' && needsOwnLook(l));
  const settled = picked.filter((l) => !isOpen(l));
  const left = picked.length - open.length;
  const barBtn = cn(btn.secondary, '!px-4 !text-[14px] lg:!h-11');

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
    <PhoneFooter>
    <div
      // Tablet and desktop: pinned to the bottom (no transform, so the reason pop-up still covers the page).
      className="mx-auto flex max-w-[1040px] flex-col gap-3 md:fixed md:inset-x-3 md:bottom-[calc(var(--safe-b)_+_92px)] md:z-40 md:rounded-[20px] md:border md:border-[#eef0f6] md:bg-white/95 md:p-3 md:shadow-[0_20px_40px_-12px_rgba(15,23,42,0.3)] md:backdrop-blur lg:inset-x-4 lg:bottom-6 lg:flex-row lg:items-center lg:px-6 dark:border-slate-800 dark:bg-slate-900/95"
      role="region"
      aria-label="Picked payments"
    >
      <p className={cn('px-1 text-[15px] font-semibold lg:max-w-[260px]', bc.ink)}>
        {picked.length} picked
        {left ? <span className={cn(bc.small, bc.muted, 'font-normal')}> · {left} already sorted</span> : null}
        {alone ? <span className={cn(bc.small, bc.muted, 'block font-normal')}>{ONE_BY_ONE}</span> : null}
      </p>
      <div className="flex flex-wrap gap-2 lg:ml-auto">
        {suggested.length && canRecord ? (
          <button type="button" className={cn(btn.primary, '!px-4 !text-[14px] lg:!h-11')} disabled={busy} onClick={() => void accept()}>
            Accept suggestion ({suggested.length})
          </button>
        ) : null}
        {gas.length ? (
          <button
            type="button"
            className={barBtn}
            disabled={busy}
            onClick={() => void go(gas, (l) => bankCardsService.gasTopup(l.id), 'saved as gas card top-ups')}
          >
            Gas card top-up ({gas.length})
          </button>
        ) : null}
        <button type="button" className={barBtn} disabled={busy || !open.length} onClick={() => setAskReason(true)}>
          Not business ({open.length})
        </button>
        <button
          type="button"
          className={barBtn}
          disabled={busy || !moneyIn.length}
          onClick={() => void go(moneyIn, (l) => bankCardsService.income(l.id), 'marked as business income')}
        >
          Business income ({moneyIn.length})
        </button>
        {settled.length ? (
          <button
            type="button"
            className={barBtn}
            disabled={busy}
            onClick={() => void go(settled, (l) => bankCardsService.restore(l.id), 'sent back to To review')}
          >
            Back to To review ({settled.length})
          </button>
        ) : null}
        <button type="button" className={barBtn} disabled={busy} onClick={onClear}>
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
    </PhoneFooter>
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
    <BcSheet
      onClose={onClose}
      busy={busy}
      title={`${count} payment${count === 1 ? '' : 's'} not business`}
      description="They stay out of your books. Say why once, for all of them."
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className={btn.primary} disabled={busy || !ok} onClick={() => onSave(reason.trim())}>
            Mark {count} not business
          </button>
        </>
      }
    >
      <label htmlFor="bc-bulk-reason-input" className={labelCls}>Why</label>
      <input
        id="bc-bulk-reason-input"
        autoFocus
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && ok && onSave(reason.trim())}
        placeholder="e.g. personal transfer"
        className={inputCls}
      />
      {!ok ? <p className={cn(bc.small, bc.muted, 'mt-2')}>A few words, at least 3 letters.</p> : null}
    </BcSheet>
  );
}
