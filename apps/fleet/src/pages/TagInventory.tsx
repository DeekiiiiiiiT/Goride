import React, { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Download, HelpCircle, Link as LinkIcon, MoreHorizontal, Plus, RefreshCw, Search, Settings2, SlidersHorizontal, Tag, Upload, Car } from "lucide-react";
import { useTtagPull } from "../components/toll-tags/ttagPull/useTtagPull";
import { TtagNeedsComputerSheet, TtagPullOverlays } from "../components/toll-tags/ttagPull/TtagPullOverlays";
import { TtagStatusStrip } from "../components/toll-tags/ttagPull/TtagStatusStrip";
import { disabledReasonText, effectiveTagBalance, isTtag } from "../components/toll-tags/ttagPull/ttagPullFormat";
import { tollErrorMessage } from "../services/tollApiError";
import { TollLoadError } from "../components/toll-tags/TollLoadError";
import { classifyTagBalance, isLowBalance, resolveLowBalanceThreshold } from "../utils/tollTagBurnRate";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { TollTagList } from "../components/toll-tags/TollTagList";
import { TollTagDetail } from "../components/toll-tags/TollTagDetail";
import { AddTollTagModal } from "../components/toll-tags/AddTollTagModal";
import { AssignTagModal } from "../components/toll-tags/AssignTagModal";
import { BulkImportTagsModal } from "../components/toll-tags/BulkImportTagsModal";
import { PhoneActionSheet } from "../components/drivers/look/PhoneActionSheet";
import {
  btn,
  CardHead,
  headingFont,
  helpCls,
  IconCircle,
  inputCls,
  labelCls,
  SCard,
  StatCard,
  tagLast4,
  TollPopup,
} from "../components/toll-tags/tollLook";
import { useIsMobile } from "../components/ui/use-mobile";
import { cn } from "../components/ui/utils";
import { api } from "../services/api";
import { TollTag, TollProvider, TollTagStatus } from "../types/vehicle";
import { toast } from "sonner";
import { FleetBusyProvider } from "../components/shared/FleetBusyLock";

export function TagInventory({
  onNavigate,
}: {
  onNavigate?: (page: string, opts?: { vehicleId?: string; driverId?: string; vehicleLabel?: string }) => void;
}) {
  return (
    <FleetBusyProvider>
      <TagInventoryInner onNavigate={onNavigate} />
    </FleetBusyProvider>
  );
}

/** Pop-ups that ask before changing a tag: Stitch look, 44px+ buttons. */
const confirmCls = 'rounded-[28px] border-0 bg-white p-7 sm:max-w-[480px] dark:bg-slate-900';

