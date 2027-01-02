-- Fleet packages: the rules, checked in the database. Changes nothing (ends with rollback).
-- Numbers in brackets are the done tests in docs/plans/fleet-packages.md section 12.
-- Run: psql -v ON_ERROR_STOP=1 -f supabase/tests/fleet_packages_checks.sql
begin;
set local timezone = 'UTC';
create function pg_temp.ok(p_what text, p_true boolean) returns void language plpgsql as $$
begin if p_true is distinct from true then raise exception 'FAILED: %', p_what; end if; raise notice 'ok: %', p_what; end $$;
create function pg_temp.eq(p_what text, p_got anycompatible, p_want anycompatible) returns void language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; raise notice 'ok: %', p_what; end $$;
create function pg_temp.org(n integer) returns uuid language sql as $$ select ('fa000000-0000-4000-8000-00000000000' || n)::uuid $$;
create function pg_temp.stamp(n integer) returns text language sql as $$ select id || ':' || row_version from fleet.company_plans where organization_id = pg_temp.org(n) and state = 'current' $$;
create function pg_temp.act(p_action text, p_data jsonb default '{}', n integer default null, p_key uuid default gen_random_uuid()) returns jsonb language sql as $$
  select public.svc_plan_command(p_key, null, 'Checker', p_action, case when n is null then null else pg_temp.org(n) end, case when p_action like 'company\_%' then jsonb_build_object('stamp', pg_temp.stamp(n)) || p_data else p_data end) $$;
create function pg_temp.stopped(p_what text, p_code text, p_action text, p_data jsonb default '{}', n integer default null) returns void language plpgsql as $$
declare v_say text;
begin
  begin perform pg_temp.act(p_action, p_data, n);
  exception when others then
    get stacked diagnostics v_say = pg_exception_detail;
    if sqlerrm <> 'PLAN:' || p_code then raise exception 'FAILED: % (stopped by % "%", want %)', p_what, sqlerrm, v_say, p_code; end if;
    raise notice 'ok: % ("%")', p_what, v_say; return;
  end;
  raise exception 'FAILED: % (was allowed)', p_what;
end $$;
create function pg_temp.st(n integer, p_feature text) returns text language sql as $$ select state from fleet.plan_features(pg_temp.org(n)) where key = p_feature $$;
create function pg_temp.copied(n integer, p_feature text, p_what text default 'state') returns text language sql as $$ select states -> p_feature ->> p_what from fleet.company_feature_copy where organization_id = pg_temp.org(n) $$;
create function pg_temp.pack(p_name text) returns uuid language sql as $$ select id from fleet.packages where case p_name when 'Everything' then level = 'staff' else name = p_name and service_line = 'rideshare' end $$;
create function pg_temp.save(p_name text, p_data jsonb) returns jsonb language sql as $$ select jsonb_build_object('packageId', pg_temp.pack(p_name), 'name', p_name) || p_data $$;
create function pg_temp.monday() returns date language sql as $$ select fleet.plan_next_monday(fleet.plan_today()) $$;
create function pg_temp.week(n integer, p_driver text, p_weeks_ago integer, p_closed boolean, p_settled text, p_amount numeric) returns void language sql as $$
  insert into ledger.driver_financial_periods (organization_id, driver_id, period_anchor, period_end, status, closed_at, settlement_status, settlement_amount, fuel_status, toll_status)
  values (pg_temp.org(n), p_driver, pg_temp.monday() - 7 * p_weeks_ago, pg_temp.monday() - 7 * p_weeks_ago + 6, case when p_closed then 'closed' else 'open' end, case when p_closed then now() end, p_settled, p_amount, case when p_closed then 'finalized' else 'pending' end, case when p_closed then 'reconciled' else 'in_progress' end) $$;

insert into auth.users (id, email) values ('fa000000-0000-4000-8000-0000000000f1', 'plan-check@local.test');
-- Every company made from here on gets a plan by itself.
insert into public.organizations (id, name, business_type, service_lines, owner_id, product_line, created_at)
select pg_temp.org(n), 'Plan check ' || n, 'rideshare', case when n = 8 then '{rental}'::text[] else '{rideshare}'::text[] end, 'fa000000-0000-4000-8000-0000000000f1', case when n = 9 then 'enterprise' else 'fleet' end, '2026-01-01' from generate_series(1, 9) n;

