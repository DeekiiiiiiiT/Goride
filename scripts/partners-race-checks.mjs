#!/usr/bin/env node
/**
 * Roam Plug Partners: two people acting at the same moment, on the LOCAL test copy only.
 *   node scripts/partners-race-checks.mjs --slot=c     (the slot this worktree holds; needs its fake stores)
 * Each side runs in its own database connection and holds its locks for a moment, so they really overlap.
 * Adds a few "Race" parts to the fake store; testcopy:reset clears them.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DB_CONTAINER, SLOT, localSql, countsWatch } from './lib/testcopyLocal.mjs';
const offNow = countsWatch();
import { guardSlot } from './lib/testcopySlots.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
guardSlot(SLOT, root, `run checks on slot ${SLOT.label}`);

const user = (n) => `a7e50001-0000-4000-8000-0000000000${n}`;
const [OWNER, MANAGER, STAFF] = [user(21), user(22), user(23)];
const ROAM = user('05');
const BIZ = '9a27e000-0000-4000-8000-000000000001';
const SHOP1 = '9a27e000-0000-4000-8000-000000000011';
const SHOP2 = '9a27e000-0000-4000-8000-000000000012';
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const key = () => q(randomUUID());

/** Run one call in its own connection, holding its locks for 0.4 s. Resolves to { ok, out }. */
function together(...calls) {
  return Promise.all(calls.map((sql) => new Promise((done) => {
    const p = spawn('docker', ['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q', '-At']);
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('close', (code) => done({ ok: code === 0, out: out.trim() }));
    p.stdin.end(`begin; set local role service_role; ${sql}; select pg_sleep(0.4); commit;`);
  })));
}
const newItem = (shop, count, extra = {}) => JSON.parse(localSql(
  `select partners.create_item(${q(OWNER)}, ${q(BIZ)}, ${q(shop)}, ${q(JSON.stringify({ name: 'Race part', price: 100, ...extra }))}, ${count}, ${key()})`)).itemId;
const onHand = (item) => Number(localSql(`select on_hand from partners.stock_item where id = ${q(item)}`));
const sell = (lines, k = key()) =>
  `select partners.record_sale(${q(STAFF)}, ${q(BIZ)}, ${q(SHOP1)}, ${q(JSON.stringify(lines.map(([itemId, qty]) => ({ itemId, qty }))))}, null, ${k})`;

