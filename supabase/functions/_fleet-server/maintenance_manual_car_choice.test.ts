/**
 * A booklet that names two cars, matched to exact catalogue versions (Toyota's Tank/Roomy schedule, 1 June 2020).
 * The rows are the live catalogue's Roomy and Tank, with the Tank dates Toyota publishes (November 2016 – September 2020).
 *
 * deno test --no-check --allow-env --no-config --node-modules-dir=none --no-lock supabase/functions/_fleet-server/maintenance_manual_car_choice.test.ts
 */
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { joinedCopiesOf } from "./cars_for_books.ts";
import { carChoicesOf, defaultTicks, coverPowertrain, makesOfBooklet, manualChoicesOf, namedCarsOf, namesNoCar, pickedChoicesOf, pickedModelIn, resolveCarChoice, runOfChoice, savedPowertrain, scopeLimitOf, withinLimit, type CarBook } from "./maintenance_manual_car_choice.ts";
import { carsByBookName, listedCarsOf, matchCatalogueFamily, type CatalogueFamily } from "./maintenance_manual_identify.ts";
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
  assertEquals([scopeLimitOf({ car_scope: value.scope }).leftOut.sort(), scopeLimitOf({ car_scope: value.scope }).onlyCars], [[4, 5, 6, 8].map(id), undefined]);
  assertEquals(scopeLimitOf({}), { leftOut: [] });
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
function server(cars: Car[], books: CarBook[] = []) {
  const inserted: Array<Record<string, unknown>> = [];
  const client = {
    rpc(_name: string, args: { p_make: string }) {
      const data = books.filter((book) => cars.some((one) => one.id === book.car_id && one.make === args.p_make));
      const api: Record<string, unknown> = {};
      for (const name of ["order", "range"]) api[name] = () => api;
      api.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data, error: null }).then(resolve);
      return api;
    },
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

// ---- a schedule that names no car (Honda's Maintenance Guide, Gasoline and Hybrid) ------------------------------------

const honda = (n: number, model: string, code: string, powertrain: string | null, from: [number, number | null], to: [number, number | null] | null = null, more: Record<string, unknown> = {}) =>
  car(n, model, code, `E${n}`, from, to, { make: "Honda", powertrain, platform_id: n % 2 ? M900 : M910, ...more });
const HONDAS = [
  honda(51, "Fit", "GS4", "ice", [2022, 10]), honda(52, "Vezel", "RV3", "ice", [2021, 4]), honda(53, "Fit", "GR3", "hev", [2020, 2]),
  honda(54, "CR-V", "RS5", "hev", [2026, 2]), honda(55, "Stepwgn", "RP6", "ice", [2022, 5]), honda(56, "Fit", "GK3", "ice", [2013, 9], [2020, 1]),
  honda(57, "Freed", "GT1", "ice", [2024, 6]), honda(58, "City", "GN2", null, [2020, null]),
];
const owners = (...ns: number[]): CarBook[] => ns.map((n) => ({ car_id: id(n), manual_id: `m${n}`, doc_type: "owners_manual", printed_date: null }));
const ON_FILE = owners(51, 52, 53, 54, 55, 56, 58);
const schedule = (n: number, printed_date: string | null): CarBook => ({ car_id: id(n), manual_id: "old", doc_type: "schedule", printed_date });
const petrol = (books = ON_FILE, powertrain: string | null = "ice") => manualChoicesOf({ cars: HONDAS, books, printedDate: "2025-09-01", powertrain });
const stateOf = (choices: ReturnType<typeof petrol>, n: number) => {
  const one = choices.cars.find((c) => c.id === id(n));
  return one ? [one.state, one.can_tick, one.ticked] : null;
};

/** What Honda's petrol booklet prints on its cover. */
const COVER = "Maintenance Guide Gasoline - メ ン テ ナ ン ス ガ イ ド - 自家用乗用車";

