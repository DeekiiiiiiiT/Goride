/** One short turn of the morning alerts. Each call does a few and says what it finished; the database's timer calls again until nothing is left,
 *  so the server is never cut off half way, however many cars there are. */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/** Alerts sent in one turn: each takes about six to ten calls. */
export const SENDS = 60;
/** A turn stops starting new things after this long. */
const LONGEST_MS = 45_000;

export class Turn {
  readonly run = crypto.randomUUID();
  /** Something was left for the next turn. */
  more = false;
  private left: number;
  private readonly ends: number;
  constructor(private sb: SupabaseClient, readonly now: Date, sends = SENDS, private clock: () => number = Date.now) { this.left = sends; this.ends = clock() + LONGEST_MS; }
  get day() { return this.now.toISOString().slice(0, 10); }
  private async call(fn: string, args: Record<string, unknown>): Promise<unknown> {
    const { data, error } = await this.sb.schema("explorer").rpc(fn, args);
    if (error) throw error;
    return data;
  }
  /** No more alerts, or no more time, in this turn. */
  full() { return this.left <= 0 || this.clock() >= this.ends; }
  sent() { this.left -= 1; }
  start() { return this.call("morning_start", { p_day: this.day, p_run: this.run }); }
  did(what: string[]) { return this.call("morning_did", { p_day: this.day, p_run: this.run, p_what: what }); }
  end() { return this.call("morning_end", { p_day: this.day, p_run: this.run, p_more: this.more }); }
  /** The next people to tell, as many as this turn has room for. Each counts as tried once the loop moves past it. */
  async *people<T extends object>(kind: "papers" | "fuel" | "ready" | "labels"): AsyncGenerator<T> {
    if (this.full()) { this.more = true; return; }
    const asked = this.left, tried: string[] = [];
    let rows: (T & { what: string })[];
    try { rows = (await this.call("morning_people", { p_kind: kind, p_now: this.now.toISOString(), p_run: this.run, p_most: asked }) || []) as (T & { what: string })[]; } catch (err) { this.more = true; throw err; }
    if (rows.length >= asked) this.more = true;
    try {
      for (const r of rows) {
        if (this.full()) { this.more = true; return; }
        this.sent(); tried.push(r.what);
        yield r as Awaited<T>;
      }
    } finally { if (tried.length) await this.did(tried); }
  }
  /** The next cars to look at. */
  async cars<T>(most: number): Promise<(T & { what: string })[]> {
    return (await this.call("morning_cars", { p_now: this.now.toISOString(), p_run: this.run, p_most: most }) || []) as (T & { what: string })[];
  }
}
