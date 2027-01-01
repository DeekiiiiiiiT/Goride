import { assertEquals } from "jsr:@std/assert@1";
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { factKeyOf, factQuestions, registerManualQuestionRoutes, type WaitingLine } from "./maintenance_manual_questions.ts";

const yn = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }];
const kinds = [{ key: "viscous_4wd", name: "Viscous 4WD", question: "Is it viscous?", answers: yn }, { key: "gearbox", name: "Gearbox", question: "Which gearbox?", answers: [{ value: "cvt", label: "CVT" }] }];
const line = (o: Partial<WaitingLine>): WaitingLine => ({ need: "viscous_4wd", rule_id: "r", manual_id: "m1", manual_title: "Book", job: "Differential oil", remark: "4WD", interval_km: 60000, interval_months: null, evidence_page: 3,
  vehicle_catalog_id: "c1", make: "Honda", model: "Fit", chassis_code: "GS6", engine_code: null, transmission: "CVT", drivetrain: "4WD", ...o });

Deno.test("one row per kind of car, every line under it once, wordings left to their own list", () => {
  const q = factQuestions([line({}), line({ vehicle_catalog_id: "c2" }), line({ job: "Transfer oil" }), line({ vehicle_catalog_id: "c3", model: "Vezel" }), line({ need: "gearbox" }), line({ need: "phrase:With snow" })], kinds);
  assertEquals(q.map((x) => [x.key, x.cars.map((c) => [c.name, c.ids.length, c.lines.length])]), [["viscous_4wd", [["Honda Fit", 2, 2], ["Honda Vezel", 1, 1]]], ["gearbox", [["Honda Fit", 1, 1]]]]);
});
Deno.test("a typed question becomes its own key", () => {
  assertEquals(factKeyOf("Does it have the snow package?"), "snow_package");
  assertEquals(factKeyOf("Is it a wheelchair car?"), "wheelchair_car");
  assertEquals(factKeyOf("???"), "");
});

type Handler = (c: Context) => Promise<Response>;
function setup(dbError: { code: string; message: string } | null = null, known = false) {
  const map = new Map<string, Handler>();
  const calls: Array<[string, Record<string, unknown>]> = [];
  const add = (m: string) => (path: string, ...h: unknown[]) => map.set(`${m} ${path}`, h[h.length - 1] as Handler);
  const answer = { data: kinds, error: null };
  registerManualQuestionRoutes({ get: add("GET"), post: add("POST") }, {
    rpc: (name: string, args: Record<string, unknown>) => (calls.push([name, args]), Promise.resolve({ data: name === "car_fact_set" ? 1 : [], error: dbError })),
    from: () => ({ select: () => ({ order: () => Promise.resolve(answer), eq: () => ({ maybeSingle: () => Promise.resolve({ data: known ? { key: "x" } : null, error: null }) }) }) }),
  } as unknown as SupabaseClient);
  const send = async (path: string, body: unknown, role = "platform_owner") => {
    const res = await map.get(path)!({
      get: (k: string) => k === "rbacUser" ? { userId: "11111111-1111-4111-8111-111111111111", resolvedRole: role, rawRole: role } : undefined,
      json: (b: unknown, status?: number) => new Response(JSON.stringify(b), { status: status ?? 200 }),
      req: { header: () => `Bearer x.${btoa(JSON.stringify({ aal: "aal2" }))}.y`, json: () => Promise.resolve(body), query: () => "", param: () => "" },
    } as unknown as Context);
    return [res.status, await res.json()];
  };
  return { send, calls };
}
const CAR = "POST /maintenance-manuals/questions/car", WORD = "POST /maintenance-manuals/questions/wording";
const car = "22222222-2222-4222-8222-222222222222";

Deno.test("answers go to the right place, and only from someone allowed", async () => {
  const s = setup();
  assertEquals((await s.send(CAR, { cars: [car, car], fact: "gearbox", value: "cvt" }))[0], 200);
  assertEquals([s.calls[0][0], s.calls[0][1].p_cars, s.calls[0][1].p_value], ["car_fact_set", [car], "cvt"]);
  assertEquals((await s.send(CAR, { cars: [], fact: "gearbox", value: "cvt" }))[0], 400);
  assertEquals((await s.send(CAR, { cars: ["x"], fact: "gearbox", value: "cvt" }))[0], 400);
  const before = s.calls.length;
  for (const role of ["platform_analyst", "fleet_owner", "driver"]) {
    assertEquals((await s.send(CAR, { cars: [car], fact: "gearbox", value: "cvt" }, role))[0], 403);
    assertEquals((await s.send(WORD, { printed: "x", about: "words" }, role))[0], 403);
  }
  assertEquals((await s.send("GET /maintenance-manuals/questions", {}, "driver"))[0], 403);
  assertEquals(s.calls.length, before);
});
Deno.test("a wording can bring its own question", async () => {
  const s = setup();
  assertEquals((await s.send(WORD, { printed: "With snow package", about: "car", answers: ["yes"], new_question: "Does it have the snow package" }))[0], 200);
  assertEquals([s.calls[0][1].p_checks, s.calls[0][1].p_new_fact], [[{ fact: "snow_package", is: ["yes"] }], { key: "snow_package", name: "Snow package", question: "Does it have the snow package?" }]);
  assertEquals((await s.send(WORD, { printed: "x", about: "car", answers: ["yes"], new_question: "???" }))[0], 400);
  assertEquals((await setup(null, true).send(WORD, { printed: "x", about: "car", answers: ["yes"], new_question: "Does it have the snow package?" }))[0], 409);
  await s.send(WORD, { printed: "x", about: "words" });
  assertEquals(s.calls.at(-1)?.[1].p_checks, []);
});
Deno.test("the database's own plain words reach the person, anything else does not", async () => {
  assertEquals(await setup({ code: "P0001", message: "Choose one of the answers in the list" }).send(CAR, { cars: [car], fact: "gearbox", value: "x" }), [400, { error: "Choose one of the answers in the list" }]);
  assertEquals(await setup({ code: "42P01", message: "relation missing" }).send(CAR, { cars: [car], fact: "gearbox", value: "x" }), [500, { error: "That didn't work. Please try again." }]);
});
