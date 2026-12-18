/**
 * Scan service papers (docs/service-papers-scan-plan.md) — the rules, without the database.
 *
 * Statuses on fleet.service_papers.status:
 *   sent        arrived, the reader hasn't finished (or Fleet hasn't opened it yet)
 *   to_check    read; waiting for Fleet
 *   checking    Fleet opened it — the driver can no longer change what he paid
 *   needs_page  Fleet asked for another page
 *   logged      saved as a service
 *   rejected    Not accepted (reason shown to the driver)
 *   joined      Fleet joined it to the same bill sent earlier
 */
import { linesSum, paperFingerprint, readFlags, type PaperFlag, type PaperRead } from "./service_paper_read.ts";

type Rec = Record<string, unknown>;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const OPEN_STATUSES = ["sent", "to_check", "checking", "needs_page"] as const;
export const MAX_PAGES = 40;

export type DriverAnswer = "fleet" | "all" | "part" | "unsure";
export type PaidMethod = "cash" | "card" | "transfer";

export interface PageIn {
  pageNo: number;
  kind: "page" | "mileage";
  fileUrl: string;
  mime: string | null;
  bytes: number | null;
}

export interface CreateBody {
  captureId: string;
  vehicleId: string | null;
  note: string | null;
  answer: DriverAnswer;
  paidAmount: number | null;
  paidMethod: PaidMethod | null;
  pages: PageIn[];
  /** P1.5: when the phone scanned it (ISO). Present = the car is checked at this time, never "his car now". */
  capturedAt: string | null;
}

function str(v: unknown, max = 300): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
}

function safeSegment(v: string, fallback: string): string {
  const s = v.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^[_-]+/, "");
  return s || fallback;
}

/** The photo name a page is stored under (fixed key on upload, so a re-send replaces it). */
export function pagePhotoKind(page: Pick<PageIn, "pageNo" | "kind">): string {
  return page.kind === "mileage" ? "mileage" : `page${page.pageNo}`;
}

/**
 * A page's address must be this company's own upload for this paper: the R2 key the upload route
 * builds for a paper photo (evidence/<org>/maintenance_invoice/<captureId>-<page>.<ext>). Anything
 * else (another company's file, a web address) is refused.
 */
export function pageUrlBelongs(fileUrl: string, orgId: string, captureId: string, page: Pick<PageIn, "pageNo" | "kind">): boolean {
  let key: string | null = null;
  try {
    const u = new URL(fileUrl);
    if (u.protocol !== "https:") return false;
    key = u.searchParams.get("k");
  } catch {
    return false;
  }
  if (!key) return false;
  const prefix = `evidence/${safeSegment(orgId, "no-org")}/maintenance_invoice/${captureId.toLowerCase()}-${pagePhotoKind(page)}.`;
  return key.startsWith(prefix) && /^[a-z0-9]{2,5}$/.test(key.slice(prefix.length));
}

export function readAnswer(v: unknown): DriverAnswer | null {
  return v === "fleet" || v === "all" || v === "part" || v === "unsure" ? v : null;
}

function readMethod(v: unknown): PaidMethod | null {
  return v === "cash" || v === "card" || v === "transfer" ? v : null;
}

export function readAmount(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[,\s]/g, "")) : NaN;
  if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) return null;
  return Math.round(n * 100) / 100;
}

/** "Who paid the shop?" → the stored answer. Driver paid all / part needs an amount. */
export function readPaid(body: Rec): { answer: DriverAnswer; amount: number | null; method: PaidMethod | null } | { error: string } {
  const answer = readAnswer(body.answer) ?? "fleet";
  if (answer === "fleet" || answer === "unsure") return { answer, amount: null, method: null };
  const amount = readAmount(body.paidAmount);
  if (amount == null) return { error: "Type how much you paid." };
  return { answer, amount, method: readMethod(body.paidMethod) ?? "cash" };
}

export function readPages(raw: unknown, firstPageNo = 1): PageIn[] | { error: string } {
  if (!Array.isArray(raw)) return { error: "Add a photo of the paper." };
  const out: PageIn[] = [];
  let next = firstPageNo;
  for (const p of raw.slice(0, MAX_PAGES + 1)) {
    const o = (p && typeof p === "object" ? p : {}) as Rec;
    const fileUrl = str(o.fileUrl, 2000);
    if (!fileUrl) return { error: "A photo didn't upload. Try again." };
    const kind = o.kind === "mileage" ? "mileage" : "page";
    const pageNo = Number.isInteger(o.pageNo) && Number(o.pageNo) >= 1 ? Number(o.pageNo) : next;
    next = Math.max(next, pageNo + 1);
    out.push({
      pageNo,
      kind,
      fileUrl,
      mime: str(o.mime, 60),
      bytes: Number.isInteger(o.bytes) && Number(o.bytes) >= 0 ? Number(o.bytes) : null,
    });
  }
  if (out.length > MAX_PAGES) return { error: `At most ${MAX_PAGES} photos on one paper.` };
  if (new Set(out.map((p) => p.pageNo)).size !== out.length) return { error: "Two photos have the same page number." };
  if (out.filter((p) => p.kind === "mileage").length > 1) return { error: "Only one mileage photo." };
  return out;
}

