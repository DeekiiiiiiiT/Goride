/**
 * Expense Hub › Recurring (Stitch Screens 15, 18). Bills that come back every month or year.
 * Not date-bound, so the page hides the date filter on this tab.
 * Keeps Edit, Pause / Resume, End (with the last bill date), Renew and the bill detail.
 */
import React from 'react';
import { AlertTriangle, CalendarClock, ChevronDown, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import {
  useBulkExpenseRuleAction,
  useExpenseHubRules,
  useExpenseHubVendors,
  useRenewExpenseRule,
  useUpdateExpenseRule,
} from '../../../../hooks/useExpenseHub';
import { renewalCoverage } from '../../../../utils/fixedExpenseOccurrences';
import { ExpenseHubRuleDetail } from '../../expense-hub/ExpenseHubRuleDetail';
import { bf, dayLabel, jmd } from '../bfUi';
import { CloseButton, HubDialog, ListError, Pill, RowsSkeleton, Segmented, hub } from './hubParts';
import { daysUntil, nextDueDates, todayYmd } from './hubUi';
import { FREQ_OPTIONS, Toggle, freqWords } from './RecurringBillWizard';

type Rule = NonNullable<ReturnType<typeof useExpenseHubRules>['data']>['items'][number];
type RuleFilter = 'all' | 'active' | 'paused' | 'ended';

function withYear(ymd: string): string {
  return `${dayLabel(ymd)} ${ymd.slice(0, 4)}`;
}

function monthAfter(ymd: string): string {
  const [y, m] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m, 1, 12)).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
}

/** Bills that end within 45 days (or already ended) and won't renew themselves. */
export function needsRenewal(rule: Pick<Rule, 'status' | 'endDate' | 'autoRenew'>, today = todayYmd()): boolean {
  if (rule.status === 'ended' || rule.autoRenew || !rule.endDate) return false;
  return daysUntil(String(rule.endDate).slice(0, 10), today) <= 45;
}

const RULE_CHIP: Record<string, { label: string; chip: string; dot: string }> = {
  active: { label: 'Active', chip: 'bg-[#85f8c4] text-[#005338] dark:bg-[#003d29] dark:text-[#68dba9]', dot: 'bg-[#005338]' },
  paused: { label: 'Paused', chip: 'bg-[#e6e8ea] text-[#464555] dark:bg-[#2a2a35] dark:text-[#a1a1aa]', dot: 'bg-[#777587]' },
  ended: { label: 'Ended', chip: 'bg-[#e6e8ea] text-[#464555] dark:bg-[#2a2a35] dark:text-[#a1a1aa]', dot: 'bg-[#777587]' },
};

function RuleChip({ status }: { status: string }) {
  const s = RULE_CHIP[status] || RULE_CHIP.ended;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[13px] font-medium ${s.chip}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} aria-hidden />
      {s.label}
    </span>
  );
}

