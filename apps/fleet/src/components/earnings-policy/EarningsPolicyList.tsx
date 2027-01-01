import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Pencil, Star, Users, Copy, CalendarRange, MoreHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { earningsPolicyService } from '../../services/earningsPolicyService';
import { api } from '../../services/api';
import type { EarningsPolicy } from '../../types/earningsPolicy';
import { EarningsPolicyEditor } from './EarningsPolicyEditor';
import { EarningsPolicyCardPreview, policyFactsLine } from './EarningsPolicyCardPreview';
import { driversForPolicy } from '../../utils/earningsPolicyAssignment';
import { normalizePolicyVersions } from '../../utils/earningsPolicyVersion';
import { evaluateEarningsPolicyDeleteGuard, type EarningsPolicyDeleteGuardResult } from '../../utils/earningsPolicyDeleteGuard';
import { createDefaultPolicy, createEmptyPolicy } from '../../utils/earningsPolicyDefaults';
import { cn } from '../ui/utils';
import { useIsMobile } from '../ui/use-mobile';
import { PhoneActionSheet } from '../drivers/look/PhoneActionSheet';
import { BusyLabel, ConfirmPopup, MCard, StateEmpty, StateError, btn, headingFont } from '../money/moneyLook';
import { PhoneFooter } from '../phone/PhoneFrame';
import { PhoneRow } from '../settings/PhoneRow';
import { Changes, useCanChange } from '../../plan/PlanContext';

function Pill({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: 'neutral' | 'indigo' }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-semibold',
        tone === 'indigo' ? 'bg-[#e0e7ff] text-[#4338ca]' : 'bg-[#f1f5f9] text-[#334155] dark:bg-slate-800 dark:text-slate-200',
      )}
    >
      {children}
    </span>
  );
}

