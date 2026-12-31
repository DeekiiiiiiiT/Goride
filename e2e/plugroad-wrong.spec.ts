import { btn, expect, lit, look, sBtn, sheet, sql, test } from "./partnersCheckHelpers";
import { driver, finish, garage, go, order, ownIp, putAway, said, shopDoes, signedIn, type Garage } from "./mechanicsHelpers";

/** Something's wrong with an order, told to Roam from Roam Plug (docs/plans/plug-mechanics.md §9.1 M12, §12 tests 28 and 53). */
test.use({ timezoneId: "America/Jamaica", locale: "en-US" });
type Page = Parameters<typeof btn>[0];
let made: Garage[] = []; const shop = async () => { const g = await garage(); made.push(g); return g; };
test.beforeEach(async ({ page }) => { await ownIp(page); }); test.afterEach(() => { putAway(made); made = []; });
const wrong = async (page: Page) => { await btn(page, "More").click(); await sheet(page).getByRole("button", { name: "Something's wrong" }).click(); await expect(sBtn(page, "Send to Roam")).toBeVisible(); };
const reports = (id: string) => sql(`select coalesce(string_agg(reason || ':' || coalesce(words, ''), '|' order by created_at), '') from partners.job_report where order_id = ${lit(id)}`);

for (const dark of [false, true]) test(`done, then something's wrong${dark ? ", in the dark" : ""} (28)`, async ({ page }) => {
  if (dark) await page.addInitScript(() => { try { localStorage.setItem("plug-theme", "dark"); } catch { /* no page yet */ } });
  const g = await shop(), { p } = await driver({ car: false }), { id } = await order(g, p); await finish(g, id); await shopDoes(g, id, "paid", { how: "cash" }); await signedIn(page, p, `/me/orders/${id}`); const n = dark ? "-dark" : "";
  await wrong(page); await look(page, `w-empty${n}`); await sBtn(page, "Send to Roam").click(); await expect(sheet(page).getByRole("alert")).toHaveText(/Pick what went wrong/); await sBtn(page, "Something else").click(); await sBtn(page, "Send to Roam").click(); await expect(sheet(page).getByRole("alert")).toHaveText(/Say what went wrong/); await look(page, `w-missing${n}`);
  await sBtn(page, "Car damaged").click(); await sheet(page).getByLabel("What happened").fill("There's a new scratch on the left door"); await look(page, `w-full${n}`); await sBtn(page, "Send to Roam").evaluate((b: HTMLElement) => { b.click(); b.click(); }); await said(page, "Sent to Roam"); await expect(sheet(page)).toHaveCount(0); await expect(page.getByText("Roam is looking at it")).toBeVisible(); await look(page, `w-sent${n}`); expect(reports(id)).toBe("damaged:There's a new scratch on the left door");
  await btn(page, "More").click(); await expect(sheet(page).getByRole("button", { name: "Something's wrong" })).toHaveCount(0); await sBtn(page, "Close").click(); sql(`update partners.job_report set outcome = 'sorted', closed_at = now() where order_id = ${lit(id)}`); await page.evaluate(() => window.dispatchEvent(new Event("plug-things"))); await expect(page.getByText("Roam looked at it")).toBeVisible(); await look(page, `w-closed${n}`); await wrong(page);
});
test("no signal, then the server is down: what they typed stays", async ({ page, context }) => {
  const g = await shop(), { p } = await driver({ car: false }), { id } = await order(g, p); await finish(g, id, "arrived"); await signedIn(page, p, `/me/orders/${id}`); await wrong(page); await sBtn(page, "Rude or unfair").click(); await sheet(page).getByLabel("What happened").fill("They shouted"); await context.setOffline(true); await sBtn(page, "Send to Roam").click(); await expect(sheet(page).getByRole("alert")).toHaveText(/signal/i); await look(page, "w-offline"); await context.setOffline(false);
  let down = true; await page.route(/\/report$/, (r) => (down && r.request().method() === "POST" ? r.fulfill({ status: 500, json: { error: "Something went wrong. Try again." } }) : r.fallback())); await sBtn(page, "Send to Roam").click(); await expect(sheet(page).getByRole("alert")).toHaveText(/went wrong/); await expect(sheet(page).getByLabel("What happened")).toHaveValue("They shouted"); down = false; await sBtn(page, "Send to Roam").click(); await said(page, "Sent to Roam"); expect(reports(id)).toBe("rude:They shouted");
});
test("before the car is there, there's nothing to report", async ({ page }) => {
  const g = await shop(), { p } = await driver({ car: false }), { id } = await order(g, p); await shopDoes(g, id, "yes"); await signedIn(page, p, `/me/orders/${id}`); await btn(page, "More").click(); await expect(sheet(page).getByRole("button", { name: "Cancel order" })).toBeVisible(); await expect(sheet(page).getByRole("button", { name: "Something's wrong" })).toHaveCount(0);
});
test("deleting the account with an open complaint says it closes too (53)", async ({ page }) => {
  const g = await shop(), { p } = await driver({ car: false }), { id } = await order(g, p); await finish(g, id); await shopDoes(g, id, "paid", { how: "cash" }); await signedIn(page, p, `/me/orders/${id}`); await wrong(page); await sBtn(page, "Work not done").click(); await sBtn(page, "Send to Roam").click(); await said(page, "Sent to Roam");
  await go(page, "/me/privacy"); await page.getByRole("button", { name: "Delete my account" }).first().click(); await expect(page.getByRole("dialog").getByText(/complaint/i).first()).toBeVisible(); await look(page, "w-delete");
});
