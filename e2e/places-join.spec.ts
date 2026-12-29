import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { code, lit, person, PLUG_KEY, sql, type Person } from "./partnersCheckHelpers";
import { TESTCOPY_API, TESTCOPY_LOGINS, TESTCOPY_SLOT } from "./testcopySlot";
const ANON = readFileSync(`apps/plug/.env.testcopy${TESTCOPY_SLOT === "a" ? "" : `-${TESTCOPY_SLOT}`}`, "utf8").match(/^VITE_SUPABASE_(?:PUBLISHABLE|ANON)_KEY\s*=\s*(\S+)/m)![1];

/** Joining two places through the real server, and what an old link, save and report do after (docs/plans/places-architecture.md, step 1). */
const FACTOR = "a7e50003-0000-4000-8000-000000000005";
/** Dominion's test owner, signed in with both steps. */
async function owner(): Promise<Person> {
  const { accounts, dominionTotpSecret } = JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")), { email, password } = accounts.dominionOwner;
  const ask = async (path: string, body: unknown, token?: string) => {
    const r = await fetch(`${TESTCOPY_API}/auth/v1/${path}`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    const j = await r.json(); if (!r.ok) throw new Error(`${path}: ${r.status} ${j.error_code}`); return j;
  };
  const first = await ask("token?grant_type=password", { email, password });
  const asked = await ask(`factors/${FACTOR}/challenge`, {}, first.access_token);
  return { session: await ask(`factors/${FACTOR}/verify`, { challenge_id: asked.id, code: code(dominionTotpSecret) }, first.access_token) } as Person;
}
let made: string[] = [];
test.afterEach(() => { if (made.length) sql(`delete from places.place where id in (${made.map(lit).join(",")}) and duplicate_of is not null; delete from places.place where id in (${made.map(lit).join(",")})`); made = []; });
async function api(p: Person, method: string, path: string, body?: unknown, fn = "explorer") {
  const r = await fetch(`${TESTCOPY_API}/functions/v1/${fn}${path}`, { method, headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) as any };
}
function place(name: string, type = "gas_station", north = 0) {
  const id = `join-${randomUUID().slice(0, 8)}`; made.push(id);
  sql(`insert into places.place (id, place_type, name, lat, lng, brand_id, status, pin_state) values (${lit(id)}, ${lit(type)}, ${lit(name)}, ${18.0101 + north / 111_195}, -76.7902, ${type === "atm" ? "(select id from places.brand where slug = 'ncb')" : "null"}, 'verified', 'confirmed')`);
  return id;
}

test("the old link, save and report are the kept place's", async ({ page }) => {
  const who = await person("Dana Test"), staff = await owner();
  expect((await api(who, "POST", "/join")).status).toBe(200);
  const keep = place("Kept Station"), old = place("Old Station");
  expect((await api(who, "PUT", `/saved/place/${old}`)).status).toBe(200);

  const joined = await api(staff, "POST", `/admin/register/${keep}/merge`, { keep, drop: old, reason: "Same station" });
  expect(joined, JSON.stringify(joined.body)).toMatchObject({ status: 200 });

  expect((await api(who, "GET", "/saved")).body.places.map((p: { id: string }) => p.id)).toEqual([keep]);
  expect((await api(who, "GET", `/places/${old}`, undefined, "platform-catalog")).body.place.id).toBe(keep);
  expect((await api(who, "POST", `/places/${old}/report`, { key: randomUUID(), what: "closed" })).status).toBe(200);
  expect(sql(`select place_id from explorer.place_report where user_id = ${lit(who.id)}`).trim()).toBe(keep);

  await page.goto("/#/welcome");
  await page.evaluate(([k, s]) => { localStorage.setItem(k, s); }, [PLUG_KEY, JSON.stringify(who.session)]);
  await page.goto("about:blank"); await page.goto(`/#/places/${old}`);
  await expect(page.getByText("Kept Station").first()).toBeVisible();
  await expect(page.getByText("Old Station")).toHaveCount(0);

  expect((await api(who, "DELETE", `/saved/place/${old}`)).status).toBe(200);
  expect((await api(who, "GET", "/saved")).body.places).toEqual([]);
});

test("two different kinds: refused in plain words, and nothing moves", async () => {
  const staff = await owner(), station = place("Kind Station"), atm = place("Kind ATM", "atm");
  const no = await api(staff, "POST", `/admin/register/${station}/merge`, { keep: station, drop: atm, reason: "Same spot" });
  expect(no).toMatchObject({ status: 409, body: { error: "These are two different kinds of place. Change the kind of one first." } });
  expect(sql(`select status from places.place where id = ${lit(atm)}`).trim()).toBe("verified");
});

test("an ATM at a station: found once, says where it is, and each page opens the other", async ({ page }) => {
  const staff = await owner(), station = place("Linked Station"), atm = place("Linked ATM", "atm", 5);
  expect((await api(staff, "PATCH", `/admin/register/${atm}`, { links: { at: station }, reason: "Where it is" })).status).toBe(200);
  await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: 18.0101, longitude: -76.7902, accuracy: 10 });
  await page.goto("/#/nearby?show=atm&far=500");
  const rows = page.locator("[data-live-row=place]"); await expect(rows.filter({ hasText: "Linked ATM" })).toHaveCount(1); await expect(rows.filter({ hasText: "At Linked Station" })).toHaveCount(1); await expect(rows.filter({ hasText: /^Linked Station/ })).toHaveCount(0);
  await rows.filter({ hasText: "Linked ATM" }).click(); await page.goto(`/#/places/${atm}`);
  await page.getByRole("button", { name: "At Linked Station" }).click(); await expect(page).toHaveURL(new RegExp(station));
  await page.getByRole("region", { name: "Also here" }).getByRole("button", { name: /Linked ATM/ }).click(); await expect(page).toHaveURL(new RegExp(atm));
  // The station closes: the ATM stays, on its own.
  sql(`update places.place set status = 'closed' where id = ${lit(station)}`); // Answers are kept 30 seconds, so ask the server itself.
  const alone = (await api(staff, "GET", `/places/${atm}?t=${Date.now()}`, undefined, "platform-catalog")).body.place; expect([alone.name, alone.at ?? null]).toEqual(["Linked ATM", null]);
});

