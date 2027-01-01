/**
 * A booklet that names two cars, matched to exact catalogue versions (Toyota's Tank/Roomy schedule, 1 June 2020).
 * The rows are the live catalogue's Roomy and Tank, with the Tank dates Toyota publishes (November 2016 – September 2020).
 *
 * deno test --no-check --allow-env --no-config --node-modules-dir=none --no-lock supabase/functions/_fleet-server/maintenance_manual_car_choice.test.ts
 */
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { carChoicesOf, defaultTicks, leftOutOf, namedCarsOf, resolveCarChoice, runOfChoice } from "./maintenance_manual_car_choice.ts";
import { carsByBookName, matchCatalogueFamily, type CatalogueFamily } from "./maintenance_manual_identify.ts";
import { registerMaintenanceManualRoutes } from "./maintenance_manual_routes.ts";
import { setManualStorageEnabledForTests } from "./maintenance_manual_storage.ts";

const id = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;
const M900 = "11111111-0000-4000-8000-000000000900";
const M910 = "11111111-0000-4000-8000-000000000910";
type Car = Record<string, unknown> & { id: string };
const car = (n: number, model: string, code: string, engine: string, from: [number, number | null], to: [number, number | null] | null, more: Record<string, unknown> = {}): Car => ({
  id: id(n), platform_id: code === "M910A" ? M910 : M900, make: "Toyota", model, chassis_code: code, engine_code: engine,
  engine_type: engine === "1KR-VET" ? "Petrol turbo" : "Petrol", engine_displacement_l: 1, engine_displacement_cc: 996, drivetrain: code === "M910A" ? "4WD" : "2WD",
  market: "JP", powertrain: "ice", fuel_type: "Petrol", transmission: "CVT", status: "active", merged_into_id: null, catalog_trim: null, full_model_code: code,
  production_start_year: from[0], production_start_month: from[1], production_end_year: to?.[0] ?? null, production_end_month: to?.[1] ?? null, ...more,
});
const ROOMY = [
  car(1, "Roomy", "M900A", "1KR-FE", [2016, 11], [2020, 8]), car(2, "Roomy", "M910A", "1KR-FE", [2016, 11], [2020, 8]),
  car(3, "Roomy", "M900A", "1KR-VET", [2018, 11], [2020, 8]),
  car(4, "Roomy", "M900A", "1KR-FE", [2020, 9], null), car(5, "Roomy", "M900A", "1KR-VET", [2020, 9], null), car(6, "Roomy", "M910A", "1KR-FE", [2020, 9], null),
];
const TANK = [car(7, "Tank", "M900A", "1KR-FE", [2016, 11], [2020, 9]), car(8, "Tank", "M910A", "1KR-FE", [2016, 11], [2020, 9])];
const OTHERS = [car(9, "Passo", "M700A", "1KR-FE", [2016, 4], null)];
const CARS = [...ROOMY, ...TANK, ...OTHERS];
const JUNE = { printed_date: "2020-06-01", first_edition_date: null };
const choose = (cars: Car[] = CARS, dates: { printed_date?: string | null; first_edition_date?: string | null } = JUNE, model = "Tank/Roomy") => carChoicesOf({ cars, model, dates });

Deno.test("the June 2020 booklet: the versions on sale then are ticked, the September 2020 Roomys cannot be", () => {
  const choices = choose()!;
  assertEquals(choices.basis, "print_date");
  assertEquals(defaultTicks(choices, "JP").sort(), [1, 2, 3, 7, 8].map(id));
  const late = choices.cars.filter((one) => [4, 5, 6].map(id).includes(one.id));
  assertEquals(late.map((one) => [one.can_tick, one.state]), Array(3).fill([false, "started_after"]));
  assertEquals(late[0].reason, "Started September 2020, after the booklet was printed (June 2020).");
  assert(!choices.cars.some((one) => one.model === "Passo"), "only the cars it names");
});

