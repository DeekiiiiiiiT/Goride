/**
 * Bank & Cards → Accounts (Stitch phone screens 17, 58, 59): accounts, learned rules, and the
 * Uber/Roam company IDs that used to sit on Bank Deposits (same Save IDs behaviour).
 * Phone: one card per account and rule; Add / Edit account is a full-screen step.
 */
import React from 'react';
import { toast } from 'sonner';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Landmark, MoreVertical, Pencil, Plus, Power, Trash2 } from 'lucide-react';
import { api } from '../../../services/api';
import { bankCardsService, type MoneyAccount, type StatementRule } from '../../../services/bankCardsService';
import { useAuth } from '../../auth/AuthContext';
import { cn } from '../../ui/utils';
import { dayLabel } from '../simple/bfUi';
import { ConfirmPopup, DiscardChangesPopup } from '../bfLook';
import { useRules } from './bankCardsData';
import { accountKindLabel, accountLong, errText } from './bcParts';
import { NoPayAccount, PaymentDetails } from './PaymentDetails';
import { BcChip, BcStep, LoadError, SelectBox, SkeletonRows, bc, btn, choiceCls, headingFont, helpCls, inputCls, labelCls, rowBtn } from './bcLook';
import { PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { usePhoneSections } from '../../phone/PhoneSections';
import { PhoneActionSheet } from '../../drivers/look/PhoneActionSheet';
import { PhoneRow, PhoneRowCard } from '../PhoneRow';

const HELP = {
  accounts: null,
  rules: 'Roam learns a rule when you tick "Remember this". It uses rules to suggest, never to record on its own.',
  ids: "These IDs show which payouts belong to your fleet. Drivers are separate, even if the owner also drives. InDrive has no fleet program yet.",
} as const;

export function AccountsTab({
  accounts,
  loading,
  error,
  onRetry,
  canEdit,
  onAdd,
  onEdit,
  onChanged,
}: {
  accounts: MoneyAccount[];
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  canEdit: boolean;
  onAdd: () => void;
  onEdit: (a: MoneyAccount) => void;
  onChanged: () => void;
}) {
  const rules = useRules();
  const onPhone = usePhoneFrame() !== null;
  const parts = usePhoneSections('Accounts, rules and company IDs', [
    { id: 'accounts', label: 'Accounts' },
    { id: 'rules', label: 'Rules' },
    { id: 'ids', label: 'Company IDs' },
  ]);
  const [menu, setMenu] = React.useState<MoneyAccount | null>(null);
  const [details, setDetails] = React.useState<MoneyAccount | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [deleteRule, setDeleteRule] = React.useState<StatementRule | null>(null);
  const byId = new Map(accounts.map((a) => [a.id, a]));

  const toggle = async (a: MoneyAccount) => {
    setBusyId(a.id);
    try {
      await bankCardsService.updateAccount(a.id, { isActive: !a.isActive });
      toast.success(a.isActive ? 'Account turned off' : 'Account turned on');
      onChanged();
    } catch (e) {
      toast.error(errText(e, 'That did not work.'));
    } finally {
      setBusyId(null);
    }
  };

  const ruleText = (r: StatementRule) => {
    if (r.action === 'ignore') return 'Not business';
    if (r.action === 'transfer') {
      const to = r.transferAccountId ? byId.get(r.transferAccountId) : null;
      return to ? `Transfer with ${to.nickname}` : 'Transfer';
    }
    return [r.category, r.vendorName, r.vehicleCount ? `${r.vehicleCount} car${r.vehicleCount === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ');
  };

  const help = onPhone ? HELP[parts.show('ids') ? 'ids' : parts.show('rules') ? 'rules' : 'accounts'] : null;

  return (
    <div className="space-y-6">
      {parts.strip}
      {help ? <PhoneHelp text={help} /> : null}
      {!loading && !error && accounts.length && parts.show('accounts') ? <NoPayAccount accounts={accounts} onOpen={setDetails} onAdd={onAdd} /> : null}
      <section hidden={!parts.show('accounts')} className="space-y-3 lg:space-y-0 lg:overflow-hidden lg:rounded-[24px] lg:border lg:border-[#eef0f6] lg:bg-white lg:shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] lg:dark:border-slate-800 lg:dark:bg-slate-900">
        <div className={cn('flex items-center justify-between gap-3 max-md:hidden lg:border-b lg:px-6 lg:py-4', bc.line)}>
          <h2 className={bc.h2} style={headingFont}>
            Your accounts
          </h2>
          {canEdit ? (
            <button type="button" className={rowBtn.secondary} onClick={onAdd}>
              <Plus className="h-[18px] w-[18px]" aria-hidden />
              Add account
            </button>
          ) : null}
        </div>
        {loading ? (
          <div className={cn(bc.card, 'lg:rounded-none lg:border-0 lg:shadow-none')}>
            <SkeletonRows rows={3} label="Loading accounts…" />
          </div>
        ) : error ? (
          <div className={cn(bc.card, 'lg:rounded-none lg:border-0 lg:shadow-none')}>
            <LoadError message={errText(error, "Couldn't load accounts.")} onRetry={onRetry} />
          </div>
        ) : accounts.length === 0 ? (
          <p className={cn(bc.card, 'px-6 py-10 text-center lg:rounded-none lg:border-0 lg:shadow-none', bc.text, bc.body)}>
            No accounts yet. Add your bank account and business cards.
          </p>
        ) : onPhone ? (
          <PhoneRowCard>
            {accounts.map((a) => {
              const payer = a.paidFromAccountId ? byId.get(a.paidFromAccountId) : null;
              return (
                <PhoneRow
                  key={a.id}
                  title={a.isActive ? a.nickname : `${a.nickname} (off)`}
                  sub={
                    <>
                      {accountKindLabel(a)}
                      {a.last4 ? ` ••${a.last4}` : ''} · {a.bankName}
                      <br />
                      {payer ? `Paid from ${accountLong(payer)}` : a.statementUpTo ? `Statement up to ${dayLabel(a.statementUpTo)}` : 'No statement yet'}
                      {a.driversPayHere ? <span className="mt-1.5 block"><BcChip tone="emerald" testId="pay-here-chip">Drivers pay here</BcChip></span> : null}
                    </>
                  }
                  openLabel={`Edit ${a.nickname}`}
                  onOpen={canEdit ? () => onEdit(a) : undefined}
                  trail={
                    canEdit ? (
                      <button type="button" aria-label={`More actions for ${a.nickname}`} aria-haspopup="dialog" disabled={busyId === a.id} onClick={() => setMenu(a)} className="flex h-12 w-12 shrink-0 items-center justify-center text-[#475569] disabled:opacity-50">
                        <MoreVertical className="h-5 w-5" aria-hidden />
                      </button>
                    ) : null
                  }
                />
              );
            })}
          </PhoneRowCard>
        ) : (
          <ul className="space-y-3 lg:space-y-0 lg:divide-y lg:divide-[#f0f2f8] lg:dark:divide-slate-800">
            {accounts.map((a) => {
              const payer = a.paidFromAccountId ? byId.get(a.paidFromAccountId) : null;
              return (
                <li
                  key={a.id}
                  className={cn(
                    bc.card,
                    'flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:rounded-none lg:border-0 lg:px-6 lg:py-4 lg:shadow-none',
                    !a.isActive && 'opacity-60',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className={cn('text-[17px] font-semibold lg:text-[15px]', bc.ink)}>
                      {a.nickname}
                      {!a.isActive ? <span className={cn('ml-2 font-normal', bc.small, bc.muted)}>(off)</span> : null}
                      {a.driversPayHere ? <BcChip tone="emerald" className="ml-3 align-middle" testId="pay-here-chip">Drivers pay here</BcChip> : null}
                    </p>
                    <p className={cn(bc.small, bc.muted)}>
                      {accountKindLabel(a)}
                      {a.last4 ? ` ••${a.last4}` : ''} · {a.bankName}
                    </p>
                    <p className={cn(bc.small, bc.muted)}>
                      {payer ? `Paid from ${accountLong(payer)}` : a.statementUpTo ? `Statement up to ${dayLabel(a.statementUpTo)}` : 'No statement yet'}
                    </p>
                  </div>
                  {canEdit ? (
                    <div className="grid grid-cols-2 gap-3 lg:flex lg:gap-2">
                      {a.kind === 'bank' ? (
                        <button type="button" className={cn(rowBtn.secondary, 'max-lg:col-span-2')} onClick={() => setDetails(a)}>
                          Payment details
                        </button>
                      ) : null}
                      <button type="button" className={rowBtn.secondary} onClick={() => onEdit(a)}>
                        Edit
                      </button>
                      <button type="button" className={rowBtn.secondary} disabled={busyId === a.id} onClick={() => void toggle(a)}>
                        {busyId === a.id ? 'Saving…' : a.isActive ? 'Turn off' : 'Turn on'}
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section hidden={!parts.show('rules')} className={cn(bc.card, 'overflow-hidden')}>
        <div className="px-4 pt-4 max-md:hidden sm:px-6">
          <h2 className={bc.section} style={headingFont}>
            Rules Roam has learned
          </h2>
          <p className={cn(bc.small, bc.muted, 'mt-1')}>Made when you tick "Remember this". Roam uses them to suggest, never to record on its own.</p>
        </div>
        {rules.isLoading ? (
          <SkeletonRows rows={3} label="Loading rules…" />
        ) : rules.isError ? (
          <LoadError message={errText(rules.error, "Couldn't load rules.")} onRetry={() => void rules.refetch()} />
        ) : (rules.data || []).length === 0 ? (
          <p className={cn('px-6 py-8 text-center', bc.text, bc.body)}>No rules yet.</p>
        ) : onPhone ? (
          <div className="divide-y divide-[#f0f2f8]">
            {(rules.data || []).map((r) => (
              <PhoneRow
                key={r.id}
                title={`"${r.matchWords}"`}
                sub={`${ruleText(r)} · used ${r.timesUsed} time${r.timesUsed === 1 ? '' : 's'}`}
                trail={
                  canEdit ? (
                    <button type="button" aria-label={`Delete rule ${r.matchWords}`} onClick={() => setDeleteRule(r)} className="flex h-12 w-12 shrink-0 items-center justify-center text-[#be123c]">
                      <Trash2 className="h-5 w-5" aria-hidden />
                    </button>
                  ) : null
                }
              />
            ))}
          </div>
        ) : (
          <ul className="space-y-3 p-4 sm:px-6">
            {(rules.data || []).map((r) => (
              <li key={r.id} className={cn(bc.panel, 'flex flex-col gap-3 p-4 lg:flex-row lg:items-center')}>
                <p className={cn('flex-1', bc.text, bc.ink)}>
                  When a payment says <strong>"{r.matchWords}"</strong> → {ruleText(r)}
                  <span className={bc.muted}> · used {r.timesUsed} time{r.timesUsed === 1 ? '' : 's'}</span>
                </p>
                {canEdit ? (
                  <button type="button" className={cn(rowBtn.danger, 'w-full lg:w-auto')} onClick={() => setDeleteRule(r)}>
                    Delete
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div hidden={!parts.show('ids')}>
        <CompanyIds canEdit={canEdit} phoneOpen={onPhone && parts.show('ids')} />
      </div>

      <PhoneActionSheet
        open={menu !== null}
        onOpenChange={(o) => (o ? undefined : setMenu(null))}
        title={menu?.nickname || 'Account'}
        actions={
          menu
            ? [
                ...(menu.kind === 'bank'
                  ? [{ key: 'details', label: 'Payment details', icon: <Landmark className="h-5 w-5" />, tint: 'bg-emerald-100 text-emerald-700', onSelect: () => setDetails(menu) }]
                  : []),
                { key: 'edit', label: 'Edit', icon: <Pencil className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600', onSelect: () => onEdit(menu) },
                { key: 'toggle', label: menu.isActive ? 'Turn off' : 'Turn on', icon: <Power className="h-5 w-5" />, onSelect: () => void toggle(menu) },
              ]
            : []
        }
      />

      {details ? (
        <PaymentDetails
          account={details}
          onClose={() => setDetails(null)}
          onSaved={() => {
            setDetails(null);
            onChanged();
          }}
        />
      ) : null}

      {deleteRule ? (
        <DeleteRuleDialog
          rule={deleteRule}
          onClose={() => setDeleteRule(null)}
          onDone={() => {
            setDeleteRule(null);
            void rules.refetch();
            onChanged();
          }}
        />
      ) : null}
    </div>
  );
}

function DeleteRuleDialog({ rule, onClose, onDone }: { rule: StatementRule; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = React.useState(false);
  return (
    <ConfirmPopup
      open
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      title="Delete this rule?"
      confirmLabel="Delete rule"
      danger
      busy={busy}
      testId="bc-delete-rule"
      onConfirm={async () => {
        setBusy(true);
        try {
          await bankCardsService.deleteRule(rule.id);
          toast.success('Rule deleted');
          onDone();
        } catch (e) {
          toast.error(errText(e, 'That did not work.'));
          setBusy(false);
        }
      }}
    >
      <p>
        Payments that say "{rule.matchWords}" will no longer be suggested. Suggestions it made that are still waiting go back to To review. Nothing already recorded changes.
      </p>
    </ConfirmPopup>
  );
}

/** Uber / Roam company IDs (moved from the old Bank Deposits page, same save). */
function CompanyIds({ canEdit, phoneOpen }: { canEdit: boolean; /** Phone: this is a part of its own, always open. */ phoneOpen: boolean }) {
  const { organizationId } = useAuth();
  const queryClient = useQueryClient();
  const [opened, setOpen] = React.useState(false);
  const open = opened || phoneOpen;
  const [uber, setUber] = React.useState('');
  const [roam, setRoam] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const settings = useQuery({
    queryKey: ['organization-settings', organizationId],
    queryFn: () => api.getOrganizationSettings(organizationId || undefined),
    enabled: Boolean(organizationId) && open,
  });
  React.useEffect(() => {
    const d = settings.data?.data;
    if (!d) return;
    setUber(d.uberOrganizationUuid || '');
    setRoam(d.roamOrganizationUuid || '');
  }, [settings.data?.data]);

  const save = async () => {
    setSaving(true);
    try {
      await api.upsertOrganizationSettings({
        organizationId: organizationId || undefined,
        uberOrganizationUuid: uber.trim() || null,
        roamOrganizationUuid: roam.trim() || null,
        inDriveOrganizationUuid: null,
      });
      await queryClient.invalidateQueries({ queryKey: ['organization-settings', organizationId] });
      toast.success('Company IDs saved');
    } catch (e) {
      toast.error(errText(e, 'Failed to save the IDs'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={cn(bc.card, 'overflow-hidden')}>
      <div className="flex items-start justify-between gap-3 px-4 py-4 max-md:hidden sm:px-6">
        <div className="min-w-0">
          <h2 className={bc.section} style={headingFont}>
            Uber and Roam company IDs
          </h2>
          <p className={cn(bc.small, bc.muted, 'mt-1')}>Used to know which payouts belong to your fleet.</p>
        </div>
        <button type="button" className={cn(rowBtn.secondary, '!h-11 shrink-0')} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? 'Hide' : 'Show'}
        </button>
      </div>
      {open ? (
        <div className={cn('space-y-4 border-t px-4 pb-5 pt-4 max-md:border-t-0 sm:px-6', bc.line)}>
          <p className={cn(bc.small, bc.muted, 'max-md:hidden')}>
            These IDs identify the fleet's bank account. Drivers are separate, even if the owner also drives. InDrive has no fleet program yet.
          </p>
          {settings.isError ? <LoadError message="Couldn't load the IDs." onRetry={() => void settings.refetch()} /> : null}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="bc-uber-id" className={labelCls}>Uber organization ID</label>
              <input id="bc-uber-id" value={uber} onChange={(e) => setUber(e.target.value)} disabled={!canEdit} placeholder="Paste your Uber fleet ID" className={inputCls} />
            </div>
            <div>
              <label htmlFor="bc-roam-id" className={labelCls}>Roam organization ID</label>
              <input id="bc-roam-id" value={roam} onChange={(e) => setRoam(e.target.value)} disabled={!canEdit} placeholder="Paste your Roam fleet ID" className={inputCls} />
            </div>
          </div>
          {canEdit ? (
            <button type="button" className={cn(rowBtn.soft, 'w-full lg:w-auto')} disabled={saving || !organizationId || settings.isLoading} onClick={() => void save()}>
              {saving ? 'Saving…' : 'Save IDs'}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/* ───────────────────────────── add / edit account (screens 58, 59) ───────────────────────────── */

const BANKS = ['Sagicor', 'NCB', 'Scotiabank', 'JN Bank'];
type What = 'bank' | 'debit' | 'credit';

export function AccountDialog({
  accounts,
  editing,
  onClose,
  onSaved,
}: {
  accounts: MoneyAccount[];
  editing: MoneyAccount | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const startWhat: What = editing ? (editing.kind === 'bank' ? 'bank' : editing.cardType === 'debit' ? 'debit' : 'credit') : 'bank';
  const startBank = editing?.bankName || 'Sagicor';
  const [what, setWhat] = React.useState<What>(startWhat);
  const [bank, setBank] = React.useState(BANKS.includes(startBank) ? startBank : 'Other');
  const [otherBank, setOtherBank] = React.useState(BANKS.includes(startBank) ? '' : startBank);
  const [nickname, setNickname] = React.useState(editing?.nickname || '');
  const [last4, setLast4] = React.useState(editing?.last4 || '');
  const payers = accounts.filter((a) => a.kind === 'bank' && a.id !== editing?.id);
  const [paidFrom, setPaidFrom] = React.useState(editing?.paidFromAccountId || payers[0]?.id || '');
  const [busy, setBusy] = React.useState(false);
  const [askDiscard, setAskDiscard] = React.useState(false);
  const bankName = bank === 'Other' ? otherBank.trim() : bank;
  const last4Ok = last4 === '' || /^\d{4}$/.test(last4);
  const ok = nickname.trim().length > 0 && bankName.length > 0 && last4Ok;
  const dirty =
    what !== startWhat ||
    bankName !== startBank ||
    nickname !== (editing?.nickname || '') ||
    last4 !== (editing?.last4 || '') ||
    (what === 'credit' && paidFrom !== (editing?.paidFromAccountId || payers[0]?.id || ''));
  const why = !nickname.trim() ? 'Give the account a nickname.' : !bankName ? 'Type the bank name.' : !last4Ok ? 'Enter all 4 digits, or leave it empty.' : '';

  const tryClose = () => {
    if (busy) return;
    if (dirty) setAskDiscard(true);
    else onClose();
  };

  const save = async () => {
    setBusy(true);
    const body = {
      kind: what === 'bank' ? ('bank' as const) : ('card' as const),
      cardType: what === 'bank' ? null : what,
      bankName,
      nickname: nickname.trim(),
      last4: last4 || null,
      paidFromAccountId: what === 'credit' ? paidFrom || null : null,
    };
    try {
      if (editing) await bankCardsService.updateAccount(editing.id, body);
      else await bankCardsService.addAccount(body);
      toast.success(editing ? 'Account saved' : 'Account added');
      onSaved();
    } catch (e) {
      toast.error(errText(e, 'That did not work.'));
      setBusy(false);
    }
  };

  return (
    <>
      <BcStep
        title={editing ? 'Edit account' : 'Add an account'}
        titleId="bc-acct-title"
        onClose={tryClose}
        locked={busy}
        testId="bc-account-dialog"
        footer={
          <>
            <button type="button" className={cn(btn.secondary, 'max-sm:hidden')} onClick={tryClose} disabled={busy}>
              Cancel
            </button>
            <button type="button" className={cn(btn.primary, 'w-full sm:w-auto')} disabled={busy || !ok} onClick={() => void save()}>
              {busy ? 'Saving…' : editing ? 'Save' : 'Add account'}
            </button>
          </>
        }
      >
        <div className="space-y-5">
          <div>
            <p className={labelCls} id="bc-acct-what">What is it</p>
            <div role="radiogroup" aria-labelledby="bc-acct-what" className="grid grid-cols-3 gap-2">
              {(
                [
                  ['bank', 'Bank account'],
                  ['debit', 'Debit card'],
                  ['credit', 'Credit card'],
                ] as Array<[What, string]>
              ).map(([id, label]) => (
                <button key={id} type="button" role="radio" aria-checked={what === id} onClick={() => setWhat(id)} className={choiceCls(what === id, '!px-2 !text-[14px]')}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className={labelCls}>Bank</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Bank">
              {[...BANKS, 'Other'].map((b) => (
                <button key={b} type="button" aria-pressed={bank === b} onClick={() => setBank(b)} className={choiceCls(bank === b)}>
                  {b}
                </button>
              ))}
            </div>
            {bank === 'Other' ? (
              <input aria-label="Bank name" value={otherBank} onChange={(e) => setOtherBank(e.target.value)} placeholder="Bank name" className={cn(inputCls, 'mt-3')} maxLength={60} />
            ) : null}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_160px]">
            <div>
              <label htmlFor="bc-acct-nick" className={labelCls}>Nickname</label>
              <input id="bc-acct-nick" value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="e.g. Sagicor current account" className={inputCls} maxLength={60} />
            </div>
            <div>
              <label htmlFor="bc-acct-last4" className={labelCls}>Last 4 digits</label>
              <input
                id="bc-acct-last4"
                inputMode="numeric"
                value={last4}
                disabled={editing?.detailsSet === true}
                aria-invalid={!last4Ok}
                aria-describedby="bc-acct-last4-help"
                onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className={cn(inputCls, 'tabular-nums')}
              />
            </div>
          </div>
          <p id="bc-acct-last4-help" className={cn(helpCls, '-mt-2')}>{editing?.detailsSet ? 'The last four come from the payment details.' : 'Only the last four. Never the full card number.'}</p>
          {what === 'credit' ? (
            <div>
              <label htmlFor="bc-acct-paid" className={labelCls}>Paid from</label>
              <SelectBox id="bc-acct-paid" value={paidFrom} onChange={(e) => setPaidFrom(e.target.value)}>
                <option value="">Not set</option>
                {payers.map((a) => (
                  <option key={a.id} value={a.id}>{accountLong(a)}</option>
                ))}
              </SelectBox>
              <p className={helpCls}>So Roam knows card payments from this account are transfers, not spending.</p>
            </div>
          ) : null}
          {why && (nickname || last4 || bank === 'Other') ? <p className={cn(bc.small, bc.bad)}>{why}</p> : null}
        </div>
      </BcStep>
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
