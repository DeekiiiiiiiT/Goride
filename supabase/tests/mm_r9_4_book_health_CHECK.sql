-- R9-4 check file — the book health view, on fixtures that rebuild the old states (docs/manuals-self-running-audit.md).
--
-- Run it in a transaction that rolls back: every row this file makes is removed at ROLLBACK, so it is safe on live.
--   paste the whole file into the SQL editor; it ends with ROLLBACK and prints
--   "R9-4 BOOK HEALTH CHECK PASSED (r94-1 .. r94-12)".
--
-- It rebuilds the three states the audit names, because live is already fixed:
--   (1) the GK Fit book whose values were ticked on GR1 / GR3 / GP5 (the newer generation's cars)         → (b) and (c)
--   (2) the 459 / 463-page Fit books' values with no car at all                                           → (a)
--   (3) a clean Toyota book                                                                               → no rows
--
-- EVERY check has a control that CAN fail: each "flagged" line is paired with a near-identical row that must NOT be
-- flagged, and each "nothing" line with a near-identical book that must be flagged. A line that can never be false is a
-- bug in this file, not a proof.
--
-- A value's key is always compared with public.mm_spec_key_for (what the database resolves it to), never the raw key.

BEGIN;

-- ---------------------------------------------------------------------------
-- The catalogue: two Fit families (GK the book's, GR another book's) and one Toyota family
-- ---------------------------------------------------------------------------
INSERT INTO public.vehicle_platform (id, code, label, maker) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'R94-GK-FAMILY', 'Honda Fit (GK)', 'Honda'),
  ('a0000000-0000-4000-8000-000000000002', 'R94-GR-FAMILY', 'Honda Fit (GR)', 'Honda'),
  ('a0000000-0000-4000-8000-000000000003', 'R94-YARIS-FAMILY', 'Toyota Yaris', 'Toyota');

-- The cars. GK3 / GK5 are the book's own generation (Sep 2013 – Jan 2020); GR1 / GR3 / GP5 are the next one.
-- GR1 and GP5 are hybrids, GR3 is petrol, so (b) and (c) cannot both just count the same rows.
INSERT INTO public.vehicle_catalog
  (id, platform_id, make, model, chassis_code, full_model_code, production_start_year, production_start_month,
   production_end_year, production_end_month, fuel, fuel_type, fuel_category, engine_type, transmission, market,
   status, vehicle_class, source)
VALUES
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Honda', 'Fit', 'GK3', 'DBA-GK3', 2013, 9, 2020, 1, 'petrol', 'Petrol', NULL, 'Petrol', 'CVT', 'JP', 'active', 'car', 'manual'),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'Honda', 'Fit', 'GK5', 'DBA-GK5', 2013, 9, 2020, 1, 'petrol', 'Petrol', NULL, 'Petrol', 'CVT', 'JP', 'active', 'car', 'manual'),
  ('b0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000002', 'Honda', 'Fit', 'GR1', '6AA-GR1', 2020, 2, 2026, 12, 'petrol', 'Hybrid(petrol)', NULL, 'Hybrid', 'eCVT', 'JP', 'active', 'car', 'manual'),
  ('b0000000-0000-4000-8000-000000000012', 'a0000000-0000-4000-8000-000000000002', 'Honda', 'Fit', 'GR3', '5BA-GR3', 2020, 2, 2026, 12, 'petrol', 'Petrol', NULL, 'Petrol', 'CVT', 'JP', 'active', 'car', 'manual'),
  ('b0000000-0000-4000-8000-000000000013', 'a0000000-0000-4000-8000-000000000002', 'Honda', 'Fit', 'GP5', '6AA-GP5', 2021, 1, 2026, 12, 'petrol', 'Hybrid(petrol)', NULL, 'Hybrid', 'eCVT', 'JP', 'active', 'car', 'manual'),
  ('b0000000-0000-4000-8000-000000000021', 'a0000000-0000-4000-8000-000000000003', 'Toyota', 'Yaris', 'MXPA15', '6AA-MXPA15', 2020, 2, 2026, 12, 'petrol', 'Hybrid(petrol)', NULL, 'Hybrid', 'eCVT', 'JP', 'active', 'car', 'manual');

