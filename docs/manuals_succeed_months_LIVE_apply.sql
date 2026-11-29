-- ============================================================================
-- BU-ENG-19a — give the three Toyota Succeed rows the build months of their Probox twins
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor,
-- once, BEFORE docs/manuals_market_fill_LIVE_apply.sql. A DATA FIX: no migration, no schema_migrations line.
--
-- The Succeed rows came from a CSV with years only. Their Probox twins (same body, same family, same chassis
-- code) carry exact months: 1st gen 2002-07 -> 2014-08, 2nd gen from 2014-09. Toyota launched and changed the
-- two badges together. Without months, a 1st-gen Succeed book reaches the 2nd-gen NCP160V (both "2014"), and a
-- 2nd-gen book reaches the 1st-gen NCP51V / NCP58G: the same leak BU-ENG-12 fixed for the Probox books.
--
--   Succeed NCP51V  2002-? -> 2014-?   becomes 2002-07 -> 2014-08  (twin: Probox NCP51V)
--   Succeed NCP58G  2002-? -> 2014-?   becomes 2002-07 -> 2014-08  (twin: Probox NCP58G)
--   Succeed NCP160V 2014-? -> now      becomes 2014-09 -> now      (twin: Probox NCP160V)
--
-- Years and every other column stay as they are. Each old row is kept whole in the audit log. The car-match
-- worker (live) then re-places books on these cars within a minute; nothing is approved by it today (0 approved
-- values on any Succeed book).
-- ============================================================================

begin;

do $$
declare
  v_n integer;
begin
  -- the three Succeed rows, exactly as they are today (years only)
  select count(*) into v_n
  from public.vehicle_catalog
  where (id = 'ef73313c-94ef-4ff8-9a93-357ee12e063e' and model = 'Succeed' and chassis_code = 'NCP51V'
         and production_start_year = 2002 and production_end_year = 2014)
     or (id = '3f2eb434-7782-4ab8-b774-658f5f9c586e' and model = 'Succeed' and chassis_code = 'NCP58G'
         and production_start_year = 2002 and production_end_year = 2014)
     or (id = 'd411c7b1-8d92-429d-b1c4-38cba2f3ac14' and model = 'Succeed' and chassis_code = 'NCP160V'
         and production_start_year = 2014 and production_end_year is null);
  if v_n <> 3 then
    raise exception 'Expected the three Succeed rows (NCP51V, NCP58G 2002-2014; NCP160V 2014-now); found %. Nothing changed.', v_n;
  end if;

  select count(*) into v_n
  from public.vehicle_catalog
  where id in ('ef73313c-94ef-4ff8-9a93-357ee12e063e', '3f2eb434-7782-4ab8-b774-658f5f9c586e', 'd411c7b1-8d92-429d-b1c4-38cba2f3ac14')
    and (production_start_month is not null or production_end_month is not null);
  if v_n > 0 then
    raise exception '% Succeed row(s) already have months - this paste looks already applied. Nothing changed.', v_n;
  end if;

  -- the twins this fix copies from
  select count(*) into v_n
  from public.vehicle_catalog
  where (model = 'Probox' and chassis_code in ('NCP51V', 'NCP58G')
         and production_start_year = 2002 and production_start_month = 7
         and production_end_year = 2014 and production_end_month = 8)
     or (model = 'Probox' and chassis_code = 'NCP160V'
         and production_start_year = 2014 and production_start_month = 9 and production_end_year is null);
  if v_n <> 3 then
    raise exception 'Expected the Probox twins NCP51V / NCP58G (2002-07 to 2014-08) and NCP160V (2014-09 on); found %. Nothing changed.', v_n;
  end if;

  -- no Succeed book has an approved value yet, so the car-match worker writes nothing onto these cars
  select count(*) into v_n
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.model = 'Succeed' and r.status = 'active';
  if v_n <> 0 then
    raise exception '% approved value(s) on Succeed books: check what the car-match worker would write first. Nothing changed.', v_n;
  end if;
end $$;

insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
       'bu_eng_19a_succeed_months',
       'vehicle_catalog',
       c.id::text,
       to_jsonb(c),
       to_jsonb(c) || case c.chassis_code
         when 'NCP160V' then jsonb_build_object('production_start_month', 9)
         else jsonb_build_object('production_start_month', 7, 'production_end_month', 8)
       end || jsonb_build_object('reason', 'BU-ENG-19a: months copied from the Probox twin in the same family (same body, launched and changed together)')
from public.vehicle_catalog c
where c.id in ('ef73313c-94ef-4ff8-9a93-357ee12e063e', '3f2eb434-7782-4ab8-b774-658f5f9c586e', 'd411c7b1-8d92-429d-b1c4-38cba2f3ac14');

update public.vehicle_catalog
set production_start_month = 7, production_end_month = 8, updated_at = now()
where id in ('ef73313c-94ef-4ff8-9a93-357ee12e063e', '3f2eb434-7782-4ab8-b774-658f5f9c586e');

update public.vehicle_catalog
set production_start_month = 9, updated_at = now()
where id = 'd411c7b1-8d92-429d-b1c4-38cba2f3ac14';

select c.chassis_code, c.model,
       concat(c.production_start_year, '-', c.production_start_month, ' to ',
              coalesce(c.production_end_year::text, 'now'), coalesce('-' || c.production_end_month, '')) as built
from public.vehicle_catalog c
where c.id in ('ef73313c-94ef-4ff8-9a93-357ee12e063e', '3f2eb434-7782-4ab8-b774-658f5f9c586e', 'd411c7b1-8d92-429d-b1c4-38cba2f3ac14')
order by c.chassis_code;

commit;
