/**
 * Step 5 → "Distance and who pays" (fuel audit Part J screens 1, 2, 3, 9, 12, 17).
 * Look = the Stitch export (roam_fleet_distance_and_who_pays_*); content = fuelWhoPaysModel.
 */
import React, { useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Car,
  CheckCheck,
  CheckCircle2,
  Info,
  Scale,
  X,
  XCircle,
} from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../ui/sheet';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip';
import { formatFuelMoney } from '../../../utils/formatFuelMoney';
import { usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneWhoPays } from './FuelStepPhone';
import { PURPOSE_LABEL } from '../../../utils/fuelWhoPaysModel';
import type {
  WhoPaysCar,
  WhoPaysComparison,
  WhoPaysDriverWeek,
  WhoPaysPurpose,
  WhoPaysRow,
} from '../../../utils/fuelWhoPaysModel';

const money = (n: number) => formatFuelMoney(n, 2);
const kmText = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('en-US')} km`;
const odo = (n: number) => Math.round(n).toLocaleString('en-US');
const pctText = (n: number) => `${Math.round((Number(n) || 0) * 100) / 100}%`;

const DOT: Record<WhoPaysPurpose, string> = {
  uber_trips: 'bg-[#059669]',
  to_pickups: 'bg-[#4338ca]',
  company_errands: 'bg-[#346cef]',
  personal: 'bg-[#b4c5ff]',
  personal_allowance: 'bg-[#68dba9]',
  commute: 'bg-[#84819a]',
  unexplained_km: 'bg-[#e11d48]',
  no_odometer_fills: 'bg-[#64748b]',
};

export type WhoPaysStopToStop = { windows: number; open: number; summary: string; onFix?: () => void };

export type WhoPaysReview = {
  /** True when this part still needs a decision (the review below). */
  needed: boolean;
  onMarkReviewed: () => void;
};

export type WhoPaysChainReview = {
  needed: boolean;
  onMarkReadingsReviewed: () => void;
};

function StateChip({ state }: { state: WhoPaysDriverWeek['state'] }) {
  if (state === 'charged') {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full bg-[#f5f6fe] px-3 py-1 text-[12px] font-semibold leading-4 tracking-[0.04em] text-[#059669]"
        data-testid="who-pays-chip"
      >
        <CheckCheck className="h-3.5 w-3.5" aria-hidden /> Charged
      </span>
    );
  }
  if (state === 'preview') {
    return (
      <span
        className="inline-flex items-center rounded-full bg-[#eef0f6] px-3 py-1 text-[12px] font-semibold leading-4 tracking-[0.04em] text-[#475569]"
        data-testid="who-pays-chip"
      >
        Preview — not charged
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center rounded-full bg-[#eef0f6] px-3 py-1 text-[12px] font-semibold leading-4 tracking-[0.04em] text-[#475569]"
      data-testid="who-pays-chip"
    >
      Priced the old way
    </span>
  );
}

function DriverPctChip({ pct }: { pct: number }) {
  const zero = !(pct > 0);
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold leading-4 tracking-[0.04em] ${
        zero ? 'bg-[#eef0f6] text-[#475569]' : 'bg-[#e0e7ff] text-[#0b1026]'
      }`}
    >
      Driver {pctText(pct)}
    </span>
  );
}

/** What each kind of driving means, in plain words (owner 23 Nov: a tooltip on every label). */
export const PURPOSE_TIP: Record<WhoPaysPurpose, string> = {
  uber_trips:
    'Kilometres driven while online on a ride app: on a trip, driving to the pickup, and waiting for a request. InDrive and Roam do not report the drive to the pickup, so that part is estimated from Uber’s numbers the same week.',
  to_pickups:
    'Driving from one drop-off to the next pickup, when the next trip started within 30 minutes. Measured on a road map.',
  commute: 'Driving from home to the first pickup of a shift, and from the last drop-off back home.',
  unexplained_km:
    'Kilometres the odometer moved that no trip, pickup, commute or logged errand accounts for. The rule’s leftover setting decides who pays.',
  company_errands: 'Driving the company asked for, logged as a company or maintenance trip.',
  personal: 'Personal driving the driver logged.',
  personal_allowance: 'Personal kilometres the driver earned for free under the rule. The company pays them.',
  no_odometer_fills: 'Fuel bought with no odometer reading, so it can’t be matched to kilometres. Split by the leftover rule.',
};

