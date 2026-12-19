import { useState } from "react";
import { PartsButton } from "../../PartsButton";
import { MaterialIcon } from "../../import/MaterialIcon";
import { Dialog } from "../../kit/pdbKit";

export const WHERE_ON_CAR_HELP =
  "Front / Rear — which axle. Left / Right — which side, looking from the driver's seat. No.1 / No.2 — the number the catalogue gives parts that come in a set, like handbrake cables.";

export function WhereOnCarHelpPopover() {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative inline-block">
      <PartsButton
        type="button"
        variant="secondary"
        className="!h-7 !w-7 !p-0 !min-w-0"
        aria-label="What does this mean?"
        onClick={() => setOpen((v) => !v)}
      >
        ?
      </PartsButton>
      {open ? (
        <div
          role="dialog"
          className="absolute z-20 left-0 top-full mt-1 w-[min(320px,90vw)] rounded-xl border border-[var(--pdb-border)] bg-[var(--pdb-solid)] p-3 shadow-lg text-body-sm text-[var(--pdb-text)]"
        >
          {WHERE_ON_CAR_HELP}
          <PartsButton variant="secondary" className="mt-2 !h-8" onClick={() => setOpen(false)}>
            Close
          </PartsButton>
        </div>
      ) : null}
    </div>
  );
}

/** "Where to find the part number" — the four steps from the redesign plan (§4 Step 3, F-11). */
export const PART_NUMBER_GUIDE_STEPS = [
  "Open the diagram or parts list on the catalogue page.",
  "Find the part on the picture — or in the list beside it.",
  "Copy the number exactly: letters and digits, like 89467-B1040.",
  "Front and rear are different parts. Add both, one row each.",
] as const;

export const PART_NUMBER_GUIDE_PASTE_LINE =
  "Paste the numbers here and we will ask which is which on each row.";

export function PartNumberGuideBody() {
  return (
    <div className="flex flex-col gap-3">
      <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {PART_NUMBER_GUIDE_STEPS.map((step, i) => (
          <li
            key={step}
            className="flex items-start gap-2 rounded-xl bg-[var(--pdb-solid)] px-3 py-2 text-[14px] text-[var(--pdb-text)] "
          >
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[12px] font-semibold text-[var(--pdb-accent)]">
              {i + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
      <p className="text-[13px] text-[var(--pdb-muted)] ">{PART_NUMBER_GUIDE_PASTE_LINE}</p>
    </div>
  );
}

/** The guide as an in-place dialog (Step 1's "How to find the part number"). */
export function PartNumberGuideDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <Dialog
      title="Where to find the part number"
      onClose={onClose}
      width={640}
      testId="part-number-guide"
      footer={<PartsButton variant="primary" onClick={onClose}>Got it</PartsButton>}
    >
      <p className="mb-4 text-[14px] text-[var(--pdb-muted)]">The catalogue page shows it beside the part on the picture.</p>
      <PartNumberGuideBody />
    </Dialog>
  );
}

/** The guide as a panel inside the parts step (open by default the first time). */
export function PartNumberGuidePanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <section
      className="rounded-xl bg-[var(--pdb-raised)] p-4 "
      aria-label="Where to find the part number"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-[16px] font-semibold text-[var(--pdb-text)] ">
          <MaterialIcon name="menu_book" className="text-[20px] text-[var(--pdb-accent)]" />
          Where to find the part number
        </p>
        <PartsButton variant="secondary" onClick={onClose}>
          Got it
        </PartsButton>
      </div>
      <PartNumberGuideBody />
    </section>
  );
}
