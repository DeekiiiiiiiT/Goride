/**
 * Statements → Set up dialogs (Stitch Screens 13–16): opening balances, car price, add a loan,
 * money between you and the business. The server checks every save again (finance-core setup.ts).
 */
import { useMemo, useState } from 'react';
import { Info, LogIn, LogOut } from 'lucide-react';
import {
  bookValue,
  carName,
  loanBalance,
  loanPaymentIn,
  monthlyDepreciation,
  type InsuranceShareRow,
  type OwnerMoneyRow,
  type SetupAssetRow,
  type SetupLoanRow,
  type SetupVehicle,
} from '@roam/finance-core';
import { Dialog, fieldClass, Segmented } from '../../reports/Overlay';
import { cx, jmd, r } from '../../reports/reportsUi';
import { useSaveSetup, type SetupData } from './statementsApi';

function toNum(v: string): number {
  const x = Number(String(v).replace(/[J$,\s%]/g, ''));
  return Number.isFinite(x) ? x : NaN;
}

function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className={r.label}>{label}</span>
      {children}
      {hint ? <span className={cx(r.small, r.muted, 'block')}>{hint}</span> : null}
    </label>
  );
}

function MoneyInput({ value, onChange, allowMinus = false }: { value: string; onChange: (v: string) => void; allowMinus?: boolean }) {
  return (
    <div className="relative">
      <span className={cx('absolute left-3 top-1/2 -translate-y-1/2', r.body, r.muted)}>J$</span>
      <input
        inputMode="decimal"
        className={cx(fieldClass, 'pl-9 tabular-nums')}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(allowMinus ? /[^0-9.,-]/g : /[^0-9.,]/g, ''))}
      />
    </div>
  );
}

function ErrorLine({ error }: { error: unknown }) {
  if (!error) return null;
  return <p className={cx(r.small, r.red)} role="alert">{error instanceof Error ? error.message : String(error)}</p>;
}

function Footer({ onClose, onSave, saving, ok, label = 'Save' }: { onClose: () => void; onSave: () => void; saving: boolean; ok: boolean; label?: string }) {
  return (
    <>
      <button type="button" className={r.btn} onClick={onClose}>Cancel</button>
      <button type="button" className={r.btnPrimary} onClick={onSave} disabled={!ok || saving}>{saving ? 'Saving…' : label}</button>
    </>
  );
}

function accountLabel(a: SetupData['accounts'][number]): string {
  return [a.bankName || a.nickname || 'Bank account', a.last4 ? `••${a.last4}` : ''].filter(Boolean).join(' ');
}

// ── Opening balances (Screen 13) ──

export function OpeningBalancesDialog({ setup, onClose }: { setup: SetupData; onClose: () => void }) {
  const b = setup.books;
  const [f, setF] = useState({
    booksStart: b?.booksStart || setup.booksStart,
    cashAtBank: b ? String(b.cashAtBank) : '',
    cashWithDrivers: b ? String(b.cashWithDrivers) : '',
    gasCard: b ? String(b.gasCard) : '',
    tollTags: b ? String(b.tollTags) : '',
    billsOwed: b ? String(b.billsOwed) : '',
  });
  const save = useSaveSetup('books');
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const nums = ['cashAtBank', 'cashWithDrivers', 'gasCard', 'tollTags', 'billsOwed'] as const;
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(f.booksStart) && f.booksStart <= setup.today && nums.every((k) => f[k] === '' || Number.isFinite(toNum(f[k])));
  return (
    <Dialog
      title="Start date and opening balances"
      subtitle="What the business had and owed on the day your books start."
      onClose={onClose}
      width={560}
      testId="fs-opening-dialog"
      footer={
        <Footer
          onClose={onClose}
          saving={save.isPending}
          ok={ok}
          onSave={() =>
            save.mutate(
              Object.fromEntries([['booksStart', f.booksStart], ...nums.map((k) => [k, f[k] === '' ? 0 : toNum(f[k])])]),
              { onSuccess: onClose },
            )}
        />
      }
    >
      <div className="space-y-4">
        <Field label="Books start on">
          <input type="date" className={fieldClass} value={f.booksStart} max={setup.today} onChange={(e) => set('booksStart')(e.target.value)} />
        </Field>
        <Field label="Cash at bank" hint="From your bank statement for that day. Can be below zero if overdrawn.">
          <MoneyInput value={f.cashAtBank} onChange={set('cashAtBank')} allowMinus />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Cash with drivers"><MoneyInput value={f.cashWithDrivers} onChange={set('cashWithDrivers')} /></Field>
          <Field label="Gas card balance"><MoneyInput value={f.gasCard} onChange={set('gasCard')} /></Field>
          <Field label="Toll tag balances"><MoneyInput value={f.tollTags} onChange={set('tollTags')} /></Field>
          <Field label="Bills you owed"><MoneyInput value={f.billsOwed} onChange={set('billsOwed')} /></Field>
        </div>
        <p className={cx(r.small, r.blue, 'flex gap-2 rounded-xl bg-[#dbeafe]/60 p-3 dark:bg-[#172554]')}>
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          Cars and loans are entered on their own, with their dates. Roam works out what they were worth on this day.
        </p>
        <ErrorLine error={save.error} />
      </div>
    </Dialog>
  );
}

