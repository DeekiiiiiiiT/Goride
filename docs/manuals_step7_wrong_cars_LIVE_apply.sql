-- Step 7 item 4 — the one-time wrong-car clean-up (4 Dec 2026). Run this AFTER docs/manuals_step7_LIVE_apply.sql.
-- Expected on live (Claude review, 4 Dec ~19:30 UTC, rolled back): 70 links taken off (32 proved another car's figure +
-- 38 on the 4 blank-engine KF Pixis Vans, which wait until their engine type is filled), wrong_car 0 afterwards.
--
-- Data only: no table, column or function is created here (private.mm_wrong_car_remove is made by the rule SQL). One
-- transaction; it stops with "Nothing changed" when it looks already applied.
--
-- What it does (docs/manuals-self-running-audit.md §5 Step 7 item 4): reads every approved value's link to a car again
-- with today's rule. Still the car's figure → it stays. Not the car's (`~`) → it is taken off that car:
--   * the car gets back exactly what it had before — its own audit line's "before", never a guess;
--   * the car leaves the value's car list (a value with no car left is a draft again, so the decide places it afresh);
--   * a history line `manual_wrong_car_removed` records what came off and what went back;
--   * the value's book is marked "decide again", so another of its figures can reach a car the words allow.
--
-- On the live data measured 4 Dec 18:40 UTC that is the 18 older wrong-car values: 5 HiAce / Regius Ace "LSD, FR" links
-- on 4WD cars, 1 Probox link no car can be told for, and 48 links that stay. Items 1 and 2 also make the Pixis Van's
-- "Turbo" coolant figures (32 links) sit on cars now proved Petrol, which are wrong for the same reason — this pass
-- reads every link, so they are taken off too and the health card's wrong-car line ends at 0.
--
-- Before this pass, check on live (read only):
--   SELECT count(*) FROM public.maintenance_manual_spec_row s CROSS JOIN LATERAL unnest(s.version_ids) c(car_id)
--   WHERE s.status = 'active' AND private.mm_spec_condition_of(s.kind, s.key, s.applies_to, c.car_id, s.value) = '~';
-- Expect 38 with items 1 + 2 in (54 before them, of which 48 stay).

BEGIN;

DO $step7_wrong_cars$
DECLARE
  r record;
  w record;
  v_links integer := 0;
  v_taken integer := 0;
  v_left integer := 0;
  v_list text := '';
BEGIN
  SELECT count(*) INTO v_links
  FROM public.maintenance_manual_spec_row s
  CROSS JOIN LATERAL unnest(s.version_ids) c(car_id)
  WHERE s.status = 'active'
    AND private.mm_spec_condition_of(s.kind, s.key, s.applies_to, c.car_id, s.value) = '~';

  IF v_links = 0 THEN
    RAISE EXCEPTION 'Nothing changed: no approved value sits on a car its own printed words exclude.';
  END IF;

  FOR r IN
    SELECT s.id AS spec_id, s.kind, s.key, s.applies_to, c.car_id,
           vc.make, vc.model, vc.engine_code, vc.drivetrain, vc.transmission
    FROM public.maintenance_manual_spec_row s
    CROSS JOIN LATERAL unnest(s.version_ids) c(car_id)
    JOIN public.vehicle_catalog vc ON vc.id = c.car_id
    WHERE s.status = 'active'
      AND private.mm_spec_condition_of(s.kind, s.key, s.applies_to, c.car_id, s.value) = '~'
    ORDER BY s.id, c.car_id
  LOOP
    SELECT * INTO w FROM private.mm_wrong_car_remove(r.spec_id, r.car_id, NULL);
    IF w.removed THEN
      v_taken := v_taken + 1;
      v_list := v_list || format(E'\n  %s %s (%s, %s) — %s / %s — gave back %s',
                                 r.make, r.model, r.engine_code, r.drivetrain,
                                 r.kind, r.key, COALESCE(w.restored_value, 'nothing (it had none)'));
    END IF;
  END LOOP;

  SELECT count(*) INTO v_left
  FROM public.maintenance_manual_spec_row s
  CROSS JOIN LATERAL unnest(s.version_ids) c(car_id)
  WHERE s.status = 'active'
    AND private.mm_spec_condition_of(s.kind, s.key, s.applies_to, c.car_id, s.value) = '~';

  RAISE NOTICE 'Step 7 item 4: % wrong car link(s) taken off; % left (should be 0).%', v_taken, v_left, v_list;
END
$step7_wrong_cars$;

COMMIT;

-- Expect after this:
--   wrong_car = 0               (the health card's new line, and the check the pass just did)
--   removed_lines = the number of history lines the pass wrote
--   cars_given_back = the cars whose own old figure went back
SELECT (SELECT count(*)
          FROM public.maintenance_manual_spec_row s
          CROSS JOIN LATERAL unnest(s.version_ids) c(car_id)
         WHERE s.status = 'active'
           AND private.mm_spec_condition_of(s.kind, s.key, s.applies_to, c.car_id, s.value) = '~') AS wrong_car,
       (SELECT count(*)
          FROM public.dominion_audit_log a
         WHERE a.action = 'manual_wrong_car_removed') AS removed_lines,
       (SELECT count(*)
          FROM public.dominion_audit_log a
         WHERE a.action = 'manual_wrong_car_removed'
           AND a.before ->> 'restored' IS NOT NULL) AS cars_given_back;
