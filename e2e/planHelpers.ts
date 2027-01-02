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

/** Every custom package out again, used or not. Call once nobody is on one. */
export const dropCustom = () => sql(`begin; set local session_replication_role = replica;
  delete from fleet.package_version_features where version_id in (select v.id from fleet.package_versions v join fleet.packages p on p.id = v.package_id where p.level='custom');
  delete from fleet.package_versions where package_id in (select id from fleet.packages where level='custom'); delete from fleet.packages where level='custom'; commit;`);
/** What each company runs in the fake data. */
const SERVICES = { [HARBOUR]: "{rideshare}", [PALM]: "{rental}" };
/** On a level now, for these services, as if it always was: no wait for a Monday. */
export function putOn(org: string, level: "starter" | "standard" | "complete", ...lines: ("rideshare" | "rental")[]) {
  sql(`begin; set local session_replication_role = replica;
    delete from fleet.company_feature_changes where organization_id=${q(org)}; delete from fleet.company_plan_lines where plan_id in (select id from fleet.company_plans where organization_id=${q(org)}); delete from fleet.company_plans where organization_id=${q(org)} and state <> 'current';
    update fleet.company_plans set level=${q(level)}, row_version=row_version+1, pays_from=null, bills_from=fleet.plan_month(fleet.plan_today()), bills_done=fleet.plan_month(fleet.plan_today()) where organization_id=${q(org)}; update public.organizations set service_lines=${q(`{${lines.join(",")}}`)} where id=${q(org)};
    insert into fleet.company_plan_lines (plan_id, service_line, version_id, charged, price_minor, min_charge_minor, bands, months_paid, reads_per_driver, reads_min)
      select c.id, p.service_line, v.id, v.charged, v.price_minor, v.min_charge_minor, v.bands, v.months_paid, v.reads_per_driver, v.reads_min from fleet.company_plans c, fleet.packages p join fleet.package_versions v on v.id = p.current_version_id
      where c.organization_id=${q(org)} and p.level=${q(level)} and p.service_line = any (${q(`{${lines.join(",")}}`)}::text[]);
    set local session_replication_role = origin; select fleet.plan_write_copy(${q(org)}); commit;`);
}
/** Every line package can be had. */
export const sell = () => sql(`begin; set local session_replication_role = replica; update fleet.packages set state='live' where service_line is not null; update fleet.plan_settings set selling=true, mode='on', sold_on=fleet.plan_month(fleet.plan_today()); commit;`);
/** Made-up details: nobody can pay into them. */
export const BANK = { bank: "Test Bank", branch: "Test Branch", name: "Made-up Company Ltd", number: "000 000 001", type: "Current" };
export const setBank = () => sql(`update fleet.plan_settings set bank=${q(JSON.stringify(BANK))}::jsonb`);
/** A monthly bill made this many days ago, for the month this many back. 15 days: late. 29 days: look only. Gives its id. */
export function bill(org: string, daysAgo: number, monthsBack = 0) {
  const id = sql(`select (b).id from (select fleet.plan_bill_make(c.organization_id, 'month', m.day, m.day, fleet.plan_today() - ${daysAgo}, 'Roam schedule', c.id, fleet.plan_agreed(c.id), null) as b
    from fleet.company_plans c, (select (fleet.plan_month(fleet.plan_today()) - interval '${monthsBack} months')::date as day) m where c.organization_id=${q(org)} and c.state='current') x`);
  sql(`select fleet.plan_hourly_one(${q(org)}, fleet.plan_today())`);
  return id;
}
/** In the free days, or this many days after them (the 30 days began `day` days ago: day 1 is the first). */
export function trialDay(org: string, day: number, ...lines: ("rideshare" | "rental")[]) {
  putOn(org, "standard", ...lines);
  sql(`update fleet.company_plans set bills_from=null, bills_done=null where organization_id=${q(org)}`); // nobody is billed in their free days
  sql(`begin; delete from fleet.bill_notices where organization_id=${q(org)}; set local session_replication_role = replica; delete from fleet.company_trials where organization_id=${q(org)}; set local session_replication_role = origin;
    insert into fleet.company_trials (organization_id, owner_login, started_on, ends_on) values (${q(org)}, (select owner_id from public.organizations where id=${q(org)}), fleet.plan_today() - ${day - 1}, fleet.plan_today() - ${day - 1} + 29); commit;`);
  sql(`select fleet.plan_hourly_one(${q(org)}, fleet.plan_today())`);
}
/** Every package, price, change and kept item as the fake data has it. Call before and after. */
export function resetPlans() {
  sql(`begin;
    delete from fleet.driver_work_review_actions where review_id in (select id from fleet.driver_work_review where feature_key is not null);
    delete from fleet.driver_work_review where feature_key is not null;
    delete from fleet.plan_requests; delete from fleet.company_feature_changes; delete from fleet.company_plan_features;
    set local session_replication_role = replica; -- put back in one go: the rules look at the finished plan, not at the steps
    delete from fleet.company_count_vehicles; delete from fleet.company_counts; delete from fleet.company_plan_lines; delete from fleet.company_plans where state <> 'current';
    update fleet.product_features set paused_at=null, paused_by=null, paused_why=null, taken_away_at=null, taken_away_by=null, taken_away_why=null, charged_by=case key when 'tracking' then 'tracked_car' when 'gas_card_updates' then 'card' when 'rental' then 'company' else 'car' end, extra_price_minor=case when key in ('base', 'gas_card_updates', 'tracking', 'rental') then null else 35000 end where part_of is null;
    delete from fleet.payment_uses; delete from fleet.payments; delete from fleet.bill_additions; delete from fleet.bills;
    delete from fleet.bill_notices; delete from fleet.more_time; delete from fleet.company_trials; delete from fleet.company_standings;
    update fleet.plan_settings set mode='watch', selling=false, sold_on=null, bank=null, bill_number=0, trial_days=30;
    update fleet.company_plans set level='staff', keep_free=true, pays_from=null, bills_from=null, bills_done=null, paid_by='month', year_from=null, year_to=null, year_paid_minor=null, year_again=false, stops_on=null, extra_reads=0, extra_reads_price_minor=null;
    insert into fleet.company_plan_lines (plan_id, version_id, charged, price_minor, min_charge_minor, bands, months_paid, reads_per_driver, reads_min)
      select c.id, v.id, v.charged, v.price_minor, v.min_charge_minor, v.bands, v.months_paid, v.reads_per_driver, v.reads_min from fleet.company_plans c, fleet.packages p join fleet.package_versions v on v.id = p.current_version_id where p.level = 'staff';
    update public.organizations o set service_lines = k.lines from (values ${Object.entries(SERVICES).map(([id, l]) => `(${q(id)}::uuid, ${q(l)}::text[])`).join(", ")}) k (id, lines) where o.id = k.id;
    set local session_replication_role = origin;
    select fleet.plan_stand_all(); select fleet.plan_write_copy(organization_id) from fleet.company_plans where state='current';
    delete from fleet.plan_commands; commit;`);
}
/** Turned off right now, without the wait for Monday a real move down has. */
export const off = (org: string, ...features: string[]) => sql(`insert into fleet.company_plan_features (organization_id, feature_key, kind, why, made_by)
  select ${q(org)}, f, 'off', 'check', 'check' from unnest(array[${features.map(q).join(",")}]) f on conflict do nothing; select fleet.plan_write_copy(${q(org)})`);
export const backOn = (org: string, ...features: string[]) => sql(`delete from fleet.company_plan_features where organization_id=${q(org)} and feature_key in (${features.map(q).join(",")}); select fleet.plan_write_copy(${q(org)})`);
/** Long enough for every server copy to ask again (PLAN_CACHE_MS in the test copy). */
export const settle = () => new Promise((r) => setTimeout(r, 1800));

/** The packages as the fake data has them, kept aside while a check edits them. */
const KEPT = ["packages", "package_versions", "package_version_features"];
export const keepPackages = () => sql(`create schema if not exists check_keep; ${KEPT.map((t) => `create table if not exists check_keep.${t} as table fleet.${t};`).join(" ")} update check_keep.packages set state='draft' where service_line is not null;`); // drafts, as the fake data has them, even after a run that was stopped halfway
export function putPackagesBack(done = false) {
  resetPlans();
  sql(`begin; set local session_replication_role = replica;
    ${[...KEPT].reverse().map((t) => `delete from fleet.${t};`).join(" ")}
    ${KEPT.map((t) => `insert into fleet.${t} select * from check_keep.${t};`).join(" ")}
    commit; ${done ? "drop schema check_keep cascade;" : ""}`);
}
