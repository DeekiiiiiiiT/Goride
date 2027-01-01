import { assertEquals } from "jsr:@std/assert@1";
import { Hono } from "npm:hono@4.3.11";
import { Turn } from "./morning_turn.ts";
import { registerMyVehicle } from "./my_vehicle.ts";
import { NoPhone } from "./tell_plug.ts";

const AT = new Date("2027-01-04T13:10:00Z");
type Args = Record<string, unknown>;
/** The database's side of it: what's due, and what was said to be finished. */
function desk(rows: Record<string, { what: string }[]>, broken: string[] = []) {
  const calls: [string, Args][] = [];
  const rpc = (fn: string, args: Args) => { calls.push([fn, args]); const kind = String(args?.p_kind ?? fn); return Promise.resolve(broken.includes(kind) ? { data: null, error: { message: "down" } } : { data: (rows[kind] || []).slice(0, Number(args?.p_most ?? 1e9)), error: null }); };
  return { calls, of: (fn: string) => calls.filter(([f]) => f === fn).map(([, a]) => a), sb: { schema: () => ({ rpc }), rpc: () => Promise.resolve({ data: [], error: null }) } as never };
}
const read = async (turn: Turn, kind: "papers" | "fuel") => { const got: string[] = []; for await (const r of turn.people<{ what: string }>(kind)) got.push(r.what); return got; };
const some = (n: number, name: string) => Array.from({ length: n }, (_, i) => ({ what: `${name}:${i}` }));

Deno.test("a turn takes only what it has room for, and says there is more", async () => {
  const d = desk({ papers: some(5, "paper"), fuel: some(5, "fuel") }), turn = new Turn(d.sb, AT, 7);
  assertEquals([(await read(turn, "papers")).length, turn.more], [5, false]);
  assertEquals([(await read(turn, "fuel")).length, turn.more, turn.full()], [2, true, true]);
  assertEquals(d.of("morning_people").map((a) => a.p_most), [7, 2]);
  assertEquals(d.of("morning_did").map((a) => (a.p_what as string[]).length), [5, 2]);
  // Full: the next kind isn't even asked for.
  assertEquals([await read(turn, "papers"), d.of("morning_people").length], [[], 2]);
});
Deno.test("out of time: what wasn't reached is not said to be done", async () => {
  let clock = 0; const d = desk({ papers: some(5, "paper") }), turn = new Turn(d.sb, AT, 60, () => clock), got: string[] = [];
  for await (const r of turn.people<{ what: string }>("papers")) { got.push(r.what); if (got.length === 2) clock = 60_000; }
  assertEquals([got, turn.more, d.of("morning_did").map((a) => a.p_what)], [["paper:0", "paper:1"], true, [["paper:0", "paper:1"]]]);
});

/** The whole job, with made-up answers. */
async function morning(rows: Record<string, { what: string }[]>, broken: string[] = [], fails?: Error) {
  const d = desk(rows, broken), told: string[] = [], app = new Hono();
  registerMyVehicle(app, { admin: () => d.sb, cron: () => Promise.resolve({ ok: true }), allowed: () => Promise.resolve(true), photo: { on: () => false }, now: () => AT, tell: (_: unknown, user: string, title: string, __: string, about: { once?: string }) => { told.push(`${user} ${title} ${about.once}`); return fails ? Promise.reject(fails) : Promise.resolve(); } } as never);
  const res = await app.request("/jobs/daily-alerts", { method: "POST" });
  return { d, told, answer: await res.json() };
}
Deno.test("many papers don't use up more than one turn, and the morning isn't over", async () => {
  const papers = some(100, "paper").map((p, i) => ({ ...p, id: `p${i}`, user_id: `u${i}`, kind: "fitness", label: null, due_on: "2027-01-04", day: 0 }));
  const { d, told, answer } = await morning({ papers });
  assertEquals([answer.papers, told.length, d.of("morning_end")[0].p_more, d.of("morning_cars").length], [60, 60, true, 0]);
});
Deno.test("one list that can't be read stops nothing else, and the timer calls again", async () => {
  const { d, told, answer } = await morning({ fuel: [{ what: "fuel:v1:2027-01-01", user_id: "u1", vehicle_id: "v1", filled_on: "2027-01-01" } as never] }, ["papers"]);
  assertEquals([answer, told, d.of("morning_end")[0].p_more], [{ papers: 0, vehicles: 0, fuel: 1, ready: 0, labels: 0, failed: 1 }, ["u1 Filled up lately? fuel:v1:2027-01-01"], true]);
});
Deno.test("a phone that refuses a fuel reminder isn't tried again; one that never got into the app is", async () => {
  const fuel = [{ what: "fuel:v1:2027-01-01", user_id: "u1", vehicle_id: "v1", filled_on: "2027-01-01" } as never];
  const phone = await morning({ fuel }, [], new NoPhone("no phone")), app = await morning({ fuel }, [], new Error("down"));
  assertEquals([phone.answer.fuel, phone.answer.failed, phone.d.of("mark_fuel_told").length], [1, 0, 1]);
  assertEquals([app.answer.fuel, app.answer.failed, app.d.of("mark_fuel_told").length], [0, 1, 0]);
});
Deno.test("a car with nothing new is looked at once and costs nothing more; a quiet morning is over", async () => {
  const cars = some(3, "car").map((c, i) => ({ ...c, id: `v${i}`, catalog_variant_id: "m1", fuel: null, starting_odometer: 1000, created_at: "2027-01-01T00:00:00Z", service_told: {}, km: 1000, done: [] }));
  const { d, answer } = await morning({ morning_cars: cars });
  assertEquals([answer.vehicles, d.of("morning_did")[0].p_what, d.of("morning_end")[0].p_more], [3, ["car:0", "car:1", "car:2"], false]);
});
