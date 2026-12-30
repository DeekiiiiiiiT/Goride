import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { btn, expect, isPhone, lit, person, PLUG_KEY, resetToken, sBtn, sheet, sql, store, test, toast, type Person } from "./partnersCheckHelpers";
import { askPlug, go, look, staff, title } from "./plugAdminHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** Overview, People, Holds, Wanted and Health (docs/plans/plug-admin.md §10). The server's side: scripts/plug-admin-people-checks.mjs. */
async function customer(name = `Andre ${randomUUID().slice(0, 6)}`): Promise<Person> {
  const p = await person(name); const r = await fetch(`${TESTCOPY_API}/functions/v1/explorer/join`, { method: "POST", headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json" }, body: "{}" }); if (!r.ok) throw new Error(await r.text()); return p;
}
const HEALTHY = { emails: { state: "fine", since: null, count: 0 }, alerts: { state: "fine", since: null, count: 0 }, scans: { state: "fine", used: 86, most: 500 }, problems: 0, jobs: ["partners-morning-list", "partners-morning-email", "partners-morning-push", "partners-hold-asks", "plug-daily-alerts", "partners-closing-notice", "partners-photo-clean-up", "partners-clean-up", "partners-old-businesses", "plug-paper-reads-clean"].map((job) => ({ job, state: "fine", lastAt: new Date().toISOString(), since: null })) };
const give = (page: Page, path: string, json: unknown) => page.route(new RegExp(`plug-admin/${path}(\\?|$)`), (r) => r.fulfill({ json: json as object }));
const row = (page: Page, name: string) => page.getByTestId("person").filter({ hasText: name });
/** Roam Plug itself, signed in as this person. */
async function plug(page: Page, who: Person, path: string, before: Record<string, string> = {}) {
  await page.goto("/#/signin"); await page.evaluate(([k, s, more]) => { localStorage.setItem(k, s); for (const [a, b] of Object.entries(JSON.parse(more))) localStorage.setItem(a, b as string); }, [PLUG_KEY, JSON.stringify(who.session), JSON.stringify(before)]); await page.goto(`/#${path}`); await page.reload();
}
const wants = (n: number, partId: string | null, words: string, variant: string | null, ago = "1 hour") => sql(`insert into places.demand_search (query, part_id, variant_id, created_at) select ${lit(words)}, ${partId ? lit(partId) : "null"}, ${variant ? lit(variant) : "null"}, now() - interval ${lit(ago)} from generate_series(1, ${n})`);

test("people: list, search, suspended ones, back and forward (6, 8)", async ({ page }) => {
  const x = await customer(); const p = await staff("support"); await go(page, p, "/people"); await title(page, "People"); await expect(page.getByTestId("person").first()).toBeVisible(); await look(page, "p1-list");
  if (isPhone(page)) await btn(page, "Search").click(); const box = page.getByRole("searchbox", { name: "Name or email" }); await box.fill("an"); await expect(page.getByText("Type 3 letters or more")).toBeVisible(); await look(page, "p1-short"); await box.fill(x.name.toUpperCase()); await expect(page.getByTestId("person")).toHaveCount(1); await look(page, "p1-found");
  await expect.poll(() => sql(`select count(*) from platform.admin_audit_log where actor_id = ${lit(p.id)} and action = 'person_search'`)).toBe("1"); await btn(page, /^Suspended/).click(); await expect(page.getByText("No match")).toBeVisible(); await look(page, "p1-none"); await btn(page, /^All/).click(); await row(page, x.name).getByRole("link").click(); await title(page, x.name); await page.goBack(); await expect(box).toHaveValue(x.name.toUpperCase()); await expect(page.getByTestId("person")).toHaveCount(1); await btn(page, "Clear").click(); await expect(page.getByTestId("person").nth(1)).toBeVisible();
});

test("people: show more, and nobody suspended", async ({ page }) => {
  const one = (i: number) => ({ id: randomUUID(), name: `Person ${i}`, email: i ? `p${i}@example.com` : null, joinedAt: new Date().toISOString(), lastIn: i % 2 ? new Date().toISOString() : null, state: i === 2 ? "suspended" : "active" }); const counts = { all: 4, active: 4, suspended: 0 };
  await page.route(/plug-admin\/people(\?|$)/, (r) => { const u = new URL(r.request().url()).searchParams; return r.fulfill({ json: u.get("state") === "suspended" ? { people: [], next: null, counts } : u.get("beforeId") ? { people: [one(3)], next: null, counts } : { people: [one(0), one(1), one(2)], next: { beforeAt: "2026-12-01 10:00:00+00", beforeId: randomUUID() }, counts } }); });
  await go(page, await staff("viewer"), "/people"); await expect(page.getByTestId("person")).toHaveCount(3); await look(page, "p1-more"); await btn(page, "Show more").click(); await expect(page.getByTestId("person")).toHaveCount(4); await expect(btn(page, "Show more")).toHaveCount(0); await btn(page, /^Suspended/).click(); await expect(page.getByText("Nobody is suspended")).toBeVisible();
});

test("one person: suspend with a reason, what they see, reopen (6)", async ({ page }) => {
  test.setTimeout(90_000); const x = await customer(); const s = await store(); sql(`insert into partners.member (business_id, user_id, role, created_by) values (${lit(s.id)}, ${lit(x.id)}, 'staff', ${lit(s.owner.id)}); insert into explorer.place_report (id, user_id, place_id, what, status) select gen_random_uuid(), ${lit(x.id)}, id, 'closed', 'used' from places.place where status = 'verified' limit 1`);
  const p = await staff("support"); await go(page, p, `/people/${x.id}`); await title(page, x.name); await expect(page.getByText(x.email)).toBeVisible(); await expect(page.getByRole("region", { name: "What they sent" })).toContainText("1Reports"); await look(page, "p2-person");
  await btn(page, "Suspend").click(); await sBtn(page, "Suspend").click(); await expect(sheet(page).getByText("Pick a reason.")).toBeVisible(); await look(page, "p3-suspend"); await page.goBack(); await expect(sheet(page)).toHaveCount(0); await btn(page, "Suspend").click(); await sheet(page).getByText("Fake places").click(); await sBtn(page, "Suspend").click(); await toast(page, "Suspended"); await expect(page.locator(".tag", { hasText: "Suspended" })).toBeVisible(); await expect(page.getByText("Fake places")).toBeVisible(); await look(page, "p2-suspended");
  // Roam Plug: told on Me, a fill that waited says why, and the pages still open.
  const fill = { id: randomUUID(), path: "/fuel-logs", at: new Date().toISOString(), body: { vehicleId: randomUUID(), clientId: randomUUID(), odometer: 1000, amount: 5000, litres: 20, grade: "87", filledAt: new Date().toISOString() } };
  await plug(page, x, "/me", { "roam-plug-offline": JSON.stringify([fill]) }); await expect(page.getByText("Your account is suspended")).toBeVisible(); await expect(page.getByText("Fake places. You can look around, but not save or send.")).toBeVisible(); await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("roam-plug-offline") ?? "[]")[0]?.refused ?? "")).toContain("fake places"); await look(page, "p4-plug-me"); await btn(page, "Ask support").click(); await expect(page).toHaveURL(/#\/me\/support/); await page.goto("/#/nearby"); await expect(page.getByText(/went wrong/i)).toHaveCount(0);
  await page.goto(`/admin/people?state=suspended&q=${encodeURIComponent(x.name)}`); await expect(page.getByTestId("person")).toHaveCount(1); await page.goto(`/admin/people/${x.id}`); await btn(page, "Reopen").click(); await look(page, "p3-reopen"); await sBtn(page, "Reopen").click(); await toast(page, "Open again"); await expect(btn(page, "Suspend")).toBeVisible(); await plug(page, x, "/me"); await expect(page.getByRole("button", { name: /Saved/ }).first()).toBeVisible(); await expect(page.getByText("Your account is suspended")).toHaveCount(0);
  await page.goto("/admin/log?kind=person"); await expect(page.getByTestId("act").filter({ hasText: x.name }).filter({ hasText: "suspended a person" })).toContainText("Fake places"); await look(page, "p5-log");
});

