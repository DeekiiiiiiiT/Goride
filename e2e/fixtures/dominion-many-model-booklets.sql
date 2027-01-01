-- The Hondas and their owner's manuals for the "booklet that names no car" checks. TEST COPY ONLY (made-up ids start with 7a4d).
-- Same versions, dates and fuels as the live catalogue. The Freed has no owner's manual on file. Safe to run again.
BEGIN;
DELETE FROM maintenance_rule_conflict WHERE rule_id_a IN (SELECT id FROM maintenance_task_templates WHERE manual_id IN (SELECT id FROM maintenance_manual WHERE make = 'Honda' AND doc_type = 'schedule'))
  OR rule_id_b IN (SELECT id FROM maintenance_task_templates WHERE manual_id IN (SELECT id FROM maintenance_manual WHERE make = 'Honda' AND doc_type = 'schedule'));
DELETE FROM maintenance_task_templates WHERE manual_id IN (SELECT id FROM maintenance_manual WHERE make = 'Honda' AND doc_type = 'schedule');
DELETE FROM maintenance_manual WHERE make = 'Honda' AND doc_type = 'schedule';
INSERT INTO vehicle_platform (id, code, label, maker) VALUES
  ('7a4d0001-0000-4000-8000-000000000001', 'TC-HONDA-FIT', 'Fit', 'Honda'),
  ('7a4d0001-0000-4000-8000-000000000002', 'TC-HONDA-VEZEL', 'Vezel', 'Honda'),
  ('7a4d0001-0000-4000-8000-000000000003', 'TC-HONDA-WR-V', 'WR-V', 'Honda'),
  ('7a4d0001-0000-4000-8000-000000000004', 'TC-HONDA-STEPWGN', 'Stepwgn', 'Honda'),
  ('7a4d0001-0000-4000-8000-000000000005', 'TC-HONDA-CR-V', 'CR-V', 'Honda'),
  ('7a4d0001-0000-4000-8000-000000000006', 'TC-HONDA-CIVIC', 'Civic', 'Honda'),
  ('7a4d0001-0000-4000-8000-000000000007', 'TC-HONDA-FREED', 'Freed', 'Honda')
