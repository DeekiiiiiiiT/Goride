-- Step 8 S8-04 (5 Dec): the 2022+ Fit L15Z car (S8-02) had no drivetrain, so the 2022+ books' 2WD figures found no car.
-- Its type 5BA-GS4 is the FF car (Carsensor, Fit 1.5 RS Oct 2022 onward). The 4WD car's type is not known, so no 4WD
-- car is added. Only this car; only while its drivetrain is still empty.
update public.vehicle_catalog
set drivetrain = '2WD',
    description = 'L15Z · CVT · 2WD'
where id = '5a7b0680-98b4-4459-9190-72a78733ba50'
  and drivetrain is null;
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261205011538', 'mm_step8_fit_2022_2wd') ON CONFLICT (version) DO NOTHING;
