/**
 * One check of the Transport Authority's website (docs/plans/transport-authority-updates.md §8).
 * The only file that talks to it. Each run does one thing, because the live server gives a call 2 seconds of work:
 * read the three pages, or read one notice, or, once everything is read, compare it all with our routes.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { isLocalSupabaseStack } from "../_shared/serviceKey.ts";
import { ask, bookOf, Say } from "./routes_admin.ts";
import { type Book, splitVia } from "./route_file.ts";
import { type Board, compare, pageRow, type Saved } from "./ta_compare.ts";
import { fits, kindOf, type Notice, type Rate, readNotice, readNotices, readPage } from "./ta_read.ts";

const SITE = "https://www.ta.org.jm";
const PAGE_BYTES = 5_000_000, FILE_BYTES = 10_000_000, WAIT = 20_000;
/** The timer's address for the site is only listened to on a test copy, and a test copy never calls the real one. */
export function siteOf(origin: string, local: boolean, real = SITE): string {
  if (!local) return real;
  if (new URL(origin).hostname.replace(/\.$/, "").endsWith(new URL(real).hostname.replace(/^www\./, ""))) throw new Say("This test copy doesn't look at the real website", 409);
  return new URL(origin).origin;
}
/** A page we know, or a file under /media/. Never anything else, wherever a link says it goes. */
export function addressOf(site: string, path: string, file: boolean): URL {
  const url = new URL(path, site);
  if (url.origin !== new URL(site).origin || url.username || (file && !url.pathname.startsWith("/media/")) || /%2f|%5c|%2e%2e/i.test(url.pathname)) throw new Trouble("The link goes somewhere else");
  return url;
}
/** Why something couldn't be read, in plain words. */
export class Trouble extends Error {}

export async function get(site: string, path: string, file: boolean, method: "GET" | "HEAD" = "GET", call: typeof fetch = fetch, most = file ? FILE_BYTES : PAGE_BYTES): Promise<{ bytes: Uint8Array; stamp: string | null }> {
  let url = addressOf(site, path, file);
  const stop = AbortSignal.timeout(WAIT);
  for (let hop = 0; hop < 4; hop++) {
    let r: Response;
    try { r = await call(url, { method, redirect: "manual", signal: stop, headers: { "User-Agent": "RouteFareCheck/1.0", Accept: file ? "application/pdf" : "text/html" } }); }
    catch { throw new Trouble("The website didn't answer"); }
    if (r.status >= 300 && r.status < 400) { await r.body?.cancel(); url = addressOf(site, new URL(r.headers.get("location") || "/", url).href, file); continue; }
    if (!r.ok) { await r.body?.cancel(); throw new Trouble(r.status === 404 ? "It isn't on the website any more" : `The website said ${r.status}`); }
    const stamp = [r.headers.get("etag"), r.headers.get("last-modified")].filter(Boolean).join(" ").slice(0, 300) || null;
    if (method === "HEAD") return { bytes: new Uint8Array(), stamp };
    if (Number(r.headers.get("content-length") || 0) > most) { await r.body?.cancel(); throw new Trouble("It's too big to read"); }
    const parts: Uint8Array[] = [];
    let size = 0;
    try { for await (const part of r.body ?? []) { size += part.length; if (size > most) break; parts.push(part); } } catch { throw new Trouble("The website stopped half-way"); }
    if (size > most) throw new Trouble("It's too big to read");
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const part of parts) { bytes.set(part, at); at += part.length; }
    return { bytes, stamp };
  }
  throw new Trouble("The website kept sending us somewhere else");
}

