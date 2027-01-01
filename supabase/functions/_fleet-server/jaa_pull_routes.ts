/**
 * Pull from Advance Fleet Card (JAA) + the shared statement import engine.
 * Plan docs/plans/jaa-pull.md (Rev 2); names in docs/plans/jaa-pull-build-contract.md §4.
 *
 * Ticket routes (registered before the sign-in gate): the staff extension only STAGES raw CSV text for
 * its own run. Nothing reaches a fleet from a ticket.
 *
 * Staff routes (platform_owner / superadmin, two-step sign-in): start, status, stop, import the staged
 * text, upload preview/save, remove an import, fix unmatched lines. The import uses the existing
 * statement routes in-process (POST /fuel-entries, /jaa-card-fees, /jaa-unmatched, /jaa-csv-imports),
 * so there is one engine with one set of rules.
 */
import type { Context, Hono } from "npm:hono@4.3.11";
import { getServiceClient } from "./service_client.ts";
import type { RbacUser } from "./rbac_middleware.ts";
import { jaaStaffOnly } from "./jaa_staff.ts";
import { logAdminAction } from "./audit_log.ts";
import {
  addDays, buildJaaLines, finishedWeeksIn, giveToFleet, type HeldReason, jamaicaInstantMs, type JaaInventoryCard,
  type JaaLine, JAA_REQUIRED_COLUMNS, mondayOf, parseCsv, parseJaaCsv, parseJaaTransDate,
} from "./jaa_raw_parser.ts";

import { buildJaaMatchUpdates, type FuelEntryLike } from "../../../packages/roam-shared/src/fuel/jaaFuelStatementMatcher.ts";
import { isUnlinkedCardCharge } from "../../../packages/roam-shared/src/fuel/jaaUnlinkedCardCharge.ts";

const MAX_PART_BYTES = 1_048_576;
const MAX_PART_ROWS = 200;
const MAX_UPLOAD_BYTES = 5 * 1_048_576;
const TICKET_HEADER = "X-JAA-Pull-Ticket";

type Rec = Record<string, unknown>;
type RpcResult = Rec & { error?: string; status?: number };

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function rpc<T = RpcResult>(fn: string, args: Rec): Promise<T> {
  const { data, error } = await getServiceClient().rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

function rpcReply(c: Context, r: RpcResult) {
  if (r && typeof r.error === "string") {
    const { status, ...rest } = r;
    return c.json(rest, (Number(status) || 400) as 400);
  }
  return c.json(r);
}

function jamaicaToday(): string {
  return new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
}

// ------------------------------------------------------------------------------------------------
// Ticket routes (no user sign-in; the run ticket is the only key).
// ------------------------------------------------------------------------------------------------

/** Lines per saved piece: a reader part of up to 200 lines is kept as 4 pieces, one import call each. */
const PIECE_ROWS = 50;

/** Split a checked CSV into pieces of up to `size` lines, each with the header (quoted line breaks kept). */
export function splitCsvPieces(csv: string, size: number): { csv: string; rows: number }[] {
  const records: string[] = [];
  let start = 0;
  let quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (ch === '"') quoted = !quoted;
    else if (ch === "\n" && !quoted) {
      const rec = csv.slice(start, i).replace(/\r$/, "");
      if (rec.trim()) records.push(rec);
      start = i + 1;
    }
  }
  const tail = csv.slice(start).replace(/\r$/, "");
  if (tail.trim()) records.push(tail);
  const [header, ...rows] = records;
  if (!rows.length) return [{ csv: header + "\r\n", rows: 0 }];
  const out: { csv: string; rows: number }[] = [];
  for (let i = 0; i < rows.length; i += size) {
    const chunk = rows.slice(i, i + size);
    out.push({ csv: [header, ...chunk].join("\r\n") + "\r\n", rows: chunk.length });
  }
  return out;
}

/** Check one staged part: header, size, row count, company codes, dates. */
export function checkPart(
  csv: string,
  run: { companyCodes: string[]; fromDate: string; toDate: string },
): { ok: true; rows: number } | { ok: false; reason: string } {
  if (typeof csv !== "string" || !csv.trim()) return { ok: false, reason: "export_unreadable" };
  if (new TextEncoder().encode(csv).length > MAX_PART_BYTES) return { ok: false, reason: "too_big" };
  let table: string[][];
  try {
    table = parseCsv(csv);
  } catch {
    return { ok: false, reason: "export_incomplete" };
  }
  if (!table.length) return { ok: false, reason: "export_unreadable" };
  const header = table[0].map((h) => h.trim().toUpperCase());
  if (JAA_REQUIRED_COLUMNS.some((c) => !header.includes(c))) return { ok: false, reason: "site_changed" };
  const rows = table.length - 1;
  if (rows > MAX_PART_ROWS) return { ok: false, reason: "too_big" };
  const ci = header.indexOf("COMPANY_CODE");
  const di = header.indexOf("TRANS_DATE");
  const ki = header.indexOf("RECEIPT_NUMBER");
  const cc = header.indexOf("CARD_CODE");
  const codes = new Set(run.companyCodes);
  for (let r = 1; r < table.length; r++) {
    const cells = table[r];
    if (cells.length !== header.length) return { ok: false, reason: "export_incomplete" };
    if (!codes.has((cells[ci] || "").replace(/\D/g, ""))) return { ok: false, reason: "wrong_account" };
    if (!(cells[ki] || "").trim()) return { ok: false, reason: "export_incomplete" };
    if (!(cells[cc] || "").trim()) return { ok: false, reason: "export_incomplete" };
    const d = parseJaaTransDate(cells[di]);
    if (!d) return { ok: false, reason: "export_incomplete" };
    // A fee line is dated the 1st of its month; allow the month of the range start.
    const earliest = run.fromDate.slice(0, 8) + "01";
    if (d.date < earliest || d.date > run.toDate) return { ok: false, reason: "out_of_range" };
  }
  return { ok: true, rows };
}

