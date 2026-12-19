/**
 * InDrive Wallet → Check balance (docs/indrive-wallet-revamp.md).
 * The owner types the two numbers the driver's InDrive app shows (balance + bonus balance) at the
 * end of a day. From then on Roam counts from those numbers only, like the toll tag balance in
 * Week Reconciliation. Old data before the check never needs fixing.
 */
import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import { ArrowRight, Check, Loader2, Smartphone } from 'lucide-react';
import { ListSkeleton } from '../ui/LoadingSkeletons';
import { toast } from 'sonner';
import { api } from '../../services/api';
import type { IndriveWalletCheck } from '../../types/data';
import { MoneyInput, WChip, WalletDialog, cx, firstName, headingFont, w, wj } from './indrive-wallet/walletUi';

export type BalanceCheckTarget = {
  driverId: string;
  driverName: string;
  /** What Roam works out today. */
  balance: number;
  bonusBalance: number;
};

/** "−J$1,567.46" / "J$300.00" (the one money formatter). */
export function signedMoney(n: number): string {
  return wj(n);
}

/** Text typed as "-1,567.46" / "J$300" → number (NaN when empty or not a number). Keeps a leading minus. */
export function typedAmount(text: string): number {
  const raw = String(text ?? '').trim();
  if (!raw) return NaN;
  const negative = /^[−-]/.test(raw);
  const clean = raw.replace(/[^0-9.]/g, '');
  if (!clean) return NaN;
  const v = Number(clean);
  if (!Number.isFinite(v)) return NaN;
  return negative ? -v : v;
}

function todayJamaica(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Jamaica',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function dayLabel(ymd: string): string {
  try {
    return format(parseISO(`${ymd}T12:00:00`), 'EEE d MMM yyyy');
  } catch {
    return ymd;
  }
}