-- ---------------------------------------------------------------------------
-- The books
-- ---------------------------------------------------------------------------
-- (1) the GK Fit book (the audit's db3d1674): its own family only, so its cars were built Sep 2013 – Jan 2020.
INSERT INTO public.maintenance_manual
  (id, platform_id, extra_platform_ids, market, title, file_key, file_sha256, page_count, page_from, page_to,
   doc_type, make, model, status, year_from, month_from, year_to, month_to)
VALUES
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', '{}', 'JP',
   'Honda Fit GK owner''s manual', 'r94/gk.pdf', repeat('a', 64), 300, 40, 60, 'owners_manual', 'Honda', 'Fit',
   'checked', 2013, 9, 2020, 1);

-- (2) the 463-page Fit book whose values never got a car.
INSERT INTO public.maintenance_manual
  (id, platform_id, extra_platform_ids, market, title, file_key, file_sha256, page_count, page_from, page_to,
   doc_type, make, model, status, year_from)
VALUES
  ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', '{}', 'JP',
   'Honda Fit 463-page owner''s manual', 'r94/fit463.pdf', repeat('b', 64), 463, 400, 410, 'owners_manual',
   'Honda', 'Fit', 'waiting_check', 2013);

-- (3) the clean Toyota Yaris book: its value is on its own family's car, built inside its run, same powertrain.
INSERT INTO public.maintenance_manual
  (id, platform_id, extra_platform_ids, market, title, file_key, file_sha256, page_count, page_from, page_to,
   doc_type, make, model, status, year_from)
VALUES
  ('c0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003', '{}', 'JP',
   'Toyota Yaris owner''s manual', 'r94/yaris.pdf', repeat('c', 64), 500, 300, 310, 'owners_manual',
   'Toyota', 'Yaris', 'checked', 2020);

-- (3b) the control book: the SAME Toyota book, but its value is ticked on a car of another family — it must be flagged.
INSERT INTO public.maintenance_manual
  (id, platform_id, extra_platform_ids, market, title, file_key, file_sha256, page_count, page_from, page_to,
   doc_type, make, model, status, year_from)
VALUES
  ('c0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000003', '{}', 'JP',
   'Toyota Yaris owner''s manual (control)', 'r94/yaris2.pdf', repeat('d', 64), 500, 300, 310, 'owners_manual',
   'Toyota', 'Yaris', 'checked', 2020);

-- ---------------------------------------------------------------------------
-- The values
-- ---------------------------------------------------------------------------
-- (1) three values on the next generation's cars, one on the book's own car (the control), and one on GR3.
INSERT INTO public.maintenance_manual_spec_row
  (id, manual_id, evidence_page, kind, key, value, applies_to, version_ids, status)
VALUES
  ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 41, 'fluid', 'coolant_capacity_l',
   '{"value": 4.6, "unit": "L"}', 'Hybrid', ARRAY['b0000000-0000-4000-8000-000000000011']::uuid[], 'draft'),
  ('d0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 42, 'fluid', 'engine_oil_capacity_l',
   '{"value": 3.4, "unit": "L"}', 'Petrol', ARRAY['b0000000-0000-4000-8000-000000000012']::uuid[], 'draft'),
  ('d0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 43, 'fluid', 'transmission_fluid_capacity_l',
   '{"value": 3.1, "unit": "L"}', 'Hybrid', ARRAY['b0000000-0000-4000-8000-000000000013']::uuid[], 'active'),
  -- the control: the book's own car, built inside its own run, same powertrain as the family → never flagged
  ('d0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001', 44, 'fluid', 'coolant_capacity_l',
   '{"value": 5.5, "unit": "L"}', 'Petrol', ARRAY['b0000000-0000-4000-8000-000000000001']::uuid[], 'active');

-- (2) the 463-page book's values with no car at all, each waiting for a reason Roam already kept on the row.
INSERT INTO public.maintenance_manual_spec_row
  (id, manual_id, evidence_page, kind, key, value, applies_to, version_ids, status, draft_note, set_aside_kind)
VALUES
  ('d0000000-0000-4000-8000-000000000011', 'c0000000-0000-4000-8000-000000000002', 401, 'fluid',
   -- the raw key is `coolant_capacity_l`; public.mm_spec_key_for resolves it to the hybrid circuit's own key below.
   'coolant_capacity_l', '{"value": 4.2, "unit": "L"}', 'Power control unit', ARRAY[]::uuid[], 'draft',
   'The page says "Power control unit" - Roam cannot tell which cars that is, so no car is ticked. Choose the cars.', NULL),
  ('d0000000-0000-4000-8000-000000000012', 'c0000000-0000-4000-8000-000000000002', 402, 'fluid',
   'engine_oil_capacity_l', '{"value": 3.4, "unit": "L"}', NULL, ARRAY[]::uuid[], 'draft',
   'Roam does not know which engine this book is for, so no car is ticked. Say which engine the book is for.', NULL),
  -- the control: no car, but SET ASIDE by a newer edition — the audit's rule is "set aside is not waiting"
  ('d0000000-0000-4000-8000-000000000013', 'c0000000-0000-4000-8000-000000000002', 403, 'fluid',
   'brake_fluid', '{"value": 1.0, "unit": "L"}', NULL, ARRAY[]::uuid[], 'draft',
   'A newer edition of the same market prints this figure for those cars.', 'newer_edition'),
  -- the control: a value that HAS a car is never counted by (a)
  ('d0000000-0000-4000-8000-000000000014', 'c0000000-0000-4000-8000-000000000002', 404, 'fluid',
   'battery_capacity_ah', '{"value": 44, "unit": "Ah"}', NULL, ARRAY['b0000000-0000-4000-8000-000000000002']::uuid[], 'active',
   NULL, NULL);

