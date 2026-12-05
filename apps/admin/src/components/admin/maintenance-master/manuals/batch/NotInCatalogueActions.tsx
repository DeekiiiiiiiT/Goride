/**
 * BU-ENG-24 / BU-ENG-27 — the one button a **Not in catalogue** row offers: **Add car to catalogue**.
 *
 * When the book proves every fact each car needs (BU-ENG-23's guard), one click adds the car (or each variant its
 * table prints), with a spinner and no second press. When it does not, the same button opens the catalogue's Add
 * vehicle form already filled from the book, so the owner only types what the book does not print (the row's own
 * line names it). The old "Pick the car myself" pickers are gone from this row (owner, 30 Nov: "these are the areas
 * i dont need to see when adding the vehicle").
 */
import { BTN_MAIN, LIcon } from "../library/libraryUi";

export function NotInCatalogueActions({
  canAddNow,
  busy,
  onAddNow,
  onOpenForm,
}: {
  /** The book proves every fact each car needs, so one click can add it. */
  canAddNow: boolean;
  busy: boolean;
  onAddNow: () => void;
  /** The Add vehicle form, filled from the book. */
  onOpenForm: () => void;
}) {
  return (
    <button
      type="button"
      className={BTN_MAIN}
      disabled={busy}
      aria-busy={busy}
      onClick={canAddNow ? onAddNow : onOpenForm}
      data-testid={canAddNow ? "mm-batch-add-car-now" : "mm-batch-add-car-form"}
    >
      <LIcon name={busy ? "progress_activity" : "add_circle"} className={`text-[18px] ${busy ? "animate-spin" : ""}`} />
      {busy ? "Adding…" : "Add car to catalogue"}
    </button>
  );
}
