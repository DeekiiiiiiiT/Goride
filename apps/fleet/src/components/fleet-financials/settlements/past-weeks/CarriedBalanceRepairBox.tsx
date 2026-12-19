import { formatJMD } from '../../../../utils/formatJMD';
import { carriedBalanceWeekChangeCopy } from '../../../../utils/carriedBalanceRepairCopy';
import { cn } from '../../../ui/utils';
import { btn } from '../settlementsLook';

export type CarriedBalancePreview = {
  lines: Array<{ sourceWeek: string; amount: number; sentence: string }>;
  drift: Array<unknown>;
  currentLandingSettlement?: number | null;
  expectedLandingSettlement?: number | null;
  reason?: string;
};

export function CarriedBalanceRepairBox({
  driverName,
  preview,
  busy,
  applyError,
  onApply,
}: {
  driverName: string;
  preview: CarriedBalancePreview;
  busy: boolean;
  applyError: string | null;
  onApply: () => void;
}) {
  const hasWork = preview.lines.length > 0 || preview.drift.length > 0;
  if (!hasWork) return null;

  const blocked = Boolean(preview.reason?.trim());
  const changeLine =
    preview.currentLandingSettlement != null && preview.expectedLandingSettlement != null
      ? carriedBalanceWeekChangeCopy(
          driverName,
          preview.currentLandingSettlement,
          preview.expectedLandingSettlement,
        )
      : null;

  return (
    <div className="space-y-3 rounded-[24px] border border-[#fde68a] bg-[#fffbeb] p-5 text-[15px] leading-[22px] text-[#78350f] dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      <p className="font-semibold">Some old weeks were moved to the week of 19 Oct without the rest of their balance.</p>
      {preview.lines.length > 0 ? (
        <ul className="list-none space-y-1.5">
          {preview.lines.map((line) => (
            <li key={line.sourceWeek} className="flex flex-wrap justify-between gap-x-2 gap-y-0.5">
              <span>{line.sentence}</span>
              <span className="shrink-0 font-semibold tabular-nums">{formatJMD(line.amount, 2)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {preview.drift.length > 0 ? (
        <p>Closed weeks put back to their signed amount: {preview.drift.length}</p>
      ) : null}
      {changeLine ? <p>{changeLine}</p> : null}
      {preview.reason ? <p className="font-semibold">{preview.reason}</p> : null}
      {applyError ? <p className="rounded-xl bg-[#fff1f2] px-3 py-2 text-[#be123c]">{applyError}</p> : null}
      <button
        type="button"
        className={cn(btn.secondary, 'w-full sm:w-auto')}
        disabled={busy || blocked}
        onClick={() => onApply()}
      >
        {busy ? 'Moving…' : 'Move the rest onto 19 Oct'}
      </button>
    </div>
  );
}
