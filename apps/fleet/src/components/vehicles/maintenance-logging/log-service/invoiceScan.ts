/**
 * Log service "Scan invoice / receipt" (docs/service-papers-scan-plan.md Step 1).
 *
 * The bill is read on the server (POST /parse-invoice → service_paper_read.ts). This file decides what the read
 * may fill in, and the plain-word check shown under the scan box. A field the manager already typed is never
 * overwritten; a blank read leaves the field as it was.
 */
import { money } from "./itemsUsed";

export type ReadMark = "read" | "not_sure" | "not_read";

/** The part of the server's read the form uses. */
export type InvoiceRead = {
  paperKind?: string;
  date: string | null;
  shop: string | null;
  invoiceNumber?: string | null;
  odometer: number | null;
  currency: string | null;
  total: number | null;
  notes: string | null;
  gaps?: string[];
  confidence?: Partial<Record<string, ReadMark>>;
};

export type ScanFormFields = {
  date: string;
  odo: number | string;
  provider: string;
  notes: string;
};

/**
 * What the read fills in. `dateIsDefault` is true while the date is still the one the form started with
 * (today on a new service): the manager hasn't picked a date yet.
 */
export function applyInvoiceRead<T extends ScanFormFields>(prev: T, read: InvoiceRead, dateIsDefault: boolean): T {
  const next = { ...prev };
  if (read.date && dateIsDefault) next.date = read.date;
  if (read.odometer && !(Number(prev.odo) > 0)) next.odo = read.odometer;
  if (read.shop && !prev.provider.trim()) next.provider = read.shop;
  if (read.notes && !prev.notes.trim()) next.notes = read.notes;
  return next;
}

export type BillCheck = { tone: "ok" | "warn"; text: string };

/** The line under the scan box: the bill's total next to what the jobs add to, and what couldn't be read. */
export function billCheckLines(read: InvoiceRead, jobsTotal: number, currency: string): BillCheck[] {
  const out: BillCheck[] = [];
  if (read.paperKind === "quote") out.push({ tone: "warn", text: "This looks like a quote — nothing has been paid." });
  if (read.currency && read.currency !== "JMD") {
    out.push({ tone: "warn", text: `This bill is in ${read.currency}. Type the costs in J$.` });
  }
  if (read.total == null) {
    out.push({ tone: "warn", text: "The bill's total couldn't be read." });
  } else if (Math.abs(read.total - jobsTotal) < 1) {
    out.push({ tone: "ok", text: `The bill says ${money(currency, read.total)} — the same as your jobs.` });
  } else {
    out.push({
      tone: "warn",
      text: `The bill says ${money(currency, read.total)} but your jobs add to ${money(currency, jobsTotal)}.`,
    });
  }
  for (const gap of read.gaps ?? []) out.push({ tone: "warn", text: gap });
  return out;
}