Deno.test("the dates come from the ticked versions and stop before the next version", () => {
  const choices = choose()!;
  // The Tank ran one month longer than the Roomy: September 2020 is the new Roomy's first month, so it is left out.
  assertEquals(runOfChoice(choices, "JP", defaultTicks(choices, "JP")), { from_year: 2016, from_month: 11, to_year: 2020, to_month: 8 });
  assertEquals(runOfChoice(choices, "JP", [id(3)]), { from_year: 2018, from_month: 11, to_year: 2020, to_month: 8 });
  assertEquals(runOfChoice(choices, "JP", []), null);
  // The live Tank rows today: years only, one of them wrongly to 2022. The next Roomy still stops the run.
  const today = [...ROOMY, car(7, "Tank", "M900A", "1KR-FE", [2016, null], [2020, null]), car(8, "Tank", "M910A", "1KR-FE", [2016, null], [2022, null])];
  const live = choose(today)!;
  assertEquals(defaultTicks(live, "JP").length, 5);
  assertEquals(runOfChoice(live, "JP", defaultTicks(live, "JP"))?.to_month, 8);
  assertEquals(runOfChoice(live, "JP", defaultTicks(live, "JP"))?.to_year, 2020);
});

Deno.test("one name in the catalogue: the other is reported, never dropped", () => {
  const choices = choose(ROOMY)!;
  assertEquals(choices.names, [{ printed: "Tank", model: null }, { printed: "Roomy", model: "Roomy" }]);
  const saved = resolveCarChoice({ choices, market: "JP", confirmed: [id(1)] });
  assert(saved.ok);
  assertEquals(saved.value.models, ["Roomy", "Tank"]);
  assertEquals(saved.value.scope.missing_names, ["Tank"]);
});

Deno.test("a one-name book and a book with neither car never get the versions question", () => {
  assertEquals(choose(CARS, JUNE, "Roomy"), null);
  assertEquals(choose(OTHERS), null);
  assertEquals(namedCarsOf([{ model: "Probox" }], "Probox Van & Wagon"), null);
});

Deno.test("no printed date: nothing is ticked, everything can be, and the basis says it was the owner", () => {
  const choices = choose(CARS, {})!;
  assertEquals([choices.basis, choices.date, defaultTicks(choices, "JP")], ["owner", null, []]);
  assert(choices.cars.every((one) => one.can_tick));
  const saved = resolveCarChoice({ choices, market: "JP", confirmed: [id(1)] });
  assert(saved.ok);
  assertStringIncludes(saved.value.scope.note, "Chosen by you");
});

Deno.test("no month, no start date, ended before: never ticked for the owner, always with the reason", () => {
  const choices = choose([...TANK, car(20, "Roomy", "M900A", "1KR-FE", [2020, null], null), car(21, "Roomy", "M900A", "1KR-VET", [2016, 11], [2019, 3]),
    { ...car(22, "Roomy", "M910A", "1KR-FE", [2016, 1], null), production_start_year: null, production_start_month: null }])!;
  const by = (n: number) => choices.cars.find((one) => one.id === id(n))!;
  assertEquals([by(20).state, by(21).state, by(22).state], ["not_sure", "ended_before", "not_sure"]);
  for (const n of [20, 21, 22]) assert(by(n).reason && !by(n).ticked && by(n).can_tick);
});

Deno.test("a first edition and a later printing: versions in between can be ticked by hand", () => {
  const choices = choose(CARS, { first_edition_date: "2018-10", printed_date: "2020-10-01" })!;
  assertEquals(choices.basis, "first_edition");
  const by = (n: number) => choices.cars.find((one) => one.id === id(n))!;
  assertEquals([by(1).state, by(3).state, by(4).state], ["on_sale", "started_between", "started_between"]);
});

Deno.test("printed model codes and engines rule versions out", () => {
  const coded = carChoicesOf({ cars: CARS, model: "Tank/Roomy", dates: JUNE, modelCodes: ["DBA-M900A"], engineCodes: ["1KR-FE"] })!;
  assertEquals(defaultTicks(coded, "JP").sort(), [1, 7].map(id));
  assert(coded.cars.filter((one) => ![1, 7, 4].map(id).includes(one.id)).every((one) => one.state === "not_named" && !one.can_tick));
});

