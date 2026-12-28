/**
 * Writing a verified station onto a fill, and which station an Approve may use.
 *
 * Only two things name a station: Roam (fuel_station_check.ts) for a fill a driver's phone sent, and
 * the company for a fill it typed in itself. What the phone or the driver says is never used.
 *
 * Pure — no KV, no network. Callers inject the station lookup.
 */

export type VerifiedClaimStation = {
  id: string;
  name?: string | null;
  address?: string | null;
  status?: string | null;
  organizationId?: string | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

export type ApprovedStationSource = "admin" | "none";

export type ApprovedStationLink = {
  /** Which evidence produced the link (for logging). */
  source: ApprovedStationSource;
  station: VerifiedClaimStation | null;
  reason: "linked" | "none_sent" | "admin_station_missing" | "admin_station_not_verified";
};

function toClaimStation(
  station: Record<string, unknown>,
  fallbackId: string,
): VerifiedClaimStation {
  return {
    id: text(station.id) || fallbackId,
    name: text(station.name ?? station.stationName) || null,
    address: text(station.address) || null,
    status: "verified",
    organizationId: text(station.organizationId ?? station.organization_id) || null,
  };
}

/**
 * The station the company typed the fill in with, when it is a real verified one. No station sent,
 * or an unverified one: no link here, and Roam decides. Mutates `tx`. Returns the station so the
 * caller can pass it to ensureFuelEntryForApprovedTx as `matchedStation`.
 */
export async function linkApprovedFillStation(
  tx: Record<string, unknown>,
  opts: {
    adminStationId?: unknown;
    adminStationLocation?: unknown;
    getStation: (stationId: string) => Promise<Record<string, unknown> | null | undefined>;
  },
): Promise<ApprovedStationLink> {
  const adminId = text(opts.adminStationId);
  if (adminId) {
    let adminStation: Record<string, unknown> | null | undefined = null;
    try {
      adminStation = await opts.getStation(adminId);
    } catch {
      adminStation = null;
    }
    if (!asRecord(adminStation)) {
      return { source: "none", station: null, reason: "admin_station_missing" };
    }
    // The admin branch has always required exactly this — do not tighten or loosen it here.
    if (text(adminStation!.status).toLowerCase() !== "verified") {
      return { source: "none", station: null, reason: "admin_station_not_verified" };
    }
    const station = toClaimStation(adminStation!, adminId);
    linkTransactionToVerifiedStation(tx, station, {
      method: "admin_approval_station",
      stationLocation: text(opts.adminStationLocation) || null,
    });
    return { source: "admin", station, reason: "linked" };
  }

  return { source: "none", station: null, reason: "none_sent" };
}

/** The company typed this fill in itself (Add fuel / bulk). Anything a driver's phone sent is not. */
export function isCompanyEnteredFill(tx: Record<string, unknown>): boolean {
  const m = asRecord(tx.metadata) ?? {};
  const entry = text(m.entrySource) || text(tx.entrySource);
  if (text(m.captureId) || m.photoFirst === true || entry === "driver-portal") return false;
  return ["Manual", "Bulk Manual", "Bulk Log", "Manual Request"].includes(text(m.source)) ||
    ["admin-manual", "bulk-import", "admin-edit"].includes(entry);
}

/**
 * Which station an Approve may use. Roam decides the station of a driver's fill, never the company,
 * so a station sent with the Approve is ignored there, and so is a link already on the fill (it can
 * come from a form pick or a loose 600 m GPS match). A fill the company typed in keeps the station it
 * was typed with. undefined = let Roam decide (decideFillStation).
 */
export function stationForApproval(tx: Record<string, unknown>, sentStationId: unknown): string | undefined {
  if (!isCompanyEnteredFill(tx)) return undefined;
  const m = asRecord(tx.metadata) ?? {};
  return text(sentStationId) || text(m.matchedStationId) || text(tx.matchedStationId) || undefined;
}

/**
 * Write the station link onto a transaction. Mutates `tx` in place. Money, litres and odometer
 * are untouched.
 */
export function linkTransactionToVerifiedStation(
  tx: Record<string, unknown>,
  station: VerifiedClaimStation,
  opts: { method: string; stationLocation?: string | null },
): void {
  const stationId = text(station.id);
  const stationName = text(station.name);
  const meta = asRecord(tx.metadata) ?? {};

  tx.matchedStationId = stationId;
  if (stationName) tx.vendor = stationName;
  tx.metadata = {
    ...meta,
    matchedStationId: stationId,
    locationStatus: "verified",
    verificationMethod: opts.method,
    stationLocation:
      text(opts.stationLocation) ||
      text(station.address) ||
      text(meta.stationLocation) ||
      undefined,
    stationGateHold: false,
    holdReason: undefined,
    holdTimestamp: undefined,
    stationUnsure: undefined,
  };
}