test("one person: someone else was first; staff; a viewer; not there", async ({ page }) => {
  const x = await customer(); const a = await staff("support"), b = await staff("owner"); await fetch(`${TESTCOPY_API}/functions/v1/explorer/join`, { method: "POST", headers: { Authorization: `Bearer ${b.session.access_token}`, "Content-Type": "application/json" }, body: "{}" });
  await go(page, a, `/people/${x.id}`); await btn(page, "Suspend").click(); await sheet(page).getByText("Rude or harmful").click(); expect((await askPlug(b, "POST", `/people/${x.id}/suspend`, { reason: "asked" })).status).toBe(200); await sBtn(page, "Suspend").click(); await expect(sheet(page).getByRole("alert")).toContainText("already suspended this person"); await look(page, "p3-too-late"); await sBtn(page, "Not now").click(); await expect(btn(page, "Reopen")).toBeVisible();
  await page.goto(`/admin/people/${b.id}`); await expect(page.getByText("Roam staff")).toBeVisible(); await expect(btn(page, "Suspend")).toHaveCount(0); await page.goto(`/admin/people/${randomUUID()}`); await expect(page.getByText("We couldn't find that person.")).toBeVisible(); await look(page, "p2-gone");
  await go(page, await staff("viewer"), `/people/${x.id}`); await title(page, x.name); for (const n of ["Suspend", "Reopen", "More actions"]) await expect(btn(page, n)).toHaveCount(0);
});

