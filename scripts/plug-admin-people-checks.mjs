#!/usr/bin/env node
/**
 * Roam Plug Admin: People, Wanted, Health and Holds, called for real on the LOCAL test copy (docs/plans/plug-admin.md §6 and §10).
 *   node scripts/plug-admin-people-checks.mjs --slot=b
 * Makes its own people, searches and shop and removes them again.
 */
import { spawnSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DB_CONTAINER, LOCAL_API_URL, SLOT, localSql } from './lib/testcopyLocal.mjs';
import { guardSlot } from './lib/testcopySlots.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
guardSlot(SLOT, root, `run checks on slot ${SLOT.label}`);
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const env = spawnSync('docker', ['inspect', DB_CONTAINER.replace('supabase_db_', 'supabase_edge_runtime_'), '--format', '{{range .Config.Env}}{{println .}}{{end}}'], { encoding: 'utf8' }).stdout;
const keyOf = (name) => (env.split('\n').find((l) => l.startsWith(`${name}=`)) || '').slice(name.length + 1).trim();
const [ANON, SERVICE] = [keyOf('SUPABASE_ANON_KEY'), keyOf('SUPABASE_SERVICE_ROLE_KEY')];
let passed = 0; const failures = [];
const check = (name, ok, detail) => { if (ok) passed++; else { failures.push(name); console.log(`FAIL  ${name}\n      ${JSON.stringify(detail)}`.slice(0, 700)); } };
const is = (name, r, status, why) => check(name, r.s === status && (why === undefined || r.b?.code === why), `${r.s} ${r.text}`);
async function auth(path, body, token = ANON) {
  const r = await fetch(`${LOCAL_API_URL}/auth/v1/${path}`, { method: 'POST', headers: { apikey: token === SERVICE ? SERVICE : ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json(); if (!r.ok) throw new Error(`${path.split('?')[0]}: ${r.status} ${j.msg || j.message || ''}`); return j;
}
function code(secret) {
  const bits = [...secret.replace(/=+$/, '')].map((ch) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch).toString(2).padStart(5, '0')).join('');
  const k = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))); const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', k).update(m).digest(); const o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const run = randomUUID().slice(0, 8); const people = []; let bizId = null;
