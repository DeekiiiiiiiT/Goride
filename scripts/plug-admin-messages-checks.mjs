#!/usr/bin/env node
/**
 * Roam Plug Admin: Messages and Settings, called for real on the LOCAL test copy (docs/plans/plug-admin.md §6 rules 6 to 10, §7, §8 and §10).
 *   node scripts/plug-admin-messages-checks.mjs --slot=b
 * Makes its own people, business and messages, and puts every switch, contact and limit back as it was. Run it alone: it turns sections off for a moment.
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
  const email = `plugmsg-${label}-${run}@local.test`, password = randomUUID();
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
const sql1 = (t) => localSql(t).trim();
const audit = (who, action) => Number(sql1(`select count(*) from platform.admin_audit_log where actor_id = ${q(who.id)} and action = ${q(action)}`));
const FLAGS = "('plug.map_it','plug.fuel_log','plug.garage','plug.documents','plug.parts','plug.go')";
const before = { flags: sql1("select json_agg(f) from public.platform_feature_flags f where name in " + FLAGS), contacts: sql1("select coalesce(json_agg(c), '[]') from explorer.contact c"), scans: sql1('select paper_reads_a_day from explorer.app_setting'), app: sql1('select json_agg(s) from explorer.app_setting s'), mails: sql1("select coalesce(json_agg(c), '[]') from partners.rate_count c where key = 'morning-emails:sent'") };
const cleanup = () => {
  const ids = people.map((p) => q(p.id)).join(',') || q(randomUUID());
  localSql(`update public.platform_feature_flags f set enabled = o.enabled, updated_at = o.updated_at from json_populate_recordset(null::public.platform_feature_flags, ${q(before.flags)}) o where o.name = f.name;
    delete from explorer.contact; insert into explorer.contact select * from json_populate_recordset(null::explorer.contact, ${q(before.contacts)}); update explorer.app_setting s set paper_reads_a_day = ${before.scans}, oldest_build = o.oldest_build, news = o.news, news_build = o.news_build from json_populate_recordset(null::explorer.app_setting, ${q(before.app)}) o;
    delete from partners.rate_count where key = 'morning-emails:sent' or key like 'plug-message-test%'; insert into partners.rate_count select * from json_populate_recordset(null::partners.rate_count, ${q(before.mails)});
    delete from explorer.notification where message_id in (select id from explorer.message where created_by in (${ids})) or user_id in (${ids}); delete from explorer.message where created_by in (${ids}) or created_by is null;`);
  if (bizId) localSql(`set session_replication_role = replica; delete from partners.member where business_id = ${q(bizId)}; delete from partners.location where business_id = ${q(bizId)}; delete from partners.business where id = ${q(bizId)}`);
  localSql(`delete from partners.request_log where scope in (${people.map((p) => q(`user:${p.id}`)).join(',') || "''"}); delete from platform.admin_audit_log where actor_id in (${ids}); delete from explorer.staff where user_id in (${ids}); delete from auth.users where id in (${ids});`);
};
const until = async (get, ok, ms = 15000) => { const end = Date.now() + ms; let v; do { v = await get(); if (ok(v)) return v; await new Promise((r) => setTimeout(r, 400)); } while (Date.now() < end); return v; };
/** Inside one transaction that is thrown away: the timer never sees it. The answer is the last line that starts with R. */
const dry = (text) => { const out = localSql(`begin; ${text}; rollback;`); return out.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('R')).map((l) => l.slice(1)); };

