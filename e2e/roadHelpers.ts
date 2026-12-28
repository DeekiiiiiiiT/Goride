import { randomUUID } from "node:crypto";
import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { contrast, healthy, isPhone, setDark, sql } from "./placesChecks";
import { TESTCOPY_SLOT } from "./testcopySlot";

export { contrast, expect, healthy, isPhone, setDark, sql };
export const lit = (v: string) => `'${v.replace(/'/g, "''")}'`;
export const json = <T,>(q: string) => JSON.parse(sql(q) || "null") as T;
export const word = () => Array.from({ length: 6 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("");
export type Town = { id: string; name: string; lat: number; lng: number };
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** Everything a test makes is its own, and is taken away after it. */
export class Road {
  private towns: string[] = [];
  ids = () => this.towns;
  town(name = `Zz${word()}`, at = { lat: 18.05 + Math.random() * 0.2, lng: -77.6 + Math.random() * 0.4 }): Town {
    const id = `JM95${randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;
    sql(`insert into geo.boundaries (pcode, admin_level, name, slug, parent_pcode, center_lat, center_lng) values (${lit(id)}, 3, ${lit(name)}, ${lit(id.toLowerCase())}, 'JM9101', ${at.lat}, ${at.lng})`);
    this.towns.push(id);
    return { id, name, ...at };
  }
  /** A stand by the town, on the map unless said otherwise. */
  stand(t: Town, name = `Zz${word()} Stand`, onMap = true) {
    const id = `e2eroad-${randomUUID()}`;
    sql(`insert into places.place (id, place_type, name, lat, lng, country, status, pin_state, verified_at) values (${lit(id)}, 'taxi_stand', ${lit(name)}, ${t.lat + 0.001}, ${t.lng}, 'JM', ${onMap ? "'verified', 'confirmed', now()" : "'pending', 'unchecked', null"}); select places.refresh_public_place(${lit(id)});`);
    return { id, name };
  }
  /** A route to check, as a file leaves it. */
  route(a: Town, b: Town, o: { fare?: number; sure?: boolean; type?: string } = {}) {
    const id = randomUUID();
    sql(`insert into places.route (id, country, type, type_sure, town_a, town_b) values ('${id}', 'JM', ${lit(o.type || "route_taxi")}, ${o.sure ?? true}, ${lit(a.id)}, ${lit(b.id)});
      insert into places.route_way (route_id, way, state) values ('${id}', 'ab', 'to_check'), ('${id}', 'ba', 'unknown') on conflict (route_id, way) do update set state = excluded.state;
      ${o.fare ? `update places.route_way set fare_next = ${o.fare}, fare_from = 'file' where route_id = '${id}' and way = 'ab';` : ""}`);
    return id;
  }
  /** Checked, with its stand, and out in Roam Plug. */
  live(a: Town, b: Town, fare: number) {
    const id = this.route(a, b), stand = this.stand(a);
    sql(`insert into places.route_stand (route_id, route_end, place_id) values ('${id}', 'a', ${lit(stand.id)}); update places.route_way set state = 'published', checked_at = now(), published_at = now() where route_id = '${id}' and way = 'ab';
      insert into places.route_fare (route_id, way, amount, currency, checked_on) values ('${id}', 'ab', ${fare}, 'JMD', current_date);`);
    return { id, stand };
  }
  done() {
    const list = this.towns.map(lit).join(",");
    if (list) sql(`delete from places.route where town_a in (${list}) or town_b in (${list}); delete from geo.town_name where pcode in (${list}); delete from geo.boundaries where pcode in (${list});`);
  }
}
export const test = base.extend<{ road: Road }>({
  // eslint-disable-next-line no-empty-pattern
  road: async ({}, use) => { const road = new Road(); await use(road); road.done(); },
  page: async ({ page }, use) => {
    const broken: string[] = [];
    page.on("pageerror", (e) => broken.push(e.message));
    await page.route(/basemaps|tile\.openstreetmap|cartocdn|maptiler|arcgis/, (r) => r.fulfill({ body: PIXEL, contentType: "image/png" }));
    await page.route(/^https:\/\/photon\.komoot\.io\//, (r) => r.fulfill({ json: { features: [] } })); // the place search is an outside service: never called from a check
    await use(page);
    expect(broken).toEqual([]);
  },
});
export const person = () => { const id = randomUUID(); sql(`insert into auth.users (id, instance_id, aud, role, email) values ('${id}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e2e-${id}@local.test'); insert into explorer.profile (user_id) values ('${id}') on conflict do nothing;`); return id; };
export async function go(page: Page, q = "") { await page.goto(`/?page=places-routes${q}`); await expect(page.locator(".pr-head h1")).toBeVisible({ timeout: 30_000 }); }
/** The button in reach: the head's on a wide screen, the bottom one on a phone. */
export const main = (page: Page, name: string | RegExp) => page.locator(isPhone(page) ? ".pr-foot" : ".pm-page").getByRole("button", { name, exact: typeof name === "string" }).first();
/** On Routes' first page. On a phone it's behind More: Taxi stands is the one button there. */
export async function addRoute(page: Page) { if (isPhone(page)) { await page.getByRole("button", { name: "More", exact: true }).click(); await page.getByRole("dialog", { name: "More" }).getByRole("button", { name: "Add a route" }).click(); } else await main(page, "Add a route").click(); }
export const pop = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
export async function pickTown(page: Page, box: Locator, t: Town, title: string) {
  await box.click();
  const list = pop(page, title);
  await list.getByRole("textbox", { name: "Search a town" }).fill(t.name.slice(0, 5));
  await list.getByRole("button", { name: new RegExp(`^${t.name}`) }).click();
}
/** What Roam Plug itself answers. */
export async function plug<T>(path: string): Promise<T> {
  const port = { a: 54321, b: 54421, c: 54521 }[TESTCOPY_SLOT as "a"];
  const r = await fetch(`http://127.0.0.1:${port}/functions/v1/platform-catalog${path}`);
  return r.json() as Promise<T>;
}
/** A picture of the page, only when asked for. */
export const shot = async (page: Page, name: string, info: { project: { name: string } }) => { if (process.env.ROAD_SHOTS) await page.screenshot({ path: `${process.env.ROAD_SHOTS}/${info.project.name}-${name}.png`, fullPage: !(await page.getByRole("dialog").count()) }); };
