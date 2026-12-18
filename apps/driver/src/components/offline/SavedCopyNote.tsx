/**
 * Driver offline L1: the shared words under a read-only block (plan 4.6 / 6.1).
 * Online with a fresh answer it shows nothing.
 */
import React from 'react';
import { RefreshCw } from 'lucide-react';
import { cn } from '@roam/ui';
import { useSignalStatus } from '../../services/offline/signal';
import { lastUpdatedLabel } from '../../services/offline/savedIdentity';
import type { SavedBlockState } from '../../hooks/useSavedBlock';
import { useDriver } from '../../contexts/DriverContext';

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
 */
export function SavedCopyNote({
  blocks,
  className,
  align = 'center',
}: {
  blocks: SavedCopyNoteBlock[];
  className?: string;
  align?: 'center' | 'start';
}) {
  const signal = useSignalStatus();
  const { profileUpdatedAt } = useDriver();
  if (!blocks.length) return null;
  const missing = blocks.find((b) => b.state === 'none');
  const tooOld = blocks.find((b) => b.state === 'too_old');
  const shown = blocks.filter(hasFigures);
  const times = blocks.map((b) => b.updatedAt).filter((t): t is number => typeof t === 'number');
  const oldest = times.length ? Math.min(...times) : null;
  const allFresh = shown.length === blocks.length && blocks.every((b) => b.state === 'live' && !b.refreshFailed);
  const failed = blocks.some((b) => b.refreshFailed);
  const refreshing = blocks.some((b) => b.refreshing);
  const retry = () => {
    blocks.forEach((b) => void b.refresh());
  };

  if (allFresh && signal === 'online') return null;

  // The top row (under the Offline pill) already says the same time: don't say it twice.
  const topLine = signal !== 'online' && profileUpdatedAt ? lastUpdatedLabel(profileUpdatedAt) : null;
  const timeLine = oldest ? lastUpdatedLabel(oldest) : null;
  const ownTime = timeLine && timeLine !== topLine ? timeLine : null;

  const wrap = cn(
    'flex flex-col gap-1 text-sm text-slate-600 dark:text-slate-300',
    align === 'center' ? 'items-center text-center' : 'items-start text-left',
    className,
  );

  if (missing || tooOld) {
    return (
      <div className={wrap} role="status" data-testid="saved-copy-note">
        <p className="font-medium text-slate-800 dark:text-slate-100">{missing ? NO_SAVED_COPY : TOO_OLD}</p>
        {ownTime && !missing ? <p>{ownTime}</p> : null}
        <button
          type="button"
          onClick={retry}
          disabled={refreshing}
          className="mt-1 inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#6b8f82] px-4 text-sm font-semibold text-[#006948] disabled:opacity-60 dark:border-emerald-700 dark:text-[#59de9b]"
        >
          <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} aria-hidden />
          Try again
        </button>
      </div>
    );
  }

  if (!shown.length) return null;
  if (!ownTime && !(signal === 'online' && (failed || refreshing))) return null;
  return (
    <div className={wrap} data-testid="saved-copy-note">
      {signal === 'online' && failed ? <p>{COULD_NOT_UPDATE}</p> : null}
      {signal === 'online' && refreshing && !failed ? <p>Updating…</p> : null}
      {ownTime && (signal !== 'online' || failed || !allFresh) ? <p>{ownTime}</p> : null}
    </div>
  );
}
