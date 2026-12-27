#!/usr/bin/env node
/**
 * The daily look at the Transport Authority's website, for real on the LOCAL test copy, with a made-up website (docs/plans/transport-authority-updates.md §10).
 *   node scripts/transport-authority-api-checks.mjs --slot=b
 * Makes its own people, towns and routes and removes them again. Never calls the real website.
 */
import { spawnSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listHtml, mainNotice, makePdf, pageHtml, parishNotice } from './lib/taFakeSite.mjs';
import { DB_CONTAINER, LOCAL_API_URL, SLOT, localSql } from './lib/testcopyLocal.mjs';
import { guardSlot } from './lib/testcopySlots.mjs';

guardSlot(SLOT, join(dirname(fileURLToPath(import.meta.url)), '..'), `run checks on slot ${SLOT.label}`);
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const env = spawnSync('docker', ['inspect', DB_CONTAINER.replace('supabase_db_', 'supabase_edge_runtime_'), '--format', '{{range .Config.Env}}{{println .}}{{end}}'], { encoding: 'utf8' }).stdout;
const keyOf = (name) => (env.split('\n').find((l) => l.startsWith(`${name}=`)) || '').slice(name.length + 1).trim();
const [ANON, SERVICE] = [keyOf('SUPABASE_ANON_KEY'), keyOf('SUPABASE_SERVICE_ROLE_KEY')];
if (!ANON || !SERVICE) throw new Error('Is the test copy running? Its keys were not found.');
let passed = 0; const failures = [];
const check = (name, ok, detail) => { if (ok) passed++; else { failures.push(name); console.log(`FAIL  ${name}\n      ${JSON.stringify(detail)}`.slice(0, 900)); } };
const sql = (s) => localSql(s).trim(), json = (s) => JSON.parse(sql(s) || 'null');

async function auth(path, body, token = ANON) {
  const r = await fetch(`${LOCAL_API_URL}/auth/v1/${path}`, { method: 'POST', headers: { apikey: token === SERVICE ? SERVICE : ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json(); if (!r.ok) throw new Error(`${path.split('?')[0]}: ${r.status} ${j.msg || j.message || ''}`); return j;
}
function code(secret) {
  const bits = [...secret.replace(/=+$/, '')].map((ch) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch).toString(2).padStart(5, '0')).join('');
  const k = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))), m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', k).update(m).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const run = randomUUID().slice(0, 8), people = [];
