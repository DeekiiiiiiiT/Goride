-- ============================================================================
-- BU-ENG-04 — three misfiled Toyota C-HR books, live project csfllzzastacofsvcdsc
-- Owner pastes this whole file into the Supabase SQL editor, once.
--
-- One transaction. A DATA FIX, not a migration: there is no file under
-- supabase/migrations and NO schema_migrations line (per CLAUDE.md, a data fix
-- is not logged there; nothing about the schema changes).
--
-- What it does, in order:
--   1. takes the 2022 C-HR book's values off the 2.0 hybrid car (MAXH10) they
--      were never for, and puts the catalogue's own numbers back on it;
--   2. moves the three books to the family their own pages print:
--        2017 JP hybrid book  -> ZYX10   (was NGX10 + extra NGX50)
--        2022 JP hybrid book  -> ZYX11   (was MAXH10 + extra NGX10)
--        2018 US 2.0 book     -> ZGX10   (was NGX10 + extra NGX50)
--      and sets the 2022 book's engine to 2ZR-FXE (page 485 prints it);
--   3. has the app's own approve function put the 2022 book's 29 values on the
--      one car that book really covers (ZYX11), not on MAXH10;
--   4. writes an audit line for everything it removes or changes, then prints a
--      short report.
--
-- Nothing is deleted from a book: every spec row stays. Values that cannot be
-- placed keep their row and say why (the 2018 US book's 29 values are already
-- "Set aside" with a reason and are left exactly as they are).
--
-- Read docs/manuals-bulk-upload-audit.md §0 BU-ENG-04 for the evidence.
-- Run docs/manuals_chr_refile_CHECK.sql afterwards to prove it.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Part 0 — what we expect to find. If the library is not in this shape, stop
-- with a plain error and change nothing (this is the second-run guard).
-- ----------------------------------------------------------------------------
do $$
declare
  v_b1 uuid := '4f3269da-803c-41d7-9dd2-349101c6be27';   -- 05b00488, 2017 JP 1.8 hybrid
  v_b2 uuid := 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f';   -- e35fe38d, 2022 JP 1.8 hybrid (file 2208)
  v_b3 uuid := '066ea17a-5fbf-4405-922d-29b94927acea';   -- 78f87109, 2018 US 2.0
  v_row public.maintenance_manual%ROWTYPE;
  v_family text;
  v_maxh10 uuid;
begin
  -- the three books, each on the family it is misfiled on today
  select * into v_row from public.maintenance_manual where id = v_b1;
  if not found or left(v_row.file_sha256, 8) <> '05b00488' then
    raise exception 'Book 05b00488 (2017 JP C-HR book) not found. Nothing changed.';
  end if;
  select p.code into v_family from public.vehicle_platform p where p.id = v_row.platform_id;
  if v_family is distinct from 'NGX10' then
    raise exception 'Book 05b00488 is on %, not NGX10 — this paste looks already applied. Nothing changed.', v_family;
  end if;

  select * into v_row from public.maintenance_manual where id = v_b2;
  if not found or left(v_row.file_sha256, 8) <> 'e35fe38d' then
    raise exception 'Book e35fe38d (2022 JP C-HR book) not found. Nothing changed.';
  end if;
  select p.code into v_family from public.vehicle_platform p where p.id = v_row.platform_id;
  if v_family is distinct from 'MAXH10' or v_row.engine_codes is distinct from array['M20A-FXS']::text[] then
    raise exception 'Book e35fe38d is on % with engine %, not MAXH10 / M20A-FXS — this paste looks already applied. Nothing changed.',
      v_family, v_row.engine_codes;
  end if;

  select * into v_row from public.maintenance_manual where id = v_b3;
  if not found or left(v_row.file_sha256, 8) <> '78f87109' then
    raise exception 'Book 78f87109 (2018 US C-HR book) not found. Nothing changed.';
  end if;
  select p.code into v_family from public.vehicle_platform p where p.id = v_row.platform_id;
  if v_family is distinct from 'NGX10' then
    raise exception 'Book 78f87109 is on %, not NGX10 — this paste looks already applied. Nothing changed.', v_family;
  end if;

  -- the three families the books belong to
  if not exists (select 1 from public.vehicle_platform where code = 'ZYX10')
     or not exists (select 1 from public.vehicle_platform where code = 'ZYX11')
     or not exists (select 1 from public.vehicle_platform where code = 'ZGX10') then
    raise exception 'The catalogue is missing ZYX10, ZYX11 or ZGX10. Nothing changed.';
  end if;

  -- the 2.0 hybrid car still carries the three numbers the 2022 book wrote on it
  select c.id into v_maxh10
  from public.vehicle_catalog c join public.vehicle_platform p on p.id = c.platform_id
  where p.code = 'MAXH10';
  if v_maxh10 is null then
    raise exception 'No MAXH10 car found. Nothing changed.';
  end if;
  if not exists (
    select 1 from public.vehicle_catalog
    where id = v_maxh10 and fuel_tank_capacity = 43 and engine_oil_capacity_l = 3.9 and coolant_capacity_l = 5.4
  ) then
    raise exception 'The MAXH10 car''s numbers are not the ones this fix was written for (expected 43 / 3.9 / 5.4). Nothing changed.';
  end if;

