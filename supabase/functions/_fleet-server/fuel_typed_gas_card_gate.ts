/**
 * Gas card fills come only from Roam (21 Dec 2026 owner rule).
 *
 * Roam issues the gas cards, so only Roam knows the real charges: they arrive on the card
 * statement. A fill typed into Fleet can never be a gas card fill, new or by an edit.
 * Allowed: statement rows (Card_Transaction), the card part of a Gas Card + Cash split,
 * driver-app gas card check-ins (odometer + station, no money), and older typed gas card
 * fills that stay as they are.
 */

export const TYPED_GAS_CARD_REFUSAL =
  "Gas card fills come from Roam's card statement, so they can't be typed in. Pick how the cash was paid instead.";

type FillLike = {
  type?: unknown;
  paymentSource?: unknown;
  metadata?: unknown;
};

function metaOf(e: FillLike | null | undefined): Record<string, unknown> {
  const m = e?.metadata;
  return m && typeof m === "object" ? (m as Record<string, unknown>) : {};
}

/**
 * Refusal message when this save would make a Fleet-typed gas card fill, else null.
 * `next.metadata.loggedFrom` must already be stamped by the server.
 */
export function typedGasCardRefusal(
  next: FillLike,
  existing: FillLike | null | undefined,
): string | null {
  if (String(next.paymentSource || "") !== "Gas_Card") return null;
  if (String(next.type || "") === "Card_Transaction") return null;
  const m = metaOf(next);
  if (m.splitRole === "card") return null;
  if (String(m.loggedFrom || "") !== "fleet") return null;
  // An older typed gas card fill keeps what it was; only becoming one is refused.
  if (existing && String(existing.paymentSource || "") === "Gas_Card") return null;
  return TYPED_GAS_CARD_REFUSAL;
}

const MONEY_FIELDS = ["amount", "date", "driverId", "vehicleId", "paymentSource", "companyPaidFrom"];

/** True when a correction changed something the books carry, so the fill is booked again. */
export function correctionMovesMoney(diffs: Record<string, unknown> | null | undefined): boolean {
  if (!diffs) return false;
  return MONEY_FIELDS.some((f) => f in diffs);
}
