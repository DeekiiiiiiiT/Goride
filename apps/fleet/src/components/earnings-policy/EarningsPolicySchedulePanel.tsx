import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarRange, Info, MoreHorizontal, Pencil, Plus, Trash2, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { earningsPolicyService } from '../../services/earningsPolicyService';
import type { EarningsPolicy, EarningsPolicyDriverAssignment, EarningsPolicyVersion } from '../../types/earningsPolicy';
import { EarningsPolicyVersionEditor } from './EarningsPolicyVersionEditor';
import { EarningsPolicyAssignmentEditor } from './EarningsPolicyAssignmentEditor';
import { EarningsPolicyCardPreview, policyFactsLine } from './EarningsPolicyCardPreview';
import {
  assignmentWindowLabel,
  mondayYmdForDate,
  normalizePolicyVersions,
  removeDriverAssignment,
  removePolicyVersion,
  resolveVersionForWeek,
} from '../../utils/earningsPolicyVersion';
import { driversForPolicy } from '../../utils/earningsPolicyAssignment';
import { api } from '../../services/api';
import { useFleetTimezone } from '../../utils/timezoneDisplay';
import { cn } from '../ui/utils';
import { useIsMobile } from '../ui/use-mobile';
import { PhoneActionSheet } from '../drivers/look/PhoneActionSheet';
import {
  ConfirmPopup,
  DriverAvatar,
  MCard,
  MChip,
  Panel,
  PlateBox,
  StateEmpty,
  StateError,
  StateLoading,
  btn,
  headingFont,
} from '../money/moneyLook';
import { PhoneFixed, PhoneFooter } from '../phone/PhoneFrame';
import { PhoneRow } from '../settings/PhoneRow';

function driverDisplayName(d: any): string {
  return d?.name || [d?.firstName, d?.lastName].filter(Boolean).join(' ') || 'Driver';
}

function plateForDriver(vehicles: any[], driverId?: string): string {
  if (!driverId) return '';
  const v = vehicles.find((x: any) => x.currentDriverId === driverId);
  return v?.licensePlate || v?.plate || '';
}

