#!/usr/bin/env node
/**
 * Ask a shop to hold a part, called for real on the LOCAL test copy: Roam Plug's side, the store's side and the timer.
 *   node scripts/plug-holds-api-checks.mjs --slot=b     (the slot this worktree holds, started with pnpm testcopy)
 * Makes its own store and people and takes the store away again. The rules themselves: supabase/tests/plug_hold_asks_checks.sql.
 * Numbers like "s4" are the plan's scenarios (docs/plans/plug-store-stock.md §16.7).
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DB_CONTAINER, LOCAL_API_URL, SLOT, localSql, countsWatch } from './lib/testcopyLocal.mjs';
const offNow = countsWatch();
import { guardSlot } from './lib/testcopySlots.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
guardSlot(SLOT, root, `run checks on slot ${SLOT.label}`);
const FN = `${LOCAL_API_URL}/functions/v1`;
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const env = spawnSync('docker', ['inspect', DB_CONTAINER.replace('supabase_db_', 'supabase_edge_runtime_'), '--format', '{{range .Config.Env}}{{println .}}{{end}}'], { encoding: 'utf8' }).stdout;
const keyOf = (name) => (env.split('\n').find((l) => l.startsWith(`${name}=`)) || '').slice(name.length + 1).trim();
const [ANON, SERVICE] = [keyOf('SUPABASE_ANON_KEY'), keyOf('SUPABASE_SERVICE_ROLE_KEY')];
if (!ANON || !SERVICE) throw new Error('Is the test copy running? Its keys were not found.');

let passed = 0;
const failures = [];
function check(name, ok, detail) {
  if (ok) passed++;
  else { failures.push(name); console.log(`FAIL  ${name}\n      ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`.slice(0, 700)); }
}
async function auth(path, body, token) {
  const r = await fetch(`${LOCAL_API_URL}/auth/v1/${path}`, { method: 'POST', headers: { apikey: token, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${path.split('?')[0]}: ${r.status} ${j.msg || j.message || ''}`);
  return j;
}
async function newPerson(label) {
  const [email, password] = [`api-hold-${label}-${randomUUID().slice(0, 8)}@local.test`, randomUUID()];
  const u = await auth('admin/users', { email, password, email_confirm: true }, SERVICE);
  return { id: u.id, email, token: (await auth('token?grant_type=password', { email, password }, ANON)).access_token };
}
async function go(who, method, path, body, key = randomUUID(), more = {}) {
  const r = await fetch(FN + path, {
    method, headers: { apikey: ANON, ...(who ? { Authorization: `Bearer ${who.token}` } : {}), 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}), ...more },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await r.text();
  let b = null;
  try { b = JSON.parse(text); } catch { /* not JSON */ }
  return { s: r.status, b, text, h: r.headers };
}
const is = (name, r, status, code) => check(name, r.s === status && (code === undefined || r.b?.code === code), `${r.s} ${r.text}`);
const until = async (what, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 300))) if (await what()) return true; return false; };

if (localSql(`select to_char(now() at time zone 'America/Jamaica', 'HH24:MI') >= '23:20'`) === 't') throw new Error('The fake shop closes at midnight in Jamaica. Run this after midnight there.');
const [owner, manager, staff, stranger, ann, bob] = await Promise.all(['owner', 'manager', 'staff', 'stranger', 'ann', 'bob'].map(newPerson));
const [B, S, B2, S2] = Array.from({ length: 4 }, () => randomUUID());
const [PLACE, PLACE2] = [`api-hold-${S.slice(0, 8)}`, `api-hold-${S2.slice(0, 8)}`];
const flag = localSql(`select coalesce(string_agg(enabled::text, ''), 'none') from public.platform_feature_flags where name = 'plug.parts'`);
const tag = B.slice(0, 6);
localSql(`insert into explorer.profile (user_id, email, display_name) values (${q(ann.id)}, ${q(ann.email)}, 'Ann'), (${q(bob.id)}, ${q(bob.email)}, 'Bob')`);

