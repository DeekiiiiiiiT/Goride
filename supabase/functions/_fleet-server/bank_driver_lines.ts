/**
 * Bank & Cards: driver payments and payouts on a bank line (docs/plans/driver-bank-payments.md).
 * Linking, logging and clearing are each one database save; nothing here changes a balance by itself.
 */
import {
  DRIVER_LOOK_AHEAD,
  DRIVER_LOOK_BACK,
  matchDriverMoney,
  otherAmountPayments,
  shortDay,
  splitForNotice,
  type DriverChoice,
  type DriverPool,
  type PoolDriver,
} from "../../../packages/finance-core/src/bankDriverMatch.ts";
import type { SortResult, Suggestion } from "../../../packages/finance-core/src/bankStatementSort.ts";
import {
  addDays,
  loadDriverPool,
  loadOpenLines,
  setLine,
  sortLines,
  weekLabel,
  type Row,
  type SortableLine,
} from "./bank_line_matching.ts";
import { getServiceClient } from "./service_client.ts";
import { fromMinor, SettlementCommandError, toMinor } from "./settlement_commands.ts";
import {
  assertNoticesAnswered,
  clearPayout,
  driverMoney,
  driversByAnyId,
  loadTransfers,
  postTransfer,
  type MoneyContext,
} from "./settlement_money_actions.ts";

/** What Roam does by itself is saved as "roam", like every other automatic link. */
const roam = (organizationId: string): MoneyContext => ({ organizationId, actorId: "roam", actorName: "Roam" });

/** A gap between the bank and the payout is only ever small: J$1,000 or 5%, the smaller (rule 13). */
export function nearPayoutAmount(bankMinor: number, payoutMinor: number): boolean {
  return Math.abs(bankMinor - payoutMinor) <= Math.min(100_000, payoutMinor * 0.05);
}

function driverNames(drivers: PoolDriver[]) {
  const names = new Map<string, string>();
  for (const d of drivers) {
    names.set(d.id, d.name || "Driver");
    if (d.otherId) names.set(d.otherId, d.name || "Driver");
  }
  return (id: string) => names.get(id) || "Driver";
}

/** Links a line to money already logged, or to a payout (clearing it when it waits). */
export async function applyLoggedChoice(ctx: MoneyContext, lineId: string, choice: DriverChoice): Promise<void> {
  if (choice.kind === "payout") {
    await clearPayout(ctx, {
      movementId: choice.movementId,
      lineId,
      idempotencyKey: `bank-clear:${choice.movementId}`,
      note: choice.waiting ? "Seen on the bank statement" : undefined,
    });
  } else if (choice.kind === "logged") {
    await driverMoney("link_transfer", {
      org: ctx.organizationId,
      actor: ctx.actorId,
      lineId,
      ...(choice.paymentId ? { paymentId: choice.paymentId } : { movementIds: choice.movementIds }),
    });
  } else {
    throw new SettlementCommandError("INVALID_TRANSFER", "Open the payment to log it.", 400);
  }
}

/** Roam's own link. When it is refused, the line stays a suggestion and says why. */
export async function applyAuto(organizationId: string, lineId: string, result: SortResult): Promise<boolean> {
  const choice = result.driverAuto;
  if (!choice) return false;
  try {
    await applyLoggedChoice(roam(organizationId), lineId, choice);
    return true;
  } catch (e) {
    const why = e instanceof SettlementCommandError ? e.message : "Something went wrong. Try it here.";
    if (!(e instanceof SettlementCommandError)) console.error("[bank-driver] automatic link failed", e);
    const s = result.suggestion;
    if (s?.type === "driver") {
      const note = `${choice.kind === "payout" && choice.waiting ? "Couldn't clear it" : "Couldn't link it"}: ${why}`;
      await setLine(organizationId, lineId, { status: "suggested", suggestion: { ...s, note } }, { statuses: ["to_review", "suggested"], noLink: true });
    }
    return false;
  }
}

const idsIn = (s: Suggestion | null | undefined): string[] =>
  s?.type === "driver"
    ? [s.choice, ...s.others].flatMap((x) =>
      x.kind === "payout" ? [x.movementId] : x.kind === "logged" || x.kind === "differs" ? [...x.movementIds, ...(x.paymentId ? [x.paymentId] : [])] : x.kind === "notice" ? [x.noticeId] : []
    )
    : [];

/**
 * Rule 20: a payment was just saved, so waiting bank lines near its day are looked at again. Only
 * lines the new payment fits, and driver suggestions that are now out of date, are changed.
 */