end $$;

-- ----------------------------------------------------------------------------
-- Part 1 — the 2022 book's values come off the 2.0 hybrid car (MAXH10)
-- The book prints ZYX11 / 2ZR-FXE (1.8 hybrid) on page 485; MAXH10 is the
-- 2.0 hybrid (M20A-FXS). Everything below was written by that book on that car.
-- ----------------------------------------------------------------------------
create temp table bu04_take (
  tbl text not null,
  id uuid not null,
  before jsonb not null
) on commit drop;

-- its 12 named values (fuel grade, oil, coolants, brake/transmission fluid, washer)
insert into bu04_take (tbl, id, before)
select 'catalog_spec_value', s.id, to_jsonb(s)
from public.catalog_spec_value s
where s.vehicle_catalog_id = '118a2911-58a8-4133-99ee-52af74e3469c'      -- MAXH10, JP, M20A-FXS
  and s.evidence_url = 'r2:private/maintenance-manuals/c89ad743-ef84-4cb7-b2bd-2710b8083d7f.pdf';

-- its 7 tyre rows (front 215/60R17 + 225/45R19 + 225/50R18, rear the same, spare T145/90D16)
insert into bu04_take (tbl, id, before)
select 'vehicle_tyre', t.id, to_jsonb(t)
from public.vehicle_tyre t
where t.vehicle_catalog_id = '118a2911-58a8-4133-99ee-52af74e3469c'
  and t.manual_id = 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f';

-- its 9 bulb rows
insert into bu04_take (tbl, id, before)
select 'vehicle_bulb', b.id, to_jsonb(b)
from public.vehicle_bulb b
where b.vehicle_catalog_id = '118a2911-58a8-4133-99ee-52af74e3469c'
  and b.manual_id = 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f';

-- every removed row is kept in the audit log, with its whole old row
insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
       'bu_eng_04_undo',
       tbl,
       id::text,
       before,
       jsonb_build_object(
         'removed', true,
         'reason', 'BU-ENG-04: written by the 2022 C-HR book, which is a ZYX11 2ZR-FXE (1.8 hybrid) book, on a MAXH10 2.0 hybrid car it is not for'
       )
from bu04_take;

delete from public.catalog_spec_value where id in (select id from bu04_take where tbl = 'catalog_spec_value');
delete from public.vehicle_tyre        where id in (select id from bu04_take where tbl = 'vehicle_tyre');
delete from public.vehicle_bulb        where id in (select id from bu04_take where tbl = 'vehicle_bulb');

-- the catalogue's own numbers, as they were before that book wrote on the car
insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
values ('8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
        'bu_eng_04_undo',
        'vehicle_catalog',
        '118a2911-58a8-4133-99ee-52af74e3469c',
        jsonb_build_object('fuel_tank_capacity', 43, 'engine_oil_capacity_l', 3.9, 'coolant_capacity_l', 5.4,
                           'note', 'numbers the 2022 C-HR book wrote on the MAXH10 car'),
        jsonb_build_object('fuel_tank_capacity', 45, 'engine_oil_capacity_l', 4.2, 'coolant_capacity_l', 6.5,
                           'note', 'the catalogue''s own numbers, put back'));

