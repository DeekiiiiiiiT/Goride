-- ============================================================================
-- BU-ENG-10 — read-only proof for docs/manuals_extra_links_LIVE_apply.sql
-- Live project csfllzzastacofsvcdsc. Nothing here writes: run it after the paste.
-- Each query says what it must show.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Every extra family link in the library, and what it can fill now.
--    Expect:
--      12 HiAce books   -> TRH200V           1 car, covered (was "market not proven")
--       2 Probox books  -> NCP58G            1 car, still 0 covered ("it is another model")
--       3 Roomy books   -> M910-4WD-FAMILY   5 cars under the family, 1 covered each
--      and every other extra link (Probox -> NCP51V / NCP55V / NCP165V / NSP160V,
--      C-HR -> NGX50) still covered, as before.
-- ----------------------------------------------------------------------------
select left(m.file_sha256, 8) as book_sha, m.title, coalesce(m.market, '(none)') as book_market,
       pe.code as extra_family,
       (select count(*) from public.vehicle_platform p join public.vehicle_catalog c on c.platform_id = p.id
         where p.id = pe.id or p.parent_id = pe.id) as cars_under_family,
       (select count(*) from public.vehicle_platform p join public.vehicle_catalog c on c.platform_id = p.id
         where (p.id = pe.id or p.parent_id = pe.id)
           and lower(btrim(c.make)) = lower(btrim(m.make)) and lower(btrim(c.model)) = lower(btrim(m.model))) as same_model_cars,
       (select count(*) from public.vehicle_platform p join public.vehicle_catalog c on c.platform_id = p.id
         where (p.id = pe.id or p.parent_id = pe.id)
           and public.mm_manual_covers_car(m.id, c.id) is null) as covered_now
from public.maintenance_manual m
cross join lateral unnest(m.extra_platform_ids) e(id)
join public.vehicle_platform pe on pe.id = e.id
order by pe.code, book_sha;

-- ----------------------------------------------------------------------------
-- 2. The four cars: their market is now JP, proven by their books, with the
--    evidence written on the row.
--    Expect: TRH200V / GDH201V / KDH201V / NCP58G, all JP, market_source "manual",
--            market_evidence naming the 型式 line, market_set_at 29 Nov 2026.
-- ----------------------------------------------------------------------------
select p.code as family, c.make, c.model, c.engine_code, c.chassis_code,
       c.market, c.market_source, c.market_evidence, c.market_set_at
from public.vehicle_catalog c
join public.vehicle_platform p on p.id = c.platform_id
where c.id in ('37a5d48f-602a-464c-bf0b-a9ead06e4691','0a54abe5-9763-4f41-abbb-6a9f782724f0',
               'e1709502-f970-4a1d-a470-f49bd0d009f6','3f2eb434-7782-4ab8-b774-658f5f9c586e')
order by p.code;

-- ----------------------------------------------------------------------------
-- 3. What each market set changed: how many books can fill each car now.
--    Expect: TRH200V 12 books, GDH201V 6, KDH201V 6, NCP58G 0 (the model name).
-- ----------------------------------------------------------------------------
select p.code as family, c.make, c.model, c.engine_code, c.market,
       (select count(*) from public.maintenance_manual b
         where public.mm_manual_covers_car(b.id, c.id) is null) as books_covering,
       (select array_to_string(array_agg(distinct left(b.file_sha256, 8) order by left(b.file_sha256, 8)), ',')
          from public.maintenance_manual b
         where public.mm_manual_covers_car(b.id, c.id) is null) as book_shas,
       v.status, v.coverage ->> 'have' as figures_have, v.coverage ->> 'need' as figures_need
from public.vehicle_catalog c
join public.vehicle_platform p on p.id = c.platform_id
join lateral public.catalog_verification(array[c.id]) v on true
where c.id in ('37a5d48f-602a-464c-bf0b-a9ead06e4691','0a54abe5-9763-4f41-abbb-6a9f782724f0',
               'e1709502-f970-4a1d-a470-f49bd0d009f6','3f2eb434-7782-4ab8-b774-658f5f9c586e')
