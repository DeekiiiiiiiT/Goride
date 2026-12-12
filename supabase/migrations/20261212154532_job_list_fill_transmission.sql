-- Transmission job list fill (research: docs/jobs-fill/transmission.json, trimmed in review).
-- Data only, written to be safe to re-run: every insert skips rows that already exist,
-- and anything whose job, group or section is missing (e.g. a fresh local database) is skipped.
-- Other names are added as 'owner' so they can be removed in Dominion > Jobs.

-- 3. Missing Transmission jobs (the high-confidence ones), each in its section.
do $$
declare
  eng uuid;
  j record;
  v_code text; v_op text; n int; v_initials text; new_id uuid;
begin
  select id into eng from public.maintenance_service_categories where code = 'sys_transmission' and kind = 'system';
  if eng is null then return; end if;
  for j in select * from (values
    ('CV Joint / Drive Shaft', null::text, true, 'replace', 'The shaft with the flexible joints that carries power from the gearbox out to each front wheel. Its joints knock and click when worn or when the boot is split.'),
    ('CV Boot', null::text, true, 'replace', 'The rubber boot that keeps dirt out of a CV joint and keeps its grease in. Replaced when split or leaking.'),
    ('Clutch Master Cylinder', null::text, true, 'replace', 'The small pump the clutch pedal pushes, which sends fluid to the clutch. Replaced when the pedal goes soft or the cylinder leaks.'),
    ('Clutch Slave Cylinder', null::text, true, 'replace', 'The cylinder on the gearbox that the clutch fluid pushes to work the clutch fork. Replaced when it leaks or the pedal sinks.'),
    ('Transmission Mount', null::text, true, 'replace', 'The rubber mount that holds the gearbox steady. A collapsed one thumps on take-off and makes the gear lever jump.'),
    ('Gearbox Overhaul / Rebuild', null::text, false, 'rebuild', 'Stripping the gearbox, replacing the worn bearings, synchros and seals, and rebuilding it.')
  ) as t(name, section, is_part, action, description)
  loop
    continue when exists (select 1 from public.maintenance_service_categories where kind = 'component' and status = 'active' and lower(name) = lower(j.name));
    v_code := regexp_replace(regexp_replace(lower(trim(j.name)), '[^a-z0-9]+', '_', 'g'), '^_+|_+$', '', 'g');
    n := 1;
    while exists (select 1 from public.maintenance_service_categories where code = case when n = 1 then v_code else v_code || '_' || n end) loop n := n + 1; end loop;
    if n > 1 then v_code := v_code || '_' || n; end if;
    select string_agg(upper(left(w, 1)), '') into v_initials from regexp_split_to_table(trim(j.name), '\s+') w where w ~ '^[A-Za-z]';
    if position(' ' in trim(j.name)) = 0 then v_initials := upper(regexp_replace(j.name, '[^a-zA-Z]', '', 'g')); end if;
    v_initials := left(v_initials, 6);
    v_op := 'TRN-' || v_initials; n := 1;
    while exists (select 1 from public.maintenance_service_categories where op_code = case when n = 1 then v_op else v_op || '-' || n end) loop n := n + 1; end loop;
    if n > 1 then v_op := v_op || '-' || n; end if;
    insert into public.maintenance_service_categories
      (code, name, plain_name, description, icon_key, field_schema, quick_job_eligible, records_findings, sort_order,
       parent_id, kind, op_code, position_aware, is_part, default_fit_mode, part_type_status, position_scheme, status, default_action)
    values
      (v_code, j.name, j.name, j.description, case when j.is_part then 'gears' else 'wrench' end,
       case when j.is_part
         then '{"fields":[{"key":"material","type":"number","label":"Parts / materials","required":false},{"key":"labor","type":"number","label":"Labor","required":false}]}'::jsonb
         else '{"fields":[{"key":"labor","type":"number","label":"Labor","required":false},{"key":"material","type":"number","label":"Parts / materials","required":false}]}'::jsonb end,
       false, false, 0, eng, 'component', v_op, false, j.is_part, case when j.is_part then 'specific' else null end,
       'active', 'none', 'active', j.action)
    returning id into new_id;
    insert into public.maintenance_job_section_members (section_id, category_id, system_id, sort_order)
    select s.id, new_id, eng, coalesce((select max(sort_order) from public.maintenance_job_section_members where section_id = s.id), 0) + 10
      from public.maintenance_job_sections s where s.system_id = eng and s.name = j.section;
  end loop;
end $$;

