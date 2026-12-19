/**
 * Driver offline P1.2 — "Is everything in your kit?" (Stitch: check_my_kit_the_question,
 * check_my_kit_tick_missing_items_and_add_a_note, vehicle_handover_kit_step_offline,
 * check_my_kit_no_kit_list_saved). Used inside the Vehicle Handover and on My car kit.
 * Works with no signal from the saved kit list; a list never saved shows "Needs signal to load
 * your kit" instead of pretending the kit is empty.
 */
import React from 'react';
import { AlertTriangle, CheckCircle2, CloudOff, Square, SquareCheck } from 'lucide-react';
import type { SavedKitItem } from '../../services/offline/handoverSavedCopies';

export interface KitAnswer {
  choice: 'yes' | 'no' | null;
  missing: string[];
  note: string;
}

export const emptyKitAnswer = (): KitAnswer => ({ choice: null, missing: [], note: '' });

export function kitAnswerReady(a: KitAnswer): boolean {
  return a.choice === 'yes' || (a.choice === 'no' && a.missing.length > 0);
}

interface Props {
  /** null = no kit list on this phone yet. */
  items: SavedKitItem[] | null;
  vehicleLabel?: string | null;
  answer: KitAnswer;
  onChange: (next: KitAnswer) => void;
  onRetryLoad?: () => void;
  /** Hand-over words vs "Check my kit" words. */
  inHandover?: boolean;
}

const choiceBase =
  'flex min-h-[64px] w-full items-center gap-3 rounded-2xl px-4 py-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ck-mint)]';

export function KitCheckPanel({ items, vehicleLabel, answer, onChange, onRetryLoad, inHandover = false }: Props) {
  if (items === null) {
    return (
      <div className="flex flex-col items-center gap-3 px-2 py-8 text-center" role="status">
        <CloudOff className="h-10 w-10 text-[var(--ck-gold)]" aria-hidden />
        <p className="text-lg font-bold text-[var(--ck-text)]">Needs signal to load your kit</p>
        <p className="text-sm text-[var(--ck-muted)]">Connect once, then you can check the kit here.</p>
        {onRetryLoad ? (
          <button
            type="button"
            onClick={onRetryLoad}
            className="mt-2 min-h-[48px] rounded-xl border border-[var(--ck-raised-border)] px-5 text-sm font-semibold text-[var(--ck-text)]"
          >
            Try again
          </button>
        ) : null}
      </div>
    );
  }

  const setChoice = (choice: 'yes' | 'no') => onChange({ ...answer, choice, ...(choice === 'yes' ? { missing: [] } : {}) });
  const toggle = (id: string) =>
    onChange({
      ...answer,
      missing: answer.missing.includes(id) ? answer.missing.filter((m) => m !== id) : [...answer.missing, id],
    });

  return (
    <div className="space-y-4">
      {vehicleLabel ? <p className="text-sm font-medium text-[var(--ck-muted)]">{vehicleLabel}</p> : null}
      <div>
        <h3 className="text-xl font-bold text-[var(--ck-text)]">Is everything in your kit?</h3>
        <p className="mt-1 text-sm text-[var(--ck-muted)]">
          {inHandover
            ? `Check the ${items.length === 1 ? 'item' : `${items.length} items`} before you finish the hand-over.`
            : 'A quick look now helps the fleet. You can save even with no signal.'}
        </p>
      </div>
      <div className="space-y-3" role="radiogroup" aria-label="Is everything in your kit?">
        <button
          type="button"
          role="radio"
          aria-checked={answer.choice === 'yes'}
          onClick={() => setChoice('yes')}
          className={`${choiceBase} ${
            answer.choice === 'yes'
              ? 'border-2 border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)]'
              : 'border border-[var(--ck-raised-border)] bg-[var(--ck-glass)]'
          }`}
        >
          <CheckCircle2 className="h-6 w-6 shrink-0 text-[var(--ck-accent)]" aria-hidden />
          <span className="text-base font-semibold text-[var(--ck-text)]">Yes, it’s all there</span>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={answer.choice === 'no'}
          onClick={() => setChoice('no')}
          className={`${choiceBase} ${
            answer.choice === 'no'
              ? 'border-2 border-[var(--ck-gold)] bg-transparent'
              : 'border border-[var(--ck-raised-border)] bg-[var(--ck-glass)]'
          }`}
        >
          <AlertTriangle className="h-6 w-6 shrink-0 text-[var(--ck-gold)]" aria-hidden />
          <span className="text-base font-semibold text-[var(--ck-text)]">No — something’s missing or broken</span>
        </button>
      </div>

      {answer.choice === 'no' ? (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-[var(--ck-text)]">Tap any missing or broken item</p>
          {items.length === 0 ? (
            <p className="text-sm text-[var(--ck-muted)]">This car’s kit list has no items to tick.</p>
          ) : (
            <ul className="divide-y divide-[var(--ck-raised-border)] overflow-hidden rounded-2xl border border-[var(--ck-raised-border)]">
              {items.map((it) => {
                const on = answer.missing.includes(it.id);
                return (
                  <li key={it.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      onClick={() => toggle(it.id)}
                      className={`flex min-h-[56px] w-full items-center gap-3 px-4 py-2 text-left ${
                        on ? 'bg-transparent' : 'bg-[var(--ck-glass)]'
                      }`}
                    >
                      {on ? (
                        <SquareCheck className="h-6 w-6 shrink-0 text-[var(--ck-gold)]" aria-hidden />
                      ) : (
                        <Square className="h-6 w-6 shrink-0 text-[var(--ck-helper)]" aria-hidden />
                      )}
                      <span className="min-w-0">
                        <span className="block font-semibold text-[var(--ck-text)]">{it.name}</span>
                        {it.locationHint ? (
                          <span className="block text-xs text-[var(--ck-muted)]">{it.locationHint}</span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <label className="block">
            <span className="text-sm font-medium text-[var(--ck-text)]">Note (optional)</span>
            <textarea
              value={answer.note}
              maxLength={500}
              rows={3}
              onChange={(e) => onChange({ ...answer, note: e.target.value })}
              placeholder="e.g. clip on the phone mount is broken"
              className="mt-1 w-full resize-none rounded-xl border border-[var(--ck-raised-border)] bg-[var(--ck-glass)] p-3 text-base text-[var(--ck-text)]"
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}