Deno.test("the server refuses what the window cannot tick", () => {
  const choices = choose([...CARS, car(30, "Roomy", "M900A", "1KR-FE", [2016, 11], [2020, 8], { market: null }), car(31, "Roomy", "M900A", "1KR-FE", [2016, 11], null, { platform_id: null })])!;
  const no = (confirmed: unknown) => {
    const answer = resolveCarChoice({ choices, market: "JP", confirmed });
    assert(!answer.ok);
    return answer.error;
  };
  assertStringIncludes(no([id(4)]), "after the booklet was printed");
  assertStringIncludes(no([]), "Tick at least one");
  assertStringIncludes(no([id(9)]), "not a car this booklet names");
  assertStringIncludes(no([id(30)]), "no country");
  assertStringIncludes(no([id(31)]), "no model family");
  assert(!resolveCarChoice({ choices: null, market: "JP", confirmed: [id(1)] }).ok);
});

Deno.test("a version waiting for its country or family is not saved as left out by the owner", () => {
  const cars = [...CARS, car(30, "Roomy", "M900A", "1KR-FE", [2016, 11], [2020, 8], { market: null }), car(31, "Roomy", "M900A", "1KR-FE", [2016, 11], null, { platform_id: null }),
    car(32, "Roomy", "M900A", "1KR-FE", [2020, 9], null, { platform_id: null })];
  const answer = resolveCarChoice({ choices: choose(cars), market: "JP", confirmed: [id(1)] });
  assert(answer.ok);
  const out = answer.value.scope.left_out;
  assertEquals([out.includes(id(30)), out.includes(id(31)), out.includes(id(32))], [false, false, true]);
});

Deno.test("what is saved: families, engines, both names, and every version left out", () => {
  const answer = resolveCarChoice({ choices: choose(), market: "JP", confirmed: [1, 2, 3, 7].map(id), mainPlatformId: M910, actor: "owner", now: "2026-12-31T00:00:00Z" });
  assert(answer.ok);
  const { value } = answer;
  assertEquals([value.model, value.models, value.platformIds], ["Tank", ["Tank", "Roomy"], [M910, M900]]);
  assertEquals(value.engineCodes.sort(), ["1KR-FE", "1KR-VET"]);
  assertEquals(value.scope.left_out.sort(), [4, 5, 6, 8].map(id));
  assertEquals(value.scope.note, "Matched by print date, confirmed by you");
  assertEquals(leftOutOf({ car_scope: value.scope }).sort(), [4, 5, 6, 8].map(id));
  assertEquals(leftOutOf({}), []);
});

const family = (platform_id: string, model: string, years: Array<{ from: number; to: number | null; fromMonth: number | null; toMonth: number | null }>, codes: string[]): CatalogueFamily =>
  ({ platform_id, make: "Toyota", model, name: `${model} ${codes[0]}`, label: null, codes, years } as unknown as CatalogueFamily);

Deno.test("identify finds the cars of both names, and a one-name book is matched as before", () => {
  const years = [{ from: 2016, to: 2020, fromMonth: 11, toMonth: 8 }];
  const families = [family(M900, "Roomy", years, ["M900A"]), family(M910, "Tank", years, ["M910A"])];
  const both = matchCatalogueFamily(families, "Toyota", "Tank/Roomy", [], 2020, null, { printedDate: "2020-06-01" });
  assertEquals([both.problem, both.families.map((one) => one.platform_id).sort()], [null, [M900, M910]]);
  const one = matchCatalogueFamily(families, "Toyota", "Roomy", [], 2020, null, { printedDate: "2020-06-01" });
  assertEquals(one.families.map((f) => f.platform_id), [M900]);
  const half = matchCatalogueFamily(families.slice(0, 1), "Toyota", "Tank/Roomy", [], 2020, null, { printedDate: "2020-06-01" });
  assertEquals([half.problem, half.families.length], [null, 1]);
  assertEquals(matchCatalogueFamily(families, "Toyota", "Porte/Spade", [], 2020, null, {}).problem, "not_in_catalogue");
});

