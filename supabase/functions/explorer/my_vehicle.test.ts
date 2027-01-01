import { tellCarsReady } from "./car_ready.ts";
import { assertEquals } from "jsr:@std/assert@1";
import { addMonths, planFor, serviceWords, toTell } from "./service_plan.ts";
import { oneCar, otherPaper, readFields, standInRead } from "./vehicle_papers.ts";
import { Hono } from "npm:hono@4.3.11";
import { AiAllowanceError } from "../_fleet-server/ai_blocked.ts";
import { paperWords, phoneDay, readCost, readingFits, readPaper, readService, registerMyVehicle } from "./my_vehicle.ts";

/** A whole picture, one dot big. */
const DOT = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const oil = { code: "oil", name: "Engine oil", km: 5000, months: 6 }, plugs = { code: "spark_plugs", name: "Spark plugs", km: 100000, months: null };
Deno.test("a car's plan: never logged goes to the next round number, logged goes from there", () => {
  const start = { km: 48210, on: "2026-12-25" };
  const a = planFor([plugs, oil, { code: "x", name: "As needed", km: null, months: null }], [], start, 48210, "2026-12-25");
  assertEquals(a.map((i) => [i.code, i.dueKm, i.dueOn, i.leftKm, i.state]), [["oil", 50000, "2027-06-25", 1790, "ok"], ["spark_plugs", 100000, null, 51790, "ok"]]);
  const b = planFor([oil], [{ jobs: ["oil", "air"], on: "2027-01-10", km: 49000 }, { jobs: ["oil"], on: "2026-12-30", km: 48500 }], start, 53600, "2027-02-01")[0];
  assertEquals([b.lastOn, b.lastKm, b.dueKm, b.leftKm, b.state], ["2027-01-10", 49000, 54000, 400, "soon"]);
  assertEquals(planFor([oil], [], start, 50216, "2027-01-01")[0].state, "late");
  assertEquals(planFor([oil], [{ jobs: ["oil"], on: "2027-01-10", km: null }], start, 60000, "2027-01-11")[0].dueKm, null);
  const guess = planFor([oil], [{ jobs: ["oil"], on: "2027-01-10", km: null, about: 59000 }], start, 60000, "2027-01-11")[0];
  assertEquals([guess.dueKm, guess.lastKm], [59000 + oil.km!, null]);
  assertEquals(addMonths("2026-08-31", 6), "2027-02-28");
});
Deno.test("each due point is told once when near and once when late", () => {
  const near = planFor([oil], [], { km: 48210, on: "2026-12-25" }, 49600, "2027-01-01"), one = toTell(near, {});
  assertEquals([one.items.length, toTell(near, one.told).items.length], [1, 0]);
  assertEquals(toTell(planFor([oil], [], { km: 48210, on: "2026-12-25" }, 50001, "2027-01-01"), one.told).items.length, 1);
  assertEquals(serviceWords([{ ...near[0] }, { ...near[0], name: "Oil filter" }, { ...near[0], name: "Tyres" }]), { title: "Service due soon", body: "Engine oil, Oil filter and 1 more" });
});
Deno.test("what a scan becomes, and which paper it was", () => {
  const raw = { plate: "1234 ab", make: "TOYOTA", model: "ROOMY", year: 2020, colorAsWritten: "WHITE", chassis: "m900a-0412207", expiryDate: "2027-08-06", certificateNumber: "C1", ownerName: "never", trn: "never" };
  const r = readFields(raw);
  assertEquals(r.fields, { plate: "1234 AB", make: "Toyota", model: "Roomy", year: "2020", color: "White", chassis: "M900A-0412207", ends: "2027-08-06" });
  assertEquals([r.check, JSON.stringify(r).includes("never")], [[], false]);
  assertEquals(readFields({ make: "BMW", model: "CR-V", chassis: "M90" }, ["expiryDate"]).check, ["plate", "year", "ends", "chassis"]);
  assertEquals(["1,797 CC", 1797, "0", "", null, "1.8L"].map((cc) => readFields({ cc }).cc), [1797, 1797, null, null, null, null]);
  assertEquals(readFields({ seating: "5 SEATS", bodyAsWritten: "STATION WAGON", issueDate: "2026-08-07", certificateNumber: "c1", mvid: "m1", address: "never" }).more, { seats: 5, body: "Station Wagon", issued: "2026-08-07", certificate: "C1", control: "", mvid: "M1", la: "" });
  assertEquals([otherPaper("registration", raw), otherPaper("fitness", raw), otherPaper("fitness", { mvid: "1" }), otherPaper("fitness", {})], ["fitness", null, "registration", null]);
});
Deno.test("both papers make one car, or say why not", () => {
  const f = { plate: "1234 AB", make: "Toyota", model: "Roomy", year: "2020", color: "White", chassis: "M900A-0412207", ends: "2027-08-06" };
  const a = { typed: null, read: { fields: f } }, b = { typed: {}, read: { fields: { ...f, color: "", ends: "2027-02-27", chassis: "M900A0412207" }, engine: "1KR", cc: 996 } };
  const car = oneCar(a, b, 2026);
  assertEquals("make" in car && [car.fitness_ends, car.registration_ends, car.color, car.engine, car.cc], ["2027-08-06", "2027-02-27", "White", "1KR", 996]);
  const size = (x: number | null, y: number | null) => { const got = oneCar({ typed: null, read: { fields: f, cc: x } }, { typed: {}, read: { ...b.read, cc: y } }, 2026); return "make" in got && got.cc; };
  assertEquals([size(1498, 1298), size(1498, 1496), size(1498, null), size(null, null)], [null, 1496, 1498, null]);
  assertEquals(oneCar(a, { typed: { chassis: "NZE161-1" }, read: b.read }, 2026), { error: "These are for two different cars", code: "two_cars" });
  // What was read and what was typed are told apart, and spacing alone is not typing.
  const how = (typed: unknown) => { const got = oneCar(a, { typed, read: b.read }, 2026); return "make" in got && [got.source.chassis, got.source.plate, got.source.registration_ends]; };
  assertEquals([how(null), how({ chassis: "m900a 0412207", plate: "1234ab" }), how({ plate: "9 ZZ", ends: "2027-03-31" })], [["read", "read", "read"], ["read", "read", "read"], ["read", "typed", "typed"]]);
  const wrong = { chassis: "M900A-0412208" }, typed = oneCar({ typed: wrong, read: a.read }, { typed: wrong, read: b.read }, 2026);
  assertEquals("make" in typed && typed.source.chassis, "typed");
  // Two plates: both are shown, and the person says which.
  const two = { typed: { plate: "5821 KX" }, read: b.read }, on = (which?: "fitness") => { const got = oneCar(a, two, 2026, which); return "make" in got && [got.plate, got.plates]; };
  const both = { fitness: "1234 AB", registration: "5821 KX" };
  assertEquals([on(), on("fitness"), "make" in car && car.plates], [["5821 KX", both], ["1234 AB", both], null]);
  assertEquals(oneCar({ typed: { ends: "2027-13-40" }, read: { fields: f } }, b, 2026), { error: "Say when the fitness ends" });
  assertEquals(oneCar(a, { typed: { year: "1890" }, read: b.read }, 2026), { error: "Check the year" });
});
Deno.test("what is sent is checked", () => {
  const day = "2026-12-25";
  assertEquals(readService({ jobs: ["oil", "oil", "tires"], doneOn: day, odometer: "48,210", cost: "" }, day), "Check the odometer");
  assertEquals(readService({ jobs: ["oil", "oil"], doneOn: day, odometer: 48210, cost: 0, doneBy: "me", shop: "x" }, day), { jobs: ["oil"], name: null, odometer: 48210, done_on: day, done_by: "me", shop: null, cost: 0 });
  assertEquals([readService({ doneOn: day }, day), readService({ jobs: ["oil"], doneOn: "2026-12-26" }, day), readService({ jobs: ["oil"], doneOn: day, cost: -1 }, day)], ["Choose what was done", "Check the date", "Check the cost"]);
  assertEquals(readPaper({ kind: "fitness", dueOn: day, remindDays: [0, 30, 30, 5] }), { kind: "fitness", label: null, due_on: day, remind_days: [30, 0] });
  assertEquals([readPaper({ kind: "other", dueOn: day }), readPaper({ kind: "licence" }), readPaper({ kind: "service", dueOn: day })], ["Say what it's called", "Say when it ends", "Choose which paper"]);
  assertEquals([readingFits(5, 10, null), readingFits(15, 10, 12), readingFits(11, 10, 12)], ["That's less than your last one, 10 km", "That's more than the one after it, 12 km", null]);
  assertEquals([paperWords({ kind: "fitness", label: null, due_on: "2027-01-01" }, day).title, paperWords({ kind: "other", label: "Badge", due_on: day }, day).title, paperWords({ kind: "licence", label: null, due_on: "2026-12-24" }, day).title], ["Your fitness ends in 7 days", "Badge ends today", "Your driver's licence has ended"]);
});
Deno.test("a cost besides fuel and services is checked", () => {
  const ok = { kind: "part", name: " Front  pads ", place: "Hilltop", paidOn: "2027-01-01", amount: "3800.456" }, day = "2027-01-01";
  assertEquals(readCost(ok, day), { kind: "part", name: "Front pads", place: "Hilltop", paid_on: "2027-01-01", amount: 3800.46 });
  assertEquals(readCost({ kind: "wash", paidOn: day, amount: 800 }, day), { kind: "wash", name: null, place: null, paid_on: day, amount: 800 });
  assertEquals([{ kind: "fuel" }, { name: " " }, { kind: "other", name: "" }, { paidOn: "2027-01-02" }, { paidOn: "soon" }, { amount: 0 }, { amount: "x" }, { amount: -5 }, { amount: 1e9 }].map((x) => readCost({ ...ok, ...x }, day)),
    ["Choose what it was", "Say what it was", "Say what it was", "Check the date", "Check the date", "Check what you paid", "Check what you paid", "Check what you paid", "Check what you paid"]);
});
Deno.test("the pretend reader only reads what was written for it", () => {
  assertEquals([standInRead(new TextEncoder().encode('xxROAMPAPER{"plate":"1"}')), standInRead(new Uint8Array([1, 2]))], [{ plate: "1" }, {}]);
});