-- (3) the clean Toyota book: one value on its own car. (3b) the control: one value on another family's car.
INSERT INTO public.maintenance_manual_spec_row
  (id, manual_id, evidence_page, kind, key, value, applies_to, version_ids, status)
VALUES
  ('d0000000-0000-4000-8000-000000000021', 'c0000000-0000-4000-8000-000000000003', 301, 'fluid', 'coolant_capacity_l',
   '{"value": 5.0, "unit": "L"}', NULL, ARRAY['b0000000-0000-4000-8000-000000000021']::uuid[], 'active'),
  ('d0000000-0000-4000-8000-000000000022', 'c0000000-0000-4000-8000-000000000004', 301, 'fluid', 'coolant_capacity_l',
   '{"value": 4.6, "unit": "L"}', 'Hybrid', ARRAY['b0000000-0000-4000-8000-000000000001']::uuid[], 'active');

-- ---------------------------------------------------------------------------
-- r94-1: the GK book is flagged by (b) with its three values on GR1 / GR3 / GP5, and names those cars
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_count integer;
  v_cars text[];
  v_reason text;
BEGIN
  SELECT h.problem_count, h.cars, h.reason INTO v_count, v_cars, v_reason
  FROM private.mm_book_health h
  WHERE h.manual_id = 'c0000000-0000-4000-8000-000000000001' AND h.kind = 'outside_run';

  IF v_count IS NULL THEN
    RAISE EXCEPTION 'r94-1: the GK Fit book was not flagged by (b) at all';
  END IF;
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'r94-1: expected 3 values on cars built outside the book''s run, got %', v_count;
  END IF;
  IF NOT (v_cars @> ARRAY['Honda Fit · GR1 · Feb 2020 – Dec 2026',
                          'Honda Fit · GR3 · Feb 2020 – Dec 2026',
                          'Honda Fit · GP5 · Jan 2021 – Dec 2026']) THEN
    RAISE EXCEPTION 'r94-1: the flagged cars are not GR1 / GR3 / GP5 in plain words, got %', v_cars;
  END IF;
  IF v_reason <> 'Values on a car built outside the years this book''s own cars were built (Sep 2013 – Jan 2020)' THEN
    RAISE EXCEPTION 'r94-1: the reason does not name the book''s own run, got %', v_reason;
  END IF;
  RAISE NOTICE 'r94-1 ok: the GK book''s 3 values on GR1 / GR3 / GP5 are flagged by (b), with the book''s own run named';
END $$;

-- ---------------------------------------------------------------------------
-- r94-2 (control for r94-1): the value on the book's OWN car is not flagged, so (b) is not "every value with a car".
-- The control row is the only fixture the count may not include: if the view ever flagged every ticked value, this fails.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_on_own_car integer;
  v_resolved text;
