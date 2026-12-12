-- Tires & wheels job list fill (research: docs/jobs-fill/tires-wheels.json, trimmed in review).
-- Data only, written to be safe to re-run: every insert skips rows that already exist,
-- and anything whose job, group or section is missing (e.g. a fresh local database) is skipped.
-- Other names are added as 'owner' so they can be removed in Dominion > Jobs.

-- 4. Other names ("Also called"). A name already used anywhere is left as it is.
insert into public.part_term_synonym (term, maintenance_component_id, canonical, added_by, added_at, reason)
select v.term, c.id, c.name, 'owner', now(), 'Job list fill (Tires & wheels)'
  from (values
    ('flat tyre', 'Puncture Repair'),
    ('tyre repair', 'Puncture Repair'),
    ('plug a tyre', 'Puncture Repair'),
    ('patch a tyre', 'Puncture Repair'),
    ('wheel cylinder kit', 'Rear wheel cylinder kit'),
    ('wheel cylinder repair kit', 'Rear wheel cylinder kit'),
    ('tyre rotation', 'Rotate Tires'),
    ('tyre swap', 'Rotate Tires'),
    ('rotate tyres', 'Rotate Tires'),
    ('swap wheels round', 'Rotate Tires'),
    ('new tyre', 'Tire Change'),
    ('fit a tyre', 'Tire Change'),
    ('mount a tyre', 'Tire Change'),
    ('replace tyre', 'Tire Change'),
    ('check tyre pressure', 'Tire Pressure Check'),
    ('air up tyres', 'Tire Pressure Check'),
    ('inflate tyres', 'Tire Pressure Check'),
    ('pump tyres', 'Tire Pressure Check'),
    ('valve stem', 'Tire Valve Stem'),
    ('tyre valve', 'Tire Valve Stem'),
    ('tubeless valve', 'Tire Valve Stem'),
    ('alignment', 'Wheel Alignment'),
    ('front end alignment', 'Wheel Alignment'),
    ('wheel align', 'Wheel Alignment'),
    ('thrust alignment', 'Wheel Alignment'),
    ('balance wheels', 'Wheel Balancing'),
    ('wheel balance', 'Wheel Balancing'),
    ('tyre balancing', 'Wheel Balancing'),
    ('spin balance', 'Wheel Balancing'),
    ('rim straightening', 'Wheel Straightening & Refurbishing'),
    ('buckled rim repair', 'Wheel Straightening & Refurbishing'),
    ('alloy refurb', 'Wheel Straightening & Refurbishing')
  ) as v(term, job)
  join public.maintenance_service_categories c
    on c.name = v.job and c.kind = 'component' and c.status = 'active'
   and c.parent_id = (select id from public.maintenance_service_categories where code = 'sys_tires' and kind = 'system')
 where not exists (select 1 from public.part_term_synonym s where s.term = v.term)
   and not exists (select 1 from public.maintenance_service_categories o
                    where o.kind = 'component' and o.status = 'active' and o.id <> c.id and lower(o.name) = v.term)
on conflict (term) do nothing;

-- 5. Also do (only the strong ones, at most two new per job). Targets may be in any group.
insert into public.maintenance_job_relations (from_category_id, to_category_id, relation_type, note)
select f.id, t.id, 'recommended_with', v.note
  from (values
    ('Puncture Repair', 'Tire Pressure Check', 'The other three tyres are checked and set while the wheel is off.'),
    ('Rotate Tires', 'Tire Pressure Check', 'Pressure is set on all four wheels during a rotation.'),
    ('Tire Change', 'Wheel Balancing', 'A new tyre is always balanced on the machine before it goes back on.'),
    ('Tire Change', 'Tire Valve Stem', 'A new rubber valve is fitted with a new tyre when the old one is perished.'),
    ('Wheel Straightening & Refurbishing', 'Wheel Alignment', 'The alignment is checked after a straightened wheel goes back on.'),
    ('Wheel Straightening & Refurbishing', 'Wheel Balancing', 'A repaired wheel is rebalanced before fitting.')
  ) as v(from_name, to_name, note)
  join public.maintenance_service_categories f
    on f.name = v.from_name and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_tires' and kind = 'system')
  join lateral (select id from public.maintenance_service_categories
                 where name = v.to_name and kind = 'component' and status = 'active' order by created_at limit 1) t on true
 where f.id <> t.id
   and not exists (select 1 from public.maintenance_job_item i where i.job_id = f.id and i.part_type_id = t.id and i.removed_at is null)
on conflict (from_category_id, to_category_id, relation_type) do nothing;
