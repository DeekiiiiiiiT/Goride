/**
 * Expense Hub — renewal (rule) detail. Stitch file 13 phone screen 37: a full-screen step on phones
 * with a sticky "Edit rule" button; a centred card on desktop (vehicles as a table there).
 * Opens from the Renewals list when the name is clicked.
 */
import { Pencil } from 'lucide-react';
import { btn, jd, MChip, MoneyDialog, StateError, StateLoading } from '../bfLook';
import { cn } from '../../ui/utils';
import { useExpenseHubRule } from '../../../hooks/useExpenseHub';
import { RuleStatusBadge } from './HubStates';
import { useVehicleOptions } from './useVehicleOptions';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatCadence(frequency: string) {
  const s = String(frequency || '').replace(/_/g, '-');
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '—';
}

/** "Sun 1 Nov 2026" from yyyy-MM-dd (no time-zone shift). */
function niceDate(ymd?: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ''));
  if (!m) return ymd ? String(ymd) : '—';
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dow = DOW[new Date(Date.UTC(y, mo - 1, d, 12)).getUTCDay()];
  return `${dow} ${d} ${MON[mo - 1]} ${y}`;
}

function formatSchedule(date?: string, time?: string) {
  if (!date) return '—';
  return time ? `${niceDate(date)} · ${time}` : niceDate(date);
}

/** "Jamaica time" instead of the raw zone name. */
function zoneLabel(tz?: string | null): string {
  if (!tz) return '—';
  if (tz === 'America/Jamaica') return 'Jamaica time';
  return tz.replace(/_/g, ' ');
}

export function ExpenseHubRuleDetail({
  ruleId,
  onClose,
  onEdit,
  canManage = false,
}: {
  ruleId: string | null;
  onClose: () => void;
  onEdit?: () => void;
  canManage?: boolean;
}) {
  const query = useExpenseHubRule(ruleId);
  const vehicleOptions = useVehicleOptions();

  const group = query.data?.group;
  const assignments = query.data?.assignments || [];

  const vehicleLabel = (id: string) => vehicleOptions.data?.find((o) => o.id === id)?.label || id;

  const showEdit = Boolean(canManage && onEdit && group && group.status !== 'ended');

  const summary: Array<[string, string]> = group
    ? [
        ['Cadence', formatCadence(group.frequency)],
        ['Amount / vehicle', jd(group.amount)],
        ['Auto-renew', group.autoRenew ? 'On' : 'Off'],
        ['Starts', formatSchedule(group.startDate, group.startTime)],
        ['Ends', formatSchedule(group.endDate, group.endTime)],
        ['Timezone', zoneLabel(group.timeZone)],
      ]
    : [];

  return (
    <MoneyDialog
      open={Boolean(ruleId)}
      onOpenChange={(open) => !open && onClose()}
      title={group?.name || 'Renewal'}
      description={
        group ? (
          <span className="flex flex-wrap items-center gap-2">
            <RuleStatusBadge status={group.status} />
            <span>
              Version {group.version}
              {group.vendorName ? ` · ${group.vendorName}` : ''} · {group.category}
              {group.permitType ? ` · ${group.permitType}` : ''}
            </span>
          </span>
        ) : undefined
      }
      size="lg"
      phoneBack="Back"
      testId="hub-rule-detail"
      footer={
        showEdit ? (
          <button type="button" className={cn(btn.secondary, 'w-full md:w-auto')} onClick={onEdit}>
            <Pencil className="h-4 w-4" aria-hidden />
            Edit rule
          </button>
        ) : undefined
      }
    >
      {query.isLoading ? (
        <StateLoading label="Loading rule…" />
      ) : query.isError || !group ? (
        <StateError
          title="Couldn't load this renewal"
          message={(query.error as Error)?.message || 'Rule not found'}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-4 rounded-2xl bg-[#f5f6fe] p-4 sm:grid-cols-3 dark:bg-slate-800/60">
            {summary.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-[13px] text-[#64748b] dark:text-slate-400">{label}</dt>
                <dd className="mt-0.5 text-[15px] font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{value}</dd>
              </div>
            ))}
          </dl>

          {group.description ? <p className="text-[15px] text-[#475569] dark:text-slate-300">{group.description}</p> : null}

          <div>
            <h3 className="mb-3 text-[17px] font-bold text-[#0b1026] dark:text-slate-50">Assigned vehicles ({assignments.length})</h3>
            {assignments.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-[#d7dbe8] px-4 py-6 text-center text-[15px] text-[#64748b] dark:border-slate-600">
                No vehicles assigned to this rule.
              </p>
            ) : (
              <>
                {/* Phone: one card per car */}
                <div className="space-y-3 md:hidden">
                  {assignments.map((a) => {
                    const amount = a.amountOverride ?? group.amount;
                    const start = a.startDateOverride || group.startDate;
                    const end = a.endDateOverride || group.endDate;
                    return (
                      <div key={a.id} className="rounded-2xl border border-[#eef0f6] p-4 dark:border-slate-700">
                        <div className="flex items-start justify-between gap-3">
                          <p className="min-w-0 text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{vehicleLabel(a.vehicleId)}</p>
                          <MChip tone={a.isActive ? 'emerald' : 'neutral'}>{a.isActive ? 'Active' : 'Inactive'}</MChip>
                        </div>
                        <p className="mt-1 text-[15px] font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">
                          {jd(amount)}
                          {a.amountOverride != null ? <span className="ml-1 text-[13px] font-normal text-[#64748b]">override</span> : null}
                        </p>
                        <p className="mt-1 text-[13px] text-[#64748b] dark:text-slate-400">
                          {niceDate(start)}
                          {end ? ` → ${niceDate(end)}` : ''}
                        </p>
                        {a.validityYears ? <p className="text-[13px] text-[#64748b]">{a.validityYears}-year fitness</p> : null}
                      </div>
                    );
                  })}
                </div>
                {/* Desktop: table */}
                <div className="hidden overflow-hidden rounded-2xl border border-[#eef0f6] md:block dark:border-slate-700">
                  <table className="w-full text-left text-[14px]">
                    <thead className="bg-[#f8f9fe] dark:bg-slate-800/40">
                      <tr className="text-[12px] font-semibold text-[#64748b] dark:text-slate-400">
                        <th className="px-4 py-3">Vehicle</th>
                        <th className="px-4 py-3 text-right">Amount</th>
                        <th className="px-4 py-3">Coverage</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0f2f8] dark:divide-slate-800">
                      {assignments.map((a) => {
                        const amount = a.amountOverride ?? group.amount;
                        const start = a.startDateOverride || group.startDate;
                        const end = a.endDateOverride || group.endDate;
                        return (
                          <tr key={a.id}>
                            <td className="max-w-48 px-4 py-3">
                              <p className="truncate font-semibold text-[#0b1026] dark:text-slate-100">{vehicleLabel(a.vehicleId)}</p>
                              {a.validityYears ? <p className="text-[13px] text-[#64748b]">{a.validityYears}-year fitness</p> : null}
                            </td>
                            <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">
                              {jd(amount)}
                              {a.amountOverride != null ? <span className="ml-1 text-[13px] font-normal text-[#64748b]">override</span> : null}
                            </td>
                            <td className="px-4 py-3 text-[13px] text-[#64748b] dark:text-slate-400">
                              {niceDate(start)}
                              {end ? ` → ${niceDate(end)}` : ''}
                            </td>
                            <td className="px-4 py-3">
                              <MChip tone={a.isActive ? 'emerald' : 'neutral'}>{a.isActive ? 'Active' : 'Inactive'}</MChip>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </MoneyDialog>
  );
}