-- ── Day one ─────────────────────────────────────────────────────────────────────────────────────
select pg_temp.eq('[1] everyone has every feature except Rental, which follows its service', (select count(*) from fleet.company_feature_copy c, jsonb_each(c.states) s join fleet.product_features f on f.key = s.key where s.value ->> 'state' <> 'on' and s.value ->> 'why' <> 'service'), 0::bigint);
select pg_temp.eq('[44] every Fleet company has one plan', (select count(*) from public.organizations o where o.product_line = 'fleet' and not o.is_external and not exists (select 1 from fleet.company_plans p where p.organization_id = o.id and p.state = 'current')), 0::bigint);
select pg_temp.ok('[51] an Enterprise company has no plan and nothing is refused', (select count(*) from fleet.plan_features(pg_temp.org(9))) = 0 and fleet.plan_on(pg_temp.org(9), 'fuel') and not exists (select 1 from fleet.company_plans where organization_id = pg_temp.org(9)));
select pg_temp.eq('28 features', (select count(*) from fleet.plan_features(pg_temp.org(1))), 28::bigint);

-- ── Packages ────────────────────────────────────────────────────────────────────────────────────
select pg_temp.stopped('[4] Driver pay without Tolls', 'needs', 'package_save', pg_temp.save('Standard', '{"features": ["fuel", "driver_pay"]}'));
select pg_temp.stopped('[47] Statements without Driver pay', 'needs', 'package_save', pg_temp.save('Standard', '{"features": ["expenses", "bank_cards", "statements"]}'));
select pg_temp.stopped('a part without its feature', 'needs', 'package_save', pg_temp.save('Standard', '{"features": ["fuel_analytics"]}'));
select pg_temp.stopped('the same name twice in one service', 'name', 'package_save', pg_temp.save('Standard', '{"name": "starter", "features": []}'));
select pg_temp.stopped('a price of half a cent', 'wrong', 'package_save', pg_temp.save('Standard', '{"features": [], "priceMinor": 10.5}'));
select pg_temp.stopped('a company on a draft', 'state', 'company_package', jsonb_build_object('packageId', pg_temp.pack('Starter')), 1);
savepoint blank;
select pg_temp.act('package_save', pg_temp.save('Starter', '{"features": ["expenses"], "priceMinor": 0}'));
select pg_temp.ok('[5] 0 is free and kept as 0, blank stays blank', (select v.price_minor = 0 and v.min_charge_minor is null from fleet.packages p join fleet.package_versions v on v.id = p.current_version_id where p.id = pg_temp.pack('Starter')));
rollback to savepoint blank;
select pg_temp.stopped('[43] an old number', 'changed', 'package_save', pg_temp.save('Starter', '{"version": 9, "features": []}'));
do $$ declare k uuid := gen_random_uuid(); b jsonb; n integer := (select row_version from fleet.packages where id = pg_temp.pack('Complete')); d jsonb := pg_temp.save('Complete', jsonb_build_object('priceMinor', 190000, 'minChargeMinor', 950000, 'readsPerDriver', 300,
    'features', (select jsonb_agg(x.feature_key) from fleet.package_version_features x join fleet.packages p on p.current_version_id = x.version_id where p.id = pg_temp.pack('Complete')))); begin
  perform pg_temp.act('package_save', d, null, k); b := pg_temp.act('package_save', d, null, k);
  perform pg_temp.ok('[43] the same send twice is done once', (b ->> 'again')::boolean and (select row_version from fleet.packages where id = pg_temp.pack('Complete')) = n + 1);
