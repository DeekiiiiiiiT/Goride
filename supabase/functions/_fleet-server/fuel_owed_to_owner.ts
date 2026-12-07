/**
 * Owed to owner — Company paid fuel the fleet owner paid with their own money.
 *
 * A fill counts when Paid By is Company paid (stored paymentSource Petty_Cash),
 * metadata.companyPaidFrom is 'owner', it is not voided and it has not been
 * paid back (metadata.ownerRepaidAt). Paying back is not a new expense: it only
 * clears the owed amount.
 */

type Rec = Record<string, unknown>;

export type OwedToOwnerRow = {
  id: string;
  date: string;
  vehicleId: string | null;
  plate: string | null;
  amount: number;
  location: string | null;
};

export type OwedToOwnerResult = {
  rows: OwedToOwnerRow[];
  total: number;
  count: number;
};

const COMPANY_PAID = new Set(["Petty_Cash", "petty_cash", "Petty Cash"]);

function metaOf(entry: Rec): Rec {
  const m = entry?.metadata;
  return m && typeof m === "object" ? (m as Rec) : {};
}

function text(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** Paid By — metadata wins, same as the Transaction Logs column. */
export function isCompanyPaidFill(entry: Rec): boolean {
  const raw = text(metaOf(entry).paymentSource) || text(entry.paymentSource);
  return COMPANY_PAID.has(raw);
}

export function isOwnerPaidFill(entry: Rec): boolean {
  if (!entry || typeof entry !== "object") return false;
  if (!isCompanyPaidFill(entry)) return false;
  const meta = metaOf(entry);
  return text(meta.companyPaidFrom) === "owner";
}

export function isVoidedFill(entry: Rec): boolean {
  const meta = metaOf(entry);
  return entry.isVoided === true || meta.isVoided === true || meta.voided === true ||
    text(entry.status).toLowerCase() === "voided";
}

/** Still owed: owner paid, not voided, not yet paid back. */
export function isOwedToOwner(entry: Rec): boolean {
  if (!isOwnerPaidFill(entry)) return false;
  if (isVoidedFill(entry)) return false;
  return !text(metaOf(entry).ownerRepaidAt);
}

function money(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function locationOf(entry: Rec): string | null {
  const meta = metaOf(entry);
  return (
    text(entry.location) ||
    text(entry.stationName) ||
    text(meta.stationName) ||
    text(entry.stationAddress) ||
    null
  );
}

/** Rows + server total, oldest first. `plates` maps vehicleId → plate. */
export function buildOwedToOwner(
  entries: Rec[],
  plates: Record<string, string> = {},
): OwedToOwnerResult {
  const seen = new Set<string>();
  const rows: OwedToOwnerRow[] = [];
  for (const e of entries) {
    if (!isOwedToOwner(e)) continue;
    const id = text(e.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const vehicleId = text(e.vehicleId) || null;
    rows.push({
      id,
      date: text(e.date).slice(0, 10),
      vehicleId,
      plate: vehicleId ? plates[vehicleId] || null : null,
      amount: money(e.amount),
      location: locationOf(e),
    });
  }
  rows.sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date)));
  const cents = rows.reduce((sum, r) => sum + Math.round(r.amount * 100), 0);
  return { rows, total: cents / 100, count: rows.length };
}

/** Why a single entry cannot be marked paid back (null = it can). */
export function repaidRefusal(entry: Rec | null | undefined): string | null {
  if (!entry) return "not_found";
  if (!isOwnerPaidFill(entry)) return "not_owner_paid";
  if (isVoidedFill(entry)) return "voided";
  if (text(metaOf(entry).ownerRepaidAt)) return "already_paid_back";
  return null;
}

export function stampOwnerRepaid(entry: Rec, userId: string, at: string): Rec {
  return {
    ...entry,
    metadata: { ...metaOf(entry), ownerRepaidAt: at, ownerRepaidBy: userId },
  };
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Both dates required, from ≤ to, at most 3 years apart. */
export function parseOwedRange(from: unknown, to: unknown): { from: string; to: string } | null {
  const f = text(from).slice(0, 10);
  const t = text(to).slice(0, 10);
  if (!YMD.test(f) || !YMD.test(t)) return null;
  if (f > t) return null;
  const days = (Date.parse(`${t}T00:00:00Z`) - Date.parse(`${f}T00:00:00Z`)) / 86_400_000;
  if (!Number.isFinite(days) || days > 366 * 3) return null;
  return { from: f, to: t };
}

export const OWED_REPAID_MAX_IDS = 200;

export function parseRepaidIds(body: unknown): string[] | null {
  const raw = (body as Rec | null)?.entryIds;
  if (!Array.isArray(raw)) return null;
  const ids = [...new Set(raw.map((v) => text(v)).filter(Boolean))];
  if (ids.length === 0 || ids.length > OWED_REPAID_MAX_IDS) return null;
  if (ids.some((id) => id.length > 128 || id.includes(":"))) return null;
  return ids;
}
