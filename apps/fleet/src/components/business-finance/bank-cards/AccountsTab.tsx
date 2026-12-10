/**
 * Bank & Cards → Accounts (Stitch screens 14, 15): accounts, learned rules, and the
 * Uber/Roam company IDs that used to sit on Bank Deposits (same Save IDs behaviour).
 */
import React from 'react';
import { toast } from 'sonner';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { api } from '../../../services/api';
import { bankCardsService, type MoneyAccount, type StatementRule } from '../../../services/bankCardsService';
import { useAuth } from '../../auth/AuthContext';
import { bf, dayLabel } from '../simple/bfUi';
import { CloseButton, HubDialog, ListError, RowsSkeleton, Segmented, hub } from '../simple/hub/hubParts';
import { useRules } from './bankCardsData';
import { accountKindLabel, accountLong, errText } from './bcParts';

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

  return (
    <div className="space-y-6">
      <section className={`${bf.card} overflow-hidden`}>
        <div className={`px-4 sm:px-6 py-4 border-b ${bf.divider} flex items-center justify-between gap-3`}>
          <h2 className={`${bf.h2} ${bf.text}`}>Your accounts</h2>
          {canEdit ? (
            <button type="button" className={bf.btnPrimary} onClick={onAdd}>
              Add account
            </button>
          ) : null}
        </div>
        {loading ? (
          <RowsSkeleton rows={3} />
        ) : error ? (
          <ListError message={errText(error, "Couldn't load accounts.")} onRetry={onRetry} />
        ) : accounts.length === 0 ? (
          <p className={`px-6 py-10 text-center ${bf.body} ${bf.muted}`}>No accounts yet. Add your bank account and business cards.</p>
        ) : (
          <ul className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
            {accounts.map((a) => {
              const payer = a.paidFromAccountId ? byId.get(a.paidFromAccountId) : null;
              return (
                <li key={a.id} className={`px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center gap-3 ${a.isActive ? '' : 'opacity-60'}`}>
                  <div className="flex-1 min-w-0">
                    <p className={`text-[15px] font-semibold ${bf.text}`}>
                      {a.nickname}
                      {!a.isActive ? <span className={`ml-2 ${bf.small} ${bf.muted}`}>(off)</span> : null}
                    </p>
                    <p className={`${bf.small} ${bf.muted}`}>
                      {accountKindLabel(a)}
                      {a.last4 ? ` ••${a.last4}` : ''} · {a.bankName}
                    </p>
                    <p className={`${bf.small} ${bf.muted}`}>
                      {payer ? `Paid from ${accountLong(payer)}` : a.statementUpTo ? `Statement up to ${dayLabel(a.statementUpTo)}` : 'No statement yet'}
                    </p>
                  </div>
                  {canEdit ? (
                    <div className="flex gap-2">
                      <button type="button" className={bf.btn} onClick={() => onEdit(a)}>
                        Edit
                      </button>
                      <button type="button" className={bf.btn} disabled={busyId === a.id} onClick={() => void toggle(a)}>
                        {a.isActive ? 'Turn off' : 'Turn on'}
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className={`${bf.card} overflow-hidden`}>
        <div className={`px-4 sm:px-6 py-4 border-b ${bf.divider}`}>
          <h2 className={`${bf.h2} ${bf.text}`}>Rules Roam has learned</h2>
          <p className={`${bf.small} ${bf.muted} mt-1`}>Made when you tick "Remember this". Roam uses them to suggest, never to record on its own.</p>
        </div>
        {rules.isLoading ? (
          <RowsSkeleton rows={3} />
        ) : rules.isError ? (
          <ListError message={errText(rules.error, "Couldn't load rules.")} onRetry={() => void rules.refetch()} />
        ) : (rules.data || []).length === 0 ? (
          <p className={`px-6 py-8 text-center ${bf.body} ${bf.muted}`}>No rules yet.</p>
        ) : (
          <ul className="divide-y divide-[#c7c4d8] dark:divide-[#2a2a35]">
            {(rules.data || []).map((r) => (
              <li key={r.id} className="px-4 sm:px-6 py-3 flex items-center gap-3">
                <p className={`flex-1 ${bf.body} ${bf.text}`}>
                  When a payment says <strong>"{r.matchWords}"</strong> → {ruleText(r)}
                  <span className={bf.muted}> · used {r.timesUsed} time{r.timesUsed === 1 ? '' : 's'}</span>
                </p>
                {canEdit ? (
                  <button type="button" className={hub.danger} onClick={() => setDeleteRule(r)}>
                    Delete
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <CompanyIds canEdit={canEdit} />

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
    <HubDialog labelledBy="bc-rule-title" onClose={onClose} busy={busy} width="max-w-[480px]">
      <h2 id="bc-rule-title" className={`${bf.h2} ${bf.text}`}>Delete this rule?</h2>
      <p className={`${bf.body} ${bf.muted} mt-2`}>
        Payments that say "{rule.matchWords}" will no longer be suggested. Suggestions it made that are still waiting go back to To review. Nothing already recorded changes.
      </p>
      <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        <button type="button" className={bf.btn} onClick={onClose} disabled={busy}>Cancel</button>
        <button
          type="button"
          className={bf.btnDanger}
          disabled={busy}
          onClick={async () => {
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
          Delete rule
        </button>
      </div>
    </HubDialog>
  );
}

/** Uber / Roam company IDs (moved from the old Bank Deposits page, same save). */
function CompanyIds({ canEdit }: { canEdit: boolean }) {
  const { organizationId } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);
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
    <section className={`${bf.card} overflow-hidden`}>
      <div className="px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
        <div>
          <h2 className={`${bf.h2} ${bf.text}`}>Uber and Roam company IDs</h2>
          <p className={`${bf.small} ${bf.muted} mt-1`}>Used to know which payouts belong to your fleet.</p>
        </div>
        <button type="button" className={bf.btn} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? 'Hide' : 'Show'}
        </button>
      </div>
      {open ? (
        <div className={`px-4 sm:px-6 pb-5 pt-4 border-t ${bf.divider} space-y-4`}>
          <p className={`${bf.small} ${bf.muted}`}>
            These IDs identify the fleet's bank account. Drivers are separate, even if the owner also drives. InDrive has no fleet program yet.
          </p>
          {settings.isError ? <ListError message="Couldn't load the IDs." onRetry={() => void settings.refetch()} /> : null}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="bc-uber-id" className={hub.fieldLabel}>Uber organization ID</label>
              <input id="bc-uber-id" value={uber} onChange={(e) => setUber(e.target.value)} disabled={!canEdit} placeholder="From payments_organization.csv" className={hub.input} />
            </div>
            <div>
              <label htmlFor="bc-roam-id" className={hub.fieldLabel}>Roam organization ID</label>
              <input id="bc-roam-id" value={roam} onChange={(e) => setRoam(e.target.value)} disabled={!canEdit} placeholder="Native fleet identity" className={hub.input} />
            </div>
          </div>
          {canEdit ? (
            <button type="button" className={bf.btnPrimary} disabled={saving || !organizationId || settings.isLoading} onClick={() => void save()}>
              {saving ? 'Saving…' : 'Save IDs'}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/* ───────────────────────────── add / edit account (screen 15) ───────────────────────────── */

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
  const bankName = bank === 'Other' ? otherBank.trim() : bank;
  const ok = nickname.trim().length > 0 && bankName.length > 0 && (last4 === '' || /^\d{4}$/.test(last4));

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

  const select = `${hub.input} appearance-none pr-10`;
  return (
    <HubDialog labelledBy="bc-acct-title" onClose={onClose} busy={busy} width="max-w-[560px]">
      <div className="flex items-start justify-between gap-4">
        <h2 id="bc-acct-title" className={`${bf.h2} ${bf.text}`}>{editing ? 'Edit account' : 'Add an account'}</h2>
        <CloseButton onClick={onClose} disabled={busy} />
      </div>
      <div className="mt-6 space-y-5">
        <div>
          <p className={hub.fieldLabel}>What is it</p>
          <Segmented<What>
            label="What is it"
            value={what}
            onChange={setWhat}
            options={[
              ['bank', 'Bank account'],
              ['debit', 'Debit card'],
              ['credit', 'Credit card'],
            ]}
          />
        </div>
        <div>
          <p className={hub.fieldLabel}>Bank</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Bank">
            {[...BANKS, 'Other'].map((b) => (
              <button
                key={b}
                type="button"
                aria-pressed={bank === b}
                onClick={() => setBank(b)}
                className={`min-h-[44px] px-4 rounded-lg border text-[14px] font-medium ${bank === b ? 'bg-[#4f46e5] text-[#ffffff] border-[#4f46e5]' : `border-[#c7c4d8] dark:border-[#2a2a35] ${bf.text}`}`}
              >
                {b}
              </button>
            ))}
          </div>
          {bank === 'Other' ? (
            <input aria-label="Bank name" value={otherBank} onChange={(e) => setOtherBank(e.target.value)} placeholder="Bank name" className={`${hub.input} mt-3`} maxLength={60} />
          ) : null}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px] gap-4">
          <div>
            <label htmlFor="bc-acct-nick" className={hub.fieldLabel}>Nickname</label>
            <input id="bc-acct-nick" value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="e.g. Sagicor current account" className={hub.input} maxLength={60} />
          </div>
          <div>
            <label htmlFor="bc-acct-last4" className={hub.fieldLabel}>Last 4 digits</label>
            <input
              id="bc-acct-last4"
              inputMode="numeric"
              value={last4}
              onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
              className={`${hub.input} tabular-nums`}
            />
          </div>
        </div>
        <p className={`${bf.small} ${bf.muted} -mt-2`}>Only the last four. Never the full card number.</p>
        {what === 'credit' ? (
          <div>
            <label htmlFor="bc-acct-paid" className={hub.fieldLabel}>Paid from</label>
            <div className="relative">
              <select id="bc-acct-paid" value={paidFrom} onChange={(e) => setPaidFrom(e.target.value)} className={select}>
                <option value="">Not set</option>
                {payers.map((a) => (
                  <option key={a.id} value={a.id}>{accountLong(a)}</option>
                ))}
              </select>
              <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 ${bf.muted}`} aria-hidden />
            </div>
            <p className={`${bf.small} ${bf.muted} mt-2`}>So Roam knows card payments from this account are transfers, not spending.</p>
          </div>
        ) : null}
      </div>
      <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        <button type="button" className={bf.btn} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={bf.btnPrimary} disabled={busy || !ok} onClick={() => void save()}>
          {editing ? 'Save' : 'Add account'}
        </button>
      </div>
    </HubDialog>
  );
}