function TagInventoryInner({
  onNavigate: _onNavigate,
}: {
  onNavigate?: (page: string, opts?: { vehicleId?: string; driverId?: string; vehicleLabel?: string }) => void;
}) {
  const phone = useIsMobile();
  const [tags, setTags] = useState<TollTag[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [provider, setProvider] = useState('all');
  const [unassignTag, setUnassignTag] = useState<TollTag | null>(null);
  const [retireTag, setRetireTag] = useState<TollTag | null>(null);
  const [retireReason, setRetireReason] = useState('');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [selectedTag, setSelectedTag] = useState<TollTag | null>(null);
  const [editingTag, setEditingTag] = useState<TollTag | null>(null);
  const [assignModalState, setAssignModalState] = useState<{ isOpen: boolean; tag: TollTag | null }>({
    isOpen: false,
    tag: null
  });
  const [fleetAlert, setFleetAlert] = useState('500');
  const [savingAlert, setSavingAlert] = useState(false);
  const [downtimeCost, setDowntimeCost] = useState('');
  const [savingDowntime, setSavingDowntime] = useState(false);
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [alertSheetOpen, setAlertSheetOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [addPrefill, setAddPrefill] = useState<{ provider: TollProvider; tagNumber: string } | undefined>(undefined);
  const [needsComputerOpen, setNeedsComputerOpen] = useState(false);

  const fetchTags = async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const data = await api.getTollTags();
      setTags(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Failed to fetch tags:", error);
      const message = tollErrorMessage(error, "Failed to load toll tags");
      setTags([]);
      setLoadError(message);
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const queryClient = useQueryClient();
  const ttag = useTtagPull({
    onFinished: () => {
      void fetchTags();
      // The open tag page shows its own list; a pull may have added tolls, top-ups or rebates to it.
      void queryClient.invalidateQueries({ queryKey: ['toll-tag-activity'] });
    },
  });
  const pulledById = new Map((ttag.status?.tags ?? []).map((t) => [t.id, t]));
  const ttagButtonHidden = !ttag.status || ttag.status.buttonState.hidden;
  const ttagCanPull = Boolean(ttag.status?.buttonState.canPull);
  const ttagReason = disabledReasonText(ttag.status);
  const openWeek = (weekKey: string | null) =>
    (_onNavigate as ((page: string, opts?: Record<string, unknown>) => void) | undefined)?.(
      'week-reconciliation',
      { ...(weekKey ? { weekKey } : {}), step: 'tag_account' },
    );

  useEffect(() => {
    fetchTags();
    void api.getOrganizationSettings().then((res) => {
      const amount = res.data?.tollLowBalanceDefaultJmd;
      if (typeof amount === 'number' && amount > 0) setFleetAlert(String(amount));
      const downtime = res.data?.downtimeCostPerDayJmd;
      if (typeof downtime === 'number' && downtime > 0) setDowntimeCost(String(downtime));
    }).catch(() => {});
  }, []);

  const saveFleetAlert = async () => {
    const amount = Number(fleetAlert);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error('Enter an alert amount above zero');
      return;
    }
    setSavingAlert(true);
    try {
      await api.upsertOrganizationSettings({ tollLowBalanceDefaultJmd: amount });
      toast.success('Fleet alert saved');
      void fetchTags();
    } catch (error) {
      toast.error(tollErrorMessage(error, 'Could not save the fleet alert'));
    } finally {
      setSavingAlert(false);
    }
  };

  const saveDowntime = async () => {
    const amount = Number(downtimeCost);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error('Enter a daily cost above zero');
      return;
    }
    setSavingDowntime(true);
    try {
      await api.upsertOrganizationSettings({ downtimeCostPerDayJmd: amount });
      toast.success('Downtime cost saved');
    } catch (error) {
      toast.error(tollErrorMessage(error, 'Could not save the downtime cost'));
    } finally {
      setSavingDowntime(false);
    }
  };

  const handleSaveTag = async (data: { provider: TollProvider; tagNumber: string; status: TollTagStatus; dateAdded?: string }) => {
    try {
      const payload = editingTag
        ? { ...data, id: editingTag.id, createdAt: editingTag.createdAt, expectedUpdatedAt: editingTag.updatedAt }
        : data;
      await api.saveTollTag(payload);
      toast.success(editingTag ? "Toll tag updated" : "Toll tag added successfully");
      fetchTags();
      setEditingTag(null);
    } catch (error) {
      console.error("Failed to save tag:", error);
      toast.error(tollErrorMessage(error, "Failed to save toll tag"));
      throw error;
    }
  };

  const handleEditTag = (tag: TollTag) => {
    setEditingTag(tag);
    setIsAddModalOpen(true);
  };

  const handleDeleteTag = (id: string) => {
    const tag = tags.find((item) => item.id === id);
    if (!tag) return;
    setRetireReason('');
    setRetireTag(tag);
  };

  const confirmRetire = async () => {
    if (!retireTag) return;
    if (!retireReason.trim()) {
      toast.error('Add a reason for retiring this tag');
      return;
    }
    try {
      await api.deleteTollTag(retireTag.id, {
        reason: retireReason.trim(),
        expectedUpdatedAt: retireTag.updatedAt,
      });
      toast.success("Toll tag retired");
      setTags(prev => prev.filter(t => t.id !== retireTag.id));
      if (selectedTag?.id === retireTag.id) setSelectedTag(null);
      setRetireTag(null);
    } catch (error) {
      console.error("Failed to retire tag:", error);
      toast.error(tollErrorMessage(error, "Failed to retire toll tag"));
    }
  };

  const handleAssignClick = (tag: TollTag) => {
    setAssignModalState({ isOpen: true, tag });
  };

  const handleUnassignClick = (tag: TollTag) => {
    setUnassignTag(tag);
  };

  const confirmUnassign = async () => {
    if (!unassignTag) return;
    try {
      const res = await api.unassignTollTag(unassignTag.id);
      const updatedTag = res?.data || { ...unassignTag, assignedVehicleId: undefined, assignedVehicleName: undefined };
      toast.success("Tag unassigned successfully");
      setUnassignTag(null);
      fetchTags();
      if (selectedTag?.id === unassignTag.id) setSelectedTag(updatedTag);
    } catch (error) {
      console.error("Failed to unassign tag:", error);
      toast.error(tollErrorMessage(error, "Failed to unassign tag"));
    }
  };

  const handleAssignComplete = () => {
    toast.success("Tag assigned successfully");
    fetchTags();
  };

  const openTag = selectedTag ? tags.find((t) => t.id === selectedTag.id) ?? selectedTag : null;
  const liveTags = tags.filter((tag) => tag.status !== 'Retired');
  const countOf = (pick: (tag: TollTag) => boolean) => (loadError || isLoading ? '—' : String(liveTags.filter(pick).length));
  const thresholdOf = (tag: TollTag) => resolveLowBalanceThreshold(tag.lowBalanceThreshold, tag.resolvedLowBalanceThreshold);
  const balanceOf = (tag: TollTag) => effectiveTagBalance(tag);
  const providers = [...new Set(liveTags.map((tag) => tag.provider).filter(Boolean))].sort();
  const query = search.trim().toLowerCase();
  const visibleTags = liveTags.filter((tag) => {
    if (provider !== 'all' && tag.provider !== provider) return false;
    if (!query) return true;
    return `${tag.tagNumber} ${tag.provider} ${tag.assignedVehicleName || ''}`.toLowerCase().includes(query);
  });

  const exportCsv = () => {
    const lines = [
      ['Provider', 'Tag number', 'Status', 'Vehicle', 'Balance', 'Alert at', 'T-Tag balance', 'Pulled up to'],
      ...visibleTags.map((tag) => [
        tag.provider,
        tag.tagNumber,
        tag.status,
        tag.assignedVehicleName || '',
        tag.lastCalculatedBalance == null ? '' : String(tag.lastCalculatedBalance),
        String(thresholdOf(tag)),
        (() => {
          if (!isTtag(tag)) return '';
          const bal = pulledById.get(tag.id)?.providerBalance ?? tag.providerBalance;
          return bal == null ? '' : String(bal);
        })(),
        isTtag(tag) ? (pulledById.get(tag.id)?.pulledUpTo ?? '') : '',
      ]),
    ];
    const csv = lines.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'toll-tags.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const openAdd = () => { setEditingTag(null); setAddPrefill(undefined); setIsAddModalOpen(true); };
  const openAddPrefilled = (tagNumber: string) => { setEditingTag(null); setAddPrefill({ provider: 'T-Tag', tagNumber }); setIsAddModalOpen(true); };

  const stats = [
    { key: 'total', label: 'Total tags', helper: 'All live tags', value: countOf(() => true), edge: '#4f46e5', tone: 'indigo' as const, icon: <Tag className="h-5 w-5" /> },
    { key: 'assigned', label: 'Assigned', helper: 'Linked to a car', value: countOf((tag) => Boolean(tag.assignedVehicleId)), edge: '#0369a1', tone: 'sky' as const, icon: <Car className="h-5 w-5" /> },
    { key: 'unassigned', label: 'Unassigned', helper: 'Waiting for a car', value: countOf((tag) => !tag.assignedVehicleId), edge: '#0ea5e9', tone: 'sky' as const, icon: <LinkIcon className="h-5 w-5" /> },
    { key: 'low', label: 'Low balance', helper: 'Low or empty', value: countOf((tag) => isLowBalance(balanceOf(tag), thresholdOf(tag))), edge: '#e11d48', tone: 'rose' as const, icon: <AlertTriangle className="h-5 w-5" /> },
    { key: 'unknown', label: 'Unknown balance', helper: 'No balance recorded yet', value: countOf((tag) => classifyTagBalance(balanceOf(tag), thresholdOf(tag)) === 'unknown'), edge: '#64748b', tone: 'violet' as const, icon: <HelpCircle className="h-5 w-5" /> },
  ];

  const alertFields = (
    <>
      <div>
        <label className={labelCls} htmlFor="toll-fleet-alert">Low-balance alert (J$)</label>
        <div className={cn('flex gap-3', phone && 'flex-col')}>
          <input id="toll-fleet-alert" className={inputCls} inputMode="decimal" value={fleetAlert} onChange={(e) => setFleetAlert(e.target.value)} />
          <button type="button" className={cn(btn.secondary, 'shrink-0')} onClick={() => void saveFleetAlert()} disabled={savingAlert}>
            {savingAlert ? 'Saving…' : 'Save alert'}
          </button>
        </div>
        <p className={helpCls}>Alert when a tag&apos;s balance falls below this amount.</p>
      </div>
      <div className={cn(phone && 'border-t border-[#e9ecf5] pt-5')}>
        <label className={labelCls} htmlFor="toll-downtime-cost">Car off the road (J$ / day)</label>
        <div className={cn('flex gap-3', phone && 'flex-col')}>
          <input id="toll-downtime-cost" className={inputCls} inputMode="decimal" value={downtimeCost} onChange={(e) => setDowntimeCost(e.target.value)} />
          <button type="button" className={cn(btn.secondary, 'shrink-0')} onClick={() => void saveDowntime()} disabled={savingDowntime}>
            {savingDowntime ? 'Saving…' : 'Save daily cost'}
          </button>
        </div>
        <p className={helpCls}>What a day without the car costs the fleet.</p>
      </div>
    </>
  );

  const providerSelect = (
    <select
      className={cn(inputCls, 'w-full pr-10 font-semibold md:w-auto md:min-w-[160px]')}
      value={provider}
      aria-label="Provider"
      onChange={(e) => setProvider(e.target.value)}
    >
      <option value="all">All providers</option>
      {providers.map((name) => <option key={name} value={name}>{name}</option>)}
    </select>
  );

  const searchBox = (
    <div className="relative flex-1">
      <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748b]" />
      <input
        className={cn(inputCls, 'pl-11')}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search tag or vehicle"
        aria-label="Search tags"
      />
    </div>
  );

  const list = loadError ? (
    <TollLoadError message={loadError} onRetry={() => void fetchTags()} />
  ) : (
    <TollTagList
      tags={visibleTags}
      isLoading={isLoading}
      emptyTitle={liveTags.length === 0 ? 'No tags yet' : 'No tags match'}
      emptyDescription={liveTags.length === 0 ? 'Add your first toll tag to start tracking it.' : 'Try a different search or provider.'}
      emptyAction={
        liveTags.length === 0 ? (
          <button type="button" className={btn.primary} onClick={openAdd}><Plus className="h-4 w-4" aria-hidden />Add tag</button>
        ) : (
          <button type="button" className={btn.secondary} onClick={() => { setSearch(''); setProvider('all'); }}>Clear search</button>
        )
      }
      onDelete={handleDeleteTag}
      onAssign={handleAssignClick}
      onUnassign={handleUnassignClick}
      onViewHistory={setSelectedTag}
      onEdit={handleEditTag}
      pulled={pulledById}
    />
  );

  const pullButton = ttagButtonHidden ? null : (
    <div className="flex flex-col items-end">
      <button
        type="button"
        className={btn.secondary}
        disabled={!ttagCanPull || ttag.starting}
        aria-describedby={ttagReason ? 'ttag-pull-reason' : undefined}
        onClick={() => void ttag.startPull()}
      >
        <RefreshCw className="h-4 w-4" aria-hidden />
        {ttag.starting ? 'Checking…' : 'Pull from T-Tag'}
      </button>
      {ttagReason ? <p id="ttag-pull-reason" className="mt-1 max-w-[220px] text-right text-[12px] text-[#64748b]">{ttagReason}</p> : null}
    </div>
  );

  return (
    <div className="space-y-6 pb-10">
      {openTag ? (
        <TollTagDetail
          tag={openTag}
          onBack={() => setSelectedTag(null)}
          onRequestAssign={() => handleAssignClick(openTag)}
          onUnassign={() => handleUnassignClick(openTag)}
          onEdit={() => handleEditTag(openTag)}
          onRetire={() => handleDeleteTag(openTag.id)}
          pulled={pulledById.get(openTag.id) ?? null}
          pull={{
            show: !ttagButtonHidden,
            canPull: ttagCanPull,
            busy: ttag.starting,
            reason: ttagReason,
            onPull: () => (phone ? setNeedsComputerOpen(true) : void ttag.startPull()),
          }}
          onOpenWeek={(weekKey, step) =>
            (_onNavigate as ((page: string, opts?: Record<string, unknown>) => void) | undefined)?.(
              'week-reconciliation',
              { ...(weekKey ? { weekKey } : {}), step },
            )}
        />
      ) : (
        <>
      {phone ? (
        <>
          <p className="text-[15px] text-[#475569] dark:text-slate-300">Manage your toll tags and which car each one is in.</p>
          <div className="flex gap-3">
            <button type="button" className={cn(btn.primary, 'flex-1')} onClick={openAdd}>
              <Plus className="h-4 w-4" aria-hidden />
              Add tag
            </button>
            <button type="button" className={cn(btn.secondary, 'w-[52px] px-0')} aria-label="More Tag Inventory actions" onClick={() => setPageMenuOpen(true)}>
              <MoreHorizontal className="h-5 w-5" aria-hidden />
            </button>
          </div>
          <TtagStatusStrip ctl={ttag} phone />
        </>
      ) : (
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-[36px] font-extrabold leading-tight tracking-tight text-[#0b1026] dark:text-white" style={headingFont}>Tag Inventory</h1>
            <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-300">Manage your toll tags and which car each one is in.</p>
          </div>
          <div className="flex shrink-0 items-start gap-3">
            <button type="button" className={btn.secondary} onClick={exportCsv} disabled={!visibleTags.length}>
              <Download className="h-4 w-4" aria-hidden />
              Export CSV
            </button>
            <button type="button" className={btn.secondary} onClick={() => setIsImportModalOpen(true)}>
              <Upload className="h-4 w-4" aria-hidden />
              Import tags
            </button>
            {pullButton}
            <button type="button" className={btn.primary} onClick={openAdd}>
              <Plus className="h-4 w-4" aria-hidden />
              Add tag
            </button>
          </div>
        </header>
      )}

      {!phone ? <TtagStatusStrip ctl={ttag} /> : null}

      {!phone ? (
        <SCard>
          <CardHead title="Alert settings">Used to flag low balances and what a day off the road costs.</CardHead>
          <div className="grid gap-6 lg:grid-cols-2">{alertFields}</div>
        </SCard>
      ) : null}

      {phone ? (
        <div className="grid grid-cols-2 gap-3">
          {stats.filter((s) => s.key === 'total' || s.key === 'unassigned').map((s) => (
            <StatCard key={s.key} edge={s.edge} icon={<IconCircle tone={s.tone}>{s.icon}</IconCircle>} value={s.value} label={s.label} helper={s.helper} />
          ))}
          {stats.filter((s) => s.key === 'low').map((s) => (
            <div key={s.key} className="col-span-2 relative flex items-center gap-4 overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white p-4 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900">
              <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-[#d97706]" />
              <IconCircle tone="amber">{s.icon}</IconCircle>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-[#0b1026] dark:text-slate-100">{s.label}</p>
                <p className="text-[12px] text-[#64748b] dark:text-slate-400">{s.helper}</p>
              </div>
              <p className="text-[24px] font-extrabold tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont}>{s.value}</p>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          {stats.map((s) => (
            <StatCard key={s.key} edge={s.edge} icon={<IconCircle tone={s.tone}>{s.icon}</IconCircle>} value={s.value} label={s.label} helper={s.helper} />
          ))}
        </div>
      )}

      {phone ? (
        <>
          <div className="flex gap-3">
            {searchBox}
            <button
              type="button"
              className={cn(btn.secondary, 'relative w-[52px] px-0')}
              aria-label={provider === 'all' ? 'Filter tags' : 'Filter tags, 1 filter on'}
              onClick={() => setFilterOpen(true)}
            >
              <SlidersHorizontal className="h-5 w-5" aria-hidden />
              {provider !== 'all' ? <span aria-hidden className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-[#4f46e5]" /> : null}
            </button>
          </div>
          {list}
        </>
      ) : (
        <SCard>
          <div className="mb-5 flex items-start justify-between gap-3">
            <CardHead title="Inventory">Every toll tag your fleet owns and the car it is in.</CardHead>
            {!isLoading && !loadError ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#f1f5f9] px-2.5 py-0.5 text-[13px] font-semibold text-[#334155]">
                <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
                {visibleTags.length} {visibleTags.length === 1 ? 'tag' : 'tags'}
              </span>
            ) : null}
          </div>
          <div className="mb-5 flex gap-3">
            {searchBox}
            {providerSelect}
          </div>
          {list}
        </SCard>
      )}

        </>
      )}

      <AddTollTagModal
        isOpen={isAddModalOpen}
        onClose={() => { setIsAddModalOpen(false); setEditingTag(null); setAddPrefill(undefined); }}
        onSave={handleSaveTag}
        initialData={editingTag || undefined}
        prefill={editingTag ? undefined : addPrefill}
      />

      <TtagPullOverlays ctl={ttag} tags={tags} onAddTag={openAddPrefilled} onOpenWeek={openWeek} />
      <TtagNeedsComputerSheet open={needsComputerOpen} onOpenChange={setNeedsComputerOpen} ctl={ttag} tags={tags} />

      <BulkImportTagsModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImportComplete={() => {
            fetchTags();
        }}
      />

      <PhoneActionSheet
        open={pageMenuOpen}
        onOpenChange={setPageMenuOpen}
        title="Tag Inventory"
        actions={[
          ...(ttagButtonHidden ? [] : [{ key: 'ttag', label: 'Pull from T-Tag', icon: <RefreshCw className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600', onSelect: () => setNeedsComputerOpen(true) }]),
          { key: 'alerts', label: 'Alert settings', icon: <Settings2 className="h-5 w-5" />, tint: 'bg-amber-100 text-amber-700', onSelect: () => setAlertSheetOpen(true) },
          { key: 'import', label: 'Import tags', icon: <Upload className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600', onSelect: () => setIsImportModalOpen(true) },
          { key: 'export', label: 'Export CSV', icon: <Download className="h-5 w-5" />, tint: 'bg-sky-100 text-sky-700', disabled: !visibleTags.length, onSelect: exportCsv },
        ]}
      />

      <TollPopup open={alertSheetOpen} onOpenChange={setAlertSheetOpen} title="Alert settings" description="Used to flag low balances and what a day off the road costs.">
        <div className="space-y-5">{alertFields}</div>
      </TollPopup>

      <TollPopup
        open={filterOpen}
        onOpenChange={setFilterOpen}
        title="Filter tags"
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={() => { setProvider('all'); setFilterOpen(false); }}>Clear filter</button>
            <button type="button" className={btn.primary} onClick={() => setFilterOpen(false)}>Show {visibleTags.length} {visibleTags.length === 1 ? 'tag' : 'tags'}</button>
          </>
        }
      >
        <p className={labelCls}>Provider</p>
        {providerSelect}
      </TollPopup>

      <AlertDialog open={!!unassignTag} onOpenChange={(open) => { if (!open) setUnassignTag(null); }}>
        <AlertDialogContent className={confirmCls}>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[20px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>Unassign this tag?</AlertDialogTitle>
            <AlertDialogDescription className="text-[15px] text-[#475569] dark:text-slate-300">
              The tag ending {unassignTag ? tagLast4(unassignTag.tagNumber) : ''} will come off {unassignTag?.assignedVehicleName || 'its car'}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-3">
            <AlertDialogCancel className={cn(btn.secondary, 'mt-0')}>Keep it</AlertDialogCancel>
            <AlertDialogAction className={btn.primary} onClick={() => void confirmUnassign()}>Unassign</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!retireTag} onOpenChange={(open) => { if (!open) setRetireTag(null); }}>
        <AlertDialogContent className={confirmCls}>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[20px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>Retire this tag?</AlertDialogTitle>
            <AlertDialogDescription className="text-[15px] text-[#475569] dark:text-slate-300">
              The tag ending {retireTag ? tagLast4(retireTag.tagNumber) : ''} stays on past toll charges and must be unassigned first.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div>
            <label className={labelCls} htmlFor="toll-retire-reason">Reason</label>
            <input id="toll-retire-reason" className={inputCls} value={retireReason} onChange={(e) => setRetireReason(e.target.value)} placeholder="Why is this tag being retired?" aria-label="Retire reason" />
          </div>
          <AlertDialogFooter className="gap-3">
            <AlertDialogCancel className={cn(btn.secondary, 'mt-0')}>Keep it</AlertDialogCancel>
            <AlertDialogAction className={btn.danger} onClick={(e) => { if (!retireReason.trim()) e.preventDefault(); void confirmRetire(); }}>Retire tag</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {assignModalState.tag && (
        <AssignTagModal
            isOpen={assignModalState.isOpen}
            onClose={() => setAssignModalState({ isOpen: false, tag: null })}
            tag={assignModalState.tag}
            onAssign={handleAssignComplete}
        />
      )}
    </div>
  );
}
