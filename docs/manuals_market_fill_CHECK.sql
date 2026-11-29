-- ============================================================================
-- BU-ENG-19 — read-only proof for docs/manuals_market_fill_LIVE_apply.sql
-- Live project csfllzzastacofsvcdsc. Nothing here writes: run it after the paste
-- (and after the car-match worker has had its minute).
-- Each query says what it must show.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. The eight cars: market JP, source manual, evidence on the row, who/when.
--    Expect: Tank M900A/M910A, Justy M900F/M910F, Thor M900S/M910S,
--            Succeed NCP51V/NCP160V - all JP / manual / 29 Nov 2026 / owner id.
-- ----------------------------------------------------------------------------
select p.code as family, c.make, c.model, c.chassis_code, c.market,
       c.market_source, c.market_set_by, c.market_set_at, c.market_evidence
from public.vehicle_catalog c
join public.vehicle_platform p on p.id = c.platform_id
where c.id in ('a72af492-48f6-420f-92b3-69452f01c186','05d10289-3147-4092-9497-dabb039a08ed',
               '0c9cc8e9-d65f-4672-b554-ff4f06c800b9','5b6e5880-1e2a-4add-82ef-507f143f2165',
               '771cb0f3-0842-45e1-9b1b-c6ba3988a59b','28866865-dad3-4956-9b29-ca814768ca0c',
               'ef73313c-94ef-4ff8-9a93-357ee12e063e','d411c7b1-8d92-429d-b1c4-38cba2f3ac14')
order by p.code;

-- ----------------------------------------------------------------------------
-- 2. The audit log holds every changed row whole.
--    Expect: 8 rows, action bu_eng_19_market_set, before.market null,
--            after.market JP / after.market_source manual, both rows whole
--            (chassis_code present on both).
-- ----------------------------------------------------------------------------
select l.at, l.row_id as car_id, l.before ->> 'market' as market_before,
       l.after ->> 'market' as market_after,
       l.after ->> 'market_source' as source_after,
       l.after ->> 'market_evidence' as evidence,
       (l.before ? 'chassis_code') as whole_old_row,
       (l.after ? 'chassis_code') as whole_new_row
from public.dominion_audit_log l
where l.action = 'bu_eng_19_market_set'
order by l.row_id;

-- ----------------------------------------------------------------------------
-- 3. What each market set changed: the books that cover each car now.
--    Expect:
--      Tank / Justy / Thor (6 cars)        0 books - no book of that model exists
--      Succeed NCP51V                      4 books, all waiting_check
--      Succeed NCP160V                     6 books (4 waiting_check + 2 reading),
--                                          the last two reach it by its missing
--                                          start month (see query 8)
--    mm_manual_covers_car is the same gate approving and the car-match worker use.
-- ----------------------------------------------------------------------------
select p.code as family, c.make, c.model, c.chassis_code, c.market,
       (select count(*) from public.maintenance_manual b
         where public.mm_manual_covers_car(b.id, c.id) is null) as books_covering,
       (select string_agg(left(b.file_sha256, 8) || ':' || b.status, ',' order by left(b.file_sha256, 8))
          from public.maintenance_manual b
         where public.mm_manual_covers_car(b.id, c.id) is null) as book_shas,
       (select string_agg(distinct public.mm_manual_covers_car(b.id, c.id), '; ')
          from public.maintenance_manual b
         where public.mm_manual_covers_car(b.id, c.id) is not null) as refused_reasons
from public.vehicle_catalog c
join public.vehicle_platform p on p.id = c.platform_id
where c.id in ('a72af492-48f6-420f-92b3-69452f01c186','05d10289-3147-4092-9497-dabb039a08ed',
               '0c9cc8e9-d65f-4672-b554-ff4f06c800b9','5b6e5880-1e2a-4add-82ef-507f143f2165',
               '771cb0f3-0842-45e1-9b1b-c6ba3988a59b','28866865-dad3-4956-9b29-ca814768ca0c',
               'ef73313c-94ef-4ff8-9a93-357ee12e063e','d411c7b1-8d92-429d-b1c4-38cba2f3ac14')
order by p.code;

