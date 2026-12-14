/**
 * Drivers list — phone parts (below md). The phone gets its own pieces instead of the desktop ones squeezed:
 * one main button with the rest behind "⋯", search + a filter sheet, chips for filters in use, a short
 * summary card, and a Select mode with a bottom bar. Every action is still there, one tap away.
 * Tablet and desktop never render these.
 */
import * as React from 'react';
import { Check, CheckSquare, Download, MoreHorizontal, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../../ui/sheet';
import type { DriverSavedView } from '../driverSavedViews';

type Option = { value: string; label: string };

/** Shared look for a bottom sheet (same as the row menu). */
export const PHONE_SHEET_CLS =
  'rfd rfd-dialog max-h-[90dvh] gap-0 overflow-y-auto rounded-t-[28px] border-0 !bg-[var(--rfd-card)] !px-6 !pb-[max(24px,env(safe-area-inset-bottom,0px))] !pt-3';

/** One row in a phone sheet (also passed to the invite buttons so they look the same). */
export const PHONE_SHEET_ROW =
  'flex min-h-[60px] w-full items-center gap-4 rounded-xl text-left text-[17px] text-[var(--rfd-ink)] hover:bg-[var(--rfd-hover)]';

function Grabber() {
  return <span className="mx-auto mb-5 block h-1.5 w-10 rounded-full bg-[var(--rfd-border)]" aria-hidden="true" />;
}

/** Main button + "⋯" (invites, pending invites, export, select). */
export function PhoneActions({
  onAddDriver,
  fallback,
  more,
  canExport,
  onExport,
  canSelect,
  onSelect,
}: {
  onAddDriver?: () => void;
  /** Shown instead of Add driver when there is no add (e.g. the Couriers tab's invite button). */
  fallback?: React.ReactNode;
  /** Extra rows for the "⋯" sheet (invite / pending invites), already styled as sheet rows. */
  more?: React.ReactNode;
  canExport: boolean;
  onExport: () => void;
  canSelect: boolean;
  onSelect: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const hasMore = Boolean(more) || canExport || canSelect;
  return (
    <div className="flex items-center gap-2 md:hidden">
      {onAddDriver ? (
        <button type="button" className="rfd-btn rfd-btn-primary flex-1" onClick={onAddDriver}>
          <Plus className="h-5 w-5" aria-hidden="true" />
          Add driver
        </button>
      ) : (
        <div className="flex flex-1 [&>*]:w-full [&_button]:w-full">{fallback}</div>
      )}
      {hasMore ? (
        <>
          <button
            type="button"
            className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-2xl border-[1.5px] border-[var(--rfd-border)] bg-[var(--rfd-card)] text-[var(--rfd-ink)]"
            aria-label="More drivers actions"
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
          >
            <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
          </button>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetContent side="bottom" hideCloseButton className={PHONE_SHEET_CLS} onOpenAutoFocus={(e) => e.preventDefault()}>
              <Grabber />
              <SheetTitle className="!text-[22px]">Drivers</SheetTitle>
              <SheetDescription className="sr-only">More actions for your drivers</SheetDescription>
              <div className="mt-3">
                {more}
                {canSelect ? (
                  <button
                    type="button"
                    className={PHONE_SHEET_ROW}
                    onClick={() => {
                      setOpen(false);
                      onSelect();
                    }}
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600" aria-hidden="true">
                      <CheckSquare className="h-5 w-5" />
                    </span>
                    Select drivers
                  </button>
                ) : null}
                {canExport ? (
                  <button
                    type="button"
                    className={PHONE_SHEET_ROW}
                    onClick={() => {
                      setOpen(false);
                      onExport();
                    }}
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-100 text-sky-700" aria-hidden="true">
                      <Download className="h-5 w-5" />
                    </span>
                    Export list
                  </button>
                ) : null}
              </div>
              <button type="button" className="rfd-btn rfd-btn-secondary mt-4 w-full" onClick={() => setOpen(false)}>
                Cancel
              </button>
            </SheetContent>
          </Sheet>
        </>
      ) : null}
    </div>
  );
}

function ChipGroup({
  title,
  options,
  value,
  onChange,
}: {
  title: string;
  options: Option[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <fieldset className="mt-5">
      <legend className="mb-2.5 text-[14px] font-semibold text-[var(--rfd-ink)]">{title}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border-[1.5px] px-4 text-[15px] font-medium ${
                on
                  ? 'border-transparent bg-[#0b1026] text-white dark:bg-indigo-500'
                  : 'border-[var(--rfd-border)] bg-[var(--rfd-card)] text-[var(--rfd-ink)]'
              }`}
              onClick={() => onChange(o.value)}
            >
              {on ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
              {o.value === 'all' ? 'All' : o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Filter icon next to search; opens every filter and the saved views in one sheet. */
export function PhoneFilterSheet({
  activeCount,
  status,
  onStatus,
  statusOptions,
  tier,
  onTier,
  tierOptions,
  performance,
  onPerformance,
  performanceOptions,
  followUpsDue,
  followUpsOnly,
  onFollowUpsOnly,
  blockedCount = 0,
  blockedOnly = false,
  onBlockedOnly,
  savedViews,
  activeViewId,
  onApplyView,
  onDeleteView,
  onOpenSaveView,
  onClearAll,
  resultCount,
}: {
  activeCount: number;
  status: string;
  onStatus: (v: string) => void;
  statusOptions: Option[];
  tier: string;
  onTier: (v: string) => void;
  tierOptions: Option[];
  performance: string;
  onPerformance: (v: string) => void;
  performanceOptions: Option[];
  followUpsDue: number;
  followUpsOnly: boolean;
  onFollowUpsOnly: (v: boolean) => void;
  blockedCount?: number;
  blockedOnly?: boolean;
  onBlockedOnly?: (v: boolean) => void;
  savedViews: DriverSavedView[];
  activeViewId?: string;
  onApplyView: (view: DriverSavedView) => void;
  onDeleteView: (id: string) => void;
  onOpenSaveView: () => void;
  onClearAll: () => void;
  resultCount: number;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button
        type="button"
        className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[var(--rfd-border)] bg-[var(--rfd-card)] text-[var(--rfd-ink)] md:hidden"
        aria-label={activeCount ? `Filters, ${activeCount} on` : 'Filters'}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
        {activeCount ? (
          <span
            className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-indigo-600 px-1 text-[11px] font-bold text-white"
            aria-hidden="true"
          >
            {activeCount}
          </span>
        ) : null}
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" hideCloseButton className={PHONE_SHEET_CLS} onOpenAutoFocus={(e) => e.preventDefault()}>
          <Grabber />
          <div className="flex items-center justify-between">
            <SheetTitle className="!text-[22px]">Filters</SheetTitle>
            {activeCount ? (
              <button type="button" className="min-h-11 px-2 text-[15px] font-semibold text-indigo-600" onClick={onClearAll}>
                Clear all
              </button>
            ) : null}
          </div>
          <SheetDescription className="sr-only">Choose which drivers to show</SheetDescription>

          <ChipGroup title="Status" options={statusOptions} value={status} onChange={onStatus} />
          <ChipGroup title="Tier" options={tierOptions} value={tier} onChange={onTier} />
          <ChipGroup title="Performance" options={performanceOptions} value={performance} onChange={onPerformance} />

          {followUpsDue > 0 || followUpsOnly ? (
            <label className="mt-5 flex min-h-12 items-center justify-between gap-3 rounded-2xl bg-[var(--rfd-panel)] px-4">
              <span className="text-[15px] font-medium text-[var(--rfd-ink)]">Only follow-ups due ({followUpsDue})</span>
              <input
                type="checkbox"
                className="h-5 w-5 accent-indigo-600"
                checked={followUpsOnly}
                onChange={(e) => onFollowUpsOnly(e.target.checked)}
              />
            </label>
          ) : null}

          {onBlockedOnly && (blockedCount > 0 || blockedOnly) ? (
            <label className="mt-3 flex min-h-12 items-center justify-between gap-3 rounded-2xl bg-[var(--rfd-panel)] px-4">
              <span className="text-[15px] font-medium text-[var(--rfd-ink)]">Only can't take trips ({blockedCount})</span>
              <input
                type="checkbox"
                className="h-5 w-5 accent-indigo-600"
                checked={blockedOnly}
                onChange={(e) => onBlockedOnly(e.target.checked)}
              />
            </label>
          ) : null}

          <div className="mt-6 border-t border-[var(--rfd-line)] pt-4">
            <p className="text-[14px] font-semibold text-[var(--rfd-ink)]">Saved views</p>
            {savedViews.length === 0 ? (
              <p className="mt-1 text-[14px] text-[var(--rfd-muted)]">No saved views yet.</p>
            ) : (
              <ul className="mt-2 space-y-1">
                {savedViews.map((view) => {
                  const on = view.id === activeViewId;
                  return (
                    <li key={view.id} className="flex items-center gap-1">
                      <button
                        type="button"
                        className={`flex min-h-12 flex-1 items-center gap-2 rounded-xl px-3 text-left text-[16px] ${
                          on ? 'bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200' : 'text-[var(--rfd-ink)]'
                        }`}
                        aria-pressed={on}
                        onClick={() => {
                          onApplyView(view);
                          setOpen(false);
                        }}
                      >
                        <span className="min-w-0 flex-1 truncate">{view.name}</span>
                        {on ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
                      </button>
                      <button
                        type="button"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--rfd-body)] hover:bg-rose-50 hover:text-rose-600"
                        aria-label={`Delete ${view.name}`}
                        onClick={() => onDeleteView(view.id)}
                      >
                        <Trash2 className="h-5 w-5" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <button
              type="button"
              className="mt-2 inline-flex min-h-11 items-center gap-2 text-[15px] font-semibold text-indigo-600"
              onClick={() => {
                setOpen(false);
                onOpenSaveView();
              }}
            >
              <Plus className="h-5 w-5" aria-hidden="true" />
              Save these filters as a view
            </button>
          </div>

          <button type="button" className="rfd-btn rfd-btn-primary mt-6 w-full" onClick={() => setOpen(false)}>
            Show {resultCount.toLocaleString('en-US')} driver{resultCount === 1 ? '' : 's'}
          </button>
        </SheetContent>
      </Sheet>
    </>
  );
}

/** Filters in use, as chips under the search box (× takes one off). */
export function PhoneFilterChips({ chips }: { chips: Array<{ key: string; label: string; onRemove: () => void }> }) {
  if (!chips.length) return null;
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:hidden">
      {chips.map((c) => (
        <button
          key={c.key}
          type="button"
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-indigo-100 px-3.5 text-[14px] font-semibold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200"
          aria-label={`Remove filter ${c.label}`}
          onClick={c.onRemove}
        >
          {c.label}
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

/** Select mode: a bar fixed to the bottom of the phone with what can be done to the chosen drivers. */
export function PhoneSelectBar({
  count,
  canExport,
  canEdit,
  busy,
  onExport,
  onSetActive,
  onSetInactive,
  onDone,
}: {
  count: number;
  canExport: boolean;
  canEdit: boolean;
  busy: boolean;
  onExport: () => void;
  onSetActive: () => void;
  onSetInactive: () => void;
  onDone: () => void;
}) {
  const none = count === 0;
  return (
    <div
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--rfd-line)] bg-[var(--rfd-card)] px-4 pb-[max(12px,env(safe-area-inset-bottom,0px))] pt-3 shadow-[0_-8px_24px_rgba(55,60,90,0.12)] md:hidden"
      role="region"
      aria-label="Selected drivers"
    >
      <div className="flex items-center justify-between">
        <span className="text-[16px] font-bold text-indigo-600">{none ? 'Tap drivers to select' : `${count} selected`}</span>
        <button type="button" className="min-h-11 px-2 text-[15px] font-semibold text-[var(--rfd-ink)]" onClick={onDone}>
          Done
        </button>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {canEdit ? (
          <>
            <button type="button" className="rfd-btn rfd-btn-secondary rfd-btn-sm" disabled={none || busy} onClick={onSetActive}>
              Set active
            </button>
            <button type="button" className="rfd-btn rfd-btn-danger rfd-btn-sm" disabled={none || busy} onClick={onSetInactive}>
              Set inactive
            </button>
          </>
        ) : null}
        {canExport ? (
          <button
            type="button"
            className={`rfd-btn rfd-btn-secondary rfd-btn-sm ${canEdit ? '' : 'col-span-3'}`}
            disabled={none}
            onClick={onExport}
          >
            Export
          </button>
        ) : null}
      </div>
    </div>
  );
}