end $$;
select pg_temp.stopped('each service has exactly three: no new one', 'state', 'package_save', '{"name": "Mine", "features": []}');
select pg_temp.stopped('and none is deleted', 'everything', 'package_delete', jsonb_build_object('packageId', pg_temp.pack('Starter')));
select pg_temp.act('package_live', jsonb_build_object('packageId', id)) from fleet.packages where state = 'draft';
select pg_temp.stopped('the staff package can''t be retired', 'everything', 'package_retire', jsonb_build_object('packageId', pg_temp.pack('Everything')));
insert into public.organizations (id, name, business_type, service_lines, owner_id, product_line) values ('fa000000-0000-4000-8000-0000000000a1', 'Plan check new', 'rideshare', '{rideshare}', 'fa000000-0000-4000-8000-0000000000f1', 'fleet');
select pg_temp.ok('[2] a new company starts on the staff package, free only until Roam says otherwise', (select c.level = 'staff' and not c.keep_free from fleet.company_plans c where c.organization_id = 'fa000000-0000-4000-8000-0000000000a1'));
do $$ begin
  update fleet.package_versions set price_minor = 5 where live_at is not null; raise exception 'FAILED: a live version was changed';
exception when others then if sqlerrm <> 'PLAN:locked' then raise; end if; raise notice 'ok: a live version never changes'; end $$;

-- ── Preview changes nothing ─────────────────────────────────────────────────────────────────────
select pg_temp.eq('a preview names what goes', jsonb_array_length(pg_temp.act('company_package', jsonb_build_object('packageId', pg_temp.pack('Starter'), 'preview', true), 1) -> 'losses') > 10, true);
select pg_temp.ok('a preview leaves nothing behind', not exists (select 1 from fleet.company_feature_changes where organization_id = pg_temp.org(1)) and (select count(*) from fleet.company_plans where organization_id = pg_temp.org(1)) = 1);

-- ── Moving down ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.week(1, 'd1', 1, false, 'pending', 0);
update fleet.company_plan_lines set price_minor = 99900 where plan_id in (select id from fleet.company_plans where organization_id = pg_temp.org(1));
insert into fleet.fuel_entries (id, organization_id, legacy_kv_id, date) values ('plan-check-fill', pg_temp.org(1)::text, 'plan-check-fill', current_date);
select pg_temp.act('company_package', jsonb_build_object('packageId', pg_temp.pack('Starter'), 'priceMinor', 50000, 'why', 'First customer'), 1);
select pg_temp.ok('[14, 39] with a week open, all still works', pg_temp.st(1, 'fuel') = 'on' and pg_temp.st(1, 'driver_pay') = 'on' and pg_temp.copied(1, 'fuel') = 'on');
select fleet.plan_hourly(pg_temp.monday() - 1);
select fleet.plan_hourly(pg_temp.monday());
select pg_temp.ok('[14] on the Monday it still waits for the week', pg_temp.st(1, 'fuel') = 'on');
select pg_temp.eq('[41] the old price shows while it waits', (public.svc_plan_read('company', pg_temp.org(1), '{}') -> 'lines' -> 0 ->> 'priceMinor')::bigint, 99900::bigint);
update ledger.driver_financial_periods set status = 'closed', closed_at = now(), settlement_status = 'driver_owes', settlement_amount = -500 where organization_id = pg_temp.org(1);
select fleet.plan_hourly(pg_temp.monday());
select pg_temp.ok('[42] a driver still owes: it waits', pg_temp.st(1, 'fuel') = 'on');
update ledger.driver_financial_periods set settlement_status = 'settled', settlement_amount = -500, cash_still_held = 900 where organization_id = pg_temp.org(1);
select fleet.plan_hourly(pg_temp.monday() + 1);
select pg_temp.ok('a Tuesday never moves anyone', pg_temp.st(1, 'fuel') = 'on');
select fleet.plan_hourly(pg_temp.monday());
select pg_temp.ok('[42] settled, with cash kept as pay: it moves', pg_temp.st(1, 'driver_pay') <> 'on' and pg_temp.st(1, 'tolls') = 'off');
select pg_temp.ok('[15] old fills can be seen', pg_temp.st(1, 'fuel') = 'view' and pg_temp.copied(1, 'fuel') = 'view' and pg_temp.copied(1, 'tolls') = 'off');
select pg_temp.eq('[41] the new price came with it', (public.svc_plan_read('company', pg_temp.org(1), '{}') -> 'lines' -> 0 ->> 'priceMinor')::bigint, 50000::bigint);
select pg_temp.act('company_package', jsonb_build_object('packageId', pg_temp.pack('Complete')), 1);
select pg_temp.ok('[13, 16] moving up starts at once', pg_temp.st(1, 'fuel') = 'on' and pg_temp.st(1, 'statements') = 'on');
select pg_temp.ok('the old week is untouched', (select settlement_amount = -500 and cash_still_held = 900 from ledger.driver_financial_periods where organization_id = pg_temp.org(1)));

