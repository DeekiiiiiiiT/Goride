/**
 * Check one paper (docs/service-papers-scan-plan.md F3) — the rules, without React.
 * Exact copy from docs/stitch/service-papers-fleet-prompt.txt ("FOR CLAUDE" section). Do not reword.
 */
import { paperMoney, shortDay } from "./paperRows";

type Rec = Record<string, unknown>;
export type ReadMark = "read" | "not_sure" | "not_read";
export type WhoPaid = "fleet" | "all" | "part";

export type PaperLine = {
  id: string;
  line_no: number;
  kind: string;
  raw_text: string;
  description: string | null;
  qty: number | null;
  amount: number | null;
  /** The plate this line is for, when the paper names more than one car. */
  plate: string | null;
  /** F5 split: the car this line was given to. */
  assignedVehicleId: string | null;
};

export type PaperCar = { id: string; plate: string | null; name: string | null; driverName: string | null };
export type PaperSplitGroup = { vehicleId: string; lineIds: string[]; loggedWorkOrderId: string | null };

export type PaperExpense = { id: string; date: string; amount: number; description: string | null };

export type PaperCheck = {
  id: string;
  vehicleId: string | null;
  /** The service work order this final bill belongs to (docs/service-work-orders-plan.md), if any. */
  workOrderId: string | null;
  status: string;
  source: string;
  paperKind: string | null;
  read: Rec | null;
  serviceDate: string | null;
  shop: string | null;
  invoiceNumber: string | null;
  odo: number | null;
  currency: string | null;
  subtotal: number | null;
  tax: number | null;
  discount: number | null;
  credits: Array<{ label: string; amount: number }>;
  total: number | null;
  driverAnswer: string;
  driverPaid: number | null;
  driverName: string | null;
  plate: string | null;
  pages: Array<{ id: string; page_no: number; kind: string; file_url: string }>;
  lines: PaperLine[];
  expenses: PaperExpense[];
  expenseAnswer: "same" | "different" | null;
  twin: { id: string; created_at: string; status: string; total: number | null; shop_name: string | null; logged_work_order_id: string | null } | null;
  lastService: { date: string | null; odometer: number | null } | null;
  flagged: string[];
  /** Plates printed on the paper. */
  plates: string[];
  /** The company's cars, for "Which car is this for?". */
  cars: PaperCar[];
  /** One paper, several cars: each car is logged as its own service, in this order. */
  split: PaperSplitGroup[] | null;
};

const num = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export function asPaperCheck(body: Rec): PaperCheck {
  const p = (body.paper ?? {}) as Rec;
  const car = (body.car ?? null) as Rec | null;
  const driver = (body.driver ?? null) as Rec | null;
  const twin = (body.twin ?? null) as Rec | null;
  return {
    id: String(p.id),
    vehicleId: (p.vehicle_id as string | null) ?? null,
    workOrderId: (p.work_order_id as string | null) ?? null,
    status: String(p.status ?? ""),
    source: String(p.source ?? "driver"),
    paperKind: (p.paper_kind as string | null) ?? null,
    read: (p.read_json as Rec | null) ?? null,
    serviceDate: (p.service_date as string | null) ?? null,
    shop: (p.shop_name as string | null) ?? null,
    invoiceNumber: (p.invoice_number as string | null) ?? null,
    odo: num(p.odo),
    currency: (p.currency as string | null) ?? null,
    subtotal: num(p.subtotal),
    tax: num(p.tax),
    discount: num(p.discount),
    credits: Array.isArray(p.credits) ? (p.credits as Array<{ label: string; amount: number }>) : [],
    total: num(p.total),
    driverAnswer: String(p.driver_answer ?? "fleet"),
    driverPaid: num(p.driver_paid_amount),
    driverName: (driver?.name as string | null) ?? null,
    plate: (car?.plate as string | null) ?? null,
    pages: (Array.isArray(body.pages) ? body.pages : []) as PaperCheck["pages"],
    lines: ((Array.isArray(body.lines) ? body.lines : []) as Rec[]).map((l) => ({
      id: String(l.id),
      line_no: Number(l.line_no) || 0,
      kind: String(l.kind ?? "job"),
      raw_text: String(l.raw_text ?? ""),
      description: (l.description as string | null) ?? null,
      qty: num(l.qty),
      amount: num(l.amount),
      plate: (l.plate as string | null) ?? null,
      assignedVehicleId: (l.assigned_vehicle_id as string | null) ?? null,
    })),
    expenses: ((Array.isArray(body.expenses) ? body.expenses : []) as Rec[]).map((e) => ({
      id: String(e.id),
      date: String(e.date ?? ""),
      amount: Math.abs(Number(e.amount) || 0),
      description: (e.description as string | null) ?? null,
    })),
    expenseAnswer: p.expense_match_answer === "same" || p.expense_match_answer === "different" ? p.expense_match_answer : null,
    twin: twin
      ? {
          id: String(twin.id),
          created_at: String(twin.created_at ?? ""),
          status: String(twin.status ?? ""),
          total: num(twin.total),
          shop_name: (twin.shop_name as string | null) ?? null,
          logged_work_order_id: (twin.logged_work_order_id as string | null) ?? null,
        }
      : null,
    lastService: (body.lastService as PaperCheck["lastService"]) ?? null,
    flagged: Array.isArray(p.flagged) ? (p.flagged as string[]) : [],
    plates: Array.isArray(body.plates) ? (body.plates as unknown[]).map(String) : [],
    cars: ((Array.isArray(body.cars) ? body.cars : []) as Rec[]).map((v) => ({
      id: String(v.id),
      plate: (v.plate as string | null) ?? null,
      name: (v.name as string | null) ?? null,
      driverName: (v.driverName as string | null) ?? null,
    })),
    split: Array.isArray(body.split) ? (body.split as PaperSplitGroup[]) : null,
  };
}