-- 4. Other names ("Also called"). A name already used anywhere is left as it is.
insert into public.part_term_synonym (term, maintenance_component_id, canonical, added_by, added_at, reason)
select v.term, c.id, c.name, 'owner', now(), 'Job list fill (Transmission)'
  from (values
    ('cv joint', 'CV Joint / Drive Shaft'),
    ('half shaft', 'CV Joint / Drive Shaft'),
    ('cv axle', 'CV Joint / Drive Shaft'),
    ('outer cv joint', 'CV Joint / Drive Shaft'),
    ('constant velocity joint', 'CV Joint / Drive Shaft'),
    ('drive shaft boot', 'CV Boot'),
    ('cv gaiter', 'CV Boot'),
    ('half shaft boot', 'CV Boot'),
    ('clutch master', 'Clutch Master Cylinder'),
    ('clutch pump', 'Clutch Master Cylinder'),
    ('clutch slave', 'Clutch Slave Cylinder'),
    ('slave cylinder', 'Clutch Slave Cylinder'),
    ('clutch release cylinder', 'Clutch Slave Cylinder'),
    ('gearbox mount', 'Transmission Mount'),
    ('transmission mounting', 'Transmission Mount'),
    ('gear box mount', 'Transmission Mount'),
    ('gearbox overhaul', 'Gearbox Overhaul / Rebuild'),
    ('transmission overhaul', 'Gearbox Overhaul / Rebuild'),
    ('gearbox rebuild', 'Gearbox Overhaul / Rebuild'),
    ('strip and rebuild gearbox', 'Gearbox Overhaul / Rebuild'),
    ('clutch set', 'Clutch kit'),
    ('clutch plate and cover', 'Clutch kit'),
    ('three piece clutch', 'Clutch kit'),
    ('clutch assembly', 'Clutch kit'),
    ('diff oil', 'Differential oil'),
    ('diff fluid', 'Differential oil'),
    ('rear axle oil', 'Differential oil'),
    ('axle oil', 'Differential oil'),
    ('limited slip oil', 'Differential oil'),
    ('transfer case oil', 'Transfer oil'),
    ('transfer box oil', 'Transfer oil'),
    ('4wd transfer oil', 'Transfer oil'),
    ('gearbox fluid', 'Transmission Fluid'),
    ('auto box oil', 'Transmission Fluid')
  ) as v(term, job)
  join public.maintenance_service_categories c
    on c.name = v.job and c.kind = 'component' and c.status = 'active'
   and c.parent_id = (select id from public.maintenance_service_categories where code = 'sys_transmission' and kind = 'system')
 where not exists (select 1 from public.part_term_synonym s where s.term = v.term)
   and not exists (select 1 from public.maintenance_service_categories o
                    where o.kind = 'component' and o.status = 'active' and o.id <> c.id and lower(o.name) = v.term)
on conflict (term) do nothing;

-- 5. Also do (only the strong ones, at most two new per job). Targets may be in any group.
insert into public.maintenance_job_relations (from_category_id, to_category_id, relation_type, note)
select f.id, t.id, 'recommended_with', v.note
  from (values
    ('Differential oil', 'Transfer oil', 'On a 4WD the front and rear driveline oils are drained and refilled in the same service.'),
    ('Transfer oil', 'Differential oil', 'Drained and refilled in the same driveline service.')
  ) as v(from_name, to_name, note)
  join public.maintenance_service_categories f
    on f.name = v.from_name and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_transmission' and kind = 'system')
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
    ('Clutch kit', 'supply', 'Thread-Locking Fluid', 'usually', 1::numeric, 'On the flywheel and pressure plate bolts.'),
    ('Clutch kit', 'supply', 'Brake Cleaner', 'usually', 1::numeric, 'To clean the flywheel face and the bellhousing before fitting.')
  ) as v(job, kind, item, need, qty, note)
  join public.maintenance_service_categories f
    on f.name = v.job and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_transmission' and kind = 'system')
  left join lateral (select id from public.maintenance_service_categories
                      where v.kind = 'part_type' and name = v.item and kind = 'component' and is_part and status = 'active' limit 1) p on true
  left join lateral (select id from public.maintenance_supply where v.kind = 'supply' and name = v.item and status = 'active' limit 1) s on true
 where (p.id is not null or s.id is not null)
   and not exists (select 1 from public.maintenance_job_item i where i.job_id = f.id and i.removed_at is null
                    and (i.part_type_id = p.id or i.supply_id = s.id))
   and not exists (select 1 from public.maintenance_job_relations r where r.from_category_id = f.id and r.to_category_id = p.id);
