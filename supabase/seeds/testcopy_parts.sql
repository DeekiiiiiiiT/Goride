-- Test copy only: fake parts and problems on the fake Toyota Roomy versions, so Dominion's
-- Find parts / All parts screens have something to show. Every number is made up.
-- Safe to run again (fixed ids, ON CONFLICT). Skips quietly if the fake Roomy cars are missing.

DO $$
DECLARE
  v_old uuid := 'a7e5ca70-0000-4000-8000-000000000001'::uuid; -- Roomy 2016–2020
  v_new uuid := 'a7e5ca70-0000-4000-8000-000000000005'::uuid; -- Roomy 2020–2024
  c_pads uuid; c_rotor uuid; c_shoes uuid; c_oil uuid; c_air uuid; c_shock uuid;
  g_pads uuid := '7e57a000-0000-4000-8000-000000000001'::uuid;
  g_rotor uuid := '7e57a000-0000-4000-8000-000000000002'::uuid;
  g_shoes uuid := '7e57a000-0000-4000-8000-000000000003'::uuid;
  g_oil uuid := '7e57a000-0000-4000-8000-000000000004'::uuid;
  g_air uuid := '7e57a000-0000-4000-8000-000000000005'::uuid;
  g_shock uuid := '7e57a000-0000-4000-8000-000000000006'::uuid;
  g_found uuid := '7e57a000-0000-4000-8000-000000000007'::uuid; -- pads Roam found by factory number
  ev text := 'https://example.test/fake-catalogue';
