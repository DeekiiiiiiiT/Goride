/**
 * The station the phone already picked → verified station link on approve + backfill.
 *
 * The driver app saves "Where did you fuel?" as metadata.driverClaim.stationId (plus
 * nearbyStationChip) and never as matchedStationId (apps/driver/.../fuelPhotoFill.ts). The
 * Fleet Review Queue sends no station when the card says "From location"
 * (apps/fleet/.../FuelNeedsLookPanel.tsx), so POST /expenses/approve used to leave the fill
 * unlinked and Transaction Logs showed "REVIEW REQUIRED".
 *
 * This module is the single decision point for that claim. It never guesses: a claim with no
 * id, a "left the station" flag, a missing station or a station that is not verified stays
 * unknown, exactly as before.
 *
 * Pure — no KV, no network. Callers inject the station lookup.
 */

export const DRIVER_CLAIM_VERIFICATION_METHOD = "driver_gps_claim";

export type VerifiedClaimStation = {
  id: string;
  name?: string | null;
  address?: string | null;
  status?: string | null;
  organizationId?: string | null;
};

export type DriverClaimLinkReason =
  | "linked"
  | "no_claim"
  | "no_station_id"
  | "left_station"
  | "station_missing"
  | "station_not_verified"
  | "other_org";

export type DriverClaimLinkResult = {
  station: VerifiedClaimStation | null;
  /** Why the claim was (or was not) linked. Logged only — never shown as an error. */
  reason: DriverClaimLinkReason;
};

