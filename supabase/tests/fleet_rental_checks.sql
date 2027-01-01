-- Fleet rental: the rules and the money, checked in the database. Changes nothing (ends with rollback).
-- Numbers in brackets are the done tests in docs/plans/fleet-rental.md section 12.
-- Run: psql -v ON_ERROR_STOP=1 -f supabase/tests/fleet_rental_checks.sql
begin;
create temp table t_ids (k text primary key, v text) on commit drop;
insert into auth.users (id, email) values ('fe000000-0000-4000-8000-0000000000f1', 'rental-check@local.test');
insert into public.organizations (id, name, business_type, service_lines, owner_id) values
  ('fe000000-0000-4000-8000-00000000000a', 'Rental check A', 'rental', '{rental}', 'fe000000-0000-4000-8000-0000000000f1'),
  ('fe000000-0000-4000-8000-00000000000b', 'Rental check B', 'rental', '{rental}', 'fe000000-0000-4000-8000-0000000000f1');
insert into fleet.vehicles (id, organization_id, legacy_kv_id, license_plate, make, model, year, service_lines, payload_json)
select 'rc_' || n, 'fe000000-0000-4000-8000-00000000000' || case when n = 9 then 'b' else 'a' end, 'rc_' || n, 'RC0' || n, 'Toyota', 'Roomy', 2019, '{rental}',
  jsonb_build_object('fitnessExpiry', (current_date + 400)::text, 'registrationExpiry', (current_date + 400)::text, 'insuranceExpiry', (current_date + 400)::text)
from generate_series(1, 9) n;

create function pg_temp.ok(p_what text, p_true boolean) returns void language plpgsql as $$
begin if p_true is distinct from true then raise exception 'FAILED: %', p_what; end if; raise notice 'ok: %', p_what; end $$;
create function pg_temp.eq(p_what text, p_got anycompatible, p_want anycompatible) returns void language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; raise notice 'ok: %', p_what; end $$;
create function pg_temp.rights() returns text[] language sql as $$ select array['rentals.view', 'rentals.manage', 'rentals.money', 'rentals.licence', 'rentals.override', 'rentals.settings'] $$;
create function pg_temp.act(p_action text, p_data jsonb, p_perms text[] default pg_temp.rights(), p_org uuid default 'fe000000-0000-4000-8000-00000000000a') returns jsonb language sql as $$
  select public.svc_rental_command(p_org, null, gen_random_uuid(), p_action, p_data, p_perms) $$;
create function pg_temp.stopped(p_what text, p_code text, p_action text, p_data jsonb, p_perms text[] default pg_temp.rights(), p_org uuid default 'fe000000-0000-4000-8000-00000000000a') returns void language plpgsql as $$
declare v_say text;
begin
  begin
    perform pg_temp.act(p_action, p_data, p_perms, p_org);
  exception when others then
    get stacked diagnostics v_say = pg_exception_detail;
    if sqlerrm <> 'RENTAL:' || p_code then raise exception 'FAILED: % (stopped by % "%", want %)', p_what, sqlerrm, v_say, p_code; end if;
    raise notice 'ok: % ("%")', p_what, v_say; return;
  end;
  raise exception 'FAILED: % (was allowed)', p_what;
end $$;
create function pg_temp.money(p_id text) returns record language sql as $$ select m from fleet.rental_money('fe000000-0000-4000-8000-00000000000a', array[p_id::uuid]) m $$;
create function pg_temp.owed(p_id text) returns bigint language sql as $$ select owed from fleet.rental_money('fe000000-0000-4000-8000-00000000000a', array[p_id::uuid]) $$;
create function pg_temp.held(p_id text) returns bigint language sql as $$ select deposit_held from fleet.rental_money('fe000000-0000-4000-8000-00000000000a', array[p_id::uuid]) $$;
-- What an account holds from this company's rentals, plus on the side it takes from.
create function pg_temp.acc(p_suffix text, p_id text default null) returns bigint language sql as $$
  select coalesce(sum(case when d.account_key = 'org:fe000000-0000-4000-8000-00000000000a:' || p_suffix then e.amount_minor else -e.amount_minor end), 0)::bigint
  from ledger.entries e join ledger.accounts d on d.id = e.debit_account_id join ledger.accounts c on c.id = e.credit_account_id
  where e.organization_id = 'fe000000-0000-4000-8000-00000000000a' and (p_id is null or e.reference_id = p_id)
    and 'org:fe000000-0000-4000-8000-00000000000a:' || p_suffix in (d.account_key, c.account_key) $$;
create function pg_temp.renter(p_name text, p_mark text, p_more jsonb default '{}') returns text language sql as $$
  select pg_temp.act('renter_save', jsonb_build_object('name', p_name, 'phone', '876-555-' || lpad((abs(hashtext(p_name)) % 10000)::text, 4, '0'), 'birthDate', '1985-04-12', 'licenceExpiry', (current_date + 700)::text, 'licenceMark', p_mark, 'licenceCode', 'coded', 'licenceLast3', '482') || p_more) ->> 'id' $$;
create function pg_temp.at(p_days numeric) returns text language sql as $$ select (date_trunc('hour', now()) + p_days * interval '1 day')::text $$;
create function pg_temp.book(p_car text, p_renter text, p_from numeric, p_to numeric, p_more jsonb default '{}') returns text language sql as $$
  select pg_temp.act('book', jsonb_build_object('vehicleId', p_car, 'renterId', p_renter, 'startAt', pg_temp.at(p_from), 'dueAt', pg_temp.at(p_to)) || p_more) ->> 'id' $$;
create function pg_temp.six(p_id text, p_kind text, p_km integer, p_fuel integer, p_car text default null) returns void language plpgsql as $$
declare v_sign jsonb;
begin
  select jsonb_agg(jsonb_build_object('renterId', renter_id, 'name', 'x', 'file', 'sig', 'textMark', (select md5(fleet.rental_agreement(r) ->> 'text') from fleet.rentals r where r.id = p_id::uuid))) into v_sign from fleet.rental_drivers where rental_id = p_id::uuid;
  perform pg_temp.act('step', jsonb_build_object('id', p_id, 'kind', p_kind, 'vehicleId', p_car, 'step', 6, 'km', p_km, 'fuelEighths', p_fuel, 'signatures', v_sign,
    'photos', (select jsonb_agg(jsonb_build_object('side', s, 'file', 'f/' || s)) from unnest(array['front', 'back', 'left', 'right', 'inside', 'dashboard']) s)));
end $$;
-- Hands the car over as if it had been p_days ago.
create function pg_temp.out(p_id text, p_km integer, p_fuel integer default 8, p_ago numeric default 0) returns void language plpgsql as $$
begin
  perform pg_temp.six(p_id, 'out', p_km, p_fuel);
  perform pg_temp.act('hand_over', jsonb_build_object('id', p_id, 'overrideReason', 'test'));
  if p_ago > 0 then
    alter table fleet.rental_handovers disable trigger rental_handover_guard;
    update fleet.rental_handovers set at = at - p_ago * interval '1 day', done_at = done_at - p_ago * interval '1 day' where rental_id = p_id::uuid;
    alter table fleet.rental_handovers enable trigger rental_handover_guard;
    update fleet.rentals set out_at = out_at - p_ago * interval '1 day', start_at = start_at - p_ago * interval '1 day', due_at = due_at - p_ago * interval '1 day' where id = p_id::uuid;
  end if;
end $$;

-- ── Price (2, 3) ──
select pg_temp.eq('price ' || d || ' days', (fleet.rental_quote(600000, 3500000, 13000000, d) ->> 'total')::bigint, w)
from (values (1, 600000), (3, 1800000), (6, 3500000), (7, 3500000), (10, 5300000), (13, 7000000), (28, 13000000), (29, 13000000), (30, 13000000), (31, 13600000), (37, 16500000), (60, 26000000)) x (d, w);
select pg_temp.ok('a day more never costs less', not exists (select 1 from generate_series(1, 398) d, (values (600000, 3500000, 13000000), (500000, null, 9000000), (500000, 5000000, null), (700000, null, null), (100, 650, 2900)) p (a, b, c)
  where (fleet.rental_quote(a, b, c, d) ->> 'total')::bigint > (fleet.rental_quote(a, b, c, d + 1) ->> 'total')::bigint));
select pg_temp.eq('a tie goes to the bigger blocks', fleet.rental_quote(1000, 7000, 30000, 30) - 'total', '{"months": 1, "weeks": 0, "days": 0}'::jsonb);
select pg_temp.eq('days: free hour, midnight, one minute over', array[fleet.rental_days_between('2027-01-01 10:00-05', '2027-01-02 11:00-05', 60), fleet.rental_days_between('2027-01-01 10:00-05', '2027-01-02 11:01-05', 60), fleet.rental_days_between('2027-01-01 10:00-05', '2027-01-01 10:10-05', 60)], array[1, 2, 1]);

