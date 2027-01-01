#!/usr/bin/env node
/**
 * Roam Plug's morning alerts with 2,000 cars, for real on the LOCAL test copy (supabase/functions/explorer/morning_turn.ts).
 *   node scripts/plug-morning-checks.mjs --slot=a [--cars=2000]
 * Makes its own people and cars, and removes them again.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DB_CONTAINER, LOCAL_API_URL, SLOT, localSql } from './lib/testcopyLocal.mjs';
import { guardSlot } from './lib/testcopySlots.mjs';

guardSlot(SLOT, join(dirname(fileURLToPath(import.meta.url)), '..'), `run checks on slot ${SLOT.label}`);
const CARS = Number((process.argv.find((a) => a.startsWith('--cars=')) || '--cars=2000').slice(7)), measure = process.argv.includes('--measure');
const sql = (s) => localSql(s).trim(), num = (s) => Number(sql(s));
let passed = 0; const failures = [];
const check = (name, ok, detail) => { if (ok) { passed++; console.log(`ok    ${name}`); } else { failures.push(name); console.log(`FAIL  ${name}\n      ${JSON.stringify(detail)}`.slice(0, 900)); } };
const secret = sql("select value from private.fleet_ops_secrets where name = 'fleet_cron_secret'");
const env = spawnSync('docker', ['inspect', DB_CONTAINER.replace('supabase_db_', 'supabase_edge_runtime_'), '--format', '{{range .Config.Env}}{{println .}}{{end}}'], { encoding: 'utf8' }).stdout;
const anon = (env.split('\n').find((l) => l.startsWith('SUPABASE_ANON_KEY=')) || '').slice(18).trim();
async function call() {
  const at = Date.now(), r = await fetch(`${LOCAL_API_URL}/functions/v1/explorer/jobs/daily-alerts`, { method: 'POST', headers: { apikey: anon, 'X-Fleet-Cron-Secret': secret } });
  const text = await r.text(); let b = null; try { b = JSON.parse(text); } catch { /* cut off */ }
  console.log(`      ${r.status} in ${((Date.now() - at) / 1000).toFixed(1)} s  ${text.slice(0, 160)}`);
  return { s: r.status, b };
}

// Who is who: every 10th car is past its 55,000 km service, every 20th has a paper ending in 7 days, every 25th should have filled up by now.
const DUE = 'n % 10 = 0', PAPER = 'n % 20 = 1', FUEL = 'n % 25 = 2', mine = "user_id in (select id from auth.users where email like 'zzmorning-%@local.test')";
const clean = () => sql(`delete from explorer.notification where ${mine}; delete from explorer.profile where ${mine}; delete from auth.users where email like 'zzmorning-%@local.test'; delete from public.vehicle_catalog where make = 'Zzmorning'; ${measure ? '' : "delete from explorer.morning_work where day = (now() at time zone 'utc')::date;"}`);
function make(cars) {
  sql(`
create temp table z as select n, gen_random_uuid() as u, gen_random_uuid() as v from generate_series(1, ${cars}) n;
insert into public.vehicle_catalog (make, model, production_start_year) select 'Zzmorning', 'Zzmodel ' || n, 2015 from generate_series(1, 160) n;
create temp table m as select id, row_number() over (order by id) - 1 as n, count(*) over () as all_of from public.vehicle_catalog where make = 'Zzmorning';
insert into auth.users (id, email) select u, 'zzmorning-' || n || '@local.test' from z;
insert into explorer.profile (user_id) select u from z on conflict do nothing;
insert into explorer.user_vehicle (id, user_id, catalog_variant_id, starting_odometer, created_at, make, model, label_state) select z.v, z.u, m.id, 50010, now(), 'Toyota', 'Test', 'confirmed' from z join m on m.n = z.n % m.all_of;
insert into explorer.odometer_reading (user_id, vehicle_id, reading, source, recorded_at) select u, v, 50015, 'fuel', now() - interval '20 days' from z;
insert into explorer.odometer_reading (user_id, vehicle_id, reading, source, recorded_at) select u, v, case when ${DUE} then 55100 else 50020 end, 'fuel', now() - interval '1 day' from z;
insert into explorer.reminder (user_id, vehicle_id, kind, due_on, remind_days) select u, v, 'fitness', (now() at time zone 'utc')::date + 7, '{30,7,0}' from z where ${PAPER};
insert into explorer.fuel_log (user_id, vehicle_id, litres, amount, odometer, client_id, created_at) select u, v, 30, 6000, 49900 + d, gen_random_uuid()::text, now() - make_interval(days => 30 - d) from z, unnest(array[0, 4, 8]) d where ${FUEL};`);
}
const who = (kind, where) => num(`select count(*) from (select split_part(substr(u.email, 11), '@', 1)::int as n, (select count(*) from explorer.notification x where x.user_id = u.id and x.kind = '${kind}') as got from auth.users u where u.email like 'zzmorning-%@local.test') t where ${where}`);
const all = () => sql("select coalesce((select done::text from explorer.morning_work where day = (now() at time zone 'utc')::date and what = 'all'), 'none')");
const timer = () => sql('select coalesce(private.invoke_plug_daily_alerts()::text, \'nothing\')');
async function untilDone(together = 1, most = 40) {
  const got = []; for (let i = 0; i < most && all() !== 'true'; i++) got.push(...await Promise.all(Array.from({ length: together }, call)));
  return got;
}
/** The last minute of the window: does the timer say the morning didn't finish? */
const late = () => { try { sql('select private.check_plug_morning()'); return false; } catch { return true; } };
const sum = (got, k) => got.reduce((t, r) => t + (r.b?.[k] ?? 0), 0);