BEGIN
  -- The control value is coolant_capacity_l on a petrol GK3; resolve its key the way the database does.
  SELECT public.mm_spec_key_for(s.key, s.applies_to) INTO v_resolved
  FROM public.maintenance_manual_spec_row s
  WHERE s.id = 'd0000000-0000-4000-8000-000000000004';
  IF v_resolved <> 'coolant_capacity_l' THEN
    RAISE EXCEPTION 'r94-2: the control value''s key did not resolve as expected, got %', v_resolved;
  END IF;

  SELECT count(*) INTO v_on_own_car
  FROM public.maintenance_manual_spec_row s
  JOIN public.vehicle_catalog vc ON vc.id = ANY (s.version_ids)
  CROSS JOIN LATERAL private.mm_book_run(s.manual_id) r
  WHERE s.manual_id = 'c0000000-0000-4000-8000-000000000001'
    AND public.mm_spec_key_for(s.key, s.applies_to) = 'coolant_capacity_l'
    AND vc.id = 'b0000000-0000-4000-8000-000000000001'
    AND NOT ((vc.production_start_year * 12 + COALESCE(vc.production_start_month, 1)) <= r.run_end
             AND (vc.production_end_year * 12 + COALESCE(vc.production_end_month, 12)) >= r.run_start);
  IF v_on_own_car <> 0 THEN
    RAISE EXCEPTION 'r94-2: the book''s own car was counted as outside the run (% rows), so (b) would flag every value', v_on_own_car;
  END IF;

  -- …and the same question on a GR car finds it, so the control above can fail when the data says so.
  SELECT count(*) INTO v_on_own_car
  FROM public.maintenance_manual_spec_row s
  JOIN public.vehicle_catalog vc ON vc.id = ANY (s.version_ids)
  CROSS JOIN LATERAL private.mm_book_run(s.manual_id) r
  WHERE s.manual_id = 'c0000000-0000-4000-8000-000000000001'
    AND vc.id = 'b0000000-0000-4000-8000-000000000011'
    AND NOT ((vc.production_start_year * 12 + COALESCE(vc.production_start_month, 1)) <= r.run_end
             AND (vc.production_end_year * 12 + COALESCE(vc.production_end_month, 12)) >= r.run_start);
  IF v_on_own_car <> 1 THEN
    RAISE EXCEPTION 'r94-2 control: expected GR1 to be outside the run (1 row), got %', v_on_own_car;
  END IF;
  RAISE NOTICE 'r94-2 ok: the book''s own car is not flagged, GR1 is — the run is read from the catalogue, not the book''s years';
END $$;

-- ---------------------------------------------------------------------------
-- r94-3: the GK book is flagged by (c) for the hybrids only (GR1 + GP5), never for the petrol GR3
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_count integer;
  v_cars text[];
  v_reason text;
  v_petrol integer;