test("password email and sign out everywhere (6)", async ({ page }) => {
  const x = await customer(); await go(page, await staff("support"), `/people/${x.id}`); const ask = async (n: string) => { await btn(page, "More actions").click(); await page.getByRole("menuitem", { name: n }).click(); };
  // The test copy sends no email: first the honest answer, then a made-up one that went.
  await ask("Send password email"); await expect(sheet(page)).toContainText(x.email); await look(page, "p3-email"); await sBtn(page, "Send").click(); await expect(sheet(page).getByRole("alert")).toContainText("didn't go out"); await page.route("**/password-email", (r) => r.fulfill({ json: { sent: true } })); await sBtn(page, "Send").click(); await toast(page, "Email sent");
  await ask("Sign out everywhere"); await look(page, "p3-sign-out"); await sBtn(page, "Sign out").click(); await toast(page, "Signed out everywhere"); expect(sql(`select count(*) from auth.sessions where user_id = ${lit(x.id)}`)).toBe("0");
});
test("the link in that email: a new password in any browser, once", async ({ page }) => {
  const x = await customer(); const t = await resetToken(x.email); const word = `New-${randomUUID()}`; await page.goto(`/#reset=${t}`); await page.getByLabel("New password").fill(word); await look(page, "p4-new-password"); await btn(page, "Save password").click(); await expect(page.getByLabel("New password")).toHaveCount(0);
  expect(page.url()).not.toContain(t); expect(sql(`select encrypted_password = extensions.crypt(${lit(word)}, encrypted_password) from auth.users where id = ${lit(x.id)}`)).toBe("t"); await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await page.goto("about:blank"); await page.goto(`/#reset=${t}`); await expect(page.getByText("That link has ended. Ask for a new one")).toBeVisible();
});

test("wanted: how long, one part, its cars, find stock; under 5 stays quiet (16)", async ({ page }) => {
  const [part, name] = sql("select id || '|' || name from public.part_master where catalog_decision = 'confirmed' order by random() limit 1").split("|"); const variant = sql("select id from public.vehicle_catalog limit 1"); const secret = `Marlon ${randomUUID().slice(0, 6)}`; wants(400, part, "x", variant); wants(9, null, secret, variant); wants(3, part, "x", null, "20 days");
  try {
    await go(page, await staff("viewer"), "/wanted"); await title(page, "Wanted"); const r = page.getByTestId("wanted").filter({ hasText: name }).first(); await expect(r).toBeVisible(); await expect(page.locator("main")).not.toContainText(secret); await look(page, "w1-list"); await btn(page, "7 days").click(); await expect(page).toHaveURL(/days=7/); await r.getByRole("link").click(); await title(page, name); await expect(page.getByRole("list", { name: "Each day" }).getByRole("listitem")).toHaveCount(7); await look(page, "w2-days"); await btn(page, "90 days").click(); await expect(page.getByRole("list", { name: "Each week" })).toBeVisible(); await look(page, "w2-weeks"); await btn(page, "Find stock").click(); await title(page, "Find stock"); await page.goBack(); await title(page, name);
  } finally { sql(`delete from places.demand_search where (part_id = ${lit(part)} and query = 'x') or query = ${lit(secret)}`); }
  await give(page, "wanted", { rows: [{ key: "a", name: "Window switch", number: null, maker: null, count: null, cars: [] }], most: null, next: null }); await give(page, "wanted/one", { key: "a", name: "Window switch", number: null, maker: null, count: null, step: "week", times: null, cars: [], other: null }); await page.goto("/admin/wanted"); await expect(page.getByTestId("wanted")).toContainText("Fewer than 5"); await look(page, "w1-few"); await page.getByTestId("wanted").getByRole("link").click(); await expect(page.getByText("A car shows once 5 searches ask for it.")).toBeVisible(); await look(page, "w2-few");
  await page.unrouteAll(); await give(page, "wanted", { rows: [], most: null, next: null }); await page.goto("/admin/wanted"); await expect(page.getByText("Nothing in 30 days")).toBeVisible(); await look(page, "w1-none");
});