async function person(label, role) {
  const email = `tacheck-${label}-${run}@local.test`, password = randomUUID();
  const u = await auth('admin/users', { email, password, email_confirm: true, app_metadata: role ? { role, roles: [role] } : {} }, SERVICE);
  people.push(u.id);
  if (role) sql(`insert into platform.user_roles (user_id, role_id, scope_type, status) select ${q(u.id)}, id, 'global', 'active' from platform.roles where name = ${q(role)}`);
  const one = (await auth('token?grant_type=password', { email, password })).access_token;
  const f = await auth('factors', { factor_type: 'totp', friendly_name: 'x' }, one), ch = await auth(`factors/${f.id}/challenge`, {}, one);
  return { id: u.id, token: (await auth(`factors/${f.id}/verify`, { challenge_id: ch.id, code: code(f.totp.secret) }, one)).access_token };
}
async function go(who, method, path, body, headers = {}) {
  const r = await fetch(`${LOCAL_API_URL}/functions/v1/explorer${path}`, { method, headers: { apikey: ANON, ...(who ? { Authorization: `Bearer ${who.token}` } : {}), 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let b = null; try { b = JSON.parse(text); } catch { /* not JSON */ } return { s: r.status, b, text };
}

// The made-up website.
const site = { pages: {}, files: {}, down: false, asked: [] };
const server = createServer((req, res) => {
  const path = decodeURIComponent(req.url); site.asked.push(`${req.method} ${path}`);
  if (site.down) { res.writeHead(503); return res.end('down'); }
  if (site.pages[path]) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(site.pages[path]); }
  const f = site.files[path];
  if (f?.to) { res.writeHead(302, { Location: f.to }); return res.end(); }
  if (!f) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'application/pdf', ETag: f.tag }); res.end(req.method === 'HEAD' ? undefined : Buffer.from(f.bytes));
});
await new Promise((ok) => server.listen(0, '0.0.0.0', ok));
const files = () => site.asked.filter((a) => a.startsWith('GET /media/')).length;
const SECRET = sql("select value from private.fleet_ops_secrets where name = 'fleet_cron_secret'");
const job = () => go(null, 'POST', '/jobs/ta-check', {}, { 'x-fleet-cron-secret': SECRET });
const due = (what = "what <> 'notice'") => sql(`update places.ta_source set next_at = now() where ${what}`);
const notNow = () => sql("update places.ta_source set seen_at = seen_at - interval '10 minutes'");
/** Everything waiting to be read, one run at a time, as the timer does it. */
async function all() { const out = []; for (let i = 0; i < 12; i++) { const r = await job(); out.push(r); if (!r.b?.more) break; } return out; }

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWX'], id = (l) => `JM96${run.slice(0, 4).toUpperCase()}${l === HUB ? 'HUB' : l + l}`, name = (l) => `Tz${run.slice(0, 3).replace(/\d/g, (d) => 'ghijklmnop'[d])}${l.toLowerCase()}ton`, HUB = 'HUB';
const towns = [...LETTERS, HUB], P = 'Clarendon';
const wayOf = (l) => json(`select row_to_json(x) from (select w.state, w.fare_next::float as next, w.fare_from, w.official_fare::float as official, f.amount::float as live, f.source, r.id from places.route r join places.route_way w on w.route_id = r.id and w.way = 'ab' left join places.route_fare f on f.route_id = r.id and f.way = 'ab' and f.ended_at is null where r.town_a = ${q(id(l))} and r.type = 'route_taxi') x`);
const items = (kind) => json(`select coalesce(jsonb_agg(to_jsonb(i) order by i.key), '[]') from places.ta_item i where i.state = 'waiting' and i.kind = ${q(kind)} and coalesce(i.from_name, '') like 'Tz%'`);
const undoOrigin = sql("select pg_get_functiondef('private.ta_origin()'::regprocedure)");
const clean = () => sql(`delete from places.ta_item; delete from places.ta_run; delete from places.ta_source where what = 'notice'; delete from places.ta_row; update places.ta_source set state = 'new', why = null, held = null, mark = null, allowed = null, rows = 0, seen_at = null, read_at = null, next_at = null, tries = 0, failing_since = null, last_error = null;
  update explorer.app_setting set ta_check_on = true; delete from places.route where town_a like 'JM96%' or town_b like 'JM96%'; delete from places.place where id like 'tacheck-%'; delete from geo.town_name where pcode like 'JM96%'; delete from geo.boundaries where pcode like 'JM96%'; delete from explorer.job_seen where job = 'plug-ta-check';`);

