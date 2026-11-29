-- ============================================================================
-- BU-ENG-19b — the 2016 Succeed book starts in September 2014, when its cars started
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- A DATA FIX: no migration file, no schema_migrations line.
--
-- "Toyota Succeed 2016 owner's manual" (4a203405) was uploaded while the Succeed rows had no build months, so its
-- run started at its own print month, 2014-08. The 1st-gen Succeed (NCP51V / NCP58G) ends 2014-08 and the 2nd gen
-- (NCP160V, the car this book is for) starts 2014-09 (BU-ENG-19a), so the book ticked 46 waiting values on the
-- 1st-gen vans. Nothing is approved on it, so no car changed. This sets month_from = 9, keeps the old row in the
-- audit log, and reports. Claude then re-saves the book's country (JP) so its values are placed again.
-- ============================================================================

begin;

do $$
declare
  v_n integer;
begin
  select count(*) into v_n
  from public.maintenance_manual
  where id = 'd9f04953-623c-4962-967a-ddaa7c1a8d0c' and model = 'Succeed'
    and year_from = 2014 and month_from = 8;
  if v_n <> 1 then
    raise exception 'The 2016 Succeed book no longer starts 2014-08 - this paste looks already applied. Nothing changed.';
  end if;

  select count(*) into v_n
  from public.maintenance_manual_spec_row
  where manual_id = 'd9f04953-623c-4962-967a-ddaa7c1a8d0c' and status = 'active';
  if v_n <> 0 then
    raise exception '% value(s) of this book are already approved. Check them before changing the run. Nothing changed.', v_n;
  end if;

  select count(*) into v_n
  from public.vehicle_catalog
  where model = 'Succeed' and chassis_code = 'NCP160V'
    and production_start_year = 2014 and production_start_month = 9;
  if v_n <> 1 then
    raise exception 'Expected the Succeed NCP160V to start 2014-09 (BU-ENG-19a). Nothing changed.';
  end if;
end $$;

insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
       'bu_eng_19b_run_start',
       'maintenance_manual',
       m.id::text,
       to_jsonb(m),
       to_jsonb(m) || jsonb_build_object('month_from', 9,
         'reason', 'BU-ENG-19b: the 2nd-gen Succeed starts 2014-09; 2014-08 let the book reach the 1st-gen NCP51V / NCP58G')
from public.maintenance_manual m
where m.id = 'd9f04953-623c-4962-967a-ddaa7c1a8d0c';

update public.maintenance_manual
set month_from = 9,
    updated_at = now()
where id = 'd9f04953-623c-4962-967a-ddaa7c1a8d0c';

select m.title,
       concat(m.year_from, '-', m.month_from, ' to ', coalesce(m.year_to::text, 'now')) as run,
       (select count(*) from public.vehicle_catalog c
         where c.model = 'Succeed' and c.chassis_code in ('NCP51V', 'NCP58G')
           and public.mm_manual_covers_car(m.id, c.id) is null) as first_gen_cars_still_covered
from public.maintenance_manual m
where m.id = 'd9f04953-623c-4962-967a-ddaa7c1a8d0c';

commit;