export type DriverClaimLinkDeps = {
  /** `station:<id>` lookup (KV read-through to places.place). */
  getStation: (stationId: string) => Promise<Record<string, unknown> | null | undefined>;
  /** The transaction's (or caller's) organisation. Empty/null = no org restriction. */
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

/** metadata.driverClaim when it is an object, else null. */
export function readDriverClaim(
  record: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  const meta = asRecord(record?.metadata);
  return asRecord(meta?.driverClaim);
}

/** Trimmed driverClaim.stationId, or "" when the phone had no station. */
export function driverClaimStationId(
  record: Record<string, unknown> | null | undefined,
): string {
  return text(readDriverClaim(record)?.stationId);
}

/** True for boolean true and the string "true" (old rows may store either). */
export function driverClaimLeftStation(
  record: Record<string, unknown> | null | undefined,
): boolean {
  const value = readDriverClaim(record)?.leftStation;
  return value === true || value === "true";
}

/**
 * A station may be linked only when it exists, is Verified GOD, and is not another
 * organisation's private station. Stations without an organisation are the shared catalogue.
 */
export function isUsableVerifiedStation(
  station: Record<string, unknown> | null | undefined,
  organizationId?: string | null,
): boolean {
  const s = asRecord(station);
  if (!s) return false;
  if (text(s.status).toLowerCase() !== "verified") return false;
  const stationOrg = text(s.organizationId ?? s.organization_id);
  const org = text(organizationId);
  if (org && stationOrg && stationOrg !== org) return false;
  return true;
}

/**
 * Decide whether the phone's claim may become a verified link.
 *
 * Order matters: a "left the station" claim is rejected before any station read, so a stale
 * or reused claim can never attach a station the driver already drove away from.
 */
export async function resolveDriverClaimStation(
  record: Record<string, unknown> | null | undefined,
  deps: DriverClaimLinkDeps,
): Promise<DriverClaimLinkResult> {
  if (!readDriverClaim(record)) return { station: null, reason: "no_claim" };

  const stationId = driverClaimStationId(record);
  if (!stationId) return { station: null, reason: "no_station_id" };
  if (driverClaimLeftStation(record)) return { station: null, reason: "left_station" };

  let station: Record<string, unknown> | null | undefined = null;
  try {
    station = await deps.getStation(stationId);
  } catch {
    station = null;
  }
  if (!asRecord(station)) return { station: null, reason: "station_missing" };

  const s = asRecord(station)!;
  if (text(s.status).toLowerCase() !== "verified") {
    return { station: null, reason: "station_not_verified" };
  }
  if (!isUsableVerifiedStation(s, deps.organizationId)) {
    return { station: null, reason: "other_org" };
  }

  return {
    station: {
      id: text(s.id) || stationId,
      name: text(s.name ?? s.stationName) || null,
      address: text(s.address) || null,
      status: "verified",
      organizationId: text(s.organizationId ?? s.organization_id) || null,
    },
    reason: "linked",
  };
}

export type ApprovedStationSource = "admin" | "driver_claim" | "none";

export type ApprovedStationLink = {
  /** Which evidence produced the link (for logging). */
  source: ApprovedStationSource;
  station: VerifiedClaimStation | null;
  reason: DriverClaimLinkReason | "admin_station_missing" | "admin_station_not_verified";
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
 * The single decision POST /expenses/approve makes about a station link.
 *
 * - An admin-picked station always wins. Sent but unverified/missing → no link (existing
 *   behaviour: the request keeps today's "unknown"; the phone claim is never used as a
 *   fallback for a station the admin explicitly chose).
 * - No admin station ("From location") → the phone's driverClaim, under the same rules as
 *   resolveDriverClaimStation.
 *
 * Mutates `tx` exactly like the admin branch always has. Returns the resolved station so the
 * caller can pass it to ensureFuelEntryForApprovedTx as `matchedStation`.
 */
export async function linkApprovedFillStation(
  tx: Record<string, unknown>,
  opts: {
    adminStationId?: unknown;
    adminStationLocation?: unknown;
    organizationId?: string | null;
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

  const category = text(tx.category);
  if (category !== "Fuel" && category !== "Fuel Reimbursement") {
    return { source: "none", station: null, reason: "no_claim" };
  }

  const claim = await resolveDriverClaimStation(tx, {
    getStation: opts.getStation,
    organizationId: opts.organizationId,
  });
  if (!claim.station) return { source: "none", station: null, reason: claim.reason };

  linkTransactionToVerifiedStation(tx, claim.station, {
    method: DRIVER_CLAIM_VERIFICATION_METHOD,
    stationLocation: claim.station.address,
  });
  return { source: "driver_claim", station: claim.station, reason: "linked" };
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
 * Which station an Approve may use besides the driver's claim. Roam decides the station of a
 * driver's fill, never the company, so a station sent with the Approve is ignored there, and so is
 * a link already on the fill (it can come from a form pick or a loose 600 m GPS match). A fill the
 * company typed in keeps the station it was typed with. undefined = let Roam decide
 * (decideFillStation: Roam's own answer, the driver's claim, the GPS fence, or a Station check).
 */
export function stationForApproval(tx: Record<string, unknown>, sentStationId: unknown): string | undefined {
  if (!isCompanyEnteredFill(tx)) return undefined;
  const m = asRecord(tx.metadata) ?? {};
  return text(sentStationId) || text(m.matchedStationId) || text(tx.matchedStationId) || undefined;
}

/**
 * Write the station link onto a transaction. Used for both the admin pick and the phone claim,
 * so both paths set exactly the same fields. Mutates `tx` in place. Money, litres and odometer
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
  };
}

/**
 * Same fields on the fuel log row. Used by the backfill for fills already posted before the
 * approve fallback existed; new approvals inherit the link from the transaction.
 * Mutates `entry` in place.
 */
export function linkFuelEntryToVerifiedStation(
  entry: Record<string, unknown>,
  station: VerifiedClaimStation,
  opts: { method: string; stationLocation?: string | null },
): void {
  const stationId = text(station.id);
  const stationName = text(station.name);
  const meta = asRecord(entry.metadata) ?? {};
  const address = text(opts.stationLocation) || text(station.address) || text(entry.stationAddress) ||
    text(meta.stationLocation);
  const previousVendor = text(entry.vendor).toLowerCase();

  entry.matchedStationId = stationId;
  if (stationName) entry.vendor = stationName;
  // A fresh approval shows the station name as the place. Replace only placeholder text —
  // never a real place name the row already carried.
  const currentLocation = text(entry.location).toLowerCase();
  const placeholder =
    !currentLocation ||
    currentLocation.includes("unknown") ||
    currentLocation === "manual entry" ||
    currentLocation === "fuel" ||
    currentLocation === "fuel reimbursement" ||
    currentLocation === "reimbursement" ||
    currentLocation === previousVendor;
  if (placeholder && stationName) entry.location = stationName;
  if (address) entry.stationAddress = address;
  entry.metadata = {
    ...meta,
    matchedStationId: stationId,
    locationStatus: "verified",
    verificationMethod: opts.method,
    stationLocation: address || meta.stationLocation,
    stationGateHold: false,
    holdReason: undefined,
    holdTimestamp: undefined,
  };
}
