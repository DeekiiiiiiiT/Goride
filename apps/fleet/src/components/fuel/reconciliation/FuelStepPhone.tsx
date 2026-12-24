/** Week Reconciliation step 5 Fuel on a phone: compact rows, one part at a time; tapping a row opens it. */
import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import type { FuelRule } from '../../../types/fuel';
import { formatFuelMoney } from '../../../utils/formatFuelMoney';
import { getCoverageMatrixRows } from '../../../utils/fuelCoverageSplit';
import {
  closedLine,
  dayLabel,
  daysWaitingText,
  economyChip,
  km,
  kmL,
  odo,
  shortDay,
  type AwaitingCardFill,
  type EconomyChip,
  type PossibleFillCheck,
  type VehicleEconomyResponse,
} from '../../../utils/fuelChecksModel';
import type { WhoPaysCar, WhoPaysComparison, WhoPaysDriverWeek } from '../../../utils/fuelWhoPaysModel';
import { MoneyDialog, MoneyPopup, btn } from '../../money/moneyLook';
import { PhoneFixed } from '../../phone/PhoneFrame';
import { EmptyNote, NumberRows, PhoneChoice, PhoneRows, type PhoneRow, type Tone } from '../../trips/analytics/phoneAnalytics';
import { cn } from '../../ui/utils';
import type { CompactVehicleRow } from './CompactVehicleList';
import type { FuelChecksCar } from './FuelChecks';
import type { ImplausibleFillStop } from './FuelFinalizeStep';
import type { FuelSlidePart, FuelSlideTone } from './FuelDeskSlides';
import type { FuelQualityRow } from './FuelDataQualityStep';
import type { FuelPolicyRow } from './FuelPolicyCheckStep';
import type { FuelSettlementRow } from './FuelSettlementTable';
import type { WhoPaysChainReview, WhoPaysReview } from './FuelWhoPays';

const money = (n: number) => formatFuelMoney(n, 2);
const wide = `${btn.secondary} w-full`;
const wideMain = `${btn.primary} w-full`;

export function PhoneGroup({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h3 className="px-1 text-[16px] font-bold leading-6 text-[#0b1026]">
        {title}
        {count ? <span className="ml-1.5 font-semibold text-[#64748b]">{count}</span> : null}
      </h3>
      {children}
    </section>
  );
}

// ------------------------------------------------------------ the five parts

const PART_NAME: Record<FuelSlidePart['id'], string> = {
  checks: 'Fuel checks',
  disputes: 'Disputes',
  policy: 'Policy',
  distance: 'Who pays',
  finalize: 'Finalize',
};
const PART_TONE: Partial<Record<FuelSlideTone, string>> = { fix: 'text-[#be123c]', review: 'text-[#b45309]', done: 'text-[#047857]' };

export function PhonePartTabs({ parts, current, onPick }: { parts: FuelSlidePart[]; current: FuelSlidePart['id']; onPick: (index: number) => void }) {
  const row = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    row.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    const lists = document.querySelectorAll('[data-frame="scroll"]');
    lists[lists.length - 1]?.scrollTo({ top: 0 });
  }, [current]);
  return (
    <PhoneFixed order={5}>
      <div ref={row} role="tablist" aria-label="Fuel parts" className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
        {parts.map((p, i) => {
          const on = p.id === current;
          return (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={on}
              data-testid={`recon-fuel-part-${p.id}`}
              onClick={() => onPick(i)}
              className={cn(
                'flex min-h-12 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[15px] font-semibold',
                on ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white' : 'border border-[#e2e8f0] bg-white text-slate-700',
              )}
            >
              {p.status.tone === 'locked' ? <Lock className="h-3.5 w-3.5" aria-hidden /> : null}
              {PART_NAME[p.id]}
              {PART_TONE[p.status.tone] ? <span className={cn('text-[13px]', on ? 'text-white' : PART_TONE[p.status.tone])}>{p.status.text}</span> : null}
            </button>
          );
        })}
      </div>
    </PhoneFixed>
  );
}

// ------------------------------------------------------------ Fuel checks

const ECON_TONE: Record<EconomyChip['tone'], Tone> = { amber: 'warn', green: 'good', orange: 'warn', red: 'bad' };

