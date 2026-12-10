/**
 * One trip, in a side panel (Stitch "Trip side panel" — typed in / Uber with statement lines / closed week).
 * Reads the stored trip (trips/ledger-trip), so it shows everything the list leaves out.
 */
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { PaymentLinesPanel, getTripNetIncome, isAppLoggedTrip } from '@roam/platform-ops-ui';
import { api } from '../../../services/api';
import type { Trip } from '../../../types/data';
import { SidePanel } from '../../reports/Overlay';
import { Chip, Plate, cx, jmd, r } from '../../reports/reportsUi';
import { shortDay } from './LogTripsDialog';
import {
  initials,
  isCancelled,
  isCourier,
  kmLabel,
  minutesLabel,
  personName,
  platformName,
  statusLabel,
  whenParts,
} from './tripsTabModel';

const TZ = 'America/Jamaica';

function jamaicaDay(iso: string | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Pay weeks run Monday to Sunday. */
export function payWeekOf(day: string): { start: string; end: string } {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const start = d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() + 6);
  return { start, end: d.toISOString().slice(0, 10) };
}

export function hasRoute(trip: Trip): boolean {
  const route = trip.route as unknown;
  const pts = Array.isArray(route)
    ? route
    : route && typeof route === 'object' && Array.isArray((route as { points?: unknown }).points)
      ? (route as { points: unknown[] }).points
      : [];
  if (pts.length > 1) return true;
  return trip.startLat != null && trip.startLng != null && trip.endLat != null && trip.endLng != null;
}

