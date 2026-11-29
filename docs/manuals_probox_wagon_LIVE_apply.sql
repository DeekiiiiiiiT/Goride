-- ============================================================================
-- BU-ENG-11 — the Probox wagon (NCP58G / NCP59G) and the CNG van (NCP52V)
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the
-- Supabase SQL editor, once.
--
-- One transaction. A DATA FIX, not a migration: no file under supabase/migrations
-- and NO schema_migrations line (per CLAUDE.md a data fix is not logged there).
--
-- THE PROBLEM. The two Japanese Probox Van & Wagon books (6284ffbc 2010,
-- a664f0ec 2012) print, in their own 車両仕様 table:
--   名称 プロボックス / ワゴン: NCP58G (FF) and NCP59G (4WD), both 1NZ-FE 1.5 petrol
--                                / バン: NCP50V, NCP51V, NCP52V (1NZ-FNE 1.5 CNG, FF), NCP55V
--   (2010 book: PDF p.333 = printed p.331; 2012 book: PDF p.353 = printed p.351)
-- The catalogue has NCP58G only as a Toyota *Succeed* car (csv_import), and no
-- NCP59G and no NCP52V at all. mm_manual_covers_car() refuses the Succeed car
-- with "it is another model" (the book says Probox, the car says Succeed), which
-- is RIGHT: the Probox Wagon and the Succeed Wagon are badge twins (Toyota sold
-- both, e.g. プロボックスワゴン NCP58G at toyota.jp and サクシードワゴン NCP58G),
-- and a Probox book must never fill a Succeed. What was missing is the Probox
-- side of the catalogue.
--
-- So this paste adds the three Probox versions the books print, in the same
-- families and columns the catalogue's own Probox rows use:
--   NCP58G  Probox wagon 1.5 FF  (1NZ-FE)  -> the existing NCP58G family (shared with Succeed)
--   NCP59G  Probox wagon 1.5 4WD (1NZ-FE)  -> a new NCP59G family
--   NCP52V  Probox CNG van 1.5 FF (1NZ-FNE) -> a new NCP52V family
-- Engine, drive and body come from the books' 型式 table; the dates come from
-- the catalogue's sister rows NCP50V / NCP51V / NCP55V (2002-07 -> 2014-08, the
-- same generation); the market is JP with the 型式 evidence written on each row.
--
-- It also records the third engine both books print: 1NZ-FNE (1.5L CNG). Without
-- it the engine gate refuses the CNG van ("the book is for the 1NZ-FE, 2NZ-FE,
-- and this car has 1NZ-FNE"), so the 15 CNG values that sit on no car today
-- would still reach nothing.
--
-- It does NOT touch the Succeed car, does NOT approve anything and moves no
-- value. The car-match worker is not live: after the paste the two books must
-- be re-saved through the app (PATCH /maintenance-manuals/:id/market, JP) so
-- retickDrafts places their waiting values - see the last report line.
--
-- What the paste does:
--   1. refuses to run unless the library is in the shape this fix was written for
--      (and stops a second run);
--   2. adds 2 model families, 3 Probox versions and the app's own parts links
--      (apply_vehicle_catalog_links), and relabels the NCP58G family;
--   3. records 1NZ-FNE on both books;
--   4. keeps every added or changed row whole in dominion_audit_log;
--   5. prints a short report.
--
-- Read docs/manuals-bulk-upload-audit.md §0 BU-ENG-11 for the evidence.
-- Run docs/manuals_probox_wagon_CHECK.sql afterwards to prove it.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Part 0 — what we expect to find. If the library is not in this shape, stop
-- with a plain error and change nothing (this is also the second-run guard).
-- ----------------------------------------------------------------------------
do $$
declare
  v_owner   constant uuid := '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823';
  v_books   constant uuid[] := array['ceea101f-770c-4ae0-81ad-6b207e58f2fc',  -- 6284ffbc, 2010
                                     '460cb62e-ea7f-45c2-938e-947b282db4a3']; -- a664f0ec, 2012
  v_fam50   constant uuid := '69ebee57-808f-4533-a97b-e9759f4e4c08';          -- NCP50V
  v_fam58   constant uuid := '1c997933-b205-4d3a-ba8c-46a71b1f111b';          -- NCP58G
  v_fam59   constant uuid := '5c66996c-59de-45ce-9df5-21c492eb88e9';          -- NCP59G (new)
  v_fam52   constant uuid := '23ea79de-890d-4266-8ed0-c04214ca54d2';          -- NCP52V (new)
  v_cars    constant uuid[] := array['c5ae52f0-92a3-4d69-bb63-f76d0599aa91',  -- NCP58G
                                     '26d13de4-f0a6-44f4-8fb0-3d6bd607c5de',  -- NCP59G
                                     '7b090982-338f-4191-922a-088badf4b6cb']; -- NCP52V
  v_succeed constant uuid := '3f2eb434-7782-4ab8-b774-658f5f9c586e';          -- Succeed NCP58G
  v_n integer;
begin
  -- 1. the fix has not run yet: no Probox NCP58G / NCP59G / NCP52V row anywhere
  select count(*) into v_n
  from public.vehicle_catalog
  where id = any (v_cars)
     or (lower(btrim(make)) = 'toyota' and lower(btrim(model)) = 'probox'
         and upper(btrim(coalesce(chassis_code, ''))) in ('NCP58G', 'NCP59G', 'NCP52V'));
  if v_n <> 0 then
    raise exception 'The Probox wagon / CNG rows already exist (% found) - this paste looks already applied. Nothing changed.', v_n;
  end if;

  select count(*) into v_n
  from public.vehicle_platform
  where id in (v_fam59, v_fam52)
     or (lower(btrim(maker)) = 'toyota' and upper(btrim(code)) in ('NCP59G', 'NCP52V'));
  if v_n <> 0 then
    raise exception 'An NCP59G or NCP52V family already exists (% found) - this paste looks already applied. Nothing changed.', v_n;
  end if;

  -- 2. the two books: the Japanese Probox Van & Wagon books, engines 1NZ-FE + 2NZ-FE
  --    (1NZ-FNE not answered yet), the NCP58G family already linked
  select count(*) into v_n
  from public.maintenance_manual
  where id = any (v_books)
    and make = 'Toyota'
    and model = 'Probox'
    and market = 'JP'
    and year_from in (2010, 2012)
    and cardinality(engine_codes) = 2
    and '1NZ-FE' = any (engine_codes)
    and '2NZ-FE' = any (engine_codes)
    and not ('1NZ-FNE' = any (engine_codes))
    and platform_id = v_fam50
    and v_fam58 = any (extra_platform_ids);
  if v_n <> 2 then
    raise exception 'Expected the 2010 and 2012 Japanese Probox Van & Wagon books (Toyota Probox, JP, 1NZ-FE + 2NZ-FE, NCP58G linked); found %. Nothing changed.', v_n;
  end if;

  -- 3. the three sister van rows are the date source written on the new rows
  select count(*) into v_n
  from public.vehicle_catalog
  where make = 'Toyota' and model = 'Probox'
    and chassis_code in ('NCP50V', 'NCP51V', 'NCP55V')
    and production_start_year = 2002 and production_start_month = 7
    and production_end_year = 2014 and production_end_month = 8
    and market = 'JP';
  if v_n <> 3 then
    raise exception 'Expected the three 1st-gen Probox van rows (2002-07 to 2014-08, JP); found %. Nothing changed.', v_n;
  end if;

  -- 4. the Succeed NCP58G car is untouched and is the only NCP58G car today
  select count(*) into v_n
  from public.vehicle_catalog
  where id = v_succeed and make = 'Toyota' and model = 'Succeed'
    and chassis_code = 'NCP58G' and platform_id = v_fam58 and market = 'JP';
  if v_n <> 1 then
    raise exception 'The Toyota Succeed NCP58G car is not as this fix was written for (JP, in the NCP58G family). Nothing changed.';
  end if;
  select count(*) into v_n
  from public.vehicle_catalog
  where upper(btrim(coalesce(chassis_code, ''))) = 'NCP58G';
  if v_n <> 1 then
    raise exception 'Expected exactly one NCP58G car before this fix; found %. Nothing changed.', v_n;
  end if;

  -- 5. no Probox book already holds a value on a Succeed car
  select count(*) into v_n
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  join public.vehicle_catalog c on c.id = any (r.version_ids)
  where lower(btrim(m.model)) = 'probox' and lower(btrim(c.model)) = 'succeed';
  if v_n <> 0 then
    raise exception '% Probox value(s) already sit on a Succeed car. Nothing changed.', v_n;
  end if;

  -- 6. the NCP58G family exists and is Toyota's
  select count(*) into v_n
  from public.vehicle_platform
  where id = v_fam58 and maker = 'Toyota' and code = 'NCP58G';
  if v_n <> 1 then
    raise exception 'The NCP58G family is not as this fix was written for. Nothing changed.';
  end if;

  raise notice 'BU-ENG-11 guard OK: 2 books, 3 sister vans, Succeed NCP58G untouched, no Probox value on a Succeed';
end $$;

-- ----------------------------------------------------------------------------
-- Part 1 — the two new model families (NCP59G and NCP52V)
-- Same shape as NCP50V / NCP51V / NCP55V: one family per chassis code.
-- ----------------------------------------------------------------------------
insert into public.vehicle_platform (id, code, label, maker)
values ('5c66996c-59de-45ce-9df5-21c492eb88e9', 'NCP59G', 'NCP59G — Toyota Probox', 'Toyota'),
       ('23ea79de-890d-4266-8ed0-c04214ca54d2', 'NCP52V', 'NCP52V — Toyota Probox', 'Toyota');

insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
       'bu_eng_11_family_add',
       'vehicle_platform',
       p.id::text,
       null,
       to_jsonb(p)
from public.vehicle_platform p
where p.id in ('5c66996c-59de-45ce-9df5-21c492eb88e9', '23ea79de-890d-4266-8ed0-c04214ca54d2');

-- ----------------------------------------------------------------------------
-- Part 2 — the three Probox versions the books print
-- Engine / drive / body from the books' 型式 table; dates from the sister rows;
-- market JP with the printed 型式 line as evidence (no full model code is
-- printed, so market_source is "manual", not "jp_type_code").
-- left empty on purpose: transmission and full model code (the book prints
-- neither), and trim / grade (catalogue labels, not matching data).
-- ----------------------------------------------------------------------------
insert into public.vehicle_catalog (
  id, make, model, vehicle_class, body_type, chassis_code, generation, generation_code,
  engine_code, engine_displacement_l, fuel_type, fuel_category, drivetrain,
  production_start_year, production_start_month, production_end_year, production_end_month,
  market, market_source, market_evidence, market_set_by, market_set_at,
  platform_id, source, status, created_by, updated_by
) values
  ('c5ae52f0-92a3-4d69-bb63-f76d0599aa91', 'Toyota', 'Probox', 'car', 'Station Wagon', 'NCP58G', '1st Gen', 'NCP58G',
   '1NZ-FE', 1.5, 'Petrol', 'Gas', '2WD',
   2002, 7, 2014, 8,
   'JP', 'manual',
   '型式 NCP58G — ワゴン, FF, 1NZ-FE (1.5L petrol) — printed in the JP Probox Van & Wagon books 6284ffbc (2010 p.331) and a664f0ec (2012 p.351)',
   '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid, now(),
   '1c997933-b205-4d3a-ba8c-46a71b1f111b', 'manual', 'active',
   '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid, '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid),
  ('26d13de4-f0a6-44f4-8fb0-3d6bd607c5de', 'Toyota', 'Probox', 'car', 'Station Wagon', 'NCP59G', '1st Gen', 'NCP59G',
   '1NZ-FE', 1.5, 'Petrol', 'Gas', '4WD',
   2002, 7, 2014, 8,
   'JP', 'manual',
   '型式 NCP59G — ワゴン, 4WD, 1NZ-FE (1.5L petrol) — printed in the JP Probox Van & Wagon books 6284ffbc (2010 p.331) and a664f0ec (2012 p.351)',
   '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid, now(),
   '5c66996c-59de-45ce-9df5-21c492eb88e9', 'manual', 'active',
   '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid, '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid),
  ('7b090982-338f-4191-922a-088badf4b6cb', 'Toyota', 'Probox', 'car', 'Van', 'NCP52V', '1st Gen', 'NCP52V',
   '1NZ-FNE', 1.5, 'CNG', 'CNG', '2WD',
   2002, 7, 2014, 8,
   'JP', 'manual',
   '型式 NCP52V — バン, FF, 1NZ-FNE (1.5L CNG) — printed in the JP Probox Van & Wagon books 6284ffbc (2010 p.331) and a664f0ec (2012 p.351)',
   '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid, now(),
   '23ea79de-890d-4266-8ed0-c04214ca54d2', 'manual', 'active',
   '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid, '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid);

insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
       'bu_eng_11_car_add',
       'vehicle_catalog',
       c.id::text,
       null,
       to_jsonb(c)
from public.vehicle_catalog c
where c.id in ('c5ae52f0-92a3-4d69-bb63-f76d0599aa91', '26d13de4-f0a6-44f4-8fb0-3d6bd607c5de', '7b090982-338f-4191-922a-088badf4b6cb');

-- ----------------------------------------------------------------------------
-- Part 3 — the parts / engine links, exactly as the Add vehicle form does it
-- (POST /admin/vehicle-catalog calls apply_vehicle_catalog_links for the new id).
-- 1NZ-FNE is not in engine_family yet; the function adds it, and that row is
-- kept whole in the audit log too.
-- ----------------------------------------------------------------------------
create temp table bu11_state (
  engine_family_was_new boolean not null
) on commit drop;

insert into bu11_state (engine_family_was_new)
select not exists (select 1 from public.engine_family where upper(btrim(code)) = '1NZ-FNE');

do $$
begin
  perform public.apply_vehicle_catalog_links('c5ae52f0-92a3-4d69-bb63-f76d0599aa91'::uuid);
  perform public.apply_vehicle_catalog_links('26d13de4-f0a6-44f4-8fb0-3d6bd607c5de'::uuid);
  perform public.apply_vehicle_catalog_links('7b090982-338f-4191-922a-088badf4b6cb'::uuid);
end $$;

insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
       'bu_eng_11_engine_family',
       'engine_family',
       ef.id::text,
       null,
       to_jsonb(ef)
from public.engine_family ef
where ef.code = '1NZ-FNE'
  and (select engine_family_was_new from bu11_state);

-- ----------------------------------------------------------------------------
-- Part 4 — the NCP58G family now holds both badges (like NCP51V / NCP160V)
-- ----------------------------------------------------------------------------
insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
       'bu_eng_11_family_label',
       'vehicle_platform',
       p.id::text,
       to_jsonb(p),
       to_jsonb(p) || jsonb_build_object('label', 'NCP58G — Toyota Probox, Toyota Succeed')
from public.vehicle_platform p
where p.id = '1c997933-b205-4d3a-ba8c-46a71b1f111b';

update public.vehicle_platform
set label = 'NCP58G — Toyota Probox, Toyota Succeed'
where id = '1c997933-b205-4d3a-ba8c-46a71b1f111b';

-- ----------------------------------------------------------------------------
-- Part 5 — both books also print 1NZ-FNE (1.5L CNG); without it the engine gate
-- refuses the CNG van and its 15 values stay on no car.
-- ----------------------------------------------------------------------------
insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
       'bu_eng_11_book_engine',
       'maintenance_manual',
       m.id::text,
       to_jsonb(m),
       to_jsonb(m) || jsonb_build_object(
         'engine_codes', array['1NZ-FE', '2NZ-FE', '1NZ-FNE'],
         'updated_at', now())
from public.maintenance_manual m
where m.id in ('ceea101f-770c-4ae0-81ad-6b207e58f2fc', '460cb62e-ea7f-45c2-938e-947b282db4a3');

update public.maintenance_manual
set engine_codes = array['1NZ-FE', '2NZ-FE', '1NZ-FNE'],
    updated_at = now()
where id in ('ceea101f-770c-4ae0-81ad-6b207e58f2fc', '460cb62e-ea7f-45c2-938e-947b282db4a3');

-- ----------------------------------------------------------------------------
-- Part 6 — the report the editor shows
-- ----------------------------------------------------------------------------
with new_cars as (
  select c.id, p.code as family, c.engine_code, c.drivetrain, c.body_type,
         c.production_start_year as sy, c.production_start_month as sm,
         c.production_end_year as ey, c.production_end_month as em
  from public.vehicle_catalog c
  join public.vehicle_platform p on p.id = c.platform_id
  where c.id in ('c5ae52f0-92a3-4d69-bb63-f76d0599aa91',
                 '26d13de4-f0a6-44f4-8fb0-3d6bd607c5de',
                 '7b090982-338f-4191-922a-088badf4b6cb')
),
coverage as (
  select p.code as family,
         (select count(*) from public.maintenance_manual b
           where public.mm_manual_covers_car(b.id, c.id) is null) as books
  from public.vehicle_catalog c
  join public.vehicle_platform p on p.id = c.platform_id
  where c.id in ('c5ae52f0-92a3-4d69-bb63-f76d0599aa91',
                 '26d13de4-f0a6-44f4-8fb0-3d6bd607c5de',
                 '7b090982-338f-4191-922a-088badf4b6cb')
)
select 'new Probox versions' as part,
       string_agg(family || ' · ' || engine_code || ' · ' || drivetrain || ' · ' || body_type
                  || ' · built ' || sy || '-' || sm || ' to ' || ey || '-' || em, '  |  ' order by family) as value
from new_cars
union all select 'families', '2 added (NCP59G, NCP52V); NCP58G now holds Probox + Succeed'
union all select 'books covering each new version',
       (select string_agg(family || ' = ' || books || ' books', '  |  ' order by family) from coverage)
union all select 'Succeed NCP58G covered by a Probox book',
       (select count(*)::text from public.maintenance_manual b
         where public.mm_manual_covers_car(b.id, '3f2eb434-7782-4ab8-b774-658f5f9c586e'::uuid) is null)
       || ' (still "it is another model": a Succeed keeps waiting for a Succeed book)'
union all select 'CNG values that had no car',
       (select (count(*))::text from public.maintenance_manual_spec_row r
          join public.maintenance_manual m on m.id = r.manual_id
         where left(m.file_sha256, 8) in ('6284ffbc', 'a664f0ec')
           and r.status = 'draft' and coalesce(cardinality(r.version_ids), 0) = 0
           and (r.applies_to ilike '%1NZ-FNE%' or r.applies_to ilike '%CNG%'))
       || ' (the CNG van they were waiting for now exists)'
union all select 'verified versions / models / approved values',
       (select versions_verified::text from public.catalog_verification_summary()) || ' / ' ||
       (select models_verified::text from public.catalog_verification_summary()) || ' / ' ||
       (select count(*)::text from public.maintenance_manual_spec_row where status = 'active')
union all select 'audit rows written by this fix',
       (select count(*)::text from public.dominion_audit_log
         where action in ('bu_eng_11_family_add', 'bu_eng_11_car_add', 'bu_eng_11_engine_family',
                          'bu_eng_11_family_label', 'bu_eng_11_book_engine'))
union all select 'queued for the car-match worker (not live yet)',
       (select count(*)::text from public.maintenance_manual_car_match
         where vehicle_catalog_id in ('c5ae52f0-92a3-4d69-bb63-f76d0599aa91',
                                      '26d13de4-f0a6-44f4-8fb0-3d6bd607c5de',
                                      '7b090982-338f-4191-922a-088badf4b6cb'))
union all select 'next step (Claude)',
       're-save JP on the two books through the app: 6284ffbc = ceea101f-770c-4ae0-81ad-6b207e58f2fc, a664f0ec = 460cb62e-ea7f-45c2-938e-947b282db4a3';

commit;
