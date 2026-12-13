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
    <section className="bg-surface-container-lowest rounded-xl shadow-sm p-space-lg flex flex-col gap-space-md" data-testid="kit-assign-panel">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm">
        <div className="flex flex-col gap-1">
          <h2 className="font-headline-sm text-headline-sm text-on-surface font-semibold">Which kit each car carries</h2>
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            New cars join your main kit by themselves. Pick a kit here to change it.
          </p>
        </div>
        {without > 0 ? (
          <span className="self-start px-space-sm py-1 rounded-full bg-error-container text-on-error-container font-label-code text-caption font-bold">
            {without} car{without === 1 ? '' : 's'} without a kit
          </span>
        ) : null}
      </div>

      {error ? (
        <div role="alert" className="px-space-md py-space-sm rounded-lg bg-error-container/50 text-on-error-container font-body-sm text-body-sm">
          {error}
        </div>
      ) : null}

      {loading ? (
        <ListSkeleton rows={3} itemClassName="h-12" />
      ) : error && cars.length === 0 ? null : cars.length === 0 ? (
        <p className="font-body-sm text-body-sm text-on-surface-variant">No cars yet. Add a car under Fleet first.</p>
      ) : kits.length === 0 ? (
        <p className="font-body-sm text-body-sm text-on-surface-variant">No kits yet. Press Create kit above, then pick it for each car here.</p>
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-space-sm">
          {cars.map((car) => (
            <li
              key={car.vehicle_id}
              className={`flex items-center justify-between gap-space-sm p-space-md rounded-lg ${car.template_id ? 'bg-surface-container-low' : 'bg-error-container/30'}`}
            >
              <div className="flex items-center gap-space-sm min-w-0">
                <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-secondary">directions_car</span>
                <span className="font-label-plate text-label-plate font-semibold text-on-surface truncate">{car.plate}</span>
              </div>
              <label className="sr-only" htmlFor={`kit-${car.vehicle_id}`}>Kit for {car.plate}</label>
              <select
                id={`kit-${car.vehicle_id}`}
                className="min-h-[44px] max-w-[60%] px-space-sm rounded-lg bg-surface-container-lowest text-on-surface font-body-sm text-body-sm shadow-sm disabled:opacity-60"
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
