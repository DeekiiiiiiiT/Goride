/**
 * Driver offline L1: the shared words under a read-only block (plan 4.6 / 6.1).
 * Online with a fresh answer it shows nothing.
 */
import React from 'react';
import { History, RefreshCw } from 'lucide-react';
import { cn } from '@roam/ui';
import { useSignalStatus } from '../../services/offline/signal';
import { lastUpdatedLabel } from '../../services/offline/savedIdentity';
import type { SavedBlockState } from '../../hooks/useSavedBlock';
import { useDriver } from '../../contexts/DriverContext';
import { useAlert, type AppAlert } from '../frame/alertsStore';

export const NO_SAVED_COPY = 'No saved copy on this phone. Connect to see this.';
export const TOO_OLD = 'This saved copy is too old. Connect to see the latest.';
export const COULD_NOT_UPDATE = "Couldn't update. Showing the saved copy.";

export interface SavedCopyNoteBlock {
  state: SavedBlockState;
  updatedAt: number | null;
  refreshing: boolean;
  refreshFailed: boolean;
  refresh: () => Promise<void>;
}

/** True when the block has numbers to show (fresh or saved). */
export function hasFigures(b: Pick<SavedCopyNoteBlock, 'state'>): boolean {
  return b.state === 'live' || b.state === 'saved';
}

/**
 * One note for one or more blocks shown together. Several blocks: the oldest saved time is shown,
 * and "No saved copy" wins over "too old" (whichever block lacks figures shows a dash).
 *
 * It lives in the bell, so it never moves the page. Only a screen with nothing else to show keeps
 * the message on the page, in the empty space; `bellOnly` is for screens that still show figures
 * as dashes.
 */
export function SavedCopyNote({
  blocks,
  className,
  bellOnly = false,
}: {
  blocks: SavedCopyNoteBlock[];
  className?: string;
  bellOnly?: boolean;
}) {
  const signal = useSignalStatus();
  const { profileUpdatedAt } = useDriver();
  const missing = blocks.find((b) => b.state === 'none');
  const tooOld = blocks.find((b) => b.state === 'too_old');
  const shown = blocks.filter(hasFigures);
  const times = blocks.map((b) => b.updatedAt).filter((t): t is number => typeof t === 'number');
  const oldest = times.length ? Math.min(...times) : null;
  const failed = blocks.some((b) => b.refreshFailed);
  const refreshing = blocks.some((b) => b.refreshing);
  const retry = () => {
    blocks.forEach((b) => void b.refresh());
  };

  // The bell's Offline line already says the same time: don't say it twice.
  const topLine = signal !== 'online' && profileUpdatedAt ? lastUpdatedLabel(profileUpdatedAt) : null;
  const timeLine = oldest ? lastUpdatedLabel(oldest) : null;
  const ownTime = timeLine && timeLine !== topLine ? timeLine : undefined;
  const nothingToShow = Boolean(missing || tooOld);
  const onPage = nothingToShow && !bellOnly;

  let alert: AppAlert | null = null;
  if (nothingToShow && !onPage) {
    alert = {
      icon: History,
      tone: 'gold',
      order: 9,
      title: missing ? NO_SAVED_COPY : TOO_OLD,
      body: missing ? undefined : ownTime,
      action: { label: 'Try again', onClick: retry },
    };
  } else if (shown.length > 0 && !nothingToShow) {
    if (signal === 'online' && failed) {
      alert = { icon: History, tone: 'gold', order: 9, title: COULD_NOT_UPDATE, body: ownTime, action: { label: 'Try again', onClick: retry } };
    } else if (signal !== 'online' && ownTime) {
      alert = { icon: History, order: 9, count: false, title: 'This screen', body: ownTime };
    }
  }
  useAlert('saved-copy', alert ? { ...alert, testId: 'saved-copy-note' } : null);

  if (!onPage) return null;
  return (
    <div
      className={cn('flex flex-1 flex-col items-center justify-center gap-1 py-10 text-center text-[15px] ck-muted', className)}
      role="status"
      data-testid="saved-copy-note"
    >
      <p className="font-medium ck-text">{missing ? NO_SAVED_COPY : TOO_OLD}</p>
      {timeLine && !missing ? <p>{timeLine}</p> : null}
      <button type="button" onClick={retry} disabled={refreshing} className="ck-btn ck-btn-secondary mt-3">
        <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} aria-hidden />
        Try again
      </button>
    </div>
  );
}