select pg_temp.week(2, 'd2', 2, true, 'company_owes', 700);
select pg_temp.act('company_package', jsonb_build_object('packageId', pg_temp.pack('Starter')), 2);
select fleet.plan_hourly(pg_temp.monday());
select pg_temp.ok('[55] only the company owes: it moves, and that week stays payable', pg_temp.st(2, 'driver_pay') = 'view' and jsonb_array_length(public.svc_plan_read('company', pg_temp.org(2), '{}') -> 'oldWeeks') = 1);

-- ── One company's own changes ───────────────────────────────────────────────────────────────────
select pg_temp.act('company_add', '{"feature": "statements", "how": "extra"}', 2);
select pg_temp.ok('[47] what it needs comes with it', pg_temp.st(2, 'statements') = 'on' and pg_temp.st(2, 'driver_pay') = 'on' and (select count(*) from fleet.company_plan_features where organization_id = pg_temp.org(2) and ended_at is null) = 5);
select pg_temp.stopped('added twice', 'has', 'company_add', '{"feature": "statements"}', 2);
select pg_temp.stopped('free needs a reason', 'needed', 'company_add', '{"feature": "inventory", "how": "free"}', 2);
select pg_temp.act('company_off', '{"feature": "find_parts", "why": "Not using it"}', 3);
select fleet.plan_hourly(pg_temp.monday());
select pg_temp.ok('[48] one part off, the rest of Maintenance on', pg_temp.st(3, 'find_parts') = 'off' and pg_temp.st(3, 'maintenance') = 'on' and pg_temp.st(3, 'service_papers') = 'on');
select pg_temp.act('company_off', '{"feature": "tolls", "why": "Trouble"}', 3);
select pg_temp.ok('[40] turn off waits, and names Driver pay too', pg_temp.st(3, 'tolls') = 'on' and (select array_agg(key order by key) from fleet.plan_losing(pg_temp.org(3)) where key in ('tolls', 'driver_pay', 'statements')) = array['driver_pay', 'statements', 'tolls']);
select pg_temp.week(3, 'd3', 2, false, 'pending', 0);
select fleet.plan_hourly(pg_temp.monday());
select pg_temp.ok('[40] and waits for the open week', pg_temp.st(3, 'tolls') = 'on');
delete from ledger.driver_financial_periods where organization_id = pg_temp.org(3);
select fleet.plan_hourly(pg_temp.monday());
select pg_temp.ok('[18] turned off beats the package, and takes Driver pay', pg_temp.st(3, 'tolls') = 'off' and pg_temp.st(3, 'driver_pay') = 'off' and (select why from fleet.plan_features(pg_temp.org(3)) where key = 'tolls') = 'turned_off');
select pg_temp.act('company_on', '{"feature": "tolls"}', 3);
select pg_temp.ok('turned back on', pg_temp.st(3, 'tolls') = 'on' and pg_temp.st(3, 'driver_pay') = 'on');
do $$ declare s text := pg_temp.stamp(3); begin
  perform pg_temp.act('company_reads', '{"reads": 10}', 3);
  perform pg_temp.stopped('two staff at once: the second is refused', 'changed', 'company_reads', jsonb_build_object('reads', 20, 'stamp', s), 3);
end $$;