BEGIN
  IF (SELECT count(*) FROM public.vehicle_catalog WHERE id IN (v_old, v_new)) < 2 THEN
    RAISE NOTICE 'testcopy_parts: fake Roomy cars not found, skipping';
    RETURN;
  END IF;

  -- Live has the build months too; without them a catalogue page's own dates can never cover this car.
  UPDATE public.vehicle_catalog SET production_start_month = 11, production_end_month = 8
  WHERE id = v_old AND production_start_month IS NULL AND production_end_month IS NULL;

  -- The other Roomy versions live has (19 Dec 2026): turbo 2WD and 4WD, spelled as live spells them
  -- ("2WD", "4WD"; the two above say "FWD"), so Find parts shows one drive name per kind.
  INSERT INTO public.vehicle_catalog (
    id, make, model, year, trim_series, catalog_trim, body_type, generation, chassis_code,
    production_start_year, production_end_year, engine_displacement_cc, engine_displacement_l,
    engine_code, engine_type, engine_configuration,
    fuel_type, transmission, drivetrain, vehicle_class, source, status, powertrain, fuel,
    powertrain_status, market, fuel_category, seating_capacity, description
  )
  SELECT x.id::uuid, b.make, b.model, x.y1, x.series, x.trim, b.body_type, x.frame, x.frame,
    x.y1, x.y2, b.engine_displacement_cc, b.engine_displacement_l,
    x.engine_code, x.engine_type, 'Inline-3',
    b.fuel_type, b.transmission, x.drive, b.vehicle_class, b.source, b.status, b.powertrain, b.fuel,
    b.powertrain_status, b.market, b.fuel_category, b.seating_capacity, 'Test copy model (fake data)'
  FROM public.vehicle_catalog b
  CROSS JOIN (VALUES
    ('a7e5ca70-0000-4000-8000-000000000101', 'M900A', '2WD', '1KR-VET', 'Turbo',  2018, 2020, 'Pre-Facelift (Turbo)', 'Custom G-T'),
    ('a7e5ca70-0000-4000-8000-000000000102', 'M900A', '2WD', '1KR-VET', 'Turbo',  2020, NULL, 'Facelift (Turbo)', 'Custom G-T'),
    ('a7e5ca70-0000-4000-8000-000000000103', 'M910A', '4WD', '1KR-FE',  'Petrol', 2016, 2020, 'Pre-Facelift', 'Custom G'),
    ('a7e5ca70-0000-4000-8000-000000000104', 'M910A', '4WD', '1KR-FE',  'Petrol', 2020, NULL, 'Facelift', 'Custom G')
  ) AS x(id, frame, drive, engine_code, engine_type, y1, y2, series, trim)
  WHERE b.id = v_old
  ON CONFLICT DO NOTHING;

  SELECT id INTO c_pads FROM public.maintenance_service_categories WHERE op_code = 'BRK-PADS' AND is_part LIMIT 1;
  SELECT id INTO c_rotor FROM public.maintenance_service_categories WHERE op_code = 'BRK-ROTOR' AND is_part LIMIT 1;
  SELECT id INTO c_shoes FROM public.maintenance_service_categories WHERE op_code = 'BRK-SHOES' AND is_part LIMIT 1;
  SELECT id INTO c_oil FROM public.maintenance_service_categories WHERE op_code = 'ENG-OIL' AND is_part LIMIT 1;
  SELECT id INTO c_air FROM public.maintenance_service_categories WHERE op_code = 'FILT-AIR' AND is_part LIMIT 1;
  SELECT id INTO c_shock FROM public.maintenance_service_categories WHERE op_code = 'SUS-SHOCK' AND is_part LIMIT 1;
  IF c_pads IS NULL OR c_rotor IS NULL OR c_shoes IS NULL OR c_oil IS NULL OR c_air IS NULL OR c_shock IS NULL THEN
    RAISE NOTICE 'testcopy_parts: part types missing, skipping';
    RETURN;
  END IF;

  INSERT INTO public.part_interchange_group (id, code, label, fit_scope) VALUES
    (g_pads, 'TC-ROOMY-FRONT-PADS', 'Test copy Roomy front pads', 'body'),
    (g_rotor, 'TC-ROOMY-FRONT-ROTOR', 'Test copy Roomy front rotor', 'body'),
    (g_shoes, 'TC-ROOMY-REAR-SHOES', 'Test copy Roomy rear shoes', 'body'),
    (g_oil, 'TC-ROOMY-OIL-FILTER', 'Test copy Roomy oil filter', 'body'),
    (g_air, 'TC-ROOMY-AIR-FILTER', 'Test copy Roomy air filter', 'body'),
    (g_shock, 'TC-ROOMY-REAR-SHOCK', 'Test copy Roomy rear shock', 'body')
  ON CONFLICT (id) DO UPDATE SET code = EXCLUDED.code, label = EXCLUDED.label;

  INSERT INTO public.part_master (id, category_id, name, oem_part_number, manufacturer, part_kind,
    interchange_group_id, maintenance_component_id, evidence_url, catalog_decision, source_type, updated_at)
  VALUES
    ('7e57a000-0000-4000-8000-000000000101', public.guided_category_id('BRK-PADS'), 'Front brake pad set', 'TC-04465-B1010', 'Toyota', 'oem', g_pads, c_pads, ev, 'confirmed', 'car_maker_catalogue', now()),
    ('7e57a000-0000-4000-8000-000000000102', public.guided_category_id('BRK-PADS'), 'Front brake pad set', 'TC-AN-8015', 'Akebono', 'aftermarket', g_pads, c_pads, ev, 'confirmed', 'part_maker_catalogue', now()),
    ('7e57a000-0000-4000-8000-000000000103', public.guided_category_id('BRK-PADS'), 'Front brake pad set', 'TC-0986-AB2', 'Bosch', 'aftermarket', g_pads, c_pads, ev, 'pending', 'other', now()),
    ('7e57a000-0000-4000-8000-000000000104', public.guided_category_id('BRK-ROTOR'), 'Front brake disc', 'TC-43512-B1070', 'Toyota', 'oem', g_rotor, c_rotor, ev, 'confirmed', 'car_maker_catalogue', now()),
    ('7e57a000-0000-4000-8000-000000000105', public.guided_category_id('BRK-ROTOR'), 'Front brake disc', 'TC-DDF-2610', 'Ferodo', 'aftermarket', g_rotor, c_rotor, ev, 'pending', 'other', now()),
    ('7e57a000-0000-4000-8000-000000000106', public.guided_category_id('BRK-PADS'), 'Rear brake shoe set', 'TC-04495-B1050', 'Toyota', 'oem', g_shoes, c_shoes, ev, 'confirmed', 'car_maker_catalogue', now()),
    ('7e57a000-0000-4000-8000-000000000107', public.guided_category_id('ENG-OIL'), 'Oil filter', 'TC-15601-B2030', 'Toyota', 'oem', g_oil, c_oil, ev, 'confirmed', 'car_maker_catalogue', now()),
    ('7e57a000-0000-4000-8000-000000000108', public.guided_category_id('ENG-OIL'), 'Oil filter', 'TC-C-932', 'Vic', 'aftermarket', g_oil, c_oil, ev, 'confirmed', 'part_maker_catalogue', now()),
    ('7e57a000-0000-4000-8000-000000000109', public.guided_category_id('FILT-AIR'), 'Air filter', 'TC-17801-B2050', 'Toyota', 'oem', g_air, c_air, ev, 'confirmed', 'car_maker_catalogue', now()),
    ('7e57a000-0000-4000-8000-000000000110', public.guided_category_id('SUS-SHOCK'), 'Rear shock absorber', 'TC-48531-B1A20', 'KYB', 'oe_supplier', g_shock, c_shock, ev, 'pending', 'other', now())
  ON CONFLICT (id) DO UPDATE SET
    interchange_group_id = EXCLUDED.interchange_group_id,
    maintenance_component_id = EXCLUDED.maintenance_component_id,
    catalog_decision = EXCLUDED.catalog_decision,
    manufacturer = EXCLUDED.manufacturer,
    oem_part_number = EXCLUDED.oem_part_number,
    name = EXCLUDED.name;

  -- In no store and on no car: for "Wanted, but no shop had it" (docs/plans/plug-store-stock.md §15.8, test 3).
  INSERT INTO public.part_master (id, category_id, name, oem_part_number, manufacturer, part_kind, evidence_url, catalog_decision, source_type, updated_at)
  VALUES ('7e57a000-0000-4000-8000-000000000113', public.guided_category_id('FILT-AIR'), 'Catalytic converter', 'TC-18450-B1010', 'Toyota', 'oem', ev, 'confirmed', 'car_maker_catalogue', now())
  ON CONFLICT (id) DO NOTHING;

  -- Which car each group fits (and where on the car).
  INSERT INTO public.part_listing (id, interchange_group_id, vehicle_catalog_id, position, side,
    evidence_url, origin, trust, trust_reason, trust_set_by, trust_set_at)
  VALUES
    ('7e57a000-0000-4000-8000-000000000201', g_pads, v_old, 'front', 'both', ev, 'manual', 'confirmed', NULL, 'owner', now()),
    ('7e57a000-0000-4000-8000-000000000202', g_pads, v_new, 'front', 'both', ev, 'manual', 'confirmed', NULL, 'owner', now()),
    ('7e57a000-0000-4000-8000-000000000203', g_rotor, v_old, 'front', 'both', ev, 'manual', 'confirmed', NULL, 'owner', now()),
    ('7e57a000-0000-4000-8000-000000000204', g_rotor, v_new, 'front', 'both', ev, 'manual', 'needs_checking', 'Fake: disc size not checked for 2020 on', 'owner', now()),
    ('7e57a000-0000-4000-8000-000000000205', g_shoes, v_old, 'rear', 'both', ev, 'manual', 'confirmed', NULL, 'owner', now()),
    ('7e57a000-0000-4000-8000-000000000206', g_oil, v_old, NULL, NULL, ev, 'manual', 'confirmed', NULL, 'owner', now()),
    ('7e57a000-0000-4000-8000-000000000207', g_oil, v_new, NULL, NULL, ev, 'manual', 'confirmed', NULL, 'owner', now()),
    ('7e57a000-0000-4000-8000-000000000208', g_air, v_old, NULL, NULL, ev, 'manual', 'confirmed', NULL, 'owner', now()),
    ('7e57a000-0000-4000-8000-000000000209', g_shock, v_old, 'rear', 'both', ev, 'manual', 'needs_checking', 'Fake: only one shop listing', 'owner', now())
  ON CONFLICT (id) DO NOTHING;

  -- Live has auto-match switched on; without it the test copy hides every found-by-Roam row.
  INSERT INTO public.platform_feature_flags (name, enabled) VALUES ('parts_auto_match_enabled', true)
  ON CONFLICT (name) DO UPDATE SET enabled = true, updated_at = now();

  -- Parts Roam found by itself (matched by the factory number, not added by hand), so Find parts
  -- shows "found by Roam" rows and the owner's Select mode. One is live, the rest need checking.
  INSERT INTO public.part_interchange_group (id, code, label, fit_scope) VALUES
    (g_found, 'TC-ROOMY-FRONT-PADS-FOUND', 'Test copy Roomy front pads (found by Roam)', 'body')
  ON CONFLICT (id) DO UPDATE SET code = EXCLUDED.code, label = EXCLUDED.label;
  INSERT INTO public.part_master (id, category_id, name, oem_part_number, manufacturer, part_kind,
    interchange_group_id, maintenance_component_id, evidence_url, catalog_decision, source_type, updated_at)
  VALUES
    ('7e57a000-0000-4000-8000-000000000111', public.guided_category_id('BRK-PADS'), 'Front brake pad set', 'TC-04465-B1190', 'Daihatsu', 'oem', g_found, c_pads, ev, 'pending', 'other', now()),
    ('7e57a000-0000-4000-8000-000000000112', public.guided_category_id('BRK-PADS'), 'Front brake pad set', 'TC-PN-1390', 'NiBK', 'aftermarket', g_found, c_pads, ev, 'pending', 'other', now())
  ON CONFLICT (id) DO UPDATE SET interchange_group_id = EXCLUDED.interchange_group_id, maintenance_component_id = EXCLUDED.maintenance_component_id;
  INSERT INTO public.part_fit_derived (id, interchange_group_id, vehicle_catalog_id, position, year_from, year_to,
    rule, matched_keys, reason_code, reason_params, status)
  SELECT x.id::uuid, g_found, x.car::uuid, 'front', x.y1, x.y2, 'oe_number', ARRAY['TC04465B1190'], 'oe_number',
    jsonb_build_object('from', x.y1, 'to', x.y2, 'chain', jsonb_build_array('TC04465B1190'), 'oe_brand', 'Daihatsu', 'oe_number', 'TC-04465-B1190', 'part_oe_reference_ids', '[]'::jsonb),
    x.status
  FROM (VALUES
    ('7e57a000-0000-4000-8000-000000000301', v_old::text, 2016, 2020, 'live'),
    ('7e57a000-0000-4000-8000-000000000302', v_new::text, 2020, 2024, 'needs_checking'),
    ('7e57a000-0000-4000-8000-000000000303', 'a7e5ca70-0000-4000-8000-000000000101', 2018, 2020, 'needs_checking'),
    ('7e57a000-0000-4000-8000-000000000304', 'a7e5ca70-0000-4000-8000-000000000103', 2016, 2020, 'needs_checking')
  ) AS x(id, car, y1, y2, status)
  WHERE EXISTS (SELECT 1 FROM public.vehicle_catalog vc WHERE vc.id = x.car::uuid)
  ON CONFLICT (id) DO NOTHING;

  -- Problems (Find parts > By problem, and the Problems tab): two showing, one hidden.
  INSERT INTO public.part_symptom (id, label, hint, sort_order, active) VALUES
    ('7e57a000-0000-4000-8000-000000000401', 'Squealing when braking', 'A high-pitched noise when you press the brake.', 10, true),
    ('7e57a000-0000-4000-8000-000000000402', 'Car shakes when braking', 'The steering wheel or pedal shakes as you slow down.', 20, true),
    ('7e57a000-0000-4000-8000-000000000403', 'Engine light came on after a service', 'Fake hidden problem for the test copy.', 30, false)
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.part_symptom_component (symptom_id, component_id, rank) VALUES
    ('7e57a000-0000-4000-8000-000000000401', c_pads, 1),
    ('7e57a000-0000-4000-8000-000000000401', c_shoes, 2),
    ('7e57a000-0000-4000-8000-000000000402', c_rotor, 1),
    ('7e57a000-0000-4000-8000-000000000402', c_pads, 2),
    ('7e57a000-0000-4000-8000-000000000403', c_oil, 1),
    ('7e57a000-0000-4000-8000-000000000403', c_air, 2)
  ON CONFLICT DO NOTHING;

  -- Service schedules: live makes them when a car is added; here the cars came before the rules.
  PERFORM fleet.recompute_maintenance_schedule(v.id) FROM fleet.vehicles v WHERE v.organization_id = 'a7e50000-0000-4000-8000-000000000001';

  PERFORM public.refresh_variant_parts_readiness_now();
END $$;

-- Key part types live has and the parts above leave out (a car's jobs in Pending catalog need all 13).
INSERT INTO public.maintenance_service_categories (code, name, kind, op_code, parent_id, icon_key, sort_order, is_part, part_type_status, position_scheme)
SELECT v.code, v.name, 'component', v.op, p.id, v.icon, v.sort, true, 'active', 'none'
FROM (VALUES ('oil_filter', 'Oil filter', 'FILT-OF', 'sys_filters', 'filter', 0), ('glow_plugs', 'Glow Plugs', 'EXH-GLOW', 'sys_exhaust', 'spark', 250)) AS v(code, name, op, parent, icon, sort)
LEFT JOIN public.maintenance_service_categories p ON p.code = v.parent
WHERE NOT EXISTS (SELECT 1 FROM public.maintenance_service_categories c WHERE c.op_code = v.op OR c.code = v.code);
