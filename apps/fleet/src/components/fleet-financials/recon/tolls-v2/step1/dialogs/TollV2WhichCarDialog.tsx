import React, { useEffect, useState } from 'react';
import { Car } from 'lucide-react';
import { ListSkeleton } from '../../../../../ui/LoadingSkeletons';
import { toast } from 'sonner';
import { api } from '../../../../../../services/api';
import { btn } from '../../../../../settings/settingsLook';
import { TollPopup as SettlePopup } from '../../../../../toll-tags/tollLook';
import { cn } from '../../../../../ui/utils';
import type { TollV2ImportReportRow } from '../tollV2ImportTypes';
import { normalizePlateAlias } from '../tollV2ImportReportFormat';

type VehicleRow = {
  id: string;
  make?: string;
  model?: string;
  plate?: string;
  plateAliases?: string[];
  /** The full car record. Saving a car replaces the whole record, so it is sent back whole. */
  raw: Record<string, unknown>;
};

export function TollV2WhichCarDialog({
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
  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const filePlate = normalizePlateAlias(String(problemRow?.ref ?? problemRow?.plate ?? '').trim() || 'Unknown plate');

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    void api
      .getVehicles()
      .then((list) => {
        const rows: VehicleRow[] = (list ?? []).map((v: Record<string, unknown>) => ({
          id: String(v.id ?? ''),
          make: v.make ? String(v.make) : undefined,
          model: v.model ? String(v.model) : undefined,
          plate: String(v.licensePlate ?? v.plate ?? '').trim() || undefined,
          plateAliases: Array.isArray(v.plateAliases)
            ? (v.plateAliases as string[])
            : Array.isArray(v.plate_aliases)
              ? (v.plate_aliases as string[])
              : [],
          raw: v,
        }));
        setVehicles(rows.filter((v) => v.id));
      })
      .catch(() => toast.error('Could not load vehicles'))
      .finally(() => setLoading(false));
  }, [open]);

  const save = async () => {
    if (!selected || !filePlate) return;
    const vehicle = vehicles.find((v) => v.id === selected);
    if (!vehicle) return;
    const aliases = new Set([...(vehicle.plateAliases ?? []).map(normalizePlateAlias), filePlate]);
    setBusy(true);
    try {
      // Only the extra plate is added; everything else on the car is kept as it is.
      await api.saveVehicle(vehicleWithPlateAliases(vehicle.raw, vehicle.id, [...aliases]));
      toast.success('Plate saved — upload the file again to read these rows');
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save vehicle');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettlePopup
      open={open}
      onOpenChange={onOpenChange}
      title="Which car is this?"
      description="Roam will remember this plate for this car."
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={() => onOpenChange(false)}>
            Cancel
          </button>
          <button type="button" className={btn.primary} disabled={!selected || busy} onClick={() => void save()}>
            Use this car
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-2xl border border-[#e0e7ff] bg-[#f5f6fe] px-4 py-3 dark:border-indigo-900 dark:bg-indigo-950/30">
          <p className="text-[13px] font-semibold text-[#4f46e5] dark:text-indigo-300">From the Uber file</p>
          <p className="mt-1 text-[16px] font-semibold text-[#0b1026] dark:text-slate-100">{filePlate}</p>
          <p className="text-[14px] text-[#475569] dark:text-slate-400">Seen on trips this week</p>
        </div>
        <div className="max-h-64 space-y-2 overflow-y-auto" role="radiogroup" aria-label="Your cars">
          {loading ? (
            <ListSkeleton rows={4} itemClassName="h-14 rounded-2xl" className="space-y-2" />
          ) : (
            vehicles.map((v) => (
              <label
                key={v.id}
                className={cn(
                  'flex min-h-[56px] cursor-pointer items-center gap-3 rounded-2xl border-[1.5px] px-4 py-3 transition',
                  selected === v.id
                    ? 'border-[#4f46e5] bg-[#f5f6fe] dark:bg-indigo-950/40'
                    : 'border-[#e2e8f0] bg-white hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900',
                )}
              >
                <input
                  type="radio"
                  name="vehicle-pick"
                  className="h-5 w-5 accent-[#4f46e5]"
                  checked={selected === v.id}
                  onChange={() => setSelected(v.id)}
                />
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e0e7ff] text-[#4338ca]" aria-hidden>
                  <Car className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
                    {[v.make, v.model].filter(Boolean).join(' ') || 'Vehicle'}
                  </span>
                  {v.plate ? <span className="text-[13px] text-[#475569] dark:text-slate-400">{v.plate}</span> : null}
                </span>
              </label>
            ))
          )}
        </div>
      </div>
    </SettlePopup>
  );
}

/** The car record to save: the whole record as loaded, with only the extra plates set. */
export function vehicleWithPlateAliases(
  raw: Record<string, unknown>,
  id: string,
  aliases: string[],
): Record<string, unknown> {
  return { ...raw, id, plateAliases: aliases };
}
