/**
 * Driver page toolbar (Stitch: driver_page_header_and_toolbar_desktop / _tablet / _phone,
 * settlement_week_picker). Back, platform, time of day, settlement week, Add note.
 * Desktop: one row, Add note on the right. Tablet: Back + Add note on top, the three pickers
 * below at equal width. Phone: Back on its own line, then compact pills (no labels).
 * "Check trips and money match" lives in the header's actions menu.
 * Namespace lucide import — Vite HMR must not TDZ named icons (ROAM-FLEET-1V).
 */
import * as Lucide from 'lucide-react';
import type { ReactNode } from 'react';
import { format } from 'date-fns';

const { ArrowLeft, ListFilter, ChevronDown, NotebookPen, SlidersHorizontal, Check } = Lucide;
import * as React from 'react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../ui/sheet';
import { PHONE_SHEET_CLS, SheetGrabber } from './look/PhoneActionSheet';
import { PeriodWeekDropdown } from '../ui/PeriodWeekDropdown';
import type { PeriodWeekOption } from '../../utils/periodWeekOptions';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Checkbox } from '../ui/checkbox';
import { cn } from '../ui/utils';
import { PLATFORM_COLORS } from './OverviewMetricsGrid';
import { TimeFilterDropdown, type TimeFilterValue } from './TimeFilterDropdown';
import './look/driversLook.css';

export type DriverDetailToolbarProps = {
  onBack: () => void;
  selectedPlatforms: Set<string>;
  setSelectedPlatforms: (next: Set<string>) => void;
  timeFilter: TimeFilterValue;
  setTimeFilter: (value: TimeFilterValue) => void;
  activeTab: string;
  dateFrom?: Date;
  dateTo?: Date;
  onPeriodWeekSelect: (p: PeriodWeekOption) => void;
  onAddNote: () => void;
};

/** One labelled control. The label sits above it from tablet up; phones show the value only. */
function Control({ id, label, children, className }: { id: string; label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)} role="group" aria-labelledby={id}>
      <span id={id} className="sr-only px-1 text-[13px] font-medium text-[var(--rfd-body)] md:not-sr-only">
        {label}
      </span>
      {children}
    </div>
  );
}

const triggerClass =
  'flex h-11 w-full items-center gap-2.5 rounded-[14px] border-[1.5px] border-[var(--rfd-border)] bg-[var(--rfd-card)] px-4 text-[15px] font-semibold text-[var(--rfd-ink)] transition-colors hover:bg-[var(--rfd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rfd-primary)] data-[state=open]:border-[var(--rfd-primary)] md:h-12';

const menuItemClass = 'min-h-11 gap-3 rounded-xl px-3 text-[15px]';