function Section({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="pt-5 first:pt-0">
      <div className="flex items-center justify-between gap-3 mb-2">
        <h3 className={cx(r.label, r.muted)}>{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function Lines({ rows }: { rows: Array<{ label: string; value: React.ReactNode; strong?: boolean; accent?: boolean }> }) {
  return (
    <dl className="rounded-2xl border border-[#c7c4d8]/70 bg-[#ffffff] divide-y divide-[#c7c4d8]/60 dark:bg-[#16161f] dark:border-[#2a2a35] dark:divide-[#2a2a35]">
      {rows.map((row) => (
        <div key={row.label} className={cx('flex items-start justify-between gap-4 px-4 py-3', row.strong && 'bg-[#f2f3ff] dark:bg-[#1f1f2a]')}>
          <dt className={cx(r.body, row.strong && 'font-semibold')}>{row.label}</dt>
          <dd className={cx(r.body, 'text-right tabular-nums break-words max-w-[60%]', row.strong && 'font-semibold', row.accent && 'font-semibold text-[#3525cd] dark:text-[#a5b4fc]')}>
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const dash = <span className={r.faint}>—</span>;
function cash(v: unknown): React.ReactNode {
  const n = Number(v);
  return v == null || !Number.isFinite(n) ? dash : jmd(n, true);
}

export function TripSidePanel({
  trip: listTrip,
  carLabel,
  plate,
  canEdit,
  onClose,
  onEdit,
  onDelete,
  onViewRoute,
  onOpenWeekRecon,
}: {
  trip: Trip;
  carLabel?: string;
  plate?: string;
  canEdit: boolean;
  onClose: () => void;
  onEdit: (trip: Trip) => void;
  onDelete: (trip: Trip, weekOpen: boolean) => void;
  onViewRoute: (trip: Trip) => void;
  onOpenWeekRecon?: (weekStart: string) => void;
}) {
  const stored = useQuery({
    queryKey: ['ledger', 'trips', 'stored', listTrip.id],
    queryFn: () => api.getStoredTrip(listTrip.id),
    staleTime: 30_000,
  });
  const trip = (stored.data?.trip || listTrip) as Trip & { cancelActor?: string };
  const weekOpen = stored.data ? stored.data.weekOpen : true;
  const typedIn = isAppLoggedTrip(trip);
  const platform = platformName(trip.platform);
  const name = personName(trip.driverName);
  const first = name.split(' ')[0];
  const when = whenParts(trip.requestTime || trip.date);
  const day = jamaicaDay(trip.requestTime || trip.date);
  const week = day ? payWeekOf(day) : null;
  const cancelled = isCancelled(trip);
  const net = getTripNetIncome(trip as never);
  const amount = Number(trip.amount) || 0;
  const routeOk = hasRoute(trip);
  const canChange = canEdit && typedIn && weekOpen && !!stored.data;

  const money: Array<{ label: string; value: React.ReactNode; strong?: boolean; accent?: boolean }> = [];
  if (cancelled) {
    money.push({ label: 'Who cancelled', value: statusLabel(trip).replace('Cancelled by ', '').replace(/^Cancelled$/, '—') });
    if (trip.cancellationReason) money.push({ label: 'Reason', value: trip.cancellationReason });
    money.push({ label: 'Cancel fee', value: cash(trip.cancellationFee ?? 0) });
    if (amount > 0) money.push({ label: 'Fare it would have been', value: cash(amount) });
  } else {
    money.push({ label: 'Fare', value: cash(trip.amount) });
    if (platform === 'InDrive' && trip.indriveServiceFee != null) {
      const pct = trip.indriveServiceFeePercent != null ? ` (${Math.round(Number(trip.indriveServiceFeePercent))}%)` : '';
      money.push({ label: 'InDrive fee', value: `−${jmd(Number(trip.indriveServiceFee), true)}${pct}` });
      money.push({ label: "After InDrive's fee", value: cash(trip.indriveNetIncome ?? net), strong: true });
    } else if (net != null) {
      if (platform !== 'Roam' && amount > net) money.push({ label: `${platform} fee`, value: `−${jmd(amount - net, true)}` });
      money.push({ label: 'Net', value: cash(net), strong: true });
    }
  }
  money.push({ label: 'Payment', value: trip.paymentMethod || dash });
  money.push({ label: `Cash ${first} collected`, value: cash(trip.cashCollected ?? 0), accent: true });

  const tripRows: Array<{ label: string; value: React.ReactNode }> = [
    { label: 'Km', value: trip.distance != null ? kmLabel(trip.distance).replace(' km', '') : dash },
    { label: 'Time', value: minutesLabel(trip.duration) },
    { label: 'Pickup', value: trip.pickupLocation && trip.pickupLocation !== 'Manual Entry' ? trip.pickupLocation : dash },
    ...((trip.intermediateStops || []) as Array<{ address?: string }>)
      .filter((s) => s.address)
      .map((s, i) => ({ label: `Stop ${i + 1}`, value: s.address as string })),
    { label: 'Dropoff', value: trip.dropoffLocation || dash },
    { label: 'Note', value: trip.notes || dash },
  ];

  async function copyId() {
    try {
      await navigator.clipboard.writeText(trip.id);
      toast.success('Trip ID copied');
    } catch {
      toast.error('Could not copy');
    }
  }

  const footer = typedIn ? (
    weekOpen ? (
      <div className="flex flex-wrap items-center justify-between gap-3">
        {canChange ? (
          <button type="button" className={r.btnDanger} onClick={() => onDelete(trip, weekOpen)}>
            Delete trip
          </button>
        ) : (
          <span />
        )}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-col items-center">
            <button type="button" className={r.btn} disabled={!routeOk} onClick={() => onViewRoute(trip)}>
              View route
            </button>
            {!routeOk ? <span className={cx(r.xs, r.muted, 'mt-1')}>No places saved</span> : null}
          </div>
          {canChange ? (
            <button type="button" className={r.btnPrimary} onClick={() => onEdit(trip)}>
              Edit trip
            </button>
          ) : null}
        </div>
      </div>
    ) : (
      <div className="flex justify-end">
        <button type="button" className={r.btn} disabled={!routeOk} onClick={() => onViewRoute(trip)}>
          View route
        </button>
      </div>
    )
  ) : (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className={cx(r.small, r.muted)}>Uploaded trips can't be edited or deleted here.</p>
      <button type="button" className={r.btn} disabled={!routeOk} onClick={() => onViewRoute(trip)}>
        View route
      </button>
    </div>
  );

  return (
    <SidePanel
      testId="trip-side-panel"
      onClose={onClose}
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          Trip
          <span
            className={cx(
              'inline-flex px-2.5 py-0.5 rounded-full',
              r.xs,
              platform === 'InDrive'
                ? 'bg-[#ccfbf1] text-[#0f766e] dark:bg-[#042f2e] dark:text-[#5eead4]'
                : platform === 'Roam'
                  ? r.tone.indigo
                  : 'bg-[#131b2e] text-[#ffffff] dark:bg-[#f8fafc] dark:text-[#0b0b14]',
            )}
          >
            {platform}
          </span>
          {isCourier(trip) ? <Chip tone="amber">Courier</Chip> : null}
          <Chip tone={cancelled ? 'red' : 'green'}>{statusLabel(trip)}</Chip>
          <Chip tone={typedIn ? 'grey' : 'indigo'}>{typedIn ? 'Typed in' : `From ${platform} file`}</Chip>
        </span>
      }
      subtitle={`${when.day} · ${when.time}`}
      footer={footer}
    >
      <div className="divide-y divide-transparent space-y-1">
        {stored.isError ? (
          <div className="mb-4 rounded-2xl border border-[#fcd34d] bg-[#fef3c7] p-3 dark:bg-[#3a2a0a] dark:border-[#92400e]">
            <p className={cx(r.small, r.amber)}>Showing the list details only — the full trip didn't load.</p>
          </div>
        ) : null}

        {typedIn && stored.data && !weekOpen ? (
          <div className="mb-4 rounded-2xl border border-[#fcd34d] bg-[#fef3c7] p-4 dark:bg-[#3a2a0a] dark:border-[#92400e]" data-testid="trip-closed-week">
            <div className="flex gap-3">
              <AlertTriangle className="w-5 h-5 shrink-0 text-[#92400e] dark:text-[#fcd34d]" aria-hidden="true" />
              <div className="space-y-3">
                <p className={cx(r.label, r.amber)}>
                  {first}'s pay week{week ? ` ${shortDay(week.start)} – ${shortDay(week.end)}` : ''} is closed
                </p>
                <p className={cx(r.small, 'text-[#92400e] dark:text-[#fcd34d]')}>
                  This trip is part of a closed week, so it can't be changed or deleted.
                </p>
                {onOpenWeekRecon && week ? (
                  <button type="button" className={r.btn} onClick={() => onOpenWeekRecon(week.start)}>
                    Open Week Reconciliation
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        <Section title="Who">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#c7c4d8]/70 bg-[#f2f3ff] p-4 dark:bg-[#1f1f2a] dark:border-[#2a2a35]">
            <div className="flex items-center gap-3 min-w-0">
              <span className="inline-flex items-center justify-center w-11 h-11 shrink-0 rounded-full bg-[#e2dfff] text-[#3525cd] font-semibold dark:bg-[#1e1b4b] dark:text-[#a5b4fc]">
                {initials(name)}
              </span>
              <div className="min-w-0">
                <p className={cx(r.label, 'truncate')}>{name}</p>
                {week ? (
                  <p className={cx(r.small, r.muted, 'flex items-center gap-1.5')}>
                    <span className={cx('w-2 h-2 rounded-full', weekOpen ? 'bg-[#006e4c]' : 'bg-[#d97706]')} aria-hidden="true" />
                    Pay week {shortDay(week.start)} – {shortDay(week.end)} · {stored.data ? (weekOpen ? 'open' : 'closed') : '…'}
                  </p>
                ) : null}
              </div>
            </div>
            {plate ? (
              <div className="text-right">
                <Plate plate={plate} />
                {carLabel ? <p className={cx(r.xs, r.muted, 'mt-1')}>{carLabel}</p> : null}
              </div>
            ) : null}
          </div>
        </Section>

        <Section title="Money">
          <Lines rows={money} />
        </Section>

        {platform === 'Uber' ? (
          <Section
            title="Statement check"
            right={
              trip.paymentLineRollupMatch === undefined ? null : trip.paymentLineRollupMatch ? (
                <Chip tone="green">Matches</Chip>
              ) : (
                <Chip tone="amber">Check</Chip>
              )
            }
          >
            <PaymentLinesPanel tripId={trip.id} batchId={trip.batchId} platform={trip.platform} />
            <p className={cx(r.small, r.muted, 'mt-2')}>
              Uber files sometimes split a trip's money across lines. Check this trip in the Uber driver app if it matters.
            </p>
          </Section>
        ) : null}

        <Section title="Trip">
          {stored.isLoading ? <div className={cx(r.skeleton, 'h-40 w-full')} /> : <Lines rows={tripRows} />}
        </Section>

        <Section title="Record">
          <p className={cx(r.small, r.muted)}>
            {typedIn ? 'Typed in' : `From the ${platform} file`}
            {trip.updatedAt ? ` · last saved ${whenParts(String(trip.updatedAt)).day}, ${whenParts(String(trip.updatedAt)).time}` : ''}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <span className={cx(r.small, r.muted, 'font-mono truncate')}>Trip ID {trip.id}</span>
            <button type="button" className={cx(r.btn, '!min-h-[36px] !px-3 text-[13px]')} onClick={() => void copyId()}>
              <Copy className="w-3.5 h-3.5" /> Copy
            </button>
          </div>
        </Section>
      </div>
    </SidePanel>
  );
}