test("holds: the numbers, a shop that turned itself off, turn it on", async ({ page }) => {
  const s = await store("approved", `Bay Spares ${randomUUID().slice(0, 5)}`); const item = await s.item({}); const x = await customer(); sql(`insert into partners.hold_ask (business_id, location_id, stock_item_id, user_id, qty, come_on, answer_by, status, ended_why, done_at) select ${lit(s.id)}, ${lit(s.shop)}, ${lit(item)}, ${lit(x.id)}, 1, current_date, now(), 'ended', 'no_answer', now() from generate_series(1, 3); update partners.location set asks_on = false, asks_off_at = now() where id = ${lit(s.shop)}`);
  await go(page, await staff("viewer"), "/holds"); const off = page.getByTestId("off").filter({ hasText: s.name }); await expect(off).toContainText("Missed 3 in a row"); await expect(off.getByRole("button")).toHaveCount(0); await expect(page.locator("main")).not.toContainText(x.name);
  await go(page, await staff("support"), "/holds?days=7"); await expect(page.getByTestId("holds").filter({ hasText: s.name })).toBeVisible(); await look(page, "h1-holds"); await off.getByRole("button").click(); await look(page, "h2-turn-on"); await sBtn(page, "Turn on").click(); await toast(page, "Asking is on"); await expect(off).toHaveCount(0); expect(sql(`select asks_on from partners.location where id = ${lit(s.shop)}`)).toBe("t"); await page.goto(`/admin/businesses/${s.id}/history`); await expect(page.getByText(/turned holds back on/)).toBeVisible();
  await give(page, "holds", { asked: 0, yes: 0, no: 0, missed: 0, allShops: 0, shops: [], off: [] }); await page.goto("/admin/holds"); await expect(page.getByText("Nobody asked in 30 days")).toBeVisible(); await look(page, "h1-none");
});

test("health: all fine, some, not working; and on the first page (17)", async ({ page }) => {
  await go(page, await staff("viewer"), "/health"); await title(page, "Health"); await expect(page.getByTestId("job")).toHaveCount(Number(sql("select jsonb_array_length(explorer.health() -> 'jobs')"))); await look(page, "g1-real"); await give(page, "health", HEALTHY); await page.reload(); await expect(page.getByTestId("stop-emails")).toHaveAttribute("data-light", "ok"); await expect(page.getByTestId("trouble")).toHaveCount(0); await look(page, "g1-fine");
  const since = new Date(Date.now() - 3_600_000).toISOString(); const jobs = HEALTHY.jobs.map((j, i) => (i === 0 ? { ...j, state: "broken", since } : i === 1 ? { ...j, state: "late" } : i === 2 ? { ...j, state: "new", lastAt: null } : j)); const bad = { ...HEALTHY, emails: { state: "broken", since, count: 12 }, alerts: { state: "some", since, count: 2 }, scans: { state: "full", used: 500, most: 500 }, jobs, problems: 4 }; await page.unrouteAll(); await give(page, "health", bad); await page.reload();
  await expect(page.getByTestId("trouble")).toHaveCount(4); await expect(page.getByText("Emails aren't going out")).toBeVisible(); await expect(page.getByTestId("stop-alerts")).toHaveAttribute("data-light", "low"); await look(page, "g1-bad"); await page.unrouteAll(); await give(page, "health", { ...HEALTHY, jobs: HEALTHY.jobs.map((j) => ({ ...j, state: "stopped", since })), problems: 1 }); await page.reload(); await expect(page.getByTestId("trouble")).toHaveCount(1); await expect(page.getByText("The daily jobs stopped")).toBeVisible();
});

test("health: paper scans running low is said before they run out", async ({ page }) => {
  await go(page, await staff("viewer"), "/health"); await title(page, "Health"); await give(page, "health", { ...HEALTHY, scans: { state: "near", used: 1100, most: 1500 } }); await page.reload();
  await expect(page.getByTestId("stop-scans")).toHaveAttribute("data-light", "low"); await expect(page.getByText(/running low/).first()).toBeVisible(); await look(page, "g1-near");
});