-- ----------------------------------------------------------------------------
-- 4. Values on each car now: waiting (draft) and approved (active).
--    Expect after the worker:
--      the six M900 / M910 cars             0 waiting, 0 approved
--      Succeed NCP58G                       108 waiting, 0 approved (unchanged)
--      Succeed NCP51V                       108 waiting, 0 approved (all new)
--      Succeed NCP160V                      155 waiting, 0 approved (all new)
--    Before the paste: 0 waiting and 0 approved on every one of the eight cars.
--    (The Succeed figures follow the six books as of the BU-ENG-19 check; if the
--    owner edits a book afterwards the counts move with the book, not the market.)
-- ----------------------------------------------------------------------------
select p.code as family, c.make, c.model, c.chassis_code, c.market,
       (select count(*) from public.maintenance_manual_spec_row r
         where r.status = 'draft' and c.id = any (r.version_ids)) as waiting_values,
       (select count(*) from public.maintenance_manual_spec_row r
         where r.status = 'active' and c.id = any (r.version_ids)) as approved_values,
       (select string_agg(distinct m.model || ' ' || left(m.file_sha256, 8), ', ' order by m.model || ' ' || left(m.file_sha256, 8))
          from public.maintenance_manual_spec_row r
          join public.maintenance_manual m on m.id = r.manual_id
         where r.status in ('draft', 'active') and c.id = any (r.version_ids)) as values_from_books
from public.vehicle_catalog c
join public.vehicle_platform p on p.id = c.platform_id
where c.id in ('a72af492-48f6-420f-92b3-69452f01c186','05d10289-3147-4092-9497-dabb039a08ed',
               '0c9cc8e9-d65f-4672-b554-ff4f06c800b9','5b6e5880-1e2a-4add-82ef-507f143f2165',
               '771cb0f3-0842-45e1-9b1b-c6ba3988a59b','28866865-dad3-4956-9b29-ca814768ca0c',
               'ef73313c-94ef-4ff8-9a93-357ee12e063e','d411c7b1-8d92-429d-b1c4-38cba2f3ac14')
order by p.code;

-- ----------------------------------------------------------------------------
-- 5. The rule holds library-wide: no active or waiting value sits on a car its
--    book does not cover (the same check every earlier BU-ENG pass ran).
--    Expect: 0.
-- ----------------------------------------------------------------------------
select count(*) as values_on_uncovered_car
from public.maintenance_manual_spec_row r
join public.maintenance_manual m on m.id = r.manual_id
join public.vehicle_catalog c on c.id = any (r.version_ids)
where r.status in ('active', 'draft')
  and public.mm_manual_covers_car(m.id, c.id) is not null;

-- ----------------------------------------------------------------------------
-- 6. Verified counts before -> after. The paste sets no value and approves
--    nothing, so nothing on the verified side may move.
--    Expect: verified versions 12, models 2, approved values 207,
--            catalog_spec_value 11,531 - all delta 0.
-- ----------------------------------------------------------------------------
with after_now as (
  select
    (select count(*) from public.vehicle_catalog c
       join lateral public.catalog_verification(array[c.id]) v on true
       where v.status = 'verified') as versions_verified,
    (select models_verified from public.catalog_verification_summary()) as models_verified,
    (select count(*) from public.maintenance_manual_spec_row where status = 'active') as approved_values,
    (select count(*) from public.catalog_spec_value) as spec_values
)
select 'verified versions' as figure, 12 as before, a.versions_verified as after, a.versions_verified - 12 as delta from after_now a
union all select 'verified models', 2, a.models_verified, a.models_verified - 2 from after_now a
union all select 'approved values', 207, a.approved_values, a.approved_values - 207 from after_now a
union all select 'catalog_spec_value rows', 11531, a.spec_values, a.spec_values - 11531 from after_now a;

-- ----------------------------------------------------------------------------
-- 7. The Roomy book still cannot fill a Tank, and no Roomy value moved.
--    Expect: 0 books of another model covering any of the six M900 / M910 cars,
--            0 values on them, and every active Roomy value still on a Roomy car.
-- ----------------------------------------------------------------------------
select 'books covering the 6 M900/M910 cars' as figure,
       (select count(*) from public.vehicle_catalog c
          join public.maintenance_manual b on public.mm_manual_covers_car(b.id, c.id) is null
         where c.id in ('a72af492-48f6-420f-92b3-69452f01c186','05d10289-3147-4092-9497-dabb039a08ed',
                        '0c9cc8e9-d65f-4672-b554-ff4f06c800b9','5b6e5880-1e2a-4add-82ef-507f143f2165',
                        '771cb0f3-0842-45e1-9b1b-c6ba3988a59b','28866865-dad3-4956-9b29-ca814768ca0c'))::text as value
union all select 'values on the 6 M900/M910 cars',
       (select count(*) from public.maintenance_manual_spec_row r
         where r.status in ('active', 'draft')
           and r.version_ids && array['a72af492-48f6-420f-92b3-69452f01c186','05d10289-3147-4092-9497-dabb039a08ed',
                                      '0c9cc8e9-d65f-4672-b554-ff4f06c800b9','5b6e5880-1e2a-4add-82ef-507f143f2165',
                                      '771cb0f3-0842-45e1-9b1b-c6ba3988a59b','28866865-dad3-4956-9b29-ca814768ca0c']::uuid[])::text
