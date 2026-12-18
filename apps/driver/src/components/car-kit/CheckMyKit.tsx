/**
 * Driver offline P1.2 — "Check my kit" on its own (Stitch check_my_kit_the_question,
 * check_my_kit_tick_missing_items_and_add_a_note, check_my_kit_saved, check_my_kit_no_kit_list_saved).
 * Saved on the phone as one item; it sends by itself. Works from the saved kit list with no signal.
 */
import { useEffect, useState } from 'react';
import { ArrowLeft, Smartphone } from 'lucide-react';
import type { DriverCarKitPayload } from '../../services/driverInventoryApi';
import { loadKitList, saveKitList, type SavedKitItem } from '../../services/offline/handoverSavedCopies';
import { useOffline } from '../providers/OfflineProvider';
import { KitCheckPanel, emptyKitAnswer, kitAnswerReady, type KitAnswer } from './KitCheckPanel';

export function CheckMyKit({
  kit,
  vehicleId,
  onBack,
  onRetryLoad,
}: {
  kit: DriverCarKitPayload | null;
  vehicleId: string | null;
  onBack: () => void;
  onRetryLoad: () => void;
}) {
  const { addToQueue, isOnline } = useOffline();
  const [items, setItems] = useState<SavedKitItem[] | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const [carId, setCarId] = useState<string | null>(vehicleId);
  const [answer, setAnswer] = useState<KitAnswer>(emptyKitAnswer());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (kit?.vehicleId && kit.state !== 'no_kit') {
        void saveKitList(kit);
        setItems((kit.items || []).filter((i) => i.id).map((i) => ({ id: String(i.id), name: i.name, locationHint: i.locationHint })));
        setLabel(kit.vehicleLabel ?? null);
        setCarId(kit.vehicleId);
        return;
      }
      if (!vehicleId) return;
      const savedList = await loadKitList(vehicleId);
      if (cancelled) return;
      if (savedList) {
        setItems(savedList.items);
        setLabel(savedList.vehicleLabel);
        setCarId(savedList.vehicleId);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [kit, vehicleId]);

  const save = async () => {
    if (!carId || !kitAnswerReady(answer)) return;
    setSaving(true);
    setError(null);
    try {
      const allPresent = answer.choice === 'yes';
      await addToQueue(
        {
          type: 'SUBMIT_KIT_CHECK',
          payload: {
            vehicleId: carId,
            vehiclePlate: label || undefined,
            capturedAt: new Date().toISOString(),
            allPresent,
            missingItemIds: allPresent ? [] : answer.missing,
            missingLabels: allPresent ? [] : answer.missing.map((id) => items?.find((i) => i.id === id)?.name || id),
            note: answer.note.trim() || null,
          },
        },
        { id: crypto.randomUUID() },
      );
      setSaved(true);
    } catch (e: any) {
      setError(typeof e?.message === 'string' && e.message ? e.message : "Couldn't save on this phone. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-[60vh] bg-white px-4 pb-44 pt-3 dark:bg-slate-950">
      <button
        type="button"
        onClick={onBack}
        className="mb-3 flex min-h-[44px] items-center gap-1.5 rounded-lg pr-3 text-sm font-semibold text-slate-700 dark:text-slate-200"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden /> My car kit
      </button>
      <h2 className="mb-4 text-2xl font-bold text-slate-900 dark:text-slate-100">Check my kit</h2>

      {saved ? (
        <div className="space-y-4 py-6 text-center" role="status" aria-live="polite">
          <Smartphone className="mx-auto h-12 w-12 text-emerald-600 dark:text-emerald-400" aria-hidden />
          <p className="text-xl font-bold text-slate-900 dark:text-slate-100">Kit check saved on this phone</p>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {isOnline ? 'It is sending now.' : 'It will go when you have signal.'} Your fleet will check it.
          </p>
        </div>
      ) : (
        <>
          {error ? <p className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-200">{error}</p> : null}
          {kit?.state === 'no_kit' ? (
            <p className="py-6 text-center text-sm text-slate-600 dark:text-slate-300">This car has no kit list yet.</p>
          ) : (
            <KitCheckPanel items={items} vehicleLabel={label} answer={answer} onChange={setAnswer} onRetryLoad={onRetryLoad} />
          )}
        </>
      )}

      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] z-40 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
        {saved ? (
          <button type="button" onClick={onBack} className="min-h-[52px] w-full rounded-xl bg-emerald-600 font-semibold text-white">
            Done
          </button>
        ) : items !== null && kit?.state !== 'no_kit' ? (
          <button
            type="button"
            disabled={!kitAnswerReady(answer) || saving}
            onClick={() => void save()}
            className="min-h-[52px] w-full rounded-xl bg-emerald-600 font-semibold text-white disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save kit check'}
          </button>
        ) : null}
      </div>
    </div>
  );
}