export function readCreateBody(body: Rec): CreateBody | { error: string } {
  const captureId = str(body.captureId, 40)?.toLowerCase() ?? "";
  if (!UUID_RE.test(captureId)) return { error: "Missing paper id. Update the app and try again." };
  const pages = readPages(body.pages);
  if ("error" in pages) return pages;
  if (!pages.some((p) => p.kind === "page")) return { error: "Add a photo of the paper." };
  const paid = readPaid(body);
  if ("error" in paid) return paid;
  return {
    captureId,
    vehicleId: str(body.vehicleId, 80),
    note: str(body.note, 300),
    answer: paid.answer,
    paidAmount: paid.amount,
    paidMethod: paid.method,
    pages,
    capturedAt: readCapturedAt(body.capturedAt),
  };
}

/** A phone's scan time: a real date, not in the future (5 min of clock slack). */
export function readCapturedAt(v: unknown, now = Date.now()): string | null {
  const s = str(v, 40);
  if (!s) return null;
  const t = Date.parse(s);
  if (!Number.isFinite(t) || t > now + 5 * 60_000) return null;
  return new Date(t).toISOString();
}

/** The page's file key (the `k` of its link): the same key on a re-send is the same page. */
export function pageFileKey(fileUrl: unknown): string | null {
  if (typeof fileUrl !== "string") return null;
  try {
    return new URL(fileUrl).searchParams.get("k");
  } catch {
    return null;
  }
}

/** The driver can change what he paid until Fleet opens the paper. */
export function canDriverFixPaid(row: Rec): boolean {
  return (row.status === "sent" || row.status === "to_check") && !row.checking_at;
}

export type DriverChip = "sent" | "checking" | "logged" | "needs_page" | "rejected" | "joined";

/** D5 status chip and the reason line under it. */
export function driverStatus(row: Rec, twinDate?: string | null): { chip: DriverChip; reason: string | null } {
  switch (row.status) {
    case "checking":
      return { chip: "checking", reason: null };
    case "logged":
      return { chip: "logged", reason: null };
    case "needs_page":
      return { chip: "needs_page", reason: str(row.needs_page_reason) };
    case "rejected":
      return { chip: "rejected", reason: str(row.rejected_reason) };
    case "joined":
      return { chip: "joined", reason: twinDate ? `Same as the one sent on ${shortDay(twinDate)}` : null };
    default:
      return { chip: "sent", reason: null };
  }
}