-- ── Keeping something through a move ───────────────────────────────────────────────────────────
-- Standard at J$1,000 a car, one car.
delete from fleet.company_counts where organization_id = pg_temp.org(7);
insert into fleet.vehicles (id, organization_id, legacy_kv_id, license_plate, created_at) values ('plan_one', pg_temp.org(7)::text, 'plan_one', 'PLANONE', '2026-02-01');
select pg_temp.act('company_package', jsonb_build_object('packageId', pg_temp.pack('Standard'), 'priceMinor', 100000, 'minChargeMinor', 0, 'why', 'Check'), 7); select fleet.plan_hourly(pg_temp.monday());
select pg_temp.act('company_package', jsonb_build_object('packageId', pg_temp.pack('Starter'), 'priceMinor', 0, 'minChargeMinor', 0, 'why', 'Check'), 7);
select pg_temp.ok('kept through the move: what it needs is named', (select f -> 'needs' ?& array['fuel', 'tolls', 'driver_pay'] from jsonb_array_elements(public.svc_plan_read('company', pg_temp.org(7), '{}') -> 'features') f where f ->> 'key' = 'driver_pay'));
select pg_temp.act('company_add', '{"feature": "driver_pay", "how": "extra", "priceMinor": 30000, "prices": {"fuel": 20000, "tolls": 10000}}', 7);
select pg_temp.ok('not charged twice while the package still has it', (fleet.plan_total(pg_temp.org(7)) ->> 'totalMinor')::bigint = 100000 and jsonb_array_length(fleet.plan_total(pg_temp.org(7)) -> 'extras') = 0 and jsonb_array_length(fleet.plan_total(pg_temp.org(7)) -> 'later') = 3);
savepoint before_cancel;
select pg_temp.act('company_cancel', jsonb_build_object('changeId', (select id from fleet.company_feature_changes where organization_id = pg_temp.org(7) and state = 'waiting' and kind = 'package')), 7);
select pg_temp.ok('the move is cancelled: the extras go, the package has them', not exists (select 1 from fleet.company_plan_features where organization_id = pg_temp.org(7) and ended_at is null) and pg_temp.st(7, 'driver_pay') = 'on');
rollback to savepoint before_cancel;
select fleet.plan_hourly(pg_temp.monday());
select pg_temp.ok('after the move it still works, with what it needs', pg_temp.st(7, 'driver_pay') = 'on' and pg_temp.st(7, 'fuel') = 'on' and pg_temp.st(7, 'tolls') = 'on' and pg_temp.st(7, 'maintenance') = 'off');
select pg_temp.eq('and is charged from then', (fleet.plan_total(pg_temp.org(7)) ->> 'totalMinor')::bigint, 60000::bigint);

-- ── A free feature ends, with a move already waiting ────────────────────────────────────────────
select pg_temp.act('company_package', jsonb_build_object('packageId', pg_temp.pack('Starter')), 4); select fleet.plan_hourly(pg_temp.monday());
select pg_temp.act('company_add', jsonb_build_object('feature', 'tolls', 'how', 'free', 'why', 'Trial', 'endsOn', pg_temp.monday() + 21), 4);
select pg_temp.act('company_add', '{"feature": "inventory", "how": "extra", "priceMinor": 100000}', 4);
select pg_temp.ok('a free feature works until its day', pg_temp.st(4, 'tolls') = 'on' and (select due_on from fleet.company_feature_changes where organization_id = pg_temp.org(4) and state = 'waiting') = pg_temp.monday() + 21);
select fleet.plan_hourly(pg_temp.monday() + 14); select pg_temp.ok('[17] not before', pg_temp.st(4, 'tolls') = 'on');
select fleet.plan_hourly(pg_temp.monday() + 21); select pg_temp.ok('[17] and ends on it', pg_temp.st(4, 'tolls') = 'off');
select pg_temp.act('company_add', jsonb_build_object('feature', 'tolls', 'how', 'free', 'why', 'Trial', 'endsOn', pg_temp.monday() + 21), 4);
select pg_temp.act('company_off', '{"feature": "tolls", "why": "Trouble"}', 4);
select pg_temp.ok('[58] two reasons, the earlier day', (select due_on = pg_temp.monday() and jsonb_array_length(whys) = 2 from fleet.plan_losing(pg_temp.org(4)) where key = 'tolls'));
select pg_temp.act('company_cancel', jsonb_build_object('changeId', (select id from fleet.company_feature_changes where organization_id = pg_temp.org(4) and state = 'waiting' and kind = 'turn_off')), 4);
select pg_temp.ok('[58] one cancelled, the other stays', (select due_on = pg_temp.monday() + 21 from fleet.plan_losing(pg_temp.org(4)) where key = 'tolls'));