try {
  clean(); make(CARS);
  if (measure) { await call(); console.log(`      papers ${who('papers', 'got > 0')}, service ${who('service', 'got > 0')}, fuel ${who('fuel', 'got > 0')}`); }
  else {
    const due = Math.floor(CARS / 10), paper = Math.floor((CARS + 19) / 20), fuel = Math.floor((CARS + 23) / 25);
    // Two at a time, all the way: the same as a timer that calls again before the last one is over.
    const got = await untilDone(2);
    check(`${CARS} cars: every call answers, and the morning ends`, all() === 'true' && got.every((r) => r.s === 200 && r.b.failed === 0), got.map((r) => [r.s, r.b]));
    check('every car was looked at once', sum(got, 'vehicles') >= CARS && num("select count(*) from explorer.morning_work where what like 'car:%' and done and substr(what, 5)::uuid in (select id from explorer.user_vehicle where " + mine + ')') === CARS, sum(got, 'vehicles'));
    check(`${due} service alerts, each once`, who('service', `${DUE} and got = 1`) === due && who('service', `not (${DUE}) and got > 0`) === 0, [who('service', `${DUE} and got = 1`), who('service', 'got > 1'), who('service', `not (${DUE}) and got > 0`)]);
    check(`${paper} paper reminders, each once`, who('papers', `${PAPER} and got = 1`) === paper && who('papers', `not (${PAPER}) and got > 0`) === 0, who('papers', 'got > 0'));
    check(`${fuel} fuel reminders, each once`, who('fuel', `${FUEL} and got = 1`) === fuel && who('fuel', `not (${FUEL}) and got > 0`) === 0, who('fuel', 'got > 0'));
    check('papers went in the first turns, before any car', got.slice(0, 2).every((r) => r.b.papers > 0), got.slice(0, 2).map((r) => r.b));
    check('the timer calls nobody once it is done', timer() === 'nothing', timer());
    check('a finished morning is no failure', late() === false, 'failed');
    const before = num(`select count(*) from explorer.notification where ${mine}`); await call();
    check('called again the same day: nothing new', num(`select count(*) from explorer.notification where ${mine}`) === before && all() === 'true', before);

    // Two turns at once: the first ends with something left, the second found nothing.
    const day = "(now() at time zone 'utc')::date", [a, b] = ['a', 'b'].map((x) => `'00000000-0000-4000-8000-00000000000${x}'`);
    sql(`select explorer.morning_start(${day}, ${a}); select explorer.morning_start(${day}, ${b}); select explorer.morning_end(${day}, ${a}, true); select explorer.morning_end(${day}, ${b}, false)`);
    check('a turn that found nothing never ends the morning for one with something left', all() === 'false', all());

    // A run that stopped half way: it told 30 cars and never marked them, and held 300 more.
    sql(`with gone as (select v.id from explorer.user_vehicle v join auth.users u on u.id = v.user_id where u.email like 'zzmorning-%' and v.service_told <> '{}' order by v.id limit 30), again as (update explorer.user_vehicle set service_told = '{}' where id in (select id from gone))
      update explorer.morning_work set done = false, held_until = now() + interval '5 minutes' where what in (select 'car:' || id from gone union all (select 'car:' || v.id from explorer.user_vehicle v join auth.users u on u.id = v.user_id where u.email like 'zzmorning-%' order by v.id limit 300))`);
    const held = await call();
    check('what another run holds is left alone, and the morning is not over', all() === 'false' && held.b.vehicles === 0, [all(), held.b]);
    check('one that never finished shows as a failed job', late() === true, 'no failure');
    check('the timer then calls again', timer() !== 'nothing', 'nothing');
    await new Promise((r) => setTimeout(r, 4000));
    sql("update explorer.morning_work set held_until = now() - interval '1 second' where not done");
    await untilDone();
    check('the stopped run is carried on', all() === 'true' && num("select count(*) from explorer.morning_work where not done") === 0, all());
    check('and nobody is told twice', num(`select count(*) from explorer.notification where ${mine}`) === before && who('service', 'got > 1') === 0, num(`select count(*) from explorer.notification where ${mine}`));
    check('and the 30 are marked', num(`select count(*) from explorer.user_vehicle where ${mine} and service_told <> '{}'`) === due, num(`select count(*) from explorer.user_vehicle where ${mine} and service_told <> '{}'`));
  }
} finally { clean(); }
const left = num("select count(*) from auth.users where email like 'zzmorning-%'");
check('the made-up people and cars are gone', left === 0, left);
console.log(`${passed} of ${passed + failures.length} pass`);
process.exitCode = failures.length ? 1 : 0;