function versionDisplayName(ver: EarningsPolicyVersion): string {
  if (ver.name?.trim()) return ver.name.trim();
  try {
    return `Version · ${new Date(ver.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  } catch {
    return 'Version';
  }
}

const iconBtn =
  'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800';

export function EarningsPolicySchedulePanel({
  initialPolicyId,
  policies: controlledPolicies,
  onPoliciesChange,
  onSelectPolicy,
}: {
  initialPolicyId?: string | null;
  policies?: EarningsPolicy[];
  onPoliciesChange?: (policies: EarningsPolicy[]) => void;
  /** Lets the page keep ?policy= in the address. */
  onSelectPolicy?: (policyId: string) => void;
}) {
  const phone = useIsMobile();
  const fleetTz = useFleetTimezone();
  const isControlled = controlledPolicies !== undefined;
  const [localPolicies, setLocalPolicies] = useState<EarningsPolicy[]>([]);
  const policies = isControlled ? controlledPolicies! : localPolicies;
  const commitPolicies = (next: EarningsPolicy[]) => {
    if (!isControlled) setLocalPolicies(next);
    onPoliciesChange?.(next);
  };
  const [drivers, setDrivers] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedId, setSelectedIdState] = useState<string | null>(initialPolicyId || null);
  const [versionEditorOpen, setVersionEditorOpen] = useState(false);
  const [editingVersion, setEditingVersion] = useState<EarningsPolicyVersion | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignVersion, setAssignVersion] = useState<EarningsPolicyVersion | null>(null);
  const [editingAssignment, setEditingAssignment] = useState<EarningsPolicyDriverAssignment | null>(null);
  const [versionToDelete, setVersionToDelete] = useState<EarningsPolicyVersion | null>(null);
  const [deletingVersion, setDeletingVersion] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [assignmentToRemove, setAssignmentToRemove] = useState<{ version: EarningsPolicyVersion; assignment: EarningsPolicyDriverAssignment } | null>(null);
  const [removingAssignment, setRemovingAssignment] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [versionMenu, setVersionMenu] = useState<EarningsPolicyVersion | null>(null);
  /** Phone: the version whose drivers show; none picked yet = the newest. */
  const [openVersion, setOpenVersion] = useState<string | null>(null);
  const policyRow = useRef<HTMLDivElement>(null);
  const [driverMenu, setDriverMenu] = useState<{ version: EarningsPolicyVersion; assignment: EarningsPolicyDriverAssignment; name: string } | null>(null);

  const setSelectedId = (id: string) => {
    setSelectedIdState(id);
    onSelectPolicy?.(id);
  };

  const loadAll = async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const [pol, drvs, vehs] = await Promise.all([
        earningsPolicyService.getEarningsPolicies(),
        api.getDrivers().catch(() => []),
        api.getVehicles().catch(() => []),
      ]);
      commitPolicies(pol || []);
      setDrivers(drvs || []);
      setVehicles(vehs || []);
      setSelectedIdState((prev) => {
        if (initialPolicyId && (pol || []).some((p: EarningsPolicy) => p.id === initialPolicyId)) return initialPolicyId;
        if (prev && (pol || []).some((p: EarningsPolicy) => p.id === prev)) return prev;
        return pol?.[0]?.id || null;
      });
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

  useEffect(() => {
    if (initialPolicyId) setSelectedIdState(initialPolicyId);
  }, [initialPolicyId]);

  useEffect(() => {
    policyRow.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [selectedId, loading]);

  const selected = useMemo(() => policies.find((p) => p.id === selectedId) || null, [policies, selectedId]);
  const normalized = useMemo(() => (selected ? normalizePolicyVersions(selected) : null), [selected]);
  const thisMonday = useMemo(() => mondayYmdForDate(new Date(), fleetTz || undefined), [fleetTz]);
  const currentVersionId = useMemo(
    () => (normalized ? resolveVersionForWeek(normalized, thisMonday)?.id || null : null),
    [normalized, thisMonday],
  );
  const versionsNewestFirst = useMemo(() => [...(normalized?.versions || [])].reverse(), [normalized]);

  /** Throws so the open pop-up can show its own error and keep what was typed. */
  const handleSave = async (policy: EarningsPolicy, successMsg: string) => {
    const saved = await earningsPolicyService.saveEarningsPolicy(policy);
    const idx = policies.findIndex((p) => p.id === saved.id);
    commitPolicies(idx >= 0 ? policies.map((p, i) => (i === idx ? saved : p)) : [...policies, saved]);
    setSelectedIdState(saved.id);
    toast.success(successMsg);
    setVersionEditorOpen(false);
    setEditingVersion(null);
    setAssignOpen(false);
    setAssignVersion(null);
    setEditingAssignment(null);
  };

  const canDeleteVersion = versionsNewestFirst.length > 1;

  const confirmDeleteVersion = async () => {
    if (!selected || !versionToDelete || deletingVersion) return;
    setDeletingVersion(true);
    setDeleteError(null);
    try {
      const next = removePolicyVersion(selected, versionToDelete.id);
      const saved = await earningsPolicyService.saveEarningsPolicy(next);
      commitPolicies(policies.map((p) => (p.id === saved.id ? saved : p)));
      toast.success('Version deleted');
      setVersionToDelete(null);
    } catch (e) {
      console.error(e);
      setDeleteError("Couldn't delete this version. Check your connection and try again.");
    } finally {
      setDeletingVersion(false);
    }
  };

  const confirmRemoveAssignment = async () => {
    if (!selected || !assignmentToRemove || removingAssignment) return;
    setRemovingAssignment(true);
    setRemoveError(null);
    try {
      const next = removeDriverAssignment({
        policy: selected,
        versionId: assignmentToRemove.version.id,
        driverId: assignmentToRemove.assignment.driverId,
      });
      const saved = await earningsPolicyService.saveEarningsPolicy(next);
      commitPolicies(policies.map((p) => (p.id === saved.id ? saved : p)));
      toast.success('Driver removed');
      setAssignmentToRemove(null);
    } catch (e) {
      console.error(e);
      setRemoveError("Couldn't remove this driver. Check your connection and try again.");
    } finally {
      setRemovingAssignment(false);
    }
  };

  const openAddVersion = () => {
    setEditingVersion(null);
    setVersionEditorOpen(true);
  };
  const openRenameVersion = (ver: EarningsPolicyVersion) => {
    setEditingVersion(ver);
    setVersionEditorOpen(true);
  };
  const openAssign = (ver: EarningsPolicyVersion, assignment?: EarningsPolicyDriverAssignment) => {
    setAssignVersion(ver);
    setEditingAssignment(assignment || null);
    setAssignOpen(true);
  };
  const requestDeleteVersion = (ver: EarningsPolicyVersion) => {
    setDeleteError(null);
    setVersionToDelete(ver);
  };
  const requestRemove = (version: EarningsPolicyVersion, assignment: EarningsPolicyDriverAssignment) => {
    setRemoveError(null);
    setAssignmentToRemove({ version, assignment });
  };

  const howScheduleWorks = phone ? null : (
    <Panel className="flex gap-3 p-4">
      <Info className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" aria-hidden />
      <div>
        <p className="text-[15px] font-semibold text-[#0F172A] dark:text-slate-100">How schedule works</p>
        <p className="mt-1 text-[14px] leading-[21px] text-[#475569] dark:text-slate-300">
          A version freezes the Rules (tiers, quotas, personal allowance). Each driver has their own start Monday on a version, so you
          can add someone later on the same plan without a new version. Changed the rules? Add a new version and move drivers onto it.
          Drivers with no version use Default.
        </p>
      </div>
    </Panel>
  );

  if (loading) {
    return (
      <div className="space-y-4" data-testid="schedule-panel">
        {howScheduleWorks}
        <StateLoading label="Loading schedule…" />
      </div>
    );
  }

  if (loadFailed) {
    return (
      <div className="space-y-4" data-testid="schedule-panel">
        {howScheduleWorks}
        <StateError title="Couldn't load the schedule" message="Check your connection and try again." onRetry={loadAll} />
      </div>
    );
  }

  if (policies.length === 0) {
    return (
      <div className="space-y-4" data-testid="schedule-panel">
        {howScheduleWorks}
        <StateEmpty icon="calendar_month" title="No policies yet" message="Create a policy on the Rules tab first, then manage its schedule here." />
      </div>
    );
  }

  const policyPicker = phone ? (
    policies.length > 1 ? (
    <PhoneFixed order={5}>
    <div ref={policyRow} className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]" role="tablist" aria-label="Policies">
      {policies.map((p) => (
        <button
          key={p.id}
          type="button"
          role="tab"
          aria-selected={selectedId === p.id}
          onClick={() => setSelectedId(p.id)}
          className={cn(
            'min-h-12 shrink-0 rounded-full px-4 text-[14px] font-semibold',
            selectedId === p.id ? 'bg-indigo-600 text-white' : 'bg-white text-[#334155] ring-1 ring-[#E2E8F0] dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700',
          )}
          data-testid="schedule-policy"
        >
          {p.name}
          {p.isDefault && p.name.trim().toLowerCase() !== 'default' ? ' · Default' : ''}
        </button>
      ))}
    </div>
    </PhoneFixed>
    ) : null
  ) : (
    <div className="space-y-2" role="tablist" aria-label="Policies">
      <p className="mb-2 px-1 text-[14px] font-semibold text-[#475569] dark:text-slate-400">Policies</p>
      {policies.map((p) => {
        const n = normalizePolicyVersions(p);
        const count = n.versions?.length || 0;
        const nDrivers = driversForPolicy(p, drivers).length;
        const on = selectedId === p.id;
        return (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => setSelectedId(p.id)}
            className={cn(
              'w-full rounded-2xl border px-4 py-3 text-left transition-colors',
              on
                ? 'border-indigo-300 bg-indigo-50 ring-1 ring-indigo-200 dark:border-indigo-700 dark:bg-indigo-950/40 dark:ring-indigo-800'
                : 'border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800',
            )}
            data-testid="schedule-policy"
          >
            <span className="flex items-center gap-2">
              <span className="truncate text-[15px] font-semibold text-[#0F172A] dark:text-slate-100">{p.name}</span>
              {p.isDefault ? <MChip tone="indigo">Default</MChip> : null}
            </span>
            <span className="mt-0.5 block text-[13px] text-[#64748B] dark:text-slate-400">
              {count} version{count !== 1 ? 's' : ''} · {nDrivers} driver{nDrivers !== 1 ? 's' : ''}
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-4 max-md:space-y-0 max-md:pb-2" data-testid="schedule-panel">
      {howScheduleWorks}

      <div className="grid grid-cols-1 gap-4 max-md:block lg:grid-cols-[260px_1fr]">
        {policyPicker}

        <div className="min-w-0 space-y-4 max-md:space-y-0">
          {selected && normalized ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 max-md:empty:hidden">
                {!phone ? <div className="flex min-w-0 items-center gap-3">
                  <span aria-hidden className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]">
                    <CalendarRange className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="truncate text-[20px] font-bold text-[#0F172A] dark:text-slate-50" style={headingFont}>
                      {selected.name}
                    </h3>
                    <p className="text-[14px] text-[#64748B] dark:text-slate-400">Frozen versions · each driver has their own start Monday</p>
                  </div>
                </div> : null}
                <PhoneFooter>
                <button type="button" onClick={openAddVersion} className={cn(btn.primary, phone && 'w-full')} data-testid="add-version">
                  <Plus className="h-4 w-4" aria-hidden />
                  Add version
                </button>
                </PhoneFooter>
              </div>

              {versionsNewestFirst.length === 0 ? (
                <StateEmpty icon="layers" title="No versions yet" message="Add a version to freeze the Rules, then assign drivers." />
              ) : (
                <div className="space-y-4 max-md:space-y-2.5">
                  {versionsNewestFirst.map((ver, at) => {
                    const isCurrent = ver.id === currentVersionId;
                    const assignments = ver.assignments || [];
                    const vName = versionDisplayName(ver);
                    if (phone) {
                      const open = openVersion ? openVersion === ver.id : at === 0;
                      return (
                        <PhoneRow
                          key={ver.id}
                          testId="version-card"
                          title={vName}
                          chip={isCurrent ? <MChip tone="emerald">Current</MChip> : null}
                          sub={
                            <>
                              <span className="block">{policyFactsLine({ tiers: ver.tiers, quotas: ver.quotas, personalAllowance: ver.personalAllowance })}</span>
                              <span className="block">{assignments.length} driver{assignments.length !== 1 ? 's' : ''}</span>
                            </>
                          }
                          expanded={open}
                          onClick={() => setOpenVersion(open ? 'none' : ver.id)}
                          moreLabel={`More for ${vName}`}
                          onMore={() => setVersionMenu(ver)}
                        >
                          {open ? (
                            <div className="px-4 pb-3">
                              {assignments.length ? (
                                <ul className="mb-3 divide-y divide-[#eef0f6] border-t border-[#eef0f6]">
                                  {assignments.map((a) => {
                                    const d = drivers.find((x) => x.id === a.driverId);
                                    const name = d ? driverDisplayName(d) : 'Driver no longer in your fleet';
                                    return (
                                      <li key={a.driverId} className="flex min-h-[60px] items-center gap-3 py-1.5" data-testid="assignment-row">
                                        <DriverAvatar id={a.driverId} name={name} size={36} />
                                        <div className="min-w-0 flex-1">
                                          <p className="truncate text-[15px] font-semibold text-[#0b1026]">{name}</p>
                                          <p className="text-[13px] text-[#475569]">{assignmentWindowLabel(a)}</p>
                                        </div>
                                        <button type="button" className={cn(iconBtn, '-mr-3 !h-12 !w-12')} aria-label={`More for ${name}`} onClick={() => setDriverMenu({ version: ver, assignment: a, name })}>
                                          <MoreHorizontal className="h-5 w-5" />
                                        </button>
                                      </li>
                                    );
                                  })}
                                </ul>
                              ) : null}
                              <button type="button" className={cn(btn.secondary, 'w-full')} onClick={() => openAssign(ver)} data-testid="assign-driver">
                                <UserPlus className="h-4 w-4" aria-hidden />
                                Assign driver
                              </button>
                            </div>
                          ) : null}
                        </PhoneRow>
                      );
                    }
                    return (
                      <MCard key={ver.id} className={cn(isCurrent && 'ring-2 ring-indigo-200 dark:ring-indigo-800')} data-testid="version-card">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-[17px] font-bold text-[#0F172A] dark:text-slate-50" style={headingFont}>
                                {vName}
                              </h4>
                              {isCurrent ? <MChip tone="emerald">Current</MChip> : null}
                            </div>
                            <p className="text-[13px] text-[#64748B] dark:text-slate-400">Frozen copy of the Rules. Assign drivers below.</p>
                          </div>
                            <div className="flex shrink-0 gap-1">
                              <button type="button" className={iconBtn} aria-label={`Rename ${vName}`} title="Rename version" onClick={() => openRenameVersion(ver)}>
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                className={cn(iconBtn, 'text-rose-600 hover:bg-rose-50 dark:text-rose-400')}
                                aria-label={`Delete ${vName}`}
                                title={canDeleteVersion ? 'Delete this version' : 'A policy must keep at least one version'}
                                disabled={!canDeleteVersion}
                                onClick={() => requestDeleteVersion(ver)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                        </div>

                        <div className="mt-4">
                          <EarningsPolicyCardPreview
                            policy={{ ...selected, tiers: ver.tiers, quotas: ver.quotas, personalAllowance: ver.personalAllowance }}
                            compact
                          />
                        </div>

                        <div className="mt-4">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <p className="flex items-center gap-1.5 text-[14px] font-semibold text-[#475569] dark:text-slate-400">
                              <Users className="h-4 w-4" aria-hidden />
                              Drivers ({assignments.length})
                            </p>
                            <button type="button" className={btn.secondary} onClick={() => openAssign(ver)} data-testid="assign-driver">
                              <UserPlus className="h-4 w-4" aria-hidden />
                              Assign driver
                            </button>
                          </div>
                          {assignments.length === 0 ? (
                            <p className="rounded-2xl border border-dashed border-[#E2E8F0] p-4 text-[14px] text-[#64748B] dark:border-slate-700 dark:text-slate-400">
                              No drivers yet. Assign one with their own start Monday.
                            </p>
                          ) : (
                            <ul className="divide-y divide-[#F1F5F9] rounded-2xl border border-[#E2E8F0] dark:divide-slate-800 dark:border-slate-700">
                              {assignments.map((a) => {
                                const d = drivers.find((x) => x.id === a.driverId);
                                const name = d ? driverDisplayName(d) : 'Driver no longer in your fleet';
                                const plate = plateForDriver(vehicles, a.driverId);
                                return (
                                  <li key={a.driverId} className="flex items-center gap-3 px-3 py-2" data-testid="assignment-row">
                                    <DriverAvatar id={a.driverId} name={name} size={36} />
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate text-[15px] font-medium text-[#0F172A] dark:text-slate-100">{name}</p>
                                      <p className="text-[13px] text-[#64748B] dark:text-slate-400">{assignmentWindowLabel(a)}</p>
                                    </div>
                                    {plate ? <PlateBox plate={plate} /> : null}
                                        <button type="button" className={iconBtn} aria-label={`Edit period for ${name}`} title="Edit period" onClick={() => openAssign(ver, a)}>
                                          <Pencil className="h-4 w-4" />
                                        </button>
                                        <button
                                          type="button"
                                          className={cn(iconBtn, 'text-rose-600 hover:bg-rose-50 dark:text-rose-400')}
                                          aria-label={`Remove ${name} from ${vName}`}
                                          title="Remove"
                                          onClick={() => requestRemove(ver, a)}
                                        >
                                          <Trash2 className="h-4 w-4" />
                                        </button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      </MCard>
                    );
                  })}
                </div>
              )}

              <EarningsPolicyVersionEditor
                isOpen={versionEditorOpen}
                onClose={() => {
                  setVersionEditorOpen(false);
                  setEditingVersion(null);
                }}
                onSave={(p) => handleSave(p, editingVersion ? 'Version updated' : 'Version added')}
                policy={selected}
                editingVersion={editingVersion}
              />

              {assignVersion ? (
                <EarningsPolicyAssignmentEditor
                  isOpen={assignOpen}
                  onClose={() => {
                    setAssignOpen(false);
                    setAssignVersion(null);
                    setEditingAssignment(null);
                  }}
                  onSave={(p) => handleSave(p, editingAssignment ? 'Assignment updated' : 'Driver assigned')}
                  policy={selected}
                  allPolicies={policies}
                  version={assignVersion}
                  editingAssignment={editingAssignment}
                  drivers={drivers}
                  vehicles={vehicles}
                />
              ) : null}

              <ConfirmPopup
                open={!!versionToDelete}
                onOpenChange={(o) => !o && !deletingVersion && setVersionToDelete(null)}
                title="Delete this version?"
                confirmLabel="Delete version"
                danger
                busy={deletingVersion}
                error={deleteError}
                onConfirm={confirmDeleteVersion}
                testId="delete-version"
              >
                Removes <span className="font-semibold">{versionToDelete ? versionDisplayName(versionToDelete) : ''}</span> from {selected.name}. Drivers on it go
                back to Default unless they're on another version.
              </ConfirmPopup>

              <ConfirmPopup
                open={!!assignmentToRemove}
                onOpenChange={(o) => !o && !removingAssignment && setAssignmentToRemove(null)}
                title="Remove this driver?"
                confirmLabel="Remove driver"
                danger
                busy={removingAssignment}
                error={removeError}
                onConfirm={confirmRemoveAssignment}
                testId="remove-assignment"
              >
                They go back to Default for the weeks this assignment covered.
              </ConfirmPopup>

              {versionMenu ? (
                <PhoneActionSheet
                  open
                  onOpenChange={(o) => !o && setVersionMenu(null)}
                  title={versionDisplayName(versionMenu)}
                  actions={[
                    { key: 'assign', label: 'Assign driver', icon: <UserPlus className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600', onSelect: () => openAssign(versionMenu) },
                    { key: 'rename', label: 'Rename version', icon: <Pencil className="h-5 w-5" />, tint: 'bg-sky-100 text-sky-600', onSelect: () => openRenameVersion(versionMenu) },
                    ...(canDeleteVersion
                      ? [{ key: 'delete', label: 'Delete version', icon: <Trash2 className="h-5 w-5" />, danger: true, groupStart: true as const, onSelect: () => requestDeleteVersion(versionMenu) }]
                      : []),
                  ]}
                />
              ) : null}

              {driverMenu ? (
                <PhoneActionSheet
                  open
                  onOpenChange={(o) => !o && setDriverMenu(null)}
                  title={driverMenu.name}
                  description={assignmentWindowLabel(driverMenu.assignment)}
                  actions={[
                    { key: 'edit', label: 'Edit period', icon: <Pencil className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600', onSelect: () => openAssign(driverMenu.version, driverMenu.assignment) },
                    { key: 'remove', label: 'Remove driver', icon: <Trash2 className="h-5 w-5" />, danger: true, groupStart: true, onSelect: () => requestRemove(driverMenu.version, driverMenu.assignment) },
                  ]}
                />
              ) : null}
            </>
          ) : (
            <StateEmpty icon="touch_app" title="Pick a policy" message="Choose a policy to see its versions and drivers." />
          )}
        </div>
      </div>
    </div>
  );
}