-- ── Set up ──
select pg_temp.stopped('offered without a price', 'needed', 'prices_save', '{"vehicleId": "rc_1", "offered": true}');
select pg_temp.act('prices_save', jsonb_build_object('vehicleId', 'rc_' || n, 'offered', true, 'dayMinor', 600000, 'weekMinor', 3500000, 'monthMinor', 13000000, 'depositMinor', 2000000, 'kmPerDay', 200, 'extraKmMinor', 3000, 'tankLitres', 40, 'insuranceCoversHire', true)) from generate_series(1, 8) n;
select pg_temp.act('prices_save', '{"vehicleId": "rc_9", "offered": true, "dayMinor": 600000}', pg_temp.rights(), 'fe000000-0000-4000-8000-00000000000b');
select pg_temp.stopped('registered for GCT (46)', 'gct', 'settings_save', '{"gctRegistered": true}');
select pg_temp.act('settings_save', '{"agreementText": "Terms one", "fuelLitreMinor": 20000, "cancelFeeMinor": 300000, "noShowFeeMinor": 400000}');
insert into t_ids values ('devon', pg_temp.renter('Devon Pryce', 'm1')), ('kay', pg_temp.renter('Kay Lewin', 'm2')), ('young', pg_temp.renter('Young One', 'm3', jsonb_build_object('birthDate', (current_date - interval '19 years')::date::text))),
  ('old', pg_temp.renter('Expired Man', 'm4', jsonb_build_object('licenceExpiry', (current_date + 2)::text)));

-- ── Renters (39) ──
select pg_temp.eq('the same licence opens the renter on file', pg_temp.act('renter_save', jsonb_build_object('name', 'D Pryce', 'phone', '1', 'birthDate', '1985-04-12', 'licenceExpiry', '2030-01-01', 'licenceMark', 'm1')) ->> 'onFile', 'true');
select pg_temp.act('renter_block', jsonb_build_object('id', (select v from t_ids where k = 'kay'), 'reason', 'Never paid'));
select pg_temp.stopped('blocked renter', 'stopped', 'book', jsonb_build_object('vehicleId', 'rc_1', 'renterId', (select v from t_ids where k = 'kay'), 'startAt', pg_temp.at(1), 'dueAt', pg_temp.at(3)));
select pg_temp.stopped('blocked renter with a new number, other spelling', 'same_person', 'renter_save', jsonb_build_object('name', ' kay  LEWIN', 'phone', '1', 'birthDate', '1985-04-12', 'licenceExpiry', '2030-01-01', 'licenceMark', 'm9'));
select pg_temp.stopped('only a manager says they are different people', 'needs_manager', 'renter_save', jsonb_build_object('name', 'Kay Lewin', 'phone', '1', 'birthDate', '1985-04-12', 'licenceExpiry', '2030-01-01', 'licenceMark', 'm9', 'differentFrom', jsonb_build_array((select v from t_ids where k = 'kay'))), '{rentals.manage}');
select pg_temp.stopped('licence runs out before the return (21)', 'stopped', 'book', jsonb_build_object('vehicleId', 'rc_1', 'renterId', (select v from t_ids where k = 'old'), 'startAt', pg_temp.at(1), 'dueAt', pg_temp.at(9)));
select pg_temp.stopped('too young, no reason (20)', 'needs_reason', 'book', jsonb_build_object('vehicleId', 'rc_1', 'renterId', (select v from t_ids where k = 'young'), 'startAt', pg_temp.at(1), 'dueAt', pg_temp.at(3)));
select pg_temp.stopped('too young, desk staff (20)', 'needs_manager', 'book', jsonb_build_object('vehicleId', 'rc_1', 'renterId', (select v from t_ids where k = 'young'), 'startAt', pg_temp.at(1), 'dueAt', pg_temp.at(3), 'overrideReason', 'ok'), '{rentals.manage,rentals.money}');

-- ── Booking ──
insert into t_ids values ('b1', pg_temp.book('rc_1', (select v from t_ids where k = 'devon'), 10, 13));
select pg_temp.eq('3 days is J$18,000', (select hire_minor from fleet.rentals where id = (select v::uuid from t_ids where k = 'b1')), 1800000::bigint);
select pg_temp.stopped('the same dates', 'taken', 'book', jsonb_build_object('vehicleId', 'rc_1', 'renterId', (select v from t_ids where k = 'devon'), 'startAt', pg_temp.at(12), 'dueAt', pg_temp.at(14)));
select pg_temp.stopped('inside the hours kept free', 'taken', 'book', jsonb_build_object('vehicleId', 'rc_1', 'renterId', (select v from t_ids where k = 'devon'), 'startAt', pg_temp.at(13.05), 'dueAt', pg_temp.at(14)));
select pg_temp.ok('after the hours kept free', pg_temp.book('rc_1', (select v from t_ids where k = 'devon'), 13.1, 14) is not null);
select pg_temp.stopped('pickup 8 days ago', 'wrong', 'book', jsonb_build_object('vehicleId', 'rc_2', 'renterId', (select v from t_ids where k = 'devon'), 'startAt', pg_temp.at(-8), 'dueAt', pg_temp.at(1)));
select pg_temp.stopped('pickup yesterday without a reason', 'needed', 'book', jsonb_build_object('vehicleId', 'rc_2', 'renterId', (select v from t_ids where k = 'devon'), 'startAt', pg_temp.at(-1), 'dueAt', pg_temp.at(1)));
select pg_temp.act('prices_save', '{"vehicleId": "rc_1", "offered": true, "dayMinor": 900000, "depositMinor": 2000000, "insuranceCoversHire": true}');
select pg_temp.eq('a new price leaves a saved booking alone', (fleet.rental_read_rental('fe000000-0000-4000-8000-00000000000a', jsonb_build_object('id', (select v from t_ids where k = 'b1'))) ->> 'dayMinor')::bigint, 600000::bigint);
-- One action sent twice (11)
do $$
declare c uuid := gen_random_uuid(); d jsonb := jsonb_build_object('id', (select v from t_ids where k = 'b1'), 'purpose', 'rental', 'amountMinor', 500000, 'method', 'cash'); a jsonb; b jsonb;
begin
  a := public.svc_rental_command('fe000000-0000-4000-8000-00000000000a', null, c, 'pay', d, pg_temp.rights());
  b := public.svc_rental_command('fe000000-0000-4000-8000-00000000000a', null, c, 'pay', d, pg_temp.rights());
  perform pg_temp.ok('the same payment twice is one row', a ->> 'paymentId' = b ->> 'paymentId' and (select count(*) = 1 from fleet.rental_payments where organization_id = 'fe000000-0000-4000-8000-00000000000a'));
end $$;
select pg_temp.stopped('an old copy of the screen', 'changed', 'cancel', jsonb_build_object('id', (select v from t_ids where k = 'b1'), 'version', 1, 'reason', 'x'));

-- ── Another company (16, 38) ──
select pg_temp.stopped('B opens A''s rental', 'not_found', 'cancel', jsonb_build_object('id', (select v from t_ids where k = 'b1'), 'reason', 'x'), pg_temp.rights(), 'fe000000-0000-4000-8000-00000000000b');
select pg_temp.stopped('B books with A''s renter', 'not_found', 'book', jsonb_build_object('vehicleId', 'rc_9', 'renterId', (select v from t_ids where k = 'devon'), 'startAt', pg_temp.at(1), 'dueAt', pg_temp.at(3)), pg_temp.rights(), 'fe000000-0000-4000-8000-00000000000b');
select pg_temp.stopped('B books A''s car', 'not_found', 'book', jsonb_build_object('vehicleId', 'rc_2', 'renterId', (select v from t_ids where k = 'devon'), 'startAt', pg_temp.at(1), 'dueAt', pg_temp.at(3)), pg_temp.rights(), 'fe000000-0000-4000-8000-00000000000b');
do $$ begin
  insert into fleet.rental_drivers (organization_id, rental_id, renter_id) values ('fe000000-0000-4000-8000-00000000000b', (select v::uuid from t_ids where k = 'b1'), (select v::uuid from t_ids where k = 'kay'));
  raise exception 'FAILED: B linked A''s records straight in the database';
exception when foreign_key_violation then raise notice 'ok: the database refuses another company''s link'; end $$;

-- ── Cancel and settle (31) ──
select pg_temp.stopped('more than is owed asks first', 'more_than_owed', 'pay', jsonb_build_object('id', (select v from t_ids where k = 'b1'), 'purpose', 'rental', 'amountMinor', 1300001, 'method', 'cash'));
select pg_temp.act('pay', jsonb_build_object('id', (select v from t_ids where k = 'b1'), 'purpose', 'deposit', 'amountMinor', 2000000, 'method', 'card', 'cardLast4', '4242'));
select pg_temp.act('charge', jsonb_build_object('id', (select v from t_ids where k = 'b1'), 'kind', 'discount', 'amountMinor', 100000, 'reason', 'Regular'));
select pg_temp.act('cancel', jsonb_build_object('id', (select v from t_ids where k = 'b1'), 'reason', 'Changed their mind'));
select pg_temp.eq('cancelled: no income', pg_temp.acc('rental_income', (select v from t_ids where k = 'b1')), 0::bigint);
select pg_temp.ok('cancelled: the car is free at once', fleet.rental_in_the_way('rc_1', tstzrange(pg_temp.at(10)::timestamptz, pg_temp.at(12)::timestamptz)) is null);
select pg_temp.eq('waits in money to settle', jsonb_array_length(public.svc_rental_read('fe000000-0000-4000-8000-00000000000a', 'bookings', '{"status": ["to_settle"]}') -> 'rows'), 1);
select pg_temp.stopped('a fee above the agreed one', 'too_much', 'settle', jsonb_build_object('id', (select v from t_ids where k = 'b1'), 'keepMinor', 300001, 'method', 'cash'));
select pg_temp.act('settle', jsonb_build_object('id', (select v from t_ids where k = 'b1'), 'keepMinor', 300000, 'method', 'cash'));
select pg_temp.ok('settled: nothing owed, nothing held, closed', pg_temp.owed(v) = 0 and pg_temp.held(v) = 0 and (select status = 'closed' from fleet.rentals where id = v::uuid)) from t_ids where k = 'b1';
select pg_temp.eq('settled: income is the fee', pg_temp.acc('rental_income', v), -300000::bigint) from t_ids where k = 'b1';
select pg_temp.eq('settled: money kept is the fee', pg_temp.acc('rental_clearing', v), 300000::bigint) from t_ids where k = 'b1';

