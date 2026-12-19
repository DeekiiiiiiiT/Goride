/**
 * Receipt photo box, Cockpit look (Stitch P2: receipt_details_maintenance_or_other).
 * No photo: a big photo box, Take photo, and Upload from gallery. With a photo: one row with Retake.
 * Camera kill: the photo comes back through the capture handler / restored photo, as before.
 */
import React, { useEffect } from 'react';
import { Camera, FileText, Loader2, Receipt, Upload } from 'lucide-react';
import {
  captureNativePhoto,
  clearCameraDraft,
  consumeRestoredPhoto,
  pickGalleryFile,
  registerCaptureHandler,
  saveCameraDraft,
} from '../../../utils/nativePhotoCapture';
import { toast } from 'sonner';
import { InfoTip } from '../../cockpit/InfoTip';

interface ReceiptUploaderProps {
  onFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  /** Kept for callers; Retake replaces the photo, so nothing is cleared without a new one. */
  onClear: () => void;
  previewUrl: string | null;
  isScanning: boolean;
  fileName?: string;
  label?: string;
  /** Short (i) text next to the label. */
  tip?: string;
  /** Persisted with camera draft so boot resume can reopen the right expense step. */
  draftExtras?: Record<string, unknown>;
  /** Older callers pass a hint line; the Cockpit box has no helper text. */
  hint?: string;
}

function asFileChangeEvent(file: File): React.ChangeEvent<HTMLInputElement> {
  const dt = new DataTransfer();
  dt.items.add(file);
  return { target: { files: dt.files } } as React.ChangeEvent<HTMLInputElement>;
}

export function ReceiptUploader({
  onFileSelect,
  previewUrl,
  isScanning,
  label = 'Receipt photo',
  tip,
  draftExtras,
}: ReceiptUploaderProps) {
  const deliver = (file: File) => {
    clearCameraDraft('receipt');
    onFileSelect(asFileChangeEvent(file));
  };

  useEffect(() => {
    const unsub = registerCaptureHandler('receipt', (file) => {
      toast.message('We saved your draft after the camera closed.');
      deliver(file);
    });
    void consumeRestoredPhoto('receipt').then((file) => {
      if (file) {
        toast.message('We saved your draft after the camera closed.');
        deliver(file);
      }
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCamera = async () => {
    saveCameraDraft('receipt', { label, ...draftExtras });
    const file = await captureNativePhoto('receipt');
    if (file) deliver(file);
  };

  const handleGallery = async () => {
    const file = await pickGalleryFile('image/*,application/pdf');
    if (file) deliver(file);
  };

  if (!previewUrl) {
    return (
      <div className="ck-glass p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[17px] font-semibold ck-text">{label}</p>
          {tip ? <InfoTip label={`About the ${label.toLowerCase()}`} text={tip} /> : null}
        </div>
        <button
          type="button"
          onClick={() => void handleCamera()}
          className="mt-4 flex min-h-[160px] w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[var(--ck-raised-border)] hover:bg-[var(--ck-raised)]"
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-accent">
            <Receipt className="h-8 w-8" aria-hidden />
          </span>
          <span className="inline-flex items-center gap-2 text-[16px] font-semibold ck-text">
            <Camera className="h-5 w-5" aria-hidden />
            Take photo
          </span>
        </button>
        <button type="button" onClick={() => void handleGallery()} className="ck-btn ck-btn-secondary mt-3 w-full">
          <Upload className="h-5 w-5" aria-hidden />
          Upload from gallery
        </button>
      </div>
    );
  }

  return (
    <div className="ck-glass flex items-center gap-4 p-4">
      <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-muted">
        {previewUrl.startsWith('data:image') || previewUrl.startsWith('blob:') ? (
          <img src={previewUrl} alt={label} className="h-full w-full object-cover" />
        ) : (
          <FileText className="h-6 w-6" aria-hidden />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1 text-[16px] font-semibold ck-text">
          <span className="truncate">{label.replace(/ photo$/i, '')}</span>
          {tip ? <InfoTip label={`About the ${label.toLowerCase()}`} text={tip} /> : null}
        </p>
        {isScanning ? (
          <p className="flex items-center gap-1.5 text-[13px] ck-muted" role="status">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Reading…
          </p>
        ) : null}
      </div>
      <button type="button" onClick={() => void handleCamera()} className="ck-btn ck-btn-secondary !min-h-12 shrink-0 px-4">
        Retake
      </button>
    </div>
  );
}
