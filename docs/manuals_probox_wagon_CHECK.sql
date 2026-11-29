-- ============================================================================
-- BU-ENG-11 — read-only proof for docs/manuals_probox_wagon_LIVE_apply.sql
-- Live project csfllzzastacofsvcdsc. Nothing here writes: run it after the paste.
-- Each query says what it must show.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. The three Probox versions the books print, with the family they sit in.
--    Expect: NCP58G (2WD, 1NZ-FE, Station Wagon, JP, NCP58G family),
--            NCP59G (4WD, 1NZ-FE, Station Wagon, JP, NCP59G family),
--            NCP52V (2WD, 1NZ-FNE, CNG, Van, JP, NCP52V family),
--            all built 2002-07 to 2014-08, source manual, full model code empty.
-- ----------------------------------------------------------------------------
select p.code as family, p.label as family_label, c.make, c.model, c.chassis_code,
       c.engine_code, c.engine_displacement_l, c.fuel_type, c.drivetrain, c.body_type,
       c.production_start_year as sy, c.production_start_month as sm,
       c.production_end_year as ey, c.production_end_month as em,
       c.market, c.market_source, c.market_evidence, c.source, c.status,
       c.full_model_code, c.transmission, c.catalog_trim, c.trim_series
from public.vehicle_catalog c
join public.vehicle_platform p on p.id = c.platform_id
where c.id in ('c5ae52f0-92a3-4d69-bb63-f76d0599aa91',
               '26d13de4-f0a6-44f4-8fb0-3d6bd607c5de',
               '7b090982-338f-4191-922a-088badf4b6cb')
order by p.code;

-- ----------------------------------------------------------------------------
-- 2. The families: NCP58G now holds both badges, NCP59G and NCP52V are new.
--    Expect: NCP58G "NCP58G — Toyota Probox, Toyota Succeed" with 2 cars
--            (Toyota Probox + Toyota Succeed), NCP59G and NCP52V 1 car each.
-- ----------------------------------------------------------------------------
select p.code, p.label, p.maker, p.parent_id,
       (select count(*) from public.vehicle_catalog c where c.platform_id = p.id) as cars,
       (select string_agg(c.model || ' [' || c.chassis_code || ']', ' | ' order by c.model)
          from public.vehicle_catalog c where c.platform_id = p.id) as car_list
from public.vehicle_platform p
where p.code in ('NCP58G', 'NCP59G', 'NCP52V')
order by p.code;

-- ----------------------------------------------------------------------------
-- 3. Which books cover each new car now (the one gate, mm_manual_covers_car).
--    Expect: NCP58G 5 books (6284ffbc, a664f0ec, 1e2ea63b and the two 2014
--            books), NCP59G 5 books, NCP52V 4 books (the 2013 van book 1e2ea63b
--            still has only 1NZ-FE + 2NZ-FE recorded, so the engine gate keeps
--            it out of the CNG van even though its table prints 1NZ-FNE).
--    The 2014+ books cover them only because their run starts in 2014 with no
--    month, the same way they already cover the 2002-2014 vans today.
-- ----------------------------------------------------------------------------
select p.code as family, c.model, c.engine_code,
       (select count(*) from public.maintenance_manual b
         where public.mm_manual_covers_car(b.id, c.id) is null) as books_covering,
       (select array_to_string(array_agg(left(b.file_sha256, 8) order by left(b.file_sha256, 8)), ',')
          from public.maintenance_manual b
         where public.mm_manual_covers_car(b.id, c.id) is null) as book_shas
from public.vehicle_catalog c
join public.vehicle_platform p on p.id = c.platform_id
where c.id in ('c5ae52f0-92a3-4d69-bb63-f76d0599aa91',
               '26d13de4-f0a6-44f4-8fb0-3d6bd607c5de',
               '7b090982-338f-4191-922a-088badf4b6cb')
order by p.code;

