-- Step 8 re-check S8-02 (5 Dec): the Fit car added from the 459 / 463-page Honda Fit books (2022 facelift, 1.5 petrol)
-- had only its size (1,496 cc) and powertrain, so every value of both books waited on "which engine". The books print
-- 排気量 1,496 cm3 and unleaded regular petrol but no engine code (Honda books never do). Filled from Carsensor's
-- catalogue for the Fit 1.5 RS built Oct 2022 onward: type 5BA-GS4, engine L15Z, 118 ps, 142 Nm, CVT. Fuel tank 40 L
-- is the book's own figure. Only this one car; only while its engine code is still empty.
update public.vehicle_catalog
set engine_code = 'L15Z',
    engine_family_id = '5ab32504-66fa-4cbc-9b6c-72825f01a277',
    engine_configuration = 'Inline-4',
    production_start_year = 2022,
    production_start_month = 10,
    market = 'JP',
    market_source = 'jp_type_code',
    market_evidence = '5BA- on the model code (5BA-GS4)',
    market_set_at = now(),
    emissions_prefix = '5BA',
    chassis_code = 'GS4',
    generation = '4th Gen',
    horsepower = 118,
    torque = 142,
    transmission = 'CVT',
    fuel_category = 'Gas',
    fuel_tank_capacity = 40,
    description = 'L15Z · CVT'
where id = '5a7b0680-98b4-4459-9190-72a78733ba50'
  and engine_code is null;
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261205005634', 'mm_step8_fit_2022_l15z') ON CONFLICT (version) DO NOTHING;
