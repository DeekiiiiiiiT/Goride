-- Fake schedules for the Dominion Service schedules checks. TEST COPY ONLY (made-up ids start with 5c4ed).
-- Safe to run again: it clears its own rows first.
BEGIN;
UPDATE maintenance_rule_conflict SET picked_rule_id = NULL WHERE picked_rule_id::text LIKE '5c4ed%';
DELETE FROM maintenance_rule_conflict WHERE rule_id_a::text LIKE '5c4ed%' OR rule_id_b::text LIKE '5c4ed%';
DELETE FROM catalog_governance_proposal WHERE entity_table = 'maintenance_task_templates';
UPDATE vehicle_component_schedule SET rule_id = NULL WHERE rule_id IN (SELECT id FROM maintenance_task_templates WHERE id::text LIKE '5c4ed%' OR draft_note = 'made by a check' OR (component_id IS NOT NULL AND template_scope <> 'global'));
DELETE FROM maintenance_task_templates WHERE id::text LIKE '5c4ed%' OR draft_note = 'made by a check' OR (component_id IS NOT NULL AND template_scope <> 'global');
-- Anything a check added for every car (the seed's own rows are older than this file).
DELETE FROM maintenance_task_templates WHERE template_scope = 'global' AND component_id IS NOT NULL AND task_code IS NULL AND created_at > now() - interval '30 days' AND frequency_kind = 'recurring'
  AND component_id IN (SELECT id FROM maintenance_service_categories WHERE code IN ('timing_belt', 'brake_hose', 'fuel_filter', 'oil_filter', 'transfer_oil', 'differential_oil', 'radiator', 'thermostat', 'water_pump'));
DELETE FROM catalog_component_applicability WHERE reason = 'Timing chain, no belt';

UPDATE maintenance_service_categories SET name = 'Engine oil' WHERE code = 'oil';
INSERT INTO maintenance_service_categories (code, name, kind, status, parent_id, icon_key)
  SELECT 'oil_filter', 'Oil filter', 'component', 'active', id, 'filter' FROM maintenance_service_categories
  WHERE code = 'sys_filters' AND NOT EXISTS (SELECT 1 FROM maintenance_service_categories WHERE code = 'oil_filter');
UPDATE maintenance_task_templates SET status = 'active', archived_at = NULL WHERE template_scope = 'global' AND status = 'needs_checking' AND component_id = (SELECT id FROM maintenance_service_categories WHERE code = 'oil');

INSERT INTO vehicle_platform (id, code, label, maker) VALUES
  ('5c4ed001-0000-4000-8000-000000000001', 'TC-ROOMY-2WD', 'Roomy 2WD', 'Toyota'),
  ('5c4ed001-0000-4000-8000-000000000002', 'TC-ROOMY-4WD', 'Roomy 4WD', 'Toyota'),
  ('5c4ed001-0000-4000-8000-000000000003', 'TC-HIACE', 'Hiace', 'Toyota'),
  ('5c4ed001-0000-4000-8000-000000000004', 'TC-HILUX', 'Hilux', 'Toyota'),
  ('5c4ed001-0000-4000-8000-000000000005', 'TC-FIT', 'Fit', 'Honda')
ON CONFLICT (id) DO NOTHING;
INSERT INTO engine_family (id, code, displacement_cc, fuel_type)
  VALUES ('5c4ed002-0000-4000-8000-000000000001', 'TC-1NR', 1300, 'Petrol') ON CONFLICT (id) DO NOTHING;

UPDATE vehicle_catalog SET market = 'JP', platform_id = '5c4ed001-0000-4000-8000-000000000001' WHERE make = 'Toyota' AND model = 'Roomy' AND drivetrain IS DISTINCT FROM '4WD';
UPDATE vehicle_catalog SET market = 'JP', platform_id = '5c4ed001-0000-4000-8000-000000000002' WHERE make = 'Toyota' AND model = 'Roomy' AND drivetrain = '4WD';
UPDATE vehicle_catalog SET market = 'JP', platform_id = '5c4ed001-0000-4000-8000-000000000005', engine_family_id = '5c4ed002-0000-4000-8000-000000000001' WHERE make = 'Honda' AND model = 'Fit';
INSERT INTO vehicle_catalog (id, make, model, production_start_year, production_end_year, drivetrain, engine_type, fuel_type, transmission, engine_displacement_l, body_type, catalog_trim, market, platform_id) VALUES
  ('5c4ed003-0000-4000-8000-000000000001', 'Toyota', 'Roomy', 2020, NULL, '2WD', 'Petrol', 'Petrol', 'CVT', 1.0, 'Hatchback', 'Custom G', 'JP', '5c4ed001-0000-4000-8000-000000000001'),
  ('5c4ed003-0000-4000-8000-000000000002', 'Toyota', 'Hiace', 2022, NULL, '2WD', 'Diesel turbo', 'Diesel', 'Automatic', 2.8, 'Van', 'Super GL', 'JP', '5c4ed001-0000-4000-8000-000000000003'),
  ('5c4ed003-0000-4000-8000-000000000003', 'Toyota', 'Hilux', 2018, NULL, '4WD', 'Diesel turbo', 'Diesel', 'Automatic', 2.4, 'Pickup', 'Z', 'JP', '5c4ed001-0000-4000-8000-000000000004')
ON CONFLICT (id) DO NOTHING;

INSERT INTO maintenance_manual (id, platform_id, make, model, market, title, file_key, file_sha256, page_count, page_from, page_to, status, pages, page_offset, year_from, doc_type, checked_at) VALUES
  ('5c4ed004-0000-4000-8000-000000000001', '5c4ed001-0000-4000-8000-000000000001', 'Toyota', 'Roomy', 'JP', 'Toyota Roomy maintenance list (Japan, June 2021)', 'testcopy/roomy.pdf', md5('testcopy-roomy') || md5('testcopy-roomy'), 5, 1, 5, 'checked', '{5}', 0, 2020, 'schedule', now()),
  ('5c4ed004-0000-4000-8000-000000000002', '5c4ed001-0000-4000-8000-000000000003', 'Toyota', 'Hiace', 'JP', 'Toyota HiAce 2022 owner''s manual', 'testcopy/hiace.pdf', md5('testcopy-hiace') || md5('testcopy-hiace'), 528, 480, 490, 'checked', '{486}', 2, 2022, 'owners_manual', now()),
  ('5c4ed004-0000-4000-8000-000000000003', '5c4ed001-0000-4000-8000-000000000004', 'Toyota', 'Hilux', 'JP', 'Toyota Hilux 2018 owner''s manual', 'testcopy/hilux.pdf', md5('testcopy-hilux') || md5('testcopy-hilux'), 400, 360, 370, 'checked', '{365}', 2, 2018, 'owners_manual', now())
ON CONFLICT (id) DO NOTHING;

CREATE TEMP TABLE r (n int, part text, name text, remark text, scope text, platform int, km int, mo int, skm int, smo int, same boolean, src text, book int, page int, sure text, status text) ON COMMIT DROP;
INSERT INTO r VALUES
  -- Roomy 2WD, 2020 on
  (101,'oil','Engine oil (Except turbo)','Except turbo','platform',1,15000,12,7500,NULL,false,'maker_manual',1,5,'confirmed','active'),
  (102,'oil','Engine oil (Turbo)','Turbo','platform',1,10000,12,5000,NULL,false,'maker_manual',1,5,'confirmed','active'),
  (103,'oil_filter','Oil cleaner (Except turbo)','Except turbo','platform',1,15000,NULL,7500,NULL,false,'maker_manual',1,5,'confirmed','active'),
  (104,'oil_filter','Oil cleaner (Turbo)','Turbo','platform',1,10000,NULL,5000,NULL,false,'maker_manual',1,5,'confirmed','active'),
  (105,'transmission','Automatic transmission oil (CVT, except turbo)','CVT, except turbo','platform',1,50000,NULL,NULL,NULL,true,'maker_manual',1,5,'confirmed','active'),
  (106,'transmission','Automatic transmission oil (CVT, turbo)','CVT, turbo','platform',1,NULL,NULL,100000,NULL,false,'maker_manual',1,5,'confirmed','active'),
  (107,'brake_fluid','Brake fluid',NULL,'platform',1,NULL,24,NULL,NULL,true,'maker_manual',1,5,'confirmed','active'),
  (108,'brake_hose','Brake hose',NULL,'platform',1,200000,180,NULL,NULL,true,'maker_manual',1,5,'confirmed','active'),
  (109,'coolant_part','Coolant (LLC)','LLC','platform',1,80000,48,NULL,NULL,true,'maker_manual',1,5,'confirmed','active'),
  (110,'air_filter','Air cleaner element',NULL,'platform',1,50000,NULL,25000,NULL,false,'maker_manual',1,5,'confirmed','active'),
  (111,'fuel_filter','Fuel filter',NULL,'platform',1,100000,NULL,NULL,NULL,true,'maker_manual',1,5,'confirmed','active'),
  (112,'spark_plugs','Spark plug (platinum plug, iridium plug)','platinum plug, iridium plug','platform',1,200000,NULL,NULL,NULL,true,'maker_manual',1,5,'confirmed','active'),
  (113,'timing_belt','Timing belt',NULL,'platform',1,100000,NULL,NULL,NULL,true,'maker_manual',1,5,'confirmed','active'),
  (114,'differential_oil','Differential oil',NULL,'platform',1,40000,24,NULL,NULL,true,'maker_manual',1,5,'confirmed','active'),
  -- Roomy 4WD
  (201,'oil','Engine oil (Except turbo)','Except turbo','platform',2,15000,12,7500,NULL,false,'maker_manual',1,5,'confirmed','active'),
  (202,'transfer_oil','Transfer oil (4WD)','4WD','platform',2,100000,NULL,NULL,NULL,true,'maker_manual',1,5,'confirmed','active'),
  -- HiAce, Hilux
  (301,'oil','Engine oil',NULL,'platform',3,20000,12,NULL,NULL,true,'maker_manual',2,486,'confirmed','active'),
  (302,'oil_filter','Oil filter',NULL,'platform',3,20000,NULL,NULL,NULL,true,'maker_manual',2,486,'confirmed','active'),
  (401,'oil','Engine oil',NULL,'platform',4,20000,12,NULL,NULL,true,'maker_manual',3,365,'confirmed','active'),
  -- One engine (Honda Fit 1.3 L), Roam's own number
  (501,'spark_plugs','Spark plugs',NULL,'engine_family',NULL,80000,48,NULL,NULL,true,'roam_policy',NULL,NULL,'likely','active'),
  -- One version (Honda Fit), a part maker's number
  (502,'wipers','Wiper blades',NULL,'variant',NULL,12000,12,NULL,NULL,true,'part_maker',NULL,NULL,'likely','active'),
  -- A draft and a put-away row: never on a car, never counted in Review
  (601,'thermostat','Thermostat',NULL,'platform',3,90000,60,NULL,NULL,true,'roam_policy',NULL,NULL,'uncertain','draft'),
  (602,'fuel_filter','Fuel filter',NULL,'platform',2,100000,NULL,NULL,NULL,true,'maker_manual',1,5,'confirmed','needs_checking'),
  -- Two for the same cars: HiAce brake fluid
  (701,'brake_fluid','Brake fluid',NULL,'platform',3,NULL,24,NULL,NULL,true,'maker_manual',2,486,'confirmed','active'),
  (702,'brake_fluid','Brake fluid',NULL,'platform',3,40000,36,NULL,NULL,true,'maker_manual',2,486,'likely','needs_checking');
INSERT INTO maintenance_task_templates (id, component_id, task_name, applies_to, template_scope, platform_id, engine_family_id, vehicle_catalog_id, interval_km, interval_months, severe_interval_km, severe_interval_months, severe_same_as_normal, source_type, manual_id, evidence_page, evidence_url, confidence, status, applicable_vehicle_classes, frequency_kind, priority, year_from)
SELECT ('5c4ed005-0000-4000-8000-000000000' || r.n)::uuid, c.id, r.name, r.remark, r.scope,
  CASE WHEN r.platform IS NOT NULL THEN ('5c4ed001-0000-4000-8000-00000000000' || r.platform)::uuid END,
  CASE WHEN r.scope = 'engine_family' THEN '5c4ed002-0000-4000-8000-000000000001'::uuid END,
  CASE WHEN r.scope = 'variant' THEN 'a7e5ca70-0000-4000-8000-000000000004'::uuid END,
  r.km, r.mo, r.skm, r.smo, r.same, r.src,
  CASE WHEN r.book IS NOT NULL THEN ('5c4ed004-0000-4000-8000-00000000000' || r.book)::uuid END, r.page,
  CASE r.src WHEN 'maker_manual' THEN 'manual:testcopy' WHEN 'part_maker' THEN 'https://example.com/wiper-guide' END,
  r.sure, r.status, ARRAY['car'], 'recurring', 'standard',
  CASE WHEN r.platform IN (1, 2) THEN 2020 WHEN r.platform = 3 THEN 2022 WHEN r.platform = 4 THEN 2018 END
FROM r JOIN maintenance_service_categories c ON c.code = r.part AND c.kind = 'component'
ORDER BY r.n;
UPDATE maintenance_task_templates SET archived_at = now() WHERE id = '5c4ed005-0000-4000-8000-000000000602';

INSERT INTO catalog_component_applicability (component_id, scope, platform_id, applicable, reason)
  SELECT id, 'platform', '5c4ed001-0000-4000-8000-000000000004', false, 'Timing chain, no belt' FROM maintenance_service_categories WHERE code = 'timing_belt';

INSERT INTO catalog_governance_proposal (entity_table, entity_id, action, payload, status, proposed_by)
  VALUES ('maintenance_task_templates', '5c4ed005-0000-4000-8000-000000000301', 'patch_rule', jsonb_build_object('interval_km', 15000, 'interval_months', 12), 'pending', NULL);
COMMIT;
