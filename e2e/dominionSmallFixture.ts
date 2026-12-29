import type { FullConfig } from "@playwright/test";
import loadPlaces from "./dominionPlacesFixture";
import signIn, { signInAs } from "./dominionTestcopySignIn";
import { sql, sqlFile } from "./placesChecks";
import { TESTCOPY_SLOT } from "./testcopySlot";

/** A made-up Sydenham for the small community checks: one for each screen size, so they can run side by side. TEST COPY only. */
export const SIZES = ["desktop", "tablet", "phone"] as const;
export type World = ReturnType<typeof world>;
export function world(size: string) {
  const n = Math.max(0, SIZES.indexOf(size as never)), tail = ["", " Tab", " Fone"][n], code = (k: number) => `JM08P${n}${k}`, lng = (x: number) => Number((x - n * 0.1).toFixed(5));
  return {
    n, lng, parent: `JM0807${n + 1}8`, beside: `JM0807${n + 1}9`, parentName: `Sydenham${tail}`, besideName: `Ensom City${tail}`,
    magil: { code: code(48), name: `Magil Palms${tail}`, lat: 17.97941, lng: lng(-76.98834) }, horizon: { code: code(47), name: `Horizon Park${tail}`, lat: 17.988, lng: lng(-76.988) },
    meadows: { code: code(50), name: `White Water Meadows${tail}`, lat: 17.9855, lng: lng(-76.996) }, homestead: { code: code(51), name: `Homestead${tail}`, lat: 17.9905, lng: lng(-76.98) },
    edge: { code: code(52), name: `Far Edge${tail}`, lat: 17.97, lng: lng(-76.985) },
  };
}
export const ring = (w: number, s: number, e: number, n: number) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
export const shape = (w: number, s: number, e: number, n: number) => ({ type: "Polygon", coordinates: [ring(w, s, e, n)] });
/** About 200 m each way round a place. */
export const round = (at: { lat: number; lng: number }, by = 0.002) => shape(at.lng - by, at.lat - by, at.lng + by, at.lat + by);

/** Horizon Park has a border, Homestead a draft, the others nothing. */
export function resetSmall(w: World) {
  sqlFile(`begin;
delete from geo.small_border_log where pcode like 'JM08P${w.n}%'; delete from geo.small_border where pcode like 'JM08P${w.n}%';
select geo.publish_small_border('${w.horizon.code}', geo.save_small_border('${w.horizon.code}', '${JSON.stringify(round(w.horizon))}', 'Drawn in Dominion. Detail: full', null), false, null);
select geo.save_small_border('${w.homestead.code}', '${JSON.stringify(round(w.homestead))}', 'Drawn in Dominion. Detail: full', null);
commit;`);
}
const CLEAR = `delete from places.route where town_a like 'JM08P%'; delete from geo.small_border_log where pcode like 'JM08P%'; delete from geo.small_border where pcode like 'JM08P%';
  delete from geo.boundaries where pcode like 'JM08P%'; update geo.boundaries set current_version_id = null where pcode like 'JM0807%'; delete from geo.boundary_versions where pcode like 'JM0807%'; delete from geo.boundaries where pcode like 'JM0807__'; delete from geo.boundaries where pcode = 'JM0807'; delete from geo.import_runs where file_name like 'e2e-small-%';`;
export const clearSmall = () => sql(CLEAR);
export function loadSmall() {
  clearSmall();
  sql(`insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values ('JM0807', 2, 'JM08', 'Spanish Town', 'e2e-spanish-town', 17.99, -76.99)`);
  for (const size of SIZES) {
    const w = world(size), area = (code: string, name: string, west: number, east: number) => `insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values ('${code}', 3, 'JM0807', '${name}', '${code.toLowerCase()}', 17.985, ${(west + east) / 2});
      insert into geo.boundary_versions (pcode, version, geom, geom_display, area_sqkm, source, status) select '${code}', 1, g, g, st_area(g::geography) / 1000000, 'cod-ab', 'published' from (select st_multi(st_makeenvelope(${west}, 17.974, ${east}, 17.995, 4326)) g) x;
      update geo.boundaries set current_version_id = (select id from geo.boundary_versions where pcode = '${code}') where pcode = '${code}';`;
    sql(area(w.parent, w.parentName, w.lng(-77), w.lng(-76.975)) + area(w.beside, w.besideName, w.lng(-76.975), w.lng(-76.955))
      + [w.magil, w.horizon, w.meadows, w.homestead, w.edge].map((p) => `insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values ('${p.code}', 4, '${w.parent}', '${p.name}', '${p.code.toLowerCase()}', ${p.lat}, ${p.lng});`).join(""));
    // A taxi that leaves from anywhere in Magil Palms, live in Roam Plug.
    sql(`do $$ declare me uuid := (select id from auth.users where email = 'testdominion-owner@local.test'); r uuid; s timestamptz; begin
      r := (places.add_route('JM', 'route_taxi', '${w.magil.code}', '${w.beside}', null, 150, me) ->> 'id')::uuid; select updated_at into s from places.route where id = r;
      perform places.save_way(r, 'ab', s, me, true, '{"anywhere": true, "ready": true}'); select updated_at into s from places.route where id = r; perform places.publish_route(r, s, me); end $$`);
    resetSmall(w);
  }
}
export const route = (w: World) => sql(`select id from places.route where town_a = '${w.magil.code}' or town_b = '${w.magil.code}'`);
export const VIEWER = `test-results/.dominion-testcopy-viewer-${TESTCOPY_SLOT}.json`;

/** SMALL_KEEP=1 leaves the made-up places there afterwards, for a person to try. */
export default async function setup(config: FullConfig) {
  loadPlaces();
  loadSmall();
  const url = String(config.projects[0]?.use.baseURL ?? ""), door = (level: number) => sql(`update platform.roles set level = ${level} where name = 'platform_analyst'`);
  await signIn(config);
  // Analysts may look but not change. The door to the server wants level 900, so they are let in for the run (as in dominionRoadsSetup).
  door(900);
  await signInAs("dominionAnalyst", url, VIEWER);
  return () => { door(500); if (process.env.SMALL_KEEP === "1") loadSmall(); else clearSmall(); };
}
