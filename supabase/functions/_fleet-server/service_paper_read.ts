/**
 * Scan service papers (docs/service-papers-scan-plan.md) — the bill reader.
 *
 * One reader for every place a service paper is read:
 *   - Fleet "Scan invoice / receipt" (POST /parse-invoice, one photo, answered at once)
 *   - the papers queue (fleet.service_paper_read_queue, every page of one paper)
 *
 * Rules (plan §2 step 8, §6 "A wrong read"):
 *   - Anything the reader can't see is null ("Not read"), never guessed.
 *   - Anything it saw but isn't sure of keeps its value and is marked "not_sure".
 *   - Amounts are the printed figures. Nothing is converted between currencies.
 *   - The cost a service gets is the paper's total payable (tax, discount and credits already in it).
 *
 * The parse and the checks are pure, so they are tested without a network call.
 */
import { GoogleGenerativeAI } from "npm:@google/generative-ai";
import { GEMINI_TEXT_MODEL } from "./gemini_models.ts";
import { trackedProviderCall } from "./api_usage_logger.ts";

export type ReadMark = "read" | "not_sure" | "not_read";
export type PaperKind = "invoice" | "receipt" | "quote" | "inspection" | "mixed" | "not_a_service";
export type LineKind = "job" | "part" | "labour" | "fee" | "credit" | "finding";

export interface PaperReadLine {
  kind: LineKind;
  rawText: string;
  description: string;
  partNumber: string | null;
  sizeText: string | null;
  qty: number | null;
  unitPrice: number | null;
  amount: number | null;
  /** Plate printed against this line, when the paper names more than one car. */
  plate: string | null;
}

export interface PaperCredit {
  label: string;
  /** Always negative or zero: it lowers what is payable. */
  amount: number;
}

export const READ_FIELDS = [
  "date",
  "shop",
  "invoiceNumber",
  "odometer",
  "currency",
  "subtotal",
  "tax",
  "discount",
  "credits",
  "total",
  "plate",
] as const;
export type ReadField = (typeof READ_FIELDS)[number];

export interface PaperRead {
  paperKind: PaperKind;
  date: string | null;
  shop: string | null;
  invoiceNumber: string | null;
  odometer: number | null;
  /** ISO code: JMD, USD, … null when no currency is printed. */
  currency: string | null;
  subtotal: number | null;
  tax: number | null;
  discount: number | null;
  credits: PaperCredit[];
  total: number | null;
  plates: string[];
  lines: PaperReadLine[];
  /** A warranty period printed on the paper, in months (e.g. "12 months warranty" → 12). */
  warrantyMonths: number | null;
  /** Plain summary of the work for the service notes. */
  notes: string | null;
  /** Old Log service type words ('oil' | 'tires' | 'brake' | 'inspection' | 'repair' | 'maintenance' | 'other'). */
  serviceType: string | null;
  confidence: Record<ReadField, ReadMark>;
  /** Plain-word gaps the reader named ("The total isn't in the photo"). */
  gaps: string[];
}

type Rec = Record<string, unknown>;

const SERVICE_TYPES = new Set(["oil", "tires", "brake", "inspection", "repair", "maintenance", "other"]);
const KINDS = new Set<PaperKind>(["invoice", "receipt", "quote", "inspection", "mixed", "not_a_service"]);
const LINE_KINDS = new Set<LineKind>(["job", "part", "labour", "fee", "credit", "finding"]);