Deno.test("no car named: only a schedule with no name, code or engine; the fuel and the booklet's own words are no name", () => {
  const book = { doc_type: "schedule", make: "Honda", model: null as string | null, model_codes: [] as string[], engine_codes: [] as string[] };
  for (const model of [null, "", "Gasoline", "Honda Hybrid", "Passenger cars (Gasoline)", "メンテナンスガイド", "自家用乗用車", "e:HEV"]) assertEquals(namesNoCar({ ...book, model }, COVER), true, String(model));
  for (const model of ["Note", "ノート", "Nissan Note", "Fit", "Integra", "Civic Hybrid", "フィット", "N-BOX", "3"]) assertEquals(namesNoCar({ ...book, model }, COVER), false, model);
  // No cover that says so: the car was only not read, and the owner places the booklet by hand.
  for (const cover of [null, "", "Maintenance Schedule", "NOTE Maintenance Guide"]) assertEquals(namesNoCar({ ...book, model: null }, cover), false, String(cover));
  assertEquals(namesNoCar({ ...book, doc_type: "owners_manual" }, COVER), false);
  assertEquals(namesNoCar({ ...book, make: null }, COVER), false);
  assertEquals(namesNoCar({ ...book, model_codes: ["GR3"] }, COVER), false);
  assertEquals(namesNoCar({ ...book, engine_codes: ["L15Z"] }, COVER), false);
});

Deno.test("the cover says petrol or hybrid, and nothing else does", () => {
  assertEquals(coverPowertrain("Maintenance Guide Gasoline  - メ ン テ ナ ン ス ガ イ ド -  自家用乗用車"), "ice");
  assertEquals(coverPowertrain("Maintenance  Guide\nHybrid 自家用乗用車"), "hev");
  assertEquals(coverPowertrain("Maintenance Guide Gasoline / Hybrid"), null);
  assertEquals(coverPowertrain("Hybrid"), null);
  assertEquals(coverPowertrain(null), null);
});

Deno.test("the petrol booklet lists the petrol cars with an owner's manual on file, and ticks none", () => {
  const choices = petrol();
  assertEquals(choices.cars.map((one) => one.model), ["City", "Fit", "Fit", "Stepwgn", "Vezel"], "no hybrid, and no Freed without a manual");
  assertEquals([stateOf(choices, 51), stateOf(choices, 56), stateOf(choices, 58)], [["on_sale", true, false], ["ended_before", true, false], ["not_ready", false, false]]);
  assertEquals(defaultTicks(choices, "JP"), []);
  // The CR-V came out after the hybrid booklet was printed, and its owner's manual still names that booklet.
  assertEquals(stateOf(petrol(ON_FILE, "hev"), 54), ["started_after", true, false]);
  assertEquals(petrol(ON_FILE, null).cars.length, 7, "a cover that says neither lists both");
  assertEquals(petrol([]).cars, []);
});

Deno.test("the same day's or a later schedule wins; an older one is said", () => {
  const later = petrol([...ON_FILE, schedule(51, "2025-09-01"), schedule(52, "2024-12-01"), schedule(55, null)]);
  assertEquals(stateOf(later, 51), ["has_newer", false, false]);
  assertEquals(later.cars.find((one) => one.id === id(51))?.reason, "It already has the schedule printed September 2025.");
  assertEquals([stateOf(later, 52)?.[1], later.cars.find((one) => one.id === id(52))?.reason], [true, "It already has an older schedule (December 2024): where both give a figure, you choose."]);
  assertEquals(stateOf(later, 55)?.[1], true);
});

Deno.test("saved for the ticked cars only, with no build dates, their manuals and the cover's fuel", () => {
  const saved = resolveCarChoice({ choices: petrol(), market: "JP", confirmed: [id(51), id(52)] });
  assert(saved.ok);
  assertEquals([saved.value.run, saved.value.make, saved.value.model, saved.value.models, saved.value.powertrain], [null, "Honda", "Fit", ["Fit", "Vezel"], "ice"]);
  assertEquals([saved.value.scope.basis, saved.value.scope.confirmed, saved.value.scope.owners_manuals], ["owners_manuals", [id(51), id(52)], ["m51", "m52"]]);
  const limit = scopeLimitOf({ car_scope: saved.value.scope });
  assertEquals([id(51), id(56), id(90)].map((one) => withinLimit(limit, one)), [true, false, false], "a Fit added next year is not covered");
  assertEquals(withinLimit(limit, id(90), [id(52)]), true, "unless a ticked copy was joined into it");
  assertEquals([saved.value.scope.left_out, withinLimit(limit, id(56), [id(51)])], [[], true], "also into one that was on the list and not ticked");
  for (const bad of [[], [id(53)], [id(58)]]) assertEquals(resolveCarChoice({ choices: petrol(), market: "JP", confirmed: bad }).ok, false);
});