ON CONFLICT (id) DO NOTHING;
INSERT INTO vehicle_catalog (id, make, model, chassis_code, engine_code, engine_type, fuel_type, fuel_category, powertrain, drivetrain, transmission, body_type, vehicle_class, market, production_start_year, production_start_month, production_end_year, production_end_month, platform_id, status) VALUES
  ('7a4d0002-0000-4000-8000-000000000001', 'Honda', 'Fit', 'GS4', 'L15Z', 'Petrol', 'Petrol', 'gasoline', 'ice', '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2022, 10, NULL, NULL, '7a4d0001-0000-4000-8000-000000000001', 'active'),
  ('7a4d0002-0000-4000-8000-000000000002', 'Honda', 'Fit', 'GK3', 'L13B', 'Petrol', 'Petrol', 'gasoline', 'ice', '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2013, 9, 2020, 1, '7a4d0001-0000-4000-8000-000000000001', 'active'),
  ('7a4d0002-0000-4000-8000-000000000003', 'Honda', 'Fit', 'GR3', 'LEB-H5', 'Hybrid', 'Hybrid(petrol)', 'hybrid', 'hev', '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2020, 2, NULL, NULL, '7a4d0001-0000-4000-8000-000000000001', 'active'),
  ('7a4d0002-0000-4000-8000-000000000004', 'Honda', 'Vezel', 'RV3', 'L15Z', 'Petrol', 'Petrol', 'gasoline', 'ice', '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2021, 4, NULL, NULL, '7a4d0001-0000-4000-8000-000000000002', 'active'),
  ('7a4d0002-0000-4000-8000-000000000005', 'Honda', 'Vezel', 'RV4', 'L15Z', 'Petrol', 'Petrol', 'gasoline', 'ice', '4WD', 'CVT', 'Hatchback', 'car', 'JP', 2021, 4, NULL, NULL, '7a4d0001-0000-4000-8000-000000000002', 'active'),
  ('7a4d0002-0000-4000-8000-000000000006', 'Honda', 'WR-V', 'DG5', 'L15D', 'Petrol', 'Petrol', 'gasoline', 'ice', '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2024, 3, NULL, NULL, '7a4d0001-0000-4000-8000-000000000003', 'active'),
  ('7a4d0002-0000-4000-8000-000000000007', 'Honda', 'Stepwgn', 'RP6', 'L15C', 'Turbo', 'Petrol', 'gasoline', 'ice', '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2022, 5, NULL, NULL, '7a4d0001-0000-4000-8000-000000000004', 'active'),
  ('7a4d0002-0000-4000-8000-000000000008', 'Honda', 'CR-V', 'RS5', 'LFC2', 'Hybrid', 'Hybrid(petrol)', 'hybrid', 'hev', '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2026, 2, NULL, NULL, '7a4d0001-0000-4000-8000-000000000005', 'active'),
  ('7a4d0002-0000-4000-8000-000000000009', 'Honda', 'Civic', 'FL4', 'LFC', 'Hybrid', 'Hybrid(petrol)', 'hybrid', 'hev', '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2022, 7, NULL, NULL, '7a4d0001-0000-4000-8000-000000000006', 'active'),
  ('7a4d0002-0000-4000-8000-000000000010', 'Honda', 'Freed', 'GT1', 'L15D', 'Petrol', 'Petrol', 'gasoline', 'ice', '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2024, 6, NULL, NULL, '7a4d0001-0000-4000-8000-000000000007', 'active')
ON CONFLICT (id) DO UPDATE SET platform_id = excluded.platform_id, market = excluded.market, fuel_type = excluded.fuel_type, status = 'active';
INSERT INTO maintenance_manual (id, platform_id, market, make, model, powertrain, title, file_key, file_sha256, page_count, page_from, page_to, pages, status, doc_type) VALUES
  ('7a4d0003-0000-4000-8000-000000000001', '7a4d0001-0000-4000-8000-000000000001', 'JP', 'Honda', 'Fit', 'ice', 'TC Honda Fit owner''s manual', 'manuals/tc-honda-1.pdf', '7a4d17a4d17a4d17a4d17a4d17a4d17a4d17a4d17a4d17a4d17a4d17a4d17a4d', 300, 1, 300, '{1}', 'checked', 'owners_manual'),
  ('7a4d0003-0000-4000-8000-000000000002', '7a4d0001-0000-4000-8000-000000000001', 'JP', 'Honda', 'Fit', 'hev', 'TC Honda Fit hybrid owner''s manual', 'manuals/tc-honda-2.pdf', '7a4d27a4d27a4d27a4d27a4d27a4d27a4d27a4d27a4d27a4d27a4d27a4d27a4d', 300, 1, 300, '{1}', 'checked', 'owners_manual'),
  ('7a4d0003-0000-4000-8000-000000000003', '7a4d0001-0000-4000-8000-000000000002', 'JP', 'Honda', 'Vezel', 'ice', 'TC Honda Vezel owner''s manual', 'manuals/tc-honda-3.pdf', '7a4d37a4d37a4d37a4d37a4d37a4d37a4d37a4d37a4d37a4d37a4d37a4d37a4d', 300, 1, 300, '{1}', 'checked', 'owners_manual'),
  ('7a4d0003-0000-4000-8000-000000000004', '7a4d0001-0000-4000-8000-000000000003', 'JP', 'Honda', 'WR-V', 'ice', 'TC Honda WR-V owner''s manual', 'manuals/tc-honda-4.pdf', '7a4d47a4d47a4d47a4d47a4d47a4d47a4d47a4d47a4d47a4d47a4d47a4d47a4d', 300, 1, 300, '{1}', 'checked', 'owners_manual'),
  ('7a4d0003-0000-4000-8000-000000000005', '7a4d0001-0000-4000-8000-000000000004', 'JP', 'Honda', 'Stepwgn', 'ice', 'TC Honda Stepwgn owner''s manual', 'manuals/tc-honda-5.pdf', '7a4d57a4d57a4d57a4d57a4d57a4d57a4d57a4d57a4d57a4d57a4d57a4d57a4d', 300, 1, 300, '{1}', 'checked', 'owners_manual'),
  ('7a4d0003-0000-4000-8000-000000000006', '7a4d0001-0000-4000-8000-000000000005', 'JP', 'Honda', 'CR-V', 'hev', 'TC Honda CR-V hybrid owner''s manual', 'manuals/tc-honda-6.pdf', '7a4d67a4d67a4d67a4d67a4d67a4d67a4d67a4d67a4d67a4d67a4d67a4d67a4d', 300, 1, 300, '{1}', 'checked', 'owners_manual'),
  ('7a4d0003-0000-4000-8000-000000000007', '7a4d0001-0000-4000-8000-000000000006', 'JP', 'Honda', 'Civic', 'hev', 'TC Honda Civic hybrid owner''s manual', 'manuals/tc-honda-7.pdf', '7a4d77a4d77a4d77a4d77a4d77a4d77a4d77a4d77a4d77a4d77a4d77a4d77a4d', 300, 1, 300, '{1}', 'checked', 'owners_manual')
ON CONFLICT (id) DO UPDATE SET status = excluded.status, powertrain = excluded.powertrain;
INSERT INTO maintenance_manual_page_job (manual_id, page_no, status, finished_at)
SELECT id, 1, 'done', now() FROM maintenance_manual m WHERE id::text LIKE '7a4d0003%' AND NOT EXISTS (SELECT 1 FROM maintenance_manual_page_job j WHERE j.manual_id = m.id);
COMMIT;
