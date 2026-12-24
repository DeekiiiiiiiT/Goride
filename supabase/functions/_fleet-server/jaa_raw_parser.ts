/**
 * JAA "Company Transactions - Raw" CSV → Roam gas-card statement lines (server copy).
 *
 * Keep in sync with packages/platform-ops-ui/src/fleet-customer/jaaRawFuelCsvParser.ts
 * (classification, station/fee split, entry shape) and apps/fleet/src/utils/fuelCardMatch.ts
 * (findFuelCardByCode) and packages/roam-shared/src/fuel/fuelCardAssignmentHistory.ts
 * (driverIdAtCardTime). Drift test: jaa_raw_parser.test.ts.
 *
 * Differences from the browser copy (plan docs/plans/jaa-pull.md Rev 2):
 * - JAA dates are Jamaica clock time. The server runs on UTC, so the driver-at-time instant is built
 *   from the Jamaica wall clock (Jamaica has no daylight saving: always UTC-5).
 * - Every line needs its key (RECEIPT_NUMBER = the JAA transaction number, or a fee line's own number).
 *   Duplicates are decided by the database key table, not here.
 * - Lines from a JAA company outside `allowedCompanyCodes` are refused, never queued.
 */

/** held: money JAA moved that isn't plainly an approved fill or a card fee. Staff decide; nothing is guessed. */
export type JaaRowKind = "approved_fuel" | "fee" | "declined" | "held";
/** Why a line waits for staff: money back, an answer Roam doesn't know, not fuel, or no known fleet that day. */
export type HeldReason = "refund" | "response" | "not_fuel" | "no_fleet";
export type CsvRow = Record<string, string>;

export const JAA_RAW_HEADER = [
  "COMPANY_CODE", "COMPANY_NAME", "DEPARTMENT_NAME", "CARD_CODE", "LICENSE_NUMBER", "VEHICLE_MODEL",
  "RECEIPT_NUMBER", "AMOUNT", "TRANS_DATE", "MILEAGE", "FUEL_TYPE", "DISPLAY_FUEL_AMOUNT",
  "DISPLAY_FUEL_QUANTITY", "DISPLAY_OIL_AMOUNT", "DISPLAY_BATTERY_AMOUNT", "DISPLAY_LABOUR_AMOUNT",
  "DISPLAY_OTHER_AMOUNT", "DISPLAY_BODY_PARTS_AMOUNT", "DISPLAY_ENGINE_PARTS_AMOUNT", "DISPLAY_TYRE_AMOUNT",
  "VENDOR_NAME", "DRIVER_REFERENCE_NUMBER", "DRIVER_NAME", "RESPONSE",
] as const;

/** Columns the engine needs. The older weekly Raw CSV (14 columns) has all of them too. */
export const JAA_REQUIRED_COLUMNS = [
  "COMPANY_CODE", "CARD_CODE", "RECEIPT_NUMBER", "AMOUNT", "TRANS_DATE", "FUEL_TYPE",
  "DISPLAY_FUEL_AMOUNT", "DISPLAY_FUEL_QUANTITY", "VENDOR_NAME", "RESPONSE",
] as const;

const JAMAICA_UTC_OFFSET_HOURS = 5;

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and line breaks inside quotes, CRLF or LF, BOM. */
export function parseCsv(text: string): string[][] {
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (inQuotes) throw new Error("JAA_CSV_UNTERMINATED_QUOTE");
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  return rows;
}

export type ParsedCsv = { header: string[]; rows: CsvRow[] };

/** The standard (not Raw) CSV: its own names for the line's date and fuel; the Raw names there hold the report's totals. */
const STANDARD_NAMES: Record<string, string> = {
  TRANS_DATE: "TRANS_DATE_2", DISPLAY_FUEL_QUANTITY: "FUEL_QUANTITY", DISPLAY_FUEL_AMOUNT: "FUEL_AMOUNT",
};

