import { assertEquals } from "jsr:@std/assert";
import { Hono } from "npm:hono@4.3.11";
import { coverageByParish, registerPlacesReview, reviewNote } from "./places_review_admin.ts";

type Rec = Record<string, unknown>;

/** A tiny in-memory database: enough of the query builder for the review routes. */
function fakeDb(tables: Record<string, Rec[]>) {
  const calls: Rec[] = [];
  const from = (name: string) => {
    let rows = tables[name] ||= [];
    let change: ((row: Rec) => void) | null = null, gone = false;
    const settle = () => {
      if (change) rows.forEach(change);
      if (gone) tables[name] = tables[name].filter((row) => !rows.includes(row));
      return { data: rows.map((row) => ({ ...row })), error: null };
    };
    const q: Rec = {
      select: () => q, order: () => q, limit: () => q,
      eq: (key: string, value: unknown) => { rows = rows.filter((row) => row[key] === value); return q; },
      in: (key: string, values: unknown[]) => { rows = rows.filter((row) => values.includes(row[key])); return q; },
      update: (patch: Rec) => { change = (row) => Object.assign(row, patch); return q; },
      delete: () => { gone = true; return q; },
      insert: (row: Rec) => { tables[name].push(row); rows = []; return q; },
      maybeSingle: () => { const out = settle(); return Promise.resolve({ data: out.data[0] || null, error: null }); },
      then: (done: (value: unknown) => void) => done(settle()),
    };
    return q;
  };
  return { calls, sb: { schema: () => ({ from, rpc: (fn: string, args?: Rec) => { calls.push({ fn, ...args }); return Promise.resolve({ data: null, error: null }); } }) } };
}

