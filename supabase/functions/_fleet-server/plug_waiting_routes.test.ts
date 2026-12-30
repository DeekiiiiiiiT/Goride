import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { vehicleSubject } from "./catalog_research_routes.ts";
import { readVersion, registerPlugWaitingRoutes } from "./plug_waiting_routes.ts";
import { withPrivacyGuard } from "./research_privacy.ts";

const JOB = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", CAR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const VERSION = { make: " Toyota ", model: "Roomy", chassisCode: "m900a", fromYear: 2020, cc: 996 };
/** Every route, called as this role, with the database's answer given. */
function desk(answer: unknown, role: string | null = "platform_owner", photos = true) {
  const routes = new Map<string, (c: unknown) => Promise<{ body: Record<string, unknown>; status: number }>>(), asked: [string, unknown][] = []; let told = 0, tidied = 0;
  const add = (m: string) => (path: string, fn: never) => { routes.set(`${m} ${path.split("/plug-waiting")[1]}`, fn); };
  const db = { schema: () => ({ rpc: (fn: string, args: unknown) => { asked.push([fn, args]); return Promise.resolve(answer instanceof Error ? { data: null, error: { message: answer.message } } : { data: answer, error: null }); } }) };
  registerPlugWaitingRoutes(withPrivacyGuard({ get: add("GET"), post: add("POST") } as never), db as never, () => { told += 1; return Promise.reject(new Error("no phone")); }, { on: () => photos, link: (path) => Promise.resolve(`https://files.test/${path}`), tidy: () => { tidied += 1; return Promise.resolve(); } });
  const call = (route: string, body: unknown = {}, param: string = JOB) => routes.get(route)!({
    req: { path: "", param: () => param, json: () => Promise.resolve(body), query: () => " Roomy  X ", header: (n?: string) => (n === "Authorization" ? `Bearer ${btoa("{}")}.${btoa(JSON.stringify({ aal: "aal2", sub: "s" }))}.x` : null) },
    get: (k: string) => (k === "rbacUser" && role ? { id: "staff", resolvedRole: role, role } : undefined), json: (b: unknown, status = 200) => ({ body: b, status }),
  });
  return { call, asked, told: () => told, tidied: () => tidied };
}

Deno.test("an answer is given to the database with who gave it, and people are told", async () => {
  const d = desk({ ready: 2, left: 0 }), got = await d.call("POST /:job/this-car", { catalogId: CAR });
  assertEquals([got.status, got.body, d.asked, d.told()], [200, { ready: 2, left: 0 }, [["answer_waiting", { p_job: JOB, p_catalog: CAR, p_actor: "staff", p_source: { kind: null, note: "" } }]], 1]);
});
Deno.test("a refused answer says why, and tells nobody", async () => {
  for (const [refused, status] of [["missing", 404], ["answered", 409], ["no_car", 409], ["no_fit", 422], ["code", 422], ["twin", 409], ["code_taken", 409]] as const) {
    const d = desk({ refused }), got = await d.call("POST /:job/new-version", VERSION);
    assertEquals([got.status, got.body.code, typeof got.body.error, d.told()], [status, refused, "string", 0]);
  }
  const none = desk(0), got = await none.call("POST /:job/check-again");
  assertEquals([got.body, none.told()], [{ ready: 0 }, 0]);
});
Deno.test("only people who may change the catalogue can answer; nobody outside can look", async () => {
  for (const route of ["POST /:job/this-car", "POST /:job/new-version", "POST /:job/check-again", "POST /:job/clearer-photo", "POST /codes/:id/turn-down"]) { const d = desk({ ready: 1 }, "platform_analyst"); assertEquals([(await d.call(route, { catalogId: CAR, ...VERSION })).status, d.asked.length], [403, 0], route); }
  assertEquals((await desk([], "platform_analyst").call("GET ")).status, 200);
  for (const role of [null, "driver"]) for (const route of ["GET ", "GET /:job", "GET /:job/photo"]) assert((await desk([], role).call(route)).status >= 401, `${role} ${route}`);
});
Deno.test("the label: where the code was checked, its photo by a short link, and asking for a clearer one", async () => {
  const d = desk({ ready: 1, left: 0 });
  await d.call("POST /:job/this-car", { catalogId: CAR, checkedAgainst: "parts_catalogue", source: "  page 14 " }); await d.call("POST /:job/this-car", { catalogId: CAR, checkedAgainst: "a friend" });
  assertEquals([(d.asked as [string, { p_source: unknown }][]).map(([, a]) => a.p_source), d.tidied()], [[{ kind: "parts_catalogue", note: "page 14" }, { kind: null, note: "" }], 2]);
  const photo = async (answer: unknown, on = true) => (await desk(answer, "platform_analyst", on).call("GET /:job/photo")).body;
  assertEquals([await photo("explorer/label/x.jpg"), await photo(null), await photo("explorer/label/x.jpg", false)], [{ url: "https://files.test/explorer/label/x.jpg" }, { url: null }, { url: null }]);
  const ask = desk({ asked: 2 }), got = await ask.call("POST /:job/clearer-photo");
  assertEquals([got.body, ask.asked[0][0], ask.told()], [{ asked: 2 }, "ask_clearer_label", 1]);
  const none = desk({ refused: "no_label" }); assertEquals([(await none.call("POST /:job/clearer-photo")).status, none.told()], [409, 0]);
});
Deno.test("bad ids and a database that's down", async () => {
  const d = desk({ ready: 1 });
  assertEquals([(await d.call("GET /:job", {}, "x")).status, (await d.call("POST /:job/this-car", { catalogId: "x" })).status, (await d.call("POST /:job/this-car", { catalogId: CAR }, "x")).status, d.asked.length], [404, 422, 404, 0]);
  const got = await desk(new Error("secret detail")).call("GET ");
  assertEquals([got.status, JSON.stringify(got.body).includes("secret")], [500, false]);
  const one = desk([]); assertEquals([(await one.call("GET /:job")).status, one.asked[1]], [404, ["waiting_choices", { p_job: JOB, p_find: "Roomy X" }]]);
});
Deno.test("a new version's details", () => {
  const car = readVersion(VERSION, 2026) as Record<string, unknown>;
  assertEquals([car.make, car.chassis_code, car.from_year, car.to_year, car.cc], ["Toyota", "M900A", 2020, null, 996]);
  assertEquals([{ make: "" }, { model: 3 }, { chassisCode: "" }, { fromYear: "x" }, { fromYear: null }, { toYear: 2019 }, { cc: 5 }].map((x) => readVersion({ ...VERSION, ...x }, 2026)), ["Type the make", "Type the model", "Type the chassis code", "Check the first year", "Check the first year", "Check the last year", "Check the engine size"]);
});
Deno.test("the list names a Roam Plug car, and its chassis start is never a year", () => {
  assertEquals([vehicleSubject("plug:TOYOTA:ROOMY:2019:996:petrol"), vehicleSubject("vehicle:Toyota:Roomy:2019")], [{ make: "TOYOTA", model: "ROOMY", year: null }, { make: "Toyota", model: "Roomy", year: 2019 }]);
});
