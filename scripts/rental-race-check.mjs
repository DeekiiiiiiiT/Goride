#!/usr/bin/env node
/**
 * Fleet rental: many people at the same moment, on the local test copy only.
 *   node scripts/rental-race-check.mjs [slot]     (slot a, b or c; TESTCOPY_SLOT works too)
 * Makes its own company, runs each race with real separate connections, then removes everything it made.
 */
import { spawnSync } from "node:child_process";

const slot = process.argv[2] || process.env.TESTCOPY_SLOT || "a";
const db = `supabase_db_Goride${slot === "a" ? "" : `_${slot}`}`;
const ORG = "fe100000-0000-4000-8000-00000000000a";
const USER = "fe100000-0000-4000-8000-0000000000f1";
const RIGHTS = "array['rentals.view','rentals.manage','rentals.money','rentals.override','rentals.settings']";

function run(args, input) {
  const r = spawnSync("docker", ["exec", "-i", db, ...args], { input, encoding: "utf8", maxBuffer: 32e6 });
  if (r.error) throw r.error;
  return { out: r.stdout.trim(), err: r.stderr.trim(), code: r.status };
}
function sql(text) {
  const r = run(["psql", "-U", "postgres", "-Atq", "-v", "ON_ERROR_STOP=1"], text);
  if (r.code !== 0) throw new Error(r.err);
  return r.out;
}
/** Runs every statement on its own connection, all let go at the same moment. */
function together(statements) {
  const go = `select pg_sleep(greatest(0, extract(epoch from ('${new Date(Date.now() + 5000).toISOString()}'::timestamptz - clock_timestamp()))));`;
  const script = statements.map((s, i) => `(psql -U postgres -Atq -v ON_ERROR_STOP=1 > /tmp/race_${i}.txt 2>&1 <<'SQL'\n${go}\n${s}\nSQL\necho "exit $?" >> /tmp/race_${i}.txt) &`).join("\n");
  run(["bash", "-s"], `${script}\nwait`);
  const all = run(["bash", "-c", `for i in $(seq 0 ${statements.length - 1}); do tr '\\n' ' ' < /tmp/race_$i.txt; echo; rm -f /tmp/race_$i.txt; done`]).out.split("\n");
  return { won: all.filter((x) => x.includes("exit 0")).length, lost: all.filter((x) => !x.includes("exit 0")), all };
}
const act = (action, data) => `select public.svc_rental_command('${ORG}', null, gen_random_uuid(), '${action}', ${data}, ${RIGHTS});`;
let bad = 0;
function check(what, ok, more = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${more}`}`);
  if (!ok) bad += 1;
}

const wipe = `
set session_replication_role = replica;
delete from ledger.entries where organization_id = '${ORG}'; delete from ledger.accounts where organization_id = '${ORG}';
${["rental_commands", "rental_events", "rental_banking_payments", "rental_bankings", "rental_days", "rental_payments", "rental_photos", "rental_charges", "rental_handovers", "rental_holds", "rental_drivers", "rentals", "renters", "rental_car_terms", "rental_settings", "rental_night_runs", "service_work_orders", "vehicles"].map((t) => `delete from fleet.${t} where organization_id::text = '${ORG}';`).join("\n")}
delete from public.organizations where id = '${ORG}'; delete from auth.users where id = '${USER}';
set session_replication_role = origin;`;

