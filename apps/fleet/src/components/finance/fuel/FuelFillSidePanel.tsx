/**
 * One fill-up (Stitch fill_side_panel_driver_paid_cash, fill_side_panel_gas_card_needs_a_look).
 * Replaces the old row that unfolded into a 40-field grid; every field is still here (technical ones under "Record").
 */
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy, Flag } from 'lucide-react';
import { toast } from 'sonner';
import type { FuelEntry } from '../../../types/fuel';
import { api } from '../../../services/api';
import { Dialog, SidePanel } from '../../reports/Overlay';
import { Chip, Plate, cx, jmd, r } from '../../reports/reportsUi';
import { Lines, Section, dayLabel, initialsOf, type VehicleOption } from '../ledgerUi';
import {
  checkChip,
  enteredBy,
  fillWhen,
  km,
  litres,
  lookReason,
  needsLook,
  paidBy,
  phonePlace,
  pricePerL,
  tankLabel,
} from './fuelTabModel';

function CopyRow({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  async function copy() {
    try {
      await navigator.clipboard.writeText(String(value));
      toast.success(`${label} copied`);
    } catch {
      toast.error('Could not copy');
    }
  }
  return (
    <p className={cx(r.small, r.muted, 'flex flex-wrap items-center gap-2')}>
      {label} <span className="font-mono text-[12px] break-all">{value}</span>
      <button type="button" className={cx(r.btn, 'min-h-[44px] sm:min-h-[32px] px-3 text-[13px]')} onClick={() => void copy()}>
        <Copy className="w-3.5 h-3.5" /> Copy
      </button>
    </p>
  );
}

const money2 = (n: unknown) => jmd(Math.abs(Number(n) || 0), true);

export function FuelFillSidePanel({
  entry,
  driverName,
  car,
  onClose,
}: {
  entry: FuelEntry;
  driverName: string;
  car?: VehicleOption;
  onClose: () => void;
}) {
  const [photo, setPhoto] = useState(false);
  const [more, setMore] = useState(false);
  const w = fillWhen(entry);
  const paid = paidBy(entry);
  const tank = tankLabel(entry);
  const check = checkChip(entry);
  const look = needsLook(entry);
  const reason = lookReason(entry);
  const meta = (entry.metadata || {}) as Record<string, unknown>;
  const day = String(entry.date || '').slice(0, 10);
  const plate = car?.plate || (entry as { vehiclePlate?: string }).vehiclePlate;
  const first = driverName.split(' ')[0] || 'the driver';

  const weekQuery = useQuery({
    queryKey: ['ledger', 'pay-week', entry.driverId, day],
    queryFn: () => api.getPayWeekStatus(String(entry.driverId), day),
    enabled: Boolean(entry.driverId && day),
    staleTime: 60_000,
    retry: false,
  });
  const wk = weekQuery.data;

  const economy = Number(meta.predictedEconomy);
  const variance = Number(meta.varianceFromBaseline);
  const varianceBad = Number.isFinite(variance) && Math.abs(variance) >= 15;

  const recordRows = [
    { label: 'Pay week anchor', value: entry.anchorPeriodId },
    { label: 'Litres counted for economy', value: entry.volumeContributed != null ? litres(entry.volumeContributed) : null },
    { label: 'Carried over', value: entry.isCarryover != null ? (entry.isCarryover ? `Yes${entry.carryoverVolume != null ? ` · ${litres(entry.carryoverVolume)}` : ''}` : 'No') : null },
    { label: 'Card statement match', value: entry.reconciliationStatus },
    { label: 'Expected full-tank day', value: meta.expectedAnchorDate ? String(meta.expectedAnchorDate) : null },
    { label: 'Being watched since', value: meta.observationStartedAt ? String(meta.observationStartedAt) : null },
    { label: 'Why it was changed', value: meta.editReason ? String(meta.editReason) : null },
    { label: 'Last changed', value: meta.lastEditedAt ? String(meta.lastEditedAt) : null },
    { label: 'Station check note', value: entry.deviationReason },
    { label: 'Location check', value: entry.locationStatus },
    {
      label: 'Phone location',
      value:
        entry.locationMetadata?.lat != null && entry.locationMetadata?.lng != null
          ? `${Number(entry.locationMetadata.lat).toFixed(5)}, ${Number(entry.locationMetadata.lng).toFixed(5)}`
          : null,
    },
  ].filter((x) => x.value != null && x.value !== '');

  return (
    <SidePanel
      testId="fuel-fill-panel"
      onClose={onClose}
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          Fill-up
          {paid ? <Chip tone={paid.tone}>{paid.label}</Chip> : null}
          {tank ? <Chip tone={tank === 'Full tank' ? 'indigo' : 'grey'}>{tank}</Chip> : null}
          {check ? <Chip tone={check.tone}>{check.label}</Chip> : null}
        </span>
      }
      subtitle={`${w.day}${w.time ? ` · ${w.time}` : ''}`}
      footer={
        <div className="flex justify-end">
          <button type="button" className={r.btn} onClick={onClose}>
            Close
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {look ? (
          <div className="rounded-2xl border border-[#fcd34d] bg-[#fef3c7] p-4 flex gap-3 dark:bg-[#3a2a0a] dark:border-[#92400e]" role="note">
            <Flag className="w-5 h-5 mt-0.5 shrink-0 text-[#92400e] dark:text-[#fcd34d]" aria-hidden="true" />
            <div>
              <p className={cx(r.label, r.amber)}>This fill needs a look</p>
              <p className={cx(r.small, r.amber, 'mt-1')}>{reason || 'Roam flagged this fill for a check. Compare the photo and the odometer with the last fill.'}</p>
            </div>
          </div>
        ) : null}

        {/* Who */}
        <div className={cx(r.card, 'p-4 flex items-center justify-between gap-4')}>
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-[#e2dfff] text-[#4f46e5] font-semibold shrink-0 dark:bg-[#1e1b4b] dark:text-[#a5b4fc]">
              {initialsOf(driverName || '?')}
            </span>
            <div className="min-w-0">
              <p className={cx(r.label, 'truncate')}>{driverName || 'No driver on this fill'}</p>
              {wk ? (
                <p className={cx(r.small, r.muted, 'flex items-center gap-1.5')}>
                  <span className={cx('w-2 h-2 rounded-full', wk.status === 'closed' ? 'bg-[#d97706]' : 'bg-[#059669]')} aria-hidden="true" />
                  Pay week {dayLabel(wk.weekStart)} – {dayLabel(wk.weekEnd)} · {wk.status === 'closed' ? 'closed' : 'open'}
                </p>
              ) : null}
            </div>
          </div>
          {plate ? (
            <div className="text-right shrink-0">
              <Plate plate={plate} />
              {car?.label ? <p className={cx(r.small, r.muted, 'mt-1')}>{car.label}</p> : null}
            </div>
          ) : null}
        </div>

        <Section title="Money">
          <Lines
            rows={[
              { label: 'Cost', value: money2(entry.amount), strong: true },
              { label: 'Litres', value: litres(entry.liters) },
              { label: 'Price per litre', value: pricePerL(entry, true) },
              { label: 'Paid by', value: paid?.label || '—' },
              entry.paymentSource === 'RideShare_Cash' || entry.paymentSource === 'Personal'
                ? { label: `Owed back to ${first}`, value: money2(entry.amount), className: r.blue }
                : null,
              entry.paymentSource === 'Gas_Card' && entry.transactionId
                ? {
                    label: 'Card charge',
                    value: (
                      <span className="inline-flex items-center gap-2">
                        {entry.reconciliationStatus === 'Verified' ? <Chip tone="green">Matches the card statement</Chip> : null}
                        {money2(entry.amount)}
                      </span>
                    ),
                  }
                : null,
              { label: 'Fill type', value: entry.type === 'Card_Transaction' ? 'Card charge' : entry.type === 'Reimbursement' ? 'Driver paid, pay back' : 'Typed in' },
            ]}
          />
        </Section>

        <Section title="Car">
          <Lines
            rows={[
              { label: 'Odometer', value: km(entry.odometer), className: look ? r.amber : undefined },
              Number.isFinite(economy) && economy > 0
                ? {
                    label: 'Expected fuel economy',
                    value: `${economy.toFixed(1)} km / L`,
                    sub: Number.isFinite(variance) ? `${variance > 0 ? '+' : ''}${variance.toFixed(0)}% from this car's usual` : undefined,
                    className: varianceBad ? r.amber : undefined,
                  }
                : null,
            ]}
          />
        </Section>

        <Section title="Odometer photo">
          {entry.odometerImageUrl ? (
            <div className="space-y-3">
              <button type="button" className="block w-full overflow-hidden rounded-2xl border border-[#c7c4d8]/60" onClick={() => setPhoto(true)}>
                <img src={entry.odometerImageUrl} alt="Odometer photo" className="w-full aspect-video object-cover" loading="lazy" />
              </button>
              <button type="button" className={r.btn} onClick={() => setPhoto(true)}>
                View photo
              </button>
            </div>
          ) : (
            <p className={cx(r.body, r.muted)}>No photo on this fill.</p>
          )}
        </Section>

        <Section title="Station">
          <Lines
            rows={[
              { label: 'Station', value: entry.location || entry.vendor || '—' },
              entry.stationAddress && entry.stationAddress !== entry.location ? { label: 'Address', value: entry.stationAddress } : null,
              phonePlace(entry) ? { label: 'Where the phone was', value: phonePlace(entry) } : null,
            ]}
          />
        </Section>

        <section className="space-y-2">
          <p className={cx(r.small, r.muted)}>
            {enteredBy(entry)}
            {meta.isEdited ? ' · changed since' : ''}
          </p>
          <CopyRow label="Fill ID" value={entry.id} />
          <CopyRow label="Card charge ID" value={entry.transactionId} />
          <CopyRow label="Matched station ID" value={entry.matchedStationId || (meta.matchedStationId as string | undefined)} />
          {recordRows.length ? (
            <>
              <button type="button" className={cx(r.btn, 'mt-2')} onClick={() => setMore((m) => !m)} aria-expanded={more}>
                {more ? 'Hide more details' : 'More details'}
              </button>
              {more ? <Lines rows={recordRows.map((x) => ({ label: x.label, value: String(x.value) }))} /> : null}
            </>
          ) : null}
        </section>
      </div>

      {photo && entry.odometerImageUrl ? (
        <Dialog title="Odometer photo" subtitle={`${driverName} · ${w.day}${plate ? ` · ${plate}` : ''}`} onClose={() => setPhoto(false)} width={900}>
          <img src={entry.odometerImageUrl} alt="Odometer photo" className="w-full rounded-xl object-contain max-h-[70vh]" />
        </Dialog>
      ) : null}
    </SidePanel>
  );
}
