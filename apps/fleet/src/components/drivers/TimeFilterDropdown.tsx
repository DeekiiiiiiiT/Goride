import React, { useState } from 'react';
import { Check, ChevronDown, Clock } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { cn } from '../ui/utils';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

export type TimePreset = 'all' | 'morning' | 'afternoon' | 'night' | 'custom';

export interface TimeFilterValue {
  preset: TimePreset;
  customFrom?: string; // "HH:mm" format
  customTo?: string;   // "HH:mm" format
}

const PRESETS: { value: TimePreset; label: string; desc: string; range: string }[] = [
  { value: 'all',       label: 'All day',   desc: 'No time filter',  range: '12:00 AM - 11:59 PM' },
  { value: 'morning',   label: 'Morning',   desc: '6 AM - 12 PM',    range: '6:00 AM - 12:00 PM' },
  { value: 'afternoon', label: 'Afternoon', desc: '12 PM - 6 PM',    range: '12:00 PM - 6:00 PM' },
  { value: 'night',     label: 'Night',     desc: '6 PM - 6 AM',     range: '6:00 PM - 6:00 AM' },
  { value: 'custom',    label: 'Custom',    desc: 'Pick a start and end time', range: '' },
];

interface TimeFilterDropdownProps {
  value: TimeFilterValue;
  onChange: (value: TimeFilterValue) => void;
  /** When true, the dropdown is visually dimmed to indicate the filter is not active on the current tab */
  inactive?: boolean;
  /** Extra classes for the trigger button (width on the driver page toolbar). */
  className?: string;
}

/**
 * Returns true if the given hour (0-23) falls within the time filter.
 * Exported so DriverDetail can use it in its metrics computation.
 */
export function isHourInTimeFilter(hour: number, filter: TimeFilterValue): boolean {
  switch (filter.preset) {
    case 'all':
      return true;
    case 'morning':
      return hour >= 6 && hour < 12;
    case 'afternoon':
      return hour >= 12 && hour < 18;
    case 'night':
      // 6 PM (18) to 6 AM (6) — wraps around midnight
      return hour >= 18 || hour < 6;
    case 'custom': {
      if (!filter.customFrom || !filter.customTo) return true;
      const fromH = parseInt(filter.customFrom.split(':')[0], 10);
      const toH = parseInt(filter.customTo.split(':')[0], 10);
      if (isNaN(fromH) || isNaN(toH)) return true;
      if (fromH === toH) return true; // Same start & end = all day
      if (fromH < toH) {
        // Normal range e.g. 09:00 - 17:00
        return hour >= fromH && hour < toH;
      } else {
        // Wraps midnight e.g. 22:00 - 04:00
        return hour >= fromH || hour < toH;
      }
    }
    default:
      return true;
  }
}

function getDisplayLabel(filter: TimeFilterValue): string {
  if (filter.preset === 'all') return 'All day';
  if (filter.preset === 'custom' && filter.customFrom && filter.customTo) {
    return `${filter.customFrom} - ${filter.customTo}`;
  }
  const preset = PRESETS.find(p => p.value === filter.preset);
  return preset?.label || 'All day';
}

