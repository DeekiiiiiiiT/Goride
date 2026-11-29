-- ============================================================================
-- BU-ENG-12 — the 2010 and 2012 Probox books end in August 2014, not "2014"
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the
-- Supabase SQL editor, once. A DATA FIX: no migration file, no schema_migrations line.
--
-- The 1st-generation Probox ends 2014-08 (catalogue rows NCP50V / NCP51V / NCP55V,
-- and the new Probox NCP52V / NCP58G / NCP59G). The two books' run was saved as
-- "2014" with no month (the Succeed NCP58G row has no months), so the rule read it
-- as December 2014 and let both books tick their waiting values on the 2nd-gen
-- Probox (NCP160V / NCP165V, built from 2014-09): 73 + 71 values. Nothing is
-- approved (0 active rows on either book), so no car was changed.
--
-- This sets month_to = 8 on both books, keeps the old rows whole in the audit log,
-- and reports. Claude then re-saves each book's country (JP) through the app so
-- retickDrafts takes the values off the 2nd-gen cars.
-- ============================================================================

begin;

do $$
declare
  v_n integer;
begin
  select count(*) into v_n
  from public.maintenance_manual
  where id in ('ceea101f-770c-4ae0-81ad-6b207e58f2fc', '460cb62e-ea7f-45c2-938e-947b282db4a3')
    and model = 'Probox' and market = 'JP'
    and year_to = 2014 and month_to is null;
  if v_n = 0 then
    raise exception 'Both Probox books already end in a month - this paste looks already applied. Nothing changed.';
  end if;
  if v_n <> 2 then
    raise exception 'Expected the 2010 and 2012 Probox books ending "2014" with no month; found %. Nothing changed.', v_n;
  end if;

  select count(*) into v_n
  from public.maintenance_manual_spec_row
  where manual_id in ('ceea101f-770c-4ae0-81ad-6b207e58f2fc', '460cb62e-ea7f-45c2-938e-947b282db4a3')
    and status = 'active';
  if v_n <> 0 then
    raise exception '% value(s) of these books are already approved. Check them before changing the run. Nothing changed.', v_n;
  end if;

  select count(*) into v_n
  from public.vehicle_catalog
  where make = 'Toyota' and model = 'Probox'
    and chassis_code in ('NCP50V', 'NCP51V', 'NCP55V')
    and production_end_year = 2014 and production_end_month = 8;
  if v_n <> 3 then
    raise exception 'Expected the three 1st-gen Probox vans to end 2014-08; found %. Nothing changed.', v_n;
  end if;
end $$;

insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
       'bu_eng_12_run_end',
       'maintenance_manual',
       m.id::text,
       to_jsonb(m),
       to_jsonb(m) || jsonb_build_object('month_to', 8,
         'reason', 'BU-ENG-12: the 1st-gen Probox ends 2014-08 (NCP50V/51V/55V); "2014" with no month let the book reach the 2nd-gen NCP160V/NCP165V')
from public.maintenance_manual m
where m.id in ('ceea101f-770c-4ae0-81ad-6b207e58f2fc', '460cb62e-ea7f-45c2-938e-947b282db4a3');

update public.maintenance_manual
set month_to = 8,
    updated_at = now()
where id in ('ceea101f-770c-4ae0-81ad-6b207e58f2fc', '460cb62e-ea7f-45c2-938e-947b282db4a3');

select left(m.file_sha256, 8) as book,
       m.title,
       concat(m.year_from, '-', m.month_from, ' to ', m.year_to, '-', m.month_to) as run,
       (select count(*) from public.vehicle_catalog c join public.vehicle_platform p on p.id = c.platform_id
         where p.code in ('NCP160V', 'NCP165V') and public.mm_manual_covers_car(m.id, c.id) is null) as second_gen_cars_still_covered
from public.maintenance_manual m
where m.id in ('ceea101f-770c-4ae0-81ad-6b207e58f2fc', '460cb62e-ea7f-45c2-938e-947b282db4a3')
order by m.year_from;

commit;