// ---------------------------------------------------------------- F5 Which car is this for?
const plateKey = (s: string | null | undefined) => String(s ?? "").replace(/[^a-z0-9]/gi, "").toUpperCase();

/** The car whose plate matches the paper's (one plate), else the paper's own car. */
export function startingCar(p: Pick<PaperCheck, "plates" | "cars" | "vehicleId">): string | null {
  if (p.plates.length === 1) {
    const hit = p.cars.find((c) => plateKey(c.plate) === plateKey(p.plates[0]));
    if (hit) return hit.id;
  }
  return p.vehicleId && p.cars.some((c) => c.id === p.vehicleId) ? p.vehicleId : null;
}

/** "The paper says 5179KZ." / "The paper says two cars." / null when no plate was read. */
export function paperSaysLine(plates: string[]): string | null {
  if (!plates.length) return null;
  if (plates.length === 1) return `The paper says ${plates[0]}.`;
  return `The paper says ${plates.length === 2 ? "two" : plates.length} cars.`;
}

/** A plate on the paper that no car of ours has. */
export function unknownPlate(plates: string[], cars: PaperCar[]): string | null {
  return plates.find((pl) => !cars.some((c) => plateKey(c.plate) === plateKey(pl))) ?? null;
}

/** Search plate, make or model. */
export function filterCars(cars: PaperCar[], q: string): PaperCar[] {
  const s = q.trim().toLowerCase();
  if (!s) return cars;
  const compact = s.replace(/[^a-z0-9]/g, "");
  return cars.filter(
    (c) =>
      (compact && plateKey(c.plate).toLowerCase().includes(compact)) ||
      String(c.name ?? "").toLowerCase().includes(s) ||
      String(c.driverName ?? "").toLowerCase().includes(s),
  );
}

/** Split groups from the read: lines grouped by the plate printed beside them; lines with no plate join the first. */
export function splitDraft(p: Pick<PaperCheck, "lines" | "plates" | "cars">): Array<{ plate: string; vehicleId: string | null; lineIds: string[] }> {
  const plates = p.plates.length ? p.plates : [...new Set(p.lines.map((l) => l.plate).filter((x): x is string => Boolean(x)))];
  const groups = plates.map((plate) => ({
    plate,
    vehicleId: p.cars.find((c) => plateKey(c.plate) === plateKey(plate))?.id ?? null,
    lineIds: [] as string[],
  }));
  if (!groups.length) return [];
  for (const l of p.lines) {
    const g = groups.find((x) => l.plate && plateKey(x.plate) === plateKey(l.plate)) ?? groups[0];
    g.lineIds.push(l.id);
  }
  return groups;
}

