import { useState } from 'react';
import { Textarea } from '../../ui/textarea';
import { PhoneDriver, methodLabel } from './MovementHistoryList';
import { cn } from '../../ui/utils';
import {
  KindPill,
  movementKindLabel,
  movementWeekLabel,
  type SettlementMovementRow,
} from './MovementHistoryTable';
import {
  ConfirmPopup,
  DriverAvatar,
  MCard,
  MChip,
  StateLoading,
  headingFont,
  jd,
  labelCls,
  rowBtn,
  tableCls,
} from './settlementsLook';

export type ApprovalQueueProps = {
  movements: SettlementMovementRow[];
  loading?: boolean;
  onApprove: (movementId: string, note: string) => void | Promise<void>;
  onReject: (movementId: string, note: string) => void | Promise<void>;
  onOpenDriver?: (driverId: string) => void;
};

/**
 * Maker–checker queue — movements with approval_state=pending.
 * Desktop: a card with a table. Phone: a card with one lavender panel per movement.
 */
export function ApprovalQueue({
  movements,
  loading,
  onApprove,
  onReject,
  onOpenDriver,
}: ApprovalQueueProps) {
  const pending = movements.filter(
    (m) => String(m.approvalState || '').toLowerCase() === 'pending',
  );

  const [target, setTarget] = useState<{
    row: SettlementMovementRow;
    decision: 'approve' | 'reject';
  } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!target) return;
    setBusy(true);
    try {
      if (target.decision === 'approve') {
        await onApprove(target.row.id, note.trim());
      } else {
        await onReject(target.row.id, note.trim());
      }
      setTarget(null);
      setNote('');
    } catch {
      // The page already says what went wrong; keep the pop-up open so the person can try again.
    } finally {
      setBusy(false);
    }
  };

  const open = (row: SettlementMovementRow, decision: 'approve' | 'reject') => {
    setTarget({ row, decision });
    setNote('');
  };

  const n = pending.length;
  const name = (m: SettlementMovementRow) => m.driverName || m.driverId || '—';

  const driverBtn = (m: SettlementMovementRow, size: number) => (
    <button
      type="button"
      className="inline-flex min-h-[44px] min-w-0 items-center gap-3 rounded-xl text-left font-semibold text-[#0b1026] hover:text-[#4f46e5] disabled:cursor-default dark:text-slate-100"
      onClick={() => m.driverId && onOpenDriver?.(m.driverId)}
      disabled={!m.driverId}
    >
      <DriverAvatar id={m.driverId || m.driverName || m.id} name={name(m)} size={size} />
      <span className="truncate">{name(m)}</span>
    </button>
  );

  return (
    <>
      <MCard className="!p-5 max-md:!border-0 max-md:!bg-transparent max-md:!p-0 max-md:!shadow-none md:!p-6" data-testid="approval-queue">
        <div className="flex items-start justify-between gap-3 max-md:hidden">
          <div className="min-w-0 md:flex md:items-baseline md:gap-4">
            <h3 className="text-[20px] font-bold leading-7 text-[#0b1026] dark:text-slate-50" style={headingFont}>
              Approval queue
            </h3>
            <p className="mt-1 text-[14px] leading-5 text-[#475569] md:mt-0 dark:text-slate-400">
              {n} movement{n === 1 ? ' is' : 's are'} waiting for approval before {n === 1 ? 'it counts' : 'they count'}.
            </p>
          </div>
          <MChip tone="violet">{n} pending</MChip>
        </div>

        {loading ? (
          <div className="mt-4">
            <StateLoading label="Loading approvals…" />
          </div>
        ) : n === 0 ? (
          <p className="mt-4 rounded-2xl bg-[#f5f6fe] px-4 py-6 text-center text-[15px] text-[#475569] dark:bg-slate-800/60 dark:text-slate-300">
            No movements awaiting approval.
          </p>
        ) : (
          <>
            {/* Phone */}
            <ul className="space-y-3 md:hidden">
              {pending.map((m) => (
                <li key={m.id} className="rounded-[20px] border border-[#e9ecf5] bg-white p-3 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)]">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <PhoneDriver row={m} onOpenDriver={onOpenDriver} sub={`${movementWeekLabel(m)} · ${movementKindLabel(m.kind)}${m.method ? ` · ${methodLabel(m.method)}` : ''}`} />
                    </div>
                    <span className="shrink-0 text-[15px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50">
                      {jd(m.amount)}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-3">
                    <button type="button" className={cn(rowBtn.soft, '!h-12 w-full')} onClick={() => open(m, 'approve')}>
                      Approve
                    </button>
                    <button type="button" className={cn(rowBtn.danger, '!h-12 w-full')} onClick={() => open(m, 'reject')}>
                      Reject
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            {/* Desktop */}
            <div className="mt-4 hidden overflow-x-auto md:block">
              <table className="w-full min-w-[760px] border-collapse text-[15px]">
                <thead className="text-left text-[14px] font-semibold text-[#475569] dark:text-slate-300">
                  <tr>
                    <th className="h-12 pr-4 font-semibold">Driver</th>
                    <th className="h-12 pr-4 font-semibold">Week</th>
                    <th className="h-12 pr-4 font-semibold">Kind</th>
                    <th className="h-12 pr-4 text-right font-semibold">Amount</th>
                    <th className="h-12 pl-6 pr-4 font-semibold">Method</th>
                    <th className="h-12 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pending.map((m) => (
                    <tr key={m.id} className={tableCls.row}>
                      <td className="py-3 pr-4">{driverBtn(m, 40)}</td>
                      <td className="whitespace-nowrap py-3 pr-4 text-[#475569] dark:text-slate-300">{movementWeekLabel(m)}</td>
                      <td className="py-3 pr-4">
                        <KindPill kind={m.kind} />
                      </td>
                      <td className="whitespace-nowrap py-3 pr-4 text-right font-semibold tabular-nums">{jd(m.amount)}</td>
                      <td className="whitespace-nowrap py-3 pl-6 pr-4 text-[#475569] dark:text-slate-300">{m.method || '—'}</td>
                      <td className="py-3">
                        <div className="flex justify-end gap-2">
                          <button type="button" className={rowBtn.secondary} onClick={() => open(m, 'approve')}>
                            Approve
                          </button>
                          <button type="button" className={rowBtn.danger} onClick={() => open(m, 'reject')}>
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </MCard>

      <ConfirmPopup
        open={!!target}
        onOpenChange={(o) => !o && setTarget(null)}
        title={target?.decision === 'reject' ? 'Reject this movement?' : 'Approve this movement?'}
        confirmLabel={target?.decision === 'reject' ? 'Reject' : 'Approve'}
        danger={target?.decision === 'reject'}
        busy={busy}
        onConfirm={() => void submit()}
        testId={target?.decision === 'reject' ? 'reject-movement' : 'approve-movement'}
      >
        {target ? (
          <p className="text-[14px] text-[#475569] dark:text-slate-400">
            {name(target.row)} · {movementWeekLabel(target.row)} · {movementKindLabel(target.row.kind)} · {jd(target.row.amount)}
            {target.row.method ? ` · ${target.row.method}` : ''}
          </p>
        ) : null}
        <p>
          {target?.decision === 'reject'
            ? 'Nothing is recorded for that week. The note is kept with the decision.'
            : 'The movement then counts in the week. The note is kept with the decision.'}
        </p>
        <div>
          <label htmlFor="approval-note" className={labelCls}>
            Note (optional)
          </label>
          <Textarea
            id="approval-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add a note…"
            rows={3}
            disabled={busy}
            className="min-h-[96px] rounded-[14px] border-[1.5px] border-[#d7dbe8] text-[15px]"
          />
        </div>
      </ConfirmPopup>
    </>
  );
}