// ── Car price (Screen 14) ──

export function CarPriceDialog({
  setup,
  vehicle,
  asset,
  onClose,
}: {
  setup: SetupData;
  vehicle: SetupVehicle | null;
  asset: SetupAssetRow | null;
  onClose: () => void;
}) {
  const [f, setF] = useState({
    price: asset ? String(asset.price) : '',
    boughtOn: asset?.boughtOn || '',
    lifeYears: String(asset?.lifeYears ?? 5),
    salvagePercent: String(asset?.salvagePercent ?? 20),
    paidWith: asset?.paidWith ?? 'cash',
    sold: Boolean(asset?.disposedOn),
    disposedOn: asset?.disposedOn || '',
  });
  const save = useSaveSetup('car');
  const label = asset?.label || vehicle?.plate || 'Car';
  const price = toNum(f.price);
  const ok =
    price > 0 &&
    /^\d{4}-\d{2}-\d{2}$/.test(f.boughtOn) &&
    f.boughtOn <= setup.today &&
    toNum(f.salvagePercent) >= 0 &&
    toNum(f.salvagePercent) <= 90 &&
    (!f.sold || (/^\d{4}-\d{2}-\d{2}$/.test(f.disposedOn) && f.disposedOn >= f.boughtOn && f.disposedOn <= setup.today));
  const preview = useMemo(() => {
    if (!ok) return null;
    const a = {
      id: 'x',
      label,
      price,
      boughtOn: f.boughtOn,
      lifeYears: Number(f.lifeYears),
      salvagePercent: toNum(f.salvagePercent),
      disposedOn: f.sold ? f.disposedOn : null,
    };
    return { monthly: monthlyDepreciation(a), worth: bookValue(a, setup.today) };
  }, [ok, label, price, f, setup.today]);

  return (
    <Dialog
      title={`Car price · ${label}`}
      subtitle={vehicle ? carName(vehicle) : undefined}
      onClose={onClose}
      width={560}
      testId="fs-car-dialog"
      footer={
        <Footer
          onClose={onClose}
          saving={save.isPending}
          ok={ok}
          onSave={() =>
            save.mutate(
              {
                id: asset?.id,
                vehicleId: asset?.vehicleId ?? vehicle?.id ?? null,
                label,
                price,
                boughtOn: f.boughtOn,
                lifeYears: Number(f.lifeYears),
                salvagePercent: toNum(f.salvagePercent),
                paidWith: f.paidWith,
                disposedOn: f.sold ? f.disposedOn : null,
              },
              { onSuccess: onClose },
            )}
        />
      }
    >
      <div className="space-y-4">
        <Field label="Price you paid" hint="Include import duty and registration, not insurance.">
          <MoneyInput value={f.price} onChange={(v) => setF((s) => ({ ...s, price: v }))} />
        </Field>
        <Field label="Date you bought it">
          <input type="date" className={fieldClass} value={f.boughtOn} max={setup.today} onChange={(e) => setF((s) => ({ ...s, boughtOn: e.target.value }))} />
        </Field>
        <div className="space-y-1.5">
          <span className={r.label}>How long you expect to keep it</span>
          <Segmented
            value={f.lifeYears}
            options={['3', '4', '5', '6', '7'].map((y) => ({ value: y, label: `${y} years` }))}
            onChange={(v) => setF((s) => ({ ...s, lifeYears: v }))}
          />
        </div>
        <Field
          label="What you expect to sell it for (% of the price)"
          hint={price > 0 && Number.isFinite(toNum(f.salvagePercent)) ? `About ${jmd((price * toNum(f.salvagePercent)) / 100)}` : undefined}
        >
          <input inputMode="decimal" className={fieldClass} value={f.salvagePercent} onChange={(e) => setF((s) => ({ ...s, salvagePercent: e.target.value.replace(/[^0-9.]/g, '') }))} />
        </Field>
        <div className="space-y-1.5">
          <span className={r.label}>Paid with</span>
          <Segmented value={f.paidWith} options={[{ value: 'cash', label: 'Cash' }, { value: 'loan', label: 'Loan' }]} onChange={(v) => setF((s) => ({ ...s, paidWith: v }))} />
          {f.paidWith === 'loan' ? <p className={cx(r.small, r.muted)}>Add the loan itself under Loans.</p> : null}
        </div>
        <label className="flex items-center gap-3 min-h-[44px]">
          <input type="checkbox" className="w-5 h-5" checked={f.sold} onChange={(e) => setF((s) => ({ ...s, sold: e.target.checked }))} />
          <span className={r.body}>Car sold or written off</span>
        </label>
        {f.sold ? (
          <Field label="Day it was sold or written off">
            <input type="date" className={fieldClass} value={f.disposedOn} min={f.boughtOn || undefined} max={setup.today} onChange={(e) => setF((s) => ({ ...s, disposedOn: e.target.value }))} />
          </Field>
        ) : null}
        {preview ? (
          <p className={cx(r.body, 'rounded-xl bg-[#f2f3ff] p-3 dark:bg-[#1f1f2a]')} data-testid="fs-car-preview">
            Depreciation <strong>{jmd(preview.monthly)}</strong> a month · worth <strong>{jmd(preview.worth)}</strong> today
          </p>
        ) : null}
        <ErrorLine error={save.error} />
      </div>
    </Dialog>
  );
}

