/**
 * "Verified by manual", the same badge on every Vehicles screen. It carries its own colours, because those screens do
 * not all share one kit. It shows nothing until the list has loaded: a badge must never guess.
 */
import { BookCheck, BookDashed } from "lucide-react";
import { MANUAL_WORDS, useManualIndex, type ManualState } from "./manualLedger";
import "./manualBadge.css";

function Badge({ state, text, detail }: { state: ManualState; text: string; detail?: string }) {
  const Icon = state === "verified" ? BookCheck : BookDashed;
  return (
    <span className="manual-badge" data-state={state} data-testid="manual-badge">
      <Icon size={14} aria-hidden="true" />
      <span>{text}</span>
      {detail ? <span className="manual-badge-detail">{detail}</span> : null}
    </span>
  );
}

/** One car. */
export function ManualBadge({ carId }: { carId: string | null | undefined }) {
  const state = useManualIndex().car(carId);
  return state ? <Badge state={state} text={MANUAL_WORDS[state]} /> : null;
}

/** A model: verified when a manual backs any of its cars, and how many when it is not all of them. */
export function ManualModelBadge({ make, model }: { make: string; model: string }) {
  const count = useManualIndex().model(make, model);
  if (!count) return null;
  const [backed, all] = count;
  if (!backed) return <Badge state="none" text={MANUAL_WORDS.none} />;
  return <Badge state="verified" text={MANUAL_WORDS.verified} detail={backed < all ? `${backed} of ${all}` : undefined} />;
}