test("adding an ATM asks which bank and names it", async ({ page }) => {
  const who = await person("Dana Bank"); await api(who, "POST", "/join");
  await page.context().grantPermissions(["geolocation"]); await page.context().setGeolocation({ latitude: 18.33, longitude: -77.6, accuracy: 8 });
  await page.goto("/#/welcome"); await page.evaluate(([k, s]) => { localStorage.setItem(k, s); }, [PLUG_KEY, JSON.stringify(who.session)]); await page.goto("about:blank"); await page.goto("/#/add");
  await page.getByRole("radio", { name: "ATM" }).click(); await page.getByRole("button", { name: "Next" }).click(); await page.waitForTimeout(1500); await page.getByRole("button", { name: "Next" }).click();
  const banks = page.getByRole("group", { name: "Which bank?" }); await banks.getByRole("button", { name: "NCB", exact: true }).click(); await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("NCB ATM");
  await banks.getByRole("button", { name: "Scotiabank" }).click(); await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("Scotiabank ATM");
  const answer = page.waitForResponse((r) => r.url().includes("/pins") && r.request().method() === "POST"); await page.getByRole("button", { name: "Send" }).click(); const sent = await answer; expect(sent.status(), await sent.text()).toBeLessThan(300); await expect(page).toHaveURL(/sent/);
  const id = sql(`select p.id from places.place p join places.brand b on b.id = p.brand_id where b.slug = 'scotiabank' and p.status = 'pending' and p.lat between 18.32 and 18.34 and p.lng between -77.61 and -77.59`).trim(); expect(id).not.toBe(""); made.push(...id.split("\n"));
});
