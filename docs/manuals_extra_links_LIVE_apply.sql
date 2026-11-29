-- ============================================================================
-- BU-ENG-10 — the extra family links that could never be filled
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the
-- Supabase SQL editor, once.
--
-- One transaction. A DATA FIX, not a migration: no file under supabase/migrations
-- and NO schema_migrations line (per CLAUDE.md a data fix is not logged there).
--
-- Re-counted live on 29 Nov 2026, right before this file was written: 17 extra
-- family links were flagged as reaching no car the book can fill. Each one was
-- checked against the book's own printed 型式 table (read locally with pdf.js and
-- the repo's CJK cmaps). 14 of them are right and only needed the car's market;
-- the other 3 were fine already. None of the 17 links is wrong, so none is removed:
--
--   12 HiAce books -> TRH200V   every one of the 12 books prints
--                               "型式 TRH200V / 1TR-FE (2.0L ガソリン)" in its
--                               仕様一覧 (2010 p.369, 2011 p.369, 2013 p.391,
--                               2014 p.399, 2016 p.407, 2017 p.411, 2018 p.465,
--                               2019 p.465, 2020 p.519, 2021 p.492, 2022 p.490,
--                               2024 p.492). Verdict (b): the link is right; the
--                               car had no market, so mm_manual_covers_car()
--                               refused it. The market is set here.
--    2 Probox books -> NCP58G   both books print "型式 NCP58G / NCP59G / NCP50V"
--                               in the Probox wagon/van table (2010 p.331,
--                               2012 p.351). Verdict (b): the link is right; the
--                               car (catalogued as Toyota Succeed) had no market.
--                               Its market is set here too. NOTE: the values
--                               still cannot land on it, because the rule matches
--                               the book's model ("Probox") with the car's
--                               ("Succeed"); that is a code question, reported,
--                               not fixed here.
--    3 Roomy books -> M910-4WD-FAMILY
--                               NOT dead: the family has no car of its own but 5
--                               under its three children (M910A Roomy 4WD x2,
--                               M910F Justy, M910S Thor, M910A Tank), and the
--                               three books fill the Roomy 4WD cars through it
--                               (2019 book -> the 2016-2020 Roomy 4WD, the two
--                               2021 books -> the 2020+ one). Left exactly as is.
--
-- Found while checking, and fixed in the same paste: the 12 HiAce books' OWN
-- families are blocked the same way. GDH201V (1GD-FTV) and KDH201V (1KD-FTV) have
-- no market either, so before this paste those 12 books filled nothing at all.
-- Their 型式 tables print both codes (KDH201V in the 2010-2017 books, GDH201V in
-- the 2018-2024 books). Their market is set here from the same evidence.
--
-- Left alone on purpose: the Tank / Justy / Thor cars (M900A/M910A/M900F/M910F/
-- M900S/M910S). No book in the library is a Tank, Justy or Thor book and none
-- prints their codes, so nothing proves their market; they are listed in
-- docs/manuals_extra_links_CHECK.sql instead of guessed.
--
-- What the paste does:
--   1. refuses to run unless the library is in the shape this fix was written for
--      (and stops a second run);
--   2. sets market = JP, market_source = 'manual' on four cars, with the evidence
--      written on each row, and keeps every whole old and new row in
--      dominion_audit_log (action bu_eng_10_market_set);
--   3. prints a short report.
--
-- It does not approve anything, does not move a value and does not touch a book.
-- The cars' market change queues them for the car-match worker (the trigger does
-- that): the books' waiting values are placed again on the check screens, and any
-- approved value a covering book already holds is added — none of these 14 books
-- has an approved value today (0 approved / 1,539 waiting in the library).
--
-- Read docs/manuals-bulk-upload-audit.md §0 BU-ENG-10 for the evidence.
-- Run docs/manuals_extra_links_CHECK.sql afterwards to prove it.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Part 0 — what we expect to find. If the library is not in this shape, stop
-- with a plain error and change nothing (this is also the second-run guard).
-- ----------------------------------------------------------------------------
do $$
declare
  v_cars text[] := array['37a5d48f-602a-464c-bf0b-a9ead06e4691',  -- TRH200V, Toyota Hiace, 1TR-FE
                         '0a54abe5-9763-4f41-abbb-6a9f782724f0',  -- GDH201V, Toyota Hiace, 1GD-FTV
                         'e1709502-f970-4a1d-a470-f49bd0d009f6',  -- KDH201V, Toyota Hiace, 1KD-FTV
                         '3f2eb434-7782-4ab8-b774-658f5f9c586e']; -- NCP58G, Toyota Succeed, 1NZ-FE
  v_null integer;
  v_set integer;
  v_links integer;
  v_bad integer;
