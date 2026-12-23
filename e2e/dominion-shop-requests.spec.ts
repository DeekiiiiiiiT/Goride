import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { expectGoodLook } from "./fleetMaintenanceCheckHelpers";
import { lit, sql, store, type Store } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** Dominion's side of "Ask Roam to add this part": docs/plans/plug-partners-auto-parts.md §16.18, scenarios k8 to k16. */
const LIST = "**/admin/catalog/shop-part-requests?*";
const T = randomUUID().slice(0, 6).toUpperCase(); let a: Store, b: Store; const made: string[] = []; const parts: string[] = [];
const ask = async (s: Store, name: string, maker: string, partNumber: string, car: string | null = null) => { const item = await s.item({ name, count: 1 }); await s.must("POST", `/stock/${item}/ask`, { name, maker, partNumber, car }); made.push(item); return item; };
const onFile = (name: string, maker: string, number: string, state: string) => { const id = randomUUID(); sql(`insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision) select ${lit(id)}, category_id, ${lit(name)}, ${lit(number)}, ${lit(maker)}, 'https://example.test/x', ${lit(state)} from public.part_master limit 1`); parts.push(id); return id; };
const row = (page: Page, text: string) => page.getByTestId("shop-request").filter({ hasText: text });
const tab = (page: Page, s: string) => page.getByTestId(`shop-requests-${s}`);
const shot = async (page: Page, name: string) => { const d = process.env.PARTNERS_SHOTS; if (d) { mkdirSync(d, { recursive: true }); await page.waitForTimeout(400); await page.screenshot({ path: join(d, `dominion-${test.info().project.name}-${name}.png`) }); } };
async function openList(page: Page) { await page.goto("/?page=parts-catalog&tab=add-parts"); await expect(page.getByTestId("add-parts-home")).toBeVisible({ timeout: 30_000 }); await page.getByTestId("ap-shop-requests").click(); await expect(page.getByTestId("shop-requests")).toBeVisible(); await expect(page.getByTestId("pdb-loading")).toHaveCount(0); }

test.beforeAll(async () => { a = await store("approved", `Secret One ${T}`); b = await store("approved", `Secret Two ${T}`); });
test.afterAll(() => { const ids = made.map(lit).join(); if (!ids) return; sql(`create temp table gone as select distinct request_id as id from partners.part_request where stock_item_id in (${ids}); update partners.stock_item set part_master_id = null where id in (${ids}); delete from partners.part_request where stock_item_id in (${ids}); delete from public.shop_part_request where id in (select id from gone);${parts.length ? ` delete from public.part_master where id in (${parts.map(lit).join()});` : ""}`); });

test("k14, k15: the list: what's asked for, by how many shops, never by whom", async ({ page }, info) => {
  const t = `${T}${info.project.name[0].toUpperCase()}`; await ask(a, "Front brake pads", `Ak${t}`, `AN-${t}`, "Toyota Axio 2015"); await ask(b, "Pads, front", `AK${t}`, `an ${t}`, "Toyota Fielder 2014"); await ask(a, "Oil filter", `Dn${t}`, `150-${t}`);
  await page.goto("/?page=parts-catalog&tab=add-parts"); await expect(page.getByTestId("ap-shop-requests")).toContainText(/\d/, { timeout: 30_000 }); await expectGoodLook(page, info, "shops-home"); await shot(page, "shops-home");
  const answer = page.waitForResponse((r) => r.url().includes("shop-part-requests?state=waiting")); await openList(page); const text = await (await answer).text(); const pads = row(page, `Ak${t}`); await expect(pads).toContainText("2 shops"); await expect(pads).toContainText("Toyota Axio 2015"); await expect(pads).toContainText("Toyota Fielder 2014"); await expect(row(page, `Dn${t}`)).toContainText("1 shop"); await expectGoodLook(page, info, "shops-list"); await shot(page, "shops-list");
  const theme = page.getByRole("button", { name: /Switch to (light|dark) mode/ }); await theme.click(); await expectGoodLook(page, info, "shops-list-other-colours"); await shot(page, "shops-list-other-colours"); await theme.click();
  for (const secret of ["Secret", a.id, b.id, a.shop, b.shop, a.owner.id, b.owner.id, a.owner.email, "Olive", ...made]) { expect(text).not.toContain(secret); expect(await page.locator("body").innerText()).not.toContain(secret); }
  await page.getByRole("button", { name: "Back to Add parts" }).click(); await expect(page.getByTestId("add-parts-home")).toBeVisible();
});

