-- Fleet packages: the 30 free days, picking a package, stopping, look only, and the weeks that can still be finished. Changes nothing (ends with rollback).
-- Numbers in brackets are the done tests in docs/plans/fleet-packages-by-line.md section 11.
-- Run: psql -v ON_ERROR_STOP=1 -f supabase/tests/fleet_packages_trial_checks.sql
begin;
set local timezone = 'UTC';
create function pg_temp.ok(p_what text, p_true boolean) returns void language plpgsql as $$
begin if p_true is distinct from true then raise exception 'FAILED: %', p_what; end if; raise notice 'ok: %', p_what; end $$;
create function pg_temp.eq(p_what text, p_got anycompatible, p_want anycompatible) returns void language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; raise notice 'ok: %', p_what; end $$;
create function pg_temp.says(p_sql text) returns text language plpgsql as $$ begin execute p_sql; return 'allowed'; exception when others then return sqlerrm; end $$;
create function pg_temp.org(n integer) returns uuid language sql as $$ select ('fd000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.login(n integer) returns uuid language sql as $$ select ('fd000000-0000-4000-8000-00000001' || lpad(n::text, 4, '0'))::uuid $$;
create function pg_temp.act(p_action text, p_data jsonb default '{}', n integer default null) returns jsonb language sql as $$
  select public.svc_plan_command(gen_random_uuid(), null, 'Checker', p_action, case when n is null then null else pg_temp.org(n) end,
    case when n is null then p_data else jsonb_build_object('stamp', (select id || ':' || row_version from fleet.company_plans where organization_id = pg_temp.org(n) and state = 'current')) || p_data end) $$;
-- As the screen does it: look at the sum, then send it back.
create function pg_temp.pick(p_action text, p_data jsonb, n integer) returns jsonb language sql as $$
  select pg_temp.act(p_action, p_data || jsonb_build_object('sumMinor', pg_temp.act(p_action, p_data || '{"preview": true}', n) -> 'sumMinor'), n) $$;
create function pg_temp.stopped(p_what text, p_code text, p_action text, p_data jsonb default '{}', n integer default null) returns void language plpgsql as $$
declare v text := 'allowed';
begin
  begin perform pg_temp.act(p_action, p_data, n); exception when others then v := sqlerrm; end;
  perform pg_temp.eq(p_what, v, 'PLAN:' || p_code);
end $$;
create function pg_temp.plan(n integer) returns fleet.company_plans language sql set timezone to 'UTC' as $$ select p.* from fleet.company_plans p where organization_id = pg_temp.org(n) and state = 'current' $$;
create function pg_temp.level(n integer) returns text language sql set timezone to 'UTC' as $$ select (pg_temp.plan(n)).level $$;
create function pg_temp.stand(n integer) returns text language sql set timezone to 'UTC' as $$ select concat_ws(' ', standing, why) from fleet.company_standings where organization_id = pg_temp.org(n) and to_on is null $$;
create function pg_temp.choices(n integer) returns jsonb language sql set timezone to 'UTC' as $$ select public.svc_plan_read('choices', pg_temp.org(n), '{}') $$;
create function pg_temp.has(n integer, p_key text) returns boolean language sql set timezone to 'UTC' as $$ select p_key = any (fleet.plan_have(pg_temp.org(n))) $$;
create function pg_temp.sells(p boolean) returns void language sql as $$ update fleet.plan_settings set selling = p where mode is not null $$;
create function pg_temp.cars(n integer, p_many integer, p_lines text[], p_tag text default 'a') returns void language sql as $$
  insert into fleet.vehicles (id, organization_id, legacy_kv_id, license_plate, service_lines, created_at) select 'pt' || n || p_tag || i, pg_temp.org(n)::text, 'pt' || n || p_tag || i, 'PT' || n || p_tag || i, p_lines, '2026-02-01' from generate_series(1, p_many) i $$;
create function pg_temp.signup(n integer, p_lines text[], p_login integer default null) returns void language plpgsql as $$
begin
  insert into auth.users (id, email) values (pg_temp.login(coalesce(p_login, n)), 'trial-check-' || coalesce(p_login, n) || '@local.test') on conflict do nothing;
  insert into public.organizations (id, name, business_type, service_lines, owner_id, product_line, created_at) values (pg_temp.org(n), 'Trial check ' || n, 'rideshare', p_lines, pg_temp.login(coalesce(p_login, n)), 'fleet', now());
end $$;
-- Moves a trial back, as if it began earlier.
create function pg_temp.began(n integer, p_days integer) returns void language sql as $$ update fleet.company_trials set started_on = started_on - p_days, ends_on = ends_on - p_days where organization_id = pg_temp.org(n) $$;
-- The hourly run of a company on another day.
create function pg_temp.night(n integer, p_day date) returns jsonb language sql as $$ select fleet.plan_hourly_one(pg_temp.org(n), p_day) $$;
create function pg_temp.today() returns date language sql as $$ select fleet.plan_today() $$;
create function pg_temp.week(p_ago integer) returns date language sql as $$ select date_trunc('week', fleet.plan_today())::date - 7 * p_ago $$;
create function pg_temp.owes(n integer, p_week date) returns void language sql as $$
  insert into ledger.driver_financial_periods (organization_id, driver_id, period_anchor, period_end, fuel_status, toll_status, status, settlement_status, settlement_amount) values (pg_temp.org(n), 'drv' || n, p_week, p_week + 6, 'pending', 'unmatched', 'open', 'pending', 0) $$;

-- ── Off: as before ──────────────────────────────────────────────────────────────────────────────
select pg_temp.eq('selling starts off', public.svc_plan_selling(), '{"selling": false, "days": 30}'::jsonb);
select pg_temp.signup(1, '{rideshare}');
select pg_temp.ok('[44] off: a new company starts on the staff package, with no trial', pg_temp.level(1) = 'staff' and pg_temp.stand(1) = 'staff' and not exists (select 1 from fleet.company_trials where organization_id = pg_temp.org(1)));
select pg_temp.ok('and has nothing to choose', not (pg_temp.choices(1) ->> 'canChoose')::boolean and pg_temp.choices(1) -> 'levels' = '[]');
select pg_temp.stopped('choosing is refused', 'state', 'choose', '{"level": "starter"}', 1);

-- ── A new company ───────────────────────────────────────────────────────────────────────────────
select pg_temp.act('package_live', jsonb_build_object('packageId', id)) from fleet.packages where service_line is not null and state = 'draft';
select pg_temp.sells(true);
select pg_temp.signup(2, '{rideshare}'), pg_temp.signup(3, '{rental}'), pg_temp.signup(4, '{rideshare,rental}'), pg_temp.signup(5, '{rush_delivery}');
select pg_temp.ok('[16] Rideshare, Rental and both start on Standard', (select bool_and(pg_temp.level(n) = 'standard' and fleet.plan_same(fleet.plan_lines_in((pg_temp.plan(n)).id), o.service_lines)) from generate_series(2, 4) n join public.organizations o on o.id = pg_temp.org(n)) and pg_temp.has(3, 'rental') and pg_temp.has(4, 'driver_pay') and pg_temp.has(4, 'rental'));
select pg_temp.ok('with 30 days, and no more', (select ends_on = pg_temp.today() + 29 from fleet.company_trials where organization_id = pg_temp.org(2)) and pg_temp.stand(2) = 'trial' and (pg_temp.choices(2) -> 'trial' ->> 'daysLeft')::integer = 30);
select pg_temp.ok('Delivery has no packages yet: the staff package', pg_temp.level(5) = 'staff');
select pg_temp.signup(6, '{rideshare}', 2);
select pg_temp.ok('[17] the same login gets no second trial: it chooses first, with the same 14 days', (select ends_on = pg_temp.today() - 1 and owner_login is null from fleet.company_trials where organization_id = pg_temp.org(6)) and pg_temp.stand(6) = 'choose_soon pick' and (pg_temp.choices(6) -> 'trial' ->> 'until')::date = pg_temp.today() + 13);
select pg_temp.ok('[17] the database refuses one too', pg_temp.says(format('insert into fleet.company_trials (organization_id, owner_login, started_on, ends_on) values (null, %L, current_date, current_date)', pg_temp.login(2))) like '%company_trials_owner_login_key%' and pg_temp.says(format('insert into fleet.company_trials (organization_id, started_on, ends_on) values (%L, current_date, current_date)', pg_temp.org(2))) like '%company_trials_organization_id_key%');
-- Sign-up writes the company first, then what it runs.
select pg_temp.signup(7, '{rideshare}'), pg_temp.signup(8, '{rideshare}'), pg_temp.signup(9, '{rideshare}');
select public.svc_plan_first_lines(pg_temp.org(7), '{rental}', '{}', 'Sign-up'), public.svc_plan_first_lines(pg_temp.org(8), '{rideshare,rental}', null, 'Sign-up'), public.svc_plan_first_lines(pg_temp.org(9), '{rideshare,rush_delivery}', null, 'Sign-up');
set constraints all immediate; set constraints all deferred;
select pg_temp.ok('[16] sign-up''s second step changes list and packages together', fleet.plan_lines_in((pg_temp.plan(7)).id) = '{rental}' and (select service_lines = '{rental}' from public.organizations where id = pg_temp.org(7)) and pg_temp.stand(7) = 'trial' and fleet.plan_same(fleet.plan_lines_in((pg_temp.plan(8)).id), '{rideshare,rental}'));
select pg_temp.ok('with Delivery: the staff package, and the login keeps its trial', pg_temp.level(9) = 'staff' and pg_temp.stand(9) = 'staff' and not exists (select 1 from fleet.company_trials where owner_login = pg_temp.login(9)));
select pg_temp.ok('the packages not for sale: the staff package', (select pg_temp.says('do $q$ begin perform pg_temp.act(''package_retire'', jsonb_build_object(''packageId'', (select id from fleet.packages where service_line = ''rental'' and level = ''standard''))); perform pg_temp.signup(19, ''{rental}''); if pg_temp.level(19) <> ''staff'' then raise exception ''no''; end if; raise exception ''right''; end $q$')) = 'right');

-- ── The sum and the first bill ──────────────────────────────────────────────────────────────────
select pg_temp.eq('part of a month, rounded down', fleet.plan_part(360000, '2026-01-20'), 139354::bigint);
select pg_temp.eq('a whole month from the 1st', fleet.plan_part(360000, '2026-02-01'), 360000::bigint);
select pg_temp.eq('a year is 12 months from a 1st', fleet.plan_year_end('2027-03-01'), '2028-02-29'::date);
select pg_temp.eq('[33] yearly from the 20th: a part month, then the year', fleet.plan_first_bills('2027-01-20', 'year', 1200000, 1200000, 10), '[{"kind": "part", "on": "2027-01-20", "to": "2027-01-31", "minor": 464516}, {"kind": "year", "on": "2027-02-01", "to": "2028-01-31", "minor": 12000000}]'::jsonb);
select pg_temp.eq('monthly from a 1st: one bill', fleet.plan_first_bills('2027-02-01', 'month', 1200000, 1200000, 10), '[{"kind": "month", "on": "2027-02-01", "to": "2027-02-28", "minor": 1200000}]'::jsonb);
select pg_temp.cars(2, 10, '{rideshare}');
select pg_temp.ok('what each package comes to for their own vehicles', (select string_agg(l ->> 'level' || ' ' || (l ->> 'monthMinor') || ' ' || (l ->> 'yearMinor'), ', ') from jsonb_array_elements(pg_temp.choices(2) -> 'levels') l) = 'starter 600000 6000000, standard 1200000 12000000, complete 1900000 19000000');
select pg_temp.ok('[4] never another service''s packages', position('rental' in (pg_temp.choices(2) -> 'levels')::text) = 0 and (select count(*) from jsonb_array_elements(pg_temp.choices(2) -> 'packages') p where p ->> 'serviceLine' = 'rental') = 0);

-- ── Picking in the trial ────────────────────────────────────────────────────────────────────────
-- One statement sees one moment. So where a check looks at what a change did, the change comes first and its answer is kept in r1, r2 and so on.
select pg_temp.stopped('[20] a changed sum is refused', 'sum_changed', 'choose', '{"level": "starter", "sumMinor": 599999}', 2);
select pg_temp.stopped('[20] so is no sum', 'needed', 'choose', '{"level": "starter"}', 2);
select pg_temp.stopped('a price typed by the owner is refused', 'wrong', 'choose', '{"level": "starter", "priceMinor": 1, "sumMinor": 1}', 2);
select pg_temp.stopped('a level that isn''t for sale', 'wrong', 'choose', '{"level": "custom", "sumMinor": 1}', 2);
select pg_temp.stopped('an old screen is refused', 'changed', 'choose', '{"level": "starter", "sumMinor": 600000, "stamp": "old"}', 2);
create temp table r1 on commit drop as select pg_temp.act('choose', '{"level": "starter", "preview": true}', 2) as r;
select pg_temp.ok('[20] the screen gets the gains, the losses, the day and the bill', (select r ->> 'startsOn' = (pg_temp.today() + 30)::text and r ->> 'sumMinor' = '600000' and (r ->> 'picked')::boolean and (select count(*) from jsonb_array_elements(r -> 'losses') l where l ->> 'partOf' is null) = 4 and (r -> 'bills' -> 0 ->> 'on')::date = pg_temp.today() + 30 and (r ->> 'goesOn')::date > pg_temp.today() + 29 from (select (select r from r1) r) q));
select pg_temp.ok('looking changes nothing', (select picked_level is null from fleet.company_trials where organization_id = pg_temp.org(2)));
create temp table r2 on commit drop as select pg_temp.pick('choose', '{"level": "starter"}', 2) as r;
select pg_temp.ok('picked: nothing changes until the trial ends', (select r from r2) is not null and pg_temp.level(2) = 'standard' and pg_temp.stand(2) = 'trial' and not exists (select 1 from fleet.company_plans where organization_id = pg_temp.org(2) and state = 'waiting'));
select pg_temp.stopped('the same again is refused', 'has', 'choose', '{"level": "starter", "sumMinor": 600000}', 2);
select pg_temp.ok('the pick can change', pg_temp.pick('choose', '{"level": "complete", "paidBy": "year"}', 2) ->> 'sumMinor' = '19000000' and pg_temp.choices(2) -> 'trial' ->> 'level' = 'complete' and pg_temp.choices(2) -> 'trial' ->> 'yearMinor' = '19000000');
select pg_temp.ok('and be taken back', (pg_temp.act('stop', '{}', 2) ->> 'unpicked')::boolean and pg_temp.choices(2) -> 'trial' ->> 'level' is null);
select pg_temp.stopped('with nothing picked there is nothing to stop', 'state', 'stop', '{}', 2);
-- [19] Starter on day 10, with a week open.
select pg_temp.began(2, 9), pg_temp.owes(2, pg_temp.week(1));
select pg_temp.pick('choose', '{"level": "starter"}', 2);
-- Roam edits the price after the pick: theirs stays.
select pg_temp.act('package_save', (select jsonb_build_object('packageId', k.id, 'name', k.name, 'priceMinor', 99000, 'minChargeMinor', 150000, 'readsPerDriver', v.reads_per_driver, 'readsMin', v.reads_min, 'monthsPaid', v.months_paid, 'bands', v.bands, 'features', (select jsonb_agg(feature_key) from fleet.package_version_features x where x.version_id = v.id)) from fleet.packages k join fleet.package_versions v on v.id = k.current_version_id where k.service_line = 'rideshare' and k.level = 'starter'));
savepoint day31;
select pg_temp.began(2, 21);
select pg_temp.night(2, pg_temp.today());
select pg_temp.ok('[19] the lower price starts the day after the trial', (fleet.plan_total(pg_temp.org(2), fleet.plan_paying(pg_temp.org(2), pg_temp.today())) ->> 'totalMinor')::bigint = 600000 and pg_temp.stand(2) = 'ok' and (select ended_on = pg_temp.today() from fleet.company_trials where organization_id = pg_temp.org(2)));
select pg_temp.ok('[14] at the price of the day they picked it', (pg_temp.choices(2) -> 'total' ->> 'totalMinor')::bigint = 600000);
select pg_temp.ok('[19] the features stay until the week is closed', pg_temp.has(2, 'fuel') and pg_temp.level(2) = 'standard' and (pg_temp.night(2, pg_temp.week(-1)) ->> 'waiting')::integer = 1 and pg_temp.has(2, 'fuel'));
delete from ledger.driver_financial_periods where organization_id = pg_temp.org(2);
select pg_temp.ok('[19] then they go on the next Monday', pg_temp.night(2, pg_temp.week(-2)) ->> 'done' = '1' and not pg_temp.has(2, 'fuel') and pg_temp.level(2) = 'starter');
rollback to savepoint day31;
-- Another service in the trial comes at the picked level too, and is free until then.
select pg_temp.stopped('Rental needs the answer about GCT', 'gct', 'line_add', '{"line": "rental", "sumMinor": 1}', 2);
select pg_temp.stopped('and no for a company that charges it', 'gct', 'line_add', '{"line": "rental", "gctRegistered": true, "sumMinor": 1}', 2);
create temp table r3 on commit drop as select pg_temp.pick('line_add', '{"line": "rental", "gctRegistered": false}', 2) as r;
select pg_temp.ok('adding Rental in the trial: no bill, and the pick covers it', (select (select r from r3) -> 'bills') = '[]' and pg_temp.has(2, 'rental') and (select picked_terms ? 'rental' and (picked_terms -> 'rideshare' ->> 'price')::integer = 60000 from fleet.company_trials where organization_id = pg_temp.org(2)));
select pg_temp.ok('the sum is for the package they picked, not the one they try', (select (r ->> 'monthMinor')::bigint = 600000 and r -> 'losses' = '[]' from r3) and (pg_temp.choices(2) -> 'trial' -> 'total' ->> 'totalMinor')::bigint = 600000);
select pg_temp.stopped('[21] what they have can''t be added again', 'has', 'line_add', '{"line": "rideshare", "sumMinor": 1}', 2);

-- ── Nothing picked ──────────────────────────────────────────────────────────────────────────────
update fleet.plan_settings set mode = 'on' where mode is not null;
select pg_temp.began(3, 22), pg_temp.night(3, pg_temp.today());
select pg_temp.eq('day 23: told once', (select string_agg(kind, ',') from fleet.bill_notices where organization_id = pg_temp.org(3)), 'week_before');
select pg_temp.began(3, 7), pg_temp.night(3, pg_temp.today()), pg_temp.night(3, pg_temp.today());
select pg_temp.eq('day 30: once more', (select count(*) from fleet.bill_notices where organization_id = pg_temp.org(3)), 2::bigint);
select pg_temp.began(3, 1);
select pg_temp.ok('day 31: nothing locks, and they have to choose', fleet.plan_stand(pg_temp.org(3)) = 'choose_soon');
select pg_temp.stopped('there is nothing to stop', 'state', 'stop', '{}', 3);
select pg_temp.began(3, 13);
select pg_temp.ok('[18] day 44: nothing locks', fleet.plan_stand(pg_temp.org(3)) = 'choose_soon' and not fleet.plan_looks_only(pg_temp.org(3)));
select pg_temp.began(3, 1);
select pg_temp.ok('[27] until the hourly run says so it isn''t look only', not fleet.plan_looks_only(pg_temp.org(3)));
select pg_temp.night(3, pg_temp.today());
select pg_temp.ok('[18] day 45: look only, and the stored copy says it', pg_temp.stand(3) = 'look_only pick' and public.svc_plan_copy(pg_temp.org(3)) -> 'standing' ->> 'is' = 'look_only' and public.svc_plan_state(pg_temp.org(3)) -> 'standing' ->> 'why' = 'pick');
select pg_temp.eq('[43] of the reminders missed only the newest was made', (select string_agg(kind, ',' order by created_at, kind) from fleet.bill_notices where organization_id = pg_temp.org(3)), 'last_day,week_after,week_before');
select pg_temp.stopped('[22] another service can''t be added while look only', 'look_only', 'line_add', '{"line": "rideshare", "sumMinor": 1}', 3);
-- More time
select pg_temp.stopped('more time needs a reason', 'needed', 'company_more_time', jsonb_build_object('until', pg_temp.today() + 10), 3);
select pg_temp.stopped('and a day still to come', 'wrong', 'company_more_time', jsonb_build_object('until', pg_temp.today(), 'why', 'Check'), 3);
select pg_temp.stopped('only after the free days', 'state', 'company_more_time', jsonb_build_object('until', pg_temp.today() + 10, 'why', 'Check'), 4);
savepoint more_time;
select pg_temp.act('company_more_time', jsonb_build_object('until', pg_temp.today() + 10, 'why', 'Was away'), 3);
select pg_temp.ok('more time opens everything at once', pg_temp.stand(3) = 'choose_soon pick' and public.svc_plan_copy(pg_temp.org(3)) -> 'standing' ->> 'is' = 'choose_soon' and (pg_temp.choices(3) -> 'trial' ->> 'until')::date = pg_temp.today() + 10);
select pg_temp.ok('until its day', pg_temp.night(3, pg_temp.today() + 11) is not null and pg_temp.stand(3) = 'look_only pick');
select pg_temp.eq('what was given can''t be changed', pg_temp.says('update fleet.more_time set until = until + 90'), 'PLAN:locked');
select pg_temp.eq('or deleted', pg_temp.says('delete from fleet.more_time'), 'PLAN:locked');
select pg_temp.ok('Roam sees who gave it and why', public.svc_plan_read('company', pg_temp.org(3), '{}') -> 'moreTime' -> 0 ->> 'why' = 'Was away' and public.svc_plan_read('company', pg_temp.org(3), '{}') -> 'standing' ->> 'is' = 'look_only');
rollback to savepoint more_time;
-- Back to watching
select pg_temp.act('mode', '{"mode": "watch"}');
select pg_temp.ok('[25] back to watching ends look only for everybody at once', not exists (select 1 from fleet.company_standings where to_on is null and standing = 'look_only') and not fleet.plan_looks_only(pg_temp.org(3)));
select pg_temp.act('mode', '{"mode": "on"}');

-- ── Automatic work, and the browser's own door ──────────────────────────────────────────────────
select pg_temp.ok('look only: automatic work stops, rental checks go on', not fleet.plan_job_on(pg_temp.org(3), 'tolls') and not fleet.plan_job_on(pg_temp.org(3), 'maintenance') and fleet.plan_job_on(pg_temp.org(3), 'rental') and pg_temp.org(3)::text = any (fleet.plan_skips('maintenance')) and not (pg_temp.org(3)::text = any (fleet.plan_skips('rental'))));
update fleet.company_standings set from_on = pg_temp.week(0) + 1 where organization_id = pg_temp.org(3) and to_on is null;
select pg_temp.owes(3, pg_temp.week(2));
insert into recon.week_runs (organization_id, service_line, main_line, week_key, state) values (pg_temp.org(3)::text, 'rideshare', 'rideshare', pg_temp.week(3), 'collecting'), (pg_temp.org(3)::text, 'rideshare', 'rideshare', pg_temp.week(4), 'closed');
select pg_temp.eq('[24] the weeks that can still be finished', (select array_agg(w order by w) from fleet.plan_last_weeks(pg_temp.org(3)) w), array[pg_temp.week(3), pg_temp.week(2)]);
select pg_temp.ok('the weekly work goes on for them, other automatic work doesn''t', fleet.plan_job_on(pg_temp.org(3), 'tolls') and not (pg_temp.org(3)::text = any (fleet.plan_skips('tolls'))) and pg_temp.org(3)::text = any (fleet.plan_skips('tolls', true)) and not fleet.plan_job_on(pg_temp.org(3), 'maintenance'));
create function pg_temp.may(p_named jsonb) returns boolean language sql as $$ select public.svc_plan_last_weeks(pg_temp.org(3), p_named) $$;
select pg_temp.ok('[24] a change for an open old week passes', pg_temp.may(jsonb_build_object('days', jsonb_build_array(pg_temp.week(2), pg_temp.week(3) + 6))));
select pg_temp.ok('[24] the same for a later week is refused', not pg_temp.may(jsonb_build_object('days', jsonb_build_array(pg_temp.week(0)))) and not pg_temp.may(jsonb_build_object('days', jsonb_build_array(pg_temp.week(2), pg_temp.week(0)))));
select pg_temp.ok('a closed old week is refused', not pg_temp.may(jsonb_build_object('days', jsonb_build_array(pg_temp.week(4)))));
select pg_temp.ok('nothing named, or a day that is no day, is refused', not pg_temp.may('{}') and not pg_temp.may('{"days": ["soon"]}') and not pg_temp.may('{"days": ["2026-02-31"]}'));
select pg_temp.ok('late on Sunday in Jamaica is still that week', pg_temp.may(jsonb_build_object('days', jsonb_build_array((pg_temp.week(1))::text || 'T03:30:00Z'))));
insert into fleet.fuel_entries (id, legacy_kv_id, organization_id, date) values ('ptf-old', 'ptf-old', pg_temp.org(3)::text, pg_temp.week(2) + 1), ('ptf-new', 'ptf-new', pg_temp.org(3)::text, pg_temp.week(0)), ('ptf-other', 'ptf-other', pg_temp.org(2)::text, pg_temp.week(2) + 1);
select pg_temp.ok('[24] a record is looked up first', pg_temp.may('{"records": [{"kind": "fuel_entry", "id": "ptf-old"}]}') and not pg_temp.may('{"records": [{"kind": "fuel_entry", "id": "ptf-new"}]}'));
select pg_temp.ok('another company''s record, one that isn''t there, and an unknown kind are refused', not pg_temp.may('{"records": [{"kind": "fuel_entry", "id": "ptf-other"}]}') and not pg_temp.may('{"records": [{"kind": "fuel_entry", "id": "nope"}]}') and not pg_temp.may('{"records": [{"kind": "anything", "id": "x"}]}'));
select pg_temp.ok('a new record with an old day passes; a stored one moved out of its week doesn''t', pg_temp.may(jsonb_build_object('days', jsonb_build_array(pg_temp.week(2)), 'records', '[{"kind": "fuel_entry", "id": "new-one", "maybe": true}]'::jsonb)) and not pg_temp.may(jsonb_build_object('days', jsonb_build_array(pg_temp.week(2)), 'records', '[{"kind": "fuel_entry", "id": "ptf-new", "maybe": true}]'::jsonb)));
select pg_temp.ok('every kind of record answers', (select bool_and(not pg_temp.may(jsonb_build_object('records', jsonb_build_array(jsonb_build_object('kind', k, 'id', i))))) from unnest(array['trip', 'fuel_entry', 'money', 'split', 'batch', 'import', 'approval', 'fuel_week', 'pay', 'pay_source', 'statement', 'driver_payment', 'payment_notice', 'kept_work', 'charge', 'payback', 'dispute', 'suggestion']) k, unnest(array['nope', gen_random_uuid()::text, '']) i));
-- The toll door
select pg_temp.act('company_line_add', '{"line": "rideshare"}', 3);
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.login(3), 'role', 'authenticated', 'app_metadata', jsonb_build_object('organizationId', pg_temp.org(3)))::text, true);
create function pg_temp.door(p_intent text, p_body jsonb) returns text language sql as $$ select pg_temp.says(format('select fleet.toll_door(%L, %L)', p_intent, p_body)) $$;
select pg_temp.eq('[24] tolls: closing an old week passes', pg_temp.door('seal_week', jsonb_build_object('week_key', pg_temp.week(2))), 'allowed');
select pg_temp.eq('[24] a later one is refused', pg_temp.door('seal_week', jsonb_build_object('week_key', pg_temp.week(0))), 'LOOK_ONLY');
select pg_temp.eq('so is one hidden in a request for approval', pg_temp.door('request_approval', jsonb_build_object('intent', 'seal_week', 'body', jsonb_build_object('week_key', pg_temp.week(0)))), 'LOOK_ONLY');
select pg_temp.eq('settings have no week', pg_temp.door('change_toll_settings', jsonb_build_object('week_key', pg_temp.week(2))), 'LOOK_ONLY');
select pg_temp.eq('an upload with one row in a later week', pg_temp.door('import_batch', jsonb_build_object('kind', 'x', 'rows', jsonb_build_array(jsonb_build_object('occurred_at', pg_temp.week(2)), jsonb_build_object('occurred_at', pg_temp.week(0))))), 'LOOK_ONLY');
select pg_temp.eq('an upload with a row that has no day', pg_temp.door('import_batch', jsonb_build_object('kind', 'x', 'rows', jsonb_build_array(jsonb_build_object('occurred_at', pg_temp.week(2)), '{}'::jsonb))), 'LOOK_ONLY');
select pg_temp.eq('the other door is shut', pg_temp.says('select fleet.plan_door(''fuel'', true)'), 'LOOK_ONLY');
select pg_temp.eq('looking still works', pg_temp.says('select fleet.plan_door(''tolls'', false)'), 'allowed');
update ledger.driver_financial_periods set status = 'closed', closed_at = now(), settlement_status = 'settled' where organization_id = pg_temp.org(3); update recon.week_runs set state = 'closed' where organization_id = pg_temp.org(3)::text;
select pg_temp.eq('[24] when the week closes its door does too', pg_temp.door('seal_week', jsonb_build_object('week_key', pg_temp.week(2))), 'LOOK_ONLY');
select set_config('request.jwt.claims', '', true);