sql(wipe);
try {
  sql(`
insert into auth.users (id, email) values ('${USER}', 'rental-race@local.test');
insert into public.organizations (id, name, business_type, service_lines, owner_id) values ('${ORG}', 'Rental race', 'rental', '{rental}', '${USER}');
insert into fleet.vehicles (id, organization_id, legacy_kv_id, license_plate, make, model, service_lines, payload_json)
select 'rr_' || n, '${ORG}', 'rr_' || n, 'RR0' || n, 'Toyota', 'Roomy', '{rental}', jsonb_build_object('fitnessExpiry', (current_date + 400)::text, 'registrationExpiry', (current_date + 400)::text, 'insuranceExpiry', (current_date + 400)::text) from generate_series(1, 4) n;
select public.svc_rental_command('${ORG}', null, gen_random_uuid(), 'prices_save', jsonb_build_object('vehicleId', 'rr_' || n, 'offered', true, 'dayMinor', 10000, 'insuranceCoversHire', true), ${RIGHTS}) from generate_series(1, 4) n;
${act("settings_save", `'{"agreementText": "Terms"}'::jsonb`)}
insert into fleet.renters (id, organization_id, name, phone, birth_date, licence_expiry, licence_mark) values ('fe100000-0000-4000-8000-0000000000e1', '${ORG}', 'Race Renter', '1', '1980-01-01', current_date + 900, 'race');`);
  const book = (car, from, to) => act("book", `jsonb_build_object('vehicleId', '${car}', 'renterId', 'fe100000-0000-4000-8000-0000000000e1', 'startAt', (now() + ${from} * interval '1 day')::text, 'dueAt', (now() + ${to} * interval '1 day')::text)`);

  let r = together(Array.from({ length: 50 }, (_, i) => book("rr_1", 5 + (i % 5) * 0.1, 9)));
  check("50 overlapping bookings for one car: exactly one is saved (1)", r.won === 1 && r.lost.every((x) => x.includes("RENTAL:taken")), `won ${r.won}: ${r.lost.find((x) => !x.includes("RENTAL:taken"))}`);

  sql(`${book("rr_2", 1, 2)} insert into fleet.service_work_orders (organization_id, vehicle_id, status, shop_name) values ('${ORG}', 'rr_2', 'at_shop', 'Shop');`);
  r = together(Array.from({ length: 50 }, () => book("rr_2", 2.3, 2.9)));
  check("50 bookings over a shop job that clashes: none get in (34)", r.won === 0 && r.lost.every((x) => x.includes("RENTAL:taken")), `won ${r.won}`);

  const id = JSON.parse(sql(book("rr_3", 0.04, 5.04))).id;
  const photos = (kind, km) => act("step", `jsonb_build_object('id', '${id}', 'kind', '${kind}', 'km', ${km}, 'fuelEighths', 8, 'signatures', jsonb_build_array(jsonb_build_object('renterId', 'fe100000-0000-4000-8000-0000000000e1', 'file', 's', 'textMark', (select md5(fleet.rental_agreement(r) ->> 'text') from fleet.rentals r where r.id = '${id}'))), 'photos', (select jsonb_agg(jsonb_build_object('side', s, 'file', s)) from unnest(array['front','back','left','right','inside','dashboard']) s))`);
  sql(`${act("pay", `'{"id": "${id}", "purpose": "deposit", "amountMinor": 20000, "method": "cash"}'::jsonb`)} ${act("pay", `'{"id": "${id}", "purpose": "rental", "amountMinor": 50000, "method": "cash"}'::jsonb`)} ${photos("out", 10)}`);
  r = together(Array.from({ length: 10 }, () => act("hand_over", `'{"id": "${id}"}'::jsonb`)));
  check("the car handed over 10 times at once: once", r.won === 1, `won ${r.won}: ${r.lost[0]}`);
  sql(`alter table fleet.rental_handovers disable trigger rental_handover_guard; update fleet.rental_handovers set at = at - interval '2 days' where rental_id = '${id}'; alter table fleet.rental_handovers enable trigger rental_handover_guard;
    update fleet.rentals set start_at = start_at - interval '2 days', due_at = due_at - interval '2 days', out_at = out_at - interval '2 days' where id = '${id}'; ${photos("in", 20)}`);
  r = together([act("take_back", `'{"id": "${id}", "nextUse": "ready"}'::jsonb`), ...Array.from({ length: 5 }, () => `select fleet.rental_night_one('${ORG}');`)]);
  check("taken back on day 3 of 5 while the night job runs: 5 days, adding up (35)", sql(`select count(*) || ' ' || sum(amount_minor) from fleet.rental_days where rental_id = '${id}'`) === "5 50000" && r.won === 6, `${r.lost[0]}`);

  r = together(Array.from({ length: 20 }, () => act("refund", `'{"id": "${id}", "purpose": "deposit", "amountMinor": 15000, "method": "cash"}'::jsonb`)));
  check("20 people give back J$150 of a J$200 deposit at once: one goes through (11, 37)", r.won === 1, `won ${r.won}`);
  const command = "fe100000-0000-4000-8000-0000000000d1";
  sql(act("charge", `'{"id": "${id}", "kind": "other", "amountMinor": 5000, "reason": "x"}'::jsonb`));
  r = together(Array.from({ length: 10 }, () => `select public.svc_rental_command('${ORG}', null, '${command}', 'pay', '{"id": "${id}", "purpose": "rental", "amountMinor": 5000, "method": "cash"}'::jsonb, ${RIGHTS});`));
  check("the same payment sent 10 times at once: one row, ten answers (11)", r.won === 10 && sql(`select count(*) from fleet.rental_payments where rental_id = '${id}' and kind = 'payment' and amount_minor = 5000`) === "1", `won ${r.won}: ${r.lost[0]}`);

  sql(`${book("rr_4", 30, 33)}`);
  const four = sql(`select id from fleet.rentals where vehicle_id = 'rr_4'`);
  const one = sql(`select id from fleet.rentals where vehicle_id = 'rr_1'`);
  r = together(Array.from({ length: 10 }, (_, i) => act("change_car", `jsonb_build_object('id', '${i % 2 ? four : one}', 'vehicleId', '${i % 2 ? "rr_1" : "rr_4"}')`)));
  check("two bookings swapping cars at once never lock up", !r.all.some((x) => /deadlock/i.test(x)), r.all.find((x) => /deadlock/i.test(x)));
} finally {
  sql(wipe);
}
console.log(bad ? `${bad} failed` : "All races pass");
process.exit(bad ? 1 : 0);
