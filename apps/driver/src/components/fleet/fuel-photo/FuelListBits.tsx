/**
 * Fuel list pieces for the photos-first flow, Cockpit look (Stitch P2: expenses_fuel_refuel_gauge).
 * Chips: On this phone (gold) · Sent · Read (mint) · Needs a look (red).
 * Items waiting on the phone are shown but can never be deleted here (FO-18).
 */
import { useAuth } from '../../../contexts/AuthContext';
import React from 'react';
import { Check, Eye, Fuel, Send, Smartphone } from 'lucide-react';
import type { OfflineAction } from '../../../types/offline';
import type { FuelFillChip as ChipKind } from './fuelPhotoFill';
import { Chip } from '../expenses/ExpenseListParts';
import { jmd } from '../../cockpit/money';

export function FuelFillChip({ chip }: { chip: ChipKind }) {
  if (chip === 'on_phone') return <Chip tone="gold" icon={Smartphone}>On this phone</Chip>;
  if (chip === 'sent') return <Chip tone="neutral" icon={Send}>Sent</Chip>;
  if (chip === 'read') return <Chip tone="mint" icon={Check}>Read</Chip>;
  return <Chip tone="danger" icon={Eye}>Needs a look</Chip>;
}

/** "1 fill on this phone · It sends by itself when you have signal · Send now". */
export function FuelPhoneWaitingCard({ count, onSendNow }: { count: number; onSendNow: () => void }) {
  // P0.6: with the sending lock on (sign-in refused), nothing sends by itself until the driver signs in.
  const { sendLocked } = useAuth();
  return (
    <div className="ck-glass flex items-center gap-3 p-4" role="status">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-gold">
        <Smartphone className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[16px] font-semibold ck-text">
          {count} fill{count === 1 ? '' : 's'} on this phone
        </p>
        <p className="text-[13px] ck-muted">
          {sendLocked ? 'Sign in again to send it. It stays on this phone.' : 'It sends by itself when you have signal.'}
        </p>
      </div>
      {sendLocked ? null : (
        <button type="button" onClick={onSendNow} className="ck-btn ck-btn-secondary !min-h-12 shrink-0 px-4">
          Send now
        </button>
      )}
    </div>
  );
}

function fuelQueueItems(queue: OfflineAction[]) {
  return queue.filter(
    (q) => q.type === 'SUBMIT_FUEL_EXPENSE' || q.type === 'SUBMIT_GAS_CARD_ANCHOR' || q.type === 'SUBMIT_SPLIT_FUEL_FILL',
  );
}

export function fuelQueueCount(queue: OfflineAction[]): number {
  return fuelQueueItems(queue).length;
}

/** Fills still on the phone, newest first, above the fills the server has (rows inside the list card). */
export function FuelPhoneHeldRows({ queue }: { queue: OfflineAction[] }) {
  const items = fuelQueueItems(queue).sort((a, b) => b.timestamp - a.timestamp);
  if (!items.length) return null;
  return (
    <>
      {items.map((item) => {
        const when = new Date(item.timestamp);
        const day = when.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
        const time = when.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
        const paid =
          item.type === 'SUBMIT_GAS_CARD_ANCHOR' ? 'Gas Card' : item.type === 'SUBMIT_SPLIT_FUEL_FILL' ? 'Gas Card + Cash' : 'Cash';
        const tx = item.type === 'SUBMIT_FUEL_EXPENSE' ? item.payload.transaction : null;
        const amount = tx && Number(tx.amount) ? Math.abs(Number(tx.amount)) : null;
        const liters = tx?.metadata?.fuelVolume ? Number(tx.metadata.fuelVolume) : null;
        const plate = String(tx?.vehiclePlate || tx?.metadata?.vehiclePlate || '');
        return (
          <div key={item.id} className="flex w-full min-w-0 items-start gap-3 border-l-[3px] border-l-[var(--ck-gold)] px-4 py-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-accent">
              <Fuel className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 truncate text-[16px] font-semibold ck-text">Fuel</p>
                {amount ? (
                  <p className="ck-num shrink-0 text-[16px] font-bold ck-text">{jmd(amount)}</p>
                ) : (
                  <p className="shrink-0 text-[14px] italic ck-muted">Amount coming</p>
                )}
              </div>
              <p className="mt-0.5 truncate text-[13px] ck-muted">
                {[`${day}, ${time}`, liters ? `${liters} L` : null, plate || null].filter(Boolean).join(' · ')}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <FuelFillChip chip="on_phone" />
                <Chip tone="neutral">{paid}</Chip>
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}