-- ── Picking opens it ────────────────────────────────────────────────────────────────────────────
create temp table r101 on commit drop as select pg_temp.pick('choose', '{"level": "complete"}', 3) as r;
select pg_temp.ok('[25] picking opens everything in the same step', (select r from r101) ->> 'startsOn' = pg_temp.today()::text and pg_temp.stand(3) = 'ok' and pg_temp.level(3) = 'complete' and public.svc_plan_copy(pg_temp.org(3)) -> 'standing' ->> 'is' = 'ok');
select pg_temp.ok('they pay from the day they pick, for the vehicles there that day', (select counted_for = pg_temp.today() from fleet.company_counts where organization_id = pg_temp.org(3) order by counted_for desc limit 1));

-- ── Changing what they pay for ──────────────────────────────────────────────────────────────────
select pg_temp.signup(10, '{rideshare}'), pg_temp.cars(10, 5, '{rideshare}'), pg_temp.began(10, 30);
select pg_temp.pick('choose', '{"level": "standard"}', 10);
select pg_temp.stopped('what they have is refused', 'has', 'choose', '{"level": "standard", "sumMinor": 600000}', 10);
savepoint ten;
create temp table r5 on commit drop as select pg_temp.pick('choose', '{"level": "complete"}', 10) as r;
select pg_temp.ok('[30] up: at once, and the days left go on the next bill', (select r ->> 'startsOn' = pg_temp.today()::text and (r -> 'bills' -> 0 ->> 'minor')::bigint = fleet.plan_part(950000 - 600000, pg_temp.today()) and r -> 'bills' -> 0 ->> 'kind' = 'add' from (select (select r from r5) r) q) and pg_temp.level(10) = 'complete');
rollback to savepoint ten;
create temp table r6 on commit drop as select pg_temp.pick('choose', '{"level": "starter"}', 10) as r;
select pg_temp.ok('[32] down: from the next 1st', (select r ->> 'startsOn' = fleet.plan_next_first(pg_temp.today())::text and r ->> 'sumMinor' = '495000' and (r ->> 'staysMinor')::bigint = 105000 and (r ->> 'staysFrom')::date = fleet.plan_next_first(pg_temp.today()) + 14 from (select (select r from r6) r) q) and pg_temp.level(10) = 'standard');
select pg_temp.ok('the price changes on that day, not before', (fleet.plan_total(pg_temp.org(10), fleet.plan_paying(pg_temp.org(10), fleet.plan_next_first(pg_temp.today()) - 1)) ->> 'totalMinor')::bigint = 600000 and (fleet.plan_total(pg_temp.org(10), fleet.plan_paying(pg_temp.org(10), fleet.plan_next_first(pg_temp.today()))) ->> 'totalMinor')::bigint = 495000);
create temp table r7 on commit drop as select pg_temp.pick('choose', '{"level": "standard"}', 10) as r;
select pg_temp.ok('choosing what they have keeps it', ((select r from r7) ->> 'kept')::boolean and not exists (select 1 from fleet.company_plans where organization_id = pg_temp.org(10) and state = 'waiting'));
savepoint begun;
select pg_temp.pick('choose', '{"level": "starter"}', 10); update fleet.company_plans set starts_on = pg_temp.today() where organization_id = pg_temp.org(10) and state = 'waiting';
create temp table r20 on commit drop as select pg_temp.pick('choose', '{"level": "standard"}', 10) as r;
select pg_temp.ok('[30] keeping it after the lower price began: the rise is told', (select r ->> 'kept' = 'true' and r -> 'bills' -> 0 ->> 'kind' = 'add' and (r -> 'bills' -> 0 ->> 'minor')::bigint = fleet.plan_part(105000, pg_temp.today()) from r20));
rollback to savepoint begun;
select pg_temp.pick('choose', '{"level": "complete"}', 10); select pg_temp.pick('choose', '{"level": "starter"}', 10); update fleet.company_plans set starts_on = pg_temp.today() where organization_id = pg_temp.org(10) and state = 'waiting';
create temp table r21 on commit drop as select pg_temp.pick('choose', '{"level": "standard"}', 10) as r;
select pg_temp.ok('and one in between: the rise now, then its own bill', (select (r -> 'bills' -> 0 ->> 'minor')::bigint = fleet.plan_part(950000 - 495000, pg_temp.today()) and (r -> 'bills' -> 1 ->> 'minor')::bigint = 600000 from r21));
rollback to savepoint begun;
create temp table r8 on commit drop as select pg_temp.pick('choose', '{"level": "standard", "paidBy": "year"}', 10) as r;
select pg_temp.ok('[32] monthly to yearly: from the next 1st', (select r -> 'bills' -> 0 ->> 'kind' = 'year' and (r -> 'bills' -> 0 ->> 'on')::date = fleet.plan_next_first(pg_temp.today()) and (r ->> 'sumMinor')::bigint = 6000000 from (select (select r from r8) r) q) and (select paid_by = 'year' and year_from = fleet.plan_next_first(pg_temp.today()) and year_to = fleet.plan_year_end(year_from) from pg_temp.plan(10)));
savepoint yearly;
select pg_temp.act('stop', '{}', 10), pg_temp.act('keep', '{}', 10);
select pg_temp.ok('[27] stop and keep: still yearly', (select paid_by = 'year' and year_from = fleet.plan_next_first(pg_temp.today()) and stops_on is null from pg_temp.plan(10)));
rollback to savepoint yearly;
-- Inside the year
update fleet.company_plans set year_from = date_trunc('month', pg_temp.today()), year_to = fleet.plan_year_end(date_trunc('month', pg_temp.today())::date) where organization_id = pg_temp.org(10) and state = 'current';
savepoint year;
create temp table r9 on commit drop as select pg_temp.pick('choose', '{"level": "complete", "paidBy": "year"}', 10) as r;
select pg_temp.ok('[30] up in a paid year: 10 of 12 parts of it', (select (r -> 'bills' -> 0 ->> 'minor')::bigint = fleet.plan_part(350000, pg_temp.today()) * 10 / 12 from (select (select r from r9) r) q) and (select level = 'complete' and year_to is not null from pg_temp.plan(10)));
rollback to savepoint year;
create temp table r10 on commit drop as select pg_temp.pick('choose', '{"level": "starter"}', 10) as r;
select pg_temp.ok('[34] down in a paid year: when it ends', ((select r from r10) ->> 'startsOn')::date = (select year_to + 1 from pg_temp.plan(10)));
create temp table r11 on commit drop as select pg_temp.night(10, (select year_to + 1 from pg_temp.plan(10))) as r;
select pg_temp.ok('[34] then the year is over, it is monthly, and the lower price counts', (select r from r11) is not null and (select paid_by = 'month' and year_to is null from pg_temp.plan(10)));
rollback to savepoint year;
-- Stopping
create temp table r12 on commit drop as select pg_temp.act('stop', '{}', 10) as r;
select pg_temp.eq('[27] a yearly plan runs to the end of the year', ((select r from r12) ->> 'stopsOn')::date, (select year_to from pg_temp.plan(10)));
select pg_temp.stopped('once', 'has', 'stop', '{}', 10);
rollback to savepoint ten;
create temp table r13 on commit drop as select pg_temp.act('stop', '{}', 10) as r;
select pg_temp.eq('[35] a monthly one to the end of the month', ((select r from r13) ->> 'stopsOn')::date, fleet.plan_next_first(pg_temp.today()) - 1);
create temp table r14 on commit drop as select pg_temp.night(10, fleet.plan_next_first(pg_temp.today()) - 1) as r;
select pg_temp.ok('[35] nothing changes until then', (select r from r14) is not null and pg_temp.stand(10) = 'ok');
create temp table r15 on commit drop as select pg_temp.act('keep', '{}', 10) as r;
select pg_temp.ok('[35] Keep my plan undoes it', (select r from r15) ->> 'kept' = 'true' and (select stops_on is null from pg_temp.plan(10)));
select pg_temp.stopped('there is nothing to keep then', 'state', 'keep', '{}', 10);
select pg_temp.act('stop', '{}', 10), pg_temp.night(10, fleet.plan_next_first(pg_temp.today()));
select pg_temp.eq('[35] then look only', pg_temp.stand(10), 'look_only stopped');
update fleet.company_plans set stops_on = pg_temp.today() - 1 where organization_id = pg_temp.org(10) and state = 'current';
select pg_temp.stopped('keeping is over', 'state', 'keep', '{}', 10);
savepoint over;
select pg_temp.act('custom_save', jsonb_build_object('forOrg', pg_temp.org(10), 'name', 'After', 'features', '["base", "expenses"]'::jsonb, 'priceMinor', 40000, 'charged', 'vehicle', 'readsPerDriver', 50, 'why', 'Agreed'));
select pg_temp.act('company_package', jsonb_build_object('packageId', (select id from fleet.packages where for_org = pg_temp.org(10)), 'why', 'Agreed'), 10);
select pg_temp.night(10, pg_temp.today());
select pg_temp.ok('a package from Roam after the stop stays waiting, and ends look only', pg_temp.stand(10) = 'ok' and exists (select 1 from fleet.company_plans where organization_id = pg_temp.org(10) and state = 'waiting' and level = 'custom'));
select pg_temp.night(10, pg_temp.week(-1));
select pg_temp.ok('and starts on the Monday', pg_temp.level(10) = 'custom' and (select stops_on is null from pg_temp.plan(10)));
rollback to savepoint over;
create temp table r16 on commit drop as select pg_temp.pick('choose', '{"level": "starter"}', 10) as r;
select pg_temp.ok('they can start again whenever they like', ((select r from r16) ->> 'startsOn')::date = pg_temp.today() and pg_temp.stand(10) = 'ok' and (select stops_on is null from pg_temp.plan(10)));
rollback to savepoint ten;
-- A service on and off
create temp table r102 on commit drop as select pg_temp.pick('line_add', '{"line": "rental", "gctRegistered": false}', 10) as r;
select pg_temp.ok('[30] adding Rental: now, with its part of the month', (select r from r102) ->> 'startsOn' = pg_temp.today()::text and pg_temp.has(10, 'rental'));
create temp table r17 on commit drop as select pg_temp.pick('line_remove', '{"line": "rental"}', 10) as r;
select pg_temp.ok('taking it off: from the next 1st', ((select r from r17) ->> 'startsOn')::date = fleet.plan_next_first(pg_temp.today()) and pg_temp.has(10, 'rental') and (select starts_on = fleet.plan_next_first(pg_temp.today()) from fleet.company_plans where organization_id = pg_temp.org(10) and state = 'waiting'));
select pg_temp.stopped('one service comes off before another package is picked', 'waiting', 'choose', '{"level": "starter", "sumMinor": 1}', 10);
create temp table r18 on commit drop as select pg_temp.pick('line_add', '{"line": "rental", "gctRegistered": false}', 10) as r;
select pg_temp.ok('adding it again keeps it', (select r from r18) ->> 'kept' = 'true' and not exists (select 1 from fleet.company_plans where organization_id = pg_temp.org(10) and state = 'waiting'));
rollback to savepoint ten;
select pg_temp.stopped('the last service can''t come off', 'wrong', 'line_remove', '{"line": "rideshare", "sumMinor": 1}', 10);