begin
  -- 1. the four cars, exactly as they are today: right family, right chassis code, no market
  select count(*) into v_null
  from public.vehicle_catalog c
  join public.vehicle_platform p on p.id = c.platform_id
  join (values ('37a5d48f-602a-464c-bf0b-a9ead06e4691', 'TRH200V'),
               ('0a54abe5-9763-4f41-abbb-6a9f782724f0', 'GDH201V'),
               ('e1709502-f970-4a1d-a470-f49bd0d009f6', 'KDH201V'),
               ('3f2eb434-7782-4ab8-b774-658f5f9c586e', 'NCP58G')) want(id, code)
    on want.id = c.id::text
  where p.code = want.code
    and c.chassis_code = want.code
    and coalesce(nullif(btrim(c.market), ''), '') = '';
  if v_null = 0 then
    raise exception 'None of the four cars is on "no market" any more - this paste looks already applied. Nothing changed.';
  end if;
  if v_null <> 4 then
    raise exception 'Expected 4 cars with no market, found %. Something else changed them. Nothing changed.', v_null;
  end if;

  select count(*) into v_set
  from public.vehicle_catalog
  where id = any (v_cars::uuid[]) and nullif(btrim(market), '') is not null;
  if v_set > 0 then
    raise exception '% of the four cars already has a market - this paste looks already applied. Nothing changed.', v_set;
  end if;

  -- 2. the 17 extra links are still there, and belong to the books this fix names
  select count(*) into v_links
  from public.maintenance_manual m
  cross join lateral unnest(m.extra_platform_ids) e(id)
  join public.vehicle_platform p on p.id = e.id
  where p.code in ('TRH200V', 'NCP58G', 'M910-4WD-FAMILY');
  if v_links <> 17 then
    raise exception 'Expected 17 extra links (12 TRH200V, 2 NCP58G, 3 M910), found %. Nothing changed.', v_links;
  end if;

  select count(*) into v_bad
  from public.maintenance_manual m
  cross join lateral unnest(m.extra_platform_ids) e(id)
  join public.vehicle_platform p on p.id = e.id
  where p.code = 'TRH200V'
    and not (coalesce(m.market, '') = 'JP' and exists (select 1 from public.vehicle_platform b where b.code = 'TRH200V' and b.id = p.id)
             and left(m.file_sha256, 8) in ('e7355ac8','aec0fb2d','6d5a2597','8afe09e0','9c8fb6e5','831a5481',
                                            '70c7f1d7','eded99b7','12a9ba50','6144876d','cd43118c','7bb35fe5'));
  if v_bad <> 0 then
    raise exception '% TRH200V link(s) are not on the 12 Japanese HiAce books this fix was written for. Nothing changed.', v_bad;
  end if;

  select count(*) into v_bad
  from public.maintenance_manual m
  cross join lateral unnest(m.extra_platform_ids) e(id)
  join public.vehicle_platform p on p.id = e.id
  where p.code = 'NCP58G'
    and not (coalesce(m.market, '') = 'JP' and left(m.file_sha256, 8) in ('6284ffbc','a664f0ec'));
  if v_bad <> 0 then
    raise exception '% NCP58G link(s) are not on the two Japanese Probox books this fix was written for. Nothing changed.', v_bad;
  end if;

  select count(*) into v_bad
  from public.maintenance_manual m
  cross join lateral unnest(m.extra_platform_ids) e(id)
  join public.vehicle_platform p on p.id = e.id
  where p.code = 'M910-4WD-FAMILY'
    and not (coalesce(m.market, '') = 'JP' and left(m.file_sha256, 8) in ('fe6960f4','a47f7892','a7238593'));
  if v_bad <> 0 then
    raise exception '% M910 link(s) are not on the three Japanese Roomy books. Nothing changed.', v_bad;
  end if;

  -- 3. the M910 family is a real 4WD parent family, not a leftover: it must still
  --    have its three children and the cars under them, otherwise removing it
  --    rather than keeping it would be the right thing and this fix is wrong.
  select count(*) into v_bad
  from public.vehicle_platform p
  where p.parent_id = 'be7dbe11-b289-4623-9e78-b591bade15b1'
    and exists (select 1 from public.vehicle_catalog c where c.platform_id = p.id);
  if v_bad <> 3 then
    raise exception 'M910-4WD-FAMILY no longer has its three children with cars (found %). This fix was written for a real 4WD family. Nothing changed.', v_bad;
  end if;

  raise notice 'BU-ENG-10 guard OK: 4 cars with no market, 17 links, M910 family intact';
end $$;

