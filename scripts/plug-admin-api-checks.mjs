#!/usr/bin/env node
/**
 * Roam Plug Admin's server, called for real on the LOCAL test copy: every call, every kind of person (docs/plans/plug-admin.md §10).
 *   node scripts/plug-admin-api-checks.mjs --slot=b
 * Makes its own people and removes them again.
 */
import { spawnSync } from 'node:child_process';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DB_CONTAINER, LOCAL_API_URL, SLOT, ensureLogins, localSql, totpCode } from './lib/testcopyLocal.mjs';
import { guardSlot } from './lib/testcopySlots.mjs';

guardSlot(SLOT, join(dirname(fileURLToPath(import.meta.url)), '..'), `run checks on slot ${SLOT.label}`);
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const sha = (s) => createHash('sha256').update(s).digest('hex');
const env = spawnSync('docker', ['inspect', DB_CONTAINER.replace('supabase_db_', 'supabase_edge_runtime_'), '--format', '{{range .Config.Env}}{{println .}}{{end}}'], { encoding: 'utf8' }).stdout;
const keyOf = (name) => (env.split('\n').find((l) => l.startsWith(`${name}=`)) || '').slice(name.length + 1).trim();
const [ANON, SERVICE] = [keyOf('SUPABASE_ANON_KEY'), keyOf('SUPABASE_SERVICE_ROLE_KEY')];
if (!ANON || !SERVICE) throw new Error('Is the test copy running? Its keys were not found.');
let passed = 0; const failures = [];
const check = (name, ok, detail) => { if (ok) passed++; else { failures.push(name); console.log(`FAIL  ${name}\n      ${JSON.stringify(detail)}`.slice(0, 600)); } };

async function auth(path, body, token = ANON) {
  const r = await fetch(`${LOCAL_API_URL}/auth/v1/${path}`, { method: 'POST', headers: { apikey: token === SERVICE ? SERVICE : ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json(); if (!r.ok) throw new Error(`${path.split('?')[0]}: ${r.status} ${j.msg || j.message || ''}`); return j;
}
/** Base32 key to a code, for a second step made here. */
function code(secret) {
  const bits = [...secret.replace(/=+$/, '')].map((ch) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch).toString(2).padStart(5, '0')).join('');
  const k = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))); const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', k).update(m).digest(); const o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const run = randomUUID().slice(0, 8); const people = [], mark = randomUUID();
