/**
 * My bank account (D5, docs/plans/driver-bank-payments.md rule 32): where the fleet pays this driver.
 * Fleet drivers only. The phone never gets the whole number back and never saves anything of it.
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, CircleCheck, Landmark, Loader2, PencilLine, WifiOff } from 'lucide-react';
import { cn } from '@roam/ui';
import { toast } from 'sonner';
import { Screen } from '../../frame/Screen';
import { CockpitConfirm } from '../../cockpit/CockpitConfirm';
import { CockpitEmpty, CockpitError, Skeleton } from '../../cockpit/CockpitState';
import { CK_INPUT } from '../expenses/ExpenseStepParts';
import { LogoTile } from '@roam/roam-shared/logos';
import { useBankLogo } from '../../../hooks/useBankLogo';
import { useMyBankAccount } from '../../../hooks/useMyBankAccount';
import { api } from '../../../services/api';
import type { MyBankAccount } from '../../../types/driverPay';

const BANKS = ['Sagicor', 'NCB', 'Scotiabank', 'JN Bank'];
type Field = 'accountName' | 'bankName' | 'branch' | 'accountNumber' | 'accountNumberAgain' | 'accountType';
type Form = Record<Exclude<Field, 'accountType' | 'bankName'>, string> & { bank: string; otherBank: string; accountType: 'savings' | 'chequing' | null };

const digits = (v: string) => v.replace(/[\s-]/g, '');
const start = (a: MyBankAccount | null): Form => {
  const known = !a?.bankName || BANKS.includes(a.bankName);
  return {
    accountName: a?.accountName ?? '',
    bank: known ? a?.bankName ?? '' : 'Other',
    otherBank: known ? '' : a!.bankName,
    branch: a?.branch ?? '',
    accountNumber: '',
    accountNumberAgain: '',
    accountType: a?.accountType ?? null,
  };
};

function BankCard({ name, bank, last4 }: { name: string; bank: string; last4: string }) {
  const logo = useBankLogo(bank);
  return (
    <section className="ck-glass relative overflow-hidden p-5" aria-label="Your bank account" data-testid="my-bank-card">
      <span aria-hidden className="pointer-events-none absolute -right-14 -top-16 h-52 w-52 rounded-full border border-[var(--ck-glass-border)]" />
      <span aria-hidden className="pointer-events-none absolute -bottom-24 -left-16 h-48 w-48 rounded-full border border-[var(--ck-glass-border)]" />
      <div className="relative">
        <div className="flex items-start justify-between gap-3">
          <LogoTile src={logo} size={40}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--ck-chip-active-bg)] ck-accent" aria-hidden>
              <Landmark className="h-5 w-5" />
            </span>
          </LogoTile>
          <p className="min-w-0 break-words text-right text-[18px] font-bold ck-accent">{bank}</p>
        </div>
        <div className="mt-8 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
          <p className="min-w-0 break-words text-[17px] ck-text">{name}</p>
          <p className="ck-num ml-auto whitespace-nowrap text-[20px] font-bold ck-accent">
            <span aria-hidden>•••• </span>
            <span className="sr-only">Account ending </span>
            {last4}
          </p>
        </div>
      </div>
    </section>
  );
}

export function MyBankAccountPage({ onBack }: { onBack: () => void }) {
  const { query, account, offline, put } = useMyBankAccount();
  const [editing, setEditing] = useState(false);
  const { refetch } = query;
  // Always as it is now: it may have been changed on another phone.
  const [fresh, setFresh] = useState(false);
  const [failed, setFailed] = useState(false);
  const read = React.useCallback(async () => {
    setFailed(false);
    const r = await refetch();
    if (r.isError || r.data === undefined) setFailed(true);
    else setFresh(true);
  }, [refetch]);
  // What was typed stays if signal comes and goes, so this reads once.
  const started = useRef(false);
  useEffect(() => {
    if (offline || started.current) return;
    started.current = true;
    void read();
  }, [offline, read]);

  if (fresh && (editing || !account)) {
    return (
      <BankForm
        account={account}
        offline={offline}
        onLeave={() => (account ? setEditing(false) : onBack())}
        onChanged={() => void refetch()}
        onSaved={(a) => {
          put(a);
          setEditing(false);
          toast.success('Saved. Your fleet can pay you here.');
        }}
      />
    );
  }
  return (
    <Screen
      title="My bank account"
      onBack={onBack}
      nav={false}
      testId="my-bank"
      footer={
        fresh && account && !offline ? (
          <button type="button" onClick={() => setEditing(true)} className="ck-btn ck-btn-secondary w-full">
            <PencilLine className="h-5 w-5" aria-hidden /> Change
          </button>
        ) : undefined
      }
    >
      {offline ? (
        <CockpitEmpty title="You need signal to see your bank account" icon={WifiOff} />
      ) : failed ? (
        <CockpitError title="Couldn't load your bank account" onRetry={() => void read()} retrying={query.isFetching} />
      ) : !fresh || !account ? (
        <div role="status" aria-label="Loading" className="flex flex-col gap-4">
          <Skeleton className="h-40 !rounded-3xl" />
          <Skeleton className="h-32 !rounded-3xl" />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <BankCard name={account.accountName} bank={account.bankName} last4={account.last4 ?? ''} />
          <dl className="ck-glass divide-y divide-[var(--ck-raised-border)] rounded-3xl px-5">
            {[
              ['Branch', account.branch || 'Not set'],
              ['Type', account.accountType === 'savings' ? 'Savings' : account.accountType === 'chequing' ? 'Chequing' : 'Not set'],
            ].map(([k, v]) => (
              <div key={k} className="flex min-h-14 items-center justify-between gap-4 py-2">
                <dt className="shrink-0 text-[15px] ck-muted">{k}</dt>
                <dd className="min-w-0 break-words text-right text-[16px] ck-text">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </Screen>
  );
}

function BankForm({
  account,
  offline,
  onLeave,
  onChanged,
  onSaved,
}: {
  account: MyBankAccount | null;
  offline: boolean;
  onLeave: () => void;
  onChanged: () => void;
  onSaved: (a: MyBankAccount) => void;
}) {
  const [first] = useState(() => start(account));
  const [form, setForm] = useState(first);
  const [wrong, setWrong] = useState<{ field?: Field; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const set = (part: Partial<Form>) => {
    setForm((f) => ({ ...f, ...part }));
    setWrong(null);
  };
  const dirty = (Object.keys(form) as Array<keyof Form>).some((k) => form[k] !== first[k]);
  const number = digits(form.accountNumber);
  const again = digits(form.accountNumberAgain);
  const bankName = (form.bank === 'Other' ? form.otherBank : form.bank).trim();
  const match = /^\d{5,20}$/.test(number) && again === number;

  const complain = (field: Field, text: string) => {
    setWrong({ field, text });
    const el = box.current?.querySelector<HTMLElement>(`[data-field="${field}"]`);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'center' });
  };
  const save = async () => {
    if (busy) return;
    if (!form.accountName.trim()) return complain('accountName', 'Type the name on the account.');
    if (!bankName) return complain('bankName', form.bank === 'Other' ? 'Type the name of your bank.' : 'Pick your bank.');
    if (!form.branch.trim()) return complain('branch', 'Type the branch.');
    if (!/^\d{5,20}$/.test(number)) return complain('accountNumber', 'Only digits, 5 to 20 of them.');
    if (again !== number) return complain('accountNumberAgain', "The two numbers don't match.");
    if (!form.accountType) return complain('accountType', 'Pick savings or chequing.');
    setBusy(true);
    setWrong(null);
    try {
      onSaved(
        await api.saveMyBankAccount({
          accountName: form.accountName.trim(),
          bankName,
          branch: form.branch.trim(),
          accountNumber: number,
          accountNumberAgain: again,
          accountType: form.accountType,
          seen: account?.seen ?? null,
        }),
      );
    } catch (e) {
      const err = e as { code?: string; field?: Field; message?: string };
      if (err.code === 'STALE_DETAILS') onChanged();
      if (err.field) complain(err.field, err.message || 'Check this.');
      else setWrong({ text: err.code && err.code !== 'NEEDS_SIGNAL' ? err.message || "Couldn't save. Try again." : "Couldn't save. Check your signal and try again." });
    } finally {
      setBusy(false);
    }
  };

  const field = (name: Field, label: string, input: (p: { id: string; 'data-field': Field; 'aria-invalid': boolean; 'aria-describedby'?: string; className: string }) => React.ReactNode) => {
    const bad = wrong?.field === name;
    return (
      <div className="space-y-2">
        <label htmlFor={`${id}-${name}`} className="block text-[15px] ck-muted">{label}</label>
        {input({
          id: `${id}-${name}`,
          'data-field': name,
          'aria-invalid': bad,
          'aria-describedby': bad ? `${id}-${name}-error` : undefined,
          className: cn(CK_INPUT, bad && '!border-[var(--ck-danger)]'),
        })}
        {bad ? <p id={`${id}-${name}-error`} role="alert" className="text-[14px] text-[var(--ck-danger)]">{wrong!.text}</p> : null}
      </div>
    );
  };
  const numberProps = { inputMode: 'numeric' as const, autoComplete: 'off', disabled: busy, maxLength: 30 };

  return (
    <Screen
      title={account ? 'Change bank account' : 'My bank account'}
      onBack={busy ? null : () => (dirty ? setLeaving(true) : onLeave())}
      nav={false}
      testId="my-bank-form"
      footer={
        <>
          {wrong && !wrong.field ? <p role="alert" className="text-center text-[15px] font-semibold text-[var(--ck-danger)]">{wrong.text}</p> : null}
          {offline ? <p role="status" className="flex items-center justify-center gap-2 text-[15px] ck-gold"><WifiOff className="h-5 w-5" aria-hidden /> You need signal to save</p> : null}
          <button type="button" onClick={() => void save()} disabled={busy || offline} className="ck-btn ck-btn-primary w-full">
            {busy ? <><Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-hidden /> Saving…</> : 'Save'}
          </button>
        </>
      }
    >
      <div ref={box} className="flex flex-col gap-4">
        {account ? (
          <BankCard name={account.accountName} bank={account.bankName} last4={account.last4 ?? ''} />
        ) : (
          <p className="text-[16px] ck-text">Add it so your fleet can pay you.</p>
        )}
        {field('accountName', 'Name on account', (p) => (
          <input {...p} value={form.accountName} onChange={(e) => set({ accountName: e.target.value })} disabled={busy} maxLength={80} autoComplete="off" autoCapitalize="words" />
        ))}
        {field('bankName', 'Bank', (p) => (
          <div className="space-y-2">
            <div className="relative">
              <select {...p} value={form.bank} onChange={(e) => set({ bank: e.target.value })} disabled={busy} className={cn(p.className, 'appearance-none pr-12 [color-scheme:light] dark:[color-scheme:dark]', !form.bank && '!text-[var(--ck-helper)]')}>
                <option value="" disabled>Pick your bank</option>
                {[...BANKS, 'Other'].map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 ck-muted" aria-hidden />
            </div>
            {form.bank === 'Other' ? (
              <input value={form.otherBank} onChange={(e) => set({ otherBank: e.target.value })} disabled={busy} maxLength={80} aria-label="Name of your bank" placeholder="Name of your bank" autoComplete="off" className={CK_INPUT} />
            ) : null}
          </div>
        ))}
        {field('branch', 'Branch', (p) => (
          <input {...p} value={form.branch} onChange={(e) => set({ branch: e.target.value })} disabled={busy} maxLength={80} autoComplete="off" autoCapitalize="words" />
        ))}
        {field('accountNumber', 'Account number', (p) => (
          <input {...p} {...numberProps} value={form.accountNumber} onChange={(e) => set({ accountNumber: e.target.value })} />
        ))}
        {field('accountNumberAgain', 'Account number again', (p) => (
          <div className="relative">
            <input {...p} {...numberProps} value={form.accountNumberAgain} onChange={(e) => set({ accountNumberAgain: e.target.value })} onPaste={(e) => e.preventDefault()} className={cn(p.className, 'pr-12')} />
            {match ? <CircleCheck className="absolute right-4 top-1/2 h-6 w-6 -translate-y-1/2 ck-accent" role="img" aria-label="The numbers match" /> : null}
          </div>
        ))}
        <fieldset disabled={busy}>
          <legend className="mb-2 text-[15px] ck-muted">Type</legend>
          <div className="grid grid-cols-2 gap-1 rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] p-1">
            {(['savings', 'chequing'] as const).map((t, i) => (
              <button
                key={t}
                type="button"
                aria-pressed={form.accountType === t}
                data-field={i === 0 ? 'accountType' : undefined}
                onClick={() => set({ accountType: t })}
                className={cn(
                  'min-h-12 rounded-xl px-3 text-[16px] font-semibold focus-visible:outline-2 focus-visible:outline-[var(--ck-mint)]',
                  form.accountType === t ? 'bg-[var(--ck-chip-active-bg)] ck-accent' : 'ck-text',
                )}
              >
                {t === 'savings' ? 'Savings' : 'Chequing'}
              </button>
            ))}
          </div>
          {wrong?.field === 'accountType' ? <p role="alert" className="mt-2 text-[14px] text-[var(--ck-danger)]">{wrong.text}</p> : null}
        </fieldset>
      </div>
      <CockpitConfirm
        open={leaving}
        title="Leave without saving?"
        rows={[{ icon: ArrowLeft, label: 'What you typed is lost' }]}
        confirmLabel="Leave"
        keepLabel="Keep typing"
        onConfirm={() => {
          setLeaving(false);
          onLeave();
        }}
        onKeep={() => setLeaving(false)}
      />
    </Screen>
  );
}
