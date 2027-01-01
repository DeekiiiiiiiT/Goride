-- Test copy: "Palm Coast Rentals", a FAKE company that only rents cars out (docs/plans/fleet-rental.md).
-- Local stack only. Owner, manager, rental desk and viewer; 8 cars; renters; one rental in each state.
-- Names, plates and numbers are made up. No passwords here: scripts/testcopy-reset.mjs sets them.
-- Everything goes through the same door as the app (svc_rental_command), so the money and the calendar are real.
begin;
create temp table tr (k text primary key, v text) on commit drop;
do $$
declare
  v_org constant uuid := 'a7e50000-0000-4000-8000-0000000000a1';
  v_owner constant uuid := 'a7e50001-0000-4000-8000-0000000000a1';
  r record;
begin
  if exists (select 1 from fleet.vehicles where id = 'tr_car_01') then return; end if;
  -- The people and the company stay when only the cars and rentals were cleared.
  if not exists (select 1 from public.organizations where id = v_org) then
  for r in select * from (values
    (v_owner, 'testrental-owner@local.test', 'fleet_owner', 'Marcia Brown'),
    ('a7e50001-0000-4000-8000-0000000000a2'::uuid, 'testrental-manager@local.test', 'fleet_manager', 'Leroy Stone'),
    ('a7e50001-0000-4000-8000-0000000000a3'::uuid, 'testrental-desk@local.test', 'fleet_rental_desk', 'Tia Rowe'),
    ('a7e50001-0000-4000-8000-0000000000a4'::uuid, 'testrental-viewer@local.test', 'fleet_viewer', 'Glen Moss')) t(id, email, role, name)
  loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, confirmation_token, recovery_token, email_change_token_new, email_change_token_current, email_change, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', r.id, 'authenticated', 'authenticated', r.email, crypt(gen_random_uuid()::text, gen_salt('bf')), now(), '', '', '', '', '',
      jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', r.role, 'roles', jsonb_build_array(r.role), 'organizationId', v_org, 'productLine', 'fleet'),
      jsonb_build_object('full_name', r.name, 'productLine', 'fleet', 'organizationId', v_org, 'businessType', 'rental'), now(), now());
    insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), r.id, jsonb_build_object('sub', r.id::text, 'email', r.email), 'email', r.email, now(), now(), now());
  end loop;
  insert into public.organizations (id, owner_id, name, slug, product_line, business_type, service_lines, status, city, country, contact_email)
  values (v_org, v_owner, 'Palm Coast Rentals', 'palm-coast-rentals', 'fleet', 'rental', '{rental}', 'active', 'Montego Bay', 'Jamaica', 'testrental-owner@local.test');
  insert into platform.user_roles (user_id, role_id, scope_type, scope_id, status, granted_by)
  select u.id, p.id, 'organization', v_org, 'active', v_owner from auth.users u join platform.roles p on p.name = u.raw_app_meta_data ->> 'role'
  where u.email like 'testrental-%@local.test' and p.name <> 'fleet_owner';
  end if;

  insert into fleet.vehicles (id, organization_id, legacy_kv_id, license_plate, make, model, year, status, color, color_standard, vehicle_catalog_id, custody_status, service_lines, payload_json)
  select 'tr_car_0' || n, v_org::text, 'vehicle:tr_car_0' || n, plate, make, model, yr, 'Active', initcap(colour), colour, 'a7e5ca70-0000-4000-8000-00000000000' || cat, 'none', '{rental}',
    jsonb_strip_nulls(jsonb_build_object('id', 'tr_car_0' || n, 'organizationId', v_org, 'licensePlate', plate, 'make', make, 'model', model, 'year', yr, 'status', 'Active', 'color', initcap(colour), 'color_standard', colour, 'serviceLines', jsonb_build_array('rental'), 'vehicle_catalog_id', 'a7e5ca70-0000-4000-8000-00000000000' || cat, 'catalogStatus', 'matched', 'currentOdometer', 30000 + n * 9000,
      'fitnessExpiry', case when n <> 7 then (current_date + 300)::text end, 'registrationExpiry', (current_date + 200)::text, 'insuranceExpiry', (current_date + 250)::text))
  from (values (1, '6218FY', 'Toyota', 'Roomy', 2019, 'white', 1), (2, '1482PA', 'Toyota', 'Axio', 2018, 'silver', 2), (3, '5138KT', 'Toyota', 'Roomy', 2020, 'black', 5), (4, '4023CD', 'Honda', 'Fit', 2017, 'grey', 4),
    (5, '7731GH', 'Toyota', 'Sienta', 2019, 'white', 7), (6, '2290JB', 'Nissan', 'Latio', 2016, 'silver', 8), (7, '3345KL', 'Suzuki', 'Swift', 2018, 'red', 6), (8, '9902MN', 'Nissan', 'Note', 2019, 'blue', 3)) c(n, plate, make, model, yr, colour, cat);
