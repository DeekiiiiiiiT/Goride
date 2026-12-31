#!/usr/bin/env node
/**
 * Shop photos and the store's results, called for real on the LOCAL test copy: Partners, Roam's staff and Roam Plug's customers.
 *   node scripts/plug-results-api-checks.mjs --slot=b     (the slot this worktree holds, started with pnpm testcopy)
 * Makes its own stores and people. "(13)" is scenario 13 in docs/plans/plug-store-stock.md §15.7.
 * The database's own side of the same scenarios: supabase/tests/plug_photos_results_checks.sql.
 */
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { DB_CONTAINER, LOCAL_API_URL, SLOT, ensureLogins, localSql, totpCode } from './lib/testcopyLocal.mjs';
import { guardSlot } from './lib/testcopySlots.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
guardSlot(SLOT, root, `run checks on slot ${SLOT.label}`);
const API = `${LOCAL_API_URL}/functions/v1/partners`, SHOP = `${LOCAL_API_URL}/functions/v1/platform-catalog/v1`;
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const env = spawnSync('docker', ['inspect', DB_CONTAINER.replace('supabase_db_', 'supabase_edge_runtime_'), '--format', '{{range .Config.Env}}{{println .}}{{end}}'], { encoding: 'utf8' }).stdout;
const keyOf = (name) => (env.split('\n').find((l) => l.startsWith(`${name}=`)) || '').slice(name.length + 1).trim();
const [ANON, SERVICE, TIMER] = ['SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'FLEET_CRON_SECRET'].map(keyOf);
if (!ANON || !SERVICE) throw new Error('Is the test copy running? Its keys were not found.');

let passed = 0; const failures = [];
const check = (name, ok, detail) => { if (ok) passed++; else { failures.push(name); console.log(`FAIL  ${name}\n      ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`.slice(0, 900)); } };
const is = (name, r, status, code) => check(name, r.s === status && (code === undefined || r.b?.code === code), `${r.s} ${r.text}`);

const answer = async (r) => { const text = await r.text(); let b = null; try { b = JSON.parse(text); } catch { /* not JSON */ } return { s: r.status, b, text, h: r.headers }; };
async function auth(path, body, token = ANON) {
  const r = await answer(await fetch(`${LOCAL_API_URL}/auth/v1/${path}`, { method: 'POST', headers: { apikey: token === SERVICE ? SERVICE : ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  if (r.s >= 300) throw new Error(`${path.split('?')[0]}: ${r.s}`); return r.b;
}
const signIn = async (email, password) => (await auth('token?grant_type=password', { email, password })).access_token;
async function newPerson(label) {
  const email = `res-${label.toLowerCase()}-${randomUUID().slice(0, 8)}@local.test`, password = randomUUID();
  const u = await auth('admin/users', { email, password, email_confirm: true, user_metadata: { full_name: `Res ${label}` } }, SERVICE);
  return { id: u.id, email, token: await signIn(email, password) };
}
async function secondStep(p) {
  const id = JSON.parse(Buffer.from(p.token.split('.')[1], 'base64url')).sub; const factor = localSql(`select id from auth.mfa_factors where user_id = ${q(id)} and status = 'verified' limit 1`);
  for (let i = 0; ; i++) {
    try { const ch = await auth(`factors/${factor}/challenge`, {}, p.token); return { ...p, id, token: (await auth(`factors/${factor}/verify`, { challenge_id: ch.id, code: totpCode(p.secret) }, p.token)).access_token }; }
    catch (e) { if (i >= 4) throw e; await new Promise((r) => setTimeout(r, 10_000)); } // a code works once
  }
}
const bearer = (who) => ({ apikey: ANON, ...(who ? { Authorization: `Bearer ${who.token}` } : {}) });
const go = async (who, method, path, body, key = randomUUID()) => answer(await fetch(API + path, { method, headers: { ...bearer(who), 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: body === undefined ? undefined : JSON.stringify(body) }));
const need = async (...a) => { const r = await go(...a); if (r.s >= 300) throw new Error(`${a[1]} ${a[2]}: ${r.s} ${r.text}`); return r.b; };
const newIp = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join('.')}`;
/** A customer: no sign-in, from an address of its own unless one is given. `fresh` passes any copy kept on the way. */
const ask = async (method, path, body, ip = newIp(), more = {}) => answer(await fetch(`${SHOP}${path}${method === 'GET' ? `${path.includes('?') ? '&' : '?'}fresh=${randomUUID()}` : ''}`, { method, headers: { ...bearer(null), 'Content-Type': 'application/json', 'cf-connecting-ip': ip, 'x-forwarded-for': ip, ...more }, body: body === undefined ? undefined : JSON.stringify(body) }));

const pic = (w, h, colour) => sharp({ create: { width: w, height: h, channels: 3, background: colour } }).webp().toBuffer();
const small = await pic(320, 320, '#777');
const pack = async (colour = '#c84') => { const big = await pic(1600, 1200, colour); const l = Buffer.alloc(4); l.writeUInt32BE(big.length); return Buffer.concat([l, big, small]); };
const send = async (who, path, bytes, key = randomUUID()) => answer(await fetch(API + path, { method: 'POST', headers: { ...bearer(who), 'Content-Type': 'application/octet-stream', 'Idempotency-Key': key }, body: bytes }));
const FILES = `http://127.0.0.1:${SLOT.filesPort}/roam-public`; const file = async (k) => (await fetch(`${FILES}/${k}`)).ok;

// The people and the stores ---------------------------------------------------------------------------
const { data: logins } = ensureLogins();
const roamPerson = async (email) => { const login = Object.values(logins.accounts).find((l) => l.email === email); return { email, token: await signIn(email, login.password), secret: logins.dominionTotpSecret }; };
const [boss, mgr, clerk, stranger] = await Promise.all(['Boss', 'Manager', 'Clerk', 'Stranger'].map(newPerson));
const [roam1, analyst1] = await Promise.all(['testdominion-owner@local.test', 'testdominion-analyst@local.test'].map(roamPerson));
const [roam, analyst] = await Promise.all([roam1, analyst1].map(secondStep));
const tag = `zr${randomUUID().slice(0, 6)}`;
const join1 = async (who, name) => {
  const lat = 17.9 + Math.random() * 0.4, lng = -77.9 + Math.random() * 1.4;
  const j = await need(who, 'POST', '/join', { business: { name, phone: '876-555-0100', email: 'shop@local.test', parish: 'Kingston' }, shop: { name: `${name} shop`, parish: 'Kingston', lat, lng, hours: { mon: ['08:00', '17:00'], sun: null } } });
  localSql(`update partners.business set status = 'approved', approved_at = now() where id = ${q(j.businessId)}; update partners.business_section set approved_at = now() where is_on and business_id = ${q(j.businessId)}; update partners.location set phone = '876-555-0101', address = '5 Res Road' where id = ${q(j.shopId)};
    select partners.admin_check_shop(${q(roam.id)}, l.id, 'ok', null, partners.plug_print(l), null, ${q(`k-${j.shopId}`)}) from partners.location l where l.id = ${q(j.shopId)}`);
  return { id: j.businessId, shop: j.shopId, place: localSql(`select place_id from partners.location where id = ${q(j.shopId)}`) };
};
const A = await join1(boss, `Res ${tag}`), O = await join1(stranger, `Other ${tag}`);
localSql(`insert into partners.member (business_id, user_id, role, created_by) values (${q(A.id)}, ${q(mgr.id)}, 'manager', ${q(boss.id)}), (${q(A.id)}, ${q(clerk.id)}, 'staff', ${q(boss.id)})`);
const PADS = '7e57a000-0000-4000-8000-000000000101';
const part = async (name, o = {}) => (await need(boss, 'POST', `/b/${A.id}/stock`, { shopId: A.shop, name, condition: 'new', price: 4500, count: 3, ...o })).itemId;
const photo = async (item, colour, who = mgr) => { const r = await send(who, `/b/${A.id}/stock/${item}/photos`, await pack(colour)); if (r.s >= 300) throw new Error(`photo: ${r.s} ${r.text}`); return r.b.photos.at(-1); };
const on = async (item, who = mgr) => (await need(who, 'GET', `/b/${A.id}/stock/${item}`)).photos;
const say = (answers, who = roam, key) => go(who, 'POST', '/admin/photos-to-check', { answers }, key);
const yes = (id, was) => ({ id, yes: true, ...(was ? { was } : {}) }), no = (id, why, was) => ({ id, yes: false, why, ...(was ? { was } : {}) });
const find = async (word) => { const r = await ask('GET', `/find-parts?q=${encodeURIComponent(word)}`); if (!r.b?.rows) throw new Error(`find ${word}: ${r.s} ${r.text}`); return r.b.rows; };
const item1 = async (word, id) => (await find(word)).find((r) => r.id === id);

// 1, 2, 3: a photo, customers and Roam ----------------------------------------------------------------
const pads = await part(`Akebono pads ${tag}`); const p1 = await photo(pads, '#a11');
check('1: it waits', p1.plug === 'waiting' && p1.why === null, p1); check('1: customers see the icon', (await item1(tag, pads)).photo === null);
{ const r = await ask('GET', `/shops/${A.place}/parts/${pads}/photos`); check('1: no photo to open yet', r.s === 200 && r.b.photos.length === 0, r.text); }
{ const r = await say([yes(p1.id)]); check('1: Roam says yes', r.s === 200 && r.b.saved === 1 && !r.b.gone && !r.b.already, r.text); }
check('1: the shop sees it', (await on(pads))[0].plug === 'yes'); check('1: it is in Find a part', (await item1(tag, pads)).photo === p1.small); check("1: and on the shop's page", (await ask('GET', `/shops/${A.place}/parts`)).b.rows[0].photo === p1.small);
{ const r = await ask('GET', `/shops/${A.place}/parts/${pads}/photos`); check('1: and opens', r.s === 200 && r.b.photos.length === 1 && r.b.photos[0].big === p1.key && await file(r.b.photos[0].big) && await file(r.b.photos[0].small), r.text); check('1: kept 30 seconds at most', r.h.get('cache-control') === 'public, max-age=30', r.h.get('cache-control')); }
{ const REASONS = ['Not this part', 'A person or a face', 'A phone number, price or advert', 'Too dark or blurry', "Not the shop's own photo", 'The label is torn'];
  for (const why of REASONS) { const p = await photo(pads, '#b22'); await say([no(p.id, why)]); const s = (await on(pads)).find((x) => x.id === p.id); check(`2: "${why}" reaches the store`, s.plug === 'no' && s.why === why, s); await need(mgr, 'DELETE', `/b/${A.id}/stock/${pads}/photos/${p.id}`); }
  const again = await photo(pads, '#b33'); check('2: another one waits', again.plug === 'waiting'); await need(mgr, 'DELETE', `/b/${A.id}/stock/${pads}/photos/${again.id}`); }
{ const two = await part(`Side mirror ${tag}`, { condition: 'used', price: null }); const [m, n] = [await photo(two, '#111'), await photo(two, '#222')]; await say([no(m.id, 'Too dark or blurry'), yes(n.id)]);
  check('3: main refused, the second shows', (await item1(`mirror ${tag}`, two)).photo === n.small); check('3: only the checked one opens', (await ask('GET', `/shops/${A.place}/parts/${two}/photos`)).b.photos.map((x) => x.big).join() === n.key);
  // 5: a yes taken back, and a no turned round.
  is('5: taken down', await say([no(n.id, 'A person or a face', 'yes')]), 200); check('5: customers see the icon again', (await item1(`mirror ${tag}`, two)).photo === null); is('5: a no turned into a yes', await say([yes(m.id, 'no')]), 200); check('5: that one shows', (await item1(`mirror ${tag}`, two)).photo === m.small);
  check('5: both in the log', localSql(`select string_agg(action, ',' order by created_at) from partners.admin_action where stock_item_id = ${q(two)}`) === 'photo_no,photo_ok,photo_no,photo_ok' || localSql(`select count(*) from partners.admin_action where stock_item_id = ${q(two)} and action in ('photo_ok','photo_no')`) === '4');
  check('5: Roam finds them on the business page', (await go(roam, 'GET', `/admin/photos-to-check?business=${A.id}&answer=yes`)).b.photos.some((x) => x.id === m.id) && (await go(roam, 'GET', `/admin/photos-to-check?business=${A.id}&answer=no`)).b.photos.some((x) => x.id === n.id && x.why === 'A person or a face')); }

// 7, 8, 9: Roam's staff --------------------------------------------------------------------------------
{ const t = await part(`Tail lamp ${tag}`); const [a, b, c] = [await photo(t, '#311'), await photo(t, '#322'), await photo(t, '#333')];
  const [x, y] = await Promise.all([say([yes(a.id), yes(b.id)]), say([yes(a.id), yes(b.id)])]); check('7: two saves at once: each photo answered once', x.s === 200 && y.s === 200 && x.b.saved + y.b.saved === 2 && x.b.already + y.b.already === 2, `${x.text} ${y.text}`);
  await need(mgr, 'DELETE', `/b/${A.id}/stock/${t}/photos/${c.id}`); const k = randomUUID(); const one = await say([yes(c.id)], roam, k); check('7: deleted meanwhile', one.s === 200 && one.b.gone === 1 && !one.b.saved, one.text);
  const d = await photo(t, '#344'); const k2 = randomUUID(); const [s1, s2] = [await say([yes(d.id)], roam, k2), await say([yes(d.id)], roam, k2)]; check('7: the same save twice counts once', s1.text === s2.text && s1.b.saved === 1 && localSql(`select count(*) from partners.admin_action where stock_item_id = ${q(t)} and action = 'photo_ok'`) === '3', `${s1.text} ${s2.text}`);
  const w = await photo(t, '#355'); for (const why of ['', '   ', undefined]) { const r = await say([no(w.id, why)]); check(`8: no reason (${JSON.stringify(why)}) is refused`, r.s === 422, `${r.s} ${r.text}`); } check('8: and it still waits', (await on(t)).at(-1).plug === 'waiting');
  is('8: nothing to answer', await say([]), 422); is('8: 25 at once', await say(Array.from({ length: 25 }, () => yes(randomUUID()))), 422); is('8: a field of its own', await say([{ ...yes(w.id), by: roam.id }]), 422); is('8: the same photo twice', await say([yes(w.id), no(w.id, 'Not this part')]), 422);
  is('9: an analyst looks', await go(analyst, 'GET', '/admin/photos-to-check'), 200); is("9: and can't answer", await say([yes(w.id)], analyst), 403); is('9: no second step: look', await go(roam1, 'GET', '/admin/photos-to-check'), 403, 'mfa_required'); is('9: no second step: answer', await say([yes(w.id)], roam1), 403, 'mfa_required');
  for (const [who, p, s] of [['the owner', boss, 403], ['a manager', mgr, 403], ['nobody', null, 401]]) { is(`9: ${who} can't look`, await go(p, 'GET', '/admin/photos-to-check'), s); is(`9: ${who} can't answer`, await say([yes(w.id)], p), s); } }

// 10, 11: the shop front --------------------------------------------------------------------------------
const front = `/b/${A.id}/shops/${A.shop}/photo`; const shopPhoto = async () => { const r = await ask('GET', `/shops/${A.place}`); if (!r.b?.shop) throw new Error(`the shop: ${r.s} ${r.text}`); return r.b.shop.photo; }; let f2;
{ is("10: a manager can't", await send(mgr, front, await pack()), 403); is("10: a clerk can't", await send(clerk, front, await pack()), 403); is("10: another store's owner", await send(stranger, front, await pack()), 404); is('10: nobody', await send(null, front, await pack()), 401);
  is("10: a file that isn't a picture", await send(boss, front, Buffer.from('<svg onload=alert(1)>'.repeat(40))), 422); const k = randomUUID(); const bytes = await pack('#0aa'); const a = await send(boss, front, bytes, k); is('10: the owner adds one', a, 201); const f1 = a.b.front ?? a.b.photo ?? a.b; const same = await send(boss, front, bytes, k); check('10: sent twice is one', same.s < 300 && localSql(`select count(*) from partners.shop_photo where location_id = ${q(A.shop)}`) === '1', same.text);
  check('10: customers wait for the check', await shopPhoto() === null); await say([yes(f1.id)]); check('10: then see it', (await shopPhoto())?.big === f1.key, await shopPhoto());
  const b = await send(boss, front, await pack('#0bb')); f2 = b.b.front ?? b.b.photo ?? b.b; check('10: a new one waits, the old one is gone', b.s === 201 && f2.id !== f1.id && f2.plug === 'waiting' && await shopPhoto() === null, b.text); is("10: a manager can't delete it", await go(mgr, 'DELETE', front), 403); await say([yes(f2.id)]);
  // 11: the night clean-up.
  localSql(`update partners.photo set created_at = now() - interval '25 hours', clean_tried_at = null where business_id = ${q(A.id)}`); const r = await answer(await fetch(`${API}/jobs/photo-clean-up`, { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json', 'X-Fleet-Cron-Secret': TIMER }, body: '{}' })); is('11: the clean-up runs', r, 200);
  check('11: the front in use stays, both sizes', await file(f2.key) && await file(f2.small) && (await shopPhoto())?.big === f2.key); check('11: the replaced one is gone', !(await file(f1.key)) && !(await file(f1.small))); check('11: a part photo in use stays', await file(p1.key)); }

// 12, 13: what a customer gets ------------------------------------------------------------------------------
{ const other = await need(stranger, 'POST', `/b/${O.id}/stock`, { shopId: O.shop, name: `Other pads ${tag}`, condition: 'new', price: 1, count: 1 }); is("12: another shop's part here", await ask('GET', `/shops/${A.place}/parts/${other.itemId}/photos`), 404); is('12: a made-up part', await ask('GET', `/shops/${A.place}/parts/${randomUUID()}/photos`), 404); is('12: not an id', await ask('GET', `/shops/${A.place}/parts/x/photos`), 404);
  const s = await part(`Sell out ${tag}`, { count: 1 }); const p = await photo(s, '#511'); await say([yes(p.id)]); is('12: open while in stock', await ask('GET', `/shops/${A.place}/parts/${s}/photos`), 200); await need(clerk, 'POST', `/b/${A.id}/sales`, { shopId: A.shop, lines: [{ itemId: s, qty: 1, price: 4500 }] }); is('12: sold out', await ask('GET', `/shops/${A.place}/parts/${s}/photos`), 404);
  localSql(`update partners.stock_item set part_master_id = ${q(PADS)} where id = ${q(pads)}`); const waits = await photo(pads, '#522'), refused = await photo(pads, '#533'); await say([no(refused.id, 'Not this part')]);
  const ROW = ['id', 'partId', 'name', 'brand', 'number', 'condition', 'type', 'price', 'fits', 'photo', 'shop'].sort().join(), PLACE = ['place', 'name', 'business', 'address', 'parish', 'lat', 'lng', 'phone', 'whatsapp', 'hours', 'days', 'photo', 'asks'], PHOTO = ['big', 'height', 'small', 'width'].join();
  const all = await Promise.all([`/find-parts?q=${tag}`, `/parts/${PADS}/shops`, `/shops/${A.place}`, `/shops/${A.place}/parts`, `/shops/${A.place}/parts/${pads}/photos`].map((x) => ask('GET', x))); const [found, shops, shop, stock, photos] = all.map((x) => x.b);
  check('13: a row holds only what it may', [...found.rows, ...shops.shops, ...shops.swaps, ...stock.rows].every((r) => Object.keys(r).sort().join() === ROW && Object.keys(r.shop).every((k) => PLACE.includes(k))), found.rows[0]); check('13: the shop too', Object.keys(shop.shop).every((k) => PLACE.includes(k)) && Object.keys(shop.shop.photo).sort().join() === PHOTO, shop.shop); check('13: a photo too', photos.photos.every((x) => Object.keys(x).sort().join() === PHOTO), photos.photos);
  const text = all.map((x) => x.text).join(); check('13: no unchecked or refused photo, state, reason or person', ![waits.id, refused.id, 'Not this part', 'waiting', roam.id, boss.id, 'plug_', '"why"', '"plug"'].some((x) => text.includes(x)));
  check('1: the photo is on the part page too', shops.shops.some((x) => x.id === pads && x.photo === p1.small)); }

// 14, 15, 17, 19, 20: counting ------------------------------------------------------------------------------
const results = (who = mgr, week = 'this', shop = A.shop, biz = A.id) => go(who, 'GET', `/b/${biz}/roam-plug?shop=${shop}&week=${week}`); const count = (kind, ip, place = A.place, more) => ask('POST', `/shops/${place}/count`, { kind }, ip, more);
{ const ip = newIp(); for (const k of ['look', 'call', 'whatsapp', 'directions']) await count(k, ip); await count('look', newIp()); let r = (await results()).b; check('14, 15: two looks, one of each tap', r.counts.look === 2 && r.counts.call === 1 && r.counts.whatsapp === 1 && r.counts.directions === 1, r.counts); check('14: last week is its own', Object.values((await results(mgr, 'last')).b.counts).every((n) => n === 0));
  const many = newIp(); const said = []; for (let i = 0; i < 13; i++) said.push((await count('look', many)).text); r = (await results()).b; check("17: 10 from one connection, and it isn't told", r.counts.look === 12 && new Set(said).size === 1, r.counts); await count('look', many, A.place, { 'x-forwarded-for': newIp() }); check('17: a faked address does nothing', (await results()).b.counts.look === 12);
  for (let i = 0; i < 20; i++) await count('call', many); check("17: counting doesn't use up searches", (await ask('GET', `/find-parts?q=${tag}`, undefined, many)).s === 200); check('17: 30 a minute, then wait', (await Promise.all(Array.from({ length: 8 }, () => count('call', many)))).some((x) => x.s === 429 && Number(x.h.get('retry-after')) > 0));
  for (const bad of ['buy', '', null, 7]) is(`17: "${bad}" isn't a kind`, await count(bad, newIp()), 400); check('17: nothing kept says who', !localSql(`select coalesce(string_agg(key, ' '), '') from partners.rate_count where key like 'plug%'`).includes('10.'));
  await need(stranger, 'PUT', `/b/${O.id}/shops/${O.shop}/plug`, { on: false }); const before = localSql('select coalesce(sum(count), 0) from partners.plug_week'); for (const pl of [O.place, 'never-was', '7e57', "x' or 1=1 --"]) is(`19: ${pl === O.place ? 'a shop turned off' : 'a made-up place'} answers the same`, await count('look', newIp(), encodeURIComponent(pl)), 200); check('19: and is not counted', localSql('select coalesce(sum(count), 0) from partners.plug_week') === before);
  is('20: the owner', await results(boss), 200); is('20: counter staff', await results(clerk), 403); is('20: another store', await results(stranger), 404); is('20: nobody', await results(null), 401); is("20: another store's shop in our business", await results(boss, 'this', O.shop), 404); is('20: a week of its own', await results(boss, 'next'), 422);
  const mine = (await results()).b; check('L1: waiting and refused photos', mine.waiting === 2 && mine.refused.length >= 1 && mine.refused.every((x) => x.why && x.small && x.photoId), { waiting: mine.waiting, refused: mine.refused }); }

// 22 to 26: wanted -----------------------------------------------------------------------------------------
{ const want = (body, ip) => ask('POST', '/nobody-had', body, ip); const listed = async (who = mgr) => (await results(who)).b.wanted; const n = async (name) => (await listed()).filter((w) => w.name.toLowerCase() === name).reduce((s, w) => s + w.count, 0);
  localSql(`insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision) select gen_random_uuid(), (select id from public.part_category limit 1), x.n, x.o, 'Toyota', 'https://example.test/x', 'confirmed' from (values ('Zanzi converter ${tag}', 'ZC-${tag}'), ('Zanzi hose', 'ZH-${tag}')) x (n, o)`);
  const id = localSql(`select id from public.part_master where oem_part_number = 'ZC-${tag}'`); const ip = newIp();
  const was = await n('zanzi hose'); for (const words of ['Zanzi Hose', 'zanzi hose', 'zanzi  hoses']) is('22: told', await want({ q: words }, newIp()), 200); const rows = (await listed()).filter((w) => /^zanzi\s+hoses?$/i.test(w.name)); check('22: one line whatever the capitals', rows.length === 1 && rows[0].count >= was + 3, rows);
  const num = `0${Math.floor(1000 + Math.random() * 8999)}-B${Math.floor(1000 + Math.random() * 8999)}`; await want({ q: num }, newIp()); await want({ q: num.replace('-', '') }, newIp()); check('22: a number with and without its dash is one', (await listed()).filter((w) => w.name.replace('-', '') === num.replace('-', '')).map((w) => w.count).join() === '2', num);
  for (let i = 0; i < 8; i++) await want({ partId: id }, ip); let row = (await listed()).find((w) => w.key.startsWith(`part:${id}`)); check('22, 23: a part page with no shop; one connection counts 5 a day at most', row?.count === 5 && row.name === `Zanzi converter ${tag}` && row.maker === 'Toyota', row);
  const had = localSql('select count(*) from places.demand_search'); await want({ partId: PADS }, newIp()); await want({ q: tag }, newIp()); check('23: a shop has it by then: not counted', localSql('select count(*) from places.demand_search') === had); is('23: a made-up part', await want({ partId: randomUUID() }, newIp()), 200); is('23: not an id', await want({ partId: 'x' }, newIp()), 404); is('23: nothing', await want({}, newIp()), 400); check('23: none of those kept', localSql('select count(*) from places.demand_search') === had);
  const PRIVATE = ['John Brown 12 King Street', 'marcia brake pads', '876-555-0123', '8765550123', 'me@example.com', '<script>alert(1)</script>', 'fuckin zanzi', '1234 AB', '123456789']; for (const words of PRIVATE) await want({ q: words }, newIp()); const seen = JSON.stringify(await listed(boss)).toLowerCase(); check('24: names, addresses, phones, emails, code: no store sees them', !['john', 'king street', 'marcia', '555-0123', '5550123', 'example.com', 'script', 'fuckin', '1234ab', '123456789'].some((x) => seen.includes(x)), PRIVATE.filter((x) => seen.includes(x.toLowerCase())));
  const mine = await part('Conv', { count: 1 }); localSql(`update partners.stock_item set part_master_id = ${q(id)} where id = ${q(mine)}`); check('25: "You have this"', (await listed()).find((w) => w.key.startsWith(`part:${id}`)).have === true); check('25: and nothing about it to another store', (await results(stranger, 'this', O.shop, O.id)).b.wanted.find((w) => w.key.startsWith(`part:${id}`))?.have === false);
  await need(clerk, 'POST', `/b/${A.id}/sales`, { shopId: A.shop, lines: [{ itemId: mine, qty: 1, price: 1 }] }); row = (await listed()).find((w) => w.key.startsWith(`part:${id}`)); check('25: off once it is sold', row.have === false); check('25: a line holds only what it may', Object.keys(row).sort().join() === 'count,have,key,maker,make,model,name,number'.split(',').sort().join(), row);
  const old = await answer(await fetch(`${LOCAL_API_URL}/functions/v1/explorer/demand`, { method: 'POST', headers: { ...bearer(mgr), 'Content-Type': 'application/json' }, body: '{"query":"x"}' })); is('26: the old call is gone', old, 404); }

// 6: what isn't in Roam's list ---------------------------------------------------------------------------------
{ const lamp = await part(`Lamp ${tag}`); const p = await photo(lamp, '#611'); const listed = () => JSON.parse(localSql(`select coalesce(jsonb_agg(x ->> 'id'), '[]') from jsonb_array_elements(partners.admin_photos_to_check(${q(roam.id)}, null, null, null) -> 'photos') x`)); const waiting = async () => (await go(roam, 'GET', '/admin/photos-to-check')).b.waiting; const all = await waiting();
  const off = async (name, sql, back) => { localSql(sql); const less = await waiting(); check(`6: ${name}: not in the list`, less < all && !listed().includes(p.id), `${all} ${less}`); localSql(back); check(`6: ${name}: back in it`, await waiting() === all, all); };
  await off('shop turned off', `update partners.location set on_plug = false where id = ${q(A.shop)}`, `update partners.location set on_plug = true where id = ${q(A.shop)}`); await off('store suspended', `update partners.business set status = 'suspended', status_reason = 'Checking' where id = ${q(A.id)}`, `update partners.business set status = 'approved', status_reason = null where id = ${q(A.id)}`); await off('part put away', `update partners.stock_item set archived_at = now(), on_hand = 0 where id = ${q(lamp)}`, `update partners.stock_item set archived_at = null, on_hand = 3 where id = ${q(lamp)}`); }
{ const gone = await go(boss, 'DELETE', front); is('10: the owner deletes the front', gone, 200); check('10: customers see none', await shopPhoto() === null); }
localSql(`delete from places.demand_search where created_at > now() - interval '10 minutes' and (query ilike '%zanzi%' or query ~ '^0[0-9]{4}-?B')`);

console.log(`\n${passed} of ${passed + failures.length} pass`);
process.exit(failures.length ? 1 : 0);