export async function markOf(rows: unknown): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(rows)));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** Notices about our two kinds of taxi, not the ones long replaced. */
export function ours(list: Notice[]) {
  const newest = list.map((n) => n.day || "").sort().at(-1) || "", back = newest ? `${Number(newest.slice(0, 4)) - 1}${newest.slice(4)}` : "", seen = new Set<string>();
  return list.map((n) => ({ ...n, kind: kindOf(n.title) })).filter((n) => {
    const key = n.path ?? n.title;
    if (n.kind === "other" || (n.day && n.day < back) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

type Due = { id: string; what: "list_page" | "fares_page" | "routes_page" | "notice"; path: string; title: string; day: string | null; kind: string | null; state: string; stamp: string | null; mark: string | null; allowed: string | null; rows: number };
type Start = { run: string; origin: string; today: string; areas: string[]; due: Due[] };
export type Checked = { outcome: "same" | "changes" | "held" | "failed"; why: string | null; more: boolean; failing: boolean };

/** Too few rows, or too many that don't add up: kept aside, with the reason. */
export function doubt(rows: Saved[], had: number, mark: string, allowed: string | null): string | null {
  if (mark === allowed) return null;
  if (rows.length < had * 0.8) return `It has ${rows.length} rows. It had ${had} before, so we changed nothing`;
  const sure = rows.filter((r) => r.fits !== null), off = sure.filter((r) => r.fits === false).length;
  // One bad price in a short notice is one to look at, not a reason to doubt the rest.
  return off > Math.max(1, sure.length * 0.02) ? `${off} prices don't add up with their own rule, so we changed nothing` : null;
}

export async function checkOnce(db: SupabaseClient, actor: string | null, now: boolean, call: typeof fetch = fetch): Promise<Checked> {
  const start = await ask<Start>(db, "places", "ta_start", { p_actor: actor, p_now: now }), run = start.run;
  const end = (outcome: Checked["outcome"], why: string | null, counts = {}) => ask(db, "places", "ta_end", { p_run: run, p_outcome: outcome, p_why: why, p_counts: counts });
  try {
    const site = siteOf(start.origin, isLocalSupabaseStack());
    const pages = start.due.filter((d) => d.what !== "notice"), work = pages.length ? pages : start.due;
    const state = () => ask<{ more: boolean; failing: string | null }>(db, "places", "ta_home", {});
    const book = bookOf(await ask(db, "places", "route_book", { p_country: "JM" }));
    let trouble: string | null = null, read = 0;
    for (const d of work) {
      try { const full = d.what === "notice" ? await notice(db, run, d, site, start.areas, call) : (await page(db, run, d, site, book, call), false); read += 1; if (full) break; }
      catch (err) {
        if (!(err instanceof Trouble)) { console.error("[ta] read", d.what, (err as { code?: string }).code || (err as Error).name); trouble = "We couldn't read it"; } else trouble = err.message;
        await ask(db, "places", "ta_failed", { p_id: d.id, p_why: trouble });
        if (d.what === "notice") break;
      }
    }
    if (work.length) {
      const outcome = read ? "same" as const : "failed" as const;
      await end(outcome, trouble, { read });
      const now = await state();
      return { outcome, why: trouble, more: now.more, failing: Boolean(now.failing) };
    }
    // Always compared after a look, even when nothing on the site moved: a price's day may have come, or our own routes changed.
    const board = await ask<Board>(db, "places", "ta_board", {}), seen = compare(board, book, start.today);
    const said = await ask<{ new: number; waiting: number }>(db, "places", "ta_sync", { p_run: run, p_items: seen.items, p_official: seen.official, p_seen: seen.seen, p_whole: seen.whole, p_held: seen.held });
    const outcome = seen.held.length || board.sources.some((s) => s.state === "held") ? "held" as const : said.new ? "changes" as const : "same" as const;
    await end(outcome, null, { new: said.new, waiting: said.waiting });
    const now = await state();
    return { outcome, why: null, more: now.more, failing: Boolean(now.failing) };
  } catch (err) {
    await end("failed", err instanceof Say ? err.message : "Something went wrong. Nothing was changed").catch(() => console.error("[ta] run not closed"));
    throw err;
  }
}

async function page(db: SupabaseClient, run: string, d: Due, site: string, book: Book, call: typeof fetch) {
  const html = new TextDecoder().decode((await get(site, d.path, false, "GET", call)).bytes);
  if (d.what === "list_page") {
    const list = readNotices(html);
    if (!list.length) throw new Trouble("The page changed and we couldn't read it");
    const mine = ours(list);
    await ask(db, "places", "ta_notices", { p_run: run, p_list: mine });
    return ask(db, "places", "ta_save", { p_run: run, p_id: d.id, p_say: { state: "read", mark: await markOf(mine) }, p_rows: null });
  }
  const rows = readPage(html).map((r, i) => pageRow(d.what, r, i, book));
  if (!rows.length) throw new Trouble("The page changed and we couldn't read it");
  await keep(db, run, d, rows, null, null, []);
}

/** True when it had to be read in full: enough work for one run. */
async function notice(db: SupabaseClient, run: string, d: Due, site: string, areas: string[], call: typeof fetch): Promise<boolean> {
  // The same stamp as last time: the same file. Some sites don't answer this question, and then it is read again.
  if (d.stamp && d.mark) {
    const head = await get(site, d.path, true, "HEAD", call).catch(() => null);
    if (head?.stamp === d.stamp) { await ask(db, "places", "ta_save", { p_run: run, p_id: d.id, p_say: {}, p_rows: null }); return false; }
  }
  const { bytes, stamp } = await get(site, d.path, true, "GET", call);
  const unknown = async (why: string) => { await ask(db, "places", "ta_save", { p_run: run, p_id: d.id, p_say: { state: "unknown", why, stamp, mark: "unknown" }, p_rows: null }); return true; };
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") return unknown("It isn't a PDF");
  let said;
  try { said = await readNotice(bytes, [...areas, "Kingston and St. Andrew"], d.title); }
  catch (err) { return unknown((err as Error).message === "too many pages" ? "It has too many pages" : "We couldn't open it"); }
  const kind = d.kind ?? said.kind, rates: Rate[] = said.rates;
  const rows: Saved[] = said.rows.filter((r) => r.from && r.to).flatMap((r) => { const from = splitVia(r.from), to = splitVia(r.to); return r.fares.map((f) => ({ area: r.area, from_name: from.town, to_name: to.town, via: to.via || from.via, type: kind, start: f.start, km: r.km, amount: f.amount, fits: fits(r.km, f.amount, rates.find((x) => x.start === f.start)) })); }).map((r, n) => ({ n, ...r }));
  if (!kind || !rows.length) return unknown("We couldn't find the prices in it");
  // Rows we couldn't make out count as rows that don't add up.
  const lost = said.rows.filter((r) => !r.from || !r.to || r.km === null || !r.fares.length).length;
  await keep(db, run, { ...d, kind }, rows, stamp, rates.map((r) => r.start).sort()[0] ?? rows[0].start, rates, lost > Math.max(1, said.rows.length * 0.02) ? `${lost} rows couldn't be read properly, so we changed nothing` : null);
  return true;
}

async function keep(db: SupabaseClient, run: string, d: Due, rows: Saved[], stamp: string | null, day: string | null, rates: Rate[], lost: string | null = null) {
  const mark = await markOf(rows), same = mark === d.mark, why = same ? null : (mark !== d.allowed && lost) || doubt(rows, d.rows, mark, d.allowed);
  const about = { mark, stamp, ...(d.what === "notice" ? { kind: d.kind, day } : {}) };
  if (same) return ask(db, "places", "ta_save", { p_run: run, p_id: d.id, p_say: about, p_rows: null });
  // Held: beside the old rows, which stay in use.
  if (why) return ask(db, "places", "ta_save", { p_run: run, p_id: d.id, p_say: { ...about, state: "held", why, held: rows, rates }, p_rows: null });
  await ask(db, "places", "ta_save", { p_run: run, p_id: d.id, p_say: { ...about, state: "read", rates }, p_rows: rows });
}
