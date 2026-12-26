/**
 * Bank & Cards → Payment details (F2, docs/plans/driver-bank-payments.md rules 26 to 29): the company
 * account drivers pay into, and exactly what they will see. Only the owner can change it, with the number
 * typed twice and a recent sign-in. Managers can look. The full number is never kept by the browser.
 */
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, Eye, Landmark, Lock } from 'lucide-react';
import { BankCardsError, bankCardsService, type MoneyAccount, type PayAccount } from '../../../services/bankCardsService';
import { usePermissions } from '../../../hooks/usePermissions';
import { supabase } from '../../../utils/supabase/client';
import { useAuth } from '../../auth/AuthContext';
import { cn } from '../../ui/utils';
import { useIsMobile } from '../../ui/use-mobile';
import { DiscardChangesPopup } from '../bfLook';
import { errText } from './bcParts';
import { BcSheet, BcStep, InfoPanel, LoadError, bc, btn, choiceCls, helpCls, inputCls, labelCls } from './bcLook';

type Form = { accountName: string; branch: string; accountNumber: string; again: string; accountType: 'savings' | 'chequing' | null; here: boolean };
type Field = 'accountName' | 'branch' | 'accountNumber' | 'accountNumberAgain' | 'accountType';
const fromAccount = (a: PayAccount, here: boolean): Form => ({
  accountName: a.accountName,
  branch: a.branch,
  accountNumber: a.accountNumber,
  again: '',
  accountType: a.accountType,
  here,
});
const digits = (v: string) => v.replace(/[\s-]/g, '');

