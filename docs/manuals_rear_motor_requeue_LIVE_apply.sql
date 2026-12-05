-- BU-ENG-44 follow-up: re-place the Harrier books' "Motor and inverter" / "Rear motor transaxle" values.
-- Paste in the Supabase SQL editor ONLY AFTER the maintenance-manual-worker carrying the new placement words is
-- deployed. Data only: it queues the Toyota Harrier cars for the car-match worker, which re-places their books'
-- waiting values within a minute. No migration, no logbook line (nothing in the schema changes).

begin;

insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
select c.id, now(), 0, null
from public.vehicle_catalog c
where c.make = 'Toyota' and c.model = 'Harrier' and c.merged_into_id is null
on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;

insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
select null, 'bu_eng_44_rear_motor_queued', 'maintenance_manual_car_match', null, null,
       jsonb_build_object('cars', count(*),
         'reason', 'BU-ENG-44 follow-up: placement reads Motor and inverter / Rear motor transaxle; rear motor = 4WD only')
from public.vehicle_catalog c
where c.make = 'Toyota' and c.model = 'Harrier' and c.merged_into_id is null;

commit;

-- After ~2 minutes: the rows that waited on these wordings (expect 0 left on Harrier books, none on a 2WD car).
select m.model, m.year_from, r.applies_to, cardinality(coalesce(r.version_ids, '{}')) as cars
from public.maintenance_manual_spec_row r
join public.maintenance_manual m on m.id = r.manual_id
where r.applies_to ~* '(rear (electric )?motor|motor and inverter)'
  and m.make = 'Toyota' and m.model in ('Harrier', 'Harrier Hybrid')
order by m.model, m.year_from, r.applies_to;
