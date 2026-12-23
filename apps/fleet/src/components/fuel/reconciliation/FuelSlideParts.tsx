/**
 * Content for two fuel parts in the Stitch "Fuel step redesign" look:
 *  - Part 2 when no dispute is open (screen 2): calm empty state + Add adjustment.
 *  - Part 3 Fuel policy (screen 3): per car, "Company pays N% (Driver pays M%)" with a bar.
 */
import React from 'react';
import { BadgeCheck, Car, Info, Plus } from 'lucide-react';
import type { FuelRule } from '../../../types/fuel';
import { getCoverageMatrixRows } from '../../../utils/fuelCoverageSplit';
import type { FuelPolicyRow } from './FuelPolicyCheckStep';
import { usePhoneFrame } from '../../phone/PhoneFrame';
import { EmptyNote } from '../../trips/analytics/phoneAnalytics';
import { btn } from '../../settings/settingsLook';
import { PhoneFuelPolicy } from './FuelStepPhone';

/** Plain names for the policy rows (the matrix keeps its short table labels). */
const POLICY_LABEL: Record<string, string> = {
  rideShare: 'Rideshare trips',
  deadhead: 'Driving to the next pickup',
  companyUsage: 'Company errands',
  personal: 'Personal driving',
  commute: 'Driving to and from home',
};

export function FuelDisputesEmpty({
  periodLocked,
  onAddAdjustment,
}: {
  periodLocked: boolean;
  onAddAdjustment?: () => void;
}) {
  if (usePhoneFrame() !== null) {
    return (
      <div className="space-y-3" data-testid="recon-fuel-disputes-empty">
        <EmptyNote>No driver disputes this week.</EmptyNote>
        {!periodLocked && onAddAdjustment ? <button type="button" onClick={onAddAdjustment} className={`${btn.secondary} w-full`}>Add adjustment</button> : null}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl bg-[#f8f9fe] px-6 py-10 text-center" data-testid="recon-fuel-disputes-empty">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white shadow-sm">
        <BadgeCheck className="h-7 w-7 text-[#059669]" aria-hidden />
      </span>
      <p className="text-lg font-semibold text-[#0b1026]">No driver disputes this week.</p>
      <p className="max-w-md text-[15px] text-[#475569]">
        If a driver drove for personal use or a company errand, add it here so the fuel is split fairly.
      </p>
      {!periodLocked && onAddAdjustment ? (
        <button
          type="button"
          onClick={onAddAdjustment}
          className="mt-1 flex h-11 items-center gap-2 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-sm font-semibold text-[#0b1026] hover:bg-[#f5f6fe]"
        >
          <Plus className="h-4 w-4" aria-hidden /> Add adjustment
        </button>
      ) : null}
    </div>
  );
}

function formatFrom(ymd: string): string {
  const d = new Date(`${ymd.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? ymd : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function FuelPolicyBars({ policyRows }: { policyRows: FuelPolicyRow[] }) {
  if (usePhoneFrame() !== null) return <PhoneFuelPolicy policyRows={policyRows} labels={POLICY_LABEL} />;
  if (policyRows.length === 0) {
    return <p className="rounded-2xl bg-[#f8f9fe] px-4 py-6 text-center text-sm text-[#475569]">No cars had fuel this week.</p>;
  }
  return (
    <div className="space-y-4" data-testid="recon-fuel-policy-bars">
      {policyRows.map(({ vehicle, scenario, fuelRule, effectiveFrom }) => {
        const rule = fuelRule as FuelRule | undefined;
        const rows = getCoverageMatrixRows(rule);
        const leftoverDriverPct =
          rule?.leftoverSplit?.mode === 'percentage' ? Number(rule.leftoverSplit.driverPercent) || 0 : null;
        const name = [vehicle.make, vehicle.model].filter(Boolean).join(' ');
        return (
          <div key={vehicle.id} className="rounded-2xl bg-[#f5f6fe] p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-base font-semibold text-[#0b1026]">
                <Car className="h-5 w-5" aria-hidden />
                {name ? `${name} · ` : ''}
                {vehicle.licensePlate || vehicle.id}
              </p>
              <span className="rounded-full bg-white px-3 py-1 text-[12px] font-semibold text-[#4338ca]">
                {scenario?.name || 'No fuel policy'}
              </span>
            </div>
            <ul className="space-y-4 rounded-2xl bg-white p-5">
              {rows.map((r) => {
                const allowance = r.companyPct < 0;
                return (
                  <li key={r.key}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-[15px]">
                      <span className="text-[#0b1026]">{POLICY_LABEL[r.key] ?? r.label}</span>
                      <span>
                        <span className="font-semibold text-[#0b1026]">
                          {allowance ? 'Weekly allowance' : `Company pays ${r.companyPct}%`}
                        </span>
                        {allowance ? null : <span className="ml-3 text-[#475569]">(Driver pays {r.driverPct}%)</span>}
                      </span>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#eef0fb]" aria-hidden>
                      <div className="h-full rounded-full bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]" style={{ width: `${allowance ? 0 : r.companyPct}%` }} />
                    </div>
                  </li>
                );
              })}
              <li>
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-[15px]">
                  <span className="text-[#0b1026]">Leftover fuel</span>
                  <span>
                    <span className="font-semibold text-[#0b1026]">
                      {leftoverDriverPct != null ? `Company pays ${100 - leftoverDriverPct}%` : 'Company pays 100%'}
                    </span>
                    <span className="ml-3 text-[#475569]">(Driver pays {leftoverDriverPct ?? 0}%)</span>
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#eef0fb]" aria-hidden>
                  <div className="h-full rounded-full bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]" style={{ width: `${leftoverDriverPct != null ? 100 - leftoverDriverPct : 100}%` }} />
                </div>
              </li>
            </ul>
            <p className="mt-3 flex items-center gap-2 text-[13px] text-[#475569]">
              <Info className="h-4 w-4 shrink-0 text-[#4338ca]" aria-hidden />
              This is set in Fuel policy.
              {effectiveFrom && effectiveFrom > '2000-01-03' ? ` It applies to every week from ${formatFrom(effectiveFrom)}.` : ''}
            </p>
          </div>
        );
      })}
    </div>
  );
}