const GUIDE = {
  platform_id: M900, make: "Honda", model: null, market: "JP", title: "Honda Maintenance Guide (Gasoline) 2025", file_sha256: "e".repeat(64),
  page_count: 28, pages: [25, 26], page_offset: 1, file_bytes: 900_000, doc_type: "schedule", printed_date: "2025-09-01", year_from: 2025,
  identify_answer: { car_choices: { asked: { first_edition_date: null, printed_date: "2025-09-01", model_codes: [], engine_codes: [], names_no_car: true, powertrain: "ice" } } },
};

Deno.test("a Honda booklet may be for an Acura: both makes are listed, and it is saved for one of them", async () => {
  const integra = honda(61, "Integra", "DE5", "ice", [2026, 12], null, { make: "Acura" });
  const books = [...ON_FILE, ...owners(61)];
  const { post } = server([...HONDAS, integra], books);
  const preview = await post("scope-preview", { ...GUIDE, confirmed_car_ids: [id(61)] });
  assertEquals([preview.status, preview.body.cars?.map((one: { id: string }) => one.id)], [200, [id(61)]], JSON.stringify(preview.body));
  const both = await post("scope-preview", { ...GUIDE, confirmed_car_ids: [id(51), id(61)] });
  assertEquals([both.status, /Tick Honda or Acura cars, not both/.test(String(both.body.error))], [400, true], JSON.stringify(both.body));
  const saved = resolveCarChoice({ choices: manualChoicesOf({ cars: [...HONDAS, integra], books, printedDate: "2026-10-01", powertrain: "ice" }), market: "JP", confirmed: [id(61)] });
  assert(saved.ok);
  assertEquals([saved.value.make, saved.value.model, saved.value.scope.owners_manuals], ["Acura", "Integra", ["m61"]]);
  const spelled = [honda(51, "Fit", "GS4", "ice", [2022, 10]), honda(52, "Vezel", "RV3", "ice", [2021, 4], null, { make: "HONDA " })];
  assertEquals(resolveCarChoice({ choices: manualChoicesOf({ cars: spelled, books, printedDate: "2026-10-01", powertrain: "ice" }), market: "JP", confirmed: [id(51), id(52)] }).ok, true, "one make spelled two ways is one make");
  assertEquals([makesOfBooklet("HONDA"), makesOfBooklet("Toyota")], [["HONDA", "Acura"], ["Toyota"]]);
});

Deno.test("the preview and the upload of a many-model booklet agree: the ticked cars of every model, and no dates", async () => {
  const { post, inserted } = server(HONDAS, ON_FILE);
  const confirmed_car_ids = [id(51), id(52), id(55)];
  const preview = await post("scope-preview", { ...GUIDE, confirmed_car_ids });
  assertEquals(preview.status, 200, JSON.stringify(preview.body));
  assertEquals(preview.body.cars.map((one: { id: string }) => one.id).sort(), confirmed_car_ids);
  assertEquals([preview.body.confirmed.year_from, preview.body.confirmed.year_to], [null, null]);
  setManualStorageEnabledForTests(true);
  try {
    await post("upload-url", { ...GUIDE, confirmed_car_ids });
    const wrong = await post("upload-url", { ...GUIDE, doc_type: "owners_manual", confirmed_car_ids });
    assertEquals([wrong.status, wrong.body.code], [400, "CAR_VERSIONS"]);
    assertEquals((await post("upload-url", { ...GUIDE, confirmed_car_ids: [id(53)] })).status, 400, "a hybrid is refused");
  } finally {
    setManualStorageEnabledForTests(null);
  }
  assertEquals(inserted.length, 1);
  const row = inserted[0];
  assertEquals([row.year_from, row.year_to, row.model, row.models, row.powertrain], [null, null, "Fit", ["Fit", "Vezel", "Stepwgn"], "ice"]);
  assertEquals((row.car_scope as Record<string, unknown>).confirmed, confirmed_car_ids);
});