export async function rematchWaitingLines(organizationId: string, movementIds: string[], day?: string): Promise<void> {
  if (!movementIds.length) return;
  const { data, error } = day ? { data: [{ created_at: day }] as Row[], error: null } : await getServiceClient()
    .from("settlement_movements")
    .select("id, metadata, created_at")
    .eq("organization_id", organizationId)
    .in("id", movementIds.slice(0, 200));
  if (error) throw new Error(error.message);
  const days = ((data || []) as Row[])
    .map((m) => String((m.metadata as Row | null)?.paidOn || m.created_at || "").slice(0, 10))
    .filter(Boolean)
    .sort();
  if (!days.length) return;
  // A record is looked for from 45 days before a line to 30 after it, so lines run the other way.
  const lines = await loadOpenLines(organizationId, addDays(days[0], -DRIVER_LOOK_AHEAD), addDays(days[days.length - 1], DRIVER_LOOK_BACK));
  if (!lines.length) return;
  const ids = lines.map((l) => l.id);
  const before = new Map<string, Suggestion | null>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data: old, error: oldErr } = await getServiceClient()
      .from("fleet_statement_lines")
      .select("id, suggestion")
      .eq("organization_id", organizationId)
      .in("id", ids.slice(i, i + 200));
    if (oldErr) throw new Error(oldErr.message);
    for (const o of (old || []) as Row[]) before.set(String(o.id), (o.suggestion as Suggestion | null) ?? null);
  }
  const wanted = new Set(movementIds);
  const sorted = await sortLines(organizationId, lines);
  for (const line of lines) {
    const result = sorted.get(line.id);
    const old = before.get(line.id) ?? null;
    const next = result?.suggestion ?? null;
    if (!result || !(idsIn(next).some((id) => wanted.has(id)) || old?.type === "driver")) continue;
    if (result.driverAuto && idsIn(next).some((id) => wanted.has(id)) && (await applyAuto(organizationId, line.id, result))) continue;
    if (JSON.stringify(old) === JSON.stringify(next)) continue;
    // Other automatic answers (a transfer, "not business") are for new lines only.
    await setLine(
      organizationId,
      line.id,
      next ? { status: "suggested", suggestion: next } : { status: "to_review", suggestion: null },
      { statuses: ["to_review", "suggested"], noLink: true },
    );
  }
}

/* ─────────────────────────────── "A driver paid me" / "I paid a driver" ─────────────────────────────── */

const asLine = (line: Row): SortableLine => ({
  id: String(line.id),
  accountId: String(line.account_id),
  postedOn: String(line.posted_on),
  amount: Number(line.amount),
  description: String(line.description || ""),
});