try {
  if (sql1("select count(*) from explorer.message where status <> 'draft' and sent_on = (now() at time zone 'America/Jamaica')::date") !== '0') throw new Error('A message already went out today on this slot. Remove it first.');
  const [owner, second, support, viewer, nobody, ann, bob, cat] = await Promise.all([person('owner', true), person('second', true), person('support', true), person('viewer', true), person('nobody', true), person('ann'), person('bob'), person('cat')]);
  for (const [p, a] of [[owner, 'owner'], [second, 'owner'], [support, 'support'], [viewer, 'viewer']]) localSql(`insert into explorer.staff (user_id, access) values (${q(p.id)}, ${q(a)})`);
  for (const p of [ann, bob, cat]) is('join', await plug(p, 'POST', '/join', {}), 200);
  bizId = randomUUID(); const loc = randomUUID();
  const m1 = { title: 'Find a part near you', body: 'See which shops have the part for your car.', link: '/parts/find', audience: 'people', country: 'JM' };
  const none = randomUUID();

  // Who may do what, call by call.
  const calls = [['GET', '/messages', undefined, [200, 200, 200]], ['GET', '/messages/reach?audience=people&country=JM', undefined, [200, 200, 200]], ['GET', `/messages/${none}`, undefined, [404, 404, 404]], ['PUT', `/messages/${none}`, { ...m1, version: 1 }, [404, 403, 403]],
    ['DELETE', `/messages/${none}`, undefined, [404, 403, 403]], ['POST', `/messages/${none}/test`, { version: 1 }, [404, 403, 403]], ['POST', `/messages/${none}/send`, { version: 1 }, [404, 403, 403]], ['POST', `/messages/${none}/stop`, {}, [404, 403, 403]],
    ['GET', '/settings', undefined, [200, 200, 200]], ['PUT', '/settings/sections/nothing', { on: true }, [404, 404, 404]], ['PUT', '/settings/contacts/QQ', { whatsapp: '', email: '' }, [404, 403, 403]], ['PUT', '/settings/app', { minBuild: null, whatsNew: [], whatsNewBuild: null }, [200, 403, 403]]];
  await Promise.all(calls.map(async ([m, p, body, ok]) => {
    is(`${m} ${p}: signed out`, await go(null, m, p, body), 401); is(`${m} ${p}: not staff`, await go(nobody, m, p, body), 403);
    for (const [i, w] of [owner, support, viewer].entries()) is(`${m} ${p}: ${['owner', 'support', 'viewer'][i]}`, await go(w, m, p, body), ok[i]);
  }));
  const weak = await owner.signIn(); is('no second step: look', await go(owner, 'GET', '/messages', undefined, { token: weak }), 403, 'mfa_required'); is('no second step: write', await go(owner, 'POST', '/messages', m1, { token: weak }), 403, 'mfa_required'); is('no second step: switch', await go(owner, 'PUT', '/settings/sections/go', { on: false, reason: 'test' }, { token: weak }), 403, 'mfa_required');
  for (const w of [support, viewer]) { is('only an owner writes', await go(w, 'POST', '/messages', m1), 403); is('only an owner switches', await go(w, 'PUT', '/settings/sections/go', { on: false, reason: 'test' }), 403); is('only an owner sets the limit', await go(w, 'PUT', '/settings/scans', { most: 1 }), 403); }
  const mine = "'reach','message_print','message_json','need_message','need_draft','plug_messages','plug_message','plug_reach','plug_save_message','plug_drop_message','plug_test_message','plug_message_tested','plug_send_message','plug_stop_message','take_message_sends','close_message','finish_message_sends','messages_due','tidy_messages','plug_settings','plug_set_section','plug_set_contact','plug_set_app','plug_set_scans','my_notice','see_notice','invoke_plug_messages'";
  check('nobody outside the server can call them', sql1(`select count(*) filter (where has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')) || '/' || count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('explorer','partners','private') and p.proname in (${mine})`) === '0/27');
  check('nobody reads the tables', sql1("select bool_or(has_table_privilege(r, t, 'select')) from unnest(array['anon','authenticated']) r, unnest(array['explorer.message','explorer.message_send','explorer.contact']) t") === 'f');
  is('the timer\'s door is shut', await go(owner, 'POST', '/messages', {}, { base: 'explorer/jobs' }), 403); is('and to nobody at all', await go(null, 'POST', '/messages', {}, { base: 'explorer/jobs' }), 403);

  // The words.
  for (const [name, bad] of [['no title', { title: ' ' }], ['61 letters', { title: 'a'.repeat(61) }], ['161 letters', { body: 'b'.repeat(161) }], ['a web address', { body: 'Go to https://evil.example/x' }], ['one without https', { body: 'Go to cheapparts.com now' }], ['in the title', { title: 'www.x' }], ['a page not on the list', { link: '/admin' }], ['another site', { link: 'https://x.co' }], ['a store page for people', { link: '/stock' }], ['no such group', { audience: 'everyone' }], ['something extra', { status: 'sent' }]]) is(`words: ${name}`, await go(owner, 'POST', '/messages', { ...m1, ...bad }), 422);
  is('a country that isn\'t open', await go(owner, 'POST', '/messages', { ...m1, country: 'QQ' }), 422, 'country');
  const sixty = await go(owner, 'POST', '/messages', { ...m1, title: '🚗'.repeat(60) }); is('60 pictures are 60 letters', sixty, 201); is('a sentence with a dot is fine', await go(owner, 'POST', '/messages', { ...m1, title: 'Two', body: 'Open at 8 a.m. Call first.' }), 201);
  const k = randomUUID(); const a = await go(owner, 'POST', '/messages', m1, { key: k }); is('write', a, 201); const again = await go(owner, 'POST', '/messages', m1, { key: k }); check('the same tap twice is one draft', again.b.id === a.b.id && Number(sql1(`select count(*) from explorer.message where created_by = ${q(owner.id)} and title = ${q(m1.title)}`)) === 1, again.text);
  check('a draft says who and where', a.b.status === 'draft' && a.b.countryName === 'Jamaica' && a.b.testedAt === null && a.b.version === 1 && a.b.by.startsWith('Pb owner'), a.text);
  const id = a.b.id; const v2 = await go(owner, 'PUT', `/messages/${id}`, { ...m1, body: 'Changed words.', version: 1 }); check('change', v2.s === 200 && v2.b.version === 2 && v2.b.body === 'Changed words.', v2.text);
  is('someone else changed it', await go(second, 'PUT', `/messages/${id}`, { ...m1, version: 1 }), 409, 'changed'); is('no draft goes without its version', await go(owner, 'PUT', `/messages/${id}`, m1), 409, 'changed');
  const two = await go(owner, 'GET', '/messages?limit=2'); const rest = await go(owner, 'GET', `/messages?limit=100&${new URLSearchParams(two.b.next)}`); check('pages, newest first, nothing twice', two.b.messages.length === 2 && rest.s === 200 && !rest.b.messages.some((x) => two.b.messages.some((y) => y.id === x.id)) && two.b.messages[0].id === id, two.text);

  // To yourself first.
  is('send before a test', await go(owner, 'POST', `/messages/${id}/send`, { version: 2 }), 409, 'test_first'); is('a test needs Roam Plug', await go(owner, 'POST', `/messages/${id}/test`, { version: 2 }), 409, 'no_plug');
  is('join', await plug(owner, 'POST', '/join', {}), 200); const t = await go(owner, 'POST', `/messages/${id}/test`, { version: 2 }); check('a test', t.s === 200 && !!t.b.testedAt, t.text);
  const al = await plug(owner, 'GET', '/me/alerts'); check('it\'s in their own Alerts, and nobody else\'s', al.b.rows.length === 1 && al.b.rows[0].title === m1.title && al.b.rows[0].link === '/parts/find' && al.b.rows[0].kind === 'news' && (await plug(ann, 'GET', '/me/alerts')).b.rows.length === 0, al.text);
  check('tested by one owner isn\'t tested by another', (await go(second, 'GET', `/messages/${id}`)).b.testedAt === null); is('so the other can\'t send', await go(second, 'POST', `/messages/${id}/send`, { version: 2 }), 409, 'test_first');
  const v3 = await go(owner, 'PUT', `/messages/${id}`, { ...m1, version: 2 }); check('new words need a new test', v3.b.testedAt === null, v3.text); is('and can\'t go', await go(owner, 'POST', `/messages/${id}/send`, { version: 3 }), 409, 'test_first');
  is('test again', await go(owner, 'POST', `/messages/${id}/test`, { version: 3 }), 200);

  // Who gets it: only who asked for news.
  const reach = async (g = 'people') => (await go(viewer, 'GET', `/messages/reach?audience=${g}&country=JM`)).b.count; const zero = await reach();
  if (zero === 0) { is('nobody to send to', await go(owner, 'POST', `/messages/${id}/send`, { version: 3 }), 409, 'nobody'); check('and it\'s still a draft', (await go(owner, 'GET', `/messages/${id}`)).b.status === 'draft'); }
  for (const p of [ann, bob, cat]) is('turn on news', await plug(p, 'PUT', '/me/alert-settings', { news: true }), 200); check('three more', await reach() === zero + 3, await reach());
  is('say the country', await plug(ann, 'PUT', '/me/country', { code: 'JM' }), 200); for (const c of ['QQ', 'jm', 5, '']) is('a country that isn\'t one', await plug(ann, 'PUT', '/me/country', { code: c }), 422); check('kept', sql1(`select country from explorer.profile where user_id = ${q(ann.id)}`) === 'JM');
  localSql(`update explorer.profile set country = null where user_id = ${q(bob.id)}`); check('one that never said is in the only country', await reach() === zero + 3);
  is('suspend', await go(support, 'POST', `/people/${cat.id}/suspend`, { reason: 'rude' }), 200); check('a suspended person isn\'t counted', await reach() === zero + 2); is('a suspended person can still say where they are', await plug(cat, 'PUT', '/me/country', { code: 'JM' }), 200);

  // Sending. Two owners, two taps, the same moment.
  const twin = await go(owner, 'POST', '/messages', { ...m1, title: 'The other one' }); await go(owner, 'POST', `/messages/${twin.b.id}/test`, { version: 1 });
  localSql(`insert into explorer.push_subscription (user_id, endpoint, p256dh, auth) values (${q(bob.id)}, 'https://127.0.0.1:9/none', 'x', 'y')`);
  const race = await Promise.all([go(owner, 'POST', `/messages/${id}/send`, { version: 3 }), go(owner, 'POST', `/messages/${id}/send`, { version: 3 }), go(owner, 'POST', `/messages/${twin.b.id}/send`, { version: 1 })]);
  check('of three taps at once, one goes', race.filter((r) => r.s === 200).length === 1 && race.filter((r) => r.s === 409).length === 2, race.map((r) => r.text)); const won = race[2].s === 200 ? twin.b.id : id, lost = won === id ? twin.b.id : id;
  const done = await until(() => go(viewer, 'GET', `/messages/${won}`), (r) => r.b.sent + r.b.gaveUp >= zero + 1); check('it goes by itself', done.b.total === zero + 2 && done.b.sent >= zero + 1, done.text);
  for (const [p, n] of [[ann, 1], [bob, 1], [cat, 0]]) { const r = (await plug(p, 'GET', '/me/alerts')).b.rows; check('one each, none for the suspended one', r.filter((x) => x.kind === 'news').length === n, r); }
  is('one a day', await go(owner, 'POST', `/messages/${lost}/send`, { version: lost === id ? 3 : 1 }), 409, 'one_a_day'); is('a sent one can\'t be changed', await go(owner, 'PUT', `/messages/${won}`, { ...m1, version: 3 }), 409, 'already_sent'); is('or deleted', await go(owner, 'DELETE', `/messages/${won}`), 409, 'already_sent'); is('or sent again', await go(owner, 'POST', `/messages/${won}/send`, { version: 3 }), 409, 'already_sent');
  check('who got it is on nobody\'s screen', !done.text.includes(ann.id) && !done.text.includes('@'));
  const end = await until(() => go(viewer, 'GET', `/messages/${won}`), (r) => r.b.status === 'sent'); check('then it\'s sent, and the numbers add up', end.b.status === 'sent' && end.b.sent + end.b.gaveUp === end.b.total, end.text);
  is('too late to stop', await go(owner, 'POST', `/messages/${won}/stop`, {}), 409, 'not_sending');
  is('delete a draft', await go(owner, 'DELETE', `/messages/${lost}`), 200); is('gone', await go(owner, 'GET', `/messages/${lost}`), 404);

  // The sender on its own, where the timer can't see it.
  const seed = (n, group = 'people') => `create temp table w on commit drop as select gen_random_uuid() as id, g as n from generate_series(1, ${n}) g; insert into auth.users (id, email, aud, role) select id, 'x' || n || '-${run}@local.test', 'authenticated', 'authenticated' from w; insert into explorer.profile (user_id, alert_news, country) select id, true, 'JM' from w on conflict (user_id) do update set alert_news = true, country = 'JM'; update explorer.message set at = at + interval '1 day' where status = 'sending'; insert into explorer.message (id, title, body, audience, country, status, sent_on, total) values ('${none}', 'T', 'B', '${group}', 'JM', 'sending', '2020-01-01', ${n}); insert into explorer.message_send (message_id, user_id) select '${none}', id from w`;
  const count = (w) => `select 'R' || count(*) from explorer.message_send where message_id = '${none}' and ${w}`;
  const t0 = Date.now(); const big = dry(`${seed(5000)}; select explorer.take_message_sends(1000, 10) from generate_series(1, 5); select 'R' || status || sent from explorer.message where id = '${none}'; select 'R' || count(*) from explorer.notification where message_id = '${none}'`);
  check('5,000 people without a phone set up: all in the app, once each', big[0] === 'sent5000' && big[1] === '5000', big); check(`5,000 in ${Date.now() - t0} ms`, Date.now() - t0 < 20000);
  const group = dry(`${seed(5)}; insert into explorer.push_subscription (user_id, endpoint, p256dh, auth) select id, 'https://x.example/' || n, 'x', 'y' from w; select 'R' || jsonb_array_length(explorer.take_message_sends(3, 10) -> 'to'); select 'R' || jsonb_array_length(explorer.take_message_sends(3, 10) -> 'to'); select 'R' || coalesce(explorer.take_message_sends(3, 10)::text, 'none');
    update explorer.message_send set taken_until = now() - interval '1 second' where message_id = '${none}'; select explorer.take_message_sends(3, 10); ${count("state = 'sent'")}; select 'R' || status from explorer.message where id = '${none}'`);
  check('a group each, never the same person twice', group[0] === '3' && group[1] === '2' && group[2] === 'none', group); check('a run that never came back: never a second phone alert', group[3] === '5' && group[4] === 'sent', group);
  // A phone that never answers: later each time, then given up after 5. (The test copy has no phone-alert keys, so this is the database's part.)
  const bad = `select explorer.take_message_sends(3, 10); select explorer.finish_message_sends('${none}', '{}', (select array_agg(id) from w)); select 'R' || state || tries || ':' || round(extract(epoch from next_try_at - now()) / 60) from explorer.message_send where message_id = '${none}'; update explorer.message_send set next_try_at = now() where message_id = '${none}'`;
  const lad = dry(`${seed(1)}; insert into explorer.push_subscription (user_id, endpoint, p256dh, auth) select id, 'https://x.example/' || n, 'x', 'y' from w; ${Array(5).fill(bad).join('; ')}; select 'R' || status || sent || gave_up from explorer.message where id = '${none}'; select 'R' || (explorer.health() ->> 'problems'); select 'R' || count(*) from explorer.notification where message_id = '${none}'`);
  check('2, 4, 8, 16 minutes, then given up', lad.slice(0, 4).join() === 'waiting1:2,waiting2:4,waiting3:8,waiting4:16' && lad[4].startsWith('failed5') && lad[5] === 'sent01', lad); check('one alert in the app all along', lad[7] === '1', lad); check('Health counts it', Number(lad[6]) > Number(sql1("select explorer.health() ->> 'problems'")), lad);
  const mail = dry(`delete from partners.rate_count where key = 'morning-emails:sent'; ${seed(4, 'businesses')}; select 'R' || jsonb_array_length(explorer.take_message_sends(3, 3) -> 'to'); update explorer.message_send set taken_until = now() - interval '1 second' where message_id = '${none}' and state = 'sending'; select 'R' || jsonb_array_length(explorer.take_message_sends(3, 10) -> 'to');
    select 'R' || count from partners.rate_count where key = 'morning-emails:sent'`);
  check('a lost email run is tried again, with the one left', mail[0] === '3' && mail[1] === '4', mail); check('counted with the morning emails', mail[2] === '7', mail);
  const full = dry(`insert into partners.rate_count (key, window_start, count) values ('morning-emails:sent', partners.day_start(partners.today()), 400) on conflict (key, window_start) do update set count = 400; ${seed(2, 'businesses')}; select 'R' || coalesce(explorer.take_message_sends(3, 10)::text, 'none'); ${count("state = 'waiting' and next_try_at > now()")}; select 'R' || explorer.messages_due()`);
  check('the day\'s emails used up: they wait for tomorrow', full[0] === 'none' && full[1] === '2' && full[2] === 'false', full);
  const left = dry(`${seed(2)}; delete from auth.users where id in (select id from w); select 'R' || explorer.messages_due(); select explorer.take_message_sends(3, 10); select 'R' || status from explorer.message where id = '${none}'`); check('everyone left deleted their account: it closes', left[0] === 'true' && left[1] === 'sent', left);
  const tidy = dry(`${seed(2)}; update explorer.message set status = 'sent', at = now() - interval '31 days' where id = '${none}'; select explorer.tidy_messages(); ${count('true')}; select 'R' || total from explorer.message where id = '${none}'`); check('the list goes after 30 days, the numbers stay', tidy[0] === '0' && tidy[1] === '2', tidy);
  const land = dry(`insert into geo.country select (jsonb_populate_record(null::geo.country, to_jsonb(c) || '{"code":"QZ","name":"Qz"}')).* from geo.country c where code = 'JM'; select 'R' || count(*) from explorer.reach('people', 'JM') where user_id = ${q(bob.id)}; select 'R' || count(*) from explorer.reach('people', 'QZ')`); check('with two countries, one that never said gets neither', land[0] === '0' && land[1] === '0', land);

  // To businesses: owners and managers, by email and on their Home.
  const cols = sql1("select string_agg(column_name, ',') from information_schema.columns where table_schema = 'partners' and table_name = 'business'").split(','); const src = sql1("select id from partners.business where status = 'approved' limit 1");
  localSql(`insert into partners.business select (jsonb_populate_record(null::partners.business, to_jsonb(b) || jsonb_build_object('id', ${q(bizId)}, 'name', 'Msg Parts ${run}'${cols.includes('created_by') ? `, 'created_by', ${q(ann.id)}` : ''}))).* from partners.business b where id = ${q(src)};
    insert into partners.location select (jsonb_populate_record(null::partners.location, to_jsonb(l) || jsonb_build_object('id', ${q(loc)}, 'business_id', ${q(bizId)}, 'name', 'Msg Shop ${run}', 'place_id', null))).* from partners.location l where business_id = ${q(src)} limit 1;
    insert into partners.member (business_id, user_id, role, status, created_by) values (${q(bizId)}, ${q(ann.id)}, 'owner', 'active', ${q(ann.id)}), (${q(bizId)}, ${q(bob.id)}, 'manager', 'active', ${q(ann.id)}), (${q(bizId)}, ${q(cat.id)}, 'staff', 'active', ${q(ann.id)})`);
  const got = dry(`select 'R' || count(*) from explorer.reach('businesses', 'JM') where user_id in (${q(ann.id)}, ${q(bob.id)}, ${q(cat.id)}); update partners.business set status = 'suspended', status_reason = 'x' where id = ${q(bizId)}; select 'R' || count(*) from explorer.reach('businesses', 'JM') where user_id in (${q(ann.id)}, ${q(bob.id)}, ${q(cat.id)})`); check('owners and managers of approved businesses, not staff', got[0] === '2' && got[1] === '0', got);
  const b1 = { title: 'Add photos to your parts', body: 'Parts with a photo get more calls.', link: '/stock', audience: 'businesses', country: 'JM' }; const b = await go(owner, 'POST', '/messages', b1); is('write to businesses', b, 201);
  const bt = await go(owner, 'POST', `/messages/${b.b.id}/test`, { version: 1 }); is('no email went, so no test', bt, 424, 'not_sent'); is('and it can\'t go', await go(owner, 'POST', `/messages/${b.b.id}/send`, { version: 1 }), 409, 'test_first');
  localSql(`select explorer.plug_message_tested(${q(owner.id)}, ${q(b.b.id)}, (select explorer.message_print(m) from explorer.message m where id = ${q(b.b.id)}), ${q(randomUUID())})`); const bs = await go(owner, 'POST', `/messages/${b.b.id}/send`, { version: 1 }); check('the same day as one to people is fine', bs.s === 200 && bs.b.status === 'sending' && bs.b.total >= 2, bs.text);
  const home = (p) => go(p, 'GET', `/b/${bizId}/home`, undefined, { base: 'partners' }); const ha = await home(ann); check('on the owner\'s Home', ha.b.notice?.title === b1.title && ha.b.notice.link === '/stock', ha.text); check('on the manager\'s', (await home(bob)).b.notice?.id === b.b.id); check('not on staff\'s', !('notice' in (await home(cat)).b));
  is('close it', await go(ann, 'POST', `/notices/${b.b.id}/seen`, {}, { base: 'partners' }), 200); check('gone for them, not for the other', (await home(ann)).b.notice === null && (await home(bob)).b.notice?.id === b.b.id); is('nonsense', await go(ann, 'POST', '/notices/abc/seen', {}, { base: 'partners' }), 404);
  is('stop', await go(owner, 'POST', `/messages/${b.b.id}/stop`, {}), 200); check('and it leaves the Home', (await home(bob)).b.notice === null); is('stop twice', await go(owner, 'POST', `/messages/${b.b.id}/stop`, {}), 409, 'not_sending');
  check('nobody is left waiting', await until(() => sql1(`select count(*) from explorer.message_send where message_id = ${q(b.b.id)} and state in ('waiting','sending')`), (n) => n === '0') === '0');
  const b2 = await go(owner, 'POST', '/messages', b1); localSql(`select explorer.plug_message_tested(${q(owner.id)}, ${q(b2.b.id)}, (select explorer.message_print(m) from explorer.message m where id = ${q(b2.b.id)}), ${q(randomUUID())})`); is('a stopped one was today\'s', await go(owner, 'POST', `/messages/${b2.b.id}/send`, { version: 1 }), 409, 'one_a_day');
  const cut = dry(`${seed(4)}; insert into explorer.push_subscription (user_id, endpoint, p256dh, auth) select id, 'https://x.example/' || n, 'x', 'y' from w; select explorer.take_message_sends(2, 10); select explorer.plug_stop_message(${q(owner.id)}, '${none}', ${q(randomUUID())}); select 'R' || count(*) from explorer.notification where message_id = '${none}'; ${count("state = 'waiting'")}; select explorer.finish_message_sends('${none}', '{}', (select array_agg(user_id) from explorer.message_send where message_id = '${none}')); ${count('true')}; select 'R' || status from explorer.message where id = '${none}'`);
  check('stopped half way: unread ones go, the rest never leave, a failed one isn\'t tried again', cut.join() === '0,0,0,stopped', cut);
  let last; for (let i = 0; i < 11; i++) last = await go(second, 'POST', `/messages/${b2.b.id}/test`, { version: 1 }); is('ten tests an hour', last, 429);

  // Sections. Each one stops its own saves and nothing else.
  const set = await go(viewer, 'GET', '/settings'); check('seven sections, a contact for each open country, today\'s scans', set.b.sections.map((x) => x.name).join() === 'add,fuel,vehicle,papers,parts,go,mechanics' && set.b.contacts[0].country === 'JM' && set.b.contacts[0].example && Number.isInteger(set.b.scans.used), set.text);
  is('off needs a reason', await go(owner, 'PUT', '/settings/sections/go', { on: false }), 422); is('a real one', await go(owner, 'PUT', '/settings/sections/go', { on: false, reason: ' x ' }), 422); is('no such section', await go(owner, 'PUT', '/settings/sections/help', { on: false, reason: 'test' }), 404); is('already on', await go(owner, 'PUT', '/settings/sections/go', { on: true }), 409, 'already_checked');
  const saves = { add: [['POST', '/pins'], ['POST', `/places/${none}/facility`]], fuel: [['POST', '/fuel-logs'], ['PATCH', `/fuel-logs/${none}`]], vehicle: [['POST', '/vehicles'], ['PATCH', `/vehicles/${none}`], ['POST', '/services'], ['PATCH', `/services/${none}`]], papers: [['PUT', '/papers'], ['POST', '/reminders']], parts: [['POST', '/holds']], go: [['POST', '/fare-reports'], ['POST', '/route-suggestions']] };
  const open = [['PUT', '/me/name', { name: 'Ann A' }], ['PUT', '/me/alert-settings', { news: true }], ['GET', '/me/alerts'], ['GET', '/me/export'], ['PUT', '/me/country', { code: 'JM' }]];
  const offAll = async (names, on) => Promise.all(names.map((n) => go(owner, 'PUT', `/settings/sections/${n}`, on ? { on: true } : { on: false, reason: 'Fixing it' })));
  for (const [name, list] of Object.entries(saves)) {
    const others = Object.entries(saves).filter(([n]) => n !== name).map(([, l]) => l[0]);
    is(`${name} off`, (await offAll([name]))[0], 200);
    const rs = await Promise.all([...list.map(([m, p]) => plug(ann, m, p, {})), ...others.map(([m, p]) => plug(ann, m, p, {}))]);
    check(`${name} off: its saves are refused in plain words`, rs.slice(0, list.length).every((r) => r.s === 403 && r.b.code === 'off' && /paused for now/.test(r.b.error)), rs.map((r) => r.text)); check(`${name} off: the others aren't`, rs.slice(list.length).every((r) => r.b?.code !== 'off'), rs.map((r) => r.text));
    is(`${name} on`, (await offAll([name], true))[0], 200); check(`${name} on again at once`, (await plug(ann, ...list[0], {})).b?.code !== 'off');
  }
  await offAll(['fuel']); check('the odometer still reads while Vehicle is on', (await plug(ann, 'POST', '/odometer-scan', {})).b?.code !== 'off'); await offAll(['vehicle']); check('not when both are off', (await plug(ann, 'POST', '/odometer-scan', {})).b?.code === 'off'); check('papers still read while Papers is on', (await plug(ann, 'POST', '/vehicle-papers/read', {})).b?.code !== 'off');
  await offAll(['add', 'papers', 'parts', 'mechanics', 'go']); check('all off: papers aren\'t read', (await plug(ann, 'POST', '/vehicle-papers/read', {})).b?.code === 'off'); for (const [m, p, body] of open) is(`all off: ${p} still works`, await plug(ann, m, p, body), 200); check('and deleting', (await plug(ann, 'DELETE', `/fuel-logs/${none}`)).b?.code !== 'off');
  const flags = await go(null, 'GET', '/flags', undefined, { base: 'explorer' }); check('the app is told', flags.s === 200 && /plug\.go/.test(flags.text), flags.text); const offs = (await go(viewer, 'GET', '/settings')).b.sections; check('off since when', offs.every((x) => !x.on && x.since), offs); await offAll([...Object.keys(saves), 'mechanics'], true);
  localSql(`update public.platform_feature_flags set enabled = false where name = 'plug.go'`); const two2 = await Promise.all([go(owner, 'PUT', '/settings/sections/go', { on: true }), go(second, 'PUT', '/settings/sections/go', { on: true })]); check('two owners at once: one did it', two2.map((r) => r.s).sort().join() === '200,409', two2.map((r) => r.text));

  // Support, and what the app is told.
  const pack = async () => (await (await fetch(`${LOCAL_API_URL}/functions/v1/platform-catalog/v1/countries/JM`, { headers: { apikey: ANON } })).json());
  for (const [n, body] of [['too short', { whatsapp: '555', email: '' }], ['letters', { whatsapp: 'call me', email: '' }]]) is(`WhatsApp ${n}`, await go(owner, 'PUT', '/settings/contacts/JM', body), 422, 'whatsapp'); is('not an email', await go(owner, 'PUT', '/settings/contacts/JM', { whatsapp: '', email: 'help@' }), 422);
  const ct = await go(owner, 'PUT', '/settings/contacts/JM', { whatsapp: '+1 (876) 555-0177', email: 'help@example.com' }); check('kept the way the country writes it', ct.b?.whatsapp === '8765550177' && ct.b.email === 'help@example.com', ct.text);
  const p1 = await pack(); check('in the country\'s pack', JSON.stringify(p1).includes('"support":{"whatsapp":"8765550177","email":"help@example.com"}'), JSON.stringify(p1).slice(0, 300)); is('empty is allowed', await go(owner, 'PUT', '/settings/contacts/JM', { whatsapp: '', email: '' }), 200); check('and the app is told there is none', JSON.stringify(await pack()).includes('"support":{"whatsapp":null,"email":null}'));

  // The scan limit.
  for (const n of [-1, 1.5, 100001, '5', null]) is(`limit ${n}`, await go(owner, 'PUT', '/settings/scans', { most: n }), 422); is('0 stops them', await go(owner, 'PUT', '/settings/scans', { most: 0 }), 200); check('Health says so', (await go(viewer, 'GET', '/health')).b.scans.state === 'full'); is('a new limit', await go(owner, 'PUT', '/settings/scans', { most: 750 }), 200); check('kept', (await go(viewer, 'GET', '/settings')).b.scans.most === 750);

  // The app's version: who must update, and what's new. Every phone may read it, nobody else may write it.
  const app = (minBuild, whatsNew, whatsNewBuild) => ({ minBuild, whatsNew, whatsNewBuild }), told = async () => (await go(null, 'GET', '/app-version', undefined, { base: 'explorer' }));
  for (const [n, b, say] of [['0', app(0, [], null)], ['a part of one', app(1.5, [], null)], ['words', app('8', [], null)], ['too big', app(1000000, [], null)], ['41 letters', app(null, ['x'.repeat(41)], 9), '40 letters'], ['four lines', app(null, ['a', 'b', 'c', 'd'], 9)], ['news with no version', app(null, ['Buses'], null), 'Type the version'], ['something else as well', { ...app(null, [], null), more: 1 }], ['nothing', {}]]) { const r = await go(owner, 'PUT', '/settings/app', b); check(`app version: ${n} is refused`, r.s === 422 && (!say || r.text.includes(say)), r.text); }
  const rules = app(8, ['Log fuel with one photo', 'Buses'], 9), sent = randomUUID(), put = await go(owner, 'PUT', '/settings/app', app(8, [' Log fuel with one photo ', '', 'Buses'], 9), { key: sent }); check('app version saved, tidied', put.s === 200 && JSON.stringify(put.b) === JSON.stringify(rules), put.text);
  const repeat = await go(owner, 'PUT', '/settings/app', app(8, [' Log fuel with one photo ', '', 'Buses'], 9), { key: sent }); check('sent twice is done once', repeat.s === 200 && audit(owner, 'app_change') === 1, repeat.text);
  const open2 = await told(); check('a phone with nobody signed in is told, and nothing more', open2.s === 200 && Object.keys(open2.b).join() === 'appUpdate' && ['minBuild', 'whatsNew', 'whatsNewBuild'].every((k) => JSON.stringify(open2.b.appUpdate[k]) === JSON.stringify(rules[k])) && Object.keys(open2.b.appUpdate).length === 3, open2.text);
  check('kept in Settings', JSON.stringify((await go(viewer, 'GET', '/settings')).b.app.whatsNew) === JSON.stringify(rules.whatsNew)); is('emptied', await go(owner, 'PUT', '/settings/app', app(null, [], null)), 200); check('nobody has to update', (await told()).b.appUpdate.minBuild === null); is('nothing changed', await go(owner, 'PUT', '/settings/app', app(null, [], null)), 200); check('and that isn\'t logged', audit(owner, 'app_change') === 2, audit(owner, 'app_change'));

  // All of it in the log, without the words of a message.
  for (const [w, x] of [[owner, 'message_write'], [owner, 'message_change'], [owner, 'message_test'], [owner, 'message_send'], [owner, 'message_stop'], [owner, 'message_delete'], [owner, 'section_off'], [owner, 'section_on'], [owner, 'contact_change'], [owner, 'scans_change'], [owner, 'app_change']]) check(`logged: ${x}`, audit(w, x) >= 1);
  const lm = await go(viewer, 'GET', '/log?kind=message&limit=50'), ls = await go(viewer, 'GET', '/log?kind=settings&limit=50'); check('found under Messages, with the title', lm.s === 200 && lm.text.includes('Add photos to your parts') && !lm.text.includes('get more calls'), lm.text); check('found under Settings, with the section and why', ls.s === 200 && ls.text.includes('Fuel: Fixing it') && ls.text.includes(' to 750'), ls.text);
  const ex = (await plug(bob, 'GET', '/me/export')).text; check('someone\'s download has their country', /"country"/.test(ex), ex.slice(0, 200));
} finally { cleanup(); }
console.log(`${passed} passed, ${failures.length} failed`); if (failures.length) process.exitCode = 1;
