-- Belts & hoses job list fill (research: docs/jobs-fill/belts-hoses.json, trimmed in review).
-- Data only, written to be safe to re-run: every insert skips rows that already exist,
-- and anything whose job, group or section is missing (e.g. a fresh local database) is skipped.
-- Other names are added as 'owner' so they can be removed in Dominion > Jobs.

-- 4. Other names ("Also called"). A name already used anywhere is left as it is.
insert into public.part_term_synonym (term, maintenance_component_id, canonical, added_by, added_at, reason)
select v.term, c.id, c.name, 'owner', now(), 'Job list fill (Belts & hoses)'
  from (values
    ('air intake hose', 'Air cleaner hose'),
    ('air box hose', 'Air cleaner hose'),
    ('aspirator tube', 'Aspirator pipe'),
    ('a/c aspirator tube', 'Aspirator pipe'),
    ('seat belt sensor', 'Belt warning occupant detection sensor'),
    ('seat occupancy sensor', 'Belt warning occupant detection sensor'),
    ('seat belt buckle switch', 'Belt warning occupant detection sensor'),
    ('occupant detection sensor', 'Belt warning occupant detection sensor'),
    ('a/c drain hose', 'Drain cooler hose'),
    ('aircon drain pipe', 'Drain cooler hose'),
    ('condensate drain', 'Drain cooler hose'),
    ('a/c drain tube', 'Drain cooler hose'),
    ('fan belt', 'Drive / Serpentine Belt'),
    ('serpentine belt', 'Drive / Serpentine Belt'),
    ('drive belt', 'Drive / Serpentine Belt'),
    ('v belt', 'Drive / Serpentine Belt'),
    ('auxiliary belt', 'Drive / Serpentine Belt'),
    ('belt tensioner', 'Drive belt tensioner'),
    ('belt tensioner pulley', 'Drive belt tensioner'),
    ('heater matrix hose', 'Heater hose'),
    ('hot water hose', 'Heater hose'),
    ('heater tube', 'Heater hose'),
    ('hose clip', 'Hose clamp'),
    ('hose band', 'Hose clamp'),
    ('worm drive clamp', 'Hose clamp'),
    ('top hose', 'Radiator hose'),
    ('bottom hose', 'Radiator hose'),
    ('coolant hose', 'Radiator hose'),
    ('radiator top hose', 'Radiator hose'),
    ('bypass hose', 'Water by-pass hose'),
    ('water bypass hose', 'Water by-pass hose'),
    ('bypass pipe', 'Water by-pass pipe'),
    ('water bypass pipe', 'Water by-pass pipe')
  ) as v(term, job)
  join public.maintenance_service_categories c
    on c.name = v.job and c.kind = 'component' and c.status = 'active'
   and c.parent_id = (select id from public.maintenance_service_categories where code = 'sys_belts' and kind = 'system')
 where not exists (select 1 from public.part_term_synonym s where s.term = v.term)
   and not exists (select 1 from public.maintenance_service_categories o
                    where o.kind = 'component' and o.status = 'active' and o.id <> c.id and lower(o.name) = v.term)
on conflict (term) do nothing;

-- 5. Also do (only the strong ones, at most two new per job). Targets may be in any group.
insert into public.maintenance_job_relations (from_category_id, to_category_id, relation_type, note)
select f.id, t.id, 'recommended_with', v.note
  from (values
    ('Air cleaner hose', 'Air cleaner housing', 'The hose clamps onto the air box, so both are apart in the same visit.'),
    ('Drain cooler hose', 'A/C Evaporator Cleaning', 'The drain is cleared and checked while the evaporator is being cleaned, because that is where the water comes from.'),
    ('Drive / Serpentine Belt', 'Drive belt tensioner', 'The tensioner is checked and usually renewed with the belt, because a worn tensioner destroys the new belt.'),
    ('Drive belt tensioner', 'Drive / Serpentine Belt', 'A new tensioner goes on with a new belt.'),
    ('Heater hose', 'Radiator Coolant Flush', 'The coolant is drained to change a heater hose, so the flush is done in the same visit.'),
    ('Radiator hose', 'Radiator Coolant Flush', 'The coolant is drained for the hose, so the flush and refill happen in the same visit.'),
    ('Water by-pass hose', 'Water by-pass pipe', 'The hose and pipe are one assembly in practice and are replaced together.'),
    ('Water by-pass pipe', 'Water by-pass hose', 'Fitted as one assembly with the hose.')
  ) as v(from_name, to_name, note)
  join public.maintenance_service_categories f
    on f.name = v.from_name and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_belts' and kind = 'system')
  join lateral (select id from public.maintenance_service_categories
                 where name = v.to_name and kind = 'component' and status = 'active' order by created_at limit 1) t on true
 where f.id <> t.id
   and not exists (select 1 from public.maintenance_job_item i where i.job_id = f.id and i.part_type_id = t.id and i.removed_at is null)
on conflict (from_category_id, to_category_id, relation_type) do nothing;

-- 6. May need items.
insert into public.maintenance_job_item (job_id, part_type_id, supply_id, need, qty_hint, note, sort_order)
select f.id,
       case when v.kind = 'part_type' then p.id end,
       case when v.kind = 'supply' then s.id end,
       v.need, v.qty, nullif(v.note, ''),
       coalesce((select max(sort_order) from public.maintenance_job_item x where x.job_id = f.id and x.removed_at is null), 0) + 10
  from (values
    ('Air cleaner hose', 'part_type', 'Hose clamp', 'usually', 1::numeric, 'The old clamp is usually rusted solid by the time the hose comes off.'),
    ('Belt warning occupant detection sensor', 'supply', 'Electrical Contact Cleaner', 'sometimes', 1::numeric, 'The buckle connector is usually corroded, and cleaning it can save the sensor.'),
    ('Heater hose', 'part_type', 'Hose clamp', 'usually', 2::numeric, 'One at each end.'),
    ('Heater hose', 'supply', 'Coolant / Antifreeze', 'usually', null::numeric, 'The cooling system has to be refilled after the hose is changed.'),
    ('Radiator hose', 'supply', 'Coolant / Antifreeze', 'usually', null::numeric, 'Refilled after the hose is changed.'),
    ('Radiator hose', 'part_type', 'Hose clamp', 'usually', 2::numeric, ''),
    ('Water by-pass hose', 'supply', 'Coolant / Antifreeze', 'usually', null::numeric, 'Refilled after the hose is changed.'),
    ('Water by-pass pipe', 'supply', 'RTV Gasket Sealant', 'sometimes', 1::numeric, 'Where the pipe has no rubber gasket of its own.'),
    ('Water by-pass pipe', 'supply', 'Coolant / Antifreeze', 'usually', null::numeric, 'Refilled after the pipe is changed.')
  ) as v(job, kind, item, need, qty, note)
  join public.maintenance_service_categories f
    on f.name = v.job and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_belts' and kind = 'system')
  left join lateral (select id from public.maintenance_service_categories
                      where v.kind = 'part_type' and name = v.item and kind = 'component' and is_part and status = 'active' limit 1) p on true
  left join lateral (select id from public.maintenance_supply where v.kind = 'supply' and name = v.item and status = 'active' limit 1) s on true
 where (p.id is not null or s.id is not null)
   and not exists (select 1 from public.maintenance_job_item i where i.job_id = f.id and i.removed_at is null
                    and (i.part_type_id = p.id or i.supply_id = s.id))
   and not exists (select 1 from public.maintenance_job_relations r where r.from_category_id = f.id and r.to_category_id = p.id);