export function registerJaaPullTicketRoutes(app: Hono) {
  app.post("/jaa-pull/rows", async (c) => {
    try {
      const ticket = c.req.header(TICKET_HEADER) || "";
      const len = Number(c.req.header("content-length") || 0);
      if (len > MAX_PART_BYTES + 4096) return c.json({ error: "JAA_PART_TOO_BIG" }, 413);
      const body = (await c.req.json().catch(() => ({}))) as Rec;
      const runId = String(body.runId || "");
      const part = Number(body.part);
      const csv = String(body.csv ?? "");
      if (!/^[0-9a-f-]{36}$/.test(runId) || !Number.isInteger(part) || part < 0 || part > 999) {
        return c.json({ error: "JAA_BAD_REQUEST" }, 400);
      }
      const state = await rpc<RpcResult>("jaa_pull_ticket_state", { p_ticket: ticket, p_run: runId });
      if (state?.error) return rpcReply(c, state);
      const check = checkPart(csv, {
        companyCodes: (state.companyCodes as string[]) || [],
        fromDate: String(state.fromDate),
        toDate: String(state.toDate),
      });
      if (!check.ok) {
        const code = check.reason === "too_big" ? 413 : 422;
        return c.json({ error: "JAA_PART_REFUSED", reason: check.reason }, code);
      }
      const pieces = splitCsvPieces(csv, PIECE_ROWS);
      const r = await rpc<RpcResult>("jaa_pull_add_part", {
        p_ticket: ticket, p_run: runId, p_part: part, p_csvs: pieces.map((p) => p.csv), p_rows: pieces.map((p) => p.rows),
      });
      return rpcReply(c, r);
    } catch (e) {
      console.error("[jaa-pull] rows", errMsg(e));
      return c.json({ error: "JAA_SERVER_ERROR" }, 500);
    }
  });

  app.post("/jaa-pull/finish", async (c) => {
    try {
      const ticket = c.req.header(TICKET_HEADER) || "";
      const body = (await c.req.json().catch(() => ({}))) as Rec;
      const runId = String(body.runId || "");
      const status = String(body.status || "");
      if (!/^[0-9a-f-]{36}$/.test(runId) || !["done", "cancelled", "failed"].includes(status)) {
        return c.json({ error: "JAA_BAD_REQUEST" }, 400);
      }
      const r = await rpc<RpcResult>("jaa_pull_finish", {
        p_ticket: ticket, p_run: runId, p_status: status, p_reason: String(body.reason || "").slice(0, 40),
      });
      return rpcReply(c, r);
    } catch (e) {
      console.error("[jaa-pull] finish", errMsg(e));
      return c.json({ error: "JAA_SERVER_ERROR" }, 500);
    }
  });
}

// ------------------------------------------------------------------------------------------------
// The engine (staff only).
// ------------------------------------------------------------------------------------------------

/** Calls the existing fuel routes in-process with the staff member's own sign-in. */
export type Inner = (method: string, path: string, body?: unknown) => Promise<{ status: number; json: any }>;

function innerCaller(app: Hono, c: Context): Inner {
  const headers: Record<string, string> = {};
  for (const h of ["Authorization", "apikey", "x-client-info"]) {
    const v = c.req.header(h);
    if (v) headers[h] = v;
  }
  return innerWith(app, headers);
}

export function innerWith(app: Hono, extra: Record<string, string>, env?: Record<string, unknown>): Inner {
  const headers = { "Content-Type": "application/json", ...extra };
  return async (method, path, body) => {
    const res = await app.request(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }, env);
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };
}

async function loadCards(inner: Inner): Promise<JaaInventoryCard[]> {
  const r = await inner("GET", "/fuel-cards");
  if (r.status !== 200) throw new Error(`fuel-cards ${r.status}`);
  const list = Array.isArray(r.json) ? r.json : Array.isArray(r.json?.data) ? r.json.data : [];
  return list as JaaInventoryCard[];
}

export type FleetTally = { organizationId: string; fills: number; amount: number; declined: number; duplicates: number };

export type ImportResult = {
  importId: string;
  rows: number;
  saved: number;
  failed: number;
  duplicates: number;
  declined: number;
  fees: { count: number; amount: number };
  unmatched: Array<{ key: string; cardCode: string; date: string; amount: number; kind: string; plate?: string; vehicleModel?: string }>;
  leftOut: number;
  /** Lines waiting for staff to say what they are. */
  held: number;
  foreignCompany: number;
  problems: string[];
  fleets: FleetTally[];
  savedEntries: Rec[];
  weeks: string[];
  /** First and last line date in the file. */
  dates: string[];
};

function emptyResult(importId: string): ImportResult {
  return {
    importId, rows: 0, saved: 0, failed: 0, duplicates: 0, declined: 0, fees: { count: 0, amount: 0 },
    unmatched: [], leftOut: 0, held: 0, foreignCompany: 0, problems: [], fleets: [], savedEntries: [], weeks: [], dates: [],
  };
}

