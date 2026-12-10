/**
 * Mark fuel money as repaid (Stitch Screen 6). Untick fills to repay part of the list.
 * Paying back is not a new expense: the fuel was already counted.
 */
import React from 'react';
import { Loader2, Wallet, X } from 'lucide-react';
import { toast } from 'sonner';
import { markOwedToOwnerRepaid, repaidMessage, selectedOwedTotal, type OwedToOwnerRow } from '../owedToOwner';
import { bf, dayLabel, jmd } from './bfUi';

export function MarkRepaidDialog({
  rows,
  onClose,
  onDone,
}: {
  rows: OwedToOwnerRow[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set(rows.map((r) => r.id)));
  const [saving, setSaving] = React.useState(false);
  const total = selectedOwedTotal(rows, selected);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const save = async () => {
    setSaving(true);
    try {
      const res = await markOwedToOwnerRepaid([...selected]);
      toast.success(repaidMessage(res, (n) => jmd(n, true)));
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not mark these fills repaid');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#191c1e]/40 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="bf-repaid-title" className={`${bf.card} w-full max-w-[700px] p-8 max-h-[90vh] overflow-y-auto`}>
        <div className="flex items-start justify-between">
          <div className={`w-12 h-12 rounded-full flex items-center justify-center ${bf.tone.green}`}>
            <Wallet className="w-5 h-5" aria-hidden />
          </div>
          <button type="button" className={bf.btn} onClick={onClose} disabled={saving}>
            Close <X className="w-4 h-4" aria-hidden />
          </button>
        </div>
        <h2 id="bf-repaid-title" className={`${bf.text} text-[26px] leading-[34px] font-semibold mt-4`}>Mark fuel money as repaid</h2>
        <p className={`${bf.muted} text-[16px] leading-[26px] mt-2`}>
          You paid for these fills yourself. Mark them repaid once the company has paid you back.
        </p>
        <div className={`mt-6 border-t ${bf.divider} divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]`}>
          {rows.map((r) => (
            <label key={r.id} className="flex items-center gap-4 py-4 min-h-[56px] cursor-pointer">
              <input
                type="checkbox"
                className="w-5 h-5 accent-[#4f46e5]"
                checked={selected.has(r.id)}
                onChange={() => toggle(r.id)}
              />
              <span className={`flex-1 text-[16px] ${bf.text}`}>
                {dayLabel(r.date)}
                {r.location ? ` · ${r.location}` : r.plate ? ` · ${r.plate}` : ''}
              </span>
              <span className={`text-[16px] tabular-nums ${bf.text}`}>{jmd(r.amount, true)}</span>
            </label>
          ))}
        </div>
        <div className={`border-t ${bf.divider} pt-6 flex items-center justify-between`}>
          <span className={`text-[16px] font-semibold ${bf.text}`}>Repaid to you:</span>
          <span className={`text-[20px] font-semibold tabular-nums ${bf.text}`}>{jmd(total, true)}</span>
        </div>
        <div className="mt-6 flex justify-end gap-4">
          <button type="button" className={`${bf.btn} px-6`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${bf.btnPrimary} px-7`} onClick={save} disabled={saving || selected.size === 0}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
            Mark repaid
          </button>
        </div>
      </div>
    </div>
  );
}
