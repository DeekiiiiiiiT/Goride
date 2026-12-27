import type { FullConfig } from "@playwright/test";
import { signInAs } from "./dominionTestcopySignIn";
import { readFileSync } from "node:fs";
import { sql, sqlFile } from "./placesChecks";
import { TESTCOPY_LOGINS, TESTCOPY_SLOT } from "./testcopySlot";

export const STATE = { analyst: `test-results/.dominion-testcopy-analyst-${TESTCOPY_SLOT}.json`, support: `test-results/.dominion-testcopy-support-${TESTCOPY_SLOT}.json` };
/** The two people who aren't the owner, made here when this copy doesn't have them. Same code key as the owner's; the analyst's own password for both. */
const PEOPLE = [["a7e50001-0000-4000-8000-000000000025", "testdominion-analyst@local.test", "platform_analyst"], ["a7e50001-0000-4000-8000-000000000026", "testdominion-support@local.test", "platform_support"]] as const;
const OWNER = "a7e50001-0000-4000-8000-000000000005";
function people() {
  const password = JSON.parse(readFileSync(TESTCOPY_LOGINS, "utf8")).accounts.dominionAnalyst.password.replace(/'/g, "''");
  for (const [id, email, role] of PEOPLE) sqlFile(`insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, confirmation_token, recovery_token, email_change_token_new, email_change_token_current, email_change, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      values ('00000000-0000-0000-0000-000000000000', '${id}', 'authenticated', 'authenticated', '${email}', '', now(), '', '', '', '', '', '{"provider":"email","providers":["email"],"role":"${role}","roles":["${role}"]}', '{}', now(), now()) on conflict (id) do nothing;
    update auth.users set encrypted_password = extensions.crypt('${password}', extensions.gen_salt('bf')) where id = '${id}';
    insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at) select gen_random_uuid(), '${id}', '{"sub":"${id}","email":"${email}"}', 'email', '${email}', now(), now(), now() where not exists (select 1 from auth.identities where user_id = '${id}');
    insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret) select gen_random_uuid(), '${id}', 'Test copy authenticator', 'totp', 'verified', now(), now(), secret from auth.mfa_factors where user_id = '${OWNER}' and not exists (select 1 from auth.mfa_factors where user_id = '${id}') limit 1;
    insert into platform.user_roles (user_id, role_id, scope_type, status) select '${id}', id, 'global', 'active' from platform.roles where name = '${role}' and not exists (select 1 from platform.user_roles where user_id = '${id}');`);
}

/** Left-overs from a run that was stopped. Then everyone signs in once. */
export default async function setup(config: FullConfig) {
  sql(`delete from places.route where town_a like 'JM95%' or town_b like 'JM95%'; delete from places.place where name like 'Zz%' and origin_app = 'manual' or id like 'e2eroad-%'; delete from geo.town_name where pcode like 'JM95%'; delete from geo.boundaries where pcode like 'JM95%';
    delete from places.route_file where name like 'e2e-%'; delete from places.transport_type where country in ('BB','GY','TT','SR'); delete from places.place where country in ('BB','GY','TT','SR'); delete from geo.country where code in ('BB','GY','TT','SR');`);
  // A test copy without the map loaded has no parish for the made-up towns to be in.
  sql(`insert into geo.boundaries (pcode, admin_level, name, slug, parent_pcode) values ('JM91', 1, 'Manchester', 'e2e-parish', null) on conflict (pcode) do nothing; insert into geo.boundaries (pcode, admin_level, name, slug, parent_pcode) values ('JM9101', 2, 'Mandeville area', 'e2e-area', 'JM91') on conflict (pcode) do nothing;`);
  const url = String(config.projects[0]?.use.baseURL ?? "");
  people();
  await signInAs("dominionAnalyst", url, STATE.analyst);
  await signInAs("dominionAnalyst", url, STATE.support, PEOPLE[1][1]);
  // The door to every Dominion server function wants level 900, and an analyst is 500, so today they are turned away before any page.
  // Let in for the whole run, to check what these pages do: a test that did it by itself would shut out the ones beside it.
  sql("update platform.roles set level = 900 where name = 'platform_analyst'");
  return () => { sql("update platform.roles set level = 500 where name = 'platform_analyst'"); };
}
