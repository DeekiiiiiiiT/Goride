/** Alerts (Stitch "Alerts" desktop + "alerts_phone_loaded" + card sheet). */
import { useEffect, useState, type ReactNode } from 'react';
import { usePermissions } from '../../../hooks/usePermissions';
import { inventoryApi } from '../inventoryApi';
import { useIn13AlertsForm, isStoredAlert } from './hooks/useIn13AlertsForm';
import { useInventoryLive } from '../inventoryLive';
import { useInventoryShell } from '../InventoryShellContext';
import { InventoryOverflowMenu } from '../InventoryOverflowMenu';
import { InventoryActionSheet, InventoryDesktopHeader, InventorySheet, InventoryTabsRow, type ActionSheetRow } from '../InventoryHeader';
import { InventoryPhoneSectionHeader, useInventoryPhone } from '../InventoryPhoneContext';
import { strField } from '../inventoryData';
import { ListSkeleton, ValueSkeleton } from '../../ui/LoadingSkeletons';
import { InAlertSnoozeDialog } from './InAlertSnoozeDialog';
import type { AlertRow } from '../inventoryTypes';

/** Never snoozable, whatever the rules say (the server refuses these too). */
const NEVER_SNOOZED = ['safety_kit', 'urgent_safety', 'ledger_variance', 'integrity'];

function kindLabel(row: AlertRow, type = ''): string {
  const k = (row.kind || type || '').toLowerCase();
  if (k.includes('driver')) return 'Driver report';
  if (k.includes('low') || k.includes('out') || k.includes('stock')) return 'Low stock';
  if (k.includes('check') || k.includes('inspection') || k.includes('asset') || k.includes('serial') || k.includes('faulty') || k.includes('repair')) return 'Equipment';
  if (k.includes('kit')) return 'Car kit';
  return k ? k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' ') : 'Alert';
}

