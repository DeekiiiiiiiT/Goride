/**
 * One fill — Needs a look (Stitch driver screen 10; docs/fuel-log-offline-first-audit.md S10).
 * The driver can only retake the pump photo — drivers never type fuel numbers (owner, 12 Dec 2026).
 * Nothing here deletes the fill (FO-18); the fleet approves or rejects it.
 */
import React, { useState } from 'react';
import { Camera, Eye } from 'lucide-react';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetTitle } from '@roam/ui';
import { api } from '../../../services/api';
import { uploadEvidenceFile } from '../../../services/uploadEvidence';
import { captureNativePhoto } from '../../../utils/nativePhotoCapture';
import { actionErrorText, NeedsSignalNote, useNeedsSignal } from '../../offline/NeedsSignal';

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
  isOnline,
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

  const dayLabel = fill.date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

  return (
    <Sheet open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <SheetContent side="bottom" className="rounded-t-2xl p-0">
        <div className="p-5">
          <div className="mb-3 pr-10">
            <SheetTitle className="text-lg font-bold">Fuel · {dayLabel}</SheetTitle>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-600 dark:bg-red-950/40 dark:text-red-300">
            <Eye className="h-3.5 w-3.5" /> Needs a look
          </span>
          <p className="mt-3 text-sm text-slate-700 dark:text-slate-200">
            {fill.reason || "We couldn't read the total from the pump photo."} Your fleet will check it.
          </p>

          <div className="mt-4 divide-y rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {fill.odometer ? (
              <div className="flex justify-between px-4 py-3 text-sm">
                <span className="text-slate-500">Odometer</span>
                <span className="font-semibold tabular-nums">{fill.odometer.toLocaleString('en-US')} km</span>
              </div>
            ) : null}
            <div className="flex justify-between px-4 py-3 text-sm">
              <span className="text-slate-500">Paid with</span>
              <span className="font-semibold">{fill.paidWith}</span>
            </div>
          </div>

          <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">
            Take a clear photo of the pump screen so the total and litres show. We&apos;ll read it again.
          </p>

          <button
            type="button"
            onClick={() => void retake()}
            disabled={busy || needsSignal}
            className="mt-4 flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-base font-bold text-white disabled:opacity-50"
          >
            <Camera className="h-4 w-4" /> {busy ? 'Sending…' : 'Retake pump photo'}
          </button>
          {needsSignal ? <NeedsSignalNote className="mt-2 flex justify-center" /> : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