-- ----------------------------------------------------------------------------
-- 4. The Succeed car is still refused by the Probox books, and holds no Probox
--    value. This is the rule doing its job, not a gap.
--    Expect: NCP58G Succeed JP, 0 Probox books, "it is another model",
--            0 spec rows of a Probox book on it.
-- ----------------------------------------------------------------------------
select c.make, c.model, c.chassis_code, c.market,
       (select count(*) from public.maintenance_manual b
         where public.mm_manual_covers_car(b.id, c.id) is null) as books_covering,
       public.mm_manual_covers_car('ceea101f-770c-4ae0-81ad-6b207e58f2fc'::uuid, c.id) as why_not,
       (select count(*) from public.maintenance_manual_spec_row r
          join public.maintenance_manual m on m.id = r.manual_id
         where lower(btrim(m.model)) = 'probox' and c.id = any (r.version_ids)) as probox_values_on_it
from public.vehicle_catalog c
where c.id = '3f2eb434-7782-4ab8-b774-658f5f9c586e';

-- ----------------------------------------------------------------------------
-- 5. The two books now record the CNG engine the 型式 table prints.
--    Expect: 6284ffbc and a664f0ec, JP, engines 1NZ-FE + 2NZ-FE + 1NZ-FNE.
-- ----------------------------------------------------------------------------
select left(m.file_sha256, 8) as book_sha, m.title, m.market, m.engine_codes,
       m.year_from, m.month_from, m.year_to, m.month_to, m.updated_at
from public.maintenance_manual m
where left(m.file_sha256, 8) in ('6284ffbc', 'a664f0ec')
order by book_sha;

-- ----------------------------------------------------------------------------
-- 6. What reached the new cars. Run AFTER Claude re-saved JP on the two books
--    (that re-tick places the waiting values).
--    Expect after the re-save: values on each new car; before it, 0.
--    The CNG van is the one that gains the most: the 15 CNG values that sat
--    on no car now tick it.
-- ----------------------------------------------------------------------------
select p.code as family, c.model,
       (select count(*) from public.maintenance_manual_spec_row r
         where c.id = any (r.version_ids)) as values_on_it,
       (select count(*) from public.maintenance_manual_spec_row r
         where c.id = any (r.version_ids) and r.status = 'draft') as waiting_on_it
from public.vehicle_catalog c
join public.vehicle_platform p on p.id = c.platform_id
where c.id in ('c5ae52f0-92a3-4d69-bb63-f76d0599aa91',
               '26d13de4-f0a6-44f4-8fb0-3d6bd607c5de',
               '7b090982-338f-4191-922a-088badf4b6cb')
order by p.code;

select left(m.file_sha256, 8) as book_sha,
       count(*) filter (where r.status = 'draft') as drafts,
       count(*) filter (where r.status = 'draft' and coalesce(cardinality(r.version_ids), 0) = 0) as still_on_no_car
from public.maintenance_manual m
join public.maintenance_manual_spec_row r on r.manual_id = m.id
where left(m.file_sha256, 8) in ('6284ffbc', 'a664f0ec')
group by 1 order by 1;

-- ----------------------------------------------------------------------------
-- 7. Verified counts before -> after. "before" is the live library just before
--    the paste (29 Nov 2026): verified 12 versions / 2 models / 207 approved
--    values, catalog_spec_value 11,531, 56 books, 2,681 cars, 1,210 families,
--    1,822 waiting values.
--    Expect: 12 / 2 / 207 and 11,531 unchanged (a car insert writes no value and
--            approves nothing); cars 2,684; families 1,212; drafts unchanged.
-- ----------------------------------------------------------------------------
with after_now as (
  select
    (select versions_verified from public.catalog_verification_summary()) as versions_verified,
    (select models_verified from public.catalog_verification_summary()) as models_verified,
    (select count(*) from public.maintenance_manual_spec_row where status = 'active') as active_values,
    (select count(*) from public.catalog_spec_value) as spec_values,
    (select count(*) from public.maintenance_manual) as books,
    (select count(*) from public.vehicle_catalog) as cars,
    (select count(*) from public.vehicle_platform) as families,
    (select count(*) from public.maintenance_manual_spec_row where status = 'draft') as drafts
)
select 'verified versions' as figure, 12 as before, a.versions_verified as after, a.versions_verified - 12 as delta from after_now a
union all select 'verified models', 2, a.models_verified, a.models_verified - 2 from after_now a
union all select 'approved values', 207, a.active_values, a.active_values - 207 from after_now a
union all select 'catalog_spec_value rows', 11531, a.spec_values, a.spec_values - 11531 from after_now a
union all select 'books', 56, a.books, a.books - 56 from after_now a
union all select 'cars', 2681, a.cars, a.cars - 2681 from after_now a
union all select 'families', 1210, a.families, a.families - 1210 from after_now a
union all select 'waiting values', 1822, a.drafts, a.drafts - 1822 from after_now a;

