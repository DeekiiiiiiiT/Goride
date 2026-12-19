import React from 'react';
import { Info } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@roam/ui';

/** Small (i) button (48px hit area) whose words open in an in-app popover. */
export function InfoTip({ label, text, className }: { label: string; text: string; className?: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full ck-muted focus-visible:outline-2 focus-visible:outline-[var(--ck-mint)] ${className ?? ''}`}
        >
          <Info className="h-[18px] w-[18px]" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        className="z-[10000] w-64 rounded-xl border-[var(--ck-glass-border)] bg-[var(--ck-glass)] p-3 text-sm text-[var(--ck-text)] backdrop-blur-md"
      >
        {text}
      </PopoverContent>
    </Popover>
  );
}