/** Add one part's result into a running total (the pull keeps it on the run between parts). */
export function mergeResults(a: ImportResult, b: ImportResult): ImportResult {
  const fleets = new Map<string, FleetTally>();
  for (const f of [...a.fleets, ...b.fleets]) {
    const t = fleets.get(f.organizationId) ||
      { organizationId: f.organizationId, fills: 0, amount: 0, declined: 0, duplicates: 0 };
    t.fills += f.fills; t.amount = Math.round((t.amount + f.amount) * 100) / 100;
    t.declined += f.declined; t.duplicates += f.duplicates;
    fleets.set(f.organizationId, t);
  }
  return {
    importId: a.importId || b.importId,
    rows: a.rows + b.rows, saved: a.saved + b.saved, failed: a.failed + b.failed,
    duplicates: a.duplicates + b.duplicates, declined: a.declined + b.declined,
    fees: { count: a.fees.count + b.fees.count, amount: Math.round((a.fees.amount + b.fees.amount) * 100) / 100 },
    unmatched: [...a.unmatched, ...b.unmatched].slice(0, 500),
    leftOut: a.leftOut + b.leftOut, held: (a.held || 0) + (b.held || 0), foreignCompany: a.foreignCompany + b.foreignCompany,
    problems: [...a.problems, ...b.problems].slice(0, 50),
    fleets: [...fleets.values()], savedEntries: [], weeks: [...new Set([...a.weeks, ...b.weeks])].sort(),
    dates: spanOf([...a.dates, ...b.dates]),
  };
}

function spanOf(dates: string[]): string[] {
  const d = dates.filter(Boolean).sort();
  return d.length ? [d[0], d[d.length - 1]] : [];
}

function keyOf(l: { companyCode: string; key: string }) {
  return `${l.companyCode}|${l.key.toUpperCase()}`;
}

/** Each line goes to the fleet that had its card at that moment (database, dated). */
async function giveToHolders(lines: JaaLine[]): Promise<void> {
  const carded = lines.filter((l) => l.card && l.entry);
  if (!carded.length) return;
  const found = await rpc<Array<{ n: number; organizationId: string | null }>>("gas_card_holder_at", {
    p_cards: carded.map((l, n) => ({ n, card: l.card!.cardNumber, at: new Date(jamaicaInstantMs(l.date, l.time)).toISOString() })),
  });
  const byN = new Map(found.map((f) => [f.n, f.organizationId]));
  carded.forEach((l, n) => giveToFleet(l, byN.get(n) ?? null));
}

export type LateLine = { organizationId: string; date: string; amount: number };

/**
 * Link the gas card lines of these days that have no driver's log yet. The same matcher and the same save the staff page
 * used in the browser. Lines in a closed week are not linked; they come back as "waiting in week recon".
 */
export async function matchUnlinked(inner: Inner, from: string, to: string): Promise<LateLine[]> {
  const [logs, cards] = await Promise.all([
    inner("GET", `/fuel-entries?limit=5000&startDate=${addDays(from, -7)}&endDate=${addDays(to, 7)}`),
    loadCards(inner),
  ]);
  if (logs.status !== 200) throw new Error(`fuel-entries ${logs.status}`);
  const all = (Array.isArray(logs.json) ? logs.json : logs.json?.data || []) as Array<FuelEntryLike & { organizationId?: string }>;
  const open = all.filter((e) => isUnlinkedCardCharge(e) && String(e.date).slice(0, 10) >= from && String(e.date).slice(0, 10) <= to);
  if (!open.length) return [];
  const pairs = buildJaaMatchUpdates(open, all, cards as never).pairs.filter((p) =>
    (p.status === "matched" || p.status === "amount_mismatch") && p.notes !== "Already linked" && p.statementEntry && p.driverEntry);
  if (!pairs.length) return [];
  const r = await inner("POST", "/jaa/apply-matches", { pairs });
  if (r.status !== 200) throw new Error(`apply-matches ${r.status}`);
  const byId = new Map(open.map((e) => [e.id, e]));
  return ((r.json?.results || []) as Rec[])
    .filter((x) => x.ok === false && x.code === "week_sealed" && byId.has(String(x.statementId)))
    .map((x) => {
      const e = byId.get(String(x.statementId))!;
      return { organizationId: String(e.organizationId || ""), date: String(e.date), amount: Number(e.amount) || 0 };
    });
}

/** The save already happened; matching runs again with the next import. */
async function matchQuietly(inner: Inner, dates: string[]): Promise<LateLine[]> {
  if (!dates.length) return [];
  try {
    return await matchUnlinked(inner, dates[0], dates[dates.length - 1]);
  } catch (e) {
    console.error("[jaa-pull] matching", errMsg(e));
    return [];
  }
}

/** Fee lines whose fee is already kept under the other file's number (same card, month and amount). */
async function feeTwins(lines: JaaLine[]): Promise<Set<string>> {
  const fees = lines.filter((l) => l.kind === "fee");
  if (!fees.length) return new Set();
  return new Set(await rpc<string[]>("jaa_fee_twins", {
    p_rows: fees.map((l) => ({ companyCode: l.companyCode, key: l.key, cardCode: l.cardCode, date: l.date, amount: l.amount })),
  }));
}

