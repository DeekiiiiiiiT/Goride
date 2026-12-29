/**
 * Week Reconciliation › Tag account: "T-Tag pulled up to …" line, Pull from T-Tag button
 * (desktop pulls; phone opens the needs-a-computer sheet) and how T-Tag's balance compares at the end of the week.
 */
import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, RefreshCw } from 'lucide-react';
import { useIsMobile } from '../../ui/use-mobile';
import { cn } from '../../ui/utils';
import type { TollTag } from '../../../types/vehicle';
import { btn } from '../tollLook';
import { useTtagPull } from './useTtagPull';
import { TtagNeedsComputerSheet, TtagPullOverlays } from './TtagPullOverlays';
import { addDays, dayLabel, disabledReasonText } from './ttagPullFormat';
import { useTtagWeekEndBalance, weekEndNote } from './useTtagWeekEndBalance';

export function ReconTtagRow({ weekKey, expectedMinor, onPulled }: {
  weekKey: string;
  /** Roam's worked-out balance at the end of the week; null when there is none to compare with. */
  expectedMinor: number | null;
  onPulled: () => void;
}) {
  const phone = useIsMobile();
  const validWeek = /^\d{4}-\d{2}-\d{2}$/.test(weekKey);
  const weekEnd = useTtagWeekEndBalance(weekKey, validWeek);
  const ttag = useTtagPull({ onFinished: () => { void weekEnd.refetch(); onPulled(); } });
  const [sheetOpen, setSheetOpen] = useState(false);
  const status = ttag.status;
  if (!status || !status.hasTags || !validWeek) return null;

  const sunday = addDays(weekKey, 6);
  const fullyPulled = Boolean(status.fleetPulledUpTo && status.fleetPulledUpTo >= sunday);
  const lead = status.fleetPulledUpTo ? `T-Tag pulled up to ${dayLabel(status.fleetPulledUpTo)}.` : 'Never pulled from T-Tag.';

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Jamaica' }).format(new Date());
  const note = weekEndNote(weekEnd.data, weekKey, expectedMinor, today);
  const NoteIcon = note?.tone === 'match' ? CheckCircle2 : note?.tone === 'differ' ? AlertTriangle : Info;

  const showButton = (!fullyPulled || Boolean(note?.pullHelps)) && !status.buttonState.hidden;
  const reason = disabledReasonText(status);
  const sheetTags: TollTag[] = status.tags.map((t) => ({
    id: t.id,
    provider: 'T-Tag',
    tagNumber: t.tagNumber,
    status: 'Active',
    providerBalance: t.providerBalance ?? undefined,
    providerBalanceDate: t.providerBalanceDate ?? undefined,
    createdAt: '',
  }));

  return (
    <div className="space-y-3" data-testid="recon-ttag-row">
      <div className={cn('flex gap-3', phone ? 'flex-col' : 'items-center justify-between')}>
        <p role="status" className="flex items-center gap-2 text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
          <RefreshCw className="h-4 w-4 shrink-0 text-[#4f46e5]" aria-hidden />
          {lead}
        </p>
        {showButton ? (
          <div className={cn('flex flex-col', !phone && 'items-end')}>
            <button
              type="button"
              className={cn(btn.secondary, phone && 'w-full')}
              disabled={!phone && (!status.buttonState.canPull || ttag.starting)}
              onClick={() => (phone ? setSheetOpen(true) : void ttag.startPull())}
            >
              <RefreshCw className="h-4 w-4" aria-hidden />
              {ttag.starting ? 'Checking…' : 'Pull from T-Tag'}
            </button>
            {!phone && reason ? <p className="mt-1 text-[12px] text-[#64748b]">{reason}</p> : null}
          </div>
        ) : null}
      </div>
      {note ? (
        <p
          className={cn(
            'flex items-start gap-2 rounded-2xl px-4 py-3 text-[15px] font-semibold',
            note.tone === 'match' && 'bg-[#ecfdf5] text-[#065f46] dark:bg-emerald-950/30 dark:text-emerald-200',
            note.tone === 'differ' && 'bg-[#fffbeb] text-[#92400e] dark:bg-amber-950/30 dark:text-amber-200',
            note.tone === 'info' && 'bg-[#e0e7ff] text-[#4338ca] dark:bg-indigo-950/40 dark:text-indigo-300',
          )}
          data-testid="recon-ttag-says"
          data-tone={note.tone}
        >
          <NoteIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {note.text}
        </p>
      ) : null}
      <TtagPullOverlays ctl={ttag} tags={sheetTags} />
      <TtagNeedsComputerSheet open={sheetOpen} onOpenChange={setSheetOpen} ctl={ttag} tags={sheetTags} />
    </div>
  );
}