-- ── Hand over (20, 22, 23) ──
insert into t_ids values ('r2', pg_temp.book('rc_2', (select v from t_ids where k = 'devon'), 0.05, 5.05));
select pg_temp.stopped('no photos', 'photos', 'hand_over', jsonb_build_object('id', (select v from t_ids where k = 'r2')));
select pg_temp.six((select v from t_ids where k = 'r2'), 'out', 50000, 8);
select pg_temp.stopped('deposit less than set, no reason', 'needs_reason', 'hand_over', jsonb_build_object('id', (select v from t_ids where k = 'r2')));
select pg_temp.act('step', jsonb_build_object('id', (select v from t_ids where k = 'r2'), 'kind', 'out', 'signatures', '[]'::jsonb));
select pg_temp.stopped('not signed', 'stopped', 'hand_over', jsonb_build_object('id', (select v from t_ids where k = 'r2'), 'overrideReason', 'x'));
select pg_temp.six((select v from t_ids where k = 'r2'), 'out', 50000, 8);
update fleet.vehicles set do_not_drive = true where id = 'rc_2';
select pg_temp.stopped('do not drive', 'stopped', 'hand_over', jsonb_build_object('id', (select v from t_ids where k = 'r2'), 'overrideReason', 'x'));
update fleet.vehicles set do_not_drive = false, payload_json = payload_json - 'fitnessExpiry' where id = 'rc_2';
select pg_temp.stopped('no fitness date', 'stopped', 'hand_over', jsonb_build_object('id', (select v from t_ids where k = 'r2'), 'overrideReason', 'x'));
update fleet.vehicles set payload_json = payload_json || jsonb_build_object('fitnessExpiry', (current_date + 400)::text) where id = 'rc_2';
update fleet.rental_car_terms set insurance_covers_hire = false where vehicle_id = 'rc_2';
select pg_temp.stopped('insurance for renting out not ticked', 'stopped', 'hand_over', jsonb_build_object('id', (select v from t_ids where k = 'r2'), 'overrideReason', 'x'));
update fleet.rental_car_terms set insurance_covers_hire = true where vehicle_id = 'rc_2';
update fleet.vehicles set current_driver_id = 'someone' where id = 'rc_2';
select pg_temp.stopped('car has a driver', 'stopped', 'hand_over', jsonb_build_object('id', (select v from t_ids where k = 'r2'), 'overrideReason', 'x'));
update fleet.vehicles set current_driver_id = null where id = 'rc_2';
select pg_temp.act('hand_over', jsonb_build_object('id', (select v from t_ids where k = 'r2'), 'payments', jsonb_build_array(jsonb_build_object('purpose', 'deposit', 'amountMinor', 2000000, 'method', 'cash'), jsonb_build_object('purpose', 'rental', 'amountMinor', 3000000, 'method', 'cash'))));
do $$ begin
  update fleet.vehicles set current_driver_id = 'someone' where id = 'rc_2';
  raise exception 'FAILED: a driver was put on a car that is out';
exception when others then if sqlerrm <> 'RENTAL:car_out' then raise; end if; raise notice 'ok: no driver on a car that is out'; end $$;
do $$ begin
  update fleet.rental_handovers set agreement_text = 'Other' where rental_id = (select v::uuid from t_ids where k = 'r2');
  raise exception 'FAILED: a signed agreement was changed';
exception when others then if sqlerrm <> 'RENTAL:signed' then raise; end if; raise notice 'ok: a signed agreement stays'; end $$;
select pg_temp.act('settings_save', '{"agreementText": "Terms two"}');
select pg_temp.ok('new wording leaves the signed one', (select agreement_text like 'Rental: R-%Renter: Devon Pryce, licence ending %Price: J$30,000 for 5 days%Terms one' from fleet.rental_handovers where rental_id = v::uuid)) from t_ids where k = 'r2';
select pg_temp.stopped('undo with money taken', 'money', 'undo_hand_over', jsonb_build_object('id', (select v from t_ids where k = 'r2'), 'reason', 'x'));
select pg_temp.stopped('booking a car that is out, over it', 'taken', 'book', jsonb_build_object('vehicleId', 'rc_2', 'renterId', (select v from t_ids where k = 'devon'), 'startAt', pg_temp.at(4), 'dueAt', pg_temp.at(6)));

-- ── Undo a hand-over (42) ──
insert into t_ids values ('u1', pg_temp.book('rc_3', (select v from t_ids where k = 'devon'), 0.05, 2));
select pg_temp.out((select v from t_ids where k = 'u1'), 100);
select pg_temp.act('undo_hand_over', jsonb_build_object('id', (select v from t_ids where k = 'u1'), 'reason', 'Wrong car'));
select pg_temp.ok('undone: booked again, photos and agreement kept', (select status = 'booked' from fleet.rentals where id = v::uuid) and (select count(*) = 6 from fleet.rental_photos where rental_id = v::uuid) and (select agreement_mark is not null and undone_at is not null from fleet.rental_handovers where rental_id = v::uuid)) from t_ids where k = 'u1';

-- ── Income by day (4, 5, 6) ──
update fleet.rental_car_terms set day_minor = 3334, week_minor = null, month_minor = 10000 where vehicle_id = 'rc_4';
insert into t_ids values ('d1', pg_temp.book('rc_4', (select v from t_ids where k = 'devon'), 0.05, 3.05));
select pg_temp.out((select v from t_ids where k = 'd1'), 100, 8, 3.5);
select fleet.rental_night_one('fe000000-0000-4000-8000-00000000000a');
select fleet.rental_night_one('fe000000-0000-4000-8000-00000000000a');
select pg_temp.eq('J$100.00 over 3 days, twice at night, after missed nights', array_agg(amount_minor order by n), array[3333, 3334, 3333]::bigint[]) from fleet.rental_days where rental_id = (select v::uuid from t_ids where k = 'd1');
select pg_temp.eq('each day on its own date', array_agg(day order by n), (select array[s, s + 1, s + 2] from (select fleet.rental_day_of(start_at) s from fleet.rentals where id = (select v::uuid from t_ids where k = 'd1')) z)) from fleet.rental_days where rental_id = (select v::uuid from t_ids where k = 'd1');
select pg_temp.eq('income is J$100.00', pg_temp.acc('rental_income', v), -10000::bigint) from t_ids where k = 'd1';

-- ── Overdue (33) ──
select pg_temp.stopped('an overdue car, any dates', 'taken', 'book', jsonb_build_object('vehicleId', 'rc_4', 'renterId', (select v from t_ids where k = 'devon'), 'startAt', pg_temp.at(60), 'dueAt', pg_temp.at(62)));
select pg_temp.eq('it shows as overdue', public.svc_rental_read('fe000000-0000-4000-8000-00000000000a', 'counts', '{}') ->> 'overdue', '1');