export function readerPrompt(pageCount: number): string {
  return `You read paperwork a car mechanic, tyre shop or parts store handed to a driver in Jamaica.
There ${pageCount === 1 ? "is 1 photo" : `are ${pageCount} photos`}; together they are ONE visit. Some may be handwritten, blurry, cut off or not in English.

Golden rule: NEVER guess. If you cannot clearly see a value, return null for it. If you can see it but are not certain of every digit, return it and set "sure": false.

Dates: Jamaica writes DD/MM/YYYY. The FIRST number is the day. "01/12/2026" = 1 December 2026 = "2026-12-01".
Money: copy the printed figures. Do not convert currencies. Do not add tax to the total yourself.

Return ONLY this JSON (no markdown):
{
  "paperKind": "invoice" | "receipt" | "quote" | "inspection" | "mixed" | "not_a_service",
  "date":          {"value": "YYYY-MM-DD" | null, "sure": true|false},
  "shop":          {"value": "the business that did the work or sold the parts" | null, "sure": true|false},
  "invoiceNumber": {"value": "as printed" | null, "sure": true|false},
  "odometer":      {"value": number | null, "sure": true|false},
  "currency":      {"value": "JMD" | "USD" | other ISO code | null, "sure": true|false},
  "subtotal":      {"value": number | null, "sure": true|false},
  "tax":           {"value": number | null, "sure": true|false},
  "discount":      {"value": number | null, "sure": true|false},
  "total":         {"value": number | null, "sure": true|false},
  "credits":       [{"label": "Core charge" | "Old battery trade-in" | ..., "amount": number}],
  "plates":        ["licence plates printed on the paper"],
  "lines": [{
    "kind": "job" | "part" | "labour" | "fee" | "credit" | "finding",
    "rawText": "the line exactly as printed",
    "description": "plain English name of the job or part",
    "partNumber": string | null,
    "sizeText": "a tyre size like 185/60R14 or a battery code like 70B24L, as printed" | null,
    "qty": number | null,
    "unitPrice": number | null,
    "amount": number | null,
    "plate": "plate this line is for, only when the paper names more than one car" | null
  }],
  "warrantyMonths": number | null,
  "serviceType": "oil" | "tires" | "brake" | "inspection" | "repair" | "maintenance" | "other",
  "notes": "short plain summary of every job done and part replaced",
  "gaps": ["plain sentences naming what you could not read, e.g. 'The total is cut off at the edge of the photo.'"]
}

Meanings:
- "total" is the TOTAL PAYABLE: what the customer had to pay, after tax, discount and credits.
- "quote" = an estimate for work not yet done (words like QUOTE, ESTIMATE, PRO-FORMA, and no payment).
- "inspection" = a check sheet listing findings with no prices. Its findings are lines of kind "finding" with amount null.
- "not_a_service" = not paperwork for a car repair or car parts.
- A core charge, old-battery trade-in or deposit returned is a credit with a NEGATIVE amount.
- If the paper is not in English, translate "description" and keep "rawText" as printed.`;
}

function obj(v: unknown): Rec {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {};
}

