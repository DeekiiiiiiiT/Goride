/** Alerts & escalation (Stitch "alerts_escalation" desktop + phone). One alert is snoozed from Alerts. */
import type { ReactNode } from 'react';
import { GapLoadState, GapSubmitError } from './GapLoadState';
import { GapModalShell } from './GapModalShell';
import { usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
import { useGapSnoozeSettingsForm } from './useGapSnoozeSettingsForm';
import { useInventoryShell } from '../InventoryShellContext';

/** Safety items stop a car going on the road: never snoozable (the server refuses too). */
const LOCKED = new Set(['safety_kit', 'urgent_safety']);

const NAMES: Record<string, [string, string]> = {
  low_stock: ['Low stock', 'Store items'],
  kit_gap: ['Missing kit item', 'All cars'],
  driver_report: ['Driver report', 'All cars'],
  safety_kit: ['Safety item missing', 'All cars'],
  urgent_safety: ['Urgent safety report', 'All cars'],
  ledger_variance: ['Stock count difference', 'Store items'],
};

function whoIsTold(roles: unknown[]): string {
  if (!roles.length) return 'Owner';
  return roles.map((r) => (String(r) === 'inventory.approve' ? 'Stock approvers' : String(r).replace(/[._]/g, ' '))).join(', ');
}

function Toggle({ on, disabled, label, onClick }: { on: boolean; disabled?: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="min-h-[44px] flex items-center gap-2 disabled:cursor-not-allowed"
    >
      <span className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${on ? 'bg-[#4f46e5]' : 'bg-[#e6e8f0]'}`}>
        <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-6' : 'translate-x-1'}`} />
      </span>
      <span className="text-[14px] font-semibold text-on-surface">{on ? 'On' : 'Off'}</span>
    </button>
  );
}