-- ----------------------------------------------------------------------------
-- 8. The audit log holds every added or changed row whole.
--    Expect: 9 rows — 3 bu_eng_11_car_add (before null), 2 bu_eng_11_family_add
--            (before null), 1 bu_eng_11_engine_family (1NZ-FNE, before null),
--            1 bu_eng_11_family_label, 2 bu_eng_11_book_engine.
-- ----------------------------------------------------------------------------
select l.at, l.action, l.table_name, l.row_id,
       (l.before is null) as added,
       (l.before ? 'chassis_code') as whole_old_car,
       (l.after ? 'chassis_code') as whole_new_car,
       (l.after ? 'label') as family_label,
       (l.after -> 'engine_codes') as book_engines,
       (l.after ->> 'market') as market
from public.dominion_audit_log l
where l.action like 'bu_eng_11_%'
order by l.action, l.row_id;

-- ----------------------------------------------------------------------------
-- 9. The three new cars were queued for the car-match worker by the insert
--    trigger. The worker is NOT live: these rows stay (attempts 0) until it ships.
--    Expect: 3 rows, 3 new cars, attempts 0.
-- ----------------------------------------------------------------------------
select p.code as family, c.model, q.queued_at, q.attempts, q.last_error
from public.maintenance_manual_car_match q
join public.vehicle_catalog c on c.id = q.vehicle_catalog_id
join public.vehicle_platform p on p.id = c.platform_id
where q.vehicle_catalog_id in ('c5ae52f0-92a3-4d69-bb63-f76d0599aa91',
                               '26d13de4-f0a6-44f4-8fb0-3d6bd607c5de',
                               '7b090982-338f-4191-922a-088badf4b6cb')
order by p.code;

-- ----------------------------------------------------------------------------
-- 10. Nothing broke elsewhere: no active or waiting value sits on a car its
--     book does not cover (the whole library).
--     Expect: 0 rows.
-- ----------------------------------------------------------------------------
select m.id as manual_id, left(m.file_sha256, 8) as book_sha, c.id as car_id,
       c.model as car_model, c.chassis_code, r.kind, r.key, r.status,
       public.mm_manual_covers_car(m.id, c.id) as why_not
from public.maintenance_manual_spec_row r
join public.maintenance_manual m on m.id = r.manual_id
cross join lateral unnest(r.version_ids) v(id)
join public.vehicle_catalog c on c.id = v.id
where r.status in ('draft', 'active')
  and public.mm_manual_covers_car(m.id, c.id) is not null
order by m.id, c.id;

-- ----------------------------------------------------------------------------
-- 11. The two books to re-save through the app (PATCH /maintenance-manuals/:id/market
--     with JP). That is the live way to run retickDrafts, because the car-match
--     worker is not live.
--     Expect: the two ids below.
-- ----------------------------------------------------------------------------
select left(m.file_sha256, 8) as book_sha, m.id as book_id, m.title, m.market, m.status,
       (select count(*) from public.maintenance_manual_spec_row r
         where r.manual_id = m.id and r.status = 'draft') as drafts
from public.maintenance_manual m
where left(m.file_sha256, 8) in ('6284ffbc', 'a664f0ec')
order by book_sha;