// ── Add a loan (Screen 15) ──

export function LoanDialog({ setup, loan, onClose }: { setup: SetupData; loan: SetupLoanRow | null; onClose: () => void }) {
  const [f, setF] = useState({
    lender: loan?.lender || '',
    vehicleId: loan?.vehicleId || '',
    amount: loan ? String(loan.amount) : '',
    startOn: loan?.startOn || '',
    annualRate: loan ? String(loan.annualRate) : '',
    monthlyPayment: loan ? String(loan.monthlyPayment) : '',
    paidFromAccountId: loan?.paidFromAccountId || setup.accounts[0]?.id || '',
  });
  const save = useSaveSetup('loan');
  const amount = toNum(f.amount);
  const rate = toNum(f.annualRate);
  const pay = toNum(f.monthlyPayment);
  const datesOk = /^\d{4}-\d{2}-\d{2}$/.test(f.startOn) && f.startOn <= setup.today;
  const payTooSmall = amount > 0 && rate >= 0 && pay > 0 && Math.round(amount * rate) / 1200 >= pay;
  const ok = f.lender.trim() !== '' && amount > 0 && datesOk && rate >= 0 && rate <= 100 && pay > 0 && !payTooSmall;
  const preview = useMemo(() => {
    if (!ok) return null;
    const l = { id: 'x', lender: f.lender, amount, startOn: f.startOn, annualRate: rate, monthlyPayment: pay };
    const month = setup.today.slice(0, 8);
    return { owed: loanBalance(l, setup.today), month: loanPaymentIn(l, `${month}01`, `${month}31`) };
  }, [ok, f.lender, f.startOn, amount, rate, pay, setup.today]);

  return (
    <Dialog
      title={loan ? 'Edit loan' : 'Add a loan'}
      onClose={onClose}
      width={560}
      testId="fs-loan-dialog"
      footer={
        <Footer
          onClose={onClose}
          saving={save.isPending}
          ok={ok}
          label="Save loan"
          onSave={() =>
            save.mutate(
              {
                id: loan?.id,
                lender: f.lender,
                vehicleId: f.vehicleId || null,
                amount,
                startOn: f.startOn,
                annualRate: rate,
                monthlyPayment: pay,
                paidFromAccountId: f.paidFromAccountId || null,
              },
              { onSuccess: onClose },
            )}
        />
      }
    >
      <div className="space-y-4">
        <Field label="Lender">
          <input className={fieldClass} value={f.lender} maxLength={80} onChange={(e) => setF((s) => ({ ...s, lender: e.target.value }))} />
        </Field>
        <Field label="For which car">
          <select className={fieldClass} value={f.vehicleId} onChange={(e) => setF((s) => ({ ...s, vehicleId: e.target.value }))}>
            <option value="">Not for a car</option>
            {setup.vehicles.map((v) => (
              <option key={v.id} value={v.id}>{v.plate} · {carName(v)}</option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Amount borrowed"><MoneyInput value={f.amount} onChange={(v) => setF((s) => ({ ...s, amount: v }))} /></Field>
          <Field label="Date you got it">
            <input type="date" className={fieldClass} value={f.startOn} max={setup.today} onChange={(e) => setF((s) => ({ ...s, startOn: e.target.value }))} />
          </Field>
          <Field label="Interest rate a year (%)">
            <input inputMode="decimal" className={fieldClass} value={f.annualRate} onChange={(e) => setF((s) => ({ ...s, annualRate: e.target.value.replace(/[^0-9.]/g, '') }))} />
          </Field>
          <Field label="Payment a month"><MoneyInput value={f.monthlyPayment} onChange={(v) => setF((s) => ({ ...s, monthlyPayment: v }))} /></Field>
        </div>
        {setup.accounts.length ? (
          <Field label="Paid from">
            <select className={fieldClass} value={f.paidFromAccountId} onChange={(e) => setF((s) => ({ ...s, paidFromAccountId: e.target.value }))}>
              {setup.accounts.map((a) => (
                <option key={a.id} value={a.id}>{accountLabel(a)}</option>
              ))}
            </select>
          </Field>
        ) : null}
        {payTooSmall ? <p className={cx(r.small, r.red)}>That payment is not more than the interest, so the loan would never be paid off.</p> : null}
        {preview ? (
          <p className={cx(r.body, 'rounded-xl bg-[#f2f3ff] p-3 dark:bg-[#1f1f2a]')} data-testid="fs-loan-preview">
            <strong>{jmd(preview.owed)}</strong> still owed today
            {preview.month.interest + preview.month.principal > 0
              ? <> · this month: <strong>{jmd(preview.month.interest)}</strong> interest, <strong>{jmd(preview.month.principal)}</strong> off the loan</>
              : null}
          </p>
        ) : null}
        <p className={cx(r.small, r.muted)}>Roam splits each monthly payment into interest (a cost on the Profit &amp; Loss) and the part that pays the loan down.</p>
        <ErrorLine error={save.error} />
      </div>
    </Dialog>
  );
}

// ── What drivers pay toward insurance (FS-06) ──

export function InsuranceShareDialog({
  setup,
  entry,
  onClose,
}: {
  setup: SetupData;
  entry: InsuranceShareRow | null;
  onClose: () => void;
}) {
  const cars = setup.vehicles.filter((v) => String(v.status || '').toLowerCase() !== 'inactive' || v.id === entry?.vehicleId);
  const [f, setF] = useState({
    vehicleId: entry?.vehicleId || '',
    amount: entry ? String(entry.amount) : '',
    per: (entry?.per || 'week') as 'week' | 'month',
    fromOn: entry?.fromOn || setup.today,
    toOn: entry?.toOn || '',
    note: entry?.note || '',
  });
  const save = useSaveSetup('insurance-share');
  const amount = toNum(f.amount);
  const ymd = /^\d{4}-\d{2}-\d{2}$/;
  const ok = amount > 0 && ymd.test(f.fromOn) && f.fromOn <= setup.today && (!f.toOn || (ymd.test(f.toOn) && f.toOn >= f.fromOn));
  const aMonth = amount > 0 ? (f.per === 'week' ? (amount * 52) / 12 : amount) : 0;
  return (
    <Dialog
      title="What drivers pay toward insurance"
      onClose={onClose}
      width={560}
      testId="fs-insurance-share-dialog"
      footer={
        <Footer
          onClose={onClose}
          saving={save.isPending}
          ok={ok}
          onSave={() =>
            save.mutate(
              { id: entry?.id, vehicleId: f.vehicleId || null, amount, per: f.per, fromOn: f.fromOn, toOn: f.toOn || null, note: f.note },
              { onSuccess: onClose },
            )}
        />
      }
    >
      <div className="space-y-4">
        <Field label="Car">
          <select className={fieldClass} value={f.vehicleId} onChange={(e) => setF((s) => ({ ...s, vehicleId: e.target.value }))}>
            <option value="">All cars</option>
            {cars.map((v) => (
              <option key={v.id} value={v.id}>{[v.plate, carName(v)].filter(Boolean).join(' · ')}</option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Amount"><MoneyInput value={f.amount} onChange={(v) => setF((s) => ({ ...s, amount: v }))} /></Field>
          <Field label="Every">
            <Segmented
              value={f.per}
              options={[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]}
              onChange={(v) => setF((s) => ({ ...s, per: v }))}
            />
          </Field>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="From">
            <input type="date" className={fieldClass} value={f.fromOn} max={setup.today} onChange={(e) => setF((s) => ({ ...s, fromOn: e.target.value }))} />
          </Field>
          <Field label="Until (optional)" hint="Leave empty while drivers still pay it.">
            <input type="date" className={fieldClass} value={f.toOn} min={f.fromOn} onChange={(e) => setF((s) => ({ ...s, toOn: e.target.value }))} />
          </Field>
        </div>
        <Field label="Note (optional)">
          <input className={fieldClass} value={f.note} maxLength={500} onChange={(e) => setF((s) => ({ ...s, note: e.target.value }))} />
        </Field>
        {aMonth > 0 ? <p className={cx(r.small, r.muted)}>About <strong>{jmd(aMonth)}</strong> a month.</p> : null}
        <p className={cx(r.small, r.muted)}>The Profit &amp; Loss shows the full insurance cost, and this as its own line next to it.</p>
        <ErrorLine error={save.error} />
      </div>
    </Dialog>
  );
}

// ── Money between you and the business (Screen 16) ──

export function OwnerMoneyDialog({
  setup,
  entry,
  direction,
  onClose,
}: {
  setup: SetupData;
  entry: OwnerMoneyRow | null;
  direction: 'in' | 'out';
  onClose: () => void;
}) {
  const [f, setF] = useState({
    direction: entry?.direction ?? direction,
    amount: entry ? String(entry.amount) : '',
    onDate: entry?.onDate || setup.today,
    how: entry?.how === 'cash' ? 'cash' : (entry?.accountId || setup.accounts[0]?.id || 'cash'),
    note: entry?.note || '',
  });
  const save = useSaveSetup('owner-money');
  const amount = toNum(f.amount);
  const ok = amount > 0 && /^\d{4}-\d{2}-\d{2}$/.test(f.onDate) && f.onDate <= setup.today;
  const choice = (d: 'in' | 'out', title: string, sub: string, Icon: typeof LogIn) => (
    <button
      type="button"
      aria-pressed={f.direction === d}
      onClick={() => setF((s) => ({ ...s, direction: d }))}
      className={cx(
        'flex-1 min-h-[72px] rounded-xl border p-3 text-left flex items-start gap-3 transition-colors',
        f.direction === d ? 'border-[#4f46e5] bg-[#e2dfff]/60 dark:bg-[#1e1b4b]' : 'border-[#c7c4d8] hover:bg-[#f2f3ff] dark:border-[#2a2a35]',
      )}
    >
      <Icon className={cx('w-5 h-5 mt-0.5', r.indigo)} />
      <span>
        <span className={cx(r.label, 'block')}>{title}</span>
        <span className={cx(r.small, r.muted, 'block')}>{sub}</span>
      </span>
    </button>
  );
  return (
    <Dialog
      title="Money between you and the business"
      onClose={onClose}
      width={560}
      testId="fs-owner-dialog"
      footer={
        <Footer
          onClose={onClose}
          saving={save.isPending}
          ok={ok}
          onSave={() =>
            save.mutate(
              {
                id: entry?.id,
                direction: f.direction,
                amount,
                onDate: f.onDate,
                how: f.how === 'cash' ? 'cash' : 'bank',
                accountId: f.how === 'cash' ? null : f.how,
                note: f.note,
              },
              { onSuccess: onClose },
            )}
        />
      }
    >
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          {choice('in', 'I put money in', 'Personal money into the business', LogIn)}
          {choice('out', 'I took money out', 'Money you took for yourself', LogOut)}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Amount"><MoneyInput value={f.amount} onChange={(v) => setF((s) => ({ ...s, amount: v }))} /></Field>
          <Field label="Date">
            <input type="date" className={fieldClass} value={f.onDate} max={setup.today} onChange={(e) => setF((s) => ({ ...s, onDate: e.target.value }))} />
          </Field>
        </div>
        <Field label="How">
          <select className={fieldClass} value={f.how} onChange={(e) => setF((s) => ({ ...s, how: e.target.value }))}>
            {setup.accounts.map((a) => (
              <option key={a.id} value={a.id}>Bank transfer · {accountLabel(a)}</option>
            ))}
            <option value="cash">Cash</option>
          </select>
        </Field>
        <Field label="Note (optional)">
          <input className={fieldClass} value={f.note} maxLength={500} onChange={(e) => setF((s) => ({ ...s, note: e.target.value }))} />
        </Field>
        <p className={cx(r.small, r.muted)}>This is not income or a cost. It is your own money in the business, shown under Your share.</p>
        <ErrorLine error={save.error} />
      </div>
    </Dialog>
  );
}