Deno.test("a used-up photo share says so, and gives the scan back", async () => {
  for (const [reason, words] of [["allowance_day", "That's today's photo limit. Try again tomorrow"], ["allowance_month", "That's this month's photo limit. Try again next month"], [null, "Scanning isn't working right now. Come back later and carry on"]] as const) {
    const deleted: unknown[] = [];
    const sb = { schema: () => ({
      rpc: () => Promise.resolve({ data: { id: "scan-1" }, error: null }),
      from: () => ({ delete: () => ({ eq: (_: string, id: unknown) => Promise.resolve(void deleted.push(id)) }) }),
    }) };
    const app = new Hono();
    // deno-lint-ignore no-explicit-any
    registerMyVehicle(app as any, {
      admin: () => sb, who: () => Promise.resolve({ id: "u1" }), hit: () => Promise.resolve(true), profile: () => Promise.resolve(), open: () => Promise.resolve(true),
      reader: () => ({
        assertUserRateLimit: () => Promise.resolve(null), assertOrgRateLimit: () => Promise.resolve(null), now: () => new Date(), loadSettings: () => Promise.resolve({}),
        callReader: () => Promise.reject(reason ? new AiAllowanceError("gemini", reason, null) : new Error("down")),
      }),
    // deno-lint-ignore no-explicit-any
    } as any);
    const form = new FormData();
    form.append("paper", "fitness"); form.append("file", new File([DOT], "paper.png", { type: "image/png" }));
    const res = await app.request("/vehicle-papers/read", { method: "POST", body: form });
    assertEquals([res.status, await res.json(), deleted], reason ? [429, { error: words, code: "limit" }, ["scan-1"]] : [503, { error: words, code: "down" }, []]);
  }
});