// ---- the two routes, on the same confirmed versions ----------------------------------------------------------------

type Handler = (c: Context) => Promise<Response>;
function server(cars: Car[]) {
  const inserted: Array<Record<string, unknown>> = [];
  const client = {
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let made: Record<string, unknown> | null = null;
      const rows = () => {
        const all: Array<Record<string, unknown>> = table.startsWith("vehicle_catalog") ? cars
          : table === "vehicle_platform" ? [M900, M910].map((one) => ({ id: one, parent_id: null, code: one, maker: "Toyota", label: "Tank / Roomy" })) : [];
        return all.filter((row) => filters.every((f) => f(row)));
      };
      const api: Record<string, unknown> = {};
      const keep = (f: (row: Record<string, unknown>) => boolean) => (filters.push(f), api);
      const same = (a: unknown, b: unknown) => String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase();
      for (const name of ["select", "order", "limit", "range", "is", "or", "not", "neq", "update", "delete"]) api[name] = () => api;
      api.eq = (column: string, value: unknown) => keep((row) => same(row[column], value));
      api.ilike = api.eq;
      api.in = (column: string, values: unknown[]) => keep((row) => values.some((value) => same(row[column], value)));
      api.insert = (row: Record<string, unknown>) => (made = { ...row }, inserted.push(made), api);
      const one = () => Promise.resolve({ data: made ?? rows()[0] ?? null, error: null });
      api.single = one;
      api.maybeSingle = one;
      api.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(resolve);
      return api;
    },
  } as unknown as SupabaseClient;
  const map = new Map<string, Handler>();
  const add = (path: string, ...handlers: unknown[]) => map.set(path, handlers[handlers.length - 1] as Handler);
  registerMaintenanceManualRoutes({ get: () => undefined, post: add, patch: () => undefined }, client);
  const post = async (path: string, body: unknown) => {
    const res = await map.get(`/maintenance-manuals/${path}`)!({
      get: (key: string) => key === "rbacUser" ? { userId: id(99), resolvedRole: "platform_support", rawRole: "platform_support", organizationId: "org" } : undefined,
      json: (b: unknown, status?: number) => new Response(JSON.stringify(b), { status: status ?? 200 }),
      req: { header: () => `Bearer x.${btoa(JSON.stringify({ aal: "aal2" }))}.y`, json: () => Promise.resolve(body), query: () => "", param: () => "" },
    } as unknown as Context);
    return { status: res.status, body: await res.json() as Record<string, any> };
  };
  return { post, inserted };
}
const START = {
  platform_id: M900, extra_platform_ids: [M910], make: "Toyota", model: "Tank/Roomy", market: "JP", title: "Toyota Tank/Roomy 2020 maintenance note",
  file_sha256: "d".repeat(64), page_count: 5, pages: [5], page_offset: 0, file_bytes: 300_000, doc_type: "schedule", printed_date: "2020-06-01",
  // What the window once worked out by itself: it must not be used.
  year_from: 2020, month_from: 6, engine_codes: ["1KR-FE"],
  identify_answer: { car_choices: { asked: { printed_date: "2020-06-01", first_edition_date: null, model_codes: [], engine_codes: [] } } },
};