-- ── Back late, km and fuel (36) ── due half a day ago: 1 day late. 100 to 1100 km: 1000 - 200 x (3 + 1) = 200 over. 8/8 to 6/8 of 40 L at J$200.
select pg_temp.six((select v from t_ids where k = 'd1'), 'in', 50, 6);
select pg_temp.stopped('km below pickup', 'km_less', 'take_back', jsonb_build_object('id', (select v from t_ids where k = 'd1'), 'nextUse', 'ready'));
select pg_temp.six((select v from t_ids where k = 'd1'), 'in', 9100, 6);
select pg_temp.stopped('more than 1,500 km a day asks', 'km_high', 'take_back', jsonb_build_object('id', (select v from t_ids where k = 'd1'), 'nextUse', 'ready'));
select pg_temp.six((select v from t_ids where k = 'd1'), 'in', 1100, 6);
select pg_temp.act('take_back', jsonb_build_object('id', (select v from t_ids where k = 'd1'), 'nextUse', 'clean', 'damage', '[{"place": "Bonnet", "note": "Dent", "costToCome": true, "files": ["f/d"]}]'::jsonb));
select pg_temp.eq('late, km, fuel, damage to come', array_agg(kind || ' ' || amount_minor order by kind), array['damage 0', 'fuel 200000', 'km 600000', 'late 3334']) from fleet.rental_charges where rental_id = (select v::uuid from t_ids where k = 'd1');
select pg_temp.stopped('cost to come keeps it open', 'to_come', 'close', jsonb_build_object('id', (select v from t_ids where k = 'd1')));
select pg_temp.act('enter_cost', jsonb_build_object('chargeId', (select id from fleet.rental_charges where pending and organization_id = 'fe000000-0000-4000-8000-00000000000a'), 'amountMinor', 250000));
select pg_temp.stopped('owed keeps it open', 'owed', 'close', jsonb_build_object('id', (select v from t_ids where k = 'd1')));
select pg_temp.eq('owed is everything', pg_temp.owed(v), (10000 + 3334 + 600000 + 200000 + 250000)::bigint) from t_ids where k = 'd1';
select pg_temp.act('pay', jsonb_build_object('id', v, 'purpose', 'rental', 'amountMinor', 900000, 'method', 'transfer', 'reference', 'T1')) from t_ids where k = 'd1';
select pg_temp.stopped('desk staff write off', 'not_allowed', 'write_off', jsonb_build_object('id', (select v from t_ids where k = 'd1'), 'reason', 'x'), '{rentals.manage,rentals.money}');
select pg_temp.act('write_off', jsonb_build_object('id', v, 'reason', 'Can''t be found')) from t_ids where k = 'd1';
select pg_temp.eq('written off is a cost', pg_temp.acc('rental_writeoff', v), 163334::bigint) from t_ids where k = 'd1';
select pg_temp.act('close', jsonb_build_object('id', v)) from t_ids where k = 'd1';
select pg_temp.eq('closed: owed account is empty', pg_temp.acc('rental_owed', v), 0::bigint) from t_ids where k = 'd1';
select pg_temp.act('charge', jsonb_build_object('id', v, 'kind', 'other', 'amountMinor', 5000, 'reason', 'Key')) from t_ids where k = 'd1';
select pg_temp.eq('a late charge opens it again', (select status from fleet.rentals where id = v::uuid), 'returned') from t_ids where k = 'd1';

-- ── Discount and its undo (7), deposits (8, 11, 37) ──
select pg_temp.act('charge', jsonb_build_object('id', v, 'kind', 'discount', 'amountMinor', 5000, 'reason', 'Sorry')) from t_ids where k = 'd1';
select pg_temp.act('undo_charge', jsonb_build_object('chargeId', (select id from fleet.rental_charges where rental_id = v::uuid and kind = 'discount' and undoes is null), 'reason', 'No')) from t_ids where k = 'd1';
select pg_temp.eq('a discount and its undo leave income as it was', pg_temp.acc('rental_income', v), -(10000 + 3334 + 600000 + 200000 + 250000 + 5000)::bigint) from t_ids where k = 'd1';
select pg_temp.six((select v from t_ids where k = 'r2'), 'in', 50100, 8);
select pg_temp.act('take_back', jsonb_build_object('id', v, 'nextUse', 'ready')) from t_ids where k = 'r2';
select pg_temp.eq('back early: every day counted, price as agreed (35)', (select array[count(*), sum(amount_minor)]::bigint[] from fleet.rental_days where rental_id = v::uuid), array[5, 3000000]::bigint[]) from t_ids where k = 'r2';
select pg_temp.stopped('more deposit than is held', 'too_much', 'refund', jsonb_build_object('id', (select v from t_ids where k = 'r2'), 'purpose', 'deposit', 'amountMinor', 2000001, 'method', 'cash'));
select pg_temp.stopped('rent back when nothing extra was paid', 'too_much', 'refund', jsonb_build_object('id', (select v from t_ids where k = 'r2'), 'purpose', 'rental', 'amountMinor', 1, 'method', 'cash', 'reason', 'x'));
select pg_temp.act('refund', jsonb_build_object('id', v, 'purpose', 'deposit', 'amountMinor', 2000000, 'method', 'cash')) from t_ids where k = 'r2';
select pg_temp.act('close', jsonb_build_object('id', v)) from t_ids where k = 'r2';
select pg_temp.eq('deposit is never income, and is 0 when returned', array[pg_temp.acc('rental_deposits', v), pg_temp.acc('rental_income', v)], array[0, -3000000]::bigint[]) from t_ids where k = 'r2';

-- ── Extend, and change car on the road (36) ──
insert into t_ids values ('e1', pg_temp.book('rc_5', (select v from t_ids where k = 'devon'), 0.05, 5.05));
select pg_temp.out((select v from t_ids where k = 'e1'), 1000, 8, 2);
select fleet.rental_night_one('fe000000-0000-4000-8000-00000000000a');
select pg_temp.eq('2 of 5 days counted', (select sum(amount_minor)::bigint from fleet.rental_days where rental_id = v::uuid), 1200000::bigint) from t_ids where k = 'e1';
select pg_temp.stopped('a car that is out can''t be cut short', 'wrong', 'change_dates', jsonb_build_object('id', (select v from t_ids where k = 'e1'), 'dueAt', pg_temp.at(1)));
select pg_temp.act('change_dates', jsonb_build_object('id', v, 'dueAt', pg_temp.at(5.05))) from t_ids where k = 'e1';
select pg_temp.eq('7 days is a week, J$35,000', (select array[days, hire_minor] from fleet.rentals where id = v::uuid), array[7, 3500000]::bigint[]) from t_ids where k = 'e1';
select pg_temp.six(v, 'in', 1300, 4, 'rc_5'), pg_temp.six(v, 'out', 700, 8, 'rc_6') from t_ids where k = 'e1';
select pg_temp.act('swap_car', jsonb_build_object('id', v, 'vehicleId', 'rc_6', 'reason', 'Broke down')) from t_ids where k = 'e1';
select pg_temp.ok('swapped: first free, second held, fuel of the first charged', fleet.rental_in_the_way('rc_5', tstzrange(now(), now() + interval '1 day')) is null and fleet.rental_in_the_way('rc_6', tstzrange(now(), now() + interval '1 day')) is not null
  and (select amount_minor = 400000 from fleet.rental_charges where rental_id = v::uuid and kind = 'fuel')) from t_ids where k = 'e1';
select pg_temp.six(v, 'in', 900, 8, 'rc_6') from t_ids where k = 'e1';
select pg_temp.act('take_back', jsonb_build_object('id', v, 'nextUse', 'ready')) from t_ids where k = 'e1';
select pg_temp.eq('extended: 7 days that add up to the new price', (select array[count(*), sum(amount_minor)]::bigint[] from fleet.rental_days where rental_id = v::uuid), array[7, 3500000]::bigint[]) from t_ids where k = 'e1';
select pg_temp.eq('no extra km: 300 + 200 of 1,400', (select count(*) from fleet.rental_charges where rental_id = v::uuid and kind = 'km'), 0::bigint) from t_ids where k = 'e1';

-- ── Shop jobs (34) ──
insert into t_ids values ('s1', pg_temp.book('rc_7', (select v from t_ids where k = 'devon'), 1, 2));
insert into fleet.service_work_orders (id, organization_id, vehicle_id, status, shop_name) values ('fe000000-0000-4000-8000-0000000000c1', 'fe000000-0000-4000-8000-00000000000a', 'rc_7', 'at_shop', 'Ken''s');
select pg_temp.eq('a shop job over a booking: both kept, marked', (select count(*) from fleet.rental_holds where vehicle_id = 'rc_7' and released_at is null and (kind = 'rental' or clash)), 2::bigint);
select pg_temp.stopped('nobody else gets in', 'taken', 'book', jsonb_build_object('vehicleId', 'rc_7', 'renterId', (select v from t_ids where k = 'devon'), 'startAt', pg_temp.at(2.5), 'dueAt', pg_temp.at(2.8)));
select pg_temp.eq('it is in To check', jsonb_array_length(public.svc_rental_read('fe000000-0000-4000-8000-00000000000a', 'to_check', '{}') -> 'clashes'), 1);
update fleet.service_work_orders set status = 'done' where id = 'fe000000-0000-4000-8000-0000000000c1';
select pg_temp.eq('job done: only the booking holds the car', (select count(*) from fleet.rental_holds where vehicle_id = 'rc_7' and released_at is null), 1::bigint);

-- ── Missed pickup (31) and the clean-up (40) ──
update fleet.rentals set start_at = now() - interval '30 hours' where id = (select v::uuid from t_ids where k = 's1');
update fleet.renters set purge_on = current_date - 1, licence_front_file = 'lic/front' where id = (select v::uuid from t_ids where k = 'old');
select fleet.rental_night_one('fe000000-0000-4000-8000-00000000000a');
select pg_temp.eq('missed pickup lets the car go', (select status from fleet.rentals where id = v::uuid), 'no_show') from t_ids where k = 's1';
select pg_temp.ok('licence details gone, photo in line to be deleted', (select licence_code is null and licence_mark is null and licence_front_file is null and name = 'Expired Man' from fleet.renters where id = v::uuid) and exists (select 1 from fleet.rental_file_purges where file = 'lic/front')) from t_ids where k = 'old';

