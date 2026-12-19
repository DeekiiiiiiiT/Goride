import React, { useEffect, useMemo, useState } from 'react';
import { ListSkeleton } from '../../../../../ui/LoadingSkeletons';
import { toast } from 'sonner';
import { api } from '../../../../../../services/api';
import { btn } from '../../../../../settings/settingsLook';
import { inputCls, TollPopup as SettlePopup } from '../../../../../toll-tags/tollLook';
import { cn } from '../../../../../ui/utils';
import type { TollV2ImportReportRow } from '../tollV2ImportTypes';

type DriverRow = {
  id: string;
  name: string;
  plate?: string;
  uberDriverId?: string;
  /** The full driver record. Saving a driver replaces the whole record, so it is sent back whole. */
  raw: Record<string, unknown>;
};

export function TollV2FixDriverDialog({
  open,
  onOpenChange,
  problemRow,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  problemRow: TollV2ImportReportRow | null;
  onSaved: () => void;
}) {
  const [drivers, setDrivers] = useState<DriverRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const uberId = String(problemRow?.driver_id ?? problemRow?.ref ?? '').trim();
  const uberName = String(problemRow?.driver_name ?? 'Uber driver').trim();

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    void api
      .getDrivers()
      .then((list) => {
        const rows: DriverRow[] = (list ?? []).map((d: Record<string, unknown>) => ({
          id: String(d.id ?? d.driverId ?? ''),
          name: String(d.name ?? d.driverName ?? [d.firstName, d.lastName].filter(Boolean).join(' ')),
          plate: String(d.assignedVehiclePlate ?? d.plate ?? '').trim() || undefined,
          uberDriverId: d.uberDriverId ? String(d.uberDriverId) : undefined,
          raw: d,
        }));
        setDrivers(rows.filter((d) => d.id));
      })
      .catch(() => toast.error('Could not load drivers'))
      .finally(() => setLoading(false));
  }, [open]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return drivers;
    return drivers.filter((d) => d.name.toLowerCase().includes(q) || d.id.toLowerCase().includes(q));
  }, [drivers, search]);

  const save = async () => {
    if (!selected || !uberId) return;
    const driver = drivers.find((d) => d.id === selected);
    if (!driver) return;
    setBusy(true);
    try {
      // Only the Uber id changes; everything else on the driver is kept as it is.
      await api.saveDriver(driverWithUberId(driver.raw, driver.id, uberId));
      toast.success('Driver linked — upload the file again to read these rows');
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save driver');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettlePopup
      open={open}
      onOpenChange={onOpenChange}
      title="Fix driver"
      description="Roam will remember this Uber driver for the driver you pick."
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button type="button" className={btn.primary} disabled={!selected || busy} onClick={() => void save()}>
            This is the driver
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-2xl border border-[#e0e7ff] bg-[#f5f6fe] px-4 py-3 dark:border-indigo-900 dark:bg-indigo-950/30">
          <p className="text-[13px] font-semibold text-[#4f46e5] dark:text-indigo-300">From the Uber file</p>
          <p className="mt-1 text-[16px] font-semibold text-[#0b1026] dark:text-slate-100">{uberName || 'Unknown name'}</p>
          <p className="text-[14px] text-[#475569] dark:text-slate-400">Uber driver · Seen in this file</p>
        </div>
        <div>
          <label htmlFor="tollv2-fix-driver-search" className="mb-2 block text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">
            Search your drivers
          </label>
          <input
            id="tollv2-fix-driver-search"
            className={inputCls}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name…"
          />
        </div>
        <div className="max-h-64 space-y-2 overflow-y-auto" role="radiogroup" aria-label="Your drivers">
          {loading ? (
            <ListSkeleton rows={4} itemClassName="h-14 rounded-2xl" className="space-y-2" />
          ) : filtered.length === 0 ? (
            <p className="rounded-2xl bg-[#f8f9fe] px-4 py-6 text-center text-[14px] text-[#475569] dark:bg-slate-800/60 dark:text-slate-400">
              No driver matches that name
            </p>
          ) : (
            filtered.map((d) => (
              <label
                key={d.id}
                className={cn(
                  'flex min-h-[56px] cursor-pointer items-center gap-3 rounded-2xl border-[1.5px] px-4 py-3 transition',
                  selected === d.id
                    ? 'border-[#4f46e5] bg-[#f5f6fe] dark:bg-indigo-950/40'
                    : 'border-[#e2e8f0] bg-white hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900',
                )}
              >
                <input
                  type="radio"
                  name="driver-pick"
                  className="h-5 w-5 accent-[#4f46e5]"
                  checked={selected === d.id}
                  onChange={() => setSelected(d.id)}
                />
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#e0e7ff] text-[13px] font-bold text-[#4338ca]" aria-hidden>
                  {initials(d.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{d.name}</span>
                  {d.plate ? <span className="text-[13px] text-[#475569] dark:text-slate-400">{d.plate}</span> : null}
                </span>
              </label>
            ))
          )}
        </div>
      </div>
    </SettlePopup>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '·';
}

/** The driver record to save: the whole record as loaded, with only the Uber id set. */
export function driverWithUberId(raw: Record<string, unknown>, id: string, uberId: string): Record<string, unknown> {
  return { ...raw, id, uberDriverId: uberId };
}