export function GapSnoozeSettings(p: { alertId?: string | null; onClose?: () => void }) {
  const shell = useInventoryShell();
  const form = useGapSnoozeSettingsForm(p.onClose);
  const readOnly = shell.readOnly;
  const phone = usePhoneFrame() !== null;
  const rows = form.rules.filter((rule) => String(rule.alert_type ?? '') !== 'reorder');
  const lockedCount = rows.filter((r) => LOCKED.has(String(r.alert_type)) || r.can_snooze === false).length;
  const allowed = rows.length - lockedCount;
  const safetyCount = rows.filter((r) => LOCKED.has(String(r.alert_type))).length;
  const longest = rows.reduce((m, r) => (r.can_snooze === false ? m : Math.max(m, Number(r.default_snooze_days ?? 0))), 0);

  const stat = (label: string, value: string, sub: string, icon: string, tone: string) => (
    <div className="rounded-[20px] border border-[#e6e8f0] bg-[#f8f9fc] p-5 flex items-start justify-between gap-3">
      <div className="flex flex-col gap-1 min-w-0">
        <span className="text-[14px] text-on-surface">{label}</span>
        <span className="text-[22px] font-semibold text-on-surface">{value}</span>
        <span className="text-[13px] text-on-surface-variant">{sub}</span>
      </div>
      <span className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${tone}`}>
        <span aria-hidden="true" className="material-symbols-outlined text-[20px]">{icon}</span>
      </span>
    </div>
  );

  const ruleCells = (rule: Record<string, unknown>) => {
    const alertType = String(rule.alert_type ?? '');
    const locked = LOCKED.has(alertType);
    const canSnooze = !locked && rule.can_snooze !== false;
    const days = Number(rule.default_snooze_days ?? 0);
    const [name, appliesTo] = NAMES[alertType] ?? [form.humanAlertType(alertType), 'All items'];
    const roles = Array.isArray(rule.notify_roles) ? rule.notify_roles : [];
    const daysInput: ReactNode = (
      <span className="inline-flex items-center gap-2">
        <input
          type="number"
          min={0}
          inputMode="numeric"
          aria-label={`Default snooze for ${name}, in days`}
          className="w-16 h-11 px-2 rounded-[12px] text-center text-[15px] disabled:bg-[#f2f3f7]"
          value={days}
          disabled={!canSnooze || readOnly}
          onChange={(e) => form.patchRule(alertType, { default_snooze_days: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
        />
        <span className="text-[13px] text-on-surface-variant">days</span>
      </span>
    );
    const toggle: ReactNode = (
      <div className="flex flex-col gap-1">
        <span className="flex items-center gap-2">
          <Toggle on={canSnooze} disabled={locked || readOnly} label={`${name} can be snoozed`} onClick={() => form.patchRule(alertType, { can_snooze: !canSnooze })} />
          {locked ? <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-[#e11d48]">lock</span> : null}
        </span>
        {locked ? <span className="text-[13px] text-on-surface-variant">Safety items can&apos;t be snoozed: they stop a car from going on the road.</span> : null}
      </div>
    );
    return { alertType, locked, name, appliesTo, who: whoIsTold(roles), daysInput, toggle };
  };

  return (
    <GapModalShell onClose={p.onClose} ariaLabel="Alerts and escalation">
      <GapSubmitError message={form.submit.error} />
      <GapLoadState loading={form.load.loading} error={form.load.error} onRetry={form.load.reload}>
        <div className="fleet-inventory-stitch inventory-stitch-root">
          <div className="w-full px-1 md:px-2 py-2 max-md:pt-0 flex flex-col gap-6 max-md:gap-4">
            <div className="flex flex-col md:flex-row md:items-start gap-4 md:pr-14">
              <button type="button" onClick={() => (shell.returnTo ? shell.openModal(shell.returnTo) : p.onClose?.())} className={`${shell.returnTo ? '' : 'max-md:hidden'} self-start h-12 px-4 inline-flex items-center gap-2 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold shrink-0`}>
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">arrow_back</span>
                <span>Back</span>
              </button>
              <div className="flex-1 min-w-0 max-md:pr-14">
                <h1 className="font-headline-lg text-headline-lg text-on-surface">Alerts &amp; escalation</h1>
                <p className="max-md:hidden text-[15px] text-on-surface-variant mt-1">Control snooze times and who is told. Safety items can&apos;t be snoozed.</p>
              </div>
              {!readOnly ? (
                <button
                  type="button"
                  disabled={!form.canSave || form.submit.saving}
                  onClick={() => void form.save().catch(() => undefined)}
                  className="max-md:hidden h-12 px-5 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold flex items-center gap-2 disabled:opacity-50 shrink-0"
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">check</span>
                  <span>{form.submit.saving ? 'Saving…' : 'Save alert rules'}</span>
                </button>
              ) : null}
            </div>
            <div className="max-md:hidden border-t border-[#eef0f6]" />

            {phone ? (
              <PhoneStats
                still={false}
                items={[
                  { label: 'Can be snoozed', value: `${allowed} of ${rows.length}` },
                  { label: 'Never snoozed', value: lockedCount },
                  { label: 'Longest snooze', value: `${longest} day${longest === 1 ? '' : 's'}` },
                ]}
              />
            ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {stat('Can be snoozed', `${allowed} of ${rows.length} types`, 'Changed here by you', 'notifications_paused', 'bg-[rgba(226,223,255,0.7)] text-[#4f46e5]')}
              {stat('Never snoozed', `${lockedCount} type${lockedCount === 1 ? '' : 's'}`, `${safetyCount} safety type${safetyCount === 1 ? ' is' : 's are'} locked`, 'lock', 'bg-[#ffe4e6] text-[#e11d48]')}
              {stat('Longest snooze', `${longest} day${longest === 1 ? '' : 's'}`, 'Then the alert comes back', 'schedule', 'bg-[#e0f2fe] text-[#0284c7]')}
            </div>
            )}

            {rows.length === 0 ? (
              <div className="inv-card p-6 text-center text-[15px] text-on-surface-variant">No alert rules yet. Close this and open it again to add the standard rules.</div>
            ) : (
              <>
                <div className="max-md:hidden rounded-[20px] border border-[#e6e8f0] overflow-hidden">
                  <table className="w-full text-left text-[15px]">
                    <thead className="bg-[#f6f7fb] text-[14px] text-on-surface-variant">
                      <tr>
                        <th className="py-4 px-5 font-medium">Alert type</th>
                        <th className="py-4 px-4 font-medium">Applies to</th>
                        <th className="py-4 px-4 font-medium">Default snooze</th>
                        <th className="py-4 px-4 font-medium">Who is told</th>
                        <th className="py-4 px-5 font-medium">Can be snoozed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eef0f6]">
                      {rows.map((rule) => {
                        const r = ruleCells(rule);
                        return (
                          <tr key={r.alertType} className={r.locked ? 'bg-[#fff8f8]' : 'bg-white'}>
                            <td className="py-3 px-5 font-semibold text-on-surface">{r.name}</td>
                            <td className="py-3 px-4 text-on-surface-variant">{r.appliesTo}</td>
                            <td className="py-3 px-4">{r.daysInput}</td>
                            <td className="py-3 px-4 text-on-surface">{r.who}</td>
                            <td className="py-3 px-5 max-w-[320px]">{r.toggle}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="md:hidden flex flex-col gap-3">
                  {rows.map((rule) => {
                    const r = ruleCells(rule);
                    return (
                      <div key={r.alertType} className={`rounded-[20px] border p-4 max-md:py-3 flex flex-col gap-3 max-md:gap-1 ${r.locked ? 'border-[#fecdd3] bg-[#fff8f8]' : 'border-[#e6e8f0] bg-white'}`}>
                        <div>
                          <p className="text-[16px] font-semibold text-on-surface">{r.name}</p>
                          <p className="text-[13px] text-on-surface-variant">{r.appliesTo} · Told: {r.who}</p>
                        </div>
                        <div className="flex items-center justify-between gap-3 flex-wrap">
                          {r.daysInput}
                          {r.toggle}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            <p className="text-[13px] text-on-surface-variant"><span className="max-md:hidden">Changes apply when you press Save alert rules. </span>To snooze one alert, use Snooze on it in Alerts.</p>
            {!readOnly ? (
              <button
                type="button"
                disabled={!form.canSave || form.submit.saving}
                onClick={() => void form.save().catch(() => undefined)}
                className="md:hidden h-12 w-full rounded-[14px] bg-primary text-on-primary text-[16px] font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">check</span>
                <span>{form.submit.saving ? 'Saving…' : 'Save alert rules'}</span>
              </button>
            ) : null}
          </div>
        </div>
      </GapLoadState>
    </GapModalShell>
  );
}
