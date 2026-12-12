-- Exhaust & emissions job list fill (research: docs/jobs-fill/exhaust-emissions.json, trimmed in review).
-- Data only, written to be safe to re-run: every insert skips rows that already exist,
-- and anything whose job, group or section is missing (e.g. a fresh local database) is skipped.
-- Other names are added as 'owner' so they can be removed in Dominion > Jobs.

-- 3. Missing Exhaust & emissions jobs (the high-confidence ones), each in its section.
do $$
declare
  eng uuid;
  j record;
  v_code text; v_op text; n int; v_initials text; new_id uuid;
begin
  select id into eng from public.maintenance_service_categories where code = 'sys_exhaust' and kind = 'system';
  if eng is null then return; end if;
  for j in select * from (values
    ('Muffler Welding / Exhaust Repair', null::text, false, 'repair', 'Cutting out a rusted or blown section of exhaust and welding in new pipe or patching a hole, rather than replacing a whole box.')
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
    v_op := 'EXH-' || v_initials; n := 1;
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
select v.term, c.id, c.name, 'owner', now(), 'Job list fill (Exhaust & emissions)'
  from (values
    ('exhaust welding', 'Muffler Welding / Exhaust Repair'),
    ('muffler welding', 'Muffler Welding / Exhaust Repair'),
    ('weld exhaust', 'Muffler Welding / Exhaust Repair'),
    ('patch exhaust', 'Muffler Welding / Exhaust Repair'),
    ('exhaust repair', 'Muffler Welding / Exhaust Repair'),
    ('weld the box', 'Muffler Welding / Exhaust Repair'),
    ('adblue', 'AdBlue / DEF Top-up'),
    ('diesel exhaust fluid', 'AdBlue / DEF Top-up'),
    ('urea', 'AdBlue / DEF Top-up'),
    ('cat converter', 'Catalytic Converter'),
    ('catalyst', 'Catalytic Converter'),
    ('dpf clean', 'DPF Cleaning / Regeneration'),
    ('dpf regen', 'DPF Cleaning / Regeneration'),
    ('particulate filter cleaning', 'DPF Cleaning / Regeneration'),
    ('forced regeneration', 'DPF Cleaning / Regeneration'),
    ('dpf pressure sensor', 'DPF Differential Pressure Sensor'),
    ('differential pressure sensor', 'DPF Differential Pressure Sensor'),
    ('dpf sensor', 'DPF Differential Pressure Sensor'),
    ('particulate filter', 'DPF Replacement'),
    ('diesel particulate filter', 'DPF Replacement'),
    ('charcoal canister', 'EVAP / Charcoal Canister'),
    ('evap canister', 'EVAP / Charcoal Canister'),
    ('vapour canister', 'EVAP / Charcoal Canister'),
    ('carbon canister', 'EVAP / Charcoal Canister'),
    ('muffler clamp', 'Exhaust Clamp'),
    ('pipe clamp', 'Exhaust Clamp'),
    ('u clamp', 'Exhaust Clamp'),
    ('flange gasket', 'Exhaust Flange Gasket'),
    ('donut gasket', 'Exhaust Flange Gasket'),
    ('exhaust joint gasket', 'Exhaust Flange Gasket'),
    ('egt sensor', 'Exhaust Gas Temperature (EGT) Sensor'),
    ('exhaust temp sensor', 'Exhaust Gas Temperature (EGT) Sensor'),
    ('exhaust gas temperature sensor', 'Exhaust Gas Temperature (EGT) Sensor'),
    ('exhaust hanger', 'Exhaust Hanger / Rubber Isolator'),
    ('exhaust rubber', 'Exhaust Hanger / Rubber Isolator'),
    ('muffler hanger', 'Exhaust Hanger / Rubber Isolator'),
    ('exhaust manifold', 'Exhaust Manifold / Header'),
    ('tailpipe', 'Exhaust Pipe / Tailpipe'),
    ('tail pipe', 'Exhaust Pipe / Tailpipe'),
    ('rear pipe', 'Exhaust Pipe / Tailpipe'),
    ('exhaust check', 'Exhaust System Inspection'),
    ('check exhaust', 'Exhaust System Inspection'),
    ('exhaust inspection', 'Exhaust System Inspection'),
    ('flexi pipe', 'Flex Pipe'),
    ('flexible exhaust pipe', 'Flex Pipe'),
    ('braided flex', 'Flex Pipe'),
    ('glow plug', 'Glow Plugs'),
    ('heater plug', 'Glow Plugs'),
    ('glowplugs', 'Glow Plugs'),
    ('integration relay', 'Integration no.1 relay'),
    ('no.1 integration relay', 'Integration no.1 relay'),
    ('silencer', 'Muffler'),
    ('back box', 'Muffler'),
    ('exhaust box', 'Muffler'),
    ('nitrogen oxide sensor', 'NOx Sensor'),
    ('nox lambda', 'NOx Sensor'),
    ('purge solenoid', 'Purge Valve'),
    ('evap purge valve', 'Purge Valve'),
    ('canister purge valve', 'Purge Valve'),
    ('mid box', 'Resonator'),
    ('middle silencer', 'Resonator'),
    ('resonator box', 'Resonator'),
    ('adblue service', 'SCR / AdBlue System Service'),
    ('scr service', 'SCR / AdBlue System Service'),
    ('def system service', 'SCR / AdBlue System Service')
  ) as v(term, job)
  join public.maintenance_service_categories c
    on c.name = v.job and c.kind = 'component' and c.status = 'active'
   and c.parent_id = (select id from public.maintenance_service_categories where code = 'sys_exhaust' and kind = 'system')
 where not exists (select 1 from public.part_term_synonym s where s.term = v.term)
   and not exists (select 1 from public.maintenance_service_categories o
                    where o.kind = 'component' and o.status = 'active' and o.id <> c.id and lower(o.name) = v.term)
on conflict (term) do nothing;

-- 5. Also do (only the strong ones, at most two new per job). Targets may be in any group.
insert into public.maintenance_job_relations (from_category_id, to_category_id, relation_type, note)
select f.id, t.id, 'recommended_with', v.note
  from (values
    ('Catalytic Converter', 'Exhaust Manifold Gasket', 'New flange gaskets go on at every joint that is opened.'),
    ('Catalytic Converter', 'Oxygen sensor', 'The sensor is seized into the old cat and is usually renewed with it.'),
    ('DPF Cleaning / Regeneration', 'EGR Valve Cleaning', 'A blocked DPF and a coked EGR valve are the same soot problem and are cleaned in one visit.'),
    ('DPF Differential Pressure Sensor', 'DPF Cleaning / Regeneration', 'A wrong reading is what sends the car in for a clean, so both are dealt with in the same visit.'),
    ('DPF Replacement', 'DPF Differential Pressure Sensor', 'The sensor is renewed with a new filter on most cars.'),
    ('EVAP / Charcoal Canister', 'Purge Valve', 'A failed purge valve is what usually fills the canister, so both are dealt with together.'),
    ('Exhaust Clamp', 'Muffler', 'A new box needs new clamps at the joints.'),
    ('Exhaust Clamp', 'Exhaust Pipe / Tailpipe', 'Clamps are renewed wherever pipe is joined.'),
    ('Exhaust Flange Gasket', 'Catalytic Converter', 'Every flange opened for a new cat gets a new gasket.'),
    ('Exhaust Hanger / Rubber Isolator', 'Muffler', 'Perished hangers are renewed whenever a box is fitted.'),
    ('Exhaust Hanger / Rubber Isolator', 'Exhaust Pipe / Tailpipe', 'New pipe is hung on new rubbers.'),
    ('Exhaust Manifold / Header', 'Exhaust Manifold Gasket', 'The gasket is always renewed when the manifold comes off.'),
    ('Exhaust Manifold Gasket', 'Exhaust Manifold / Header', 'The gasket is fitted with the manifold.'),
    ('Exhaust Pipe / Tailpipe', 'Muffler', 'Rear pipe and box are usually replaced together because they rust together.'),
    ('Exhaust Pipe / Tailpipe', 'Exhaust Clamp', 'New clamps at the joins.'),
    ('Flex Pipe', 'Exhaust Clamp', 'The flex is clamped or welded in and needs new clamps.'),
    ('Muffler', 'Exhaust Pipe / Tailpipe', 'The rear pipe is usually as rusted as the box and is replaced with it.'),
    ('Muffler', 'Exhaust Clamp', 'New clamps at both joins.'),
    ('NOx Sensor', 'SCR / AdBlue System Service', 'A bad NOx reading is the usual reason the AdBlue system is stripped and checked.'),
    ('Purge Valve', 'EVAP / Charcoal Canister', 'Checked and replaced together when there is a fuel smell or an EVAP fault code.'),
    ('Resonator', 'Muffler', 'Both boxes are usually replaced in the same visit on an old exhaust.'),
    ('Resonator', 'Exhaust Clamp', 'New clamps at the joins.'),
    ('SCR / AdBlue System Service', 'NOx Sensor', 'The sensors are checked as part of the system service and replaced if faulty.')
  ) as v(from_name, to_name, note)
  join public.maintenance_service_categories f
    on f.name = v.from_name and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_exhaust' and kind = 'system')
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
    ('Catalytic Converter', 'part_type', 'Oxygen sensor', 'sometimes', 1::numeric, 'When the old sensor cannot be saved.'),
    ('Exhaust Flange Gasket', 'supply', 'Anti-Seize Compound', 'usually', 1::numeric, 'On the flange studs so the joint can be opened again.'),
    ('Integration no.1 relay', 'supply', 'Electrical Contact Cleaner', 'sometimes', 1::numeric, 'On the socket before the new relay goes in.')
  ) as v(job, kind, item, need, qty, note)
  join public.maintenance_service_categories f
    on f.name = v.job and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_exhaust' and kind = 'system')
  left join lateral (select id from public.maintenance_service_categories
                      where v.kind = 'part_type' and name = v.item and kind = 'component' and is_part and status = 'active' limit 1) p on true
  left join lateral (select id from public.maintenance_supply where v.kind = 'supply' and name = v.item and status = 'active' limit 1) s on true
 where (p.id is not null or s.id is not null)
   and not exists (select 1 from public.maintenance_job_item i where i.job_id = f.id and i.removed_at is null
                    and (i.part_type_id = p.id or i.supply_id = s.id))
   and not exists (select 1 from public.maintenance_job_relations r where r.from_category_id = f.id and r.to_category_id = p.id);
