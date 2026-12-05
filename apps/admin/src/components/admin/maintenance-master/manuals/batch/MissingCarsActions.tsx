/**
 * BU-ENG-61 — the button a **Ready** row shows when its 型式 table prints codes the catalogue lacks: **Add the missing
 * cars (AXAH52)**.
 *
 * A Ready row's book is on its car, so there was nothing to add and no code the catalogue lacked was ever offered: the
 * 2013 RAV4 book's `ACA36W` and the hybrid books' `AXAH52` waited for cars nobody could add. This is the same one click
 * the Not-in-catalogue row has (BU-ENG-24/31), narrowed to the printed codes the catalogue lacks: each car is the
 * book's own row, and a code the catalogue already has is never touched.
 *
 * When the book does not print a fact a car cannot be created without (an engine, a build start), the same button
 * opens the catalogue's Add vehicle form filled from the book — never a pop-up, and never a guessed value.
 */
import { BTN_MAIN, LIcon } from "../library/libraryUi";

export function MissingCarsActions({
  label,
  canAddNow,
  busy,
  onAddNow,
  onOpenForm,
}: {
  /** "Add the missing cars (AXAH52)" — the codes the book prints and the catalogue lacks. */
  label: string;
  /** Every missing code's car is proved by the book, so one click can add them. */
  canAddNow: boolean;
  busy: boolean;
  onAddNow: () => void;
  onOpenForm: () => void;
}) {
  return (
    <button
      type="button"
      className={BTN_MAIN}
      disabled={busy}
      aria-busy={busy}
      onClick={canAddNow ? onAddNow : onOpenForm}
      data-testid={canAddNow ? "mm-batch-add-missing-cars" : "mm-batch-add-missing-cars-form"}
    >
      <LIcon name={busy ? "progress_activity" : "add_circle"} className={`text-[18px] ${busy ? "animate-spin" : ""}`} />
      {busy ? "Adding…" : label}
    </button>
  );
}
