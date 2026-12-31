import { btn, call, expect, lit, sBtn, sheet, sql, store, test, toast } from "./partnersCheckHelpers";
import { go, look, staff, title } from "./plugAdminHelpers";

/** Roam checks what a business does (docs/plans/plug-mechanics.md §12, tests 3, 4 and 44). */
type Page = Parameters<typeof btn>[0];
const card = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });
const garage = (status: string) => store(status, undefined, ["mechanics"]);
const says = async (s: Awaited<ReturnType<typeof store>>) => (await call(s.owner, "GET", "/me")).body.businesses[0].sectionStates.mechanics;

test("a new mechanic: what they do, what's left, approve @tablet", async ({ page }) => {
  const s = await garage("waiting"); await go(page, await staff("owner"), `/businesses/${s.id}`); await title(page, s.name); await expect(card(page, "Mechanics")).toContainText("Waiting"); await expect(card(page, "Auto parts")).toContainText("Off"); await expect(page.getByText("Coming soon")).toHaveCount(2);
  await expect(page.locator("[data-step=hours]")).toHaveAttribute("data-state", "done"); await expect(page.locator("[data-step=photo]")).toHaveAttribute("data-state", "todo"); await expect(page.locator("[data-step=mechanics]")).toHaveAttribute("data-state", "waiting"); await expect(page.getByText(/^Parts?$/)).toHaveCount(0); await look(page, "g1-waiting");
  await btn(page, "Approve").click(); await expect(sheet(page).getByText("Mechanics")).toBeVisible(); await look(page, "g1-approve"); await sBtn(page, "Approve").click(); await toast(page, "Approved"); await expect(card(page, "Mechanics")).toContainText("On"); await expect(btn(page, "Refuse")).toHaveCount(0); await look(page, "g1-approved"); expect((await says(s)).state).toBe("on");
  await page.getByRole("link", { name: "History" }).click(); await expect(page.getByTestId("act").first()).toBeVisible();
});

test("refuse needs a reason; the business sees it; Roam can change its mind (44)", async ({ page }) => {
  const s = await garage("approved"); sql(`update partners.business_section set approved_at = null where business_id = ${lit(s.id)}`); await go(page, await staff("support"), `/businesses/${s.id}`); await btn(page, "Refuse").click(); await sBtn(page, "Refuse").click(); await expect(sheet(page).getByText("Say why.")).toBeVisible(); await look(page, "g2-refuse");
  await sheet(page).getByLabel(/Reason/).fill("Send a photo of the workshop"); await sBtn(page, "Refuse").click(); await toast(page, "Refused. The business sees why."); await expect(card(page, "Mechanics")).toContainText("Send a photo of the workshop"); await look(page, "g2-refused"); expect(await says(s)).toEqual({ state: "no", why: "Send a photo of the workshop" });
  await card(page, "Mechanics").getByRole("button", { name: "Approve" }).click(); await sBtn(page, "Approve").click(); await toast(page, "Mechanics approved"); await expect(card(page, "Mechanics")).toContainText("On"); await page.getByRole("link", { name: "History" }).click(); await expect(page.getByText(/refused Mechanics/)).toBeVisible(); await expect(page.getByText(/approved Mechanics/)).toBeVisible(); await look(page, "g2-history");
});

test("a store asks to do more: Needs you, the list, one tap (3)", async ({ page }) => {
  const s = await store(); await s.item({}); await s.must("PUT", "/sections/mechanics", { on: true }); await go(page, await staff("owner")); await title(page, "Overview"); await page.getByRole("link", { name: /asking to do more/ }).first().click(); await expect(page).toHaveURL(/asking=1/); await expect(btn(page, /Asking to do more/)).toHaveAttribute("aria-pressed", "true"); await look(page, "g3-asking");
  await page.goto(`/admin/businesses?asking=1&q=${encodeURIComponent(s.name)}`); await page.getByRole("link", { name: new RegExp(s.name) }).first().click(); await title(page, s.name); await btn(page, "Approve").click(); await look(page, "g3-approve"); await sBtn(page, "Approve").click(); await toast(page, "Mechanics approved"); await page.goto(`/admin/businesses?asking=1&q=${encodeURIComponent(s.name)}`); await expect(page.getByText("No match")).toBeVisible();
});

test("a new mechanic refused, then a change of mind: the business can still be approved", async ({ page }) => {
  const s = await garage("waiting"); await go(page, await staff("owner"), `/businesses/${s.id}`); await btn(page, "Refuse").click(); await sheet(page).getByLabel(/Reason/).fill("No workshop there"); await sBtn(page, "Refuse").click(); await toast(page, "Refused. The business sees why."); await expect(btn(page, "Approve")).toHaveCount(1); await expect(btn(page, "Refuse")).toHaveCount(0);
  await card(page, "Mechanics").getByRole("button", { name: "Approve" }).click(); await sBtn(page, "Approve").click(); await toast(page, "Mechanics approved"); await expect(card(page, "Mechanics")).toContainText("On"); await btn(page, "Approve").click(); await sBtn(page, "Approve").click(); await expect(page.locator(".tag", { hasText: "Approved" })).toBeVisible();
});

test("two people answer at once: the second is told", async ({ page }) => {
  const s = await garage("approved"); sql(`update partners.business_section set approved_at = null where business_id = ${lit(s.id)}`); await go(page, await staff("owner"), `/businesses/${s.id}`); await btn(page, "Approve").click(); sql(`update partners.business_section set is_on = false where business_id = ${lit(s.id)} and section = 'mechanics'; update partners.business_section set is_on = true, approved_at = now() where business_id = ${lit(s.id)} and section = 'auto_parts'`);
  await sBtn(page, "Approve").click(); await expect(sheet(page).getByRole("alert").or(page.locator("[data-toast]")).first()).toBeVisible(); await expect(card(page, "Mechanics")).toContainText("Off"); await look(page, "g4-changed");
});

test("a viewer looks but doesn't answer", async ({ page }) => {
  const s = await garage("waiting"); await go(page, await staff("viewer"), `/businesses/${s.id}`); await expect(card(page, "Mechanics")).toContainText("Waiting"); await expect(btn(page, /Approve|Refuse/)).toHaveCount(0);
});

test("a garage's shop to check says Mechanic", async ({ page }) => {
  const s = await garage("approved"); sql(`update partners.location set address = '5 Garage Road', on_plug = true, lat = ${17.95 + Math.random() * 0.4}, lng = ${-77.8 + Math.random()} where id = ${lit(s.shop)}`); await go(page, await staff("owner"), `/check/shops?business=${s.id}`); await expect(page.locator(".tag", { hasText: "Mechanic" })).toBeVisible(); await look(page, "g5-check"); await btn(page, "Approve").click(); await toast(page, "Main shop is on Roam Plug");
  expect(sql(`select p.place_type || ' ' || p.status from partners.location l join places.place p on p.id = l.place_id where l.id = ${lit(s.shop)}`)).toContain("mechanic");
});
