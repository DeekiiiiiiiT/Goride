import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { lit, roamPerson, sql, store } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** A Plug Partners shop in Dominion's Register: seen, never changed here. docs/plans/plug-store-stock.md §9, scenario 21. */
test("a store's shop is read-only, and a change from anywhere is refused in plain words", async ({ page }) => {
  const s = await store(), roam = await roamPerson("platform_owner"), name = `Partner shop ${randomUUID().slice(0, 6)}`;
  sql(`update partners.location set name = ${lit(name)}, phone = '876-555-0101', lat = ${17.71 + Math.random() / 10}, lng = ${-77.6 + Math.random() / 10} where id = ${lit(s.shop)}; select partners.admin_check_shop(${lit(roam.id)}, l.id, 'ok', null, partners.plug_print(l), null, ${lit(randomUUID())}) from partners.location l where l.id = ${lit(s.shop)}`);
  const place = sql(`select place_id from partners.location where id = ${lit(s.shop)}`); let auth = "", key = "";
  page.on("request", (r) => { const h = r.headers(); if (r.url().includes("/admin/register") && h.authorization) { auth = h.authorization; key = h.apikey ?? ""; } });
  await page.goto(`/?page=places-register&q=${encodeURIComponent(name)}&place=${place}`); const drawer = page.getByRole("dialog").filter({ hasText: "Kept in Roam Plug Partners. Change it there." }); await expect(drawer).toBeVisible({ timeout: 30_000 });
  await expect(drawer.getByText("876-555-0101")).toBeVisible(); for (const n of ["Edit", "Verify", "Confirm pin", "Merge"]) await expect(drawer.getByRole("button", { name: n, exact: true })).toHaveCount(0);
  const d = process.env.PARTNERS_SHOTS; if (d) { mkdirSync(d, { recursive: true }); await page.waitForTimeout(500); await page.screenshot({ path: join(d, `dominion-${test.info().project.name}-partner-shop.png`) }); }
  const r = await page.request.patch(`${TESTCOPY_API}/functions/v1/explorer/admin/register/${place}`, { headers: { authorization: auth, apikey: key }, data: { name: "Changed here", reason: "test" } });
  expect([r.status(), (await r.json()).error]).toEqual([409, "This shop is kept in Roam Plug Partners. Change it there."]); expect(sql(`select name from places.place where id = ${lit(place)}`)).toBe(name);
});
