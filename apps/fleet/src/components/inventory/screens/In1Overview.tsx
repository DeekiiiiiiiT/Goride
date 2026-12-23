/** Ported from Stitch — do not simplify layout (audit §0.4). */
import { useIn1OverviewForm } from './hooks/useIn1OverviewForm';
import { InventoryOverflowMenu } from '../InventoryOverflowMenu';
import { InventoryHistoryButton } from '../InventoryPrimaryTabs';
import { InventoryActionSheet, InventoryDesktopHeader, InventoryTabsRow } from '../InventoryHeader';
import { useInventoryLive } from '../inventoryLive';
import { chainCheckLine, storeNeedLabel, strField } from '../inventoryData';
import { buildAlertRow } from '../inventoryViewRows';
import { useInventoryShell } from '../InventoryShellContext';
import { useFleetTimezone } from '../../../utils/timezoneDisplay';
import { ListSkeleton, ValueSkeleton } from '../../ui/LoadingSkeletons';
import { isSnoozed, isStoredAlert, useIn13AlertsForm } from './hooks/useIn13AlertsForm';
import { useState, type ReactNode } from 'react';
import { InventoryPhoneSectionHeader, useInventoryPhone } from '../InventoryPhoneContext';
import { NotOnPhone, PhoneFooter } from '../../phone/PhoneFrame';
import { usePhoneSections } from '../../phone/PhoneSections';
import { PhoneRow } from '../../settings/PhoneRow';

/** Asset alerts already summed in the faulty / lost / in-repair rows below. */
const SUMMED_ALERT_TYPES = new Set(['driver_report', 'asset_faulty', 'asset_lost', 'asset_in_repair']);

