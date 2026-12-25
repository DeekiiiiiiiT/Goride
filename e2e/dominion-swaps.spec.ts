import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { expectGoodLook } from "./fleetMaintenanceCheckHelpers";
import { lit, person, roamPerson, sql } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** Dominion's "Swaps to check": docs/plans/plug-partners-auto-parts.md §16.26, scenarios 12 to 14. */
const LIST = "**/admin/catalog/swap-groups?*"; const groups: string[] = [];
const card = (page: Page, text: string) => page.getByTestId("swap-group").filter({ hasText: text });
const tab = (page: Page, s: string) => page.getByTestId(`swaps-${s}`);
const dialog = (page: Page) => page.getByTestId("check-swap");
const shot = async (page: Page, name: string) => { const d = process.env.PARTNERS_SHOTS; if (d) { mkdirSync(d, { recursive: true }); await page.waitForTimeout(400); await page.screenshot({ path: join(d, `dominion-${test.info().project.name}-${name}.png`) }); } };
const good = async (page: Page, info: Parameters<typeof expectGoodLook>[1], name: string) => { await expectGoodLook(page, info, name); await shot(page, name); };
function group(n = 3) {
  const t = randomUUID().slice(0, 6).toUpperCase(), id = randomUUID(); groups.push(id); const parts: { id: string; name: string }[] = [];
  sql(`insert into public.part_interchange_group (id, code, fit_scope) values (${lit(id)}, ${lit(`DSW-${t}`)}, 'body')`);
  const add = () => { const pid = randomUUID(), maker = ["Brembo", "NiBK", "Toyota", "Bosch"][parts.length % 4], number = `W${parts.length + 1}-${t}`; sql(`insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision, interchange_group_id) select ${lit(pid)}, category_id, ${lit(`Pads ${t}`)}, ${lit(number)}, ${lit(maker)}, 'https://example.test/x', 'confirmed', ${lit(id)} from public.part_master limit 1`); parts.push({ id: pid, name: `${maker} ${number}` }); };
  for (let i = 0; i < n; i++) add(); return { id, t, parts, add };
}
const swaps = (part: string) => sql(`select count(*) from public.part_swaps(${lit(part)})`);
async function openList(page: Page) { await page.goto("/?page=parts-catalog&tab=add-parts"); await expect(page.getByTestId("add-parts-home")).toBeVisible({ timeout: 30_000 }); await page.getByTestId("ap-swaps").click(); await expect(page.getByTestId("swaps-to-check")).toBeVisible(); await expect(page.getByTestId("pdb-loading")).toHaveCount(0, { timeout: 30_000 }); }

test.afterAll(() => { if (groups.length) sql(`delete from public.part_master where interchange_group_id in (${groups.map(lit).join()}); delete from public.part_interchange_group where id in (${groups.map(lit).join()})`); });

test("w12: check, changed since, check again, take it back", async ({ page }, info) => {
  const g = group(); await page.goto("/?page=parts-catalog&tab=add-parts"); await expect(page.getByTestId("ap-swaps")).toContainText(/\d/, { timeout: 30_000 }); await good(page, info, "swaps-home"); await openList(page); await expect(card(page, g.t)).toContainText(g.parts[1].name); await good(page, info, "swaps-list");
  const theme = page.getByRole("button", { name: /Switch to (light|dark) mode/ }); await theme.click(); await good(page, info, "swaps-list-other-colours"); await theme.click();
  await card(page, g.t).getByRole("button", { name: "Check" }).click(); const yes = dialog(page).getByRole("button", { name: "They fit in place of each other" }); await expect(yes).toBeDisabled(); await good(page, info, "swaps-check");
  await dialog(page).getByLabel(g.parts[0].name, { exact: false }).first().check(); await dialog(page).getByLabel("How do you know?").fill("Same backing plate"); await expect(yes).toBeDisabled(); await dialog(page).getByRole("checkbox").nth(1).check(); await yes.click(); await expect(dialog(page)).toHaveCount(0); await expect(card(page, g.t)).toHaveCount(0);
  expect(Number(swaps(g.parts[0].id)) + Number(swaps(g.parts[1].id)) + Number(swaps(g.parts[2].id))).toBe(2); await tab(page, "checked").click(); await expect(card(page, g.t)).toContainText("Same backing plate"); await good(page, info, "swaps-checked");
  g.add(); await tab(page, "changed").click(); await page.reload(); await openList(page); await tab(page, "changed").click(); await expect(card(page, g.t)).toContainText(g.parts[3].name); await good(page, info, "swaps-changed"); expect(swaps(g.parts[3].id)).toBe("0");
  await card(page, g.t).getByRole("button", { name: "Check again" }).click(); await expect(dialog(page).getByRole("checkbox", { checked: true })).toHaveCount(2); for (const c of await dialog(page).getByRole("checkbox").all()) await c.check(); await yes.click(); await expect(dialog(page)).toHaveCount(0); expect(swaps(g.parts[3].id)).toBe("3");
  await tab(page, "checked").click(); await card(page, g.t).getByRole("button", { name: "Row actions" }).click(); await shot(page, "swaps-menu"); await page.getByRole("menuitem", { name: "Take it back" }).click(); await expect(card(page, g.t)).toHaveCount(0); expect(swaps(g.parts[0].id)).toBe("0"); await tab(page, "check").click(); await expect(card(page, g.t)).toBeVisible();
});