test("overview: the board, needs you, most wanted, and everything opens (17)", async ({ page }) => {
  await store("waiting"); await go(page, await staff("viewer")); await title(page, "Overview"); await expect(page.getByTestId("stop-people")).toContainText(/\d/); await expect(page.getByTestId("stop-businesses")).toHaveAttribute("data-light", "low"); await look(page, "o1-real");
  const wanted = [["Brake pads", 41], ["Oil filter", 28], ["Fuel pump", null]].map(([name, count]) => ({ key: String(name), name, number: null, maker: null, count, cars: [] })); const base = { people: 1284, newPeople: 38, businesses: 12, inStock: 8420, wanted }; await give(page, "overview", { ...base, health: { ...HEALTHY, emails: { state: "broken", since: new Date().toISOString(), count: 2 }, problems: 1 } }); await give(page, "needs", { businesses: 3, shops: 2, photos: 14, unlinked: 23, health: 1 }); await page.reload();
  await expect(page.getByRole("region", { name: "Needs you" }).getByRole("listitem")).toHaveCount(5); await expect(page.getByRole("region", { name: "Needs you" })).toContainText("Emails aren't going out"); await expect(page.getByTestId("stop-health")).toHaveAttribute("data-light", "out"); await look(page, "o1-busy"); await page.getByTestId("stop-health").getByRole("link").click(); await title(page, "Health"); await page.goBack(); await page.getByRole("region", { name: "Most wanted" }).getByRole("link").first().click(); await expect(page).toHaveURL(/wanted\/one\?key=Brake/); await page.goBack();
  await page.unrouteAll(); await give(page, "overview", { ...base, people: 0, wanted: [], health: HEALTHY }); await give(page, "needs", { businesses: 0, shops: 0, photos: 0, unlinked: 0, health: 0 }); await page.reload(); await expect(page.getByText("All clear")).toBeVisible(); await look(page, "o1-clear");
});

test("the search at the top finds people, and the menu goes everywhere", async ({ page }) => {
  const x = await customer(); await go(page, await staff("support"), "/log"); await title(page, "Log");
  if (!isPhone(page)) { const box = page.getByRole("searchbox", { name: "Search people, businesses and parts" }); await box.fill(x.name); await expect(page.getByRole("search").getByRole("link", { name: new RegExp(x.name) })).toHaveCount(2); await look(page, "b-search-people"); await box.press("Enter"); await title(page, x.name); }
  else await page.goto("/admin");
  const nav = page.getByRole("navigation", { name: "Menu" }); for (const n of ["Overview", "People", "Businesses", "Wanted"]) { await nav.getByRole("link", { name: n }).click(); await title(page, n); await expect(nav.getByRole("link", { name: n })).toHaveAttribute("aria-current", "page"); }
  for (const n of ["Find stock", "Not linked", "Holds", "Health", "Log", "Staff"]) { if (isPhone(page)) { await page.goto("/admin/more"); await page.getByRole("main").getByRole("link", { name: n }).click(); await title(page, n); await btn(page, "Back").click(); await title(page, "More"); } else { await nav.getByRole("link", { name: n }).click(); await title(page, n); } }
});

for (const half of [0, 1]) test(`every page: loading, couldn't load, refresh, sizes, second part ${half + 1} (24)`, async ({ page }) => {
  const x = await customer("Bartholomew Featherstonehaugh-Montgomery"); await go(page, await staff("owner"), "/people");
  for (const [path, h, api] of ([["", "Overview", "overview"], ["/people", "People", "people"], [`/people/${x.id}`, x.name, `people/${x.id}`], ["/holds", "Holds", "holds"], ["/wanted", "Wanted", "wanted"], ["/health", "Health", "health"]] as const).filter((_x, i) => i % 2 === half)) {
    const id = path.replace(/\/[0-9a-f-]{36}/, "-one").replace(/\W+/g, "-") || "-first"; await page.goto(`/admin${path}`); await title(page, h); await look(page, `t${id}`); let hold = true; const re = new RegExp(`plug-admin/${api}(\\?|$)`);
    await page.route(re, async (r) => { if (hold) await new Promise((f) => { setTimeout(f, 900); }); await r.fulfill({ status: 500, json: { error: "x" } }).catch(() => undefined); }); await page.reload(); await expect(page.getByRole("status", { name: "Loading" }).first()).toBeVisible(); hold = false; await expect(btn(page, "Try again")).toBeVisible({ timeout: 15_000 }); await look(page, `t${id}-failed`); await page.unroute(re); await btn(page, "Try again").click(); await expect(btn(page, "Try again")).toHaveCount(0, { timeout: 10_000 });
  }
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
