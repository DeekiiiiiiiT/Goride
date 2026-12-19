/**
 * Driver offline P1.2 — "Check my kit" on its own (Stitch check_my_kit_the_question,
 * check_my_kit_tick_missing_items_and_add_a_note, check_my_kit_saved, check_my_kit_no_kit_list_saved).
 * Saved on the phone as one item; it sends by itself. Works from the saved kit list with no signal.
 */
import { useEffect, useState } from 'react';
import { CircleCheck, Clock, Smartphone } from 'lucide-react';
import { Chip } from '../fleet/expenses/ExpenseListParts';
import { StepHeader, VehicleChip } from '../fleet/expenses/ExpenseStepParts';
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
    <div className="min-h-[60vh] px-4 pb-44 pt-4">
      <StepHeader title="Check my kit" onBack={onBack}>
        {label ? <VehicleChip plate={label} /> : null}
      </StepHeader>

      {saved ? (
        <div className="ck-glass flex flex-col items-center rounded-3xl px-5 py-8 text-center" role="status" aria-live="polite">
          <span className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] ck-accent">
            <Smartphone className="h-11 w-11" aria-hidden />
          </span>
          <p className="ck-head mt-5 text-[22px] font-bold ck-text">Kit check saved on this phone</p>
          <div className="mt-3">
            <Chip tone={isOnline ? 'mint' : 'gold'} icon={isOnline ? CircleCheck : Clock}>
              {isOnline ? 'Sending now' : 'Sends when you have signal'}
            </Chip>
          </div>
        </div>
      ) : (
        <>
          {error ? (
            <p className="mb-4 rounded-2xl border border-[var(--ck-danger-border)] px-4 py-3 text-[15px] text-[var(--ck-danger)]" role="alert">
              {error}
            </p>
          ) : null}
          {kit?.state === 'no_kit' ? (
            <p className="py-6 text-center text-[15px] ck-muted">This car has no kit list yet.</p>
          ) : (
            <KitCheckPanel items={items} vehicleLabel={null} answer={answer} onChange={setAnswer} onRetryLoad={onRetryLoad} />
          )}
        </>
      )}

      <div className="ck-canvas fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] z-40 border-t border-[var(--ck-glass-border)] px-4 py-3">
        {saved ? (
          <button type="button" onClick={onBack} className="ck-btn ck-btn-primary w-full">
            Done
          </button>
        ) : items !== null && kit?.state !== 'no_kit' ? (
          <button
            type="button"
            disabled={!kitAnswerReady(answer) || saving}
            onClick={() => void save()}
            className="ck-btn ck-btn-primary w-full"
          >
            {saving ? 'Saving…' : 'Save kit check'}
          </button>
        ) : null}
      </div>
    </div>
  );
}
