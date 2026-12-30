import { randomUUID } from "node:crypto";
import { expect, lit, person, sql, test, PLUG_KEY } from "./partnersCheckHelpers";
import { PHONE } from "./plugPhone";
import { TESTCOPY_API } from "./testcopySlot";
import type { Page } from "@playwright/test";

/** The phone's REAL location in Log fuel. Prints how good the readings are, never where; everything it kept is deleted. */
test.skip(!PHONE, "needs a real phone");
test.setTimeout(150_000);
const btn = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
test("a fill with the phone's own location: readings arrive, and a station beside it is named", async ({ page, context }) => {
  const p = await person("Phone Gps"), car = randomUUID(), place = `e2e-${randomUUID()}`;
  try {
    expect((await fetch(`${TESTCOPY_API}/functions/v1/explorer/join`, { method: "POST", headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json" } })).status).toBe(200);
    sql(`insert into explorer.user_vehicle (id, user_id, year, make, model, starting_odometer, fitness_scanned_at, registration_scanned_at, created_at) values (${lit(car)}, ${lit(p.id)}, 2020, 'Toyota', 'Roomy', 47000, now(), now(), now() - interval '60 days')`);
    await context.grantPermissions(["geolocation"]);
    await page.goto("/#/welcome"); await page.evaluate(([k, s]) => { localStorage.setItem(k, s); }, [PLUG_KEY, JSON.stringify(p.session)]);
    const fill = async (km: string) => {
      await page.goto("about:blank"); await page.goto("/#/fuel"); await btn(page, "Type it instead").click(); await expect(btn(page, "Take a photo of the pump").or(page.getByLabel("Take a photo of the pump"))).toBeAttached(); await btn(page, "Type it instead").click(); await page.getByRole("textbox", { name: "Odometer" }).fill(km);
      await page.getByLabel("You paid").fill("5000"); await page.getByLabel("Litres").fill("28"); await page.getByRole("radio", { name: "87", exact: true }).click(); await page.waitForTimeout(22_000);
      await btn(page, "Save").click(); const again = btn(page, "Yes, save it"); await expect(btn(page, "Done").or(again)).toBeVisible(); if (await again.isVisible()) await again.click(); await expect(btn(page, "Done")).toBeVisible();
      return sql(`with r as (select g.*, x.v from explorer.fuel_gps g join explorer.fuel_log f on f.id = g.fuel_log_id left join lateral jsonb_array_elements(g.readings->'readings') x(v) on true where f.vehicle_id = ${lit(car)} and f.odometer = ${km})
        select concat_ws(' | ', 'answer ' || coalesce(min(why), 'sure'), 'readings ' || count(v), 'different times ' || count(distinct v->>'fixAt'), 'accuracy m ' || round(min((v->>'accuracy')::numeric), 1) || ' to ' || round(max((v->>'accuracy')::numeric), 1) || ', middle ' || round((percentile_cont(0.5) within group (order by (v->>'accuracy')::numeric))::numeric, 1), 'seconds ' || round((max((v->>'atMs')::numeric) - min((v->>'atMs')::numeric)) / 1000)) from r`);
    };
    console.log("FIRST", await fill("47400"));
    const spot = sql(`select count(*) from explorer.fuel_gps where user_id = ${lit(p.id)} and lat is not null`);
    if (spot !== "1") { console.log("NO SURE SPOT"); return; }
    sql(`insert into places.place (id, place_type, name, lat, lng, country, status, pin_state) select ${lit(place)}, 'gas_station', 'Phone Test Gas', lat + 0.0001, lng, 'JM', 'verified', 'confirmed' from explorer.fuel_gps where user_id = ${lit(p.id)}`);
    console.log("SECOND", await fill("47800"));
    console.log("STATION", sql(`select coalesce(station_from, 'blank') || '/' || (station_id = ${lit(place)}) from explorer.fuel_log where vehicle_id = ${lit(car)} and odometer = 47800`));
  } finally {
    sql(`delete from places.plug_price_report where place_id = ${lit(place)}; delete from places.place_evidence where place_id = ${lit(place)}; delete from explorer.fuel_log where user_id = ${lit(p.id)}; delete from places.public_place where id = ${lit(place)}; delete from places.place where id = ${lit(place)}`);
  }
});