export function PhoneFuelChecks({
  awaiting,
  possible,
  closed,
  carOf,
  actorNames,
  locked,
  busyId,
  loadError,
  cars,
  econ,
  econLoading,
  weekStart,
  otherFills,
  onUpload,
  onAddFill,
  onCloseWithNote,
  onReopen,
  onOpenEconomy,
  chartFor,
  children,
}: {
  awaiting: AwaitingCardFill[];
  possible: PossibleFillCheck[];
  closed: PossibleFillCheck[];
  carOf: (vehicleId: string) => FuelChecksCar;
  actorNames: Record<string, string>;
  locked: boolean;
  busyId: string | null;
  loadError: string | null;
  cars: FuelChecksCar[];
  econ: Record<string, VehicleEconomyResponse | null>;
  econLoading: Record<string, boolean>;
  weekStart: string;
  /** Null until the checks have loaded. */
  otherFills: { count: number; total: number } | null;
  onUpload?: () => void;
  onAddFill: (check: PossibleFillCheck) => void;
  onCloseWithNote: (check: PossibleFillCheck) => void;
  onReopen: (check: PossibleFillCheck) => Promise<void>;
  onOpenEconomy: (car: FuelChecksCar) => void;
  chartFor: (vehicleId: string) => React.ReactNode;
  children?: React.ReactNode;
}) {
  const [list, setList] = useState<'waiting' | 'closed' | 'economy' | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const picked = [...possible, ...closed].find((p) => p.flagId === openId) ?? null;
  const pickedCar = picked ? carOf(picked.vehicleId) : null;
  const stretch = (p: PossibleFillCheck) => `${shortDay(p.startDate)} to ${shortDay(p.endDate)}`;
  const then = (run: (check: PossibleFillCheck) => void) => () => {
    if (!picked) return;
    setOpenId(null);
    run(picked);
  };
  return (
    <div className="space-y-5" data-testid="fuel-checks">
      {loadError ? (
        <p className="rounded-2xl bg-[#ffe4e6] px-4 py-3 text-[15px] text-[#be123c]" role="alert">
          The fuel checks didn't load: {loadError}
        </p>
      ) : null}
      {possible.length > 0 ? (
        <PhoneGroup title="Possible fill not scanned" count={possible.length}>
          <PhoneRows
            label="Possible fills not scanned"
            empty=""
            rows={possible.map((p) => ({
              id: p.flagId,
              title: carOf(p.vehicleId).plate,
              sub: [stretch(p), carOf(p.vehicleId).driverName].filter(Boolean).join(' · '),
              value: km(p.stretchKm),
              valueSub: 'no fill',
              onOpen: () => setOpenId(p.flagId),
            }))}
          />
        </PhoneGroup>
      ) : null}
      {awaiting.length > 0 ? (
        <PhoneRows
          label="Card fills with no amount yet"
          empty=""
          rows={[{ id: 'waiting', title: 'Waiting for the card statement', sub: awaiting.length === 1 ? '1 card fill' : `${awaiting.length} card fills`, onOpen: () => setList('waiting') }]}
        />
      ) : null}
      {children}
      <PhoneGroup title="More">
        <PhoneRows
          label="More checks"
          empty="Nothing else to check."
          rows={[
            ...(closed.length > 0 ? [{ id: 'closed', title: 'Closed with a note', sub: closed.length === 1 ? '1 check' : `${closed.length} checks`, onOpen: () => setList('closed') }] : []),
            ...(cars.length > 0 ? [{ id: 'economy', title: 'Car economy', sub: cars.length === 1 ? '1 car' : `${cars.length} cars`, onOpen: () => setList('economy') }] : []),
            ...(otherFills && otherFills.count > 0
              ? [{
                  id: 'other',
                  title: awaiting.length + possible.length > 0 ? 'Other fills' : 'All fills',
                  sub: `${otherFills.count === 1 ? '1 fill' : `${otherFills.count} fills`} · all checked`,
                  value: money(otherFills.total),
                }]
              : []),
          ]}
        />
      </PhoneGroup>
      <MoneyDialog
        open={list === 'waiting'}
        onOpenChange={(o) => !o && setList(null)}
        title="Waiting for the card statement"
        phoneBack="Back"
        footer={onUpload && !locked ? <button type="button" className={wideMain} onClick={() => { setList(null); onUpload(); }}>Upload card statement</button> : undefined}
      >
          <PhoneRows
            label="Waiting for the card statement"
            empty=""
            rows={awaiting.map((f) => ({
              id: f.entryId || `${f.vehicleId}-${f.dateYmd}`,
              title: carOf(f.vehicleId).plate,
              sub: `${dayLabel(f.dateYmd)} · ${f.odometer != null ? `${odo(f.odometer)} km` : 'no odometer'}`,
              value: money(f.amountSoFar),
              valueSub: daysWaitingText(f.daysWaiting),
            }))}
          />
      </MoneyDialog>
      <MoneyDialog open={list === 'closed' && closed.length > 0} onOpenChange={(o) => !o && setList(null)} title="Closed with a note" phoneBack="Back">
          <PhoneRows
            label="Closed with a note"
            empty=""
            rows={closed.map((p) => ({
              id: p.flagId,
              title: carOf(p.vehicleId).plate,
              sub: stretch(p),
              value: km(p.stretchKm),
              onOpen: () => setOpenId(p.flagId),
            }))}
          />
      </MoneyDialog>
      <MoneyDialog open={list === 'economy'} onOpenChange={(o) => !o && setList(null)} title="Car economy" phoneBack="Back">
          <PhoneRows
            label="Car economy"
            empty=""
            rows={cars.map((c) => {
              const d = econ[c.vehicleId];
              const week = d?.weeks.find((w) => w.weekStart === weekStart) || d?.weeks[d.weeks.length - 1];
              const chip = week ? economyChip(week) : null;
              return {
                id: c.vehicleId,
                title: c.plate,
                sub: c.makeModel,
                value: econLoading[c.vehicleId] ? '…' : week?.kmPerLiter ? `${kmL(week.kmPerLiter)} km/L` : '—',
                chip: chip && chip.text !== 'Normal' ? { text: chip.text, tone: ECON_TONE[chip.tone] } : undefined,
                onOpen: () => onOpenEconomy(c),
              };
            })}
          />
      </MoneyDialog>
      <MoneyPopup
        open={!!picked}
        onOpenChange={(o) => !o && setOpenId(null)}
        title="Possible fill not scanned"
        description={pickedCar ? [pickedCar.plate, pickedCar.driverName].filter(Boolean).join(' · ') : undefined}
        footer={
          picked && !locked ? (
            picked.closed ? (
              <button type="button" className={wide} disabled={busyId === picked.flagId} onClick={() => void onReopen(picked).then(() => setOpenId(null))}>Reopen</button>
            ) : (
              <>
                <button type="button" className={wide} onClick={then(onCloseWithNote)}>Close with a note</button>
                <button type="button" className={wideMain} onClick={then(onAddFill)}>Add fill</button>
              </>
            )
          ) : undefined
        }
      >
        {picked ? (
          <div className="space-y-3">
            <NumberRows
              rows={[
                { label: dayLabel(picked.startDate), value: km(picked.startOdometer) },
                { label: dayLabel(picked.endDate), value: km(picked.endOdometer) },
                { label: 'Driven with no fill', value: km(picked.stretchKm), note: `Usually up to ${km(picked.p90Km)}` },
              ]}
            />
            {picked.closed ? <p className="text-[15px] leading-[22px] text-[#334155]">{closedLine(picked, actorNames)}</p> : chartFor(picked.vehicleId)}
          </div>
        ) : null}
      </MoneyPopup>
    </div>
  );
}

