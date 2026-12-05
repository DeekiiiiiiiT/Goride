-- BU-ENG-74 follow-up (2 Dec 2026): Hiace TRH211K was added by "Add these cars" with build start April 2012 (the Van
-- card's first book), but the July 2010 HiAce and Regius Ace books already print TRH211K in their 型式 tables
-- (model_codes saved on both). The earliest book that prints it is the truth: start July 2010.
-- One transaction; audit rows bu_eng_74_hiace_trh211k_*; the car is re-queued so the 2010–2011 books' values land.
do $do$
declare
  v_id  constant uuid := 'bf1500bb-31b5-4a00-8515-37eb8eaf9e65';
  v_row jsonb;
begin
  select to_jsonb(c) into v_row from public.vehicle_catalog c
   where c.id = v_id and c.make = 'Toyota' and c.model = 'Hiace' and c.chassis_code = 'TRH211K' and c.status = 'active';
  if v_row is null then
    raise exception 'Hiace TRH211K (bf1500bb) not found as expected. Nothing changed.';
  end if;
  if not exists (select 1 from public.maintenance_manual m
                  where m.make = 'Toyota' and m.year_from = 2010 and m.month_from = 7 and 'TRH211K' = any (m.model_codes)) then
    raise exception 'No July 2010 book prints TRH211K. Nothing changed.';
  end if;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_74_hiace_trh211k_before', 'vehicle_catalog', v_id::text, v_row, null);

  update public.vehicle_catalog
     set production_start_year = 2010, production_start_month = 7, updated_at = now()
   where id = v_id;

  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = v_id;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_74_hiace_trh211k_fixed', 'vehicle_catalog', v_id::text, null, v_row);

  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  values (v_id, now(), 0, null)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;

  raise notice 'Hiace TRH211K now built from July 2010 and queued.';
end
$do$;