-- ── Roam does it ────────────────────────────────────────────────────────────────────────────────
select pg_temp.signup(11, '{rideshare}'), pg_temp.cars(11, 4, '{rideshare}');
create temp table r103 on commit drop as select pg_temp.act('company_package', '{"level": "starter", "priceMinor": 50000, "why": "Agreed by phone"}', 11) as r;
select pg_temp.ok('Roam picks for a company in its trial, at a price of their own', ((select r from r103) ->> 'picked')::boolean and pg_temp.stand(11) = 'trial' and pg_temp.level(11) = 'standard');
select pg_temp.began(11, 30), pg_temp.night(11, pg_temp.today());
select pg_temp.ok('and it starts like any other', (fleet.plan_total(pg_temp.org(11), fleet.plan_paying(pg_temp.org(11), pg_temp.today())) ->> 'totalMinor')::bigint = 200000 and (select price_why = 'Agreed by phone' from fleet.company_plan_lines l join fleet.company_plans p on p.id = l.plan_id where p.organization_id = pg_temp.org(11) and p.state = 'waiting'));
-- Services on and off after the pick
select pg_temp.signup(16, '{rideshare,rental}'); select pg_temp.pick('choose', '{"level": "starter"}', 16); select pg_temp.act('company_line_remove', '{"line": "rental"}', 16);
select pg_temp.ok('a service taken off goes from the pick too', (select picked_terms ? 'rideshare' and not picked_terms ? 'rental' from fleet.company_trials where organization_id = pg_temp.org(16)));
-- A package of their own, after a pick
select pg_temp.signup(17, '{rideshare}'); select pg_temp.pick('choose', '{"level": "starter"}', 17);
select pg_temp.act('custom_save', jsonb_build_object('forOrg', pg_temp.org(17), 'name', 'Theirs', 'features', '["base", "expenses"]'::jsonb, 'priceMinor', 40000, 'charged', 'vehicle', 'readsPerDriver', 50, 'why', 'Agreed'));
select pg_temp.act('company_package', jsonb_build_object('packageId', (select id from fleet.packages where for_org = pg_temp.org(17)), 'why', 'Agreed'), 17);
select pg_temp.ok('their own package goes before what was picked', (select level = 'custom' from fleet.company_plans where organization_id = pg_temp.org(17) and state = 'waiting') and (select picked_level is null from fleet.company_trials where organization_id = pg_temp.org(17)));
select pg_temp.stopped('and the owner can''t pick past it', 'waiting', 'choose', '{"level": "starter", "sumMinor": 1}', 17);
select pg_temp.began(17, 31); select pg_temp.night(17, pg_temp.today());
select pg_temp.eq('while it waits for its Monday they are not asked to choose', pg_temp.stand(17), 'ok');
select pg_temp.signup(12, '{rideshare}');
select pg_temp.act('company_package', jsonb_build_object('packageId', (select id from fleet.packages where level = 'staff' and state = 'live')), 12);
create temp table r104 on commit drop as select pg_temp.night(12, pg_temp.today() + 400) as r;
select pg_temp.ok('[26] on the staff package the trial is over, and it is never look only', pg_temp.level(12) = 'staff' and pg_temp.stand(12) = 'staff' and (select r from r104) is not null and pg_temp.stand(12) = 'staff');