Deno.test("papers aren't read when Roam Plug's own money for photos is used up", async () => {
  let started = 0; const app = new Hono();
  registerMyVehicle(app, { admin: () => ({ schema: () => ({ rpc: () => { started += 1; return Promise.resolve({ data: { id: "s" }, error: null }); } }) }), who: () => Promise.resolve({ id: "u1" }), profile: () => Promise.resolve(), open: () => Promise.resolve(false) } as never);
  const form = new FormData(); form.append("paper", "fitness"); form.append("file", new File([DOT], "p.png", { type: "image/png" }));
  const res = await app.request("/vehicle-papers/read", { method: "POST", body: form });
  assertEquals([res.status, (await res.json()).code, started], [429, "limit", 0]);
});

Deno.test("a paper reminder is marked after it's sent, never before", async () => {
  const due = [{ id: "a", user_id: "u1", kind: "fitness", label: null, due_on: "2027-01-06", day: 7 }, { id: "b", user_id: "u2", kind: "licence", label: null, due_on: "2027-01-06", day: 7 }];
  const steps: unknown[] = [], app = new Hono(), page = { select: () => page, is: () => page, not: () => page, gt: () => page, order: () => page, limit: () => Promise.resolve({ data: [], error: null }) } as Record<string, unknown>;
  const rpc = (fn: string, args: Record<string, unknown>) => { if (fn === "mark_paper_told") steps.push(["marked", args]); return Promise.resolve({ data: fn === "morning_people" && args.p_kind === "papers" ? due : [], error: null }); };
  registerMyVehicle(app, { admin: () => ({ schema: () => ({ rpc, from: () => page }) }), cron: () => Promise.resolve({ ok: true }), photo: { on: () => false }, now: () => new Date("2026-12-30T13:10:00Z"), tell: (_: unknown, user: string, title: string, __: string, about: { once?: string }) => { steps.push(["told", user, title, about.once]); return user === "u2" ? Promise.reject(new Error("no phone")) : Promise.resolve(); } } as never);
  const res = await app.request("/jobs/daily-alerts", { method: "POST" });
  assertEquals(await res.json(), { papers: 1, vehicles: 0, fuel: 0, ready: 0, labels: 0, failed: 1 });
  assertEquals(steps, [["told", "u1", "Your fitness ends in 7 days", "papers:a:2027-01-06:7"], ["marked", { p_id: "a", p_due_on: "2027-01-06", p_day: 7 }], ["told", "u2", "Your driver's licence ends in 7 days", "papers:b:2027-01-06:7"]]);
});