try {
  localSql(`
    insert into partners.business (id, name, parish, country, status, created_by, approved_at) values (${q(B)}, 'Api Hold Parts', 'Kingston', 'JM', 'approved', ${q(owner.id)}, now()), (${q(B2)}, 'Api Hold Other', 'Kingston', 'JM', 'approved', ${q(stranger.id)}, now());
    insert into partners.business_section (business_id, section, is_on, created_by, approved_at) select b.id, 'auto_parts', true, b.created_by, now() from partners.business b where b.id in (${q(B)}, ${q(B2)});
    insert into partners.member (business_id, user_id, role, created_by) values (${q(B)}, ${q(owner.id)}, 'owner', ${q(owner.id)}), (${q(B)}, ${q(manager.id)}, 'manager', ${q(owner.id)}), (${q(B)}, ${q(staff.id)}, 'staff', ${q(owner.id)}), (${q(B2)}, ${q(stranger.id)}, 'owner', ${q(stranger.id)});
    insert into places.place (id, place_type, name, operator, lat, lng, status, pin_state, origin_app) values (${q(PLACE)}, 'parts_store', 'Api hold shop', 'Api Hold Parts', 18.0113, -76.7913, 'verified', 'confirmed', 'plug_partners'), (${q(PLACE2)}, 'parts_store', 'Api hold other', 'Api Hold Other', 18.0213, -76.7813, 'verified', 'confirmed', 'plug_partners');
    insert into partners.location (id, business_id, name, parish, lat, lng, place_id, created_by, hours) select x.id, x.b, x.n, 'Kingston', x.lat, x.lng, x.p, x.o, (select jsonb_object_agg(d, '["00:00","24:00"]'::jsonb) from unnest(array['mon','tue','wed','thu','fri','sat','sun']) d)
      from (values (${q(S)}::uuid, ${q(B)}::uuid, 'Api hold shop', 18.0113, -76.7913, ${q(PLACE)}, ${q(owner.id)}::uuid), (${q(S2)}, ${q(B2)}, 'Api hold other', 18.0213, -76.7813, ${q(PLACE2)}, ${q(stranger.id)})) x (id, b, n, lat, lng, p, o);`);
  const part = async (name, price, onHand) => {
    const r = await go(owner, 'POST', `/partners/b/${B}/stock`, { shopId: S, name: `${name} ${tag}`, price, count: onHand });
    if (!r.b?.itemId) throw new Error(`No part: ${r.s} ${r.text}`);
    return r.b.itemId;
  };
  const [pads, oil, belt] = [await part('Api pads', 6800, 2), await part('Api oil', 1500, 5), await part('Api belt', 100, 5)];
  const want = (item, price, more = {}) => ({ place: PLACE, item, qty: 1, price, name: 'Zelda Apitest', phone: '876 555 0142', day: 'today', ...more });
  const ask = (who, item, price, more, key) => go(who, 'POST', '/explorer/holds', want(item, price, more), key);
  const mine = async (who, id) => (await go(who, 'GET', `/explorer/holds/${id}`)).b?.hold;
  const asks = async (who = staff) => (await go(who, 'GET', `/partners/b/${B}/holds`)).b;

  // The way in -----------------------------------------------------------------------------------------
  is('s1: signed out', await go(null, 'GET', '/explorer/holds'), 401, 'signed_out');
  is('s1: signed out, asking', await go(null, 'POST', '/explorer/holds', want(pads, 6800)), 401, 'signed_out');
  is('signed in, but not in Roam Plug', await go(stranger, 'GET', '/explorer/holds'), 403, 'no_account');
  is('a public key is not a person', await go({ token: ANON }, 'GET', '/explorer/holds'), 401, 'signed_out');
  for (const [what, more, field] of [['no name', { name: ' ' }, 'name'], ['a wrong number', { phone: 'call me' }, 'phone'], ['none', { qty: 0 }, 'qty'], ['11', { qty: 11 }, 'qty'], ['half', { qty: 1.5 }, 'qty'], ['another day', { day: 'friday' }, 'day'], ['a made-up part', { item: 'x' }, 'item']]) {
    const r = await ask(ann, pads, 6800, more);
    check(`s3: ${what}: says which box`, r.s === 422 && Boolean(r.b.fieldErrors?.[field]), `${r.s} ${r.text}`);
  }
  { const r = await ask(ann, pads, 6800, { phone: '12345' }); check('s3: a number that isn’t Jamaica’s: says which box', r.s === 422 && Boolean(r.b.fieldErrors?.phone), `${r.s} ${r.text}`); }
  is('something extra is refused', await ask(ann, pads, 6800, { user_id: bob.id }), 422, 'invalid');
  is('not JSON', await go(ann, 'POST', '/explorer/holds', '{'), 422, 'invalid');
  is('no request key', await go(ann, 'POST', '/explorer/holds', want(pads, 6800), ''), 422, 'request_key');
  { const r = await ask(ann, pads, 5000); check('s6: the price changed, with the new one', r.s === 409 && r.b.code === 'price_changed' && r.b.price === 6800, `${r.s} ${r.text}`); }

  // Ask, yes, cancel -------------------------------------------------------------------------------------
  const k = randomUUID();
  const two = await Promise.all([ask(ann, pads, 6800, {}, k), ask(ann, pads, 6800, {}, k)]);
  check('s2: a double tap is one ask', two.every((r) => r.s === 201) && two[0].b.id === two[1].b.id && Object.keys(two[0].b).join() === 'id', two.map((r) => r.text));
  const a1 = two[0].b.id;
  is('the same key for something else', await ask(ann, oil, 1500, {}, k), 409);
  is('s8: the same part again', await ask(ann, pads, 6800), 409, 'already_asked');
  { const h = await mine(ann, a1); check('s4: waiting, with the shop', h?.state === 'waiting' && h.shop.name === 'Api hold shop' && h.name === 'Zelda Apitest' && Boolean(h.answerBy), h); }
  is('s33: someone else’s', await go(bob, 'GET', `/explorer/holds/${a1}`), 404); is('s33: someone else cancels', await go(bob, 'POST', `/explorer/holds/${a1}/cancel`), 404); is('not an id', await go(ann, 'GET', '/explorer/holds/x'), 404);
  { const [s, m] = [await asks(), await asks(manager)]; check('s14: the shop sees who, what and until when', s.asks.length === 1 && s.asks[0].customer === 'Zelda Apitest' && s.asks[0].phone === '8765550142' && s.asks[0].free === 2 && m.asks.length === 1, s); }
  const yes = (who, id, body = {}, b = B) => go(who, 'POST', `/partners/b/${b}/asks/${id}/yes`, body);
  const no = (who, id, reason, b = B) => go(who, 'POST', `/partners/b/${b}/asks/${id}/no`, { reason });
  is('s33: a stranger answers', await yes(stranger, a1), 404); is('s33: through their own store', await yes(stranger, a1, {}, B2), 404); is('a customer answers', await yes(ann, a1), 404); is('signed out answers', await yes(null, a1), 401); is('no reason', await go(staff, 'POST', `/partners/b/${B}/asks/${a1}/no`, {}), 422);
  const both = await Promise.all([yes(staff, a1), no(manager, a1, 'sold')]);
  check('s17: two people answer at once: one wins, the other hears who', both.map((r) => r.s).sort().join() === '200,409' && both.find((r) => r.s === 409).b.code === 'answered', both.map((r) => r.text));
  // Make sure it's a yes from here on, whoever won.
  let a = a1;
  if (both[0].s !== 200) { a = (await ask(ann, pads, 6800)).b.id; is('yes', await yes(staff, a), 200); }
  check('s15: held for them, and one is off the shelf', (await mine(ann, a)).state === 'held' && (await asks()).holds.some((h) => h.asked && h.customer === 'Zelda Apitest'), await asks());
  check('s31: told in their Alerts', localSql(`select count(*) from explorer.notification where user_id = ${q(ann.id)} and kind = 'holds' and link = ${q(`/me/holds/${a}`)}`) === '1');
  check('s31: the server was woken and sent it, by itself', await until(() => localSql(`select count(*) from partners.ask_notice where ask_id = ${q(a)} and kind = 'yes' and done_at is not null`) === '1'), localSql(`select kind, tries, done_at from partners.ask_notice where ask_id = ${q(a)}`));
  is('s20: they cancel', await go(ann, 'POST', `/explorer/holds/${a}/cancel`), 200); is('s20: twice', await go(ann, 'POST', `/explorer/holds/${a}/cancel`), 409, 'ended');
  check('s20: cancelled, and the shop is told', (await mine(ann, a)).state === 'cancelled' && localSql(`select count(*) from partners.ask_notice where ask_id = ${q(a)} and kind = 'cancelled'`) === '2');

  // The last one, two customers ----------------------------------------------------------------------------
  const [x, y] = [(await ask(ann, pads, 6800, { qty: 2 })).b.id, (await ask(bob, pads, 6800, { qty: 2 })).b.id];
  const race = await Promise.all([yes(owner, x), yes(staff, y)]);
  check('s18: two asks for the last ones: only one can be held', race.map((r) => r.s).sort().join() === '200,409' && race.find((r) => r.s === 409).b.code === 'not_free', race.map((r) => r.text));
  is('s16: no, with why', await no(staff, race[0].s === 200 ? y : x, 'not_enough'), 200);
  { const [who, id] = race[0].s === 200 ? [bob, y] : [ann, x]; const h = await mine(who, id); check('s16: the customer hears why, never how many or who', h.state === 'no' && h.reason === 'not_enough' && !/onHand|free|answered/i.test(JSON.stringify(h)), h); }
  is('s5: all held: gone from Roam Plug', await ask(bob, pads, 6800), 409, 'gone');

  // Answer and cancel in the same moment -------------------------------------------------------------------
  for (let i = 0; i < 4; i++) {
    const id = (await ask(bob, belt, 100)).b.id;
    const r = await Promise.all([yes(staff, id), go(bob, 'POST', `/explorer/holds/${id}/cancel`)]);
    const h = await mine(bob, id);
    check(`s19: yes and cancel together (${i + 1})`, h.state === 'cancelled' && r[1].s === 200 && [200, 409].includes(r[0].s) && localSql(`select partners.held_qty(${q(belt)})`) === '0', { r: r.map((v) => v.text), h });
  }

  // The last one sold at the counter in the same moment ----------------------------------------------------
  {
    const last = await part('Api last', 900, 1); const id = (await ask(bob, last, 900)).b.id;
    const [answer, sale] = await Promise.all([yes(staff, id), go(manager, 'POST', `/partners/b/${B}/sales`, { shopId: S, lines: [{ itemId: last, qty: 1 }] })]);
    const won = [answer, sale].filter((r) => r.s < 300).length;
    check('s5: a yes and a sale of the last one: only one wins', won === 1 && localSql(`select on_hand - partners.held_qty(id) from partners.stock_item where id = ${q(last)}`) === '0', [answer.text, sale.text]);
    if (answer.s === 200) is('put back', await go(bob, 'POST', `/explorer/holds/${id}/cancel`), 200); else is('put back', await no(staff, id, 'sold'), 200);
  }

  // The account goes while the timer ends its late ask: the timer never waits for it --------------------------
  {
    const id = (await ask(bob, belt, 100)).b.id;
    localSql(`update partners.hold_ask set answer_by = now() - interval '1 minute' where id = ${q(id)}`);
    const going = spawn('docker', ['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-q']);
    const over = new Promise((r) => going.on('close', r));
    going.stdin.end(`begin; select 1 from explorer.profile where user_id = ${q(bob.id)} for update; select pg_sleep(4); rollback;`);
    await new Promise((r) => setTimeout(r, 1500));
    const start = Date.now(); localSql('select partners.run_hold_asks()'); const took = Date.now() - start;
    check('the timer doesn’t wait for an account being deleted', took < 2000 && localSql(`select status from partners.hold_ask where id = ${q(id)}`) === 'ended', took);
    await over;
  }

  // The switch, the timer ------------------------------------------------------------------------------------
  const plug = (who, body) => go(who, 'PUT', `/partners/b/${B}/shops/${S}/plug`, body);
  is('s25: only the owner turns asking off', await plug(manager, { asksOn: false }), 403, 'not_allowed'); is('s25: off', await plug(owner, { asksOn: false }), 200);
  is('s25: no asks', await ask(bob, oil, 1500), 409, 'not_asking');
  { const r = await go(null, 'GET', `/platform-catalog/shops/${PLACE}`); check('s25: Roam Plug’s shop page doesn’t offer it', r.s === 200 && !r.b?.asks && !r.b?.shop?.asks, r.text.slice(0, 400)); }
  is('s25: on', await plug(owner, { asksOn: true }), 200);
  const late = (await ask(bob, oil, 1500)).b.id;
  localSql(`update partners.hold_ask set answer_by = now() - interval '1 minute' where id = ${q(late)}`);
  is('s10: too late to say yes', await yes(staff, late), 409, 'ask_ended'); check('s10: no answer, before the timer ran', (await mine(bob, late)).state === 'no_answer');
  localSql('select partners.run_hold_asks()'); check('s10: name and phone are gone', localSql(`select status || coalesce(customer_name, '-') || coalesce(customer_phone, '-') from partners.hold_ask where id = ${q(late)}`) === 'ended--');
  for (const secret of ['', 'wrong']) is('the timer’s call without its key', await go(owner, 'POST', '/partners/jobs/hold-asks', {}, '', { 'X-Fleet-Cron-Secret': secret }), 403);

  // Parts turned off, the copy of their data, leaving -----------------------------------------------------------
  { const r = await go(bob, 'GET', '/explorer/me/export'); check('s32: their own asks are in their copy', r.s === 200 && JSON.stringify(r.b.holds ?? r.b.data?.holds ?? null).includes(late), `${r.s} ${r.text.slice(0, 300)}`); }
  const open = (await ask(bob, oil, 1500)).b.id;
  if (flag === 'true') {
    localSql(`update public.platform_feature_flags set enabled = false where name = 'plug.parts'`);
    try { is('Parts is off: no asking', await ask(bob, belt, 100), 403, 'off'); check('Parts is off: their own still opens', (await mine(bob, open))?.state === 'waiting'); } finally { localSql(`update public.platform_feature_flags set enabled = true where name = 'plug.parts'`); }
  } else check(`the Parts switch (${flag}) could be tried`, false, 'plug.parts is not on in this test copy');
  is('s32: Bob deletes the account', await go(bob, 'DELETE', '/explorer/me'), 200);
  check('s32: nothing says whose it was', localSql(`select count(*) from partners.hold_ask where user_id = ${q(bob.id)}`) === '0' && (await asks()).asks.length === 0);

  // Straight at the database, and what got kept -------------------------------------------------------------------
  const direct = await Promise.all([['hold_ask?select=*'], ['ask_notice?select=*'], ['rpc/plug_my_holds', { p_user: ann.id }], ['rpc/answer_ask_yes', { p_actor: owner.id, p_business: B, p_ask: x, d: {}, p_key: 'direct-key-1|x' }]].map(async ([path, body]) =>
    (await fetch(`${LOCAL_API_URL}/rest/v1/${path}`, { method: body ? 'POST' : 'GET', headers: { apikey: ANON, Authorization: `Bearer ${ann.token}`, 'Accept-Profile': 'partners', 'Content-Profile': 'partners', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).status));
  check('s33: going around the server: refused', direct.every((s) => [401, 403, 404, 406].includes(s)), direct);
  check('s34: no name or phone in alerts, requests or emails', localSql(`select count(*) from (select row_to_json(n)::text t from partners.ask_notice n union all select row_to_json(r)::text from partners.request_log r union all select row_to_json(x)::text from explorer.notification x) z where t ilike '%apitest%' or t like '%5550142%'`) === '0');
  check('every count equals its moves', offNow().length === 0, offNow().join(', '));
} finally {
  localSql(`
    update partners.business set status = 'closed', closed_at = now() - interval '13 months', cleanup_started_at = now() where id in (${q(B)}, ${q(B2)});
    do $$ begin while partners.clean_business(${q(B)}, 500) + partners.clean_business(${q(B2)}, 500) > 0 loop null; end loop; end $$;
    delete from partners.business where id in (${q(B)}, ${q(B2)});
    delete from places.place where id in (${q(PLACE)}, ${q(PLACE2)});`);
}
console.log(`\n${passed} of ${passed + failures.length} pass${failures.length ? `\nFailed:\n  ${failures.join('\n  ')}` : ''}`);
process.exit(failures.length ? 1 : 0);