/** A printed figure → number. "J$14,500.00" → 14500. Words or blanks → null. */
export function moneyOf(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
  if (typeof v !== "string") return null;
  const s = v.replace(/[,\s]/g, "").replace(/^(?:J?\$|JMD|USD|US\$)/i, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function textOf(v: unknown, max = 200): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
}

/** YYYY-MM-DD that is a real calendar day, else null. */
export function dateOf(v: unknown): string | null {
  const t = textOf(v, 10);
  if (!t || !/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  const d = new Date(`${t}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t ? null : t;
}

export function currencyOf(v: unknown): string | null {
  const t = textOf(v, 8)?.toUpperCase().replace(/[^A-Z$]/g, "");
  if (!t) return null;
  if (t === "J$" || t === "JA$" || t === "JMD") return "JMD";
  if (t === "US$" || t === "USD") return "USD";
  return /^[A-Z]{3}$/.test(t) ? t : null;
}

export function plateOf(v: unknown): string | null {
  const t = textOf(v, 16)?.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return t && t.length >= 3 ? t : null;
}

function field<T>(raw: unknown, parse: (v: unknown) => T | null): { value: T | null; mark: ReadMark } {
  const o = obj(raw);
  // The model may also answer with a bare value.
  const inner = "value" in o ? o.value : raw && typeof raw === "object" ? null : raw;
  const value = parse(inner);
  if (value == null) return { value: null, mark: "not_read" };
  return { value, mark: o.sure === false ? "not_sure" : "read" };
}

function odoOf(v: unknown): number | null {
  const n = moneyOf(v);
  return n != null && n > 0 && n < 2_000_000 ? Math.round(n) : null;
}

function lineOf(raw: unknown): PaperReadLine | null {
  const o = obj(raw);
  const rawText = textOf(o.rawText, 200) ?? textOf(o.description, 200);
  if (!rawText) return null;
  const kind = LINE_KINDS.has(o.kind as LineKind) ? (o.kind as LineKind) : "job";
  const qty = moneyOf(o.qty);
  return {
    kind,
    rawText,
    description: textOf(o.description, 120) ?? rawText,
    partNumber: textOf(o.partNumber, 60),
    sizeText: textOf(o.sizeText, 40),
    qty: qty != null && qty > 0 ? qty : null,
    unitPrice: moneyOf(o.unitPrice),
    amount: kind === "finding" ? moneyOf(o.amount) ?? null : moneyOf(o.amount),
    plate: plateOf(o.plate),
  };
}

/** The model's text (may carry ```json fences or chatter) → a clean PaperRead. Throws only when there is no JSON. */
export function parsePaperRead(text: string): PaperRead {
  const match = String(text ?? "").match(/\{[\s\S]*\}/);
  if (!match) throw new Error("The reader returned no answer");
  const o = obj(JSON.parse(match[0]));

  const date = field(o.date, dateOf);
  const shop = field(o.shop, (v) => textOf(v, 120));
  const invoiceNumber = field(o.invoiceNumber, (v) => textOf(v, 60));
  const odometer = field(o.odometer, odoOf);
  const currency = field(o.currency, currencyOf);
  const subtotal = field(o.subtotal, moneyOf);
  const tax = field(o.tax, moneyOf);
  const discount = field(o.discount, (v) => {
    const n = moneyOf(v);
    return n == null ? null : Math.abs(n);
  });
  const total = field(o.total, moneyOf);

  const credits: PaperCredit[] = (Array.isArray(o.credits) ? o.credits : [])
    .map((c) => {
      const r = obj(c);
      const amount = moneyOf(r.amount);
      const label = textOf(r.label, 80);
      return amount == null || !label ? null : { label, amount: -Math.abs(amount) };
    })
    .filter((c): c is PaperCredit => c != null)
    .slice(0, 20);

  const lines = (Array.isArray(o.lines) ? o.lines : []).map(lineOf).filter((l): l is PaperReadLine => l != null).slice(0, 60);
  const plates = [
    ...new Set(
      [...(Array.isArray(o.plates) ? o.plates : []), ...lines.map((l) => l.plate)]
        .map(plateOf)
        .filter((p): p is string => p != null),
    ),
  ].slice(0, 6);

  let paperKind = KINDS.has(o.paperKind as PaperKind) ? (o.paperKind as PaperKind) : "invoice";
  // An inspection sheet carries no money, whatever the model put in "total".
  const inspection = paperKind === "inspection";
  const warranty = moneyOf(o.warrantyMonths);
  const serviceType = textOf(o.serviceType, 20)?.toLowerCase() ?? null;
  const gaps = (Array.isArray(o.gaps) ? o.gaps : []).map((g) => textOf(g, 160)).filter((g): g is string => !!g).slice(0, 6);
  if (paperKind === "mixed" && lines.length === 0) paperKind = "invoice";
  // A quote is a price nobody has paid yet: its lines keep their prices, but there is no bill total.
  const noTotal = inspection || paperKind === "quote";

  const confidence: Record<ReadField, ReadMark> = {
    date: date.mark,
    shop: shop.mark,
    invoiceNumber: invoiceNumber.mark,
    odometer: odometer.mark,
    currency: currency.mark,
    subtotal: subtotal.mark,
    tax: tax.mark,
    discount: discount.mark,
    credits: credits.length ? "read" : "not_read",
    total: noTotal ? "not_read" : total.mark,
    plate: plates.length ? "read" : "not_read",
  };

  return {
    paperKind,
    date: date.value,
    shop: shop.value,
    invoiceNumber: invoiceNumber.value,
    odometer: odometer.value,
    currency: currency.value,
    subtotal: subtotal.value,
    tax: tax.value,
    discount: discount.value,
    credits,
    total: noTotal ? null : total.value,
    plates,
    lines: inspection ? lines.map((l) => ({ ...l, kind: "finding" as const, amount: null, unitPrice: null })) : lines,
    warrantyMonths: warranty != null && warranty >= 1 && warranty <= 240 ? Math.round(warranty) : null,
    notes: textOf(o.notes, 1500),
    serviceType: serviceType && SERVICE_TYPES.has(serviceType) ? serviceType : null,
    confidence,
    gaps,
  };
}

/** Sum of the priced lines plus credits (credits are negative). null when no line has an amount. */
export function linesSum(read: Pick<PaperRead, "lines" | "credits">): number | null {
  const priced = read.lines.filter((l) => l.kind !== "credit" && l.kind !== "finding" && l.amount != null);
  const creditLines = read.lines.filter((l) => l.kind === "credit" && l.amount != null);
  if (!priced.length) return null;
  const sum =
    priced.reduce((s, l) => s + (l.amount ?? 0), 0) +
    creditLines.reduce((s, l) => s - Math.abs(l.amount ?? 0), 0) +
    read.credits.reduce((s, c) => s + c.amount, 0);
  return Math.round(sum * 100) / 100;
}

/**
 * Same bill test (plan §5): shop + date + total + invoice number, only when all four were read.
 * A paper with no invoice number never matches anything this way.
 */
export function paperFingerprint(read: Pick<PaperRead, "shop" | "date" | "total" | "invoiceNumber">): string | null {
  const shop = read.shop?.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const inv = read.invoiceNumber?.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!shop || !read.date || read.total == null || !inv) return null;
  return `${shop}|${read.date}|${read.total.toFixed(2)}|${inv}`;
}

/** Codes stored in service_papers.flagged. The screens turn them into the plain-word chips. */
export type PaperFlag =
  | "total_mismatch"
  | "quote"
  | "not_jmd"
  | "no_prices"
  | "not_a_service"
  | "no_total"
  | "two_cars"
  | "not_drivers_car"
  | "paid_more_than_bill";

/**
 * What a person must look at, from the read alone (plan §2 step 8). Checks that need the car's
 * history (low odometer, already logged, possible twin) are added by the caller.
 */
export function readFlags(
  read: PaperRead,
  ctx: { carPlate?: string | null; driverPaid?: number | null } = {},
): PaperFlag[] {
  const out: PaperFlag[] = [];
  if (read.paperKind === "not_a_service") out.push("not_a_service");
  if (read.paperKind === "quote") out.push("quote");
  if (read.currency && read.currency !== "JMD") out.push("not_jmd");
  const sum = linesSum(read);
  if (read.paperKind !== "inspection" && read.paperKind !== "quote") {
    if (read.total == null && sum == null) out.push("no_prices");
    else if (read.total == null) out.push("no_total");
    else if (sum != null && Math.abs(sum - read.total) >= 1) {
      // Tax printed apart from the lines: lines + tax = total is fine.
      const withTax = sum + (read.tax ?? 0) - (read.discount ?? 0);
      if (Math.abs(withTax - read.total) >= 1) out.push("total_mismatch");
    }
  }
  if (read.plates.length > 1) out.push("two_cars");
  const car = plateOf(ctx.carPlate);
  if (car && read.plates.length === 1 && read.plates[0] !== car) out.push("not_drivers_car");
  if (ctx.driverPaid != null && read.total != null && ctx.driverPaid > read.total + 0.005) out.push("paid_more_than_bill");
  return out;
}

/** Old /parse-invoice answer shape, kept for callers that read date/type/cost/odometer/notes/vendor. */
export function legacyInvoiceFields(read: PaperRead): Rec {
  return {
    date: read.date,
    type: read.serviceType,
    cost: read.total,
    odometer: read.odometer,
    notes: read.notes,
    vendor: read.shop,
  };
}

const READ_TIMEOUT_MS = 60_000;

/** Read every page of one paper with Gemini. Pages are data URLs or {base64, mime}. */
export async function readPaperPages(
  pages: Array<{ base64: string; mime: string }>,
  route: string,
): Promise<PaperRead> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) throw new Error("Gemini API key not configured");
  if (!pages.length) throw new Error("No pages to read");
  const model = new GoogleGenerativeAI(apiKey).getGenerativeModel({
    model: GEMINI_TEXT_MODEL,
    generationConfig: { responseMimeType: "application/json", temperature: 0 },
  });
  // deno-lint-ignore no-explicit-any
  const result: any = await trackedProviderCall({
    provider: "gemini",
    service: "vision",
    route,
    model: GEMINI_TEXT_MODEL,
    run: () =>
      model.generateContent(
        [readerPrompt(pages.length), ...pages.map((p) => ({ inlineData: { data: p.base64, mimeType: p.mime || "image/jpeg" } }))],
        { signal: AbortSignal.timeout(READ_TIMEOUT_MS) },
      ),
    // deno-lint-ignore no-explicit-any
    extractUsage: (r: any) => ({
      inputTokens: r?.response?.usageMetadata?.promptTokenCount,
      outputTokens: r?.response?.usageMetadata?.candidatesTokenCount,
    }),
  });
  return parsePaperRead(result.response.text());
}