export function EndBillDialog({ rule, onClose, onDone }: { rule: Rule; onClose: () => void; onDone: () => void }) {
  const bulk = useBulkExpenseRuleAction();
  const [last, setLast] = React.useState(todayYmd());
  const save = async () => {
    try {
      const res = await bulk.mutateAsync({ id: rule.id, action: 'end', endDate: last });
      toast.success(`Ended. ${res.affected} car${res.affected === 1 ? '' : 's'} updated.`);
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not end this bill');
    }
  };
  return (
    <HubDialog labelledBy="hub-end-title" onClose={onClose} busy={bulk.isPending} width="max-w-[520px]">
      <div className="flex items-start justify-between">
        <div className={`w-12 h-12 rounded-full flex items-center justify-center ${bf.tone.red}`}>
          <AlertTriangle className="w-5 h-5" aria-hidden />
        </div>
        <CloseButton onClick={onClose} disabled={bulk.isPending} />
      </div>
      <h2 id="hub-end-title" className={`${bf.text} text-[22px] leading-[30px] font-semibold mt-4`}>
        End &quot;{rule.name}&quot;?
      </h2>
      <p className={`${bf.body} ${bf.muted} mt-1`}>
        Roam stops adding this bill from the date you pick. Bills already added stay in your history.
      </p>
      <label htmlFor="hub-end-date" className={`${hub.fieldLabel} mt-6`}>Last bill on</label>
      <input id="hub-end-date" type="date" value={last} onChange={(e) => setLast(e.target.value)} className={hub.input} />
      <div className="mt-6 flex justify-end gap-3">
        <button type="button" className={`${bf.btn} px-6`} onClick={onClose} disabled={bulk.isPending}>Cancel</button>
        <button type="button" className={`${bf.btnDanger} px-7`} onClick={save} disabled={bulk.isPending || !/^\d{4}-\d{2}-\d{2}$/.test(last)}>
          {bulk.isPending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
          End bill
        </button>
      </div>
    </HubDialog>
  );
}

function RenewDialog({ rule, onClose, onDone }: { rule: Rule; onClose: () => void; onDone: () => void }) {
  const renew = useRenewExpenseRule();
  const next = renewalCoverage(String(rule.endDate || todayYmd()).slice(0, 10), rule.frequency || 'annually');
  const [amount, setAmount] = React.useState(String(rule.amount ?? ''));
  const [start, setStart] = React.useState(next.startDate);
  const [end, setEnd] = React.useState(next.endDate);
  const save = async () => {
    try {
      await renew.mutateAsync({ id: rule.id, amount: Number(amount), startDate: start, endDate: end });
      toast.success('Renewed. Earlier bills were not changed.');
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not renew');
    }
  };
  return (
    <HubDialog labelledBy="hub-renew-title" onClose={onClose} busy={renew.isPending} width="max-w-[520px]">
      <div className="flex items-start justify-between">
        <div className={`w-12 h-12 rounded-full flex items-center justify-center ${bf.tone.amber}`}>
          <CalendarClock className="w-5 h-5" aria-hidden />
        </div>
        <CloseButton onClick={onClose} disabled={renew.isPending} />
      </div>
      <h2 id="hub-renew-title" className={`${bf.text} text-[22px] leading-[30px] font-semibold mt-4`}>Renew {rule.name}</h2>
      <p className={`${bf.body} ${bf.muted} mt-1`}>Earlier bills stay as they are. Nothing is added until you save.</p>
      <label htmlFor="hub-renew-amount" className={`${hub.fieldLabel} mt-6`}>Amount per car</label>
      <div className="relative">
        <span className={`absolute left-4 top-1/2 -translate-y-1/2 ${bf.muted}`}>J$</span>
        <input id="hub-renew-amount" type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${hub.input} pl-11 tabular-nums`} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5">
        <div>
          <label htmlFor="hub-renew-start" className={hub.fieldLabel}>Starts</label>
          <input id="hub-renew-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} className={hub.input} />
        </div>
        <div>
          <label htmlFor="hub-renew-end" className={hub.fieldLabel}>Ends</label>
          <input id="hub-renew-end" type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} className={hub.input} />
        </div>
      </div>
      <div className="mt-6 flex justify-end gap-3">
        <button type="button" className={`${bf.btn} px-6`} onClick={onClose} disabled={renew.isPending}>Cancel</button>
        <button type="button" className={`${bf.btnPrimary} px-7`} onClick={save} disabled={renew.isPending || !(Number(amount) > 0) || !start || !end || end < start}>
          {renew.isPending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
          Save renewal
        </button>
      </div>
    </HubDialog>
  );
}

function EditDialog({ rule, onClose, onDone }: { rule: Rule; onClose: () => void; onDone: () => void }) {
  const update = useUpdateExpenseRule();
  const vendorsQuery = useExpenseHubVendors();
  const isFitness = rule.permitType === 'fitness';
  const [name, setName] = React.useState(rule.name || '');
  const [vendorId, setVendorId] = React.useState(rule.vendorId || '');
  const [amount, setAmount] = React.useState(String(rule.amount ?? ''));
  const [frequency, setFrequency] = React.useState(String(rule.frequency || 'monthly'));
  const [autoRenew, setAutoRenew] = React.useState(Boolean(rule.autoRenew));
  const [description, setDescription] = React.useState(rule.description || '');
  const vendors = (vendorsQuery.data?.items || [])
    .filter((v) => !rule.category || v.categoryDefault === rule.category || v.id === rule.vendorId)
    .sort((a, b) => a.name.localeCompare(b.name));
  // The bill's own vendor stays pickable even when the vendor list doesn't have it (or hasn't loaded).
  const keepsOwnVendor = Boolean(rule.vendorId) && !vendors.some((v) => v.id === rule.vendorId);
  const freqOptions: Array<[string, string]> = FREQ_OPTIONS.some(([v]) => v === frequency)
    ? FREQ_OPTIONS
    : [...FREQ_OPTIONS, [frequency, freqWords(frequency).every.replace(/^./, (c) => c.toUpperCase())]];
  const ok = Boolean(name.trim()) && (isFitness || Number(amount) > 0);
  const save = async () => {
    if (!ok) return;
    const unchanged = vendorId === (rule.vendorId || '');
    const v = vendors.find((x) => x.id === vendorId);
    try {
      await update.mutateAsync({
        id: rule.id,
        name: name.trim(),
        vendorId: unchanged ? rule.vendorId : v?.id,
        vendorName: unchanged ? rule.vendorName ?? '' : v?.name ?? '',
        ...(isFitness ? {} : { amount: Number(amount), frequency }),
        autoRenew,
        description: description.trim() || '',
      });
      toast.success('Saved');
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save');
    }
  };
  const select = `${hub.input} appearance-none pr-10`;
  return (
    <HubDialog labelledBy="hub-edit-title" onClose={onClose} busy={update.isPending} width="max-w-[640px]">
      <div className="flex items-start justify-between">
        <h2 id="hub-edit-title" className={`${bf.text} text-[22px] leading-[30px] font-semibold`}>Edit {rule.name}</h2>
        <CloseButton onClick={onClose} disabled={update.isPending} />
      </div>
      <p className={`${bf.body} ${bf.muted} mt-1`}>
        {isFitness ? 'Each car keeps its own fitness fee and dates.' : 'Changes apply to every car on this bill.'}
      </p>
      <label htmlFor="hub-edit-name" className={`${hub.fieldLabel} mt-6`}>Name</label>
      <input id="hub-edit-name" value={name} onChange={(e) => setName(e.target.value)} className={hub.input} />
      <label htmlFor="hub-edit-vendor" className={`${hub.fieldLabel} mt-5`}>Vendor</label>
      <div className="relative">
        <select id="hub-edit-vendor" value={vendorId} onChange={(e) => setVendorId(e.target.value)} className={select}>
          <option value="">No vendor</option>
          {keepsOwnVendor ? <option value={rule.vendorId}>{rule.vendorName || 'Current vendor'}</option> : null}
          {vendors.map((v) => (
            <option key={v.id} value={v.id}>{v.name}</option>
          ))}
        </select>
        <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
      </div>
      {!isFitness ? (
        <>
          <label htmlFor="hub-edit-amount" className={`${hub.fieldLabel} mt-5`}>Amount per car</label>
          <div className="relative">
            <span className={`absolute left-4 top-1/2 -translate-y-1/2 ${bf.muted}`}>J$</span>
            <input id="hub-edit-amount" type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${hub.input} pl-11 tabular-nums`} />
          </div>
          <p className={`${hub.fieldLabel} mt-5`}>How often</p>
          <Segmented label="How often" value={frequency} options={freqOptions} onChange={setFrequency} />
        </>
      ) : null}
      <div className="mt-5">
        <Toggle on={autoRenew} onChange={setAutoRenew} label="Renew automatically when it ends" />
      </div>
      <label htmlFor="hub-edit-notes" className={`${hub.fieldLabel} mt-5`}>Notes (optional)</label>
      <textarea id="hub-edit-notes" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={`${hub.input} py-3`} />
      <div className="mt-6 flex justify-end gap-3">
        <button type="button" className={`${bf.btn} px-6`} onClick={onClose} disabled={update.isPending}>Cancel</button>
        <button type="button" className={`${bf.btnPrimary} px-7`} onClick={save} disabled={!ok || update.isPending}>
          {update.isPending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
          Save changes
        </button>
      </div>
    </HubDialog>
  );
}