/** Everything the two windows list for one bank line. */
export async function driverOptions(organizationId: string, row: Row) {
  const line = asLine(row);
  const day = line.postedOn;
  const pool = await loadDriverPool(organizationId, day, day);
  const nameOf = driverNames(pool.drivers);
  const amountMinor = toMinor(Math.abs(line.amount));
  const fit = matchDriverMoney([line], pool).get(line.id);

  if (line.amount < 0) {
    const reasonsFor = new Map((fit?.choices || []).map((x) => [x.kind === "payout" ? x.movementId : "", x.reasons]));
    const far = (d: string) => Math.abs(Date.parse(d) - Date.parse(day));
    const payouts = pool.payouts
      .filter((p) => nearPayoutAmount(amountMinor, p.amountMinor))
      .map((p) => ({
        movementId: p.id,
        driverName: nameOf(p.driverId),
        week: p.week,
        amount: fromMinor(p.amountMinor),
        paidOn: p.paidOn,
        waiting: p.waiting,
        reference: p.reference || null,
        /** Bank amount less the payout: 0 = the same. */
        gap: fromMinor(amountMinor - p.amountMinor),
        reasons: reasonsFor.get(p.id) || [],
      }))
      .sort((a, b) => Number(a.gap !== 0) - Number(b.gap !== 0) || far(a.paidOn) - far(b.paidOn) || a.movementId.localeCompare(b.movementId))
      .slice(0, 50);
    const kept = (pool.kept || [])
      .filter((k) => k.keptMinor >= amountMinor)
      .map((k) => ({ paymentId: k.id, driverName: nameOf(k.driverId), kept: fromMinor(k.keptMinor), paidOn: k.paidOn }));
    return { direction: "out" as const, amount: Math.abs(line.amount), payouts, kept, sentBack: await couldBeSentBack(organizationId, pool, day, amountMinor, nameOf) };
  }

  // Cash of the same amount is listed too: a driver may pay cash in at the bank counter (rule 16).
  const cash: DriverChoice[] = pool.collects
    .filter((x) => !x.byBank && x.amountMinor === amountMinor)
    .map((x) => ({
      kind: "logged",
      driverId: x.driverId,
      driverName: nameOf(x.driverId),
      movementIds: [x.id],
      paymentId: null,
      weeks: [{ week: x.week, amount: fromMinor(x.amountMinor) }],
      paidOn: x.paidOn,
      reasons: ["Same amount", "Logged as cash"],
    }));
  const canonical = new Map<string, string>();
  for (const d of pool.drivers) {
    canonical.set(d.id, d.id);
    if (d.otherId) canonical.set(d.otherId, canonical.get(d.otherId) || d.id);
  }
  const byDriver = new Map<string, Array<{ week: string; owed: number; rowVersion?: number }>>();
  for (const w of pool.owes) {
    const id = canonical.get(w.driverId) || w.driverId;
    byDriver.set(id, [...(byDriver.get(id) || []), { week: w.week, owed: fromMinor(w.owedMinor), rowVersion: w.rowVersion }]);
  }
  const best = fit?.choices.find((x) => x.kind === "log");
  return {
    direction: "in" as const,
    amount: line.amount,
    /** Drivers who said they sent this amount, or another one: these are asked about first. */
    notices: [
      ...(fit?.choices || []).filter((x) => x.kind === "notice"),
      ...otherAmountNotices(pool, amountMinor, nameOf, byDriver, canonical, new Set((fit?.choices || []).map((x) => (x.kind === "notice" ? x.noticeId : "")))),
    ],
    /** Bank payments of another amount, still not seen in the bank: asked about once the driver is picked. */
    unseen: unseenPayments(pool, amountMinor),
    logged: [...(fit?.choices || []).filter((x) => x.kind === "logged"), ...cash],
    suggestedDriverId: best?.driverId ?? null,
    drivers: pool.drivers
      .map((d) => ({
        id: d.id,
        name: d.name || "Driver",
        weeks: (byDriver.get(d.id) || []).sort((a, b) => a.week.localeCompare(b.week)),
      }))
      .sort((a, b) => Number(b.weeks.length > 0) - Number(a.weeks.length > 0) || a.name.localeCompare(b.name)),
  };
}

/** Each driver's logged bank payments that no line shows yet, with another amount than this line. */
function unseenPayments(pool: DriverPool, amountMinor: number, only?: Set<string>) {
  return pool.drivers.filter((d) => !only || only.has(d.id) || (d.otherId && only.has(d.otherId))).flatMap((d) => {
    const mine = (x: { driverId: string }) => x.driverId === d.id || x.driverId === d.otherId;
    return otherAmountPayments(amountMinor, d.id, d.name || "Driver", pool.collects.filter((x) => x.byBank && mine(x)), pool.transfers.filter(mine));
  });
}