export function In1Overview() {
  const form = useIn1OverviewForm();
  const alertsForm = useIn13AlertsForm();
  const shell = useInventoryShell();
  const live = useInventoryLive(shell);
  const timezone = useFleetTimezone();
  const nightly = chainCheckLine(live.chainCheckedAt, live.chainCheckOk, timezone);
  const nightlyBad = live.chainCheckOk === false || nightly.stale;
  const driverReports = live.alerts.filter((a) => strField(a, 'type', '') === 'driver_report');
  /** Open alerts (Alerts tab folded in here): stored alerts + check-due dates, not snoozed. */
  const openAlerts = live.alerts.filter((a) => {
    const st = strField(a, 'status', 'open').toLowerCase();
    if (st !== 'open' && st !== 'new') return false;
    if (isSnoozed(a)) return false;
    return !SUMMED_ALERT_TYPES.has(strField(a, 'type', ''));
  });
  const snoozedCount = live.alerts.filter((a) => isSnoozed(a)).length;
  /** First visit: tiles and lists wait as placeholders instead of showing J$0 / 0 / empty messages. */
  const firstLoading = shell.loading && !shell.overview;
  const { isPhone } = useInventoryPhone();
  const missingCars = live.kitVehicles.filter((v) => v.missingLines + v.shortLines > 0);
  const missingItems = missingCars.reduce((n, v) => n + v.missingLines + v.shortLines, 0);
  const done = alertsForm.resolvedAlertRows;
  const { show, strip } = usePhoneSections<'todo' | 'kits' | 'done'>('Overview', [
    { id: 'todo', label: 'To do' },
    { id: 'kits', label: 'Car kits' },
    ...(done.length ? [{ id: 'done' as const, label: 'Done' }] : []),
  ]);
  return (
    <div className="fleet-inventory-stitch inventory-stitch-root">
      <div className="max-w-[1440px] w-full mx-auto md:px-8 md:py-10 flex flex-col gap-6 md:gap-8">

        {isPhone ? (
          <>
            <InventoryPhoneSectionHeader title="Overview" />
            {strip}
            <PhoneFooter className="fleet-inventory-stitch">
              <button type="button" onClick={() => shell.setTab('alerts')} className="h-12 w-full rounded-[14px] bg-surface-container-lowest text-[16px] font-semibold flex items-center justify-center gap-2">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">notifications</span>
                All alerts{snoozedCount > 0 ? ` · ${snoozedCount} snoozed` : ''}
              </button>
            </PhoneFooter>
          </>
        ) : null}

        {!isPhone ? (
          <InventoryDesktopHeader
            actions={
              <>
                <button type="button" onClick={() => shell.openModal('inventory-settings')} aria-label="Settings" title="Settings" className="w-12 h-12 rounded-[14px] bg-surface-container-lowest flex items-center justify-center">
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">settings</span>
                </button>
                <InventoryOverflowMenu items={form.headerMoreMenuItems} title="More options" />
                <InventoryHistoryButton />
                {!shell.readOnly ? (
                  <>
                    <button type="button" onClick={() => shell.openModal('receive')} className="h-12 px-4 flex items-center gap-2 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold">
                      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">inbox</span>
                      <span>Receive</span>
                    </button>
                    <button type="button" onClick={() => shell.openIssue()} className="h-12 px-5 flex items-center gap-2 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold">
                      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">grid_view</span>
                      <span>Issue</span>
                    </button>
                  </>
                ) : null}
                  </>
            }
          />
        ) : null}

        {!isPhone ? <InventoryTabsRow /> : null}

        {/* Four number cards, each with a coloured top line and a round icon (phone: they are on the Inventory home) */}
        <NotOnPhone>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 md:gap-6">
          <StatCard wide bar="#4f46e5" iconBg="rgba(226,223,255,0.6)" iconFg="#4f46e5" icon="paid"
            value={firstLoading ? <ValueSkeleton className="h-9 w-48" /> : live.totalStockValue}
            label="Stock value">
            {firstLoading ? <ValueSkeleton className="h-3 w-40" /> : <>{live.inStoreValue} in store · {live.onCarsValue} on cars</>}
          </StatCard>
          <StatCard bar="#d97706" iconBg="#fef3c7" iconFg="#d97706" icon="warning"
            value={firstLoading ? <ValueSkeleton className="h-9 w-12" /> : <span data-testid="low-or-out-count">{live.lowStockCount}</span>}
            label="Low or out of stock">
            {firstLoading ? (
              <ValueSkeleton className="h-3 w-40" />
            ) : live.lowOrOut.length && isPhone ? (
              <span data-testid="low-or-out-list">{live.lowOrOut.map((n) => n.name).join(', ')}</span>
            ) : live.lowOrOut.length ? (
              <ul data-testid="low-or-out-list">
                {live.lowOrOut.map((n) => <li key={n.itemId}>{storeNeedLabel(n)}</li>)}
              </ul>
            ) : (
              'The store covers what the cars need'
            )}
          </StatCard>
          <StatCard bar="#059669" iconBg="#ecfdf5" iconFg="#059669" icon="directions_car"
            value={firstLoading ? <ValueSkeleton className="h-9 w-20" /> : <>{live.kitFullCount} of {live.kitVehicleCount}</>}
            label="Cars with a full kit">
            {firstLoading ? (
              <ValueSkeleton className="h-3 w-32" />
            ) : missingCars.length ? (
              <span className="text-[#e11d48]">{missingCars.length} car{missingCars.length === 1 ? '' : 's'} missing {missingItems} item{missingItems === 1 ? '' : 's'}</span>
            ) : (
              'Every car has its full kit'
            )}
          </StatCard>
          <StatCard wide bar="#d97706" iconBg="#fef3c7" iconFg="#d97706" icon="build"
            value={firstLoading ? <ValueSkeleton className="h-9 w-12" /> : live.assetsFaulty + live.assetsLost + live.assetsInRepair}
            label="Equipment needing attention">
            {firstLoading ? <ValueSkeleton className="h-3 w-40" /> : <>{live.assetsFaulty} faulty · {live.assetsLost} lost · {live.assetsInRepair} in repair</>}
          </StatCard>
        </div>
        </NotOnPhone>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">

          {/* Needs action */}
          {show('todo') ? (
          <section className="xl:col-span-8 inv-card max-md:!bg-transparent max-md:!border-0 max-md:!shadow-none max-md:p-0 p-5 md:p-6">
            <div className="flex items-start justify-between gap-4 mb-4 max-md:hidden">
              <div className="min-w-0">
                <h2 className="font-headline-md text-headline-md text-on-surface">Needs action</h2>
                <p className="text-[13px] leading-[18px] text-on-surface-variant mt-1">Alerts, driver reports and missing kit items</p>
              </div>
              <button type="button" onClick={() => shell.setTab('alerts')} className="shrink-0 self-start h-11 px-4 rounded-[14px] bg-surface-container-lowest text-[13px] font-semibold flex items-center gap-2" data-testid="overview-all-alerts">
                <span aria-hidden="true" className="material-symbols-outlined text-[18px]">notifications</span>
                <span>All alerts{snoozedCount > 0 ? ` · ${snoozedCount} snoozed` : ''}</span>
              </button>
            </div>

            <div className="flex flex-col max-md:gap-2.5 md:divide-y divide-[#eef0f6] md:border-t border-[#eef0f6]">
              {firstLoading ? <ListSkeleton rows={3} itemClassName="h-12" className="py-4" /> : null}

              {openAlerts.map((a, idx) => {
                const row = buildAlertRow(a);
                const canMarkDone = isStoredAlert(a) && !shell.readOnly;
                return (
                  <ActionRow key={row.id || String(idx)} testId="overview-alert" tone={row.severity === 'critical' ? 'rose' : 'lilac'} icon="notifications"
                    title={<>{row.vehiclePlate ? <span className="mr-1.5">{row.vehiclePlate}</span> : null}{row.title}</>}
                    sub={[row.message, row.assigneeLabel ? `Assigned to ${row.assigneeLabel}` : ''].filter(Boolean).join(' · ')}
                    actions={[
                      ...(canMarkDone ? [{ label: 'Mark done', icon: 'check', onClick: () => void alertsForm.markDone(row.id).catch(() => undefined) }] : []),
                      { label: alertsForm.openLabel(a), icon: 'open_in_new', onClick: () => alertsForm.openRelated(a) },
                    ]} />
                );
              })}

              {missingCars.map((vehicle) => {
                const gap = vehicle.missingLines + vehicle.shortLines;
                const whole = gap >= vehicle.requiredLines;
                return (
                  <ActionRow key={vehicle.vehicleId} tone={whole ? 'rose' : 'amber'} icon="directions_car"
                    title={<>{vehicle.plate}{whole ? ' is missing its whole kit' : ` is missing ${gap} item${gap === 1 ? '' : 's'}`}</>}
                    sub={[`${vehicle.missingLines} missing`, vehicle.shortLines ? `${vehicle.shortLines} short` : '', `${vehicle.okLines} of ${vehicle.requiredLines} OK`].filter(Boolean).join(' · ')}
                    actions={shell.readOnly ? [] : [{ label: 'Issue kit', icon: 'send', onClick: () => shell.openIssue({ vehicleId: vehicle.vehicleId }), testId: 'overview-issue-kit', plate: vehicle.plate }]} />
                );
              })}

              {driverReports.map((a) => (
                <ActionRow key={strField(a, 'id', '')} testId="overview-driver-report" tone="rose" icon="campaign"
                  title={
                    <>
                      {strField(a, 'title', 'Driver report')}
                      {strField(a, 'review_reason', '') === 'VEHICLE_NOT_YOURS_AT_CAPTURE' ? (
                        <span className="ml-2 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[12px] font-semibold text-amber-900" data-testid="report-needs-check">
                          Check this: saved on the driver's phone for a car that wasn't theirs then
                        </span>
                      ) : null}
                    </>
                  }
                  sub={strField(a, 'note', '')}
                  actions={[{ label: 'Open record', icon: 'open_in_new', onClick: () => shell.openGap('driver-report-update', { reportId: strField(a, 'report_id', '') }) }]} />
              ))}

              {live.lowOrOut.length > 0 ? (
                <ActionRow tone="amber" icon="inventory_2"
                  title={`${live.lowStockCount} kit item${live.lowStockCount === 1 ? '' : 's'} low or out in the store`}
                  sub={live.lowStockLabel} />
              ) : null}

              {live.assetsFaulty > 0 ? (
                <ActionRow tone="rose" icon="report_problem"
                  title={`${live.assetsFaulty} tracked asset${live.assetsFaulty === 1 ? '' : 's'} marked faulty`}
                  sub="Review in Stock → Serial-numbered"
                  actions={[{ label: 'View equipment', icon: 'qr_code_2', onClick: () => shell.setTab('assets') }]} />
              ) : null}

              {live.assetsLost > 0 ? (
                <ActionRow tone="rose" icon="location_off"
                  title={`${live.assetsLost} asset${live.assetsLost === 1 ? '' : 's'} reported lost`}
                  sub="Confirm custody in Stock → Serial-numbered"
                  actions={[{ label: 'View equipment', icon: 'qr_code_2', onClick: () => shell.setTab('assets') }]} />
              ) : null}

              {live.assetsInRepair > 0 ? (
                <ActionRow tone="lilac" icon="build"
                  title={`${live.assetsInRepair} asset${live.assetsInRepair === 1 ? '' : 's'} in repair`}
                  sub="Track return to fleet"
                  actions={[{ label: 'View equipment', icon: 'qr_code_2', onClick: () => shell.setTab('assets') }]} />
              ) : null}

              {!firstLoading &&
              driverReports.length === 0 &&
              openAlerts.length === 0 &&
              missingCars.length === 0 &&
              live.lowStockCount === 0 &&
              live.assetsFaulty + live.assetsLost + live.assetsInRepair === 0 ? (
                <div className="py-6 flex items-center gap-3 text-[15px] text-on-surface-variant">
                  <span className="w-10 h-10 rounded-full bg-[#ecfdf5] text-[#059669] flex items-center justify-center shrink-0">
                    <span aria-hidden="true" className="material-symbols-outlined text-[20px]">check</span>
                  </span>
                  Nothing needs action right now.
                </div>
              ) : null}
            </div>
          </section>
          ) : null}

          <div className="xl:col-span-4 flex flex-col gap-6">
            {/* Kit completeness: plate chip, gradient bar, "7 of 9 items in the car" */}
            {show('kits') ? (
            <section className="inv-card p-5 max-md:p-4 md:p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3 max-md:hidden">
                <h3 className="font-headline-md text-headline-md text-on-surface">Kit completeness</h3>
                <span className="text-[13px] font-semibold text-on-surface-variant tabular-nums">{firstLoading ? null : <>{live.kitVehicleCount} car{live.kitVehicleCount === 1 ? '' : 's'}</>}</span>
              </div>
              <div className="flex flex-col divide-y divide-[#eef0f6]">
                {firstLoading ? (
                  <ListSkeleton rows={3} itemClassName="h-8" />
                ) : live.kitVehicles.length === 0 ? (
                  <p className="text-[13px] text-on-surface-variant py-2">No vehicle kits set up yet.</p>
                ) : (
                  live.kitVehicles.map((vehicle) => {
                    const full = vehicle.pct >= 100;
                    return (
                      <div key={vehicle.vehicleId} className="min-h-[56px] py-2 flex items-center gap-3">
                        <span className="inv-plate shrink-0">{vehicle.plate}</span>
                        <div className="flex-1 min-w-0">
                          <div className={`inv-bar mb-1 ${vehicle.pct <= 0 ? 'is-empty' : ''}`}>
                            <span style={{ width: `${Math.max(vehicle.pct, vehicle.pct <= 0 ? 4 : 0)}%` }} />
                          </div>
                          <span className="text-[13px] text-on-surface-variant">{vehicle.okLines} of {vehicle.requiredLines} items in the car</span>
                        </div>
                        <span className={`text-[13px] font-semibold tabular-nums shrink-0 ${full ? 'text-[#059669]' : vehicle.pct <= 0 ? 'text-[#e11d48]' : 'text-[#d97706]'}`}>{vehicle.pct}%</span>
                      </div>
                    );
                  })
                )}
              </div>
              <button type="button" onClick={() => shell.setTab('vehicle-kits')} className="w-full h-12 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center justify-center gap-2">
                <span>Open Vehicle kits</span>
                <span aria-hidden="true" className="material-symbols-outlined text-[18px]">arrow_forward</span>
              </button>
            </section>
            ) : null}

            {alertsForm.resolvedAlertRows.length > 0 && show('done') ? (
              <section className="inv-card p-5 md:p-6 flex flex-col gap-4" data-testid="overview-recently-done">
                <div className="flex items-center gap-2 max-md:hidden">
                  <span aria-hidden="true" className="material-symbols-outlined text-on-surface text-[20px]">history</span>
                  <h3 className="font-headline-sm text-headline-sm text-on-surface">Recently done</h3>
                </div>
                <div className="flex flex-col gap-4">
                  {alertsForm.resolvedAlertRows.map((row) => (
                    <div key={row.id} className="flex items-start gap-3">
                      <span className="w-6 h-6 rounded-full bg-[#ecfdf5] text-[#059669] flex items-center justify-center shrink-0 mt-0.5">
                        <span aria-hidden="true" className="material-symbols-outlined text-[16px]">check</span>
                      </span>
                      <div className="flex flex-col min-w-0">
                        <span className="text-[15px] font-semibold text-on-surface truncate">{row.title}</span>
                        <span className="text-[13px] text-on-surface-variant">Resolved by {row.resolverLabel} · {row.whenLabel}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

const ROW_BTN = 'h-11 px-3.5 rounded-[14px] bg-surface-container-lowest text-[13px] font-semibold whitespace-nowrap';

const TONES = {
  lilac: 'bg-[rgba(226,223,255,0.6)] text-[#4f46e5]',
  amber: 'bg-[#fef3c7] text-[#d97706]',
  rose: 'bg-[#ffe4e6] text-[#e11d48]',
  green: 'bg-[#ecfdf5] text-[#059669]',
} as const;

type RowAction = { label: string; icon: string; onClick: () => void; testId?: string; plate?: string };

/** One Needs action row: round coloured icon, bold title, grey line, buttons on the right. Phone: tap the row, or ⋯ when there is more than one thing to do. */
function ActionRow({
  tone,
  icon,
  title,
  sub,
  testId,
  actions = [],
}: {
  tone: keyof typeof TONES;
  icon: string;
  title: ReactNode;
  sub?: string;
  testId?: string;
  actions?: RowAction[];
}) {
  const { isPhone } = useInventoryPhone();
  const [menu, setMenu] = useState(false);
  const badge = (
    <span className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${TONES[tone]}`}>
      <span aria-hidden="true" className="material-symbols-outlined text-[20px]">{icon}</span>
    </span>
  );
  if (isPhone) {
    const main = actions[actions.length - 1];
    return (
      <>
        <PhoneRow testId={testId} lead={badge} title={title} sub={sub || undefined} onClick={main?.onClick} onMore={actions.length > 1 ? () => setMenu(true) : undefined} moreLabel="More actions" />
        <InventoryActionSheet open={menu} title={typeof title === 'string' ? title : 'Alert'} subtitle={sub} onClose={() => setMenu(false)} rows={actions} />
      </>
    );
  }
  return (
    <div className="min-h-16 py-3 flex items-center justify-between gap-3" data-testid={testId}>
      <div className="flex items-center gap-3.5 min-w-0">
        {badge}
        <div className="min-w-0">
          <p className="text-[15px] leading-5 font-semibold text-on-surface md:truncate">{title}</p>
          {sub ? <p className="text-[13px] leading-[18px] text-on-surface-variant md:truncate">{sub}</p> : null}
        </div>
      </div>
      {actions.length ? (
        <div className="flex flex-wrap justify-end items-center gap-2 shrink-0 md:ml-4">
          {actions.map((a) => (
            <button key={a.label} type="button" onClick={a.onClick} className={ROW_BTN} data-testid={a.testId} data-plate={a.plate}>{a.label}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Number card: coloured line on top, round icon, big number, bold label, grey detail. */
function StatCard({
  wide = false,
  bar,
  iconBg,
  iconFg,
  icon,
  value,
  label,
  children,
}: {
  /** Phone: the card takes the whole row (Stock value, Equipment). */
  wide?: boolean;
  bar: string;
  iconBg: string;
  iconFg: string;
  icon: string;
  value: ReactNode;
  label: string;
  children?: ReactNode;
}) {
  return (
    <div className={`relative inv-card overflow-hidden p-5 md:p-6 ${wide ? 'col-span-2 xl:col-span-1' : 'col-span-1'}`}>
      <div className="absolute top-0 left-0 right-0 h-1" style={{ background: bar }} aria-hidden="true" />
      <span className="w-11 h-11 rounded-full flex items-center justify-center mb-4 max-md:hidden" style={{ background: iconBg, color: iconFg }}>
        <span aria-hidden="true" className="material-symbols-outlined text-[22px]">{icon}</span>
      </span>
      <div className="font-stat-lg text-stat-lg text-on-surface tabular-nums">{value}</div>
      <div className="text-[15px] leading-5 font-semibold text-on-surface mt-1">{label}</div>
      <div className="text-[13px] leading-[18px] text-on-surface-variant mt-1.5">{children}</div>
    </div>
  );
}