test("k15: Add this part opens the one-part steps with its maker and number, and comes back", async ({ page }, info) => {
  const t = `${T}A${info.project.name[0].toUpperCase()}`; await ask(a, "Timing belt", `Gt${t}`, `T-${t}-1`, "Nissan AD 2012"); await openList(page); await row(page, `Gt${t}`).getByRole("button", { name: "Add this part" }).click();
  const top = page.getByTestId("asked-part"); await expect(top).toContainText("Timing belt"); await expect(top).toContainText(`Gt${t} · T-${t}-1`); await expect(top).toContainText("Nissan AD 2012"); await expectGoodLook(page, info, "shops-add"); await shot(page, "shops-add");
  await page.getByRole("button", { name: "Cancel" }).first().click(); await page.getByRole("button", { name: "Leave without saving" }).click(); await expect(page.getByTestId("shop-requests")).toBeVisible(); await expect(row(page, `Gt${t}`)).toBeVisible();
});

test("k8, k9: on file under another maker's name, or still needing a check", async ({ page }, info) => {
  const t = `${T}F${info.project.name[0].toUpperCase()}`; const belt = await ask(a, "Fan belt", `Bn${t}`, `4PK-${t}`), clip = await ask(a, "Clip", `Cl${t}`, `C-${t}-1`); const pm = onFile("Fan belt", `Bn${t} Chemical`, `4PK${t}`, "confirmed"); onFile("Clip", `Cl${t}`, `C${t}1`, "pending");
  await openList(page); await expect(row(page, `4PK-${t}`)).toContainText(`On file as Bn${t} Chemical 4PK${t}`); await expect(row(page, `C-${t}-1`)).toContainText("needs checking"); await expectGoodLook(page, info, "shops-on-file"); await shot(page, "shops-on-file");
  await row(page, `4PK-${t}`).getByRole("button", { name: "Use this one" }).click(); await expect(page.getByText("Shops can link it now")).toBeVisible(); await expect(row(page, `4PK-${t}`)).toHaveCount(0); expect((await a.must("GET", `/asks`)).asks.find((x: any) => x.itemId === belt)).toMatchObject({ state: "added", part: { id: pm } });
  await tab(page, "added").click(); await expect(row(page, `4PK-${t}`)).toContainText("Fan belt"); await expectGoodLook(page, info, "shops-added"); await shot(page, "shops-added"); await row(page, `4PK-${t}`).getByRole("button", { name: "Put back" }).click(); await expect(row(page, `4PK-${t}`)).toHaveCount(0);
  await tab(page, "waiting").click(); await expect(row(page, `4PK-${t}`)).toBeVisible(); await row(page, `C-${t}-1`).getByRole("button", { name: "Check it" }).click(); await expect(page.getByTestId("shop-requests")).toHaveCount(0); await expect(page).toHaveURL(new RegExp(`q=C${t}1`)); expect((await a.must("GET", `/asks`)).asks.find((x: any) => x.itemId === clip).state).toBe("waiting");
});

