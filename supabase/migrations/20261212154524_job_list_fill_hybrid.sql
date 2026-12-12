-- Hybrid & electric job list fill (research: docs/jobs-fill/hybrid-electric.json, trimmed in review).
-- Data only, written to be safe to re-run: every insert skips rows that already exist,
-- and anything whose job, group or section is missing (e.g. a fresh local database) is skipped.
-- Other names are added as 'owner' so they can be removed in Dominion > Jobs.

-- 3. Missing Hybrid & electric jobs (the high-confidence ones), each in its section.
do $$
declare
  eng uuid;
  j record;
  v_code text; v_op text; n int; v_initials text; new_id uuid;
begin
  select id into eng from public.maintenance_service_categories where code = 'sys_hybrid' and kind = 'system';
  if eng is null then return; end if;
  for j in select * from (values
    ('Inverter', null::text, true, 'replace', 'The box that turns the battery''s power into the three-phase supply the motor needs and back again when charging. On Toyota hybrids it has the converter built in and it is the usual cause of a red triangle and no drive.'),
    ('Hybrid Battery Cooling Fan', null::text, true, 'replace', 'The fan that blows cabin air through the drive battery to keep it cool. Replaced when it is noisy, seized, or the battery keeps overheating.')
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
    v_op := 'HEV-' || v_initials; n := 1;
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
select v.term, c.id, c.name, 'owner', now(), 'Job list fill (Hybrid & electric)'
  from (values
    ('inverter with converter', 'Inverter'),
    ('hybrid inverter', 'Inverter'),
    ('power control unit', 'Inverter'),
    ('inverter assembly', 'Inverter'),
    ('battery cooling fan', 'Hybrid Battery Cooling Fan'),
    ('hybrid battery fan', 'Hybrid Battery Cooling Fan'),
    ('battery fan motor', 'Hybrid Battery Cooling Fan'),
    ('battery blower', 'Hybrid Battery Cooling Fan'),
    ('battery water pump', 'Battery Coolant Pump'),
    ('ev coolant pump', 'Battery Coolant Pump'),
    ('battery circulation pump', 'Battery Coolant Pump'),
    ('battery coolant service', 'Battery Thermal Management Coolant Service'),
    ('battery coolant change', 'Battery Thermal Management Coolant Service'),
    ('ev coolant flush', 'Battery Thermal Management Coolant Service'),
    ('charge port', 'Charging Port'),
    ('charging socket', 'Charging Port'),
    ('charge socket', 'Charging Port'),
    ('charge port cleaning', 'Charging Port Inspection & Cleaning'),
    ('charging port check', 'Charging Port Inspection & Cleaning'),
    ('charge port inspection', 'Charging Port Inspection & Cleaning'),
    ('dc to dc converter', 'DC-DC Converter'),
    ('dc dc converter', 'DC-DC Converter'),
    ('voltage converter', 'DC-DC Converter'),
    ('battery fan cleaning', 'HV Battery Cooling Fan & Duct Cleaning'),
    ('hybrid battery fan cleaning', 'HV Battery Cooling Fan & Duct Cleaning'),
    ('battery cooling fan cleaning', 'HV Battery Cooling Fan & Duct Cleaning'),
    ('battery fan filter', 'HV Battery Cooling Fan Filter'),
    ('hybrid battery filter', 'HV Battery Cooling Fan Filter'),
    ('battery cooling filter', 'HV Battery Cooling Fan Filter'),
    ('hybrid battery test', 'HV Battery Health Check'),
    ('battery health check', 'HV Battery Health Check'),
    ('hybrid battery check', 'HV Battery Health Check'),
    ('battery module', 'HV Battery Module Replacement'),
    ('hybrid module replacement', 'HV Battery Module Replacement'),
    ('battery cell replacement', 'HV Battery Module Replacement'),
    ('hybrid battery', 'HV Battery Pack Replacement'),
    ('traction battery', 'HV Battery Pack Replacement'),
    ('drive battery', 'HV Battery Pack Replacement'),
    ('battery pack', 'HV Battery Pack Replacement'),
    ('hv cable', 'HV Cable / Connector Replacement'),
    ('high voltage cable', 'HV Cable / Connector Replacement'),
    ('orange cable', 'HV Cable / Connector Replacement'),
    ('hv harness', 'HV Cable / Connector Replacement'),
    ('insulation test', 'HV Cable & Insulation Resistance Inspection'),
    ('hv insulation test', 'HV Cable & Insulation Resistance Inspection'),
    ('megger test', 'HV Cable & Insulation Resistance Inspection'),
    ('insulation resistance test', 'HV Cable & Insulation Resistance Inspection'),
    ('inverter water pump', 'Inverter Coolant Pump'),
    ('inverter pump', 'Inverter Coolant Pump'),
    ('inverter coolant flush', 'Inverter Coolant Service'),
    ('inverter coolant change', 'Inverter Coolant Service'),
    ('onboard charger', 'On-Board Charger'),
    ('charger unit', 'On-Board Charger'),
    ('charging module', 'On-Board Charger'),
    ('reduction gear oil', 'Reduction Gear Oil Change'),
    ('ev gearbox oil', 'Reduction Gear Oil Change'),
    ('transaxle oil', 'Reduction Gear Oil Change'),
    ('drive motor', 'Traction Motor'),
    ('ev motor', 'Traction Motor')
  ) as v(term, job)
  join public.maintenance_service_categories c
    on c.name = v.job and c.kind = 'component' and c.status = 'active'
   and c.parent_id = (select id from public.maintenance_service_categories where code = 'sys_hybrid' and kind = 'system')
 where not exists (select 1 from public.part_term_synonym s where s.term = v.term)
   and not exists (select 1 from public.maintenance_service_categories o
                    where o.kind = 'component' and o.status = 'active' and o.id <> c.id and lower(o.name) = v.term)
on conflict (term) do nothing;

-- 5. Also do (only the strong ones, at most two new per job). Targets may be in any group.
insert into public.maintenance_job_relations (from_category_id, to_category_id, relation_type, note)
select f.id, t.id, 'recommended_with', v.note
  from (values
    ('HV Battery Cooling Fan & Duct Cleaning', 'HV Battery Cooling Fan Filter', 'The filter is changed whenever the fan and duct are cleaned.'),
    ('HV Battery Cooling Fan Filter', 'HV Battery Cooling Fan & Duct Cleaning', 'The duct is cleaned whenever the filter is changed.'),
    ('HV Battery Module Replacement', 'HV Battery Health Check', 'The battery is retested after the module is changed.'),
    ('HV Battery Pack Replacement', 'HV Battery Health Check', 'The new pack is tested before the car is handed back.'),
    ('HV Cable / Connector Replacement', 'HV Cable & Insulation Resistance Inspection', 'The insulation is tested after a cable or connector is changed.'),
    ('HV Cable & Insulation Resistance Inspection', 'HV Battery Health Check', 'Both are done together when a hybrid comes in with a high-voltage fault code.')
  ) as v(from_name, to_name, note)
  join public.maintenance_service_categories f
    on f.name = v.from_name and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_hybrid' and kind = 'system')
  join lateral (select id from public.maintenance_service_categories
                 where name = v.to_name and kind = 'component' and status = 'active' order by created_at limit 1) t on true
 where f.id <> t.id
   and not exists (select 1 from public.maintenance_job_item i where i.job_id = f.id and i.part_type_id = t.id and i.removed_at is null)
on conflict (from_category_id, to_category_id, relation_type) do nothing;