/** Payments of this amount that came in shortly before money of the same amount went out: the bank may have sent one back. */
async function couldBeSentBack(organizationId: string, pool: DriverPool, day: string, amountMinor: number, nameOf: (id: string) => string) {
  const { data, error } = await getServiceClient()
    .from("fleet_driver_payments")
    .select("id, driver_id, paid_on")
    .eq("organization_id", organizationId)
    .eq("status", "posted")
    .eq("amount_minor", amountMinor)
    .gte("paid_on", addDays(day, -DRIVER_LOOK_BACK))
    .lte("paid_on", addDays(day, 3))
    .order("paid_on", { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  return [
    ...((data || []) as Row[]).map((p) => ({ paymentId: String(p.id), movementIds: [] as string[], driverName: nameOf(String(p.driver_id)), paidOn: String(p.paid_on) })),
    ...pool.collects
      .filter((x) => x.byBank && x.amountMinor === amountMinor && x.paidOn <= addDays(day, 3))
      .map((x) => ({ paymentId: null, movementIds: [x.id], driverName: nameOf(x.driverId), paidOn: x.paidOn })),
  ];
}

/** Messages with another amount than the line, or none (it is on the receipt): each one is offered on any money in. */
function otherAmountNotices(
  pool: DriverPool,
  amountMinor: number,
  nameOf: (id: string) => string,
  owes: Map<string, Array<{ week: string; owed: number }>>,
  canonical: Map<string, string>,
  listed: Set<string>,
): DriverChoice[] {
  return (pool.notices || [])
    .filter((n) => n.amountMinor !== amountMinor && !listed.has(n.id))
    .slice(0, 50)
    .map((n) => {
      const driverId = canonical.get(n.driverId) || n.driverId;
      const split = splitForNotice(amountMinor, n.weeks.map((w) => w.week), (owes.get(driverId) || []).map((w) => ({ week: w.week, owedMinor: toMinor(w.owed) })));
      return {
        kind: "notice",
        driverId,
        driverName: nameOf(n.driverId),
        noticeId: n.id,
        sentOn: n.sentOn,
        weeks: split.weeks.map((w) => ({ week: w.week, amount: fromMinor(w.amountMinor), owed: fromMinor(w.owedMinor) })),
        kept: fromMinor(split.keptMinor),
        ...(n.amountMinor === null ? {} : { said: fromMinor(n.amountMinor), gap: fromMinor(amountMinor - n.amountMinor) }),
        reasons: [`Driver said they sent ${n.amountMinor === null ? "another amount" : `J$${fromMinor(n.amountMinor).toLocaleString("en-US")}`} on ${shortDay(n.sentOn)}`],
      };
    });
}

/** The id the driver's weeks are saved under (older records can carry a second id). */
export function periodDriverId(pool: Pick<DriverPool, "drivers" | "owes">, driverId: string, weeks: string[]): string {
  const driver = pool.drivers.find((d) => d.id === driverId || d.otherId === driverId);
  if (!driver) throw new SettlementCommandError("DRIVER_NOT_FOUND", "That driver is not in this company.", 404);
  const mine = new Set([driver.id, driver.otherId].filter(Boolean) as string[]);
  const used = new Set(pool.owes.filter((w) => mine.has(w.driverId) && weeks.includes(w.week)).map((w) => w.driverId));
  if (used.size > 1) {
    throw new SettlementCommandError("INVALID_TRANSFER", "These weeks are saved under two records of this driver. Log them one week at a time in Driver Settlements.", 409);
  }
  return [...used][0] || driver.id;
}

/** Logs a bank line as a driver payment over the weeks given, and links it. */
export async function logFromLine(
  ctx: MoneyContext,
  row: Row,
  input: {
    driverId: string;
    weeks: Array<{ week: string; amount: number; owed: number; rowVersion?: number }>;
    kept: number;
    /** The driver's message this money is. */
    noticeId?: string;
    /** The driver's messages and logged payments this money is not. */
    otherMoney?: string[];
    /** The person saw that the driver said another amount. */
    acceptAmount?: boolean;
  },
): Promise<{ paymentId: string; caughtUp: boolean }> {
  const line = asLine(row);
  if (!(line.amount > 0)) throw new SettlementCommandError("WRONG_WAY", "Only money coming in can be a driver payment.", 400);
  const clean = input.weeks.every((w) => /^\d{4}-\d{2}-\d{2}$/.test(w.week) && Number.isFinite(w.amount) && w.amount > 0 && Number.isFinite(w.owed));
  if (!clean || !(input.kept >= 0) || input.weeks.length > 60 || new Set(input.weeks.map((w) => w.week)).size !== input.weeks.length) {
    throw new SettlementCommandError("INVALID_TRANSFER", "Check the weeks and amounts.", 400);
  }
  if (!input.noticeId) await assertNoticesAnswered(ctx.organizationId, [input.driverId], input.otherMoney);
  const pool = await loadDriverPool(ctx.organizationId, line.postedOn, line.postedOn);
  // The same money may already be logged with another amount: logging it again would count it twice.
  const sameAsSaid = input.noticeId && (pool.notices || []).some((n) => n.id === input.noticeId && n.amountMinor === toMinor(line.amount));
  if (!sameAsSaid) {
    const not = new Set(input.otherMoney || []);
    const earlier = unseenPayments(pool, -1, new Set([input.driverId]))
      .filter((x) => !(x.paymentId ? not.has(x.paymentId) : x.movementIds.every((id) => not.has(id))))
      .map((x) => ({ ...x, gap: fromMinor(toMinor(line.amount) - toMinor(x.said)) }));
    if (earlier.length) {
      throw new SettlementCommandError("EARLIER_PAYMENT", "A payment from this driver is already logged and not seen in the bank yet. Is this that money?", 409, { earlier });
    }
  }
  return postTransfer(ctx, {
    noticeId: input.noticeId,
    acceptAmount: input.acceptAmount,
    driverId: periodDriverId(pool, input.driverId, input.weeks.map((w) => w.week)),
    amountMinor: toMinor(line.amount),
    keptMinor: toMinor(input.kept),
    paidOn: line.postedOn,
    lineId: line.id,
    reason: "Bank transfer from the driver",
    weeks: input.weeks.map((w) => ({ week: w.week, amountMinor: toMinor(w.amount), owedMinor: toMinor(w.owed), rowVersion: w.rowVersion })),
  });
}

/* ─────────────────────────────── what a settled line shows ─────────────────────────────── */

export type DriverLinkInfo = {
  driverId: string;
  driverName: string;
  weeks: Array<{ week: string; amount: number }>;
  kept: number;
  givenBack: number;
  /** The bank showed another amount than was logged or said. */
  said?: number;
  gap?: number;
  sentBack?: boolean;
};

/** Label and weeks for lines linked to driver money. */
export async function driverLinkInfo(
  organizationId: string,
  rows: Row[],
): Promise<Map<string, { label: string; driver: DriverLinkInfo }>> {
  const out = new Map<string, { label: string; driver: DriverLinkInfo }>();
  const of = (types: string[]) => rows.filter((r) => types.includes(String(r.link_type)) && r.link_id);
  const transferRows = of(["driver_transfer", "driver_return", "driver_sent_back"]);
  const payoutRows = of(["driver_payout"]);
  if (!transferRows.length && !payoutRows.length) return out;
  const sb = getServiceClient();
  const [transfers, payouts] = await Promise.all([
    loadTransfers(organizationId, transferRows.map((r) => String(r.link_id))),
    payoutRows.length
      ? sb.from("settlement_movements").select("id, driver_id, period_anchor, amount_minor").eq("organization_id", organizationId).in("id", payoutRows.map((r) => String(r.link_id)))
      : Promise.resolve({ data: [] as Row[], error: null }),
  ]);
  if (payouts.error) throw new Error(payouts.error.message);
  const pays = new Map(((payouts.data || []) as Row[]).map((p) => [String(p.id), p]));
  const driverIds = [...new Set([...[...transfers.values()].map((t) => t.driverId), ...[...pays.values()].map((p) => String(p.driver_id))])];
  // Older weeks and payouts can carry the driver's second id.
  const names = new Map<string, string>();
  const drivers = await driversByAnyId(organizationId, driverIds);
  for (const d of drivers) if (d.otherId) names.set(d.otherId, d.name);
  for (const d of drivers) names.set(d.id, d.name);
  const weeksText = (weeks: Array<{ week: string }>) =>
    weeks.length === 1 ? ` · week of ${weekLabel(weeks[0].week)}` : weeks.length > 1 ? ` · ${weeks.length} weeks` : " · kept for the next week";
  for (const r of transferRows) {
    const t = transfers.get(String(r.link_id));
    if (!t) continue;
    const name = names.get(t.driverId) || "Driver";
    const back = r.link_type === "driver_return";
    const bounced = r.link_type === "driver_sent_back";
    const gap = r.link_type === "driver_transfer" && r.difference_label === "correction" ? Number(r.difference_amount) || 0 : 0;
    out.set(String(r.id), {
      label: back ? `Kept money given back · ${name}` : bounced ? `Sent back by the bank · ${name}`
        : `Driver payment · ${name}${t.sentBack ? " · sent back by the bank" : weeksText(t.weeks)}`,
      driver: {
        driverId: t.driverId,
        driverName: name,
        ...(gap ? { gap, said: fromMinor(toMinor(Number(r.amount)) - toMinor(gap)) } : {}),
        ...(t.sentBack ? { sentBack: true } : {}),
        weeks: back || bounced || t.sentBack ? [] : t.weeks.map((w) => ({ week: w.week, amount: w.amount })),
        kept: back || bounced ? 0 : fromMinor(t.keptMinor),
        givenBack: back ? Math.abs(Number(r.amount)) : fromMinor(t.returnedMinor),
      },
    });
  }
  for (const r of payoutRows) {
    const p = pays.get(String(r.link_id));
    if (!p) continue;
    const name = names.get(String(p.driver_id)) || "Driver";
    const week = String(p.period_anchor).slice(0, 10);
    out.set(String(r.id), {
      label: `Driver payout · ${name}${weeksText([{ week }])}`,
      driver: { driverId: String(p.driver_id), driverName: name, weeks: [{ week, amount: fromMinor(Number(p.amount_minor) || 0) }], kept: 0, givenBack: 0 },
    });
  }
  return out;
}
