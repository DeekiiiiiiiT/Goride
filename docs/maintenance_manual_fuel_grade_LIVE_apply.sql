-- The owner's manual reader names a car's fuel "fuel_grade" ("Regular unleaded", "Unleaded petrol, RON 95 or higher"),
-- but the spec list had no such field, so approving it broke catalog_spec_value_spec_key_fkey. "Approve all" on the
-- Roomy 2021 book wrote 27 of 28 and quietly left the fuel (28 Nov 2026); every fuel grade in the C-HR and both Roomy
-- books would have failed the same way. Oil, coolant and fuel tank are catalogue columns and were never affected.

INSERT INTO public.spec_key (key, label, value_type, unit)
VALUES ('fuel_grade', 'Fuel grade', 'text', NULL)
ON CONFLICT (key) DO NOTHING;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261128182818', 'mm_fuel_grade_spec_key') ON CONFLICT (version) DO NOTHING;
