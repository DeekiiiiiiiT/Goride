import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useOffline } from '../providers/OfflineProvider';
import type { DriverReportRow } from '../../services/driverInventoryApi';

export type ReportUpdateKind = 'found_it' | 'got_replacement' | 'still_missing';

export function useDriverReportUpdate(report: DriverReportRow, onSent?: () => void) {
  const { isOnline, addToQueue } = useOffline();
  const [kind, setKind] = useState<ReportUpdateKind>('still_missing');
  const [note, setNote] = useState('');
  const [source, setSource] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [savedOffline, setSavedOffline] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreview(null);
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  const needsPhoto = kind === 'got_replacement';
  const canSubmit = useMemo(() => {
    if (needsPhoto && !photoFile) return false;
    return true;
  }, [needsPhoto, photoFile]);

  const pickPhoto = () => fileInputRef.current?.click();

  const onPhotoSelected = (file: File | null) => {
    if (!file) return;
    setPhotoFile(file);
    setError(null);
  };

  const clearPhoto = () => {
    setPhotoFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const submit = useCallback(async () => {
    const reportId = report.id;
    if (!reportId) {
      setError('Report is missing an id');
      return;
    }
    if (!canSubmit) {
      setError('Add a photo of the replacement item');
      return;
    }
    setSending(true);
    setError(null);
    const bodyNote =
      [note.trim(), kind === 'got_replacement' && source.trim() ? `Source: ${source.trim()}` : '']
        .filter(Boolean)
        .join(' · ') || undefined;

    try {
      // P1.4: always one item on the phone with its own key; the outbox sends it. An update to a
      // report still on this phone waits for that report (and finds it by the report's key).
      const id = crypto.randomUUID();
      const photoBlobKey = photoFile ? `report-update:${id}:photo` : undefined;
      const capturedAt = new Date().toISOString();
      await addToQueue(
        {
          type: 'SUBMIT_DRIVER_REPORT_UPDATE',
          payload: {
            reportId,
            kind,
            note: bodyNote,
            vehicleId: null,
            label: `Update · ${report.itemLabel ?? report.displayName ?? 'Kit item'}`,
            photoBlobKey,
            photoFileName: photoFile?.name,
            photoMimeType: photoFile?.type,
            capturedAt,
          },
        },
        {
          id,
          capturedAt: Date.parse(capturedAt),
          blobs: photoFile && photoBlobKey ? [{ key: photoBlobKey, blob: photoFile }] : undefined,
          dependsOn: report.onPhone ? `local:report:${reportId}` : undefined,
        },
      );
      setSavedOffline(!isOnline);
      setSent(true);
      toast.success(isOnline ? 'Update sending to your fleet' : 'Saved on this phone', {
        description: isOnline ? undefined : 'It sends by itself when you have signal.',
      });
      onSent?.();
    } catch (e) {
      setPhotoUploading(false);
      setError(e instanceof Error ? e.message : 'Could not send update');
    } finally {
      setSending(false);
    }
  }, [addToQueue, canSubmit, isOnline, kind, note, onSent, photoFile, report, source]);

  return {
    kind,
    setKind,
    note,
    setNote,
    source,
    setSource,
    photoFile,
    photoPreview,
    photoUploading,
    fileInputRef,
    pickPhoto,
    onPhotoSelected,
    clearPhoto,
    needsPhoto,
    canSubmit,
    sending,
    error,
    sent,
    savedOffline,
    submit,
  };
}
