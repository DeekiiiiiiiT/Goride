/**
 * Not done yet — the two small overlays (owner 2 Dec): "Edit quote" and "Done". Pure helpers only, shared by the
 * overlays and their tests. The line a Done overlay saves is built with the same lineFromCategoryValues the Log
 * service wizard uses, so the server sees exactly what it sees from the long form.
 */
import {
  sumMaintenanceLogLines,
  type FoundWorkItem,
  type LineItemDraft,
  type MaintenanceLogLine,
  type MaintenanceServiceCategory,
} from "../../../types/maintenance";
import type { QuoteSnapshot } from "./log-service/foundWork";
import type { JobItem } from "./log-service/itemsUsed";
import { linesHaveItemErrors } from "./log-service/itemsUsed";
import { defaultExtras, emptyValuesForCategory, lineFromCategoryValues } from "./log-service/logServiceDialogModel";
import { defaultActionForCategory } from "./log-service/logServiceJobCost";

/** Money boxes on both overlays. A service has one price; a part has the part price and the labour. */
export type JobMoney = { price: string; partPrice: string; labour: string };

const num = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = Number(String(v).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : null;
};
const box = (n: number | null): string => (n != null && n > 0 ? String(Math.round(n * 100) / 100) : "");

export function isServiceItem(item: Pick<FoundWorkItem, "jobIsPart">): boolean {
  return item.jobIsPart === false;
}

export function snapshotOf(item: Pick<FoundWorkItem, "quoteDetail">): QuoteSnapshot | null {
  const q = item.quoteDetail;
  return q && typeof q === "object" && !Array.isArray(q) ? (q as QuoteSnapshot) : null;
}

/** What the garage quoted, in the overlay's boxes. A quote with no breakdown fills the service price only. */
export function moneyFromQuote(item: Pick<FoundWorkItem, "jobIsPart" | "quoteAmount" | "quoteDetail">): JobMoney {
  const snap = snapshotOf(item);
  const v = (snap?.values ?? {}) as Record<string, unknown>;
  if (isServiceItem(item)) {
    const amount = num(v.service_amount) ?? (snap?.items?.length ? null : num(item.quoteAmount));
    return { price: box(amount), partPrice: "", labour: "" };
  }
  const hours = num(snap?.laborHours);
  const rate = num(snap?.laborRate);
  const labour = hours && rate ? hours * rate : num(v.labor);
  return { price: "", partPrice: box(num(v.unit_price)), labour: box(labour) };
}

/** The quote's items (supplies / parts the garage listed), copied so the overlay can change them. */
export function itemsFromQuote(item: Pick<FoundWorkItem, "quoteDetail">): LineItemDraft[] {
  return (snapshotOf(item)?.items ?? []).map((i) => ({ ...i, id: undefined }));
}

/** The job's charge without items: price for a service; part price × qty + labour for a part. */
export function jobCharge(item: Pick<FoundWorkItem, "jobIsPart" | "quoteDetail">, money: JobMoney): number {
  if (isServiceItem(item)) return num(money.price) ?? 0;
  const qty = num((snapshotOf(item)?.values as Record<string, unknown> | undefined)?.qty) ?? 1;
  return Math.round(((num(money.partPrice) ?? 0) * (qty > 0 ? qty : 1) + (num(money.labour) ?? 0)) * 100) / 100;
}

/** A money box that isn't a number ≥ 0 (blank is fine). */
export function moneyBoxError(value: string): string | null {
  if (!value.trim()) return null;
  const n = num(value);
  return n == null || n < 0 ? "Enter an amount like 8000" : null;
}

/**
 * Edit quote → the snapshot and total the server stores (PUT .../quote). The quote's items stay as they were; the
 * labour becomes a plain amount, so an old hours × rate never overrides the number typed here.
 */