Deno.test("a ticked copy is found in the car kept after one join, and after a second", async () => {
  const into: Record<string, string | null> = { a: "b", b: "c", c: null, x: "y", y: null, z: null };
  const supabase = {
    from: () => ({ select: () => ({ in: (_: string, ids: string[]) => ({ not: async () => ({ data: ids.filter((one) => into[one]).map((one) => ({ id: one, merged_into_id: into[one] })), error: null }) }) }) }),
  };
  const out = await joinedCopiesOf(supabase as unknown as Parameters<typeof joinedCopiesOf>[0], ["a", "x", "z"]);
  assertEquals(Object.fromEntries(out), { b: ["a"], c: ["a"], y: ["x"] });
});

Deno.test("a two-name note on Toyota's own list is ticked by the list, not by the day it was printed", () => {
  const listed = listedCarsOf({ fileName: "maintenancelist_2006_tank_roomy_passenger.pdf", make: "Toyota", docType: "schedule", printedDate: "2020-06-01" });
  const early = car(21, "Roomy", "M900A", "1KR-FE", [2016, 11], [2018, 10]);
  const wrong = car(22, "Roomy", "M999A", "1KR-FE", [2016, 11], [2020, 8]);
  const choices = carChoicesOf({ cars: [...CARS, early, wrong], model: "Tank/Roomy", dates: JUNE, listed })!;
  assertEquals(defaultTicks(choices, "JP").sort(), [1, 2, 3, 7, 8, 21].map(id));
  const of = (n: number) => choices.cars.find((one) => one.id === id(n))!;
  assertEquals([of(22).can_tick, of(22).reason], [false, "The maker's list of cars for this note does not have the M999A."]);
  assertEquals(of(4).state, "started_after");
  assertEquals(runOfChoice(choices, "JP", defaultTicks(choices, "JP")), { from_year: 2016, from_month: 11, to_year: 2020, to_month: 8 });
  const saved = resolveCarChoice({ choices, market: "JP", confirmed: [id(1)] });
  assert(saved.ok);
  assertEquals(saved.value.scope.note, "Matched by the maker's own list, confirmed by you");
  assertEquals(choices.asked.listed, listed);
});

// ---- a book matched by hand: Roam read the wrong car, or none --------------------------------------------------------

const nissan = (n: number, model: string, code: string, powertrain: string | null, from: [number, number | null], to: [number, number | null] | null, more: Record<string, unknown> = {}) =>
  car(n, model, code, `N${n}`, from, to, { make: "Nissan", powertrain, platform_id: n % 2 ? M900 : M910, ...more });
const NISSANS = [
  nissan(71, "Note", "E12", "ice", [2012, 9], [2020, 11]), nissan(72, "Note", "HE12", "hev", [2016, 11], [2020, 11]), nissan(73, "Note", "E13", "hev", [2020, 12], null),
  nissan(74, "Note Aura", "FE13", "hev", [2021, 8], null), nissan(75, "Serena", "C26", "ice", [2010, 11], [2016, 7]), nissan(76, "Note", "K12", "ice", [2017, 1], null, { market: "US" }),
  nissan(77, "Note", "E11", "ice", [2005, 1], [2012, 8], { platform_id: null }),
];
const note = () => pickedChoicesOf({ cars: NISSANS, picked: { make: "NISSAN", model: "note" } });

Deno.test("chosen by hand: every version of that exact model, oldest first, none ticked", () => {
  const choices = note();
  assertEquals(choices.cars.map((one) => one.chassis_code), ["E11", "E12", "HE12", "K12", "E13"], "never the Note Aura");
  assertEquals(choices.cars.map((one) => [one.can_tick, one.ticked]), [[false, false], [true, false], [true, false], [true, false], [true, false]], "no family, no book");
  assertEquals([choices.basis, defaultTicks(choices, "JP"), choices.asked.picked], ["picked", [], { make: "NISSAN", model: "note" }]);
  for (const bad of [null, {}, { make: "Nissan" }, { make: "Nissan", model: " " }, { make: "N".repeat(81), model: "Note" }]) assertEquals(pickedModelIn(bad), null);
});

