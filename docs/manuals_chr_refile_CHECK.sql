-- ============================================================================
-- BU-ENG-04 — read-only proof for docs/manuals_chr_refile_LIVE_apply.sql
-- Live project csfllzzastacofsvcdsc. Nothing here writes: run it after the paste.
-- Each query says what it must show.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. The three books now sit on the family and engine their own pages print.
--    Expect:
--      05b00488  ZYX10   {2ZR-FXE}  JP  2016-12 → 2023     extra: (none)
--      e35fe38d  ZYX11   {2ZR-FXE}  JP  2022-08 → 2023-09  extra: (none)
--      78f87109  ZGX10   {3ZR-FAE}  US  2016    → 2023     extra: (none)
-- ----------------------------------------------------------------------------
select left(m.file_sha256, 8) as book, m.title, m.market,
       p.code as family,
       (select coalesce(string_agg(p2.code, ',' order by p2.code), '(none)')
          from public.vehicle_platform p2 where p2.id = any(m.extra_platform_ids)) as extra_families,
       array_to_string(m.engine_codes, ',') as engine_codes,
       concat_ws(' ', m.year_from, m.month_from, '->', m.year_to, m.month_to) as built_run,
       m.status, m.engine_note
from public.maintenance_manual m
join public.vehicle_platform p on p.id = m.platform_id
where left(m.file_sha256, 8) in ('05b00488', 'e35fe38d', '78f87109')
order by 1;

-- ----------------------------------------------------------------------------
-- 2. No 2ZR-FXE value sits on a 1.2 turbo (NGX10 / NGX50) or 2.0 hybrid (MAXH10) car,
--    and nothing from the 2022 book is left there.
--    Before the paste this lists the 29 values of the 2022 book on the MAXH10 car.
--    After the paste: 0 rows.
-- ----------------------------------------------------------------------------
select p.code as car_family, c.market, c.engine_code,
       m.title as book, left(m.file_sha256, 8) as book_sha,
       r.status, r.kind, r.key
