import React from 'react';
import { Button } from '../../../ui/button';
import { cn } from '../../../ui/utils';

/** Week Reconciliation buttons (Stitch): 52px on phones, 48px from md up, 14px corners, never underlined text. */
const base =
  'inline-flex h-[52px] min-w-[44px] w-full items-center justify-center gap-2 rounded-[14px] px-5 text-[15px] font-semibold shadow-none transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 sm:w-auto md:h-12';

export function TollV2PrimaryButton(props: React.ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      {...props}
      className={cn(
        base,
        'border-0 bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)] hover:brightness-110',
        props.className,
      )}
    />
  );
}

export function TollV2SecondaryButton(props: React.ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      variant="outline"
      {...props}
      className={cn(
        base,
        'border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] hover:bg-[#f8f9fe] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800',
        props.className,
      )}
    />
  );
}

export function TollV2DangerOutlineButton(props: React.ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      variant="outline"
      {...props}
      className={cn(
        base,
        'border-[1.5px] border-[#f43f5e] bg-white text-[#e11d48] hover:bg-[#fff1f2] dark:bg-slate-900 dark:text-rose-300',
        props.className,
      )}
    />
  );
}

export function TollV2DangerSolidButton(props: React.ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      {...props}
      className={cn(base, 'border-0 bg-[#e11d48] text-white hover:bg-[#be123c]', props.className)}
    />
  );
}