-- ── Changing a live package ─────────────────────────────────────────────────────────────────────
select pg_temp.act('company_package', jsonb_build_object('packageId', pg_temp.pack('Standard')), n) from unnest(array[5, 6]) n; select fleet.plan_hourly(pg_temp.monday());
select pg_temp.week(5, 'd5', 1, false, 'pending', 0);
do $$ declare v jsonb; f jsonb := (select jsonb_agg(x.feature_key) from fleet.packages p join fleet.package_version_features x on x.version_id = p.current_version_id where p.id = pg_temp.pack('Standard')); begin
  v := pg_temp.act('package_save', jsonb_build_object('packageId', pg_temp.pack('Standard'), 'name', 'Standard', 'priceMinor', 300000, 'preview', true, 'features', f - 'expenses' || '["inventory", "driver_car_kit"]'));
  perform pg_temp.ok('[6] the right companies are listed first', (select array_agg(x ->> 'name' order by x ->> 'name') from jsonb_array_elements(v -> 'companies') x) = array['Plan check 5', 'Plan check 6']);
  perform pg_temp.act('package_save', jsonb_build_object('packageId', pg_temp.pack('Standard'), 'name', 'Standard', 'priceMinor', 300000, 'features', f - 'expenses' || '["inventory", "driver_car_kit"]'));
  perform pg_temp.ok('[39] what is added starts now, what goes waits', pg_temp.st(5, 'inventory') = 'on' and pg_temp.st(5, 'expenses') = 'on');
  perform pg_temp.ok('[7] a new price leaves them alone', (select l.price_minor = 120000 from fleet.company_plans c join fleet.company_plan_lines l on l.plan_id = c.id where c.organization_id = pg_temp.org(5) and c.state = 'current'));
  perform pg_temp.act('package_save', jsonb_build_object('packageId', pg_temp.pack('Standard'), 'name', 'Standard', 'priceMinor', 300000, 'features', f, 'alsoExisting', true, 'fromMonth', to_char(fleet.plan_today() + 40, 'YYYY-MM')));
  perform pg_temp.ok('put back before Monday: nothing is lost', not exists (select 1 from fleet.plan_losing(pg_temp.org(5))) and pg_temp.st(5, 'expenses') = 'on');
end $$;
select fleet.plan_hourly(pg_temp.monday());
select fleet.plan_hourly(date_trunc('month', fleet.plan_today() + 40)::date);
select pg_temp.ok('[7] with the tick, they pay it from that month', (select l.price_minor = 300000 from fleet.company_plans c join fleet.company_plan_lines l on l.plan_id = c.id where c.organization_id = pg_temp.org(5) and c.state = 'current'));
select pg_temp.act('package_retire', jsonb_build_object('packageId', pg_temp.pack('Complete')));
select pg_temp.stopped('[8] a retired package can''t be given', 'state', 'company_package', jsonb_build_object('packageId', pg_temp.pack('Complete')), 5);
select pg_temp.act('package_live', jsonb_build_object('packageId', pg_temp.pack('Complete')));
select pg_temp.ok('and can be put back', (select state = 'live' from fleet.packages where id = pg_temp.pack('Complete')));

