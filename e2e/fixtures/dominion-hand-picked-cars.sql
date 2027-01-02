-- The Nissans and the Lexus for the "Choose the cars myself" checks. TEST COPY ONLY (made-up ids start with 7a5e).
-- Same versions, dates and fuels as the live catalogue. Safe to run again.
BEGIN;
DELETE FROM maintenance_task_templates WHERE manual_id IN (SELECT id FROM maintenance_manual WHERE make IN ('Nissan', 'Lexus') AND identified::text LIKE '%TC hand%');
DELETE FROM maintenance_manual WHERE make IN ('Nissan', 'Lexus') AND identified::text LIKE '%TC hand%';
INSERT INTO vehicle_platform (id, code, label, maker) VALUES
  ('7a5e0001-0000-4000-8000-000000000001', 'TC-NOTE-E12', 'Note E12', 'Nissan'),
  ('7a5e0001-0000-4000-8000-000000000002', 'TC-NOTE-HE12', 'Note e-POWER', 'Nissan'),
  ('7a5e0001-0000-4000-8000-000000000003', 'TC-NOTE-E13', 'Note E13', 'Nissan'),
  ('7a5e0001-0000-4000-8000-000000000004', 'TC-SERENA-C26', 'Serena C26', 'Nissan'),
  ('7a5e0001-0000-4000-8000-000000000005', 'TC-SERENA-C27', 'Serena C27', 'Nissan'),
  ('7a5e0001-0000-4000-8000-000000000006', 'TC-MURANO-Z51', 'Murano Z51', 'Nissan'),
  ('7a5e0001-0000-4000-8000-000000000007', 'TC-MURANO-Z52', 'Murano Z52', 'Nissan'),
  ('7a5e0001-0000-4000-8000-000000000008', 'TC-RX-20', 'RX', 'Lexus')
ON CONFLICT (id) DO NOTHING;
INSERT INTO vehicle_catalog (id, make, model, chassis_code, engine_code, engine_type, fuel_type, fuel_category, powertrain, engine_displacement_cc, drivetrain, transmission, body_type, vehicle_class, market, production_start_year, production_start_month, production_end_year, production_end_month, platform_id, status) VALUES
  ('7a5e0002-0000-4000-8000-000000000001', 'Nissan', 'Note', 'E12', 'HR12DE', 'Petrol', 'Petrol', 'gasoline', 'ice', 1198, '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2012, 9, 2020, 11, '7a5e0001-0000-4000-8000-000000000001', 'active'),
  ('7a5e0002-0000-4000-8000-000000000002', 'Nissan', 'Note', 'HE12', 'HR12DE-EM57', 'Hybrid', 'Hybrid(petrol)', 'hybrid', 'hev', 1198, '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2016, 11, 2020, 11, '7a5e0001-0000-4000-8000-000000000002', 'active'),
  ('7a5e0002-0000-4000-8000-000000000003', 'Nissan', 'Note', 'E13', 'HR12DE-EM47', 'Hybrid', 'Hybrid(petrol)', 'hybrid', 'hev', 1198, '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2020, 12, NULL, NULL, '7a5e0001-0000-4000-8000-000000000003', 'active'),
  ('7a5e0002-0000-4000-8000-000000000004', 'Nissan', 'Serena', 'C26', 'MR20DD', 'Petrol', 'Petrol', 'gasoline', 'ice', 1997, '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2010, 11, 2016, 7, '7a5e0001-0000-4000-8000-000000000004', 'active'),
  ('7a5e0002-0000-4000-8000-000000000005', 'Nissan', 'Serena', 'NC26', 'MR20DD', 'Petrol', 'Petrol', 'gasoline', 'ice', 1997, '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2010, 11, 2016, 7, '7a5e0001-0000-4000-8000-000000000004', 'active'),
  ('7a5e0002-0000-4000-8000-000000000006', 'Nissan', 'Serena', 'C27', 'MR20DD', 'Petrol', 'Petrol', 'gasoline', 'ice', 1997, '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2016, 8, 2019, 8, '7a5e0001-0000-4000-8000-000000000005', 'active'),
  ('7a5e0002-0000-4000-8000-000000000007', 'Nissan', 'Murano', 'TZ51', 'QR25DE', 'Petrol', 'Petrol', 'gasoline', 'ice', 2488, '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2010, 1, 2015, 3, '7a5e0001-0000-4000-8000-000000000006', 'active'),
  ('7a5e0002-0000-4000-8000-000000000008', 'Nissan', 'Murano', 'PNZ51', 'VQ35DE', 'Petrol', 'Petrol', 'gasoline', 'ice', 3498, '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2008, 9, 2015, 3, '7a5e0001-0000-4000-8000-000000000006', 'active'),
  ('7a5e0002-0000-4000-8000-000000000009', 'Nissan', 'Murano', 'Z52', 'QR25DE', 'Petrol', 'Petrol', 'gasoline', 'ice', 2488, '2WD', 'CVT', 'Hatchback', 'car', 'US', 2014, 1, 2024, 12, '7a5e0001-0000-4000-8000-000000000007', 'active'),
  ('7a5e0002-0000-4000-8000-000000000010', 'Lexus', 'RX', 'GYL20W', '2GR-FXS', 'Hybrid', 'Hybrid(petrol)', 'hybrid', 'hev', 3456, '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2015, 10, 2022, 11, '7a5e0001-0000-4000-8000-000000000008', 'active'),
  ('7a5e0002-0000-4000-8000-000000000011', 'Lexus', 'RX', 'AGL20W', '8AR-FTS', 'Petrol', 'Petrol', 'gasoline', 'ice', 1998, '2WD', 'CVT', 'Hatchback', 'car', 'JP', 2015, 10, 2022, 11, '7a5e0001-0000-4000-8000-000000000008', 'active')
ON CONFLICT (id) DO UPDATE SET platform_id = excluded.platform_id, market = excluded.market, fuel_type = excluded.fuel_type, status = 'active';
COMMIT;