// ------------------------------------------------------------ cars to review

const costRows = (r: FuelQualityRow) => [
  { label: 'Fuel bought', value: formatFuelMoney(r.totalSpend) },
  { label: 'Company keeps', value: formatFuelMoney(r.companyShare) },
  { label: 'Driver’s fuel share', value: formatFuelMoney(r.driverShare) },
  { label: 'Cash from earnings', value: formatFuelMoney(r.cashFromEarnings) },
  { label: 'Net', value: formatFuelMoney(r.netPay) },
  { label: 'Unexplained', value: formatFuelMoney(r.misc) },
];

export function PhoneFuelCars({
  rows,
  anyFlagged,
  issueOf,
  chipOf,
  criticalOf,
  locked,
  onReview,
  onMarkReviewed,
  chain,
  onAddAdjustment,
  costs,
  costsOpen,
  onToggleCosts,
}: {
  rows: FuelQualityRow[];
  anyFlagged: boolean;
  issueOf: (r: FuelQualityRow) => string;
  chipOf: (r: FuelQualityRow) => string;
  criticalOf: (vehicleId: string) => number;
  locked: boolean;
  onReview: (r: FuelQualityRow) => void;
  onMarkReviewed?: (vehicleId: string) => void;
  /** Too few odometer readings: a reason is needed before the week can go on. */
  chain: { reviewed: boolean; note: string; onNote?: (v: string) => void; onSave?: () => void } | null;
  onAddAdjustment: () => void;
  costs: FuelQualityRow[];
  costsOpen: boolean;
  onToggleCosts: () => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [chainOpen, setChainOpen] = useState(false);
  const picked = rows.find((r) => r.id === openId) ?? null;
  const critical = picked ? criticalOf(picked.id) : 0;
  return (
    <>
      <PhoneGroup title="Cars to review" count={rows.length}>
        {chain ? (
          <PhoneRows
            label="Odometer readings"
            empty=""
            rows={[{
              id: 'chain',
              title: 'Odometer readings',
              sub: 'Not enough scanned this week',
              chip: chain.reviewed ? { text: 'Reviewed', tone: 'good' } : { text: 'Needs a reason', tone: 'warn' },
              onOpen: chain.reviewed ? undefined : () => setChainOpen(true),
            }]}
          />
        ) : null}
        <PhoneRows
          label="Cars to review"
          empty={anyFlagged ? 'Every flagged car is reviewed.' : 'No car needs a look this week.'}
          rows={rows.map((r) => ({
            id: r.id,
            title: `${r.plate} · ${r.driverName}`,
            sub: issueOf(r),
            value: formatFuelMoney(r.totalSpend),
            chip: { text: chipOf(r), tone: r.healthStatus === 'Red' ? 'bad' : 'warn' },
            onOpen: () => setOpenId(r.id),
          }))}
        />
        <div className={cn('grid gap-2.5', !locked && 'grid-cols-2')}>
          {!locked ? <button type="button" className={cn(btn.secondary, '!px-2')} onClick={onAddAdjustment}>Add adjustment</button> : null}
          <button type="button" className={cn(btn.secondary, '!px-2')} onClick={onToggleCosts}>All costs</button>
        </div>
      </PhoneGroup>

      <MoneyPopup
        open={!!picked}
        onOpenChange={(o) => !o && setOpenId(null)}
        title={picked?.plate ?? 'Car'}
        description={picked?.driverName}
        footer={
          picked ? (
            <>
              <button type="button" className={wide} onClick={() => { setOpenId(null); onReview(picked); }}>Review details</button>
              {!locked && onMarkReviewed ? (
                <button type="button" className={wideMain} disabled={critical > 0} onClick={() => { setOpenId(null); onMarkReviewed(picked.id); }}>Mark reviewed</button>
              ) : null}
            </>
          ) : undefined
        }
      >
        {picked ? (
          <div className="space-y-3">
            <p className="text-[15px] leading-[22px] text-[#334155]">{issueOf(picked)}</p>
            {critical > 0 && !locked ? (
              <p className="rounded-2xl bg-[#ffe4e6] px-4 py-3 text-[15px] text-[#be123c]">
                {critical} flagged fill{critical === 1 ? '' : 's'} need{critical === 1 ? 's' : ''} a decision first.
              </p>
            ) : null}
            <NumberRows rows={costRows(picked)} />
          </div>
        ) : null}
      </MoneyPopup>

      <MoneyPopup
        open={chainOpen && !!chain && !chain.reviewed}
        onOpenChange={setChainOpen}
        title="Odometer readings"
        footer={
          <button type="button" className={wideMain} disabled={!chain?.onSave || chain.note.trim().length < 8} onClick={() => { setChainOpen(false); chain?.onSave?.(); }}>
            Acknowledge &amp; continue
          </button>
        }
      >
        <div className="space-y-3">
          <p className="text-[15px] leading-[22px] text-[#334155]">Not enough fills with a scanned odometer to measure the tank exactly. The split still works from the fills you have.</p>
          <label className="block text-[14px] font-semibold text-[#334155]">
            Reason (8+ characters)
            <textarea
              className="mt-1.5 min-h-[96px] w-full rounded-2xl border border-[#d7dbe8] bg-white px-4 py-3 text-[16px] font-normal text-[#0b1026]"
              value={chain?.note ?? ''}
              onChange={(e) => chain?.onNote?.(e.target.value)}
              placeholder="For example: odometer typed in Fleet, no photo"
            />
          </label>
        </div>
      </MoneyPopup>

      <MoneyDialog open={costsOpen} onOpenChange={(o) => !o && onToggleCosts()} title="All costs" phoneBack="Back">
        <div className="space-y-3">
          {costs.length === 0 ? <EmptyNote>No spend this week.</EmptyNote> : costs.map((r) => <NumberRows key={r.id} title={`${r.plate} · ${r.driverName}`} rows={costRows(r)} />)}
        </div>
      </MoneyDialog>
    </>
  );
}

// ------------------------------------------------------------ Fuel policy

export function PhoneFuelPolicy({ policyRows, labels }: { policyRows: FuelPolicyRow[]; labels: Record<string, string> }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const picked = policyRows.find((r) => r.vehicle.id === openId) ?? null;
  const rule = picked?.fuelRule as FuelRule | undefined;
  const leftover = rule?.leftoverSplit?.mode === 'percentage' ? Number(rule.leftoverSplit.driverPercent) || 0 : 0;
  const nameOf = (r: FuelPolicyRow) => [r.vehicle.make, r.vehicle.model].filter(Boolean).join(' ');
  const plateOf = (r: FuelPolicyRow) => r.vehicle.licensePlate || nameOf(r) || 'Car';
  return (
    <div data-testid="recon-fuel-policy-bars">
      <PhoneRows
        label="Fuel policy by car"
        empty="No cars had fuel this week."
        rows={policyRows.map((r) => ({
          id: r.vehicle.id,
          title: plateOf(r),
          sub: nameOf(r),
          chip: { text: r.scenario?.name || 'No fuel policy', tone: r.scenario ? 'flat' : 'warn' },
          onOpen: () => setOpenId(r.vehicle.id),
        }))}
      />
      <MoneyPopup
        open={!!picked}
        onOpenChange={(o) => !o && setOpenId(null)}
        title={picked ? plateOf(picked) : 'Car'}
        description={picked ? picked.scenario?.name || 'No fuel policy' : undefined}
      >
        {picked ? (
          <NumberRows
            title="Company pays"
            rows={[
              ...getCoverageMatrixRows(rule).map((r) =>
                r.companyPct < 0
                  ? { label: labels[r.key] ?? r.label, value: 'Allowance', note: 'Weekly' }
                  : { label: labels[r.key] ?? r.label, value: `${r.companyPct}%`, note: `Driver pays ${r.driverPct}%` },
              ),
              { label: 'Leftover fuel', value: `${100 - leftover}%`, note: `Driver pays ${leftover}%` },
            ]}
          />
        ) : null}
      </MoneyPopup>
    </div>
  );
}

// ------------------------------------------------------------ Distance and who pays

const adds = (car: WhoPaysCar) => Math.abs(car.difference) < 0.005;
const pct = (n: number) => `${Math.round((Number(n) || 0) * 100) / 100}%`;

export function PhoneWhoPays({
  weeks,
  review,
  chainReview,
  onWhy,
}: {
  weeks: WhoPaysDriverWeek[];
  review: WhoPaysReview | null;
  chainReview: WhoPaysChainReview | null;
  onWhy: (car: WhoPaysCar) => void;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const cars = weeks.flatMap((w) => w.cars.map((car) => ({ car, comparison: w.comparison })));
  const picked = cars.find((c) => c.car.key === openKey) ?? null;
  const needsReview = (car: WhoPaysCar) => car.state !== 'old_way' && Boolean(review?.needed);
  const needsReadings = (car: WhoPaysCar) => car.pricing === 'km_share_fallback' && Boolean(chainReview?.needed);
  const chip = (car: WhoPaysCar): PhoneRow['chip'] => {
    if (!adds(car)) return { text: 'Doesn’t add up', tone: 'bad' };
    if (needsReadings(car)) return { text: 'Readings to review', tone: 'warn' };
    if (car.state === 'charged') return { text: 'Charged', tone: 'good' };
    return car.state === 'old_way' ? { text: 'Priced the old way', tone: 'flat' } : undefined;
  };
  return (
    <div className="space-y-3" data-testid="who-pays">
      <PhoneRows
        label="Who pays by car"
        empty="No fuel this week."
        rows={cars.map(({ car }) => ({
          id: car.key,
          title: `${car.plate} · ${car.driverName}`,
          sub: `${km(car.km)} · company ${money(car.company)}`,
          value: money(car.driver),
          valueSub: 'driver pays',
          chip: chip(car),
          onOpen: () => setOpenKey(car.key),
        }))}
      />
      {cars.some(({ car }) => needsReview(car)) ? <button type="button" className={wideMain} onClick={review?.onMarkReviewed} data-testid="who-pays-mark-reviewed">Mark reviewed</button> : null}
      <MoneyDialog
        open={!!picked}
        onOpenChange={(o) => !o && setOpenKey(null)}
        title={picked?.car.plate ?? 'Car'}
        description={picked ? [picked.car.driverName, picked.car.makeModel].filter(Boolean).join(' · ') : undefined}
        phoneBack="Back"
        footer={
          picked && needsReadings(picked.car) ? (
            <button type="button" className={wideMain} onClick={() => { setOpenKey(null); chainReview?.onMarkReadingsReviewed(); }}>Mark readings reviewed</button>
          ) : picked && picked.car.state !== 'old_way' ? (
            <button type="button" className={wide} onClick={() => { setOpenKey(null); onWhy(picked.car); }}>Why this charge</button>
          ) : undefined
        }
      >
        {picked ? <CarSplit key={picked.car.key} car={picked.car} comparison={picked.comparison} needsReadings={needsReadings(picked.car)} /> : null}
      </MoneyDialog>
    </div>
  );
}

function CarSplit({ car, comparison, needsReadings }: { car: WhoPaysCar; comparison: WhoPaysComparison | null; needsReadings: boolean }) {
  const [platform, setPlatform] = useState('all');
  const oldWay = car.state === 'old_way';
  const byShare = car.pricing === 'km_share_fallback';
  const drivenKm = byShare ? car.rows.reduce((s, r) => s + (r.purpose === 'unexplained_km' ? 0 : r.km), 0) : car.km;
  const tab = car.platformTabs?.find((t) => t.platform === platform) ?? null;
  const rows = tab ? tab.rows.filter((r) => r.km > 0 || r.cost > 0) : [...car.rows, ...(car.personalAllowance ? [car.personalAllowance] : []), ...(car.noOdometer ? [car.noOdometer] : [])];
  return (
    <div className="space-y-3">
      <NumberRows
        rows={[
          { label: 'Driver pays', value: money(car.driver) },
          { label: 'Company keeps', value: money(car.company) },
          { label: 'Fuel bought', value: money(car.fuelBought), note: car.gasCard != null && car.cash != null ? `Gas card ${money(car.gasCard)} · Cash ${money(car.cash)}` : undefined },
          {
            label: 'Kilometres',
            value: km(drivenKm),
            note: byShare ? 'From trips and pickups' : car.odoFrom != null && car.odoTo != null ? `Odometer ${odo(car.odoFrom)} to ${odo(car.odoTo)}` : undefined,
          },
          ...(oldWay ? [] : [{ label: 'Cost per km', value: car.costPerKm != null ? money(car.costPerKm) : '—', note: byShare ? 'Priced by share of km' : undefined }]),
        ]}
      />
      {!adds(car) ? (
        <p className="rounded-2xl bg-[#ffe4e6] px-4 py-3 text-[15px] leading-[22px] text-[#be123c]">
          Driver and company together are {money(Math.abs(car.difference))} {car.difference > 0 ? 'more' : 'less'} than the fuel bought.
        </p>
      ) : null}
      {needsReadings ? (
        <p className="rounded-2xl bg-[#fef3c7] px-4 py-3 text-[15px] leading-[22px] text-[#92400e]">Not enough odometer readings. Priced by share of km until you mark the readings reviewed.</p>
      ) : null}
      {car.capNote ? <p className="px-1 text-[14px] leading-5 text-[#475569]">{car.capNote}</p> : null}
      {!oldWay && car.platformTabs?.length ? (
        <PhoneChoice
          label="Platforms"
          value={platform}
          onChange={setPlatform}
          items={[{ id: 'all', label: 'All' }, ...car.platformTabs.map((t) => ({ id: t.platform, label: t.platform }))]}
          columns={Math.min(4, car.platformTabs.length + 1)}
        />
      ) : null}
      {oldWay ? null : rows.length ? (
        <NumberRows
          title="Driver pays for"
          rows={rows.map((r) => ({
            label: r.purpose === 'uber_trips' ? (tab ? `${tab.platform} trips` : 'Trips (all platforms)') : r.label,
            value: money(r.driver),
            note: [r.km > 0 ? km(r.km) : null, `${pct(r.driverPct)} of ${money(r.cost)}`, `company ${money(r.company)}`].filter(Boolean).join(' · '),
          }))}
        />
      ) : (
        <EmptyNote>Nothing to split.</EmptyNote>
      )}
      {comparison ? (
        <NumberRows
          title="Old and new pricing"
          rows={[
            { label: 'Charged now', value: money(comparison.oldDriver) },
            { label: 'New way', value: money(comparison.newDriver) },
          ]}
        />
      ) : null}
      {car.ruleName ? <p className="px-1 text-[14px] text-[#475569]">{car.ruleName}{car.ruleFrom ? ` · from ${car.ruleFrom}` : ''}</p> : null}
    </div>
  );
}

/** Odometer checks and More details open over the list instead of a third row of tabs. */
export function PhoneDistance({
  tab,
  onTab,
  whoPays,
  checks,
  checksSub,
  checksNeedAttention,
  more,
}: {
  tab: 'who' | 'checks' | 'more';
  onTab: (tab: 'who' | 'checks' | 'more') => void;
  whoPays: React.ReactNode;
  checks: React.ReactNode;
  checksSub: string;
  checksNeedAttention: boolean;
  more: React.ReactNode;
}) {
  const odometer: PhoneRow = { id: 'checks', title: 'Odometer checks', chip: { text: checksSub, tone: checksNeedAttention ? 'bad' : 'good' }, onOpen: () => onTab('checks') };
  const rest: PhoneRow = { id: 'more', title: 'More details', sub: 'Economy and leftover split', onOpen: () => onTab('more') };
  return (
    <div className="space-y-2.5" data-testid="fuel-distance-tabs">
      {checksNeedAttention ? <PhoneRows label="Odometer checks" empty="" rows={[odometer]} /> : null}
      {whoPays}
      <PhoneRows label="More about distance" empty="" rows={checksNeedAttention ? [rest] : [odometer, rest]} />
      <MoneyDialog open={tab !== 'who'} onOpenChange={(o) => !o && onTab('who')} title={tab === 'more' ? 'More details' : 'Odometer checks'} phoneBack="Back">
        <div className="rfu fuel-step-sheet">{tab === 'checks' ? checks : tab === 'more' ? more : null}</div>
      </MoneyDialog>
    </div>
  );
}

// ------------------------------------------------------------ Finalize

export function PhoneStillOpen({ rows }: { rows: Array<{ id: string; title: string; text: string; tone: 'bad' | 'warn'; onOpen?: () => void }> }) {
  if (!rows.length) return null;
  return (
    <div data-testid="recon-fuel-still-open">
      <PhoneGroup title="Still open" count={rows.length}>
        <PhoneRows
          label="Still open"
          empty=""
          rows={rows.map((r) => ({ id: r.id, title: <span className={cn('block whitespace-normal', r.tone === 'bad' ? 'text-[#be123c]' : 'text-[#92400e]')}>{r.title}</span>, sub: r.text, onOpen: r.onOpen }))}
        />
      </PhoneGroup>
    </div>
  );
}

/** Accept unusual fills for the week, with a reason. */
export function PhoneAcceptFills({ fills, note, onNote, busy, locked, onAccept }: { fills: ImplausibleFillStop[]; note: string; onNote: (v: string) => void; busy: boolean; locked: boolean; onAccept: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <PhoneRows label="Unusual fills" empty="" rows={[{ id: 'accept', title: 'Accept unusual fills', sub: fills.length ? (fills.length === 1 ? '1 fill' : `${fills.length} fills`) : undefined, onOpen: () => setOpen(true) }]} />
      <MoneyPopup
        open={open}
        onOpenChange={setOpen}
        title="Accept unusual fills"
        footer={<button type="button" className={wideMain} disabled={locked || busy || note.trim().length < 8} onClick={onAccept}>{busy ? 'Saving…' : 'Accept unusual fills'}</button>}
      >
        <div className="space-y-3">
          {fills.length ? (
            <NumberRows
              rows={fills.map((f) => ({
                label: f.date ? dayLabel(f.date) : '—',
                value: formatFuelMoney(f.amount),
                note: [Number(f.odometer) > 0 ? `${Number(f.odometer).toLocaleString()} km` : null, f.reasons?.[0]].filter(Boolean).join(' · '),
              }))}
            />
          ) : (
            <p className="text-[15px] leading-[22px] text-[#334155]">A fill looks unusual (price or repeated odometer). Accept it to continue.</p>
          )}
          <label className="block text-[14px] font-semibold text-[#334155]">
            Reason (8+ characters)
            <textarea
              className="mt-1.5 min-h-[96px] w-full rounded-2xl border border-[#d7dbe8] bg-white px-4 py-3 text-[16px] font-normal text-[#0b1026]"
              value={note}
              disabled={locked || busy}
              onChange={(e) => onNote(e.target.value)}
              placeholder="Why is this fill acceptable for this week?"
            />
          </label>
        </div>
      </MoneyPopup>
    </>
  );
}

/** Cars whose fuel does not add up; tap for what to look at. */
export function PhoneGapCars({ title, rows, detailFor }: { title: string; rows: CompactVehicleRow[]; detailFor: (id: string) => React.ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const picked = rows.find((r) => r.id === openId) ?? null;
  return (
    <PhoneGroup title={title} count={rows.length}>
      <PhoneRows label={title} empty="Nothing left on this step." rows={rows.map((r) => ({ id: r.id, title: r.title, sub: r.badge, value: r.right, onOpen: () => setOpenId(r.id) }))} />
      <MoneyPopup open={!!picked} onOpenChange={(o) => !o && setOpenId(null)} title={picked?.title ?? 'Car'} description={picked?.right}>
        {picked ? (
          <div className="space-y-2 text-[15px] leading-[22px] text-[#334155] [&_p]:!text-[15px] [&_p]:!leading-[22px]">
            {picked.subtitle ? <p>{picked.subtitle}</p> : null}
            {detailFor(picked.id)}
          </div>
        ) : null}
      </MoneyPopup>
    </PhoneGroup>
  );
}

export function PhoneFinalizeFacts({ used, cars }: { used: Array<{ label: string; state: string }>; cars: FuelSettlementRow[] }) {
  const [open, setOpen] = useState<'cars' | 'used' | null>(null);
  const failed = used.filter((u) => u.state === 'failed').length;
  const rows: PhoneRow[] = [];
  if (cars.length) {
    rows.push({ id: 'cars', title: cars.length === 1 ? '1 car' : `${cars.length} cars`, sub: 'What each driver pays', value: formatFuelMoney(cars.reduce((s, r) => s + (Number(r.driverShare) || 0), 0)), onOpen: () => setOpen('cars') });
  }
  if (used.length) {
    rows.push({ id: 'used', title: 'What this week used', chip: failed ? { text: `${failed} didn’t load`, tone: 'bad' } : undefined, sub: failed ? undefined : used.map((u) => u.label).join(', '), onOpen: () => setOpen('used') });
  }
  if (!rows.length) return null;
  return (
    <>
      <PhoneRows label="This week" empty="" rows={rows} />
      <MoneyPopup open={open === 'used'} onOpenChange={(o) => !o && setOpen(null)} title="What this week used">
        <NumberRows rows={used.map((u) => ({ label: u.label, value: u.state.charAt(0).toUpperCase() + u.state.slice(1) }))} />
      </MoneyPopup>
      <MoneyDialog open={open === 'cars'} onOpenChange={(o) => !o && setOpen(null)} title="What each driver pays" phoneBack="Back">
        <PhoneRows
          label="What each driver pays"
          empty=""
          rows={cars.map((r) => ({
            id: r.id,
            title: r.plate,
            sub: `Cash from earnings ${formatFuelMoney(r.cashFromEarnings)}`,
            value: formatFuelMoney(r.driverShare),
            valueSub: `Net ${formatFuelMoney(r.netPay)}`,
          }))}
        />
      </MoneyDialog>
    </>
  );
}
