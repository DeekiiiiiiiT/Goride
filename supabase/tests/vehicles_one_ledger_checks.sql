-- Vehicles on one ledger: a car is hidden never lost, the badge, placeholders, the sync job, one fact in one place.
-- Runs in one transaction and rolls back. Every check raises on failure.
BEGIN;
SET LOCAL statement_timeout = '120s';

CREATE OR REPLACE FUNCTION pg_temp.ok(p_good boolean, p_what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_good IS NOT TRUE THEN RAISE EXCEPTION 'FAILED: %', p_what; END IF;
  RAISE NOTICE 'ok  %', p_what;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.car(p_model text, p_frame text, p_from int, p_to int, p_source text DEFAULT 'csv_import', p_market text DEFAULT 'JP', p_engine text DEFAULT 'zz1')
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  INSERT INTO public.vehicle_catalog (make, model, chassis_code, engine_code, production_start_year, production_end_year, source, market, status, fuel_type, fuel_grade, tire_size)
  VALUES ('Zzledger', p_model, p_frame, p_engine, p_from, p_to, p_source, p_market, 'active', 'Petrol', '95', '205/60R16') RETURNING id INTO v;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.book(p_model text, p_codes text[], p_from int, p_to int, p_status text DEFAULT 'checked')
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v uuid; v_platform uuid;
BEGIN
  SELECT id INTO v_platform FROM public.vehicle_platform WHERE maker = 'Zzledger' LIMIT 1;
  IF v_platform IS NULL THEN
    INSERT INTO public.vehicle_platform (code, maker, label) VALUES ('ZZL', 'Zzledger', 'Zzledger ZZL') RETURNING id INTO v_platform;
  END IF;
  INSERT INTO public.maintenance_manual (title, make, model, model_codes, market, year_from, year_to, status, platform_id, doc_type, file_sha256, file_key, page_count, page_from, page_to)
  VALUES ('Book ' || p_model || p_from, 'Zzledger', p_model, p_codes, 'JP', p_from, p_to, p_status, v_platform, 'owners_manual',
          encode(sha256(gen_random_uuid()::text::bytea), 'hex'), 'x/' || gen_random_uuid(), 10, 1, 10) RETURNING id INTO v;
  RETURN v;
END $$;

-- A checked specs spreadsheet with a tank (the manual has it) and a coolant amount for one car.
CREATE OR REPLACE FUNCTION pg_temp.spec_batch(p_car uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  INSERT INTO public.part_import_batch (code, status) VALUES ('ZZLEDGER-1', 'checked') RETURNING id INTO v;
  INSERT INTO public.part_import_row (batch_id, line_no, raw, normalized, status, action, accepted, vehicle_catalog_id) VALUES
    (v, 1, '{}', '{"spec_key":"fuel_tank_capacity","spec_value":"99","source_url":"https://a.test"}', 'valid', 'upsert_catalog_spec', true, p_car),
    (v, 2, '{}', '{"spec_key":"coolant_capacity_l","spec_value":"6","source_url":"https://a.test"}', 'valid', 'upsert_catalog_spec', true, p_car);
  RETURN v;
END $$;

DO $$
DECLARE
  c_backed uuid; c_covered uuid; c_years uuid; c_hide uuid; c_used uuid; c_other uuid; c_twin uuid; c_twin2 uuid;
  b uuid; r uuid; v_n int; v_txt text; v_json jsonb; v_fleet text; v_err text; v_batch uuid;
BEGIN
  c_backed := pg_temp.car('Alpha', 'ZZA10', 2010, 2015);
  c_covered := pg_temp.car('Alpha', 'ZZA11', 2011, 2014);
  c_years := pg_temp.car('Alpha', 'ZZA12W', 1999, 2003);
  c_hide := pg_temp.car('Alpha', 'ZZA99', 2012, 2014);
  c_used := pg_temp.car('Alpha', 'ZZA98', 2012, 2014);
  c_other := pg_temp.car('Beta', 'ZZB10', 2010, 2015);
  INSERT INTO fleet.vehicles (id, legacy_kv_id, vehicle_catalog_id) VALUES ('zzledger-car', 'vehicle:zzledger-car', c_used::text) RETURNING id INTO v_fleet;
  PERFORM pg_temp.ok(v_fleet IS NOT NULL AND (SELECT vehicle_catalog_uuid = c_used FROM fleet.vehicles WHERE id::text = v_fleet), 'a Fleet car has a real link to its catalogue car');

  -- ---- what uses a car (asked before it is hidden), and the market its own model code proves
  PERFORM pg_temp.ok((SELECT sum(row_count) > 0 FROM public.catalog_car_dependents(c_used) WHERE table_name = 'fleet.vehicles'), 'a car in use is counted as used');
  PERFORM pg_temp.ok((SELECT coalesce(sum(row_count), 0) = 0 FROM public.catalog_car_dependents(c_other) WHERE table_name = 'fleet.vehicles'), 'a car nobody drives is not');
  INSERT INTO public.vehicle_catalog (make, model, chassis_code, engine_code, full_model_code, production_start_year, source, status)
  VALUES ('Zzledger', 'Gamma', 'ZZG1', 'zz1', 'DLA-ZZG1', 2012, 'csv_import', 'active') RETURNING id INTO r;
  PERFORM pg_temp.ok((SELECT market = 'JP' AND market_source = 'jp_type_code' AND market_evidence LIKE 'DLA-%' FROM public.vehicle_catalog WHERE id = r), 'a Japanese model code gives the car its market');
  UPDATE public.vehicle_catalog SET full_model_code = 'ZZG1' WHERE id = r;
  PERFORM pg_temp.ok((SELECT market IS NULL AND market_source IS NULL FROM public.vehicle_catalog WHERE id = r), 'the code is corrected: the market it gave goes with it');
  UPDATE public.vehicle_catalog SET full_model_code = 'DLA-ZZG1' WHERE id = r;
  PERFORM pg_temp.ok((SELECT market = 'JP' FROM public.vehicle_catalog WHERE id = r)
    AND (SELECT pg_get_triggerdef(oid) LIKE '%full_model_code%' FROM pg_trigger WHERE tgrelid = 'public.vehicle_catalog'::regclass AND tgname = 'mm_queue_car_match'), 'a code typed in later gives the market and asks for the manuals');
  UPDATE public.vehicle_catalog SET market = NULL, market_source = 'owner', market_evidence = NULL WHERE id = r;
  PERFORM pg_temp.ok((SELECT market IS NULL AND market_source = 'owner' FROM public.vehicle_catalog WHERE id = r), 'the owner''s "don''t know" stays');
  UPDATE public.vehicle_catalog SET market = 'EU', market_source = 'manual', market_evidence = 'printed' WHERE id = r;
  UPDATE public.vehicle_catalog SET full_model_code = 'DBA-ZZG1' WHERE id = r;
  PERFORM pg_temp.ok((SELECT market = 'EU' AND market_source = 'manual' FROM public.vehicle_catalog WHERE id = r), 'a market somebody set is never replaced');
  INSERT INTO public.vehicle_catalog (make, model, chassis_code, engine_code, full_model_code, production_start_year, source, status)
  VALUES ('Zzledger', 'Gamma', 'ZZG2', 'zz1', 'ZZG2', 2012, 'csv_import', 'active') RETURNING id INTO r;
  PERFORM pg_temp.ok((SELECT market IS NULL FROM public.vehicle_catalog WHERE id = r), 'a code that proves nothing leaves the market empty');

  -- ---- safety
  BEGIN DELETE FROM public.vehicle_catalog WHERE id = c_used; v_err := NULL; EXCEPTION WHEN foreign_key_violation THEN v_err := SQLERRM; END;
  PERFORM pg_temp.ok(v_err LIKE '%Hide it instead%', 'a car in use cannot be deleted');
  BEGIN UPDATE fleet.vehicles SET vehicle_catalog_id = gen_random_uuid()::text WHERE id::text = v_fleet; v_err := NULL; EXCEPTION WHEN foreign_key_violation THEN v_err := 'refused'; END;
  PERFORM pg_temp.ok(v_err = 'refused', 'a Fleet car cannot point at a car that does not exist');
  PERFORM pg_temp.ok((SELECT count(*) = 0 FROM pg_constraint WHERE confrelid = 'public.vehicle_catalog'::regclass AND confdeltype = 'c'
    AND conrelid::regclass::text IN ('catalog_spec_value', 'vehicle_tyre', 'vehicle_bulb', 'part_listing', 'part_fitment', 'vehicle_oe_number', 'maintenance_task_templates', 'car_catalogue_page')),
    'no car delete can take master data with it');

  -- ---- badge
  PERFORM pg_temp.ok((SELECT manual_status = 'none' FROM public.vehicle_manual_status WHERE vehicle_catalog_id = c_backed), 'no manual, no badge');
  b := pg_temp.book('Alpha', ARRAY['ZZA10', 'ZZA11', 'ZZA12'], 2010, 2015, 'waiting_check');
  INSERT INTO public.maintenance_manual_spec_row (manual_id, evidence_page, kind, key, value, version_ids, status)
  VALUES (b, 1, 'fluid', 'engine_oil_grade', '"0W-20"', ARRAY[c_backed], 'active') RETURNING id INTO r;
  PERFORM pg_temp.ok((SELECT count(*) = 1 FROM public.maintenance_manual_spec_row_car WHERE spec_row_id = r), 'the manual row has a real link to the car');
  PERFORM pg_temp.ok((SELECT manual_status = 'none' FROM public.vehicle_manual_status WHERE vehicle_catalog_id = c_backed), 'a manual still waiting for a check gives no badge');
  UPDATE public.maintenance_manual SET status = 'checked', checked_at = now() WHERE id = b;
  PERFORM pg_temp.ok((SELECT manual_status = 'verified' FROM public.vehicle_manual_status WHERE vehicle_catalog_id = c_backed), 'a checked manual gives the badge');
  PERFORM pg_temp.ok((SELECT status <> 'unverified' FROM public.catalog_verification(ARRAY[c_backed])), 'the car page agrees with the badge');
  v_json := public.catalog_manual_index();
  PERFORM pg_temp.ok(v_json -> 'verified' ? c_backed::text AND v_json -> 'models' -> 'zzledger|alpha' ->> 0 = '1', 'the one list for every screen has it');

  -- ---- placeholders
  PERFORM pg_temp.ok((SELECT waiting FROM public.catalog_sync_job WHERE make_key = 'zzledger'), 'approving a manual queues the work');
  SELECT count(*) INTO v_n FROM public.catalog_placeholder_pass('zzledger', false) p WHERE p.changed;
  PERFORM pg_temp.ok(v_n = 3 AND (SELECT status = 'active' FROM public.vehicle_catalog WHERE id = c_hide), 'the preview changes nothing');
  DELETE FROM public.maintenance_manual_car_match q USING public.vehicle_catalog v WHERE v.id = q.vehicle_catalog_id AND v.make = 'Zzledger';
  PERFORM public.catalog_sync_run(20);
  PERFORM pg_temp.ok((SELECT NOT waiting FROM public.catalog_sync_job WHERE make_key = 'zzledger'), 'the worker finished');
  PERFORM pg_temp.ok((SELECT status = 'retired' FROM public.vehicle_catalog WHERE id = c_hide), 'the placeholder is hidden');
  PERFORM pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.vehicle_catalog_live WHERE id = c_hide), 'and is in no list');
  PERFORM pg_temp.ok((SELECT status = 'active' AND status_reason IS NULL FROM public.vehicle_catalog WHERE id = c_covered), 'a car the manual covers stays');
  PERFORM pg_temp.ok((SELECT status = 'active' AND status_reason = 'no_manual_for_years' FROM public.vehicle_catalog WHERE id = c_years), 'a printed frame code stays, marked for its years');
  PERFORM pg_temp.ok((SELECT manual_status = 'other_years' FROM public.vehicle_manual_status WHERE vehicle_catalog_id = c_years), 'and says so on the badge');
  PERFORM pg_temp.ok((SELECT status = 'active' AND status_reason = 'placeholder_in_use' FROM public.vehicle_catalog WHERE id = c_used), 'a car somebody uses goes to a person');
  PERFORM pg_temp.ok((SELECT status = 'active' AND status_reason IS NULL FROM public.vehicle_catalog WHERE id = c_other), 'a model with no manual is not touched');
  SELECT count(*) INTO v_n FROM public.catalog_placeholder_pass('zzledger', true) p WHERE p.changed;
  PERFORM pg_temp.ok(v_n = 0, 'running it again changes nothing');

  UPDATE public.maintenance_manual SET status = 'rejected', reject_reason = 'wrong book entirely' WHERE id = b;
  PERFORM public.catalog_sync_run(20);
  PERFORM pg_temp.ok((SELECT status = 'active' AND status_reason IS NULL AND retired_at IS NULL FROM public.vehicle_catalog WHERE id = c_hide), 'the manual is withdrawn: the placeholder comes back');
  PERFORM pg_temp.ok((SELECT status_reason IS NULL FROM public.vehicle_catalog WHERE id = c_years), 'and the mark goes');
  UPDATE public.maintenance_manual SET status = 'checked', reject_reason = NULL WHERE id = b;
  PERFORM public.catalog_sync_run(20);
  PERFORM pg_temp.ok((SELECT status = 'retired' FROM public.vehicle_catalog WHERE id = c_hide), 'approved again: hidden again');
  PERFORM pg_temp.book('Alpha', ARRAY['ZZA99'], 2012, 2014);
  PERFORM public.catalog_sync_run(20);
  PERFORM pg_temp.ok((SELECT status = 'active' FROM public.vehicle_catalog WHERE id = c_hide), 'a new manual covers it: it comes back by itself');

  -- a broken run is undone and tried again
  INSERT INTO public.catalog_sync_job (make_key, why) VALUES ('zzbroken', 'test');
  SELECT pg_get_functiondef('private.vehicle_catalog_in_use(uuid)'::regprocedure) INTO v_txt;
  CREATE OR REPLACE FUNCTION private.vehicle_catalog_in_use(p_id uuid) RETURNS boolean LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''broken on purpose''; END';
  c_twin := pg_temp.car('Alpha', 'ZZA97', 2012, 2014);
  PERFORM public.catalog_sync_run(20);
  DELETE FROM public.maintenance_manual_car_match q USING public.vehicle_catalog v WHERE v.id = q.vehicle_catalog_id AND v.make = 'Zzledger';
  UPDATE public.catalog_sync_job SET run_after = now() WHERE make_key = 'zzledger';
  PERFORM public.catalog_sync_run(20);
  PERFORM pg_temp.ok((SELECT waiting AND attempts = 1 AND last_error LIKE '%broken on purpose%' AND run_after > now() FROM public.catalog_sync_job WHERE make_key = 'zzledger'), 'a failed run is kept and tried again');
  PERFORM pg_temp.ok((SELECT status = 'active' FROM public.vehicle_catalog WHERE id = c_twin), 'and left nothing half done');
  EXECUTE v_txt;

  -- ---- one fact, one place (the car's own values go out when the work is saved: here, at once)
  SET CONSTRAINTS ALL IMMEDIATE;
  PERFORM pg_temp.ok((SELECT value = '95' AND trust = 'needs_checking' FROM public.catalog_spec_value WHERE vehicle_catalog_id = c_other AND spec_key = 'fuel_grade'), 'a typed-in fact goes to the specs table, to be checked');
  UPDATE public.vehicle_catalog SET tire_size = '195/65R15' WHERE id = c_other;
  PERFORM pg_temp.ok((SELECT value = '195/65R15' FROM public.catalog_spec_value WHERE vehicle_catalog_id = c_other AND spec_key = 'tire_size'), 'changing it changes the one fact');
  UPDATE public.catalog_spec_value SET value = '無鉛レギュラーガソリン', trust = 'confirmed', trust_route = 'maker_document', evidence_url = 'book' WHERE vehicle_catalog_id = c_other AND spec_key = 'fuel_grade';
  UPDATE public.catalog_spec_value SET value = '185/60R15 84H', trust = 'confirmed', trust_route = 'maker_document', evidence_url = 'book' WHERE vehicle_catalog_id = c_other AND spec_key = 'tire_size';
  PERFORM pg_temp.ok((SELECT fuel_grade = '87' AND tire_size = '185/60R15' FROM public.vehicle_catalog WHERE id = c_other), 'the manual''s fact reaches the car, in pump grades and plain sizes');
  UPDATE public.vehicle_catalog SET fuel_grade = '95', tire_size = '225/40R18' WHERE id = c_other;
  PERFORM pg_temp.ok((SELECT fuel_grade = '87' AND tire_size = '185/60R15' FROM public.vehicle_catalog WHERE id = c_other), 'nobody can type over the manual on the car');
  PERFORM pg_temp.ok((SELECT value = '185/60R15 84H' FROM public.catalog_spec_value WHERE vehicle_catalog_id = c_other AND spec_key = 'tire_size'), 'and the manual''s words are untouched');
  BEGIN
    PERFORM public.save_catalog_spec(jsonb_build_object('variantId', c_other, 'specKey', 'tire_size', 'value', '999/10R10', 'evidenceUrl', 'https://a.test'));
    v_err := NULL;
  EXCEPTION WHEN raise_exception THEN v_err := SQLERRM; END;
  PERFORM pg_temp.ok(v_err LIKE 'The maker''s manual gives this%', 'nor in the specs editor');
  UPDATE public.catalog_spec_value SET value = '205/60R16', trust = 'needs_checking', trust_route = NULL WHERE vehicle_catalog_id = c_other AND spec_key = 'tire_size';
  PERFORM pg_temp.ok((SELECT tire_size = '205/60R16' FROM public.vehicle_catalog WHERE id = c_other), 'a manual''s fact undone: the car goes back with it');
  DELETE FROM public.catalog_spec_value WHERE vehicle_catalog_id = c_other AND spec_key = 'tire_size';
  PERFORM pg_temp.ok((SELECT tire_size IS NULL FROM public.vehicle_catalog WHERE id = c_other), 'a fact taken away leaves no copy behind');
  PERFORM pg_temp.ok(private.pump_grade('Premium unleaded (unleaded high-octane)') = '90' AND private.pump_grade('Unleaded regular gasoline') = '87'
    AND private.pump_grade('Ultra-low sulfur diesel (S10ppm or less)') = 'Diesel' AND private.pump_grade('LPG autogas') = '' AND private.pump_grade('something new') IS NULL, 'the manual''s fuel words');
  PERFORM pg_temp.ok(private.tyre_size_only('145/80R12 80/78N LT') = '145/80R12' AND private.tyre_size_only('165R13 8PR') = '165R13 8PR' AND private.tyre_size_only('16 inch') IS NULL, 'the manual''s tyre words');

  -- ---- doubles
  BEGIN PERFORM pg_temp.car('Beta', 'ZZB10', 2010, 2015); v_err := NULL; EXCEPTION WHEN unique_violation THEN v_err := SQLERRM; END;
  PERFORM pg_temp.ok(v_err LIKE 'This car is already in the catalogue%', 'the same car is not added twice, whatever its tyres');
  INSERT INTO public.vehicle_catalog (make, model, chassis_code, engine_code, production_start_year, production_end_year, source, market, status, fuel_type, body_type)
  VALUES ('Zzledger', 'Beta', 'ZZB10', 'zz1', 2010, 2015, 'csv_import', 'JP', 'active', 'Petrol', 'Wagon') RETURNING id INTO c_twin2;
  PERFORM pg_temp.ok(c_twin2 IS NOT NULL, 'another body is another car');
  UPDATE public.vehicle_catalog SET body_type = NULL, fuel_type = 'Hybrid(petrol)' WHERE id = c_twin2;
  PERFORM pg_temp.ok((SELECT count(*) = 1 FROM public.catalog_doubles() d WHERE c_twin2 IN (d.keep_id, d.drop_id)), 'a double is listed for a person');
  UPDATE fleet.vehicles SET vehicle_catalog_id = c_twin2::text WHERE id::text = v_fleet;
  PERFORM public.catalog_join_cars(c_other, c_twin2, NULL);
  PERFORM pg_temp.ok((SELECT merged_into_id = c_other AND status = 'retired' FROM public.vehicle_catalog WHERE id = c_twin2)
    AND (SELECT vehicle_catalog_uuid = c_other FROM fleet.vehicles WHERE id::text = v_fleet), 'joined: the Fleet car follows');
  PERFORM public.catalog_unjoin_car(c_twin2, NULL);
  PERFORM pg_temp.ok((SELECT merged_into_id IS NULL AND status = 'active' FROM public.vehicle_catalog WHERE id = c_twin2)
    AND (SELECT vehicle_catalog_uuid = c_twin2 FROM fleet.vehicles WHERE id::text = v_fleet), 'and undone: it goes back');

  -- ---- found by the code review
  -- a car a person removed stays removed, whatever the manuals say
  c_twin := pg_temp.car('Alpha', 'ZZA10', 2012, 2013);
  UPDATE public.maintenance_manual_spec_row SET version_ids = array_append(version_ids, c_twin) WHERE id = r;
  UPDATE public.maintenance_manual SET model_codes = array_remove(model_codes, 'ZZA10') WHERE make = 'Zzledger';
  PERFORM public.mm_remove_book_cars(jsonb_build_array(jsonb_build_object('car_id', c_twin, 'expect', jsonb_build_object('model', 'Alpha', 'chassis_code', 'ZZA10', 'engine_code', 'zz1'))), NULL, 'not printed');
  UPDATE public.maintenance_manual SET model_codes = array_append(model_codes, 'ZZA10') WHERE id = b;
  PERFORM public.catalog_placeholder_pass('zzledger', true);
  PERFORM pg_temp.ok((SELECT status = 'retired' AND status_reason = 'removed_by_person:active' FROM public.vehicle_catalog WHERE id = c_twin)
    AND NOT EXISTS (SELECT 1 FROM public.maintenance_manual_spec_row WHERE c_twin = ANY (version_ids)), 'a car a person removed never comes back by itself');

  -- a hidden car comes back when a book being read covers it, and is matched to the books
  c_twin := pg_temp.car('Alpha', 'ZZA55', 2012, 2014);
  PERFORM public.catalog_placeholder_pass('zzledger', true);
  PERFORM pg_temp.ok((SELECT status = 'retired' FROM public.vehicle_catalog WHERE id = c_twin), 'hidden while no book has it');
  DELETE FROM public.maintenance_manual_car_match WHERE vehicle_catalog_id = c_twin;
  UPDATE public.catalog_sync_job SET waiting = false WHERE make_key = 'zzledger';
  PERFORM pg_temp.book('Alpha', ARRAY['ZZA55'], 2012, 2014, 'waiting_check');
  PERFORM pg_temp.ok((SELECT waiting FROM public.catalog_sync_job WHERE make_key = 'zzledger'), 'a new book, even unchecked, queues the work');
  PERFORM public.catalog_placeholder_pass('zzledger', true);
  PERFORM pg_temp.ok((SELECT status = 'active' FROM public.vehicle_catalog WHERE id = c_twin)
    AND EXISTS (SELECT 1 FROM public.maintenance_manual_car_match WHERE vehicle_catalog_id = c_twin), 'it comes back for that book, and is matched to it');

  -- a hidden car whose twin was added meanwhile stays hidden
  UPDATE public.vehicle_catalog SET status = 'retired', status_reason = 'placeholder_hidden:active' WHERE id = c_twin;
  c_twin2 := pg_temp.car('Alpha', 'ZZA55', 2012, 2014);
  PERFORM public.catalog_placeholder_pass('zzledger', true);
  PERFORM pg_temp.ok((SELECT status = 'retired' FROM public.vehicle_catalog WHERE id = c_twin) AND (SELECT status = 'active' FROM public.vehicle_catalog WHERE id = c_twin2), 'never two of the same car');

  -- undo of an approval: the old value is not the maker's, and can be corrected
  SET CONSTRAINTS ALL IMMEDIATE;
  UPDATE public.vehicle_catalog SET fuel_tank_capacity = 42 WHERE id = c_other;
  PERFORM pg_temp.ok((SELECT trust = 'needs_checking' AND value = '42' FROM public.catalog_spec_value WHERE vehicle_catalog_id = c_other AND spec_key = 'fuel_tank_capacity'), 'a spreadsheet tank needs checking');
  UPDATE public.catalog_spec_value SET value = '36', trust = 'confirmed', trust_route = 'maker_document', evidence_url = 'manual:x', verified_at = now() - interval '1 day' WHERE vehicle_catalog_id = c_other AND spec_key = 'fuel_tank_capacity';
  UPDATE public.catalog_spec_value SET value = '42' WHERE vehicle_catalog_id = c_other AND spec_key = 'fuel_tank_capacity';
  PERFORM pg_temp.ok((SELECT trust = 'needs_checking' AND trust_route IS NULL FROM public.catalog_spec_value WHERE vehicle_catalog_id = c_other AND spec_key = 'fuel_tank_capacity')
    AND (SELECT fuel_tank_capacity = 42 FROM public.vehicle_catalog WHERE id = c_other), 'undone: the old value is back and unchecked');
  PERFORM public.save_catalog_spec(jsonb_build_object('variantId', c_other, 'specKey', 'fuel_tank_capacity', 'value', '40', 'evidenceUrl', 'https://a.test'));
  UPDATE public.vehicle_catalog SET fuel_tank_capacity = 99 WHERE id = c_other;
  PERFORM pg_temp.ok((SELECT trust = 'confirmed' AND value = '40' FROM public.catalog_spec_value WHERE vehicle_catalog_id = c_other AND spec_key = 'fuel_tank_capacity')
    AND (SELECT fuel_tank_capacity = 40 FROM public.vehicle_catalog WHERE id = c_other), 'a spec saved with its source is confirmed, and a car edit does not undo it');

  -- a maker's tyre confirms the unchecked one that was there
  UPDATE public.vehicle_catalog SET front_tire_size = '185/60R15' WHERE id = c_other;
  INSERT INTO public.vehicle_tyre (vehicle_catalog_id, position, size, evidence_url) VALUES (c_other, 'front', '185/60R15', 'manual:x');
  PERFORM public.mm_manual_bulb_tyre_to_specs(c_other);
  PERFORM pg_temp.ok((SELECT trust = 'confirmed' AND trust_route = 'maker_document' FROM public.catalog_spec_value WHERE vehicle_catalog_id = c_other AND spec_key = 'front_tire_size'), 'a maker''s tyre size confirms the row');
  -- a second size on the same page is another confirmation, not an undo
  UPDATE public.catalog_spec_value SET verified_at = now() - interval '1 day' WHERE vehicle_catalog_id = c_other AND spec_key = 'front_tire_size';
  UPDATE public.vehicle_tyre SET size = '195/65R15' WHERE vehicle_catalog_id = c_other;
  PERFORM public.mm_manual_bulb_tyre_to_specs(c_other);
  PERFORM pg_temp.ok((SELECT trust = 'confirmed' AND trust_route = 'maker_document' AND value LIKE '195/65R15%' FROM public.catalog_spec_value
    WHERE vehicle_catalog_id = c_other AND spec_key = 'front_tire_size'), 'a second size on the same page stays the maker''s');
  DELETE FROM public.vehicle_tyre WHERE vehicle_catalog_id = c_other;

  -- a page read saves the book again with nothing new: no work is queued
  UPDATE public.catalog_sync_job SET waiting = false WHERE make_key = 'zzledger';
  UPDATE public.maintenance_manual SET status = status WHERE make = 'Zzledger';
  PERFORM pg_temp.ok((SELECT NOT waiting FROM public.catalog_sync_job WHERE make_key = 'zzledger'), 'a page read does not queue the maker again');

  -- a specs spreadsheet: the manual's value stays, an unchecked one is confirmed, and undo gives that back
  UPDATE public.catalog_spec_value SET value = '36', trust_route = 'maker_document', verified_at = now() - interval '1 day' WHERE vehicle_catalog_id = c_other AND spec_key = 'fuel_tank_capacity';
  INSERT INTO public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, trust, trust_set_by)
  VALUES ('coolant_capacity_l', 'variant', c_other, '5', 'needs_checking', 'import')
  ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE SET value = '5', trust = 'needs_checking', trust_route = NULL, trust_set_by = 'import', evidence_url = NULL;
  v_batch := pg_temp.spec_batch(c_other);
  PERFORM public.part_import_promote_car_specs(v_batch, NULL);
  PERFORM pg_temp.ok((SELECT value = '36' FROM public.catalog_spec_value WHERE vehicle_catalog_id = c_other AND spec_key = 'fuel_tank_capacity')
    AND (SELECT value = '6' AND trust = 'confirmed' FROM public.catalog_spec_value WHERE vehicle_catalog_id = c_other AND spec_key = 'coolant_capacity_l'),
    'a specs spreadsheet keeps the manual''s value and confirms the rest');
  PERFORM public.part_import_undo(v_batch, NULL);
  PERFORM pg_temp.ok((SELECT value = '5' AND trust = 'needs_checking' FROM public.catalog_spec_value WHERE vehicle_catalog_id = c_other AND spec_key = 'coolant_capacity_l'),
    'and its undo gives back the unchecked value');

  -- join two copies that differ only in a fact, then undo it
  c_twin := pg_temp.car('Gamma', 'ZZG10', 2010, 2015);
  c_twin2 := pg_temp.car('Gamma', 'ZZG11', 2010, 2015);
  UPDATE public.vehicle_catalog SET chassis_code = 'ZZG10', fuel_grade = '87' WHERE id = c_twin2;
  UPDATE public.catalog_spec_value SET value = '87', trust = 'confirmed', trust_route = 'maker_document', evidence_url = 'manual:x' WHERE vehicle_catalog_id = c_twin2 AND spec_key = 'fuel_grade';
  UPDATE public.maintenance_manual_spec_row SET version_ids = array_append(version_ids, c_twin2) WHERE id = r;
  PERFORM public.catalog_join_cars(c_twin, c_twin2, NULL);
  PERFORM pg_temp.ok((SELECT fuel_grade = '87' FROM public.vehicle_catalog WHERE id = c_twin), 'the kept car shows the fact it was given');
  PERFORM pg_temp.ok((SELECT manual_status = 'verified' FROM public.vehicle_manual_status WHERE vehicle_catalog_id = c_twin), 'and its badge');
  PERFORM public.catalog_unjoin_car(c_twin2, NULL);
  PERFORM pg_temp.ok((SELECT fuel_grade = '95' FROM public.vehicle_catalog WHERE id = c_twin)
    AND (SELECT trust = 'needs_checking' AND value = '95' FROM public.catalog_spec_value WHERE vehicle_catalog_id = c_twin AND spec_key = 'fuel_grade')
    AND (SELECT manual_status = 'none' FROM public.vehicle_manual_status WHERE vehicle_catalog_id = c_twin)
    AND (SELECT manual_status = 'verified' FROM public.vehicle_manual_status WHERE vehicle_catalog_id = c_twin2), 'undone: each car has its own facts and badge again');
  SET CONSTRAINTS ALL DEFERRED;

  -- ---- counts
  v_json := public.vehicle_section_counts();
  PERFORM pg_temp.ok((v_json ->> 'cars')::int = (SELECT count(*) FROM public.vehicle_catalog_live)
    AND (v_json ->> 'cars')::int = (v_json ->> 'verified')::int + (v_json ->> 'otherYears')::int + (v_json ->> 'noManual')::int
    AND (v_json ->> 'cars') = (public.admin_parts_overview() ->> 'vehicles')
    AND (v_json ->> 'verified')::int = (SELECT versions_verified FROM public.catalog_verification_summary()), 'every count agrees');
  PERFORM fleet.score_master_data();
  PERFORM pg_temp.ok((SELECT failing = (v_json ->> 'cars')::int - (v_json ->> 'verified')::int FROM fleet.dataset_quality WHERE dataset = 'vehicles'), 'the data score counts cars with no manual');
END $$;
ROLLBACK;
