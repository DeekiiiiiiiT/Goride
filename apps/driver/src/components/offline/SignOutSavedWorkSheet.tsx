/**
 * Plan 4.10 — Sign out with items saved on this phone.
 * Stitch: docs/stitch/driver-offline-driver-phone/sign_out_with_items_saved_on_this_phone.
 *
 * With nothing waiting, Sign out works as before (no sheet). With saved work the sheet explains
 * that it stays on this phone, offers "Send them first" when there is signal, and never offers
 * to remove anything. Sign out keeps waiting / Needs-a-look items locked to this driver.
 */
import React, { useCallback, useState } from 'react';
import { Send, Wifi, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { PrimaryButton, SecondaryButton, Sheet, TextButton } from '../opening/OpeningKit';
import { useAuth } from '../../contexts/AuthContext';
import { useOffline } from '../providers/OfflineProvider';
import { offlineStorage } from '../../services/offlineStorage';
import { savedWorkTotal, signOutSheetText, type SavedWorkCounts } from './signOutSavedWorkText';
import './signOutSavedWork.css';

/** Sign-out never waits long on the Fleet report. */
const REPORT_WAIT_MS = 3000;

type Busy = 'sending' | 'signing' | null;

export function SignOutSavedWorkSheet({
  counts,
  online,
  busy,
  onSendFirst,
  onSignOut,
  onStay,
}: {
  counts: SavedWorkCounts | null;
  online: boolean;
  busy: Busy;
  onSendFirst: () => void;
  onSignOut: () => void;
  onStay: () => void;
}) {
  if (!counts) return null;
  const t = signOutSheetText(counts, online);
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && busy !== 'signing') onStay();
      }}
      title={t.title}
      footer={
        <div className="sosw-actions">
          {online ? (
            <PrimaryButton onClick={onSendFirst} loading={busy === 'sending'} loadingText="Sending…" disabled={busy !== null}>
              <Send size={20} aria-hidden />
              {t.sendFirst}
            </PrimaryButton>
          ) : null}
          <SecondaryButton onClick={onSignOut} loading={busy === 'signing'} loadingText="Signing out…" disabled={busy !== null}>
            Sign out
          </SecondaryButton>
          <TextButton block onClick={onStay} disabled={busy === 'signing'}>
            Stay signed in
          </TextButton>
          <p className="sosw-quiet">{t.footer}</p>
        </div>
      }
    >
      <p className="sosw-body">{t.body}</p>
      <div className="sosw-chips" role="list">
        {counts.waiting > 0 ? (
          <span className="sosw-chip" role="listitem">
            <span className="sosw-dot sosw-dot--waiting" aria-hidden />
            Waiting to send {counts.waiting}
          </span>
        ) : null}
        {counts.needsLook > 0 ? (
          <span className="sosw-chip sosw-chip--look" role="listitem">
            <span className="sosw-dot sosw-dot--look" aria-hidden />
            Needs a look {counts.needsLook}
          </span>
        ) : null}
        {online ? (
          <span className="sosw-chip sosw-chip--good" role="listitem">
            <Wifi size={16} aria-hidden />
            Signal is good
          </span>
        ) : (
          <span className="sosw-chip sosw-chip--offline" role="listitem">
            <WifiOff size={16} aria-hidden />
            No signal
          </span>
        )}
      </div>
    </Sheet>
  );
}

/**
 * One sign-out path for every Sign out button. `requestSignOut` signs out at once when nothing
 * is saved on the phone; otherwise it opens the sheet. Render `sheet` once.
 */
export function useSignOutWithSavedWork(): { requestSignOut: () => Promise<void>; sheet: React.ReactNode } {
  const { signOut } = useAuth();
  const { isOnline, processQueue, reportOutboxNow } = useOffline();
  const [counts, setCounts] = useState<SavedWorkCounts | null>(null);
  const [busy, setBusy] = useState<Busy>(null);

  const readCounts = async (): Promise<SavedWorkCounts> => {
    try {
      return await offlineStorage.counts();
    } catch {
      // Can't read the phone store: sign out anyway. The wipe never touches waiting work.
      return { waiting: 0, needsLook: 0 };
    }
  };

  const finishSignOut = useCallback(async () => {
    setBusy('signing');
    try {
      if (isOnline && reportOutboxNow) {
        await Promise.race([reportOutboxNow().catch(() => undefined), new Promise((r) => setTimeout(r, REPORT_WAIT_MS))]);
      }
      await signOut();
    } finally {
      setBusy(null);
      setCounts(null);
    }
  }, [isOnline, reportOutboxNow, signOut]);

  const requestSignOut = useCallback(async () => {
    const c = await readCounts();
    if (savedWorkTotal(c) === 0) {
      await finishSignOut();
      return;
    }
    setCounts(c);
  }, [finishSignOut]);

  const sendFirst = useCallback(async () => {
    setBusy('sending');
    try {
      await processQueue(true);
    } finally {
      setBusy(null);
    }
    const left = await readCounts();
    if (savedWorkTotal(left) === 0) {
      toast.success('Everything is sent. Signing you out.');
      await finishSignOut();
      return;
    }
    setCounts(left);
  }, [finishSignOut, processQueue]);

  const sheet = (
    <SignOutSavedWorkSheet
      counts={counts}
      online={isOnline}
      busy={busy}
      onSendFirst={() => void sendFirst()}
      onSignOut={() => void finishSignOut()}
      onStay={() => setCounts(null)}
    />
  );

  return { requestSignOut, sheet };
}
