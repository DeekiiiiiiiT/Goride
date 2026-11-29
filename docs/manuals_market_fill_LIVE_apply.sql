-- ============================================================================
-- BU-ENG-19 — the last cars with no market in the M900 / M910 and Succeed families
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the
-- Supabase SQL editor, once.
--
-- One transaction. A DATA FIX, not a migration: no file under supabase/migrations
-- and NO schema_migrations line (per CLAUDE.md a data fix is not logged there).
--
-- Re-counted live on 29 Nov 2026 ~20:20 UTC. These are the only cars left with no
-- market in the families the Roomy / Tank / Thor / Justy and the Probox / Succeed
-- books reach (M900*, M910*, NCP5*, NCP16*, NSP160V, NHP160V):
--
--   Toyota Tank    M900A 2WD   no market   same family + chassis as the JP Roomy M900A rows
--   Toyota Tank    M910A 4WD   no market   same family + chassis as the JP Roomy M910A rows
--   Subaru Justy   M900F 2WD   no market   5th-gen Justy = JP-only Daihatsu Thor twin
--   Subaru Justy   M910F 4WD   no market   same, 4WD
--   Daihatsu Thor  M900S 2WD   no market   Daihatsu's Thor is sold only in Japan
--   Daihatsu Thor  M910S 4WD   no market   same, 4WD
--   Toyota Succeed NCP51V 2WD  no market   same family + chassis as JP Probox NCP51V
--   Toyota Succeed NCP160V 2WD no market   same family + chassis as JP Probox NCP160V
--
-- Evidence, best first (the same order the task asks for):
--
--   Tank M900A / M910A — the catalogue's own data. The JP Roomy rows in the SAME
--     families carry Japanese type codes on full_model_code (DBA-M900A-GBME,
--     5BA-M900A-GBME, 3BA-M900A-GBVE; DBA-M910A-GBME, 5BA-M910A-GBME) and are JP
--     by jp_type_code; the Tank shares that family and chassis code. Toyota's own
--     Japanese catalogue prints 型式 DBA-M900A
--     (https://toyota.jp/ucar/catalog/brand-TOYOTA/car-TANK/) and DBA-M910A
--     (https://www.kurumaerabi.com/catalog/toyota/22480/type/DBA-M910A/). Sold in
--     Japan 2016-11-09 – 2020-09-14 (https://ja.wikipedia.org/wiki/トヨタ・タンク).
--     NOT sold new outside Japan by Toyota: the Malaysian / South-East Asian cars
--     are grey imports of Japanese cars, not another market's build.
--
--   Justy M900F / M910F — Subaru's own Japanese catalogue prints 型式 5BA-M900F /
--     5BA-M910F (https://ucar.subaru.jp/php/catalog/model.php?car_cd=10451006&getyear=201611,
--     official spec sheet https://faq.subaru.jp/usr/file/attachment/%E3%82%B8%E3%83%A3%E3%82%B9%E3%83%86%E3%82%A3%EF%BC%88DR_D%E3%82%BF%E3%82%A4%E3%83%97%EF%BC%89%E4%BB%95%E6%A7%98%E3%83%BB%E5%AF%B8%E6%B3%95%E4%B8%80%E8%A6%A7%E8%A1%A8.pdf).
--     The 5th-generation Justy (Nov 2016 –) is the Japanese-only Daihatsu Thor
--     twin. The Justy NAME was used abroad for other cars (Suzuki Cultus / Ignis,
--     Daihatsu Boon), but not this chassis: no M900F / M910F was sold new outside
--     Japan (https://en.wikipedia.org/wiki/Subaru_Justy).
--
--   Thor M900S / M910S — Daihatsu's own Japanese catalogue prints 型式 DBA-M900S
--     (https://aws.u-catch.daihatsu.co.jp/catalog/THOR/GRADE__10107153/) and
--     DBA-M910S (https://www.nextage.jp/carcatalog/daihatsu/thor/dba-m910s).
--     "The Thor is currently sold only in Japan"
--     (https://en.wikipedia.org/wiki/Daihatsu_Thor): no export under this chassis.
--
--   Succeed NCP51V — the catalogue's own data: the JP Probox NCP51V row in the
--     same family has full_model_code TA-NCP51V-EXDXC (jp_type_code). Toyota's
--     75-year history prints 型式 UB-NCP51V-FXMGK for the 2002 Succeed
--     (https://www.toyota.co.jp/jpn/company/history/75years/vehicle_lineage/car/id60006139B/index.html),
--     and the launch release prints サクシード 1.5UL [UB-NCP51V-FXMGK]
--     (https://global.toyota/jp/newsroom/toyota/31160926.html). Japan-only; the
--     Probox / Succeed vans were not built for another market.
--
--   Succeed NCP160V — the catalogue's own data: the JP Probox NCP160V row in the
--     same family has full_model_code DBA-NCP160V-EXDXC (jp_type_code). Toyota's
--     recall page lists 型式 DBE-NCP160V for the Succeed
--     (https://toyota.jp/recall/2019/1017_2.html). Japan-only.
--
-- One thing to know before pasting: the Succeed NCP160V row has no production
-- START month. The rule therefore reads it as January 2014, and the three XP50-era
-- Succeed books (2010, 2013, 2013-10, all ending 2014-08) reach it by date even
-- though the XP160 generation starts in September 2014 (the Probox NCP160V twin
-- row says 2014-09). Their waiting values will be ticked on NCP160V by the worker.
-- That is waiting values only (0 approved values exist in any Succeed book), and
-- the CHECK file spells it out. If the owner does not want that, set the car's
-- start month to 9 first; this paste deliberately does not change dates.
--
-- What the paste does:
--   1. refuses to run unless the library is in the shape this fix was written for
--      (and stops a second run);
--   2. sets market = JP, market_source = 'manual' on the 8 cars, with the evidence
--      written on each row, and keeps every whole old and new row in
--      dominion_audit_log (action bu_eng_19_market_set);
--   3. prints a short report.
--
-- It does not approve anything, does not move a value and does not touch a book.
-- The market change queues only the two Succeed cars for the car-match worker:
-- there is no Tank, Justy or Thor book in the library, so the six M900 / M910
-- cars are never queued and no value can land on them. A Roomy book still cannot
-- fill a Tank: mm_manual_covers_car needs the same make AND model.
--
-- Read docs/manuals-bulk-upload-audit.md §0 BU-ENG-19 for the evidence.
-- Run docs/manuals_market_fill_CHECK.sql afterwards to prove it.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Part 0 — what we expect to find. If the library is not in this shape, stop
-- with a plain error and change nothing (this is also the second-run guard).
-- ----------------------------------------------------------------------------
do $$
declare
  v_cars text[] := array[
    'a72af492-48f6-420f-92b3-69452f01c186',  -- Tank    M900A
    '05d10289-3147-4092-9497-dabb039a08ed',  -- Tank    M910A
    '0c9cc8e9-d65f-4672-b554-ff4f06c800b9',  -- Justy   M900F
    '5b6e5880-1e2a-4add-82ef-507f143f2165',  -- Justy   M910F
    '771cb0f3-0842-45e1-9b1b-c6ba3988a59b',  -- Thor    M900S
    '28866865-dad3-4956-9b29-ca814768ca0c',  -- Thor    M910S
    'ef73313c-94ef-4ff8-9a93-357ee12e063e',  -- Succeed NCP51V
    'd411c7b1-8d92-429d-b1c4-38cba2f3ac14']; -- Succeed NCP160V
  v_null integer;
  v_set integer;
  v_bad integer;
  v_extra integer;
begin
  -- 1. second-run guard: none of the eight may have a market yet
  select count(*) into v_set
  from public.vehicle_catalog
  where id = any (v_cars::uuid[]) and nullif(btrim(market), '') is not null;
  if v_set > 0 then
    raise exception '% of the eight cars already has a market - this paste looks already applied. Nothing changed.', v_set;
  end if;

  -- 2. exactly the eight cars, with the chassis code and family this fix names
  select count(*) into v_null
  from public.vehicle_catalog c
  join public.vehicle_platform p on p.id = c.platform_id
  join (values ('a72af492-48f6-420f-92b3-69452f01c186', 'M900A', 'M900A'),
               ('05d10289-3147-4092-9497-dabb039a08ed', 'M910A', 'M910A'),
               ('0c9cc8e9-d65f-4672-b554-ff4f06c800b9', 'M900F', 'M900F'),
               ('5b6e5880-1e2a-4add-82ef-507f143f2165', 'M910F', 'M910F'),
               ('771cb0f3-0842-45e1-9b1b-c6ba3988a59b', 'M900S', 'M900S'),
               ('28866865-dad3-4956-9b29-ca814768ca0c', 'M910S', 'M910S'),
               ('ef73313c-94ef-4ff8-9a93-357ee12e063e', 'NCP51V', 'NCP51V'),
               ('d411c7b1-8d92-429d-b1c4-38cba2f3ac14', 'NCP160V', 'NCP160V')) want(id, chassis, family)
    on want.id = c.id::text
  where c.chassis_code = want.chassis
    and p.code = want.family
    and coalesce(nullif(btrim(c.market), ''), '') = '';
  if v_null <> 8 then
    raise exception 'Expected 8 cars with no market (Tank / Justy / Thor x2, Succeed x2), found %. Something else changed them. Nothing changed.', v_null;
  end if;

  -- 3. nothing else in these families is still on no market (catches a new row
  --    that would make the evidence above incomplete)
  select count(*) into v_extra
  from public.vehicle_catalog c
  join public.vehicle_platform p on p.id = c.platform_id
  where p.code ~ '^(M900|M910|NCP5|NCP16|NSP160V|NHP160V)'
    and coalesce(nullif(btrim(c.market), ''), '') = '';
  if v_extra <> 8 then
    raise exception 'Expected exactly 8 cars with no market in these families, found %. List the extra car and check it first. Nothing changed.', v_extra;
  end if;

  -- 4. the evidence anchors are still there: the six JP Roomy M900A / M910A rows
  --    (five by type code, one set by the owner), and the Succeed NCP58G set JP
  --    by BU-ENG-10.
  select count(*) into v_bad
  from public.vehicle_catalog c
  join public.vehicle_platform p on p.id = c.platform_id
  where c.model = 'Roomy' and c.chassis_code in ('M900A', 'M910A')
    and c.market = 'JP';
  if v_bad <> 6 then
    raise exception 'Expected the 6 JP Roomy M900A / M910A rows, found %. The Tank evidence is not the one this fix was written for. Nothing changed.', v_bad;
  end if;

  select count(*) into v_bad
  from public.vehicle_catalog
  where id = '3f2eb434-7782-4ab8-b774-658f5f9c586e'
    and market = 'JP' and market_source = 'manual';
  if v_bad <> 1 then
    raise exception 'Succeed NCP58G is no longer JP by BU-ENG-10. Nothing changed.';
  end if;

  raise notice 'BU-ENG-19 guard OK: 8 cars, 6 Roomy anchors, NCP58G JP, nothing else on no market';
end $$;

-- ----------------------------------------------------------------------------
-- Part 1 — the eight cars get the market their evidence proves
-- Every changed row is kept whole (the whole old row and the whole new row).
-- ----------------------------------------------------------------------------
create temp table bu19_market (
  car_id uuid primary key,
  evidence text not null
) on commit drop;

insert into bu19_market (car_id, evidence) values
  ('a72af492-48f6-420f-92b3-69452f01c186',
   'JP: same family and chassis as the JP Roomy M900A rows (DBA-M900A-GBME / 5BA-M900A-GBME, jp_type_code); Toyota JP catalogue prints 型式 DBA-M900A; sold in Japan 2016-11-09 to 2020-09-14; no official sale outside Japan (Malaysian cars are grey imports)'),
  ('05d10289-3147-4092-9497-dabb039a08ed',
   'JP: same family and chassis as the JP Roomy M910A rows (DBA-M910A-GBME / 5BA-M910A-GBME, jp_type_code); JP catalogues print 型式 DBA-M910A; sold in Japan 2016-11-09 to 2020-09-14; no official sale outside Japan'),
  ('0c9cc8e9-d65f-4672-b554-ff4f06c800b9',
   'JP: Subaru JP catalogue prints 型式 5BA-M900F (Justy, Nov 2016 - 2022); the 5th-gen Justy is the Japan-only Daihatsu Thor twin; the Justy name abroad was other cars (Suzuki / Daihatsu based), not this chassis'),
  ('5b6e5880-1e2a-4add-82ef-507f143f2165',
   'JP: Subaru JP catalogue prints 型式 5BA-M910F (Justy 4WD, Nov 2016 - 2022); Japan-only 5th-gen Thor twin; the name abroad was other cars, not this chassis'),
  ('771cb0f3-0842-45e1-9b1b-c6ba3988a59b',
   'JP: Daihatsu JP catalogue prints 型式 DBA-M900S (Thor, from Nov 2016); Daihatsu Thor is sold only in Japan'),
  ('28866865-dad3-4956-9b29-ca814768ca0c',
   'JP: Daihatsu JP catalogue prints 型式 DBA-M910S (Thor 4WD); the Thor is sold only in Japan'),
  ('ef73313c-94ef-4ff8-9a93-357ee12e063e',
   'JP: same family and chassis as the JP Probox NCP51V (TA-NCP51V-EXDXC, jp_type_code); Toyota 75-year history prints 型式 UB-NCP51V-FXMGK for the 2002 Succeed; Japan-only'),
  ('d411c7b1-8d92-429d-b1c4-38cba2f3ac14',
   'JP: same family and chassis as the JP Probox NCP160V (DBA-NCP160V-EXDXC, jp_type_code); Toyota recall page prints 型式 DBE-NCP160V for the Succeed; Japan-only. NB start month missing on this row');

insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
       'bu_eng_19_market_set',
       'vehicle_catalog',
       c.id::text,
       to_jsonb(c),
       to_jsonb(c) || jsonb_build_object(
         'market', 'JP',
         'market_source', 'manual',
         'market_evidence', m.evidence,
         'market_set_by', '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
         'market_set_at', now(),
         'updated_at', now())
from public.vehicle_catalog c
join bu19_market m on m.car_id = c.id;

update public.vehicle_catalog c
set market           = 'JP',
    market_source    = 'manual',
    market_evidence  = m.evidence,
    market_set_by    = '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
    market_set_at    = now(),
    updated_at       = now()
from bu19_market m
where c.id = m.car_id;

-- ----------------------------------------------------------------------------
-- Part 2 — the report the editor shows
-- ----------------------------------------------------------------------------
with cars as (
  select c.id, c.make, c.model, p.code as family, c.chassis_code,
         (select count(*) from public.maintenance_manual b
           where public.mm_manual_covers_car(b.id, c.id) is null) as books_covering,
         (select count(*) from public.maintenance_manual_spec_row r
           where r.status = 'draft' and c.id = any (r.version_ids)) as waiting_on_car,
         (select count(*) from public.maintenance_manual_spec_row r
           where r.status = 'active' and c.id = any (r.version_ids)) as approved_on_car
  from public.vehicle_catalog c
  join public.vehicle_platform p on p.id = c.platform_id
  where c.id in ('a72af492-48f6-420f-92b3-69452f01c186','05d10289-3147-4092-9497-dabb039a08ed',
                 '0c9cc8e9-d65f-4672-b554-ff4f06c800b9','5b6e5880-1e2a-4add-82ef-507f143f2165',
                 '771cb0f3-0842-45e1-9b1b-c6ba3988a59b','28866865-dad3-4956-9b29-ca814768ca0c',
                 'ef73313c-94ef-4ff8-9a93-357ee12e063e','d411c7b1-8d92-429d-b1c4-38cba2f3ac14')
)
select 'cars now JP' as part,
       string_agg(make || ' ' || model || ' ' || chassis_code, ', ' order by chassis_code) as value
from cars
union all select 'books that can now fill each car',
       string_agg(chassis_code || ' = ' || books_covering, ', ' order by chassis_code)
from cars
union all select 'the six M900 / M910 cars',
       '0 books, 0 waiting values, 0 approved values (no Tank / Justy / Thor book exists)'
union all select 'waiting values already on the eight cars',
       (select sum(waiting_on_car)::text from cars)
union all select 'approved values already on the eight cars',
       (select sum(approved_on_car)::text from cars)
union all select 'waiting values in the six Succeed books',
       (select count(*)::text from public.maintenance_manual_spec_row r
          join public.maintenance_manual m on m.id = r.manual_id
         where m.model = 'Succeed' and r.status = 'draft')
union all select 'cars queued for the car-match worker',
       (select count(*)::text from public.maintenance_manual_car_match
         where vehicle_catalog_id in ('ef73313c-94ef-4ff8-9a93-357ee12e063e',
                                      'd411c7b1-8d92-429d-b1c4-38cba2f3ac14'))
union all select 'verified versions / models / approved values',
       (select count(*) from public.vehicle_catalog c
          join lateral public.catalog_verification(array[c.id]) v on true
         where v.status = 'verified')::text || ' / ' ||
       (select models_verified from public.catalog_verification_summary())::text || ' / ' ||
       (select count(*) from public.maintenance_manual_spec_row where status = 'active')::text
union all select 'audit rows written by this fix',
       (select count(*)::text from public.dominion_audit_log where action = 'bu_eng_19_market_set')
union all select 'NCP160V start month',
       'missing: the three XP50-era Succeed books reach it by date; waiting values only, 0 approved (see the CHECK file)';

commit;
