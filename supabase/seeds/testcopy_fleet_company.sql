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

  ---------------------------------------------------------------------------
  -- Cars
  ---------------------------------------------------------------------------
  CREATE TEMP TABLE tc_cars ON COMMIT DROP AS
  SELECT * FROM (VALUES
    (1, 'tc_car_01', '4101TC', 'Toyota', 'Roomy', 2019, 'white'),
    (2, 'tc_car_02', '4102TC', 'Toyota', 'Axio', 2018, 'silver'),
    (3, 'tc_car_03', '4103TC', 'Nissan', 'Note', 2019, 'blue'),
    (4, 'tc_car_04', '4104TC', 'Honda', 'Fit', 2017, 'grey'),
    (5, 'tc_car_05', '4105TC', 'Toyota', 'Roomy', 2020, 'black'),
    (6, 'tc_car_06', '4106TC', 'Suzuki', 'Swift', 2018, 'red'),
    (7, 'tc_car_07', '4107TC', 'Toyota', 'Sienta', 2019, 'white'),
    (8, 'tc_car_08', '4108TC', 'Nissan', 'Latio', 2016, 'silver')
  ) AS t(n, id, plate, make, model, year, colour);

  INSERT INTO fleet.vehicles (id, organization_id, license_plate, legacy_kv_id, year, make, model, status, payload_json)
  SELECT c.id, v_org_t, c.plate, 'vehicle:' || c.id, c.year, c.make, c.model, 'Active',
    jsonb_build_object(
      'id', c.id, 'organizationId', v_org_t, 'licensePlate', c.plate, 'make', c.make,
      'model', c.model, 'year', c.year, 'status', 'Active', 'color', initcap(c.colour)
    )
  FROM tc_cars c
  ON CONFLICT (id) DO NOTHING;

  ---------------------------------------------------------------------------
  -- Drivers (uuid ids: ledger.entries.driver_id is a uuid)
  ---------------------------------------------------------------------------
  CREATE TEMP TABLE tc_drivers ON COMMIT DROP AS
  SELECT t.*, ('a7e5d000-0000-4000-8000-0000000000' || lpad(t.n::text, 2, '0')) AS id
  FROM (VALUES
    -- n, name, phone, status, car, uber share %, indrive share %, user id (Driver app login)
    (1, 'Andre Campbell', '876-555-0101', 'Active', 1, 60, 30, 'a7e50001-0000-4000-8000-000000000003'),
    (2, 'Keisha Brown', '876-555-0102', 'Active', 2, 70, 20, NULL),
    (3, 'Devon Williams', '876-555-0103', 'Active', 3, 40, 50, NULL),
    (4, 'Tanya Reid', '876-555-0104', 'Active', 4, 80, 10, NULL),
    (5, 'Omar Thompson', '876-555-0105', 'Active', 5, 50, 40, NULL),
    (6, 'Shanice Grant', '876-555-0106', 'Active', 6, 30, 60, NULL),
    (7, 'Marlon Clarke', '876-555-0107', 'Active', 7, 65, 25, NULL),
    (8, 'Rohan Bailey', '876-555-0108', 'Inactive', NULL, 55, 35, NULL),
    (9, 'Kemar Francis', '876-555-0109', 'Active', 8, 45, 45, NULL),
    (10, 'Latoya Morgan', '876-555-0110', 'Active', NULL, 70, 20, NULL)
  ) AS t(n, name, phone, status, car, uber_pct, indrive_pct, user_id);

  INSERT INTO fleet.drivers (
    id, legacy_kv_id, organization_id, user_id, name, email, phone, status,
    assigned_vehicle_id, uber_driver_id, indrive_driver_id, service_lines, payload_json
  )
  SELECT d.id, 'driver:' || d.id, v_org_t, d.user_id, d.name,
    lower(replace(d.name, ' ', '.')) || '@example.test', d.phone, d.status,
    c.id, 'UBR-TC-' || lpad(d.n::text, 4, '0'), 'IND-TC-' || lpad(d.n::text, 4, '0'),
    ARRAY['rideshare'],
    jsonb_strip_nulls(jsonb_build_object(
      'id', d.id, 'organizationId', v_org_t, 'name', d.name,
      'firstName', split_part(d.name, ' ', 1), 'lastName', split_part(d.name, ' ', 2),
      'email', lower(replace(d.name, ' ', '.')) || '@example.test', 'phone', d.phone,
      'status', d.status, 'licenseNumber', 'TC' || lpad((100000 + d.n * 7919)::text, 9, '0'),
      -- Shanice Grant (6, no login) has an expired licence to test "Dispatch blocked"; the rest are valid.
      'licenseExpiry', (v_today + CASE WHEN d.n = 6 THEN -10 ELSE 60 + d.n * 47 END)::text,
      'uberDriverId', 'UBR-TC-' || lpad(d.n::text, 4, '0'),
      'inDriveDriverId', 'IND-TC-' || lpad(d.n::text, 4, '0'),
      'assignedVehicleId', c.id, 'assignedVehiclePlate', c.plate,
      'assignedVehicleName', CASE WHEN c.id IS NULL THEN NULL ELSE c.make || ' ' || c.model END,
      'serviceLines', jsonb_build_array('rideshare'), 'userId', d.user_id,
      'joinedAt', (v_start - d.n * 30)::text
    ))
  FROM tc_drivers d LEFT JOIN tc_cars c ON c.n = d.car
  ON CONFLICT (id) DO NOTHING;

  -- Each car points back at its driver (the Dashboard reads the car's currentDriverId).
  UPDATE fleet.vehicles v
  SET payload_json = v.payload_json || jsonb_build_object('currentDriverId', d.id, 'currentDriverName', d.name)
  FROM tc_drivers d JOIN tc_cars c ON c.n = d.car
  WHERE v.id = c.id;

  -- Roam Driver app profiles: Andre is a fleet driver; Nadia drives independently (no company).
  INSERT INTO public.driver_profiles (id, user_id, mode, fleet_id, fleet_joined_at, fleet_role, status, onboarding_complete, display_name)
  VALUES
    ('a7e50002-0000-4000-8000-000000000003', 'a7e50001-0000-4000-8000-000000000003', 'fleet', v_org, now() - interval '200 days', 'driver', 'active', true, 'Andre Campbell'),
    ('a7e50002-0000-4000-8000-000000000004', 'a7e50001-0000-4000-8000-000000000004', 'independent', NULL, NULL, NULL, 'active', true, 'Nadia Spence')
  ON CONFLICT (user_id) DO NOTHING;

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
    abs(w.net), (abs(w.net) * 100)::bigint, w.net, (w.net * 100)::bigint,
    CASE WHEN w.age >= 4 THEN 'settled'
         WHEN w.age >= 2 AND w.net > 0 THEN 'company_owes'
         WHEN w.age >= 2 THEN 'driver_owes'
         ELSE 'pending' END,
    CASE WHEN w.age >= 4 THEN abs(w.net) ELSE 0 END,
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
           ELSE 0 END AS held                              -- applied to share, or handed back
    FROM (
      SELECT tw.*, round(tw.gross * 0.45, 2) AS share,
        round(tw.gross * 0.45, 2) - tw.cash AS net,
        ((v_week0 - tw.anchor) / 7) AS age
      FROM tc_weeks tw
    ) x
  ) w
  ON CONFLICT (driver_id, period_anchor) DO NOTHING;

  -- Settled weeks: the payout or the cash collection that settled them.
  INSERT INTO fleet.transactions (id, legacy_kv_id, organization_id, date, driver_id, type, category, amount, status, payload_json)
  SELECT x.id, 'transaction:' || x.id, v_org_t, x.paid_on, x.driver_id, x.type, x.category, x.amount, 'Completed',
    jsonb_build_object('id', x.id, 'organizationId', v_org_t, 'date', x.paid_on::text, 'driverId', x.driver_id,
      'type', x.type, 'category', x.category, 'amount', x.amount, 'status', 'Completed',
      'paymentMethod', x.method, 'description', x.category || ' for week of ' || x.period_anchor::text,
      'source', 'testcopy_seed')
  FROM (
    SELECT 'tc-tx-' || p.driver_id || '-' || p.period_anchor AS id, p.driver_id, p.period_anchor,
      p.period_anchor + 9 AS paid_on,
      CASE WHEN p.payout_net > 0 THEN 'Payout' ELSE 'Payment_Received' END AS type,
      CASE WHEN p.payout_net > 0 THEN 'Driver Payouts' ELSE 'Cash Collection' END AS category,
      CASE WHEN p.payout_net > 0 THEN -p.settlement_amount ELSE p.settlement_amount END AS amount,
      CASE WHEN p.payout_net > 0 THEN 'Bank Transfer' ELSE 'Cash' END AS method
    FROM ledger.driver_financial_periods p
    WHERE p.organization_id = v_org AND p.settlement_status = 'settled' AND p.settlement_amount > 0
  ) x
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO ledger.settlement_movements (
    organization_id, driver_id, period_anchor, kind, amount_minor, method, reference, reason,
    actor_id, idempotency_key, approval_state, status, source_transaction_id, metadata
  )
  SELECT v_org, p.driver_id, p.period_anchor,
    CASE WHEN p.payout_net > 0 THEN 'pay' ELSE 'collect' END,
    p.settlement_amount_minor,
    CASE WHEN p.payout_net > 0 THEN 'bank_transfer' ELSE 'cash' END,
    'TC-' || to_char(p.period_anchor, 'YYYYMMDD'), 'Weekly settlement', v_owner,
    'tc-settle:' || p.driver_id || ':' || p.period_anchor, 'none', 'posted',
    'tc-tx-' || p.driver_id || '-' || p.period_anchor,
    jsonb_build_object('source', 'testcopy_seed')
  FROM ledger.driver_financial_periods p
  WHERE p.organization_id = v_org AND p.settlement_status = 'settled' AND p.settlement_amount_minor > 0
  ON CONFLICT (organization_id, idempotency_key) DO NOTHING;
END $$;

COMMIT;