export function EarningsPolicyList({
  onViewSchedule,
  policies: controlledPolicies,
  onPoliciesChange,
}: {
  onViewSchedule?: (policyId: string) => void;
  policies?: EarningsPolicy[];
  onPoliciesChange?: (policies: EarningsPolicy[]) => void;
}) {
  const phone = useIsMobile();
  const isControlled = controlledPolicies !== undefined;
  const [localPolicies, setLocalPolicies] = useState<EarningsPolicy[]>([]);
  const policies = isControlled ? controlledPolicies! : localPolicies;
  const commitPolicies = (next: EarningsPolicy[]) => {
    if (!isControlled) setLocalPolicies(next);
    onPoliciesChange?.(next);
  };
  const [drivers, setDrivers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState<EarningsPolicy | null>(null);
  const canChange = useCanChange();
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteGuard, setDeleteGuard] = useState<EarningsPolicyDeleteGuardResult | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [actionsFor, setActionsFor] = useState<EarningsPolicy | null>(null);
  const [creatingDefault, setCreatingDefault] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const [pol, drvs] = await Promise.all([earningsPolicyService.getEarningsPolicies(), api.getDrivers().catch(() => [])]);
      commitPolicies(pol || []);
      setDrivers(drvs || []);
    } catch (e) {
      console.error(e);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Throws on failure so the editor stays open with a rose strip. */
  const handleSave = async (policy: EarningsPolicy) => {
    const saved = await earningsPolicyService.saveEarningsPolicy(policy);
    const prev = policies;
    const index = prev.findIndex((p) => p.id === saved.id);
    commitPolicies(
      index >= 0
        ? prev.map((p, i) => (i === index ? saved : saved.isDefault ? { ...p, isDefault: false } : p))
        : [...(saved.isDefault ? prev.map((p) => ({ ...p, isDefault: false })) : prev), saved],
    );
    toast.success('Policy saved');
    setIsEditorOpen(false);
    setEditingPolicy(null);
  };

  const requestDelete = (policyId: string) => {
    setDeleteGuard(evaluateEarningsPolicyDeleteGuard({ policyId, policies, drivers }));
    setDeleteError(null);
    setDeleteId(policyId);
  };

  const closeDeleteDialog = () => {
    if (deleting) return;
    setDeleteId(null);
    setDeleteGuard(null);
    setDeleteError(null);
  };

  const handleDelete = async () => {
    if (!deleteId || !deleteGuard || !deleteGuard.canHardDelete || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await earningsPolicyService.deleteEarningsPolicy(deleteId);
      commitPolicies(policies.filter((p) => p.id !== deleteId));
      toast.success('Policy deleted');
      setDeleteId(null);
      setDeleteGuard(null);
    } catch (e) {
      console.error(e);
      setDeleteError("Couldn't delete this policy. Check your connection and try again.");
    } finally {
      setDeleting(false);
    }
  };

  const handleSetDefault = async (policy: EarningsPolicy) => {
    if (policy.isDefault) return;
    try {
      await earningsPolicyService.saveEarningsPolicy({ ...policy, isDefault: true });
      await loadAll();
      toast.success('Default policy updated');
    } catch (e) {
      console.error(e);
      toast.error("Couldn't change the default policy. Try again.");
    }
  };

  const handleClone = (policy: EarningsPolicy) => {
    const normalized = normalizePolicyVersions(policy);
    const clone: EarningsPolicy = {
      ...createEmptyPolicy(),
      name: `${policy.name} (Copy)`,
      description: policy.description,
      tiers: normalized.tiers.map((t) => ({ ...t, id: crypto.randomUUID() })),
      quotas: { ...normalized.quotas },
      personalAllowance: { ...normalized.personalAllowance, bands: normalized.personalAllowance.bands.map((b) => ({ ...b })) },
      isDefault: false,
      versions: [],
    };
    setEditingPolicy(clone);
    setIsEditorOpen(true);
  };

  const handleCreateDefault = async () => {
    if (creatingDefault) return;
    setCreatingDefault(true);
    try {
      const saved = await earningsPolicyService.saveEarningsPolicy(createDefaultPolicy());
      commitPolicies([saved]);
      toast.success('Default policy created');
    } catch {
      toast.error("Couldn't create the default policy. Try again.");
    } finally {
      setCreatingDefault(false);
    }
  };

  const deletePolicyName = policies.find((p) => p.id === deleteId)?.name || 'this policy';
  const isBlocked = !!deleteGuard && !deleteGuard.canHardDelete;
  const openEditor = (p: EarningsPolicy | null) => {
    setEditingPolicy(p);
    setIsEditorOpen(true);
  };

  const newPolicy = !canChange ? null : (
    <button type="button" className={cn(btn.primary, 'shrink-0 max-sm:w-full')} onClick={() => openEditor(null)} data-testid="new-policy">
      <Plus className="h-4 w-4" aria-hidden />
      New policy
    </button>
  );

  return (
    <div className="space-y-5 max-md:space-y-0 max-md:pb-2">
      <div className="flex flex-col gap-4 max-md:hidden sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-[22px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
            Rules
          </h2>
        </div>
        {!phone ? newPolicy : null}
      </div>
      {phone && newPolicy ? <PhoneFooter>{newPolicy}</PhoneFooter> : null}

      {loading ? (
        <div className="grid grid-cols-1 gap-6 max-md:gap-2.5 xl:grid-cols-2" aria-busy="true">
          <p role="status" className="sr-only">
            Loading policies…
          </p>
          {[0, 1].map((i) => (
            <div key={i} aria-hidden className="h-[360px] animate-pulse rounded-[24px] max-md:h-[92px] max-md:rounded-[20px] bg-white dark:bg-slate-900" />
          ))}
        </div>
      ) : loadFailed ? (
        <StateError title="Couldn't load policies" message="Check your connection and try again." onRetry={() => void loadAll()} />
      ) : policies.length === 0 ? (
        <StateEmpty
          icon="tune"
          title="No earnings policies yet"
          message="Start with the default ladder (Bronze, Silver, Gold, Diamond), then change it to suit your fleet."
          action={!canChange ? undefined :
            <button type="button" className={btn.secondary} onClick={handleCreateDefault} disabled={creatingDefault}>
              <BusyLabel busy={creatingDefault} busyText="Creating…">
                <Plus className="h-4 w-4" aria-hidden />
                Create default policy
              </BusyLabel>
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 max-md:gap-2.5 xl:grid-cols-2">
          {policies.map((policy) => {
            const normalized = normalizePolicyVersions(policy);
            const assigned = driversForPolicy(policy, drivers);
            const versionCount = normalized.versions?.length || 0;
            const canDelete = !policy.isDefault && policies.length > 1;
            if (phone) {
              return (
                <PhoneRow
                  key={policy.id}
                  testId="policy-card"
                  title={<span data-testid="policy-name">{policy.name}</span>}
                  chip={policy.isDefault ? <Pill tone="indigo"><Star className="h-3.5 w-3.5" aria-hidden />Default</Pill> : null}
                  sub={
                    <>
                      <span className="block">{policyFactsLine(policy)}</span>
                      <span className="block">
                        {assigned.length} driver{assigned.length !== 1 ? 's' : ''} · {versionCount} version{versionCount !== 1 ? 's' : ''} · {policy.tiers.length} tier{policy.tiers.length !== 1 ? 's' : ''}
                      </span>
                    </>
                  }
                  label={`${canChange ? 'Edit' : 'Schedule for'} ${policy.name}`}
                  onClick={() => (canChange ? openEditor(policy) : onViewSchedule?.(policy.id))}
                  moreLabel={`More actions for ${policy.name}`}
                  onMore={() => setActionsFor(policy)}
                />
              );
            }
            return (
              <MCard
                key={policy.id}
                data-testid="policy-card"
                className={cn('flex flex-col gap-4', policy.isDefault && '!border-[#c7d2fe] ring-1 ring-[#e0e7ff]')}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[18px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
                        {policy.name}
                      </h3>
                      {policy.isDefault ? (
                        <Pill tone="indigo">
                          <Star className="h-3.5 w-3.5" aria-hidden />
                          Default
                        </Pill>
                      ) : null}
                      <Pill>
                        <Users className="h-3.5 w-3.5" aria-hidden />
                        {assigned.length} driver{assigned.length !== 1 ? 's' : ''}
                      </Pill>
                      <Pill>
                        <CalendarRange className="h-3.5 w-3.5" aria-hidden />
                        {versionCount} version{versionCount !== 1 ? 's' : ''}
                      </Pill>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[14px] text-[#475569] dark:text-slate-400">{policy.description || 'No description provided.'}</p>
                  </div>
                </div>

                <EarningsPolicyCardPreview policy={policy} />


                <div>
                  <p className="mb-1 text-[13px] text-[#475569] dark:text-slate-400">
                    {policy.tiers.length} tier{policy.tiers.length !== 1 ? 's' : ''} configured
                  </p>
                  <ul className="divide-y divide-[#eef0f6] dark:divide-slate-800">
                    {policy.tiers.slice(0, 4).map((t) => (
                      <li key={t.id} className="py-2.5 text-[14px] text-[#0b1026] dark:text-slate-100">
                        {t.name} · {t.sharePercentage}% driver share
                      </li>
                    ))}
                    {policy.tiers.length > 4 && <li className="py-2.5 text-[13px] text-[#64748b]">+{policy.tiers.length - 4} more</li>}
                  </ul>
                </div>

                  <div className="mt-auto flex flex-wrap gap-3 pt-1">
                    <Changes><button type="button" className={btn.secondary} onClick={() => openEditor(policy)} aria-label={`Edit ${policy.name}`}>
                      <Pencil className="h-4 w-4" aria-hidden />
                      Edit
                    </button></Changes>
                    {onViewSchedule ? (
                      <button type="button" className={btn.secondary} onClick={() => onViewSchedule(policy.id)}>
                        <CalendarRange className="h-4 w-4" aria-hidden />
                        Schedule
                      </button>
                    ) : null}
                    <Changes>
                    <button type="button" className={btn.secondary} onClick={() => handleClone(policy)}>
                      <Copy className="h-4 w-4" aria-hidden />
                      Clone
                    </button>
                    {!policy.isDefault ? (
                      <button type="button" className={btn.secondary} onClick={() => handleSetDefault(policy)}>
                        <Star className="h-4 w-4" aria-hidden />
                        Make default
                      </button>
                    ) : null}
                    {canDelete ? (
                      <button type="button" className={btn.danger} onClick={() => requestDelete(policy.id)} aria-label={`Delete ${policy.name}`}>
                        <Trash2 className="h-4 w-4" aria-hidden />
                        Delete
                      </button>
                    ) : null}
                    </Changes>
                  </div>
              </MCard>
            );
          })}
        </div>
      )}

      {actionsFor ? (
        <PhoneActionSheet
          open
          onOpenChange={(o) => !o && setActionsFor(null)}
          title={actionsFor.name}
          actions={[
            ...(onViewSchedule
              ? [{ key: 'schedule', label: 'Schedule', icon: <CalendarRange className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600', onSelect: () => onViewSchedule(actionsFor.id) }]
              : []),
            { key: 'clone', label: 'Clone', icon: <Copy className="h-5 w-5" />, tint: 'bg-sky-100 text-sky-600', onSelect: () => handleClone(actionsFor) },
            ...(!actionsFor.isDefault
              ? [{ key: 'default', label: 'Make default', icon: <Star className="h-5 w-5" />, tint: 'bg-amber-100 text-amber-600', onSelect: () => handleSetDefault(actionsFor) }]
              : []),
            ...(!actionsFor.isDefault && policies.length > 1
              ? [{ key: 'delete', label: 'Delete policy', icon: <Trash2 className="h-5 w-5" />, danger: true, groupStart: true as const, onSelect: () => requestDelete(actionsFor.id) }]
              : []),
          ].filter((a) => canChange || a.key === 'schedule').map((a) => ({
            ...a,
            onSelect: () => {
              setActionsFor(null);
              a.onSelect();
            },
          }))}
        />
      ) : null}

      <EarningsPolicyEditor
        isOpen={isEditorOpen}
        onClose={() => {
          setIsEditorOpen(false);
          setEditingPolicy(null);
        }}
        onSave={handleSave}
        initialData={editingPolicy}
        isCreate={!editingPolicy || !policies.some((p) => p.id === editingPolicy.id)}
      />

      <ConfirmPopup
        open={!!deleteId}
        onOpenChange={(o) => !o && closeDeleteDialog()}
        title={isBlocked ? `Can't delete ${deletePolicyName}` : `Delete ${deletePolicyName}?`}
        confirmLabel={isBlocked ? undefined : 'Delete policy'}
        onConfirm={handleDelete}
        busy={deleting}
        danger
        error={deleteError}
        testId="delete-policy"
      >
        {isBlocked && deleteGuard ? (
          <>
            {deleteGuard.isDefault ? <p>{deletePolicyName} is the default policy. Make another policy the default first.</p> : null}
            {deleteGuard.isLastPolicy ? <p>{deletePolicyName} is your only policy. Every fleet needs at least one.</p> : null}
            {deleteGuard.blockingDrivers.length > 0 ? (
              <div className="rounded-2xl bg-[#fff1f2] p-4 text-[#9f1239]">
                <p className="font-semibold">
                  {deleteGuard.blockingDrivers.length} driver{deleteGuard.blockingDrivers.length !== 1 ? 's are' : ' is'} on {deletePolicyName}&apos;s schedule versions:
                </p>
                <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[14px]">
                  {deleteGuard.blockingDrivers.slice(0, 8).map((d) => (
                    <li key={d.id}>{d.name}</li>
                  ))}
                </ul>
                <p className="mt-2 text-[14px]">Remove drivers from schedule versions first.</p>
              </div>
            ) : null}
          </>
        ) : (
          <p>This permanently deletes {deletePolicyName}. It can&apos;t be undone. Drivers with no version use the Default policy.</p>
        )}
      </ConfirmPopup>
    </div>
  );
}