export function editedQuote(
  item: Pick<FoundWorkItem, "jobIsPart" | "quoteAmount" | "quoteDetail" | "jobName">,
  money: JobMoney,
): { quote: number | null; quoteDetail: QuoteSnapshot } {
  const snap = snapshotOf(item) ?? {};
  const values = { ...((snap.values ?? {}) as Record<string, string | number | boolean | null>) };
  if (isServiceItem(item)) {
    values.cost_mode = "total";
    values.service_amount = num(money.price);
  } else {
    if (num(values.qty) == null) values.qty = 1;
    values.unit_price = num(money.partPrice);
    values.labor = num(money.labour);
  }
  const quoteDetail: QuoteSnapshot = {
    ...snap,
    values,
    ...(isServiceItem(item) ? {} : { laborHours: null, laborRate: null }),
  };
  const items = (snap.items ?? []) as LineItemDraft[];
  const total = sumMaintenanceLogLines([
    { categoryName: item.jobName, labor: jobCharge(item, money), items } as MaintenanceLogLine,
  ]);
  return { quote: total > 0 ? total : null, quoteDetail };
}

export type DoneForm = {
  date: string;
  odo: string;
  garage: string;
  money: JobMoney;
  brand: string;
  partNumber: string;
  partId: string | null;
  partConfirmedFit: boolean;
  items: LineItemDraft[];
  note: string;
};

/** The done job as a Log service line (same builder as the long form), closing its Not done yet line. */
export function doneLine(
  item: FoundWorkItem,
  cat: MaintenanceServiceCategory,
  system: MaintenanceServiceCategory | null,
  form: DoneForm,
): MaintenanceLogLine {
  const snap = snapshotOf(item);
  const values: Record<string, string | number | boolean | null> = {
    ...emptyValuesForCategory(cat),
    ...(snap?.values ?? {}),
    notes: form.note.trim(),
  };
  if (isServiceItem(item)) {
    values.cost_mode = "total";
    values.service_amount = num(form.money.price);
  } else {
    if (num(values.qty) == null) values.qty = 1;
    values.unit_price = num(form.money.partPrice);
    values.labor = num(form.money.labour);
  }
  const positions = (item.positions ?? []).filter(Boolean);
  return lineFromCategoryValues(cat, values, {
    ...defaultExtras(system),
    action: defaultActionForCategory(cat),
    positions,
    positionsTouched: positions.length > 0,
    warranty: snap?.warranty === true,
    complimentary: snap?.complimentary === true,
    brand: form.brand,
    partNumber: form.partNumber,
    partId: form.partId,
    partConfirmedFit: form.partConfirmedFit,
    items: form.items,
    fromFoundLineId: item.lineId,
  });
}

export type MissingRow = { key: string; text: string; blocks: boolean };

/**
 * "Before you save": what's missing, in plain words. Only a missing date / odometer or an item with a red box stops
 * the save (the server needs them); the rest are reminders.
 */
export function doneMissing(
  item: Pick<FoundWorkItem, "jobIsPart" | "quoteDetail">,
  form: DoneForm,
  opts: {
    /** The reading doesn't fit the car's readings around that day and wasn't picked or kept (same rule as Log service). */
    odoNeedsCheck: boolean;
    jobItems: JobItem[];
    line: MaintenanceLogLine | null;
  },
): MissingRow[] {
  const out: MissingRow[] = [];
  if (!form.date) out.push({ key: "date", text: "Add the date it was done", blocks: true });
  const odo = num(form.odo);
  if (odo == null || odo <= 0) out.push({ key: "odo", text: "Add the odometer reading", blocks: true });
  else if (opts.odoNeedsCheck)
    out.push({ key: "odo-check", text: "Check the odometer reading: pick one of the readings or keep yours", blocks: true });
  for (const k of ["price", "partPrice", "labour"] as const) {
    if (moneyBoxError(form.money[k])) out.push({ key: `money-${k}`, text: "Fix the amount marked in red", blocks: true });
  }
  if (jobCharge(item, form.money) <= 0) out.push({ key: "price", text: "No price entered. Leave it only if the job was free.", blocks: false });
  if (!isServiceItem(item) && !form.partNumber.trim() && !form.partId)
    out.push({ key: "part", text: "Which part was fitted? Pick it or type the part number.", blocks: false });
  for (const j of opts.jobItems) {
    if (j.need !== "usually") continue;
    const ticked = form.items.some((i) => i.source === "suggested" && i.jobItemId === j.linkId);
    if (!ticked) out.push({ key: `item-${j.linkId}`, text: `Usually needs ${j.name}. Not ticked.`, blocks: false });
  }
  if (opts.line && linesHaveItemErrors([opts.line])) out.push({ key: "items", text: "Fix the items marked in red", blocks: true });
  return out;
}

/** Today in the browser's own day (YYYY-MM-DD). */
export function todayIso(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
