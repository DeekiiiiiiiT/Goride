-- ============================================================================
-- BU-ENG-09 — read-only proof for docs/manuals_old_values_cleanup_LIVE_apply.sql
-- Live project csfllzzastacofsvcdsc. Nothing here writes: run it after the paste.
-- Each query says what it must show.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. The whole library, after the paste: no value sits on a car its book cannot
--    prove. Expect: 0 rows. (Before the paste this listed 31 rows: 9 C-HR from
--    the EU book, 4 Roomy from the 2019 book, 18 Tank / Justy / Thor from it.)
-- ----------------------------------------------------------------------------
select left(m.file_sha256, 8) as book_sha, m.title, coalesce(m.market, '(none)') as book_market,
       c.make, c.model, p.code as car_family, coalesce(c.market, '(no market)') as car_market,
       s.spec_key, s.value,
       public.mm_manual_covers_car(m.id, c.id) as why_not
from public.catalog_spec_value s
join public.maintenance_manual m on s.evidence_url = 'r2:private/' || m.file_key
join public.vehicle_catalog c on c.id = s.vehicle_catalog_id
join public.vehicle_platform p on p.id = c.platform_id
where public.mm_manual_covers_car(m.id, c.id) is not null
order by 1, 3, 8;

-- ----------------------------------------------------------------------------
-- 2. Counts before → after. "before" is what the live library held on 29 Nov 2026
--    before the paste; "after" is computed now.
--    Expect: verified versions 12 -> 12, verified models 2 -> 2,
--            approved values 207 -> 207 (no book row touched),
--            catalog_spec_value rows 11,562 -> 11,531 (31 removed),
--            books 45 -> 45, the EU book still on one family.
-- ----------------------------------------------------------------------------
with after_now as (
  select
    (select count(*) from public.vehicle_catalog c
       join lateral public.catalog_verification(array[c.id]) v on true
       where v.status = 'verified') as versions_verified,
    (select models_verified from public.catalog_verification_summary()) as models_verified,
    (select count(*) from public.maintenance_manual_spec_row where status = 'active') as active_values,
    (select count(*) from public.catalog_spec_value) as spec_values,
    (select count(*) from public.maintenance_manual) as books
)
select 'verified versions' as figure, 12 as before, a.versions_verified as after, a.versions_verified - 12 as delta from after_now a
union all select 'verified models', 2, a.models_verified, a.models_verified - 2 from after_now a
union all select 'approved values (whole library)', 207, a.active_values, a.active_values - 207 from after_now a
union all select 'catalog_spec_value rows', 11562, a.spec_values, a.spec_values - 11562 from after_now a
union all select 'books', 45, a.books, a.books - 45 from after_now a;

-- ----------------------------------------------------------------------------
-- 3. Each of the 12 cars these rows touched: its "verified" state and coverage is
--    what it was before the paste.
--    Expect: 2 Roomy JP verified 9/9; 3 JP C-HR verified 9/9; the EU C-HR car
--            verified 9/9; the 6 Tank / Justy / Thor unverified 0/9.
-- ----------------------------------------------------------------------------
select p.code as family, c.make, c.model, coalesce(c.market, '(no market)') as market,
       c.engine_code, c.fuel_tank_capacity, c.engine_oil_capacity_l, c.coolant_capacity_l,
       v.status, v.coverage ->> 'have' as figures_have, v.coverage ->> 'need' as figures_need
from public.vehicle_catalog c
join public.vehicle_platform p on p.id = c.platform_id
join lateral public.catalog_verification(array[c.id]) v on true
where c.id in ('007d4cad-f47f-41d1-8354-442108af3902','3ed7c48e-76f2-4024-92f5-ac291a8dff87',
               'a72af492-48f6-420f-92b3-69452f01c186','0c9cc8e9-d65f-4672-b554-ff4f06c800b9',
               '771cb0f3-0842-45e1-9b1b-c6ba3988a59b','05d10289-3147-4092-9497-dabb039a08ed',
               '5b6e5880-1e2a-4add-82ef-507f143f2165','28866865-dad3-4956-9b29-ca814768ca0c',
               '945784c0-816d-44cf-9efb-7073d1e9ca3b','d3164227-aa28-43ec-9f4d-dd507ccec30a',
               '3a167c66-346f-4122-a957-324a368e0822','c39e6810-5357-4a9f-8a61-763d8aaa57e6')
