/**
 * Service work orders (docs/service-work-orders-plan.md) — the rules, no database.
 *
 * Steps: draft → sent → at_shop → quote_in → approved → final_in → done, or cancelled at any open step.
 */

type Rec = Record<string, unknown>;

export const WO_STATUSES = ["draft", "sent", "at_shop", "quote_in", "approved", "final_in", "done", "cancelled"] as const;
export type WoStatus = (typeof WO_STATUSES)[number];
export const OPEN_WO_STATUSES: WoStatus[] = ["sent", "at_shop", "quote_in", "approved", "final_in"];

export const PAY_METHODS = ["fleet_pays_shop", "money_to_driver", "driver_pays_back", "split"] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Fleet's words for each step (the Work orders tab chips). */
export const WO_STAGE_LABEL: Record<WoStatus, string> = {
  draft: "Draft",
  sent: "Sent to driver",
  at_shop: "At the shop",
  quote_in: "Prices in — needs your OK",
  approved: "Approved",
  final_in: "Final bill in",
  done: "Done",
  cancelled: "Cancelled",
};

/** Which Work orders tab section a work order sits in. */
export function woSection(status: string): "needs_ok" | "in_progress" | "done" | "cancelled" | "draft" {
  if (status === "quote_in" || status === "final_in") return "needs_ok";
  if (status === "sent" || status === "at_shop" || status === "approved") return "in_progress";
  if (status === "done") return "done";
  if (status === "cancelled") return "cancelled";
  return "draft";
}

/** The driver's 4-step line: At the shop · Prices · Approved · Done. -1 = not at the shop yet. */
export function driverStep(status: string): number {
  switch (status) {
    case "at_shop":
      return 0;
    case "quote_in":
      return 1;
    case "approved":
    case "final_in":
      return 2;
    case "done":
      return 3;
    default:
      return -1;
  }
}

export function money2(n: unknown): number | null {
  if (n === null || n === undefined || n === "") return null;
  const v = typeof n === "number" ? n : Number(String(n).replace(/[^0-9.\-]/g, ""));
  if (!Number.isFinite(v)) return null;
  return Math.round(v * 100) / 100;
}

export function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
}

function roundKm(km: number): string {
  return (Math.round(km / 10) * 10).toLocaleString("en-US");
}

function shortDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

export type SuggestedJob = {
  categoryId: string | null;
  name: string;
  reason: "overdue" | "soon" | "at_service" | "added";
  reasonLine: string;
  /** Ticked when the panel opens: overdue and due soon. */
  ticked: boolean;
};

/**
 * The New work order panel's jobs, from the car's due list: overdue and due soon ticked; parts nobody has a
 * date for are offered unticked as "At this service". One line per part (four tyres read as one job).
 */
export function jobsFromDue(rows: Rec[]): { jobs: SuggestedJob[]; more: SuggestedJob[] } {
  const jobs: SuggestedJob[] = [];
  const more: SuggestedJob[] = [];
  const seen = new Set<string>();
  const order: Record<string, number> = { overdue: 0, due_soon: 1, history_unknown: 2, ok: 3, no_rule: 4 };
  const sorted = [...rows].sort((a, b) => (order[String(a.due_status)] ?? 9) - (order[String(b.due_status)] ?? 9));
  for (const r of sorted) {
    const st = String(r.due_status ?? "");
    if (st === "retired") continue;
    const name = String(r.category_name ?? r.category_code ?? "").trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const categoryId = r.category_id ? String(r.category_id) : null;
    if (st === "overdue") {
      const km = r.km_overdue != null ? Number(r.km_overdue) : null;
      const days = r.days_overdue != null ? Number(r.days_overdue) : null;
      const line = km != null && km > 0 ? `Overdue by about ${roundKm(km)} km` : days != null && days > 0 ? `Overdue by ${days} days` : "Overdue";
      jobs.push({ categoryId, name, reason: "overdue", reasonLine: line, ticked: true });
    } else if (st === "due_soon") {
      const cur = r.current_odometer != null ? Number(r.current_odometer) : null;
      const next = r.next_due_km != null ? Number(r.next_due_km) : null;
      const date = r.next_due_date != null ? String(r.next_due_date) : null;
      const line = cur != null && next != null && next > cur ? `In about ${roundKm(next - cur)} km` : date ? `By ${shortDate(date)}` : "Due soon";
      jobs.push({ categoryId, name, reason: "soon", reasonLine: line, ticked: true });
    } else if (st === "history_unknown") {
      more.push({ categoryId, name, reason: "at_service", reasonLine: "No date on file — check at this service", ticked: false });
    } else {
      more.push({ categoryId, name, reason: "added", reasonLine: "", ticked: false });
    }
  }
  return { jobs, more };
}

