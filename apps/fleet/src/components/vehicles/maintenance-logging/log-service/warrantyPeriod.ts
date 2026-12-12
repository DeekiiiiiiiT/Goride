/**
 * LC-22 Warranty period (owner 20 Nov): ticking Warranty asks how long the part's warranty lasts. Kept in the job's
 * values (values_json): warranty_months + warranty_until (YYYY-MM-DD, from the service date).
 */
type Values = Record<string, string | number | boolean | null | undefined>;

export type Warranty = { months: number; until: string | null };

export const WARRANTY_CHOICES = [3, 6, 12, 18, 24, 36] as const;

/** "6 months", "1 year", "18 months", "2 years". */
export function warrantyLength(months: number): string {
  if (months % 12 === 0) {
    const y = months / 12;
    return y === 1 ? "1 year" : `${y} years`;
  }
  return months === 1 ? "1 month" : `${months} months`;
}

/** The service date + months, as YYYY-MM-DD (month ends clamp: 31 Jan + 1 month → 28/29 Feb). */
export function warrantyUntil(serviceDate: string | null | undefined, months: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(serviceDate ?? "");
  if (!m || !(months > 0)) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1 + months;
  const d = Number(m[3]);
  const ty = y + Math.floor(mo / 12);
  const tm = ((mo % 12) + 12) % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  const out = new Date(Date.UTC(ty, tm, Math.min(d, last)));
  return out.toISOString().slice(0, 10);
}

/** "19 Nov 2027" */
export function shortUntil(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d} ${names[m - 1]} ${y}`;
}

/** "1 year · until 19 Nov 2027" */
export function warrantyText(w: Warranty): string {
  return [warrantyLength(w.months), w.until ? `until ${shortUntil(w.until)}` : null].filter(Boolean).join(" · ");
}

export function warrantyValues(w: Warranty | null): { warranty_months: number | null; warranty_until: string | null } {
  return { warranty_months: w?.months ?? null, warranty_until: w?.until ?? null };
}

export function warrantyFromValues(values: Values | null | undefined): Warranty | null {
  const months = Number(values?.warranty_months);
  if (!Number.isFinite(months) || months <= 0) return null;
  const until = typeof values?.warranty_until === "string" && values.warranty_until ? values.warranty_until : null;
  return { months: Math.round(months), until };
}

/** Owner 12 Dec: where the warranty is from and its claim rules ("claim within 7 days"), when given. */
export function warrantyExtrasFromValues(values: Values | null | undefined): { from: string | null; terms: string | null } {
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return { from: s(values?.warranty_from), terms: s(values?.warranty_terms) };
}

export type WarrantyState = "active" | "ended" | "unknown";

/** Under warranty on `today` (YYYY-MM-DD), ended, or unknown (no end date). The end date itself still counts. */
export function warrantyState(w: Warranty | null, today: string): WarrantyState {
  if (!w?.until) return "unknown";
  return w.until >= today.slice(0, 10) ? "active" : "ended";
}

/** "Under warranty until 9 Dec 2027" / "Warranty ended 10 Sep 2026" / "Warranty: 1 year". */
export function warrantyStatusText(w: Warranty, today: string): string {
  const state = warrantyState(w, today);
  if (state === "active") return `Under warranty until ${shortUntil(w.until!)} (${warrantyLength(w.months)})`;
  if (state === "ended") return `Warranty ended ${shortUntil(w.until!)} (${warrantyLength(w.months)})`;
  return `Warranty: ${warrantyLength(w.months)}`;
}

/** Today in the user's own time zone, as YYYY-MM-DD. */
export function localToday(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export type ClaimOutcome = "waiting" | "replaced_free" | "refunded" | "rejected";

export const CLAIM_OUTCOMES: ReadonlyArray<{ value: ClaimOutcome; label: string }> = [
  { value: "waiting", label: "Waiting on the shop" },
  { value: "replaced_free", label: "Replaced free" },
  { value: "refunded", label: "Refunded" },
  { value: "rejected", label: "Rejected" },
];

export function claimOutcomeLabel(outcome: string | null | undefined): string {
  return CLAIM_OUTCOMES.find((o) => o.value === outcome)?.label ?? "Claimed";
}

export type WarrantyClaimInfo = {
  claimId: string;
  originalLineId: string | null;
  replacementLineId: string | null;
  claimedOn: string | null;
  outcome: ClaimOutcome | null;
  note: string | null;
  originalDate: string | null;
};

export function claimFrom(raw: unknown): WarrantyClaimInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.claimId !== "string") return null;
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  const outcome = CLAIM_OUTCOMES.some((o) => o.value === r.outcome) ? (r.outcome as ClaimOutcome) : null;
  return {
    claimId: r.claimId,
    originalLineId: str(r.originalLineId),
    replacementLineId: str(r.replacementLineId),
    claimedOn: str(r.claimedOn),
    outcome,
    note: str(r.note),
    originalDate: str(r.originalDate),
  };
}

/** "Warranty claimed 12 Dec 2026 · Replaced free" */
export function claimedText(claim: WarrantyClaimInfo): string {
  const on = claim.claimedOn ? ` ${shortUntil(claim.claimedOn)}` : "";
  return `Warranty claimed${on} · ${claimOutcomeLabel(claim.outcome)}`;
}

/** "Free warranty replacement for the one fitted 10 Mar 2026" */
export function replacementText(claim: WarrantyClaimInfo): string {
  const when = claim.originalDate ? ` fitted ${shortUntil(claim.originalDate)}` : "";
  return `Warranty replacement for the one${when}`;
}
