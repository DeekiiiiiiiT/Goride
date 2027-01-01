import React, { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { Badge } from "../ui/badge";
import { Plus, Trash2, Edit2, Star, AlertTriangle, Users, Copy, CalendarRange } from 'lucide-react';
import { ListSkeleton } from '../ui/LoadingSkeletons';
import { toast } from 'sonner';
import { fuelService } from '../../services/fuelService';
import { api } from '../../services/api';
import { FuelScenario, FuelRule, FuelEntry, FinalizedFuelReport } from '../../types/fuel';
import { ScenarioEditor } from './ScenarioEditor';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import {
  SAMPLE_WEEK_COSTS,
  splitAllCategoryCosts,
  sumSplitTotals,
} from '../../utils/fuelCoverageSplit';
import { MoreHorizontal } from 'lucide-react';
import { PhoneAlert, PhoneFooter, PhoneHelp, usePhoneFrame } from '../phone/PhoneFrame';
import { MoneyDialog, btn } from '../money/moneyLook';
import { PhoneActionSheet } from '../drivers/look/PhoneActionSheet';
import { NumberRows, PhoneRows } from '../trips/analytics/phoneAnalytics';
import { brainLines, versionCards } from '../../utils/fuelPolicyRulesModel';
import { orphanDrivers, driversForPolicy } from '../../utils/fuelPolicyAssignment';
import { activeScheduleCharges, normalizeScenarioVersions } from '../../utils/fuelPolicyVersion';
import { runFuelPolicyDriverCutoverOnce, runFuelPolicyVersionDriverCutoverOnce } from '../../utils/fuelPolicyCutover';
import {
  evaluateFuelPolicyDeleteGuard,
  type FuelPolicyDeleteGuardResult,
} from '../../utils/fuelPolicyDeleteGuard';
import { generateFuelWeekOptions, trailingDaysWindow, FUEL_ALERTS_TRAILING_DAYS } from '../../utils/fuelWeekPeriod';
import { useFleetTimezone } from '../../utils/timezoneDisplay';
import { useFuelServiceLine } from '../../contexts/FuelServiceLineContext';
import {
  buildLineOverrideScenario,
  listLineOverridesForParent,
  resolvePoliciesForLens,
  type FuelPolicyServiceLine,
  type ResolvedFuelPolicyRow,
} from '../../utils/fuelScenarioServiceLine';
import { fuelServiceLineUiLabel } from '../../utils/vocabulary';
import { weekCloseApi } from '../../services/weekCloseApi';
import { mondayYmdForDate } from '../../utils/fuelPolicyVersion';
import { fleetYmd } from '../../utils/fuelChecksModel';
import { splitRows, unusedSplits, type BrainPolicy } from '../../utils/fuelPolicyRulesModel';
import { VersionScheduleEditor } from './VersionScheduleEditor';
import {
  AddFuelVersionDialog,
  HowRoamSortsKm,
  PhoneSplitRows,
  PolicySplitRows,
  PolicyVersionsSection,
  UnusedSplitNotice,
} from './FuelPolicyVersions';
import type { FuelScenarioVersion } from '../../types/fuel';
import { Changes, useCanChange } from '../../plan/PlanContext';

function vehiclePlate(v: any): string {
  return v.licensePlate || v.plate || v.name || v.id?.slice(0, 8) || 'Vehicle';
}

function driverDisplayName(d: any): string {
  return d?.name || [d?.firstName, d?.lastName].filter(Boolean).join(' ') || 'Driver';
}

export function ScenarioList({
  onViewSchedule,
  scenarios: controlledScenarios,
  onScenariosChange,
}: {
  /** Switch parent to Schedule tab for this policy id. */
  onViewSchedule?: (policyId: string) => void;
  /** When provided, parent owns scenario list (Config ↔ Recon sync). */
  scenarios?: FuelScenario[];
  onScenariosChange?: (scenarios: FuelScenario[]) => void;
}) {
    const queryClient = useQueryClient();
    const phone = usePhoneFrame() !== null;
    const [openId, setOpenId] = useState<string | null>(null);
    const [menuId, setMenuId] = useState<string | null>(null);
    const fleetTz = useFleetTimezone();
    const { showTabs, line } = useFuelServiceLine();
    const policyLens = showTabs
      ? line === 'delivery'
        ? 'rush_delivery'
        : line === 'rideshare'
          ? 'rideshare'
          : 'all'
      : 'all';
    const isControlled = controlledScenarios !== undefined;
    const [localScenarios, setLocalScenarios] = useState<FuelScenario[]>([]);
    const scenarios = isControlled ? controlledScenarios! : localScenarios;
    const commitScenarios = (next: FuelScenario[]) => {
      if (!isControlled) setLocalScenarios(next);
      onScenariosChange?.(next);
    };
    const [vehicles, setVehicles] = useState<any[]>([]);
    const [drivers, setDrivers] = useState<any[]>([]);
    const [fuelEntries, setFuelEntries] = useState<FuelEntry[]>([]);
    const [finalizedReports, setFinalizedReports] = useState<FinalizedFuelReport[]>([]);
    const [loading, setLoading] = useState(true);
    const [isEditorOpen, setIsEditorOpen] = useState(false);
    const [editingScenario, setEditingScenario] = useState<FuelScenario | null>(null);
    const canChange = useCanChange();
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [deleteGuard, setDeleteGuard] = useState<FuelPolicyDeleteGuardResult | null>(null);
    // Part J screens 15, 16: versions on the Rules tab.
    const [frozenMondays, setFrozenMondays] = useState<string[]>([]);
    const [brainPolicy, setBrainPolicy] = useState<BrainPolicy | null>(null);
    const [addVersionFor, setAddVersionFor] = useState<FuelScenario | null>(null);
    const [editVersion, setEditVersion] = useState<{ scenario: FuelScenario; version: FuelScenarioVersion } | null>(null);
    const thisMonday = useMemo(() => mondayYmdForDate(new Date(), fleetTz || undefined), [fleetTz]);
    const todayYmd = fleetYmd(new Date().toISOString());
    const versionWeekOptions = useMemo(() => {
      const out: string[] = [];
      const base = Date.parse(`${thisMonday}T12:00:00Z`);
      for (let w = -8; w <= 16; w++) out.push(new Date(base + w * 7 * 86_400_000).toISOString().slice(0, 10));
      return out;
    }, [thisMonday]);

    useEffect(() => {
      const year = Number(thisMonday.slice(0, 4)) || new Date().getFullYear();
      void Promise.all([
        weekCloseApi.listClosed(year - 1).catch(() => []),
        weekCloseApi.listClosed(year).catch(() => []),
      ]).then(([prior, current]) => {
        const keys = [...prior, ...current].map((w) => String(w.weekKey || '').slice(0, 10)).filter(Boolean);
        setFrozenMondays([...new Set(keys)]);
      });
      void api.getFuelBrainPolicy().then((r) => setBrainPolicy(r.policy)).catch(() => setBrainPolicy(null));
    }, [thisMonday]);

    /** Save from a version dialog: keeps the dialog open (throws) when the server refuses. */
    const saveVersionChange = async (next: FuelScenario) => {
      try {
        const saved = await fuelService.saveFuelScenario(next);
        commitScenarios(scenarios.map((s) => (s.id === saved.id ? saved : s)));
        toast.success('Version saved');
      } catch (e: any) {
        toast.error(e?.message || 'Failed to save version');
        throw e;
      }
    };

    const weekOptions = useMemo(
      () => generateFuelWeekOptions(16, fleetTz || undefined),
      [fleetTz],
    );

    const loadAll = async () => {
        setLoading(true);
        try {
            await runFuelPolicyDriverCutoverOnce().catch(() => 0);
            await runFuelPolicyVersionDriverCutoverOnce().catch(() => 0);
            const [scen, vehs, drvs, logs, finalized] = await Promise.all([
                fuelService.getFuelScenarios(),
                api.getVehicles().catch(() => []),
                api.getDrivers().catch(() => []),
                fuelService.getFuelEntries({ ...trailingDaysWindow(FUEL_ALERTS_TRAILING_DAYS), limit: 500 }).catch(() => []),
                api.getFinalizedReports().catch(() => []),
            ]);
            commitScenarios(scen);
            setVehicles(vehs || []);
            setDrivers(drvs || []);
            setFuelEntries(Array.isArray(logs) ? logs : []);
            setFinalizedReports(Array.isArray(finalized) ? finalized : []);
        } catch (e) {
            console.error(e);
            toast.error("Failed to load fuel policies");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadAll();
    }, []);

    const plateForDriver = (driverId?: string | null) => {
        if (!driverId) return 'No vehicle';
        const v = vehicles.find((x: any) => x.currentDriverId === driverId);
        return v ? vehiclePlate(v) : 'No vehicle';
    };

    const orphans = useMemo(() => orphanDrivers(drivers, scenarios), [drivers, scenarios]);

    const policyRows: ResolvedFuelPolicyRow[] = useMemo(
      () => resolvePoliciesForLens(scenarios, policyLens),
      [scenarios, policyLens],
    );

    const handleCustomizeForLine = async (parent: FuelScenario, lineKey: FuelPolicyServiceLine) => {
      const existing = scenarios.find(
        (s) => s.overridesOfId === parent.id && s.serviceLine === lineKey,
      );
      if (existing) {
        setEditingScenario(existing);
        setIsEditorOpen(true);
        return;
      }
      const override = buildLineOverrideScenario(parent, lineKey, crypto.randomUUID());
      try {
        const saved = await fuelService.saveFuelScenario(override);
        commitScenarios([...scenarios, saved]);
        setEditingScenario(saved);
        setIsEditorOpen(true);
        toast.success(`Created ${fuelServiceLineUiLabel(lineKey)} override`);
      } catch (e: any) {
        toast.error(e?.message || 'Failed to create line override');
      }
    };

    const handleRevertOverride = async (overrideId: string) => {
      try {
        await fuelService.deleteFuelScenario(overrideId);
        commitScenarios(scenarios.filter((s) => s.id !== overrideId));
        toast.success('Reverted to org default');
      } catch (e: any) {
        toast.error(e?.message || 'Failed to revert override');
      }
    };

    const handleSave = async (scenario: FuelScenario) => {
        try {
            const saved = await fuelService.saveFuelScenario(scenario);
            commitScenarios((() => {
                const prev = scenarios;
                const index = prev.findIndex(s => s.id === saved.id);
                if (index >= 0) {
                    return prev.map((s, i) => i === index ? saved : (saved.isDefault ? { ...s, isDefault: false } : s));
                }
                return [...(saved.isDefault ? prev.map(s => ({ ...s, isDefault: false })) : prev), saved];
            })());
            if (unusedSplits(saved).length > 0) toast.warning("Saved, but not charged yet. Open the policy to start it.");
            else toast.success("Policy saved");
            setIsEditorOpen(false);
            setEditingScenario(null);
        } catch (e: any) {
            console.error(e);
            toast.error(e?.message || "Failed to save policy");
        }
    };

    const requestDelete = (policyId: string) => {
        const guard = evaluateFuelPolicyDeleteGuard({
            policyId,
            scenarios,
            drivers,
            fuelEntries,
            finalizedReports,
            weekOptions,
            timezone: fleetTz || undefined,
        });
        setDeleteGuard(guard);
        setDeleteId(policyId);
    };

    const closeDeleteDialog = () => {
        setDeleteId(null);
        setDeleteGuard(null);
    };

    const handleDelete = async () => {
        if (!deleteId || !deleteGuard) return;
        if (!deleteGuard.canHardDelete) return;

        try {
            await fuelService.deleteFuelScenario(deleteId);
            commitScenarios(scenarios.filter(s => s.id !== deleteId));
            await queryClient.invalidateQueries({ queryKey: ['drivers'] });
            toast.success("Policy deleted");
        } catch (e: any) {
            console.error(e);
            toast.error(e?.message || "Failed to delete policy");
        } finally {
            closeDeleteDialog();
        }
    };

    const handleSetDefault = async (scenario: FuelScenario) => {
        if (scenario.isDefault) return;
        try {
            await fuelService.saveFuelScenario({ ...scenario, isDefault: true });
            await loadAll();
            toast.success("Default policy updated");
        } catch (e) {
            console.error(e);
            toast.error("Failed to update default");
        }
    };

    const handleClone = (scenario: FuelScenario) => {
        const normalized = normalizeScenarioVersions(scenario);
        const fuelRule = normalized.rules.find((r) => r.category === 'Fuel');
        const clone: FuelScenario = {
            id: crypto.randomUUID(),
            name: `${scenario.name} (Copy)`,
            description: scenario.description,
            isDefault: false,
            rules: fuelRule
                ? [{ ...fuelRule, id: crypto.randomUUID() }]
                : [],
            versions: undefined,
        };
        setEditingScenario(clone);
        setIsEditorOpen(true);
    };

    const clearOrphan = async (driverId: string) => {
        const d = drivers.find((x) => x.id === driverId);
        if (!d) return;
        try {
            await api.saveDriver({ ...d, fuelScenarioId: undefined });
            setDrivers((prev) => prev.map((x) => (x.id === driverId ? { ...x, fuelScenarioId: undefined } : x)));
            await queryClient.invalidateQueries({ queryKey: ['drivers'] });
            toast.success('Legacy assignment cleared — driver uses Default until placed on a Schedule version');
        } catch (e: any) {
            toast.error(e?.message || 'Failed to clear assignment');
        }
    };

    const examplePreview = (rule: FuelRule | undefined) => {
        const split = splitAllCategoryCosts(SAMPLE_WEEK_COSTS, rule);
        return sumSplitTotals(split);
    };

    const deletePolicyName = scenarios.find((s) => s.id === deleteId)?.name || 'this policy';
    const isBlocked = deleteGuard && !deleteGuard.canHardDelete;
    const isWarnOnly = deleteGuard?.warnOnly;

    // While loading: heading + New Policy stay; placeholder cards where the policy list goes
    // (driver counts on each card come from the same load, so cards wait for it).
    const firstLoad = loading;

    const phoneList = () => {
        const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
        const nameOf = (row: ResolvedFuelPolicyRow) => (row.kind === 'inherited' ? row.parent.name : row.scenario.name);
        const opened = policyRows.find((r) => r.scenario.id === openId) || null;
        const menu = policyRows.find((r) => r.scenario.id === menuId) || null;
        const edit = (s: FuelScenario) => { setOpenId(null); setEditingScenario(s); setIsEditorOpen(true); };
        const editLabel = (row: ResolvedFuelPolicyRow) => (row.kind === 'inherited' && policyLens !== 'all' ? `Customize for ${fuelServiceLineUiLabel(policyLens)}` : 'Edit splits');
        const runEdit = (row: ResolvedFuelPolicyRow) => {
            if (row.kind === 'inherited' && policyLens !== 'all') {
                setOpenId(null);
                void handleCustomizeForLine(row.parent, policyLens as FuelPolicyServiceLine);
            } else edit(row.scenario);
        };
        const ruleOf = (s: FuelScenario) => normalizeScenarioVersions(s).rules.find((r) => r.category === 'Fuel');
        const preview = opened ? examplePreview(ruleOf(opened.scenario)) : null;
        const money = (n: number) => `J$${Math.round(n).toLocaleString('en-US')}`;
        const lines = brainLines(brainPolicy);
        return (
            <>
                <PhoneHelp
                    text={
                        <div className="space-y-2">
                            <p>A policy says how much of the fuel the company pays. A change here counts for new periods only.</p>
                            {lines.length ? <ul className="list-disc space-y-1 pl-5">{lines.map((l) => <li key={l}>{l}</li>)}</ul> : null}
                        </div>
                    }
                />
                {orphans.map((d) => (
                    <PhoneAlert key={d.id} id={`fuel-policy-gone-${d.id}`} tone="warning" title={`${driverDisplayName(d)}’s fuel policy no longer exists`} actionLabel="Use the default policy" onAction={() => void clearOrphan(d.id)} />
                ))}
                {firstLoad ? (
                    <ListSkeleton rows={3} itemClassName="h-20 rounded-[20px]" className="space-y-2.5" />
                ) : (
                    <PhoneRows
                        label="Fuel policies"
                        empty="No fuel policies yet."
                        rows={policyRows.map((row) => ({
                            id: `${row.kind}-${row.scenario.id}`,
                            title: nameOf(row),
                            sub: `${count(driversForPolicy(row.scenario, drivers).length, 'driver')} · ${count(normalizeScenarioVersions(row.scenario).versions?.length || 0, 'version')}`,
                            chip:
                                row.kind === 'override' ? { text: 'Override', tone: 'warn' as const }
                                : row.kind === 'inherited' ? { text: 'Same as default', tone: 'flat' as const }
                                : row.scenario.isDefault ? { text: 'Default', tone: 'good' as const } : undefined,
                            onOpen: () => setOpenId(row.scenario.id),
                            aside: (
                                <button type="button" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-slate-600" aria-label={`More actions for ${nameOf(row)}`} onClick={() => setMenuId(row.scenario.id)}>
                                    <MoreHorizontal className="h-5 w-5" aria-hidden />
                                </button>
                            ),
                        }))}
                    />
                )}
                {policyLens === 'all' && canChange ? (
                    <PhoneFooter>
                        <button type="button" className={`${btn.primary} w-full`} onClick={() => { setEditingScenario(null); setIsEditorOpen(true); }}>
                            <Plus className="h-5 w-5" aria-hidden /> New Policy
                        </button>
                    </PhoneFooter>
                ) : null}
                <PhoneActionSheet
                    open={!!menu}
                    onOpenChange={(o) => !o && setMenuId(null)}
                    title={menu ? nameOf(menu) : 'Policy'}
                    actions={menu ? [
                        { key: 'edit', label: editLabel(menu), icon: <Edit2 className="h-5 w-5" />, onSelect: () => runEdit(menu) },
                        ...(menu.kind === 'override' ? [{ key: 'revert', label: 'Revert to org default', icon: <Star className="h-5 w-5" />, onSelect: () => void handleRevertOverride(menu.scenario.id) }] : []),
                        ...(onViewSchedule ? [{ key: 'schedule', label: 'Schedule', icon: <CalendarRange className="h-5 w-5" />, onSelect: () => onViewSchedule(menu.scenario.id) }] : []),
                        ...(menu.kind !== 'inherited' ? [{ key: 'version', label: 'Add a version', icon: <Plus className="h-5 w-5" />, onSelect: () => setAddVersionFor(menu.scenario) }] : []),
                        ...(policyLens === 'all' ? [
                            { key: 'clone', label: 'Clone as new policy', icon: <Copy className="h-5 w-5" />, onSelect: () => handleClone(menu.scenario) },
                            ...(menu.scenario.isDefault ? [] : [{ key: 'default', label: 'Make default', icon: <Star className="h-5 w-5" />, onSelect: () => void handleSetDefault(menu.scenario) }]),
                            ...(!menu.scenario.isDefault && scenarios.length > 1 ? [{ key: 'delete', label: 'Delete', icon: <Trash2 className="h-5 w-5" />, danger: true, onSelect: () => requestDelete(menu.scenario.id) }] : []),
                        ] : []),
                    ].filter((a) => canChange || a.key === 'schedule') : []}
                />
                <MoneyDialog
                    open={!!opened}
                    onOpenChange={(o) => !o && setOpenId(null)}
                    title={opened ? nameOf(opened) : 'Policy'}
                    description={opened?.scenario.description || undefined}
                    phoneBack="Back"
                    footer={opened && canChange ? <button type="button" className={btn.primary} onClick={() => runEdit(opened)}>{editLabel(opened)}</button> : null}
                >
                    {opened && preview ? (
                        <div className="space-y-3">
                            <PhoneSplitRows rule={ruleOf(opened.scenario)} />
                            <NumberRows title="An example week" rows={[{ label: 'Company pays', value: money(preview.company) }, { label: 'Driver pays', value: money(preview.driver) }]} />
                            <h3 className="px-1 pt-2 text-[16px] font-bold text-slate-900">Drivers</h3>
                            <PhoneRows
                                label="Drivers on this policy"
                                empty="No drivers yet. Everyone else uses the default."
                                rows={driversForPolicy(opened.scenario, drivers).map((d: any) => {
                                    const charge = activeScheduleCharges(scenarios).find((c) => c.driverId === d.id && c.policyName === opened.scenario.name);
                                    return {
                                        id: d.id,
                                        title: driverDisplayName(d),
                                        sub: plateForDriver(d.id),
                                        value: charge ? `${charge.companyPercent}/${Math.round(100 - charge.companyPercent)}` : undefined,
                                        valueSub: charge ? `Since ${charge.since}` : undefined,
                                    };
                                })}
                            />
                            <UnusedSplitNotice
                                scenario={opened.scenario}
                                onStart={opened.kind === 'inherited' ? undefined : () => { setOpenId(null); setAddVersionFor(opened.scenario); }}
                            />
                            <h3 className="px-1 pt-2 text-[16px] font-bold text-slate-900">Versions</h3>
                            <PhoneRows
                                label="Versions"
                                empty="No versions yet. Every week uses this split."
                                rows={versionCards(opened.scenario, { thisMonday, todayYmd, frozenMondays }).map((c) => ({
                                    id: c.version.id,
                                    title: `Version ${c.number}`,
                                    sub: [c.appliesLine, ...c.changes.map((ch) => `${ch.label}: ${ch.now}${ch.was ? ` (was ${ch.was})` : ''}`), c.lockedWeeks ? `${count(c.lockedWeeks, 'locked week')} keep this split` : ''].filter(Boolean).join(' · '),
                                    chip: { text: c.chip, tone: c.state === 'current' ? ('good' as const) : ('flat' as const) },
                                    onOpen: opened.kind === 'inherited' ? undefined : () => { setOpenId(null); setEditVersion({ scenario: opened.scenario, version: c.version }); },
                                    openLabel: `Edit version ${c.number}`,
                                }))}
                            />
                        </div>
                    ) : null}
                </MoneyDialog>
            </>
        );
    };

    return (
        <div className="space-y-6 max-md:space-y-0">
            {phone ? phoneList() : <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h3 className="text-lg font-medium text-slate-900">Rules</h3>
                    <p className="text-sm text-slate-500 empty:hidden">
                        {policyLens === 'all'
                          ? null
                          : `Showing effective policies for ${fuelServiceLineUiLabel(policyLens)}. Inherited rows use the org default until you customize.`}
                    </p>
                </div>
                {policyLens === 'all' && canChange ? (
                  <Button
                      className="shrink-0"
                      onClick={() => { setEditingScenario(null); setIsEditorOpen(true); }}
                  >
                      <Plus className="h-4 w-4 mr-2" />
                      New Policy
                  </Button>
                ) : null}
            </div>

            {orphans.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
                    <div className="flex items-start gap-2 text-amber-900">
                        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                        <p className="text-sm font-medium">
                            {orphans.length} driver{orphans.length !== 1 ? 's' : ''} still have a legacy policy id pointing at a missing policy.
                        </p>
                    </div>
                    <ul className="space-y-1 pl-6">
                        {orphans.map((d) => (
                            <li key={d.id} className="flex items-center justify-between gap-2 text-xs text-amber-900">
                                <span>{driverDisplayName(d)} · {plateForDriver(d.id)}</span>
                                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => clearOrphan(d.id)}>
                                    Clear legacy id
                                </Button>
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {firstLoad ? (
                <ListSkeleton rows={3} itemClassName="h-40 rounded-xl" className="space-y-6" />
            ) : policyRows.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 py-12 text-center text-sm text-slate-400">
                    No fuel policies yet. Create a Default policy to get started.
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-6">
                    {policyRows.map((row) => {
                        const scenario = row.scenario;
                        const normalized = normalizeScenarioVersions(scenario);
                        const rule = normalized.rules.find((r) => r.category === 'Fuel');
                        const assigned = driversForPolicy(scenario, drivers);
                        const preview = examplePreview(rule);
                        const versionCount = normalized.versions?.length || 0;
                        const lineOverrides =
                          policyLens === 'all'
                            ? listLineOverridesForParent(scenarios, scenario.id)
                            : [];
                        return (
                            <Card
                                key={`${row.kind}-${scenario.id}`}
                                className={`relative transition-all hover:shadow-md ${
                                    scenario.isDefault && row.kind === 'org_default'
                                      ? 'border-indigo-300 ring-1 ring-indigo-200'
                                      : 'border-slate-200'
                                }`}
                            >
                                <CardHeader className="pb-3 border-b border-slate-100">
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                        <div className="min-w-0 space-y-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <CardTitle className="text-base">
                                                  {row.kind === 'inherited' ? row.parent.name : scenario.name}
                                                </CardTitle>
                                                {scenario.isDefault && row.kind !== 'override' && (
                                                    <Badge className="bg-indigo-100 text-indigo-700 hover:bg-indigo-100 border-0">
                                                        Default
                                                    </Badge>
                                                )}
                                                {row.kind === 'inherited' && (
                                                    <Badge variant="outline" className="border-slate-300 text-slate-600">
                                                        Inherited from org default
                                                    </Badge>
                                                )}
                                                {row.kind === 'override' && (
                                                    <Badge className="bg-violet-100 text-violet-800 hover:bg-violet-100 border-0">
                                                        Override
                                                    </Badge>
                                                )}
                                                <Badge variant="outline" className="gap-1 text-slate-500 font-normal">
                                                    <Users className="h-3 w-3" />
                                                    {assigned.length} driver{assigned.length !== 1 ? 's' : ''}
                                                </Badge>
                                                <Badge variant="outline" className="gap-1 text-slate-500 font-normal">
                                                    <CalendarRange className="h-3 w-3" />
                                                    {versionCount} version{versionCount !== 1 ? 's' : ''}
                                                </Badge>
                                            </div>
                                            <CardDescription className="line-clamp-2">
                                                {scenario.description || 'No description provided.'}
                                            </CardDescription>
                                            {lineOverrides.length > 0 ? (
                                              <p className="text-[11px] text-slate-500">
                                                Line overrides:{' '}
                                                {lineOverrides
                                                  .map((o) => fuelServiceLineUiLabel(o.serviceLine || 'all'))
                                                  .join(', ')}
                                              </p>
                                            ) : null}
                                        </div>
                                    </div>
                                </CardHeader>
                                <CardContent className="space-y-4 pt-4">
                                    <PolicySplitRows rows={splitRows(rule)} />
                                    <p className="text-xs text-slate-500">
                                      Editing this template applies to new periods only.
                                    </p>
                                    {activeScheduleCharges(scenarios)
                                      .filter((charge) => charge.policyName === scenario.name)
                                      .map((charge) => {
                                        const person = drivers.find((d) => d.id === charge.driverId);
                                        const name = person?.name || person?.fullName || 'Driver';
                                        const driverPct = Math.round(100 - charge.companyPercent);
                                        return (
                                          <p key={charge.driverId} className="text-xs text-slate-700">
                                            {name}: {charge.companyPercent}/{driverPct} since {charge.since}
                                          </p>
                                        );
                                      })}

                                    <div>
                                        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                                            Drivers on schedule versions
                                        </p>
                                        {assigned.length === 0 ? (
                                            <p className="text-xs text-slate-400">
                                                None yet — assign on Schedule. Unassigned drivers use Default.
                                            </p>
                                        ) : (
                                            <ul className="space-y-1">
                                                {assigned.slice(0, 5).map((d: any) => (
                                                    <li key={d.id} className="text-xs text-slate-700">
                                                        <span className="font-medium">{driverDisplayName(d)}</span>
                                                        <span className="text-slate-400"> · </span>
                                                        {plateForDriver(d.id)}
                                                    </li>
                                                ))}
                                                {assigned.length > 5 && (
                                                    <li className="text-xs text-slate-400">+{assigned.length - 5} more</li>
                                                )}
                                            </ul>
                                        )}
                                    </div>

                                    <div className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
                                        Example week preview:{' '}
                                        <span className="font-medium text-indigo-700">
                                            Company ${preview.company.toFixed(0)}
                                        </span>
                                        {' · '}
                                        <span className="font-medium text-rose-600">
                                            Driver ${preview.driver.toFixed(0)}
                                        </span>
                                    </div>

                                    <div className="flex flex-wrap gap-2 pt-1">
                                        <Changes>{row.kind === 'inherited' && policyLens !== 'all' ? (
                                          <Button
                                            variant="default"
                                            size="sm"
                                            className="h-8"
                                            onClick={() =>
                                              void handleCustomizeForLine(
                                                row.parent,
                                                policyLens as FuelPolicyServiceLine,
                                              )
                                            }
                                          >
                                            Customize for {fuelServiceLineUiLabel(policyLens)}
                                          </Button>
                                        ) : (
                                          <Button
                                              variant="outline"
                                              size="sm"
                                              className="h-8"
                                              onClick={() => { setEditingScenario(scenario); setIsEditorOpen(true); }}
                                          >
                                              <Edit2 className="h-3.5 w-3.5 mr-1.5" />
                                              Edit splits
                                          </Button>
                                        )}
                                        {row.kind === 'override' ? (
                                          <Button
                                            variant="outline"
                                            size="sm"
                                            className="h-8"
                                            onClick={() => void handleRevertOverride(scenario.id)}
                                          >
                                            Revert to org default
                                          </Button>
                                        ) : null}</Changes>
                                        {onViewSchedule && (
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-8"
                                                onClick={() => onViewSchedule(scenario.id)}
                                            >
                                                <CalendarRange className="h-3.5 w-3.5 mr-1.5" />
                                                Schedule
                                            </Button>
                                        )}
                                        {policyLens === 'all' && canChange ? (
                                          <>
                                            <Button variant="outline" size="sm" className="h-8" onClick={() => handleClone(scenario)}>
                                                <Copy className="h-3.5 w-3.5 mr-1.5" />
                                                Clone as new policy
                                            </Button>
                                            {!scenario.isDefault && (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    className="h-8"
                                                    onClick={() => handleSetDefault(scenario)}
                                                >
                                                    <Star className="h-3.5 w-3.5 mr-1.5" />
                                                    Make default
                                                </Button>
                                            )}
                                            {!scenario.isDefault && scenarios.length > 1 && (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    className="h-8 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                                                    onClick={() => requestDelete(scenario.id)}
                                                >
                                                    <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                                                    Delete
                                                </Button>
                                            )}
                                          </>
                                        ) : null}
                                    </div>
                                    <PolicyVersionsSection
                                      scenario={scenario}
                                      frozenMondays={frozenMondays}
                                      thisMonday={thisMonday}
                                      todayYmd={todayYmd}
                                      onAdd={row.kind === 'inherited' || !canChange ? undefined : () => setAddVersionFor(scenario)}
                                      onEdit={row.kind === 'inherited' || !canChange ? undefined : (version) => setEditVersion({ scenario, version })}
                                    />
                                </CardContent>
                            </Card>
                        );
                    })}
                </div>
            )}

            <HowRoamSortsKm policy={brainPolicy} />
            </>}

            <AddFuelVersionDialog
                open={addVersionFor != null}
                onOpenChange={(open) => !open && setAddVersionFor(null)}
                scenario={addVersionFor}
                allScenarios={scenarios}
                frozenMondays={frozenMondays}
                thisMonday={thisMonday}
                weekOptions={versionWeekOptions}
                onSave={saveVersionChange}
            />

            {editVersion ? (
              <VersionScheduleEditor
                isOpen
                onClose={() => setEditVersion(null)}
                onSave={async (next) => {
                  try {
                    await saveVersionChange(next);
                    setEditVersion(null);
                  } catch {
                    /* refused: the error is shown and the editor stays open */
                  }
                }}
                scenario={editVersion.scenario}
                allScenarios={scenarios}
                editingVersion={editVersion.version}
                drivers={drivers}
                vehicles={vehicles}
                frozenMondays={frozenMondays}
              />
            ) : null}

            <ScenarioEditor
                isOpen={isEditorOpen}
                onClose={() => { setIsEditorOpen(false); setEditingScenario(null); }}
                onSave={handleSave}
                initialData={editingScenario}
                isCreate={!editingScenario || !scenarios.some((s) => s.id === editingScenario.id)}
            />

            <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && closeDeleteDialog()}>
                <AlertDialogContent className="rfu rounded-[24px] border-[#e9ecf5]">
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {isBlocked
                                ? `Can't delete ${deletePolicyName}`
                                : isWarnOnly
                                  ? `Delete ${deletePolicyName}?`
                                  : `Delete ${deletePolicyName}?`}
                        </AlertDialogTitle>
                        <AlertDialogDescription asChild>
                            <div className="space-y-3 text-sm text-slate-600">
                                {isBlocked && (
                                    <>
                                        <p>
                                            This policy is still in use. Finalize remaining periods or remove drivers from its Schedule versions before deleting.
                                        </p>
                                        {deleteGuard!.blockingDrivers.length > 0 && (
                                            <div className="rounded-md border border-rose-200 bg-rose-50 p-2.5 text-rose-900">
                                                <p className="font-medium mb-1">
                                                    {deleteGuard!.blockingDrivers.length} driver
                                                    {deleteGuard!.blockingDrivers.length !== 1 ? 's' : ''} on schedule versions
                                                </p>
                                                <ul className="list-disc pl-4 text-xs space-y-0.5">
                                                    {deleteGuard!.blockingDrivers.slice(0, 8).map((d) => (
                                                        <li key={d.id}>{d.name}</li>
                                                    ))}
                                                </ul>
                                                <p className="text-xs mt-2">Next: Open Schedule and remove drivers from versions.</p>
                                            </div>
                                        )}
                                        {deleteGuard!.openWeeks.length > 0 && (
                                            <div className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-amber-900">
                                                <p className="font-medium mb-1">
                                                    {deleteGuard!.openWeeks.length} week
                                                    {deleteGuard!.openWeeks.length !== 1 ? 's' : ''} not finalized
                                                </p>
                                                <ul className="list-disc pl-4 text-xs space-y-0.5">
                                                    {deleteGuard!.openWeeks.slice(0, 6).map((w) => (
                                                        <li key={w.startDate}>{w.label}</li>
                                                    ))}
                                                </ul>
                                                <p className="text-xs mt-2">Next: Finalize remaining periods in Consumption Reconciliation.</p>
                                            </div>
                                        )}
                                    </>
                                )}
                                {isWarnOnly && (
                                    <>
                                        <p>
                                            No drivers are on schedule versions and no open weeks need this policy, but{' '}
                                            <strong>{deleteGuard!.finalizedWeeks.length}</strong> finalized week
                                            {deleteGuard!.finalizedWeeks.length !== 1 ? 's' : ''} used it.
                                        </p>
                                        <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-amber-900">
                                            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                                            <span>
                                                Locked statements stay safe. If you later reset one of those weeks, recalculation will fall back to Default unless you recreate this policy.
                                            </span>
                                        </div>
                                    </>
                                )}
                                {!isBlocked && !isWarnOnly && (
                                    <p>This permanently removes the policy. This cannot be undone.</p>
                                )}
                            </div>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{isBlocked ? 'Close' : 'Cancel'}</AlertDialogCancel>
                        {!isBlocked && (
                            <AlertDialogAction onClick={handleDelete} className="bg-red-600 hover:bg-red-700">
                                {isWarnOnly ? 'Delete anyway' : 'Delete'}
                            </AlertDialogAction>
                        )}
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
