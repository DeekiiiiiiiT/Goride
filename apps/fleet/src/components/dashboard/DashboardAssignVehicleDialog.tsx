import { useMemo, useState } from 'react';
import { Car, Clock, Search, X } from 'lucide-react';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
} from '../ui/responsive-dialog';
import { cn } from '../ui/utils';
import { pathForPageId } from '../../navigation/pageRegistry';
import '../drivers/look/driversLook.css';
import '../drivers/look/B.css';

export type AssignableVehicleOption = {
  id: string;
  label: string;
  licensePlate: string;
  image?: string;
  currentDriverName?: string;
  parked?: boolean;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  driverName: string;
  vehicles: AssignableVehicleOption[];
  currentVehicleId?: string;
  busy?: boolean;
  onConfirm: (vehicleId: string) => void;
  /** When given, the current car's row gets an Unassign button. */
  onUnassign?: () => void;
  /** Lets a section add its own classes to the pop-up. */
  contentClassName?: string;
};

/** In-app move to the Vehicles page (App listens to popstate for page changes). */
function openVehiclesPage() {
  if (typeof window === 'undefined') return;
  const path = pathForPageId('vehicles');
  if (window.location.pathname !== path) {
    window.history.pushState({ page: 'vehicles' }, '', path);
  }
  window.dispatchEvent(new PopStateEvent('popstate', { state: { page: 'vehicles' } }));
}

/**
 * Assign car pop-up (Stitch assign_car / assign_car_phone). Used by the Drivers page and the
 * Dashboard; it carries the Roam look itself so it looks the same in both places.
 */
