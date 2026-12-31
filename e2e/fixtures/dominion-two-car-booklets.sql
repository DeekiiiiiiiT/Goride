-- The Tank and Roomy versions for the "Add car documents" checks. TEST COPY ONLY (made-up ids start with 7a4c).
-- Same versions, dates and families as the live catalogue, with the Tank dates Toyota publishes. Safe to run again.
BEGIN;
DELETE FROM maintenance_task_templates WHERE manual_id IN (SELECT id FROM maintenance_manual WHERE make = 'Toyota' AND (car_scope IS NOT NULL OR title LIKE 'TC two-car%'));
DELETE FROM maintenance_manual WHERE make = 'Toyota' AND (car_scope IS NOT NULL OR title LIKE 'TC two-car%');
INSERT INTO vehicle_platform (id, code, label, maker, parent_id, family_evidence_url) VALUES
  ('7a4c0001-0000-4000-8000-000000000900', 'TC-M900-FAMILY', 'Tank / Roomy — M900A (2WD)', 'Toyota', NULL, NULL),
  ('7a4c0001-0000-4000-8000-000000000910', 'TC-M910-FAMILY', 'Tank / Roomy — M910A (4WD)', 'Toyota', NULL, NULL),
  ('7a4c0001-0000-4000-8000-000000000901', 'TC-M900A', 'M900A', 'Toyota', '7a4c0001-0000-4000-8000-000000000900', 'https://toyota.jp'),
  ('7a4c0001-0000-4000-8000-000000000911', 'TC-M910A', 'M910A', 'Toyota', '7a4c0001-0000-4000-8000-000000000910', 'https://toyota.jp')
ON CONFLICT (id) DO NOTHING;
INSERT INTO vehicle_catalog (id, make, model, production_start_year, production_end_year, drivetrain, engine_type, fuel_type, fuel_category, transmission, engine_displacement_l, engine_displacement_cc, body_type, vehicle_class, market) VALUES
  ('7a4c0002-0000-4000-8000-000000000001', 'Toyota', 'Tank', 2016, 2020, '2WD', 'Petrol', 'Petrol', 'gasoline', 'CVT', 1.0, 996, 'Minivan', 'car', 'JP'),
  ('7a4c0002-0000-4000-8000-000000000002', 'Toyota', 'Tank', 2016, 2020, '4WD', 'Petrol', 'Petrol', 'gasoline', 'CVT', 1.0, 996, 'Minivan', 'car', 'JP')
ON CONFLICT (id) DO NOTHING;
UPDATE vehicle_catalog c SET
  model = v.model, chassis_code = v.code, engine_code = v.engine, engine_type = v.kind, drivetrain = v.drive, fuel_type = 'Petrol', fuel_category = 'gasoline', market = 'JP',
  engine_displacement_cc = 996, engine_displacement_l = 1.0,
  platform_id = CASE v.code WHEN 'M900A' THEN '7a4c0001-0000-4000-8000-000000000901'::uuid ELSE '7a4c0001-0000-4000-8000-000000000911'::uuid END,
  production_start_year = v.y1, production_start_month = v.m1, production_end_year = v.y2, production_end_month = v.m2
FROM (VALUES
  ('a7e5ca70-0000-4000-8000-000000000001'::uuid, 'Roomy', 'M900A', '1KR-FE', 'Petrol', '2WD', 2016, 11, 2020, 8),
  ('a7e5ca70-0000-4000-8000-000000000101', 'Roomy', 'M900A', '1KR-VET', 'Turbo', '2WD', 2018, 11, 2020, 8),
  ('a7e5ca70-0000-4000-8000-000000000103', 'Roomy', 'M910A', '1KR-FE', 'Petrol', '4WD', 2016, 11, 2020, 8),
  ('a7e5ca70-0000-4000-8000-000000000005', 'Roomy', 'M900A', '1KR-FE', 'Petrol', '2WD', 2020, 9, NULL, NULL),
  ('a7e5ca70-0000-4000-8000-000000000102', 'Roomy', 'M900A', '1KR-VET', 'Turbo', '2WD', 2020, 9, NULL, NULL),
  ('a7e5ca70-0000-4000-8000-000000000104', 'Roomy', 'M910A', '1KR-FE', 'Petrol', '4WD', 2020, 9, NULL, NULL),
  ('7a4c0002-0000-4000-8000-000000000001', 'Tank', 'M900A', '1KR-FE', 'Petrol', '2WD', 2016, 11, 2020, 9),
  ('7a4c0002-0000-4000-8000-000000000002', 'Tank', 'M910A', '1KR-FE', 'Petrol', '4WD', 2016, 11, 2020, 9)
) AS v(id, model, code, engine, kind, drive, y1, m1, y2, m2) WHERE c.id = v.id;
COMMIT;