-- ----------------------------------------------------------------------------
-- Part 1 — the four cars get the market their books prove
-- Every changed row is kept whole (the whole old row and the whole new row).
-- ----------------------------------------------------------------------------
create temp table bu10_market (
  car_id uuid primary key,
  evidence text not null
) on commit drop;

insert into bu10_market (car_id, evidence) values
  ('37a5d48f-602a-464c-bf0b-a9ead06e4691',
   '型式 TRH200V 1TR-FE (2.0L petrol) — printed in all 12 JP HiAce books, 2010 p.369 to 2024 p.492'),
  ('0a54abe5-9763-4f41-abbb-6a9f782724f0',
   '型式 GDH201V 1GD-FTV (2.8L diesel) — printed in the JP HiAce books 2018-2024 (e.g. 2018 p.465)'),
  ('e1709502-f970-4a1d-a470-f49bd0d009f6',
   '型式 KDH201V 1KD-FTV (3.0L diesel) — printed in the JP HiAce books 2010-2017 (e.g. 2010 p.369)'),
  ('3f2eb434-7782-4ab8-b774-658f5f9c586e',
   '型式 NCP58G — printed in both JP Probox Van & Wagon books (2010 p.331, 2012 p.351)');

insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
       'bu_eng_10_market_set',
       'vehicle_catalog',
       c.id::text,
       to_jsonb(c),
       to_jsonb(c) || jsonb_build_object(
         'market', 'JP',
         'market_source', 'manual',
         'market_evidence', m.evidence,
         'market_set_by', '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
         'market_set_at', now())
from public.vehicle_catalog c
join bu10_market m on m.car_id = c.id;

update public.vehicle_catalog c
set market           = 'JP',
    market_source    = 'manual',
    market_evidence  = m.evidence,
    market_set_by    = '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
    market_set_at    = now(),
    updated_at       = now()
from bu10_market m
where c.id = m.car_id;

-- ----------------------------------------------------------------------------
-- Part 2 — the report the editor shows
-- ----------------------------------------------------------------------------
with cars as (
  select c.id, c.make, c.model, p.code as family, c.engine_code,
         (select count(*) from public.maintenance_manual b
           where public.mm_manual_covers_car(b.id, c.id) is null) as books_covering
  from public.vehicle_catalog c join public.vehicle_platform p on p.id = c.platform_id
  where c.id in ('37a5d48f-602a-464c-bf0b-a9ead06e4691','0a54abe5-9763-4f41-abbb-6a9f782724f0',
                 'e1709502-f970-4a1d-a470-f49bd0d009f6','3f2eb434-7782-4ab8-b774-658f5f9c586e')
)
select 'links that can now be filled' as part,
       (select count(*)::text from public.maintenance_manual m
          cross join lateral unnest(m.extra_platform_ids) e(id)
          join public.vehicle_platform p on p.id = e.id
         where p.code = 'TRH200V') || ' HiAce -> TRH200V' as value
union all select 'links kept, still blocked by the model name',
       (select count(*)::text from public.maintenance_manual m
          cross join lateral unnest(m.extra_platform_ids) e(id)
          join public.vehicle_platform p on p.id = e.id
         where p.code = 'NCP58G') || ' Probox -> NCP58G (catalogued as Succeed: "it is another model")'
union all select 'links left exactly as they are',
       (select count(*)::text from public.maintenance_manual m
          cross join lateral unnest(m.extra_platform_ids) e(id)
          join public.vehicle_platform p on p.id = e.id
         where p.code = 'M910-4WD-FAMILY') || ' Roomy -> M910-4WD-FAMILY (already fills the Roomy 4WD cars)'
union all select 'links removed', '0 (none was wrong)'
union all select 'market set', string_agg(family || ' (' || engine_code || ') = ' || books_covering_books || ' books', ' · ' order by family)
from (select family, engine_code, books_covering::text as books_covering_books from cars) x
union all select 'verified versions / models / approved values',
       (select count(*) from public.vehicle_catalog c
          join lateral public.catalog_verification(array[c.id]) v on true
         where v.status = 'verified')::text || ' / ' ||
       (select models_verified from public.catalog_verification_summary())::text || ' / ' ||
       (select count(*) from public.maintenance_manual_spec_row where status = 'active')::text
union all select 'cars queued for the car-match worker',
       (select count(*)::text from public.maintenance_manual_car_match
         where vehicle_catalog_id in ('37a5d48f-602a-464c-bf0b-a9ead06e4691','0a54abe5-9763-4f41-abbb-6a9f782724f0',
                                      'e1709502-f970-4a1d-a470-f49bd0d009f6','3f2eb434-7782-4ab8-b774-658f5f9c586e'))
union all select 'audit rows written by this fix',
       (select count(*)::text from public.dominion_audit_log where action = 'bu_eng_10_market_set');

commit;