-- ── Bank lines (12) ──
insert into fleet.money_accounts (id, organization_id, bank_name, nickname, kind) values ('fe000000-0000-4000-8000-0000000000d1', 'fe000000-0000-4000-8000-00000000000a', 'Bank', 'Main', 'bank');
insert into fleet.statement_uploads (id, organization_id, account_id, file_name, file_sha256, format) values ('fe000000-0000-4000-8000-0000000000d2', 'fe000000-0000-4000-8000-00000000000a', 'fe000000-0000-4000-8000-0000000000d1', 'x.csv', 'rental-check', 'csv');
insert into t_ids values ('k1', pg_temp.book('rc_8', (select v from t_ids where k = 'devon'), 20, 23));
select pg_temp.act('pay', jsonb_build_object('id', v, 'purpose', 'rental', 'amountMinor', a, 'method', 'cash')) from t_ids, unnest(array[100000, 200000, 300033]) a where k = 'k1';
insert into fleet.statement_lines (id, organization_id, account_id, upload_id, posted_on, description, display_text, amount, fingerprint, kind, status)
select ('fe000000-0000-4000-8000-0000000000e' || n)::uuid, 'fe000000-0000-4000-8000-00000000000a', 'fe000000-0000-4000-8000-0000000000d1', 'fe000000-0000-4000-8000-0000000000d2', current_date, 'DEPOSIT', 'Deposit', a, 'rc' || n, 'other_in', 'to_review' from (values (1, 6000.33), (2, 6000.33), (3, 6000.34)) z (n, a);
create function pg_temp.three(p_line integer) returns jsonb language sql as $$ select jsonb_build_object('lineId', 'fe000000-0000-4000-8000-0000000000e' || p_line, 'paymentIds', (select jsonb_agg(id) from fleet.rental_payments where rental_id = (select v::uuid from t_ids where k = 'k1') and undoes is null)) $$;
select pg_temp.stopped('a cent out is not a match', 'total', 'bank_match', pg_temp.three(3));
select pg_temp.act('bank_match', pg_temp.three(1));
select pg_temp.ok('matched: one record on the line', (select status = 'linked' and link_type = 'rental_money' from fleet.statement_lines where id = 'fe000000-0000-4000-8000-0000000000e1'));
select pg_temp.stopped('the same payments on a second line', 'changed', 'bank_match', pg_temp.three(2));
select pg_temp.stopped('undo a banked payment', 'banked', 'undo_payment', jsonb_build_object('paymentId', (select id from fleet.rental_payments where rental_id = (select v::uuid from t_ids where k = 'k1') limit 1), 'reason', 'x'));
select pg_temp.act('bank_unmatch', '{"lineId": "fe000000-0000-4000-8000-0000000000e1"}');
select pg_temp.act('bank_match', pg_temp.three(1));
select pg_temp.eq('unmatched and matched again', (select count(*) from fleet.rental_banking_payments where undone_at is null), 3::bigint);

-- ── The whole company adds up (9) ──
select pg_temp.eq('owed account = owed on every rental, days used only', pg_temp.acc('rental_owed'), (select sum(m.owed - case when r.hire_counts then r.hire_minor - coalesce((select sum(d.amount_minor) from fleet.rental_days d where d.rental_id = r.id), 0) else 0 end)::bigint from fleet.rentals r join fleet.rental_money('fe000000-0000-4000-8000-00000000000a') m on m.rental_id = r.id where r.organization_id = 'fe000000-0000-4000-8000-00000000000a'));
select pg_temp.eq('deposits account = deposits held', -pg_temp.acc('rental_deposits'), (select sum(deposit_held)::bigint from fleet.rental_money('fe000000-0000-4000-8000-00000000000a')));

-- ── Rights (17, 18) ──
select pg_temp.stopped('a viewer books', 'not_allowed', 'book', '{}', '{rentals.view}');
select pg_temp.stopped('an accountant books', 'not_allowed', 'book', '{}', '{rentals.view,rentals.money}');
select pg_temp.stopped('desk staff change prices (43)', 'not_allowed', 'prices_save', '{}', '{rentals.view,rentals.manage,rentals.money}');
select pg_temp.ok('no rights on any rental table or function', not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'fleet' and (c.relname like 'rental%' or c.relname = 'renters') and c.relkind = 'r'
    and (not c.relrowsecurity or has_table_privilege('anon', c.oid, 'select,insert,update,delete') or has_table_privilege('authenticated', c.oid, 'select,insert,update,delete')))
  and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where ((n.nspname = 'fleet' and p.proname like 'rental\_%') or (n.nspname = 'public' and p.proname like 'svc\_rental\_%')) and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))));
do $$ begin update public.organizations set service_lines = '{rideshare}' where id = 'fe000000-0000-4000-8000-00000000000a'; raise exception 'FAILED: Rental switched off with rentals open';
exception when others then if sqlerrm <> 'RENTAL:still_open' then raise; end if; raise notice 'ok: Rental can''t be switched off with rentals open'; end $$;
select pg_temp.ok('every read answers', jsonb_typeof(public.svc_rental_read('fe000000-0000-4000-8000-00000000000a', w, d)) is not null) from (values ('calendar', '{}'::jsonb), ('bookings', '{"q": "devon"}'), ('prices', '{}'), ('settings', '{}'), ('renters', '{"q": "482"}'), ('car', '{"vehicleId": "rc_5"}'), ('bank_choices', '{}'), ('price_example', '{"dayMinor": 600000}'),
  ('free', jsonb_build_object('startAt', pg_temp.at(1), 'dueAt', pg_temp.at(3))), ('renter', jsonb_build_object('id', (select v from t_ids where k = 'devon'))), ('rental', jsonb_build_object('id', (select v from t_ids where k = 'e1')))) x (w, d);
select pg_temp.ok('no licence code in any answer (19)', not exists (select 1 from (select public.svc_rental_read('fe000000-0000-4000-8000-00000000000a', w, d)::text as j from (values ('bookings', '{}'::jsonb), ('renters', '{}'), ('renter', jsonb_build_object('id', (select v from t_ids where k = 'devon'))), ('rental', jsonb_build_object('id', (select v from t_ids where k = 'e1')))) x (w, d)) y where j like '%coded%'));
-- ── Tolls (13 to 15, 17, 29, 32) ──
insert into fleet.vehicles (id, organization_id, legacy_kv_id, license_plate, make, model, year, service_lines, payload_json)
select 'rt_' || n, 'fe000000-0000-4000-8000-00000000000a', 'rt_' || n, 'RT0' || n, 'Toyota', 'Roomy', 2019, '{rental}',
  jsonb_build_object('fitnessExpiry', (current_date + 400)::text, 'registrationExpiry', (current_date + 400)::text, 'insuranceExpiry', (current_date + 400)::text) from generate_series(1, 3) n;
select pg_temp.act('prices_save', jsonb_build_object('vehicleId', 'rt_' || n, 'offered', true, 'dayMinor', 600000, 'insuranceCoversHire', true)) from generate_series(1, 3) n;
insert into fleet.drivers (id, organization_id, name, legacy_kv_id) values ('rt-driver', 'fe000000-0000-4000-8000-00000000000a', 'Toll Driver', 'driver:rt-driver');
insert into toll.switch_state (organization_id, tolls_v2) values ('fe000000-0000-4000-8000-00000000000a', true) on conflict (organization_id) do update set tolls_v2 = true;
select toll_system.ensure_accounts('fe000000-0000-4000-8000-00000000000a');
create function pg_temp.toll(p_ref text, p_car text, p_at timestamptz, p_minor bigint, p_precision text default 'minute', p_driver text default 'rt-driver') returns text language sql as $$
  select toll_system.system_import('fe000000-0000-4000-8000-00000000000a', 'tag_statement', jsonb_build_array(jsonb_build_object('source_ref', p_ref, 'occurred_at', p_at, 'amount_minor', p_minor,
    'vehicle_id', p_car, 'driver_id', p_driver, 'time_precision', p_precision, 'evidence', jsonb_build_object('plaza_name', 'Portmore'))), 'imp-' || p_ref, 'check') #>> '{report,0,id}' $$;
create function pg_temp.toll_fine(p_what text) returns void language plpgsql as $$
declare x record; begin
  for x in select * from toll_system.nightly_checks('fe000000-0000-4000-8000-00000000000a') loop if not x.ok then raise exception 'FAILED: % : % %', p_what, x.name, x.detail; end if; end loop;
  raise notice 'ok: % (the nightly toll check agrees)', p_what; end $$;
create function pg_temp.toll_on(p_toll text) returns text language sql as $$ select (fleet.rental_toll_live('fe000000-0000-4000-8000-00000000000a', p_toll::uuid)).rental_id::text $$;
create function pg_temp.driver_owes(p_week date) returns bigint language sql as $$
  select coalesce((select (l ->> 'owesFleetMinor')::bigint from jsonb_array_elements(toll_system.week_result_live('fe000000-0000-4000-8000-00000000000a', p_week) -> 'drivers') l where l ->> 'driverId' = 'rt-driver'), 0) $$;