-- ── Everyone ────────────────────────────────────────────────────────────────────────────────────
select pg_temp.stopped('[21] Base can''t be paused', 'base', 'feature_pause', '{"feature": "base", "why": "x"}');
select pg_temp.stopped('[21] or taken away', 'base', 'feature_take_away', '{"feature": "base", "why": "x"}');
select pg_temp.stopped('a pause needs a reason', 'needed', 'feature_pause', '{"feature": "fuel"}');
select pg_temp.act('feature_pause', '{"feature": "fuel", "why": "Reading is wrong"}');
select pg_temp.ok('[57] paused is in the stored copy, and still counts as on', pg_temp.copied(6, 'fuel', 'paused')::boolean and pg_temp.copied(6, 'fuel') = 'on' and pg_temp.st(6, 'driver_pay') = 'on' and pg_temp.copied(6, 'fuel_analytics', 'paused')::boolean);
select pg_temp.ok('[20] its automatic work stops', not fleet.plan_job_on(pg_temp.org(6), 'fuel') and fleet.plan_job_on(pg_temp.org(6), 'tolls'));
select pg_temp.act('feature_resume', '{"feature": "fuel"}');
select pg_temp.ok('[20] and starts again', fleet.plan_job_on(pg_temp.org(6), 'fuel'));
select pg_temp.act('feature_take_away', '{"feature": "fuel", "why": "For good"}');
select pg_temp.ok('[40] taken away: everyone keeps it until their day', pg_temp.st(5, 'fuel') = 'on' and pg_temp.st(6, 'fuel') = 'on' and pg_temp.st(2, 'fuel') = 'on');
select fleet.plan_hourly(pg_temp.monday());
select pg_temp.ok('[40] the one with an open week keeps it, the other loses it with Driver pay', pg_temp.st(5, 'fuel') = 'on' and pg_temp.st(6, 'fuel') = 'off' and pg_temp.st(6, 'driver_pay') = 'off');
select pg_temp.stopped('can''t be given while taken away', 'taken_away', 'company_add', '{"feature": "gas_card_updates"}', 6);
select pg_temp.act('feature_bring_back', '{"feature": "fuel"}');
select pg_temp.ok('brought back', pg_temp.st(6, 'fuel') = 'on' and pg_temp.st(6, 'driver_pay') = 'on' and not exists (select 1 from fleet.company_feature_changes where kind = 'take_away' and state = 'waiting'));

-- ── Money ───────────────────────────────────────────────────────────────────────────────────────
-- 3 cars, one of them gone: 2 x J$1,500 = J$3,000, so the smallest charge of J$5,000 wins. Inventory J$1,000 x 2, Tracking J$700 x 1 tracked car. J$7,700.
insert into fleet.vehicles (id, organization_id, legacy_kv_id, license_plate, created_at, left_fleet_on, gps_tracker_id) select 'plan_' || n, pg_temp.org(4)::text, 'plan_' || n, 'PLAN' || n, '2026-02-01', case when n = 3 then date '2026-03-01' end, case when n <> 2 then '99990000000000' || n end from generate_series(1, 3) n;
delete from fleet.company_counts where organization_id = pg_temp.org(4);
update fleet.company_plan_lines set price_minor = 150000, min_charge_minor = 500000 where plan_id = (select id from fleet.company_plans where organization_id = pg_temp.org(4) and state = 'current');
select pg_temp.act('company_add', '{"feature": "tracking", "how": "extra", "priceMinor": 70000}', 4);
select pg_temp.eq('[19, 49] the hand-worked total', (fleet.plan_total(pg_temp.org(4)) ->> 'totalMinor')::bigint, 770000::bigint);
select pg_temp.ok('no package price, no total', fleet.plan_total(pg_temp.org(3)) ->> 'totalMinor' is null);
select fleet.plan_hourly(fleet.plan_today());
update fleet.vehicles set left_fleet_on = current_date where id = 'plan_1';
select pg_temp.eq('[49] a car leaving lowers the count next month, not this one', (fleet.plan_total(pg_temp.org(4)) ->> 'cars')::integer, 2);

-- ── Photo reads ─────────────────────────────────────────────────────────────────────────────────
do $$ declare a integer := private.ai_month_limit('company', pg_temp.org(6)::text, '2026-12'); b integer := private.ai_month_limit('company', pg_temp.org(5)::text, '2026-12'); begin
  perform pg_temp.act('company_reads', '{"reads": 250, "priceMinor": 20000}', 6);
  perform pg_temp.ok('[32] exactly that many more, and nobody else', private.ai_month_limit('company', pg_temp.org(6)::text, '2026-12') = a + 250 and private.ai_month_limit('company', pg_temp.org(5)::text, '2026-12') = b);
end $$;