-- ── The run for everybody ───────────────────────────────────────────────────────────────────────
select pg_temp.signup(13, '{rideshare}'), pg_temp.signup(14, '{rideshare}');
select pg_temp.pick('choose', '{"level": "starter"}', 13), pg_temp.pick('choose', '{"level": "starter"}', 14);
select pg_temp.began(13, 30), pg_temp.began(14, 30);
update fleet.company_trials set picked_terms = '{"rideshare": {"version": "00000000-0000-4000-8000-000000000000", "price": 1, "charged": "vehicle", "months": 10}}' where organization_id = pg_temp.org(13);
create temp table everybody on commit drop as select fleet.plan_hourly() as r;
select pg_temp.ok('one company''s trouble is told, and doesn''t stop the others', (select jsonb_array_length(r -> 'failed') = 1 and r -> 'failed' -> 0 ->> 'organizationId' = pg_temp.org(13)::text from everybody) and exists (select 1 from fleet.company_trials where organization_id = pg_temp.org(14) and ended_on is not null) and exists (select 1 from fleet.company_trials where organization_id = pg_temp.org(13) and ended_on is null));
delete from public.organizations where id = pg_temp.org(3);
select pg_temp.ok('a company that is gone takes its plan along, and its login can''t start again', not exists (select 1 from fleet.company_standings where organization_id = pg_temp.org(3)) and exists (select 1 from fleet.company_trials where owner_login = pg_temp.login(3) and organization_id is null));

