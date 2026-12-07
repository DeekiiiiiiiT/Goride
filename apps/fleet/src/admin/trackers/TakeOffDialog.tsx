/** "Take tracker off this car?" (Stitch "take_tracker_off_car_dialog"). In-app, never window.confirm. */
import React, { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../components/ui/dialog';
import type { TrackerRow } from './trackersService';
import { btnSecondary } from './trackersUi';

export function TakeOffDialog({
  row,
  onCancel,
  onConfirm,
}: {
  row: TrackerRow;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not take the tracker off. Try again.');
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent
        hideCloseButton
        className="w-full max-w-[480px] rounded-xl border border-[#444749] bg-[#131b2e] p-6 text-[#dae2fd] shadow-[0_20px_50px_rgba(0,0,0,0.5)]"
        overlayClassName="bg-[#060e20]/80"
      >
        <DialogTitle className="text-[22px] font-semibold tracking-[-0.015em] text-white">Take tracker off this car?</DialogTitle>
        <DialogDescription className="mt-2 text-base leading-7 text-[#dae2fd]">
          Tracker <span className="text-white">{row.trackerId}</span>
          {row.name ? ` (${row.name})` : ''} comes off{' '}
          <span className="text-white">
            {row.plate ?? row.vehicleId}
            {row.car ? ` ${row.car}` : ''}
          </span>
          . The car keeps its past trips and pump checks. The tracker stays in the list as{' '}
          <span className="text-white">Not on a car</span>.
        </DialogDescription>
        {error ? (
          <p role="alert" className="mt-4 rounded-xl border border-[#93000a] bg-[#5c0010] px-4 py-3 text-sm text-[#ffb4ab]">
            {error}
          </p>
        ) : null}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className={`${btnSecondary} text-sm`} onClick={onCancel} disabled={busy}>
            Keep it on
          </button>
          <button
            type="button"
            onClick={() => void go()}
            disabled={busy}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#b91c1c] px-5 text-sm font-medium text-white hover:bg-[#991b1b] disabled:opacity-50"
          >
            {busy ? 'Taking off…' : 'Take off car'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