/** Parse and check the header. Throws JAA_CSV_COLUMNS when a needed column is missing or there twice. */
export function parseJaaCsv(text: string): ParsedCsv {
  const table = parseCsv(text);
  if (table.length === 0) throw new Error("JAA_CSV_EMPTY");
  const header = table[0].map((h) => h.trim().toUpperCase());
  const standard = header.includes("TRANS_DATE_2");
  const needed = standard
    ? JAA_REQUIRED_COLUMNS.filter((c) => c !== "COMPANY_CODE").map((c) => STANDARD_NAMES[c] || c)
    : [...JAA_REQUIRED_COLUMNS];
  const missing = needed.filter((c) => header.indexOf(c) < 0 || header.indexOf(c) !== header.lastIndexOf(c));
  if (missing.length) throw new Error(`JAA_CSV_COLUMNS:${missing.join(",")}`);
  const rows: CsvRow[] = [];
  for (let r = 1; r < table.length; r++) {
    const cells = table[r];
    if (cells.length !== header.length) throw new Error(`JAA_CSV_ROW_SHAPE:${r}`);
    const row: CsvRow = {};
    header.forEach((h, i) => { row[h] = (cells[i] ?? "").trim(); });
    if (standard) {
      // A report with no lines still has one row of totals.
      if (!row.CARD_CODE && !row.RECEIPT_NUMBER) continue;
      for (const [raw, own] of Object.entries(STANDARD_NAMES)) row[raw] = row[own];
      row.COMPANY_CODE = /^\d{8}/.exec(row.CARD_CODE)?.[0] || "";
    }
    rows.push(row);
  }
  return { header, rows };
}

function parseAmount(raw: string | undefined): number {
  if (!raw) return NaN;
  return parseFloat(raw.replace(/[^0-9.-]/g, ""));
}

/** JAA TRANS_DATE `MM/DD/YYYY[ HH:mm[:ss]]` (ISO fallback). */
export function parseJaaTransDate(raw: string | undefined): { date: string; time?: string } | null {
  if (!raw) return null;
  const s = String(raw).trim();
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AP])M)?)?/i);
  if (m) {
    const month = Number(m[1]);
    const day = Number(m[2]);
    const year = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (m[4] != null) {
      const hour = m[7] ? (Number(m[4]) % 12) + (m[7].toUpperCase() === "P" ? 12 : 0) : Number(m[4]);
      const hh = String(hour).padStart(2, "0");
      const mm = String(Number(m[5])).padStart(2, "0");
      const ss = String(Number(m[6] || 0)).padStart(2, "0");
      return { date, time: `${hh}:${mm}:${ss}` };
    }
    return { date };
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const date = s.slice(0, 10);
    const timePart = s.includes("T") ? s.split("T")[1]?.slice(0, 8) : undefined;
    return { date, time: timePart };
  }
  return null;
}

/** The instant of a Jamaica wall-clock date and time (noon when the time is missing). */
export function jamaicaInstantMs(date: string, time?: string): number {
  const [y, mo, d] = date.split("-").map(Number);
  const t = time && /^\d{1,2}:\d{2}/.test(time) ? time : "12:00:00";
  const [hh, mi, ss] = t.split(":").map((x) => Number(x) || 0);
  return Date.UTC(y, mo - 1, d, hh + JAMAICA_UTC_OFFSET_HOURS, mi, ss);
}

export function isIssuerFeeVendor(vendorRaw: string | undefined | null): boolean {
  const v = String(vendorRaw || "").toUpperCase();
  if (!v.trim()) return false;
  return v.includes("SERVICE FEE") || v.includes("CARD FEE") || v.includes("CARD SERVICE") ||
    v.includes("REGISTRATION FEE") || /^CARD\b.*\bFEE\b/.test(v);
}

export function isDeclinedJaaResponse(responseRaw: string | undefined | null): boolean {
  const response = String(responseRaw || "").toUpperCase();
  if (!response.trim()) return false;
  return response.includes("INVALID") || response.includes("DECLIN") || response.includes("DENIED") ||
    response.includes("REJECT") || response.includes("LIMIT EXCEEDED") ||
    (response.includes("EXCEEDED") && !response.startsWith("APPR"));
}

export function classifyJaaRawRow(row: CsvRow): JaaRowKind {
  const response = (row.RESPONSE || "").toUpperCase();
  const vendor = row.VENDOR_NAME || "";
  const fuelType = (row.FUEL_TYPE || "").toUpperCase();
  const qty = parseAmount(row.DISPLAY_FUEL_QUANTITY);
  const fuelAmt = parseAmount(row.DISPLAY_FUEL_AMOUNT);
  const hasFuel = qty > 0 || fuelAmt > 0;
  const feeVendor = isIssuerFeeVendor(vendor);
  const amount = parseAmount(row.AMOUNT);
  // Money is only a fill when JAA's answer starts with APPR. Anything else that moved money waits for staff.
  const approved = response.trim().startsWith("APPR");
  if (!approved && isDeclinedJaaResponse(response)) return "declined";
  if (amount < 0) return "held";
  if (feeVendor && !hasFuel) return "fee";
  if (hasFuel) return approved ? "approved_fuel" : "held";
  if (approved && amount > 0 && vendor.trim()) return "held";
  if (fuelType === "(NONE)" || fuelType === "NONE") return "fee";
  if (!feeVendor && vendor.trim()) return "declined";
  return "fee";
}