order by 1, 3, 4;

-- ----------------------------------------------------------------------------
-- 4. The EU C-HR book: NGX10 only, no extra family, and its own values still on
--    its own EU car (nine figures = verified 9 of 9).
--    Expect: NGX10, extra "(none)", 1 car covered, its EU car still covered.
-- ----------------------------------------------------------------------------
select left(m.file_sha256, 8) as book_sha, m.title, m.market, p.code as family,
       coalesce((select string_agg(p2.code, ',' order by p2.code)
                   from public.vehicle_platform p2 where p2.id = any(m.extra_platform_ids)), '(none)') as extra_families,
       (select count(*) from public.vehicle_catalog c
          where public.mm_manual_covers_car(m.id, c.id) is null) as cars_covered,
       (select count(*) from public.vehicle_catalog c
          where c.id = 'c39e6810-5357-4a9f-8a61-763d8aaa57e6'
            and public.mm_manual_covers_car(m.id, c.id) is null) as own_eu_car_covered
from public.maintenance_manual m
join public.vehicle_platform p on p.id = m.platform_id
where left(m.file_sha256, 8) = '3cdca9d1';

-- ----------------------------------------------------------------------------
-- 5. The audit log holds every removed row, whole.
--    Expect: 31 rows with action bu_eng_09_remove_value, 31 different ids,
--            9 from the EU book and 22 from the Roomy book, and every before
--            carries spec_key, value, vehicle_catalog_id and evidence_url.
-- ----------------------------------------------------------------------------
select count(*) as logged_rows,
       count(distinct row_id) as different_rows,
       count(*) filter (where before ? 'spec_key' and before ? 'value'
                          and before ? 'vehicle_catalog_id' and before ? 'evidence_url') as whole_rows,
       count(*) filter (where before ->> 'evidence_url' = 'r2:private/maintenance-manuals/82eb6ba9-4ad4-4700-8707-ae4a6af3c248.pdf') as from_eu_book,
       count(*) filter (where before ->> 'evidence_url' = 'r2:private/maintenance-manuals/8d01c2c7-df29-437e-85a9-e5d93fdeb7aa.pdf') as from_roomy_book
from public.dominion_audit_log
where action = 'bu_eng_09_remove_value';

-- 5b. The same rows, readable: what each one said, on which car, and that it is
--     logged as removed. Expect 31 lines, nothing else.
select l.at, l.row_id as old_row_id,
       c.make, c.model, p.code as car_family, coalesce(c.market, '(no market)') as car_market,
       l.before ->> 'spec_key' as spec_key, l.before ->> 'value' as value,
       l.after ->> 'removed' as removed
from public.dominion_audit_log l
left join public.vehicle_catalog c on c.id = (l.before ->> 'vehicle_catalog_id')::uuid
left join public.vehicle_platform p on p.id = c.platform_id
where l.action = 'bu_eng_09_remove_value'
order by p.code, c.model, spec_key;

-- ----------------------------------------------------------------------------
-- 6. The NGX50 unlink is logged too, and NGX50 keeps no EU book.
--    Expect: one row, before {NGX10, ["NGX50"]}, after {NGX10, []}.
-- ----------------------------------------------------------------------------
select l.at, l.row_id as book_id, l.action, l.before, l.after
from public.dominion_audit_log l
where l.action = 'bu_eng_09_ngx50_unlink';

select p.code as family, count(*) as cars
from public.vehicle_catalog c join public.vehicle_platform p on p.id = c.platform_id
where p.code = 'NGX50'
group by 1;