union all select 'active Roomy values on a Roomy car',
       (select count(*) from public.maintenance_manual_spec_row r
          join public.maintenance_manual m on m.id = r.manual_id
          join public.vehicle_catalog c on c.id = any (r.version_ids)
         where r.status = 'active' and m.model = 'Roomy' and c.model = 'Roomy')::text
union all select 'active Roomy values anywhere else',
       (select count(*) from public.maintenance_manual_spec_row r
          join public.maintenance_manual m on m.id = r.manual_id
          join public.vehicle_catalog c on c.id = any (r.version_ids)
         where r.status = 'active' and m.model = 'Roomy' and c.model <> 'Roomy')::text;

-- ----------------------------------------------------------------------------
-- 8. The one caveat: NCP160V has no production start month, so the XP50-era
--    Succeed books (ending 2014-08) reach it by date. Their waiting values are
--    ticked on it; nothing approved is written.
--    Expect: 2010 / 2013 / 2013-10 books show waiting values on NCP160V although
--            their run ends 2014-08; the Probox NCP160V twin row starts 2014-09.
-- ----------------------------------------------------------------------------
select left(m.file_sha256, 8) as book_sha, m.title, m.status,
       m.year_from, m.month_from, m.year_to, m.month_to,
       (select count(*) from public.maintenance_manual_spec_row r
         where r.manual_id = m.id and r.status = 'draft'
           and 'd411c7b1-8d92-429d-b1c4-38cba2f3ac14' = any (r.version_ids)) as waiting_on_ncp160v
from public.maintenance_manual m
where m.model = 'Succeed'
  and exists (select 1 from public.maintenance_manual_spec_row r
               where r.manual_id = m.id and r.status = 'draft'
                 and 'd411c7b1-8d92-429d-b1c4-38cba2f3ac14' = any (r.version_ids))
order by m.year_from;

select c.make, c.model, c.chassis_code, c.production_start_year, c.production_start_month,
       c.production_end_year, c.production_end_month
from public.vehicle_catalog c
where c.id in ('d411c7b1-8d92-429d-b1c4-38cba2f3ac14','cdf6dddb-d50d-451e-92fd-c7912162348b')  -- Succeed / Probox NCP160V
order by c.model;

-- ----------------------------------------------------------------------------
-- 9. The worker has drained its queue (and did not stop on a failure).
--    Expect: 0 rows. If a row is there, its last_error says why.
-- ----------------------------------------------------------------------------
select q.vehicle_catalog_id, c.make, c.model, c.chassis_code, q.attempts, q.last_error, q.queued_at
from public.maintenance_manual_car_match q
join public.vehicle_catalog c on c.id = q.vehicle_catalog_id
where q.vehicle_catalog_id in ('ef73313c-94ef-4ff8-9a93-357ee12e063e',
                               'd411c7b1-8d92-429d-b1c4-38cba2f3ac14')
order by q.queued_at;

-- ----------------------------------------------------------------------------
-- 10. No other car in these families is still on "no market", and the eight are
--     the only ones the paste touched.
--     Expect: 0 rows (nothing left on no market in M900*/M910*/NCP5*/NCP16*/NSP160V/NHP160V).
-- ----------------------------------------------------------------------------
select p.code as family, c.make, c.model, c.chassis_code, c.market
from public.vehicle_catalog c
join public.vehicle_platform p on p.id = c.platform_id
where p.code ~ '^(M900|M910|NCP5|NCP16|NSP160V|NHP160V)'
  and coalesce(nullif(btrim(c.market), ''), '') = ''
order by p.code;

-- ----------------------------------------------------------------------------
-- 11. Context: the Succeed books the worker re-placed, and their waiting counts.
--     Expect: six JP books, all waiting_check, 200 waiting values in all
--             (43 + 36 + 32 + 29 + 30 + 30 at the BU-ENG-19 check).
-- ----------------------------------------------------------------------------
select left(m.file_sha256, 8) as book_sha, m.title, m.status, m.market,
       (select count(*) from public.maintenance_manual_spec_row r
         where r.manual_id = m.id and r.status = 'draft') as waiting_values,
       (select count(*) from public.maintenance_manual_spec_row r
         where r.manual_id = m.id and r.status = 'active') as approved_values
from public.maintenance_manual m
where m.model = 'Succeed'
order by m.year_from;
