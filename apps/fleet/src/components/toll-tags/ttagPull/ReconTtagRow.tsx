/**
 * Week Reconciliation › Tag account: "T-Tag pulled up to …" line, Pull from T-Tag button
 * (desktop pulls; phone opens the needs-a-computer sheet) and the "T-Tag says" note.
 */
import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useIsMobile } from '../../ui/use-mobile';
import { cn } from '../../ui/utils';
import type { TollTag } from '../../../types/vehicle';
import { btn } from '../tollLook';
import { useTtagPull } from './useTtagPull';
import { TtagNeedsComputerSheet, TtagPullOverlays } from './TtagPullOverlays';
import { dayLabel, disabledReasonText, jmd, stampLabel } from './ttagPullFormat';

function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function ReconTtagRow({ weekKey, onPulled }: { weekKey: string; onPulled: () => void }) {
  const phone = useIsMobile();
  const ttag = useTtagPull({ onFinished: onPulled });
  const [sheetOpen, setSheetOpen] = useState(false);
  const status = ttag.status;
  if (!status || !status.hasTags || !/^\d{4}-\d{2}-\d{2}$/.test(weekKey)) return null;

  const sunday = addDays(weekKey, 6);
  // Week ends Monday 00:00 Jamaica (UTC-5, no daylight saving) = 05:00 UTC.
  const weekEndMs = Date.parse(`${addDays(weekKey, 7)}T05:00:00Z`);
  const fullyPulled = Boolean(status.fleetPulledUpTo && status.fleetPulledUpTo >= sunday);
  const lead = status.fleetPulledUpTo ? `T-Tag pulled up to ${dayLabel(status.fleetPulledUpTo)}.` : 'Never pulled from T-Tag.';

  // "T-Tag says": only when every tag has a balance taken at or after the week's end.
  const fresh = status.tags.length > 0 && status.tags.every((t) => t.providerBalance != null && t.providerBalanceDate && Date.parse(t.providerBalanceDate) >= weekEndMs);
  const says = fresh ? status.tags.reduce((sum, t) => sum + (t.providerBalance ?? 0), 0) : null;
  const saysAt = fresh ? status.tags.map((t) => t.providerBalanceDate as string).sort().slice(-1)[0] : null;

  const showButton = !fullyPulled && !status.buttonState.hidden;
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
      {says != null ? (
        <p className="flex items-center gap-2 rounded-2xl bg-[#e0e7ff] px-4 py-3 text-[15px] font-semibold text-[#4338ca] dark:bg-indigo-950/40 dark:text-indigo-300" data-testid="recon-ttag-says">
          <RefreshCw className="h-4 w-4 shrink-0" aria-hidden />
          T-Tag says {jmd(says)} ({stampLabel(saysAt)})
        </p>
      ) : null}
      <TtagPullOverlays ctl={ttag} tags={sheetTags} />
      <TtagNeedsComputerSheet open={sheetOpen} onOpenChange={setSheetOpen} ctl={ttag} tags={sheetTags} />
    </div>
  );
}
