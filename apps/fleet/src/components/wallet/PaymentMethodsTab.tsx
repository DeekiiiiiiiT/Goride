import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Plus, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../services/api';
import type { OrgPaymentMethod } from '../../types/orgBilling';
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

const BRANDS = ['Visa', 'Mastercard', 'Amex', 'Other'] as const;
const selectCls = '!h-12 rounded-xl max-md:!border-[1.5px] max-md:!border-[#d7dbe8] max-md:!bg-white max-md:!px-4';

function freshForm(hasCards: boolean) {
  return {
    brand: 'Visa',
    last4: '',
    expMonth: '12',
    expYear: String(new Date().getFullYear() + 2),
    nickname: '',
    isDefault: !hasCards,
  };
}

export function PaymentMethodsTab() {
  const qc = useQueryClient();
  const phone = useIsMobile();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(() => freshForm(false));
  const [initialForm, setInitialForm] = useState(form);
  const [saveFailed, setSaveFailed] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const [toRemove, setToRemove] = useState<OrgPaymentMethod | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [defaultError, setDefaultError] = useState(false);
  const [menuFor, setMenuFor] = useState<OrgPaymentMethod | null>(null);

  const listQuery = useQuery({
    queryKey: ['org-payment-methods'],
    queryFn: () => api.getOrgPaymentMethods(),
    staleTime: 15_000,
  });
  const methods = listQuery.data?.data ?? [];

  const createMut = useMutation({
    mutationFn: () =>
      api.createOrgPaymentMethod({
        brand: form.brand,
        last4: form.last4.replace(/\D/g, '').slice(-4),
        expMonth: Number(form.expMonth),
        expYear: Number(form.expYear),
        nickname: form.nickname.trim() || undefined,
        isDefault: form.isDefault,
      }),
    onSuccess: async () => {
      toast.success('Card saved');
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['org-payment-methods'] });
    },
    onError: () => setSaveFailed(true),
  });

  const patchMut = useMutation({
    mutationFn: (id: string) => api.patchOrgPaymentMethod(id, { isDefault: true }),
    onMutate: () => setDefaultError(false),
    onSuccess: async () => {
      toast.success('Default card updated');
      await qc.invalidateQueries({ queryKey: ['org-payment-methods'] });
    },
    onError: () => setDefaultError(true),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.deleteOrgPaymentMethod(id),
    onMutate: () => setRemoveError(null),
    onSuccess: async () => {
      toast.success('Card removed');
      setToRemove(null);
      await qc.invalidateQueries({ queryKey: ['org-payment-methods'] });
    },
    onError: () => setRemoveError("Couldn't remove this card. Check your connection and try again."),
  });

  const years = useMemo(() => {
    const y = new Date().getFullYear();
    return Array.from({ length: 16 }, (_, i) => String(y + i));
  }, []);

  const openAdd = () => {
    const f = freshForm(methods.length > 0);
    setForm(f);
    setInitialForm(f);
    setSaveFailed(false);
    setOpen(true);
  };
  const dirty = JSON.stringify(form) !== JSON.stringify(initialForm);
  const requestClose = () => {
    if (createMut.isPending) return;
    if (dirty) setAskDiscard(true);
    else setOpen(false);
  };
  const reason = form.last4.length !== 4 ? 'Enter the last 4 digits to save this card.' : null;
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  return (
    <div className="flex flex-col gap-5" data-testid="wallet-payment-methods">
      <WalletNote>
        Roam will use this card to collect unsettled debt and load Roam Cash once card billing goes live (WiPay). Charging is not enabled yet.
      </WalletNote>

      <div className="flex flex-col gap-3 max-md:empty:hidden md:flex-row md:items-center md:justify-between">
        {!phone ? <p className="text-[15px] text-[#475569] dark:text-slate-400">Debit or credit cards on file for this fleet.</p> : null}
        <PhoneFooter>
        <button type="button" className={cn(btn.primary, phone && 'w-full')} onClick={openAdd} data-testid="add-card">
          <Plus className="h-4 w-4" aria-hidden />
          Add card
        </button>
        </PhoneFooter>
      </div>

      {defaultError ? <FailStrip>Couldn&apos;t change the default card. Check your connection and try again.</FailStrip> : null}

      {listQuery.isLoading ? (
        <CardsLoading label="Loading cards…" />
      ) : listQuery.isError ? (
        <StateError title="Couldn't load cards" message="Check your connection and try again." onRetry={() => listQuery.refetch()} />
      ) : methods.length === 0 ? (
        <StateEmpty icon="credit_card" title="No cards yet" message="Add a card to get ready for Roam billing." />
      ) : (
        phone ? (
          <div className="space-y-2.5">
            {methods.map((m) => (
              <PhoneRow
                key={m.id}
                testId="card-tile"
                lead={<span aria-hidden className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]"><CreditCard className="h-5 w-5" /></span>}
                title={m.nickname || m.brand}
                chip={m.isDefault ? <span className="rounded-full bg-[#e0e7ff] px-2.5 py-0.5 text-[13px] font-semibold text-[#4338ca]">Default</span> : null}
                sub={<><span className="block" aria-label={`Card ending ${m.last4}`}>{m.brand} •••• {m.last4}</span><span className="block">Exp {String(m.expMonth).padStart(2, '0')}/{m.expYear}</span></>}
                moreLabel={`More for card ending ${m.last4}`}
                onMore={() => setMenuFor(m)}
                disabled={patchMut.isPending}
              />
            ))}
          </div>
        ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {methods.map((m) => (
            <MCard key={m.id} data-testid="card-tile">
              <div className="flex items-center gap-3">
                <span aria-hidden className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">
                  <CreditCard className="h-5 w-5" />
                </span>
                <h3 className="min-w-0 flex-1 truncate text-[18px] font-bold text-[#0F172A] dark:text-slate-50" style={headingFont}>
                  {m.nickname || m.brand}
                </h3>
                {m.isDefault ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#e0e7ff] px-3 py-1 text-[13px] font-semibold text-[#4338ca]">
                    <Star className="h-3.5 w-3.5" aria-hidden />
                    Default
                  </span>
                ) : null}
              </div>
              <p className="mt-4 text-[15px] text-[#475569] dark:text-slate-400">{m.brand}</p>
              <p className="mt-1 text-[24px] font-bold tracking-wide text-[#0F172A] dark:text-slate-50" aria-label={`Card ending ${m.last4}`}>
                •••• {m.last4}
              </p>
              <p className="text-[14px] text-[#475569] dark:text-slate-400">
                Exp {String(m.expMonth).padStart(2, '0')}/{m.expYear}
              </p>
              <div className="mt-5 flex flex-wrap gap-3">
                {!m.isDefault ? (
                  <button
                    type="button"
                    className={btn.secondary}
                    disabled={patchMut.isPending}
                    onClick={() => patchMut.mutate(m.id)}
                    aria-label={`Make card ending ${m.last4} the default`}
                  >
                    <BusyLabel busy={patchMut.isPending && patchMut.variables === m.id}>Make default</BusyLabel>
                  </button>
                ) : null}
                <button
                  type="button"
                  className={btn.danger}
                  onClick={() => {
                    setRemoveError(null);
                    setToRemove(m);
                  }}
                  aria-label={`Remove card ending ${m.last4}`}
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
          title={`${menuFor.nickname || menuFor.brand} •••• ${menuFor.last4}`}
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
        title="Add card"
        description="Enter only the last four digits. Never type the full card number."
        size="sm"
        locked={createMut.isPending}
        testId="add-card-dialog"
        footer={
          <SaveFooter
            reason={reason}
            busy={createMut.isPending}
            saveLabel="Save card"
            onSave={() => {
              setSaveFailed(false);
              createMut.mutate();
            }}
            onCancel={requestClose}
            testId="save-card"
          />
        }
      >
        <div className="space-y-5">
          {saveFailed ? <FailStrip>Couldn&apos;t save this card. Check your connection and try again.</FailStrip> : null}
          <div>
            <span className={labelCls} id="card-brand-label">Brand</span>
            <Select value={form.brand} onValueChange={(v) => set({ brand: v })}>
              <SelectTrigger aria-labelledby="card-brand-label" className={selectCls}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BRANDS.map((b) => (
                  <SelectItem key={b} value={b}>
                    {b}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className={labelCls} htmlFor="card-last4">
              Last 4 digits
            </label>
            <input
              id="card-last4"
              className={inputCls}
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={form.last4}
              onChange={(e) => set({ last4: e.target.value.replace(/\D/g, '').slice(0, 4) })}
              placeholder="1234"
            />
            <p className={helpCls}>Enter only the last 4 digits.</p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <span className={labelCls} id="card-month-label">Exp month</span>
              <Select value={form.expMonth} onValueChange={(v) => set({ expMonth: v })}>
                <SelectTrigger aria-labelledby="card-month-label" className={selectCls}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 12 }, (_, i) => String(i + 1)).map((mo) => (
                    <SelectItem key={mo} value={mo}>
                      {mo.padStart(2, '0')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <span className={labelCls} id="card-year-label">Exp year</span>
              <Select value={form.expYear} onValueChange={(v) => set({ expYear: v })}>
                <SelectTrigger aria-labelledby="card-year-label" className={selectCls}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {years.map((y) => (
                    <SelectItem key={y} value={y}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="card-nickname">
              Nickname (optional)
            </label>
            <input id="card-nickname" className={inputCls} value={form.nickname} onChange={(e) => set({ nickname: e.target.value })} placeholder="Fleet ops card" />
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
          setOpen(false);
        }}
      />

      <ConfirmPopup
        open={!!toRemove}
        onOpenChange={(o) => !o && !deleteMut.isPending && setToRemove(null)}
        title="Remove this card?"
        confirmLabel="Remove card"
        danger
        busy={deleteMut.isPending}
        error={removeError}
        onConfirm={() => toRemove && deleteMut.mutate(toRemove.id)}
        testId="remove-card"
      >
        {toRemove ? (
          <>
            Roam won&apos;t be able to use {toRemove.nickname || toRemove.brand} •••• {toRemove.last4} for billing. You can add it again later.
          </>
        ) : null}
      </ConfirmPopup>
    </div>
  );
}
