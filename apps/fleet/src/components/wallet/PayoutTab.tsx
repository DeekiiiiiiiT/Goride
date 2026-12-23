import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../services/api';
import type { OrgPayoutAccount } from '../../types/orgBilling';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { cn } from '../ui/utils';
import { useIsMobile } from '../ui/use-mobile';
import {
  BusyLabel,
  ConfirmPopup,
  DiscardChangesPopup,
  FailStrip,
  MCard,
  MoneyDialog,
  StateEmpty,
  StateError,
  btn,
  headingFont,
  helpCls,
  inputCls,
  labelCls,
} from '../money/moneyLook';
import { CardsLoading, CheckRow, SaveFooter, WalletNote } from './walletPieces';
import { PhoneFooter } from '../phone/PhoneFrame';
import { PhoneActionSheet } from '../drivers/look/PhoneActionSheet';
import { PhoneRow } from '../settings/PhoneRow';

function freshForm(hasAccounts: boolean) {
  return {
    bankName: '',
    accountHolderName: '',
    accountType: 'checking' as 'checking' | 'savings',
    accountNumber: '',
    isDefault: !hasAccounts,
  };
}

export function PayoutTab() {
  const qc = useQueryClient();
  const phone = useIsMobile();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(() => freshForm(false));
  const [initialForm, setInitialForm] = useState(form);
  const [saveFailed, setSaveFailed] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const [toRemove, setToRemove] = useState<OrgPayoutAccount | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [defaultError, setDefaultError] = useState(false);
  const [menuFor, setMenuFor] = useState<OrgPayoutAccount | null>(null);

  const listQuery = useQuery({
    queryKey: ['org-payout-accounts'],
    queryFn: () => api.getOrgPayoutAccounts(),
    staleTime: 15_000,
  });
  const accounts = listQuery.data?.data ?? [];

  const createMut = useMutation({
    mutationFn: () =>
      api.createOrgPayoutAccount({
        bankName: form.bankName.trim(),
        accountHolderName: form.accountHolderName.trim(),
        accountType: form.accountType,
        accountNumber: form.accountNumber.replace(/\D/g, ''),
        isDefault: form.isDefault,
      }),
    onSuccess: async () => {
      toast.success('Bank account saved');
      setOpen(false);
      // Never keep the full account number in memory after saving.
      setForm(freshForm(true));
      await qc.invalidateQueries({ queryKey: ['org-payout-accounts'] });
    },
    onError: () => setSaveFailed(true),
  });

  const patchMut = useMutation({
    mutationFn: (id: string) => api.patchOrgPayoutAccount(id, { isDefault: true }),
    onMutate: () => setDefaultError(false),
    onSuccess: async () => {
      toast.success('Default payout account updated');
      await qc.invalidateQueries({ queryKey: ['org-payout-accounts'] });
    },
    onError: () => setDefaultError(true),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.deleteOrgPayoutAccount(id),
    onMutate: () => setRemoveError(null),
    onSuccess: async () => {
      toast.success('Bank account removed');
      setToRemove(null);
      await qc.invalidateQueries({ queryKey: ['org-payout-accounts'] });
    },
    onError: () => setRemoveError("Couldn't remove this bank account. Check your connection and try again."),
  });

  const openAdd = () => {
    const f = freshForm(accounts.length > 0);
    setForm(f);
    setInitialForm(f);
    setSaveFailed(false);
    setOpen(true);
  };
  const dirty = JSON.stringify(form) !== JSON.stringify(initialForm);
  const close = () => {
    setOpen(false);
    setForm(freshForm(accounts.length > 0));
  };
  const requestClose = () => {
    if (createMut.isPending) return;
    if (dirty) setAskDiscard(true);
    else close();
  };
  const reason =
    !form.bankName.trim() || !form.accountHolderName.trim() || form.accountNumber.length < 4
      ? 'Enter the bank name, account holder and an account number of at least 4 digits.'
      : null;
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  return (
    <div className="flex flex-col gap-5" data-testid="wallet-payout">
      <WalletNote>Roam will deposit period payouts here once org payout is live. Deposits are not enabled yet.</WalletNote>

      <div className="flex flex-col gap-3 max-md:empty:hidden md:flex-row md:items-center md:justify-between">
        {!phone ? <p className="text-[15px] text-[#475569] dark:text-slate-400">Bank accounts for Roam period deposits (JMD).</p> : null}
        <PhoneFooter>
        <button type="button" className={cn(btn.primary, phone && 'w-full')} onClick={openAdd} data-testid="add-bank">
          <Plus className="h-4 w-4" aria-hidden />
          Add bank account
        </button>
        </PhoneFooter>
      </div>

      {defaultError ? <FailStrip>Couldn&apos;t change the default payout account. Check your connection and try again.</FailStrip> : null}

      {listQuery.isLoading ? (
        <CardsLoading label="Loading bank accounts…" />
      ) : listQuery.isError ? (
        <StateError title="Couldn't load bank accounts" message="Check your connection and try again." onRetry={() => listQuery.refetch()} />
      ) : accounts.length === 0 ? (
        <StateEmpty icon="account_balance" title="No bank accounts yet" message="Add one for future Roam deposits." />
      ) : (
        phone ? (
          <div className="space-y-2.5">
            {accounts.map((a) => (
              <PhoneRow
                key={a.id}
                testId="bank-tile"
                lead={<span aria-hidden className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#e0f2fe] text-[#0369a1]"><Building2 className="h-5 w-5" /></span>}
                title={a.bankName}
                chip={a.isDefault ? <span className="rounded-full bg-[#e0e7ff] px-2.5 py-0.5 text-[13px] font-semibold text-[#4338ca]">Default</span> : null}
                sub={<><span className="block" aria-label={`Account ending ${a.accountLast4}`}>••••••••{a.accountLast4}</span><span className="block">{a.accountHolderName} · <span className="capitalize">{a.accountType}</span></span></>}
                moreLabel={`More for ${a.bankName} account ending ${a.accountLast4}`}
                onMore={() => setMenuFor(a)}
                disabled={patchMut.isPending}
              />
            ))}
          </div>
        ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {accounts.map((a) => (
            <MCard key={a.id} data-testid="bank-tile">
              <div className="flex items-center gap-3">
                <span aria-hidden className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e0f2fe] text-[#0369a1]">
                  <Building2 className="h-5 w-5" />
                </span>
                <h3 className="min-w-0 flex-1 truncate text-[18px] font-bold text-[#0F172A] dark:text-slate-50" style={headingFont}>
                  {a.bankName}
                </h3>
                {a.isDefault ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#e0e7ff] px-3 py-1 text-[13px] font-semibold text-[#4338ca]">
                    <Star className="h-3.5 w-3.5" aria-hidden />
                    Default
                  </span>
                ) : null}
              </div>
              <p className="mt-4 text-[15px] text-[#475569] dark:text-slate-400">{a.accountHolderName}</p>
              <p className="mt-1 text-[22px] font-bold tracking-wide text-[#0F172A] dark:text-slate-50" aria-label={`Account ending ${a.accountLast4}`}>
                ••••••••{a.accountLast4}
              </p>
              <p className="text-[14px] capitalize text-[#475569] dark:text-slate-400">
                {a.accountType} · {a.currency || 'JMD'}
              </p>
              <div className="mt-5 flex flex-wrap gap-3">
                {!a.isDefault ? (
                  <button
                    type="button"
                    className={btn.secondary}
                    disabled={patchMut.isPending}
                    onClick={() => patchMut.mutate(a.id)}
                    aria-label={`Make ${a.bankName} account ending ${a.accountLast4} the default`}
                  >
                    <BusyLabel busy={patchMut.isPending && patchMut.variables === a.id}>Make default</BusyLabel>
                  </button>
                ) : null}
                <button
                  type="button"
                  className={btn.danger}
                  onClick={() => {
                    setRemoveError(null);
                    setToRemove(a);
                  }}
                  aria-label={`Remove ${a.bankName} account ending ${a.accountLast4}`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                  Remove
                </button>
              </div>
            </MCard>
          ))}
        </div>
        )
      )}

      {menuFor ? (
        <PhoneActionSheet
          open
          onOpenChange={(o) => !o && setMenuFor(null)}
          title={`${menuFor.bankName} ••••${menuFor.accountLast4}`}
          actions={[
            ...(!menuFor.isDefault
              ? [{ key: 'default', label: 'Make default', icon: <Star className="h-5 w-5" />, tint: 'bg-amber-100 text-amber-700', onSelect: () => patchMut.mutate(menuFor.id) }]
              : []),
            {
              key: 'remove',
              label: 'Remove',
              icon: <Trash2 className="h-5 w-5" />,
              danger: true,
              onSelect: () => {
                setRemoveError(null);
                setToRemove(menuFor);
              },
            },
          ]}
        />
      ) : null}

      <MoneyDialog
        open={open}
        onOpenChange={(o) => (!o ? requestClose() : undefined)}
        title="Add bank account"
        description="We only keep the last four digits of the account number."
        size="sm"
        locked={createMut.isPending}
        testId="add-bank-dialog"
        footer={
          <SaveFooter
            reason={reason}
            busy={createMut.isPending}
            saveLabel="Save account"
            onSave={() => {
              setSaveFailed(false);
              createMut.mutate();
            }}
            onCancel={requestClose}
            testId="save-bank"
          />
        }
      >
        <div className="space-y-5">
          {saveFailed ? <FailStrip>Couldn&apos;t save this bank account. Check your connection and try again.</FailStrip> : null}
          <div>
            <label className={labelCls} htmlFor="bank-name">
              Bank name
            </label>
            <input id="bank-name" className={inputCls} value={form.bankName} onChange={(e) => set({ bankName: e.target.value })} placeholder="Sagicor Bank Jamaica" />
          </div>
          <div>
            <label className={labelCls} htmlFor="bank-holder">
              Account holder
            </label>
            <input
              id="bank-holder"
              className={inputCls}
              value={form.accountHolderName}
              onChange={(e) => set({ accountHolderName: e.target.value })}
              placeholder="Fleet company name"
            />
          </div>
          <div>
            <span className={labelCls} id="bank-type-label">Account type</span>
            <Select value={form.accountType} onValueChange={(v) => set({ accountType: v as 'checking' | 'savings' })}>
              <SelectTrigger aria-labelledby="bank-type-label" className="!h-12 rounded-xl max-md:!border-[1.5px] max-md:!border-[#d7dbe8] max-md:!bg-white max-md:!px-4">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="checking">Checking</SelectItem>
                <SelectItem value="savings">Savings</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className={labelCls} htmlFor="bank-number">
              Account number
            </label>
            <input
              id="bank-number"
              type="password"
              className={inputCls}
              inputMode="numeric"
              autoComplete="new-password"
              value={form.accountNumber}
              onChange={(e) => set({ accountNumber: e.target.value.replace(/\D/g, '').slice(0, 34) })}
              placeholder="Digits only"
            />
            <p className={helpCls}>Digits only. Hidden as you type; only the last 4 are kept.</p>
          </div>
          <CheckRow checked={form.isDefault} onChange={(v) => set({ isDefault: v })}>
            Set as default
          </CheckRow>
        </div>
      </MoneyDialog>

      <DiscardChangesPopup
        open={askDiscard}
        onKeep={() => setAskDiscard(false)}
        onDiscard={() => {
          setAskDiscard(false);
          close();
        }}
      />

      <ConfirmPopup
        open={!!toRemove}
        onOpenChange={(o) => !o && !deleteMut.isPending && setToRemove(null)}
        title="Remove this bank account?"
        confirmLabel="Remove account"
        danger
        busy={deleteMut.isPending}
        error={removeError}
        onConfirm={() => toRemove && deleteMut.mutate(toRemove.id)}
        testId="remove-bank"
      >
        {toRemove ? (
          <>
            Roam won&apos;t send payouts to {toRemove.bankName} ••••{toRemove.accountLast4}. You can add it again later.
          </>
        ) : null}
      </ConfirmPopup>
    </div>
  );
}