-- A toll already on a driver, in a week that is closed before the rental is entered.
create temp table t_week on commit drop as select ledger.jamaica_week_start(now() - interval '20 days') as w;
insert into t_ids values ('closed_toll', pg_temp.toll('T-closed', 'rt_1', (select (w + time '12:00') at time zone 'America/Jamaica' + interval '3 days' from t_week), 50000));
select toll_write.do_bear('fe000000-0000-4000-8000-00000000000a', (select id from toll.decisions where command_id = 'imp-T-closed'), 'bear-1', jsonb_build_object('charge_id', v, 'expected_charge_version', (select version from toll.charges where id = v::uuid)), 'driver') from t_ids where k = 'closed_toll';
select toll_write.intent_seal_week('fe000000-0000-4000-8000-00000000000a', (select id from toll.decisions where command_id = 'imp-T-closed'), 'seal-1', jsonb_build_object('week_key', w, 'expected_week_version', 0)) from t_week;
select pg_temp.toll_fine('before the renter');
insert into t_ids values ('tr1', pg_temp.book('rt_1', (select v from t_ids where k = 'devon'), 0.05, 30));
select pg_temp.out(v, 1000, 8, 25) from t_ids where k = 'tr1';
create temp table t_was on commit drop as select toll_system.week_hash('fe000000-0000-4000-8000-00000000000a', w) as h, pg_temp.driver_owes(w) as owes from t_week;
select fleet.rental_attach_tolls('fe000000-0000-4000-8000-00000000000a');
select pg_temp.eq('closed week: the renter is charged', pg_temp.toll_on((select v from t_ids where k = 'closed_toll')), (select v from t_ids where k = 'tr1'));
select pg_temp.ok('closed week: its figures stay the same', (select h = toll_system.week_hash('fe000000-0000-4000-8000-00000000000a', w) and owes = 50000 from t_was, t_week));
select pg_temp.eq('closed week: the driver gets it back in the open week', (select pg_temp.driver_owes(w + 7) from t_week), -50000::bigint);
select pg_temp.toll_fine('closed week, renter pays');
select fleet.rental_attach_tolls('fe000000-0000-4000-8000-00000000000a');
select pg_temp.eq('run twice: charged once', (select count(*) from fleet.rental_charges where toll_charge_id = (select v::uuid from t_ids where k = 'closed_toll')), 1::bigint);
select pg_temp.act('toll_not_renter', jsonb_build_object('tollId', v, 'reason', 'His own')) from t_ids where k = 'closed_toll';
select pg_temp.eq('not a renter: the driver owes it again', (select pg_temp.driver_owes(w + 7) from t_week), 0::bigint);
select pg_temp.toll_fine('closed week, undone');
select pg_temp.act('toll_pick', jsonb_build_object('tollId', (select v from t_ids where k = 'closed_toll'), 'id', (select v from t_ids where k = 'tr1')));
select pg_temp.eq('picked again: back to the renter', (select pg_temp.driver_owes(w + 7) from t_week), -50000::bigint);

-- During the rental, one minute before it, and a statement imported after the car was given to a driver.
insert into t_ids values ('tr2', pg_temp.book('rt_2', (select v from t_ids where k = 'devon'), 0.05, 2.05));
select pg_temp.out(v, 1000, 8, 9) from t_ids where k = 'tr2';
create temp table t_out on commit drop as select at from fleet.rental_handovers where rental_id = (select v::uuid from t_ids where k = 'tr2') and kind = 'out' and done_at is not null;
insert into t_ids values ('during', pg_temp.toll('T-during', 'rt_2', (select at + interval '1 day' from t_out), 32000)), ('before', pg_temp.toll('T-before', 'rt_2', (select at - interval '1 minute' from t_out), 32000));
select pg_temp.ok('a toll during the rental: the renter''s, and no driver', pg_temp.toll_on(v) = (select v from t_ids where k = 'tr2') and (select driver_id is null from toll.charges where id = v::uuid)) from t_ids where k = 'during';
select pg_temp.ok('a toll one minute before: stays with the driver', pg_temp.toll_on(v) is null and (select driver_id = 'rt-driver' from toll.charges where id = v::uuid)) from t_ids where k = 'before';
insert into t_ids values ('day_whole', pg_temp.toll('T-day2', 'rt_2', (select (fleet.rental_day_of(at) + 2 + time '12:00') at time zone 'America/Jamaica' from t_out), 32000, 'date_only')),
  ('day_change', pg_temp.toll('T-day0', 'rt_2', (select (fleet.rental_day_of(at) + time '12:00') at time zone 'America/Jamaica' from t_out), 32000, 'date_only'));