-- ── Rental ──────────────────────────────────────────────────────────────────────────────────────
select pg_temp.stopped('a Rideshare package for a company that only rents out', 'wrong', 'company_package', jsonb_build_object('packageId', pg_temp.pack('Starter')), 8);
select pg_temp.act('company_package', '{"level": "complete"}', 8); select fleet.plan_hourly(pg_temp.monday());
select pg_temp.ok('[61] a rental-only company has Statements without Driver pay', pg_temp.st(8, 'rental') = 'on' and pg_temp.st(8, 'statements') = 'on' and pg_temp.st(8, 'driver_pay') = 'off');
select pg_temp.ok('[59] Bank & Cards without Driver pay has no Driver transfer check', pg_temp.st(8, 'bank_cards') = 'on' and pg_temp.st(8, 'driver_transfer_check') = 'off');
select pg_temp.ok('GPS km needs Fuel', pg_temp.st(4, 'tracking') = 'on' and pg_temp.st(4, 'gps_km') = 'off');

-- ── Asking ──────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('ask', '{"kind": "feature", "feature": "maintenance", "note": "We have 6 cars"}', 4); select pg_temp.act('ask', '{"kind": "feature", "feature": "maintenance"}', 4);
select pg_temp.eq('[30] asking twice is one request', (select count(*) from fleet.plan_requests where organization_id = pg_temp.org(4)), 1::bigint);
select pg_temp.stopped('saying no needs a reason', 'needed', 'request_no', jsonb_build_object('requestId', (select id from fleet.plan_requests where organization_id = pg_temp.org(4))));
select pg_temp.act('request_no', jsonb_build_object('requestId', (select id from fleet.plan_requests where organization_id = pg_temp.org(4)), 'why', 'Coming soon'));
select pg_temp.ok('[50] the owner sees why, and can ask again', (select r ->> 'state' = 'declined' and r ->> 'answer' = 'Coming soon' from jsonb_array_elements(public.svc_plan_read('mine', pg_temp.org(4), '{}') -> 'requests') r where r ->> 'feature' = 'maintenance') and not (pg_temp.act('ask', '{"kind": "feature", "feature": "maintenance"}', 4) ->> 'already')::boolean);
select pg_temp.act('company_add', '{"feature": "maintenance"}', 4);
select pg_temp.eq('adding it answers it', (select state from fleet.plan_requests where organization_id = pg_temp.org(4) order by asked_at desc, state limit 1), 'added');
select pg_temp.act('team_ask', '{"kind": "feature", "feature": "fuel"}', 4); select pg_temp.act('team_ask', '{"kind": "feature", "feature": "fuel"}', 4);
select pg_temp.ok('[50] a manager''s ask reaches the owner once', jsonb_array_length(public.svc_plan_read('mine', pg_temp.org(4), '{}') -> 'team') = 1);
select pg_temp.stopped('Everything is never offered', 'gone', 'ask', jsonb_build_object('kind', 'package', 'packageId', pg_temp.pack('Everything')), 4);
select pg_temp.ok('[29] a company''s page names no staff cost and no other company', (select m::text not like '%US$%' and m::text not like '%Plan check%' and m::text not like '%Everything%' from (select public.svc_plan_read('choices', pg_temp.org(4), '{}') m) q));
select pg_temp.ok('every read answers', (select bool_and(public.svc_plan_read(w, pg_temp.org(1), '{"q": "plan", "hasExtra": false}') is not null) from unnest(array['packages', 'sums', 'features', 'companies', 'company', 'requests', 'mine', 'choices']) w));
select pg_temp.ok('[31] every change is kept with who and why', (select count(*) > 3 and bool_and(made_by is not null) from fleet.plan_commands where organization_id = pg_temp.org(4)));
select pg_temp.ok('the browser can reach none of it, only the door that refuses', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where ((n.nspname = 'fleet' and p.proname like 'plan\_%' and p.proname <> 'plan_door') or p.proname like 'svc\_plan\_%') and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')))
  and not has_table_privilege('authenticated', 'fleet.packages', 'select') and not has_table_privilege('authenticated', 'fleet.company_plans', 'select'));
rollback;