/** The part of a split being logged now (the paper's car), with "Car 1 of 2". */
export function splitPart(p: Pick<PaperCheck, "split" | "vehicleId">): { index: number; of: number; lineIds: string[]; last: boolean } | null {
  if (!p.split?.length) return null;
  const i = p.split.findIndex((g) => g.vehicleId === p.vehicleId);
  if (i < 0) return null;
  const left = p.split.filter((g) => !g.loggedWorkOrderId).length;
  return { index: i + 1, of: p.split.length, lineIds: p.split[i].lineIds, last: left <= 1 };
}

/** The lines of the paper the open service covers (all of them, or this car's part of a split). */
export function linesInPlay(p: Pick<PaperCheck, "split" | "vehicleId" | "lines">): PaperLine[] {
  const part = splitPart(p);
  return part ? p.lines.filter((l) => part.lineIds.includes(l.id)) : p.lines;
}

/** "J$14,500" (no cents when whole) for sentences. */
export function moneyWords(n: number, currency?: string | null): string {
  const sym = currency === "USD" ? "US$" : "J$";
  return `${sym}${n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

/** "A bill from Big Shop for J$14,500 on 3 Dec" — the parts that were read. */
export function billBanner(p: Pick<PaperCheck, "shop" | "total" | "serviceDate" | "currency" | "paperKind">): string {
  const what = p.paperKind === "quote" ? "A quote" : p.paperKind === "inspection" ? "An inspection sheet" : "A bill";
  return [
    what,
    p.shop ? `from ${p.shop}` : null,
    p.total != null ? `for ${moneyWords(p.total, p.currency)}` : null,
    p.serviceDate ? `on ${shortDay(p.serviceDate)}` : null,
  ]
    .filter(Boolean)
    .join(" ");
}

/** Read / Not sure / Not read for one field, from the reader's own marks. */
export function markOf(p: Pick<PaperCheck, "read">, field: string): ReadMark {
  const conf = (p.read?.confidence ?? {}) as Record<string, unknown>;
  const m = conf[field];
  return m === "read" || m === "not_sure" ? m : "not_read";
}

export const MARK_WORDS: Record<ReadMark, string> = { read: "Read", not_sure: "Not sure", not_read: "Not read" };

/** The "Read from the paper" rows, in the order of the Stitch screen. */
export function readRows(p: PaperCheck): Array<{ label: string; value: string | null; mark: ReadMark; mono?: boolean; strong?: boolean }> {
  const credits = p.credits.reduce((s, c) => s + (Number(c.amount) || 0), 0);
  const fmtDate = (iso: string | null) =>
    iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null;
  return [
    { label: "Date", value: fmtDate(p.serviceDate), mark: markOf(p, "date") },
    { label: "Shop", value: p.shop, mark: markOf(p, "shop") },
    { label: "Invoice no.", value: p.invoiceNumber, mark: markOf(p, "invoiceNumber"), mono: true },
    { label: "Odometer", value: p.odo != null ? `${p.odo.toLocaleString("en-US")} km` : null, mark: markOf(p, "odometer"), mono: true },
    {
      label: "Currency",
      value: p.currency === "USD" ? "US$ (US dollars)" : p.currency === "JMD" ? "J$ (Jamaican dollars)" : p.currency,
      mark: markOf(p, "currency"),
    },
    { label: "Subtotal", value: paperMoney(p.subtotal, p.currency), mark: markOf(p, "subtotal"), mono: true },
    { label: "Tax", value: paperMoney(p.tax, p.currency), mark: markOf(p, "tax"), mono: true },
    { label: "Discount", value: paperMoney(p.discount, p.currency), mark: markOf(p, "discount"), mono: true },
    {
      label: p.credits.length ? `Credits (${p.credits.length})` : "Credits",
      value: p.credits.length ? paperMoney(credits, p.currency) : paperMoney(0, p.currency),
      mark: p.credits.length ? "read" : markOf(p, "credits"),
      mono: true,
    },
    {
      label: "Total payable",
      value: p.paperKind === "inspection" ? paperMoney(0, p.currency) : paperMoney(p.total, p.currency),
      mark: markOf(p, "total"),
      mono: true,
      strong: true,
    },
  ];
}

/** The chip under a line on the paper: what it matched in our jobs, or not. */
export function lineMatch(line: PaperLine, jobNames: string[]): { text: string; tone: "green" | "grey" } {
  if (line.kind === "finding") return { text: "Found by inspection", tone: "green" };
  const words = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2);
  const mine = new Set(words(`${line.description ?? ""} ${line.raw_text}`));
  let best: { name: string; score: number } | null = null;
  for (const name of jobNames) {
    const ws = words(name);
    if (!ws.length) continue;
    const hit = ws.filter((w) => mine.has(w) || mine.has(w.replace(/s$/, ""))).length;
    const score = hit / ws.length;
    if (hit > 0 && score >= 0.5 && (!best || score > best.score)) best = { name, score };
  }
  return best ? { text: `Matched: ${best.name}`, tone: "green" } : { text: "Not on our list", tone: "grey" };
}

/** The red box: every line must be cleared before "Save service". */
export const QUOTE_LINE =
  "This is a quote — nothing has been paid. Mark the quoted jobs Not done yet (J$0) to add them as work to do.";

export function redLines(
  p: PaperCheck,
  opts: { jobsTotal: number; odometer: number },
): string[] {
  const out: string[] = [];
  // A quote posts no money: it is saved only as work to do (Inspection → Not done yet, at J$0 spent).
  if (p.paperKind === "quote") return opts.jobsTotal > 0.005 ? [QUOTE_LINE] : [];
  if (p.twin?.status === "logged") return [`This bill is already logged (${shortDay(p.twin.created_at)}).`];
  // A split part is checked against its own lines on the paper, not the whole bill.
  const part = p.split ? splitPart(p as PaperCheck) : null;
  const partTotal = part
    ? p.lines.filter((l) => part.lineIds.includes(l.id)).reduce((s, l) => s + (l.amount ?? 0), 0)
    : null;
  const expected = part ? (partTotal && partTotal > 0 ? partTotal : null) : p.total;
  if (p.paperKind !== "inspection" && expected != null && opts.jobsTotal > 0 && Math.abs(opts.jobsTotal - expected) >= 1) {
    out.push(`The total is ${moneyWords(expected, p.currency)} but the lines add to ${moneyWords(opts.jobsTotal, p.currency)}.`);
  }
  const last = p.lastService?.odometer ?? null;
  if (last != null && opts.odometer > 0 && opts.odometer < last) {
    out.push(`The odometer (${opts.odometer.toLocaleString("en-US")}) is lower than the last service (${last.toLocaleString("en-US")}).`);
  }
  return out;
}

/** "There's already an expense for this car on 3 Dec (J$14,500). Is this the same bill?" */
export function expenseQuestion(e: PaperExpense, currency?: string | null): string {
  return `There's already an expense for this car on ${shortDay(e.date)} (${moneyWords(e.amount, currency)}). Is this the same bill?`;
}

