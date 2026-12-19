/**
 * One fill — Needs a look, Cockpit look (Stitch P2: fuel_needs_a_look_sensor_retry_sheet; audit S10).
 * The driver can only retake the pump photo — drivers never type fuel numbers (owner, 12 Dec 2026).
 * Nothing here deletes the fill (FO-18); the fleet approves or rejects it.
 */
import React, { useState } from 'react';
import { AlertCircle, Camera, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../../services/api';
import { uploadEvidenceFile } from '../../../services/uploadEvidence';
import { captureNativePhoto } from '../../../utils/nativePhotoCapture';
import { actionErrorText, NeedsSignalNote, useNeedsSignal } from '../../offline/NeedsSignal';
import { CockpitSheet } from '../../cockpit/CockpitSheet';
import { InfoTip } from '../../cockpit/InfoTip';

export interface NeedsLookFill {
  id: string;
  date: Date;
  odometer?: number;
  reason?: string;
  captureId?: string;
  paidWith: string;
}

export function FuelNeedsLookSheet({
  fill,
  isOnline: _isOnline,
  onClose,
  onSaved,
}: {
  fill: NeedsLookFill | null;
  isOnline: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);

  // G3-14: a retake asked for by the fleet goes to the photo reader: online only.
  const needsSignal = useNeedsSignal();
  if (!fill) return null;

  const retake = async () => {
    if (needsSignal) return;
    const file = await captureNativePhoto('fuel', { maxSize: 1600 });
    if (!file) return;
    setBusy(true);
    try {
      const res = await uploadEvidenceFile(file, {
        evidenceType: 'fuel_receipt',
        sourceType: 'transaction',
        sourceId: fill.id,
        retentionClass: 'ephemeral',
        parentStatus: 'Pending',
        ...(fill.captureId ? { captureId: fill.captureId, photoKind: 'pump' as const } : {}),
      });
      await api.addFuelFillNumbers(fill.id, { pumpPhotoUrl: res.url });
      toast.success("New photo sent. We'll read it again.");
      onSaved();
    } catch (e) {
      toast.error(actionErrorText(e, 'Could not send the photo'));
    } finally {
      setBusy(false);
    }
  };

  const dayLabel = fill.date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const given = (fill.reason || "").trim();
  const why = given ? (/[.!?]$/.test(given) ? given : `${given}.`) : "We couldn't read the total from the pump photo.";
  const reason = `${why} Your fleet will check it. A clear photo of the pump screen helps.`;
  const row = (label: string, value: string) => (
    <div className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-[var(--ck-raised-border)] px-4">
      <span className="text-[15px] ck-muted">{label}</span>
      <span className="ck-num text-[16px] font-semibold ck-text">{value}</span>
    </div>
  );

  return (
    <CockpitSheet
      open
      onOpenChange={(open) => (!open && !busy ? onClose() : undefined)}
      dismissible={!busy}
      title={`Fuel · ${dayLabel}`}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className="ck-btn ck-btn-secondary w-full">
            Close
          </button>
          <button type="button" onClick={() => void retake()} disabled={busy || needsSignal} className="ck-btn ck-btn-primary w-full">
            {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Camera className="h-5 w-5" aria-hidden />}
            {busy ? 'Sending…' : 'Retake pump photo'}
          </button>
          {needsSignal ? <NeedsSignalNote className="flex justify-center" /> : null}
        </>
      }
    >
      <div className="flex items-center gap-1">
        <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--ck-danger-border)] px-3 text-[14px] font-medium text-[var(--ck-danger)]">
          <AlertCircle className="h-4 w-4" aria-hidden /> Needs a look
        </span>
        <InfoTip label="Why this fill needs a look" text={reason} />
      </div>
      <div className="mt-4 space-y-3">
        {fill.odometer ? row('Odometer', `${fill.odometer.toLocaleString('en-US')} km`) : null}
        {row('Paid with', fill.paidWith)}
      </div>
    </CockpitSheet>
  );
}