-- ── What the phone app gets ─────────────────────────────────────────────────────────────────────
select pg_temp.ok('[49] the address the phone app uses has no price anywhere', position('Minor' in public.svc_plan_read('mine', pg_temp.org(10), '{}')::text) = 0 and position('Minor' in public.svc_plan_read('mine', pg_temp.org(2), '{}')::text) = 0);
select pg_temp.ok('[44] off again: no new trials, and those who began carry on', (select pg_temp.sells(false)) is null);
select pg_temp.signup(15, '{rideshare}');
select pg_temp.ok('[44] so a new one starts on the staff package', pg_temp.level(15) = 'staff' and (pg_temp.choices(2) ->> 'canChoose')::boolean);

-- ── A trip kept while look only ─────────────────────────────────────────────────────────────────
select public.svc_plan_hold(pg_temp.org(2), 'fb000000-0000-4000-8000-0000000000f1', 'd1', k::uuid, t, 'base', 'MODULE_DISABLED', null, '2026-12-29 15:00Z', '{"body": []}') from (values ('fb000000-0000-4000-8000-0000000000d1', 'manual_trip'), ('fb000000-0000-4000-8000-0000000000d2', 'handover')) v (k, t);
select pg_temp.ok('[23] a kept trip is pay, so it holds its week; a handover isn''t', (select array_agg(work_type) from public.svc_plan_waiting_work(pg_temp.org(2), '2026-12-28')) = '{manual_trip}');

-- ── Locked ──────────────────────────────────────────────────────────────────────────────────────
select pg_temp.ok('the browser can''t read or change any of it', not exists (select 1 from unnest(array['company_trials', 'company_standings', 'more_time', 'bill_notices']) t, unnest(array['anon', 'authenticated']) r where has_table_privilege(r, 'fleet.' || t, 'select, insert, update, delete')) and (select bool_and(relrowsecurity) from pg_class where oid in ('fleet.company_trials'::regclass, 'fleet.company_standings'::regclass, 'fleet.more_time'::regclass, 'fleet.bill_notices'::regclass)));
select pg_temp.ok('[7] nor call any of its functions', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where ((n.nspname = 'fleet' and p.proname like 'plan\_%' and p.proname <> 'plan_door') or p.proname like 'svc\_plan\_%') and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))));
rollback;