let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `\n      ${detail}`}`);
}
const oks = (rs) => rs.filter((r) => r.ok).length;
const clean = (rs) => rs.every((r) => !/deadlock|duplicate key|could not serialize/i.test(r.out));
const show = (rs) => rs.map((r) => r.out.split('\n')[0]).join(' | ');

{
  const a = newItem(SHOP1, 1);
  const rs = await together(...Array.from({ length: 6 }, () => sell([[a, 1]])));
  check('6 people sell the last one: exactly 1 sale', oks(rs) === 1 && onHand(a) === 0 && clean(rs) && rs.filter((r) => /Only 0 in stock/.test(r.out)).length === 5, show(rs));
}
{
  const [a, b] = [newItem(SHOP1, 10), newItem(SHOP1, 10)];
  const rs = await together(...Array.from({ length: 8 }, (_, i) => sell(i % 2 ? [[a, 1], [b, 1]] : [[b, 1], [a, 1]])));
  check('8 sales of the same two parts in opposite order: all go through', oks(rs) === 8 && onHand(a) === 2 && onHand(b) === 2, show(rs));
}
{
  const a = newItem(SHOP1, 10);
  const k = key();
  const rs = await together(sell([[a, 1]], k), sell([[a, 1]], k), sell([[a, 1]], k));
  const ids = new Set(rs.map((r) => (r.out.match(/"saleId": "([^"]+)"/) || [])[1]));
  check('one tap sent 3 times at once: one sale, same answer', oks(rs) === 3 && ids.size === 1 && onHand(a) === 9, show(rs));
}
{
  const a = newItem(SHOP1, 5);
  localSql(sell([[a, 2]]));
  const move = localSql(`select id from partners.stock_move where stock_item_id = ${q(a)} and kind = 'sold'`);
  const undo = () => `select partners.undo_move(${q(MANAGER)}, ${q(BIZ)}, ${q(move)}, 'x', ${key()})`;
  const back = `select partners.record_move(${q(STAFF)}, ${q(BIZ)}, ${q(a)}, 'returned', 2, ${key()}, p_reason => 'Not needed', p_returns_move => ${q(move)})`;
  const rs = await together(undo(), undo(), back);
  check('two undos and a return of the same sale: only one counts', oks(rs) === 1 && onHand(a) === 5 && clean(rs), `${onHand(a)} ${show(rs)}`);
}
{
  const a = newItem(SHOP1, 5, { sku: `R-${randomUUID().slice(0, 8)}` });
  const b = JSON.parse(localSql(`select partners.transfer(${q(MANAGER)}, ${q(BIZ)}, ${q(a)}, ${q(SHOP2)}, 2, ${key()})`)).to.itemId;
  const go = (from, to) => `select partners.transfer(${q(MANAGER)}, ${q(BIZ)}, ${q(from)}, ${q(to)}, 1, ${key()})`;
  const rs = await together(go(a, SHOP2), go(b, SHOP1), go(a, SHOP2), go(b, SHOP1));
  check('transfers both ways at once: all go through', oks(rs) === 4 && onHand(a) + onHand(b) === 5, show(rs));
}
{
  const sku = `R-${randomUUID().slice(0, 8)}`;
  const add = () => `select partners.create_item(${q(OWNER)}, ${q(BIZ)}, ${q(SHOP1)}, ${q(JSON.stringify({ name: 'Race part', sku }))}, 1, ${key()})`;
  const rs = await together(add(), add());
  check('the same SKU added twice at once: one item, a clear answer', oks(rs) === 1 && rs.some((r) => /Already in your stock/.test(r.out)), show(rs));
}
{
  const a = newItem(SHOP1, 50);
  const sku = localSql(`select sku from partners.stock_item where id = ${q(a)}`);
  const batch = localSql(`insert into partners.upload_batch (business_id, location_id, file_name, file_fingerprint, status, created_by)
    values (${q(BIZ)}, ${q(SHOP1)}, 'race.csv', ${q(randomUUID())}, 'checked', ${q(OWNER)}) returning id`);
  localSql(`insert into partners.upload_row (batch_id, row_no, raw, data) values (${q(batch)}, 1, '{}', ${q(JSON.stringify({ name: 'Race part', sku, count: 20 }))})`);
  const load = () => `select partners.load_upload(${q(MANAGER)}, ${q(BIZ)}, ${q(batch)}, ${key()})`;
  const rs = await together(load(), load(), sell([[a, 1]]), sell([[a, 1]]));
  check('a stock list loads while sales happen: loaded once, no sale lost', oks(rs) === 3 && clean(rs) && onHand(a) >= 18 && onHand(a) <= 20, `${onHand(a)} ${show(rs)}`);
}
{
  localSql(`update partners.member set role = 'owner' where business_id = ${q(BIZ)} and user_id = ${q(MANAGER)}`);
  const member = (u) => localSql(`select id from partners.member where business_id = ${q(BIZ)} and user_id = ${q(u)}`);
  const [mOwner, mManager] = [member(OWNER), member(MANAGER)];
  const drop = (by, m) => `select partners.change_role(${q(by)}, ${q(BIZ)}, ${q(m)}, 'staff', ${key()})`;
  const rs = await together(drop(OWNER, mManager), drop(MANAGER, mOwner));
  const owners = Number(localSql(`select count(*) from partners.member where business_id = ${q(BIZ)} and role = 'owner' and status = 'active'`));
  check('two owners demote each other at once: one owner is left', oks(rs) === 1 && owners === 1 && clean(rs), show(rs));
  localSql(`update partners.member set role = 'owner' where business_id = ${q(BIZ)} and user_id = ${q(OWNER)};
    update partners.member set role = 'manager' where business_id = ${q(BIZ)} and user_id = ${q(MANAGER)}`);
}
{
  const a = newItem(SHOP1, 5);
  const rs = await together(sell([[a, 1]]), `select partners.admin_set_status(${q(ROAM)}, ${q(BIZ)}, 'suspend', 'Race', ${key()})`);
  const late = await together(sell([[a, 1]]));
  localSql(`update partners.business set status = 'approved', status_reason = null where id = ${q(BIZ)}`);
  check('suspended during a sale: no error mix-up, and nothing sells after', clean(rs) && !late[0].ok && /suspended/.test(late[0].out), show([...rs, ...late]));
}
{
  // One invite link opened twice at once by the same new person.
  const hash = randomUUID();
  const who = localSql(`insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at) values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', 'race-${hash}@local.test', now()) returning id`);
  localSql(`select partners.send_invite(${q(OWNER)}, ${q(BIZ)}, 'race-${hash}@local.test', 'staff', ${q(hash)}, ${key()})`);
  const accept = () => `select partners.accept_invite(${q(who)}, ${q(hash)}, ${key()})`;
  const rs = await together(accept(), accept(), accept());
  const n = Number(localSql(`select count(*) from partners.member where business_id = ${q(BIZ)} and user_id = ${q(who)}`));
  check('one invite accepted 3 times at once: one membership', oks(rs) === 1 && n === 1 && clean(rs), show(rs));
}
{
  // A shelf count finishing against everything else (plan §16.10, scenario 25).
  const a = newItem(SHOP1, 10); const b = newItem(SHOP1, 10); const c = newItem(SHOP1, 10);
  localSql(`update partners.stock_count set status = 'thrown_away', ended_by = ${q(OWNER)}, ended_at = now() where location_id = ${q(SHOP1)} and status = 'counting'`);
  const id = JSON.parse(localSql(`select partners.start_count(${q(MANAGER)}, ${q(BIZ)}, ${q(SHOP1)}, ${key()})`)).countId;
  const put = (item, n, was = 'null') => `select partners.save_count(${q(STAFF)}, ${q(BIZ)}, ${q(id)}, ${q(item)}, ${n}, null, ${was}, ${key()})`;
  const twice = await together(put(a, 8), put(a, 7)); const kept = Number(localSql(`select qty from partners.stock_count_line where count_id = ${q(id)} and stock_item_id = ${q(a)}`));
  check('two people save the same part at once: one is kept, the other is told', oks(twice) === 1 && [7, 8].includes(kept) && twice.some((r) => /counted this one already/.test(r.out)) && clean(twice), show(twice));
  const both = await together(put(b, 9), put(c, 9)); check('two parts at once: both kept', oks(both) === 2, show(both));
  const stamp = () => localSql(`select partners.count_stamp(${q(id)})`); const asOf = stamp();
  const finish = (by) => `select partners.finish_count(${q(by)}, ${q(BIZ)}, ${q(id)}, ${q(asOf)}, ${key()})`;
  const rs = await together(finish(OWNER), finish(MANAGER), put(c, 5, 9), sell([[b, 1], [a, 1]]), sell([[a, 1], [b, 1]]));
  const done = localSql(`select status from partners.stock_count where id = ${q(id)}`) === 'finished';
  if (!done) localSql(`select partners.finish_count(${q(OWNER)}, ${q(BIZ)}, ${q(id)}, ${q(stamp())}, ${key()})`); // the number got in first: both finishers were told to look again
  const moved = Number(localSql(`select count(*) from partners.stock_move where count_id = ${q(id)}`)); const last = Number(localSql(`select qty from partners.stock_count_line where count_id = ${q(id)} and stock_item_id = ${q(c)}`));
  check('finish, finish, a number and two sales at once: one way or the other, never half', clean(rs) && rs[3].ok && rs[4].ok && rs.slice(0, 3).filter((r) => r.ok).length === 1 && moved === 3 && onHand(a) === kept - 2 && onHand(b) === 7 && onHand(c) === last, `${show(rs)} | ${moved} ${onHand(a)} ${onHand(b)} ${onHand(c)} ${last}`);
}
{
  // Prices changing against sales, another change, an edit and an undo (plan §16.12, scenarios 11 and 20).
  const items = [newItem(SHOP1, 50), newItem(SHOP1, 50), newItem(SHOP2, 50)]; const [a, b, c] = items; const price = (i) => Number(localSql(`select price_jmd from partners.stock_item where id = ${q(i)}`));
  const change = (by, to, list = items, was = 100) => `select partners.change_prices(${q(by)}, ${q(BIZ)}, ${q(JSON.stringify({ how: 'typed', percent: null, amount: null, round: null, items: list.map((id) => ({ id, was, price: to })) }))}, ${key()})`;
  const rs = await together(change(OWNER, 110), change(MANAGER, 120, [...items].reverse()), sell([[b, 1], [a, 1]]), sell([[a, 1], [b, 1]]), `select partners.transfer(${q(MANAGER)}, ${q(BIZ)}, ${q(a)}, ${q(SHOP2)}, 1, ${key()})`);
  const now = items.map(price);
  check('two people change the same prices during sales: one is saved, the other told, sales go through', oks(rs.slice(0, 2)) === 1 && rs.slice(0, 2).some((r) => /3 prices changed since you opened this/.test(r.out)) && rs[2].ok && rs[3].ok && rs[4].ok && new Set(now).size === 1 && [110, 120].includes(now[0]) && clean(rs), `${show(rs)} ${now}`);
  const id = localSql(`select change_id from partners.price_log where stock_item_id = ${q(a)} and source = 'bulk' order by id desc limit 1`);
  const undo = (by) => `select partners.undo_prices(${q(by)}, ${q(BIZ)}, ${q(id)}, ${key()})`; const edit = `select partners.edit_item(${q(OWNER)}, ${q(BIZ)}, ${q(c)}, '{"price": 333}', ${key()})`;
  const us = await together(undo(OWNER), undo(MANAGER), edit, sell([[a, 1]]));
  check('two undos and an edit at once: put back once, and the edit wins', oks(us.slice(0, 2)) === 1 && us[2].ok && us[3].ok && price(a) === 100 && price(b) === 100 && price(c) === 333 && clean(us), `${show(us)} ${items.map(price)}`);
  check('and the records follow each other', localSql(`select count(*) from (select old_jmd, lag(new_jmd) over (partition by stock_item_id order by id) as before from partners.price_log where stock_item_id in (${items.map(q)})) x where before is not null and before is distinct from old_jmd`) === '0');
}
{
  // Holds against holds, sales, moves and each other (plan §16.14, scenario 22).
  const hold = (item, qty, by = STAFF) => `select partners.save_hold(${q(by)}, ${q(BIZ)}, null, ${q(JSON.stringify({ itemId: item, qty, name: 'Race', phone: null, hours: 2 }))}, ${key()})`;
  const held = (item) => Number(localSql(`select partners.held_qty(${q(item)})`)); const from = (item, h, n = 1) => `select partners.record_sale(${q(STAFF)}, ${q(BIZ)}, ${q(SHOP1)}, ${q(JSON.stringify([{ itemId: item, qty: n, holdId: h }]))}, null, ${key()})`; const letGo = (h) => `select partners.let_go_hold(${q(MANAGER)}, ${q(BIZ)}, ${q(h)}, ${key()})`;
  const a = newItem(SHOP1, 1); const rs = await together(hold(a, 1), hold(a, 1, OWNER), hold(a, 1, MANAGER)); check('three people hold the last one: one hold', oks(rs) === 1 && held(a) === 1 && clean(rs), show(rs));
  const b = newItem(SHOP1, 1); const r2 = await together(hold(b, 1), sell([[b, 1]]), `select partners.transfer(${q(MANAGER)}, ${q(BIZ)}, ${q(b)}, ${q(SHOP2)}, 1, ${key()})`); check('hold, sell and move the last one at once: one of them', oks(r2) === 1 && held(b) + onHand(b) !== 1 && clean(r2), `${show(r2)} ${held(b)} ${onHand(b)}`);
  const c = newItem(SHOP1, 3); const id = JSON.parse(localSql(hold(c, 2))).holdId; const r3 = await together(from(c, id, 2), from(c, id, 2), letGo(id)); const st = localSql(`select status from partners.hold where id = ${q(id)}`);
  check('sell a hold twice and let it go at once: it ends once', oks(r3) === 1 && held(c) === 0 && onHand(c) === (st === 'sold' ? 1 : 3) && clean(r3), `${show(r3)} ${st}`);
}
{
  // Photos: two people adding the last one, a repeat of the same tap, and delete against make main (plan §16.16, scenario 14).
  const p = JSON.stringify({ big: 'webp', small: 'webp', width: 100, height: 100, bytes: 10 }); const start = (by, i, k) => JSON.parse(localSql(`select partners.start_photo(${q(by)}, ${q(BIZ)}, ${q(i)}, ${q(p)}, ${q(k)})`)).photoId; const finish = (by, i, id) => `select partners.finish_photo(${q(by)}, ${q(BIZ)}, ${q(i)}, ${q(id)})`;
  const add = (i) => { const id = start(OWNER, i, `${randomUUID()}|p`); localSql(finish(OWNER, i, id)); return id; }; const places = (i) => localSql(`select string_agg(place::text, '' order by place) from partners.item_photo where stock_item_id = ${q(i)}`);
  const a = newItem(SHOP1, 1); const ids = [add(a), add(a), add(a)]; const [x, y] = [start(OWNER, a, `${randomUUID()}|p`), start(MANAGER, a, `${randomUUID()}|p`)];
  const rs = await together(finish(OWNER, a, x), finish(MANAGER, a, y)); check('two people add the 4th photo: one is added, the other is told', oks(rs) === 1 && rs.some((r) => /4 photos at most/.test(r.out)) && places(a) === '1234' && clean(rs), `${show(rs)} ${places(a)}`);
  const b = newItem(SHOP1, 1); const k = `${randomUUID()}|p`; const same = `select partners.start_photo(${q(OWNER)}, ${q(BIZ)}, ${q(b)}, ${q(p)}, ${q(k)})`; const r2 = await together(same, same); const id = start(OWNER, b, k); const r3 = await together(finish(OWNER, b, id), finish(OWNER, b, id)); check('the same tap twice at once: one photo', oks(r2) === 2 && oks(r3) === 2 && places(b) === '1' && localSql(`select count(*) from partners.photo where request_key = ${q(k.split('|')[0])}`) === '1', `${show(r2)} ${show(r3)}`);
  const now = localSql(`select string_agg(photo_id::text, ',' order by place) from partners.item_photo where stock_item_id = ${q(a)}`).split(','); const del = `select partners.delete_photo(${q(OWNER)}, ${q(BIZ)}, ${q(a)}, ${q(ids[1])}, ${key()})`; const main = `select partners.order_photos(${q(MANAGER)}, ${q(BIZ)}, ${q(a)}, ${q(`{${[now[1], now[0], now[2], now[3]].join()}}`)}, ${key()})`;
  const r4 = await together(del, main); check('delete and make main at once: never half', r4[0].ok && (r4[1].ok || /photos changed just now/.test(r4[1].out)) && places(a) === '123' && clean(r4), `${show(r4)} ${places(a)}`);
  const c = newItem(SHOP1, 5); add(c); const r5 = await together(`select partners.transfer(${q(MANAGER)}, ${q(BIZ)}, ${q(c)}, ${q(SHOP2)}, 1, ${key()})`, `select partners.transfer(${q(OWNER)}, ${q(BIZ)}, ${q(c)}, ${q(SHOP2)}, 1, ${key()})`); check('two moves of a part with a photo at once: one photo there', oks(r5) === 2 && clean(r5), show(r5));
}
{
  // Asking Roam: two parts for the same number, one taken back while another is asked (plan §16.18, scenario 18).
  const tag = randomUUID().slice(0, 6).toUpperCase(); const ask = (item, n, by = OWNER) => `select partners.ask_roam(${q(by)}, ${q(BIZ)}, ${q(item)}, ${q(JSON.stringify({ name: 'Belt', maker: `Race${tag}`, partNumber: n }))}, ${key()})`; const stop = (item, by = OWNER) => `select partners.stop_asking(${q(by)}, ${q(BIZ)}, ${q(item)}, ${key()})`; const rows = (n) => localSql(`select count(*) from public.shop_part_request where maker_norm = ${q(`RACE${tag}`)} and number_norm = ${q(n)}`);
  const [a, b, c] = [newItem(SHOP1, 1), newItem(SHOP1, 1), newItem(SHOP2, 1)]; const rs = await together(ask(a, 'B-1001'), ask(b, 'b1001', MANAGER), ask(c, 'B 1001'), ask(a, 'B-1001', MANAGER)); check('four ask for the same number at once: one request', oks(rs) === 4 && rows('B1001') === '1' && clean(rs), `${show(rs)} ${rows('B1001')}`);
  let fine = true; let last = ''; for (let i = 0; i < 6; i++) { localSql(stop(a)); localSql(stop(b)); localSql(stop(c)); localSql(ask(a, `C-200${i}`)); const r = await together(stop(a), ask(b, `C-200${i}`, MANAGER)); const linked = localSql(`select count(*) from partners.part_request p join public.shop_part_request r on r.id = p.request_id where p.stock_item_id = ${q(b)} and r.number_norm = 'C200${i}'`); if (oks(r) !== 2 || linked !== '1' || !clean(r)) { fine = false; last = `${show(r)} ${linked}`; } }
  check('one takes it back while another asks: the new one always has its request', fine, last); localSql(stop(b));
}
{
  // Offline sales arriving at the same moment.
  const late = (item, n, k = key(), ago = 60) => `select partners.record_sale(${q(STAFF)}, ${q(BIZ)}, ${q(SHOP1)}, ${q(JSON.stringify([{ itemId: item, qty: n, price: 100 }]))}, null, ${k}, ${ago})`;
  const idOf = (r, f) => (r.out.match(new RegExp(`"${f}": "([^"]+)"`)) || [])[1];
  const a = newItem(SHOP1, 1); const rs = await together(...Array.from({ length: 5 }, () => late(a, 1)), sell([[a, 1]]));
  check('5 offline sales and one live of the last part: one is recorded, no offline one is lost, count 0', rs.slice(0, 5).every((r) => r.ok) && onHand(a) === 0 && rs.filter((r) => idOf(r, 'saleId')).length === 1 && clean(rs), show(rs));
  const b = newItem(SHOP1, 5); const k = key(); const same = await together(late(b, 1, k), late(b, 1, k), late(b, 1, k)); check('the same offline sale 3 times at once: once', new Set(same.map((r) => idOf(r, 'saleId'))).size === 1 && onHand(b) === 4 && clean(same), show(same));
  localSql(`delete from partners.request_log where request_key = ${k}`); const later = await together(late(b, 1, k), late(b, 1, k)); check('and again at once after the log is cleared: still once', later.every((r) => idOf(r, 'saleId') === idOf(same[0], 'saleId')) && onHand(b) === 4 && clean(later), show(later));
  const wait = () => localSql(late(b, 50)).match(/"lateId": "([^"]+)"/)[1]; const x = wait(); const rec = (id) => `select partners.record_late_sale(${q(MANAGER)}, ${q(BIZ)}, ${q(id)}, ${key()})`; const rem = (id) => `select partners.remove_late_sale(${q(MANAGER)}, ${q(BIZ)}, ${q(id)}, 'x', ${key()})`;
  const both = await together(rec(x), rem(x), rec(x)); check('recorded and taken off at the same moment: one wins', oks(both) === 1 && both.filter((r) => /already sorted/.test(r.out)).length === 2 && clean(both), show(both));
  const [y, z] = [wait(), wait()]; const more = await together(rec(y), rec(z), late(b, 1), sell([[b, 1]])); check('two recorded while others sell the same part: no deadlock, never below 0', more[0].ok && more[1].ok && more[2].ok && onHand(b) >= 0 && clean(more), show(more));
  const sale = localSql(rec(wait())).match(/"saleId": "([^"]+)"/)[1]; const undo = `select partners.undo_sale(${q(MANAGER)}, ${q(BIZ)}, ${q(sale)}, 'x', ${key()})`; const one = localSql(`select id from partners.stock_move where sale_id = ${q(sale)}`); const un = await together(undo, `select partners.undo_move(${q(MANAGER)}, ${q(BIZ)}, ${q(one)}, 'x', ${key()})`); check('undone from the sale and from its move at once: once, with its correction', oks(un) === 1 && clean(un) && onHand(b) >= 0, show(un));
}

