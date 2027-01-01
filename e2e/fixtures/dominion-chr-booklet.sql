-- The C-HR versions for the "Add car documents" checks. TEST COPY ONLY (made-up ids start with 7a4e).
-- Same versions, dates and families as the live catalogue on 1 Jan 2027. Safe to run again.
BEGIN;
DELETE FROM maintenance_task_templates WHERE manual_id IN (SELECT id FROM maintenance_manual WHERE make = 'Toyota' AND model = 'C-HR');
DELETE FROM maintenance_manual WHERE make = 'Toyota' AND model = 'C-HR';
INSERT INTO vehicle_platform (id, code, label, maker) VALUES
  ('7a4e0001-0000-4000-8000-000000000010', 'NGX10', 'NGX10 — Toyota C-HR', 'Toyota'),
  ('7a4e0001-0000-4000-8000-000000000050', 'NGX50', 'NGX50 — Toyota C-HR', 'Toyota'),
  ('7a4e0001-0000-4000-8000-000000000011', 'ZYX10', 'ZYX10 — Toyota C-HR', 'Toyota'),
  ('7a4e0001-0000-4000-8000-000000000012', 'ZYX11', 'ZYX11 — Toyota C-HR', 'Toyota'),
  ('7a4e0001-0000-4000-8000-000000000013', 'MAXH10', 'MAXH10 — Toyota C-HR', 'Toyota'),
  ('7a4e0001-0000-4000-8000-000000000014', 'ZGX10', 'ZGX10 — Toyota C-HR', 'Toyota')
ON CONFLICT DO NOTHING;
-- The inverter's own coolant, a part live has and the test copy did not. Only hybrids have one.
INSERT INTO maintenance_service_categories (id, code, name, kind, status, parent_id, fits_powertrains)
SELECT '9bff8c78-2d34-40f6-ba7e-dd2d00b541c8', 'inverter_coolant_service', 'Inverter Coolant Service', 'component', 'active', parent_id, ARRAY['hev','phev','erev']
FROM maintenance_service_categories WHERE code = 'coolant_part' ON CONFLICT DO NOTHING;
CREATE TEMP TABLE chr (id uuid, code text, engine text, kind text, drive text, fuel text, cat text, gear text, cc int, l numeric, y1 int, m1 int, y2 int, m2 int, market text) ON COMMIT DROP;
INSERT INTO chr VALUES
  ('7a4e0002-0000-4000-8000-000000000001', 'NGX10', '8NR-FTS', 'Turbo',  'FF',  'Petrol',         'Gas',    'CVT',  1196, 1.2, 2016, 11, 2019, 9, 'JP'),
  ('7a4e0002-0000-4000-8000-000000000002', 'NGX10', '8NR-FTS', 'Turbo',  'FF',  'Petrol',         'Gas',    'CVT',  1196, 1.2, 2019, 10, 2023, 9, 'JP'),
  ('7a4e0002-0000-4000-8000-000000000003', 'NGX10', '8NR-FTS', 'Turbo',  'FF',  'Petrol',         'Gas',    'MT',   1196, 1.2, 2016, NULL, 2023, NULL, 'EU'),
  ('7a4e0002-0000-4000-8000-000000000004', 'NGX50', '8NR-FTS', 'Turbo',  '4WD', 'Petrol',         'Gas',    'CVT',  1196, 1.2, 2016, 11, 2019, 9, 'JP'),
  ('7a4e0002-0000-4000-8000-000000000005', 'NGX50', '8NR-FTS', 'Turbo',  '4WD', 'Petrol',         'Gas',    'CVT',  NULL, 1.2, 2019, 10, 2023, 9, 'JP'),
  ('7a4e0002-0000-4000-8000-000000000006', 'ZYX10', '2ZR-FXE', 'Hybrid', 'FF',  'Hybrid(petrol)', 'Hybrid', 'eCVT', 1798, 1.8, 2016, 12, 2019, 9, 'JP'),
  ('7a4e0002-0000-4000-8000-000000000008', 'ZYX11', '2ZR-FXE', 'Hybrid', 'FF',  'Hybrid(petrol)', 'Hybrid', 'eCVT', 1798, 1.8, 2019, 10, 2023, 9, 'JP'),
  ('7a4e0002-0000-4000-8000-000000000009', 'MAXH10', '2ZR-FXE', 'Hybrid', 'FF', 'Hybrid(petrol)', 'Hybrid', 'eCVT', 1798, 1.8, 2019, 10, 2023, 9, 'JP'),
  ('7a4e0002-0000-4000-8000-000000000010', 'ZGX10', '3ZR-FAE', 'Petrol', 'FF',  'Petrol',         'Gas',    'CVT',  1987, 2.0, 2016, 11, 2022, 12, 'JP');
INSERT INTO vehicle_catalog (id, make, model, production_start_year, production_end_year, drivetrain, engine_type, fuel_type, fuel_category, transmission, engine_displacement_l, engine_displacement_cc, body_type, vehicle_class, market, chassis_code, engine_code, production_start_month, production_end_month)
SELECT id, 'Toyota', 'C-HR', y1, y2, drive, kind, fuel, cat, gear, l, cc, 'SUV', 'car', market, code, engine, m1, m2 FROM chr ON CONFLICT (id) DO NOTHING;
UPDATE vehicle_catalog c SET chassis_code = v.code, engine_code = v.engine, production_start_month = v.m1, production_end_month = v.m2,
  platform_id = (SELECT p.id FROM vehicle_platform p WHERE p.code = v.code AND p.maker = 'Toyota' LIMIT 1)
FROM chr v WHERE c.id = v.id;
-- Two cars of the same name that Toyota's own list does not give the note. Hidden, as on live.
UPDATE vehicle_catalog SET status = 'retired', status_reason = 'placeholder_hidden:active' WHERE id IN ('7a4e0002-0000-4000-8000-000000000009', '7a4e0002-0000-4000-8000-000000000010');
COMMIT;