export function normalizeFuelCardCode(raw: string | undefined | null): string {
  return String(raw || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

export type JaaInventoryCard = {
  id: string;
  cardNumber: string;
  organizationId?: string;
  assignedVehicleId?: string;
  assignedDriverId?: string | null;
  assignmentHistory?: Array<{ driverId: string; assignedAt: string; unassignedAt?: string }>;
  jaaCompanyCode?: string;
};

export function findFuelCardByCode(cards: JaaInventoryCard[], cardCode: string | undefined): JaaInventoryCard | undefined {
  const needle = normalizeFuelCardCode(cardCode);
  if (!needle || !cards.length) return undefined;
  // The very card first, so a shorter number saved by someone else can never stand in for it.
  return cards.find((c) => normalizeFuelCardCode(c.cardNumber) === needle) ?? cards.find((c) => {
    const stored = normalizeFuelCardCode(c.cardNumber);
    if (!stored) return false;
    return stored === needle || stored.endsWith(needle) || needle.endsWith(stored);
  });
}

export function driverIdAtCardTime(card: JaaInventoryCard | undefined, atMs: number): string | undefined {
  if (!card) return undefined;
  const history = card.assignmentHistory || [];
  if (!history.length) return card.assignedDriverId || undefined;
  const windows: Array<{ driverId: string; start: number; end: number }> = [];
  for (const h of history) {
    if (!h.driverId || !h.assignedAt) continue;
    const start = new Date(h.assignedAt).getTime();
    if (Number.isNaN(start)) continue;
    const end = h.unassignedAt ? new Date(h.unassignedAt).getTime() : Infinity;
    windows.push({ driverId: h.driverId, start, end: Number.isNaN(end) ? Infinity : end });
  }
  for (let i = windows.length - 1; i >= 0; i--) {
    const w = windows[i];
    if (atMs >= w.start && atMs < w.end) return w.driverId;
  }
  return card.assignedDriverId || undefined;
}

export type JaaLine = {
  key: string;
  companyCode: string;
  cardCode: string;
  kind: JaaRowKind;
  date: string;
  time?: string;
  amount: number;
  liters?: number;
  fuelAmount?: number;
  vendor?: string;
  fuelType?: string;
  response: string;
  /** Car on the JAA line (LICENSE_NUMBER / VEHICLE_MODEL), shown when the card isn't in Roam. */
  plate?: string;
  vehicleModel?: string;
  card?: JaaInventoryCard;
  /** Set when the line waits for staff. */
  heldReason?: HeldReason;
  /** The fuel entry body for POST /fuel-entries (matched, non-fee lines only). */
  entry?: Record<string, unknown>;
};

export type JaaParseResult = {
  lines: JaaLine[];
  foreignCompany: number;
  problems: string[];
};

/** Turn checked CSV rows into lines. Lines without a key, date or amount are problems (nothing is guessed). */
export function buildJaaLines(
  rows: CsvRow[],
  cards: JaaInventoryCard[],
  allowedCompanyCodes: Set<string>,
  /** Staff said a held line is fuel. */
  heldIsFuel = false,
): JaaParseResult {
  const lines: JaaLine[] = [];
  const problems: string[] = [];
  let foreignCompany = 0;
  rows.forEach((row, i) => {
    const companyCode = (row.COMPANY_CODE || "").replace(/\D/g, "");
    if (!companyCode || !allowedCompanyCodes.has(companyCode)) { foreignCompany++; return; }
    const key = (row.RECEIPT_NUMBER || "").trim().toUpperCase();
    if (!key || key.length > 80) { problems.push(`row ${i + 1}: no transaction number`); return; }
    const parsed = parseJaaTransDate(row.TRANS_DATE);
    if (!parsed) { problems.push(`row ${i + 1}: bad date`); return; }
    const amountRaw = parseAmount(row.AMOUNT);
    if (Number.isNaN(amountRaw)) { problems.push(`row ${i + 1}: bad amount`); return; }

    const sorted = classifyJaaRawRow(row);
    const kind = sorted === "held" && heldIsFuel && amountRaw > 0 ? "approved_fuel" : sorted;
    const liters = parseAmount(row.DISPLAY_FUEL_QUANTITY);
    const fuelAmount = parseAmount(row.DISPLAY_FUEL_AMOUNT);
    const vendor = row.VENDOR_NAME || undefined;
    const fuelType = row.FUEL_TYPE || undefined;
    const response = row.RESPONSE || "";
    const cardCode = normalizeFuelCardCode(row.CARD_CODE);
    const card = kind === "fee" || kind === "held" ? undefined : findFuelCardByCode(cards, cardCode);
    const amount = kind === "held" ? amountRaw : Math.abs(amountRaw);
    const line: JaaLine = {
      key, companyCode, cardCode, kind, date: parsed.date, time: parsed.time, amount,
      liters: liters > 0 ? liters : undefined, fuelAmount: fuelAmount > 0 ? fuelAmount : undefined,
      vendor, fuelType, response, card,
      heldReason: kind !== "held" ? undefined : amountRaw < 0 ? "refund" : liters > 0 || fuelAmount > 0 ? "response" : "not_fuel",
      plate: (row.LICENSE_NUMBER || "").trim() || undefined,
      vehicleModel: (row.VEHICLE_MODEL || "").trim() || undefined,
    };
    if (card && kind !== "fee") line.entry = buildFuelEntry(line, row, card);
    lines.push(line);
  });
  return { lines, foreignCompany, problems };
}

/**
 * The fleet that had the card at that moment gets the line. After a card moved, the car it is on today says nothing about
 * then, and only the card's dated history names a driver. No known fleet: the line waits for staff.
 */
export function giveToFleet(line: JaaLine, organizationId: string | null): void {
  if (!line.card || !line.entry) return;
  if (!organizationId) {
    line.card = undefined;
    line.entry = undefined;
    line.heldReason = "no_fleet";
    return;
  }
  if (organizationId === line.card.organizationId) return;
  line.entry = {
    ...line.entry, organizationId, vehicleId: undefined,
    driverId: driverIdAtCardTime({ ...line.card, assignedDriverId: undefined }, jamaicaInstantMs(line.date, line.time)),
  };
  line.card = { ...line.card, organizationId };
}

function buildFuelEntry(line: JaaLine, row: CsvRow, card: JaaInventoryCard): Record<string, unknown> {
  const isApprovedFuel = line.kind === "approved_fuel";
  const liters = line.liters ?? 0;
  const mileage = parseAmount(row.MILEAGE);
  return {
    date: line.date,
    time: line.time,
    amount: line.amount,
    liters: isApprovedFuel && liters > 0 ? liters : undefined,
    pricePerLiter: isApprovedFuel && liters > 0 ? Number((line.amount / liters).toFixed(2)) : undefined,
    location: line.vendor,
    odometer: null,
    cardId: card.id,
    vehicleId: card.assignedVehicleId,
    driverId: driverIdAtCardTime(card, jamaicaInstantMs(line.date, line.time)),
    organizationId: card.organizationId,
    type: "Card_Transaction",
    entryMode: "Floating",
    paymentSource: "Gas_Card",
    usageCategory: "ride",
    entrySource: "fuel-card",
    reconciliationStatus: isApprovedFuel ? "Pending" : "Archived",
    metadata: {
      importSource: "jaa_raw",
      jaaRowKind: line.kind,
      jaaCardCode: row.CARD_CODE,
      jaaCompanyCode: line.companyCode || card.jaaCompanyCode,
      jaaReceiptNumber: line.key,
      jaaResponse: line.response,
      jaaFuelType: line.fuelType,
      jaaFuelAmount: line.fuelAmount,
      jaaStation: line.vendor,
      jaaVendorRaw: line.vendor,
      jaaDriverName: row.DRIVER_NAME || undefined,
      jaaVehiclePlate: row.LICENSE_NUMBER || undefined,
      jaaMileage: !Number.isNaN(mileage) && mileage > 0 ? mileage : undefined,
      jaaDriverReference: row.DRIVER_REFERENCE_NUMBER || undefined,
      countsInFuelSpend: isApprovedFuel,
      countsInFuelVolume: isApprovedFuel && liters > 0,
    },
  };
}

/** Monday (YYYY-MM-DD) of the week holding a date. */
export function mondayOf(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d);
  const dow = new Date(t).getUTCDay(); // 0 Sun..6 Sat
  const back = (dow + 6) % 7;
  return new Date(t - back * 86_400_000).toISOString().slice(0, 10);
}

/** Full Monday-to-Sunday weeks inside [from, to] whose Sunday is before `today` (all Jamaica dates). */
export function finishedWeeksIn(from: string, to: string, today: string): string[] {
  const out: string[] = [];
  let mon = mondayOf(from);
  if (mon < from) mon = addDays(mon, 7);
  while (true) {
    const sun = addDays(mon, 6);
    if (sun > to || sun >= today) break;
    out.push(mon);
    mon = addDays(mon, 7);
  }
  return out;
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * 86_400_000).toISOString().slice(0, 10);
}