const TIP_BY_LABEL: Record<string, string> = Object.fromEntries(
  (Object.keys(PURPOSE_TIP) as WhoPaysPurpose[]).map((p) => [PURPOSE_LABEL[p], PURPOSE_TIP[p]]),
);

/** A kind-of-driving label with a small (i) that shows what it means on hover or focus. */
function LabelWithTip({ label, tip, className }: { label: string; tip: string | undefined; className?: string }) {
  if (!tip) return <span className={className}>{label}</span>;
  return (
    <span className={`inline-flex items-center gap-1 ${className || ''}`}>
      {label}
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            aria-label={`What ${label} means`}
            className="inline-flex cursor-help items-center text-[#64748b] hover:text-[#4338ca]"
            data-testid="who-pays-label-tip"
          >
            <Info className="h-3.5 w-3.5" aria-hidden />
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs text-[12px] leading-snug">
          {tip}
        </TooltipContent>
      </Tooltip>
    </span>
  );
}

/** One platform tab (same look as the Distance tabs and the Tolls Disputes tabs). */
function PlatformTab({
  selected,
  onClick,
  label,
  sub,
  testId,
}: {
  selected: boolean;
  onClick: () => void;
  label: string;
  sub: string;
  testId: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onClick}
      data-testid={testId}
      className={`flex flex-col items-center rounded-lg px-3 py-2 text-center text-sm font-semibold ${
        selected ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)] text-white' : 'text-[#475569] hover:bg-white'
      }`}
    >
      {label}
      <span className={`text-xs font-medium tabular-nums ${selected ? 'text-white/80' : 'text-[#475569]'}`}>{sub}</span>
    </button>
  );
}

/** A grey bar that starts a section of the "who pays" table. */
function SectionBar({ title, right, testId }: { title: string; right?: string | null; testId?: string }) {
  return (
    <div
      className="flex items-center justify-between gap-3 bg-[#f5f6fe] px-5 py-3 text-[12px] font-semibold tracking-[0.04em] text-[#475569]"
      data-testid={testId}
    >
      <span className="text-[12px] text-[#0b1026]">{title}</span>
      {right ? <span className="normal-case tracking-normal tabular-nums">{right}</span> : null}
    </div>
  );
}

function PurposeRow({ row, preview, testId }: { row: WhoPaysRow; preview: boolean; testId?: string }) {
  return (
    <div
      className="flex flex-col justify-between gap-2 p-4 transition-colors hover:bg-[#f5f6fe]/50 sm:flex-row sm:items-center sm:p-5"
      data-testid={testId ?? `who-pays-row-${row.purpose}`}
    >
      <div className="flex items-start gap-3 sm:items-center">
        <span className={`mt-1 h-3 w-3 shrink-0 rounded-full sm:mt-0 ${DOT[row.purpose]}`} aria-hidden />
        <div className="flex flex-col">
          <span className="flex items-center gap-2 text-[15px] font-semibold leading-[22px] text-[#0b1026]">
            <LabelWithTip label={row.label} tip={PURPOSE_TIP[row.purpose]} />
            {preview ? (
              <span className="rounded-full bg-[#eef0f6] px-2 py-0.5 text-[12px] font-semibold text-[#475569]">Preview</span>
            ) : null}
          </span>
          <span className="text-[13px] font-medium leading-[18px] tabular-nums text-[#475569]">
            {row.costPerKm != null && row.km > 0
              ? `${kmText(row.km)} × ${money(row.costPerKm)} = ${money(row.cost)}`
              : money(row.cost)}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3 self-end sm:self-auto">
        <DriverPctChip pct={row.driverPct} />
        <div className="text-right">
          <div className="text-[15px] font-semibold leading-[22px] tabular-nums text-[#4338ca]">Driver pays {money(row.driver)}</div>
          <div className="text-[12px] leading-[18px] tabular-nums text-[#0b1026]">Company keeps {money(row.company)}</div>
        </div>
      </div>
    </div>
  );
}

function Tile({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div className="flex flex-col justify-between rounded-xl bg-[#f5f6fe] p-3">
      <span className="text-[12px] font-semibold leading-4 tracking-[0.04em] text-[#475569]">{label}</span>
      <div className="my-1">
        <span className={`text-[22px] font-bold leading-7 tabular-nums ${accent ? 'text-[#4338ca]' : 'text-[#0b1026]'}`}>{value}</span>
      </div>
      <span className="text-[12px] leading-snug text-[#475569]">{sub}</span>
    </div>
  );
}

