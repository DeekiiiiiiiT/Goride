/** Which kit each car carries — put a car on a kit, change it, or take it off. */
import { useCallback, useEffect, useState } from 'react';
import { inventoryApi } from '../inventoryApi';
import { useInventoryShell } from '../InventoryShellContext';
import { ListSkeleton } from '../../ui/LoadingSkeletons';

type CarRow = {
  vehicle_id: string;
  plate: string;
  status: string | null;
  template_id: string | null;
  template_name: string | null;
};
type KitOption = { id: string; name: string; is_default?: boolean };

export function InKitAssignPanel() {
  const shell = useInventoryShell();
  const [cars, setCars] = useState<CarRow[]>([]);
  const [kits, setKits] = useState<KitOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = (await inventoryApi.kitVehicles()) as { items?: CarRow[]; templates?: KitOption[] };
      setCars(data.items ?? []);
      setKits(data.templates ?? []);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      setError(/404/.test(msg) ? 'Could not load your cars right now. Try again in a minute.' : msg || 'Could not load your cars.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Reload when the kit editor closes (kits may have been made, renamed or deleted).
  useEffect(() => {
    if (shell.modal === 'none') void load();
  }, [shell.modal, load]);

  const change = async (vehicleId: string, templateId: string) => {
    setSavingId(vehicleId);
    setError(null);
    try {
      await inventoryApi.setVehicleKit(vehicleId, templateId || null);
      await Promise.all([load(), shell.refresh()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change the kit');
    } finally {
      setSavingId(null);
    }
  };

  const without = cars.filter((c) => !c.template_id).length;

  return (
    <section className="inv-card p-5 md:p-6 flex flex-col gap-5 max-md:!bg-transparent max-md:!border-0 max-md:!shadow-none max-md:!rounded-none max-md:!p-0 max-md:gap-2.5" data-testid="kit-assign-panel">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm">
        <div className="flex flex-col gap-1 max-md:hidden">
          <h2 className="font-headline-md text-headline-md text-on-surface">Which kit each car carries</h2>
          <p className="text-[14px] text-on-surface-variant">
            New cars join your main kit by themselves. Pick a kit here to change it.
          </p>
        </div>
        {without > 0 ? (
          <span className="self-start inline-flex items-center h-7 px-3 rounded-full bg-[#ffe4e6] text-[#e11d48] text-[13px] font-semibold">
            {without} car{without === 1 ? '' : 's'} without a kit
          </span>
        ) : null}
      </div>

      {error ? (
        <div role="alert" className="px-4 py-3 rounded-[16px] border border-[#fecdd3] bg-[#fff1f2] text-[#9f1239] text-[14px]">
          {error}
        </div>
      ) : null}

      {loading ? (
        <ListSkeleton rows={3} itemClassName="h-12" />
      ) : error && cars.length === 0 ? null : cars.length === 0 ? (
        <p className="text-[14px] text-on-surface-variant">No cars yet. Add a car under Fleet first.</p>
      ) : kits.length === 0 ? (
        <p className="text-[14px] text-on-surface-variant">No kits yet. Press Create kit <span className="max-md:hidden">above</span><span className="md:hidden">under Kits</span>, then pick it for each car here.</p>
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {cars.map((car) => (
            <li
              key={car.vehicle_id}
              className={`flex items-center justify-between gap-3 p-2 pl-4 rounded-[18px] border ${car.template_id ? 'border-[#eef0f6] bg-white' : 'border-[#fecdd3] bg-[#fff1f2]'}`}
            >
              <div className="flex items-center gap-space-sm min-w-0">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-[#4f46e5]">directions_car</span>
                <span className="inv-plate truncate">{car.plate}</span>
              </div>
              <label className="sr-only" htmlFor={`kit-${car.vehicle_id}`}>Kit for {car.plate}</label>
              <select
                id={`kit-${car.vehicle_id}`}
                className="h-12 w-[58%] max-w-[220px] pl-3 pr-8 rounded-[14px] text-[15px] disabled:opacity-60"
                value={car.template_id ?? ''}
                disabled={shell.readOnly || savingId === car.vehicle_id}
                onChange={(e) => void change(car.vehicle_id, e.target.value)}
              >
                <option value="">No kit</option>
                {kits.map((k) => (
                  <option key={k.id} value={k.id}>{k.name}</option>
                ))}
              </select>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
