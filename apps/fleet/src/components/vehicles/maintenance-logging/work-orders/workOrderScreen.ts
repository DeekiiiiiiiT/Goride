/**
 * One service work order in Fleet: shapes and the money sums on "Approve the prices".
 */
import type { WoStatus } from "./serviceWorkOrders";

export type PayMethod = "fleet_pays_shop" | "money_to_driver" | "driver_pays_back" | "split";

export type WoDetail = {
  workOrder: {
    id: string;
    status: WoStatus;
    stageLabel: string;
    vehicleId: string;
    plate: string | null;
    carName: string | null;
    driverId: string | null;
    driverName: string | null;
    inspection: boolean;
    note: string | null;
    shopName: string | null;
    createdAt: string;
    sentAt: string | null;
    atShopAt: string | null;
    quoteInAt: string | null;
    driverNote: string | null;
    approvedAt: string | null;
    approvedTotal: number | null;
    quoteTotal: number | null;
    payMethod: PayMethod | null;
    fleetAmount: number | null;
    driverAmount: number | null;
    paybackDue: "settlement" | "date" | null;
    paybackDueDate: string | null;
    moneySentAt: string | null;
    moneySentAmount: number | null;
    moneySentFrom: string | null;
    moneyReceivedAt: string | null;
    moneyNotReceivedAt: string | null;
    finalInAt: string | null;
    finalPaperId: string | null;
    driverPaidAmount: number | null;
    loggedWorkOrderId: string | null;
    cancelReason: string | null;
    newQuoteReason: string | null;
    paySentence: string;
  };
  jobs: Array<{ id: string; name: string; reason: string | null; reasonLine: string | null }>;
  quote: {
    paper: Record<string, unknown> | null;
    pages: Array<{ pageNo: number; kind: string; url: string }>;
    reading: boolean;
    lines: Array<{ ref: string; name: string; amount: number; qty: number | null; jobLineId: string | null; foundByMechanic: boolean }>;
    notOnQuote: Array<{ id: string; name: string }>;
    total: number | null;
  } | null;
  answered: Array<{ id: string; name: string; amount: number | null; approved: boolean; foundByMechanic: boolean }>;
  final: { paper: Record<string, unknown>; pages: Array<{ pageNo: number; kind: string; url: string }> } | null;
  bill: {
    rows: Array<{
      key: string;
      name: string;
      approved: number | null;
      bill: number | null;
      result: "same" | "lower" | "higher" | "not_done" | "not_approved";
      answer: "accepted" | "questioned" | "not_paying" | null;
      /** GCT / tax: follows the lines the fleet accepts; never answered on its own. */
      tax?: boolean;
    }>;
    approvedTotal: number;
    billTotal: number;
    difference: number;
    notApprovedTotal: number;
    notApprovedCount: number;
    notDoneTotal: number;
    notDoneCount: number;
    higherTotal: number;
    toAnswer: number;
    allAnswered: boolean;
    paidTotal: number;
    reading: boolean;
    hasLines: boolean;
  } | null;
};

export type PriceLine = {
  key: string;
  ref: string | null;
  name: string;
  amount: string;
  qty: number | null;
  jobLineId: string | null;
  foundByMechanic: boolean;
  approved: boolean;
  /** Tax line: the paper's full tax. It follows the ticked lines until the owner types it. */
  tax?: { full: number; edited: boolean };
  /** Labour that goes with a line the mechanic found: the key of that line, so its tick follows it. */
  follows?: string;
  followsName?: string;
};

const TAX = /\b(gct|tax|vat)\b/i;
const LABOUR = /\b(labou?r|fitting|fit|install(ation)?|work)\b/i;
const STOP = new Set(["and", "the", "of", "a", "x", "pair", "l", "set", "replacement", "replace", "service", "change", "front", "rear", "labour", "labor", "fitting", "fit", "install", "installation", "work", "found", "worn"]);

function wordsOf(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w)),
  );
}

function likeness(a: string, b: string): number {
  const wa = wordsOf(a);
  const wb = wordsOf(b);
  if (!wa.size || !wb.size) return 0;
  let same = 0;
  for (const w of wa) if (wb.has(w)) same++;
  return same / Math.min(wa.size, wb.size);
}

/** Tax lines follow the ticked work: full tax × (ticked work ÷ all work), until the owner types the tax. */
export function retax(lines: PriceLine[]): PriceLine[] {
  let all = 0;
  let ticked = 0;
  for (const l of lines) {
    if (l.tax) continue;
    const a = amountOf(l.amount) ?? 0;
    all += a;
    if (l.approved) ticked += a;
  }
  if (all <= 0) return lines;
  return lines.map((l) =>
    l.tax && !l.tax.edited ? { ...l, amount: (Math.round(l.tax.full * (ticked / all) * 100) / 100).toFixed(2) } : l,
  );
}

