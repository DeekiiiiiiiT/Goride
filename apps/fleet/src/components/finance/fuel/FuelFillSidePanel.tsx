/**
 * One fill-up (Stitch fill_side_panel_driver_paid_cash, fill_side_panel_gas_card_needs_a_look).
 * Owner trimmed it (10 Dec): no owed-back, fill type, since-last-full-tank, fuel economy, IDs or "More details".
 */
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Flag } from 'lucide-react';
import type { FuelEntry } from '../../../types/fuel';
import { api } from '../../../services/api';
import { LedgerPanel, LedgerSheet, SoftChip, btn, phoneBtn, softTone } from '../ledgerPhone';
import { Chip, Plate, cx, r } from '../../reports/reportsUi';
import { Lines, Section, dayLabel, initialsOf, type VehicleOption, jmd } from '../ledgerUi';
import {
  checkChip,
  fillWhen,
  km,
  litres,
  lookReason,
  needsLook,
  odometerPhoto,
  paidBy,
  phonePlace,
  pricePerL,
  receiptPhoto,
  tankLabel,
} from './fuelTabModel';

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
  const [photo, setPhoto] = useState<null | 'odometer' | 'pump'>(null);
  const w = fillWhen(entry);
  const paid = paidBy(entry);
  const tank = tankLabel(entry);
  const check = checkChip(entry);
  const look = needsLook(entry);
  const reason = lookReason(entry);
  const day = String(entry.date || '').slice(0, 10);
  const plate = car?.plate || (entry as { vehiclePlate?: string }).vehiclePlate;

  const weekQuery = useQuery({
    queryKey: ['ledger', 'pay-week', entry.driverId, day],
    queryFn: () => api.getPayWeekStatus(String(entry.driverId), day),
    enabled: Boolean(entry.driverId && day),
    staleTime: 60_000,
    retry: false,
  });
  const wk = weekQuery.data;

  const odoPhoto = odometerPhoto(entry);
  const pumpPhoto = receiptPhoto(entry);

  return (
    <LedgerPanel
      testId="fuel-fill-panel"
      onClose={onClose}
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          Fill-up
          {paid ? <SoftChip tone={softTone(paid.tone)}>{paid.label}</SoftChip> : null}
          {tank ? <SoftChip tone={tank === 'Full tank' ? 'indigo' : 'grey'}>{tank}</SoftChip> : null}
          {check ? <SoftChip tone={softTone(check.tone)}>{check.label}</SoftChip> : null}
        </span>
      }
      subtitle={`${w.day}${w.time ? ` · ${w.time}` : ''}`}
      footer={
        <div className="flex lg:justify-end">
          <button type="button" className={cx(btn.secondary, 'max-lg:w-full lg:!h-11')} onClick={onClose}>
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
        <div className="rounded-[20px] border border-[#eef0f6] bg-[#f5f6fe] p-4 flex items-center justify-between gap-4 dark:border-slate-800 dark:bg-slate-800/60">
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
              entry.paymentSource === 'Gas_Card' && entry.transactionId
                ? {
                    label: 'Card charge',
                    value: (
                      <span className="inline-flex items-center gap-2">
                        {entry.reconciliationStatus === 'Verified' || (entry.metadata as { jaaMatchedStatementId?: string } | undefined)?.jaaMatchedStatementId ? <Chip tone="green">Matches the card statement</Chip> : null}
                        {money2(entry.amount)}
                      </span>
                    ),
                  }
                : null,
            ]}
          />
        </Section>

        <Section title="Car">
          <Lines
            rows={[
              { label: 'Odometer', value: km(entry.odometer), className: look ? r.amber : undefined },
            ]}
          />
        </Section>

        <Section title="Odometer photo">
          {odoPhoto ? (
            <div className="space-y-3">
              <button type="button" className="block w-full overflow-hidden rounded-2xl border border-[#c7c4d8]/60" onClick={() => setPhoto('odometer')}>
                <img src={odoPhoto} alt="Odometer photo" className="w-full aspect-video object-cover" loading="lazy" />
              </button>
              <button type="button" className={cx(btn.secondary, 'max-lg:w-full lg:!h-11')} onClick={() => setPhoto('odometer')}>
                View photo
              </button>
            </div>
          ) : (
            <p className={cx(r.body, r.muted)}>No photo on this fill.</p>
          )}
        </Section>

        {pumpPhoto ? (
          <Section title="Pump photo">
            <button type="button" className="block w-full overflow-hidden rounded-2xl border border-[#c7c4d8]/60" onClick={() => setPhoto('pump')}>
              <img src={pumpPhoto} alt="Pump photo" className="w-full aspect-video object-cover" loading="lazy" />
            </button>
          </Section>
        ) : null}

        <Section title="Station">
          <Lines
            rows={[
              { label: 'Station', value: entry.location || entry.vendor || '—' },
              entry.stationAddress && entry.stationAddress !== entry.location ? { label: 'Address', value: entry.stationAddress } : null,
              phonePlace(entry) ? { label: 'Where the phone was', value: phonePlace(entry) } : null,
            ]}
          />
        </Section>

      </div>

      {photo && (photo === 'pump' ? pumpPhoto : odoPhoto) ? (
        <LedgerSheet
          testId="fuel-photo-sheet"
          title={photo === 'pump' ? 'Pump photo' : 'Odometer photo'}
          subtitle={[driverName, w.day, plate].filter(Boolean).join(' · ')}
          onClose={() => setPhoto(null)}
          footer={
            <button type="button" className={cx(phoneBtn.secondary, 'lg:w-auto lg:ml-auto lg:flex')} onClick={() => setPhoto(null)}>
              Close
            </button>
          }
        >
          <img
            src={String(photo === 'pump' ? pumpPhoto : odoPhoto)}
            alt={photo === 'pump' ? 'Pump photo' : 'Odometer photo'}
            className="w-full rounded-[20px] object-contain max-h-[60vh] bg-[#0b1026]/5"
          />
          {photo === 'odometer' ? (
            <p className={cx(r.body, r.muted, 'mt-3 text-center')}>
              Odometer on this fill: <b className="font-semibold text-[#0b1026] dark:text-slate-100">{km(entry.odometer)}</b>
            </p>
          ) : null}
        </LedgerSheet>
      ) : null}
    </LedgerPanel>
  );
}
