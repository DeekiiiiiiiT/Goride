import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { totp } from "./dominionTestcopySignIn";
import { caller, q, runtime, signIn, sql } from "./driverPayCheckHelpers";
import { TESTCOPY_API, TESTCOPY_LOGINS } from "./testcopySlot";

/** Packages (docs/plans/fleet-packages.md) on the TEST COPY only. */
export { caller, q, signIn, sql };
export const HARBOUR = "a7e50000-0000-4000-8000-000000000001";
export const PALM = "a7e50000-0000-4000-8000-0000000000a1";
export const ANDRE = "a7e50001-0000-4000-8000-000000000003";
export const email = (key: string) => JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")).accounts[key].email as string;
export const as = async (key: string) => caller(await signIn(key, email(key)));

/** Roam staff finish the two-step sign-in, as they do on the page. */
export async function asStaff(key: "dominionOwner" | "dominionAnalyst") {
  const logins = JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8"));
  const first = await signIn(key, email(key));
  const auth = async (path: string, token: string, body?: unknown) => (await fetch(`${TESTCOPY_API}/auth/v1${path}`, {
    method: body === undefined ? "GET" : "POST", headers: { apikey: runtime("SUPABASE_ANON_KEY"), Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  })).json();
  const factor = (await auth("/user", first)).factors?.[0]?.id as string;
  const challenge = (await auth(`/factors/${factor}/challenge`, first, {})).id as string;
  const done = await auth(`/factors/${factor}/verify`, first, { challenge_id: challenge, code: totp(logins.dominionTotpSecret) });
  if (!done.access_token) throw new Error(`two-step sign-in failed: ${JSON.stringify(done).slice(0, 200)}`);
  return caller(done.access_token as string);
}
/** One change, the way the Fleet Admin page sends it. */
export const change = (staff: ReturnType<typeof caller>) => (action: string, data: Record<string, unknown> = {}, organizationId?: string, key = randomUUID()) =>
  staff("POST", "/fleet-core/fleet-admin/packages/change", { key, action, organizationId, data });
export const stampOf = (org: string) => sql(`select id || ':' || row_version from fleet.company_plans where organization_id=${q(org)} and state='current'`);

/** Every package, price, change and kept item as the fake data has it. Call before and after. */
export function resetPlans() {
  sql(`begin;
    delete from fleet.driver_work_review_actions where review_id in (select id from fleet.driver_work_review where feature_key is not null);
    delete from fleet.driver_work_review where feature_key is not null;
    delete from fleet.plan_requests; delete from fleet.company_feature_changes; delete from fleet.company_plan_features;
    delete from fleet.company_plans where state <> 'current';
    update fleet.product_features set paused_at=null, paused_by=null, paused_why=null, taken_away_at=null, taken_away_by=null, taken_away_why=null, extra_price_minor=null;
    update fleet.plan_settings set mode='watch';
    update fleet.company_plans c set version_id = v.id, price_minor=null, min_charge_minor=null, extra_reads=0, extra_reads_price_minor=null, next_price_minor=null, next_price_on=null
      from fleet.packages p join fleet.package_versions v on v.id = p.current_version_id where p.staff_only;
    select fleet.plan_write_copy(organization_id) from fleet.company_plans where state='current';
    delete from fleet.plan_commands; commit;`);
}
/** Turned off right now, without the wait for Monday a real move down has. */
export const off = (org: string, ...features: string[]) => sql(`insert into fleet.company_plan_features (organization_id, feature_key, kind, why, made_by)
  select ${q(org)}, f, 'off', 'check', 'check' from unnest(array[${features.map(q).join(",")}]) f on conflict do nothing; select fleet.plan_write_copy(${q(org)})`);
export const backOn = (org: string, ...features: string[]) => sql(`delete from fleet.company_plan_features where organization_id=${q(org)} and feature_key in (${features.map(q).join(",")}); select fleet.plan_write_copy(${q(org)})`);
/** Long enough for every server copy to ask again (PLAN_CACHE_MS in the test copy). */
export const settle = () => new Promise((r) => setTimeout(r, 1800));

/** The four packages as the fake data has them, kept aside while a check edits them. */
const KEPT = ["packages", "package_versions", "package_version_features"];
export const keepPackages = () => sql(`create schema if not exists check_keep; ${KEPT.map((t) => `create table if not exists check_keep.${t} as table fleet.${t};`).join(" ")}`);
export function putPackagesBack(done = false) {
  resetPlans();
  sql(`begin; set local session_replication_role = replica;
    ${[...KEPT].reverse().map((t) => `delete from fleet.${t};`).join(" ")}
    ${KEPT.map((t) => `insert into fleet.${t} select * from check_keep.${t};`).join(" ")}
    commit; ${done ? "drop schema check_keep cascade;" : ""}`);
}
