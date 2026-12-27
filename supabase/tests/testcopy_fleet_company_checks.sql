-- Health check for the test copy's fake company (supabase/seeds/testcopy_fleet_company.sql).
-- Each row is one rule the fake world must follow so it behaves like live.
-- problems = how many rows break the rule (0 = OK). Read-only; local test copy and CI only.
-- Run by: pnpm testcopy:check (also at the end of pnpm testcopy:reset) and the CI replay job.
WITH org AS (
  SELECT 'a7e50000-0000-4000-8000-000000000001'::text AS t, 'a7e50000-0000-4000-8000-000000000001'::uuid AS u
),
today AS (SELECT (now() AT TIME ZONE 'America/Jamaica')::date AS d)
SELECT rule, problems, fix FROM (
  SELECT 1 AS ord, 'fake company has 10 drivers' AS rule,
    abs(10 - (SELECT count(*) FROM fleet.drivers d, org WHERE d.organization_id = org.t))::int AS problems,
    'seed did not load the drivers' AS fix
  UNION ALL
  SELECT 2, 'driver id = their sign-in account id (as on live)',
    (SELECT count(*) FROM fleet.drivers d, org WHERE d.organization_id = org.t
       AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id::text = d.id))::int,
    'give the driver an auth.users row with the same id'
  UNION ALL
  SELECT 3, 'every fleet driver has an open fleet membership',
    (SELECT count(*) FROM fleet.drivers d, org WHERE d.organization_id = org.t
       AND NOT EXISTS (SELECT 1 FROM fleet.workforce_memberships m
                       WHERE m.user_id::text = d.id AND m.organization_id = org.u AND m.ended_at IS NULL))::int,
    'add a fleet.workforce_memberships row (Remove from Fleet needs it)'
  UNION ALL
  SELECT 4, 'every fleet driver has a Roam Driver profile in the company',
    (SELECT count(*) FROM fleet.drivers d, org WHERE d.organization_id = org.t
       AND NOT EXISTS (SELECT 1 FROM public.driver_profiles p
                       WHERE p.user_id::text = d.id AND p.mode = 'fleet' AND p.fleet_id = org.u))::int,
    'add a public.driver_profiles row (mode fleet)'
  UNION ALL
  SELECT 5, 'Uber driver ids are UUIDs, as on live (driver overview reads them as ledger aliases)',
    (SELECT count(*) FROM fleet.drivers d, org WHERE d.organization_id = org.t
       AND d.uber_driver_id IS NOT NULL
       AND (length(d.uber_driver_id) <> 36
            OR d.uber_driver_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'))::int,
    'use a UUID for fleet.drivers.uber_driver_id'
  UNION ALL
  SELECT 6, 'every car in use is approved in the Dominion catalogue',
    (SELECT count(*) FROM fleet.vehicles v, org WHERE v.organization_id = org.t
       AND (v.status = 'Active' OR v.current_driver_id IS NOT NULL)
       AND (v.vehicle_catalog_id IS NULL
            OR NOT EXISTS (SELECT 1 FROM public.vehicle_catalog c WHERE c.id::text = v.vehicle_catalog_id)
            OR coalesce(v.payload_json->>'catalogStatus', 'matched') <> 'matched'))::int,
    'link the car to a public.vehicle_catalog row and set catalogStatus matched'
  UNION ALL
  SELECT 6.5, 'a driver with a car points back at it (vehicle + assignedVehicleId), as on live',
    (SELECT count(*) FROM fleet.vehicles v, org WHERE v.organization_id = org.t AND v.current_driver_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM fleet.drivers d WHERE d.id = v.current_driver_id
                       AND d.payload_json->>'vehicle' = v.id AND d.payload_json->>'assignedVehicleId' = v.id))::int,
    'set fleet.drivers.payload_json vehicle and assignedVehicleId to the car id'
  UNION ALL
  SELECT 7, 'catalogue models of the fake cars have generation + body type (picture lookup needs them)',
    (SELECT count(*) FROM fleet.vehicles v, org, public.vehicle_catalog c
       WHERE v.organization_id = org.t AND c.id::text = v.vehicle_catalog_id
         AND (coalesce(c.generation, '') = '' OR coalesce(c.body_type, '') = ''))::int,
    'fill public.vehicle_catalog.generation and body_type in the seed'
  UNION ALL
  SELECT 8, 'exactly 1 parked car, with a pending request in Dominion',
    abs(1 - (SELECT count(*) FROM fleet.vehicles v, org WHERE v.organization_id = org.t
               AND v.vehicle_catalog_id IS NULL AND v.current_driver_id IS NULL
               AND EXISTS (SELECT 1 FROM public.vehicle_catalog_pending_requests q
                           WHERE q.organization_id = org.t AND q.fleet_vehicle_id = v.id AND q.status = 'pending')
               AND EXISTS (SELECT 1 FROM public.vehicle_catalog_pending_requests q
                           JOIN public.catalog_research_job j ON j.pending_request_id = q.id AND j.state = 'needs_review'
                           JOIN public.catalog_vehicle_proposal p ON p.job_id = j.id AND p.status = 'open'
                           WHERE q.fleet_vehicle_id = v.id)))::int,
    'car 4109TC should be Inactive, no driver, with a pending request that Dominion can approve (Needs review)'
  UNION ALL
  SELECT 9, 'every cash-holding week adds up (collected = applied + returned + held)',
    (SELECT count(*) FROM ledger.driver_financial_periods p, org WHERE p.organization_id = org.u
       AND abs(p.cash_collected - p.cash_returned - p.cash_still_held
               - coalesce((p.metadata->>'cashAppliedToShare')::numeric, 0)) > 0.01)::int,
    'fix the cash columns of ledger.driver_financial_periods'
  UNION ALL
  SELECT 10, 'every active driver has an ended week with cash still held (Log Cash / Edit to tag)',
    (SELECT count(*) FROM fleet.drivers d, org, today WHERE d.organization_id = org.t AND d.status = 'Active'
       AND NOT EXISTS (SELECT 1 FROM ledger.driver_financial_periods p
                       WHERE p.driver_id::text = d.id AND p.period_end < today.d AND p.cash_still_held > 0))::int,
    'leave cash held on last week for every active driver'
  UNION ALL
  SELECT 10.5, 'every active driver has weekly import rows (Cash Wallet weeks come from them)',
    (SELECT count(*) FROM fleet.drivers d, org WHERE d.organization_id = org.t AND d.status = 'Active'
       AND NOT EXISTS (SELECT 1 FROM fleet.driver_metrics m
                       WHERE m.driver_id = d.id AND m.payload_json ? 'periodStart'))::int,
    'add fleet.driver_metrics rows (periodStart/periodEnd) for finished weeks'
  UNION ALL
  SELECT 11, 'settlement cash payments are tagged to their week; 2 left untagged on purpose',
    abs(2 - (SELECT count(*) FROM fleet.transactions t, org WHERE t.organization_id = org.t
               AND t.category = 'Cash Collection'
               AND coalesce(t.payload_json->'metadata'->>'workPeriodStart', '') = ''))::int,
    'Cash Collection rows need payload_json.metadata.workPeriodStart/End'
  UNION ALL
  SELECT 11.5, 'all 7 Roam Plug sections are switched on, as on live',
    (7 - (SELECT count(*) FROM public.platform_feature_flags f WHERE f.name LIKE 'plug.%' AND f.enabled))::int,
    'add the plug.* rows to public.platform_feature_flags (supabase/seeds/testcopy_driver_plug.sql)'
  UNION ALL
  SELECT 12, 'all test sign-in accounts exist',
    abs(15 - (SELECT count(*) FROM auth.users u WHERE u.email IN (
      'testfleet-owner@local.test', 'testfleet-manager@local.test', 'testfleet-driver@local.test',
      'testfleet-keisha@local.test', 'testfleet-devon@local.test', 'testfleet-tanya@local.test',
      'testfleet-omar@local.test', 'testfleet-shanice@local.test', 'testfleet-marlon@local.test',
      'testfleet-rohan@local.test', 'testfleet-kemar@local.test', 'testfleet-latoya@local.test',
      'testfleet-independent@local.test', 'testplug-customer@local.test', 'testdominion-owner@local.test')))::int,
    'seed is missing a test account (list in scripts/lib/testcopyLocal.mjs TESTCOPY_ACCOUNTS)'
  UNION ALL
  SELECT 13, 'saved week = what is still owed, as live (0 once settled; share − cash − paid otherwise)',
    (SELECT count(*) FROM ledger.driver_financial_periods p, org WHERE p.organization_id = org.u
       AND p.status = 'closed'
       AND abs(p.settlement_amount - (p.payout_net - (p.cash_collected - p.cash_returned) - p.settlement_paid)) > 0.01)::int,
    'settlement_amount must be the signed amount still owed, not the take-home'
) r
ORDER BY ord;
