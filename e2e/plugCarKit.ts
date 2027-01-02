import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { lit, person, PLUG_KEY, sql, type Person } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** The car these checks' customers have. Roam Plug shows only the parts for the person's own vehicle. */
let car = "";
export function theCar() {
  if (car) return car; car = randomUUID();
  sql(`insert into public.vehicle_catalog (id, make, model, production_start_year, production_end_year) values (${lit(car)}, 'Toyota', ${lit(`Roomy ${car.slice(0, 6)}`)}, 2012, 2022)`); return car;
}
export const hasCar = (p: Person) => sql(`insert into explorer.user_vehicle (user_id, year, make, model, nickname, catalog_variant_id, label_state) values (${lit(p.id)}, 2018, 'Toyota', 'Roomy', 'Blue Roomy', ${lit(theCar())}, 'confirmed')`);
/** Someone with that car, signed in on these pages. */
export async function driver(...pages: Page[]) {
  const p = await person("Cara Customer"), r = await fetch(`${TESTCOPY_API}/functions/v1/explorer/join`, { method: "POST", headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json" }, body: "{}" }); if (!r.ok) throw new Error(await r.text());
  hasCar(p); const on = (page: Page) => page.addInitScript(([k, s]) => { if (location.protocol !== "about:" && !localStorage.getItem(k)) localStorage.setItem(k, s); }, [PLUG_KEY, JSON.stringify(p.session)]); for (const page of pages) await on(page); return on;
}
/** This shop's item is a part Roam knows, and it's for that car. */
export function forTheCar(item: string): string {
  const id = randomUUID(), group = randomUUID();
  sql(`insert into public.part_interchange_group (id, code, fit_scope) values (${lit(group)}, ${lit(`E2E-${group}`)}, 'body');
    insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision, interchange_group_id) select ${lit(id)}, (select id from public.part_category limit 1), i.name, ${lit(id.slice(0, 13))}, 'Toyota', 'https://example.test/x', 'confirmed', ${lit(group)} from partners.stock_item i where i.id = ${lit(item)};
    insert into public.part_listing (interchange_group_id, vehicle_catalog_id, year_from, year_to, evidence_url) values (${lit(group)}, ${lit(theCar())}, 2012, 2022, 'https://example.test/x');
    update partners.stock_item set part_master_id = ${lit(id)} where id = ${lit(item)}`); return id;
}
