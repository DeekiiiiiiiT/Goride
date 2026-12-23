import { randomUUID } from "node:crypto";
import { test as base, type Page } from "@playwright/test";
import { btn, call, expect, isPhone, lit, look, menu, open, sBtn, sheet, sql, store, test, toast, type Store } from "./partnersCheckHelpers";

/** Ask Roam to add a part: plan §16.18. "k4" is scenario 4 there. */
const only = (...p: string[]) => base.skip(!p.includes(base.info().project.name), `for ${p.join(" and ")}`);
const tagOf = () => randomUUID().slice(0, 6).toUpperCase();
/** A shop with brake pads that Roam's list doesn't have. */
async function shop() { const t = tagOf(); const s = await store("approved", `Quiet ${t}`); const maker = `Ak${t}`, number = `AN-${t}-1`; const pads = await s.item({ name: "Front brake pads", brand: maker, partNumber: number, price: 4500, count: 3 }); return { s, t, maker, number, pads }; }
const ask = async (s: Store, item: string, maker: string, number: string, o: Record<string, unknown> = {}) => s.must("POST", `/stock/${item}/ask`, { name: "Front brake pads", maker, partNumber: number, car: null, ...o });
/** Roam puts the part in its list. */
const roamAdds = (maker: string, number: string, name = "Front brake pads", state = "confirmed") => { const id = randomUUID(); sql(`insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision) select ${lit(id)}, category_id, ${lit(name)}, ${lit(number)}, ${lit(maker)}, 'https://example.test/x', ${lit(state)} from public.part_master limit 1`); return id; };
const roamSays = (item: string, reason: string) => sql(`select public.answer_shop_part_request((select request_id from partners.part_request where stock_item_id = ${lit(item)}), null, ${lit(reason)}, null)`);
const row = (page: Page, text: string | RegExp) => page.locator("main li, main tbody tr").filter({ hasText: text });
const box = (page: Page, label: string) => sheet(page).getByLabel(label, { exact: true });

test("k1, k4, k6: ask from the part's page, change it, take it back", async ({ page }) => {
  const { s, maker, number, pads } = await shop(); await open(page, s.owner, `/stock/${pads}`); await look(page, "ask-part-before"); await btn(page, "Ask Roam to add it").click();
  await expect(box(page, "Part")).toHaveValue("Front brake pads"); await expect(box(page, "Maker")).toHaveValue(maker); await expect(box(page, "Part number")).toHaveValue(number); await expect(sheet(page)).toContainText("Roam doesn't see your shop's name."); await box(page, "Car").fill("Toyota Axio 2015"); await look(page, "ask-sheet");
  await sBtn(page, "Ask Roam").click(); await toast(page, "Asked Roam"); await expect(page.locator("main")).toContainText("Asked Roam"); await expect(btn(page, "Ask Roam to add it")).toHaveCount(0); await expect(btn(page, "Link to a part")).toBeVisible(); await page.locator("[data-toast]").waitFor({ state: "hidden" }); await look(page, "ask-part-waiting");
  await menu(page, "Change", "More for Front brake pads"); await expect(box(page, "Car")).toHaveValue("Toyota Axio 2015"); await box(page, "Part number").fill(`${number}2`); await sBtn(page, "Ask Roam").click(); await expect(page.locator("main")).toContainText(`${number}2`);
  await page.goto("/stock"); await menu(page, "Asked Roam"); await expect(page).toHaveURL(/\/asked$/); await expect(row(page, "Front brake pads")).toContainText(`${number}2`); await look(page, "asked-one");
  await menu(page, "Take it back", "More for Front brake pads"); await toast(page, "Taken back"); await expect(page.getByText("Nothing asked for")).toBeVisible(); await page.locator("[data-toast]").waitFor({ state: "hidden" }); await look(page, "asked-empty"); expect(sql(`select count(*) from public.shop_part_request where maker = ${lit(maker)}`)).toBe("0");
});

test("k2, k3: what the form needs, and nothing that says who's asking", async ({ page }) => {
  only("phone", "desktop"); const { s, t } = await shop(); const bare = await s.item({ name: "Mystery clip", count: 1 }); await open(page, s.owner, `/stock/${bare}`); await btn(page, "Ask Roam to add it").click(); await sBtn(page, "Ask Roam").click();
  await expect(sheet(page)).toContainText("Enter who makes it."); await expect(sheet(page)).toContainText("Enter the number on the part or its box."); await look(page, "ask-problems"); await box(page, "Maker").fill("Bando"); await box(page, "Part number").fill("none"); await expect(sheet(page)).toContainText("Enter the number on the part or its box."); await box(page, "Part number").fill("4PK890");
  for (const [label, words] of [["Part", `Clip from quiet ${t.toLowerCase()}`], ["Car", "876-555-0142"], ["Maker", "me@shop.com"]]) { const was = await box(page, label).inputValue(); await box(page, label).fill(words); await sBtn(page, "Ask Roam").click(); await expect(sheet(page)).toContainText("Leave out your shop's name and phone."); await expect(box(page, label)).toHaveAttribute("aria-invalid", "true"); if (label === "Part") await look(page, "ask-shop-name"); await box(page, label).fill(was); await expect(sheet(page)).not.toContainText("Leave out your shop's name"); }
  expect(sql(`select count(*) from partners.part_request where stock_item_id = ${lit(bare)}`)).toBe("0"); await sBtn(page, "Cancel").click(); await expect(sheet(page)).toHaveCount(0);
});