Deno.test("chosen by hand: saved with the ticked cars' own dates, engines and kind, for those cars only", () => {
  const saved = resolveCarChoice({ choices: note(), market: "JP", confirmed: [id(72), id(73)] });
  assert(saved.ok);
  assertEquals([saved.value.make, saved.value.model, saved.value.models, saved.value.engineCodes, saved.value.powertrain], ["Nissan", "Note", ["Note"], ["N72", "N73"], "hev"]);
  assertEquals([saved.value.run?.from_year, saved.value.run?.from_month, saved.value.run?.to_year], [2016, 11, null]);
  assertEquals([saved.value.scope.basis, saved.value.scope.note, saved.value.scope.left_out, saved.value.scope.owners_manuals], ["picked", "Chosen by you", [], undefined]);
  const limit = scopeLimitOf({ car_scope: saved.value.scope });
  assertEquals([id(72), id(71), id(90)].map((one) => withinLimit(limit, one)), [true, false, false]);
  assertEquals(savedPowertrain(saved.value, "bev"), "hev", "never the kind Roam misread");
  const both = resolveCarChoice({ choices: note(), market: "JP", confirmed: [id(71), id(72)] });
  assert(both.ok);
  assertEquals(savedPowertrain(both.value, "bev"), null, "a petrol and a hybrid share no kind");
  assertEquals(savedPowertrain(null, "ice"), "ice");
  for (const bad of [[], [id(75)], [id(76)], [id(77)]]) assertEquals(resolveCarChoice({ choices: note(), market: "JP", confirmed: bad }).ok, false);
});

Deno.test("chosen by hand: an owner's manual Roam put on the wrong car is previewed and saved for the ticked versions", async () => {
  const { post, inserted } = server(NISSANS);
  const list = await post("model-versions", { make: "Nissan", model: "Note" });
  assertEquals([list.status, list.body.car_choices.cars.length], [200, 5], JSON.stringify(list.body));
  assertEquals((await post("model-versions", { make: "Nissan" })).status, 400);
  assertEquals((await post("model-versions", { make: "Nissan", model: "Skyline" })).status, 404);
  const book = {
    platform_id: M910, make: "Nissan", model: "Serena", market: "JP", title: "Nissan Note 2018 owner's manual", file_sha256: "f".repeat(64), powertrain: "bev",
    page_count: 445, pages: [14, 400], page_offset: 0, file_bytes: 9_000_000, doc_type: "owners_manual", year_from: 1999, engine_codes: ["XX1"],
    identify_answer: { car_choices: list.body.car_choices },
  };
  const preview = await post("scope-preview", { ...book, confirmed_car_ids: [id(72)] });
  assertEquals([preview.status, preview.body.cars?.map((one: { id: string }) => one.id), preview.body.confirmed?.basis], [200, [id(72)], "picked"], JSON.stringify(preview.body));
  const added = await post("scope-preview", { ...book, confirmed_car_ids: [id(72)], added_car_ids: [id(71)] });
  assertEquals(added.body.confirmed?.car_ids, [id(72)], "a car this book added is not its car unless it is ticked");
  setManualStorageEnabledForTests(true);
  try {
    await post("upload-url", { ...book, confirmed_car_ids: [id(72)] });
    assertEquals((await post("upload-url", { ...book, confirmed_car_ids: [id(75)] })).body.code, "CAR_VERSIONS", "a Serena is no version of the Note");
  } finally {
    setManualStorageEnabledForTests(null);
  }
  const [row] = inserted;
  assertEquals([inserted.length, row.make, row.model, row.powertrain, row.engine_codes, row.year_from, row.year_to, row.platform_id], [1, "Nissan", "Note", "hev", ["N72"], 2016, 2020, M910]);
});
