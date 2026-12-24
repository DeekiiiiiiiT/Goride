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
    <section className="inv-card p-5 md:p-6 flex flex-col gap-5 max-md:!bg-transparent max-md:!border-0 max-md:!shadow-none max-md:!rounded-none max-md:!p-0 max-md:gap-2.5" data-testid="kit-list-panel">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm">
        <div className="flex flex-col gap-1 max-md:hidden">
          <h2 className="font-headline-md text-headline-md text-on-surface">Your kits</h2>
          <p className="text-[14px] text-on-surface-variant">
            Make a kit, add items from your stock, then pick it for each car below.
          </p>
        </div>
        {!shell.readOnly && !creating ? (
          <button
            type="button"
            className="h-12 self-start max-md:self-stretch max-md:justify-center px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold flex items-center gap-2"
            onClick={() => {
              setCreating(true);
              setError(null);
            }}
            data-testid="kit-create"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[20px]">add</span>
            Create kit
          </button>
        ) : null}
      </div>

      {creating ? (
        <div className="flex flex-col sm:flex-row sm:items-end gap-3 p-4 rounded-[20px] bg-[#f2f3f7]">
          <label className="flex-1 flex flex-col gap-2 text-[15px] font-semibold text-on-surface">
            Kit name
            <input
              autoFocus
              className="h-12 px-4 rounded-[14px] text-[15px] font-normal"
              value={name}
              placeholder="For example: Car safety kit"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void create();
              }}
              data-testid="kit-create-name"
            />
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="h-12 px-5 rounded-[14px] bg-surface-container-lowest text-[15px] font-semibold"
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
              className="h-12 px-5 rounded-[14px] bg-primary text-on-primary text-[15px] font-semibold disabled:opacity-60"
              onClick={() => void create()}
              data-testid="kit-create-save"
            >
              {saving ? 'Making…' : 'Make kit'}
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="px-4 py-3 rounded-[16px] border border-[#fecdd3] bg-[#fff1f2] text-[#9f1239] text-[14px]">
          {error}
        </div>
      ) : null}

      {loading ? (
        <ListSkeleton rows={2} itemClassName="h-14" />
      ) : kits.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-6 text-center" data-testid="kit-list-empty">
          <span aria-hidden="true" className="material-symbols-outlined text-[32px] text-[#4f46e5]">cases</span>
          <p className="text-[16px] text-on-surface font-semibold">You have no kits yet</p>
          <p className="text-[14px] text-on-surface-variant">Press Create kit to make your first one.</p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-4 max-md:gap-2.5">
          {kits.map((k) => {
            const items = itemCount(k);
            const cars = Number(k.vehicle_count ?? 0);
            const saved = Boolean(k.productionVersion);
            return (
              <li key={k.id} className="flex items-center justify-between gap-3 p-4 max-md:py-3 rounded-[20px] border border-[#eef0f6] bg-[#fafbfd] max-md:bg-white">
                <div className="flex flex-col min-w-0">
                  <span className="text-[16px] font-semibold text-on-surface truncate">
                    {k.name}
                    {k.is_default ? <span className="ml-2 inline-flex items-center h-6 px-2.5 rounded-full bg-[rgba(226,223,255,0.7)] text-[12px] font-semibold text-[#4f46e5] align-middle">main kit</span> : null}
                  </span>
                  <span className="text-[13px] text-on-surface-variant">
                    {items} item{items === 1 ? '' : 's'} · {cars} car{cars === 1 ? '' : 's'}
                    {saved ? '' : ' · not saved yet'}
                  </span>
                </div>
                <button
                  type="button"
                  className="h-11 px-4 rounded-[14px] bg-surface-container-lowest text-[14px] font-semibold flex items-center gap-1 shrink-0"
                  onClick={() => openKit(k.id)}
                  data-testid="kit-open"
                >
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