function AddsUpLine({ car }: { car: WhoPaysCar }) {
  const ok = Math.abs(car.difference) < 0.005;
  if (ok) {
    return (
      <div className="flex items-center gap-3 rounded-xl bg-[#f5f6fe] p-4" data-testid="who-pays-adds-up">
        <CheckCircle2 className="h-5 w-5 shrink-0 text-[#059669]" aria-hidden />
        <p className="text-[12px] leading-relaxed text-[#047857]">
          <span className="font-semibold">
            Driver {money(car.driver)} + company {money(car.company)} = {money(car.total)} fuel bought.
          </span>
        </p>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3 rounded-xl bg-[#ffe4e6] p-4" data-testid="who-pays-adds-up">
      <XCircle className="h-5 w-5 shrink-0 text-[#be123c]" aria-hidden />
      <p className="text-[12px] leading-relaxed text-[#be123c]">
        <span className="font-semibold">
          Driver {money(car.driver)} + company {money(car.company)} is {money(Math.abs(car.difference))}{' '}
          {car.difference > 0 ? 'more' : 'less'} than the {money(car.total)} fuel bought.
        </span>
      </p>
    </div>
  );
}

function ComparisonCard({ comparison }: { comparison: WhoPaysComparison }) {
  const less = comparison.change < 0;
  return (
    <div className="space-y-3" data-testid="who-pays-comparison">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="rounded-2xl bg-[#f5f6fe] p-5">
          <p className="text-[12px] font-semibold tracking-[0.04em] text-[#475569]">Charged now (old way)</p>
          <p className="mt-2 text-[24px] font-semibold leading-8 text-[#0b1026]">Driver pays</p>
          <p className="text-[24px] font-semibold leading-8 tabular-nums text-[#0b1026]">{money(comparison.oldDriver)}</p>
          <p className="mt-2 text-[12px] text-[#475569]">
            {comparison.usualKmPerLiter
              ? `Priced at the car's usual ${comparison.usualKmPerLiter.toFixed(1)} km per litre`
              : "Priced at the car's usual km per litre"}
          </p>
        </div>
        <div className="rounded-2xl bg-[#f5f6fe] p-5">
          <p className="text-[12px] font-semibold tracking-[0.04em] text-[#475569]">New way</p>
          <p className="mt-2 text-[24px] font-semibold leading-8 text-[#0b1026]">Driver pays</p>
          <p className="text-[24px] font-semibold leading-8 tabular-nums text-[#4338ca]">{money(comparison.newDriver)}</p>
          <p className="mt-2 text-[12px] text-[#475569]">Priced per km from the fuel bought</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-[#f5f6fe] px-4 py-3">
        {Math.abs(comparison.change) >= 0.005 ? (
          <span
            className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${
              less ? 'bg-[#85f8c4] text-[#002114]' : 'bg-[#ffe4e6] text-[#be123c]'
            }`}
          >
            {money(Math.abs(comparison.change))} {less ? 'less' : 'more'} for the driver
          </span>
        ) : (
          <span className="rounded-full bg-[#eef0f6] px-2.5 py-1 text-[12px] font-semibold text-[#475569]">
            Same for the driver
          </span>
        )}
      </div>
    </div>
  );
}

function CarCard({
  car,
  review,
  chainReview,
  stopToStop,
  onWhy,
}: {
  car: WhoPaysCar;
  review: WhoPaysReview | null;
  chainReview: WhoPaysChainReview | null;
  stopToStop: WhoPaysStopToStop | null;
  onWhy: () => void;
}) {
  const preview = car.state === 'preview' || car.previewOnly;
  const chainless = car.pricing === 'km_share_fallback';
  const oldWay = car.state === 'old_way';
  const purposeKm = car.rows.reduce((s, r) => s + (r.purpose === 'unexplained_km' ? 0 : r.km), 0);
  const noTrips = chainless && car.rows.every((r) => r.purpose === 'unexplained_km' && !(r.km > 0));
  const tabs = car.platformTabs && car.platformTabs.length > 0 ? car.platformTabs : null;
  const [platformTab, setPlatformTab] = useState<string>('all');
  const selectedTab = tabs?.find((t) => t.platform === platformTab) ?? null;
  return (
    <section className="space-y-4" data-testid={`who-pays-car-${car.vehicleId}`}>
      <div className="flex flex-col justify-between gap-3 rounded-2xl bg-[#f5f6fe] p-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-black shadow-sm">
            <Car className="h-6 w-6" aria-hidden />
          </div>
          <div className="flex flex-col">
            <div className="flex flex-wrap items-center gap-2">
              {car.makeModel ? <span className="text-[15px] font-semibold text-[#0b1026]">{car.makeModel}</span> : null}
              <span className="rounded bg-[#e9ecf5] px-2 py-0.5 text-[13px] font-bold tabular-nums text-[#0b1026]">
                {car.plate}
              </span>
              <span className="hidden text-[13px] text-[#475569] sm:inline">•</span>
              <span className="text-[13px] font-medium text-[#0b1026]">{car.driverName}</span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              {car.ruleName ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[12px] font-semibold text-[#475569]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#4338ca]" aria-hidden />
                  {car.ruleName}
                  {car.ruleFrom ? ` · from ${car.ruleFrom}` : ''}
                </span>
              ) : null}
              {chainless ? (
                <span className="rounded-full bg-[#fff3d6] px-2 py-0.5 text-[12px] font-semibold text-[#b45309]" data-testid="who-pays-km-share">
                  Priced by share of km
                </span>
              ) : null}
            </div>
          </div>
        </div>
        {!oldWay ? (
          <button
            type="button"
            onClick={onWhy}
            className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#0b1026] shadow-sm hover:bg-[#f8f9fe] sm:w-auto sm:self-auto"
          >
            <Info className="h-4 w-4 text-[#4338ca]" aria-hidden />
            Why this charge
          </button>
        ) : null}
      </div>

      {chainless && chainReview?.needed ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-[#f5c46b] bg-[#fff8e6] p-4 sm:flex-row sm:items-center sm:justify-between" data-testid="who-pays-chain-card">
          <div className="flex gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#b45309]" aria-hidden />
            <div>
              <p className="text-[15px] font-semibold text-[#0b1026]">Not enough odometer readings</p>
              <p className="text-[12px] text-[#475569]">
                This car has fewer than 3 fills with an odometer this week, so the cost per km can&apos;t come from the
                odometer. It is priced by share of km instead — a preview until you mark the readings reviewed.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={chainReview.onMarkReadingsReviewed}
            className="h-11 shrink-0 rounded-xl bg-black px-4 text-[13px] font-semibold text-white hover:bg-[#0b1026]"
          >
            Mark readings reviewed
          </button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Tile
          label="Fuel bought"
          value={money(car.fuelBought)}
          sub={
            car.gasCard != null && car.cash != null
              ? `Gas card ${money(car.gasCard)} · Cash ${money(car.cash)}`
              : 'All fills this week'
          }
        />
        <Tile
          label="Kilometres"
          value={kmText(chainless ? purposeKm : car.km)}
          sub={
            chainless
              ? 'From trips and pickups'
              : car.odoFrom != null && car.odoTo != null
                ? `Odometer ${odo(car.odoFrom)} → ${odo(car.odoTo)}`
                : 'On the odometer'
          }
        />
        {oldWay ? (
          <Tile label="Worked out with" value="Old pricing" sub={car.engineVersion ? `Engine ${car.engineVersion}` : 'Saved when locked'} />
        ) : (
          <Tile
            label="Cost per km"
            value={car.costPerKm != null ? money(car.costPerKm) : '—'}
            accent
            sub={
              car.costPerKm != null
                ? `${money(chainless ? car.total : car.fuelBought)} ÷ ${kmText(chainless ? purposeKm : car.km)}${chainless ? ' of driving' : ' on odometer'}`
                : 'No distance to price by'
            }
          />
        )}
      </div>
      {car.capNote ? (
        <p className="rounded-xl bg-[#f5f6fe] px-4 py-2 text-[12px] text-[#475569]" data-testid="who-pays-cap-note">
          {car.capNote}
        </p>
      ) : null}

      {oldWay ? (
        <div className="space-y-3 rounded-2xl bg-[#f5f6fe] p-5" data-testid="who-pays-old-way">
          <p className="text-[13px] text-[#475569]">
            Worked out with the old pricing{car.engineVersion ? ` (${car.engineVersion})` : ''}. It keeps the numbers it was
            locked with.
          </p>
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="text-[24px] font-bold leading-8 tabular-nums text-[#4338ca]">Driver pays {money(car.driver)}</span>
            <span className="hidden text-[15px] text-[#d7dbe8] sm:inline">•</span>
            <span className="text-[18px] font-bold leading-[26px] tabular-nums text-[#0b1026]">Company keeps {money(car.company)}</span>
          </div>
        </div>
      ) : (
        <>
          {/* Owner 23 Nov: one tab per platform (same look as the tabs above). Each platform tab has the same
              breakdown as All, with that platform's share; kinds with no platform (unexplained, errands,
              personal) show 0 there. */}
          {tabs ? (
            <div
              className="grid gap-1 rounded-xl bg-[#f5f6fe] p-1"
              style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}
              role="tablist"
              aria-label="Platforms"
            >
              <PlatformTab
                selected={platformTab === 'all'}
                onClick={() => setPlatformTab('all')}
                label="All"
                sub={`Driver pays ${money(car.driver)}`}
                testId="who-pays-platform-tab-all"
              />
              {tabs.map((t) => (
                <PlatformTab
                  key={t.platform}
                  selected={platformTab === t.platform}
                  onClick={() => setPlatformTab(t.platform)}
                  label={t.platform}
                  sub={`${kmText(t.tripKm)} · ${money(t.driver)}`}
                  testId={`who-pays-platform-tab-${t.platform}`}
                />
              ))}
            </div>
          ) : null}
          {selectedTab ? (
            <div className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm" data-testid={`who-pays-platform-${selectedTab.platform}`}>
              <SectionBar title={`Kind of driving · ${selectedTab.platform}`} right="Who pays" />
              {/* Owner 23 Nov: same rows as All; a kind this platform has none of shows "0 km · nothing to split". */}
              {selectedTab.rows.map((r) =>
                r.km > 0 || r.cost > 0 ? (
                  <PurposeRow
                    key={r.purpose}
                    row={r.purpose === 'uber_trips' ? { ...r, label: `${selectedTab.platform} trips` } : r}
                    preview={preview}
                    testId={`who-pays-platform-row-${selectedTab.platform}-${r.purpose}`}
                  />
                ) : (
                  <div
                    key={r.purpose}
                    className="flex items-center justify-between bg-[#f5f6fe]/40 px-5 py-3 text-[12px] text-[#475569]"
                    data-testid={`who-pays-platform-row-${selectedTab.platform}-${r.purpose}`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#d7dbe8]" aria-hidden />
                      <LabelWithTip label={r.purpose === 'uber_trips' ? `${selectedTab.platform} trips` : r.label} tip={PURPOSE_TIP[r.purpose]} />
                    </div>
                    <span className="whitespace-nowrap text-[13px] font-medium tabular-nums text-[#64748b]">0 km · nothing to split</span>
                  </div>
                ),
              )}
              {car.mutedRows.map((label) => (
                <div
                  key={label}
                  className="flex items-center justify-between bg-[#f5f6fe]/40 px-5 py-3 text-[12px] text-[#475569]"
                >
                  <div className="flex items-center gap-3">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#d7dbe8]" aria-hidden />
                    <LabelWithTip label={label} tip={TIP_BY_LABEL[label]} />
                  </div>
                  <span className="whitespace-nowrap text-[13px] font-medium tabular-nums text-[#64748b]">0 km · nothing to split</span>
                </div>
              ))}
            </div>
          ) : (
          <div className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm">
            {/* "All" = the original table: one "Trips (all platforms)" row (owner 23 Nov). */}
            <SectionBar title="Kind of driving" right="Who pays" />
            {noTrips ? (
              <p className="px-5 py-4 text-[13px] text-[#475569]">
                No trips this week — the whole {money(car.total)} goes to the leftover rule.
              </p>
            ) : null}
            {car.rows.map((r) => (
              <PurposeRow
                key={r.purpose}
                row={r.purpose === 'uber_trips' ? { ...r, label: 'Trips (all platforms)' } : r}
                preview={preview}
              />
            ))}
            {car.personalAllowance ? (
              <div className="flex items-center justify-between gap-3 px-5 py-3 text-[12px] text-[#047857]" data-testid="who-pays-allowance">
                <span>
                  Personal Allowance — earned {kmText(car.personalAllowance.km)}, company pays
                </span>
                <span className="tabular-nums">{money(car.personalAllowance.company)}</span>
              </div>
            ) : null}
            {car.noOdometer ? (
              <div className="flex items-center justify-between gap-3 px-5 py-3 text-[12px] text-[#0b1026]" data-testid="who-pays-no-odometer">
                <span>No-odometer fills: {money(car.noOdometer.cost)} split by the leftover rule</span>
                <span className="tabular-nums">
                  Driver {money(car.noOdometer.driver)} · Company {money(car.noOdometer.company)}
                </span>
              </div>
            ) : null}
            {car.mutedRows.map((label) => (
              <div
                key={label}
                className="flex items-center justify-between bg-[#f5f6fe]/40 px-5 py-3 text-[12px] text-[#475569]"
              >
                <div className="flex items-center gap-3">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#d7dbe8]" aria-hidden />
                  <LabelWithTip label={label} tip={TIP_BY_LABEL[label]} />
                </div>
                <span className="whitespace-nowrap text-[13px] font-medium tabular-nums text-[#64748b]">0 km · nothing to split</span>
              </div>
            ))}
          </div>
          )}

          <div className="flex flex-col justify-between gap-3 rounded-2xl bg-[#f5f6fe] p-5 shadow-sm sm:flex-row sm:items-center">
            <div className="flex flex-col">
              <span className="text-[12px] font-semibold tracking-[0.04em] text-[#475569]">
                {preview ? 'Total (preview)' : 'Total'}
              </span>
              <div className="mt-1 flex flex-wrap items-baseline gap-3">
                <span className="text-[24px] font-bold leading-8 tabular-nums text-[#4338ca]">Driver pays {money(car.driver)}</span>
                <span className="hidden text-[15px] text-[#d7dbe8] sm:inline">•</span>
                <span className="text-[18px] font-bold leading-[26px] tabular-nums text-[#0b1026]">
                  Company keeps {money(car.company)}
                </span>
              </div>
            </div>
            {review ? (
              review.needed ? (
                <button
                  type="button"
                  onClick={review.onMarkReviewed}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-black px-5 py-2.5 text-[13px] font-semibold text-white shadow hover:bg-[#0b1026] sm:w-auto"
                  data-testid="who-pays-mark-reviewed"
                >
                  <BadgeCheck className="h-[18px] w-[18px]" aria-hidden />
                  Mark reviewed
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-[13px] font-semibold text-[#059669]">
                  <CheckCheck className="h-4 w-4" aria-hidden /> Nothing to review
                </span>
              )
            ) : null}
          </div>
        </>
      )}

      <AddsUpLine car={car} />

      {stopToStop && stopToStop.windows > 0 ? (
        stopToStop.open === 0 ? (
          <div className="flex items-center justify-between rounded-xl bg-[#eef0f6] p-3.5 text-[#0b1026]" data-testid="who-pays-s2s">
            <div className="flex items-center gap-2 text-[13px] font-medium">
              <CheckCheck className="h-[18px] w-[18px] text-[#059669]" aria-hidden />
              <span>All fill windows on {car.plate} add up.</span>
            </div>
            <span className="text-[12px] font-semibold tabular-nums text-[#475569]">
              {stopToStop.windows} / {stopToStop.windows} checked
            </span>
          </div>
        ) : (
          <div className="flex flex-col gap-2 rounded-xl border border-[#f5c46b] bg-[#fff8e6] p-3.5 sm:flex-row sm:items-center sm:justify-between" data-testid="who-pays-s2s">
            <div className="flex items-center gap-2 text-[13px] font-medium text-[#0b1026]">
              <AlertTriangle className="h-[18px] w-[18px] text-[#b45309]" aria-hidden />
              <span>{stopToStop.summary}</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-[12px] font-semibold tabular-nums text-[#475569]">
                {stopToStop.windows - stopToStop.open} / {stopToStop.windows} add up
              </span>
              {stopToStop.onFix ? (
                <button
                  type="button"
                  onClick={stopToStop.onFix}
                  className="h-11 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-3 text-[13px] font-semibold text-[#0b1026] hover:bg-[#f8f9fe]"
                >
                  Fix fill windows
                </button>
              ) : null}
            </div>
          </div>
        )
      ) : null}
    </section>
  );
}

export function FuelWhyThisChargeSheet({
  car,
  open,
  onOpenChange,
}: {
  car: WhoPaysCar | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (!car) return null;
  const preview = car.state === 'preview' || car.previewOnly;
  const chainless = car.pricing === 'km_share_fallback';
  const kmRows = car.rows.filter((r) => r.km > 0);
  const kmTotal = kmRows.reduce((s, r) => s + r.km, 0) + (car.personalAllowance?.km || 0);
  const kmRef = chainless ? kmTotal : car.km;
  const charged = [...car.rows, ...(car.noOdometer ? [car.noOdometer] : [])].filter((r) => r.driver > 0);
  const companyAll = [...car.rows, ...(car.personalAllowance ? [car.personalAllowance] : [])].filter(
    (r) => !(r.driver > 0) && r.cost > 0,
  );
  const first = car.driverName.split(' ')[0] || car.driverName;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" hideCloseButton className="rfu w-full overflow-y-auto bg-white p-0 sm:max-w-[560px]" data-testid="why-this-charge">
        <div className="flex flex-col gap-4 p-8 max-md:p-5">
          <SheetHeader className="space-y-2 p-0">
            <div className="flex items-start justify-between gap-3">
              <SheetTitle className="text-[18px] font-semibold leading-[26px] text-[#0b1026]">
                Why {first} pays {money(car.driver)}
              </SheetTitle>
              <button
                type="button"
                aria-label="Close panel"
                onClick={() => onOpenChange(false)}
                className="flex h-11 w-9 items-center justify-center rounded-full border border-[#d7dbe8] bg-[#eef0f6] text-[#475569] hover:bg-[#e9ecf5]"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <SheetDescription asChild>
              <div className="flex flex-wrap items-center gap-2 text-[13px] text-[#475569]">
                <span className="rounded bg-[#e9ecf5] px-2 py-0.5 font-bold tabular-nums text-[#0b1026]">{car.plate}</span>
                {car.makeModel ? <span>{car.makeModel}</span> : null}
                {preview ? (
                  <span className="rounded-full bg-[#eef0f6] px-2 py-0.5 text-[12px] font-semibold text-[#475569]">
                    Preview — not charged
                  </span>
                ) : null}
              </div>
            </SheetDescription>
          </SheetHeader>

          <div className="flex flex-col gap-1 rounded-xl bg-[#f5f6fe] p-4">
            <StepTitle n={1} title="What the car cost to run" />
            <div className="rounded-lg bg-white p-3 text-[13px] font-semibold leading-relaxed tabular-nums text-[#0b1026]">
              {car.costPerKm != null ? (
                <>
                  {money(chainless ? car.total : car.fuelBought)} fuel bought ÷ {kmText(kmRef)}
                  {chainless ? ' of driving' : ' on the odometer'} ={' '}
                  <span className="font-bold text-[#4338ca]">{money(car.costPerKm)} per km</span>
                </>
              ) : (
                <>No distance to price by — the whole {money(car.total)} goes to the leftover rule.</>
              )}
            </div>
            {car.capNote ? <p className="text-[12px] text-[#475569]">{car.capNote}</p> : null}
          </div>

          <div className="flex flex-col gap-2 rounded-xl bg-[#f5f6fe] p-4">
            <div className="flex items-center justify-between">
              <StepTitle n={2} title="How the km were used" />
              <span className="text-[13px] font-semibold tabular-nums text-[#0b1026]">{kmText(kmTotal)} total</span>
            </div>
            {kmTotal > 0 ? (
              <div className="mt-1 flex h-4 w-full overflow-hidden rounded-full bg-[#e9ecf5]" aria-hidden>
                {[...kmRows, ...(car.personalAllowance ? [car.personalAllowance] : [])].map((r) => (
                  <div key={r.purpose} className={`h-full ${DOT[r.purpose]}`} style={{ width: `${(r.km / kmTotal) * 100}%` }} />
                ))}
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-2 pt-1">
              {[...kmRows, ...(car.personalAllowance ? [car.personalAllowance] : [])].map((r) => (
                <div key={r.purpose} className="flex items-center gap-2 rounded-lg bg-white px-2.5 py-1.5">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[r.purpose]}`} aria-hidden />
                  <div className="flex flex-col">
                    <span className="text-[12px] font-medium leading-tight text-[#475569]">{r.label}</span>
                    <span className="text-[13px] font-semibold tabular-nums text-[#0b1026]">{kmText(r.km)}</span>
                  </div>
                </div>
              ))}
            </div>
            {!chainless && car.km > 0 ? (
              <div className="mt-1 flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-[#059669]">
                <CheckCircle2 className="h-[18px] w-[18px]" aria-hidden />
                <span className="text-[13px] font-medium">
                  Adds up to {kmText(kmTotal)}
                  {Math.round(kmTotal) === Math.round(car.km) ? ', the same as the odometer.' : '.'}
                </span>
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-2 rounded-xl bg-[#f5f6fe] p-4">
            <StepTitle n={3} title="What the rule says the driver pays" />
            <div className="flex flex-col gap-2 rounded-lg bg-white p-3">
              {charged.map((r, i) => (
                <React.Fragment key={r.purpose}>
                  {i > 0 ? <div className="h-px bg-[#eef0f6]" /> : null}
                  <div className="flex items-center justify-between gap-3 text-[12px]">
                    <span className="font-medium text-[#475569]">{r.label}</span>
                    <span className="text-[13px] font-semibold tabular-nums text-[#0b1026]">
                      {money(r.cost)} × {pctText(r.driverPct)} = <span className="font-bold">{money(r.driver)}</span>
                    </span>
                  </div>
                </React.Fragment>
              ))}
              {companyAll.map((r) => (
                <div key={`co-${r.purpose}`} className="flex items-center justify-between gap-3 text-[12px] text-[#475569]">
                  <span>{r.label}</span>
                  <span className="rounded bg-[#e9ecf5] px-2 py-0.5 text-[12px] font-semibold">The company pays all of it</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2 rounded-xl bg-[#e0e7ff]/50 p-5 shadow-sm">
            <span className="text-[12px] font-bold tracking-[0.04em] text-[#0b1026]">{first} pays total</span>
            <span className="text-[24px] font-bold leading-8 tabular-nums text-[#4338ca]">{money(car.driver)}</span>
            <span className="text-[12px] tabular-nums text-[#475569]">
              {charged.map((r) => money(r.driver)).join(' + ') || money(0)}
            </span>
          </div>

          {car.ruleName ? (
            <p className="flex items-center gap-2 text-[13px] text-[#475569]">
              <Scale className="h-4 w-4" aria-hidden />
              {car.ruleName}
              {car.ruleFrom ? ` • applies from ${car.ruleFrom}` : ''}
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-12 w-full max-md:hidden rounded-xl border border-[#d7dbe8] bg-[#eef0f6] text-[14px] font-semibold text-[#0b1026] hover:bg-[#e9ecf5]"
          >
            Close
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function StepTitle({ n, title }: { n: number; title: string }) {
  return (
    <div className="mb-1 flex items-center gap-2">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-black max-md:bg-[#4f46e5] text-[12px] font-bold text-white">{n}</span>
      <h3 className="text-[15px] font-semibold text-[#0b1026]">{title}</h3>
    </div>
  );
}

/** The whole "Distance and who pays" body: state chip, preview comparison, one card per car. */
export function FuelWhoPaysSection({
  weeks,
  review,
  chainReview,
  stopToStopFor,
}: {
  weeks: WhoPaysDriverWeek[];
  review: WhoPaysReview | null;
  chainReview: WhoPaysChainReview | null;
  stopToStopFor: (vehicleId: string, plate: string) => WhoPaysStopToStop | null;
}) {
  const phone = usePhoneFrame() !== null;
  const [why, setWhy] = useState<WhoPaysCar | null>(null);
  const whySheet = <FuelWhyThisChargeSheet car={why} open={why != null} onOpenChange={(o) => !o && setWhy(null)} />;
  if (phone) {
    return (
      <>
        <PhoneWhoPays weeks={weeks} review={review} chainReview={chainReview} onWhy={setWhy} />
        {whySheet}
      </>
    );
  }
  if (!weeks.length) {
    return (
      <p className="rounded-2xl bg-[#f5f6fe] p-5 text-[13px] text-[#475569]" data-testid="who-pays-empty">
        No fuel this week.
      </p>
    );
  }
  const state = weeks.some((w) => w.state === 'charged')
    ? 'charged'
    : weeks.some((w) => w.state === 'preview')
      ? 'preview'
      : 'old_way';
  // The part card already shows the title and line. Owner 23 Nov: no repeat heading, no "Preview — not
  // charged" chip, no "New pricing preview" box, no "moved most" line. A charged or old-way week keeps its chip.
  return (
    <div className="space-y-5" data-testid="who-pays">
      {state !== 'preview' ? (
        <div className="flex justify-end">
          <StateChip state={state} />
        </div>
      ) : null}
      {weeks.map((w) => (
        <div key={w.driverId} className="space-y-5">
          {w.comparison ? <ComparisonCard comparison={w.comparison} /> : null}
          {w.cars.map((car) => (
            <CarCard
              key={car.key}
              car={car}
              review={car.state === 'old_way' ? null : review}
              chainReview={chainReview}
              stopToStop={stopToStopFor(car.vehicleId, car.plate)}
              onWhy={() => setWhy(car)}
            />
          ))}
        </div>
      ))}
      {whySheet}
    </div>
  );
}
