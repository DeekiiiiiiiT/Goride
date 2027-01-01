/**
 * What a Roam Fleet company runs, and which kinds a new company can pick today.
 *
 * Same list as apps/fleet/src/config/transportKinds.ts (its test fails if they differ).
 * To open a kind: decide what it is stored as in organizations.service_lines, then set `line` here
 * and `open` there.
 */
export type TransportKind = {
  id: string;
  label: string;
  /** Value kept in organizations.service_lines. null = coming soon. */
  line: string | null;
};

export const TRANSPORT_KINDS: readonly TransportKind[] = [
  { id: "rideshare", label: "Rideshare", line: "rideshare" },
  { id: "delivery", label: "Delivery", line: null },
  { id: "taxi", label: "Taxi", line: null },
  { id: "rental", label: "Rental", line: "rental" },
  { id: "trucking", label: "Trucking", line: null },
  { id: "shipping", label: "Shipping", line: null },
];

/** The stored word for delivery, still sent by phone apps installed before this list. */
const SENT_AS: Record<string, string> = { rush_delivery: "delivery" };

export type SignupKindsCheck =
  | { ok: true; lines: string[] }
  | { ok: false; status: 400 | 403; code: "unknown_kind" | "coming_soon"; error: string };

/**
 * The kinds a new company asked for. Nothing sent means Rideshare: phone apps installed before the
 * choice existed send nothing. Anything else is checked, never quietly swapped for Rideshare.
 */
export function checkSignupKinds(sent: unknown): SignupKindsCheck {
  if (sent === undefined || sent === null) return { ok: true, lines: ["rideshare"] };
  const unknown: SignupKindsCheck = {
    ok: false,
    status: 400,
    code: "unknown_kind",
    error: "Pick what you run, then try again.",
  };
  if (!Array.isArray(sent) || sent.length === 0 || sent.length > TRANSPORT_KINDS.length) return unknown;

  const kinds: TransportKind[] = [];
  for (const word of sent) {
    if (typeof word !== "string") return unknown;
    const id = Object.hasOwn(SENT_AS, word) ? SENT_AS[word] : word;
    const kind = TRANSPORT_KINDS.find((k) => k.id === id);
    if (!kind) return unknown;
    kinds.push(kind);
  }
  const closed = kinds.find((k) => k.line === null);
  if (closed) {
    return {
      ok: false,
      status: 403,
      code: "coming_soon",
      error: `${closed.label} is coming soon. Pick another kind for now.`,
    };
  }
  return { ok: true, lines: [...new Set(kinds.map((k) => k.line as string))] };
}
