/**
 * WRA-32 / WRA-38 approval dialog (Stitch "Approval" pop-ups / bottom sheets), used by Close, Reopen,
 * Accept statement cash and Sign correction:
 *  - Send for approval (shown first; hidden when nobody else can approve)
 *  - Approve it myself (logged as self-approved; a reason is required)
 * Users without approve rights only see Send for approval.
 */
import React, { useEffect, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog';
import { useIsMobile } from '../../ui/use-mobile';
import { cn } from '../../ui/utils';
import { btn, BusyLabel, FailStrip, headingFont, helpCls, labelCls } from './reconLook';

export type ApprovalChoice = 'send' | 'self';

/** Self-approval needs a real reason (same 8-character rule as the server's Close / Reopen). */
export const SELF_APPROVE_MIN_REASON = 8;

export function approvalSubmitError(
  choice: ApprovalChoice,
  reason: string,
  opts?: { ownerSkipsReason?: boolean },
): string | null {
  const r = reason.trim();
  // WRA-46: the company owner approves their own close / reopen without a reason.
  if (choice === 'self' && opts?.ownerSkipsReason) return null;
  if (choice === 'self' && r.length < SELF_APPROVE_MIN_REASON) {
    return `Say why you are approving your own change (at least ${SELF_APPROVE_MIN_REASON} characters).`;
  }
  if (choice === 'send' && r.length < SELF_APPROVE_MIN_REASON) {
    return `Add a short note for the approver (at least ${SELF_APPROVE_MIN_REASON} characters).`;
  }
  return null;
}

export const textareaCls =
  'min-h-[96px] w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 py-3 text-[15px] text-[#0b1026] outline-none placeholder:text-[#94a3b8] focus:border-[#4f46e5] focus:ring-4 focus:ring-[#4f46e5]/15 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';

/**
 * Week Reconciliation pop-up: a centred desktop card (560 / 720 wide) and, on a phone, a bottom sheet
 * with a grab handle and stacked full-width buttons. While busy, Escape / outside click / × do nothing.
 */
export function ReconSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  busy = false,
  size = 'md',
  testId,
  error,
  onRetry,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  busy?: boolean;
  size?: 'md' | 'lg';
  testId?: string;
  error?: string | null;
  onRetry?: () => void;
}) {
  const phone = useIsMobile();
  const close = () => {
    if (!busy) onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent
        hideCloseButton
        data-testid={testId}
        onEscapeKeyDown={(e) => busy && e.preventDefault()}
        onInteractOutside={(e) => busy && e.preventDefault()}
        className={cn(
          'max-h-[92dvh] gap-0 overflow-y-auto rounded-[28px] border-0 bg-white p-6 shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)] md:p-8 dark:bg-slate-900',
          size === 'lg' ? 'sm:max-w-[720px]' : 'sm:max-w-[600px]',
          phone &&
            '!bottom-0 !left-0 !top-auto !w-full !max-w-full !translate-x-0 !translate-y-0 !rounded-b-none !rounded-t-[28px] !px-5 !pb-[max(24px,env(safe-area-inset-bottom,0px))] !pt-3',
        )}
      >
        {phone ? <span aria-hidden className="mx-auto mb-4 block h-1.5 w-10 rounded-full bg-[#d7dbe8]" /> : null}
        <div className="flex items-start justify-between gap-3">
          <DialogTitle
            style={headingFont} className={cn('min-w-0 text-[22px] font-extrabold leading-7 tracking-tight text-[#0b1026] md:text-[26px] md:leading-8 dark:text-slate-50')}
          >
            {title}
          </DialogTitle>
          <button
            type="button"
            aria-label="Close"
            onClick={close}
            disabled={busy}
            className="-mr-2 -mt-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f5f6fe] disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <DialogDescription className={cn('mt-1 text-[15px] text-[#475569] dark:text-slate-300', !description && 'sr-only')}>
          {description || (typeof title === 'string' ? title : 'Details')}
        </DialogDescription>
        <div className="mt-5 space-y-5">{children}</div>
        {error ? (
          <div className="mt-4">
            <FailStrip onRetry={onRetry}>{error}</FailStrip>
          </div>
        ) : null}
        {footer ? (
          <div className={cn('mt-6 flex gap-3', phone ? 'flex-col-reverse [&>button]:w-full' : 'justify-end')}>{footer}</div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Soft lavender summary box with a shield tile (top of every approval pop-up). */
export function ApprovalSummary({ summary, detail, icon }: { summary: React.ReactNode; detail?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex gap-3 rounded-2xl border border-[#e0e7ff] bg-[#f5f6fe] p-4 dark:border-slate-700 dark:bg-slate-800/60">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#e0e7ff] text-[#4f46e5] dark:bg-indigo-950/60 dark:text-indigo-300">
        {icon ?? <ShieldCheck className="h-5 w-5" aria-hidden />}
      </span>
      <div className="min-w-0">
        <p style={headingFont} className={cn('text-[16px] font-bold leading-6 text-[#0b1026] dark:text-slate-50')}>{summary}</p>
        {detail ? <p className="mt-0.5 text-[14px] leading-5 text-[#475569] dark:text-slate-300">{detail}</p> : null}
      </div>
    </div>
  );
}

function ChoiceCard({
  on,
  onPick,
  title,
  body,
  testId,
}: {
  on: boolean;
  onPick: () => void;
  title: string;
  body: string;
  testId: string;
}) {
  return (
    <label
      className={cn(
        'flex min-h-[56px] cursor-pointer gap-3 rounded-2xl border-[1.5px] p-4 transition',
        on
          ? 'border-[#4f46e5] bg-[#f5f6fe] shadow-[0_0_0_4px_rgba(79,70,229,0.12)] dark:bg-indigo-950/30'
          : 'border-[#e2e8f0] bg-white hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900',
      )}
    >
      <input
        type="radio"
        name="approval-choice"
        className="mt-1 h-5 w-5 shrink-0 accent-[#4f46e5]"
        checked={on}
        onChange={onPick}
        data-testid={testId}
      />
      <span className="min-w-0">
        <span style={headingFont} className={cn('block text-[16px] font-bold text-[#0b1026] dark:text-slate-50')}>{title}</span>
        <span className="mt-0.5 block text-[14px] leading-5 text-[#475569] dark:text-slate-300">{body}</span>
      </span>
    </label>
  );
}

export function ReconApprovalDialog({
  open,
  onOpenChange,
  title,
  summary,
  detail,
  confirmLabel,
  canApprove,
  otherApprovers,
  busy,
  onSend,
  onSelfApprove,
  extra,
  ownerSkipsReason = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "Close the week of 2–8 Nov 2026?" */
  title: string;
  /** Bold first line of the summary box, e.g. "3 drivers · Fleet owes J$17,183.53". */
  summary: string;
  /** Second line, what the action does, in plain words. */
  detail: string;
  /** Self-approve button text, e.g. "Approve & lock week". */
  confirmLabel: string;
  /** The user holds recon.approve. */
  canApprove: boolean;
  /** Other people who could approve; 0 hides Send for approval. */
  otherApprovers: number;
  busy: boolean;
  onSend: (reason: string) => void | Promise<void>;
  onSelfApprove: (reason: string) => void | Promise<void>;
  /** Extra confirmation shown above the reason box (e.g. the reopen money warning). */
  extra?: React.ReactNode;
  /** WRA-46: the company owner self-approves Close / Reopen with no reason box (still logged self-approved). */
  ownerSkipsReason?: boolean;
}) {
  const canSend = otherApprovers > 0;
  const [choice, setChoice] = useState<ApprovalChoice>(canSend ? 'send' : 'self');
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    setChoice(canSend ? 'send' : 'self');
    setReason('');
    setTouched(false);
  }, [open, canSend]);

  const skipReason = ownerSkipsReason && choice === 'self';
  const error = approvalSubmitError(choice, reason, { ownerSkipsReason });
  const nobodyCanApprove = !canApprove && !canSend;

  const submit = () => {
    setTouched(true);
    if (error || busy) return;
    if (choice === 'send') void onSend(reason.trim());
    else void onSelfApprove(reason.trim());
  };

  return (
    <ReconSheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      busy={busy}
      testId="recon-approval-dialog"
      footer={
        <>
          <button type="button" onClick={() => onOpenChange(false)} disabled={busy} className={btn.secondary}>
            Cancel
          </button>
          {nobodyCanApprove ? null : (
            <button
              type="button"
              onClick={submit}
              disabled={busy || (touched && !!error)}
              data-testid="recon-approval-submit"
              className={btn.primary}
            >
              <BusyLabel busy={busy}>{choice === 'send' ? 'Send for approval' : confirmLabel}</BusyLabel>
            </button>
          )}
        </>
      }
    >
      <ApprovalSummary summary={summary} detail={detail} />

      {nobodyCanApprove ? (
        <p className="rounded-2xl bg-[#fff1f2] px-4 py-3 text-[14px] leading-5 text-[#be123c] dark:bg-rose-950/40 dark:text-rose-300">
          You can&apos;t approve this, and nobody else in your company can either. Ask the owner to give someone an
          approver role in User Management.
        </p>
      ) : (
        <>
          <div className="space-y-3">
            <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Choose how to approve this:</p>
            <div className="space-y-3" role="radiogroup" aria-label="How to approve">
              {canSend ? (
                <ChoiceCard
                  on={choice === 'send'}
                  onPick={() => setChoice('send')}
                  title="Send for approval"
                  body="Another approver checks it and approves it. Nothing changes until they do."
                  testId="recon-approval-send"
                />
              ) : null}
              {canApprove ? (
                <ChoiceCard
                  on={choice === 'self'}
                  onPick={() => setChoice('self')}
                  title="Approve it myself"
                  body="You prepared this. Approving it yourself is logged as self-approved."
                  testId="recon-approval-self"
                />
              ) : null}
            </div>
          </div>

          {extra}

          {skipReason ? null : (
            <div>
              <label htmlFor="recon-approval-reason" className={labelCls}>
                {choice === 'self' ? 'Why are you approving your own change?' : 'Note for the approver'}
                <span className="text-[#e11d48]"> *</span>
              </label>
              <textarea
                id="recon-approval-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                onBlur={() => setTouched(true)}
                rows={3}
                data-testid="recon-approval-reason"
                className={textareaCls}
              />
              {touched && error ? (
                <p className="mt-1.5 text-[13px] text-[#be123c]">{error}</p>
              ) : (
                <p className={helpCls}>At least {SELF_APPROVE_MIN_REASON} characters.</p>
              )}
            </div>
          )}
        </>
      )}
    </ReconSheet>
  );
}