export function DriverDetailToolbar({
  onBack,
  selectedPlatforms,
  setSelectedPlatforms,
  timeFilter,
  setTimeFilter,
  activeTab,
  dateFrom,
  dateTo,
  onPeriodWeekSelect,
  onAddNote,
}: DriverDetailToolbarProps) {
  const platformLabel = selectedPlatforms.has('All') ? 'All platforms' : Array.from(selectedPlatforms).join(', ');

  const togglePlatform = (platform: string) => {
    const newSet = new Set(selectedPlatforms);
    if (newSet.has('All')) newSet.delete('All');
    if (newSet.has(platform)) {
      newSet.delete(platform);
    } else {
      newSet.add(platform);
    }
    if (newSet.size === 0) newSet.add('All');
    setSelectedPlatforms(newSet);
  };

  return (
    <section
      aria-label="Driver page controls"
      className="rfd flex flex-wrap items-end gap-x-3 gap-y-2 md:gap-y-3"
    >
      {/* Back: a quiet text button on phones, a bordered button from tablet up. */}
      <button
        type="button"
        className="inline-flex min-h-11 w-full items-center gap-2 rounded-xl px-1 text-[15px] font-semibold text-[var(--rfd-primary)] transition-colors hover:bg-[var(--rfd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rfd-primary)] md:order-0 md:h-12 md:w-auto md:rounded-[14px] md:border-[1.5px] md:border-[var(--rfd-border)] md:bg-[var(--rfd-card)] md:px-4 md:text-[var(--rfd-ink)]"
        onClick={onBack}
        aria-label="Back to drivers"
      >
        <ArrowLeft className="h-[18px] w-[18px]" aria-hidden="true" />
        Back to drivers
      </button>

      {/* The three pickers. Phone: they flow with Add note as pills. Tablet: a 3-column row
          under Back / Add note. Desktop: inline after Back. */}
      <div className="contents md:order-2 md:grid md:w-full md:grid-cols-3 md:gap-3 lg:flex lg:w-auto lg:flex-wrap lg:items-end">
        <Control id="rfd-toolbar-platform" label="Platform" className="max-md:hidden">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(triggerClass, 'max-md:w-auto lg:w-[220px]')}
                aria-label={`Platform: ${platformLabel}`}
              >
                <ListFilter className="h-[18px] w-[18px] shrink-0 text-[var(--rfd-muted)]" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-left">{platformLabel}</span>
                <ChevronDown className="h-[18px] w-[18px] shrink-0 text-[var(--rfd-muted)]" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="rfd w-[240px] rounded-3xl border-[var(--rfd-line)] bg-[var(--rfd-card)] p-2 shadow-[0_24px_60px_-12px_rgb(15_23_42/0.28)]"
            >
              <DropdownMenuItem
                className={menuItemClass}
                onSelect={(e) => {
                  e.preventDefault();
                  setSelectedPlatforms(new Set(['All']));
                }}
              >
                <Checkbox checked={selectedPlatforms.has('All')} />
                <span className="font-semibold text-[var(--rfd-ink)]">All platforms</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator className="my-1" />
              {Object.keys(PLATFORM_COLORS)
                .filter((k) => k !== 'Other')
                .map((platform) => (
                  <DropdownMenuItem
                    key={platform}
                    className={menuItemClass}
                    onSelect={(e) => {
                      e.preventDefault();
                      togglePlatform(platform);
                    }}
                  >
                    <Checkbox checked={selectedPlatforms.has(platform)} />
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PLATFORM_COLORS[platform] }} aria-hidden="true" />
                    <span className="text-[var(--rfd-ink)]">{platform}</span>
                  </DropdownMenuItem>
                ))}
              <DropdownMenuItem
                className={menuItemClass}
                onSelect={(e) => {
                  e.preventDefault();
                  togglePlatform('Other');
                }}
              >
                <Checkbox checked={selectedPlatforms.has('Other')} />
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PLATFORM_COLORS['Other'] }} aria-hidden="true" />
                <span className="text-[var(--rfd-ink)]">Other</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </Control>

        <Control id="rfd-toolbar-time" label="Time" className="max-md:hidden">
          <TimeFilterDropdown
            value={timeFilter}
            onChange={setTimeFilter}
            inactive={activeTab !== 'overview'}
            className="max-md:w-auto lg:w-[176px]"
          />
        </Control>

        {/* One settlement week for every tab (the tabs used to carry their own copy). */}
        {dateFrom ? (
          <Control id="rfd-toolbar-week" label="Settlement week" className="max-md:flex-1">
            <PeriodWeekDropdown
              variant="rfd"
              ariaLabel="Settlement week"
              menuTitle="Settlement week"
              selectedStart={format(dateFrom, 'yyyy-MM-dd')}
              selectedEnd={format(dateTo || dateFrom, 'yyyy-MM-dd')}
              onSelect={onPeriodWeekSelect}
              weekCount={24}
              allowCustomRange
              placeholder="Choose a week"
              buttonClassName="max-md:w-full lg:min-w-[260px]"
            />
          </Control>
        ) : null}
      </div>

      {/* Phone: Platform and Time live in one filter sheet next to the week. */}
      <PhoneFilters
        selectedPlatforms={selectedPlatforms}
        setSelectedPlatforms={setSelectedPlatforms}
        togglePlatform={togglePlatform}
        timeFilter={timeFilter}
        setTimeFilter={setTimeFilter}
        activeTab={activeTab}
      />

      {/* Phone: Add note is in the driver's ⋮ sheet. */}
      <button
        type="button"
        className={cn(triggerClass, 'w-auto justify-center max-md:hidden md:order-1 md:ml-auto lg:order-3')}
        onClick={onAddNote}
      >
        <NotebookPen className="h-[18px] w-[18px] shrink-0 text-[var(--rfd-primary)]" aria-hidden="true" />
        Add note
      </button>
      {['financial', 'wallet', 'profile'].includes(activeTab) ? (
        <p className="order-last hidden w-full basis-full text-[13px] text-[var(--rfd-muted)] md:block">
          Platform and Time don&apos;t change this tab. Only the settlement week does.
        </p>
      ) : null}
    </section>
  );
}

