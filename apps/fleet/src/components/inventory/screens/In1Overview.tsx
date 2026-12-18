/** Ported from Stitch — do not simplify layout (audit §0.4). */
import { useIn1OverviewForm } from './hooks/useIn1OverviewForm';
import { InventoryOverflowMenu } from '../InventoryOverflowMenu';
import { InventoryHistoryButton, InventoryPrimaryTabs } from '../InventoryPrimaryTabs';
import { useInventoryLive } from '../inventoryLive';
import { chainCheckLine, storeNeedLabel, strField } from '../inventoryData';
import { buildAlertRow } from '../inventoryViewRows';
import { useInventoryShell } from '../InventoryShellContext';
import { useFleetTimezone } from '../../../utils/timezoneDisplay';
import { ListSkeleton, ValueSkeleton } from '../../ui/LoadingSkeletons';
import { isSnoozed, isStoredAlert, useIn13AlertsForm } from './hooks/useIn13AlertsForm';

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
  return (
    <div className="fleet-inventory-stitch inventory-stitch-root">
      <div className="inventory-stitch-main"><div className="flex flex-col w-full">
      <div className="max-w-[1440px] w-full mx-auto px-margin-desktop py-space-xl flex flex-col gap-space-xl">

      <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-lg">
      <div className="flex flex-col gap-space-xs">
      <div className="flex items-center gap-space-md">
      <h1 className="font-headline-xl text-headline-xl text-on-surface tracking-tight font-bold">
                  Inventory & Asset Management
                </h1>
      </div>
      <p className="font-body-md text-body-md text-on-surface-variant">
                What you have, where it is, and what every car is missing.
              </p>
      <div className="flex items-center gap-space-xs mt-space-xs">
      <span className="relative flex h-2 w-2">
      {nightlyBad ? (
      <span className="relative inline-flex rounded-full h-2 w-2 bg-error"></span>
      ) : (
      <>
      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-on-surface opacity-75"></span>
      <span className="relative inline-flex rounded-full h-2 w-2 bg-on-surface"></span>
      </>
      )}
      </span>
      <span className={`font-body-sm text-body-sm ${nightlyBad ? 'text-error font-semibold' : 'text-on-surface'}`} data-testid="nightly-check-line">
                  {nightly.text}
                </span>
      </div>
      </div>

      <div className="flex items-center gap-space-sm shrink-0">
      <button type="button" onClick={() => shell.openModal('inventory-settings')} aria-label="Settings" className="h-9 px-space-md flex items-center justify-center rounded-lg bg-surface-container-lowest text-on-surface hover:bg-surface-container transition-colors shadow-sm" title="Settings">
      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">settings</span>
      </button>
      <InventoryOverflowMenu
        items={form.headerMoreMenuItems}
        className="h-9 px-space-md flex items-center justify-center rounded-lg bg-surface-container-lowest shadow-sm"
        title="More Options"
      />
      <InventoryHistoryButton />
      {!shell.readOnly ? (
      <>
      <button type="button" onClick={() => shell.openModal('receive')} className="h-9 px-space-lg flex items-center gap-space-xs rounded-lg bg-surface-container-lowest text-on-surface hover:bg-surface-container transition-colors shadow-sm font-body-sm text-body-sm font-medium">
      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">move_to_inbox</span>
      <span>Receive</span>
      </button>
      <button type="button" onClick={() => shell.openIssue()} className="h-9 px-space-lg flex items-center gap-space-xs rounded-lg bg-primary text-on-primary hover:bg-primary/90 transition-all shadow-sm font-body-sm text-body-sm font-medium active:scale-95">
      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">grid_view</span>
      <span>Issue</span>
      </button>
      </>
      ) : null}
      </div>
      </div>

      <InventoryPrimaryTabs variant="pill" />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-space-md">

      <div className="p-space-lg rounded-xl bg-surface-container-lowest shadow-sm flex flex-col justify-between gap-space-md">
      <span className="font-body-sm text-body-sm text-on-surface-variant font-medium">Stock value</span>
      <div className="flex flex-col gap-1">
      <span className="font-label-price text-headline-sm text-on-surface tracking-tight">{firstLoading ? <ValueSkeleton /> : live.totalStockValue}</span>
      <span className="font-label-code text-caption text-on-surface-variant">{firstLoading ? <ValueSkeleton className="h-3 w-40" /> : <>{live.inStoreValue} in store · {live.onCarsValue} on cars</>}</span>
      </div>
      </div>

      <div className="p-space-lg rounded-xl bg-surface-container-lowest shadow-sm flex flex-col justify-between gap-space-md">
      <span className="font-body-sm text-body-sm text-on-surface-variant font-medium">Low or out of stock</span>
      <div className="flex flex-col gap-1">
      <span className="font-label-code text-headline-sm text-on-surface tracking-tight font-bold" data-testid="low-or-out-count">{firstLoading ? <ValueSkeleton className="h-7 w-12" /> : live.lowStockCount}</span>
      {firstLoading ? (
      <ValueSkeleton className="h-3 w-40" />
      ) : live.lowOrOut.length ? (
      <ul className="font-body-sm text-body-sm text-tertiary font-medium" data-testid="low-or-out-list">
      {live.lowOrOut.map((n) => <li key={n.itemId}>{storeNeedLabel(n)}</li>)}
      </ul>
      ) : (
      <span className="font-body-sm text-body-sm text-on-surface-variant">The store covers what the cars need</span>
      )}
      </div>
      </div>

      <div className="p-space-lg rounded-xl bg-surface-container-lowest shadow-sm flex flex-col justify-between gap-space-md">
      <span className="font-body-sm text-body-sm text-on-surface-variant font-medium">Cars with a full kit</span>
      <div className="flex flex-col gap-1">
      <span className="font-label-code text-headline-sm text-on-surface tracking-tight font-bold">{firstLoading ? <ValueSkeleton className="h-7 w-20" /> : <>{live.kitFullCount} of {live.kitVehicleCount}</>}</span>
      {firstLoading ? (
      <ValueSkeleton className="h-3 w-32" />
      ) : (
      <span className="font-body-sm text-body-sm text-error font-medium">{Math.max(0, live.kitVehicleCount - live.kitFullCount)} cars missing items</span>
      )}
      </div>
      </div>

      <div className="p-space-lg rounded-xl bg-surface-container-lowest shadow-sm flex flex-col justify-between gap-space-md">
      <span className="font-body-sm text-body-sm text-on-surface-variant font-medium">Equipment needing attention</span>
      <div className="flex flex-col gap-1">
      <span className="font-label-code text-headline-sm text-on-surface tracking-tight font-bold">
                  {firstLoading ? <ValueSkeleton className="h-7 w-12" /> : live.assetsFaulty + live.assetsLost + live.assetsInRepair}
                </span>
      <span className="font-body-sm text-body-sm text-on-surface-variant font-medium">
                  {firstLoading ? <ValueSkeleton className="h-3 w-40" /> : <>{live.assetsFaulty} faulty · {live.assetsLost} lost · {live.assetsInRepair} in repair</>}
                </span>
      </div>
      </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-xl items-start">

      <div className="lg:col-span-8 flex flex-col rounded-xl bg-surface-container-lowest shadow-sm overflow-hidden">
      <div className="p-space-lg flex flex-col sm:flex-row sm:items-start justify-between gap-space-md bg-surface-container-lowest">
      <div className="flex flex-col gap-space-xs">
      <h2 className="font-headline-sm text-headline-sm text-on-surface font-semibold tracking-tight">Needs action</h2>
      <p className="font-body-sm text-body-sm text-on-surface-variant">Alerts, driver reports and missing kit items</p>
      </div>
      <button type="button" onClick={() => shell.setTab('alerts')} className="shrink-0 self-start h-9 px-space-md rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface transition-colors font-body-sm text-body-sm font-medium flex items-center gap-space-xs" data-testid="overview-all-alerts">
      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">notifications</span>
      <span>All alerts{snoozedCount > 0 ? ` · ${snoozedCount} snoozed` : ''}</span>
      </button>
      </div>

      <div className="flex flex-col">

      {firstLoading ? <ListSkeleton rows={3} itemClassName="h-12" className="p-space-lg" /> : null}

      {openAlerts.map((a, idx) => {
        const row = buildAlertRow(a);
        const canMarkDone = isStoredAlert(a) && !shell.readOnly;
        return (
        <div key={row.id || String(idx)}>
          {idx > 0 ? <div className="h-px w-full bg-surface-container-low"></div> : null}
          <div className="p-space-lg flex flex-col sm:flex-row sm:items-center justify-between gap-space-md bg-surface-container-lowest hover:bg-surface-container-low transition-colors" data-testid="overview-alert">
            <div className="flex items-center gap-space-md min-w-0">
              <div className="relative shrink-0 w-9 h-9 rounded-lg bg-surface-container flex items-center justify-center text-on-surface">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">notifications</span>
                {row.severity === 'critical' ? (
                  <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-error ring-2 ring-surface-container-lowest"></span>
                ) : null}
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body-sm text-body-sm text-on-surface font-medium truncate">
                  {row.vehiclePlate ? <span className="font-label-plate text-label-plate tracking-wider mr-space-xs">{row.vehiclePlate}</span> : null}
                  {row.title}
                </span>
                {row.message ? <span className="font-label-code text-caption text-on-surface-variant truncate">{row.message}</span> : null}
                {row.assigneeLabel ? <span className="font-caption text-caption text-secondary">Assigned: {row.assigneeLabel}</span> : null}
              </div>
            </div>
            <div className="flex items-center gap-space-xs shrink-0">
              {canMarkDone ? (
              <button type="button" onClick={() => void alertsForm.markDone(row.id).catch(() => undefined)} className="h-8 px-space-md rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface transition-colors font-body-sm text-body-sm font-medium">
                Mark done
              </button>
              ) : null}
              <button type="button" onClick={() => alertsForm.openRelated(a)} className="h-8 px-space-md rounded-lg bg-primary text-on-primary hover:bg-primary/90 transition-all font-body-sm text-body-sm font-medium shadow-sm">
                {alertsForm.openLabel(a)}
              </button>
            </div>
          </div>
        </div>
        );
      })}

      {openAlerts.length > 0 && live.kitVehicles.some((v) => v.missingLines + v.shortLines > 0) ? (
        <div className="h-px w-full bg-surface-container-low"></div>
      ) : null}

      {live.kitVehicles.filter((v) => v.missingLines + v.shortLines > 0).map((vehicle, idx) => (
        <div key={vehicle.vehicleId}>
          {idx > 0 ? <div className="h-px w-full bg-surface-container-low"></div> : null}
          <div className="p-space-lg flex flex-col sm:flex-row sm:items-center justify-between gap-space-md bg-surface-container-lowest hover:bg-surface-container-low transition-colors">
            <div className="flex items-center gap-space-md min-w-0">
              <div className="relative shrink-0 w-9 h-9 rounded-lg bg-surface-container flex items-center justify-center text-on-surface">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">directions_car</span>
                <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-error ring-2 ring-surface-container-lowest"></span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body-sm text-body-sm text-on-surface font-medium truncate">
                  <span className="font-label-plate text-label-plate tracking-wider">{vehicle.plate}</span>
                  {vehicle.missingLines + vehicle.shortLines >= vehicle.requiredLines
                    ? ' is missing its whole kit'
                    : ` is missing ${vehicle.missingLines + vehicle.shortLines} item${vehicle.missingLines + vehicle.shortLines === 1 ? '' : 's'}`}
                </span>
                <span className="font-label-code text-caption text-error font-medium">
                  {vehicle.missingLines + vehicle.shortLines} missing · {vehicle.okLines} of {vehicle.requiredLines} OK
                </span>
              </div>
            </div>
            {!shell.readOnly ? (
            <button type="button" onClick={() => shell.openIssue({ vehicleId: vehicle.vehicleId })} className="shrink-0 h-8 px-space-md rounded-lg bg-primary text-on-primary hover:bg-primary/90 transition-all font-body-sm text-body-sm font-medium active:scale-95 shadow-sm" data-testid="overview-issue-kit" data-plate={vehicle.plate}>
              Issue kit
            </button>
            ) : null}
          </div>
        </div>
      ))}

      {driverReports.map((a) => (
        <div key={strField(a, 'id', '')}>
          <div className="h-px w-full bg-surface-container-low"></div>
          <div className="p-space-lg flex flex-col sm:flex-row sm:items-center justify-between gap-space-md bg-surface-container-lowest hover:bg-surface-container-low transition-colors" data-testid="overview-driver-report">
            <div className="flex items-center gap-space-md min-w-0">
              <div className="shrink-0 w-9 h-9 rounded-lg bg-surface-container flex items-center justify-center text-on-surface">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">campaign</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body-sm text-body-sm text-on-surface font-medium truncate">{strField(a, 'title', 'Driver report')}</span>
                {strField(a, 'review_reason', '') === 'VEHICLE_NOT_YOURS_AT_CAPTURE' ? (
                  <span className="mt-1 w-fit rounded-full bg-amber-100 px-2 py-0.5 text-[12px] font-semibold text-amber-900" data-testid="report-needs-check">
                    Check this: saved on the driver's phone for a car that wasn't theirs then
                  </span>
                ) : null}
                {a.note ? <span className="font-label-code text-caption text-on-surface-variant truncate">{strField(a, 'note', '')}</span> : null}
              </div>
            </div>
            <button type="button" onClick={() => shell.openGap('driver-report-update', { reportId: strField(a, 'report_id', '') })} className="shrink-0 h-8 px-space-md rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface transition-colors font-body-sm text-body-sm font-medium">
              Open record
            </button>
          </div>
        </div>
      ))}

      {live.lowOrOut.length > 0 ? (
        <>
          <div className="h-px w-full bg-surface-container-low"></div>
          <div className="p-space-lg flex flex-col sm:flex-row sm:items-center justify-between gap-space-md bg-surface-container-lowest hover:bg-surface-container-low transition-colors">
            <div className="flex items-center gap-space-md min-w-0">
              <div className="shrink-0 w-9 h-9 rounded-lg bg-surface-container flex items-center justify-center text-on-surface">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">inventory_2</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body-sm text-body-sm text-on-surface font-medium truncate">
                  {live.lowStockCount} kit item{live.lowStockCount === 1 ? '' : 's'} low or out in the store
                </span>
                <span className="font-label-code text-caption text-on-surface-variant">
                  {live.lowStockLabel}
                </span>
              </div>
            </div>
          </div>
        </>
      ) : null}

      {live.assetsFaulty > 0 ? (
        <>
          <div className="h-px w-full bg-surface-container-low"></div>
          <div className="p-space-lg flex flex-col sm:flex-row sm:items-center justify-between gap-space-md bg-surface-container-lowest hover:bg-surface-container-low transition-colors">
            <div className="flex items-center gap-space-md min-w-0">
              <div className="shrink-0 w-9 h-9 rounded-lg bg-surface-container flex items-center justify-center text-on-surface">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">report_problem</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body-sm text-body-sm text-on-surface font-medium truncate">
                  {live.assetsFaulty} tracked asset{live.assetsFaulty === 1 ? '' : 's'} marked faulty
                </span>
                <span className="font-label-code text-caption text-error font-medium">Review in Stock → Serial-numbered</span>
              </div>
            </div>
            <button type="button" onClick={() => shell.setTab('assets')} className="shrink-0 h-8 px-space-md rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface transition-colors font-body-sm text-body-sm font-medium">
              View equipment
            </button>
          </div>
        </>
      ) : null}

      {live.assetsLost > 0 ? (
        <>
          <div className="h-px w-full bg-surface-container-low"></div>
          <div className="p-space-lg flex flex-col sm:flex-row sm:items-center justify-between gap-space-md bg-surface-container-lowest hover:bg-surface-container-low transition-colors">
            <div className="flex items-center gap-space-md min-w-0">
              <div className="shrink-0 w-9 h-9 rounded-lg bg-surface-container flex items-center justify-center text-on-surface">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">location_off</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body-sm text-body-sm text-on-surface font-medium truncate">
                  {live.assetsLost} asset{live.assetsLost === 1 ? '' : 's'} reported lost
                </span>
                <span className="font-label-code text-caption text-on-surface-variant">Confirm custody in Stock → Serial-numbered</span>
              </div>
            </div>
            <button type="button" onClick={() => shell.setTab('assets')} className="shrink-0 h-8 px-space-md rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface transition-colors font-body-sm text-body-sm font-medium">
              View equipment
            </button>
          </div>
        </>
      ) : null}

      {live.assetsInRepair > 0 ? (
        <>
          <div className="h-px w-full bg-surface-container-low"></div>
          <div className="p-space-lg flex flex-col sm:flex-row sm:items-center justify-between gap-space-md bg-surface-container-lowest hover:bg-surface-container-low transition-colors">
            <div className="flex items-center gap-space-md min-w-0">
              <div className="shrink-0 w-9 h-9 rounded-lg bg-surface-container flex items-center justify-center text-on-surface">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">build</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body-sm text-body-sm text-on-surface font-medium truncate">
                  {live.assetsInRepair} asset{live.assetsInRepair === 1 ? '' : 's'} in repair
                </span>
                <span className="font-label-code text-caption text-on-surface-variant">Track return to fleet</span>
              </div>
            </div>
            <button type="button" onClick={() => shell.setTab('assets')} className="shrink-0 h-8 px-space-md rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface transition-colors font-body-sm text-body-sm font-medium">
              View equipment
            </button>
          </div>
        </>
      ) : null}

      {!firstLoading &&
      driverReports.length === 0 &&
      openAlerts.length === 0 &&
      live.kitVehicles.every((v) => v.missingLines + v.shortLines === 0) &&
      live.lowStockCount === 0 &&
      live.assetsFaulty + live.assetsLost + live.assetsInRepair === 0 ? (
        <div className="p-space-lg font-body-sm text-body-sm text-on-surface-variant">Nothing needs action right now.</div>
      ) : null}
      </div>
      </div>

      <div className="lg:col-span-4 flex flex-col gap-space-xl">

      <div className="p-space-lg rounded-xl bg-surface-container-lowest shadow-sm flex flex-col gap-space-lg">
      <div className="flex items-center justify-between">
      <h3 className="font-headline-sm text-headline-sm text-on-surface font-semibold tracking-tight">Kit completeness</h3>
      <span className="font-label-code text-caption text-secondary">{firstLoading ? null : <>{live.kitVehicleCount} cars</>}</span>
      </div>

      <div className="flex flex-col gap-space-lg">
      {firstLoading ? (
        <ListSkeleton rows={3} itemClassName="h-8" />
      ) : live.kitVehicles.length === 0 ? (
        <p className="font-body-sm text-body-sm text-on-surface-variant">No vehicle kits configured yet.</p>
      ) : (
        live.kitVehicles.map((vehicle) => (
          <div key={vehicle.vehicleId} className="flex flex-col gap-space-xs">
            <div className="flex items-center justify-between">
              <span className="font-label-plate text-label-plate text-on-surface">{vehicle.plate}</span>
            </div>
            <div className="w-full h-2 rounded-full bg-surface-container overflow-hidden">
              <div
                className={`h-full transition-all ${vehicle.pct >= 100 ? 'bg-secondary' : vehicle.pct > 0 ? 'bg-secondary' : 'bg-error'}`}
                style={{ width: `${vehicle.pct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-caption font-label-code text-secondary">
              <span className={vehicle.pct >= 100 ? '' : 'text-error font-medium'}>
                {vehicle.okLines} of {vehicle.requiredLines} items in the car
              </span>
              <span className={vehicle.pct >= 100 ? 'font-semibold text-on-surface' : 'text-error font-semibold'}>
                {vehicle.pct}%
              </span>
            </div>
          </div>
        ))
      )}
      </div>
      <button type="button" onClick={() => shell.setTab('vehicle-kits')} className="inline-flex items-center gap-space-xs self-start h-8 px-space-md rounded-lg bg-surface-container hover:bg-surface-container-high font-body-sm text-body-sm text-on-surface font-semibold mt-space-xs">
      <span>Open Vehicle kits</span>
      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">arrow_forward</span>
      </button>
      </div>

      {alertsForm.resolvedAlertRows.length > 0 ? (
      <div className="p-space-lg rounded-xl bg-surface-container-lowest shadow-sm flex flex-col gap-space-md" data-testid="overview-recently-done">
      <div className="flex items-center gap-space-sm">
      <span aria-hidden="true" className="material-symbols-outlined text-on-surface text-[20px]">history</span>
      <h3 className="font-headline-sm text-headline-sm text-on-surface font-semibold tracking-tight">Recently done</h3>
      </div>
      <div className="flex flex-col gap-space-sm">
      {alertsForm.resolvedAlertRows.map((row) => (
        <div key={row.id} className="flex items-start gap-space-sm font-body-sm text-body-sm">
          <span aria-hidden="true" className="material-symbols-outlined text-secondary text-[18px] shrink-0">check_circle</span>
          <div className="flex flex-col min-w-0">
            <span className="text-on-surface font-medium truncate">{row.title}</span>
            <span className="font-label-code text-caption text-on-surface-variant">{row.resolverLabel} · {row.whenLabel}</span>
          </div>
        </div>
      ))}
      </div>
      </div>
      ) : null}

      </div>
      </div>
      </div>
      </div></div>
    </div>
  );
}
