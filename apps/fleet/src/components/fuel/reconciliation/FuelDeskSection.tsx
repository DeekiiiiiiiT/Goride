/**
 * Week Reconciliation step 5 (WRA-01): one fuel section card in the Stitch
 * "Step 5 Fuel" look. Layout only — content comes from the fuel wizard.
 */
import React from 'react';
import { ChevronDown, Loader2, Lock } from 'lucide-react';
import { btn } from '../../settings/settingsLook';
import { cn } from '../../ui/utils';

export function FuelDeskSection({
  index,
  title,
  description,
  badge,
  defaultOpen = true,
  testId,
  children,
}: {
  index: number;
  title: string;
  description: string;
  badge?: { text: string; tone: 'todo' | 'done' } | null;
  defaultOpen?: boolean;
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <details open={defaultOpen} className="group rounded-2xl border border-[#eef0f6] bg-[#f8f9fe] p-4" data-testid={testId}>
      <summary className="flex cursor-pointer list-none items-start justify-between gap-3">
        <div>
          <p className="flex flex-wrap items-center gap-2 font-['Plus_Jakarta_Sans',Inter,sans-serif] text-[18px] font-bold text-[#0b1026] dark:text-slate-50">
            {index}. {title}
            {badge ? (
              <span
                className={cn(
                  'rounded-full px-2.5 py-0.5 text-[13px] font-semibold',
                  badge.tone === 'done' ? 'bg-[#ecfdf5] text-[#059669]' : 'bg-[#eef0fb] text-[#4338ca]',
                )}
              >
                {badge.text}
              </span>
            ) : null}
          </p>
          <p className="text-sm text-[#475569]">{description}</p>
        </div>
        <ChevronDown className="h-5 w-5 shrink-0 text-[#475569] transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

/** Server block reasons in plain words, with the part to go to (Week Reconciliation Fuel step). */
export function plainFuelBlockReason(reason: string | null): string | null {
  if (!reason) return reason;
  if (/critical fill flags not dispositioned/i.test(reason)) return 'A flagged fill still needs a decision — see Fuel checks.';
  if (/data-quality flagged vehicles not marked reviewed/i.test(reason)) return 'A flagged car still needs Mark reviewed — see Fuel checks.';
  if (/stop-to-stop attribution does not close/i.test(reason)) return "A fill window's km don't add up — see Distance and who pays.";
  return reason;
}

/** The step's finish: Finalize fuel locks the fuel week, which completes step 5. */
export function FuelDeskFinalizeBar({
  blockedReason,
  finalizing,
  locked,
  onFinalize,
  openCount = 0,
  refused = false,
}: {
  blockedReason: string | null;
  finalizing: boolean;
  locked: boolean;
  onFinalize: () => void;
  /** Things in "Still open" (Part J screen 10): the line reads "N things still open". */
  openCount?: number;
  /** The last Finalize was refused and nothing locked (Part J screen 11). */
  refused?: boolean;
}) {
  const ready = !blockedReason && !locked;
  const chip = locked ? 'Locked' : refused ? 'Not locked' : ready ? 'Ready' : 'Not ready';
  return (
    <div
      className="flex flex-col gap-4 rounded-[20px] border border-[#e9ecf5] bg-white p-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700 dark:bg-slate-900"
      data-testid="recon-fuel-seal"
    >
      <div className="flex min-w-0 items-center gap-4">
        <span
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl',
            refused && !locked
              ? 'bg-[#ffe4e6] text-[#be123c]'
              : ready || locked
                ? 'bg-[#d1fae5] text-[#047857]'
                : 'bg-[#f1f5f9] text-[#475569]',
          )}
        >
          <Lock className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 space-y-0.5">
          <p className="flex flex-wrap items-center gap-2 text-lg font-semibold text-[#0b1026]">
            Fuel seal
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-[12px] font-semibold',
                locked
                  ? 'bg-[#0b1026] text-white'
                  : refused
                    ? 'bg-[#ffe4e6] text-[#be123c]'
                    : ready
                      ? 'bg-[#ecfdf5] text-[#059669]'
                      : 'bg-[#e9ecf5] text-[#475569]',
              )}
            >
              {chip}
            </span>
          </p>
          <p className="text-[15px] leading-[22px] text-[#475569] dark:text-slate-400">
            {locked
              ? 'This fuel week is locked. Driver fuel charges are posted.'
              : ready
                ? refused
                  ? 'Nothing was locked. Finalize again when you are ready.'
                  : 'Everything checks out. Finalizing locks the fuel week and posts driver fuel charges.'
                : openCount > 0
                  ? `${openCount === 1 ? '1 thing' : `${openCount} things`} still open`
                  : plainFuelBlockReason(blockedReason)}
          </p>
        </div>
      </div>
      {locked ? null : (
        <button
          type="button"
          onClick={onFinalize}
          disabled={!ready || finalizing}
          data-testid="recon-finalize-fuel"
          className={cn(btn.primary, 'shrink-0 max-sm:w-full')}
        >
          {finalizing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Lock className="h-4 w-4" aria-hidden />}
          Finalize fuel
        </button>
      )}
    </div>
  );
}