/** Preview: what saving would do. Saves nothing. */
export async function previewCsv(inner: Inner, csv: string, allowed: Set<string>) {
  const parsed = parseJaaCsv(csv);
  const cards = await loadCards(inner);
  const built = buildJaaLines(parsed.rows, cards, allowed);
  await giveToHolders(built.lines);
  const existing = new Set(
    await rpc<string[]>("jaa_existing_keys", {
      p_rows: built.lines.map((l) => ({ companyCode: l.companyCode, key: l.key })),
    }),
  );
  for (const k of await feeTwins(built.lines)) existing.add(k);
  const lines = built.lines.map((l) => ({
    key: l.key, kind: l.kind, cardCode: l.cardCode, date: l.date, time: l.time, amount: l.amount,
    liters: l.liters, station: l.vendor, organizationId: (l.card?.organizationId as string) || null,
    plate: l.plate || null, vehicleModel: l.vehicleModel || null,
    state: existing.has(keyOf(l)) ? "already_in_roam" : l.kind === "fee" ? "fee" : l.heldReason ? "held" : l.card ? "new" : "unmatched",
    reason: l.heldReason || null,
  }));
  return { rows: parsed.rows.length, lines, foreignCompany: built.foreignCompany, problems: built.problems };
}

/**
 * Save one CSV text. Every line's key is claimed first; only the claimer saves it.
 * `skipKeys`: unmatched lines staff left out of an upload (not queued, key not kept).
 */
export async function importCsv(
  inner: Inner,
  csv: string,
  opts: { importId: string; allowed: Set<string>; skipKeys?: Set<string>; /** Companies without automatic updates: their lines wait, untouched, for an upload. */ notFor?: Set<string> },
): Promise<ImportResult> {
  const out = emptyResult(opts.importId);
  const parsed = parseJaaCsv(csv);
  out.rows = parsed.rows.length;
  const cards = await loadCards(inner);
  const built = buildJaaLines(parsed.rows, cards, opts.allowed);
  await giveToHolders(built.lines);
  out.foreignCompany = built.foreignCompany;
  out.problems = built.problems;

  const twins = await feeTwins(built.lines);
  const kept = built.lines.filter((l) => !twins.has(keyOf(l)) && !(l.kind !== "fee" && opts.notFor?.has(String(l.card?.organizationId || ""))));
  const toClaim = kept.filter((l) => !(l.kind !== "fee" && !l.card && !l.heldReason && opts.skipKeys?.has(l.key.toUpperCase())));
  out.leftOut = kept.length - toClaim.length;
  const claimed = new Set(
    await rpc<string[]>("jaa_claim_keys", {
      p_import: opts.importId,
      p_rows: toClaim.map((l) => ({
        companyCode: l.companyCode, key: l.key,
        kind: l.kind === "fee" ? "fee" : !l.card ? "unmatched" : l.kind === "declined" ? "declined" : "fuel",
        organizationId: l.card?.organizationId || null,
      })),
    }),
  );
  const fleets = new Map<string, FleetTally>();
  const tally = (org: string) => {
    let t = fleets.get(org);
    if (!t) { t = { organizationId: org, fills: 0, amount: 0, declined: 0, duplicates: 0 }; fleets.set(org, t); }
    return t;
  };
  const release: string[] = [];

  // Fees: Roam's own cost on Roam's JAA account, never a fleet line.
  const fees = toClaim.filter((l) => l.kind === "fee" && claimed.has(keyOf(l)));
  if (fees.length) {
    const r = await inner("POST", "/jaa-card-fees", {
      fees: fees.map((l) => ({
        receipt: l.key, companyCode: l.companyCode, cardCode: l.cardCode, date: l.date, amount: l.amount,
        vendor: l.vendor || "CARD SERVICE FEE",
      })),
    });
    if (r.status !== 200) {
      release.push(...fees.map(keyOf));
      out.failed += fees.length;
      out.problems.push(`card fees not saved (${r.status})`);
    } else {
      out.fees = { count: fees.length, amount: Math.round(fees.reduce((s, l) => s + l.amount, 0) * 100) / 100 };
    }
  }

  // Fleet lines: through the same fuel-entry save every statement line has always used.
  // Saved 8 at a time: one by one, a 200-line part runs past the server's time limit.
  const fleetLines = toClaim.filter((x) => x.kind !== "fee" && x.card);
  for (const l of fleetLines) {
    if (!claimed.has(keyOf(l))) { out.duplicates++; tally(String(l.card?.organizationId || "")).duplicates++; }
  }
  // The same receipt on the same card twice in one file is one fill: save the first, count the rest as already in Roam.
  const seen = new Set<string>();
  const toSave = fleetLines.filter((l) => {
    if (!claimed.has(keyOf(l))) return false;
    const id = `${l.cardCode}|${keyOf(l)}`;
    if (seen.has(id)) { out.duplicates++; tally(String(l.card?.organizationId || "")).duplicates++; return false; }
    seen.add(id);
    return true;
  });
  const results: { l: JaaLine; r: Awaited<ReturnType<typeof inner>> }[] = [];
  for (let i = 0; i < toSave.length; i += 8) {
    results.push(...(await Promise.all(toSave.slice(i, i + 8).map(async (l) => {
      const entry = { ...(l.entry as Rec), metadata: { ...((l.entry as Rec).metadata as Rec), jaaImportId: opts.importId } };
      return { l, r: await inner("POST", "/fuel-entries", entry) };
    }))));
  }
  for (const { l, r } of results) {
    const org = String(l.card?.organizationId || "");
    if (r.status >= 200 && r.status < 300) {
      out.saved++;
      const saved = (r.json?.data ?? r.json) as Rec;
      if (saved && typeof saved === "object") out.savedEntries.push(saved);
      if (l.kind === "declined") { out.declined++; tally(org).declined++; }
      else { const t = tally(org); t.fills++; t.amount = Math.round((t.amount + l.amount) * 100) / 100; }
    } else {
      out.failed++;
      release.push(keyOf(l));
      out.problems.push(`${l.key}: not saved (${r.json?.message || r.json?.error || r.status})`);
    }
  }
  // Duplicates of fees / unmatched lines count too (and fees kept under the other file's number).
  out.duplicates += twins.size + toClaim.filter((l) => (l.kind === "fee" || !l.card) && !claimed.has(keyOf(l))).length;

  // Lines whose card isn't in Roam, and lines staff must look at: the waiting list, keeping their transaction number.
  const unmatched = toClaim.filter((l) => l.kind !== "fee" && !l.card && claimed.has(keyOf(l)));
  if (unmatched.length) {
    const r = await inner("POST", "/jaa-unmatched", {
      rows: unmatched.map((l) => ({
        cardCode: l.cardCode, companyCode: l.companyCode, receiptNumber: l.key, amount: l.amount,
        liters: l.liters, fuelAmount: l.fuelAmount, transDate: l.time ? `${l.date}T${l.time}` : l.date,
        vendor: l.vendor, fuelType: l.fuelType, response: l.response, classification: l.kind,
        importId: opts.importId, plate: l.plate, vehicleModel: l.vehicleModel, reason: l.heldReason,
      })),
    });
    if (r.status !== 200) {
      release.push(...unmatched.map(keyOf));
      out.failed += unmatched.length;
      out.problems.push(`unmatched lines not saved (${r.status})`);
    } else {
      out.held = unmatched.filter((l) => l.heldReason).length;
      out.unmatched = unmatched.filter((l) => !l.heldReason).map((l) => ({
        key: l.key, cardCode: l.cardCode, date: l.date, amount: l.amount, kind: l.kind,
        plate: l.plate, vehicleModel: l.vehicleModel,
      }));
    }
  }

  if (release.length) await rpc("jaa_release_keys", { p_import: opts.importId, p_keys: release });
  // From here a line can't be lost: an unmarked key belongs to a run that died and is freed after ten minutes.
  await rpc("jaa_keys_saved", { p_import: opts.importId });
  out.fleets = [...fleets.values()];
  // Weeks and dates come from fills only: a card fee is dated the 1st of its month, outside the fills' weeks.
  const fills = built.lines.filter((l) => l.kind !== "fee");
  out.weeks = [...new Set(fills.map((l) => mondayOf(l.date)))].sort();
  out.dates = spanOf(fills.map((l) => l.date));
  return out;
}

