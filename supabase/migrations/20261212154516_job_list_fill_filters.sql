-- Filters job list fill (research: docs/jobs-fill/filters.json, trimmed in review).
-- Data only, written to be safe to re-run: every insert skips rows that already exist,
-- and anything whose job, group or section is missing (e.g. a fresh local database) is skipped.
-- Other names are added as 'owner' so they can be removed in Dominion > Jobs.

-- 4. Other names ("Also called"). A name already used anywhere is left as it is.
insert into public.part_term_synonym (term, maintenance_component_id, canonical, added_by, added_at, reason)
select v.term, c.id, c.name, 'owner', now(), 'Job list fill (Filters)'
  from (values
    ('panel filter', 'Engine Air Filter'),
    ('air box filter', 'Engine Air Filter'),
    ('petrol filter', 'Fuel filter'),
    ('diesel filter', 'Fuel filter'),
    ('inline fuel filter', 'Fuel filter'),
    ('fuel strainer', 'Fuel filter'),
    ('oil filter element', 'Oil filter'),
    ('spin-on filter', 'Oil filter'),
    ('engine oil filter', 'Oil filter')
  ) as v(term, job)
  join public.maintenance_service_categories c
    on c.name = v.job and c.kind = 'component' and c.status = 'active'
   and c.parent_id = (select id from public.maintenance_service_categories where code = 'sys_filters' and kind = 'system')
 where not exists (select 1 from public.part_term_synonym s where s.term = v.term)
   and not exists (select 1 from public.maintenance_service_categories o
                    where o.kind = 'component' and o.status = 'active' and o.id <> c.id and lower(o.name) = v.term)
on conflict (term) do nothing;

-- 5. Also do (only the strong ones, at most two new per job). Targets may be in any group.
insert into public.maintenance_job_relations (from_category_id, to_category_id, relation_type, note)
select f.id, t.id, 'recommended_with', v.note
  from (values
    ('Oil filter', 'Engine oil', 'The filter is changed at the same time as the oil, never on its own.')
  ) as v(from_name, to_name, note)
  join public.maintenance_service_categories f
    on f.name = v.from_name and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_filters' and kind = 'system')
  join lateral (select id from public.maintenance_service_categories
                 where name = v.to_name and kind = 'component' and status = 'active' order by created_at limit 1) t on true
 where f.id <> t.id
   and not exists (select 1 from public.maintenance_job_item i where i.job_id = f.id and i.part_type_id = t.id and i.removed_at is null)
on conflict (from_category_id, to_category_id, relation_type) do nothing;