async function person(label, { step = true, confirmed = true } = {}) {
  const email = `plugadmin-${label}-${run}@local.test`, password = randomUUID();
  const u = await auth('admin/users', { email, password, email_confirm: true, user_metadata: { full_name: `Pa ${label}` } }, SERVICE);
  const one = (await auth('token?grant_type=password', { email, password })).access_token; let two = one;
  if (step) {
    const f = await auth('factors', { factor_type: 'totp', friendly_name: 'x' }, one); const ch = await auth(`factors/${f.id}/challenge`, {}, one);
    two = (await auth(`factors/${f.id}/verify`, { challenge_id: ch.id, code: code(f.totp.secret) }, one)).access_token;
  }
  if (!confirmed) localSql(`update auth.users set email_confirmed_at = null where id = ${q(u.id)}`);
  const p = { id: u.id, email, one, token: two }; people.push(p); return p;
}
async function go(who, method, path, body, { key = randomUUID(), base = 'explorer/plug-admin', token = who?.token } = {}) {
  const r = await fetch(`${LOCAL_API_URL}/functions/v1/${base}${path}`, { method, headers: { apikey: ANON, ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let b = null; try { b = JSON.parse(text); } catch { /* not JSON */ } return { s: r.status, b, text };
}
const is = (name, r, status, why) => check(name, r.s === status && (why === undefined || r.b?.code === why), `${r.s} ${r.text}`);
const staffRow = (p, access) => localSql(`insert into explorer.staff (user_id, access) values (${q(p.id)}, ${q(access)}) on conflict (user_id) do update set access = excluded.access, removed_at = null`);
const invite = (email, access, by, extra = '') => { const t = randomBytes(32).toString('hex'); const id = localSql(`insert into explorer.staff_invite (email, access, token_hash, created_by${extra ? ', ' + extra.split('=')[0] : ''}) values (${q(email)}, ${q(access)}, ${q(sha(t))}, ${q(by.id)}${extra ? ', ' + extra.split('=')[1] : ''}) returning id`).split('\n')[0].trim(); return { t, id }; };
const cleanup = () => { const ids = people.map((p) => q(p.id)).join(','); if (ids) localSql(`delete from explorer.staff_invite where created_by in (${ids}) or email like 'plugadmin-%-${run}@local.test'; delete from platform.admin_audit_log where actor_id in (${ids}) or details = ${q(mark)}; delete from explorer.staff where user_id in (${ids}); delete from auth.users where id in (${ids});`); };

try {
  const [owner, owner2, support, viewer, nobody, newbie] = [await person('owner'), await person('owner2'), await person('support'), await person('viewer'), await person('nobody'), await person('newbie')];
  staffRow(owner, 'owner'); staffRow(owner2, 'owner'); staffRow(support, 'support'); staffRow(viewer, 'viewer');
  const roamId = localSql("select id from auth.users where email = 'testdominion-owner@local.test'").trim();

  // Who gets in.
  const anyId = randomUUID(), good = { email: `plugadmin-x-${run}@local.test`, access: 'viewer' };
  for (const [m, p, body, ok] of [
    ['GET', '/staff', undefined, { owner: 200, support: 200, viewer: 200 }], ['GET', '/log', undefined, { owner: 200, support: 200, viewer: 200 }], ['GET', '/needs', undefined, { owner: 200, support: 200, viewer: 200 }],
    ['POST', '/staff/invite', good, { support: 403, viewer: 403 }], ['POST', `/staff/invites/${anyId}/resend`, {}, { owner: 404, support: 403, viewer: 403 }], ['DELETE', `/staff/invites/${anyId}`, undefined, { owner: 404, support: 403, viewer: 403 }],
    ['PATCH', `/staff/${anyId}`, { access: 'owner' }, { owner: 404, support: 403, viewer: 403 }], ['DELETE', `/staff/${anyId}`, undefined, { owner: 404, support: 403, viewer: 403 }],
  ]) {
    is(`${m} ${p}: signed out`, await go(null, m, p, body), 401, 'signed_out');
    is(`${m} ${p}: not staff`, await go(nobody, m, p, body), 403, 'not_roam_staff');
    is(`${m} ${p}: no second step`, await go(owner, m, p, body, { token: owner.one }), 403, 'mfa_required');
    for (const [who, status] of Object.entries(ok)) is(`${m} ${p}: ${who}`, await go({ owner, support, viewer }[who], m, p, body), status);
  }
  const me = await go(nobody, 'GET', '/me'); check('me: not staff has no access', me.s === 200 && me.b.access === null && me.b.email === nobody.email, me.text);
  check('me: access and step', (await go(viewer, 'GET', '/me')).b.access === 'viewer' && (await go(viewer, 'GET', '/me', undefined, { token: viewer.one })).b.secondStep === false);
  check('Partners knows the same people', (await go(support, 'GET', '/admin/businesses', undefined, { base: 'partners' })).s === 200 && (await go(nobody, 'GET', '/admin/businesses', undefined, { base: 'partners' })).s === 403);
  is('a viewer can look at parts, not link', await go(viewer, 'POST', '/admin/link', { businessId: anyId, partId: anyId, itemIds: [anyId] }, { base: 'partners' }), 403, 'not_allowed');
  for (const p of ['/catalogue/cars', '/catalogue/parts?q=oil']) is(`support can use ${p}`, await go(support, 'GET', p, undefined, { base: 'partners' }), 200);
  const by = await go(owner, 'GET', '/admin/businesses?parish=Kingston', undefined, { base: 'partners' }); check('businesses by area', by.s === 200 && by.b.businesses.every((b) => b.parish === 'Kingston' && b.sections), by.text);
  const biz = (await go(owner, 'GET', '/admin/businesses', undefined, { base: 'partners' })).b.businesses[0]; check('photo counts', (await go(owner, 'GET', `/admin/businesses/${biz.id}/photo-counts`, undefined, { base: 'partners' })).b.yes >= 0);

  // Database doors.
  const db = async (token, schema, fn) => (await fetch(`${LOCAL_API_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Content-Profile': schema }, body: JSON.stringify({ p_actor: owner.id, p_user: owner.id }) })).status;
  for (const [s, f] of [['explorer', 'staff_access'], ['explorer', 'plug_staff'], ['partners', 'admin_needs']]) for (const [w, t] of [['public', ANON], ['owner', owner.token]]) check(`${w} can't call ${f}`, (await db(t, s, f)) >= 400);
  for (const t of ['staff', 'staff_invite']) { const r = await fetch(`${LOCAL_API_URL}/rest/v1/${t}?select=*`, { headers: { apikey: ANON, Authorization: `Bearer ${owner.token}`, 'Accept-Profile': 'explorer' } }); check(`nobody reads ${t}`, r.status >= 400, r.status); }
  check('service_role has no table access', localSql("select has_table_privilege('service_role', 'explorer.staff', 'select') or has_table_privilege('service_role', 'explorer.staff_invite', 'select')").trim() === 'f');

  // Invites.
  for (const bad of [{ email: 'x', access: 'viewer' }, { email: newbie.email, access: 'boss' }, { email: newbie.email }]) is('a bad invite', await go(owner, 'POST', '/staff/invite', bad), 422);
  const key = randomUUID(), sent = await go(owner, 'POST', '/staff/invite', { email: newbie.email.toUpperCase(), access: 'support' }, { key }); is('an owner invites', sent, 201);
  check('the same tap twice is one invite', (await go(owner, 'POST', '/staff/invite', { email: newbie.email.toUpperCase(), access: 'support' }, { key })).b.inviteId === sent.b.inviteId);
  is('the same key, other words', await go(owner, 'POST', '/staff/invite', { email: newbie.email, access: 'owner' }, { key }), 409);
  is('invited already', await go(owner2, 'POST', '/staff/invite', { email: newbie.email, access: 'viewer' }), 409, 'already_invited');
  is('staff already', await go(owner, 'POST', '/staff/invite', { email: viewer.email, access: 'support' }), 409, 'already_staff');
  const list = await go(viewer, 'GET', '/staff'); const row = list.b.invites.find((i) => i.id === sent.b.inviteId); check('the invite is listed', row?.access === 'support' && !row.ended && row.sent === sent.b.emailSent, list.text);
  check('people are listed, you first', list.b.people[0].id === viewer.id && list.b.people[0].you && list.b.people.find((p) => p.id === roamId)?.fixed === true && !list.b.people.some((p) => p.id === nobody.id), list.text);
  const one = randomBytes(32).toString('hex'); localSql(`update explorer.staff_invite set token_hash = ${q(sha(one))} where id = ${q(sent.b.inviteId)}`);
  const look = (p, token, opt) => go(p, 'POST', '/staff/look', { token }, opt), accept = (p, token, opt) => go(p, 'POST', '/staff/accept', { token }, opt);
  check('right person sees who asked', (await look(newbie, one, { token: newbie.one })).b.state === 'open' && (await look(newbie, one)).b.by === 'Pa owner');
  const wrong = await look(nobody, one); check('wrong email learns nothing', wrong.b.state === 'other_email' && Object.keys(wrong.b).length === 1, wrong.text);
  is('wrong email can\'t accept', await accept(nobody, one), 409, 'invite_other_email');
  is('no second step can\'t accept', await accept(newbie, one, { token: newbie.one }), 403, 'mfa_required');
  is('resend', await go(owner, 'POST', `/staff/invites/${sent.b.inviteId}/resend`, {}), 200);
  check('the old link stops', (await look(newbie, one)).b.state === 'ended'); localSql(`update explorer.staff_invite set token_hash = ${q(sha(one))} where id = ${q(sent.b.inviteId)}`);
  const both = await Promise.all([accept(newbie, one), accept(newbie, one)]); check('two taps at once: one wins', both.filter((r) => r.s === 200).length === 1 && both.filter((r) => r.s === 409).length === 1, both.map((r) => r.text));
  check('they are in', (await go(newbie, 'GET', '/me')).b.access === 'support' && (await look(newbie, one)).b.state === 'mine' && (await look(nobody, one)).b.state === 'used');
  const late = invite(nobody.email, 'viewer', owner, "expires_at=now() - interval '1 minute'"); is('an old invite', await accept(nobody, late.t), 409, 'invite_expired');
  is('an ended invite can be sent anew', await go(owner, 'POST', '/staff/invite', { email: nobody.email, access: 'viewer' }), 201);
  const open = (await go(owner, 'GET', '/staff')).b.invites.find((i) => i.email === nobody.email); is('cancel', await go(owner, 'DELETE', `/staff/invites/${open.id}`), 200); is('cancel twice', await go(owner, 'DELETE', `/staff/invites/${open.id}`), 409, 'invite_ended');
  is('nothing left to accept', await accept(nobody, 'f'.repeat(64)), 409, 'invite_ended');
  const un = await person('unconfirmed'); const u1 = invite(un.email, 'viewer', owner); localSql(`update auth.users set email_confirmed_at = null where id = ${q(un.id)}`);
  is('an email not confirmed yet', await accept(un, u1.t), 409, 'invite_unconfirmed'); localSql(`update auth.users set email_confirmed_at = now() where id = ${q(un.id)}`);
  const many = []; for (let i = 0; i < 21; i++) many.push((await go(owner2, 'POST', '/staff/invite', { email: `plugadmin-m${i}-${run}@local.test`, access: 'viewer' })).s); check('20 invites a day', many.slice(0, 20).every((s) => s === 201) && many[20] === 429, many);

  localSql(`delete from partners.rate_count where key like 'plug-invite:%'`);

  // Changing people.
  is('yourself', await go(owner, 'PATCH', `/staff/${owner.id}`, { access: 'viewer' }), 409, 'yourself'); is('take yourself off', await go(owner, 'DELETE', `/staff/${owner.id}`), 409, 'yourself');
  is('someone from Dominion', await go(owner, 'PATCH', `/staff/${roamId}`, { access: 'viewer' }), 409, 'from_dominion');
  is('change', await go(owner, 'PATCH', `/staff/${newbie.id}`, { access: 'viewer' }), 200); check('changed at once', (await go(newbie, 'GET', '/me')).b.access === 'viewer');
  is('remove', await go(owner, 'DELETE', `/staff/${newbie.id}`), 200); is('removed at once', await go(newbie, 'GET', '/staff'), 403, 'not_roam_staff'); is('remove twice', await go(owner, 'DELETE', `/staff/${newbie.id}`), 404);
  const race = await Promise.all([go(owner, 'DELETE', `/staff/${owner2.id}`), go(owner2, 'DELETE', `/staff/${owner.id}`)]); check('two owners remove each other: one stays', race.map((r) => r.s).sort().join() === '200,403', race.map((r) => r.text));
  staffRow(owner, 'owner'); staffRow(owner2, 'owner');

  // The log.
  const log = await go(viewer, 'GET', '/log?kind=staff&limit=200'); const acts = log.b.actions.filter((a) => a.who.startsWith('Pa ')); check('every staff change is in the log', ['staff_invite', 'staff_cancel_invite', 'staff_join', 'staff_change', 'staff_remove'].every((a) => acts.some((x) => x.action === a)), log.text);
  check('it says who and what', acts.some((a) => a.action === 'staff_change' && a.target === 'Pa newbie' && a.reason === 'viewer'), acts.slice(0, 5));
  const seen = []; let next = {}; do { const r = await go(viewer, 'GET', `/log?limit=7&${new URLSearchParams(next)}`); if (r.s !== 200) { check('log pages', false, r.text); break; } seen.push(...r.b.actions.map((a) => a.id)); next = r.b.next; } while (next);
  const total = Number(localSql("select (select count(*) from partners.admin_action) + (select count(*) from platform.admin_audit_log where product = 'plug')")); check('all pages: each line once', seen.length === total && new Set(seen).size === total, [seen.length, total]);
  localSql(`insert into platform.admin_audit_log (actor_name, action, kind, product, target_id, details) values ('Fleet Person', 'x', 'staff', 'fleet', ${q(mark)}, ${q(mark)})`);
  check('nothing from another app', !(await go(viewer, 'GET', '/log?limit=200')).text.includes(mark));
  is('a day', await go(viewer, 'GET', '/log?from=2026-12-01&to=2026-12-31&who=' + owner.id), 200); is('a bad day', await go(viewer, 'GET', '/log?from=2026-02-31'), 422);
  check('one business only', (await go(viewer, 'GET', `/log?business=${biz.id}`)).b.actions.every((a) => a.businessId === biz.id));

  // Deleting an account.
  const checkDel = (p) => JSON.parse(localSql(`select platform.account_deletion_check(${q(p.id)})`));
  check('an owner can go when there is another', checkDel(owner).canDelete === true);
  const only = localSql(`begin; update platform.user_roles set expires_at = now() - interval '1 day' where scope_type = 'global'; update explorer.staff set removed_at = now() where user_id <> ${q(owner.id)}; select 'R' || platform.account_deletion_check(${q(owner.id)})::text; rollback;`);
  check('the last owner can\'t', only.includes('last_plug_owner'), only);
  const gone = await person('gone', { step: false }); staffRow(gone, 'support'); invite(`plugadmin-z-${run}@local.test`, 'viewer', gone); const toGone = invite(gone.email, 'viewer', owner); localSql(`select platform.delete_own_account(${q(gone.id)})`);
  check('their access and invites go too', localSql(`select (select count(*) from explorer.staff where user_id = ${q(gone.id)}) + (select count(*) from explorer.staff_invite where id = ${q(toGone.id)}) + (select count(*) from explorer.staff_invite where created_by = ${q(gone.id)} and cancelled_at is null)`).trim() === '0');
} finally { cleanup(); }
console.log(`${passed} passed, ${failures.length} failed`); if (failures.length) process.exitCode = 1;
