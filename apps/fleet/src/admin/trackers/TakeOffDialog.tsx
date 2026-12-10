/** "Take tracker off this car?" (Stitch fleet-admin-revamp/take_tracker_off_car_overlay). In-app, never window.confirm. */
import React, { useState } from 'react';
import type { TrackerRow } from './trackersService';
import { Button, Overlay } from '../revamp/ui';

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
  const close = () => {
    if (!busy) onCancel();
  };
  return (
    <Overlay
      title="Take tracker off this car?"
      icon="power_off"
      tone="rose"
      width={520}
      onClose={close}
      footer={
        <>
          <Button onClick={close} disabled={busy}>
            Keep it on
          </Button>
          <Button kind="dangerSolid" onClick={() => void go()} disabled={busy}>
            {busy ? 'Taking off…' : 'Take off car'}
          </Button>
        </>
      }
    >
      <p className="leading-7">
        Tracker <strong className="fa-nums text-[#0f172a]">{row.trackerId}</strong>
        {row.name ? ` (${row.name})` : ''} comes off{' '}
        <strong className="text-[#0f172a]">
          {row.plate ?? row.vehicleId}
          {row.car ? ` ${row.car}` : ''}
        </strong>
        . The car keeps its past trips and pump checks. The tracker stays in the list as{' '}
        <strong className="text-[#0f172a]">Not on a car</strong>.
      </p>
      {error ? (
        <p role="alert" className="rounded-[14px] border border-[#fecdd3] bg-[#fff1f2] px-4 py-3 text-[14px] text-[#be123c]">
          {error}
        </p>
      ) : null}
    </Overlay>
  );
}
