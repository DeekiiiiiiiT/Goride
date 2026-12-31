import { assert, assertEquals } from "jsr:@std/assert@1";
import { buildLook } from "../_shared/vehiclePictures/lookKey.ts";
import { askForPlugPictures, plugCarsWaiting } from "./plug_vehicle_pictures.ts";
import { createMemoryVehiclePictureDb, defaultSettings, defaultTestCatalog, seedReadyLook } from "./vehicle_picture_test_harness.ts";

type Car = { id: string; user_id: string; catalog_variant_id: string | null; color: string | null; removed_at: string | null; picture_id: string | null; picture_look_at: string | null };
const NOW = new Date("2026-12-31T12:00:00Z"), DUE = "2026-12-31T11:59:00Z", TOMORROW = "2027-01-01T12:00:00.000Z";
const car = (id: string, over: Partial<Car> = {}): Car => ({ id, user_id: "person-1", catalog_variant_id: "cat-1", color: "WHITE", removed_at: null, picture_id: null, picture_look_at: DUE, ...over });

/** explorer.user_vehicle, as much of it as this needs. */
function table(cars: Car[], beforeSave?: (id: string) => void) {
  const from = () => {
    let patch: Partial<Car> | null = null; const tests: ((c: Car) => boolean)[] = [];
    const is = (k: string, v: unknown) => { tests.push((c) => c[k as keyof Car] === v); return q; };
    const q = {
      select: () => q, order: () => q, limit: () => q,
      update: (p: Partial<Car>) => { patch = p; return q; },
      lte: (k: string, v: string) => { tests.push((c) => { const at = c[k as keyof Car]; return at != null && at <= v; }); return q; },
      is, eq: is, not: (k: string) => { tests.push((c) => c[k as keyof Car] != null); return q; },
      then: (done: (r: unknown) => unknown) => {
        if (patch && beforeSave) for (const c of cars) beforeSave(c.id);
        const rows = cars.filter((c) => tests.every((t) => t(c)));
        if (patch) for (const c of rows) Object.assign(c, patch);
        return Promise.resolve({ data: rows.map((c) => ({ ...c })), error: null }).then(done);
      },
    };
    return q;
  };
  return { schema: () => ({ from }) } as never;
}
function setup(on = true) {
  const mem = createMemoryVehiclePictureDb();
  mem.catalogs.set("cat-1", defaultTestCatalog());
  return { mem, deps: { now: () => NOW, loadSettings: async () => defaultSettings({ ai_vehicle_pictures: on }), db: mem.db, kickWorker: async () => { throw new Error("it already runs with the worker"); }, geminiBudgetBlocked: async () => false } };
}

Deno.test("a car we already have a picture of gets it at once, and nothing new is made", async () => {
  const { mem, deps } = setup(), look = buildLook(defaultTestCatalog(), "white"), cars = [car("a")];
  if ("error" in look) throw new Error("bad look");
  const ready = seedReadyLook(mem.pictures, look, "org-t");
  assertEquals(await askForPlugPictures(table(cars), deps), 1);
  assertEquals([cars[0].picture_id, cars[0].picture_look_at, mem.pictures.size], [ready.id, null, 1]);
});

Deno.test("two people with the same car cause one picture, and nobody can be read back from it", async () => {
  const { mem, deps } = setup(), cars = [car("a", { user_id: "person-1" }), car("b", { user_id: "person-2" })];
  assertEquals(await askForPlugPictures(table(cars), deps), 2);
  const [made] = [...mem.pictures.values()];
  assertEquals([mem.pictures.size, made.status, cars[0].picture_id, cars[1].picture_id], [1, "queued", made.id, made.id]);
  assert(/^plug:[0-9a-f]{24}$/.test(String(made.queued_by_org)));
});

Deno.test("one person causes three new pictures a day at most; the next is looked for tomorrow", async () => {
  const { mem, deps } = setup();
  const cars = ["WHITE", "RED", "BLUE", "BLACK"].map((color, i) => car(String(i), { color }));
  mem.db.countOrgQueuedToday = async (who) => [...mem.pictures.values()].filter((p) => p.queued_by_org === who).length;
  assertEquals(await askForPlugPictures(table(cars), deps), 3);
  assertEquals([mem.pictures.size, cars[3].picture_id, cars[3].picture_look_at], [3, null, TOMORROW]);
});

Deno.test("not due, removed, no match or no colour: left alone. A colour we don't know, or pictures off: tomorrow", async () => {
  const { mem, deps } = setup(), later = "2026-12-31T13:00:00Z";
  const cars = [car("a", { picture_look_at: later }), car("b", { removed_at: DUE }), car("c", { catalog_variant_id: null }), car("d", { color: null }), car("e", { color: "TARTAN" })];
  assertEquals(await askForPlugPictures(table(cars), deps), 0);
  assertEquals([cars.map((c) => c.picture_look_at), mem.pictures.size], [[later, DUE, DUE, DUE, TOMORROW], 0]);
  const off = setup(false), one = [car("a")];
  assertEquals([await askForPlugPictures(table(one), off.deps), one[0].picture_look_at, off.mem.pictures.size], [0, TOMORROW, 0]);
});

Deno.test("a car whose match changes meanwhile never gets the old car's picture", async () => {
  const { deps } = setup(), cars = [car("a")];
  await askForPlugPictures(table(cars, () => { cars[0].catalog_variant_id = "cat-2"; }), deps);
  assertEquals([cars[0].picture_id, cars[0].picture_look_at], [null, DUE]);
});

Deno.test("Dominion's list says what each car waits for", async () => {
  const row = (over: object) => ({ make: "Toyota", model: "Roomy", color: "white", catalog_id: "cat-1", status: null, cars: 2, ...over });
  const rows = [row({}), row({ catalog_id: "cat-2", cars: 5 }), row({ status: "failed" }), row({ catalog_id: null, make: "Nissan", model: "Lafesta" }), row({ color: "tartan" }), row({ catalog_id: "cat-bare" })];
  const sb = { schema: () => ({ rpc: async () => ({ data: rows, error: null }) }) } as never;
  const got = await plugCarsWaiting(sb, async () => new Map([["cat-1", defaultTestCatalog()], ["cat-2", defaultTestCatalog()], ["cat-bare", { ...defaultTestCatalog(), generation: null }]]));
  assertEquals(got.map((c) => c.why), ["making", "failed", "which_car", "colour", "details"]);
  assertEquals(got[0].cars, 7, "two versions, one line");
  assertEquals(got.find((c) => c.why === "which_car"), { make: "Nissan", model: "Lafesta", color: "white", cars: 2, why: "which_car" });
});