function statusText(s: string): string {
  const t = (s || 'open').replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function Pill({ tone, children }: { tone: 'rose' | 'grey'; children: ReactNode }) {
  const cls = tone === 'rose' ? 'bg-[#ffe4e6] text-[#e11d48]' : 'bg-[#eef0f6] text-on-surface-variant';
  return (
    <span className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[13px] font-semibold ${cls}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
      {children}
    </span>
  );
}

export function In13Alerts() {
  const { isPhone } = useInventoryPhone();
  const form = useIn13AlertsForm();
  const shell = useInventoryShell();
  const live = useInventoryLive(shell);
  const [snoozeId, setSnoozeId] = useState<string | null>(null);
  const [sheetRow, setSheetRow] = useState<AlertRow | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  /** Nothing loaded yet: numbers and the list wait as placeholders. */
  const pending = form.firstLoading || (form.loadingData && shell.alerts.length === 0);
  const alertRecord = (id: string) => form.filtered.find((a) => strField(a, 'id', '') === id) ?? {};
  /** Mark done and Snooze need the stock approver right (the server refuses without it). */
  const { can } = usePermissions();
  const canApprove = !shell.readOnly && can('inventory.approve');
  /** Alert types that can't be snoozed: safety and stock-count types always, plus any rule switched off. */
  const [noSnooze, setNoSnooze] = useState<Set<string>>(() => new Set(NEVER_SNOOZED));
  useEffect(() => {
    let live = true;
    inventoryApi
      .alertRules()
      .then((data) => {
        const rules = ((data as { rules?: Record<string, unknown>[] }).rules ?? []) as Record<string, unknown>[];
        const off = new Set(NEVER_SNOOZED);
        for (const r of rules) if (r.can_snooze === false) off.add(String(r.alert_type ?? ''));
        if (live) setNoSnooze(off);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const canAct = (id: string) => isStoredAlert(alertRecord(id)) && canApprove;
  const canSnooze = (id: string) => canAct(id) && form.tab !== 'snoozed' && !noSnooze.has(strField(alertRecord(id), 'type', ''));
  const alertActions = (id: string): ActionSheetRow[] => {
    const a = alertRecord(id);
    const rows: ActionSheetRow[] = [];
    if (canAct(id)) {
      rows.push({ label: 'Mark done', icon: 'check', onClick: () => void form.markDone(id).catch(() => undefined) });
      if (canSnooze(id)) rows.push({ label: 'Snooze', icon: 'schedule', onClick: () => setSnoozeId(id) });
    }
    rows.push({ label: form.openLabel(a), icon: 'open_in_new', onClick: () => form.openRelated(a) });
    return rows;
  };
  const snoozeRow = snoozeId ? form.alertRows.find((r) => r.id === snoozeId) ?? null : null;
  const subtitle = pending ? '' : `${form.counts.open} open alert${form.counts.open === 1 ? '' : 's'}${form.counts.critical ? ` · ${form.counts.critical} critical` : ''}.`;
  const emptyText = form.search.trim() ? 'No alerts match your search.' : form.tab === 'open' ? 'All clear. No open alerts.' : form.tab === 'snoozed' ? 'Nothing snoozed.' : 'Nothing marked done yet.';

  const search = (
    <div className="relative flex-1 min-w-0 md:w-[300px] md:flex-none">
      <span aria-hidden="true" className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-[20px] text-on-surface-variant pointer-events-none">search</span>
      <input aria-label="Search alerts" className="w-full h-12 pl-11 pr-4 rounded-[14px] text-[15px]" placeholder="Search alerts" type="search" value={form.search} onChange={(e) => form.setSearch(e.target.value)} />
    </div>
  );

  const snoozeSettingsBtn = (
    <button type="button" onClick={() => shell.openModal('snooze-settings')} className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center justify-center gap-2">
      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">alarm</span>
      Snooze settings
    </button>
  );
  const markAllBtn = (
    <button type="button" className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center justify-center gap-2" onClick={() => void form.markAllViewed().catch(() => undefined)}>
      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">done_all</span>
      Mark all viewed
    </button>
  );

  const tabs = (
    <div className="inv-tabs" role="tablist" aria-label="Alert list">
      {(['open', 'snoozed', 'done'] as const).map((t) => (
        <button key={t} type="button" role="tab" aria-selected={form.tab === t} className="h-10 px-4 text-[14px] font-semibold" onClick={() => form.setTab(t)}>
          {t === 'open' ? 'Open' : t === 'snoozed' ? 'Snoozed' : 'Done'} {pending ? '' : form.tabCounts[t]}
        </button>
      ))}
    </div>
  );

  const stat = (label: string, value: ReactNode, sub: ReactNode, extra?: ReactNode) => (
    <div className="inv-card p-5 md:p-6 flex flex-col gap-2 min-w-0">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[14px] md:text-[15px] text-on-surface">{label}</span>
        {extra}
      </div>
      <span className="font-headline-lg text-headline-lg text-on-surface">{pending ? <ValueSkeleton className="h-8 w-12" /> : value}</span>
      <span className="text-[13px] text-on-surface-variant line-clamp-2">{pending ? null : sub}</span>
    </div>
  );
  const stats = (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-6">
      {stat(
        'Open alerts',
        form.counts.open,
        <span className={form.counts.critical ? 'text-[#e11d48]' : ''}>{form.counts.critical} critical</span>,
        <span className="hidden md:flex w-11 h-11 rounded-full bg-[#ffe4e6] text-[#e11d48] items-center justify-center shrink-0">
          <span aria-hidden="true" className="material-symbols-outlined text-[20px]">warning</span>
        </span>,
      )}
      {stat('Driver reports open', form.counts.driverReports, 'From the driver app')}
      {stat('Equipment needing attention', live.assetsFaulty + live.assetsLost + live.assetsInRepair, `${live.assetsFaulty} faulty · ${live.assetsLost} lost · ${live.assetsInRepair} in repair`)}
      {stat('Low or out', live.lowStockCount, live.lowStockCount ? live.lowStockLabel : 'The store covers the cars')}
    </div>
  );

  const card = (row: AlertRow, phone: boolean) => {
    const raw = alertRecord(row.id);
    const selected = !phone && form.selectedAlertId === row.id;
    const critical = row.severity === 'critical';
    const assigned = row.assigneeLabel || 'Unassigned';
    return (
      <div
        key={row.id}
        className={`inv-card p-5 md:p-6 flex flex-col gap-3 ${phone ? 'border-l-4 border-l-[#e11d48]' : 'cursor-pointer'} ${selected ? '!border-[#4f46e5] ring-1 ring-[#4f46e5]' : ''}`}
        data-testid="alert-card"
        onClick={phone ? undefined : () => form.selectAlert(row.id)}
        tabIndex={phone ? undefined : 0}
        aria-label={phone ? undefined : `Show details for ${row.title}`}
        onKeyDown={phone ? undefined : (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); form.selectAlert(row.id); } }}
      >
        <div className="flex items-start gap-4">
          {!phone ? (
            <span className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${critical ? 'bg-[#ffe4e6] text-[#e11d48]' : 'bg-[rgba(226,223,255,0.7)] text-[#4f46e5]'}`}>
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">notifications</span>
            </span>
          ) : null}
          <div className="flex-1 min-w-0 flex flex-col gap-1">
            <div className="flex items-center gap-2 flex-wrap">
              {row.vehiclePlate && row.vehiclePlate !== '—' ? <span className="inv-plate">{row.vehiclePlate}</span> : null}
              <span className="text-[17px] font-semibold text-on-surface">{row.title}</span>
            </div>
            {row.message ? <p className="text-[15px] text-on-surface">{row.message}</p> : null}
            <p className="text-[13px] text-on-surface-variant">
              Assigned to {assigned}{phone ? ` · ${kindLabel(row, strField(raw, 'type', ''))}` : ''}
              {row.sku ? ` · ${row.sku}` : ''}
            </p>
            <div className="flex items-center gap-2 flex-wrap mt-1">
              {!phone ? <span className="text-[13px] text-on-surface-variant">{kindLabel(row, strField(raw, 'type', ''))}</span> : null}
              {critical ? <Pill tone="rose">Critical</Pill> : null}
              {phone ? <Pill tone="grey">{statusText(row.status)}</Pill> : null}
            </div>
          </div>
          {!phone ? (
            <div onClick={(e) => e.stopPropagation()} className="shrink-0">
              <InventoryOverflowMenu title={`More for ${row.title}`} items={alertActions(row.id).map((r) => ({ label: r.label, icon: r.icon, onClick: r.onClick }))} />
            </div>
          ) : null}
        </div>
        {phone ? (
          <div className="flex items-center gap-3">
            <button type="button" className="flex-1 h-12 rounded-[14px] bg-surface-container-lowest text-[16px] font-semibold" onClick={() => form.openRelated(raw)}>
              {form.openLabel(raw)}
            </button>
            <button type="button" aria-label={`More for ${row.title}`} onClick={() => setSheetRow(row)} className="w-12 h-12 shrink-0 rounded-[14px] bg-surface-container-lowest flex items-center justify-center">
              <span aria-hidden="true" className="material-symbols-outlined text-[22px]">more_horiz</span>
            </button>
          </div>
        ) : null}
      </div>
    );
  };

  const list = pending ? (
    <ListSkeleton rows={3} itemClassName="h-28 rounded-[24px]" />
  ) : form.alertRows.length === 0 ? (
    <div className="inv-card p-6 text-center text-[15px] text-on-surface-variant">{emptyText}</div>
  ) : (
    form.alertRows.map((row) => card(row, isPhone))
  );

  const resolved = (
    <div className="inv-card p-5 md:p-7 flex flex-col gap-3">
      <h3 className="font-headline-md text-headline-md text-on-surface">Recently resolved</h3>
      {pending ? (
        <ListSkeleton rows={2} itemClassName="h-10" />
      ) : form.resolvedAlertRows.length === 0 ? (
        <p className="text-[15px] text-on-surface-variant">Nothing resolved yet.</p>
      ) : (
        <div className="flex flex-col divide-y divide-[#eef0f6]">
          {form.resolvedAlertRows.map((row) => (
            <div key={row.id} className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-1">
              <span className="text-[15px] text-on-surface">{row.title}</span>
              <span className="text-[13px] text-on-surface-variant">Resolved by {row.resolverLabel} · {row.whenLabel}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const snoozeDialog = snoozeId ? (
    <InAlertSnoozeDialog alertId={snoozeId} title={snoozeRow?.title ?? 'Alert'} subtitle={snoozeRow?.message || undefined} onClose={() => setSnoozeId(null)} />
  ) : null;

  if (isPhone) {
    return (
      <div className="fleet-inventory-stitch inventory-stitch-root px-4 pt-6 pb-28 flex flex-col gap-4">
        <InventoryPhoneSectionHeader title="Alerts" subtitle={subtitle} />
        <div className="grid grid-cols-2 gap-3 [&>button]:!px-2 [&>button]:!text-[14px] [&>button]:whitespace-nowrap [&>button]:!gap-1.5">
          {snoozeSettingsBtn}
          {markAllBtn}
        </div>
        <div className="flex items-center gap-3">
          {search}
          <button type="button" onClick={() => setFiltersOpen(true)} aria-label="Show open, snoozed or done" className="relative w-12 h-12 shrink-0 rounded-[14px] bg-surface-container-lowest flex items-center justify-center">
            <span aria-hidden="true" className="material-symbols-outlined text-[22px]">tune</span>
            {form.tab !== 'open' ? <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#4f46e5]" aria-hidden="true" /> : null}
          </button>
        </div>
        {stats}
        {form.tab !== 'open' ? <p className="text-[14px] text-on-surface-variant">Showing {form.tab === 'snoozed' ? 'snoozed' : 'done'} alerts.</p> : null}
        {list}
        {resolved}
        <InventorySheet open={filtersOpen} title="Show" onClose={() => setFiltersOpen(false)}>
          <div className="[&_.inv-tabs]:!grid [&_.inv-tabs]:!w-full [&_.inv-tabs]:grid-cols-3">{tabs}</div>
        </InventorySheet>
        <InventoryActionSheet
          open={sheetRow != null}
          title={sheetRow?.title ?? ''}
          subtitle={sheetRow?.message || undefined}
          onClose={() => setSheetRow(null)}
          rows={sheetRow ? alertActions(sheetRow.id) : []}
        />
        {snoozeDialog}
      </div>
    );
  }

  const sel = form.selectedAlertRow;
  const selRaw = form.selectedAlert;
  return (
    <div className="fleet-inventory-stitch inventory-stitch-root">
      <div className="max-w-[1440px] w-full mx-auto px-8 py-10 flex flex-col gap-8">
        <InventoryDesktopHeader />
        <InventoryTabsRow />

        <div className="inv-card p-5 md:p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-headline-md text-headline-md text-on-surface">Inventory &amp; storeroom alerts</h2>
            <p className="text-[15px] text-on-surface-variant mt-1">{subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {search}
            {snoozeSettingsBtn}
            {markAllBtn}
          </div>
        </div>

        {stats}
        <div>{tabs}</div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 flex flex-col gap-4">{list}</div>
          <div className="lg:col-span-4 inv-card p-6 flex flex-col gap-4 lg:sticky lg:top-6">
            <h3 className="font-headline-md text-headline-md text-on-surface">Alert detail</h3>
            {sel && selRaw ? (
              <>
                <div>
                  <p className="text-[16px] font-semibold text-on-surface">{sel.title}</p>
                  {sel.message ? <p className="text-[15px] text-on-surface-variant mt-1">{sel.message}</p> : null}
                </div>
                <dl className="border-t border-[#eef0f6] pt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[14px]">
                  <dt className="text-on-surface-variant">Status</dt>
                  <dd className="text-right text-on-surface">{statusText(sel.status)}</dd>
                  {sel.sku ? (
                    <>
                      <dt className="text-on-surface-variant">Item</dt>
                      <dd className="text-right text-on-surface">{sel.sku}</dd>
                    </>
                  ) : null}
                  <dt className="text-on-surface-variant">Assigned to</dt>
                  <dd className="text-right text-on-surface">{sel.assigneeLabel || 'Unassigned'}</dd>
                </dl>
                {canAct(sel.id) ? (
                  <>
                    <button
                      type="button"
                      className="h-12 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold disabled:opacity-60"
                      disabled={!form.selectedAlertId}
                      title={form.markDoneSelectedDisabledReason || 'Mark selected alert done'}
                      onClick={() => form.selectedAlertId && void form.markDone(form.selectedAlertId).catch(() => undefined)}
                    >
                      Mark done
                    </button>
                    {canSnooze(sel.id) ? (
                      <button type="button" className="h-12 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" onClick={() => setSnoozeId(sel.id)}>
                        Snooze
                      </button>
                    ) : null}
                  </>
                ) : null}
                <button type="button" className="h-12 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold" onClick={() => form.openRelated(selRaw)}>
                  {form.openLabel(selRaw)}
                </button>
                {!isStoredAlert(selRaw) ? <p className="text-[13px] text-on-surface-variant">This alert clears by itself when the stock changes.</p> : null}
              </>
            ) : (
              <p className="text-[15px] text-on-surface-variant">Pick an alert to see what to do next.</p>
            )}
          </div>
        </div>

        {resolved}
      </div>
      {snoozeDialog}
    </div>
  );
}