order by p.code;

-- ----------------------------------------------------------------------------
-- 4. Verified counts before -> after. "before" is the live library on 29 Nov 2026
--    after BU-ENG-09 was pasted; "after" is computed now.
--    Expect: nothing moves — verified versions 12, models 2, approved values 207,
--            catalog_spec_value 11,531, books 45, and the four cars still
--            unverified 0 of 9 (a market alone writes no value and approves nothing).
-- ----------------------------------------------------------------------------
with after_now as (
  select
    (select count(*) from public.vehicle_catalog c
       join lateral public.catalog_verification(array[c.id]) v on true
       where v.status = 'verified') as versions_verified,
    (select models_verified from public.catalog_verification_summary()) as models_verified,
    (select count(*) from public.maintenance_manual_spec_row where status = 'active') as active_values,
    (select count(*) from public.catalog_spec_value) as spec_values,
    (select count(*) from public.maintenance_manual) as books,
    (select count(*) from public.maintenance_manual_spec_row where status = 'draft') as draft_values
)
select 'verified versions' as figure, 12 as before, a.versions_verified as after, a.versions_verified - 12 as delta from after_now a
union all select 'verified models', 2, a.models_verified, a.models_verified - 2 from after_now a
union all select 'approved values', 207, a.active_values, a.active_values - 207 from after_now a
union all select 'catalog_spec_value rows', 11531, a.spec_values, a.spec_values - 11531 from after_now a
union all select 'books', 45, a.books, a.books - 45 from after_now a
union all select 'waiting values', 1539, a.draft_values, a.draft_values - 1539 from after_now a;

-- ----------------------------------------------------------------------------
-- 5. The audit log holds every changed row whole (old row and new row).
--    Expect: 4 rows with action bu_eng_10_market_set, one per car, before.market
--            null, after.market JP and after.market_source manual.
-- ----------------------------------------------------------------------------
select l.at, l.row_id as car_id, l.before ->> 'market' as market_before,
       l.after ->> 'market' as market_after, l.after ->> 'market_source' as source_after,
       l.after ->> 'market_evidence' as evidence,
       (l.before ? 'chassis_code') as whole_old_row,
       (l.after ? 'chassis_code') as whole_new_row
from public.dominion_audit_log l
where l.action = 'bu_eng_10_market_set'
order by l.row_id;

-- ----------------------------------------------------------------------------
-- 6. The three HiAce cars were queued for the car-match worker by the market
--    change (the trigger does it); the Succeed car is not queued (no Succeed book).
--    Expect: TRH200V / GDH201V / KDH201V queued, NCP58G absent.
-- ----------------------------------------------------------------------------
select p.code as family, c.model, q.queued_at, q.attempts
from public.maintenance_manual_car_match q
join public.vehicle_catalog c on c.id = q.vehicle_catalog_id
join public.vehicle_platform p on p.id = c.platform_id
where q.vehicle_catalog_id in ('37a5d48f-602a-464c-bf0b-a9ead06e4691','0a54abe5-9763-4f41-abbb-6a9f782724f0',
                               'e1709502-f970-4a1d-a470-f49bd0d009f6','3f2eb434-7782-4ab8-b774-658f5f9c586e')
order by p.code;

-- ----------------------------------------------------------------------------
-- 7. The waiting values that would now reach each car: they are placed on the
--    check screens by the car-match run, never approved here.
--    Expect: TRH200V 756, GDH201V 401, KDH201V 355, NCP58G 0 (counted per book,
--            so one waiting row can be counted on more than one car).
-- ----------------------------------------------------------------------------
select p.code as family, c.model, c.engine_code,
       (select count(*) from public.maintenance_manual_spec_row r
         join public.maintenance_manual m on m.id = r.manual_id
        where r.status = 'draft'
          and lower(btrim(m.make)) = lower(btrim(c.make)) and lower(btrim(m.model)) = lower(btrim(c.model))
          and (m.year_from is null or (coalesce(c.production_start_year,0)*12 + coalesce(c.production_start_month,1) <= coalesce(m.year_to,9999)*12 + coalesce(m.month_to,12)
               and coalesce(c.production_end_year,9999)*12 + coalesce(c.production_end_month,12) >= m.year_from*12 + coalesce(m.month_from,1)))
          and (coalesce(cardinality(m.engine_codes),0) = 0 or exists (select 1 from unnest(m.engine_codes) e
                where regexp_replace(lower(e),'[^a-z0-9]','','g') = regexp_replace(lower(coalesce(c.engine_code,'')),'[^a-z0-9]','','g')))
       ) as waiting_values_in_reach