/** Tick or untick a line; labour that goes with it follows; the tax follows both. */
export function tickLine(lines: PriceLine[], key: string, on: boolean): PriceLine[] {
  return retax(lines.map((l) => (l.key === key || l.follows === key ? { ...l, approved: on } : l)));
}

/** Change a price. Typing the tax keeps it as typed; any other price moves the tax with it. */
export function priceLine(lines: PriceLine[], key: string, text: string): PriceLine[] {
  const next = lines.map((l) => (l.key === key ? { ...l, amount: text, tax: l.tax ? { ...l.tax, edited: true } : undefined } : l));
  return next.find((l) => l.key === key)?.tax ? next : retax(next);
}

/** The lines as Approve the prices opens: work-order lines ticked, lines the mechanic found left unticked. */
export function startLines(d: WoDetail): PriceLine[] {
  const lines: PriceLine[] = (d.quote?.lines ?? []).map((l, i) => ({
    key: `q-${i}`,
    ref: l.ref,
    name: l.name,
    amount: l.amount.toFixed(2),
    qty: l.qty,
    jobLineId: l.jobLineId,
    foundByMechanic: l.foundByMechanic,
    approved: !l.foundByMechanic,
    ...(TAX.test(l.name) ? { tax: { full: l.amount, edited: false } } : {}),
  }));
  // "Labour - brake pads" goes with "Front brake pads (found worn)": left for later together.
  const found = lines.filter((l) => l.foundByMechanic);
  for (const l of lines) {
    if (l.tax || l.foundByMechanic || l.jobLineId || !LABOUR.test(l.name)) continue;
    let best: PriceLine | null = null;
    let bestScore = 0;
    for (const f of found) {
      const sc = likeness(l.name, f.name);
      if (sc > bestScore) {
        bestScore = sc;
        best = f;
      }
    }
    if (best && bestScore >= 0.5) {
      l.follows = best.key;
      l.followsName = best.name;
      l.approved = best.approved;
    }
  }
  return retax(lines);
}