export async function saveImportRecord(inner: Inner, rec: Rec) {
  const r = await inner("POST", "/jaa-csv-imports", rec);
  if (r.status !== 200) throw new Error(`import record ${r.status}`);
  return r.json;
}

export function summaryText(r: ImportResult): string {
  return `Read ${r.rows} lines · saved ${r.saved}` + (r.failed ? ` · ${r.failed} failed` : "") +
    ` · declined ${r.declined} · card fees ${r.fees.count} · already in Roam ${r.duplicates}` +
    ` · cards not in Roam ${r.unmatched.length}` + (r.held ? ` · waiting for you ${r.held}` : "") + (r.leftOut ? ` · left out ${r.leftOut}` : "") + ".";
}

// ------------------------------------------------------------------------------------------------
// Staff routes.
// ------------------------------------------------------------------------------------------------

async function audit(c: Context, action: string, details: string) {
  const user = c.get("rbacUser") as RbacUser;
  await logAdminAction({
    actorId: user.userId, actorName: user.email, action, targetId: "jaa_pull", targetEmail: "", details,
  });
}

/** The staff member's name, same order as fleet.jaa_staff_name, so Imports and the Pull log match. */
async function staffName(c: Context): Promise<string> {
  const user = c.get("rbacUser") as RbacUser & { email?: string };
  const pick = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : "");
  try {
    const { data } = await getServiceClient().auth.admin.getUserById(String(user?.userId || ""));
    const meta = (data?.user?.user_metadata || {}) as Record<string, unknown>;
    const name = pick(meta.full_name) || pick(meta.name);
    if (name) return name;
  } catch {
    /* fall back to the email name */
  }
  return pick(user?.email?.split("@")[0]) || "Roam staff";
}

const SETTINGS_LIMITS = {
  minGapMinutes: [1, 1440], maxPerDay: [1, 50], maxDaysPerPull: [1, 92],
} as const;

/** Check a settings change; returns field errors in plain words. */
export function checkJaaSettings(body: Rec): { ok: true; patch: Rec } | { ok: false; fieldErrors: Record<string, string> } {
  const errs: Record<string, string> = {};
  const patch: Rec = {};
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") errs.enabled = "Pick on or off.";
    else patch.enabled = body.enabled;
  }
  for (const [k, [lo, hi]] of Object.entries(SETTINGS_LIMITS)) {
    if (body[k] === undefined) continue;
    const n = Number(body[k]);
    if (!Number.isInteger(n) || n < lo || n > hi) errs[k] = `Enter a whole number from ${lo} to ${hi}.`;
    else patch[k] = n;
  }
  if (body.minExtensionVersion !== undefined) {
    const v = String(body.minExtensionVersion).trim();
    if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v)) errs.minExtensionVersion = "Use a version like 1.0.0.";
    else patch.minExtensionVersion = v;
  }
  return Object.keys(errs).length ? { ok: false, fieldErrors: errs } : { ok: true, patch };
}

