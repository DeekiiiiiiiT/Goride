#!/usr/bin/env node
/**
 * Who may read and change what, called for real on the LOCAL test copy: nobody, a login with no company,
 * another company's owner, a driver, a manager and the owner.
 *   node scripts/access-api-checks.mjs --slot=b
 * Makes a second company's owner and one record for it, and removes both at the end.
 */
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { ANON, D, LOCAL_API_URL, ORG, call, check, localSql, owner, q, result, runtimeEnv, signIn } from './lib/driverBankChecks.mjs';

const OTHER_ORG = 'b7e50000-0000-4000-8000-000000000009';
const HOOK_SECRET = (process.env.HOOK_SECRET || runtimeEnv('CUSTOM_ACCESS_TOKEN_HOOK_SECRET') || '').replace(/^v1,whsec_/, '');
const service = runtimeEnv('SUPABASE_SERVICE_ROLE_KEY') || runtimeEnv('SUPABASE_SECRET_KEY');
const auth = (method, path, body) => fetch(`${LOCAL_API_URL}/auth/v1${path}`, {
  method, headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
}).then(async (r) => ({ status: r.status, j: await r.json().catch(() => ({})) }));

const [driver, manager, nobody] = await Promise.all([
  signIn('testfleet-driver@local.test', 'fleetDriver'), signIn('testfleet-manager@local.test', 'fleetManager'),
  signIn('testfleet-independent@local.test', 'independentDriver'),
]);
const password = `Aa1!${randomBytes(12).toString('hex')}`;
const email = `access-check-${Date.now()}@local.test`;
const made = await auth('POST', '/admin/users', { email, password, email_confirm: true, app_metadata: { role: 'fleet_owner', organizationId: OTHER_ORG } });
if (!made.j.id) throw new Error(`second company's owner not made: ${JSON.stringify(made.j).slice(0, 200)}`);
const tokenFor = async (mail, pass) => (await (await fetch(`${LOCAL_API_URL}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: mail, password: pass }) })).json());
localSql(`insert into public.organizations (id, name, owner_id) values (${q(OTHER_ORG)}, 'Access check', ${q(made.j.id)}) on conflict (id) do update set owner_id = excluded.owner_id`);
const otherTokens = await tokenFor(email, password);
const other = otherTokens.access_token;
const andre = D('003');
const keisha = D('102');
const car = localSql(`select id from fleet.vehicles where organization_id=${q(ORG)} order by id limit 1`);
const trip = localSql(`select id from fleet.trips where organization_id=${q(ORG)} order by id limit 1`);
const people = [];
const allow = (r) => r.status !== 401 && r.status !== 403;
const rows = (j) => (Array.isArray(j) ? j : j?.data ?? j?.items ?? j?.trips ?? j?.drivers ?? []);

const LISTS = [
  '/fleet-core/trips', '/fleet-core/drivers', '/fleet-core/vehicles', '/fleet-core/transactions', '/fleet-core/batches',
  '/fleet-fuel/fuel-entries', '/fleet-fuel/fuel-cards', '/fleet-core/check-ins', '/fleet-claims/claims', '/fleet-core/drivers/roster',
  '/fleet-ops/maintenance-fleet-summary', '/fleet-core/driver-metrics',
];
try {
  for (const [who, token] of [['no login', ANON], ['a login with no company', nobody]]) {
    const got = await Promise.all(LISTS.map(async (p) => [p, await call('GET', p, undefined, token)]));
    const open = got.filter(([, r]) => r.status < 400 && rows(r.j).length).map(([p, r]) => `${p} ${r.status}`);
    check(`${who} reads none of the ${LISTS.length} lists`, !open.length, open);
  }
  {
    const got = await Promise.all(LISTS.map(async (p) => [p, await call('GET', p, undefined, other)]));
    const leaked = got.filter(([, r]) => r.text.includes(ORG) || r.text.includes(andre) || (car && r.text.includes(car))).map(([p]) => p);
    check('another company sees none of ours in any list', !leaked.length, leaked);
    check('their own lists still open', got.filter(([, r]) => r.status < 300).length >= 6, got.map(([p, r]) => `${p} ${r.status}`));
  }
  {
    const got = await Promise.all(LISTS.slice(0, 9).map(async (p) => [p, await call('GET', p, undefined, owner)]));
    check('the owner opens every list', got.every(([, r]) => r.status === 200), got.map(([p, r]) => `${p} ${r.status} ${r.text.slice(0, 80)}`));
    const man = await Promise.all(['/fleet-core/trips', '/fleet-core/drivers', '/fleet-core/vehicles', '/fleet-fuel/fuel-entries'].map((p) => call('GET', p, undefined, manager)));
    check('the manager still works', man.every((r) => r.status === 200), man.map((r) => r.status));
  }
  {
    const ours = [
      ['GET', `/fleet-pay/driver-financial-periods?driverId=${andre}`], ['GET', `/fleet-core/vehicles/${car}/unified-logs`],
      ['GET', `/fleet-core/odometer/current/${car}`], ['GET', `/fleet-core/drivers/${andre}/notes`], ['GET', `/fleet-core/drivers/${andre}/compliance`],
      ['DELETE', `/fleet-core/trips/${trip}`], ['POST', '/fleet-pay/driver-financial-periods/rebuild', { driverId: andre }],
      ['POST', '/fleet-core/trips', [{ id: trip, driverId: andre, amount: 1, date: '2026-12-15', platform: 'Roam', status: 'Completed' }]],
    ];
    const got = await Promise.all(ours.map(async ([m, p, b]) => [`${m} ${p}`, await call(m, p, b, other)]));
    const through = got.filter(([, r]) => r.status < 300 && (r.text.includes(andre) || r.text.includes('"success":true'))).map(([p, r]) => `${p} ${r.status} ${r.text.slice(0, 120)}`);
    check('another company can not open or change our records by their number', !through.length, through);
    check('our trip is untouched', localSql(`select organization_id from fleet.trips where id=${q(trip)}`) === ORG);
  }
  {
    const mine = rows((await call('GET', '/fleet-core/drivers', undefined, driver)).j);
    check('a driver sees only their own driver record', mine.length === 1, mine.map((d) => d.id));
    const cars = rows((await call('GET', '/fleet-core/vehicles', undefined, driver)).j);
    const all = Number(localSql(`select count(*) from fleet.vehicles where organization_id=${q(ORG)}`));
    check('a driver sees their car, not the fleet', cars.length >= 1 && cars.length < all, [cars.length, all]);
    const service = rows((await call('GET', '/fleet-ops/maintenance-fleet-summary', undefined, driver)).j);
    check('servicing shows a driver their car only', service.length === cars.length, [service.length, cars.length]);
    const trips = rows((await call('GET', `/fleet-core/trips?driverId=${keisha}`, undefined, driver)).j);
    check("a driver can not read someone else's trips", !trips.some((t) => t.driverId === keisha), trips.length);
    const money = await call('GET', '/fleet-core/transactions', undefined, driver);
    check("a driver's money list is their own", money.status === 200 && rows(money.j).every((t) => t.driverId !== keisha), money.status);
    const staff = ['/fleet-ops/bank-cards/accounts', '/fleet-core/drivers/roster', '/fleet-core/ledger', '/fleet-core/ledger/summary', '/fleet-core/performance-report?startDate=2026-12-01&endDate=2026-12-28', '/fleet-core/org-billing/payout-accounts'];
    const got = await Promise.all(staff.map(async (p) => [p, await call('GET', p, undefined, driver)]));
    check('staff screens are shut to a driver', got.every(([, r]) => r.status === 403), got.map(([p, r]) => `${p} ${r.status}`));
    const forKeisha = await call('POST', '/fleet-core/trips', [{ id: randomUUID(), driverId: keisha, amount: 5, date: '2026-12-15', platform: 'Roam', status: 'Completed' }], driver);
    check('a driver can not save a trip for someone else', forKeisha.status === 403, forKeisha.j);
  }
  {
    const report = async (t) => (await call('GET', '/fleet-core/performance-report?startDate=2026-12-01&endDate=2026-12-28', undefined, t)).j;
    const [ours, theirs] = [await report(owner), await report(other)];
    check('the performance report is per company, saved copy too', rows(ours).length > 0 && rows(theirs).length === 0, [rows(ours).length, rows(theirs).length]);
    const recalc = await call('POST', '/fleet-core/admin/fuel-audit/recalculate-all', {}, other);
    check("recalculating fuel never touches another company's fills", recalc.status === 200 ? recalc.j.entriesProcessed === 0 && recalc.j.processed === 0 : recalc.status === 403, recalc.j);
  }
  {
    // A person can write their own profile details, so nothing there may count.
    const r = await fetch(`${LOCAL_API_URL}/auth/v1/user`, { method: 'PUT', headers: { apikey: ANON, Authorization: `Bearer ${other}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ data: { role: 'superadmin', roles: ['superadmin'], organizationId: ORG } }) });
    const again = await tokenFor(email, password);
    const got = await Promise.all(['/fleet-core/trips', '/fleet-core/admin/system-health', '/fleet-core/admin/export-data'].map((p) => call('GET', p, undefined, again.access_token)));
    check('giving yourself a role or a company changes nothing', r.ok && !got.some((x) => x.text.includes(ORG)) && !allow(got[1]) && !allow(got[2]), got.map((x) => `${x.status} ${x.text.slice(0, 80)}`));
    const rest = await fetch(`${LOCAL_API_URL}/rest/v1/user_roles?select=*`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${other}`, 'Content-Profile': 'platform', 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: made.j.id, scope_type: 'global' }) });
    check('nobody can write a role straight into the database', rest.status >= 400, rest.status);
  }
  {
    // Knowing an invited address must never be enough: only a link sent to that mailbox gives the role.
    const pub = (path, body) => fetch(`${LOCAL_API_URL}/auth/v1${path}`, { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
    const openLink = async (type, mail) => {
      const link = await auth('POST', '/admin/generate_link', { type, email: mail });
      return (await pub('/verify', { type, token_hash: link.j.hashed_token })).access_token;
    };
    const role = (id) => localSql(`select raw_app_meta_data->>'role' from auth.users where id=${q(id)}`);
    const staffMail = `access-staff-${Date.now()}@local.test`;
    const invited = await auth('POST', '/admin/generate_link', { type: 'invite', email: staffMail });
    people.push(invited.j.id);
    await auth('PUT', `/admin/users/${invited.j.id}`, { app_metadata: { role: 'unassigned', roles: ['unassigned'], invitedRole: 'fleet_ops' } });
    const stranger = await pub('/signup', { email: staffMail, password });
    const strangerToken = stranger.access_token || (await tokenFor(staffMail, password)).access_token;
    const no = await call('POST', '/fleet-core/fleet-admin/staff/accept', undefined, strangerToken || ANON);
    check('a stranger who signs up with an invited address gets no admin role', no.status >= 401 && no.status <= 403 && role(invited.j.id) === 'unassigned', [no.status, no.j]);
    const person = await openLink('recovery', staffMail);
    const yes = await call('POST', '/fleet-core/fleet-admin/staff/accept', undefined, person);
    check('the person who opens our emailed link gets it', yes.status === 200 && role(invited.j.id) === 'fleet_ops', [yes.status, yes.j]);

    const teamMail = `access-team-${Date.now()}@local.test`;
    const login = await auth('POST', '/admin/users', { email: teamMail, password, email_confirm: true });
    people.push(login.j.id);
    const inviteId = randomUUID();
    localSql(`insert into platform.pending_invites (id, email, role_id, invited_by, scope_type, scope_id, metadata) select ${q(inviteId)}, ${q(teamMail)}, id, ${q(made.j.id)}, 'organization', ${q(OTHER_ORG)}, '{"productLine":"fleet"}' from platform.roles where name='fleet_viewer'`);
    const seats = () => Number(localSql(`select count(*) from platform.user_roles where user_id=${q(login.j.id)}`));
    const accept = (token) => call('POST', '/fleet-core/team/staff/invites/accept', { inviteId }, token);
    const teamLogin = (await tokenFor(teamMail, password)).access_token;
    const access = await call('GET', '/fleet-core/team/access', undefined, teamLogin);
    check('someone with no company yet sees the invite waiting for them', access.status === 200 && access.j.pendingInvite?.id === inviteId, [access.status, access.j]);
    const byPassword = await accept(teamLogin);
    check('a company invite is not taken with a password alone', byPassword.status === 403 && byPassword.j.code === 'prove_email' && seats() === 0, [byPassword.status, byPassword.j]);
    const byLink = await accept(await openLink('recovery', teamMail));
    check('it is after opening our emailed link', byLink.status === 200 && seats() === 1, [byLink.status, byLink.j]);
    const inside = await call('GET', '/fleet-core/team/access', undefined, teamLogin);
    check('and they are then in that company', inside.j.portal === true && inside.j.organizationId === OTHER_ORG, inside.j);

    const waitMail = `access-wait-${Date.now()}@local.test`;
    const third = await auth('POST', '/admin/users', { email: waitMail, password, email_confirm: true });
    people.push(third.j.id);
    localSql(`insert into platform.pending_invites (email, role_id, invited_by, scope_type) select ${q(waitMail)}, id, ${q(made.j.id)}, 'global' from platform.roles where name='fleet_viewer'`);
    const seat = () => Number(localSql(`select count(*) from platform.user_roles where user_id=${q(third.j.id)}`));
    // The test copy signs people in without this step, so it is called the way the sign-in service calls it on live.
    const hook = async (how) => {
      const id = `msg_${randomUUID()}`, at = String(Math.floor(Date.now() / 1000));
      const body = JSON.stringify({ user_id: third.j.id, claims: { sub: third.j.id, email: waitMail, app_metadata: {} }, authentication_method: how });
      const sig = createHmac('sha256', Buffer.from(HOOK_SECRET, 'base64')).update(`${id}.${at}.${body}`).digest('base64');
      return (await fetch(process.env.HOOK_URL || `${LOCAL_API_URL}/functions/v1/custom-access-token`, { method: 'POST', headers: { 'webhook-id': id, 'webhook-timestamp': at, 'webhook-signature': `v1,${sig}`, 'Content-Type': 'application/json' }, body })).status;
    };
    if (HOOK_SECRET) {
      const first = await hook('password');
      const before = seat();
      const second = await hook('otp');
      check('a role waiting for an address is handed over at sign-in only through the link', first === 200 && before === 0 && second === 200 && seat() === 1, [first, before, second, seat()]);
    } else console.log('note  no sign-in secret on this copy: the role handed over at sign-in was not checked here');
  }
  {
    const who = localSql(`select id from auth.users where email='testfleet-owner@local.test'`);
    const key = `fleet-places:${who}:86400`;
    const day = "to_timestamp(floor(extract(epoch from now()) / 86400) * 86400)";
    localSql(`insert into partners.rate_count (key, window_start, count) values (${q(key)}, ${day}, 600) on conflict (key, window_start) do update set count = 600`);
    const r = await call('GET', '/fleet-core/places/autocomplete?q=kingston', undefined, owner);
    localSql(`delete from partners.rate_count where key=${q(key)}`);
    check('the daily limit on paid address searches is counted in the database', r.status === 429, [r.status, r.j]);
  }
  {
    const bad = await call('GET', '/fleet-pay/driver-financial-periods?driverId=not-an-id', undefined, owner);
    check('no database wording reaches a person', !/relation|constraint|syntax for type|schema cache/i.test(bad.text), bad.j);
  }
} finally {
  localSql(`delete from fleet.trips where organization_id=${q(OTHER_ORG)}`);
  localSql(`delete from public.organizations where id=${q(OTHER_ORG)}`);
  if (people.length) {
    const ids = people.filter(Boolean).map(q).join(',');
    localSql(`delete from platform.user_roles where user_id in (${ids}); delete from platform.pending_invites where email in (select email from auth.users where id in (${ids}))`);
    await Promise.all(people.filter(Boolean).map((id) => auth('DELETE', `/admin/users/${id}`)));
  }
  const gone = await auth('DELETE', `/admin/users/${made.j.id}`);
  if (gone.status >= 300) console.log(`clean-up: ${email} is still there (${gone.status})`);
}
result();
