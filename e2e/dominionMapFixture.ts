import { execFileSync } from "node:child_process";
import type { Page } from "@playwright/test";
import { TESTCOPY_DB_CONTAINER } from "./testcopySlot";
import { sql, sqlFile } from "./placesChecks";

const PIXEL = Buffer.from("R0lGODlhAQABAIAAAN/s6wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==", "base64");
/** No real street pictures in checks: plain ones, so nothing outside the test copy is called. */
export const plainTiles = (page: Page) => page.route(/tile|basemaps|cartocdn/, (route) => (route.request().resourceType() === "image" ? route.fulfill({ contentType: "image/gif", body: PIXEL }) : route.fallback()));

/** Puts the fake map back: first borders live, one draft on Half Way Tree, no files or pins made by checks. */
export function resetMap() {
  // Live has this one row (the publish lock); the fake data has none, so every publish would say "busy".
  sqlFile(`begin;
insert into geo.publish_guard (id) values (1) on conflict (id) do update set started_at = null, holder = null;
update geo.boundaries b set current_version_id = v.id from geo.boundary_versions v where v.pcode = b.pcode and v.version = 1 and b.pcode like 'JM%' and b.pcode <> 'JM' and b.current_version_id is distinct from v.id;
update geo.boundary_versions set status = 'published' where version = 1;
delete from geo.publish_log where version_id in (select id from geo.boundary_versions where version > 1);
delete from geo.boundary_versions where version > 1 and not (pcode = 'JM0605' and version = 2);
update geo.boundary_versions set status = 'draft', checks = '{"valid": true, "vertex_count": 1312, "overlap_pct": 1.6, "overlap_with": "Cross Roads", "outside_parent_pct": 0.4, "outside_parent_name": "Saint Andrew", "area_change_pct": 12.1}' where pcode = 'JM0605' and version = 2;
delete from geo.import_runs where file_name like 'e2e-%';
delete from geo.pin_change where pin_id in (select id from geo.places where name like 'E2E%');
delete from geo.places where name like 'E2E%';
commit;`);
}
export const pieces = (pcode: string, version: number) => sql(`select st_numgeometries(geom) from geo.boundary_versions where pcode='${pcode}' and version=${version}`);
/** Any fake Google Maps: enough to see that Satellite asks for the picture and follows the street map. */
export const fakeGoogle = `window.google = { maps: { Map: function (el, o) { window.__sat = { made: o, moves: 0 }; el.dataset.sat = "1"; this.moveCamera = function (c) { window.__sat.moves += 1; window.__sat.last = c; }; }, importLibrary: function () { return Promise.resolve({}); } } };`;

/**
 * On the test copy the map function's own key is refused by the delivery function (live uses real secret keys), so
 * "what changes" and "publish" stop there with "Forbidden". This sends those two straight to the same delivery code
 * with the test copy's scheduled-job secret: real numbers and real publishing, on fake data.
 */
export async function realPublishing(page: Page) {
  const box = TESTCOPY_DB_CONTAINER.replace("supabase_db_", "supabase_edge_runtime_");
  const env = execFileSync("docker", ["inspect", box, "--format", "{{range .Config.Env}}{{println .}}{{end}}"], { encoding: "utf8" });
  const value = (key: string) => env.match(new RegExp(`^${key}=(.*)$`, "m"))?.[1].trim() || "";
  const base = `http://127.0.0.1:${value("SUPABASE_INTERNAL_HOST_PORT")}/functions/v1/delivery/internal/geo`;
  await page.route(/\/versions\/[^/]+\/(impact|publish)$/, async (route) => {
    const [, pcode, version_id, step] = route.request().url().match(/boundaries\/([^/]+)\/versions\/([^/]+)\/(\w+)$/)!;
    const sent = route.request().postDataJSON() || {};
    const answer = await fetch(`${base}/${step === "impact" ? "impact" : "apply"}`, { method: "POST", headers: { "Content-Type": "application/json", "x-fleet-cron-secret": value("FLEET_CRON_SECRET") }, body: JSON.stringify({ pcode, version_id, confirm_name: sent.confirm_name ?? null }) });
    await route.fulfill({ status: answer.status, contentType: "application/json", body: await answer.text() });
  });
}