{
  // Reopening against the start of deleting, two nightly runs at once, two people checking one group (plan §16.26, scenarios 13, 18, 19, 20).
  const old = () => { const id = randomUUID(); const m = randomUUID(); localSql(`insert into partners.business (id, name, parish, status, approved_at, closed_at, created_by) values (${q(id)}, 'Race closed', 'Kingston', 'closed', now(), now() - interval '60 years', ${q(OWNER)}); insert into partners.member (id, business_id, user_id, role, created_by) values (${q(m)}, ${q(id)}, ${q(OWNER)}, 'owner', ${q(OWNER)}); insert into partners.cleanup_notice (business_id, member_id, sent_at) values (${q(id)}, ${q(m)}, now() - interval '31 days'); insert into partners.supplier (business_id, name, created_by) values (${q(id)}, 'Race supplier', ${q(OWNER)})`); return id; };
  const at = (id) => localSql(`select status || '|' || (cleanup_started_at is not null) || '|' || (cleaned_at is not null) || '|' || (select count(*) from partners.supplier s where s.business_id = b.id) || '|' || (select count(*) from partners.member m where m.business_id = b.id) from partners.business b where b.id = ${q(id)}`);
  const reopen = (id) => `select partners.admin_set_status(${q(ROAM)}, ${q(id)}, 'reopen', 'Asked', ${key()})`; const run = 'reset role; select partners.clean_old_businesses(5000)'; // the nightly job's own role
  let fine = true; let last = ''; const ends = new Set();
  for (let i = 0; i < 6; i++) { const id = old(); const rs = await together(...(i % 2 ? [reopen(id), run] : [run, reopen(id)])); const back = rs[i % 2 ? 0 : 1]; const s = at(id); ends.add(s); if (!(clean(rs) && (back.ok ? s === 'approved|false|false|1|1' : s === 'closed|true|true|0|0' && /This business was deleted/.test(back.out)))) { fine = false; last = `${show(rs)} ${s}`; } }
  check('reopen and the start of deleting at once: all of it, or none of it', fine, last || [...ends].join(' '));
  const two = old(); const rs = await together(run, run, run); check('three nightly runs at once: one works, the others stand back', rs.every((r) => r.ok) && rs.filter((r) => /"busy": true/.test(r.out)).length === 2 && at(two) === 'closed|true|true|0|0' && clean(rs), `${show(rs)} ${at(two)}`);
  const g = randomUUID(); const [x, y] = [randomUUID(), randomUUID()]; localSql(`insert into public.part_interchange_group (id, code, fit_scope) values (${q(g)}, ${q(`RACE-${g.slice(0, 8)}`)}, 'body'); insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision, interchange_group_id) select p.id, category_id, 'Race pads', 'R' || p.n || ${q(g.slice(0, 8))}, 'Race', 'https://example.test/x', 'confirmed', ${q(g)} from (select category_id from public.part_master limit 1) c, (values (${q(x)}::uuid, 1), (${q(y)}::uuid, 2)) p(id, n)`);
  try {
    const v = localSql(`select public.swap_group_version(${q(g)})`); const say = (fit) => `select public.set_part_swap_check(${q(ROAM)}, ${q(g)}, array[${fit.map(q).join()}]::uuid[], 'Race', ${q(v)})`; const us = await together(say([x, y]), say([]), say([x, y]));
    check('three people check one group at once: one is saved, the others told', oks(us) === 1 && us.filter((r) => /changed/i.test(r.out)).length === 2 && clean(us), show(us));
  } finally { localSql(`delete from public.part_master where interchange_group_id = ${q(g)}; delete from public.part_interchange_group where id = ${q(g)}`); }
}

check('every count equals its moves', offNow().length === 0, offNow().join(', '));
console.log(failed ? `\n${failed} failed` : '\nAll race checks passed');
process.exit(failed ? 1 : 0);