export function amountOf(text: string): number | null {
  const t = text.replace(/[^0-9.]/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

export function sums(lines: PriceLine[]): { approved: number; quote: number; laterCount: number; bad: boolean } {
  let approved = 0;
  let quote = 0;
  let bad = false;
  let laterCount = 0;
  for (const l of lines) {
    const a = amountOf(l.amount);
    if (a == null) {
      bad = true;
      continue;
    }
    quote += l.tax ? l.tax.full : a;
    if (l.approved) approved += a;
    else laterCount++;
  }
  return { approved: Math.round(approved * 100) / 100, quote: Math.round(quote * 100) / 100, laterCount, bad };
}

/** The "Final bill" banner: the whole story, never only the net (Rev 2 #6). */
export function billBanner(b: NonNullable<WoDetail["bill"]>): { tone: "green" | "red" | "amber"; text: string } {
  const jmd = (n: number) => `J$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  // Only lines still waiting on an answer count; accepted or "not paying" lines are settled.
  const red = b.rows.filter((r) => !r.tax && (r.result === "higher" || r.result === "not_approved") && r.answer !== "accepted" && r.answer !== "not_paying").length;
  if (!red && !b.notDoneCount && b.difference === 0) return { tone: "green", text: "The bill matches what you approved." };
  // Everything answered: say where it ended up, not the problems already dealt with.
  if (!red && b.allAnswered && b.paidTotal < b.billTotal) {
    return { tone: "green", text: `All answered. You pay ${jmd(b.paidTotal)} of the shop's ${jmd(b.billTotal)} — sort out the other ${jmd(Math.round((b.billTotal - b.paidTotal) * 100) / 100)} with the shop.` };
  }
  if (!red && b.allAnswered && !b.notDoneCount) return { tone: "green", text: `All answered. You pay ${jmd(b.paidTotal)}.` };
  const parts: string[] = [];
  if (red) parts.push(`${red} line${red === 1 ? "" : "s"} need${red === 1 ? "s" : ""} your answer`);
  if (b.notApprovedCount) parts.push(`${jmd(b.notApprovedTotal)} not approved`);
  if (b.higherTotal > 0) parts.push(`${jmd(b.higherTotal)} more on approved jobs`);
  if (b.notDoneCount) parts.push(`${b.notDoneCount} job${b.notDoneCount === 1 ? "" : "s"} not done (${jmd(b.notDoneTotal)})`);
  if (!parts.length) parts.push(b.difference < 0 ? `The bill is ${jmd(-b.difference)} less than you approved.` : "Check the bill.");
  return { tone: red ? "red" : "amber", text: parts.join(" · ") };
}

/** "How it's paid", said to the fleet owner (the driver gets his own sentence on his phone). */
export function fleetPaySentence(w: WoDetail["workOrder"]): string {
  const name = (w.driverName ?? "The driver").split(/\s+/)[0];
  const jmd = (n: number | null) => `J$${(n ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const when =
    w.paybackDue === "date" && w.paybackDueDate
      ? `by ${new Date(`${w.paybackDueDate}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
      : "on the next settlement";
  switch (w.payMethod) {
    case "fleet_pays_shop":
      return `You pay the shop directly. ${name} pays nothing.`;
    case "money_to_driver":
      return `You send ${name} ${jmd(w.approvedTotal)}, then ${name} pays the shop.`;
    case "driver_pays_back":
      return `${name} pays the shop ${jmd(w.driverAmount)}. You pay ${name} back ${when}.`;
    case "split":
      return `You pay the shop ${jmd(w.fleetAmount)}. ${name} pays ${jmd(w.driverAmount)} and you pay it back ${when}.`;
    default:
      return "";
  }
}

/**
 * The bill screen's Payment box: what happens to the money once this bill is accepted, in the owner's words.
 * Same rule as the server's moneyLeft (service_work_orders_core.ts) — keep the two in step.
 */
export function billMoneySentence(w: WoDetail["workOrder"], accepted: number, settled = true): { main: string; sub: string } {
  const r = moneyWords(w, accepted);
  return settled || !r.main ? r : { main: r.main, sub: `So far — this changes as you answer the red lines. ${r.sub}` };
}

function moneyWords(w: WoDetail["workOrder"], accepted: number): { main: string; sub: string } {
  const name = (w.driverName ?? "The driver").split(/\s+/)[0];
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const jmd = (n: number) => `J$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const when =
    w.paybackDue === "date" && w.paybackDueDate
      ? `by ${new Date(`${w.paybackDueDate}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
      : "on the next settlement";
  const owedNote = "When you log the service it goes on Owed to drivers.";
  switch (w.payMethod) {
    case "fleet_pays_shop":
      return { main: `You pay the shop ${jmd(accepted)}. ${name} paid nothing.`, sub: "Nothing is owed either way." };
    case "money_to_driver": {
      const sent = w.moneySentAmount ?? 0;
      const head =
        sent > 0
          ? `You sent ${name} ${jmd(sent)}${w.moneyReceivedAt ? ` and ${name} confirmed it arrived` : ""}.`
          : `You haven't sent ${name} the money yet.`;
      if (sent <= 0) {
        const owed = r2(Math.min(w.driverPaidAmount ?? accepted, accepted));
        return owed > 0
          ? { main: head, sub: `So ${name} paid the shop. You pay ${name} back ${jmd(owed)} ${when} — only what you accept on the bill. ${owedNote}` }
          : { main: head, sub: "Nothing is owed either way." };
      }
      const diff = r2(sent - accepted);
      if (sent > 0 && diff > 0) return { main: head, sub: `The bill is less, so ${name} gives you back ${jmd(diff)}. ${owedNote}` };
      if (sent > 0 && diff < 0) {
        const extra = r2(Math.min(-diff, (w.driverPaidAmount ?? accepted) - sent));
        return extra > 0
          ? { main: head, sub: `${name} paid ${jmd(extra)} more from their own pocket. You pay that back ${when}. ${owedNote}` }
          : { main: head, sub: "Nothing more is owed either way." };
      }
      return { main: head, sub: "The bill matches what you sent. Nothing more is owed either way." };
    }
    case "driver_pays_back":
    case "split": {
      const fleetPart = w.payMethod === "split" ? w.fleetAmount ?? 0 : 0;
      const share = r2(Math.max(0, accepted - fleetPart));
      const paid = w.driverPaidAmount ?? share;
      const owed = r2(Math.min(paid, share));
      const head =
        w.payMethod === "split"
          ? `You pay the shop ${jmd(fleetPart)}. ${name} says they paid the shop ${jmd(paid)}.`
          : `${name} says they paid the shop ${jmd(paid)}.`;
      return {
        main: head,
        sub: owed > 0 ? `You pay ${name} back ${jmd(owed)} ${when} — only what you accept on the bill. ${owedNote}` : "Nothing is owed to the driver.",
      };
    }
    default:
      return { main: "", sub: "" };
  }
}