/** "Looks like the same bill as the one sent on 1 Dec (J$14,500, Big Shop)." */
export function twinBanner(t: NonNullable<PaperCheck["twin"]>, currency?: string | null): string {
  const bits = [t.total != null ? moneyWords(t.total, currency) : null, t.shop_name].filter(Boolean).join(", ");
  return `Looks like the same bill as the one sent on ${shortDay(t.created_at)}${bits ? ` (${bits})` : ""}.`;
}

/** The driver's answer as Fleet's starting choice ("I'm not sure" starts on "The fleet paid the shop"). */
export function startingWhoPaid(p: Pick<PaperCheck, "driverAnswer" | "source">): WhoPaid {
  if (p.source === "fleet") return "fleet";
  return p.driverAnswer === "all" || p.driverAnswer === "part" ? p.driverAnswer : "fleet";
}

/** Why "Save service" can't go yet (money block + the one question), or null. */
export function moneyBlockProblem(
  who: WhoPaid,
  amountText: string,
  expenseAsked: boolean,
  expenseAnswer: "same" | "different" | null,
  total: number,
): string | null {
  if (who === "part") {
    const n = Number(amountText.replace(/[^0-9.]/g, ""));
    if (!amountText.trim() || !Number.isFinite(n) || n <= 0) return "Type how much the driver paid.";
    if (total > 0 && n > total + 0.005) return "The driver can't have paid more than the service cost.";
  }
  if (expenseAsked && !expenseAnswer) return "Answer: is this the same bill as the expense?";
  return null;
}
