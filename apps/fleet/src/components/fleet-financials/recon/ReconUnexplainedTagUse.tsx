import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { fromMoneyMinor, type MoneyMinor } from '@roam/finance-core';
import { api } from '../../../services/api';
import { usePermissions } from '../../../hooks/usePermissions';
import { cn } from '../../ui/utils';
import { btn, BusyLabel, headingFont as headingFontStyle, jd, labelCls } from './reconLook';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';

/** J$ with 2 decimals and a true minus. */
function money(minor: number): string {
  return jd(fromMoneyMinor(minor as MoneyMinor));
}

type CarOption = { id: string; label: string; currentDriverId: string };
type DriverOption = { id: string; name: string };

function useCarsAndDrivers(enabled: boolean) {
  return useQuery({
    queryKey: ['recon', 'unexplained-tag-use', 'cars-drivers'],
    enabled,
    queryFn: async (): Promise<{ cars: CarOption[]; drivers: DriverOption[] }> => {
      const [vehicles, drivers] = await Promise.all([api.getVehicles(), api.getDrivers()]);
      const cars = (Array.isArray(vehicles) ? vehicles : [])
        .map((v: { id?: string; licensePlate?: string; make?: string; model?: string; currentDriverId?: string }) => {
          const id = v.id || '';
          const name = [v.make, v.model].filter(Boolean).join(' ');
          const plate = v.licensePlate || id;
          return { id, label: name ? `${plate} — ${name}` : plate, currentDriverId: v.currentDriverId || '' };
        })
        .filter((c: CarOption) => Boolean(c.id))
        .sort((a: CarOption, b: CarOption) => a.label.localeCompare(b.label));
      const list = Array.isArray(drivers) ? drivers : (drivers?.data ?? drivers?.drivers ?? []);
      const people = (Array.isArray(list) ? list : [])
        .map((d: { id?: string; name?: string; firstName?: string; lastName?: string }) => ({
          id: d.id || '',
          name: d.name || [d.firstName, d.lastName].filter(Boolean).join(' ') || d.id || '',
        }))
        .filter((d: DriverOption) => Boolean(d.id))
        .sort((a: DriverOption, b: DriverOption) => a.name.localeCompare(b.name));
      return { cars, drivers: people };
    },
    staleTime: 60_000,
  });
}

/** Refusal code from the toll command when this week's tolls are sealed. */
const SEALED_CODE = 'WEEK_SEALED';

/**
 * The tag account statement shows more money spent than the app has tag charges for.
 * Usually a week whose usage file could not be downloaded. Turn the gap into one tag
 * charge on a car and its driver that week; it is then decided in step 3 Tolls
 * (driver pays / fleet absorbs). Only people who manage tolls see this.
 */
export function ReconUnexplainedTagUse({
  weekKey,
  gapMinor,
  onAdded,
}: {
  weekKey: string;
  gapMinor: number;
  onAdded: () => void;
}) {
  const { can } = usePermissions();
  const canManage = can('toll.manage');
  const lists = useCarsAndDrivers(canManage);
  const [vehicleId, setVehicleId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [busy, setBusy] = useState(false);
  const cars = lists.data?.cars ?? [];
  const drivers = lists.data?.drivers ?? [];
  const knownDriver = useMemo(() => new Set(drivers.map((d) => d.id)), [drivers]);

  if (!canManage) return null;

  const pickCar = (id: string) => {
    setVehicleId(id);
    const current = cars.find((c) => c.id === id)?.currentDriverId ?? '';
    setDriverId(knownDriver.has(current) ? current : '');
  };

  const add = async () => {
    if (!vehicleId || !driverId) return;
    setBusy(true);
    try {
      await api.tollV2Command('add_unexplained_tag_use', {
        command_id: crypto.randomUUID(),
        week_key: weekKey,
        vehicle_id: vehicleId,
        driver_id: driverId,
        amount_minor: gapMinor,
        reason_code: 'unexplained_tag_use',
        note: 'Tag account balance shows more spent than the usage files explain.',
      });
      toast.success('Added as a tag charge. Decide who pays it in step 3, Tolls.');
      setVehicleId('');
      setDriverId('');
      onAdded();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === SEALED_CODE) {
        toast.error("This week's tolls are sealed. Reopen them in step 3, Tolls, then try again.");
      } else {
        toast.error(err instanceof Error && err.message ? err.message : 'Could not add the charge. Try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const trigger =
    'h-12 min-h-11 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[15px] text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
  return (
    <div
      className="space-y-4 rounded-[24px] border border-[#fde68a] bg-[#fffbeb] p-4 md:p-6 dark:border-amber-900 dark:bg-amber-950/30"
      data-testid="unexplained-tag-use"
    >
      <div>
        <p className="text-[18px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFontStyle}>
          Tag use with no records: {money(gapMinor)}
        </p>
        <p className="mt-1 text-[15px] leading-6 text-[#92400e] dark:text-amber-200">
          The tag account balance shows more spent than the toll files explain. If it was tag use from a
          week whose usage file you couldn&apos;t get, add it as a tag charge, then decide who pays it in
          step 3, Tolls. If it was a provider fee, use Provider fee below instead.
        </p>
      </div>
      {lists.isError ? (
        <p className="rounded-2xl border border-[#fecdd3] bg-[#fff1f2] px-4 py-3 text-[14px] text-[#9f1239]">
          Couldn&apos;t load your cars and drivers. Refresh the page and try again.
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="unexplained-tag-car" className={labelCls}>
            Car with the tag
          </label>
          <Select value={vehicleId} onValueChange={pickCar} disabled={busy || lists.isLoading}>
            <SelectTrigger id="unexplained-tag-car" className={trigger}>
              <SelectValue placeholder={lists.isLoading ? 'Loading cars…' : 'Choose the car'} />
            </SelectTrigger>
            <SelectContent>
              {cars.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="unexplained-tag-driver" className={labelCls}>
            Driver that week
          </label>
          <Select value={driverId} onValueChange={setDriverId} disabled={busy || lists.isLoading || !vehicleId}>
            <SelectTrigger id="unexplained-tag-driver" className={trigger}>
              <SelectValue placeholder={vehicleId ? 'Choose the driver' : 'Choose the car first'} />
            </SelectTrigger>
            <SelectContent>
              {drivers.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <button
        type="button"
        className={cn(btn.primary, 'w-full sm:w-auto')}
        disabled={busy || !vehicleId || !driverId}
        onClick={() => void add()}
      >
        <BusyLabel busy={busy} busyText="Adding…">Add as a tag charge</BusyLabel>
      </button>
    </div>
  );
}
