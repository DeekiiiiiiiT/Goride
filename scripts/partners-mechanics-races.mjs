#!/usr/bin/env node
/**
 * Two people press at the same moment, on the LOCAL test copy: one winner, never half an order. Each pair 50 times
 * (docs/plans/plug-mechanics.md §11, tests 16, 17 and 48).
 *   node scripts/partners-mechanics-races.mjs --slot=a [--times=50]
 * Makes its own garage, people and orders, and takes them away again.
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DB_CONTAINER, SLOT } from './lib/testcopyLocal.mjs';
import { guardSlot } from './lib/testcopySlots.mjs';

guardSlot(SLOT, join(dirname(fileURLToPath(import.meta.url)), '..'), `run checks on slot ${SLOT.label}`);
const TIMES = Number(process.argv.find((a) => a.startsWith('--times='))?.slice(8) || 50);
const RUN = Math.floor(Math.random() * 65536).toString(16).padStart(4, '0'); // new people each run: one person can only add a few businesses an hour

/** One connection that stays open, so two of them really are at the same moment. */
class Session {
  constructor() {
    this.p = spawn('docker', ['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-qAt'], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.out = []; this.err = []; this.n = 0;
    // The answer and its error come down two pipes: a turn is over when both said so.
    const listen = (from, into) => createInterface({ input: from }).on('line', (l) => { if (l !== this.mark) { into.push(l); return; } if (--this.left) return; const done = this.done; done({ rows: this.out.splice(0), error: this.err.splice(0).join('\n') || null }); });
    listen(this.p.stdout, this.out); listen(this.p.stderr, this.err);
    this.say('\\set VERBOSITY verbose\nset client_min_messages = error;');
  }
  say(sql) { this.p.stdin.write(`${sql}\n`); }
  run(sql) { this.mark = `--done ${++this.n}`; return new Promise((ok) => { this.done = ok; this.left = 2; this.say(`${sql};\n\\warn ${this.mark}\n\\echo ${this.mark}`); }); }
  end() { this.p.stdin.end(); }
}
const db = new Session(), a = new Session(), b = new Session();
const clean = (r) => ({ rows: r.rows, error: r.error && r.error.trim() ? r.error : null });
const must = async (sql) => { const r = clean(await db.run(sql)); if (r.error) throw new Error(`${r.error}\n  in: ${sql.slice(0, 300)}`); return r.rows; };
const one = async (sql) => (await must(sql))[0];

const HOURS = "(select jsonb_object_agg(d, '[\"00:00\",\"24:00\"]'::jsonb) from unnest(array['mon','tue','wed','thu','fri','sat','sun']) d)";
const setup = `
drop schema if exists zz_races cascade; create schema zz_races;
create function zz_races.id(n int) returns uuid language sql immutable as $$ select ('7ace${RUN}-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create table zz_races.made (b uuid, l uuid, place text);
insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data) select '00000000-0000-0000-0000-000000000000', zz_races.id(n), 'authenticated', 'authenticated', 'race-${RUN}-' || n || '@local.test', jsonb_build_object('full_name', 'Race ' || n) from generate_series(1, 80) n on conflict (id) do nothing;
insert into explorer.profile (user_id, display_name, country) select zz_races.id(n), 'Race ' || n, 'JM' from generate_series(11, 80) n on conflict (user_id) do nothing;
insert into platform.user_roles (user_id, role_id, scope_type, status) select zz_races.id(9), r.id, 'global', 'active' from platform.roles r where r.name = 'platform_owner' and not exists (select 1 from platform.user_roles u where u.user_id = zz_races.id(9));`;
const garage = `do $$ declare v jsonb; ph uuid := gen_random_uuid(); bb uuid; ll uuid; begin
  v := partners.join_business(zz_races.id(1), jsonb_build_object('business', jsonb_build_object('name', 'Races', 'phone', '876-555-0100', 'email', 'r@local.test', 'parish', 'Kingston'), 'shop', jsonb_build_object('name', 'Race Garage', 'parish', 'Kingston', 'lat', 17.63, 'lng', -76.4, 'address', '1 Race Road', 'phone', '876-555-0101', 'hours', ${HOURS}), 'sections', '["mechanics"]'::jsonb), 'race-join-' || gen_random_uuid());
  bb := (v ->> 'businessId')::uuid; ll := (v ->> 'shopId')::uuid;
  insert into partners.photo (id, business_id, big_key, small_key, width, height, bytes, request_key, request_print, created_by, stored_at, plug_answer, plug_answered_at) values (ph, bb, 'partner-parts/' || bb || '/' || ph || '.jpg', 'partner-parts/' || bb || '/' || ph || '-s.jpg', 9, 9, 9, 'race-' || ph, 'x', zz_races.id(1), now(), 'yes', now());
  insert into partners.shop_photo (location_id, business_id, photo_id) values (ll, bb, ph);
  perform partners.save_services(zz_races.id(1), bb, ll, '{"services":[{"service":"oil_filter","on":true,"mode":"set","car":8000,"parts":"included"}]}', 'race-serve-' || ph);
  perform partners.set_orders(zz_races.id(1), bb, ll, '{"on":true,"problems":true,"fee":2500,"feeOff":true,"carsAnHour":20}', 'race-on-' || ph);
  perform partners.admin_set_status(zz_races.id(9), bb, 'approve', null, 'race-ok-' || ph);
  perform partners.admin_check_shop(zz_races.id(9), ll, 'ok', null, partners.plug_print((select x from partners.location x where x.id = ll)), null, 'race-check-' || ph);
  insert into partners.member (business_id, user_id, role, created_by) values (bb, zz_races.id(2), 'manager', zz_races.id(1)), (bb, zz_races.id(3), 'staff', zz_races.id(1));
  insert into zz_races.made select bb, ll, place_id from partners.location where id = ll;
end $$`;

let B, PLACE, SHOP, turn = 0, failed = 0;
const id = (n) => `zz_races.id(${n})`, key = () => `'race-' || gen_random_uuid()`, q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const placeSql = (n, hours = 30, k = key()) => `select partners.plug_place_order(${id(n)}, jsonb_build_object('place', ${q(PLACE)}, 'size', 'car', 'services', '[{"service":"oil_filter","price":8000}]'::jsonb, 'at', date_trunc('hour', now()) + interval '${hours} hours', 'name', 'Race Person', 'phone', '876-555-0177', 'car', jsonb_build_object('make', 'Toyota', 'model', 'Axio', 'year', 2015)), ${k}) ->> 'id'`;
const shop = (n, o, step, d = "'{}'") => `select partners.shop_order_step(${id(n)}, ${q(B)}, ${q(o)}, '${step}', ${d}, ${key()})`;
const mine = (n, o, step, d = "'{}'") => `select partners.plug_order_step(${id(n)}, ${q(o)}, '${step}', ${d}, ${key()})`;
const allDone = (o) => `(select jsonb_build_object('jobs', coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'done', true)), '[]')) from partners.job_line x where x.order_id = ${q(o)} and x.answer = 'yes')`;
const stateOf = (o) => one(`select state from partners.job_order where id = ${q(o)}`);
const count = async (sql) => Number(await one(`select count(*) from ${sql}`));
/** A new order, taken as far as asked. The person is a different one each time, and yesterday's orders don't count against them. */
async function order(upTo) {
  const who = 11 + (turn++ % 20); await must(`delete from partners.job_order where user_id = ${id(who)}`); const o = await one(placeSql(who));
  for (const s of ['yes', 'arrived', 'start', 'ready'].slice(0, ['asked', 'yes', 'arrived', 'start', 'ready'].indexOf(upTo))) await must(shop(3, o, s, s === 'ready' ? allDone(o) : undefined));
  return { o, who };
}
const list = (n, o, price) => `select partners.shop_send_prices(${id(n)}, ${q(B)}, ${q(o)}, '{"jobs":[{"kind":"brakes","words":"Front pads","price":${price}}]}', ${key()}) ->> 'listId'`;
/** Refused with a reason the app knows, never a crash or a deadlock. */
const refused = (r) => Boolean(r.error && /PT409|PT404|PT422/.test(r.error));

async function race(name, make) {
  const wins = {}, bad = [];
  for (let i = 0; i < TIMES; i++) {
    const { first, second, right } = await make(i); const late = (i % 5) * 1.5, wait = () => new Promise((r) => setTimeout(r, late));
    const [x, y] = (await Promise.all(i % 2 ? [a.run(first), wait().then(() => b.run(second))] : [wait().then(() => a.run(first)), b.run(second)])).map(clean);
    const how = `${x.error ? 'no' : 'yes'}/${y.error ? 'no' : 'yes'}`; wins[how] = (wins[how] || 0) + 1;
    for (const r of [x, y]) if (r.error && !refused(r)) bad.push(r.error.slice(0, 300));
    const wrong = await right(!x.error, !y.error, x, y); if (wrong) bad.push(`${how}: ${wrong}`);
  }
  if (bad.length) failed++; console.log(`${bad.length ? 'FAIL' : 'ok  '}  ${name}  ${JSON.stringify(wins)}${bad.length ? `\n      ${[...new Set(bad)].slice(0, 4).join('\n      ')}` : ''}`);
}

try {
  await must(setup); await must(garage); [B, SHOP, PLACE] = (await one('select b, l, place from zz_races.made')).split('|');

  await race('two mechanics say yes', async () => { const { o } = await order('asked'); return { first: shop(2, o, 'yes'), second: shop(3, o, 'yes'), right: async (x, y) => (x === y ? 'not one winner' : (await stateOf(o)) !== 'accepted' ? 'not booked' : (await count(`partners.job_event where order_id = ${q(o)} and what = 'yes'`)) !== 1 ? 'said twice' : null) }; });
  await race('one says yes, one says no', async () => { const { o } = await order('asked'); return { first: shop(2, o, 'yes'), second: shop(3, o, 'no', `'{"reason":"fully_booked"}'`), right: async (x, y) => (x === y ? 'not one winner' : (await stateOf(o)) !== (x ? 'accepted' : 'refused') ? 'the wrong state' : null) }; });
  await race('the customer cancels as the shop says yes', async () => { const { o, who } = await order('asked'); return { first: mine(who, o, 'cancel'), second: shop(3, o, 'yes'), right: async (x) => (!x ? 'the cancel was refused' : (await stateOf(o)) !== 'cancelled' ? 'not cancelled' : (await one(`select coalesce(customer_name, '') || coalesce(customer_phone, '') from partners.job_order where id = ${q(o)}`)) ? 'details are still there' : null) }; });
  await race('the customer cancels as the car is checked in', async () => { const { o, who } = await order('yes'); return { first: mine(who, o, 'cancel'), second: shop(3, o, 'arrived'), right: async (x, y) => (x === y ? 'not one winner' : (await stateOf(o)) !== (x ? 'cancelled' : 'at_shop') ? 'the wrong state' : null) }; });
  await race('a new time is asked for as the car is checked in', async () => { const { o, who } = await order('yes'); return { first: mine(who, o, 'time', `jsonb_build_object('at', date_trunc('hour', now()) + interval '40 hours')`), second: shop(3, o, 'arrived'), right: async (_x, y) => (!y ? 'the check-in was refused' : (await stateOf(o)) !== 'at_shop' ? 'not at the shop' : (await one(`select offer_at is null from partners.job_order where id = ${q(o)}`)) !== 't' ? 'an offer is left' : null) }; });
  await race('an offered time: yes from one phone, no from another', async () => { const { o, who } = await order('asked'); await must(shop(3, o, 'time', `jsonb_build_object('at', date_trunc('hour', now()) + interval '40 hours')`)); const at = await one(`select offer_at from partners.job_order where id = ${q(o)}`), d = (yes) => `jsonb_build_object('yes', ${yes}, 'offer', ${q(at)}::timestamptz)`; return { first: mine(who, o, 'time', d(true)), second: mine(who, o, 'time', d(false)), right: async (x, y) => (x === y ? 'not one winner' : (await stateOf(o)) !== (x ? 'accepted' : 'cancelled') ? 'the wrong state' : null) }; });
  await race('two mechanics send prices', async () => { const { o } = await order('arrived'); return { first: list(2, o, 5000), second: list(3, o, 6000), right: async (x, y) => (x === y ? 'not one winner' : (await count(`partners.job_quote where order_id = ${q(o)} and state = 'open'`)) !== 1 ? 'not one list' : null) }; });
  await race('the customer ticks as the shop takes the list back', async () => { const { o, who } = await order('arrived'), l = await one(list(3, o, 5000)), line = await one(`select id from partners.job_line where quote_id = ${q(l)}`); return { first: `select partners.plug_answer_prices(${id(who)}, ${q(o)}, ${q(l)}, '{"yes":["${line}"],"total":15500}', ${key()})`, second: `select partners.shop_take_back(${id(3)}, ${q(B)}, ${q(o)}, ${q(l)}, ${key()})`, right: async (x, y) => (x === y ? 'not one winner' : (await one(`select agreed_jmd::numeric from partners.job_order where id = ${q(o)}`)) !== (x ? '13000.00' : '8000.00') ? 'the wrong total' : null) }; });
  await race('the customer ticks as the shop marks it ready', async () => { const { o, who } = await order('arrived'), l = await one(list(3, o, 5000)), line = await one(`select id from partners.job_line where quote_id = ${q(l)}`); return { first: `select partners.plug_answer_prices(${id(who)}, ${q(o)}, ${q(l)}, '{"yes":["${line}"],"total":13000}', ${key()})`, second: shop(3, o, 'ready', `'${await one(`select ${allDone(o)}`)}'`), right: async (x, y) => { const [state, bill, agreed] = (await one(`select state, bill_jmd, agreed_jmd from partners.job_order where id = ${q(o)}`)).split('|'); return x === y ? 'not one winner' : x && (state !== 'at_shop' || agreed !== '13000.00') ? `ticked, but ${state} ${agreed}` : y && (state !== 'ready' || bill !== '8000.00') ? `ready, but ${state} ${bill}` : (await count(`partners.job_quote where order_id = ${q(o)} and state = 'open'`)) ? 'a list is left open' : null; } }; });
  await race('paid at the shop as the customer says they have the car', async () => { const { o, who } = await order('ready'); return { first: mine(who, o, 'have_car'), second: shop(3, o, 'paid', `'{"how":"cash"}'`), right: async (x, y) => (x === y ? 'not one winner' : (await stateOf(o)) !== 'done' ? 'not done' : (await count(`partners.job_event where order_id = ${q(o)} and what in ('paid', 'have_car', 'done')`)) !== 1 ? 'finished twice' : null) }; });
  await race('the same tap from two connections', async (i) => { const who = 11 + (turn++ % 20), k = `'race-same-${i}-${Date.now()}'`; await must(`delete from partners.job_order where user_id = ${id(who)}`); return { first: placeSql(who, 30, k), second: placeSql(who, 30, k), right: async (x, y, rx, ry) => ((await count(`partners.job_order where user_id = ${id(who)}`)) !== 1 ? 'not one order' : x && y && rx.rows[0] !== ry.rows[0] ? 'two answers' : !x && !y ? 'both refused' : null) }; });

  // The last place in an hour, 50 people at once (48).
  await must(`delete from partners.job_order where location_id = ${q(SHOP)}; update partners.location set cars_an_hour = 1 where id = ${q(SHOP)}`);
  const all = Array.from({ length: 50 }, () => new Session()); let bad = null, won = [];
  for (let i = 0; i < 5 && !bad; i++) {
    const r = (await Promise.all(all.map((s, n) => s.run(placeSql(31 + n, 50 + i))))).map(clean), odd = r.find((x) => x.error && !refused(x)); won.push(r.filter((x) => !x.error).length);
    if (odd) bad = odd.error.slice(0, 300); else if (won.at(-1) !== 1) bad = `${won.at(-1)} got the last place`; await must(`delete from partners.job_order where location_id = ${q(SHOP)}`);
  }
  all.forEach((s) => s.end()); if (bad) failed++; console.log(`${bad ? 'FAIL' : 'ok  '}  50 people want the last place in an hour, 5 times  ${JSON.stringify(won)}${bad ? `\n      ${bad}` : ''}`);
} catch (e) { failed++; console.log(`FAIL  ${e.message}`); } finally {
  // Off every list again; the made-up business goes with everything in it.
  if (B) await db.run(`delete from partners.job_order where business_id = ${q(B)}; update partners.location set orders_on = false, on_plug = false where business_id = ${q(B)}`);
  await db.run('drop schema if exists zz_races cascade'); [db, a, b].forEach((s) => s.end());
}
console.log(failed ? `${failed} failed` : `All races pass (${TIMES} times each)`); process.exit(failed ? 1 : 0);