end $$;

create function pg_temp.act(p_action text, p_data jsonb) returns jsonb language sql as $$
  select public.svc_rental_command('a7e50000-0000-4000-8000-0000000000a1', 'a7e50001-0000-4000-8000-0000000000a1', gen_random_uuid(), p_action, p_data,
    array['rentals.view', 'rentals.manage', 'rentals.money', 'rentals.licence', 'rentals.override', 'rentals.settings']) $$;
create function pg_temp.id(p_k text) returns text language sql as $$ select v from tr where k = p_k $$;
create function pg_temp.book(p_k text, p_car text, p_renter text, p_from timestamptz, p_to timestamptz) returns void language sql as $$
  insert into tr values (p_k, pg_temp.act('book', jsonb_build_object('vehicleId', p_car, 'renterId', pg_temp.id(p_renter), 'startAt', p_from, 'dueAt', p_to)) ->> 'id') $$;
create function pg_temp.check_car(p_k text, p_kind text, p_km integer, p_fuel integer) returns void language sql as $$
  select pg_temp.act('step', jsonb_build_object('id', pg_temp.id(p_k), 'kind', p_kind, 'step', 6, 'km', p_km, 'fuelEighths', p_fuel,
    'signatures', (select jsonb_agg(jsonb_build_object('renterId', renter_id, 'name', 'Signed', 'file', 'testcopy/signature.png', 'textMark', (select md5(fleet.rental_agreement(r) ->> 'text') from fleet.rentals r where r.id = rental_id))) from fleet.rental_drivers where rental_id = pg_temp.id(p_k)::uuid),
    'photos', (select jsonb_agg(jsonb_build_object('side', s, 'file', 'testcopy/' || s || '.jpg')) from unnest(array['front', 'back', 'left', 'right', 'inside', 'dashboard']) s))) $$;
-- Hands the car over, then moves the whole rental back p_ago.
create function pg_temp.out(p_k text, p_km integer, p_paid bigint, p_ago interval) returns void language plpgsql as $$
begin
  perform pg_temp.check_car(p_k, 'out', p_km, 8);
  perform pg_temp.act('hand_over', jsonb_build_object('id', pg_temp.id(p_k), 'overrideReason', 'Test data', 'payments',
    case when p_paid > 0 then jsonb_build_array(jsonb_build_object('purpose', 'deposit', 'amountMinor', 2000000, 'method', 'cash'), jsonb_build_object('purpose', 'rental', 'amountMinor', p_paid, 'method', 'cash')) else '[]'::jsonb end));
  alter table fleet.rental_handovers disable trigger rental_handover_guard;
  update fleet.rental_handovers set at = at - p_ago, done_at = done_at - p_ago where rental_id = pg_temp.id(p_k)::uuid;
  alter table fleet.rental_handovers enable trigger rental_handover_guard;
  update fleet.rentals set out_at = out_at - p_ago, start_at = start_at - p_ago, due_at = due_at - p_ago where id = pg_temp.id(p_k)::uuid;
end $$;

do $$
declare
  n integer;
  -- In half an hour, never past midnight in Jamaica: a car cannot go out before the day of its pickup.
  soon constant timestamptz := least(now() + interval '30 minutes', (date_trunc('day', now() at time zone 'America/Jamaica') + interval '23 hours 45 minutes') at time zone 'America/Jamaica');
  -- Later today in Jamaica, never past midnight.
  tonight constant timestamptz := least(date_trunc('hour', now()) + interval '3 hours', (date_trunc('day', now() at time zone 'America/Jamaica') + interval '23 hours 45 minutes') at time zone 'America/Jamaica');
  r record;