export type JobIn = { categoryId: string | null; name: string; reason: SuggestedJob["reason"]; reasonLine: string | null };

export type CreateIn = {
  vehicleId: string;
  driverId: string | null;
  jobs: JobIn[];
  inspection: boolean;
  note: string | null;
  shopName: string | null;
  send: boolean;
  idempotencyKey: string | null;
};

export function readCreate(body: Rec): CreateIn | { error: string } {
  const vehicleId = cleanText(body.vehicleId, 80);
  if (!vehicleId) return { error: "Pick a car." };
  const rawJobs = Array.isArray(body.jobs) ? body.jobs.slice(0, 40) : [];
  const jobs: JobIn[] = [];
  const seen = new Set<string>();
  for (const j of rawJobs) {
    const o = (j && typeof j === "object" ? j : {}) as Rec;
    const name = cleanText(o.name, 160);
    if (!name) continue;
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const cat = cleanText(o.categoryId, 40);
    const reason = ["overdue", "soon", "at_service", "added"].includes(String(o.reason)) ? (o.reason as JobIn["reason"]) : "added";
    jobs.push({ categoryId: cat && UUID_RE.test(cat) ? cat : null, name, reason, reasonLine: cleanText(o.reasonLine, 160) });
  }
  const inspection = body.inspection === true;
  if (!jobs.length && !inspection) return { error: "Add a job, or ask for a full inspection." };
  return {
    vehicleId,
    driverId: cleanText(body.driverId, 80),
    jobs,
    inspection,
    note: cleanText(body.note, 500),
    shopName: cleanText(body.shopName, 120),
    send: body.send !== false,
    idempotencyKey: cleanText(body.idempotencyKey, 100),
  };
}

export type ApprovalLineIn = {
  name: string;
  amount: number;
  qty: number | null;
  approved: boolean;
  jobLineId: string | null;
  foundByMechanic: boolean;
  paperLineId: string | null;
};