function setup(tables: Record<string, Rec[]>, options: { missing?: string[]; right?: boolean; notify?: () => Promise<void> } = {}) {
  const db = fakeDb(tables);
  const told: string[] = [];
  const app = new Hono();
  registerPlacesReview(app, {
    // deno-lint-ignore no-explicit-any
    admin: () => db.sb as any,
    can: (c, right) => Promise.resolve(options.right === false && right === "stations.verify" ? c.json({ error: "Your role can't do this." }, 403) : { id: "me", email: "", role: "platform_owner" }),
    verify: (_sb, id) => { if (!options.missing?.length) tables.place.find((row) => row.id === id)!.status = "verified"; return Promise.resolve(options.missing || []); },
    photoUrl: () => Promise.resolve("https://photo"),
    sharePhoto: (path) => Promise.resolve(`plug/stands/${path}`),
    notify: options.notify || ((_sb, _user, title) => { told.push(title); return Promise.resolve(); }),
  });
  const decide = (id: string, body: Rec) => app.request(`/admin/places/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify(body) });
  return { app, db, told, decide };
}
const tables = () => ({
  place: [
    { id: "a", name: "Old name", place_type: "beach", status: "pending", pin_state: "unchecked" }, { id: "b", name: "Found", place_type: "gas_station", status: "learnt", pin_state: "unchecked", lat: 18, lng: -77, created_at: "2026-12-20" },
    { id: "live", name: "Live", place_type: "beach", status: "verified", pin_state: "confirmed" },
  ] as Rec[],
  place_list_row: [{ id: "a", name: "Old name" }] as Rec[],
  place_change_proposal: [
    { id: "1", place_id: "a", kind: "new", payload: { name: "Old name", photoPath: "x" }, status: "pending", created_at: "2026-12-21" }, { id: "2", place_id: "live", kind: "facility_add", payload: { facility_type: "atm" }, status: "pending", created_at: "2026-12-22" },
    { id: "3", place_id: "live", kind: "closed", payload: {}, status: "pending", created_at: "2026-12-23" },
  ] as Rec[],
  place_evidence: [{ place_id: "b", user_hash: "u1", lat: 18, lng: -77, accuracy_m: 9 }, { place_id: "b", user_hash: "u1", lat: 18, lng: -77, accuracy_m: 4 }] as Rec[],
  place_facility: [] as Rec[],
  pin_receipt: [{ user_id: "sender", place_id: "a" }, { user_id: "sender", place_id: "live" }] as Rec[],
});

Deno.test("review lists suggestions and places the apps found, and names nobody", async () => {
  const { app } = setup(tables());
  const text = await (await app.request("/admin/places")).text();
  const items = JSON.parse(text).items as Rec[];
  assertEquals(items.map((item) => item.id), ["place:b", "1", "2", "3"]);
  assertEquals([items[0].kind, items[0].distinct_users, items[0].best_accuracy_m], ["learnt", 1, 4]);
  assertEquals((items[1].payload as Rec).photoUrl, "https://photo");
  assertEquals(/user_hash|u1|photoPath/.test(text), false);
});

Deno.test("approve saves the name, type and pin, and tells the sender", async () => {
  const data = tables();
  const { decide, told } = setup(data);
  assertEquals((await decide("1", { action: "approve", name: "New name", placeType: "park" })).status, 200);
  assertEquals([data.place[0].name, data.place[0].place_type, data.place[0].pin_state, data.place[0].status], ["New name", "park", "confirmed", "verified"]);
  assertEquals(data.place_change_proposal[0].status, "approved");
  assertEquals(told, ["Place approved"]);
  assertEquals((await decide("1", { action: "approve" })).status, 404);
});

Deno.test("approve that isn't ready changes nothing and keeps the item", async () => {
  const data = tables();
  const { decide } = setup(data, { missing: ["phone"] });
  const answer = await decide("1", { action: "approve", name: "New name", placeType: "park" });
  assertEquals([answer.status, (await answer.json()).missing], [400, ["phone"]]);
  assertEquals([data.place[0].name, data.place[0].place_type, data.place[0].pin_state], ["Old name", "beach", "unchecked"]);
  assertEquals(data.place_change_proposal[0].status, "pending");
});

Deno.test("a found place can be approved, rejected or joined, once", async () => {
  const data = tables();
  assertEquals((await setup(data).decide("place:b", { action: "approve" })).status, 200);
  assertEquals((await setup(data).decide("place:b", { action: "reject" })).status, 404);
  assertEquals(data.place[1].status, "verified");
  const other = tables();
  const joined = setup(other);
  assertEquals((await joined.decide("place:b", { action: "merge" })).status, 400);
  assertEquals((await joined.decide("place:b", { action: "merge", intoId: "live" })).status, 200);
  assertEquals([joined.db.calls[0].fn, joined.db.calls[0].p_keep, joined.db.calls[0].p_drop], ["merge_place", "live", "b"]);
});

Deno.test("a facility change adds it once; rejecting never touches the live place", async () => {
  const data = tables();
  const { decide, told } = setup(data);
  assertEquals((await decide("2", { action: "merge", intoId: "a" })).status, 400);
  assertEquals((await decide("2", { action: "approve" })).status, 200);
  assertEquals(data.place_facility.map((row) => row.facility_type), ["atm"]);
  assertEquals(told, ["Suggestion used"]);
  assertEquals((await decide("3", { action: "approve" })).status, 400);
  assertEquals((await decide("3", { action: "reject" })).status, 200);
  assertEquals(data.place[2].status, "verified");
});

Deno.test("needs the verify right, and a message that can't be sent is not an error", async () => {
  assertEquals((await setup(tables(), { right: false }).decide("1", { action: "reject" })).status, 403);
  assertEquals((await setup(tables(), { notify: () => Promise.reject(new Error("down")) }).decide("1", { action: "reject" })).status, 200);
  assertEquals((await setup(tables()).decide("1", { action: "explode" })).status, 400);
});

Deno.test("coverage counts by parish and type, most first", () => {
  const row = (parish_name: string, place_type: string, status: string) => ({ parish_name, place_type, type_label: place_type, status });
  const out = coverageByParish([row("Hanover", "beach", "pending"), row("Kingston", "bank", "verified"), row("Kingston", "bank", "pending"), row("Kingston", "bank", "rejected"), { place_type: "bank", status: "verified" }]);
  assertEquals(out.map((one) => [one.parish, one.verified, one.waiting]), [["Kingston", 1, 1], ["Hanover", 0, 1]]);
  assertEquals(reviewNote("reject", "new").title, "Place not added");
});

Deno.test("a stand sent from Roam Plug keeps its photo and note; other places don't change", async () => {
  const sent = (type: string, place: Rec = {}) => ({ place: [{ id: "s", name: "Stand", place_type: type, status: "pending", pin_state: "unchecked", ...place }], place_change_proposal: [{ id: "p", place_id: "s", kind: "new", status: "pending", payload: { note: " By the big tree ", photoPath: "x.jpg" } }] });
  const one = sent("taxi_stand", { attributes: { park: "Main" } });
  assertEquals((await setup(one).decide("p", { action: "approve" })).status, 200);
  assertEquals([(one.place[0] as Rec).address, (one.place[0] as Rec).attributes], ["By the big tree", { park: "Main", photo_key: "plug/stands/x.jpg" }]);
  const has = sent("taxi_stand", { address: "Its own words", attributes: { photo_key: "own" } });
  await setup(has).decide("p", { action: "approve" });
  assertEquals([(has.place[0] as Rec).address, (has.place[0] as Rec).attributes], ["Its own words", { photo_key: "own" }]);
  const beach = sent("beach");
  await setup(beach).decide("p", { action: "approve" });
  assertEquals((beach.place[0] as Rec).address, undefined);
});