update public.vehicle_catalog
set fuel_tank_capacity  = 45,
    engine_oil_capacity_l = 4.2,
    coolant_capacity_l   = 6.5,
    updated_at = now()
where id = '118a2911-58a8-4133-99ee-52af74e3469c';

-- ----------------------------------------------------------------------------
-- Part 2 — move the three books to their right family (and the 2022 book's engine)
-- Each row is logged whole before/after.
-- ----------------------------------------------------------------------------
insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid, 'bu_eng_04_refile', 'maintenance_manual', m.id::text,
       jsonb_build_object('platform', p.code,
                          'extra_platforms', (select coalesce(jsonb_agg(p2.code), '[]'::jsonb) from public.vehicle_platform p2 where p2.id = any(m.extra_platform_ids)),
                          'engine_codes', m.engine_codes,
                          'run', jsonb_build_array(m.year_from, m.month_from, m.year_to, m.month_to)),
       case
         when left(m.file_sha256, 8) = '05b00488' then jsonb_build_object('platform', 'ZYX10', 'extra_platforms', '[]'::jsonb, 'engine_codes', array['2ZR-FXE'], 'run', jsonb_build_array(2016, 12, 2023, null))
         when left(m.file_sha256, 8) = 'e35fe38d' then jsonb_build_object('platform', 'ZYX11', 'extra_platforms', '[]'::jsonb, 'engine_codes', array['2ZR-FXE'], 'run', jsonb_build_array(2022, 8, 2023, 9))
         else jsonb_build_object('platform', 'ZGX10', 'extra_platforms', '[]'::jsonb, 'engine_codes', array['3ZR-FAE'], 'run', jsonb_build_array(2016, null, 2023, null))
       end
from public.maintenance_manual m
join public.vehicle_platform p on p.id = m.platform_id
where m.id in ('4f3269da-803c-41d7-9dd2-349101c6be27',
               'c89ad743-ef84-4cb7-b2bd-2710b8083d7f',
               '066ea17a-5fbf-4405-922d-29b94927acea');

-- 1. the 2017 JP hybrid book: ZYX10 (2016-11 → 2019-09), one engine, JP.
--    Its own values (pp. 416–420, 458) are the 1.8 hybrid's sheet: 43 L tank,
--    3.9 / 4.2 L oil, 5.4 L engine + 1.4 L power-control-unit coolant, ATF WS.
update public.maintenance_manual
set platform_id        = (select id from public.vehicle_platform where code = 'ZYX10'),
    extra_platform_ids = array[]::uuid[],
    updated_at         = now()
where id = '4f3269da-803c-41d7-9dd2-349101c6be27';

-- 2. the 2022 JP hybrid book: ZYX11 (2019-10 → 2023-09), 2ZR-FXE, JP.
--    Page 485 of the file prints 型式 ZYX11 / 2ZR-FXE (1.8 L petrol hybrid) / 1NM / FF.
--    Its run ends where ZYX11 ends (Sep 2023), so it cannot reach the later ZYX20.
update public.maintenance_manual
set platform_id        = (select id from public.vehicle_platform where code = 'ZYX11'),
    extra_platform_ids = array[]::uuid[],
    engine_codes       = array['2ZR-FXE'],
    engine_note        = 'From the book itself: page 485 prints 型式 ZYX11, 2ZR-FXE (1.8 L petrol hybrid), 1NM, FF. Re-filed 29 Nov 2026 (BU-ENG-04).',
    year_from          = 2022,
    month_from         = 8,
    year_to            = 2023,
    month_to           = 9,
    updated_at         = now()
where id = 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f';

-- 3. the 2018 US 2.0 book: ZGX10, the only 3ZR-FAE 2.0 petrol C-HR family.
--    The catalogue has no US-market C-HR, so this book fills no car at all; it
--    stops claiming the 1.2 turbo families. Its 29 values stay "Set aside".
update public.maintenance_manual
set platform_id        = (select id from public.vehicle_platform where code = 'ZGX10'),
    extra_platform_ids = array[]::uuid[],
    updated_at         = now()
where id = '066ea17a-5fbf-4405-922d-29b94927acea';

-- ----------------------------------------------------------------------------
-- Part 3 — put the 2022 book's 29 values on the one car it really covers
-- (ZYX11, JP, 2ZR-FXE, eCVT). Done by the app's own approve function, so the
-- same rules run as a normal approval: the book must cover the car
-- (mm_manual_covers_car: model, dates, engine, market) and no newer edition may
-- already give that figure. Every remark in this book is a part word
-- ("Power control unit", "Gasoline engine"); a 2ZR-FXE hybrid has both, so each
-- value belongs to this one car. A value that fails a rule stops the whole
-- transaction instead of being guessed.
-- ----------------------------------------------------------------------------
do $$
declare
  v_b2 uuid := 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f';
  v_car uuid;
  v_actor uuid;
  r record;
  v_written integer;
  v_done integer := 0;
begin
  select c.id into v_car
  from public.vehicle_catalog c join public.vehicle_platform p on p.id = c.platform_id
  where p.code = 'ZYX11';
  if v_car is null then
    raise exception 'No ZYX11 car found. Nothing changed.';
  end if;

  if public.mm_manual_covers_car(v_b2, v_car) is not null then
    raise exception 'The 2022 book still does not cover ZYX11: %. Nothing changed.', public.mm_manual_covers_car(v_b2, v_car);
  end if;

  update public.maintenance_manual_spec_row
  set status       = 'draft',
      version_ids  = array[v_car],
      updated_at   = now()
  where manual_id = v_b2
    and status    = 'active';

  for r in
    select id, verified_by from public.maintenance_manual_spec_row
    where manual_id = v_b2 and status = 'draft'
    order by kind, key, evidence_page
  loop
    v_actor := coalesce(r.verified_by, (select checked_by from public.maintenance_manual where id = v_b2));
    select count(*) into v_written
    from public.maintenance_manual_spec_approve(r.id, array[v_car], v_actor);
    v_done := v_done + 1;
  end loop;

  if v_done <> 29 then
    raise exception 'Expected 29 values in the 2022 book, placed %. Nothing changed.', v_done;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- Part 4 — the report the editor shows
-- ----------------------------------------------------------------------------
select 'books' as part, b.book, b.family, b.engine_codes, b.run, b.extra
from (
  select left(m.file_sha256, 8) as book,
         p.code as family,
         m.engine_codes::text as engine_codes,
         concat_ws(' ', m.year_from, m.month_from, '–', m.year_to, m.month_to) as run,
         (select coalesce(string_agg(p2.code, ','), '-') from public.vehicle_platform p2 where p2.id = any(m.extra_platform_ids)) as extra
  from public.maintenance_manual m
  join public.vehicle_platform p on p.id = m.platform_id
  where m.id in ('4f3269da-803c-41d7-9dd2-349101c6be27',
                 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f',
                 '066ea17a-5fbf-4405-922d-29b94927acea')
) b
union all
select '2022 book values on ZYX11',
       (count(*) filter (where r.status = 'active'))::text || ' active / ' || count(*)::text || ' rows',
       '-', '-', '-', '-'
from public.maintenance_manual_spec_row r
where r.manual_id = 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f'
  and r.version_ids @> array['fe21ed11-e254-42ed-b19b-a2cc2807b9b9']::uuid[]
union all
select '2022 book values left on MAXH10 (must be 0)',
       count(*)::text, '-', '-', '-', '-'
from public.maintenance_manual_spec_row r
where r.manual_id = 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f'
  and r.version_ids @> array['118a2911-58a8-4133-99ee-52af74e3469c']::uuid[]
union all
select 'MAXH10 car', concat('tank ', c.fuel_tank_capacity, ' L · oil ', c.engine_oil_capacity_l, ' L · coolant ', c.coolant_capacity_l, ' L'),
       v.status, '-', '-', v.coverage::text
from public.vehicle_catalog c
join lateral public.catalog_verification(array[c.id]) v on true
where c.id = '118a2911-58a8-4133-99ee-52af74e3469c';

commit;