Deno.test("the preview and the upload agree: same dates, same cars, nothing typed by the window is used", async () => {
  const { post, inserted } = server(CARS);
  const confirmed_car_ids = [1, 2, 3, 7, 8].map(id);
  const preview = await post("scope-preview", { ...START, confirmed_car_ids });
  assertEquals(preview.status, 200, JSON.stringify(preview.body));
  assertEquals(preview.body.cars.map((one: { id: string }) => one.id).sort(), confirmed_car_ids);
  assertEquals([preview.body.confirmed.year_from, preview.body.confirmed.month_from, preview.body.confirmed.year_to, preview.body.confirmed.month_to], [2016, 11, 2020, 8]);
  assertEquals(preview.body.engine_codes.sort(), ["1KR-FE", "1KR-VET"]);

  setManualStorageEnabledForTests(true);
  try {
    await post("upload-url", { ...START, confirmed_car_ids });
  } finally {
    setManualStorageEnabledForTests(null);
  }
  const row = inserted[0];
  assertEquals([row.year_from, row.month_from, row.year_to, row.month_to], [2016, 11, 2020, 8]);
  assertEquals([row.platform_id, row.extra_platform_ids, row.models], [M900, [M910], ["Tank", "Roomy"]]);
  assertEquals((row.engine_codes as string[]).sort(), ["1KR-FE", "1KR-VET"]);
  const scope = row.car_scope as Record<string, unknown>;
  assertEquals([scope.basis, scope.confirmed, (scope.left_out as string[]).sort()], ["print_date", confirmed_car_ids, [4, 5, 6].map(id)]);
});

Deno.test("both routes refuse a version that started after the print date, and nothing is written", async () => {
  const { post, inserted } = server(CARS);
  setManualStorageEnabledForTests(true);
  try {
    for (const path of ["scope-preview", "upload-url"]) {
      const answer = await post(path, { ...START, confirmed_car_ids: [id(1), id(4)] });
      assertEquals([answer.status, answer.body.code], [400, "CAR_VERSIONS"]);
    }
  } finally {
    setManualStorageEnabledForTests(null);
  }
  assertEquals(inserted.length, 0);
});

Deno.test("a car the booklet itself added is one of its cars", async () => {
  const { post } = server(CARS);
  const preview = await post("scope-preview", { ...START, confirmed_car_ids: [id(1)], added_car_ids: [id(3), id(4)] });
  assertEquals(preview.body.confirmed.car_ids, [id(1), id(3)], "the September 2020 one still cannot be");
});

Deno.test("a car the booklet added for another country does not stop the book", async () => {
  const { post } = server([...CARS, car(30, "Roomy", "M900A", "1KR-FE", [2016, 11], [2020, 8], { market: "OTHER" })]);
  const preview = await post("scope-preview", { ...START, confirmed_car_ids: [id(1)], added_car_ids: [id(30)] });
  assertEquals([preview.status, preview.body.confirmed?.car_ids], [200, [id(1)]]);
});

Deno.test("a second name printed short is the car the catalogue has, and is never called missing", () => {
  const cars = ["Corolla", "Corolla Axio", "Corolla Fielder"].map((model, i) => car(40 + i, model, "NRE161", "2ZR-FAE", [2012, 5], null) as Car & { model: string });
  assertEquals(namedCarsOf(cars, "Corolla Axio/Fielder")?.map((one) => one.model), ["Corolla Axio", "Corolla Fielder"]);
  assertEquals(carsByBookName(cars, "Corolla Axio/Fielder").map((one) => one.model), ["Corolla Axio", "Corolla Fielder"]);
  assertEquals(namedCarsOf(cars.slice(0, 2), "Corolla Axio/Fielder")?.map((one) => one.model), ["Corolla Axio", null], "one that is missing stays missing");
  const families = cars.map((one) => ({ platform_id: one.id, name: String(one.model), label: null, make: "Toyota", model: String(one.model), years: [{ from: 2012, to: null }] }));
  assertEquals(matchCatalogueFamily(families, "Toyota", "Corolla Axio/Fielder").families.map((one) => one.model), ["Corolla Axio", "Corolla Fielder"]);
});

Deno.test("without the identify answer the printed date still counts", async () => {
  const { post } = server(CARS);
  const { identify_answer: _none, ...bare } = START;
  assertEquals((await post("scope-preview", { ...bare, confirmed_car_ids: [id(4)] })).status, 400);
});

Deno.test("a version left out is not in the preview either", async () => {
  const { post } = server(CARS);
  const preview = await post("scope-preview", { ...START, confirmed_car_ids: [id(1)] });
  assertEquals(preview.body.cars.map((one: { id: string }) => one.id), [id(1)]);
});
