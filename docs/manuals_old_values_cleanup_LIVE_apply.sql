-- ============================================================================
-- BU-ENG-09 — old library values that sit on cars their book cannot prove
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the
-- Supabase SQL editor, once.
--
-- One transaction. A DATA FIX, not a migration: there is no file under
-- supabase/migrations and NO schema_migrations line (per CLAUDE.md, a data fix
-- is not logged there; nothing about the schema changes).
--
-- The rule: a value stays only where public.mm_manual_covers_car(book, car) is
-- null. Re-counted live on 29 Nov 2026: 31 catalog_spec_value rows, from two books.
--   3cdca9d1  Toyota C-HR book, EU, 8NR-FTS, 2016-2023 — 9 rows
--             headlight HIR2 (high + low) and tyre 225/50R18 95V on three
--             Japanese C-HR cars (2 x NGX10 JP, 1 x NGX50 JP).
--             Why not: "the book is for EU cars, and this car is JP".
--   fe6960f4  Toyota Roomy 2019 book, JP, 1KR-FE + 1KR-VET, 2018-11 → 2020-08 — 22 rows
--             coolant 5 / 4.4 L and transmission fluid 6.4 / 5.8 L on the two
--             Roomy cars built 2020-09 onward (the book predates them):
--             "it was built outside the book's dates";
--             headlamp H4 (high + low) and tyre 165/65R14 on six Tank / Justy /
--             Thor cars in the M900 / M910 families whose market is not proven:
--             "it is another model" (a Roomy book cannot prove a Tank).
--
-- What it does, in order:
--   1. refuses to run unless the library is in the shape this fix was written for
--      (the same check stops a second run);
--   2. removes those 31 rows, each one kept whole in dominion_audit_log
--      (action bu_eng_09_remove_value, before = the entire old row);
--   3. takes the EU C-HR book's extra family NGX50 off it: the only car in NGX50
--      is the JP 4WD one, which a EU book can never fill;
--   4. prints a short report.
--
-- What it does NOT do, and why (all checked live on 29 Nov 2026):
--   * No vehicle_catalog column is put back. The two Roomy cars' numbers were also
--     written by the Roomy 2021 book (a47f7892), which covers them, with the same
--     figures (5 L / 6.4 L and 4.4 L / 5.8 L); the six Tank / Justy / Thor cars'
--     coolant, oil and tank columns are already null (the 28 Nov 2026 repair,
--     action spec_restore); the three JP C-HR cars' numbers come from the Japanese
--     C-HR books that cover them.
--   * No vehicle_tyre or vehicle_bulb row is touched: every one of them sits on a
--     car its book covers (checked live: 0 exceptions). The JP C-HR books give the
--     same HIR2/55 W lamp and the same 225/50R18 95V tyre on those three cars.
--   * Nothing is deleted from any book: maintenance_manual_spec_row is not touched
--     at all (207 approved values before and after).
--   * "Verified" cannot change: catalog_verification counts only
--     maintenance_manual_spec_row from a book that covers the car. These 31 are
--     catalog_spec_value rows (the car page's maker-document facts) and no spec row
--     stands behind any of them.
--
-- Read docs/manuals-bulk-upload-audit.md §0 BU-ENG-09 for the evidence.
-- Run docs/manuals_old_values_cleanup_CHECK.sql afterwards to prove it.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Part 0 — what we expect to find. If the library is not in this shape, stop
-- with a plain error and change nothing (this is also the second-run guard).
-- ----------------------------------------------------------------------------
do $$
declare
  v_b_eu uuid := '82eb6ba9-4ad4-4700-8707-ae4a6af3c248';      -- 3cdca9d1, C-HR book, EU
  v_b_roomy uuid := '8d01c2c7-df29-437e-85a9-e5d93fdeb7aa';   -- fe6960f4, Roomy 2019 book, JP
  v_rows integer;
  v_other integer;
  v_extra uuid[];
  v_bad integer;
begin
  -- 1. the two books, by their own file hash and market
  if not exists (select 1 from public.maintenance_manual
                  where id = v_b_eu and left(file_sha256, 8) = '3cdca9d1' and market = 'EU') then
    raise exception 'The EU C-HR book (3cdca9d1) was not found. Nothing changed.';
  end if;
  if not exists (select 1 from public.maintenance_manual
                  where id = v_b_roomy and left(file_sha256, 8) = 'fe6960f4' and market = 'JP') then
    raise exception 'The Roomy 2019 book (fe6960f4) was not found. Nothing changed.';
  end if;

  -- 2. exactly the 31 rows this fix was written for — and every one of them from
  --    these two books. 0 means the paste has already run.
  select count(*) into v_rows
  from public.catalog_spec_value s
  join public.maintenance_manual m on s.evidence_url = 'r2:private/' || m.file_key
  join public.vehicle_catalog c on c.id = s.vehicle_catalog_id
  where public.mm_manual_covers_car(m.id, c.id) is not null;

  if v_rows = 0 then
    raise exception 'No unproven value is left in the library - this paste looks already applied. Nothing changed.';
  end if;
  if v_rows <> 31 then
    raise exception 'Expected 31 unproven values to clean, found %. Nothing changed.', v_rows;
  end if;

  select count(*) into v_other
  from public.catalog_spec_value s
  join public.maintenance_manual m on s.evidence_url = 'r2:private/' || m.file_key
  join public.vehicle_catalog c on c.id = s.vehicle_catalog_id
  where public.mm_manual_covers_car(m.id, c.id) is not null
    and m.id not in (v_b_eu, v_b_roomy);
  if v_other <> 0 then
    raise exception '% unproven value(s) come from a book this fix does not cover. Nothing changed.', v_other;
  end if;

  -- 3. the EU book still claims NGX50 as an extra family
  select extra_platform_ids into v_extra from public.maintenance_manual where id = v_b_eu;
  if not exists (select 1 from public.vehicle_platform p where p.code = 'NGX50' and p.id = any(v_extra)) then
    raise exception 'The EU C-HR book no longer lists NGX50 - this paste looks already applied. Nothing changed.';
  end if;

  -- 4. no column is owed a restore.
  --    The six Tank / Justy / Thor cars have no proven market, so no book can fill
  --    them: their coolant / oil / tank columns are already null (28 Nov repair).
  select count(*) into v_bad
  from public.vehicle_catalog c
  where c.id in ('a72af492-48f6-420f-92b3-69452f01c186',   -- Tank  M900A, no market
                 '05d10289-3147-4092-9497-dabb039a08ed',   -- Tank  M910A, no market
                 '0c9cc8e9-d65f-4672-b554-ff4f06c800b9',   -- Justy M900F, no market
                 '5b6e5880-1e2a-4add-82ef-507f143f2165',   -- Justy M910F, no market
                 '771cb0f3-0842-45e1-9b1b-c6ba3988a59b',   -- Thor  M900S, no market
                 '28866865-dad3-4956-9b29-ca814768ca0c')   -- Thor  M910S, no market
    and (c.coolant_capacity_l is not null or c.engine_oil_capacity_l is not null or c.fuel_tank_capacity is not null);
  if v_bad <> 0 then
    raise exception '% Tank / Justy / Thor car(s) still carry a number from a book that cannot prove them. Restore those columns first; nothing changed.', v_bad;
  end if;

  -- 5. and the five marketed cars of these rows still carry the numbers a book that
  --    covers them gives (fuel, oil and coolant), so nothing is owed there either.
  select count(*) into v_bad
  from public.vehicle_catalog c
  where c.id in ('007d4cad-f47f-41d1-8354-442108af3902',   -- Roomy 1KR-VET, 2020-09 →, JP
                 '3ed7c48e-76f2-4024-92f5-ac291a8dff87',   -- Roomy 1KR-FE,  2020-09 →, JP
                 '945784c0-816d-44cf-9efb-7073d1e9ca3b',   -- C-HR JP, 2019-10 → 2023-09
                 'd3164227-aa28-43ec-9f4d-dd507ccec30a',   -- C-HR JP, 2016-11 → 2019-09
                 '3a167c66-346f-4122-a957-324a368e0822')   -- C-HR NGX50 JP, 2016-11 → 2019-09
    and not (coalesce(c.fuel_tank_capacity, -1) in (36, 50)
             and coalesce(c.engine_oil_capacity_l, -1) in (2.9, 3.7)
             and coalesce(c.coolant_capacity_l, -1) in (4.4, 5, 6.5));
  if v_bad <> 0 then
    raise exception '% car(s) hold numbers this fix was not written for (expected 36/50 L tank, 2.9/3.7 L oil, 4.4/5/6.5 L coolant). Nothing changed.', v_bad;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- Part 1 — the 31 rows come out, each one kept whole in the audit log
-- ----------------------------------------------------------------------------
create temp table bu09_take (
  id uuid not null,
  before jsonb not null
) on commit drop;

insert into bu09_take (id, before)
select s.id, to_jsonb(s)
from public.catalog_spec_value s
join public.maintenance_manual m on s.evidence_url = 'r2:private/' || m.file_key
join public.vehicle_catalog c on c.id = s.vehicle_catalog_id
where public.mm_manual_covers_car(m.id, c.id) is not null;

insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,   -- the owner, as BU-ENG-04 used
       'bu_eng_09_remove_value',
       'catalog_spec_value',
       t.id::text,
       t.before,
       jsonb_build_object(
         'removed', true,
         'reason', 'BU-ENG-09: an old-style claim on a car its book cannot prove (mm_manual_covers_car is not null). The whole row is in this before column; nothing is lost.'
       )
from bu09_take t;

delete from public.catalog_spec_value
where id in (select id from bu09_take);

-- ----------------------------------------------------------------------------
-- Part 2 — the EU C-HR book stops claiming NGX50
-- Its only NGX50 car is the Japanese 4WD one (2016-11 → 2019-09); a EU book can
-- never fill it. The book keeps NGX10, its own family, where its own car sits.
-- ----------------------------------------------------------------------------
insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
       'bu_eng_09_ngx50_unlink',
       'maintenance_manual',
       m.id::text,
       jsonb_build_object('platform', p.code,
                          'extra_platforms', (select coalesce(jsonb_agg(p2.code order by p2.code), '[]'::jsonb)
                                                from public.vehicle_platform p2 where p2.id = any(m.extra_platform_ids))),
       jsonb_build_object('platform', p.code, 'extra_platforms', '[]'::jsonb)
from public.maintenance_manual m
join public.vehicle_platform p on p.id = m.platform_id
where m.id = '82eb6ba9-4ad4-4700-8707-ae4a6af3c248';

update public.maintenance_manual
set extra_platform_ids = array[]::uuid[],
    updated_at = now()
where id = '82eb6ba9-4ad4-4700-8707-ae4a6af3c248';

-- ----------------------------------------------------------------------------
-- Part 3 — the report the editor shows
-- ----------------------------------------------------------------------------
select 'values removed' as part, count(*)::text as value from bu09_take
union all
select 'unproven values left in the library (must be 0)',
       (select count(*)::text
          from public.catalog_spec_value s
          join public.maintenance_manual m on s.evidence_url = 'r2:private/' || m.file_key
          join public.vehicle_catalog c on c.id = s.vehicle_catalog_id
         where public.mm_manual_covers_car(m.id, c.id) is not null)
union all
select 'EU C-HR book families',
       (select p.code || ' (extra: ' ||
                 coalesce((select string_agg(p2.code, ',') from public.vehicle_platform p2 where p2.id = any(m.extra_platform_ids)), 'none') || ')'
          from public.maintenance_manual m join public.vehicle_platform p on p.id = m.platform_id
         where m.id = '82eb6ba9-4ad4-4700-8707-ae4a6af3c248')
union all
select 'verified versions / verified models / approved values',
       (select count(*) from public.vehicle_catalog c
          join lateral public.catalog_verification(array[c.id]) v on true
         where v.status = 'verified')::text || ' / ' ||
       (select models_verified from public.catalog_verification_summary())::text || ' / ' ||
       (select count(*) from public.maintenance_manual_spec_row where status = 'active')::text
union all
select 'audit rows written by this fix',
       (select count(*)::text from public.dominion_audit_log where action like 'bu_eng_09%');

commit;