test("k7, k10: Roam's answers: link in one tap, or why not", async ({ page }) => {
  const { s, t, maker, number, pads } = await shop(); const belt = await s.item({ name: "Fan belt", count: 1 }), lamp = await s.item({ name: "Rear lamp cover", count: 1 });
  await ask(s, pads, maker, number, { car: "Toyota Axio 2015" }); await ask(s, belt, `Bn${t}`, `4PK-${t}`, { name: "Fan belt" }); await ask(s, lamp, `Dp${t}`, `212-${t}`, { name: "Rear lamp cover" }); roamSays(lamp, "number_not_found"); const pm = roamAdds(maker.toUpperCase(), number.replace(/-/g, " "));
  await open(page, s.owner); const link = page.getByRole("link", { name: /Roam added 1 part/ }); await expect(link).toBeVisible(); await look(page, "asked-home"); await link.click(); await expect(row(page, "Front brake pads")).toContainText("Roam added it"); await expect(row(page, "Rear lamp cover")).toContainText("Number not found"); await expect(row(page, /Roam added it|Number not found|Waiting|Fan belt/)).toHaveCount(3); await look(page, "asked-all");
  if (!isPhone(page)) { await btn(page, "Can't be added 1").click(); await expect(row(page, /./)).toHaveCount(1); await btn(page, "All 3").click(); }
  await btn(page, "Link Front brake pads").click(); await toast(page, "Linked"); await expect(row(page, "Front brake pads")).toHaveCount(0); expect(sql(`select part_master_id from partners.stock_item where id = ${lit(pads)}`)).toBe(pm);
  await menu(page, "Ask again", "More for Rear lamp cover"); await expect(sheet(page)).toContainText("Number not found. Check it and ask again."); await look(page, "ask-again"); await sBtn(page, "Ask Roam").click(); await toast(page, "Can't be added: Number not found"); await menu(page, "Ask again", "More for Rear lamp cover"); await box(page, "Part number").fill(`212-${t}-9`); await sBtn(page, "Ask Roam").click(); await toast(page, "Asked Roam"); await expect(row(page, "Number not found")).toHaveCount(0);
  await page.goto(`/stock/${pads}`); await expect(page.locator("main")).toContainText("Linked to"); await expect(page.locator("main")).not.toContainText("Asked Roam"); await page.goto("/"); await expect(page.getByText("Live feed")).toBeVisible(); await expect(page.getByText(/Roam added/)).toHaveCount(0);
});

test("k7: added while the part's page is open: link from there; and one Roam already has", async ({ page }) => {
  only("phone", "desktop"); const { s, maker, number, pads } = await shop(); roamAdds(maker, number); await open(page, s.owner, `/stock/${pads}`); await btn(page, "Ask Roam to add it").click(); await sBtn(page, "Ask Roam").click(); await toast(page, "Roam already has it. Link it now."); await expect(page.locator("main")).toContainText("Roam added it"); await page.locator("[data-toast]").waitFor({ state: "hidden" }); await look(page, "ask-part-added");
  await btn(page, "Link Front brake pads").click(); await toast(page, "Linked"); await expect(page.locator("main")).toContainText(`Linked to ${maker}`);
});

test("k11, k20: linked by someone else, or taken out of Roam's list, meanwhile", async ({ page }) => {
  only("phone", "desktop"); const { s, maker, number, pads } = await shop(); await ask(s, pads, maker, number); const pm = roamAdds(maker, number); await open(page, s.owner, "/asked"); await expect(btn(page, "Link Front brake pads")).toBeVisible();
  sql(`update public.part_master set catalog_decision = 'rejected' where id = ${lit(pm)}`); await btn(page, "Link Front brake pads").click(); await expect(page.locator("main").getByRole("alert")).toBeVisible(); await look(page, "asked-link-refused"); await page.reload(); await expect(row(page, "Front brake pads")).toContainText(isPhone(page) ? number : "Waiting"); await expect(btn(page, "Link Front brake pads")).toHaveCount(0);
  await page.goto(`/stock/${pads}`); await menu(page, "Change", "More for Front brake pads"); await expect(box(page, "Part")).toBeVisible(); sql(`update public.part_master set catalog_decision = 'confirmed' where id = ${lit(pm)}`); await s.must("PATCH", `/stock/${pads}`, { partMasterId: pm }); await sBtn(page, "Ask Roam").click(); await expect(page.locator("body")).toContainText("This part is already linked.");
});

