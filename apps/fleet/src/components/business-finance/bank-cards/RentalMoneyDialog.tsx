/** Bank & Cards: which rental payments make up this bank line (docs/plans/fleet-rental.md 7.7). They are already counted; this only ties them together. */
import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { bankCardsService, type StatementLine } from '../../../services/bankCardsService';
import { cn } from '../../ui/utils';
import { dayLabel } from '../simple/bfUi';
import { jd } from '../bfLook';
import { errText } from './bcParts';
import { BcChip, BcStep, InfoPanel, LoadError, bc, btn } from './bcLook';

const HOW = { cash: 'Cash', card: 'Card', transfer: 'Bank transfer' } as const;
const WHAT: Record<string, string> = { deposit_in: 'deposit', refund: 'given back', deposit_out: 'deposit returned' };

export function RentalMoneyDialog({ line, onClose, onDone }: { line: StatementLine; onClose: () => void; onDone: (message: string) => void }) {
  const qc = useQueryClient();
  const [picked, setPicked] = React.useState<string[]>([]), [busy, setBusy] = React.useState(false), [problem, setProblem] = React.useState('');
  const command = React.useRef(crypto.randomUUID());
  const read = useQuery({ queryKey: ['bank-cards', 'rental-options', line.id], queryFn: () => bankCardsService.rentalOptions(line.id), staleTime: 0, gcTime: 0, refetchOnWindowFocus: false });
  const want = Math.round(line.amount * 100), list = read.data?.payments ?? [];
  const sum = list.filter((p) => picked.includes(p.id)).reduce((a, p) => a + p.amountMinor, 0), fits = picked.length > 0 && sum === want;
  const save = async () => {
    setBusy(true);
    setProblem('');
    try {
      await bankCardsService.rentalMoney(line.id, picked, command.current);
      void qc.invalidateQueries({ queryKey: ['rentals'] });
      onDone(picked.length === 1 ? 'Payment matched' : `${picked.length} payments matched`);
    } catch (e) {
      command.current = crypto.randomUUID();
      setProblem(errText(e, 'That did not save. Try again.'));
      void read.refetch();
    } finally {
      setBusy(false);
    }
  };
  return (
    <BcStep title="Rental money" subtitle={`${jd(line.amount)} · ${dayLabel(line.postedOn)}`} titleId="bc-rental-money" onClose={onClose} locked={busy} testId="bc-rental-money-step"
      footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy || !fits} onClick={() => void save()}>{busy ? 'Saving…' : picked.length > 1 ? `Match ${picked.length} payments` : 'Match payment'}</button></>}>
      {problem ? <div role="alert" className="mb-4"><InfoPanel tone="rose">{problem}</InfoPanel></div> : null}
      {read.isLoading ? <div role="status" aria-label="Loading payments…" className="space-y-3">{[1, 2, 3].map((n) => <div key={n} className={cn(bc.skeleton, 'h-16 w-full')} />)}</div>
        : !read.data ? <LoadError message={errText(read.error, "Couldn't load the payments.")} onRetry={() => void read.refetch()} />
          : !list.length ? <p className={cn(bc.text, bc.body)}>Every rental payment up to this day is already on a bank line.</p> : (
            <>
              <h3 className={cn(bc.section, 'mb-3')}>Rental payments not banked yet</h3>
              <ul className="space-y-2.5">{list.map((p) => {
                const on = picked.includes(p.id);
                return <li key={p.id}><label className={cn('flex min-h-[56px] cursor-pointer items-center gap-3 rounded-2xl border-[1.5px] px-4 py-2.5', on ? 'border-[#4f46e5] bg-[#eef0ff]' : 'border-[#d7dbe8]')}><input type="checkbox" checked={on} disabled={busy} onChange={() => setPicked(on ? picked.filter((x) => x !== p.id) : [...picked, p.id])} className="h-5 w-5 shrink-0 accent-[#4f46e5]" /><span className="min-w-0 flex-1"><span className={cn('block text-[15px] font-semibold', bc.ink)}>{p.renter}</span><span className={cn('block', bc.small, bc.muted)}>R-{p.number} · {[p.method ? HOW[p.method] : '', WHAT[p.kind], dayLabel(p.paidOn)].filter(Boolean).join(' · ')}</span></span><span className="whitespace-nowrap text-[15px] font-bold tabular-nums">{p.amountMinor < 0 ? '−' : ''}{jd(Math.abs(p.amountMinor) / 100)}</span></label></li>;
              })}</ul>
              <div role="status" className="sticky bottom-0 mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#eef0f6] bg-white py-3"><strong>Picked</strong><span className="flex items-center gap-2"><strong className="tabular-nums">{sum < 0 ? '−' : ''}{jd(Math.abs(sum) / 100)}</strong>{fits ? <BcChip tone="emerald"><Check className="h-4 w-4" aria-hidden />Matches</BcChip> : picked.length ? <BcChip tone="amber">{jd(Math.abs(want - sum) / 100)} {(want - sum) * Math.sign(want) > 0 ? 'short' : 'over'}</BcChip> : null}</span></div>
            </>
          )}
    </BcStep>
  );
}
