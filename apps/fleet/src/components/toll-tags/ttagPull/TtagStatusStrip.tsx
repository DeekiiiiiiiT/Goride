/** "T-Tag pulled up to …" strip with the (i) tip. Phone: behind the bell and the screen's name. */
import React, { useState } from 'react';
import { Info, RefreshCw } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';
import { cn } from '../../ui/utils';
import { PhoneAlert, PhoneHelp } from '../../phone/PhoneFrame';
import { btn } from '../tollLook';
import type { TtagPullController } from './useTtagPull';
import { statusSentence, TTAG_INFO_TIP } from './ttagPullFormat';

export function TtagInfoButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Information about T-Tag pulls"
          className={cn('inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f5f6fe] dark:text-slate-300 dark:hover:bg-slate-800', className)}
        >
          <Info className="h-5 w-5" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[320px] rounded-[20px] border border-[#eef0f6] bg-white p-4 text-[14px] leading-6 text-[#0b1026] shadow-[0_20px_40px_-20px_rgba(79,70,229,0.35)] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
        {TTAG_INFO_TIP}
      </PopoverContent>
    </Popover>
  );
}

export function TtagStatusStrip({ ctl, phone }: { ctl: TtagPullController; phone?: boolean }) {
  const sentence = statusSentence(ctl.status);
  const loading = !sentence && !ctl.statusError;
  if (phone) {
    if (ctl.statusError) return <PhoneAlert id="ttag-status" title="Couldn't load T-Tag status" actionLabel="Try again" onAction={() => void ctl.loadStatus()} />;
    return sentence ? (
      <>
        <PhoneHelp>
          <p>{sentence.lead}</p>
          <p>{TTAG_INFO_TIP}</p>
        </PhoneHelp>
        {sentence.ready ? <PhoneAlert id="ttag-status" title="Last week is ready to pull" body={sentence.lead} /> : null}
      </>
    ) : null;
  }
  return (
    <div
      role="status"
      aria-busy={loading || undefined}
      className={cn(
        'flex items-center gap-3 border border-[#eef0f6] bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900',
        'rounded-[24px] px-6 py-4',
      )}
    >
      <span aria-hidden className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">
        <RefreshCw className="h-4 w-4" />
      </span>
      <div className={cn('min-w-0 flex-1 text-[15px] text-[#0b1026] dark:text-slate-100')}>
        {loading ? (
          <span aria-label="Loading T-Tag status" className="block h-4 w-[320px] max-w-full animate-pulse rounded-full bg-[#e9ecf5] dark:bg-slate-800" />
        ) : ctl.statusError ? (
          <span className="flex flex-wrap items-center gap-3">
            Couldn&apos;t load T-Tag status
            <button type="button" className={cn(btn.secondary, 'h-11 md:h-11')} onClick={() => void ctl.loadStatus()}>Try again</button>
          </span>
        ) : sentence ? (
          <>
            {sentence.lead}
            {sentence.ready ? (
              <>
                {' '}
                <strong className="font-semibold text-[#4f46e5] dark:text-indigo-300">Last week is ready to pull.</strong>
              </>
            ) : null}
          </>
        ) : null}
      </div>
      <TtagInfoButton />
    </div>
  );
}