from public.vehicle_catalog c
join public.vehicle_platform p on p.id = c.platform_id
where c.id in ('37a5d48f-602a-464c-bf0b-a9ead06e4691','0a54abe5-9763-4f41-abbb-6a9f782724f0',
               'e1709502-f970-4a1d-a470-f49bd0d009f6','3f2eb434-7782-4ab8-b774-658f5f9c586e')
order by p.code;

-- ----------------------------------------------------------------------------
-- 8. The links left exactly as they were, with why.
--    Expect: the 3 Roomy -> M910 links, and the M910 family still holding its
--            three children (M910A x3 cars, M910F, M910S). Nothing removed.
-- ----------------------------------------------------------------------------
select pe.code as family, pe.label, pe.maker,
       (select count(*) from public.vehicle_platform ch where ch.parent_id = pe.id) as children,
       (select count(*) from public.vehicle_platform ch join public.vehicle_catalog c on c.platform_id = ch.id
         where ch.parent_id = pe.id) as cars_under_children,
       (select count(*) from public.maintenance_manual m where pe.id = any (m.extra_platform_ids)) as books_linked
from public.vehicle_platform pe
where pe.code = 'M910-4WD-FAMILY';

-- ----------------------------------------------------------------------------
-- 9. The two links that stay blocked, and why — the one code gap, not a data gap.
--    Expect: Probox 2010 + 2012 on NCP58G, car market JP, and
--            mm_manual_covers_car = "it is another model" (Probox vs Succeed).
-- ----------------------------------------------------------------------------
select left(m.file_sha256, 8) as book_sha, m.title, pe.code as extra_family,
       c.make, c.model as car_model, coalesce(c.market, '(no market)') as car_market,
       public.mm_manual_covers_car(m.id, c.id) as why_not
from public.maintenance_manual m
cross join lateral unnest(m.extra_platform_ids) e(id)
join public.vehicle_platform pe on pe.id = e.id
join public.vehicle_catalog c on c.platform_id = pe.id
where pe.code = 'NCP58G'
order by book_sha;

-- ----------------------------------------------------------------------------
-- 10. Left for the owner (no book proves them): the Tank / Justy / Thor cars are
--     still on "no market", and no book of their make + model exists.
--     Expect: 6 cars, all no market, every one 0 books.
-- ----------------------------------------------------------------------------
select p.code as family, c.make, c.model, coalesce(c.market, '(no market)') as market,
       (select count(*) from public.maintenance_manual b
         where lower(btrim(b.make)) = lower(btrim(c.make)) and lower(btrim(b.model)) = lower(btrim(c.model))) as books_of_this_model
from public.vehicle_catalog c
join public.vehicle_platform p on p.id = c.platform_id
where coalesce(nullif(btrim(c.market), ''), '') = ''
  and c.model in ('Tank', 'Justy', 'Thor')
order by p.code;

-- ----------------------------------------------------------------------------
-- 11. Every book that fills no car today (should be none of the 14 this fix
--     touches; the 2018 US C-HR book still fills none, which is correct).
--     Expect: only the US C-HR book.
-- ----------------------------------------------------------------------------
select left(m.file_sha256, 8) as book_sha, m.title, m.status
from public.maintenance_manual m
where not exists (select 1 from public.vehicle_catalog c where public.mm_manual_covers_car(m.id, c.id) is null)
order by m.title;