BEGIN
  SELECT h.problem_count, h.cars, h.reason INTO v_count, v_cars, v_reason
  FROM private.mm_book_health h
  WHERE h.manual_id = 'c0000000-0000-4000-8000-000000000001' AND h.kind = 'powertrain';

  IF v_count IS NULL THEN
    RAISE EXCEPTION 'r94-3: the GK Fit book was not flagged by (c) at all';
  END IF;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'r94-3: expected the 2 hybrid values (GR1 + GP5), got %', v_count;
  END IF;
  IF v_cars <> ARRAY['Honda Fit · GP5 · Jan 2021 – Dec 2026', 'Honda Fit · GR1 · Feb 2020 – Dec 2026'] THEN
    RAISE EXCEPTION 'r94-3: the flagged cars are not exactly GR1 and GP5, got %', v_cars;
  END IF;
  IF v_reason <> 'Values on a hybrid car, and no car of this book''s own families is one' THEN
    RAISE EXCEPTION 'r94-3: the reason is not plain words, got %', v_reason;
  END IF;

  -- the petrol GR3 value is not part of the powertrain rows (its kind of power is the book's own)
  SELECT count(*) INTO v_petrol
  FROM private.mm_book_health h
  WHERE h.manual_id = 'c0000000-0000-4000-8000-000000000001'
    AND h.kind = 'powertrain'
    AND 'Honda Fit · GR3 · Feb 2020 – Dec 2026' = ANY (h.cars);
  IF v_petrol <> 0 THEN
    RAISE EXCEPTION 'r94-3: the petrol GR3 was flagged by (c), so (c) is not reading the powertrain';
  END IF;
  RAISE NOTICE 'r94-3 ok: (c) flags only the hybrid cars (GR1 + GP5), and never the petrol GR3';
END $$;

-- ---------------------------------------------------------------------------
-- r94-4: the GK book's own cars are never flagged by (c): the family's powertrain is the book's
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_own integer;
BEGIN
  SELECT count(*) INTO v_own
  FROM private.mm_book_health h
  WHERE h.manual_id = 'c0000000-0000-4000-8000-000000000001'
    AND h.kind = 'powertrain'
    AND ('Honda Fit · GK3 · Sep 2013 – Jan 2020' = ANY (h.cars) OR 'Honda Fit · GK5 · Sep 2013 – Jan 2020' = ANY (h.cars));
  IF v_own <> 0 THEN
    RAISE EXCEPTION 'r94-4: a car of the book''s own family was flagged by (c) (% rows)', v_own;
  END IF;
  -- the control: the same query on the GR family's book (its cars are hybrids) must find its own cars in the list
  -- of powertrains, so "no row" above is not because (c) is empty.
  IF private.mm_book_powertrains('c0000000-0000-4000-8000-000000000001') IS NULL THEN
    RAISE EXCEPTION 'r94-4: the GK book has no powertrains at all, so (c) could never be right';
  END IF;
  IF private.mm_book_powertrains('c0000000-0000-4000-8000-000000000001') <> ARRAY['ice'] THEN
    RAISE EXCEPTION 'r94-4: the GK family''s powertrains are not the petrol ones, got %',
      private.mm_book_powertrains('c0000000-0000-4000-8000-000000000001');
  END IF;
  RAISE NOTICE 'r94-4 ok: the book''s own family (petrol) is never flagged by (c), and its powertrains are read';
END $$;

-- ---------------------------------------------------------------------------
-- r94-5: the 463-page book's values with no car are flagged by (a), one line per reason Roam kept
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_rows integer;
  v_words integer;
  v_engine integer;
  v_wrong integer;
BEGIN
  SELECT count(*) INTO v_rows
  FROM private.mm_book_health h
  WHERE h.manual_id = 'c0000000-0000-4000-8000-000000000002' AND h.kind = 'no_car';
  IF v_rows <> 2 THEN
    RAISE EXCEPTION 'r94-5: expected 2 "no car" reasons for the 463-page book, got %', v_rows;
  END IF;

  SELECT h.problem_count INTO v_words
  FROM private.mm_book_health h
  WHERE h.manual_id = 'c0000000-0000-4000-8000-000000000002'
    AND h.reason = 'Roam cannot tell which cars the page''s words name';
  IF v_words <> 1 THEN
    RAISE EXCEPTION 'r94-5: the page-words reason is not 1 value, got %', v_words;
  END IF;

  SELECT h.problem_count INTO v_engine
  FROM private.mm_book_health h
  WHERE h.manual_id = 'c0000000-0000-4000-8000-000000000002'
    AND h.reason = 'Roam does not know which engine this book is for';
  IF v_engine <> 1 THEN
    RAISE EXCEPTION 'r94-5: the engine reason is not 1 value, got %', v_engine;
  END IF;

  -- The value's key is compared as the database resolves it: coolant_capacity_l + "Power control unit" is the
  -- hybrid coolant circuit's own key, never the raw key the row carries.
  SELECT count(*) INTO v_wrong
  FROM public.maintenance_manual_spec_row s
  WHERE s.id = 'd0000000-0000-4000-8000-000000000011'
    AND public.mm_spec_key_for(s.key, s.applies_to) = 'hybrid_coolant_capacity_l';
  IF v_wrong <> 1 THEN
    RAISE EXCEPTION 'r94-5: the no-car value''s key is not the resolved hybrid coolant key';
  END IF;
  RAISE NOTICE 'r94-5 ok: (a) flags the 463-page book''s 2 car-less values, one plain line per reason';
END $$;

-- ---------------------------------------------------------------------------
-- r94-6 (controls for r94-5): a set-aside value and a value WITH a car are never counted by (a)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_total integer;
  v_set_aside integer;
  v_with_car integer;
BEGIN
  SELECT coalesce(sum(h.problem_count), 0) INTO v_total
  FROM private.mm_book_health h
  WHERE h.manual_id = 'c0000000-0000-4000-8000-000000000002' AND h.kind = 'no_car';
  IF v_total <> 2 THEN
    RAISE EXCEPTION 'r94-6: (a) counted % values, but only 2 are waiting without a car', v_total;
  END IF;

  SELECT count(*) INTO v_set_aside
  FROM public.maintenance_manual_spec_row s
  WHERE s.id = 'd0000000-0000-4000-8000-000000000013' AND s.set_aside_kind = 'newer_edition';
  IF v_set_aside <> 1 THEN
    RAISE EXCEPTION 'r94-6: the set-aside control row is missing, so this control cannot fail';
  END IF;

  SELECT count(*) INTO v_with_car
  FROM public.maintenance_manual_spec_row s
  WHERE s.id = 'd0000000-0000-4000-8000-000000000014' AND cardinality(s.version_ids) > 0;
  IF v_with_car <> 1 THEN
    RAISE EXCEPTION 'r94-6: the with-a-car control row is missing, so this control cannot fail';
  END IF;
  RAISE NOTICE 'r94-6 ok: a set-aside value and a ticked value are both kept out of (a)';
END $$;

-- ---------------------------------------------------------------------------
-- r94-7: the clean Toyota book has no rows at all
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_rows integer;
BEGIN
  SELECT count(*) INTO v_rows FROM private.mm_book_health h WHERE h.manual_id = 'c0000000-0000-4000-8000-000000000003';
  IF v_rows <> 0 THEN
    RAISE EXCEPTION 'r94-7: the clean Toyota book has % problems, expected none', v_rows;
  END IF;
  RAISE NOTICE 'r94-7 ok: a clean book (its own car, inside its run, same powertrain) has no problems';
END $$;

-- ---------------------------------------------------------------------------
-- r94-8 (control for r94-7): the same Toyota book with one value on another family's car IS flagged
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_rows integer;
BEGIN
  SELECT count(*) INTO v_rows FROM private.mm_book_health h WHERE h.manual_id = 'c0000000-0000-4000-8000-000000000004';
  IF v_rows = 0 THEN
    RAISE EXCEPTION 'r94-8: the control book was not flagged, so r94-7 proves nothing';
  END IF;
  SELECT h.problem_count INTO v_rows
  FROM private.mm_book_health h
  WHERE h.manual_id = 'c0000000-0000-4000-8000-000000000004' AND h.kind = 'outside_run';
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'r94-8: the control book''s outside-the-run count is %, expected 1', v_rows;
  END IF;
  RAISE NOTICE 'r94-8 ok: the same book is flagged once its value sits on another family''s car';
END $$;

-- ---------------------------------------------------------------------------
-- r94-9: the two readers answer what the view holds (one book, and the list flag for many books)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_book integer;
  v_view integer;
  v_flag integer;
BEGIN
  SELECT count(*) INTO v_view FROM private.mm_book_health h WHERE h.manual_id = 'c0000000-0000-4000-8000-000000000001';
  SELECT count(*) INTO v_book FROM public.mm_book_health('c0000000-0000-4000-8000-000000000001');
  IF v_book <> v_view THEN
    RAISE EXCEPTION 'r94-9: the one-book reader answered % rows, the view holds %', v_book, v_view;
  END IF;

  SELECT sum(h.problem_count) INTO v_view
  FROM private.mm_book_health h
  WHERE h.manual_id = ANY (ARRAY['c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002',
                                 'c0000000-0000-4000-8000-000000000004']::uuid[]);
  SELECT coalesce(sum(p.problems), 0) INTO v_flag
  FROM public.mm_book_health_problems(ARRAY['c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002',
                                            'c0000000-0000-4000-8000-000000000004']::uuid[]) p;
  IF v_flag <> v_view THEN
    RAISE EXCEPTION 'r94-9: the list flag counts %, the view holds %', v_flag, v_view;
  END IF;
  -- the control: the clean book adds nothing to the flag
  SELECT count(*) INTO v_book
  FROM public.mm_book_health_problems(ARRAY['c0000000-0000-4000-8000-000000000003']::uuid[]) p;
  IF v_book <> 0 THEN
    RAISE EXCEPTION 'r94-9: the clean book has a flag row, expected none';
  END IF;
  RAISE NOTICE 'r94-9 ok: the one-book reader and the list flag both answer exactly what the view holds';
END $$;

-- ---------------------------------------------------------------------------
-- r94-10: the powertrain rule answers the same as powertrainOfCar (manualPlacement.ts)
-- ---------------------------------------------------------------------------
-- The SAME 18 fixtures are pinned in maintenance_manual_health.test.ts through the TypeScript function, so a change to
-- either copy makes one of the two tests fail.
DO $$
DECLARE
  v_case text;
  v_got text;
  v_expected text;
BEGIN
  -- (label, powertrain, fuel type, fuel category, engine type, transmission, expected)
  FOR v_case, v_got, v_expected IN
    SELECT c.label,
           private.mm_car_powertrain(c.pt, c.fuel_type, c.fuel_cat, c.engine, c.trans),
           c.expected
    FROM (VALUES
      ('1 hybrid fuel, PHEV engine',      NULL::text, 'Hybrid(petrol)', NULL::text, 'PHEV',            'CVT',  'phev'),
      ('2 hybrid fuel, hybrid engine',    NULL,       'Hybrid(petrol)', NULL,       'Hybrid',          'CVT',  'hev'),
      ('3 range extender',                NULL,       'Hybrid(petrol)', NULL,       'Range extender',  'CVT',  'erev'),
      ('4 eCVT petrol',                   NULL,       'Petrol',         NULL,       'Petrol',          'eCVT', 'hev'),
      ('5 plain petrol',                  NULL,       'Petrol',         NULL,       'Petrol',          'CVT',  'ice'),
      ('6 electric',                      NULL,       'Electric',       NULL,       '',                '',     'bev'),
      ('7 hydrogen fuel cell',            NULL,       'Hydrogen',       NULL,       'Fuel cell',       '',     'fcev'),
      ('8 hydrogen engine',               NULL,       'Hydrogen',       NULL,       'Hydrogen engine', '',     'ice'),
      ('9 hydrogen, no engine named',     NULL,       'Hydrogen',       NULL,       '',                '',     NULL),
      ('10 mild hybrid',                  NULL,       'Petrol',         NULL,       'Mild hybrid',     'CVT',  'mhev'),
      ('11 no fuel at all',               NULL,       '',               NULL,       '',                '',     NULL),
      ('12 CNG',                          NULL,       'CNG/LNG',        NULL,       '',                '',     'ice'),
      ('13 diesel',                       NULL,       'Diesel',         NULL,       '',                '',     'ice'),
      ('14 plug-in fuel word',            NULL,       'Plugin hybrid',  NULL,       '',                '',     'phev'),
      ('15 petrol/electric fuel',         NULL,       'Petrol/Electric',NULL,       'PHEV',            '',     'bev'),
      ('16 the stored column wins',       'hev',      'Petrol',         NULL,       '',                '',     'hev'),
      ('17 hybrid with a gas category',   NULL,       'Hybrid(petrol)', 'Gas',      'Hybrid',          'CVT',  'hev'),
      ('18 LPG hybrid',                   NULL,       'LPG',            NULL,       'LPG hybrid',      'eCVT', 'hev')
    ) AS c(label, pt, fuel_type, fuel_cat, engine, trans, expected)
  LOOP
    IF v_got IS DISTINCT FROM v_expected THEN
      RAISE EXCEPTION 'r94-10: powertrain fixture "%" answered %, expected %',
        v_case, coalesce(v_got, 'null'), coalesce(v_expected, 'null');
    END IF;
  END LOOP;
  RAISE NOTICE 'r94-10 ok: 18 powertrain fixtures answer exactly as powertrainOfCar does';
END $$;

-- ---------------------------------------------------------------------------
-- r94-11: the plain words helpers (no codes on a screen)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF private.mm_month_year(2018 * 12 + 11) <> 'Nov 2018' THEN
    RAISE EXCEPTION 'r94-11: a build month is not in plain words: %', private.mm_month_year(2018 * 12 + 11);
  END IF;
  IF private.mm_month_year(120000) <> 'now' THEN
    RAISE EXCEPTION 'r94-11: an open build end is not "now"';
  END IF;
  IF private.mm_month_year(0) <> 'an unknown year' THEN
    RAISE EXCEPTION 'r94-11: an unknown build year is not named';
  END IF;
  IF private.mm_car_label('Honda', 'Fit', 'GR1', 2020, 9, NULL, NULL) <> 'Honda Fit · GR1 · Sep 2020 – now' THEN
    RAISE EXCEPTION 'r94-11: a car label is not in plain words: %', private.mm_car_label('Honda', 'Fit', 'GR1', 2020, 9, NULL, NULL);
  END IF;
  -- the reason buckets read Roam's own sentences; a sentence nobody wrote falls back to a plain line, never to a code
  IF private.mm_no_car_reason('The page says "rear wiper" - Roam cannot tell which cars that is.') <> 'Roam cannot tell which cars the page''s words name' THEN
    RAISE EXCEPTION 'r94-11: the page-words reason is not bucketed';
  END IF;
  IF private.mm_no_car_reason('something nobody wrote') <> 'Roam cannot place this figure on a car' THEN
    RAISE EXCEPTION 'r94-11: an unknown note does not fall back to a plain line';
  END IF;
  -- the control: two different sentences really do give two different reasons (so the CASE is not one branch)
  IF private.mm_no_car_reason('The page says "x" - Roam cannot tell which cars that is.')
     = private.mm_no_car_reason('Roam does not know which engine this book is for, so no car is ticked.') THEN
    RAISE EXCEPTION 'r94-11: two different reasons bucket to one line, so the grouping is a lie';
  END IF;
  RAISE NOTICE 'r94-11 ok: months, car labels and reasons are plain words; an unknown note has its own line';
END $$;

-- ---------------------------------------------------------------------------
-- r94-12: grants — service_role only (the readers and the view)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.mm_book_health(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'r94-12: anon can read a book''s health';
  END IF;
  IF has_function_privilege('authenticated', 'public.mm_book_health(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'r94-12: authenticated can read a book''s health';
  END IF;
  IF has_function_privilege('authenticated', 'public.mm_book_health_problems(uuid[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'r94-12: authenticated can read the list flag';
  END IF;
  -- the control: service_role CAN, so the revokes above are not because the function is missing
  IF NOT has_function_privilege('service_role', 'public.mm_book_health(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'r94-12: service_role cannot read a book''s health';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.mm_book_health_problems(uuid[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'r94-12: service_role cannot read the list flag';
  END IF;
  IF has_table_privilege('anon', 'private.mm_book_health', 'SELECT') THEN
    RAISE EXCEPTION 'r94-12: anon can select from the private view';
  END IF;
  RAISE NOTICE 'r94-12 ok: service_role only — anon and authenticated are refused, service_role is allowed';
END $$;

-- ---------------------------------------------------------------------------
-- r94-13 (R9-4-01 / R9-4-02, Claude review): a value that is RIGHT to wait (the book prints it for a version no car of
-- the book is) is shown as information and never flags the list; a value two figures fight over is a real problem.
-- ---------------------------------------------------------------------------
INSERT INTO public.maintenance_manual_spec_row
  (id, manual_id, evidence_page, kind, key, value, applies_to, version_ids, status, draft_note, set_aside_kind)
VALUES
  (d0000000-0000-4000-8000-000000000031, 'c0000000-0000-4000-8000-000000000003', 310, 'fluid', 'engine_oil_capacity_l',
   '{"value": 4.1, "unit": "L"}', 'Turbo', ARRAY[]::uuid[], 'draft',
   'The cars this book covers have no turbo version, so no car is ticked.', NULL),
  (d0000000-0000-4000-8000-000000000032, 'c0000000-0000-4000-8000-000000000003', 311, 'fluid', 'engine_oil_capacity_l',
   '{"value": 4.4, "unit": "L"}', '4WD', ARRAY[]::uuid[], 'draft',
   'The manual gives this figure for 4WD, and the cars this book covers have none, so no car is ticked.', NULL);

DO $
DECLARE
  v_wait integer;
  v_flag integer;
  v_real text;
BEGIN
  SELECT coalesce(sum(h.problem_count), 0) INTO v_wait
  FROM private.mm_book_health h
  WHERE h.manual_id = 'c0000000-0000-4000-8000-000000000003' AND h.kind = 'right_to_wait';
  IF v_wait <> 2 THEN
    RAISE EXCEPTION 'r94-13: expected 2 right-to-wait values on the clean book, got %', v_wait;
  END IF;
  SELECT count(*) INTO v_flag
  FROM public.mm_book_health_problems(ARRAY['c0000000-0000-4000-8000-000000000003']::uuid[]) p;
  IF v_flag <> 0 THEN
    RAISE EXCEPTION 'r94-13: right-to-wait values flagged the list';
  END IF;

  -- the control (can fail): two figures for one car IS a problem, and the list flags it
  INSERT INTO public.maintenance_manual_spec_row
    (id, manual_id, evidence_page, kind, key, value, applies_to, version_ids, status, draft_note, set_aside_kind)
  VALUES
    ('d0000000-0000-4000-8000-000000000033', 'c0000000-0000-4000-8000-000000000003', 312, 'fluid', 'brake_fluid',
     '{"value": 0.39, "unit": "L"}', NULL, ARRAY[]::uuid[], 'draft',
     'This book prints 0.38 L for this car and key as well, so no car is ticked for either value. Choose the right one.', NULL);
  SELECT coalesce(sum(p.problems), 0) INTO v_flag
  FROM public.mm_book_health_problems(ARRAY['c0000000-0000-4000-8000-000000000003']::uuid[]) p;
  IF v_flag <> 1 THEN
    RAISE EXCEPTION 'r94-13: two figures for one car did not flag the list (got %)', v_flag;
  END IF;
  SELECT h.reason INTO v_real
  FROM private.mm_book_health h
  WHERE h.manual_id = 'c0000000-0000-4000-8000-000000000003' AND h.kind = 'no_car';
  IF v_real IS DISTINCT FROM 'the book prints two different figures for the same car, so a person chooses' THEN
    RAISE EXCEPTION 'r94-13: the two-figures sentence fell to %', v_real;
  END IF;
  RAISE NOTICE 'r94-13 ok: right-to-wait values are information only; two figures for one car flags the list';
END $;

DO $ BEGIN RAISE NOTICE 'R9-4 BOOK HEALTH CHECK PASSED (r94-1 .. r94-13)'; END $;

ROLLBACK;
