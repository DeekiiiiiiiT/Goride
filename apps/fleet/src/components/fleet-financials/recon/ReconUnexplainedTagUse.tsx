import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { fromMoneyMinor, type MoneyMinor } from '@roam/finance-core';
import { api } from '../../../services/api';
import { usePermissions } from '../../../hooks/usePermissions';
import { Button } from '../../ui/button';
import { Label } from '../../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';

function money(minor: number): string {
  return fromMoneyMinor(minor as MoneyMinor).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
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

  return (
    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4" data-testid="unexplained-tag-use">
      <div>
        <p className="text-sm font-semibold text-slate-900">Tag use with no records: J${money(gapMinor)}</p>
        <p className="mt-1 text-sm text-slate-700">
          The tag account balance shows more spent than the toll files explain. If it was tag use from a
          week whose usage file you couldn&apos;t get, add it as a tag charge, then decide who pays it in
          step 3, Tolls. If it was a provider fee, use Provider fee below instead.
        </p>
      </div>
      {lists.isError ? (
        <p className="text-sm text-red-700">Couldn&apos;t load your cars and drivers. Refresh the page and try again.</p>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
        <div className="space-y-1.5 sm:w-64">
          <Label htmlFor="unexplained-tag-car">Car with the tag</Label>
          <Select value={vehicleId} onValueChange={pickCar} disabled={busy || lists.isLoading}>
            <SelectTrigger id="unexplained-tag-car" className="min-h-11">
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
        <div className="space-y-1.5 sm:w-64">
          <Label htmlFor="unexplained-tag-driver">Driver that week</Label>
          <Select value={driverId} onValueChange={setDriverId} disabled={busy || lists.isLoading || !vehicleId}>
            <SelectTrigger id="unexplained-tag-driver" className="min-h-11">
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
        <Button type="button" className="min-h-11" disabled={busy || !vehicleId || !driverId} onClick={() => void add()}>
          {busy ? 'Adding…' : 'Add as a tag charge'}
        </Button>
      </div>
    </div>
  );
}