export type ApprovalIn = {
  lines: ApprovalLineIn[];
  payMethod: PayMethod;
  fleetAmount: number;
  driverAmount: number;
  approvedTotal: number;
  quoteTotal: number;
  paybackDue: "settlement" | "date" | null;
  paybackDueDate: string | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * "Approve and tell the driver": the lines the fleet ticked and how the shop is paid.
 *   fleet_pays_shop   the fleet pays all; the driver pays nothing
 *   money_to_driver   the fleet sends the approved total to the driver, who pays the shop
 *   driver_pays_back  the driver pays all and is paid back (settlement or a date)
 *   split             the fleet pays fleetAmount; the driver pays the rest and is paid back
 * A pay-back date is never before the work order was made (`notBefore`, yyyy-mm-dd).
 */
export function readApproval(body: Rec, notBefore: string): ApprovalIn | { error: string } {
  const raw = Array.isArray(body.lines) ? body.lines.slice(0, 80) : [];
  const lines: ApprovalLineIn[] = [];
  for (const l of raw) {
    const o = (l && typeof l === "object" ? l : {}) as Rec;
    const name = cleanText(o.name, 160);
    const amount = money2(o.amount);
    if (!name) return { error: "Every price line needs a name." };
    if (amount == null || amount < 0) return { error: `Check the price for ${name}.` };
    const job = cleanText(o.jobLineId, 40);
    const pl = cleanText(o.paperLineId, 40);
    const qty = money2(o.qty);
    lines.push({
      name,
      amount,
      qty: qty != null && qty > 0 ? qty : null,
      approved: o.approved === true,
      jobLineId: job && UUID_RE.test(job) ? job : null,
      foundByMechanic: o.foundByMechanic === true,
      paperLineId: pl && UUID_RE.test(pl) ? pl : null,
    });
  }
  if (!lines.length) return { error: "There are no prices to approve." };
  if (!lines.some((l) => l.approved)) return { error: "Tick at least one line, or cancel the work order." };
  const payMethod = String(body.payMethod ?? "") as PayMethod;
  if (!PAY_METHODS.includes(payMethod)) return { error: "Choose how the shop will be paid." };

  const approvedTotal = Math.round(lines.filter((l) => l.approved).reduce((s, l) => s + l.amount, 0) * 100) / 100;
  const quoteTotal = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  let fleetAmount = approvedTotal;
  let driverAmount = 0;
  if (payMethod === "driver_pays_back") {
    fleetAmount = 0;
    driverAmount = approvedTotal;
  } else if (payMethod === "split") {
    const f = money2(body.fleetAmount);
    if (f == null || f <= 0 || f >= approvedTotal) return { error: "For a split, the fleet's part must be more than 0 and less than the total." };
    fleetAmount = f;
    driverAmount = Math.round((approvedTotal - f) * 100) / 100;
  }

  let paybackDue: ApprovalIn["paybackDue"] = null;
  let paybackDueDate: string | null = null;
  if (driverAmount > 0) {
    paybackDue = body.paybackDue === "date" ? "date" : "settlement";
    if (paybackDue === "date") {
      const d = cleanText(body.paybackDueDate, 10);
      if (!d || !ISO_DATE.test(d)) return { error: "Pick the date you'll pay the driver back." };
      if (d < notBefore) return { error: "The pay-back date can't be before the work order." };
      paybackDueDate = d;
    }
  }
  return { lines, payMethod, fleetAmount, driverAmount, approvedTotal, quoteTotal, paybackDue, paybackDueDate };
}

/** The "How it's paid" sentence the driver sees. */
export function paySentence(wo: Rec): string {
  const total = money2(wo.approved_total) ?? 0;
  const driverAmt = money2(wo.driver_amount) ?? 0;
  const fleetAmt = money2(wo.fleet_amount) ?? 0;
  const when = wo.payback_due === "date" && wo.payback_due_date ? `by ${shortDate(String(wo.payback_due_date))}` : "on your next settlement";
  switch (wo.pay_method) {
    case "fleet_pays_shop":
      return "The fleet is paying the shop. You pay nothing.";
    case "money_to_driver":
      return wo.money_received_at
        ? `You have the ${jmd(money2(wo.money_sent_amount) ?? total)} from the fleet. Pay the shop with it.`
        : `The fleet is sending you ${jmd(total)}. You pay the shop when it's in your account.`;
    case "driver_pays_back":
      return `You pay the shop ${jmd(driverAmt)}. The fleet pays you back ${when}.`;
    case "split":
      return `The fleet pays the shop ${jmd(fleetAmt)}. You pay the shop ${jmd(driverAmt)} and get it back ${when}.`;
    default:
      return "";
  }
}

/** After the final bill is in: what the driver said he paid, not what he was told to pay. */
export function paySentenceAfterBill(wo: Rec): string {
  const paid = money2(wo.driver_paid_amount);
  const when = wo.payback_due === "date" && wo.payback_due_date ? `by ${shortDate(String(wo.payback_due_date))}` : "on your next settlement";
  if (paid == null || paid <= 0) return paySentence(wo);
  switch (wo.pay_method) {
    case "fleet_pays_shop":
      return paySentence(wo);
    case "money_to_driver":
      return `You told the fleet you paid the shop ${jmd(paid)}. The fleet checks it against the money it sent.`;
    default:
      return `You told the fleet you paid the shop ${jmd(paid)}. The fleet pays you back what it accepts on the bill, ${when}.`;
  }
}

export function jmd(n: number): string {
  return `J$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Words for matching a bill line to an approved line ("Engine oil 5W-30 (4 L)" ~ "Full synthetic oil change"). */
function words(s: string): Set<string> {
  const stop = new Set(["and", "the", "of", "a", "x", "pair", "l", "set", "replacement", "replace", "service", "change", "front", "rear"]);
  return new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 1 && !stop.has(w) && !/^\d+$/.test(w)),
  );
}

function likeness(a: string, b: string): number {
  const wa = words(a);
  const wb = words(b);
  if (!wa.size || !wb.size) return 0;
  let same = 0;
  for (const w of wa) if (wb.has(w)) same++;
  return same / Math.min(wa.size, wb.size);
}

/**
 * The shop's quote against the work order: each price line is "On the work order" (matched to a job) or
 * "Found by the mechanic"; jobs no price line matched are "Not on the quote".
 */
export function matchQuote(
  jobs: Array<{ id: string; name: string }>,
  priced: Array<{ ref: string; name: string; amount: number; qty: number | null }>,
): {
  lines: Array<{ ref: string; name: string; amount: number; qty: number | null; jobLineId: string | null; foundByMechanic: boolean }>;
  notOnQuote: Array<{ id: string; name: string }>;
} {
  const usedJobs = new Set<string>();
  const lines = priced.map((p) => {
    let best: string | null = null;
    let bestScore = 0;
    // One job can be priced by several lines ("Engine oil and filter" = oil + filter).
    for (const j of jobs) {
      const s = likeness(j.name, p.name);
      if (s > bestScore) {
        bestScore = s;
        best = j.id;
      }
    }
    // Labour, fees and taxes are never "found by the mechanic": they go with the work.
    const isLabour = /\b(labou?r|fee|supplies|shop|disposal|environmental|gct|tax)\b/i.test(p.name);
    if (best && bestScore >= 0.5) {
      usedJobs.add(best);
      return { ...p, jobLineId: best, foundByMechanic: false };
    }
    return { ...p, jobLineId: null, foundByMechanic: !isLabour };
  });
  return { lines, notOnQuote: jobs.filter((j) => !usedJobs.has(j.id)) };
}

export type BillRow = {
  name: string;
  approvedLineId: string | null;
  approved: number | null;
  bill: number | null;
  billLineRef: string | null;
  result: "same" | "lower" | "higher" | "not_done" | "not_approved";
  /** GCT / tax: never answered on its own; it follows the lines the fleet accepts. */
  tax?: boolean;
};

const BILL_TAX = /\b(gct|tax|vat)\b/i;

/**
 * Approved vs Bill, line by line. Each bill line is matched to at most one approved line (best word match,
 * then position); approved lines left over are "not done", bill lines left over are "not approved".
 * Front/rear and pair words are ignored so "Front brake pads" matches "Brake pad replacement (front)".
 */
export function compareBill(
  approved: Array<{ id: string; name: string; amount: number }>,
  bill: Array<{ ref: string; name: string; amount: number }>,
): { rows: BillRow[]; approvedTotal: number; billTotal: number; notApprovedTotal: number; notDoneTotal: number; higherTotal: number } {
  const used = new Set<number>();
  const rows: BillRow[] = [];
  for (const a of approved) {
    let best = -1;
    let bestScore = 0;
    bill.forEach((b, i) => {
      if (used.has(i)) return;
      const s = likeness(a.name, b.name);
      if (s > bestScore) {
        bestScore = s;
        best = i;
      }
    });
    if (best >= 0 && bestScore >= 0.5) {
      used.add(best);
      const b = bill[best];
      const diff = Math.round((b.amount - a.amount) * 100) / 100;
      rows.push({
        name: a.name,
        approvedLineId: a.id,
        approved: a.amount,
        bill: b.amount,
        billLineRef: b.ref,
        result: diff === 0 ? "same" : diff > 0 ? "higher" : "lower",
      });
    } else {
      rows.push({ name: a.name, approvedLineId: a.id, approved: a.amount, bill: null, billLineRef: null, result: "not_done" });
    }
  }
  bill.forEach((b, i) => {
    if (used.has(i)) return;
    rows.push({ name: b.name, approvedLineId: null, approved: null, bill: b.amount, billLineRef: b.ref, result: "not_approved" });
  });
  for (const r of rows) if (BILL_TAX.test(r.name)) r.tax = true;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    rows,
    approvedTotal: r2(approved.reduce((s, a) => s + a.amount, 0)),
    billTotal: r2(bill.reduce((s, b) => s + b.amount, 0)),
    notApprovedTotal: r2(rows.filter((r) => r.result === "not_approved").reduce((s, r) => s + (r.bill ?? 0), 0)),
    notDoneTotal: r2(rows.filter((r) => r.result === "not_done").reduce((s, r) => s + (r.approved ?? 0), 0)),
    higherTotal: r2(rows.filter((r) => r.result === "higher" && !r.tax).reduce((s, r) => s + ((r.bill ?? 0) - (r.approved ?? 0)), 0)),
  };
}

/**
 * What the fleet pays for once the final bill is checked: each matched line at the lower of approved and bill,
 * plus the extra on a higher line or an unapproved line only when the fleet pressed Accept.
 */
export function paidTotal(rows: BillRow[], answers: Record<string, "accepted" | "questioned" | "not_paying" | undefined>, off = 0): number {
  let t = 0;
  let billed = 0;
  for (const r of rows) {
    if (r.tax) continue;
    const key = r.billLineRef ?? r.approvedLineId ?? r.name;
    billed += r.bill ?? 0;
    if (r.result === "same" || r.result === "lower") t += r.bill ?? 0;
    else if (r.result === "higher") t += answers[key] === "accepted" ? r.bill ?? 0 : r.approved ?? 0;
    else if (r.result === "not_approved") t += answers[key] === "accepted" ? r.bill ?? 0 : 0;
  }
  // The shop's tax, on only the part the fleet pays for (never more than the tax on the bill).
  const share = billed > 0 ? Math.min(1, t / billed) : 1;
  for (const r of rows) if (r.tax) t += (r.bill ?? 0) * share;
  // A discount or credit on the bill: only the part that belongs to what the fleet pays for comes off.
  if (off > 0) {
    const all = rows.reduce((s, r) => s + (r.bill ?? 0), 0);
    t -= off * (all > 0 ? Math.min(1, t / all) : 1);
  }
  return Math.max(0, Math.round(t * 100) / 100);
}

/** Every red line (higher / not approved) answered Accept or Not paying — then Log the service is allowed. */
export function allRedAnswered(rows: BillRow[], answers: Record<string, string | undefined>): boolean {
  return rows
    .filter((r) => !r.tax && (r.result === "higher" || r.result === "not_approved"))
    .every((r) => {
      const a = answers[r.billLineRef ?? r.approvedLineId ?? r.name];
      return a === "accepted" || a === "not_paying";
    });
}

/**
 * Money left between the fleet and the driver once the service is logged.
 *   to_driver   the driver paid (all, or his part) and is owed what the fleet accepted of it
 *   from_driver the fleet sent more than the accepted bill
 */
export function moneyLeft(input: {
  payMethod: string | null;
  accepted: number;
  fleetAmount: number;
  driverPaid: number | null;
  moneySent: number | null;
}): { direction: "to_driver" | "from_driver"; amount: number } | null {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  if (input.payMethod === "money_to_driver") {
    const sent = input.moneySent ?? 0;
    // The money was never marked sent: the driver paid the shop himself and is paid back what the fleet accepts.
    if (sent <= 0) {
      const owed = r2(Math.min(input.driverPaid ?? input.accepted, input.accepted));
      return owed > 0 ? { direction: "to_driver", amount: owed } : null;
    }
    const diff = r2(sent - input.accepted);
    if (diff > 0) return { direction: "from_driver", amount: diff };
    if (diff < 0 && sent > 0) {
      // He paid the extra from his own pocket: only what he really paid on top is owed (never 0 or less).
      const extra = r2(Math.min(-diff, (input.driverPaid ?? input.accepted) - sent));
      return extra > 0 ? { direction: "to_driver", amount: extra } : null;
    }
    return null;
  }
  if (input.payMethod === "driver_pays_back" || input.payMethod === "split") {
    const fleetPart = input.payMethod === "split" ? input.fleetAmount : 0;
    const driverShare = r2(Math.max(0, input.accepted - fleetPart));
    const paid = input.driverPaid ?? driverShare;
    const owed = r2(Math.min(paid, driverShare));
    return owed > 0 ? { direction: "to_driver", amount: owed } : null;
  }
  return null;
}
