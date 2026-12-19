import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOffline } from '../providers/OfflineProvider';
import { DAYS, useSavedBlock, useSavedBlockOrg } from '../../hooks/useSavedBlock';
import { useSignalStatus } from '../../services/offline/signal';
import {
  driverInventoryApi,
  type DriverCarKitPayload,
  type DriverReportRow,
} from '../../services/driverInventoryApi';
import {
  type CarKitLoadState,
  type CarKitScreen,
  loadStateToDk6View,
} from './carKitNavigation';

function newIdempotencyKey(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

/** Plan 6 (G2-11): the last 8 weeks, at most 50 reports, kept on the phone. */
const SAVED_REPORT_WEEKS = 8;
const SAVED_REPORT_LIMIT = 50;

function deriveLoadState(payload: DriverCarKitPayload | null, error: string | null): CarKitLoadState {
  if (error) return 'load_failed';
  if (!payload) return 'loading';
  if (payload.state === 'no_vehicle') return 'no_vehicle';
  if (payload.state === 'no_kit') return 'no_kit';
  return 'ready';
}

export function useCarKitFlow(vehicleId?: string | null) {
  const [screen, setScreen] = useState<CarKitScreen>('dk1');
  const [reportItemLabel, setReportItemLabel] = useState<string | undefined>();
  const [sendError, setSendError] = useState(false);
  const [sendErrorRef, setSendErrorRef] = useState<string | null>(null);
  const [pendingDraft, setPendingDraft] = useState<{
    itemLabel: string;
    issueLabel: string;
    issueType?: string;
    note?: string;
  } | null>(null);
  /** Idempotency key of the last unsent report; reused by "Resend now". */
  const resendKeyRef = useRef<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [lastReport, setLastReport] = useState<DriverReportRow | null>(null);
  const [sending, setSending] = useState(false);
  const { addToQueue, isOnline, items: outboxItems } = useOffline();
  const offline = useSignalStatus() === 'offline';
  const org = useSavedBlockOrg();

  // Driver offline L4 (G2-10): the kit list is one saved block (14 days); a failed read keeps it.
  const kitBlock = useSavedBlock<DriverCarKitPayload>({
    screen: 'car-kit',
    params: { vehicle: vehicleId ?? '' },
    org,
    maxAgeMs: 14 * DAYS,
    readAgainOn: String(refreshKey),
    fetcher: () => driverInventoryApi.carKit(vehicleId ?? null),
  });
  const kit = kitBlock.data;
  const loadState: CarKitLoadState =
    kitBlock.state === 'loading' ? 'loading' : kit ? deriveLoadState(kit, null) : 'load_failed';

  // G2-11: My reports, last 8 weeks / 50, saved 14 days. Read while the kit or the list is open.
  const reportsBlock = useSavedBlock<DriverReportRow[]>({
    screen: 'kit-reports',
    org,
    maxAgeMs: 14 * DAYS,
    enabled: screen === 'dk4' || screen === 'dk1',
    readAgainOn: String(refreshKey),
    fetcher: async () => {
      const data = await driverInventoryApi.reports({ limit: SAVED_REPORT_LIMIT });
      const from = Date.now() - SAVED_REPORT_WEEKS * 7 * DAYS;
      return (data.items ?? [])
        .filter((r) => !r.createdAt || Date.parse(r.createdAt) >= from)
        .slice(0, SAVED_REPORT_LIMIT);
    },
  });
  const reports = useMemo(() => reportsBlock.data ?? [], [reportsBlock.data]);
  const reportsLoading = reportsBlock.state === 'loading';
  const [savedOnPhone, setSavedOnPhone] = useState(false);
  const [lastPhotoUrl, setLastPhotoUrl] = useState<string | null>(null);

  const reload = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const dismissOfflineNotice = useCallback(() => {
    setPendingDraft(null);
    setSendError(false);
    setScreen('dk1');
  }, []);

  useEffect(() => {
    setSendError(false);
  }, [vehicleId, refreshKey]);

  // G2-11: opening My reports with no signal never marks them seen; that waits for an online open
  // (it runs as soon as the signal is back while the list is open).
  const refreshKit = kitBlock.refresh;
  useEffect(() => {
    if (screen !== 'dk4' || offline) return;
    let cancelled = false;
    (async () => {
      try {
        await driverInventoryApi.markReportsSeen(vehicleId ?? kit?.vehicleId ?? null);
        if (cancelled) return;
        await refreshKit();
      } catch (err) {
        console.error('mark reports seen failed', err);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, vehicleId, refreshKey, offline]);

  const dk6View = loadStateToDk6View(sendError ? 'send_failed' : loadState);
  const showDk6 = dk6View !== null && screen !== 'dk2' && screen !== 'dk3';

  const openReportSheet = (itemLabel?: string | null) => {
    setReportItemLabel(itemLabel ?? undefined);
    setScreen('dk2');
  };

  const closeReportSheet = () => {
    setReportItemLabel(undefined);
    setScreen('dk1');
  };

  /**
   * P1.4: a kit report is saved on the phone first (one item, its id = the report's key, the real
   * photo with it) and the outbox sends it. "Resend now" is gone with the old direct send.
   */
  const submitReport = async (payload?: {
    issueType?: string;
    notes?: string;
    hasPhoto?: boolean;
    photo?: File | null;
  }) => {
    if (payload) {
      const itemLabel = reportItemLabel?.trim() || 'Kit item';
      const id = crypto.randomUUID();
      const photo = payload.photo ?? null;
      const photoBlobKey = photo ? `report:${id}:photo` : undefined;
      const capturedAt = new Date().toISOString();
      setSending(true);
      try {
        await addToQueue(
          {
            type: 'SUBMIT_KIT_REPORT',
            payload: {
              vehicleId: kit?.vehicleId ?? vehicleId ?? null,
              vehiclePlate: kit?.vehicleLabel ?? undefined,
              itemLabel,
              issueType: payload.issueType ?? 'Missing',
              notes: payload.notes?.trim() || undefined,
              capturedAt,
              photoBlobKey,
            },
          },
          { id, capturedAt: Date.parse(capturedAt), blobs: photo && photoBlobKey ? [{ key: photoBlobKey, blob: photo }] : undefined },
        );
        if (lastPhotoUrl) URL.revokeObjectURL(lastPhotoUrl);
        setLastPhotoUrl(photo ? URL.createObjectURL(photo) : null);
        setSavedOnPhone(!isOnline);
        setSendError(false);
        setSendErrorRef(null);
        setPendingDraft(null);
        setLastReport({ id, itemLabel, displayName: itemLabel, issue: payload.issueType, createdAt: capturedAt, onPhone: true });
        setScreen('dk3');
      } catch (err) {
        setSendErrorRef(err instanceof Error ? err.message.slice(0, 120) : "Couldn't save the report on this phone. Try again.");
      } finally {
        setSending(false);
      }
      return;
    }
    // No payload = "Resend now": send the saved draft again with the same key, so it never lands twice.
    const resend = !payload && pendingDraft != null && resendKeyRef.current != null;
    const itemLabel = resend ? pendingDraft!.itemLabel : reportItemLabel?.trim() || 'Kit item';
    const issueType = pendingDraft?.issueType;
    const notes = pendingDraft?.note;
    const key = resend ? resendKeyRef.current! : newIdempotencyKey('driver-report');
    resendKeyRef.current = key;
    setPendingDraft({
      itemLabel,
      issueLabel: issueType ?? 'Missing / Broken',
      issueType,
      note: notes,
    });
    setSending(true);
    try {
      const res = (await driverInventoryApi.submitReport(
        {
          itemNames: itemLabel !== 'Kit item' ? [itemLabel] : undefined,
          issueType: issueType ?? 'driver_report',
          notes: notes?.trim() || undefined,
          vehicleId: kit?.vehicleId ?? vehicleId ?? undefined,
        },
        key,
      )) as { report?: DriverReportRow };
      resendKeyRef.current = null;
      setSendError(false);
      setSendErrorRef(null);
      setLastReport(res.report ?? { itemLabel: reportItemLabel, displayName: reportItemLabel });
      setScreen('dk3');
    } catch (err) {
      console.error('report submit failed', err);
      const msg = err instanceof Error ? err.message : String(err);
      setSendErrorRef(msg.slice(0, 120) || 'SEND_FAILED');
      setSendError(true);
      setScreen('dk1');
    } finally {
      setSending(false);
    }
  };

  // P1.4: reports still on this phone are listed first, so the driver can see (and update) them.
  const reportsWithPhone = useMemo(() => {
    const onPhone: DriverReportRow[] = (outboxItems ?? [])
      .filter((i) => i.type === 'SUBMIT_KIT_REPORT' && (i.outboxState === undefined || i.outboxState === 'waiting' || i.outboxState === 'needs_look'))
      .map((i) => {
        const p = (i as Extract<typeof i, { type: 'SUBMIT_KIT_REPORT' }>).payload;
        return { id: i.id, itemLabel: p.itemLabel, displayName: p.itemLabel, issue: p.issueType, note: p.notes, status: 'sent', createdAt: p.capturedAt, onPhone: true };
      });
    return onPhone.length ? [...onPhone, ...reports] : reports;
  }, [outboxItems, reports]);

  return {
    kit,
    kitBlock,
    reportsBlock,
    loadState,
    screen,
    setScreen,
    showDk6,
    dk6View,
    reportItemLabel,
    openReportSheet,
    closeReportSheet,
    submitReport,
    sending,
    reload,
    lastReport,
    reports: reportsWithPhone,
    reportsLoading,
    pendingDraft,
    sendErrorRef,
    dismissOfflineNotice,
    savedOnPhone,
    lastPhotoUrl,
  };
}