export function TimeFilterDropdown({ value, onChange, inactive, className }: TimeFilterDropdownProps) {
  const [open, setOpen] = useState(false);
  const [tempFrom, setTempFrom] = useState(value.customFrom || '18:00');
  const [tempTo, setTempTo] = useState(value.customTo || '06:00');

  /** Custom picker is shown but not applied until "Apply" (B-14). */
  const [customOpen, setCustomOpen] = useState(value.preset === 'custom');

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    // Re-opening shows the picker only when Custom is the applied filter.
    if (next) setCustomOpen(value.preset === 'custom');
  };

  const handlePresetClick = (preset: TimePreset) => {
    if (preset === 'custom') {
      // Don't close and don't apply — show the custom picker; Apply commits it.
      setCustomOpen(true);
    } else {
      setCustomOpen(false);
      onChange({ preset });
      setOpen(false);
    }
  };

  const handleCustomApply = () => {
    onChange({ preset: 'custom', customFrom: tempFrom, customTo: tempTo });
    setOpen(false);
  };

  const isActive = value.preset !== 'all';
  const label = getDisplayLabel(value);

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Time of day: ${label}${inactive ? ' (only used on Overview)' : ''}`}
          className={cn(
            'flex h-11 w-full items-center gap-2.5 rounded-[14px] border-[1.5px] border-[var(--rfd-border)] bg-[var(--rfd-card)] px-4 text-[15px] font-semibold text-[var(--rfd-ink)] transition-colors hover:bg-[var(--rfd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rfd-primary)] md:h-12',
            isActive && !inactive && 'border-[var(--rfd-primary)] text-[var(--rfd-primary)]',
            open && 'border-[var(--rfd-primary)] ring-[3px] ring-indigo-500/15',
            inactive && 'opacity-60',
            className,
          )}
          title={inactive ? 'The time filter is only used on Overview' : undefined}
        >
          <Clock className="h-[18px] w-[18px] shrink-0 text-[var(--rfd-muted)]" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-left">{label}</span>
          {inactive && isActive ? (
            <span className="shrink-0 text-[12px] font-medium text-[var(--rfd-muted)]">paused</span>
          ) : null}
          <ChevronDown
            className={cn('h-[18px] w-[18px] shrink-0 text-[var(--rfd-muted)] transition-transform', open && 'rotate-180')}
            aria-hidden="true"
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="rfd w-[300px] max-w-[calc(100vw-16px)] rounded-3xl border-[var(--rfd-line)] bg-[var(--rfd-card)] p-2 shadow-[0_24px_60px_-12px_rgb(15_23_42/0.28)]"
        align="start"
      >
        <div className="px-3 pb-2 pt-2">
          <p className="text-[14px] font-semibold text-[var(--rfd-ink)]">Time of day</p>
          <p className="text-[13px] text-[var(--rfd-muted)]">Only show trips from this part of the day.</p>
        </div>
        <div role="listbox" aria-label="Time of day" className="space-y-0.5">
          {PRESETS.map((preset) => {
            const isSel = value.preset === preset.value;
            return (
              <button
                key={preset.value}
                type="button"
                role="option"
                aria-selected={isSel}
                onClick={() => handlePresetClick(preset.value)}
                className={cn(
                  'flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-1.5 text-left transition-colors',
                  isSel
                    ? 'bg-indigo-50 text-[var(--rfd-primary)] dark:bg-indigo-500/15 dark:text-indigo-200'
                    : 'text-[var(--rfd-ink)] hover:bg-[var(--rfd-hover)]',
                )}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={cn('text-[15px]', isSel && 'font-semibold')}>{preset.label}</span>
                  <span className="text-[12px] text-[var(--rfd-muted)]">
                    {preset.value === 'custom' ? preset.desc : preset.range}
                  </span>
                </span>
                {isSel ? <Check className="h-[18px] w-[18px] shrink-0" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>

        {/* Custom time inputs */}
        {customOpen && (
          <div className="mt-2 space-y-3 border-t border-[var(--rfd-line)] px-1 pt-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="rfd-time-from" className="text-[13px] font-semibold text-[var(--rfd-ink)]">From</Label>
                <Input
                  id="rfd-time-from"
                  type="time"
                  value={tempFrom}
                  onChange={(e) => setTempFrom(e.target.value)}
                  className="rfd-input h-11 px-3"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="rfd-time-to" className="text-[13px] font-semibold text-[var(--rfd-ink)]">To</Label>
                <Input
                  id="rfd-time-to"
                  type="time"
                  value={tempTo}
                  onChange={(e) => setTempTo(e.target.value)}
                  className="rfd-input h-11 px-3"
                />
              </div>
            </div>
            <button type="button" className="rfd-btn rfd-btn-primary rfd-btn-sm w-full" onClick={handleCustomApply}>
              Apply custom time
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