test("k13: staff don't see it, a manager does, suspended only looks", async ({ page }) => {
  only("phone", "desktop"); const { s, maker, number, pads } = await shop(); await ask(s, pads, maker, number); const clerk = await s.join("Sam Staff", "staff"), mgr = await s.join("Mia Manager", "manager");
  await open(page, clerk, `/stock/${pads}`); await expect(page.locator("main")).toContainText("Not linked to cars yet"); await expect(page.locator("main")).not.toContainText("Asked Roam"); await page.goto("/asked"); await expect(page.getByText("This page is for owners and managers")).toBeVisible(); await page.goto("/stock"); await btn(page, "More actions").first().click(); await expect(page.getByRole("menuitem", { name: "Print labels" })).toBeVisible(); await expect(page.getByRole("menuitem", { name: "Asked Roam" })).toHaveCount(0);
  await open(page, mgr, "/asked"); await expect(row(page, "Front brake pads")).toBeVisible(); sql(`update partners.business set status = 'suspended', status_reason = 'Checking' where id = ${lit(s.id)}`); await page.reload(); await expect(row(page, "Front brake pads")).toBeVisible(); await btn(page, "More for Front brake pads").click(); await expect(page.getByRole("menuitem", { name: "Take it back" })).toHaveAttribute("aria-disabled", "true"); await page.keyboard.press("Escape"); await look(page, "asked-suspended");
});

test("k12: an archived part isn't asked for until it's back", async ({ page }) => {
  only("phone"); const { s, t } = await shop(); const old = await s.item({ name: "Old hose", count: 0 }); await ask(s, old, `Hs${t}`, `H-${t}-1`, { name: "Old hose" }); await s.must("POST", `/stock/${old}/archive`, {}); await open(page, s.owner, "/asked"); await expect(page.getByText("Nothing asked for")).toBeVisible(); await page.goto(`/stock/${old}`); await expect(btn(page, "Restore")).toBeVisible(); await expect(btn(page, "Ask Roam to add it")).toHaveCount(0); await btn(page, "Restore").click(); await expect(page.locator("main")).toContainText("Asked Roam");
});

test("k19: lost answers, couldn't load, offline, long words, two shops", async ({ page }) => {
  const { s, t, maker, number, pads } = await shop(); await open(page, s.owner, `/stock/${pads}`); await btn(page, "Ask Roam to add it").click();
  let lost = true; await page.route("**/partners/b/*/stock/*/ask", async (r) => { if (lost) { lost = false; await r.fetch(); return r.abort(); } return r.continue(); }); await sBtn(page, "Ask Roam").click(); await expect(sheet(page).getByRole("alert")).toBeVisible(); await sBtn(page, "Ask Roam").click(); await toast(page, "Asked Roam"); expect(sql(`select count(*) from partners.part_request where stock_item_id = ${lit(pads)}`)).toBe("1");
  await s.addShop("Montego Bay branch by the bus park"); const long = await s.item({ name: "Left front upper control arm with ball joint and bushings, heavy duty, for lifted suspensions", count: 1 }); await ask(s, long, `Longmaker${t}WithoutAnySpaceInItsNameAtAllSoItMustWrap`, `XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX-${t}-1`, { name: "Left front upper control arm with ball joint and bushings, heavy duty, for lifted suspensions", car: "Mitsubishi Lancer Evolution X Final Edition 2015" });
  await page.goto("/asked"); await expect(row(page, "Left front")).toContainText("Main shop"); await look(page, "asked-long"); await page.context().setOffline(true); await btn(page, "More for Front brake pads").click(); await expect(page.getByRole("menuitem", { name: "Take it back" })).toHaveAttribute("aria-disabled", "true"); await page.keyboard.press("Escape"); await look(page, "asked-offline"); await page.context().setOffline(false);
  await page.route("**/partners/b/*/asks", (r) => r.fulfill({ status: 500, contentType: "application/json", body: "{}" })); await page.reload(); await expect(page.getByText("Couldn't load what you asked for")).toBeVisible({ timeout: 20_000 }); await look(page, "asked-failed"); await page.unroute("**/partners/b/*/asks"); await btn(page, "Try again").click(); await expect(row(page, "Front brake pads")).toBeVisible();
  expect((await call(s.owner, "GET", `/b/${s.id}/asks`)).body.asks).toHaveLength(2);
});