try {
  clean();
  sql(`select cron.alter_job(jobid, active := false) from cron.job where jobname = 'plug-ta-check'`);
  // The door to every Dominion server function wants level 900 and an analyst is 500, so they are let in here to check what these calls do. Put back at the end.
  sql("update platform.roles set level = 900 where name = 'platform_analyst'");
  sql(`create or replace function private.ta_origin() returns text language sql immutable set search_path = '' as $$ select 'http://host.docker.internal:${server.address().port}'::text $$`);
  const [owner, staff, viewer, nobody] = await Promise.all([person('owner', 'platform_owner'), person('staff', 'platform_support'), person('viewer', 'platform_analyst'), person('nobody', null)]);
  // Its own parish, so it works on a test copy without the map loaded.
  const parish = `JM96${run.slice(0, 4).toUpperCase()}`;
  sql(`insert into geo.boundaries (pcode, admin_level, name, slug, parent_pcode) values (${q(parish + "P")}, 1, 'Clarendon', ${q("ta-p-" + run)}, null), (${q(parish + "M")}, 2, 'Tz mid', ${q("ta-m-" + run)}, ${q(parish + "P")});
    insert into geo.boundaries (pcode, admin_level, name, slug, parent_pcode, center_lat, center_lng) values ${towns.map((l, i) => `(${q(id(l))}, 3, ${q(name(l))}, ${q(id(l).toLowerCase())}, ${q(parish + "M")}, ${18 + i / 1000}, -77.3)`).join(',')};
    insert into places.place (id, place_type, name, lat, lng, country, status, pin_state, verified_at) values ('tacheck-${run}', 'taxi_stand', 'Tz stand', 18, -77.3, 'JM', 'verified', 'confirmed', now());`);
  // A to T are on our list at 2023 fares. A and B are out in Roam Plug.
  const km = (i) => 5 + i, old = (i) => Math.round((113 + 7 * km(i)) / 10) * 10, now = (i) => Math.round((132 + 8.64 * km(i)) / 10) * 10, ours = LETTERS.slice(0, 20);
  sql(ours.map((l, i) => `with r as (insert into places.route (country, type, type_sure, town_a, town_b) values ('JM', 'route_taxi', true, ${q(id(l))}, ${q(id(HUB))}) returning id), s as (insert into places.route_stand (route_id, route_end, place_id) select id, 'a', 'tacheck-${run}' from r where ${i < 2})
    , f as (insert into places.route_fare (route_id, way, amount, currency, checked_on) select id, 'ab', ${old(i)}, 'JMD', current_date from r where ${i < 2}) insert into places.route_way (route_id, way, state, fare_next, fare_from, checked_at, published_at) select id, 'ab', ${i < 2 ? `'published', null::numeric, null, now(), now()` : `'to_check', ${old(i)}, 'file', null::timestamptz, null::timestamptz`} from r union all select id, 'ba', 'unknown', null, null, null, null from r;`).join('\n'));
  const fareRows = ours.map((l, i) => [P, name(l), name(HUB), `$${old(i)}.00`]), kindRows = [...ours, 'U'].map((l) => [P, name(l), name(HUB), l === 'U' ? 'Rural Stage Carriages' : 'Route Taxis']).concat([[P, 'Tznowhere', name(HUB), 'Route Taxis']]);
  const main = (more = []) => mainNotice([...ours.map((l, i) => [P, name(l), name(HUB), km(i), ...(l === 'T' ? [undefined, now(i) + 40] : [])]), ...more]);
  const listed = (list) => { site.pages['/fare-table'] = listHtml(list); };
  const MAIN = { title: 'Fare Increase - Route Taxi June & July 2026', path: '/media/main one.pdf', day: 'June 02, 2026' }, OWN = { title: 'Notice of Fare Increase - Route Taxi - Clarendon', path: '/media/own.pdf', day: 'July 01, 2026' };
  site.pages['/routes-and-fares'] = pageHtml(fareRows); site.pages['/available-routes'] = pageHtml(kindRows);
  site.files[MAIN.path] = { bytes: main(), tag: '"m1"' };
  site.files[OWN.path] = { bytes: parishNotice(P, [[name('S'), name(HUB), km(18) + 25, now(18 + 25)]]), tag: '"o1"' };   // one route put right by the parish's own notice: a big jump
  site.files['/media/away.pdf'] = { to: 'https://example.com/media/away.pdf' }; site.files['/media/odd.pdf'] = { bytes: makePdf([[[72, 700, 'Office hours']]]), tag: '"x"' };
  listed([OWN, MAIN, { title: 'Hackney Carriage', path: '/media/hackney.pdf', day: 'June 02, 2026' }, { title: 'Route Taxi - Nowhere', path: null, day: 'July 01, 2026' }, { title: 'Route Taxi - Away', path: '/media/away.pdf', day: 'July 01, 2026' }, { title: 'Something new', path: '/media/odd.pdf', day: 'July 01, 2026' }]);

  // Who may do what (19).
  await Promise.all([['GET', '/admin/ta'], ['GET', '/admin/ta/prices'], ['POST', '/admin/ta/check', {}], ['POST', '/admin/ta/use', { keys: ['x'] }], ['POST', '/admin/ta/not-now', { keys: ['x'] }], ['POST', '/admin/ta/town', { key: 'x', town: 'x' }], ['POST', `/admin/ta/held/${randomUUID()}`, { use: true }], ['POST', '/admin/ta/setting', { on: true }]].map(async ([m, p, body]) => {
    const [out, no, see] = await Promise.all([go(null, m, p, body), go(nobody, m, p, body), go(viewer, m, p, body)]);
    check(`${m} ${p}: signed out`, out.s === 401, out.text); check(`${m} ${p}: not Dominion`, no.s === 403, no.text); check(`${m} ${p}: can only look`, see.s === (m === 'GET' ? 200 : 403), see.text);
  }));
  check('the timer needs its secret', [401, 403].includes((await go(null, 'POST', '/jobs/ta-check', {})).s), 'open');
  const readTable = await fetch(`${LOCAL_API_URL}/rest/v1/ta_item?select=*`, { headers: { apikey: ANON, Authorization: `Bearer ${nobody.token}`, 'Accept-Profile': 'places' } });
  check('a signed-in person can\'t read the tables (20)', !readTable.ok, readTable.status);
  check('never checked', (await go(viewer, 'GET', '/admin/ta')).b?.never === true, 'never');

  // Nothing due: nothing asked.
  site.asked = []; const idle = await job(); check('nothing due, nothing fetched', idle.s === 200 && !site.asked.length, [idle.text, site.asked]);

  // The first look, one notice at a time (28).
  due(); site.asked = [];
  const first = await all();
  check('every run answers', first.every((r) => r.s === 200), first.map((r) => r.text));
  check('one notice each run, and the comparing by itself', first.length === 6 && files() === 4 && sql("select bool_and(not (counts ? 'read' and counts ? 'new')) and count(*) filter (where counts ? 'new') = 1 from places.ta_run where ended_at is not null and started_at > now() - interval '1 minute' and id not in (select id from places.ta_run order by started_at limit 1)") === 't', [first.length, site.asked]);
  check('charter taxis are never read, nor another website (18)', !site.asked.some((a) => /hackney|example/.test(a)), site.asked);
  const notices = json("select jsonb_object_agg(title, jsonb_build_array(state, rows, coalesce(last_error, ''))) from places.ta_source where what = 'notice'");
  check('what each notice became', notices[MAIN.title][0] === 'read' && notices[MAIN.title][1] === 40 && notices[OWN.title][0] === 'read' && notices['Route Taxi - Nowhere'][0] === 'no_file' && notices['Something new'][0] === 'unknown' && notices['Route Taxi - Away'][2] === 'The link goes somewhere else', notices);
  let price = items('price'), unsure = items('unsure');
  check("July's prices are offered (3, 6)", price.filter((i) => !i.why).length === 18 && price.every((i) => i.start === '2026-07-01') && Number(price.find((i) => i.from_name === name('C')).amount) === now(2), price.map((i) => [i.from_name, i.amount, i.why]));
  check("the parish's own notice wins, and the jump needs a look (4, 26)", price.filter((i) => i.why === 'odd').map((i) => [i.from_name, Number(i.amount)]).join() === [name('S'), now(43)].join(), price.filter((i) => i.why));
  check("one that doesn't add up needs a look (7)", unsure.length === 1 && unsure[0].from_name === name('T') && unsure[0].facts.should === now(19), unsure);
  check('a new route, without a price', items('new_route').map((i) => [i.type, i.amount]).join() === 'rural_stage,', items('new_route'));
  check('a place to add', items('place').map((i) => [i.from_name, i.rows]).join() === 'Tznowhere,1', items('place'));
  check('nothing changed by itself', wayOf('C').next === old(2) && wayOf('A').live === old(0) && wayOf('A').official === now(0), [wayOf('C'), wayOf('A')]);

  // Again, with nothing new (8).
  due('listed'); site.asked = []; const kept = sql('select count(*) from places.ta_row'), before = sql("select md5(string_agg(key || state || at::text, '' order by key)) from places.ta_item");
  await all(); check('twice adds nothing and downloads nothing we have', sql('select count(*) from places.ta_row') === kept && sql("select md5(string_agg(key || state || at::text, '' order by key)) from places.ta_item") === before && !site.asked.includes(`GET ${MAIN.path}`) && !site.asked.includes(`GET ${OWN.path}`), site.asked);

  // Cut off after the reading, as the live server did once: the next run compares, and the timer knows.
  sql("update places.ta_run set ended_at = null, counts = '{}', outcome = null, until = now() - interval '1 second' where id = (select id from places.ta_run order by started_at desc limit 1)");
  const cut = (await go(viewer, 'GET', '/admin/ta')).b.more, after = await job(); check('a run that was cut off is picked up', cut === true && after.b.more === false && (await go(viewer, 'GET', '/admin/ta')).b.more === false, [cut, after.text]);

  // Two at once (11), and too soon.
  due(); const two = await Promise.all([job(), job()]); check('two at once: one runs', two.map((r) => r.s).sort().join() === '200,202', two.map((r) => r.text));
  const soon = await go(staff, 'POST', '/admin/ta/check', {}); check('checked a moment ago', soon.s === 409 && soon.b.error === 'It was checked a moment ago', soon.text);
  notNow(); const byHand = await go(staff, 'POST', '/admin/ta/check', {}); check('check now', byHand.s === 200 && byHand.b.more === true, byHand.text);
  const goOn = await go(staff, 'POST', '/admin/ta/check', { more: true }); check('and the notices after it', goOn.s === 200, goOn.text); await all();

  // Staff and owner on a route people see (13).
  const keyOfWay = (l) => `price|${wayOf(l).id}|ab`;
  const plug = async (l) => (await (await fetch(`${LOCAL_API_URL}/functions/v1/platform-catalog/v1/plug/trip?id=${wayOf(l).id}:ab`)).json());
  const s1 = await go(staff, 'POST', '/admin/ta/use', { keys: [keyOfWay('A')], owner: true, p_owner: true }); check('staff: waits', s1.s === 200 && s1.b.live === 0 && s1.b.waiting === 1 && wayOf('A').live === old(0) && wayOf('A').next === now(0), [s1.text, wayOf('A')]);
  const o1 = await go(owner, 'POST', '/admin/ta/use', { keys: [keyOfWay('B')] }); check('owner: live at once, with its credit', o1.s === 200 && o1.b.live === 1 && wayOf('B').live === now(1) && wayOf('B').source === 'official', [o1.text, wayOf('B')]);
  check('used twice', (await go(owner, 'POST', '/admin/ta/use', { keys: [keyOfWay('B')] })).s === 409, 'again');

  // Not now, and everything else (12, 15).
  check('not now', (await go(staff, 'POST', '/admin/ta/not-now', { keys: [keyOfWay('D')] })).s === 200 && !items('price').some((i) => i.from_name === name('D')), 'still there');
  const list = await go(viewer, 'GET', `/admin/ta/prices?area=${P}&q=tz`); check('the list', list.b.total === 15 && list.b.rows.length === 15 && list.b.live === 0, list.text);
  check('all, but not as seen', (await go(owner, 'POST', '/admin/ta/use', { all: 'prices', area: '', q: '', seen: 'x' })).s === 409 && wayOf('C').next === old(2), 'changed');
  const everything = await go(owner, 'POST', '/admin/ta/use', { all: 'prices', area: P, q: 'tz', seen: list.b.seen }); check('use all', everything.b.used === 15 && wayOf('C').next === now(2) && wayOf('S').next === old(18) && wayOf('T').next === old(19), everything.text);
  check('bad requests', (await go(owner, 'POST', '/admin/ta/use', { keys: [] })).s === 400 && (await go(owner, 'POST', '/admin/ta/use', { all: 'look', seen: '' })).s === 400 && (await go(owner, 'GET', '/admin/ta/nothing')).s === 404 && (await go(owner, 'GET', '/admin/ta/prices?skip=-1')).s === 400, 'accepted');
  const jump = await go(owner, 'POST', '/admin/ta/use', { keys: [keyOfWay('S')] }); check('the jump, by itself', jump.s === 200 && wayOf('S').next === now(43), jump.text);

  // A town chosen once (17).
  const place = items('place')[0]; check('choose the town', (await go(staff, 'POST', '/admin/ta/town', { key: place.key, town: id('V') })).s === 200, 'refused');
  await job(); check('its route is new now', items('place').length === 0 && items('new_route').some((i) => i.from_name === name('V')), items('new_route'));
  const added = await go(staff, 'POST', '/admin/ta/use', { keys: items('new_route').map((i) => i.key) }); check('add routes', added.s === 200 && added.b.used === 2 && wayOf('V').state === 'to_check', added.text);

  // Half a page gone (9): held, and nothing else moves.
  const rowsBefore = sql("select count(*) from places.ta_row"); site.pages['/available-routes'] = pageHtml(kindRows.slice(0, 9)); due(); let r = (await all()).at(-1);
  check('half gone: held', r.b.outcome === 'held' && sql("select state from places.ta_source where what = 'routes_page'") === 'held' && sql('select count(*) from places.ta_row') === rowsBefore, r.text);
  const heldId = sql("select id from places.ta_source where what = 'routes_page'"), look = await go(viewer, 'GET', '/admin/ta/look'); check('and said so first', look.b.rows[0].kind === 'held' && /It has 9 rows/.test(look.b.rows[0].facts.why), look.b.rows?.[0]);
  check('throw away', (await go(staff, 'POST', `/admin/ta/held/${heldId}`, { use: false })).s === 200 && !(await go(viewer, 'GET', '/admin/ta/look')).b.rows.some((i) => i.kind === 'held'), 'still there'); due(); await all();
  check('stays away the next day', !(await go(viewer, 'GET', '/admin/ta/look')).b.rows.some((i) => i.kind === 'held'), 'back'); site.pages['/available-routes'] = pageHtml(kindRows); due(); await all();
  check('whole again', sql("select state from places.ta_source where what = 'routes_page'") === 'read', 'held');

  // The notice changes under the same name; a new one lowers everything.
  site.files[MAIN.path] = { bytes: main([[P, name('W'), name(HUB), 9]]), tag: '"m2"' }; due('listed'); await all(); check('the same file name, a new file', items('new_route').some((i) => i.from_name === name('W') && Number(i.amount) === Math.round((132 + 8.64 * 9) / 10) * 10), items('new_route'));
  const LOW = { title: 'Notice - Route Taxi - Lower', path: '/media/low.pdf', day: 'August 01, 2026' }; site.files[LOW.path] = { bytes: parishNotice(P, ours.slice(0, 12).map((l, i) => [name(l), name(HUB), km(i), 100]), { month: 'August' }), tag: '"l1"' };
  listed([OWN, MAIN, LOW]); due(); await all(); check('a notice that lowers most prices is held', sql("select state || ': ' || why from places.ta_source where path = '/media/low.pdf'").startsWith('held: Most of its prices are lower') && !items('price').some((i) => Number(i.amount) === 100), items('price')); listed([OWN, MAIN]); due(); await all();

  // The site is down (10, 21, 29).
  const calm = sql("select md5(string_agg(key || state, '' order by key)) from places.ta_item where state = 'waiting'"); site.down = true; due(); r = await job();
  check('down: says so, nothing changes', r.b.outcome === 'failed' && r.b.why === 'The website said 503' && sql("select md5(string_agg(key || state, '' order by key)) from places.ta_item where state = 'waiting'") === calm, r.text);
  for (let i = 0; i < 4; i++) { due(); r = await job(); } const still = await job(); check('and stays red while it compares', still.s === 502 && still.b.outcome !== 'failed', still.text);
  check('after its tries, Health goes red', r.s === 502 && sql("select call_failing_since is not null from explorer.job_seen where job = 'plug-ta-check'") === 't', r.text);
  const home = (await go(viewer, 'GET', '/admin/ta')).b; check('and the page says why', home.failing && home.error === 'The website said 503', home); site.down = false; due('listed'); await all();
  check('and clears', sql("select call_failing_since is null from explorer.job_seen where job = 'plug-ta-check'") === 't' && !(await go(viewer, 'GET', '/admin/ta')).b.failing, 'red');
  check('off and on', (await go(staff, 'POST', '/admin/ta/setting', { on: false })).s === 200 && (await go(viewer, 'GET', '/admin/ta')).b.on === false, 'on'); due(); site.asked = []; sql('select private.invoke_plug_ta_check()'); await new Promise((ok) => setTimeout(ok, 3000)); check('off: the timer asks nothing', !site.asked.length, site.asked);
  await go(staff, 'POST', '/admin/ta/setting', { on: true }); sql('select private.invoke_plug_ta_check()'); for (let i = 0; i < 20 && !site.asked.length; i++) await new Promise((ok) => setTimeout(ok, 1000)); check('on: the timer looks', site.asked.length > 0, site.asked);

  // The size of the real main notice, inside the server.
  await new Promise((ok) => setTimeout(ok, 3000)); const big = Array.from({ length: 961 }, (_, i) => [P, `Tq${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + ((i / 26) % 26 | 0))}${String.fromCharCode(97 + ((i / 676) | 0))}ville`, name(HUB), 3 + (i % 40)]);
  site.files['/media/big.pdf'] = { bytes: mainNotice(big, { perPage: 29 }), tag: '"b1"' }; listed([OWN, MAIN, { title: 'Route Taxi - Big', path: '/media/big.pdf', day: 'June 02, 2026' }]); due(); const t0 = Date.now(), last = await all(); console.log(`      34 pages, 961 rows: ${last.length} runs in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  check('961 rows in one go', sql("select rows from places.ta_source where path = '/media/big.pdf'") === '1922' && last.every((x) => x.s === 200), [sql("select state || rows || coalesce(last_error, '') from places.ta_source where path = '/media/big.pdf'"), last.map((x) => x.text)]);
} finally {
  server.close();
  clean(); sql(undoOrigin); sql("update platform.roles set level = 500 where name = 'platform_analyst'"); sql(`select cron.alter_job(jobid, active := true) from cron.job where jobname = 'plug-ta-check'`);
  if (people.length) sql(`delete from platform.user_roles where user_id in (${people.map(q).join(',')}); delete from auth.users where id in (${people.map(q).join(',')})`);
}
console.log(failures.length ? `\n${passed} passed, ${failures.length} failed` : `\nAll ${passed} passed`);
process.exit(failures.length ? 1 : 0);