Deno.test("the phone's own day counts, within a day of ours", () => {
  // 8 in the evening in Jamaica is already tomorrow on the server.
  assertEquals(phoneDay("2026-12-25", "2026-12-26"), "2026-12-25");
  assertEquals(phoneDay("2026-12-27", "2026-12-26"), "2026-12-27");
  assertEquals([undefined, "", "soon", "2026-12-24", "2027-01-01"].map((said) => phoneDay(said, "2026-12-26")), Array(5).fill("2026-12-26"));
});
Deno.test("your car is ready: told once, marked after, and one that fails is tried again tomorrow", async () => {
  const steps: unknown[] = [], waiting = [{ waiting: "w1", user_id: "u1", vehicle_id: "v1", name: "Toyota Roomy" }, { waiting: "w2", user_id: "u2", vehicle_id: "v2", name: "Honda Fit" }];
  const sb = { schema: () => ({ rpc: () => Promise.resolve({ data: waiting, error: null }), from: () => ({ update: () => ({ eq: (_: string, id: string) => { steps.push(["marked", id]); return Promise.resolve({ error: null }); } }) }) }) };
  const tell = (_: unknown, user: string, title: string, body: string, about: { once?: string; asked?: true; link: string }) => { steps.push([user, title, body, about.once, about.asked, about.link]); return user === "u2" ? Promise.reject(new Error("no phone")) : Promise.resolve(); };
  assertEquals(await tellCarsReady(sb as never, tell as never), { told: 1, failed: 1 });
  assertEquals(steps, [["u1", "Your car is ready", "Your Toyota Roomy is set up. See its service plan.", "car-ready:w1", true, "/garage/plan"], ["marked", "w1"], ["u2", "Your car is ready", "Your Honda Fit is set up. See its service plan.", "car-ready:w2", true, "/garage/plan"]]);
});

Deno.test("the next service is the one that comes round first, not the one furthest through its interval", () => {
  const start = { km: 121000, on: "2026-12-30" }, rule = (code: string, km: number, months: number) => ({ code, name: code, km, months });
  const plan = planFor([rule("coolant", 100000, 60), rule("air", 10000, 6), rule("oil", 5000, 3), rule("brake_fluid", 40000, 24)], [], start, 121000, "2026-12-30");
  assertEquals(plan.map((p) => p.code), ["oil", "air", "brake_fluid", "coolant"]);
  assertEquals([plan[0].dueKm, plan[0].leftKm], [125000, 4000]);
});