const TIME_CHOICES: { value: TimeFilterValue['preset']; label: string; hint: string }[] = [
  { value: 'all', label: 'All day', hint: '' },
  { value: 'morning', label: 'Morning', hint: '6 AM – 12 PM' },
  { value: 'afternoon', label: 'Afternoon', hint: '12 PM – 6 PM' },
  { value: 'night', label: 'Night', hint: '6 PM – 6 AM' },
  { value: 'custom', label: 'Custom', hint: '' },
];

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-11 items-center gap-1.5 rounded-full border-[1.5px] px-4 text-[15px] font-medium',
        on
          ? 'border-transparent bg-[#0b1026] text-white dark:bg-indigo-500'
          : 'border-[var(--rfd-border)] bg-[var(--rfd-card)] text-[var(--rfd-ink)]',
      )}
    >
      {on ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

/** Phone only: a filter button (with how many are on) that opens Platform + Time in a sheet. */
function PhoneFilters({
  selectedPlatforms,
  setSelectedPlatforms,
  togglePlatform,
  timeFilter,
  setTimeFilter,
  activeTab,
}: {
  selectedPlatforms: Set<string>;
  setSelectedPlatforms: (next: Set<string>) => void;
  togglePlatform: (platform: string) => void;
  timeFilter: TimeFilterValue;
  setTimeFilter: (value: TimeFilterValue) => void;
  activeTab: string;
}) {
  const [open, setOpen] = React.useState(false);
  const allPlatforms = selectedPlatforms.has('All');
  const count = (allPlatforms ? 0 : 1) + (timeFilter.preset === 'all' ? 0 : 1);
  const platforms = [...Object.keys(PLATFORM_COLORS).filter((k) => k !== 'Other'), 'Other'];
  const notUsedHere = ['financial', 'wallet', 'profile'].includes(activeTab);
  return (
    <>
      <button
        type="button"
        className="relative flex h-11 w-11 shrink-0 items-center justify-center self-end rounded-[14px] border-[1.5px] border-[var(--rfd-border)] bg-[var(--rfd-card)] text-[var(--rfd-ink)] md:hidden"
        aria-label={count ? `Platform and time filters, ${count} on` : 'Platform and time filters'}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
        {count ? (
          <span
            className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-indigo-600 px-1 text-[11px] font-bold text-white"
            aria-hidden="true"
          >
            {count}
          </span>
        ) : null}
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" hideCloseButton className={PHONE_SHEET_CLS} onOpenAutoFocus={(e) => e.preventDefault()}>
          <SheetGrabber />
          <div className="flex items-center justify-between">
            <SheetTitle className="!text-[22px]">Filters</SheetTitle>
            {count ? (
              <button
                type="button"
                className="min-h-11 px-2 text-[15px] font-semibold text-indigo-600"
                onClick={() => {
                  setSelectedPlatforms(new Set(['All']));
                  setTimeFilter({ preset: 'all' });
                }}
              >
                Clear all
              </button>
            ) : null}
          </div>
          <SheetDescription className={notUsedHere ? 'mt-1 text-[14px] text-[var(--rfd-muted)]' : 'sr-only'}>
            {notUsedHere ? "Platform and time don't change this tab. Only the settlement week does." : 'Choose which trips to count'}
          </SheetDescription>

          <fieldset className="mt-5">
            <legend className="mb-2.5 text-[14px] font-semibold text-[var(--rfd-ink)]">Platform</legend>
            <div className="flex flex-wrap gap-2">
              <Choice on={allPlatforms} onClick={() => setSelectedPlatforms(new Set(['All']))}>
                All
              </Choice>
              {platforms.map((p) => (
                <Choice key={p} on={!allPlatforms && selectedPlatforms.has(p)} onClick={() => togglePlatform(p)}>
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: PLATFORM_COLORS[p] }} aria-hidden="true" />
                  {p}
                </Choice>
              ))}
            </div>
          </fieldset>

          <fieldset className="mt-5">
            <legend className="mb-2.5 text-[14px] font-semibold text-[var(--rfd-ink)]">Time of day</legend>
            <div className="flex flex-wrap gap-2">
              {TIME_CHOICES.map((t) => (
                <Choice
                  key={t.value}
                  on={timeFilter.preset === t.value}
                  onClick={() =>
                    setTimeFilter(
                      t.value === 'custom'
                        ? { preset: 'custom', customFrom: timeFilter.customFrom || '09:00', customTo: timeFilter.customTo || '17:00' }
                        : { preset: t.value },
                    )
                  }
                >
                  {t.label}
                </Choice>
              ))}
            </div>
            {timeFilter.preset !== 'all' && timeFilter.preset !== 'custom' ? (
              <p className="mt-2 text-[14px] text-[var(--rfd-muted)]">
                {TIME_CHOICES.find((t) => t.value === timeFilter.preset)?.hint}
              </p>
            ) : null}
            {timeFilter.preset === 'custom' ? (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1.5 block text-[14px] font-semibold text-[var(--rfd-ink)]">From</span>
                  <input
                    type="time"
                    className="rfd-input px-3"
                    value={timeFilter.customFrom || ''}
                    onChange={(e) => setTimeFilter({ ...timeFilter, customFrom: e.target.value })}
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[14px] font-semibold text-[var(--rfd-ink)]">To</span>
                  <input
                    type="time"
                    className="rfd-input px-3"
                    value={timeFilter.customTo || ''}
                    onChange={(e) => setTimeFilter({ ...timeFilter, customTo: e.target.value })}
                  />
                </label>
              </div>
            ) : null}
          </fieldset>

          <button type="button" className="rfd-btn rfd-btn-primary mt-6 w-full" onClick={() => setOpen(false)}>
            Done
          </button>
        </SheetContent>
      </Sheet>
    </>
  );
}