export function RecurringTab({
  canManage,
  onNewBill,
  onChanged,
}: {
  canManage: boolean;
  onNewBill: () => void;
  onChanged: () => void;
}) {
  const rules = useExpenseHubRules();
  const bulk = useBulkExpenseRuleAction();
  const [filter, setFilter] = React.useState<RuleFilter>('all');
  const [search, setSearch] = React.useState('');
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [ending, setEnding] = React.useState<Rule | null>(null);
  const [renewing, setRenewing] = React.useState<Rule | null>(null);
  const [editing, setEditing] = React.useState<Rule | null>(null);
  const [detailId, setDetailId] = React.useState<string | null>(null);

  const items = rules.data?.items || [];
  const needle = search.trim().toLowerCase();
  const shown = items.filter(
    (r) =>
      (filter === 'all' || r.status === filter) &&
      (!needle || [r.name, r.vendorName, r.category].some((v) => String(v || '').toLowerCase().includes(needle))),
  );
  const renewals = items.filter((r) => needsRenewal(r));
  const detailRule = items.find((r) => r.id === detailId) || null;

  const pauseOrResume = async (rule: Rule) => {
    const action = rule.status === 'paused' ? 'resume' : 'pause';
    setBusyId(rule.id);
    try {
      await bulk.mutateAsync({ id: rule.id, action });
      toast.success(action === 'pause' ? 'Paused' : 'Running again');
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : `Could not ${action} this bill`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <p className={`text-[16px] ${bf.text}`}>Bills that come back every month or year. Roam adds them for you on the due date.</p>

      {canManage
        ? renewals.map((r) => (
            <div
              key={r.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#fcd34d] bg-[#fef3c7] px-5 py-4 dark:bg-[#3a2a0a] dark:border-[#92400e]"
            >
              <p className="flex items-start gap-3 text-[16px] text-[#78350f] dark:text-[#fcd34d]">
                <CalendarClock className="w-5 h-5 mt-0.5 shrink-0" aria-hidden />
                <span>
                  {r.name} {daysUntil(String(r.endDate).slice(0, 10)) < 0 ? 'ended' : 'ends'} {withYear(String(r.endDate).slice(0, 10))} · Renew it so{' '}
                  {monthAfter(String(r.endDate).slice(0, 10))} is added.
                </span>
              </p>
              <button type="button" className={`${bf.btnPrimary} shrink-0 sm:min-h-[44px] px-6`} onClick={() => setRenewing(r)}>
                Renew
              </button>
            </div>
          ))
        : null}

      <section className={`${bf.card} overflow-hidden`}>
        <div className={`p-4 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 border-b ${bf.divider}`}>
          <label className="relative block md:w-[400px]">
            <Search className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] ${bf.muted}`} aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search recurring bills or vendor"
              aria-label="Search recurring bills or vendor"
              className={`${hub.input} pl-11`}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['all', 'All'],
                ['active', 'Active'],
                ['paused', 'Paused'],
                ['ended', 'Ended'],
              ] as Array<[RuleFilter, string]>
            ).map(([id, label]) => (
              <Pill key={id} soft on={filter === id} onClick={() => setFilter(id)}>
                {label}
              </Pill>
            ))}
          </div>
        </div>

        {rules.isLoading ? (
          <RowsSkeleton rows={4} />
        ) : rules.isError && !rules.data ? (
          <ListError message="Couldn't load your recurring bills." onRetry={() => void rules.refetch()} />
        ) : items.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className={`${bf.body} ${bf.muted}`}>No recurring bills yet.</p>
            {canManage ? (
              <button type="button" className={`${bf.btnPrimary} mt-4 px-6`} onClick={onNewBill}>
                New recurring bill
              </button>
            ) : null}
          </div>
        ) : shown.length === 0 ? (
          <p className={`px-6 py-10 text-center ${bf.body} ${bf.muted}`}>Nothing matches these filters.</p>
        ) : (
          <div className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
            {shown.map((r) => {
              const words = freqWords(String(r.frequency));
              const count = Number(r.assignmentCount) || 0;
              const next = r.status === 'active' ? nextDueDates(String(r.startDate).slice(0, 10), String(r.frequency), 1, todayYmd(), r.endDate ? String(r.endDate).slice(0, 10) : undefined)[0] : undefined;
              const busy = busyId === r.id && bulk.isPending;
              const parts = [
                r.vendorName || String(r.category),
                `${jmd(r.amount, true)} ${count > 1 ? words.perCar : words.every}`,
                count === 0 ? 'no car' : count === 1 ? '1 car' : `${count} cars`,
                next ? `next ${withYear(next)}` : '',
              ].filter(Boolean);
              return (
                <div key={r.id} className="px-4 sm:px-6 py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <button type="button" className="text-left min-w-0 min-h-[44px]" onClick={() => setDetailId(r.id)} aria-label={`Open ${r.name}`}>
                    <span className="flex flex-wrap items-center gap-3">
                      <span className={`text-[17px] font-semibold ${bf.text}`}>{r.name}</span>
                      <RuleChip status={r.status} />
                    </span>
                    <span className={`block mt-1 text-[16px] ${bf.text}`}>{parts.join('  ·  ')}</span>
                  </button>
                  {canManage && r.status !== 'ended' ? (
                    <div className="grid grid-cols-3 lg:flex items-center gap-3 shrink-0">
                      <button type="button" className={`${bf.btn} px-5`} onClick={() => setEditing(r)}>
                        Edit
                      </button>
                      <button type="button" className={`${bf.btn} px-5`} disabled={busy} onClick={() => void pauseOrResume(r)}>
                        {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
                        {r.status === 'paused' ? 'Resume' : 'Pause'}
                      </button>
                      <button type="button" className={`${hub.dangerSoft} px-5`} onClick={() => setEnding(r)}>
                        End
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {ending ? (
        <EndBillDialog
          rule={ending}
          onClose={() => setEnding(null)}
          onDone={() => {
            setEnding(null);
            onChanged();
          }}
        />
      ) : null}
      {renewing ? (
        <RenewDialog
          rule={renewing}
          onClose={() => setRenewing(null)}
          onDone={() => {
            setRenewing(null);
            onChanged();
          }}
        />
      ) : null}
      {editing ? (
        <EditDialog
          rule={editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            onChanged();
          }}
        />
      ) : null}
      <ExpenseHubRuleDetail
        ruleId={detailId}
        onClose={() => setDetailId(null)}
        canManage={canManage}
        onEdit={
          detailRule
            ? () => {
                setDetailId(null);
                setEditing(detailRule);
              }
            : undefined
        }
      />
    </div>
  );
}