export function DashboardAssignVehicleDialog({
  open,
  onOpenChange,
  driverName,
  vehicles,
  currentVehicleId,
  busy,
  onConfirm,
  onUnassign,
  contentClassName,
}: Props) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return vehicles;
    return vehicles.filter((v) => {
      const hay = `${v.label} ${v.licensePlate} ${v.currentDriverName || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [vehicles, query]);

  const pickable = vehicles.filter((v) => !v.parked && v.id !== currentVehicleId);
  const nothingToPick = pickable.length === 0 && !(onUnassign && currentVehicleId);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setQuery('');
      setSelectedId(null);
    }
    onOpenChange(next);
  };

  const canAssign = Boolean(selectedId) && selectedId !== currentVehicleId && !busy;
  const who = driverName.trim() || 'this driver';

  return (
    <ResponsiveDialog open={open} onOpenChange={handleOpenChange}>
      <ResponsiveDialogContent
        hideCloseButton
        className={cn(contentClassName, 'rfd rfd-dialog rfdb sm:max-w-[560px]')}
      >
        <div className="px-6 pt-6 sm:px-7 sm:pt-7">
          <div className="flex items-start justify-between gap-4">
            <ResponsiveDialogTitle className="rfdb-title text-left">Assign car</ResponsiveDialogTitle>
            <button type="button" className="rfdb-x" aria-label="Close" onClick={() => handleOpenChange(false)}>
              <X className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
          <ResponsiveDialogDescription className={cn('text-left', nothingToPick ? 'sr-only' : 'rfdb-sub mt-1')}>
            Choose a car for {who}.
          </ResponsiveDialogDescription>
        </div>

        {nothingToPick ? (
          <div className="flex flex-col items-center gap-3 px-6 py-6 text-center sm:px-7">
            <span className="rfdb-empty-icon">
              <Car className="h-6 w-6" aria-hidden="true" />
            </span>
            <p className="max-w-[360px] text-[15px] text-[var(--rfd-ink)]">
              {vehicles.length === 0
                ? 'There are no cars in the fleet yet. Add one in Vehicles first.'
                : vehicles.some((v) => v.parked)
                  ? 'No car can be assigned yet. Cars need their catalogue approval first.'
                  : `There is no other car to give ${who} right now.`}
            </p>
            <button
              type="button"
              className="inline-flex min-h-11 items-center rounded-xl px-3 text-[15px] font-semibold text-[var(--rfd-primary)] hover:bg-[var(--rfd-panel)]"
              onClick={() => {
                handleOpenChange(false);
                openVehiclesPage();
              }}
            >
              Open Vehicles
            </button>
          </div>
        ) : (
          <div className="rfdb-body flex flex-col gap-4 px-6 pb-2 pt-5 sm:px-7">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--rfd-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search plate, make or model…"
                aria-label="Search cars"
                className="rfdb-input rfdb-with-icon"
                style={{ height: 44, minHeight: 44 }}
                autoFocus
              />
            </div>

            <div role="radiogroup" aria-label="Cars" className="flex max-h-[min(420px,50vh)] flex-col gap-3 overflow-y-auto p-0.5">
              {filtered.length === 0 ? (
                <p className="py-6 text-center text-[15px] text-[var(--rfd-muted)]">
                  No car matches &ldquo;{query.trim()}&rdquo;.
                </p>
              ) : (
                filtered.map((v) => {
                  const selected = selectedId === v.id;
                  const isCurrent = currentVehicleId === v.id;
                  const disabled = Boolean(v.parked) || isCurrent;
                  const plate = v.licensePlate || 'No plate';
                  if (isCurrent && onUnassign) {
                    return (
                      <div key={v.id} className="rfdb-car rfdb-car-current">
                        <span className="h-9 w-12 shrink-0 overflow-hidden rounded-lg bg-[var(--rfd-panel)]">
                          {v.image ? (
                            <img src={v.image} alt="" className="h-full w-full bg-white object-contain" />
                          ) : (
                            <span className="flex h-full w-full items-center justify-center text-[var(--rfd-muted)]">
                              <Car className="h-5 w-5" aria-hidden="true" />
                            </span>
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] font-semibold leading-snug text-[var(--rfd-ink)] sm:truncate">{v.label}</span>
                          <span className="block truncate text-sm text-[var(--rfd-body)]">{plate} · Currently assigned</span>
                        </span>
                        <button
                          type="button"
                          className="rfd-btn rfd-btn-danger rfd-btn-sm shrink-0"
                          disabled={busy}
                          onClick={() => {
                            handleOpenChange(false);
                            onUnassign();
                          }}
                        >
                          Unassign
                        </button>
                      </div>
                    );
                  }
                  return (
                    <button
                      key={v.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={disabled || busy}
                      onClick={() => setSelectedId(v.id)}
                      className="rfdb-car"
                    >
                      <span className="h-9 w-12 shrink-0 overflow-hidden rounded-lg bg-[var(--rfd-panel)]">
                        {v.image ? (
                          <img src={v.image} alt="" className="h-full w-full bg-white object-contain" />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center text-[var(--rfd-muted)]">
                            <Car className="h-5 w-5" aria-hidden="true" />
                          </span>
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-semibold leading-snug text-[var(--rfd-ink)] sm:truncate">
                          {v.label}
                        </span>
                        <span className="block truncate text-sm text-[var(--rfd-body)]">
                          {plate}
                          {/* Phone: the status sits under the name instead of a chip that squeezes it. */}
                          <span className="sm:hidden">
                            {v.parked
                              ? ' · Approval pending'
                              : isCurrent
                                ? ' · Currently assigned'
                                : v.currentDriverName
                                  ? ` · With ${v.currentDriverName}`
                                  : ''}
                          </span>
                        </span>
                      </span>
                      {v.parked ? (
                        <span className="rfd-chip rfd-chip-neutral hidden shrink-0 sm:inline-flex">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          Approval pending
                        </span>
                      ) : isCurrent ? (
                        <span className="rfd-chip rfd-chip-neutral rfd-chip-dot hidden shrink-0 sm:inline-flex">Currently assigned</span>
                      ) : v.currentDriverName ? (
                        <span className="rfd-chip rfd-chip-neutral hidden max-w-[45%] shrink-0 truncate sm:inline-flex">
                          Currently: {v.currentDriverName}
                        </span>
                      ) : (
                        <span className="rfd-chip rfd-chip-info rfd-chip-dot shrink-0">Available</span>
                      )}
                      <span className="rfdb-radio" aria-hidden="true" />
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        <div className="mx-6 mt-2 flex items-start justify-between gap-3 pb-6 pt-4 sm:mx-7 sm:mt-4 sm:border-t sm:border-[var(--rfd-line)] sm:pb-7 sm:pt-5">
          <button
            type="button"
            className="rfd-btn rfd-btn-secondary flex-1 sm:flex-none"
            onClick={() => handleOpenChange(false)}
            disabled={busy}
          >
            Cancel
          </button>
          <div className="flex flex-1 flex-col items-stretch gap-1 sm:flex-none sm:items-end">
            <button
              type="button"
              className="rfd-btn rfd-btn-primary"
              onClick={() => selectedId && onConfirm(selectedId)}
              disabled={!canAssign}
              aria-describedby={!selectedId ? 'assign-car-hint' : undefined}
            >
              {busy ? 'Saving…' : 'Assign'}
            </button>
            {!selectedId && !busy ? (
              <span id="assign-car-hint" className="text-[13px] text-slate-500">
                Pick a car first
              </span>
            ) : null}
          </div>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
