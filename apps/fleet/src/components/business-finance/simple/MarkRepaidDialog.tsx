/**
 * Mark fuel money as repaid (Stitch Screen 6; phone file 13 screen 19 = bottom sheet).
 * Untick fills to repay part of the list. Paying back is not a new expense: the fuel was already counted.
 */
import React from 'react';
import { Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { markOwedToOwnerRepaid, repaidMessage, selectedOwedTotal, type OwedToOwnerRow } from '../owedToOwner';
import { btn, BusyLabel, failReason, IconCircle, jd, MoneyDialog, MoneyPopup } from '../bfLook';
import { useIsMobile } from '../../ui/use-mobile';
import { cn } from '../../ui/utils';
import { dayLabel } from './bfUi';

const INTRO = 'You paid for these fills yourself. Mark them repaid once the company has paid you back.';

export function MarkRepaidDialog({
  rows,
  onClose,
  onDone,
}: {
  rows: OwedToOwnerRow[];
  onClose: () => void;
  onDone: () => void;
}) {
  const phone = useIsMobile();
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set(rows.map((r) => r.id)));
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const total = selectedOwedTotal(rows, selected);

  const close = () => {
    if (!saving) onClose();
  };

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await markOwedToOwnerRepaid([...selected]);
      toast.success(repaidMessage(res, (n) => jd(n)));
      onDone();
    } catch (e) {
      const msg = failReason(e) ?? 'These fills were not marked repaid. Check your connection and try again.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const list = (
    <div data-testid="bf-mark-repaid">
      <div className="divide-y divide-[#f0f2f8] border-y border-[#f0f2f8] dark:divide-slate-800 dark:border-slate-800">
        {rows.map((r) => (
          <label key={r.id} className="flex min-h-[56px] cursor-pointer items-center gap-4 py-3">
            <input
              type="checkbox"
              className="h-6 w-6 shrink-0 rounded accent-[#4f46e5]"
              checked={selected.has(r.id)}
              onChange={() => toggle(r.id)}
            />
            <span className="min-w-0 flex-1 text-[15px] text-[#0b1026] dark:text-slate-100">
              {dayLabel(r.date)}
              {r.location ? ` · ${r.location}` : r.plate ? ` · ${r.plate}` : ''}
            </span>
            <span className="text-[15px] font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{jd(r.amount)}</span>
          </label>
        ))}
      </div>
      <div className="flex items-center justify-between pt-4">
        <span className="text-[16px] font-bold text-[#0b1026] dark:text-slate-50">Repaid to you:</span>
        <span className="text-[20px] font-semibold tabular-nums text-[#0b1026] dark:text-slate-50">{jd(total)}</span>
      </div>
      {error ? (
        <p role="alert" className="mt-3 rounded-2xl bg-[#fff1f2] px-4 py-3 text-[14px] text-[#be123c] dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </p>
      ) : null}
    </div>
  );

  const footer = (
    <>
      <button type="button" className={cn(btn.secondary, phone && 'flex-1')} onClick={close} disabled={saving}>
        Cancel
      </button>
      <button type="button" className={cn(btn.primary, phone && 'flex-1')} onClick={save} disabled={saving || selected.size === 0}>
        <BusyLabel busy={saving}>Mark repaid</BusyLabel>
      </button>
    </>
  );

  if (phone) {
    return (
      <MoneyPopup
        open
        onOpenChange={(o) => (!o ? close() : undefined)}
        title="Mark fuel money as repaid"
        description={INTRO}
        icon={
          <IconCircle tone="emerald">
            <Wallet className="h-5 w-5" />
          </IconCircle>
        }
        footer={<div className="sticky bottom-0 flex gap-3 bg-white pt-2 dark:bg-slate-900">{footer}</div>}
      >
        {list}
      </MoneyPopup>
    );
  }

  return (
    <MoneyDialog open onOpenChange={(o) => (!o ? close() : undefined)} title="Mark fuel money as repaid" description={INTRO} size="lg" locked={saving} footer={footer}>
      {list}
    </MoneyDialog>
  );
}