test("k10: can't be added, with a reason, and put back", async ({ page }, info) => {
  const t = `${T}N${info.project.name[0].toUpperCase()}`; const item = await ask(a, "Phone charger", `Ph${t}`, `P-${t}-1`); await openList(page); await row(page, `Ph${t}`).getByRole("button", { name: "Can't add" }).click(); const d = page.getByTestId("cant-add"); const go = d.getByRole("button", { name: "Can't add" }); await expect(go).toBeDisabled(); await expectGoodLook(page, info, "shops-reason"); await shot(page, "shops-reason");
  await page.keyboard.press("Escape"); await expect(d).toHaveCount(0); await row(page, `Ph${t}`).getByRole("button", { name: "Can't add" }).click(); await d.getByRole("button", { name: "Not a car part" }).click(); await go.click(); await expect(d).toHaveCount(0); await expect(row(page, `Ph${t}`)).toHaveCount(0); expect((await a.must("GET", `/asks`)).asks.find((x: any) => x.itemId === item)).toMatchObject({ state: "no", reason: "not_a_car_part" });
  await tab(page, "no").click(); await expect(row(page, `Ph${t}`)).toContainText("Not a car part"); await expectGoodLook(page, info, "shops-no"); await shot(page, "shops-no"); await row(page, `Ph${t}`).getByRole("button", { name: "Put back" }).click(); await expect(row(page, `Ph${t}`)).toHaveCount(0); await tab(page, "waiting").click(); await expect(row(page, `Ph${t}`)).toBeVisible();
});

test("k15: taken back meanwhile, nothing waiting, couldn't load, long words", async ({ page }, info) => {
  const t = `${T}S${info.project.name[0].toUpperCase()}`; const item = await ask(a, "Gone soon", `Go${t}`, `G-${t}-1`); await openList(page); await expect(row(page, `Go${t}`)).toBeVisible(); await a.must("DELETE", `/stock/${item}/ask`); await row(page, `Go${t}`).getByRole("button", { name: "Can't add" }).click(); await page.getByTestId("cant-add").getByRole("button", { name: "Wrong maker" }).click(); await page.getByTestId("cant-add").getByRole("button", { name: "Can't add" }).click(); await expect(page.getByText("That request is gone. Look again.")).toBeVisible(); await expect(row(page, `Go${t}`)).toHaveCount(0);
  const mock = (body: unknown, status = 200) => page.route(LIST, (r) => r.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) }));
  await mock({ totals: { waiting: 0, added: 0, no: 0 }, items: [] }); await openList(page); await expect(page.getByText("Nothing is waiting.")).toBeVisible(); await expectGoodLook(page, info, "shops-empty"); await shot(page, "shops-empty"); await page.unroute(LIST);
  const long = { id: randomUUID(), name: "Left front upper control arm with ball joint and bushings, heavy duty, for lifted suspensions", maker: "AMakerWithAVeryLongNameThatHasNoSpacesInItAnywhere", partNumber: "XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX-1", cars: ["Mitsubishi Lancer Evolution X Final Edition 2015", "Toyota Axio 2015", "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW"], shops: 128, reason: null, picked: false, part: null, onFile: null };
  await mock({ totals: { waiting: 240, added: 0, no: 0 }, items: [long] }); await openList(page); await expect(page.getByText("The first 1 of 240.")).toBeVisible(); await expectGoodLook(page, info, "shops-long"); await shot(page, "shops-long"); await page.unroute(LIST);
  await mock({ error: "x" }, 500); await openList(page).catch(() => undefined); await expect(page.getByTestId("shop-requests").getByTestId("pdb-error")).toBeVisible({ timeout: 30_000 }); await shot(page, "shops-failed"); await page.unroute(LIST); await page.getByRole("button", { name: "Try again" }).click(); await expect(tab(page, "waiting")).toHaveText(/Waiting \d/);
});

test("k16: signed out, or not Roam staff: no list", async () => {
  const at = `${TESTCOPY_API}/functions/v1/fleet-core/make-server-37f42386/admin/catalog/shop-part-requests?state=waiting`; expect((await fetch(at)).status).toBeGreaterThanOrEqual(401);
  const r = await fetch(at, { headers: { Authorization: `Bearer ${a.owner.session.access_token}` } }); expect([401, 403]).toContain(r.status);
});