/**
 * The finished weeks a pull completes. A later pull starts a few days before "pulled up to", often
 * mid-week; when the days before its start were already pulled, the week it starts in counts too.
 */
async function pulledWeeks(from: string, to: string): Promise<string[]> {
  let start = from;
  const status = await rpc<Rec>("jaa_pull_status", {});
  const before = typeof status.pulledUpTo === "string" ? status.pulledUpTo : null;
  const firstFrom = String(((status.settings || {}) as Rec).firstPullFrom || "");
  if (before && before >= addDays(from, -1)) {
    const mon = mondayOf(from);
    start = firstFrom && mon < firstFrom ? firstFrom : mon;
  }
  return finishedWeeksIn(start, to, jamaicaToday());
}

export async function allowedCodes(): Promise<Set<string>> {
  const codes = await rpc<string[]>("jaa_roam_company_codes", {});
  return new Set(codes);
}

export function registerJaaPullStaffRoutes(app: Hono) {
  const guard = jaaStaffOnly();
  const updateRunning = async (c: Context) => (await rpc<boolean>("jaa_auto_busy", {}))
    ? c.json({ error: "JAA_PULL_RUNNING", message: "Roam is updating the gas cards right now. Try again in a minute." }, 409) : null;

  app.get("/jaa-pull/status", guard, async (c: Context) => {
    try {
      return c.json(await rpc("jaa_pull_status", {}));
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  app.put("/jaa-pull/settings", guard, async (c: Context) => {
    try {
      const user = c.get("rbacUser") as RbacUser;
      const body = (await c.req.json().catch(() => ({}))) as Rec;
      const checked = checkJaaSettings(body);
      if (!checked.ok) {
        return c.json({ error: "VALIDATION_FAILED", message: "Check the highlighted fields.", fieldErrors: checked.fieldErrors }, 422);
      }
      const before = ((await rpc<Rec>("jaa_pull_status", {})).settings || {}) as Rec;
      const after = await rpc<Rec>("jaa_pull_settings_save", { p_user: user.userId, p_patch: checked.patch });
      const changed = Object.keys(checked.patch).filter((k) => String(before[k]) !== String(after[k]))
        .map((k) => `${k}: ${before[k]} → ${after[k]}`);
      await audit(c, "gas_card_pull_settings", changed.length ? changed.join("; ") : "Saved (no changes)");
      return c.json(after);
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  app.get("/jaa-pull/log", guard, async (c: Context) => {
    try {
      const before = c.req.query("before");
      const ok = before && !Number.isNaN(Date.parse(before));
      return c.json(await rpc("jaa_pull_log", { p_before: ok ? before : null, p_limit: 20 }));
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  app.post("/jaa-pull/start", guard, async (c: Context) => {
    try {
      const user = c.get("rbacUser") as RbacUser;
      const body = (await c.req.json().catch(() => ({}))) as Rec;
      const from = typeof body.fromDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.fromDate) ? body.fromDate : null;
      if (from && from >= jamaicaToday()) return c.json({ error: "JAA_BAD_DATE" }, 400);
      const busy = await updateRunning(c);
      if (busy) return busy;
      const r = await rpc<RpcResult>("jaa_pull_start", {
        p_user: user.userId, p_extension_version: String(body.extensionVersion || "").slice(0, 40), p_from: from,
      });
      if (!r.error) await audit(c, "gas_card_pull_start", `Pull ${r.fromDate} to ${r.toDate}`);
      return rpcReply(c, r);
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  app.post("/jaa-pull/:runId/stop", guard, async (c: Context) => {
    try {
      const r = await rpc<RpcResult>("jaa_pull_stop", { p_run: c.req.param("runId") });
      await audit(c, "gas_card_pull_stop", `Run ${c.req.param("runId")} stopped`);
      return rpcReply(c, r);
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  /**
   * Import the staged text of a finished read, one part per call (the page calls until `done`).
   * The run moves to `done` ("pulled up to" moves) only after every part saved without a failure.
   */
  app.post("/jaa-pull/:runId/import", guard, async (c: Context) => {
    const runId = c.req.param("runId");
    try {
      const inner = innerCaller(app, c);
      const next = await rpc<RpcResult>("jaa_pull_next_part", { p_run: runId });
      if (next.error) return rpcReply(c, next);
      const importId = String(next.importId);
      const allowed = new Set((next.companyCodes as string[]) || []);
      // The total is added up from every saved part (each part keeps its own result).
      const done = ((next.partResults as ImportResult[]) || []).filter((p) => p && typeof p === "object");
      let total = done.reduce((t, p) => mergeResults(t, p), emptyResult(importId));
      const label = `Advance Fleet Card pull ${next.fromDate} to ${next.toDate}`;

      if (next.part) {
        const part = next.part as { part: number; csv: string };
        if (!done.length) {
          await saveImportRecord(inner, {
            id: importId, fileName: label, source: "pull", status: "in_progress", parsedRows: 0, savedEntries: 0,
            createdByName: await staffName(c), fromDate: next.fromDate, toDate: next.toDate,
          });
        }
        const res = await importCsv(inner, part.csv, { importId, allowed });
        total = mergeResults(total, res);
        await rpc("jaa_pull_part_imported", {
          p_run: runId, p_part: part.part, p_summary: { result: total, part: { ...res, savedEntries: [] } },
        });
        if (Number(next.partsLeft) > 1) {
          return c.json({ done: false, partsLeft: Number(next.partsLeft) - 1, result: total });
        }
      }

      // Last part done: mark finished weeks received and close the run.
      const ok = total.failed === 0 && total.problems.length === 0;
      const weeks = ok ? await pulledWeeks(String(next.fromDate), String(next.toDate)) : [];
      total.weeks = weeks;
      await saveImportRecord(inner, {
        id: importId, fileName: label, source: "pull", status: ok ? "completed" : "failed",
        parsedRows: total.rows, savedEntries: total.saved, unmatchedCount: total.unmatched.length,
        skippedDuplicates: total.duplicates, failedSaves: total.failed, summary: summaryText(total),
        statementWeeks: weeks, createdByName: await staffName(c), fromDate: next.fromDate, toDate: next.toDate,
        declined: total.declined, feeCount: total.fees.count,
      });
      const late = await matchQuietly(inner, total.dates);
      await rpc("jaa_pull_complete", { p_run: runId, p_ok: ok, p_summary: { result: total, late } });
      await audit(
        c, "gas_card_pull_finish",
        `${ok ? "Done" : "Failed"} ${next.fromDate} to ${next.toDate}: ${summaryText(total)} Companies: ${
          total.fleets.map((f) => f.organizationId).join(", ") || "none"}`,
      );
      return c.json({ done: true, ok, late, result: total });
    } catch (e) {
      console.error("[jaa-pull] import", errMsg(e));
      try {
        await rpc("jaa_pull_complete", { p_run: runId, p_ok: false, p_summary: null });
      } catch { /* the run expires anyway */ }
      return c.json({ error: "JAA_IMPORT_FAILED", message: errMsg(e) }, 500);
    }
  });

  // ---- Upload statement instead (same engine) ----
  app.post("/jaa-import/preview", guard, async (c: Context) => {
    try {
      const body = (await c.req.json().catch(() => ({}))) as Rec;
      const csv = String(body.fileText ?? "");
      if (!csv || csv.length > MAX_UPLOAD_BYTES) return c.json({ error: "JAA_FILE_TOO_BIG_OR_EMPTY" }, 400);
      const inner = innerCaller(app, c);
      return c.json(await previewCsv(inner, csv, await allowedCodes()));
    } catch (e) {
      const m = errMsg(e);
      return c.json({ error: m.startsWith("JAA_CSV") ? m : "JAA_PREVIEW_FAILED", message: m }, m.startsWith("JAA_CSV") ? 422 : 500);
    }
  });

  app.post("/jaa-import", guard, async (c: Context) => {
    try {
      const body = (await c.req.json().catch(() => ({}))) as Rec;
      const csv = String(body.fileText ?? "");
      if (!csv || csv.length > MAX_UPLOAD_BYTES) return c.json({ error: "JAA_FILE_TOO_BIG_OR_EMPTY" }, 400);
      const busy = await updateRunning(c);
      if (busy) return busy;
      const inner = innerCaller(app, c);
      const importId = crypto.randomUUID();
      const fileName = String(body.fileName || "statement.csv").slice(0, 120);
      const skip = new Set(((body.skipKeys as string[]) || []).map((k) => String(k).toUpperCase()));
      await saveImportRecord(inner, {
        id: importId, fileName, source: "upload", status: "in_progress", createdByName: await staffName(c),
      });
      const res = await importCsv(inner, csv, { importId, allowed: await allowedCodes(), skipKeys: skip });
      // Weeks: the chosen week, else the file's weeks; never a week that isn't over yet.
      const today = jamaicaToday();
      const chosen = typeof body.statementWeek === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.statementWeek)
        ? [mondayOf(body.statementWeek)] : res.weeks;
      const ok = res.saved + res.fees.count + res.unmatched.length + res.held > 0 || res.duplicates > 0;
      res.weeks = res.failed ? [] : chosen.filter((w) => addDays(w, 6) < today);
      await saveImportRecord(inner, {
        id: importId, fileName, source: "upload", status: ok && !res.failed ? "completed" : "failed",
        parsedRows: res.rows, savedEntries: res.saved, unmatchedCount: res.unmatched.length,
        skippedDuplicates: res.duplicates, failedSaves: res.failed, summary: summaryText(res),
        statementWeeks: res.weeks, createdByName: await staffName(c), declined: res.declined, feeCount: res.fees.count,
        fromDate: res.dates[0] || null, toDate: res.dates[1] || null,
      });
      await audit(c, "gas_card_upload", `${fileName}: ${summaryText(res)}`);
      return c.json({ ...res, savedEntries: [], late: await matchQuietly(inner, res.dates) });
    } catch (e) {
      const m = errMsg(e);
      return c.json({ error: m.startsWith("JAA_CSV") ? m : "JAA_IMPORT_FAILED", message: m }, m.startsWith("JAA_CSV") ? 422 : 500);
    }
  });

  app.delete("/jaa-import/:importId", guard, async (c: Context) => {
    try {
      const id = c.req.param("importId");
      const inner = innerCaller(app, c);
      const r = await inner("DELETE", `/jaa-csv-imports/${encodeURIComponent(id)}`);
      if (r.status !== 200) return c.json(r.json, r.status as 400);
      const released = await rpc<number>("jaa_release_keys", { p_import: id, p_keys: null });
      await rpc("jaa_import_removed", { p_import: id });
      await audit(c, "gas_card_import_remove", `Removed import ${id}: ${r.json?.entriesDeleted ?? 0} lines, ${
        r.json?.unmatchedDeleted ?? 0} unmatched`);
      return c.json({ ...r.json, keysReleased: released });
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  /** A held line staff don't want: it stays out for good (its number is kept, so it can't come back). */
  app.post("/jaa-import/unmatched/:id/leave-out", guard, async (c: Context) => {
    try {
      const inner = innerCaller(app, c);
      const id = c.req.param("id");
      const r = await inner("PATCH", `/jaa-unmatched/${encodeURIComponent(id)}`, { status: "left_out" });
      if (r.status !== 200) return c.json(r.json, r.status as 400);
      await audit(c, "gas_card_line_left_out", `Line ${r.json?.data?.receiptNumber || id} left out`);
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });

  /**
   * Add card / Retry for an unmatched line: rebuild the line from its stored values (with its
   * transaction number), save it to the card's fleet, and move its key from "unmatched" to that fleet.
   */
  app.post("/jaa-import/unmatched/:id/resolve", guard, async (c: Context) => {
    try {
      const id = c.req.param("id");
      // Staff looked at a held line and said it is fuel.
      const isFuel = ((await c.req.json().catch(() => ({}))) as Rec).isFuel === true;
      const inner = innerCaller(app, c);
      const list = await inner("GET", "/jaa-unmatched?status=open");
      const row = (Array.isArray(list.json) ? list.json : []).find((r: Rec) => r.id === id) as Rec | undefined;
      if (!row) return c.json({ error: "Not found" }, 404);
      const key = String(row.receiptNumber || "").toUpperCase();
      if (!key) return c.json({ error: "JAA_UNMATCHED_NO_KEY" }, 422);
      const t = String(row.transDate || "");
      const [d, tm] = t.split("T");
      const [y, mo, dd] = d.split("-");
      const csv = [
        "COMPANY_CODE,CARD_CODE,RECEIPT_NUMBER,AMOUNT,TRANS_DATE,FUEL_TYPE,DISPLAY_FUEL_AMOUNT,DISPLAY_FUEL_QUANTITY,VENDOR_NAME,RESPONSE",
        [row.companyCode, row.cardCode, key, row.amount, `${mo}/${dd}/${y}${tm ? " " + tm : ""}`, row.fuelType || "",
          row.fuelAmount || 0, row.liters || 0, row.vendor || "", row.response || ""]
          .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","),
      ].join("\r\n");
      const cards = await loadCards(inner);
      const built = buildJaaLines(parseJaaCsv(csv).rows, cards, new Set([String(row.companyCode)]), isFuel);
      // With no known fleet that day, staff's yes gives it to the fleet that has the card now.
      if (!(isFuel && row.reason === "no_fleet")) await giveToHolders(built.lines);
      const line: JaaLine | undefined = built.lines[0];
      if (line?.heldReason === "no_fleet") {
        // Now it waits for that reason, so staff can still say yes and give it to the fleet that has the card today.
        await inner("PATCH", `/jaa-unmatched/${encodeURIComponent(id)}`, { reason: "no_fleet" });
        return c.json({ error: "JAA_NO_FLEET", message: "No fleet had this card that day. Save it as fuel to give it to the fleet that has the card now." }, 409);
      }
      if (line?.heldReason) return c.json({ error: "JAA_LINE_HELD", message: "Look at this line first." }, 409);
      if (!line?.card || !line.entry) return c.json({ error: "JAA_CARD_STILL_MISSING" }, 409);
      const importId = String(row.importId || "") || null;
      const moved = await rpc<boolean>("jaa_rekey", {
        p_company: String(row.companyCode), p_key: key, p_kind: line.kind === "declined" ? "declined" : "fuel",
        p_import: importId, p_org: line.card.organizationId || null,
      });
      if (!moved) {
        // Already saved before (or the key belongs elsewhere): close the line, add nothing.
        await inner("PATCH", `/jaa-unmatched/${id}`, { status: "resolved" });
        return c.json({ saved: false, duplicate: true });
      }
      const entry = { ...(line.entry as Rec), metadata: { ...((line.entry as Rec).metadata as Rec), jaaImportId: importId } };
      const r = await inner("POST", "/fuel-entries", entry);
      if (r.status < 200 || r.status >= 300) {
        await rpc("jaa_rekey_back", { p_company: String(row.companyCode), p_key: key });
        return c.json({ error: "JAA_SAVE_FAILED", message: r.json?.message || r.json?.error }, 502);
      }
      await inner("PATCH", `/jaa-unmatched/${id}`, {
        status: "resolved", resolvedCardId: line.card.id, resolvedOrganizationId: line.card.organizationId,
      });
      await matchQuietly(inner, [line.date]);
      await audit(c, "gas_card_unmatched_resolve", `Line ${key} saved to card ${line.card.cardNumber}${isFuel ? " (staff said it is fuel)" : ""}`);
      return c.json({ saved: true, entry: r.json?.data ?? r.json });
    } catch (e) {
      return c.json({ error: errMsg(e) }, 500);
    }
  });
}