async function person(label, step = false) {
  const email = `plugadmin-${label}-${run}@local.test`, password = randomUUID();
  const u = await auth('admin/users', { email, password, email_confirm: true, user_metadata: { full_name: `Pb ${label} ${run}` } }, SERVICE);
  const signIn = async () => (await auth('token?grant_type=password', { email, password })).access_token; const one = await signIn(); let token = one;
  if (step) { const f = await auth('factors', { factor_type: 'totp', friendly_name: 'x' }, one); const ch = await auth(`factors/${f.id}/challenge`, {}, one); token = (await auth(`factors/${f.id}/verify`, { challenge_id: ch.id, code: code(f.totp.secret) }, one)).access_token; }
  const p = { id: u.id, email, one, token, signIn }; people.push(p); return p;
}
async function go(who, method, path, body, { key = randomUUID(), base = 'explorer/plug-admin', token = who?.token } = {}) {
  const r = await fetch(`${LOCAL_API_URL}/functions/v1/${base}${path}`, { method, headers: { apikey: ANON, ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let b = null; try { b = JSON.parse(text); } catch { /* not JSON */ } return { s: r.status, b, text };
}
const plug = (who, m, p, body) => go(who, m, p, body, { base: 'explorer' });
const deep = (v, at = '') => (v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => [`${at}${Array.isArray(v) ? '' : k}`, ...deep(x, `${at}${Array.isArray(v) ? '' : `${k}.`}`)]) : []);
const lines = (who, action) => Number(localSql(`select count(*) from platform.admin_audit_log where actor_id = ${q(who.id)} and action = ${q(action)}`));
const cleanup = () => {
  const ids = people.map((p) => q(p.id)).join(',');
  if (bizId) localSql(`set session_replication_role = replica; delete from partners.ask_notice where ask_id in (select id from partners.hold_ask where business_id = ${q(bizId)}); delete from partners.hold_ask where business_id = ${q(bizId)}; delete from partners.admin_action where business_id = ${q(bizId)}; delete from partners.stock_item where business_id = ${q(bizId)}; delete from partners.location where business_id = ${q(bizId)}; delete from partners.member where business_id = ${q(bizId)}; delete from partners.business where id = ${q(bizId)}`);
  localSql(`delete from places.demand_search where query like '%${run}%' or id in (select id from places.demand_search where created_at = '2099-01-01'); delete from platform.admin_audit_log where actor_id in (${ids}); delete from explorer.staff where user_id in (${ids}); delete from partners.rate_count where key like 'plug-password%'; delete from auth.users where id in (${ids});`);
};
const HEALTH0 = () => JSON.parse(localSql('select explorer.health()'));

try {
  const [owner, support, viewer, nobody, ann, bob] = await Promise.all([person('owner', true), person('support', true), person('viewer', true), person('nobody', true), person('ann'), person('bob')]);
  for (const [p, a] of [[owner, 'owner'], [support, 'support'], [viewer, 'viewer']]) localSql(`insert into explorer.staff (user_id, access) values (${q(p.id)}, ${q(a)})`);
  for (const p of [ann, bob, support]) is('join', await plug(p, 'POST', '/join', {}), 200);

  // Who gets in, call by call.
  const none = randomUUID();
  for (const [m, p, body, ok] of [
    ['GET', '/overview', undefined, [200, 200, 200]], ['GET', '/people', undefined, [200, 200, 200]], ['GET', `/people/${none}`, undefined, [404, 404, 404]], ['GET', '/wanted', undefined, [200, 200, 200]], ['GET', '/wanted/one?key=nothing', undefined, [404, 404, 404]],
    ['GET', '/health', undefined, [200, 200, 200]], ['GET', '/holds', undefined, [200, 200, 200]], ['POST', `/people/${none}/suspend`, { reason: 'rude' }, [404, 404, 403]], ['POST', `/people/${none}/reopen`, {}, [404, 404, 403]],
    ['POST', `/people/${none}/sign-out`, {}, [404, 404, 403]], ['POST', `/people/${none}/password-email`, {}, [404, 404, 403]], ['POST', `/holds/shops/${none}/turn-on`, {}, [404, 404, 403]],
  ]) {
    is(`${m} ${p}: signed out`, await go(null, m, p, body), 401); is(`${m} ${p}: not staff`, await go(nobody, m, p, body), 403, 'not_roam_staff'); is(`${m} ${p}: no second step`, await go(owner, m, p, body, { token: await owner.signIn() }), 403, 'mfa_required');
    for (const [i, w] of [owner, support, viewer].entries()) is(`${m} ${p}: ${['owner', 'support', 'viewer'][i]}`, await go(w, m, p, body), ok[i]);
  }
  for (const f of ['plug_people', 'plug_person', 'plug_suspend', 'plug_health', 'plug_overview', 'wanted_since', 'health', 'watch_jobs', 'job_note']) check(`${f} is the server's only`, localSql(`select bool_or(has_function_privilege(r, p.oid, 'execute')) from pg_proc p, unnest(array['anon','authenticated']) r where p.proname = ${q(f)}`).trim() === 'f');
  check('nobody reads the job tables', localSql("select bool_or(has_table_privilege(r, t, 'select')) from unnest(array['anon','authenticated','service_role']) r, unnest(array['explorer.job_seen','explorer.job_watch']) t").trim() === 'f');

  // People: the list, the search, the log, what is never there.
  const list = await go(viewer, 'GET', '/people?limit=2'); check('newest first, two at a time', list.b.people.length === 2 && list.b.next && list.b.people[0].joinedAt >= list.b.people[1].joinedAt, list.text);
  const all = []; let next = {}; do { const r = await go(viewer, 'GET', `/people?limit=100&${new URLSearchParams(next)}`); if (r.s !== 200) { check('pages', false, r.text); break; } all.push(...r.b.people.map((p) => p.id)); next = r.b.next; } while (next);
  check('every person once', all.length === list.b.counts.all && new Set(all).size === all.length, [all.length, list.b.counts]);
  check('looking at the list isn\'t logged', lines(viewer, 'person_search') === 0);
  is('two letters', await go(viewer, 'GET', '/people?q=pb'), 422, 'invalid');
  const found = await go(viewer, 'GET', `/people?q=${encodeURIComponent(`pb ann ${run}`)}`); check('by name, any case', found.b.people.length === 1 && found.b.people[0].id === ann.id && found.b.people[0].name === `Pb ann ${run}`, found.text);
  await go(viewer, 'GET', `/people?q=${encodeURIComponent(`pb ann ${run}`)}`); check('one line for the same search', lines(viewer, 'person_search') === 1);
  check('by email', (await go(viewer, 'GET', `/people?q=${encodeURIComponent(bob.email)}`)).b.people[0]?.id === bob.id); check('% and _ are only letters', (await go(viewer, 'GET', '/people?q=%25%25%25')).b.people.length === 0 && (await go(viewer, 'GET', '/people?q=___')).b.people.length === 0);
  const said = localSql(`select string_agg(details, '|') from platform.admin_audit_log where actor_id = ${q(viewer.id)} and action = 'person_search'`); check('the words and how many; never a whole email', said.includes(`pb ann ${run}, 1 found`) && said.includes('pl…@…, 1 found') && !said.includes(bob.email), said);
  const one = await go(viewer, 'GET', `/people/${ann.id}`); await go(viewer, 'GET', `/people/${ann.id}`); check('a person opened is one line', lines(viewer, 'person_open') === 1);
  const MAY = ['id', 'name', 'email', 'joinedAt', 'lastIn', 'you', 'staff', 'state', 'suspended', 'suspended.at', 'suspended.by', 'suspended.reason', 'sent', 'sent.places', 'sent.reports', 'sent.used', 'sent.notUsed', 'businesses', 'businesses.id', 'businesses.name', 'businesses.role'];
  check('a person: only what is allowed, field by field', deep(one.b).filter(Boolean).every((k) => MAY.includes(k.replace(/\.$/, ''))), deep(one.b)); check('the list too', Object.keys(list.b.people[0]).sort().join() === 'email,id,joinedAt,lastIn,name,state', list.b.people[0]);

  // What they sent, counted.
  const place = localSql("select id from places.place where status = 'verified' limit 1").trim();
  localSql(`insert into explorer.place_report (id, user_id, place_id, what, status) values (gen_random_uuid(), ${q(ann.id)}, ${q(place)}, 'closed', 'used'), (gen_random_uuid(), ${q(ann.id)}, ${q(place)}, 'hours', 'not_used'), (gen_random_uuid(), ${q(ann.id)}, ${q(place)}, 'moved', 'pending'); insert into explorer.pin_receipt (user_id, place_id) values (${q(ann.id)}, ${q(place)})`);
  const c = (await go(viewer, 'GET', `/people/${ann.id}`)).b.sent; check('counts', c.places === 1 && c.reports === 3 && c.used === 2 && c.notUsed === 1, c);

  // Suspend: every save refused, looking and leaving open.
  is('a reason is needed', await go(support, 'POST', `/people/${ann.id}/suspend`, {}), 422); is('from the list', await go(support, 'POST', `/people/${ann.id}/suspend`, { reason: 'because' }), 422);
  is('Roam staff can\'t be', await go(owner, 'POST', `/people/${support.id}/suspend`, { reason: 'rude' }), 409, 'is_staff');
  const k = randomUUID(); const both = await Promise.all([go(support, 'POST', `/people/${ann.id}/suspend`, { reason: 'fake_places' }, { key: k }), go(owner, 'POST', `/people/${ann.id}/suspend`, { reason: 'rude' })]);
  check('two at once: one wins, the other is told', both.map((r) => r.s).sort().join() === '200,409' && both.find((r) => r.s === 409).b.code === 'already_checked', both.map((r) => r.text));
  if (both[0].s !== 200) { await go(owner, 'POST', `/people/${ann.id}/reopen`, {}); await go(support, 'POST', `/people/${ann.id}/suspend`, { reason: 'fake_places' }, { key: `${k}x` }); }
  const stopped = await go(viewer, 'GET', `/people/${ann.id}`); check('who, when and why', stopped.b.state === 'suspended' && stopped.b.suspended.by.startsWith('Pb') && stopped.b.suspended.reason === 'fake_places', stopped.text);
  check('in the Suspended list, not in Active', (await go(viewer, 'GET', `/people?state=suspended&q=${encodeURIComponent(`ann ${run}`)}`)).b.people.length === 1 && (await go(viewer, 'GET', `/people?state=active&q=${encodeURIComponent(`ann ${run}`)}`)).b.people.length === 0);
  // Every call in the server's own files that saves something, read from the code, so a new one is checked too.
  const files = ['index.ts', 'my_vehicle.ts', 'my_account.ts', 'plug_things.ts', 'holds.ts']; const calls = files.flatMap((f) => [...readFileSync(join(root, 'supabase/functions/explorer', f), 'utf8').matchAll(/app\.(post|put|patch|delete)\("([^"]+)"/g)].map((m) => [m[1].toUpperCase(), m[2]])).filter(([, p]) => !/^\/(admin|jobs)\//.test(p));
  const OPEN = ['POST /join', 'PUT /me/alert-settings', 'PUT /me/country', 'POST /me/alerts/read', 'PUT /consent', 'POST /pins/:id/withdraw', 'POST /holds/:id/cancel', 'PUT /me/home'];
  check('the calls were found', calls.length >= 25, calls.length);
  for (const [m, p] of calls) {
    if (m === 'DELETE' && p === '/me') continue;
    const r = await plug(ann, m, p.replace(/:kind/, 'place').replace(/:code/, 'JM').replace(/:id/, none), {}); const open = m === 'DELETE' || OPEN.includes(`${m} ${p}`);
    if (open) check(`${m} ${p} stays open`, r.b?.code !== 'suspended', r.text); else { is(`${m} ${p} is refused`, r, 403, 'suspended'); }
  }
  check('the words say why', (await plug(ann, 'POST', '/fuel-logs', {})).b.error.includes('fake places'));
  for (const p of ['/me/summary', '/me/reports', '/me/alerts', '/my-vehicle', '/saved', '/me/export', '/holds']) is(`still opens ${p}`, await plug(ann, 'GET', p), 200);
  const j = await plug(ann, 'POST', '/join', {}); check('opening the app tells them', j.s === 200 && j.b.suspended === 'Fake places', j.text); check('their download doesn\'t name who', !(await plug(ann, 'GET', '/me/export')).text.includes('suspended_by'));
  check('someone else isn\'t touched', (await plug(bob, 'PUT', '/me/name', { name: 'Bob B' })).s === 200 && (await plug(bob, 'POST', '/join', {})).b.suspended === null);
  check('Partners still works for them', (await go(ann, 'GET', '/me', undefined, { base: 'partners' })).s === 200); is('Dominion\'s own calls aren\'t gated', await plug(ann, 'POST', '/admin/flags', {}), (await plug(bob, 'POST', '/admin/flags', {})).s);
  is('reopen', await go(support, 'POST', `/people/${ann.id}/reopen`, {}), 200); is('reopen twice', await go(support, 'POST', `/people/${ann.id}/reopen`, {}), 409, 'already_checked'); is('they can save again', await plug(ann, 'PUT', '/me/name', { name: 'Ann A' }), 200);

  // Sign out everywhere, password email.
  is('sign out', await go(support, 'POST', `/people/${bob.id}/sign-out`, {}), 200); is('their sign-in has ended', await plug(bob, 'GET', '/me/summary'), 401); is('you can sign yourself out', await go(support, 'POST', `/people/${support.id}/sign-out`, {}), 200);
  localSql(`insert into explorer.profile (user_id) values (${q(owner.id)}) on conflict do nothing`); is('support can\'t sign out an owner', await go(support, 'POST', `/people/${owner.id}/sign-out`, {}), 401);
  const s2 = await person('support2', true); localSql(`insert into explorer.staff (user_id, access) values (${q(s2.id)}, 'support')`); is('nor another support person an owner', await go(s2, 'POST', `/people/${owner.id}/sign-out`, {}), 403, 'not_allowed');
  const mails = []; for (let i = 0; i < 4; i++) mails.push(await go(s2, 'POST', `/people/${ann.id}/password-email`, {})); check('3 emails an hour for one person', mails.slice(0, 3).every((r) => r.b.code === 'not_sent' || r.b.sent) && mails[3].s === 429 && mails[3].b.retryAfter > 0, mails.map((r) => r.text));
  const again = randomUUID(), tries = []; for (let i = 0; i < 4; i++) tries.push(await go(s2, 'POST', `/people/${bob.id}/password-email`, {}, { key: again })); check('trying the same one again counts too', tries[3].s === 429 || tries[3].b.sent, tries.map((r) => r.text));
  check('one that didn\'t go out isn\'t in the log', mails[0].b.sent || lines(s2, 'person_email') === 0);

  // Wanted: only what Roam knows; a number from 5; a car from 5.
  const part = JSON.parse(localSql("select jsonb_build_object('id', id, 'name', name) from public.part_master where catalog_decision = 'confirmed' and id not in (select part_id from places.demand_search where part_id is not null) order by id limit 1")); const car = JSON.parse(localSql("select jsonb_build_object('id', id, 'car', make || ' ' || model) from public.vehicle_catalog order by id limit 1"));
  const ask = (n, query, partId, variant, ago = '1 hour') => localSql(`insert into places.demand_search (query, part_id, variant_id, created_at) select ${q(query)}, ${partId ? q(partId) : 'null'}, ${variant ? q(variant) : 'null'}, now() - interval ${q(ago)} from generate_series(1, ${n})`);
  const wk = `part:${part.id}`; const get = async (d = 7) => { let after; for (;;) { const r = await go(viewer, 'GET', `/wanted?days=${d}&limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`); const x = r.b.rows.find((w) => w.key === wk); if (x || !r.b.next) return x; after = r.b.next; } };
  ask(4, `x ${run}`, part.id, car.id); let w = await get(); check('4 searches: no number, no car', w && w.count === null && w.cars.length === 0 && !JSON.stringify(w).includes('4,'), w); let w1 = await go(viewer, 'GET', `/wanted/one?key=${encodeURIComponent(wk)}&days=7`); check('nor on its own page', w1.b.count === null && w1.b.times === null && w1.b.other === null && w1.b.cars.length === 0, w1.text);
  ask(1, `x ${run}`, part.id, null); w = await get(); check('5 searches, 4 with a car: a number, still no car', w.count === 5 && w.cars.length === 0, w);
  ask(1, `x ${run}`, part.id, car.id); w = await get(); check('5 with the car: named, make and model only', w.count === 6 && w.cars.join() === car.car, w);
  ask(2, `x ${run}`, part.id, null, '40 days'); w1 = await go(viewer, 'GET', `/wanted/one?key=${encodeURIComponent(wk)}&days=90`); check('its page: by week, cars, others', w1.b.count === 8 && w1.b.step === 'week' && w1.b.times.reduce((n, t) => n + t.count, 0) === 8 && w1.b.cars[0].count === 5 && w1.b.other === 3, w1.text);
  check('7 days: a bar for each day', (await go(viewer, 'GET', `/wanted/one?key=${encodeURIComponent(wk)}&days=7`)).b.times.length === 7);
  for (const typed of [`Marlon Green ${run}`, `ann${run}@example.com`, `12 Hope Road ${run}`, `my${run} brakes please`, `<b>${run}</b>`]) ask(6, typed); const seen = JSON.stringify([(await go(viewer, 'GET', '/wanted?days=7&limit=100')).b, (await go(viewer, 'GET', '/overview')).b]); check('a name, an email, an address: never shown', !seen.includes(run) && !/marlon|@example|hope road/i.test(seen), seen.slice(0, 300));
  const keys = []; let after; do { const r = await go(viewer, 'GET', `/wanted?days=90&limit=2${after ? `&after=${encodeURIComponent(after)}` : ''}`); keys.push(...r.b.rows.map((x) => x.key)); after = r.b.next; } while (after); check('pages: each once', new Set(keys).size === keys.length && keys.includes(wk), keys.length); is('8 days isn\'t a choice', await go(viewer, 'GET', '/wanted?days=8'), 422);
  localSql(`delete from places.demand_search where query like '%${run}%'`);

  // Holds: by shop, and asking back on.
  bizId = localSql(`insert into partners.business (name, parish, phone, email, status, created_by) values ('Hold ${run}', 'Kingston', '876-555-0100', 'x@local.test', 'approved', ${q(owner.id)}) returning id`).split('\n')[0].trim();
  const loc = localSql(`insert into partners.location (business_id, name, parish, created_by) values (${q(bizId)}, 'Main', 'Kingston', ${q(owner.id)}) returning id`).split('\n')[0].trim();
  const item = localSql(`set session_replication_role = replica; insert into partners.stock_item (business_id, location_id, name, sku, condition, on_hand, created_by) values (${q(bizId)}, ${q(loc)}, 'Pad', 'PAD-1', 'new', 1, ${q(owner.id)}) returning id`).split('\n').find((l) => /^[0-9a-f-]{36}$/.test(l.trim())).trim();
  localSql(`insert into partners.hold_ask (business_id, location_id, stock_item_id, user_id, qty, come_on, answer_by, status, reason, ended_why, answered_by, done_at) values (${[['no', "'sold'", 'null', q(owner.id)], ['ended', 'null', "'no_answer'", 'null'], ['ended', 'null', "'no_answer'", 'null'], ['cancelled', 'null', 'null', 'null']].map(([s, r, e, a]) => `${q(bizId)}, ${q(loc)}, ${q(item)}, ${q(ann.id)}, 1, current_date, now(), ${q(s)}, ${r}, ${e}, ${a}, now()`).join('), (')})`);
  const h = await go(viewer, 'GET', '/holds?days=7'); const row = h.b.shops.find((s) => s.id === loc); check('asked, yes, no, no answer', row && row.asked === 4 && row.yes === 0 && row.no === 1 && row.missed === 2 && h.b.asked >= 4, h.text); check('never a customer', !h.text.includes(ann.id) && !/customer|phone/i.test(h.text));
  is('already on', await go(support, 'POST', `/holds/shops/${loc}/turn-on`, {}).then((r) => r), 401); is('already on, asked by someone signed in', await go(s2, 'POST', `/holds/shops/${loc}/turn-on`, {}), 409, 'already_checked');
  localSql(`update partners.location set asks_on = false where id = ${q(loc)}`); is('one that stopped by itself isn\'t ours to turn on', await go(s2, 'POST', `/holds/shops/${loc}/turn-on`, {}), 409, 'already_checked'); check('and isn\'t listed', !(await go(viewer, 'GET', '/holds')).b.off.some((s) => s.id === loc));
  localSql(`update partners.location set asks_off_at = now() where id = ${q(loc)}`); check('three missed: listed', (await go(viewer, 'GET', '/holds')).b.off.some((s) => s.id === loc)); is('turn on', await go(s2, 'POST', `/holds/shops/${loc}/turn-on`, {}), 200); check('it is on, and counted from now', localSql(`select asks_on and asks_off_at is null and asks_since > now() - interval '1 minute' from partners.location where id = ${q(loc)}`).trim() === 't');
  check('in the business\'s history', (await go(viewer, 'GET', `/log?business=${bizId}`)).b.actions[0]?.action === 'asks_on');

  // Health.
  const base = HEALTH0(); check('health answers', base.jobs.length === 15 && base.scans.most > 0, base);
  localSql(`insert into partners.member (business_id, user_id, role, status, created_by) values (${q(bizId)}, ${q(owner.id)}, 'owner', 'active', ${q(owner.id)})`); const mem = localSql(`select id from partners.member where business_id = ${q(bizId)}`).trim();
  const kept = localSql("select coalesce(json_agg(j), '[]') from explorer.job_seen j").trim();
  try {
    localSql(`insert into partners.morning_email (business_id, member_id, day, new_items, status, created_at) values (${q(bizId)}, ${q(mem)}, current_date, 1, 'waiting', now() - interval '40 minutes')`);
    let x = HEALTH0(); check('an email 40 minutes late: not working', x.emails.state === 'broken' && x.emails.count >= 1 && x.problems === base.problems + (base.emails.state === 'broken' ? 0 : 1), x); check('and under the bell', (await go(viewer, 'GET', '/needs')).b.health === x.problems && (await go(viewer, 'GET', '/overview')).b.health.problems === x.problems);
    localSql(`update partners.morning_email set status = 'failed', created_at = now() - interval '2 hours' where business_id = ${q(bizId)}; insert into partners.morning_email (business_id, member_id, day, new_items, status, sent_at) values (${q(bizId)}, ${q(mem)}, current_date - 1, 1, 'sent', now())`); x = HEALTH0(); check('one failed, a later one went: some', x.emails.state === 'some' && x.problems === base.problems, x.emails);
    localSql(`select partners.job_note('partners-photo-clean-up', false)`); x = HEALTH0(); check('a job whose work failed', x.jobs.find((y) => y.job === 'partners-photo-clean-up').state === 'broken'); localSql(`select partners.job_note('partners-photo-clean-up', true)`); check('and works again', HEALTH0().jobs.find((y) => y.job === 'partners-photo-clean-up').state === 'fine'); localSql(`select partners.job_note('someone-elses-job', false)`); check('only our jobs', localSql("select count(*) from explorer.job_seen where job = 'someone-elses-job'").trim() === '0');
    localSql(`insert into explorer.job_seen (job, last_at) values ('partners-morning-list', now() - interval '27 hours') on conflict (job) do update set last_at = excluded.last_at, failing_since = null, call_failing_since = null`); check('one that didn\'t run is late', HEALTH0().jobs.find((y) => y.job === 'partners-morning-list').state === 'late');
    const lim = localSql('select paper_reads_a_day from explorer.app_setting').trim(); localSql('update explorer.app_setting set paper_reads_a_day = 0'); check('no scans left', HEALTH0().scans.state === 'full'); localSql(`update explorer.app_setting set paper_reads_a_day = ${lim}`);
    const w0 = localSql("begin; update explorer.job_watch set at = now() - interval '1 hour'; select 'R' || explorer.health()::text; rollback;"); check('the timer stopped: one problem, not ten', w0.includes('"stopped"') && JSON.parse(w0.slice(w0.indexOf('R{') + 1, w0.lastIndexOf('}') + 1)).problems <= base.problems + 2, w0.slice(0, 300));
  } finally { localSql(`delete from partners.morning_email where business_id = ${q(bizId)}; delete from explorer.job_seen; insert into explorer.job_seen select * from json_populate_recordset(null::explorer.job_seen, ${q(kept)})`); }

  // The log knows them.
  const log = await go(viewer, 'GET', '/log?kind=person&limit=200'); check('every one in the log, with the person', ['person_suspend', 'person_reopen', 'person_sign_out', 'person_open', 'person_search'].every((a) => log.b.actions.some((x) => x.action === a)) && log.b.actions.some((x) => x.action === 'person_suspend' && x.target === 'Ann A' && x.reason), log.text);
  localSql(`select platform.delete_own_account(${q(ann.id)})`); check('a deleted person has no name there', (await go(viewer, 'GET', '/log?kind=person&limit=200')).b.actions.filter((x) => x.action === 'person_suspend')[0].target !== 'Ann A'); is('and is gone from People', await go(viewer, 'GET', `/people/${ann.id}`), 404);
} finally { cleanup(); }
console.log(`${passed} passed, ${failures.length} failed`); if (failures.length) process.exitCode = 1;