export function shortDay(iso: string): string {
  const d = new Date(`${String(iso).slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** Columns written onto the paper after a read. */
export function rowFromRead(read: PaperRead, flags: string[], nowIso: string): Rec {
  const useful = read.paperKind === "inspection" ? read.lines.length > 0 : read.total != null || read.lines.length > 0;
  return {
    read_json: read,
    read_at: nowIso,
    read_error: null,
    read_status: useful && read.paperKind !== "not_a_service" ? "read" : "needs_look",
    paper_kind: read.paperKind,
    service_date: read.date,
    shop_name: read.shop,
    invoice_number: read.invoiceNumber,
    currency: read.currency,
    subtotal: read.subtotal,
    tax: read.tax,
    discount: read.discount,
    credits: read.credits,
    total: read.total,
    odo: read.odometer,
    fingerprint: paperFingerprint(read),
    flagged: flags,
  };
}

export function lineRowsFromRead(paperId: string, read: PaperRead): Rec[] {
  return read.lines.map((l, i) => ({
    paper_id: paperId,
    line_no: i + 1,
    kind: l.kind,
    raw_text: l.rawText.slice(0, 200),
    description: l.description?.slice(0, 120) ?? null,
    part_number: l.partNumber,
    size_text: l.sizeText,
    qty: l.qty,
    unit_price: l.unitPrice,
    amount: l.amount,
    plate: l.plate,
  }));
}

/** Flags from the read plus the paper's own facts (the car's plate, what the driver said he paid). */
export function paperFlags(read: PaperRead, row: Rec, carPlate: string | null, twinId: string | null): string[] {
  const flags: string[] = readFlags(read, {
    carPlate,
    driverPaid: row.driver_paid_amount == null ? null : Number(row.driver_paid_amount),
  });
  if (twinId) flags.push("possible_duplicate");
  // Set when it was sent (P1.5), not by the reader: a new read keeps it until Fleet picks the car.
  if (Array.isArray(row.flagged) && row.flagged.includes("car_not_his_at_capture")) flags.push("car_not_his_at_capture");
  return flags;
}

/** F2 reason chip words for a flag (only the ones a manager must act on). */
export const FLAG_WORDS: Record<PaperFlag | "possible_duplicate" | "car_not_his_at_capture", string> = {
  total_mismatch: "Total doesn't add up",
  quote: "This is a quote, not a bill",
  not_jmd: "In US$ — check the rate",
  no_prices: "No prices on this paper",
  no_total: "Total not read",
  not_a_service: "Not a service paper",
  two_cars: "Names two cars",
  not_drivers_car: "Not this driver's car",
  paid_more_than_bill: "The driver says they paid more than the bill",
  possible_duplicate: "Looks like the same bill",
  car_not_his_at_capture: "Scanned for a car the driver didn't have then",
};

/**
 * What the fleet owes the driver once the service is saved. Fleet's answer wins over the driver's.
 * "all" pays back the saved total (capped at it); "part" pays the amount Fleet confirmed, never above the total.
 */
export function paybackAmountFor(
  answer: "fleet" | "all" | "part",
  amount: number | null,
  serviceTotal: number | null,
): number {
  if (answer === "fleet") return 0;
  const cap = serviceTotal != null && serviceTotal > 0 ? serviceTotal : null;
  const want = answer === "all" ? (amount ?? cap ?? 0) : (amount ?? 0);
  const out = cap != null ? Math.min(want, cap) : want;
  return Math.max(0, Math.round(out * 100) / 100);
}

export { linesSum };

// ---------------------------------------------------------------- F5: one paper, several cars
export type SplitGroup = { vehicleId: string; lineIds: string[]; loggedWorkOrderId: string | null };

/** The paper's split, when its lines are given to two or more cars; null otherwise. Order = first line's order. */
export function splitGroups(lines: Rec[], splitLogged: unknown): SplitGroup[] | null {
  const logged = (splitLogged && typeof splitLogged === "object" ? splitLogged : {}) as Record<string, unknown>;
  const byCar = new Map<string, string[]>();
  const sorted = [...lines].sort((a, b) => Number(a.line_no) - Number(b.line_no));
  for (const l of sorted) {
    const car = typeof l.assigned_vehicle_id === "string" && l.assigned_vehicle_id ? l.assigned_vehicle_id : null;
    if (!car) continue;
    const list = byCar.get(car) ?? [];
    list.push(String(l.id));
    byCar.set(car, list);
  }
  if (byCar.size < 2) return null;
  return [...byCar].map(([vehicleId, lineIds]) => ({
    vehicleId,
    lineIds,
    loggedWorkOrderId: typeof logged[vehicleId] === "string" ? String(logged[vehicleId]) : null,
  }));
}

/** Validates a split request: [{ vehicleId, lineIds }] over this paper's lines, at least two cars, each line once. */
export function readSplitBody(raw: unknown, paperLineIds: string[]): { groups: Array<{ vehicleId: string; lineIds: string[] }> } | { error: string } {
  if (!Array.isArray(raw)) return { error: "Give each line to its car." };
  const known = new Set(paperLineIds);
  const seen = new Set<string>();
  const groups: Array<{ vehicleId: string; lineIds: string[] }> = [];
  for (const g of raw) {
    const o = (g && typeof g === "object" ? g : {}) as Rec;
    const vehicleId = typeof o.vehicleId === "string" ? o.vehicleId : "";
    if (!vehicleId) return { error: "Pick a car for each group." };
    const ids = Array.isArray(o.lineIds) ? o.lineIds.map(String) : [];
    if (!ids.length) continue;
    for (const id of ids) {
      if (!known.has(id)) return { error: "A line isn't on this paper." };
      if (seen.has(id)) return { error: "A line is given to two cars." };
      seen.add(id);
    }
    const same = groups.find((x) => x.vehicleId === vehicleId);
    if (same) same.lineIds.push(...ids);
    else groups.push({ vehicleId, lineIds: ids });
  }
  if (groups.length < 2) return { error: "Pick two different cars to split, or use one car." };
  return { groups };
}

// ---------------------------------------------------------------- rejected papers: photos go after 14 days
export const REJECTED_KEEP_DAYS = 14;

/** The R2 keys to delete for a rejected paper: only this paper's own photo keys, never anything else. */
export function rejectedPageKeys(keys: Array<string | null>, captureId: string): string[] {
  const id = String(captureId).toLowerCase();
  return keys.filter((k): k is string =>
    typeof k === "string" && /^evidence\/[^/]+\/maintenance_invoice\//.test(k) && k.split("/").pop()!.toLowerCase().startsWith(`${id}-`)
  );
}