-- ----------------------------------------------------------------------------
-- 7. The figures on the cars still come from books that cover them: tyres and
--    bulbs tables untouched, and the two Roomy cars still get coolant and
--    transmission fluid from the Roomy 2021 book.
--    Expect: the three JP C-HR cars with HIR2 / 55 W and 225/50R18 95V from the
--            Japanese books; the two Roomy cars with 5 / 6.4 and 4.4 / 5.8 L.
-- ----------------------------------------------------------------------------
select 'tyre' as what, p.code as car_family, c.market, t.position, t.size, left(m.file_sha256, 8) as book
from public.vehicle_tyre t
join public.vehicle_catalog c on c.id = t.vehicle_catalog_id
join public.vehicle_platform p on p.id = c.platform_id
join public.maintenance_manual m on m.id = t.manual_id
where c.id in ('945784c0-816d-44cf-9efb-7073d1e9ca3b','d3164227-aa28-43ec-9f4d-dd507ccec30a','3a167c66-346f-4122-a957-324a368e0822')
union all
select 'bulb', p.code, c.market, b.position, b.bulb_ref || ' / ' || coalesce(b.wattage_w, '?') || ' W', left(m.file_sha256, 8)
from public.vehicle_bulb b
join public.vehicle_catalog c on c.id = b.vehicle_catalog_id
join public.vehicle_platform p on p.id = c.platform_id
join public.maintenance_manual m on m.id = b.manual_id
where c.id in ('945784c0-816d-44cf-9efb-7073d1e9ca3b','d3164227-aa28-43ec-9f4d-dd507ccec30a','3a167c66-346f-4122-a957-324a368e0822')
  and b.position ilike '%headlamp%'
union all
select 'fluid', p.code, c.market, r.key, r.value ->> 'value', left(m.file_sha256, 8)
from public.maintenance_manual_spec_row r
join public.maintenance_manual m on m.id = r.manual_id
join public.vehicle_catalog c on c.id = any(r.version_ids)
join public.vehicle_platform p on p.id = c.platform_id
where r.status = 'active'
  and c.id in ('007d4cad-f47f-41d1-8354-442108af3902','3ed7c48e-76f2-4024-92f5-ac291a8dff87')
  and r.key in ('coolant_capacity_l', 'transmission_fluid_capacity_l')
order by 1, 2, 4;

-- ----------------------------------------------------------------------------
-- 8. The six Tank / Justy / Thor cars: still no proven market, nothing verified,
--    and no number on the car from the Roomy book.
--    Expect: 6 rows, all "(no market)", unverified 0 of 9, null tank / oil / coolant.
-- ----------------------------------------------------------------------------
select p.code as family, c.make, c.model, coalesce(c.market, '(no market)') as market,
       c.fuel_tank_capacity, c.engine_oil_capacity_l, c.coolant_capacity_l,
       v.status, v.coverage ->> 'have' as figures_have
from public.vehicle_catalog c
join public.vehicle_platform p on p.id = c.platform_id
join lateral public.catalog_verification(array[c.id]) v on true
where coalesce(c.market, '') = ''
  and c.model in ('Tank', 'Justy', 'Thor')
order by 1, 2, 3;

-- ----------------------------------------------------------------------------
-- 9. Anything else of the same kind, for the record (each must be 0 except the
--    two counts that say why the rest cannot be judged by the rule):
--      a. active or draft book values on a car their book does not cover: 0;
--      b. tyre or bulb rows on a car their book does not cover: 0;
--      c. catalog_spec_value rows whose evidence is not a book in the library:
--         11,372 — the rule cannot judge them (their evidence_url points elsewhere);
--      d. books that today fill no car at all (read/incomplete or no matching market).
-- ----------------------------------------------------------------------------
select 'a. book values on an uncovered car' as what, count(*) as rows
from public.maintenance_manual_spec_row r
join public.vehicle_catalog c on c.id = any(r.version_ids)
where r.status in ('active', 'draft') and public.mm_manual_covers_car(r.manual_id, c.id) is not null
union all
select 'b. tyre / bulb rows on an uncovered car', count(*)
from (
  select t.manual_id, t.vehicle_catalog_id from public.vehicle_tyre t
  union all
  select b.manual_id, b.vehicle_catalog_id from public.vehicle_bulb b
) t
where public.mm_manual_covers_car(t.manual_id, t.vehicle_catalog_id) is not null
union all
select 'c. values whose evidence is not a library book', count(*)
from public.catalog_spec_value s
where not exists (select 1 from public.maintenance_manual m where s.evidence_url = 'r2:private/' || m.file_key);

select left(m.file_sha256, 8) as book_sha, m.title, coalesce(m.market, '(none)') as market, p.code as family, m.status
from public.maintenance_manual m
join public.vehicle_platform p on p.id = m.platform_id
where not exists (select 1 from public.vehicle_catalog c where public.mm_manual_covers_car(m.id, c.id) is null)
order by 1;
