/**
 * WRA-38 banners on the week: "Waiting for approval" (Approve / Reject / Withdraw)
 * and "This request is out of date". In-app overlay for the reject reason.
 */
import React, { useState } from 'react';
import { Clock, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import {
  approveRequest,
  rejectRequest,
  withdrawRequest,
  type ReconApprovalItem,
} from '../../../services/reconApi';
import { cn } from '../../ui/utils';
import { btn, ConfirmPopup, headingFont, inputCls, labelCls } from './reconLook';
import { approvalErrorMessage } from './useReconApprovals';

function sentWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export function ReconPendingApprovalBanner({
  items,
  me,
  canApprove,
  onChanged,
}: {
  items: ReconApprovalItem[];
  me: string | null;
  canApprove: boolean;
  onChanged: () => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<ReconApprovalItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  if (items.length === 0) return null;

  const run = async (id: string | number, fn: () => Promise<unknown>, done: string) => {
    setBusyId(String(id));
    try {
      await fn();
      toast.success(done);
      onChanged();
    } catch (e) {
      toast.error(approvalErrorMessage(e));
      onChanged();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-3" data-testid="recon-pending-approvals">
      {items.map((item) => {
        const mine = !!me && item.preparedBy === me;
        const stale = item.status === 'stale';
        const busy = busyId === String(item.requestId);
        return (
          <div
            key={String(item.requestId)}
            className={cn(
              'flex flex-col gap-3 rounded-2xl border px-4 py-4 sm:flex-row sm:items-center sm:justify-between md:px-5',
              stale
                ? 'border-[#c7d2fe] bg-[#eef2ff] dark:border-indigo-900 dark:bg-indigo-950/30'
                : 'border-[#fde68a] bg-[#fffbeb] dark:border-amber-900 dark:bg-amber-950/30',
            )}
            data-testid={stale ? 'recon-approval-stale' : 'recon-approval-waiting'}
          >
            <div className="flex min-w-0 items-start gap-3">
              {stale ? (
                <RefreshCw className="mt-0.5 h-5 w-5 shrink-0 text-[#4f46e5]" aria-hidden />
              ) : (
                <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#d97706]" aria-hidden />
              )}
              <div className="min-w-0 text-[14px] leading-5">
                <p className="text-[15px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
                  {stale ? 'This request is out of date' : 'Waiting for approval'}: {item.label}
                </p>
                <p className="mt-0.5 text-[#475569] dark:text-slate-300">
                  {mine ? 'You sent it' : 'Sent'} {sentWhen(item.sentAt)}
                  {item.reason ? ` · “${item.reason}”` : ''}
                  {stale ? (mine ? ' · The week changed since. Withdraw it and prepare it again.' : ' · Ask the sender to prepare it again.') : ''}
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:shrink-0">
              {!stale && canApprove && !mine ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setRejecting(item)}
                    className={btn.danger}
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(item.requestId, () => approveRequest(item.requestId), `${item.label} approved`)}
                    data-testid="recon-approval-approve"
                    className={btn.primary}
                  >
                    {busy ? 'Working…' : 'Approve'}
                  </button>
                </>
              ) : null}
              {mine ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(item.requestId, () => withdrawRequest(item.requestId), 'Request withdrawn')}
                  className={btn.danger}
                >
                  {busy ? 'Working…' : 'Withdraw'}
                </button>
              ) : null}
            </div>
          </div>
        );
      })}

      <ConfirmPopup
        open={!!rejecting}
        onOpenChange={(o) => {
          if (!o) {
            setRejecting(null);
            setRejectReason('');
          }
        }}
        title={`Reject: ${rejecting?.label ?? ''}?`}
        danger
        cancelLabel="Keep it"
        confirmLabel="Reject"
        confirmDisabled={!rejectReason.trim()}
        testId="recon-approval-reject"
        onConfirm={() => {
          const target = rejecting;
          const reason = rejectReason.trim();
          setRejecting(null);
          setRejectReason('');
          if (target) void run(target.requestId, () => rejectRequest(target.requestId, reason), 'Request rejected');
        }}
      >
        <p>The sender sees your reason.</p>
        <label htmlFor="recon-reject-reason" className={labelCls}>
          Reason
        </label>
        <textarea
          id="recon-reject-reason"
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
          rows={3}
          placeholder="Why are you rejecting it?"
          className={cn(inputCls, '!h-auto min-h-[96px] py-3')}
        />
      </ConfirmPopup>
    </div>
  );
}
