-- Fleet packages by service: the packages, a company's services, and the sum for a month. Changes nothing (ends with rollback).
-- Numbers in brackets are the done tests in docs/plans/fleet-packages-by-line.md section 11.
-- Run: psql -v ON_ERROR_STOP=1 -f supabase/tests/fleet_packages_lines_checks.sql
begin;
set local timezone = 'UTC';
create function pg_temp.ok(p_what text, p_true boolean) returns void language plpgsql as $$
begin if p_true is distinct from true then raise exception 'FAILED: %', p_what; end if; raise notice 'ok: %', p_what; end $$;
create function pg_temp.eq(p_what text, p_got anycompatible, p_want anycompatible) returns void language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; raise notice 'ok: %', p_what; end $$;
create function pg_temp.says(p_sql text) returns text language plpgsql as $$ begin execute p_sql; return 'allowed'; exception when others then return sqlerrm; end $$;
create function pg_temp.org(n integer) returns uuid language sql as $$ select ('fc000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.act(p_action text, p_data jsonb default '{}', n integer default null) returns jsonb language sql as $$
  select public.svc_plan_command(gen_random_uuid(), null, 'Checker', p_action, case when n is null then null else pg_temp.org(n) end,
    case when n is null then p_data else jsonb_build_object('stamp', (select id || ':' || row_version from fleet.company_plans where organization_id = pg_temp.org(n) and state = 'current')) || p_data end) $$;
create function pg_temp.stopped(p_what text, p_code text, p_action text, p_data jsonb default '{}', n integer default null) returns void language plpgsql as $$
declare v text := 'allowed';
begin
  begin perform pg_temp.act(p_action, p_data, n); exception when others then v := sqlerrm; end;
  perform pg_temp.eq(p_what, v, 'PLAN:' || p_code);
end $$;
create function pg_temp.pack(p_line text, p_level text) returns uuid language sql as $$ select id from fleet.packages where service_line = p_line and level = p_level $$;
create function pg_temp.parts(p_line text, p_level text) returns text[] language sql as $$ select array_agg(x.feature_key order by x.feature_key) from fleet.packages p join fleet.package_version_features x on x.version_id = p.current_version_id join fleet.product_features f on f.key = x.feature_key and f.part_of is null where p.service_line = p_line and p.level = p_level $$;
create function pg_temp.plan(n integer) returns uuid language sql as $$ select id from fleet.company_plans where organization_id = pg_temp.org(n) and state = 'current' $$;
create function pg_temp.lines(n integer) returns text[] language sql as $$ select service_lines from public.organizations where id = pg_temp.org(n) $$;
-- From the vehicles there now: the hourly runs in here count them too, at other moments.
create function pg_temp.total(n integer) returns bigint language sql as $$ delete from fleet.company_counts where organization_id = pg_temp.org(n); select (fleet.plan_total(pg_temp.org(n)) ->> 'totalMinor')::bigint $$;
create function pg_temp.cars(n integer, p_many integer, p_lines text[], p_tag text default 'a') returns void language sql as $$
  insert into fleet.vehicles (id, organization_id, legacy_kv_id, license_plate, service_lines, created_at) select 'pl' || n || p_tag || i, pg_temp.org(n)::text, 'pl' || n || p_tag || i, 'PL' || n || p_tag || i, p_lines, '2026-02-01' from generate_series(1, p_many) i $$;
create function pg_temp.monday() returns date language sql as $$ select fleet.plan_next_monday(fleet.plan_today()) $$;
-- A company on a level. Each starts on the staff package, and what it loses would wait for Monday.
create function pg_temp.company(n integer, p_lines text[], p_level text) returns void language plpgsql as $$
begin
  insert into public.organizations (id, name, business_type, service_lines, owner_id, product_line, created_at) values (pg_temp.org(n), 'Line check ' || n, 'rideshare', p_lines, 'fc000000-0000-4000-8000-0000000000f1', 'fleet', '2026-01-01');
  if p_level is not null then perform pg_temp.act('company_package', jsonb_build_object('level', p_level), n); perform fleet.plan_hourly(pg_temp.monday()); delete from fleet.company_counts where organization_id = pg_temp.org(n); end if;
end $$;
insert into auth.users (id, email) values ('fc000000-0000-4000-8000-0000000000f1', 'line-check@local.test');

-- ── The packages ────────────────────────────────────────────────────────────────────────────────
select pg_temp.eq('[2] each service has a Starter, Standard and Complete', (select string_agg(service_line || ' ' || level, ', ' order by service_line, level) from fleet.packages where service_line is not null), 'rental complete, rental standard, rental starter, rideshare complete, rideshare standard, rideshare starter');
select pg_temp.eq('[2] Rideshare Starter', pg_temp.parts('rideshare', 'starter'), '{base,expenses}'::text[]);
select pg_temp.eq('[2] Rideshare Standard', pg_temp.parts('rideshare', 'standard'), '{base,driver_pay,expenses,fuel,maintenance,tolls}'::text[]);
select pg_temp.eq('[2] Rideshare Complete', pg_temp.parts('rideshare', 'complete'), '{bank_cards,base,driver_pay,emailed_reports,expenses,fuel,inventory,maintenance,statements,tolls}'::text[]);
select pg_temp.eq('[2] Rental Starter', pg_temp.parts('rental', 'starter'), '{base,rental}'::text[]);
select pg_temp.eq('[2] Rental Standard', pg_temp.parts('rental', 'standard'), '{base,expenses,maintenance,rental,tolls}'::text[]);
select pg_temp.eq('[2] Rental Complete', pg_temp.parts('rental', 'complete'), '{bank_cards,base,emailed_reports,expenses,inventory,maintenance,rental,statements,tolls}'::text[]);
select pg_temp.eq('[2] prices, smallest bills and photo reads', (select string_agg(concat_ws('/', p.service_line, p.level, v.price_minor, v.min_charge_minor, v.reads_per_driver, v.reads_min, v.months_paid), ' ' order by p.service_line desc, v.price_minor) from fleet.packages p join fleet.package_versions v on v.id = p.current_version_id where p.service_line is not null),
  'rideshare/starter/60000/120000/50/100/10 rideshare/standard/120000/360000/200/500/10 rideshare/complete/190000/950000/300/500/10 rental/starter/75000/150000/50/100/10 rental/standard/120000/360000/200/500/10 rental/complete/190000/950000/300/500/10');
select pg_temp.eq('[2] one feature on its own is J$350 a vehicle', (select count(*) from fleet.product_features where extra_price_minor = 35000 and charged_by = 'car'), 9::bigint);
select pg_temp.ok('nobody sees them yet', not exists (select 1 from fleet.packages where service_line is not null and state <> 'draft'));
select pg_temp.act('package_live', jsonb_build_object('packageId', id)) from fleet.packages where service_line is not null;
insert into fleet.packages (name, service_line, level) values ('Standard', 'rideshare', 'standard');
select pg_temp.ok('[3] a second live Standard for Rideshare is refused', pg_temp.says('update fleet.packages set state = ''live'' where service_line = ''rideshare'' and level = ''standard''') like '%packages_one_live_line_key%');
delete from fleet.packages where state = 'draft';
select pg_temp.eq('a package never changes its service', pg_temp.says('update fleet.packages set service_line = ''rental'' where service_line = ''rideshare'' and level = ''standard'''), 'PLAN:locked');
select pg_temp.stopped('Rental doesn''t go in a Rideshare package', 'needs', 'package_save', jsonb_build_object('packageId', pg_temp.pack('rideshare', 'starter'), 'name', 'Starter', 'features', '["rental"]'::jsonb));
select pg_temp.stopped('steps that don''t rise are refused', 'wrong', 'package_save', jsonb_build_object('packageId', pg_temp.pack('rideshare', 'starter'), 'name', 'Starter', 'features', '[]'::jsonb, 'bands', '[{"from": 11, "percent": 20}, {"from": 26, "percent": 10}]'::jsonb));

-- ── Sums ────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.company(1, '{rideshare}', 'standard'); select pg_temp.cars(1, 30, '{rideshare}');
select pg_temp.eq('[12] 30 cars on Standard', pg_temp.total(1), 3300000::bigint);
select pg_temp.eq('[12] with its three steps', (select string_agg((s ->> 'vehicles') || ' x ' || (s ->> 'eachMinor'), ', ') from jsonb_array_elements(fleet.plan_total(pg_temp.org(1)) -> 'steps') s), '10 x 120000, 15 x 108000, 5 x 96000');
select pg_temp.company(2, '{rideshare}', 'standard'); select pg_temp.cars(2, 2, '{rideshare}');
select pg_temp.eq('[12] two cars: the smallest bill', pg_temp.total(2), 360000::bigint);
select pg_temp.company(3, '{rideshare,rental}', 'starter'); select pg_temp.cars(3, 8, '{rideshare}'), pg_temp.cars(3, 4, '{rental}', 'b');
select pg_temp.eq('[12] 8 Rideshare and 4 Rental cars on Starter', pg_temp.total(3), 768000::bigint);
select pg_temp.company(4, '{rideshare,rental}', 'starter'); select pg_temp.cars(4, 3, '{rideshare,rental}');
select pg_temp.eq('[13] a vehicle in both is charged once, at the dearer price', pg_temp.total(4), 225000::bigint);
update fleet.vehicles set left_fleet_on = '2026-03-01' where id in ('pl4a2', 'pl4a3');
select pg_temp.eq('[14] two services, one smallest bill, the larger', pg_temp.total(4), 150000::bigint);
update fleet.vehicles set service_lines = '{}', left_fleet_on = null where organization_id = pg_temp.org(4)::text;
select pg_temp.eq('a vehicle in none of them counts as Rideshare', pg_temp.total(4), 180000::bigint);
select pg_temp.eq('the sums shown as prices are typed', public.svc_plan_read('sums', null, '{"priceMinor": 120000, "minChargeMinor": 360000, "bands": [{"from": 11, "percent": 10}, {"from": 26, "percent": 20}]}') -> 'sums',
  '[{"vehicles": 1, "minor": 360000}, {"vehicles": 5, "minor": 600000}, {"vehicles": 10, "minor": 1200000}, {"vehicles": 30, "minor": 3300000}, {"vehicles": 50, "minor": 5220000}]'::jsonb);
select pg_temp.eq('a part of a cent is dropped', fleet.plan_less(33333, '[{"from": 2, "percent": 10}]', 2), 29999::bigint);
select pg_temp.act('company_add', '{"feature": "inventory"}', 1);
select pg_temp.eq('an extra has no discount', pg_temp.total(1), (3300000 + 30 * 35000)::bigint);

-- ── What a company agreed ───────────────────────────────────────────────────────────────────────
do $$ declare f jsonb := (select jsonb_agg(x.feature_key) from fleet.packages p join fleet.package_version_features x on x.version_id = p.current_version_id where p.id = pg_temp.pack('rideshare', 'standard')); b bigint := pg_temp.total(1); begin
  perform pg_temp.act('package_save', jsonb_build_object('packageId', pg_temp.pack('rideshare', 'standard'), 'name', 'Standard', 'priceMinor', 200000, 'minChargeMinor', 1, 'readsPerDriver', 1, 'readsMin', 1, 'bands', '[]'::jsonb, 'monthsPaid', 12, 'features', f || '["inventory", "driver_car_kit"]'));
  perform pg_temp.ok('[15] an edited package changes nothing they agreed', (select (price_minor, min_charge_minor, reads_per_driver, reads_min, months_paid, jsonb_array_length(bands)) = (120000, 360000, 200, 500, 10, 2) from fleet.company_plan_lines where plan_id = pg_temp.plan(1)));
  perform pg_temp.eq('[15] and what it now holds is no longer an extra', pg_temp.total(1), 3300000::bigint);
  perform pg_temp.ok('[15] but its new features come', 'inventory' = any (fleet.plan_have(pg_temp.org(2))));
end $$;
select pg_temp.company(5, '{rideshare}', 'standard'); select pg_temp.cars(5, 1, '{rideshare}');
select pg_temp.eq('someone new pays the new price', pg_temp.total(5), 200000::bigint);

-- ── A company's services ────────────────────────────────────────────────────────────────────────
select pg_temp.eq('[8] the list alone can''t change', pg_temp.says(format('update public.organizations set service_lines = ''{rideshare,rental}'' where id = %L', pg_temp.org(1))), 'PLAN:lines');
select pg_temp.eq('[8] nor be emptied', pg_temp.says(format('update public.organizations set service_lines = ''{}'' where id = %L', pg_temp.org(1))), 'PLAN:lines');
select pg_temp.eq('[8] the owner''s own "add Rental" sends them to Roam for now', pg_temp.says(format('select public.svc_plan_set_lines(%L, ''{rideshare,rental}'', null, ''Owner'', ''Ask Roam'')', pg_temp.org(1))), 'PLAN:not_allowed');
select pg_temp.eq('[9] adding Rental shows what it would come to', (pg_temp.act('company_line_add', '{"line": "rental", "preview": true}', 1) -> 'then' ->> 'totalMinor')::bigint, 3300000::bigint);
select pg_temp.eq('[9] and a preview changes nothing', pg_temp.lines(1), '{rideshare}'::text[]);
select pg_temp.act('company_line_add', '{"line": "rental"}', 1);
select pg_temp.ok('[9] adding Rental changes the services and the packages together', pg_temp.lines(1) = '{rideshare,rental}' and fleet.plan_lines_in(pg_temp.plan(1)) = '{rideshare,rental}' and 'rental' = any (fleet.plan_have(pg_temp.org(1))));
select pg_temp.ok('[9] at the same level, and what they agreed for Rideshare stays', (select bool_and(k.level = 'standard') and min(l.price_minor) filter (where l.service_line = 'rideshare') = 120000 from fleet.company_plan_lines l join fleet.package_versions v on v.id = l.version_id join fleet.packages k on k.id = v.package_id where l.plan_id = pg_temp.plan(1)));
select pg_temp.eq('[10] two services on different levels are refused', pg_temp.says(format('insert into fleet.company_plan_lines (plan_id, service_line, version_id, charged, bands, months_paid, reads_min) select %L, ''rental'', current_version_id, ''vehicle'', ''[]'', 12, 1 from fleet.packages where id = %L', pg_temp.plan(2), pg_temp.pack('rental', 'complete'))), 'PLAN:level');
select pg_temp.stopped('Rental twice', 'has', 'company_line_add', '{"line": "rental"}', 1);
select pg_temp.stopped('the last service can''t come off', 'wrong', 'company_line_remove', '{"line": "rideshare"}', 2);
select pg_temp.act('package_retire', jsonb_build_object('packageId', pg_temp.pack('rental', 'standard')));
select pg_temp.stopped('[9] a service whose package isn''t live', 'state', 'company_line_add', '{"line": "rental"}', 2);
select pg_temp.ok('[9] leaves both as they were', pg_temp.lines(2) = '{rideshare}' and fleet.plan_lines_in(pg_temp.plan(2)) = '{rideshare}' and not exists (select 1 from fleet.company_plans where organization_id = pg_temp.org(2) and state = 'waiting'));
select pg_temp.act('package_live', jsonb_build_object('packageId', pg_temp.pack('rental', 'standard')));
select pg_temp.stopped('Delivery can''t join a company that pays for each service', 'wrong', 'company_line_add', '{"line": "rush_delivery"}', 2);

savepoint while_waiting;
select pg_temp.company(20, '{rideshare}', null), pg_temp.company(21, '{rideshare}', null), pg_temp.company(22, '{rideshare,rental}', null);
select pg_temp.cars(20, 3, '{rideshare}');
select pg_temp.act('company_package', '{"level": "standard", "priceMinor": 110000, "why": "Check"}', 20), pg_temp.act('company_package', '{"level": "starter"}', 21), pg_temp.act('company_package', '{"level": "starter"}', 22);
select pg_temp.eq('an owner can''t add to a move that is waiting', pg_temp.says(format('select public.svc_plan_set_lines(%L, ''{rideshare,rental}'', null, ''Owner'', ''Ask Roam'')', pg_temp.org(20))), 'PLAN:not_allowed');
select public.svc_plan_set_lines(pg_temp.org(20), '{rideshare,rental}', null, 'Checker'), public.svc_plan_set_lines(pg_temp.org(22), '{rideshare}', null, 'Checker');
select pg_temp.eq('Delivery waits until the move is cancelled', pg_temp.says(format('select public.svc_plan_set_lines(%L, ''{rideshare,rush_delivery}'', null, ''Checker'')', pg_temp.org(21))), 'PLAN:waiting');
select pg_temp.act('company_reads', '{"reads": 500, "priceMinor": 250000}', 20);
select pg_temp.eq('"Then" has the photo reads bought while it waits', (public.svc_plan_read('company', pg_temp.org(20), '{}') -> 'changes' -> 0 ->> 'thenMinor')::bigint, 610000::bigint);
select fleet.plan_hourly(pg_temp.monday());
select pg_temp.ok('a service added while a move waits is still there after it, with its package', pg_temp.lines(20) = '{rideshare,rental}' and fleet.plan_lines_in(pg_temp.plan(20)) = '{rideshare,rental}' and 'rental' = any (fleet.plan_have(pg_temp.org(20))));
select pg_temp.ok('the price of their own stays', (select price_minor = 110000 from fleet.company_plan_lines where plan_id = pg_temp.plan(20) and service_line = 'rideshare'));
select pg_temp.eq('and the bill is what "Then" said', pg_temp.total(20), 610000::bigint);
select pg_temp.ok('a service taken off while it waits stays off', pg_temp.lines(22) = '{rideshare}' and fleet.plan_lines_in(pg_temp.plan(22)) = '{rideshare}');
rollback to savepoint while_waiting;

savepoint car_out;
set local session_replication_role = replica; -- only the booking itself, none of what goes with it
insert into fleet.rentals (organization_id, number, renter_id, vehicle_id, start_at, due_at, day_minor, days, hire_minor, free_minutes, status) values (pg_temp.org(1), 1, gen_random_uuid(), 'pl1a1', now(), now() + interval '2 days', 1, 2, 2, 0, 'out');
set local session_replication_role = origin;
select pg_temp.stopped('[11] Rental can''t go while a car is out', 'stuck', 'company_line_remove', '{"line": "rental"}', 1);
rollback to savepoint car_out;
select pg_temp.cars(1, 1, '{rental}', 'r');
select pg_temp.stopped('[11] Rental can''t go while a vehicle is only in it', 'stuck', 'company_line_remove', '{"line": "rental"}', 1);
update fleet.vehicles set service_lines = '{rideshare,rental}' where id = 'pl1r1';
select pg_temp.act('company_line_remove', '{"line": "rental"}', 1);
select pg_temp.ok('taking Rental off waits for Monday, and everything works until then', pg_temp.lines(1) = '{rideshare,rental}' and 'rental' = any (fleet.plan_have(pg_temp.org(1))) and (select due_on = pg_temp.monday() from fleet.plan_losing(pg_temp.org(1)) where key = 'rental'));
delete from fleet.company_counts where organization_id = pg_temp.org(1);
select pg_temp.ok('the page says what it will come to then', (select (c ->> 'thenMinor')::bigint = 3396000 and c ->> 'stuck' is null from jsonb_array_elements(public.svc_plan_read('company', pg_temp.org(1), '{}') -> 'changes') c));
select pg_temp.stopped('nothing else about services while a change of package waits', 'changed', 'company_line_add', '{"line": "rental", "stamp": "old"}', 1);
update fleet.vehicles set service_lines = '{rental}' where id = 'pl1r1';
select fleet.plan_hourly(pg_temp.monday());
select pg_temp.ok('a vehicle put only in Rental since then holds it back', pg_temp.lines(1) = '{rideshare,rental}');
update fleet.vehicles set service_lines = '{rideshare}' where id = 'pl1r1';
select fleet.plan_hourly(pg_temp.monday());
select pg_temp.ok('then it goes, from both at once', pg_temp.lines(1) = '{rideshare}' and fleet.plan_lines_in(pg_temp.plan(1)) = '{rideshare}' and not ('rental' = any (fleet.plan_have(pg_temp.org(1)))));
-- Editing one package while the other service's edit still waits keeps both edits.
do $$ declare a jsonb := (select jsonb_agg(x.feature_key) from fleet.packages p join fleet.package_version_features x on x.version_id = p.current_version_id where p.id = pg_temp.pack('rideshare', 'starter'));
  b jsonb := (select jsonb_agg(x.feature_key) from fleet.packages p join fleet.package_version_features x on x.version_id = p.current_version_id where p.id = pg_temp.pack('rental', 'starter')); begin
  perform pg_temp.act('package_save', jsonb_build_object('packageId', pg_temp.pack('rideshare', 'starter'), 'name', 'Starter', 'priceMinor', 60000, 'readsPerDriver', 50, 'features', a - 'expenses'));
  perform pg_temp.ok('a package that loses something waits', fleet.plan_latest(pg_temp.org(3)) <> pg_temp.plan(3) and 'expenses' = any (fleet.plan_have(pg_temp.org(3))));
  perform pg_temp.act('package_save', jsonb_build_object('packageId', pg_temp.pack('rental', 'starter'), 'name', 'Starter', 'priceMinor', 75000, 'readsPerDriver', 50, 'features', b || '["inventory", "driver_car_kit"]'));
  perform fleet.plan_hourly(pg_temp.monday());
  perform pg_temp.ok('and both edits arrive', 'inventory' = any (fleet.plan_have(pg_temp.org(3))) and not ('expenses' = any (fleet.plan_have(pg_temp.org(3)))) and not exists (select 1 from fleet.company_plans where organization_id = pg_temp.org(3) and state = 'waiting'));
  perform pg_temp.eq('at the price they agreed', pg_temp.total(3), 768000::bigint);
end $$;

-- ── Photo reads ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.company(6, '{rideshare}', 'starter'); select pg_temp.company(7, '{rental}', 'complete');
create function pg_temp.reads(n integer) returns integer language sql as $$ select private.ai_month_limit('company', pg_temp.org(n)::text, '2026-05') $$;
create function pg_temp.driver(n integer) returns void language sql as $$ insert into private.ai_company_drivers (org_id, drivers, counted_on) values (pg_temp.org(n)::text, 1, (now() at time zone 'America/Jamaica')::date) on conflict (org_id) do update set drivers = 1 $$;
select pg_temp.driver(6);
select pg_temp.eq('[51] one driver is counted', private.ai_company_active_drivers(pg_temp.org(6)::text), 1);
select pg_temp.eq('[51] a Starter company with one driver gets 100', pg_temp.reads(6), 100);
select pg_temp.company(8, '{rental}', 'standard'); select pg_temp.cars(8, 10, '{rental}');
select pg_temp.eq('[51] Rental Standard, 10 vehicles and no drivers gets 2,000', pg_temp.reads(8), 2000);
insert into public.organizations (id, name, business_type, service_lines, owner_id, product_line, created_at) values (pg_temp.org(9), 'Line check 9', 'rideshare', '{rideshare,rental}', 'fc000000-0000-4000-8000-0000000000f1', 'fleet', '2026-01-01');
select pg_temp.driver(9), pg_temp.cars(9, 1, '{rideshare,rental}');
select pg_temp.eq('[51] one driver, one car in both: 500, not more', pg_temp.reads(9), 500);

-- ── Counting ────────────────────────────────────────────────────────────────────────────────────
update fleet.vehicles set created_at = '2026-06-15' where id = 'pl2a2';
insert into fleet.vehicles (id, organization_id, legacy_kv_id, license_plate, created_at, left_fleet_on) values ('pl2gone', pg_temp.org(2)::text, 'pl2gone', 'PL2GONE', '2026-02-01', '2026-06-03');
select fleet.plan_hourly('2026-06-09');
select pg_temp.eq('[43] a missed 1st is worked out: in it then, gone since, and not the one that came later', (select array_agg(v.vehicle_id order by v.vehicle_id) from fleet.company_counts c join fleet.company_count_vehicles v on v.count_id = c.id where c.organization_id = pg_temp.org(2) and c.counted_for = '2026-06-01'), '{pl2a1,pl2gone}'::text[]);
select fleet.plan_hourly('2026-06-09');
select pg_temp.eq('once', (select count(*) from fleet.company_counts where organization_id = pg_temp.org(2) and counted_for = '2026-06-01'), 1::bigint);

-- ── Custom, and who sees what ───────────────────────────────────────────────────────────────────
with k as (insert into fleet.packages (name, level, for_org) values ('Made for them', 'custom', pg_temp.org(2)), ('Made for them', 'custom', pg_temp.org(5)) returning id),
v as (insert into fleet.package_versions (package_id, number, price_minor) select id, 1, 5 from k returning id, package_id)
select count(*) from v;
update fleet.packages p set current_version_id = v.id from fleet.package_versions v where v.package_id = p.id and p.level = 'custom';
insert into fleet.package_version_features select current_version_id, 'base' from fleet.packages where level = 'custom';
select pg_temp.act('package_live', jsonb_build_object('packageId', id)) from fleet.packages where level = 'custom';
select pg_temp.eq('[3] two companies can each have a Custom with the same name', (select count(*) from fleet.packages where level = 'custom' and state = 'live'), 2::bigint);
select pg_temp.ok('[4] an owner sees only their own Custom, and only their own services', (select bool_and(k.for_org = pg_temp.org(2) or k.service_line = 'rideshare') and count(*) = 4 from fleet.plan_offered(pg_temp.org(2)) k)
  and position((select id::text from fleet.packages where for_org = pg_temp.org(5)) in public.svc_plan_read('choices', pg_temp.org(2), '{}')::text) = 0);
select pg_temp.stopped('[4] and can''t ask for another''s by its id', 'gone', 'ask', jsonb_build_object('kind', 'package', 'packageId', (select id from fleet.packages where for_org = pg_temp.org(5))), 2);
select pg_temp.stopped('[49] or for another service''s package', 'gone', 'ask', jsonb_build_object('kind', 'package', 'packageId', pg_temp.pack('rental', 'complete')), 2);
select pg_temp.stopped('[4] nor can Roam put them on it by mistake', 'wrong', 'company_package', jsonb_build_object('packageId', (select id from fleet.packages where for_org = pg_temp.org(5))), 2);
select pg_temp.ok('[5] Statements without Driver pay in a company that only rents out', (select state from fleet.plan_features(pg_temp.org(7)) where key = 'statements') = 'on' and (select state from fleet.plan_features(pg_temp.org(7)) where key = 'driver_pay') = 'off');

-- ── Made for one company, and Contact sales ─────────────────────────────────────────────────────
savepoint custom;
select pg_temp.company(30, '{rideshare}', 'starter'), pg_temp.company(31, '{rideshare}', 'complete'), pg_temp.company(32, '{rideshare,rental}', null);
select pg_temp.cars(30, 12, '{rideshare}');
create function pg_temp.made(n integer, p_name text) returns fleet.packages language sql as $$ select * from fleet.packages where for_org = pg_temp.org(n) and name = p_name $$;
create function pg_temp.custom(n integer, p_name text, p_more jsonb default '{}') returns jsonb language sql as $$ select jsonb_build_object('forOrg', pg_temp.org(n), 'name', p_name, 'charged', 'flat', 'priceMinor', 8500000, 'features', '["base","expenses","maintenance"]'::jsonb) || p_more $$;
select pg_temp.act('custom_save', pg_temp.custom(30, 'Big deal', '{"note": "Called them", "bands": [{"from": 11, "percent": 10}], "monthsPaid": 10}'));
select pg_temp.ok('a custom package starts as a draft for one company, with one price and no other discount', (select k.state = 'draft' and k.level = 'custom' and k.note = 'Called them' and v.charged = 'flat' and v.price_minor = 8500000 and v.bands = '[]' and v.months_paid = 12 from pg_temp.made(30, 'Big deal') k join fleet.package_versions v on v.id = k.current_version_id));
select pg_temp.ok('its company doesn''t see it yet', not exists (select 1 from fleet.plan_offered(pg_temp.org(30)) k where k.level = 'custom'));
select pg_temp.stopped('it needs a company', 'needed', 'custom_save', pg_temp.custom(99, 'Nobody'));
select pg_temp.stopped('and a name', 'needed', 'custom_save', pg_temp.custom(30, ' '));
select pg_temp.stopped('the same name twice for one company', 'name', 'custom_save', pg_temp.custom(30, 'big deal'));
select pg_temp.stopped('a start day that has gone', 'wrong', 'custom_save', pg_temp.custom(30, 'Late', '{"startsOn": "2026-12-01"}'));
select pg_temp.stopped('a start day that isn''t one', 'wrong', 'custom_save', pg_temp.custom(30, 'Late', '{"startsOn": "soon"}'));
select pg_temp.stopped('features keep their rules', 'needs', 'custom_save', pg_temp.custom(30, 'No pay', '{"features": ["base", "statements"]}'));
select pg_temp.act('custom_save', pg_temp.custom(30, 'Big deal', jsonb_build_object('packageId', (pg_temp.made(30, 'Big deal')).id, 'charged', 'vehicle', 'priceMinor', null)));
select pg_temp.stopped('no price, no move', 'needed', 'company_package', jsonb_build_object('packageId', (pg_temp.made(30, 'Big deal')).id), 30);
select pg_temp.stopped('another company''s draft stays theirs', 'state', 'company_package', jsonb_build_object('packageId', (pg_temp.made(30, 'Big deal')).id), 31);
select pg_temp.act('package_save', jsonb_build_object('packageId', (pg_temp.made(30, 'Big deal')).id, 'name', 'Big deal', 'priceMinor', 90000, 'features', '["base","expenses","maintenance"]'::jsonb, 'bands', '[{"from": 11, "percent": 10}]'::jsonb));
select pg_temp.ok('a plain save can''t put a discount on it', (select v.bands = '[]' and v.price_minor = 90000 from pg_temp.made(30, 'Big deal') k join fleet.package_versions v on v.id = k.current_version_id));

-- Asking.
create function pg_temp.call(n integer, p_more jsonb default '{}') returns jsonb language sql as $$ select public.svc_plan_command(gen_random_uuid(), null, 'Owner', 'contact_sales', pg_temp.org(n), '{"contactName": "Ann Lee", "phone": "+1 (876) 555-0101", "vehicles": 60, "note": "Two branches"}' || p_more) $$;
select pg_temp.eq('[45] Contact sales makes a request', pg_temp.call(30) ->> 'already', 'false');
select pg_temp.eq('[45] twice makes one', pg_temp.call(30) ->> 'already', 'true');
select pg_temp.eq('[45] one in the list', (select count(*) from fleet.plan_requests where organization_id = pg_temp.org(30)), 1::bigint);
select pg_temp.ok('[45] shown as Contact sales, with who to call', (select r ->> 'what' = 'Contact sales' and r ->> 'phone' = '+1 (876) 555-0101' and r ->> 'contactName' = 'Ann Lee' and (r ->> 'vehicles')::int = 60 and r -> 'lines' = '["rideshare"]' from jsonb_array_elements(public.svc_plan_read('requests', null, '{}') -> 'requests') r where r ->> 'company' = 'Line check 30'));
select pg_temp.call(30, '{"phone": "876 555 0199", "note": "The right number"}');
select pg_temp.eq('[45] sent again with the right number: Roam has that one', (select phone || '|' || note from fleet.plan_requests where organization_id = pg_temp.org(30)), '876 555 0199|The right number');
select pg_temp.ok('the phone number is kept on the request only', not exists (select 1 from fleet.plan_commands where data::text like '%555-0101%' or data ? 'contactName'));
select pg_temp.eq('a phone number that isn''t one', pg_temp.says('select pg_temp.call(31, ''{"phone": "call me"}'')'), 'PLAN:wrong');
select pg_temp.eq('no phone number', pg_temp.says('select pg_temp.call(31, ''{"phone": " "}'')'), 'PLAN:needed');
select pg_temp.eq('no vehicles', pg_temp.says('select pg_temp.call(31, ''{"vehicles": null}'')'), 'PLAN:needed');
select pg_temp.eq('it can''t come in through Ask', pg_temp.says(format('select public.svc_plan_command(gen_random_uuid(), null, ''Owner'', ''ask'', %L, ''{"kind": "custom"}'')', pg_temp.org(31))), 'PLAN:wrong');
select pg_temp.act('request_talked', jsonb_build_object('requestId', (select id from fleet.plan_requests where organization_id = pg_temp.org(30))));
select pg_temp.ok('talked to: still in the list, and the owner isn''t told', (select state = 'asked' and talked_by = 'Checker' from fleet.plan_requests where organization_id = pg_temp.org(30)) and position('talked' in lower(public.svc_plan_read('choices', pg_temp.org(30), '{}')::text)) = 0);
do $$ -- the signal dropped and the same press was sent again
declare k uuid := gen_random_uuid(); d jsonb := jsonb_build_object('requestId', (select id from fleet.plan_requests where organization_id = pg_temp.org(30)));
begin
  perform public.svc_plan_command(k, null, 'Checker', 'request_talked', null, d);
  perform pg_temp.eq('the same press sent again gives the same answer', public.svc_plan_command(k, null, 'Checker', 'request_talked', null, d) ->> 'again', 'true');
end $$;

-- Putting them on it. It keeps all they have, so it starts on its own day. One that takes something away waits for a Monday.
do $$ -- one that takes something away waits for the Monday on or after the day picked; one that doesn't starts on the day. Every weekday.
declare n integer; v_day date; v_due date; v_all jsonb := '["base","trip_analytics","driver_analytics","vehicle_analytics","expenses"]'; v_less boolean;
begin
  for n in 5..11 loop foreach v_less in array array[true, false] loop
    begin
      v_day := fleet.plan_today() + n;
      perform pg_temp.act('custom_save', jsonb_build_object('packageId', (pg_temp.made(30, 'Big deal')).id, 'name', 'Big deal', 'priceMinor', 90000, 'features', case when v_less then '["base","expenses"]'::jsonb else v_all end, 'startsOn', v_day));
      v_due := (pg_temp.act('company_package', jsonb_build_object('packageId', (pg_temp.made(30, 'Big deal')).id), 30) ->> 'dueOn')::date;
      raise exception using errcode = 'P0099'; -- undo it: the next day starts clean
    exception when sqlstate 'P0099' then null;
    end;
    perform pg_temp.eq('day ' || n || case when v_less then ', takes something away' else ', takes nothing away' end, v_due, case when v_less then fleet.plan_next_monday(v_day - 1) else v_day end);
  end loop; end loop;
end $$;
select pg_temp.act('custom_save', jsonb_build_object('packageId', (pg_temp.made(30, 'Big deal')).id, 'name', 'Big deal', 'priceMinor', 90000, 'features', '["base","trip_analytics","driver_analytics","vehicle_analytics","expenses","maintenance"]'::jsonb, 'startsOn', fleet.plan_today() + 10));
delete from fleet.company_counts where organization_id = pg_temp.org(30); -- counted before its vehicles were in
select pg_temp.eq('looking first changes nothing', (pg_temp.act('company_package', jsonb_build_object('packageId', (pg_temp.made(30, 'Big deal')).id, 'preview', true), 30) -> 'then' ->> 'totalMinor')::bigint, 1080000::bigint);
select pg_temp.eq('still a draft', (pg_temp.made(30, 'Big deal')).state, 'draft');
select pg_temp.ok('it says the day, and what they gain then', (select (a ->> 'dueOn')::date = fleet.plan_today() + 10 and a -> 'gains' @> '[{"key": "maintenance"}]' from pg_temp.act('company_package', jsonb_build_object('packageId', (pg_temp.made(30, 'Big deal')).id), 30) a));
select pg_temp.ok('the request is answered, and the package is live for them only', (select state = 'added' from fleet.plan_requests where organization_id = pg_temp.org(30)) and (pg_temp.made(30, 'Big deal')).state = 'live' and not exists (select 1 from fleet.plan_offered(pg_temp.org(31)) k where k.level = 'custom'));
select pg_temp.ok('the note never reaches the company', position('Called them' in public.svc_plan_read('choices', pg_temp.org(30), '{}')::text) = 0);
select pg_temp.stopped('the day is fixed once they are set to start', 'state', 'custom_save', jsonb_build_object('packageId', (pg_temp.made(30, 'Big deal')).id, 'name', 'Big deal', 'priceMinor', 90000, 'features', '["base","trip_analytics","driver_analytics","vehicle_analytics","expenses","maintenance"]'::jsonb, 'startsOn', fleet.plan_today() + 20));
select pg_temp.eq('the packages page says the day', (select (k ->> 'comingOn')::date from jsonb_array_elements(public.svc_plan_read('packages', null, '{}') -> 'packages') k where k ->> 'name' = 'Big deal'), fleet.plan_today() + 10);
-- Changed before its day: they start on what it is then, price and all.
select pg_temp.ok('a new price before they start is theirs', (select a -> 'companies' -> 0 ->> 'name' is not null and (a -> 'companies' -> 0 ->> 'starting')::boolean and (a -> 'companies' -> 0 ->> 'dueOn')::date = fleet.plan_today() + 10
  from pg_temp.act('custom_save', jsonb_build_object('packageId', (pg_temp.made(30, 'Big deal')).id, 'name', 'Big deal', 'priceMinor', 95000, 'readsPerDriver', 300, 'features', '["base","trip_analytics","driver_analytics","vehicle_analytics","expenses","maintenance"]'::jsonb)) a));
select pg_temp.stopped('but not without a price', 'needed', 'custom_save', jsonb_build_object('packageId', (pg_temp.made(30, 'Big deal')).id, 'name', 'Big deal', 'priceMinor', null, 'features', '["base","trip_analytics","driver_analytics","vehicle_analytics","expenses","maintenance"]'::jsonb));
select pg_temp.stopped('and it can''t be retired while they are set to start', 'coming', 'package_retire', jsonb_build_object('packageId', (pg_temp.made(30, 'Big deal')).id));
select fleet.plan_hourly(fleet.plan_today() + 9);
select pg_temp.eq('not a day early', (select level from fleet.company_plans where id = pg_temp.plan(30)), 'starter');
select fleet.plan_hourly(fleet.plan_today() + 10);
select pg_temp.eq('on its day, whatever weekday', (select level from fleet.company_plans where id = pg_temp.plan(30)), 'custom');
select pg_temp.eq('12 vehicles, one price', pg_temp.total(30), 1140000::bigint);
select pg_temp.act('custom_save', jsonb_build_object('packageId', (pg_temp.made(30, 'Big deal')).id, 'name', 'Big deal', 'priceMinor', 95000, 'readsPerDriver', 400, 'readsMin', 900, 'features', '["base","trip_analytics","driver_analytics","vehicle_analytics","expenses","maintenance"]'::jsonb));
select pg_temp.eq('new photo reads on a custom package are its company''s', (select l.reads_per_driver || '|' || l.reads_min from fleet.company_plan_lines l where l.plan_id = pg_temp.plan(30)), '400|900');
insert into fleet.plan_requests (organization_id, kind, state, asked_by_name, contact_name, phone, vehicles, lines, answer, answered_at, asked_at) values (pg_temp.org(30), 'custom', 'declined', 'Owner', 'Ann Lee', '876 555 0101', 60, '{rideshare}', 'No', now() - interval '2 days', now() + interval '1 minute');
select pg_temp.ok('an old no isn''t shown once they are on a custom package', not exists (select 1 from jsonb_array_elements(public.svc_plan_read('mine', pg_temp.org(30), '{}') -> 'requests') r where r ->> 'state' = 'declined'));
select pg_temp.stopped('how it is charged is fixed once they can see it', 'state', 'custom_save', jsonb_build_object('packageId', (pg_temp.made(30, 'Big deal')).id, 'name', 'Big deal', 'charged', 'flat', 'features', '["base","expenses"]'::jsonb));
-- One that takes something away waits for the Monday on or after its day.
select pg_temp.act('custom_save', pg_temp.custom(31, 'Small', jsonb_build_object('startsOn', pg_temp.monday() + 1)));
select pg_temp.eq('a loss waits for the Monday after the day', (pg_temp.act('company_package', jsonb_build_object('packageId', (pg_temp.made(31, 'Small')).id), 31) ->> 'dueOn')::date, pg_temp.monday() + 7);
select fleet.plan_hourly(pg_temp.monday());
select pg_temp.eq('not on the Monday before', (select level from fleet.company_plans where id = pg_temp.plan(31)), 'complete');
select fleet.plan_hourly(pg_temp.monday() + 7);
select pg_temp.ok('then it happens, at one amount a month', (select level = 'custom' from fleet.company_plans where id = pg_temp.plan(31)) and pg_temp.total(31) = 8500000);
-- What a package would come to, for their own vehicles.
select pg_temp.ok('the owner''s page adds up the steps too', (select bool_and((p ->> 'comesToMinor')::bigint = case p ->> 'name' when 'Starter' then 708000 else 2242000 end) from jsonb_array_elements(public.svc_plan_read('choices', pg_temp.org(30), '{}') -> 'packages') p where p ->> 'name' in ('Starter', 'Complete'))); -- Standard was left without steps further up
select pg_temp.ok('with two services one package has no sum of its own', (select bool_and(p -> 'comesToMinor' = 'null') from jsonb_array_elements(public.svc_plan_read('choices', pg_temp.org(32), '{}') -> 'packages') p));
rollback to savepoint custom;

-- ── Left alone ──────────────────────────────────────────────────────────────────────────────────
insert into public.organizations (id, name, business_type, service_lines, owner_id, product_line, created_at) values (pg_temp.org(10), 'Line check 10', 'rideshare', '{rideshare,rush_delivery}', 'fc000000-0000-4000-8000-0000000000f1', 'fleet', '2026-01-01'), (pg_temp.org(11), 'Line check 11', 'rideshare', '{}', 'fc000000-0000-4000-8000-0000000000f1', 'enterprise', '2026-01-01');
select pg_temp.stopped('[52] a Delivery company can''t go on a line package', 'wrong', 'company_package', '{"level": "starter"}', 10);
select pg_temp.ok('[52] is offered none', not exists (select 1 from fleet.plan_offered(pg_temp.org(10))) and public.svc_plan_read('company', pg_temp.org(10), '{}') -> 'levels' = '[]'::jsonb);
select pg_temp.eq('[52] and its services still change as they did', public.svc_plan_set_lines(pg_temp.org(10), '{rental,rideshare}', '{"x": true}', 'Checker') - 'dueOn', '{"serviceLines": ["rideshare", "rental"], "businessType": "rideshare", "enabledModules": {"x": true}}'::jsonb);
select pg_temp.ok('[52] an Enterprise company has no plan', not exists (select 1 from fleet.company_plans where organization_id = pg_temp.org(11)) and fleet.plan_on(pg_temp.org(11), 'fuel'));
select pg_temp.eq('[52] and no services but its own', pg_temp.says(format('select public.svc_plan_set_lines(%L, ''{}'', null, ''Checker'')', pg_temp.org(11))), 'PLAN:wrong');

-- ── The database itself ─────────────────────────────────────────────────────────────────────────
set constraints all immediate;
select pg_temp.ok('every plan is whole at the end of a step', true);
select pg_temp.eq('[7] no function names a removed column or table', (select string_agg(n.nspname || '.' || p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('fleet', 'public', 'private', 'recon')
  and (p.prosrc ~ '\m(staff_only|is_start|company_month_counts|plan_count_now)\M' or (p.prosrc ~ 'company_plans' and p.prosrc !~ 'company_plan_lines' and p.prosrc ~ '\m(version_id|price_minor|min_charge_minor|next_price_on)\M' and p.proname not in ('plan_do_feature', 'plan_line_right', 'plan_company_facts', 'plan_total_of', 'plan_bill_lines', 'plan_read_choices')))), null);
select pg_temp.eq('[7] none of it can be called or read with a customer''s sign-in', (select string_agg(x, ', ') from (
  select p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where ((n.nspname = 'fleet' and p.proname like 'plan\_%' and p.proname <> 'plan_door') or p.proname like 'svc\_plan\_%') and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
  union all select t from unnest(array['fleet.packages', 'fleet.company_plans', 'fleet.company_plan_lines', 'fleet.company_counts', 'fleet.company_count_vehicles']) t where has_table_privilege('authenticated', t, 'select') or has_table_privilege('anon', t, 'select')) q (x)), null);
rollback;