export function IndriveBalanceCheckDialog({
  target,
  canEdit,
  onClose,
  onSaved,
}: {
  target: BalanceCheckTarget | null;
  canEdit: boolean;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const today = todayJamaica();
  const [day, setDay] = useState(today);
  const [balance, setBalance] = useState('');
  const [bonus, setBonus] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    if (!target) return;
    setDay(todayJamaica());
    setBalance('');
    setBonus('');
    setNote('');
    setError(null);
    setRemoveId(null);
  }, [target]);

  const checksQuery = useQuery({
    queryKey: ['indrive-wallet-center', 'checks', target?.driverId],
    enabled: !!target,
    queryFn: () => api.getIndriveWalletChecks(target!.driverId),
  });

  const bal = typedAmount(balance);
  const bon = bonus.trim() ? typedAmount(bonus) : 0;
  const ready = Number.isFinite(bal) && Number.isFinite(bon) && bon >= 0 && !!day && day <= today;
  const showDiff = target && ready && day === today;
  const diff = showDiff ? Math.round((bal + bon - (target!.balance + target!.bonusBalance)) * 100) / 100 : 0;

  const close = () => {
    if (saving || removing) return;
    onClose();
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;
    if (!Number.isFinite(bal)) return setError('Type the balance the InDrive app shows.');
    if (!Number.isFinite(bon) || bon < 0) return setError('Bonus balance must be 0 or more.');
    if (!day || day > today) return setError("Pick the day (it can't be in the future).");
    setSaving(true);
    setError(null);
    try {
      await api.addIndriveWalletCheck({
        driverId: target.driverId,
        day,
        balance: bal,
        bonusBalance: bon,
        note: note.trim() || undefined,
      });
      toast.success(`Balance check saved for ${target.driverName}`);
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the balance check');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (check: IndriveWalletCheck) => {
    setRemoving(true);
    try {
      await api.deleteIndriveWalletCheck(check.id);
      toast.success('Balance check removed');
      setRemoveId(null);
      await checksQuery.refetch();
      await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove the balance check');
    } finally {
      setRemoving(false);
    }
  };

  const checks = checksQuery.data ?? [];
  if (!target) return null;
  const first = firstName(target.driverName);

  // What changes when this is saved (only shown for today's check, when both sides are "now").
  const dMain = showDiff ? Math.round((bal - target.balance) * 100) / 100 : 0;
  const dBonus = showDiff ? Math.round((bon - target.bonusBalance) * 100) / 100 : 0;
  const mainSame = Math.abs(dMain) < 0.005;
  const bonusSame = Math.abs(dBonus) < 0.005;
  const diffText = mainSame && bonusSame
    ? 'Both numbers already match what Roam shows. Saving marks the driver as checked today.'
    : [
        mainSame
          ? 'The InDrive balance already matches.'
          : `InDrive shows ${wj(Math.abs(dMain), true)} ${dMain > 0 ? 'more' : 'less'} than Roam on the InDrive balance. Saving moves Roam to ${wj(bal, true)} and counts from here.`,
        bonusSame
          ? 'The bonus balance already matches.'
          : `InDrive shows ${wj(Math.abs(dBonus), true)} ${dBonus > 0 ? 'more' : 'less'} than Roam on the bonus balance.`,
      ].join(' ');

  return (
    <WalletDialog
      title="Check balance"
      subtitle={`Open ${target.driverName}'s InDrive app and type the two numbers it shows. From then on Roam counts from these numbers.`}
      icon={<Smartphone className="w-5 h-5" />}
      iconClass={w.indigoTile}
      onClose={close}
      full
      testId="indrive-balance-check-dialog"
      footer={
        <>
          <button type="button" className={w.btn} disabled={saving} onClick={close}>
            Cancel
          </button>
          <button
            type="submit"
            form="indrive-balance-check-form"
            className={w.btnPrimary}
            disabled={saving || !canEdit || !ready}
            data-testid="indrive-balance-check-save"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Saving…
              </>
            ) : (
              'Save balance check'
            )}
          </button>
        </>
      }
    >
      <form id="indrive-balance-check-form" onSubmit={(e) => void save(e)} className="space-y-5">
        <div className={cx(w.panel, 'px-4 py-3')}>
          <p className={cx('text-[13px]', w.slate)}>Roam shows today</p>
          <p className="mt-0.5 text-[15px] font-semibold tabular-nums">
            InDrive balance {wj(target.balance, true)} · Bonus balance {wj(target.bonusBalance, true)}
          </p>
        </div>

        <div>
          <label htmlFor="check-day" className={w.label}>Day</label>
          <input
            id="check-day"
            type="date"
            max={today}
            className={w.input}
            value={day}
            onChange={(e) => setDay(e.target.value)}
            required
          />
          <p className={w.help}>
            The balance at the end of this day. Log that day's trips and top-ups first — anything after this day is
            counted from the numbers below.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="check-balance" className={w.label}>Balance in InDrive</label>
            <MoneyInput
              id="check-balance"
              inputMode="decimal"
              placeholder="e.g. 1,250.00"
              value={balance}
              onChange={(e) => setBalance(e.target.value)}
              required
            />
            <p className={w.help}>Can be below zero</p>
          </div>
          <div>
            <label htmlFor="check-bonus" className={w.label}>Bonus balance</label>
            <MoneyInput
              id="check-bonus"
              inputMode="decimal"
              placeholder="0.00"
              value={bonus}
              onChange={(e) => setBonus(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label htmlFor="check-note" className={w.label}>Note (optional)</label>
          <input
            id="check-note"
            className={w.input}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={`e.g. checked on ${first}'s phone`}
            maxLength={300}
          />
        </div>

        {showDiff ? (
          <div
            className={cx(
              'flex gap-3 rounded-2xl px-4 py-3',
              mainSame && bonusSame
                ? 'bg-[#ecfdf5] text-[#047857] dark:bg-emerald-950/50 dark:text-emerald-300'
                : 'bg-[#f3f2ff] text-[#3525cd] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]',
            )}
            data-testid="indrive-balance-check-diff"
          >
            {mainSame && bonusSame ? <Check className="w-5 h-5 shrink-0 mt-0.5" /> : <ArrowRight className="w-5 h-5 shrink-0 mt-0.5" />}
            <p className="text-[15px] leading-[24px]">{diffText}</p>
          </div>
        ) : null}

        {error ? <p className={cx('rounded-2xl bg-[#fff1f2] px-4 py-3 text-[14px] dark:bg-rose-950/40', w.rose)} role="alert">{error}</p> : null}

        <div>
          <h3 className="mb-2 text-[17px] font-bold leading-6" style={headingFont}>Earlier checks</h3>
          {checksQuery.isLoading ? (
            <ListSkeleton rows={3} itemClassName="h-10" className="space-y-2" />
          ) : checksQuery.isError ? (
            <div className="flex items-center gap-3">
              <p className={cx('text-[15px]', w.rose)}>Could not load earlier checks.</p>
              <button type="button" className={w.btn} onClick={() => void checksQuery.refetch()}>Try again</button>
            </div>
          ) : checks.length === 0 ? (
            <p className={cx('text-[15px]', w.slate)}>{`None yet for ${first}.`}</p>
          ) : (
            <ul className="space-y-2">
              {checks.slice(0, 5).map((c, i) => {
                const confirming = removeId === c.id;
                return (
                  <li
                    key={c.id}
                    className={cx(
                      'flex flex-wrap items-center gap-3 rounded-2xl border border-[#eef0f6] px-4 py-3 dark:border-slate-800',
                      confirming && 'border-[#fecdd3] bg-[#fff1f2] dark:bg-rose-950/40',
                    )}
                  >
                    <div className="mr-auto min-w-0">
                      <p className="text-[15px] tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-medium">{dayLabel(c.day)}</span>
                        <span className={w.quiet}>·</span>
                        <span>{`InDrive ${wj(Number(c.balance), true)} · Bonus ${wj(Number(c.bonusBalance), true)}`}</span>
                        {i === 0 ? <WChip tone="teal">In use</WChip> : null}
                      </p>
                      {c.note ? <p className={cx('mt-0.5 text-[13px]', w.quiet)}>{c.note}</p> : null}
                    </div>
                    {canEdit ? (
                      confirming ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={cx('text-[13px] font-semibold', w.rose)}>Remove this check?</span>
                          <button type="button" className={w.btn} disabled={removing} onClick={() => setRemoveId(null)}>
                            Keep
                          </button>
                          <button type="button" className={w.btnRedSolid} disabled={removing} onClick={() => void remove(c)}>
                            {removing ? 'Removing…' : 'Yes, remove'}
                          </button>
                        </div>
                      ) : (
                        <button type="button" className={w.btnDanger} onClick={() => setRemoveId(c.id)}>
                          Remove
                        </button>
                      )
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </form>
    </WalletDialog>
  );
}