begin
  if exists (select 1 from fleet.rentals where organization_id = 'a7e50000-0000-4000-8000-0000000000a1') then return; end if;
  perform pg_temp.act('settings_save', '{"agreementText": "The renter takes {Car} for {Dates} at {Price}, with a deposit of {Deposit}. {Renter name} looks after the car and brings it back on time.", "fuelLitreMinor": 21000, "cancelFeeMinor": 300000, "noShowFeeMinor": 400000, "companyName": "Palm Coast Rentals", "companyPhone": "876-555-0100"}');
  foreach n in array array[1, 2, 3, 4, 5, 6, 8] loop
    perform pg_temp.act('prices_save', jsonb_build_object('vehicleId', 'tr_car_0' || n, 'offered', true, 'dayMinor', 950000, 'weekMinor', 5600000, 'monthMinor', 20500000, 'depositMinor', 2000000, 'kmPerDay', 200, 'extraKmMinor', 3000, 'tankLitres', 40, 'insuranceCoversHire', n <> 8));
  end loop;
  for r in select * from (values ('devon', 'Devon Pryce', '1985-04-12', 700), ('omar', 'Omar Fletcher', '1979-09-03', 500), ('shanice', 'Shanice Morgan', '1992-01-22', 650), ('kerry', 'Kerry-Ann Douglas', '1988-07-17', 300),
    ('rohan', 'Rohan Bailey', '1990-11-30', 400), ('ending', 'Paul Hinds', '1970-02-02', 3), ('blocked', 'Kay Lewin', '1983-03-03', 400), ('young', 'Tyrel James', ((current_date - interval '20 years')::date)::text, 800)) x(k, name, born, days)
  loop
    insert into tr values (r.k, pg_temp.act('renter_save', jsonb_build_object('name', r.name, 'phone', '876-555-0' || (100 + (select count(*) from tr)), 'birthDate', r.born, 'licenceExpiry', (current_date + r.days)::text,
      'licenceMark', 'testcopy-' || r.k, 'licenceCode', 'testcopy', 'licenceLast3', '482')) ->> 'id');
  end loop;
  perform pg_temp.act('renter_block', jsonb_build_object('id', pg_temp.id('blocked'), 'reason', 'Never paid the last bill'));

  -- Finished and closed three weeks ago. (Each past rental is made first, moved back, then taken back at its own time.)
  perform pg_temp.book('past', 'tr_car_01', 'rohan', soon, soon + interval '7 days');
  perform pg_temp.out('past', 41000, 5600000, interval '28 days');
  perform pg_temp.check_car('past', 'in', 41900, 8);
  perform pg_temp.act('take_back', jsonb_build_object('id', pg_temp.id('past'), 'at', soon - interval '21 days', 'timeReason', 'Written up later', 'nextUse', 'ready'));
  perform pg_temp.act('refund', jsonb_build_object('id', pg_temp.id('past'), 'purpose', 'deposit', 'amountMinor', 2000000, 'method', 'cash'));
  perform pg_temp.act('close', jsonb_build_object('id', pg_temp.id('past')));

  -- Out now, back in 3 days.
  perform pg_temp.book('out', 'tr_car_01', 'devon', soon, soon + interval '5 days');
  perform pg_temp.out('out', 42000, 3000000, interval '2 days');
  -- Back later today.
  perform pg_temp.book('back_today', 'tr_car_02', 'omar', soon, soon + interval '4 days');
  perform pg_temp.out('back_today', 60000, 1650000, interval '3 days');
  update fleet.rentals set due_at = tonight where id = pg_temp.id('back_today')::uuid;
  -- Overdue since yesterday, nothing paid.
  perform pg_temp.book('late', 'tr_car_04', 'kerry', soon, soon + interval '3 days');
  perform pg_temp.out('late', 77000, 0, interval '4 days');
  -- Goes out today.
  perform pg_temp.book('today', 'tr_car_03', 'shanice', tonight, tonight + interval '3 days');
  -- Booked for next week, and two more for the list.
  perform pg_temp.book('next', 'tr_car_05', 'rohan', soon + interval '6 days', soon + interval '9 days');
  -- Back with a bill to settle.
  perform pg_temp.book('bill', 'tr_car_05', 'omar', soon, soon + interval '2 days');
  perform pg_temp.out('bill', 30000, 1000000, interval '4 days');
  perform pg_temp.check_car('bill', 'in', 31000, 6);
  perform pg_temp.act('take_back', jsonb_build_object('id', pg_temp.id('bill'), 'at', soon - interval '2 days', 'timeReason', 'Written up later', 'nextUse', 'ready', 'damage', '[{"place": "Bonnet", "note": "Scratch", "costToCome": true, "files": ["testcopy/bonnet.jpg"]}]'::jsonb));
  perform pg_temp.act('off_road', jsonb_build_object('vehicleId', 'tr_car_06', 'from', now(), 'until', now() + interval '4 days', 'reason', 'Waiting on a tyre'));
  perform fleet.rental_night_one('a7e50000-0000-4000-8000-0000000000a1');
end $$;
commit;