/** The card drivers see in Roam Driver, filled in as it is typed. */
function DriverView({ form, bankName }: { form: Form; bankName: string }) {
  const rows: Array<[string, string]> = [
    ['Name', form.accountName],
    ['Bank', bankName],
    ['Branch', form.branch],
    ['Account number', digits(form.accountNumber)],
    ['Type', form.accountType === 'savings' ? 'Savings' : form.accountType === 'chequing' ? 'Chequing' : ''],
    ['Reference', "The driver's own code"],
  ];
  return (
    <dl className="rounded-[24px] bg-gradient-to-br from-[#065f46] to-[#022c22] px-5 py-2 text-white shadow-[0_20px_40px_-20px_rgba(2,44,34,0.6)]" data-testid="pay-details-preview">
      {rows.map(([label, value], i) => (
        <div key={label} className={cn('flex items-center justify-between gap-4 py-3.5', i > 0 && 'border-t border-white/15')}>
          <dt className="shrink-0 text-[14px] text-white/75">{label}</dt>
          <dd className="min-w-0 break-words text-right text-[16px] font-semibold tabular-nums">{value || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Asked when the last sign-in was more than 15 minutes ago. */
function SignInAgain({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const { user, signOut } = useAuth();
  const [password, setPassword] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState('');
  const hasPassword = Boolean(user?.email) && (user?.identities ?? []).some((i) => i.provider === 'email');
  const go = async () => {
    setBusy(true);
    setProblem('');
    const { error } = await supabase.auth.signInWithPassword({ email: user!.email!, password });
    setBusy(false);
    setPassword('');
    if (error) setProblem(/invalid/i.test(error.message) ? "That password isn't right." : "Couldn't check your password. Try again.");
    else onDone();
  };
  return (
    <BcSheet
      onClose={onClose}
      busy={busy}
      title="Sign in again"
      testId="pay-details-sign-in"
      footer={
        <>
          <button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button>
          {hasPassword ? (
            <button type="submit" form="pay-sign-in" className={btn.primary} disabled={busy || !password}>{busy ? 'Checking…' : 'Save details'}</button>
          ) : (
            <button type="button" className={btn.primary} onClick={() => void signOut()}>Sign out</button>
          )}
        </>
      }
    >
      <p className={cn(bc.text, bc.body)}>
        {hasPassword
          ? "It's been a while since you signed in. Your password keeps anyone else from changing where drivers pay."
          : "It's been a while since you signed in. Sign out, sign in again, then come back and save. What you typed here isn't kept."}
      </p>
      {hasPassword ? (
        <form
          id="pay-sign-in"
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (password && !busy) void go();
          }}
        >
          <input type="email" autoComplete="username" value={user?.email ?? ''} readOnly hidden />
          <label htmlFor="pay-password" className={labelCls}>Password</label>
          <input id="pay-password" type="password" autoComplete="current-password" autoFocus className={inputCls} value={password} disabled={busy} onChange={(e) => setPassword(e.target.value)} />
          {problem ? <p role="alert" className={cn('mt-2', bc.small, bc.bad)}>{problem}</p> : null}
        </form>
      ) : null}
    </BcSheet>
  );
}

export function PaymentDetails({ account, onClose, onSaved }: { account: MoneyAccount; onClose: () => void; onSaved: () => void }) {
  const { can } = usePermissions();
  const canChange = can('settings.edit');
  const phone = useIsMobile();
  const q = useQuery({
    queryKey: ['bank-cards', 'pay-details', account.id],
    queryFn: async () => (await bankCardsService.payAccount(account.id)).data,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const saved = q.data;
  const [form, setForm] = React.useState<Form | null>(null);
  const [version, setVersion] = React.useState(0);
  const [problem, setProblem] = React.useState('');
  const [fieldProblem, setFieldProblem] = React.useState<{ field: Field; message: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [askDiscard, setAskDiscard] = React.useState(false);
  const [signIn, setSignIn] = React.useState(false);
  const [preview, setPreview] = React.useState(false);
  // Drivers can't see any account yet: this one starts switched on.
  const startHere = saved ? saved.driversPayHere || (canChange && saved.version === 0 && !saved.payHereNow) : false;
  React.useEffect(() => {
    if (!saved) return;
    setForm(fromAccount(saved, startHere));
    setVersion(saved.version);
  }, [saved, startHere]);

  const start = saved ? fromAccount(saved, startHere) : null;
  const number = form ? digits(form.accountNumber) : '';
  const again = form ? digits(form.again) : '';
  const same = Boolean(form && saved && form.accountName.trim() === saved.accountName && form.branch.trim() === saved.branch && number === saved.accountNumber && form.accountType === saved.accountType);
  const changed = Boolean(form && saved && (!same || form.here !== saved.driversPayHere));
  const dirty = Boolean(form && start && (JSON.stringify({ ...form, again: '' }) !== JSON.stringify(start) || form.again));
  /** Only switching it off sends no driver anywhere new. */
  const askAgain = Boolean(number) && changed && !(same && !form?.here);

  const set = (patch: Partial<Form>) => {
    setForm((f) => (f ? { ...f, ...patch } : f));
    setFieldProblem(null);
    setProblem('');
  };
  const tryClose = () => {
    if (busy) return;
    if (dirty && canChange) setAskDiscard(true);
    else onClose();
  };
  const show = (field: Field, message: string) => {
    setFieldProblem({ field, message });
    window.setTimeout(() => document.getElementById(`pay-${field}`)?.focus(), 0);
  };

  const save = async () => {
    if (!form || busy) return;
    if (number && !/^\d{5,20}$/.test(number)) return show('accountNumber', 'Only digits, 5 to 20 of them.');
    if (form.here && !form.accountName.trim()) return show('accountName', 'Type the name on the account.');
    if (form.here && !form.branch.trim()) return show('branch', 'Type the branch.');
    if (form.here && !number) return show('accountNumber', 'Type the full account number.');
    if (askAgain && again !== number) return show('accountNumberAgain', again ? "The two numbers don't match." : 'Type the number again.');
    if (form.here && !form.accountType) return show('accountType', 'Pick savings or chequing.');
    setBusy(true);
    setProblem('');
    try {
      await bankCardsService.savePayAccount(account.id, {
        accountName: form.accountName.trim(),
        branch: form.branch.trim(),
        accountNumber: number,
        accountNumberAgain: again,
        accountType: form.accountType,
        driversPayHere: form.here,
        version,
      });
      toast.success(form.here ? 'Saved. Drivers see this account now.' : saved?.driversPayHere ? 'Saved. Drivers no longer see an account.' : 'Payment details saved');
      onSaved();
    } catch (e) {
      const p = e instanceof BankCardsError ? e.payload : {};
      if (p.code === 'SIGN_IN_AGAIN') setSignIn(true);
      else if (p.field) show(p.field as Field, errText(e, 'Check this.'));
      else setProblem(p.code === 'STALE_DETAILS' ? 'Someone changed these details. Close this and open it again to see them.' : errText(e, "Couldn't save. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const err = (field: Field) =>
    fieldProblem?.field === field ? <p id={`pay-${field}-err`} role="alert" className={cn('mt-1.5', bc.small, bc.bad)}>{fieldProblem.message}</p> : null;
  const box = (field: Field) => ({
    id: `pay-${field}`,
    disabled: busy || !canChange,
    'aria-invalid': fieldProblem?.field === field,
    'aria-describedby': fieldProblem?.field === field ? `pay-${field}-err` : undefined,
    autoComplete: 'off',
    className: cn(inputCls, fieldProblem?.field === field && '!border-[#e11d48]'),
  });
  const numberBox = { inputMode: 'numeric' as const, spellCheck: false, maxLength: 30 };

  return (
    <>
      <BcStep
        title="Payment details"
        subtitle={`${account.nickname} · ${account.bankName}`}
        titleId="bc-pay-title"
        onClose={tryClose}
        locked={busy}
        size="xl"
        testId="bc-pay-details"
        footer={
          !saved ? null : canChange ? (
            <>
              <button type="button" className={cn(btn.secondary, 'max-sm:hidden')} disabled={busy} onClick={tryClose}>Cancel</button>
              <button type="button" className={cn(btn.primary, 'w-full sm:w-auto')} disabled={busy || !changed} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
            </>
          ) : (
            <button type="button" className={cn(btn.secondary, 'w-full sm:w-auto')} onClick={onClose}>Close</button>
          )
        }
      >
        {q.isLoading || (saved && !form) ? (
          <div role="status" aria-label="Loading payment details…" className="space-y-4">
            {[0, 1, 2, 3].map((i) => <div key={i} className={cn(bc.skeleton, 'h-[52px] w-full')} />)}
          </div>
        ) : !saved || !form ? (
          <LoadError message={errText(q.error, "Couldn't load the payment details.")} onRetry={() => void q.refetch()} />
        ) : (
          <div className="grid gap-8 md:grid-cols-[1.4fr_1fr]">
            <div className="space-y-5">
              {problem ? <div role="alert"><InfoPanel tone="rose">{problem}</InfoPanel></div> : null}
              {!canChange ? <InfoPanel icon={<Lock className="h-[18px] w-[18px]" />} testId="pay-owner-only">Only the owner can change this.</InfoPanel> : null}
              {!saved.isActive ? <InfoPanel tone="amber">This account is turned off. Turn it on before drivers pay into it.</InfoPanel> : null}
              <div>
                <label htmlFor="pay-accountName" className={labelCls}>Name on account</label>
                <input {...box('accountName')} maxLength={80} value={form.accountName} onChange={(e) => set({ accountName: e.target.value })} />
                {err('accountName')}
              </div>
              <div>
                <label htmlFor="pay-bank" className={labelCls}>Bank</label>
                <div className="relative">
                  <input id="pay-bank" readOnly disabled value={saved.bankName} className={cn(inputCls, 'pr-11')} />
                  <Lock className={cn('pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2', bc.muted)} aria-hidden />
                </div>
              </div>
              <div>
                <label htmlFor="pay-branch" className={labelCls}>Branch</label>
                <input {...box('branch')} maxLength={80} value={form.branch} onChange={(e) => set({ branch: e.target.value })} />
                {err('branch')}
              </div>
              <div>
                <label htmlFor="pay-accountNumber" className={labelCls}>Account number</label>
                <input {...box('accountNumber')} {...numberBox} value={form.accountNumber} onChange={(e) => set({ accountNumber: e.target.value })} className={cn(box('accountNumber').className, 'tabular-nums')} />
                {err('accountNumber')}
              </div>
              {canChange && askAgain ? (
                <div>
                  <label htmlFor="pay-accountNumberAgain" className={labelCls}>Account number again</label>
                  <div className="relative">
                    <input
                      {...box('accountNumberAgain')}
                      {...numberBox}
                      value={form.again}
                      onPaste={(e) => e.preventDefault()}
                      onChange={(e) => set({ again: e.target.value })}
                      className={cn(box('accountNumberAgain').className, 'pr-12 tabular-nums')}
                    />
                    {again && again === number ? <CheckCircle2 aria-label="The numbers match" className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#047857]" /> : null}
                  </div>
                  {err('accountNumberAgain') ?? <p className={helpCls}>Type it, don't paste it.</p>}
                </div>
              ) : null}
              <div>
                <p className={labelCls} id="pay-type-label">Type</p>
                <div role="radiogroup" aria-labelledby="pay-type-label" className="grid grid-cols-2 gap-2">
                  {(['savings', 'chequing'] as const).map((t, i) => (
                    <button key={t} type="button" role="radio" id={i === 0 ? 'pay-accountType' : undefined} aria-checked={form.accountType === t} disabled={busy || !canChange} onClick={() => set({ accountType: t })} className={choiceCls(form.accountType === t)}>
                      {t === 'savings' ? 'Savings' : 'Chequing'}
                    </button>
                  ))}
                </div>
                {err('accountType')}
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={form.here}
                disabled={busy || !canChange || (!saved.isActive && !form.here)}
                onClick={() => set({ here: !form.here })}
                className={cn(bc.panel, 'flex min-h-[60px] w-full items-center justify-between gap-4 px-4 text-left disabled:cursor-default')}
                data-testid="pay-here-switch"
              >
                <span className={cn('text-[15px] font-semibold', bc.ink)}>Drivers pay into this account</span>
                <span aria-hidden className={cn('relative h-7 w-12 shrink-0 rounded-full transition-colors', form.here ? 'bg-[#4f46e5]' : 'bg-[#94a3b8]')}>
                  <span className={cn('absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-[left]', form.here ? 'left-6' : 'left-1')} />
                </span>
              </button>
              {form.here && saved.payHereNow ? (
                <InfoPanel tone="amber" testId="pay-replaces">This replaces {saved.payHereNow.nickname}. Drivers will be told the account changed.</InfoPanel>
              ) : !form.here && saved.driversPayHere ? (
                <InfoPanel tone="amber" testId="pay-off">Drivers will no longer see an account to pay into.</InfoPanel>
              ) : null}
              {phone ? (
                <button type="button" className={cn(btn.secondary, 'w-full')} onClick={() => setPreview(true)}>
                  <Eye className="h-5 w-5" aria-hidden /> See what drivers see
                </button>
              ) : null}
            </div>
            {phone ? null : (
              <div>
                <p className={labelCls}>What drivers see</p>
                <DriverView form={form} bankName={saved.bankName} />
              </div>
            )}
          </div>
        )}
      </BcStep>
      {preview && form && saved ? (
        <BcSheet title="What drivers see" onClose={() => setPreview(false)}>
          <DriverView form={form} bankName={saved.bankName} />
        </BcSheet>
      ) : null}
      {signIn ? (
        <SignInAgain
          onClose={() => setSignIn(false)}
          onDone={() => {
            setSignIn(false);
            void save();
          }}
        />
      ) : null}
      <DiscardChangesPopup
        open={askDiscard}
        onKeep={() => setAskDiscard(false)}
        onDiscard={() => {
          setAskDiscard(false);
          onClose();
        }}
      />
    </>
  );
}

/** Over the accounts until drivers can see one. The owner can fix it from here. */
export function NoPayAccount({ accounts, onOpen, onAdd }: { accounts: MoneyAccount[]; onOpen: (a: MoneyAccount) => void; onAdd: () => void }) {
  const { can } = usePermissions();
  if (!can('settings.edit') || accounts.some((a) => a.driversPayHere)) return null;
  const bank = accounts.filter((a) => a.kind === 'bank' && a.isActive);
  const first = bank.find((a) => a.detailsSet) ?? bank[0];
  return (
    <div className="flex flex-col gap-3 rounded-[20px] bg-[#fef3c7] p-4 text-[#78350f] sm:flex-row sm:items-center dark:bg-amber-950/40 dark:text-amber-100" data-testid="no-pay-account">
      <Landmark className="h-5 w-5 shrink-0 max-sm:hidden" aria-hidden />
      <p className="min-w-0 flex-1 text-[15px] font-semibold">Drivers can't see where to send money yet</p>
      <button type="button" className={cn(btn.secondary, '!h-12 max-sm:w-full')} onClick={() => (first ? onOpen(first) : onAdd())}>
        {first ? 'Add payment details' : 'Add a bank account'}
      </button>
    </div>
  );
}
