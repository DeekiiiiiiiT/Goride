-- Test copy: a believable FAKE fleet company for AI agents and manual testing.
-- Local stack only (loaded by `supabase db reset` via config.toml [db.seed]).
--
-- Company "Harbour Test Fleet": owner + manager, 10 drivers, 8 cars, ~6 weeks of
-- Uber / InDrive / Roam trips, fare earnings in the ledger, fuel, tolls, cash held,
-- weekly settlements in every state, payouts and cash collections.
-- Plus Roam Driver logins (fleet driver Andre Campbell, independent driver Nadia Spence),
-- a Dominion platform owner and a Roam Plug customer.
--
-- All names, phones, plates and ids are made up. Dates are relative to today, so the data
-- always looks recent. Repeatable: same rows on every reset (no random()).
--
-- NO PASSWORDS HERE (the GitHub repo is public). Accounts get an unusable password;
-- `pnpm testcopy:reset` sets per-computer passwords from the private logins file
-- (%USERPROFILE%\.roam-testcopy\logins.json).
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
DECLARE
  v_org uuid := 'a7e50000-0000-4000-8000-000000000001'::uuid;
  v_org_t text := 'a7e50000-0000-4000-8000-000000000001';
  v_owner uuid := 'a7e50001-0000-4000-8000-000000000001'::uuid;
  v_today date := (now() AT TIME ZONE 'America/Jamaica')::date;
  v_week0 date := date_trunc('week', (now() AT TIME ZONE 'America/Jamaica'))::date; -- this Monday
  v_start date;
  v_role uuid;
  r record;
