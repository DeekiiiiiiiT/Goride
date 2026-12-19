/**
 * Shared Expense Hub UI states + document / rule status chips (Business Finance look, Stitch file 13).
 * Keeps every subview's loading / empty / error / denied handling identical.
 */
import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { cn } from '../../ui/utils';
import { btn } from '../bfLook';
import type { ExpenseDocumentStatus, ExpenseRuleStatus } from '../../../types/expenseHub';

/** Placeholder lines where the list will appear. `label` is kept for screen readers. */
export function HubLoading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="space-y-2 py-2" aria-busy="true" aria-label={label} role="status">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-12 w-full animate-pulse rounded-2xl bg-[#f5f6fe] dark:bg-slate-800/60" />
      ))}
    </div>
  );
}

export function HubError({
  message,
  onRetry,
}: {
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#fff1f2] px-4 py-3 text-[14px] text-[#be123c] dark:bg-rose-950/40 dark:text-rose-300"
    >
      <span className="min-w-0 flex-1">{message || 'Something went wrong loading Expense Hub data.'}</span>
      {onRetry && (
        <button type="button" className={cn(btn.secondary, '!h-11 !px-4 !text-[14px]')} onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function HubEmpty({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#d7dbe8] px-4 py-12 text-center dark:border-slate-600">
      <h4 className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{title}</h4>
      {description && <p className="mt-1 max-w-sm text-[13px] text-[#64748b] dark:text-slate-400">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function HubDenied({
  what = 'this section',
  role,
  missingPermission = 'expenses.view',
}: {
  what?: string;
  role?: string | null;
  missingPermission?: string;
}) {
  const ownerLockedOut = role === 'fleet_owner' || role === 'platform_owner' || role === 'admin';
  const diagnostic = `Expense Hub denied. Role: ${role || 'unknown'}. Missing: ${missingPermission}.`;
  return (
    <div className="mx-auto my-8 flex max-w-lg flex-col items-center justify-center gap-3 rounded-[24px] border border-[#eef0f6] bg-white px-6 py-12 text-center shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900">
      <span aria-hidden className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#f1f5f9] text-[#64748b] dark:bg-slate-800">
        <ShieldAlert className="h-6 w-6" />
      </span>
      <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">You don't have permission to view {what}.</p>
      {ownerLockedOut ? (
        <button
          type="button"
          className={cn(btn.secondary, 'mt-1')}
          onClick={() => {
            void navigator.clipboard?.writeText(diagnostic);
          }}
        >
          Report this
        </button>
      ) : (
        <p className="text-[13px] text-[#64748b] dark:text-slate-400">A fleet owner can give you access in User Management.</p>
      )}
    </div>
  );
}

const chip = 'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold leading-5';
const dot = <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />;

const DOC_STATUS: Record<ExpenseDocumentStatus, { label: string; cls: string }> = {
  draft: { label: 'Draft', cls: 'bg-[#f1f5f9] text-[#334155] dark:bg-slate-800 dark:text-slate-300' },
  submitted: { label: 'Waiting approval', cls: 'bg-[#fef3c7] text-[#b45309] dark:bg-amber-950/60 dark:text-amber-300' },
  approved: { label: 'Approved', cls: 'bg-[#e0e7ff] text-[#4338ca] dark:bg-indigo-950/60 dark:text-indigo-300' },
  rejected: { label: 'Rejected', cls: 'bg-[#ffe4e6] text-[#be123c] dark:bg-rose-950/60 dark:text-rose-300' },
  posted: { label: 'Approved', cls: 'bg-[#e0e7ff] text-[#4338ca] dark:bg-indigo-950/60 dark:text-indigo-300' },
  partially_paid: { label: 'Partly paid', cls: 'bg-[#e0f2fe] text-[#0369a1] dark:bg-sky-950/60 dark:text-sky-300' },
  paid: { label: 'Paid', cls: 'bg-[#d1fae5] text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300' },
  voided: { label: 'Voided', cls: 'bg-[#f1f5f9] text-[#64748b] line-through dark:bg-slate-800 dark:text-slate-400' },
};

export function DocStatusBadge({ status }: { status: ExpenseDocumentStatus | string }) {
  const s = DOC_STATUS[status as ExpenseDocumentStatus] || DOC_STATUS.draft;
  return (
    <span className={cn(chip, s.cls)}>
      {dot}
      {s.label}
    </span>
  );
}

const RULE_STATUS: Record<ExpenseRuleStatus, { label: string; cls: string }> = {
  active: { label: 'Active', cls: 'bg-[#d1fae5] text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300' },
  paused: { label: 'Paused', cls: 'bg-[#fef3c7] text-[#b45309] dark:bg-amber-950/60 dark:text-amber-300' },
  ended: { label: 'Ended', cls: 'bg-[#f1f5f9] text-[#334155] dark:bg-slate-800 dark:text-slate-300' },
};

export function RuleStatusBadge({ status }: { status: ExpenseRuleStatus }) {
  const s = RULE_STATUS[status] || RULE_STATUS.ended;
  return (
    <span className={cn(chip, s.cls)}>
      {dot}
      {s.label}
    </span>
  );
}