from public.maintenance_manual_spec_row r
join public.maintenance_manual m on m.id = r.manual_id
join public.vehicle_catalog c on c.id = any(r.version_ids)
join public.vehicle_platform p on p.id = c.platform_id
where ('2ZR-FXE' = any (m.engine_codes) or m.id = 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f')
  and p.code in ('NGX10', 'NGX50', 'MAXH10')
order by 1, 4, 6;

-- ----------------------------------------------------------------------------
-- 3. The same thing on the cars themselves: nothing written by a 2ZR-FXE book,
--    and nothing written by the 2022 book, is left on NGX10 / NGX50 / MAXH10.
--    Before the paste this lists 28 rows from the 2022 book on the MAXH10 car
--    (12 named values, 7 tyres, 9 bulbs). After the paste: 0 rows.
-- ----------------------------------------------------------------------------
select 'catalog_spec_value' as where_written, p.code as car_family, m.title as book, s.spec_key as what, s.value
from public.catalog_spec_value s
join public.maintenance_manual m on s.evidence_url = 'r2:private/' || m.file_key
join public.vehicle_catalog c on c.id = s.vehicle_catalog_id
join public.vehicle_platform p on p.id = c.platform_id
where ('2ZR-FXE' = any (m.engine_codes) or m.id = 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f')
  and p.code in ('NGX10', 'NGX50', 'MAXH10')
union all
select 'vehicle_tyre', p.code, m.title, t.position, t.size
from public.vehicle_tyre t
join public.maintenance_manual m on m.id = t.manual_id
join public.vehicle_catalog c on c.id = t.vehicle_catalog_id
join public.vehicle_platform p on p.id = c.platform_id
where ('2ZR-FXE' = any (m.engine_codes) or m.id = 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f')
  and p.code in ('NGX10', 'NGX50', 'MAXH10')
union all
select 'vehicle_bulb', p.code, m.title, b.position, b.bulb_ref
from public.vehicle_bulb b
join public.maintenance_manual m on m.id = b.manual_id
join public.vehicle_catalog c on c.id = b.vehicle_catalog_id
join public.vehicle_platform p on p.id = c.platform_id
where ('2ZR-FXE' = any (m.engine_codes) or m.id = 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f')
  and p.code in ('NGX10', 'NGX50', 'MAXH10');

-- ----------------------------------------------------------------------------
-- 4. The 2022 book's values: all 29 on ZYX11, none on MAXH10, none with M20A-FXS.
--    Expect: 29 / 0 / 0.
-- ----------------------------------------------------------------------------
select
  (select count(*) from public.maintenance_manual_spec_row r
    where r.manual_id = 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f'
      and r.status = 'active'
      and r.version_ids @> array['fe21ed11-e254-42ed-b19b-a2cc2807b9b9']::uuid[]) as on_zyx11,
  (select count(*) from public.maintenance_manual_spec_row r
    where r.manual_id = 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f'
      and r.version_ids @> array['118a2911-58a8-4133-99ee-52af74e3469c']::uuid[]) as on_maxh10,
  (select coalesce(array_to_string(engine_codes, ','), '(none)') from public.maintenance_manual
    where id = 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f') as engine_codes,
  (select count(*) from public.catalog_spec_value s
    where s.vehicle_catalog_id = '118a2911-58a8-4133-99ee-52af74e3469c'
      and s.evidence_url = 'r2:private/maintenance-manuals/c89ad743-ef84-4cb7-b2bd-2710b8083d7f.pdf') as maxh10_named_values_left,
  (select count(*) from public.vehicle_tyre t
    where t.vehicle_catalog_id = '118a2911-58a8-4133-99ee-52af74e3469c'
      and t.manual_id = 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f') as maxh10_tyres_left,
  (select count(*) from public.vehicle_bulb b
    where b.vehicle_catalog_id = '118a2911-58a8-4133-99ee-52af74e3469c'
      and b.manual_id = 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f') as maxh10_bulbs_left;

-- ----------------------------------------------------------------------------
-- 5. The 2.0 hybrid car: the catalogue's own numbers are back and no book stands
--    behind it. Expect: 45 / 4.2 / 6.5 and status "unverified", coverage 0 of 9.
-- ----------------------------------------------------------------------------
select p.code as family, c.market, c.engine_code,
       c.fuel_tank_capacity, c.engine_oil_capacity_l, c.coolant_capacity_l, c.tire_size,
       v.status, v.coverage
from public.vehicle_catalog c
join public.vehicle_platform p on p.id = c.platform_id
join lateral public.catalog_verification(array[c.id]) v on true
where p.code = 'MAXH10';

-- ----------------------------------------------------------------------------
-- 6. Every C-HR version and who stands behind it now.
--    Expect: ZYX11 verified (by the 2022 book), MAXH10 unverified,
--            NGX10 / NGX50 / ZYX10 / ZYX20 unchanged, ZGX10 unverified.
-- ----------------------------------------------------------------------------
select p.code as family, c.market, c.engine_code, v.status,
       v.coverage ->> 'have' as figures_have, v.coverage ->> 'need' as figures_need,
       (select string_agg(distinct (j ->> 'title'), ' | ')
          from jsonb_array_elements(v.manuals) j) as books
from public.vehicle_catalog c
join public.vehicle_platform p on p.id = c.platform_id
join lateral public.catalog_verification(array[c.id]) v on true
where p.code in ('NGX10', 'NGX50', 'ZGX10', 'ZYX10', 'ZYX11', 'ZYX20', 'MAXH10')
order by p.code, c.market, c.engine_code;

-- ----------------------------------------------------------------------------
-- 7. Counts before → after. "before" is what the live library held on 29 Nov 2026
--    before the paste; "after" is computed now.
--    Expect: verified versions 13 -> 12 (MAXH10 loses its book),
--            verified models 2 -> 2, C-HR versions verified 8 -> 7,
--            approved values 207 -> 207 (none deleted from a book),
--            MAXH10 figures 9 -> 0, the 2022 book's rows on MAXH10 28 -> 0.
-- ----------------------------------------------------------------------------
with after_now as (
  select
    (select count(*) from public.vehicle_catalog c
       join lateral public.catalog_verification(array[c.id]) v on true
       where v.status = 'verified') as versions_verified,
    (select models_verified from public.catalog_verification_summary()) as models_verified,
    (select count(*) from public.vehicle_catalog c
       join public.vehicle_platform p on p.id = c.platform_id
       join lateral public.catalog_verification(array[c.id]) v on true
       where v.status = 'verified'
         and p.code in ('NGX10','NGX50','MAXH10','ZGX10','ZYX10','ZYX11','ZYX20')) as chr_verified,
    (select count(*) from public.maintenance_manual_spec_row where status = 'active') as active_values,
    (select (v.coverage ->> 'have')::int from public.vehicle_catalog c
       join lateral public.catalog_verification(array[c.id]) v on true
       where c.id = '118a2911-58a8-4133-99ee-52af74e3469c') as maxh10_figures,
    (select count(*) from public.maintenance_manual_spec_row
       where manual_id = 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f'
         and version_ids @> array['118a2911-58a8-4133-99ee-52af74e3469c']::uuid[]) as book2_rows_on_maxh10
)
select 'verified versions' as figure, 13 as before, a.versions_verified as after, a.versions_verified - 13 as delta from after_now a
union all select 'verified models', 2, a.models_verified, a.models_verified - 2 from after_now a
union all select 'C-HR versions verified', 8, a.chr_verified, a.chr_verified - 8 from after_now a
union all select 'approved values (whole library)', 207, a.active_values, a.active_values - 207 from after_now a
union all select 'figures standing behind MAXH10', 9, a.maxh10_figures, a.maxh10_figures - 9 from after_now a
union all select '2022 book rows on MAXH10', 29, a.book2_rows_on_maxh10, a.book2_rows_on_maxh10 - 29 from after_now a;

-- ----------------------------------------------------------------------------
-- 8. Whole library, one last guard: no active value of any book sits on a car
--    that book does not cover (model, dates, engine, market).
--    Expect: 0 rows. (The EU C-HR book's old headlight/tyre claims are
--    catalog_spec_value rows, not spec rows, and are listed in query 9.)
-- ----------------------------------------------------------------------------
select m.title as book, left(m.file_sha256, 8) as book_sha, p.code as car_family, c.market,
       public.mm_manual_covers_car(m.id, c.id) as why_not
from public.maintenance_manual_spec_row r
join public.maintenance_manual m on m.id = r.manual_id
join public.vehicle_catalog c on c.id = any(r.version_ids)
join public.vehicle_platform p on p.id = c.platform_id
where r.status in ('active', 'draft')
  and public.mm_manual_covers_car(m.id, c.id) is not null
order by 1, 3;

-- ----------------------------------------------------------------------------
-- 9. Known and deliberately left alone: the EU 1.2 turbo book (3cdca9d1) wrote
--    9 old-style claims (headlight HIR2, tyre 225/50R18) on Japanese cars before
--    the market gate existed. They are not spec rows, so they verify nothing,
--    and this fix does not touch them.
--    Expect: 2 lines, 6 rows on NGX10 JP and 3 on NGX50 JP (= 9).
-- ----------------------------------------------------------------------------
select p.code as car_family, c.market, m.title as book,
       count(*) as rows_left, array_agg(distinct s.spec_key) as spec_keys
from public.catalog_spec_value s
join public.maintenance_manual m on s.evidence_url = 'r2:private/' || m.file_key
join public.vehicle_catalog c on c.id = s.vehicle_catalog_id
join public.vehicle_platform p on p.id = c.platform_id
where public.mm_manual_covers_car(m.id, c.id) is not null
  and m.model = 'C-HR'
group by 1, 2, 3
order by 1, 2;

-- ----------------------------------------------------------------------------
-- 9b. The same kind of leftover in the whole library (any make), for the record:
--     every old-style claim that sits on a car its book cannot prove today.
--     Expect: 31 rows in all — 9 C-HR (the EU book on the JP cars) and 22 Roomy
--     (4 on Roomy cars the 2019 book predates, 18 on Tank / Justy / Thor cars in
--     the M900 / M910 families, whose market is not proven). None counts as verified.
-- ----------------------------------------------------------------------------
select c.make, c.model as car_model, p.code as car_family,
       coalesce(c.market, '(no market)') as car_market, count(*) as rows_left
from public.catalog_spec_value s
join public.maintenance_manual m on s.evidence_url = 'r2:private/' || m.file_key
join public.vehicle_catalog c on c.id = s.vehicle_catalog_id
join public.vehicle_platform p on p.id = c.platform_id
where public.mm_manual_covers_car(m.id, c.id) is not null
group by 1, 2, 3, 4
order by 1, 2, 3, 4;

-- ----------------------------------------------------------------------------
-- 10. What the C-HR model page now treats as "used first": the newest edition per
--     market + kind + engine. Expect the 2022 book (JP, 2ZR-FXE) to lead its
--     group and the 2017 JP hybrid book to be its backup.
-- ----------------------------------------------------------------------------
select m.market, array_to_string(m.engine_codes, '+') as engines,
       m.title, m.printed_date, m.year_from, m.month_from,
       public.mm_edition_date(m.id) as edition_date
from public.maintenance_manual m
where m.make = 'Toyota' and m.model = 'C-HR'
order by m.market, engines, edition_date desc;
