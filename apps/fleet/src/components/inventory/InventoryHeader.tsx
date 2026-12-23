import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { InventoryHistoryButton, InventoryPrimaryTabs } from './InventoryPrimaryTabs';
import { InventoryOverflowMenu } from './InventoryOverflowMenu';
import { useIn1OverviewForm } from './screens/hooks/useIn1OverviewForm';
import { useInventoryLive } from './inventoryLive';
import { useInventoryShell } from './InventoryShellContext';
import { chainCheckLine } from './inventoryData';
import { useFleetTimezone } from '../../utils/timezoneDisplay';

/** Settings, more, History, Receive, Issue: the Stitch buttons on the right of every Inventory tab. */
export function InventoryHeaderActions() {
  const shell = useInventoryShell();
  const form = useIn1OverviewForm();
  return (
    <>
      <button type="button" onClick={() => shell.openModal('inventory-settings')} aria-label="Settings" title="Settings" className="w-12 h-12 rounded-[14px] bg-surface-container-lowest flex items-center justify-center">
        <span aria-hidden="true" className="material-symbols-outlined text-[20px]">settings</span>
      </button>
      <InventoryOverflowMenu items={form.headerMoreMenuItems} title="More options" />
      <InventoryHistoryButton />
      {!shell.readOnly ? (
        <>
          <button type="button" onClick={() => shell.openModal('receive')} className="h-12 px-4 flex items-center gap-2 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold">
            <span aria-hidden="true" className="material-symbols-outlined text-[20px]">inbox</span>
            <span>Receive</span>
          </button>
          <button type="button" onClick={() => shell.openIssue()} className="h-12 px-5 flex items-center gap-2 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold">
            <span aria-hidden="true" className="material-symbols-outlined text-[20px]">grid_view</span>
            <span>Issue</span>
          </button>
        </>
      ) : null}
    </>
  );
}

/** Stitch desktop header shared by every Inventory tab: title, plain line, nightly check, buttons on the right. */
/** actions: leave out for the standard buttons, pass null for none. */
export function InventoryDesktopHeader({ actions }: { actions?: ReactNode }) {
  const shell = useInventoryShell();
  const live = useInventoryLive(shell);
  const timezone = useFleetTimezone();
  const nightly = chainCheckLine(live.chainCheckedAt, live.chainCheckOk, timezone);
  const bad = live.chainCheckOk === false || nightly.stale;
  return (
    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
      <div className="flex flex-col gap-2 min-w-0">
        <h1 className="font-headline-xl text-headline-xl text-on-surface">Inventory &amp; Asset Management</h1>
        <p className="text-[15px] leading-[22px] text-on-surface-variant">What you have, where it is, and what every car is missing.</p>
        <p className="flex items-center gap-2 text-[13px] font-semibold">
          <span className={`w-2 h-2 rounded-full shrink-0 ${bad ? 'bg-[#e11d48]' : 'bg-[#059669]'}`} aria-hidden="true" />
          <span className={bad ? 'text-[#e11d48]' : 'text-[#059669]'} data-testid="nightly-check-line">{nightly.text}</span>
        </p>
      </div>
      {actions === null ? null : (
        <div className="flex flex-wrap items-center gap-3 shrink-0">{actions ?? <InventoryHeaderActions />}</div>
      )}
    </div>
  );
}

/** The three tabs, with an optional control on the right (Stock: Store items / Serial-numbered). */
export function InventoryTabsRow({ right }: { right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <InventoryPrimaryTabs variant="pill" />
      {right ?? null}
    </div>
  );
}

export type ActionSheetRow = { label: string; icon: string; onClick: () => void; danger?: boolean; disabled?: boolean };