test("w13: one ticked, no reason, none of them, changed meanwhile, two people at once", async ({ page }, info) => {
  const g = group(2); await openList(page); await card(page, g.t).getByRole("button", { name: "Check" }).click(); const d = dialog(page); const yes = d.getByRole("button", { name: "They fit in place of each other" }), none = d.getByRole("button", { name: "None of them swap" });
  for (const c of await d.getByRole("checkbox").all()) await c.check(); await expect(yes).toBeDisabled(); await expect(none).toBeDisabled(); await d.getByLabel("How do you know?").fill("Fitted both"); g.add(); await yes.click(); await expect(d).toContainText("This group changed. Look again."); await good(page, info, "swaps-meanwhile"); expect(swaps(g.parts[0].id)).toBe("0");
  await d.getByRole("button", { name: "Close" }).click(); await expect(card(page, g.t)).toContainText(g.parts[2].name); await card(page, g.t).getByRole("button", { name: "Check" }).click();
  sql(`select public.set_part_swap_check(${lit(randomUUID())}, ${lit(g.id)}, array[${g.parts.map((p) => lit(p.id)).join()}]::uuid[], 'Someone else', public.swap_group_version(${lit(g.id)}))`); await d.getByLabel("How do you know?").fill("Different shapes"); await none.click(); await expect(d).toContainText("This group changed. Look again."); expect(swaps(g.parts[0].id)).toBe("2"); await page.keyboard.press("Escape"); await expect(d).toHaveCount(0);
  await tab(page, "checked").click(); await card(page, g.t).getByRole("button", { name: "Check again" }).click(); for (const c of await d.getByRole("checkbox").all()) await c.uncheck(); await none.click(); await expect(d).toHaveCount(0); expect(swaps(g.parts[0].id)).toBe("0"); await expect(card(page, g.t)).toContainText("Someone else");
});

test("w12: nothing to check, couldn't load, long words", async ({ page }, info) => {
  const mock = (body: unknown, status = 200) => page.route(LIST, (r) => r.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) }));
  await mock({ totals: { check: 0, checked: 0, changed: 0 }, items: [] }); await openList(page); await expect(page.getByText("Nothing to check.")).toBeVisible(); await good(page, info, "swaps-empty"); await page.unroute(LIST);
  const p = (n: number) => ({ id: randomUUID(), name: "x", maker: "AMakerWithAVeryLongNameThatHasNoSpacesInItAnywhere", partNumber: `XXXXXXXXXXXXXXXXXXXXXXXXXXXXXX-${n}`, kind: "oem", fits: null });
  await mock({ totals: { check: 240, checked: 0, changed: 0 }, items: [{ id: randomUUID(), name: "Left front upper control arm with ball joint and bushings, heavy duty, for lifted suspensions", cars: 1234, version: "v", how: null, checkedAt: null, checkedBy: null, parts: [1, 2, 3, 4, 5, 6].map(p) }] }); await openList(page); await expect(page.getByText("The first 1 of 240.")).toBeVisible(); await good(page, info, "swaps-long"); await page.getByRole("button", { name: "Check", exact: true }).click(); await good(page, info, "swaps-check-long"); await page.unroute(LIST);
  await mock({ error: "x" }, 500); await openList(page).catch(() => undefined); await expect(page.getByTestId("swaps-to-check").getByTestId("pdb-error")).toBeVisible({ timeout: 30_000 }); await page.unroute(LIST); await page.getByRole("button", { name: "Try again" }).click(); await expect(tab(page, "check")).toContainText(/\d/);
});

test("w14: an analyst looks but can't check; others see nothing", async ({ page }) => {
  const g = group(2); const at = `${TESTCOPY_API}/functions/v1/fleet-core/make-server-37f42386/admin/catalog/swap-groups`; const as = (t: string) => ({ Authorization: `Bearer ${t}`, "Content-Type": "application/json" }); const body = JSON.stringify({ partIds: g.parts.map((p) => p.id), how: "x y z", version: "v" });
  const stranger = await person("Some One"); for (const headers of [{}, as(stranger.session.access_token)]) { expect([401, 403]).toContain((await fetch(`${at}?state=check`, { headers })).status); expect([401, 403]).toContain((await fetch(`${at}/${g.id}/check`, { method: "POST", headers, body })).status); }
  const ana = await roamPerson("platform_analyst"); expect([401, 403]).toContain((await fetch(`${at}/${g.id}/check`, { method: "POST", headers: as(ana.session.access_token), body })).status); expect(swaps(g.parts[0].id)).toBe("0");
  // The server lets no analyst in yet (see dominion-fuel-server-rules.spec.ts), so only the screen is told the role.
  await page.addInitScript(() => { for (const k of Object.keys(localStorage)) { if (!k.startsWith("sb-") || !k.endsWith("-auth-token")) continue; const v = JSON.parse(localStorage.getItem(k)!); v.user.app_metadata = { provider: "email", role: "platform_analyst" }; v.user.user_metadata = {}; localStorage.setItem(k, JSON.stringify(v)); } });
  await openList(page); await expect(card(page, g.t)).toContainText(g.parts[0].name); await expect(page.getByTestId("swaps-to-check").getByRole("button", { name: "Check", exact: true })).toHaveCount(0);
});
