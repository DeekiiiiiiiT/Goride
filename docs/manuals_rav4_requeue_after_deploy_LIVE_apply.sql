-- BU-ENG-63 / 65 follow-up (1 Dec 2026 ~20:50 UTC): queue the kept plug-in RAV4 (AXAP54) and the 2026 plug-in (AXAP64)
-- again, so the NEW worker (v43) does what the first pass after its deploy did not: take the retired copy e5d03827
-- off the 152 values that still tick it, and place the 2 "Drive battery coolant" rows on AXAP64.
-- The first pass (20:42:53) most likely still ran on the old worker: it was ~1 minute after the deploy, and
-- neither new behaviour happened while the data-only gearbox change did.
-- Data only: no migration, no logbook line. It only adds two queue rows; the worker does the rest within a minute.
begin;

do $do$
declare v_n integer;
begin
  -- Only if the job is still undone: values still tick the retired copy.
  select count(*) into v_n from public.maintenance_manual_spec_row
  where 'e5d03827-8233-4448-83a4-b05d27e3b384'::uuid = any(version_ids);
  if v_n = 0 then raise exception 'nothing on the retired copy any more: not needed. Nothing changed.'; end if;

  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  values ('8f75baf6-34ee-4040-a924-3ca3b5bfb928', now(), 0, null),
         ('d769bc6a-d948-478f-b8db-1401345d6a71', now(), 0, null)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
end $do$;

select c.chassis_code, q.queued_at from public.maintenance_manual_car_match q
join public.vehicle_catalog c on c.id = q.vehicle_catalog_id;

commit;