/** Phone bottom sheet (Stitch "card ⋯ sheet"): title, grey line, one row per action, Cancel. */
export function InventoryActionSheet({
  open,
  title,
  subtitle,
  rows,
  onClose,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  rows: ActionSheetRow[];
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fleet-inventory-stitch fixed inset-0 z-[120] flex items-end md:items-center md:justify-center md:p-6" role="presentation" onClick={onClose}>
      <div className="absolute inset-0 bg-[rgba(15,23,42,0.45)] backdrop-blur-[2px]" aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative w-full max-h-[90dvh] overflow-y-auto bg-white rounded-t-[28px] border-b-[length:var(--phone-b)] border-white px-5 pt-3 pb-5 shadow-[0_-20px_40px_-20px_rgba(15,23,42,0.35)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-[#d7dbe8] mx-auto mb-4 md:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#eef0f6]">
          <div className="min-w-0">
            <h2 className="font-headline-md text-headline-md text-on-surface truncate">{title}</h2>
            {subtitle ? <p className="text-[15px] text-on-surface-variant mt-0.5">{subtitle}</p> : null}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="max-md:hidden w-11 h-11 -mr-2 rounded-full flex items-center justify-center hover:bg-[#f2f3f7]">
            <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
          </button>
        </div>
        <div className="flex flex-col divide-y divide-[#eef0f6]">
          {rows.map((r) => (
            <button
              key={r.label}
              type="button"
              disabled={r.disabled}
              onClick={() => {
                onClose();
                r.onClick();
              }}
              className="w-full min-h-[60px] max-md:min-h-[56px] max-md:py-1 py-2 flex items-center gap-4 text-left disabled:opacity-50"
            >
              <span className={`w-12 h-12 rounded-[14px] flex items-center justify-center shrink-0 ${r.danger ? 'bg-[#ffe4e6] text-[#e11d48]' : 'bg-[rgba(226,223,255,0.6)] text-[#3525cd]'}`}>
                <span aria-hidden="true" className="material-symbols-outlined text-[22px]">{r.icon}</span>
              </span>
              <span className={`flex-1 text-[17px] font-semibold ${r.danger ? 'text-[#e11d48]' : 'text-on-surface'}`}>{r.label}</span>
              <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-on-surface-variant">chevron_right</span>
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} className="mt-4 w-full h-12 rounded-[14px] bg-surface-container-lowest text-[16px] font-semibold">
          Cancel
        </button>
      </div>
    </div>,
    document.body,
  );
}

/** Phone bottom sheet with any content (filters etc.): title, close, body, sticky footer. */
export function InventorySheet({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fleet-inventory-stitch fixed inset-0 z-[120] flex items-end" role="presentation" onClick={onClose}>
      <div className="absolute inset-0 bg-[rgba(15,23,42,0.45)] backdrop-blur-[2px]" aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative w-full md:max-w-lg max-h-[90vh] flex flex-col [--safe-b:0px] bg-white rounded-t-[28px] md:rounded-[28px] shadow-[0_-20px_40px_-20px_rgba(15,23,42,0.35)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-3">
          <div className="w-10 h-1 rounded-full bg-[#d7dbe8] mx-auto mb-4" aria-hidden="true" />
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#eef0f6]">
            <h2 className="font-headline-md text-headline-md text-on-surface">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Close" className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center hover:bg-[#f2f3f7]">
              <span aria-hidden="true" className="material-symbols-outlined text-[22px]">close</span>
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4">{children}</div>
        {footer ? (
          <div className="px-5 pt-3 pb-[max(20px,var(--safe-b))] border-t border-[#eef0f6] flex gap-3">{footer}</div>
        ) : null}
        <div aria-hidden className="h-[var(--phone-b)] shrink-0 md:hidden" />
      </div>
    </div>,
    document.body,
  );
}

/** Coloured status pill with a dot: Out (rose), Low (amber), OK (sky). */
export function StockStatusPill({ status, label }: { status: string; label: string }) {
  const tone =
    status === 'out'
      ? 'bg-[#ffe4e6] text-[#e11d48]'
      : status === 'low'
        ? 'bg-[#ffedd5] text-[#c2410c]'
        : 'bg-[#e0f2fe] text-[#0369a1]';
  return (
    <span className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[13px] font-semibold whitespace-nowrap ${tone}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
      {label}
    </span>
  );
}

/** "Counted by quantity" / "Serial-numbered" (the tracking word the server sends is never shown raw). */
export function trackingLabel(tracking: string): string {
  return tracking === 'serial' ? 'Serial-numbered' : 'Counted by quantity';
}
