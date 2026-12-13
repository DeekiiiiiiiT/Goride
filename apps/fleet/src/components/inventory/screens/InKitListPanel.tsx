/** Your kits — make a kit, open it to add items from stock. No kit exists until the owner makes one. */
import { useCallback, useEffect, useState } from 'react';
import { inventoryApi } from '../inventoryApi';
import { useInventoryShell } from '../InventoryShellContext';
import { ListSkeleton } from '../../ui/LoadingSkeletons';

type KitRow = {
  id: string;
  name: string;
  is_default?: boolean;
  vehicle_count?: number;
  lines?: { line_type?: string }[];
  productionVersion?: unknown;
};

export function InKitListPanel() {
  const shell = useInventoryShell();
  const [kits, setKits] = useState<KitRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = (await inventoryApi.kitsTemplates()) as { items?: KitRow[] };
      setKits(res.items ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your kits.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Reload when the kit editor closes (a kit may have been saved, renamed or deleted).
  useEffect(() => {
    if (shell.modal === 'none') void load();
  }, [shell.modal, load]);

  const openKit = (id: string) => shell.openGap('kit-editor', { kitTemplateId: id });

  const create = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter a name for the kit.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = (await inventoryApi.createKitTemplate({ name: trimmed })) as { template?: { id?: string } };
      const id = res.template?.id;
      if (!id) throw new Error('Could not make the kit.');
      setCreating(false);
      setName('');
      await Promise.all([load(), shell.refresh()]);
      openKit(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not make the kit.');
    } finally {
      setSaving(false);
    }
  };

  const itemCount = (k: KitRow) => (k.lines ?? []).filter((l) => (l.line_type ?? 'item') === 'item').length;

  return (
    <section className="bg-surface-container-lowest rounded-xl shadow-sm p-space-lg flex flex-col gap-space-md" data-testid="kit-list-panel">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm">
        <div className="flex flex-col gap-1">
          <h2 className="font-headline-sm text-headline-sm text-on-surface font-semibold">Your kits</h2>
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            Make a kit, add items from your stock, then pick it for each car below.
          </p>
        </div>
        {!shell.readOnly && !creating ? (
          <button
            type="button"
            className="min-h-[44px] self-start px-space-lg rounded-lg bg-primary text-on-primary font-body-sm text-body-sm font-semibold shadow-sm flex items-center gap-space-xs"
            onClick={() => {
              setCreating(true);
              setError(null);
            }}
            data-testid="kit-create"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[18px]">add</span>
            Create kit
          </button>
        ) : null}
      </div>

      {creating ? (
        <div className="flex flex-col sm:flex-row sm:items-end gap-space-sm p-space-md rounded-lg bg-surface-container-low">
          <label className="flex-1 flex flex-col gap-1 font-caption text-caption text-on-surface-variant font-medium">
            Kit name
            <input
              autoFocus
              className="min-h-[44px] px-space-md rounded-lg bg-surface-container-lowest text-on-surface font-body-md text-body-md shadow-sm focus:outline-none focus:ring-1 focus:ring-primary"
              value={name}
              placeholder="For example: Car safety kit"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void create();
              }}
              data-testid="kit-create-name"
            />
          </label>
          <div className="flex items-center gap-space-sm">
            <button
              type="button"
              className="min-h-[44px] px-space-lg rounded-lg bg-surface-container-lowest text-on-surface font-body-sm"
              onClick={() => {
                setCreating(false);
                setName('');
                setError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              className="min-h-[44px] px-space-lg rounded-lg bg-primary text-on-primary font-body-sm font-semibold disabled:opacity-60"
              onClick={() => void create()}
              data-testid="kit-create-save"
            >
              {saving ? 'Making…' : 'Make kit'}
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="px-space-md py-space-sm rounded-lg bg-error-container/50 text-on-error-container font-body-sm text-body-sm">
          {error}
        </div>
      ) : null}

      {loading ? (
        <ListSkeleton rows={2} itemClassName="h-14" />
      ) : kits.length === 0 ? (
        <div className="flex flex-col items-center gap-space-xs py-space-lg text-center" data-testid="kit-list-empty">
          <span aria-hidden="true" className="material-symbols-outlined text-[32px] text-secondary">cases</span>
          <p className="font-body-md text-body-md text-on-surface font-semibold">You have no kits yet</p>
          <p className="font-body-sm text-body-sm text-on-surface-variant">Press Create kit to make your first one.</p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-space-sm">
          {kits.map((k) => {
            const items = itemCount(k);
            const cars = Number(k.vehicle_count ?? 0);
            const saved = Boolean(k.productionVersion);
            return (
              <li key={k.id} className="flex items-center justify-between gap-space-sm p-space-md rounded-lg bg-surface-container-low">
                <div className="flex flex-col min-w-0">
                  <span className="font-body-md text-body-md font-semibold text-on-surface truncate">
                    {k.name}
                    {k.is_default ? <span className="ml-space-xs font-caption text-caption text-secondary">(main kit)</span> : null}
                  </span>
                  <span className="font-caption text-caption text-on-surface-variant">
                    {items} item{items === 1 ? '' : 's'} · {cars} car{cars === 1 ? '' : 's'}
                    {saved ? '' : ' · not saved yet'}
                  </span>
                </div>
                <button
                  type="button"
                  className="min-h-[44px] px-space-md rounded-lg bg-surface-container-lowest text-on-surface font-body-sm font-semibold shadow-sm flex items-center gap-1 shrink-0"
                  onClick={() => openKit(k.id)}
                  data-testid="kit-open"
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[16px]">edit</span>
                  {shell.readOnly ? 'View' : 'Open kit'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