BEGIN
  v_start := v_week0 - 42; -- six full weeks back

  ---------------------------------------------------------------------------
  -- Sign-in accounts (password set later by scripts/testcopy-reset.mjs)
  ---------------------------------------------------------------------------
  FOR r IN
    SELECT * FROM (VALUES
      (v_owner, 'testfleet-owner@local.test', 'fleet_owner', 'Marcia Henry (Test Owner)', v_org_t, 'fleet'),
      ('a7e50001-0000-4000-8000-000000000002'::uuid, 'testfleet-manager@local.test', 'fleet_manager', 'Dwayne Palmer (Test Manager)', v_org_t, 'fleet'),
      ('a7e50001-0000-4000-8000-000000000003'::uuid, 'testfleet-driver@local.test', 'driver', 'Andre Campbell', v_org_t, 'fleet'),
      ('a7e50001-0000-4000-8000-000000000004'::uuid, 'testfleet-independent@local.test', 'driver', 'Nadia Spence', NULL, 'fleet'),
      -- Dominion: platform owner. Its authenticator (TOTP) factor is added by testcopy-reset.mjs.
      ('a7e50001-0000-4000-8000-000000000005'::uuid, 'testdominion-owner@local.test', 'platform_owner', 'Test Platform Owner', NULL, NULL),
      -- Roam Plug: a customer.
      ('a7e50001-0000-4000-8000-000000000006'::uuid, 'testplug-customer@local.test', 'explorer_user', 'Jordan Ellis', NULL, 'plug')
    ) AS t(id, email, role, full_name, org, product_line)
  LOOP
    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      confirmation_token, recovery_token, email_change_token_new, email_change_token_current,
      email_change, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) VALUES (
      '00000000-0000-0000-0000-000000000000', r.id, 'authenticated', 'authenticated',
      r.email, crypt(gen_random_uuid()::text, gen_salt('bf')), now(), '', '', '', '', '',
      jsonb_strip_nulls(jsonb_build_object(
        'provider', 'email', 'providers', jsonb_build_array('email'),
        'role', r.role, 'roles', jsonb_build_array(r.role),
        'organizationId', r.org, 'productLine', r.product_line
      )),
      jsonb_strip_nulls(jsonb_build_object(
        -- Real sign-ups carry the company in user_metadata too; Fleet screens read it from there.
        'full_name', r.full_name, 'productLine', r.product_line, 'organizationId', r.org,
        'businessType', CASE WHEN r.product_line = 'fleet' THEN 'rideshare' END,
        'app', CASE WHEN r.product_line = 'plug' THEN 'plug' END
      )),
      now(), now()
    )
    ON CONFLICT (id) DO UPDATE SET
      raw_app_meta_data = EXCLUDED.raw_app_meta_data,
      raw_user_meta_data = EXCLUDED.raw_user_meta_data,
      email_confirmed_at = now();

    INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    SELECT gen_random_uuid(), r.id, jsonb_build_object('sub', r.id::text, 'email', r.email),
      'email', r.email, now(), now(), now()
    WHERE NOT EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = r.id AND i.provider = 'email');
  END LOOP;

  INSERT INTO public.organizations (id, owner_id, name, slug, product_line, business_type, status, city, country, contact_email)
  VALUES (v_org, v_owner, 'Harbour Test Fleet', 'harbour-test-fleet', 'fleet', 'rideshare', 'active',
          'Kingston', 'Jamaica', 'testfleet-owner@local.test')
  ON CONFLICT (id) DO UPDATE SET owner_id = EXCLUDED.owner_id, name = EXCLUDED.name;

  -- Manager seat (the role row only exists on live as data, so add it locally when missing).
  INSERT INTO platform.roles (name, display_name, description, level, product_key, is_system)
  SELECT 'fleet_manager', 'Fleet Manager', 'Runs the fleet day to day', 250, 'fleet', true
  WHERE NOT EXISTS (SELECT 1 FROM platform.roles WHERE name = 'fleet_manager');
  SELECT id INTO v_role FROM platform.roles WHERE name = 'fleet_manager';
  INSERT INTO platform.user_roles (user_id, role_id, scope_type, scope_id, status, granted_by)
  SELECT 'a7e50001-0000-4000-8000-000000000002'::uuid, v_role, 'organization', v_org, 'active', v_owner
  WHERE NOT EXISTS (
    SELECT 1 FROM platform.user_roles
    WHERE user_id = 'a7e50001-0000-4000-8000-000000000002'::uuid AND scope_id = v_org
  );

  -- Dominion staff roles exist on live as data (platform_owner 1000, platform_support 950, platform_analyst 500).
  -- The Dominion owner gets the database role too, as live owners have: Dominion checks the role from the
  -- database, never the sign-in token alone (Station checks, Fuel home).
  INSERT INTO platform.roles (name, display_name, description, level, product_key, is_system)
  SELECT pr.name, pr.display_name, pr.display_name, pr.level, NULL, true
  FROM (VALUES ('platform_owner', 'Platform Owner', 1000), ('platform_support', 'Platform Support', 950),
               ('platform_analyst', 'Platform Analyst', 500)) AS pr(name, display_name, level)
  WHERE NOT EXISTS (SELECT 1 FROM platform.roles x WHERE x.name = pr.name);
  SELECT id INTO v_role FROM platform.roles WHERE name = 'platform_owner';
  INSERT INTO platform.user_roles (user_id, role_id, scope_type, status)
  SELECT 'a7e50001-0000-4000-8000-000000000005'::uuid, v_role, 'global', 'active'
  WHERE NOT EXISTS (
    SELECT 1 FROM platform.user_roles
    WHERE user_id = 'a7e50001-0000-4000-8000-000000000005'::uuid AND role_id = v_role
  );

  ---------------------------------------------------------------------------
  -- Cars. Cars 1-8 are linked to a Dominion catalogue model (as every live car in use is).
  -- Car 9 (4109TC) is parked on purpose: its model is waiting for Dominion's approval, so agents can
  -- test Fleet -> Dominion -> Fleet. A parked car can't have a driver, so it has none.
  ---------------------------------------------------------------------------
  CREATE TEMP TABLE tc_cars ON COMMIT DROP AS
  SELECT t.*,
    CASE WHEN t.n <= 8 THEN 'a7e5ca70-0000-4000-8000-0000000000' || lpad(t.n::text, 2, '0') END AS catalog_id
  FROM (VALUES
    -- n, id, plate, make, model, year, colour, trim, engine cc, body, generation (chassis), built from-to
    -- (Real catalogue rows carry generation + years; the car-picture lookup needs generation.)
    (1, 'tc_car_01', '4101TC', 'Toyota', 'Roomy', 2019, 'white', 'G', 996, 'Minivan', 'M900A', 2016, 2020),
    (2, 'tc_car_02', '4102TC', 'Toyota', 'Axio', 2018, 'silver', 'X', 1496, 'Sedan', 'NZE161', 2012, 2019),
    (3, 'tc_car_03', '4103TC', 'Nissan', 'Note', 2019, 'blue', 'X', 1198, 'Hatchback', 'E12', 2012, 2020),
    (4, 'tc_car_04', '4104TC', 'Honda', 'Fit', 2017, 'grey', '13G', 1317, 'Hatchback', 'GK3', 2013, 2020),
    (5, 'tc_car_05', '4105TC', 'Toyota', 'Roomy', 2020, 'black', 'Custom G', 996, 'Minivan', 'M900A', 2020, 2024),
    (6, 'tc_car_06', '4106TC', 'Suzuki', 'Swift', 2018, 'red', 'XG', 1242, 'Hatchback', 'ZC83S', 2017, 2023),
    (7, 'tc_car_07', '4107TC', 'Toyota', 'Sienta', 2019, 'white', 'G', 1496, 'Minivan', 'NSP170G', 2015, 2022),
    (8, 'tc_car_08', '4108TC', 'Nissan', 'Latio', 2016, 'silver', 'X', 1498, 'Sedan', 'N17', 2012, 2016),
    (9, 'tc_car_09', '4109TC', 'Mazda', 'Demio', 2017, 'dark blue', '13S', 1298, 'Hatchback', 'DJ3FS', 2014, 2019)
  ) AS t(n, id, plate, make, model, year, colour, trim, cc, body, gen, from_year, to_year);

  -- Dominion's car catalogue: the 8 approved models (fake test rows, Japanese market).
  INSERT INTO public.vehicle_catalog (
    id, make, model, year, trim_series, body_type, generation, chassis_code,
    production_start_year, production_end_year, engine_displacement_cc, engine_displacement_l,
    fuel_type, transmission, drivetrain, vehicle_class, source, status, powertrain, fuel,
    powertrain_status, market, fuel_category, seating_capacity, description
  )
  SELECT c.catalog_id::uuid, c.make, c.model, c.year, c.trim, c.body, c.gen, c.gen,
    c.from_year, c.to_year, c.cc, round(c.cc / 1000.0, 1),
    'Petrol', 'CVT', 'FWD', 'car', 'manual', 'active', 'ice', 'petrol', 'confirmed', 'JP', 'gasoline',
    CASE WHEN c.body = 'Minivan' THEN 7 ELSE 5 END, 'Test copy model (fake data)'
  FROM tc_cars c WHERE c.catalog_id IS NOT NULL
  ON CONFLICT DO NOTHING;

  INSERT INTO fleet.vehicles (
    id, organization_id, license_plate, legacy_kv_id, year, make, model, status, color, color_standard,
    vehicle_catalog_id, custody_status, service_lines, payload_json
  )
  SELECT c.id, v_org_t, c.plate, 'vehicle:' || c.id, c.year, c.make, c.model,
    CASE WHEN c.catalog_id IS NULL THEN 'Inactive' ELSE 'Active' END,
    initcap(c.colour), c.colour, c.catalog_id, 'none', ARRAY['rideshare'],
    jsonb_strip_nulls(jsonb_build_object(
      'id', c.id, 'organizationId', v_org_t, 'licensePlate', c.plate, 'make', c.make,
      'model', c.model, 'year', c.year,
      'status', CASE WHEN c.catalog_id IS NULL THEN 'Inactive' ELSE 'Active' END,
      'color', initcap(c.colour), 'color_standard', c.colour, 'bodyType', c.body, 'ccRating', c.cc,
      'vin', 'TCVIN' || lpad((c.n * 104729)::text, 12, '0'),
      'engineNumber', 'TCENG' || lpad((c.n * 7907)::text, 7, '0'),
      'mvid', 'TC' || lpad((c.n * 3313)::text, 8, '0'),
      'controlNumber', 'TCC' || lpad(c.n::text, 6, '0'),
      'plateClass', 'PP', 'usageCategory', 'rideshare', 'serviceLines', jsonb_build_array('rideshare'),
      'registrationIssueDate', (v_today - 200 - c.n * 11)::text,
      'registrationExpiry', (v_today + 165 - c.n * 11)::text,
      'fitnessIssueDate', (v_today - 120 - c.n * 7)::text,
      'fitnessExpiry', (v_today + 245 - c.n * 7)::text,
      'insuranceExpiry', (v_today + 90 + c.n * 13)::text,
      'currentOdometer', 60000 + c.n * 9000 + 42 * 160,
      'serviceStatus', 'OK',
      'vehicle_catalog_id', c.catalog_id,
      'catalogStatus', CASE WHEN c.catalog_id IS NULL THEN 'pending' ELSE 'matched' END,
      'vehicle_catalog_trim_hint', c.trim,
      'vehicle_catalog_generation_hint', c.gen, 'vehicle_catalog_chassis_hint', c.gen,
      'vehicle_catalog_fuel_type_hint', CASE WHEN c.catalog_id IS NOT NULL THEN 'Petrol' END,
      'vehicle_catalog_transmission_hint', CASE WHEN c.catalog_id IS NOT NULL THEN 'CVT' END,
      'vehicle_catalog_drivetrain_hint', CASE WHEN c.catalog_id IS NOT NULL THEN 'FWD' END
    ))
  FROM tc_cars c
  ON CONFLICT (id) DO NOTHING;

  -- Car 9's model waits in Dominion's "pending catalogue requests" queue.
  INSERT INTO public.vehicle_catalog_pending_requests (
    organization_id, fleet_vehicle_id, proposed_make, proposed_model, proposed_year,
    proposed_trim_series, proposed_body_type, source, status, proposed_vehicle_class
  )
  SELECT v_org_t, c.id, c.make, c.model, c.year, c.trim, c.body, 'manual', 'pending', 'car'
  FROM tc_cars c
  WHERE c.catalog_id IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.vehicle_catalog_pending_requests q
      WHERE q.organization_id = v_org_t AND q.fleet_vehicle_id = c.id AND q.status = 'pending'
    );

  -- The insert trigger queues a research job. Roam's research robot does not run in the test copy,
  -- so start the job where the robot leaves it on live: "Needs review" with one proposed version,
  -- ready for Dominion > Vehicles > Pending catalog > Vehicles > Approve.
  UPDATE public.catalog_research_job j SET state = 'needs_review', updated_at = now()
  FROM public.vehicle_catalog_pending_requests q
  WHERE j.pending_request_id = q.id AND q.organization_id = v_org_t AND q.status = 'pending'
    AND j.state = 'queued';
  INSERT INTO public.catalog_vehicle_proposal (job_id, make, model, production_start_year, production_end_year,
    chassis_code, engine_code, drivetrain, transmission, market, action, grade, status)
  SELECT j.id, c.make, c.model, c.from_year, c.to_year, c.gen, 'P3-VPS', 'FWD', 'Automatic', 'JP', 'new', c.trim, 'open'
  FROM tc_cars c
  JOIN public.vehicle_catalog_pending_requests q
    ON q.organization_id = v_org_t AND q.fleet_vehicle_id = c.id AND q.status = 'pending'
  JOIN public.catalog_research_job j ON j.pending_request_id = q.id AND j.state = 'needs_review'
  WHERE c.catalog_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.catalog_vehicle_proposal p WHERE p.job_id = j.id);

  ---------------------------------------------------------------------------
  -- Drivers. As on live, a driver's row id IS their sign-in account id (fleet.drivers.user_id stays
  -- empty), every fleet driver has a Roam Driver login, a driver profile and an open fleet membership
  -- (the same rows supabase/functions/_fleet-server/workforce_link.ts linkDriverToFleet writes).
  ---------------------------------------------------------------------------
  CREATE TEMP TABLE tc_drivers ON COMMIT DROP AS
  SELECT t.*,
    CASE WHEN t.n = 1 THEN 'a7e50001-0000-4000-8000-000000000003'
         ELSE 'a7e50001-0000-4000-8000-0000000001' || lpad(t.n::text, 2, '0') END AS id,
    CASE WHEN t.n = 1 THEN 'testfleet-driver@local.test'
         ELSE 'testfleet-' || lower(split_part(t.name, ' ', 1)) || '@local.test' END AS email
  FROM (VALUES
    -- n, name, phone, status, car, uber share %, indrive share %
    (1, 'Andre Campbell', '876-555-0101', 'Active', 1, 60, 30),
    (2, 'Keisha Brown', '876-555-0102', 'Active', 2, 70, 20),
    (3, 'Devon Williams', '876-555-0103', 'Active', 3, 40, 50),
    (4, 'Tanya Reid', '876-555-0104', 'Active', 4, 80, 10),
    (5, 'Omar Thompson', '876-555-0105', 'Active', 5, 50, 40),
    (6, 'Shanice Grant', '876-555-0106', 'Active', 6, 30, 60),
    (7, 'Marlon Clarke', '876-555-0107', 'Active', 7, 65, 25),
    (8, 'Rohan Bailey', '876-555-0108', 'Inactive', NULL, 55, 35),
    (9, 'Kemar Francis', '876-555-0109', 'Active', 8, 45, 45),
    (10, 'Latoya Morgan', '876-555-0110', 'Active', NULL, 70, 20)
  ) AS t(n, name, phone, status, car, uber_pct, indrive_pct);

  -- Sign-in accounts for drivers 2-10 (Andre's is in the list above). Passwords: testcopy-reset.mjs.
  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    confirmation_token, recovery_token, email_change_token_new, email_change_token_current,
    email_change, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  )
  SELECT '00000000-0000-0000-0000-000000000000', d.id::uuid, 'authenticated', 'authenticated',
    d.email, crypt(gen_random_uuid()::text, gen_salt('bf')), now(), '', '', '', '', '',
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'),
      'role', 'driver', 'roles', jsonb_build_array('driver'), 'organizationId', v_org_t, 'productLine', 'fleet'),
    jsonb_build_object('full_name', d.name, 'name', d.name, 'productLine', 'fleet', 'organizationId', v_org_t),
    now(), now()
  FROM tc_drivers d WHERE d.n > 1
  ON CONFLICT (id) DO UPDATE SET
    raw_app_meta_data = EXCLUDED.raw_app_meta_data,
    raw_user_meta_data = EXCLUDED.raw_user_meta_data,
    email_confirmed_at = now();

  INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  SELECT gen_random_uuid(), d.id::uuid, jsonb_build_object('sub', d.id, 'email', d.email),
    'email', d.email, now(), now(), now()
  FROM tc_drivers d
  WHERE d.n > 1 AND NOT EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = d.id::uuid AND i.provider = 'email');

  INSERT INTO fleet.drivers (
    id, legacy_kv_id, organization_id, user_id, name, email, phone, status,
    assigned_vehicle_id, uber_driver_id, indrive_driver_id, service_lines, payload_json
  )
  SELECT d.id, 'driver:' || d.id, v_org_t, NULL, d.name,
    d.email, d.phone, d.status,
    -- Uber driver ids are UUIDs (the ledger reads them as driver aliases); InDrive ids stay empty, as on live.
    c.id, 'a7e5ab00-0000-4000-8000-0000000000' || lpad(d.n::text, 2, '0'), NULL,
    ARRAY['rideshare'],
    jsonb_strip_nulls(jsonb_build_object(
      'id', d.id, 'driverId', d.id, 'organizationId', v_org_t, 'name', d.name, 'driverName', d.name,
      'firstName', split_part(d.name, ' ', 1), 'lastName', split_part(d.name, ' ', 2),
      'email', d.email, 'phone', d.phone, 'productLine', 'fleet',
      'status', d.status, 'licenseNumber', 'TC' || lpad((100000 + d.n * 7919)::text, 9, '0'),
      -- Shanice Grant (6) has an expired licence to test "Dispatch blocked"; the rest are valid.
      'licenseExpiry', (v_today + CASE WHEN d.n = 6 THEN -10 ELSE 60 + d.n * 47 END)::text,
      'uberDriverId', 'a7e5ab00-0000-4000-8000-0000000000' || lpad(d.n::text, 2, '0'),
      'assignedVehicleId', c.id, 'assignedVehiclePlate', c.plate,
      'assignedVehicleName', CASE WHEN c.id IS NULL THEN NULL ELSE c.make || ' ' || c.model END,
      'serviceLines', jsonb_build_array('rideshare'),
      'joinedAt', (v_start - d.n * 30)::text
    ))
  FROM tc_drivers d LEFT JOIN tc_cars c ON c.n = d.car
  ON CONFLICT (id) DO NOTHING;

  -- Each car points back at its driver, handed over and confirmed by the driver ("in custody"),
  -- as on live (the Dashboard reads the car's currentDriverId).
  UPDATE fleet.vehicles v
  SET current_driver_id = d.id,
      custody_status = 'in_custody',
      handed_over_at = (v_start - 7)::timestamptz,
      handed_over_by = v_owner::text,
      custody_confirmed_at = (v_start - 7)::timestamptz + interval '2 hours',
      custody_confirmed_by = d.id,
      payload_json = v.payload_json || jsonb_build_object(
        'currentDriverId', d.id, 'currentDriverName', d.name,
        'custodyStatus', 'in_custody',
        'handedOverAt', ((v_start - 7)::timestamptz)::text, 'handedOverBy', v_owner::text,
        'custodyConfirmedAt', ((v_start - 7)::timestamptz + interval '2 hours')::text,
        'custodyConfirmedBy', d.id)
  FROM tc_drivers d JOIN tc_cars c ON c.n = d.car
  WHERE v.id = c.id;

  -- The driver row points back at the car, as on live (Roam Driver's profile finds the car this way).
  UPDATE fleet.drivers fd SET
    payload_json = fd.payload_json || jsonb_build_object('vehicle', c.id, 'assignedVehicleId', c.id)
  FROM tc_drivers d JOIN tc_cars c ON c.n = d.car
  WHERE fd.id = d.id;

  -- Roam Driver app profiles: every fleet driver; Nadia drives independently (no company, so a
  -- Fleet can invite her in a cross-app test).
  INSERT INTO public.driver_profiles (id, user_id, mode, fleet_id, fleet_joined_at, fleet_role, status, onboarding_complete, display_name)
  SELECT ('a7e50002' || substr(d.id, 9))::uuid, d.id::uuid, 'fleet', v_org, (v_start - d.n * 30)::timestamptz,
    'driver', 'active', true, d.name
  FROM tc_drivers d
  UNION ALL
  SELECT 'a7e50002-0000-4000-8000-000000000004', 'a7e50001-0000-4000-8000-000000000004', 'independent',
    NULL, NULL, NULL, 'active', true, 'Nadia Spence'
  ON CONFLICT (user_id) DO NOTHING;

  -- Fleet memberships (Remove from Fleet / pause check these). Rohan is paused.
  INSERT INTO fleet.workforce_memberships (organization_id, user_id, service_line, status, joined_at, joined_via, updated_at)
  SELECT v_org, d.id::uuid, 'rideshare', CASE WHEN d.status = 'Active' THEN 'active' ELSE 'paused' END,
    (v_start - d.n * 30)::timestamptz, 'fleet_tag', now()
  FROM tc_drivers d
  WHERE NOT EXISTS (
    SELECT 1 FROM fleet.workforce_memberships m
    WHERE m.user_id = d.id::uuid AND m.service_line = 'rideshare' AND m.ended_at IS NULL
  );

  ---------------------------------------------------------------------------
  -- Trips: every day from six weeks back to yesterday (Rohan stopped 3 weeks ago)
  ---------------------------------------------------------------------------
  CREATE TEMP TABLE tc_trips ON COMMIT DROP AS
  WITH slots AS (
    SELECT d.id AS driver_id, d.n, d.name, d.uber_pct, d.indrive_pct, c.id AS vehicle_id,
      day::date AS day, s AS slot,
      abs(hashtext(d.id || day::date::text || s::text)) AS h
    FROM tc_drivers d
    LEFT JOIN tc_cars c ON c.n = d.car
    CROSS JOIN generate_series(v_start, v_today - 1, interval '1 day') AS day
    CROSS JOIN generate_series(1, 10) AS s
    WHERE (d.status = 'Active' OR day::date < v_week0 - 21)
      AND extract(isodow FROM day) <> 1 + (d.n % 7)  -- one day off a week
  )
  SELECT
    'tc-trip-' || substr(md5(driver_id || day::text || slot::text), 1, 16) AS id,
    driver_id, name, vehicle_id, day, slot, h,
    CASE WHEN h % 100 < uber_pct THEN 'Uber'
         WHEN h % 100 < uber_pct + indrive_pct THEN 'InDrive'
         ELSE 'Roam' END AS platform,
    CASE WHEN h % 19 = 0 THEN 'Cancelled' ELSE 'Completed' END AS status,
    round((700 + (h / 7) % 3900)::numeric, -1) AS fare
  FROM slots
  WHERE slot <= 4 + (h / 13) % 5; -- 4 to 8 trips a day

  INSERT INTO fleet.trips (
    id, legacy_kv_id, organization_id, date, driver_id, vehicle_id, platform, status, amount,
    payment_method, service_line, net_to_driver, distance, duration, payload_json
  )
  SELECT t.id, 'trip:' || t.id, v_org_t, t.day, t.driver_id, t.vehicle_id, t.platform, t.status,
    CASE WHEN t.status = 'Completed' THEN round(t.fare) ELSE 0 END,
    pm.method, 'rideshare',
    CASE WHEN t.status = 'Completed' THEN round(t.fare * pm.net_rate, 2) ELSE 0 END,
    round((3 + (t.h % 220) / 10.0)::numeric, 1), 8 + t.h % 40,
    jsonb_build_object(
      'id', t.id, 'organizationId', v_org_t, 'driverId', t.driver_id, 'driverName', t.name,
      'vehicleId', t.vehicle_id, 'platform', t.platform, 'status', t.status,
      'date', t.day::text,
      'requestTime', to_char(((t.day + time '06:00' + (t.slot * 95 + t.h % 60) * interval '1 minute')
                      AT TIME ZONE 'America/Jamaica') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'amount', CASE WHEN t.status = 'Completed' THEN round(t.fare) ELSE 0 END,
      'paymentMethod', pm.method,
      'cashCollected', CASE WHEN t.status = 'Completed' AND pm.method = 'Cash' THEN round(t.fare) ELSE 0 END,
      'netToDriver', CASE WHEN t.status = 'Completed' THEN round(t.fare * pm.net_rate, 2) ELSE 0 END,
      'indriveServiceFee', CASE WHEN t.platform = 'InDrive' AND t.status = 'Completed' THEN round(t.fare * 0.1, 2) END,
      'indriveNetIncome', CASE WHEN t.platform = 'InDrive' AND t.status = 'Completed' THEN round(t.fare * 0.9, 2) END,
      'distance', round((3 + (t.h % 220) / 10.0)::numeric, 1),
      'duration', 8 + t.h % 40,
      'serviceLine', 'rideshare',
      'source', 'testcopy_seed'
    )
  FROM tc_trips t
  CROSS JOIN LATERAL (
    SELECT
      CASE
        WHEN t.platform = 'InDrive' THEN CASE WHEN t.h % 10 < 8 THEN 'Cash' ELSE 'Card' END
        WHEN t.platform = 'Uber' THEN CASE WHEN t.h % 4 = 0 THEN 'Cash' ELSE 'Card' END
        ELSE CASE WHEN t.h % 2 = 0 THEN 'Cash' ELSE 'Card' END
      END AS method,
      CASE t.platform WHEN 'Uber' THEN 0.75 WHEN 'InDrive' THEN 0.9 ELSE 0.85 END AS net_rate
  ) pm
  ON CONFLICT (id) DO NOTHING;

  -- Fare earnings in the unified ledger (same accounts as the fleet edge dual-write).
  PERFORM public.ledger_post_entry(
    'kv_ledger_event:trip:' || t.id || '|fare_earning', 'fare_earning',
    'platform:clearing', 'user:' || t.driver_id || ':driver:digital',
    (t.net_to_driver * 100)::bigint, 'JMD', md5(t.id), v_org, 'roam_driver',
    ((t.date + time '12:00') AT TIME ZONE 'UTC'), 'trip', t.id,
    jsonb_build_object('driverId', t.driver_id, 'platform', t.platform, 'direction', 'inflow',
                       'paymentMethod', t.payment_method, 'grossAmount', t.amount, 'source', 'testcopy_seed'),
    NULL, 'kv_ledger_event', t.id, 'trip:' || t.id || '|fare_earning'
  )
  FROM fleet.trips t
  WHERE t.organization_id = v_org_t AND t.status = 'Completed' AND t.net_to_driver > 0;

  ---------------------------------------------------------------------------
  -- Fuel: each car fills up on the gas card twice a week
  ---------------------------------------------------------------------------
  INSERT INTO fleet.fuel_entries (
    id, legacy_kv_id, organization_id, date, vehicle_id, driver_id, amount, liters, type,
    entry_mode, payment_source, source, odometer, service_line, payload_json
  )
  SELECT f.id, 'fuel_entry:' || f.id, v_org_t, f.day, f.vehicle_id, f.driver_id,
    round(f.liters * 214.9, 2), f.liters, 'Card_Transaction', 'Anchor', 'Gas_Card', 'card_statement',
    f.odo, 'rideshare',
    jsonb_build_object(
      'id', f.id, 'organizationId', v_org_t, 'date', f.day::text, 'vehicleId', f.vehicle_id,
      'driverId', f.driver_id, 'amount', round(f.liters * 214.9, 2), 'liters', f.liters,
      'pricePerLiter', 214.9, 'type', 'Card_Transaction', 'entryMode', 'Anchor',
      'paymentSource', 'Gas_Card', 'odometer', f.odo, 'stationName', 'Test Fuel Station ' || (1 + f.k % 3),
      'source', 'testcopy_seed'
    )
  FROM (
    SELECT 'tc-fuel-' || c.n || '-' || to_char(day, 'YYYYMMDD') AS id, c.id AS vehicle_id,
      d.id AS driver_id, day::date AS day, c.n AS k,
      (24 + (abs(hashtext(c.id || day::text)) % 160) / 10.0)::numeric(6,1) AS liters,
      (60000 + c.n * 9000 + (day::date - v_start) * 160)::numeric AS odo
    FROM tc_cars c
    JOIN tc_drivers d ON d.car = c.n
    CROSS JOIN generate_series(v_start, v_today - 1, interval '1 day') AS day
    WHERE extract(isodow FROM day) IN (2, 5)
  ) f
  ON CONFLICT (id) DO NOTHING;

  ---------------------------------------------------------------------------
  -- Fuel cards: two JAA gas cards on cars, one lost card (Fuel Cards page)
  ---------------------------------------------------------------------------
  INSERT INTO fleet.fuel_cards (id, organization_id, legacy_kv_id, payload_json, created_at, updated_at)
  SELECT k.id, v_org_t, 'fuel_card:' || k.id,
    jsonb_build_object(
      'id', k.id, 'organizationId', v_org_t, 'cardNumber', k.num, 'provider', 'Jamaica Automobile Association (JAA)',
      'status', k.status, 'jaaCardType', k.kind, 'assignedVehicleId', k.car, 'assignedDriverId', k.driver,
      'expiryDate', to_char(v_today + 400, 'YYYY-MM-DD'), 'source', 'testcopy_seed'
    ),
    now(), now()
  FROM (VALUES
    ('tc-card-1', '00002901RN4101', 'Active', 'rental', 'tc_car_01', 'a7e50001-0000-4000-8000-000000000003'),
    ('tc-card-2', '00002902RN4102', 'Active', 'driver_tied', 'tc_car_02', 'a7e50001-0000-4000-8000-000000000102'),
    ('tc-card-3', '00002903RN4103', 'Lost', 'rental', NULL, NULL)
  ) AS k(id, num, status, kind, car, driver)
  ON CONFLICT (id) DO NOTHING;

  ---------------------------------------------------------------------------
  -- One flagged fill (Fuel Integrity page): car 3's latest fill is over its tank size
  ---------------------------------------------------------------------------
  UPDATE fleet.fuel_entries e
  SET payload_json = e.payload_json || jsonb_build_object(
    'isFlagged', true,
    'metadata', coalesce(e.payload_json->'metadata', '{}'::jsonb) || jsonb_build_object(
      'integrityStatus', 'warning', 'anomalyReason', 'More litres than the tank holds', 'signalTier', 'review'))
  WHERE e.id = (
    SELECT f.id FROM fleet.fuel_entries f
    WHERE f.organization_id = v_org_t AND f.id LIKE 'tc-fuel-3-%'
    ORDER BY f.date DESC LIMIT 1
  );

  ---------------------------------------------------------------------------
  -- Tolls: tag charges on the highway, plus a few cash tolls drivers paid themselves
  ---------------------------------------------------------------------------
  INSERT INTO fleet.toll_plazas (id, organization_id, name, highway, legacy_kv_id, status, parish, direction, payload_json)
  SELECT p.id, v_org_t, p.name, p.highway, 'toll_plaza:' || p.id, 'active', p.parish, 'both',
    jsonb_build_object('id', p.id, 'name', p.name, 'highway', p.highway, 'parish', p.parish)
  FROM (VALUES
    ('tc_plaza_a', 'Test Plaza East', 'Test Highway 1', 'St. Catherine'),
    ('tc_plaza_b', 'Test Plaza West', 'Test Highway 1', 'St. Catherine'),
    ('tc_plaza_c', 'Test Plaza North', 'Test Highway 2', 'St. Ann')
  ) AS p(id, name, highway, parish)
  WHERE NOT EXISTS (SELECT 1 FROM fleet.toll_plazas x WHERE x.id = p.id);

  INSERT INTO toll.charges (
    organization_id, vehicle_id, driver_id, plaza_id, occurred_at, week_key, time_precision,
    amount_minor, currency, paid_by, source, source_ref, evidence_status
  )
  SELECT v_org, t.vehicle_id, t.driver_id,
    (ARRAY['tc_plaza_a', 'tc_plaza_b', 'tc_plaza_c'])[1 + t.h % 3],
    (t.day + time '07:00' + (t.slot * 95 + 20) * interval '1 minute') AT TIME ZONE 'America/Jamaica',
    date_trunc('week', t.day)::date, 'exact',
    (ARRAY[34000, 57000, 105000])[1 + t.h % 3]::bigint, 'JMD',
    CASE WHEN t.h % 9 = 0 THEN 'cash' ELSE 'tag' END,
    CASE WHEN t.h % 9 = 0 THEN 'driver_cash' ELSE 'tag_statement' END,
    'tc-toll-' || t.id,
    CASE WHEN t.h % 9 = 0 THEN 'unverified' ELSE 'verified' END
  FROM tc_trips t
  WHERE t.status = 'Completed' AND t.vehicle_id IS NOT NULL AND t.h % 6 = 0
    AND t.day < v_today - 1
  ON CONFLICT (organization_id, source, source_ref) DO NOTHING;

  ---------------------------------------------------------------------------
  -- Weekly driver money: 45% driver share, cash already in the driver's hand netted off.
  --   4-6 weeks back: closed + settled (payout or cash collection recorded)
  --   2-3 weeks back: closed, waiting in the settlement queue (company owes / driver owes)
  --   last week + this week: open, cash still held by the driver
  ---------------------------------------------------------------------------
  CREATE TEMP TABLE tc_weeks ON COMMIT DROP AS
  SELECT t.driver_id, date_trunc('week', t.date)::date AS anchor,
    count(*) FILTER (WHERE t.status = 'Completed') AS trips,
    coalesce(sum(t.amount), 0) AS gross,
    coalesce(sum(t.amount) FILTER (WHERE t.payment_method = 'Cash'), 0) AS cash
  FROM fleet.trips t
  WHERE t.organization_id = v_org_t
  GROUP BY 1, 2;

  INSERT INTO ledger.driver_financial_periods (
    organization_id, driver_id, period_anchor, period_end, timezone, status,
    earnings_gross, trip_count, driver_share_percent, driver_share, fleet_share,
    cash_collected, cash_returned, cash_still_held, cash_still_held_minor,
    settlement_amount, settlement_amount_minor, payout_net, payout_net_minor,
    settlement_status, settlement_paid, payout_status, fuel_status, toll_status,
    reconciliation_status, closed_at, metadata
  )
  SELECT v_org, w.driver_id, w.anchor, w.anchor + 6, 'America/Jamaica',
    CASE WHEN w.age >= 2 THEN 'closed' ELSE 'open' END,
    w.gross, w.trips, 45, w.share, w.gross - w.share,
    w.cash,
    -- Cash accounting (collected = applied to the driver's share + returned + still held), as the
    -- period projector does it: at close the driver's share is paid from the cash in hand first.
    CASE WHEN w.age >= 4 AND w.net < 0 THEN abs(w.net) ELSE 0 END,
    w.held, (w.held * 100)::bigint,
    -- As live: settlement_amount = what is still owed (signed, 0 once settled);
    -- payout_net = share minus fuel (no fuel seeded), cash stays on the cash side.
    w.owed, (w.owed * 100)::bigint, w.share, (w.share * 100)::bigint,
    CASE WHEN w.age >= 4 THEN 'settled'
         WHEN w.age >= 2 AND w.net > 0 THEN 'company_owes'
         WHEN w.age >= 2 THEN 'driver_owes'
         ELSE 'pending' END,
    -- Paid to the driver when the company owed; a driver who owed handed the cash back instead.
    CASE WHEN w.age >= 4 AND w.net > 0 THEN w.net ELSE 0 END,
    CASE WHEN w.age >= 4 THEN 'finalized' ELSE 'pending' END,
    CASE WHEN w.age >= 2 THEN 'finalized' ELSE 'pending' END,
    CASE WHEN w.age >= 2 THEN 'reconciled' ELSE 'in_progress' END,
    CASE WHEN w.age >= 4 THEN 'cleared' ELSE 'open' END,
    CASE WHEN w.age >= 2 THEN (w.anchor + 8)::timestamptz END,
    jsonb_build_object('source', 'testcopy_seed',
      'cashAppliedToShare', CASE WHEN w.age >= 2 THEN least(w.cash, w.share) ELSE 0 END)
  FROM (
    SELECT x.*,
      CASE WHEN x.age < 2 THEN x.cash                      -- open: all passenger cash still in hand
           WHEN x.age < 4 AND x.net < 0 THEN abs(x.net)    -- closed, driver still owes the rest
           ELSE 0 END AS held,                             -- applied to share, or handed back
      CASE WHEN x.age >= 4 THEN 0 ELSE x.net END AS owed
    FROM (
      SELECT tw.*, round(tw.gross * 0.45, 2) AS share,
        round(tw.gross * 0.45, 2) - tw.cash AS net,
        ((v_week0 - tw.anchor) / 7) AS age
      FROM tc_weeks tw
    ) x
  ) w
  ON CONFLICT (driver_id, period_anchor) DO NOTHING;

  -- Weekly platform import rows (fleet.driver_metrics), one per driver per finished week, as the
  -- weekly Uber CSV upload makes on live. The Cash Wallet tab loads no trips, so it builds its
  -- settlement weeks (and the "Edit to tag" / Log Cash week picker) from these rows.
  INSERT INTO fleet.driver_metrics (id, legacy_kv_id, organization_id, driver_id, payload_json)
  SELECT m.id, 'driver_metric:' || m.id, v_org_t, tw.driver_id,
    jsonb_build_object('id', m.id, 'organizationId', v_org_t, 'driverId', tw.driver_id,
      'driverName', (SELECT d.name FROM tc_drivers d WHERE d.id = tw.driver_id::text),
      'name', (SELECT d.name FROM tc_drivers d WHERE d.id = tw.driver_id::text),
      'periodStart', tw.anchor::text, 'periodEnd', (tw.anchor + 6)::text,
      'tripsCompleted', tw.trips, 'totalEarnings', tw.gross, 'netEarnings', round(tw.gross * 0.75, 2),
      'cashCollected', tw.cash, 'bankTransferred', 0, 'refundsAndExpenses', 0,
      'acceptanceRate', 0.92, 'cancellationRate', 0.04, 'completionRate', 0.96,
      'ratingLast500', 4.9, 'ratingLast4Weeks', 4.9, 'onlineHours', 40, 'onTripHours', 26,
      'score', 88, 'tier', 'Bronze', 'isFleetOwner', false, 'dataSources', jsonb_build_array('uber_csv'),
      'source', 'testcopy_seed')
  FROM tc_weeks tw
  CROSS JOIN LATERAL (SELECT 'tc-metric-' || tw.driver_id || '-' || tw.anchor AS id) m
  WHERE tw.anchor + 6 < v_week0
  ON CONFLICT (id) DO NOTHING;

  -- Settled weeks: the payout or the cash collection that settled them.
  INSERT INTO fleet.transactions (id, legacy_kv_id, organization_id, date, driver_id, type, category, amount, status, payload_json)
  SELECT x.id, 'transaction:' || x.id, v_org_t, x.paid_on, x.driver_id, x.type, x.category, x.amount, 'Completed',
    jsonb_build_object('id', x.id, 'organizationId', v_org_t, 'date', x.paid_on::text, 'driverId', x.driver_id,
      'type', x.type, 'category', x.category, 'amount', x.amount, 'status', 'Completed',
      'paymentMethod', x.method, 'description', x.category || ' for week of ' || x.period_anchor::text,
      'driverName', x.driver_name, 'isReconciled', true, 'productLine', 'fleet',
      'time', '10:00', 'timestamp', (x.paid_on + time '10:00')::text,
      -- Tagged to its settlement week, as every live Cash Collection is.
      'metadata', jsonb_build_object(
        'workPeriodStart', x.period_anchor::text || 'T12:00:00.000Z',
        'workPeriodEnd', (x.period_anchor + 6)::text || 'T12:00:00.000Z'),
      'source', 'testcopy_seed')
  FROM (
    SELECT 'tc-tx-' || p.driver_id || '-' || p.period_anchor AS id, p.driver_id, p.period_anchor,
      (SELECT d.name FROM tc_drivers d WHERE d.id = p.driver_id::text) AS driver_name,
      p.period_anchor + 9 AS paid_on,
      CASE WHEN p.settlement_paid > 0 THEN 'Payout' ELSE 'Payment_Received' END AS type,
      CASE WHEN p.settlement_paid > 0 THEN 'Driver Payouts' ELSE 'Cash Collection' END AS category,
      CASE WHEN p.settlement_paid > 0 THEN -p.settlement_paid ELSE p.cash_returned END AS amount,
      CASE WHEN p.settlement_paid > 0 THEN 'Bank Transfer' ELSE 'Cash' END AS method
    FROM ledger.driver_financial_periods p
    WHERE p.organization_id = v_org AND p.settlement_status = 'settled'
      AND (p.settlement_paid > 0 OR p.cash_returned > 0)
  ) x
  ON CONFLICT (id) DO NOTHING;

  -- Two cash hand-ins logged without a week ("Untagged — Edit to tag" on the Cash Wallet tab):
  -- Andre and Keisha handed in part of last week's cash; the owner still has to tag the week.
  INSERT INTO fleet.transactions (id, legacy_kv_id, organization_id, date, driver_id, type, category, amount, status, payload_json)
  SELECT 'tc-tx-untagged-' || d.n, 'transaction:tc-tx-untagged-' || d.n, v_org_t, v_week0 + 0, d.id,
    'Payment_Received', 'Cash Collection', a.amount, 'Completed',
    jsonb_build_object('id', 'tc-tx-untagged-' || d.n, 'organizationId', v_org_t, 'date', (v_week0 + 0)::text,
      'driverId', d.id, 'driverName', d.name, 'type', 'Payment_Received', 'category', 'Cash Collection',
      'amount', a.amount, 'status', 'Completed', 'paymentMethod', 'Cash', 'isReconciled', false,
      'description', 'Cash handed in (no week picked yet)', 'productLine', 'fleet',
      'time', '09:30', 'timestamp', (v_week0 + time '09:30')::text,
      'metadata', '{}'::jsonb, 'source', 'testcopy_seed')
  FROM tc_drivers d
  JOIN (VALUES (1, 5000), (2, 8000)) AS a(n, amount) ON a.n = d.n
  ON CONFLICT (id) DO NOTHING;

  -- Two pump fills still waiting for the fleet: photos that couldn't be read.
  INSERT INTO fleet.transactions (id, legacy_kv_id, organization_id, date, driver_id, vehicle_id, type, category, amount, status, payload_json)
  SELECT 'tc-tx-waiting-fill-' || a.n, 'transaction:tc-tx-waiting-fill-' || a.n, v_org_t, current_date - 1, d.id, f.vehicle_id,
    'Expense', 'Fuel', -a.amount, 'Pending',
    jsonb_build_object('id', 'tc-tx-waiting-fill-' || a.n, 'organizationId', v_org_t, 'date', (current_date - 1)::text,
      'driverId', d.id, 'driverName', d.name, 'vehicleId', f.vehicle_id, 'type', 'Expense', 'category', 'Fuel',
      'amount', -a.amount, 'quantity', a.litres, 'status', 'Pending', 'paymentMethod', 'Gas Card', 'isReconciled', false,
      'odometer', f.odometer + 220, 'description', 'Fuel fill from the driver''s phone', 'productLine', 'fleet',
      'time', '08:15', 'timestamp', ((current_date - 1) + time '08:15')::text,
      'metadata', jsonb_build_object('paymentSource', 'company_card', 'captureId', 'tc-waiting-fill-' || a.n,
        'photoReadStatus', 'needs_look', 'needsLookReason', 'The pump photo is too blurry to read.', 'needsLookAt', now()),
      'source', 'testcopy_seed')
  FROM (VALUES (1, 6200, 31.5), (2, 5400, 27.4)) AS a(n, amount, litres)
  JOIN tc_drivers d ON d.n = a.n
  CROSS JOIN LATERAL (
    SELECT e.vehicle_id, (e.payload_json->>'odometer')::numeric AS odometer FROM fleet.fuel_entries e
    WHERE e.organization_id = v_org_t AND e.driver_id = d.id ORDER BY e.date DESC LIMIT 1
  ) f
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO ledger.settlement_movements (
    organization_id, driver_id, period_anchor, kind, amount_minor, method, reference, reason,
    actor_id, idempotency_key, approval_state, status, source_transaction_id, metadata
  )
  SELECT v_org, p.driver_id, p.period_anchor,
    CASE WHEN p.settlement_paid > 0 THEN 'pay' ELSE 'collect' END,
    (CASE WHEN p.settlement_paid > 0 THEN p.settlement_paid ELSE p.cash_returned END * 100)::bigint,
    CASE WHEN p.settlement_paid > 0 THEN 'bank_transfer' ELSE 'cash' END,
    'TC-' || to_char(p.period_anchor, 'YYYYMMDD'), 'Weekly settlement', v_owner,
    'tc-settle:' || p.driver_id || ':' || p.period_anchor, 'none', 'posted',
    'tc-tx-' || p.driver_id || '-' || p.period_anchor,
    jsonb_build_object('source', 'testcopy_seed')
  FROM ledger.driver_financial_periods p
  WHERE p.organization_id = v_org AND p.settlement_status = 'settled'
    AND (p.settlement_paid > 0 OR p.cash_returned > 0)
  ON CONFLICT (organization_id, idempotency_key) DO NOTHING;
END $$;

-- Live has the rebuilt Week Reconciliation on for every company (feature_flag:recon_v2, checked 17 Dec).
-- Without it the toll pages are blank in the test copy.
INSERT INTO public.kv_store_37f42386 (key, value)
VALUES ('feature_flag:recon_v2', '{"enabled": true, "enabledForOrgs": [], "disabledForOrgs": []}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- Driver offline P1.2: live has the inventory kit switches on; the test car gets a small kit so
-- "Check my kit" and the hand-over kit step can be tried.
INSERT INTO public.platform_feature_flags (name, enabled) VALUES
  ('fleet_inventory_phase1_engine', true),
  ('fleet_inventory_phase2_stock', true),
  ('fleet_inventory_phase3_kits', true)
ON CONFLICT (name) DO UPDATE SET enabled = EXCLUDED.enabled;

DO $$
DECLARE
  v_org text := 'a7e50000-0000-4000-8000-000000000001';
  v_tpl uuid;
  v_ver uuid;
  v_vest uuid;
  v_tri uuid;
  v_aid uuid;
  v_mount uuid;
BEGIN
  INSERT INTO fleet.inv_settings (organization_id) VALUES (v_org) ON CONFLICT (organization_id) DO NOTHING;
  INSERT INTO fleet.inv_item (organization_id, sku, name, tracking, uom, default_unit_cost) VALUES
    (v_org, 'TC-VEST', 'Reflective vest', 'quantity', 'ea', 2500),
    (v_org, 'TC-TRI', 'Warning triangle', 'quantity', 'ea', 1200),
    (v_org, 'TC-AID', 'First aid kit', 'quantity', 'ea', 3000),
    (v_org, 'TC-MOUNT', 'Phone mount', 'quantity', 'ea', 1800)
  ON CONFLICT DO NOTHING;
  SELECT id INTO v_vest FROM fleet.inv_item WHERE organization_id = v_org AND sku = 'TC-VEST';
  SELECT id INTO v_tri FROM fleet.inv_item WHERE organization_id = v_org AND sku = 'TC-TRI';
  SELECT id INTO v_aid FROM fleet.inv_item WHERE organization_id = v_org AND sku = 'TC-AID';
  SELECT id INTO v_mount FROM fleet.inv_item WHERE organization_id = v_org AND sku = 'TC-MOUNT';

  IF NOT EXISTS (SELECT 1 FROM fleet.kit_template WHERE organization_id = v_org AND code = 'TC-KIT') THEN
    INSERT INTO fleet.kit_template (organization_id, code, name, classification)
    VALUES (v_org, 'TC-KIT', 'Test car kit', 'rideshare');
  END IF;
  SELECT id INTO v_tpl FROM fleet.kit_template WHERE organization_id = v_org AND code = 'TC-KIT';
  IF NOT EXISTS (SELECT 1 FROM fleet.kit_template_version WHERE organization_id = v_org AND template_id = v_tpl AND status = 'production') THEN
    INSERT INTO fleet.kit_template_version (organization_id, template_id, version, status)
    VALUES (v_org, v_tpl, 1, 'production');
  END IF;
  SELECT id INTO v_ver FROM fleet.kit_template_version
   WHERE organization_id = v_org AND template_id = v_tpl AND status = 'production' LIMIT 1;
  IF NOT EXISTS (SELECT 1 FROM fleet.kit_template_line WHERE organization_id = v_org AND version_id = v_ver) THEN
    INSERT INTO fleet.kit_template_line (organization_id, version_id, line_type, item_id, qty_required, required, blocks_road_clearance, install_position, sort_order) VALUES
      (v_org, v_ver, 'item', v_vest, 1, true, false, 'Door pocket', 1),
      (v_org, v_ver, 'item', v_tri, 1, true, false, 'Boot', 2),
      (v_org, v_ver, 'item', v_aid, 1, true, false, 'Glovebox', 3),
      (v_org, v_ver, 'item', v_mount, 1, true, false, 'Dashboard', 4);
  END IF;
  -- Every test car gets the kit and its stock spot, as on live (inventory integrity check: no car without a kit).
  INSERT INTO fleet.vehicle_kit (organization_id, vehicle_id, template_id, version_id)
  SELECT v_org, v.id, v_tpl, v_ver FROM fleet.vehicles v WHERE v.organization_id = v_org
  ON CONFLICT (organization_id, vehicle_id) DO NOTHING;
  PERFORM fleet.ensure_vehicle_inv_locations(v_org);
END $$;

COMMIT;

-- Gas cards (Pull from Advance Fleet Card, docs/plans/jaa-pull-build-contract.md §8):
-- Roam's JAA account, two fake cards on the fake fleet's cars A and B, and one old statement upload
-- (so the page reads "Never pulled. Last statement upload: Sun 6 Dec.").
INSERT INTO places.gas_card_program (id, code, display_name, mode, organization_id, card_fee_to_fleet, status, created_at, updated_at)
VALUES ('tc-jaa-roam', '00002920', 'DIGITAL GOODYS', 'roam_managed', NULL, NULL, 'active',
  '2026-11-01T12:00:00Z', '2026-11-01T12:00:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.kv_store_37f42386 (key, value) VALUES
  ('jaa_csv_import:tc-jaa-upload-1', jsonb_build_object(
    'id', 'tc-jaa-upload-1', 'fileName', 'CompanyTransactions-Nov30-Dec6.csv', 'source', 'upload', 'status', 'completed',
    'uploadedAt', '2026-12-06T15:00:00.000Z', 'createdAt', '2026-12-06T15:00:00.000Z',
    'savedEntries', 0, 'unmatchedCount', 0, 'skippedDuplicates', 0, 'declined', 0, 'feeCount', 0,
    'fromDate', '2026-11-30', 'toDate', '2026-12-06', 'statementWeeks', '[]'::jsonb, 'createdByName', 'Test staff'))
ON CONFLICT (key) DO NOTHING;

INSERT INTO fleet.fuel_cards (id, organization_id, legacy_kv_id, payload_json, created_at, updated_at)
SELECT k.id, 'a7e50000-0000-4000-8000-000000000001', 'fuel_card:' || k.id,
  jsonb_build_object(
    'id', k.id, 'organizationId', 'a7e50000-0000-4000-8000-000000000001', 'cardNumber', k.num,
    'provider', 'Jamaica Automobile Association (JAA) Advance', 'jaaCompanyCode', '00002920',
    'status', 'Active', 'jaaCardType', 'rental', 'assignedVehicleId', k.car, 'source', 'testcopy_seed'),
  now(), now()
FROM (VALUES
  ('tc-jaa-card-a', '00002920RN0001', 'tc_car_01'),
  ('tc-jaa-card-b', '00002920RN0002', 'tc_car_02')
) AS k(id, num, car)
ON CONFLICT (id) DO NOTHING;