select pg_temp.eq('a date-only toll on a whole day with one renter: theirs', pg_temp.toll_on(v), (select v from t_ids where k = 'tr2')) from t_ids where k = 'day_whole';
select pg_temp.ok('a date-only toll on a change-over day: waits for a person', pg_temp.toll_on(v) is null and (select answer = 'waiting' from fleet.rental_toll_answers where toll_charge_id = v::uuid)) from t_ids where k = 'day_change';
select pg_temp.ok('To check lists it with who it could be', fleet.rental_read_to_check('fe000000-0000-4000-8000-00000000000a', '{}') #>> '{tolls,0,id}' = v and jsonb_array_length(fleet.rental_read_to_check('fe000000-0000-4000-8000-00000000000a', '{}') #> '{tolls,0,choices}') = 1) from t_ids where k = 'day_change';
select pg_temp.toll_fine('tolls during a rental');
select pg_temp.act('toll_not_renter', jsonb_build_object('tollId', v)) from t_ids where k = 'day_change';
select pg_temp.ok('trip matching leaves a renter''s toll alone', fleet.rental_owns_toll('fe000000-0000-4000-8000-00000000000a', (select v::uuid from t_ids where k = 'during')) and not fleet.rental_owns_toll('fe000000-0000-4000-8000-00000000000a', (select v::uuid from t_ids where k = 'before')) and not fleet.rental_owns_toll('fe000000-0000-4000-8000-00000000000a', (select v::uuid from t_ids where k = 'day_change')));
select pg_temp.eq('the Tolls screen can''t take it off by itself', (select 1 where exists (select 1 from fleet.rental_charges where toll_charge_id = (select v::uuid from t_ids where k = 'during'))), 1);
-- Income and cost on the same day, so profit doesn't move.
select pg_temp.ok('same date on both sides', (select bool_and(e.effective_at = c.posted_at) from fleet.rental_charges c join ledger.entries e on e.reference_type = 'toll' and e.metadata ->> 'charge_id' = c.toll_charge_id::text and e.metadata ->> 'toll_rule' = 'P8_allocate_fleet' where c.toll_charge_id in (select v::uuid from t_ids where k in ('during', 'day_whole'))));
select pg_temp.eq('what renters'' tolls cost is what they paid for them', ledger.toll_rental_cost('fe000000-0000-4000-8000-00000000000a', current_date - 40, current_date + 1),
  (select sum(case when undoes is null then amount_minor else -amount_minor end)::bigint from fleet.rental_charges where organization_id = 'fe000000-0000-4000-8000-00000000000a' and kind = 'toll'));
-- Moved to another car, and to a car nobody rented.
select pg_temp.eq('moved to a car nobody rented', pg_temp.act('toll_move', jsonb_build_object('tollId', v, 'vehicleId', 'rt_3')) ->> 'went', 'tolls') from t_ids where k = 'day_whole';
select pg_temp.eq('moved back: the renter''s again', pg_temp.act('toll_move', jsonb_build_object('tollId', v, 'vehicleId', 'rt_2')) ->> 'went', 'renter') from t_ids where k = 'day_whole';
select pg_temp.toll_fine('moved twice');
-- A late toll opens a closed rental again.
select pg_temp.six((select v from t_ids where k = 'tr2'), 'in', 1100, 8);
select pg_temp.act('take_back', jsonb_build_object('id', v, 'nextUse', 'ready')) from t_ids where k = 'tr2';
select pg_temp.act('pay', jsonb_build_object('id', v, 'purpose', 'rental', 'amountMinor', pg_temp.owed(v), 'method', 'cash')) from t_ids where k = 'tr2';
select pg_temp.act('close', jsonb_build_object('id', v)) from t_ids where k = 'tr2';
insert into t_ids values ('late', pg_temp.toll('T-late', 'rt_2', (select at + interval '26 hours' from t_out), 41000));
select pg_temp.ok('a late toll opens the closed rental again', (select status = 'returned' from fleet.rentals where id = v::uuid) and pg_temp.owed(v) = 41000) from t_ids where k = 'tr2';
select pg_temp.stopped('another company''s toll', 'not_found', 'toll_pick', jsonb_build_object('tollId', (select v from t_ids where k = 'late'), 'id', (select v from t_ids where k = 'b1')), pg_temp.rights(), 'fe000000-0000-4000-8000-00000000000b');

-- ── Statements (10, 29) ──
create function pg_temp.totals(p_line text) returns jsonb language sql as $$ select ledger.business_finance_totals('fe000000-0000-4000-8000-00000000000a', current_date - 60, current_date + 60, p_line, null) $$;
select pg_temp.ok('rental income: every rental entry, with its sign', (pg_temp.totals(null) #>> '{money,rentalIncome}')::numeric * 100 = -pg_temp.acc('rental_income') and pg_temp.acc('rental_income') < 0);
select pg_temp.eq('the Rental view shows the same', pg_temp.totals('rental') #>> '{money,rentalIncome}', pg_temp.totals(null) #>> '{money,rentalIncome}');
select pg_temp.eq('the Rideshare view shows none of it', (pg_temp.totals('rideshare') #>> '{money,rentalIncome}')::numeric, 0::numeric);
do $$
declare x jsonb := public.svc_fs_rental_extras('fe000000-0000-4000-8000-00000000000a', current_date - 60, current_date + 1); b numeric;
begin
  select coalesce(sum(amount), 0) into b from fleet.statement_lines where organization_id = 'fe000000-0000-4000-8000-00000000000a' and link_type = 'rental_money';
  perform pg_temp.eq('Balance Sheet: what is owned less what is owed is the profit',
    round(((x ->> 'notBanked')::numeric + b + (x ->> 'owedByRenters')::numeric - (x ->> 'paidAhead')::numeric - (x ->> 'deposits')::numeric) * 100)::bigint,
    -(pg_temp.acc('rental_income') + pg_temp.acc('rental_writeoff')));
  perform pg_temp.ok('Balance Sheet: every line has something in it', (x ->> 'notBanked')::numeric > 0 and (x ->> 'owedByRenters')::numeric > 0 and (x ->> 'paidAhead')::numeric > 0 and b > 0);
end $$;

-- ── Agreement gaps and files ────────────────────────────────────────────────────────────────────
do $$
declare o uuid := 'fe000000-0000-4000-8000-00000000000a'; v_id text; v jsonb; v_car text; v_who text; v_text text;
begin
  select v.id into v_car from fleet.vehicles v join fleet.rental_car_terms t on t.vehicle_id = v.id where v.organization_id = o::text and t.offered and not exists (select 1 from fleet.rental_holds h where h.vehicle_id = v.id and h.released_at is null) limit 1;
  v_who := (select t.v from t_ids t where k = 'devon');
  perform pg_temp.act('settings_save', '{"agreementText": "I, {Renter name}, take the {Car} for {Price} with {Deposit} held, {Dates}."}');
  v_id := public.svc_rental_command(o, null, gen_random_uuid(), 'book', jsonb_build_object('vehicleId', v_car, 'renterId', v_who, 'startAt', now() + interval '1 minute', 'dueAt', now() + interval '2 days'), pg_temp.rights()) ->> 'id';
  v := public.svc_rental_read(o, 'agreement', jsonb_build_object('id', v_id));
  perform pg_temp.ok('the wording gaps are filled', v ->> 'wording' like 'I, Devon Pryce, take the % for J$% held, % to %.' and v ->> 'wording' not like '%{%');
  perform pg_temp.six(v_id, 'out', 900000, 8);
  perform pg_temp.act('step', jsonb_build_object('id', v_id, 'kind', 'out', 'signatures', jsonb_build_array(jsonb_build_object('renterId', v_who, 'name', 'x', 'file', 'rental-files/sig1.png', 'textMark', v ->> 'textMark'))));
  perform pg_temp.act('settings_save', '{"agreementText": "Other words."}');
  perform pg_temp.stopped('signed, then the wording changed', 'sign_again', 'hand_over', jsonb_build_object('id', v_id, 'overrideReason', 'test'));
  perform public.svc_rental_file_sent(o, 'rental-files/sig1.png'), public.svc_rental_file_sent(o, 'rental-files/lost.jpg');
  perform pg_temp.eq('a file sent just now is never deleted', public.svc_rental_files_due(100) @> '["rental-files/lost.jpg"]', false);
  update fleet.rental_file_purges set not_before = now() where file like 'rental-files/%';
  v := public.svc_rental_files_due(500);
  perform pg_temp.ok('two days later only the unused one goes', v @> '["rental-files/lost.jpg"]' and not v @> '["rental-files/sig1.png"]');
  perform pg_temp.eq('it stays on the list until it is really gone', (select count(*) from fleet.rental_file_purges where file like 'rental-files/%'), 1::bigint);
  perform pg_temp.eq('then it comes off', public.svc_rental_files_gone(array['rental-files/lost.jpg']), 1);
end $$;

-- ── What the code review found ──────────────────────────────────────────────────────────────────
select pg_temp.eq('a car''s own income: the first car keeps its days after a swap', (fleet.rental_read_car('fe000000-0000-4000-8000-00000000000a', jsonb_build_object('vehicleId', c)) ->> 'incomeMinor')::bigint,
  (select coalesce(sum(case when e.metadata ->> 'direction' = 'outflow' then -e.amount_minor else e.amount_minor end), 0)::bigint from ledger.entries e where e.organization_id = 'fe000000-0000-4000-8000-00000000000a' and e.metadata ->> 'category' = 'Hire' and e.metadata ->> 'vehicleId' = c)) from (values ('rc_5'), ('rc_6')) x (c);
select pg_temp.ok('and both cars earned something', (select count(distinct vehicle_id) = 2 and min(amount_minor) > 0 from fleet.rental_days where rental_id = (select v::uuid from t_ids where k = 'e1')));
do $$
declare o uuid := 'fe000000-0000-4000-8000-00000000000a'; v_car text := 'rv_1'; v_id text; v_two text; v_who text; v_new text; v jsonb; v_charge text;
begin
  insert into fleet.vehicles (id, organization_id, legacy_kv_id, license_plate, make, model, year, service_lines, payload_json)
  select 'rv_' || n, o::text, 'rv_' || n, 'RV0' || n, 'Toyota', 'Roomy', 2019, '{rental}', jsonb_build_object('fitnessExpiry', (current_date + 400)::text, 'registrationExpiry', (current_date + 400)::text, 'insuranceExpiry', (current_date + 400)::text) from generate_series(1, 4) n;
  perform pg_temp.act('prices_save', jsonb_build_object('vehicleId', 'rv_' || n, 'offered', true, 'dayMinor', case when n = 2 then 90000 else 500000 end, 'insuranceCoversHire', true, 'insuranceFile', 'rental-files/paper' || n || '.pdf')) from generate_series(1, 4) n;

  -- A renter who comes back after their licence was removed.
  v_who := pg_temp.renter('Back Again', 'rv-m1', '{"licenceFrontFile": "rental-licences/one.jpg"}');
  update fleet.renters set purge_on = current_date - 30 where id = v_who::uuid;
  perform fleet.rental_night_one(o);
  perform pg_temp.ok('kept 12 months, then removed', (select licence_code is null from fleet.renters where id = v_who::uuid));
  perform pg_temp.act('renter_save', jsonb_build_object('id', v_who, 'name', 'Back Again', 'phone', '1', 'birthDate', '1985-04-12', 'licenceExpiry', (current_date + 700)::text, 'licenceMark', 'rv-m1', 'licenceCode', 'coded', 'licenceLast3', '482', 'licenceFrontFile', 'rental-licences/two.jpg'));
  perform fleet.rental_night_one(o);
  perform pg_temp.ok('entered again: still there the next morning', (select licence_code = 'coded' and purge_on > current_date + 300 from fleet.renters where id = v_who::uuid));
  delete from fleet.rental_file_purges where organization_id = o;
  perform pg_temp.act('renter_save', jsonb_build_object('id', v_who, 'name', 'Back Again', 'phone', '1', 'birthDate', '1985-04-12', 'licenceExpiry', (current_date + 700)::text, 'licenceFrontFile', 'rental-licences/three.jpg'));
  perform pg_temp.act('prices_save', '{"vehicleId": "rv_1", "offered": true, "dayMinor": 500000, "insuranceCoversHire": true, "insuranceFile": "rental-files/newpaper.pdf"}');
  v := public.svc_rental_files_due(500);
  perform pg_temp.ok('a replaced licence photo and insurance paper are deleted, the new ones are not', v @> '["rental-licences/two.jpg", "rental-files/paper1.pdf"]' and not v ?| array['rental-licences/three.jpg', 'rental-files/newpaper.pdf']);

  -- A discount can't outgrow the price.
  v_id := pg_temp.book(v_car, v_who, 20, 26);
  perform pg_temp.act('charge', jsonb_build_object('id', v_id, 'kind', 'discount', 'amountMinor', 600000, 'reason', 'Regular'));
  perform pg_temp.stopped('cut short below the discount', 'discount', 'change_dates', jsonb_build_object('id', v_id, 'startAt', pg_temp.at(20), 'dueAt', pg_temp.at(21)));
  perform pg_temp.stopped('moved to a car cheaper than the discount', 'discount', 'change_car', jsonb_build_object('id', v_id, 'vehicleId', 'rv_2'));
  v := pg_temp.act('charge', jsonb_build_object('id', v_id, 'kind', 'other', 'amountMinor', 3000000, 'reason', 'Trailer'));
  perform pg_temp.act('charge', jsonb_build_object('id', v_id, 'kind', 'discount', 'amountMinor', 3000000, 'reason', 'Regular'));
  perform pg_temp.stopped('a charge taken off from under the discount', 'discount', 'undo_charge', jsonb_build_object('chargeId', v ->> 'chargeId', 'reason', 'x'));

  -- Photos of a hand-over that is thrown away with a car change.
  delete from fleet.rental_file_purges where organization_id = o;
  v_two := pg_temp.book('rv_3', v_who, 40, 42);
  perform pg_temp.act('step', jsonb_build_object('id', v_two, 'kind', 'out', 'photos', '[{"side": "front", "file": "rental-files/f1.jpg"}]'::jsonb, 'marks', '[{"id": "m", "file": "rental-files/m1.jpg"}]'::jsonb));
  perform pg_temp.act('step', jsonb_build_object('id', v_two, 'kind', 'out', 'photos', '[{"side": "front", "file": "rental-files/f2.jpg"}]'::jsonb));
  v := public.svc_rental_files_due(500);
  perform pg_temp.ok('a photo taken again: the first one goes', v ? 'rental-files/f1.jpg' and not v ?| array['rental-files/f2.jpg', 'rental-files/m1.jpg']);
  perform pg_temp.act('change_car', jsonb_build_object('id', v_two, 'vehicleId', 'rv_4'));
  perform pg_temp.ok('the car changed: its photos and marks go', public.svc_rental_files_due(500) @> '["rental-files/f2.jpg", "rental-files/m1.jpg"]');

  -- A ticket on the wrong rental, and fields only the server may set.
  v_id := pg_temp.book(v_car, v_who, 0.05, 3);
  perform pg_temp.out(v_id, 100, 8, 1);
  v := pg_temp.act('charge', jsonb_build_object('id', v_id, 'kind', 'ticket', 'ticketNumber', 'RV 1234', 'happenedAt', now() - interval '2 hours', 'amountMinor', 5000, 'settlesId', gen_random_uuid(), 'sourceKey', 'mine', 'sum', 'mine'));
  perform pg_temp.ok('only the server says what a charge settles', (select settles_id is null and sum_shown is null and source_key like 'ticket:RV1234:%' from fleet.rental_charges where id = (v ->> 'chargeId')::uuid));
  perform pg_temp.stopped('the same ticket twice', 'done_already', 'charge', jsonb_build_object('id', v_id, 'kind', 'ticket', 'ticketNumber', 'rv1234', 'happenedAt', now() - interval '2 hours', 'amountMinor', 5000));
  perform pg_temp.act('undo_charge', jsonb_build_object('chargeId', v ->> 'chargeId', 'reason', 'Wrong rental'));
  perform pg_temp.ok('taken off, then added again', pg_temp.act('charge', jsonb_build_object('id', v_id, 'kind', 'ticket', 'ticketNumber', 'RV1234', 'happenedAt', now() - interval '2 hours', 'amountMinor', 5000)) ? 'chargeId');

  -- Longer, after a swap to a car whose off-road mark ended an hour before and isn't tidied away yet.
  insert into fleet.rental_holds (organization_id, vehicle_id, kind, during, reason) values (o, 'rv_3', 'off_road', tstzrange(now() - interval '5 hours', now() - interval '1 hour'), 'Tyre');
  perform pg_temp.six(v_id, 'in', 200, 8, v_car), pg_temp.six(v_id, 'out', 50, 8, 'rv_3');
  perform pg_temp.act('swap_car', jsonb_build_object('id', v_id, 'vehicleId', 'rv_3', 'reason', 'Broke down'));
  perform pg_temp.ok('longer after a swap', pg_temp.act('change_dates', jsonb_build_object('id', v_id, 'dueAt', pg_temp.at(5))) ? 'version');

  -- A signature without the mark of what was read counts as not signed.
  v_two := pg_temp.book('rv_2', v_who, 0.05, 2);
  perform pg_temp.six(v_two, 'out', 100, 8);
  update fleet.rental_handovers set signatures = (select jsonb_agg(g - 'textMark') from jsonb_array_elements(signatures) g) where rental_id = v_two::uuid;
  perform pg_temp.stopped('signed without the wording''s mark', 'sign_again', 'hand_over', jsonb_build_object('id', v_two, 'overrideReason', 'x'));

  -- Settle: what is owed comes off the deposit first.
  perform pg_temp.act('pay', jsonb_build_object('id', v_two, 'purpose', 'deposit', 'amountMinor', 500000, 'method', 'cash'));
  perform pg_temp.act('charge', jsonb_build_object('id', v_two, 'kind', 'other', 'amountMinor', 200000, 'reason', 'Key'));
  perform pg_temp.act('cancel', jsonb_build_object('id', v_two, 'reason', 'x'));
  perform pg_temp.act('settle', jsonb_build_object('id', v_two, 'keepMinor', 0, 'method', 'cash'));
  perform pg_temp.ok('settled: J$2,000 kept, J$3,000 given back', (select sum(amount_minor) filter (where kind = 'deposit_out') = 300000 and sum(amount_minor) filter (where kind = 'deposit_used') = 200000 from fleet.rental_payments where rental_id = v_two::uuid));

  -- Do not rent, details removed, then allowed: found in the list, and added again like anyone new.
  v_two := pg_temp.renter('Settled Later', 'rv-m2');
  perform pg_temp.act('renter_block', jsonb_build_object('id', v_two, 'reason', 'Never paid'));
  update fleet.renters set purge_on = current_date - 1 where id = v_two::uuid;
  perform fleet.rental_night_one(o);
  perform pg_temp.ok('marked and removed: still in the list', (select details_removed_at is not null from fleet.renters where id = v_two::uuid) and fleet.rental_read_renters(o, '{"q": "settled later"}') -> 'rows' @> jsonb_build_array(jsonb_build_object('id', v_two)));
  perform pg_temp.act('renter_allow', jsonb_build_object('id', v_two, 'reason', 'Paid'));
  v_new := pg_temp.renter('Settled Later', 'rv-m2');
  perform pg_temp.ok('allowed: a new record that can be booked', v_new <> v_two and pg_temp.book('rv_4', v_new, 60, 62) is not null);

  -- Deleting cars.
  insert into fleet.vehicles (id, organization_id, legacy_kv_id, license_plate, make, model) values ('rv_9', o::text, 'rv_9', 'RV09', 'Toyota', 'Roomy');
  perform pg_temp.act('prices_save', '{"vehicleId": "rv_9", "offered": true, "dayMinor": 500000}');
  perform pg_temp.act('off_road', jsonb_build_object('vehicleId', 'rv_9', 'from', now(), 'reason', 'x'));
  perform pg_temp.eq('a car once swapped out keeps every car in the batch', public.svc_rental_forget_cars(o, array['rv_9', v_car]), array[v_car]);
  perform pg_temp.ok('and nothing was changed', exists (select 1 from fleet.rental_car_terms where vehicle_id = 'rv_9'));
  perform pg_temp.eq('never rented: its price and marks go', public.svc_rental_forget_cars(o, array['rv_9']), '{}'::text[]);
  delete from fleet.vehicles where id = 'rv_9';
  perform pg_temp.ok('so the car can be deleted', not exists (select 1 from fleet.vehicles where id = 'rv_9'));

  -- A company whose first step is a price is looked after at night too.
  delete from fleet.rental_settings where organization_id = 'fe000000-0000-4000-8000-00000000000b';
  perform pg_temp.act('prices_save', '{"vehicleId": "rc_9", "offered": true, "dayMinor": 600000}', pg_temp.rights(), 'fe000000-0000-4000-8000-00000000000b');
  perform pg_temp.ok('the first price makes the settings', exists (select 1 from fleet.rental_settings where organization_id = 'fe000000-0000-4000-8000-00000000000b'));
end $$;
-- 2,010 old tolls of the company's own driver never hold up a renter's toll.
do $$
declare o uuid := 'fe000000-0000-4000-8000-00000000000a'; v_id text; v_at timestamptz; v_toll text;
begin
  insert into fleet.vehicles (id, organization_id, legacy_kv_id, license_plate, make, model, service_lines, payload_json) values ('rt_8', o::text, 'rt_8', 'RT08', 'Toyota', 'Roomy', '{rental}', jsonb_build_object('fitnessExpiry', (current_date + 400)::text, 'registrationExpiry', (current_date + 400)::text, 'insuranceExpiry', (current_date + 400)::text));
  perform pg_temp.act('prices_save', '{"vehicleId": "rt_8", "offered": true, "dayMinor": 600000, "insuranceCoversHire": true}');
  v_id := pg_temp.book('rt_8', (select v from t_ids where k = 'devon'), 0.05, 1);
  perform pg_temp.out(v_id, 100, 8, 40);
  perform pg_temp.six(v_id, 'in', 200, 8);
  perform pg_temp.act('take_back', jsonb_build_object('id', v_id, 'at', now() - interval '39 days', 'timeReason', 'x', 'nextUse', 'ready'));
  perform toll_system.system_import(o, 'tag_statement', (select jsonb_agg(jsonb_build_object('source_ref', 'own-' || n, 'occurred_at', now() - interval '30 days' + n * interval '1 minute', 'amount_minor', 100, 'vehicle_id', 'rt_8', 'driver_id', 'rt-driver', 'time_precision', 'minute')) from generate_series(1, 2010) n), 'imp-own', 'check');
  v_id := pg_temp.book('rt_8', (select v from t_ids where k = 'devon'), 0.05, 5);
  perform pg_temp.out(v_id, 300, 8, 2);
  v_toll := pg_temp.toll('T-after-many', 'rt_8', now() - interval '1 day', 32000);
  perform pg_temp.eq('a renter''s toll after 2,010 of the company''s own', pg_temp.toll_on(v_toll), v_id);
end $$;
rollback;
