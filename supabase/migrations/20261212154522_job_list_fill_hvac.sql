-- HVAC job list fill (research: docs/jobs-fill/hvac.json, trimmed in review).
-- Data only, written to be safe to re-run: every insert skips rows that already exist,
-- and anything whose job, group or section is missing (e.g. a fresh local database) is skipped.
-- Other names are added as 'owner' so they can be removed in Dominion > Jobs.

-- 3. Missing HVAC jobs (the high-confidence ones), each in its section.
do $$
declare
  eng uuid;
  j record;
  v_code text; v_op text; n int; v_initials text; new_id uuid;
begin
  select id into eng from public.maintenance_service_categories where code = 'sys_hvac' and kind = 'system';
  if eng is null then return; end if;
  for j in select * from (values
    ('A/C Compressor', null::text, true, 'replace', 'The belt-driven air conditioning compressor on petrol cars and some hybrids, which pumps the refrigerant round the system. Replaced when it seizes, leaks or stops pumping.'),
    ('A/C Condenser', null::text, true, 'replace', 'The radiator-like cooler in front of the radiator that gets rid of the heat from the refrigerant. Replaced when it leaks after a stone hit or from corrosion.'),
    ('A/C Receiver-Drier', null::text, true, 'replace', 'The small canister that removes moisture from the refrigerant. It must be renewed whenever the system is opened, or the new compressor will fail.'),
    ('A/C Hose / Pipe', null::text, true, 'replace', 'The rubber and metal pipes that carry refrigerant between the compressor, condenser and evaporator, replaced when they leak or the crimp fails.')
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
    v_op := 'HVAC-' || v_initials; n := 1;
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
select v.term, c.id, c.name, 'owner', now(), 'Job list fill (HVAC)'
  from (values
    ('aircon compressor', 'A/C Compressor'),
    ('a/c pump', 'A/C Compressor'),
    ('air con compressor', 'A/C Compressor'),
    ('belt driven compressor', 'A/C Compressor'),
    ('condenser', 'A/C Condenser'),
    ('aircon condenser', 'A/C Condenser'),
    ('a/c condenser radiator', 'A/C Condenser'),
    ('ac condenser', 'A/C Condenser'),
    ('receiver drier', 'A/C Receiver-Drier'),
    ('filter drier', 'A/C Receiver-Drier'),
    ('drier', 'A/C Receiver-Drier'),
    ('aircon hose', 'A/C Hose / Pipe'),
    ('a/c pipe', 'A/C Hose / Pipe'),
    ('refrigerant hose', 'A/C Hose / Pipe'),
    ('ac line', 'A/C Hose / Pipe'),
    ('a/c suction hose', 'A/C Hose / Pipe'),
    ('a/c discharge hose', 'A/C Hose / Pipe'),
    ('aircon cleaning', 'A/C Evaporator Cleaning'),
    ('evaporator cleaning', 'A/C Evaporator Cleaning'),
    ('cooling coil cleaning', 'A/C Evaporator Cleaning'),
    ('ac cleaning', 'A/C Evaporator Cleaning'),
    ('gas up', 'A/C Recharge'),
    ('regas', 'A/C Recharge'),
    ('aircon gas', 'A/C Recharge'),
    ('refrigerant fill', 'A/C Recharge'),
    ('aircon fogging', 'A/C Vent Disinfection'),
    ('vent fogging', 'A/C Vent Disinfection'),
    ('aircon disinfect', 'A/C Vent Disinfection'),
    ('cabin disinfection', 'A/C Vent Disinfection'),
    ('a/c amplifier', 'Air conditioner amplifier'),
    ('aircon amplifier', 'Air conditioner amplifier'),
    ('a/c control module', 'Air conditioner amplifier'),
    ('blower', 'Blower motor'),
    ('a/c blower motor', 'Blower motor'),
    ('cabin fan motor', 'Blower motor'),
    ('blower motor resistor', 'Blower resistor'),
    ('fan resistor', 'Blower resistor'),
    ('cabin air filter', 'Cabin A/C Filter'),
    ('interior filter', 'Cabin A/C Filter'),
    ('evaporator', 'Cooler evaporator'),
    ('a/c evaporator', 'Cooler evaporator'),
    ('cooling coil', 'Cooler evaporator'),
    ('evaporator coil', 'Cooler evaporator'),
    ('expansion valve', 'Cooler expansion valve'),
    ('a/c expansion valve', 'Cooler expansion valve'),
    ('tx valve', 'Cooler expansion valve'),
    ('evaporator thermistor', 'Cooler thermistor'),
    ('a/c thermistor', 'Cooler thermistor'),
    ('airmix servo', 'Damper for airmix servo'),
    ('air mix actuator', 'Damper for airmix servo'),
    ('blend door actuator', 'Damper for airmix servo'),
    ('temperature door motor', 'Damper for airmix servo'),
    ('mode servo', 'Damper for mode servo'),
    ('mode door actuator', 'Damper for mode servo'),
    ('mode motor', 'Damper for mode servo'),
    ('recirculation servo', 'Damper for recirculation fresh servo'),
    ('recirc door actuator', 'Damper for recirculation fresh servo'),
    ('fresh air servo', 'Damper for recirculation fresh servo'),
    ('electric compressor', 'Electric A/C Compressor'),
    ('hv compressor', 'Electric A/C Compressor'),
    ('high voltage compressor', 'Electric A/C Compressor'),
    ('heater core', 'Heater radiator unit'),
    ('heater matrix', 'Heater radiator unit'),
    ('heater radiator', 'Heater radiator unit'),
    ('ptc relay', 'Ptc heater relay'),
    ('ptc heater', 'Quick heater'),
    ('auxiliary heater', 'Quick heater'),
    ('seat heater button', 'Seat heater switch'),
    ('heated seat switch', 'Seat heater switch')
  ) as v(term, job)
  join public.maintenance_service_categories c
    on c.name = v.job and c.kind = 'component' and c.status = 'active'
   and c.parent_id = (select id from public.maintenance_service_categories where code = 'sys_hvac' and kind = 'system')
 where not exists (select 1 from public.part_term_synonym s where s.term = v.term)
   and not exists (select 1 from public.maintenance_service_categories o
                    where o.kind = 'component' and o.status = 'active' and o.id <> c.id and lower(o.name) = v.term)
on conflict (term) do nothing;

-- 5. Also do (only the strong ones, at most two new per job). Targets may be in any group.
insert into public.maintenance_job_relations (from_category_id, to_category_id, relation_type, note)
select f.id, t.id, 'recommended_with', v.note
  from (values
    ('A/C Evaporator Cleaning', 'Cabin A/C Filter', 'The filter is changed at the same time because the dirty evaporator is what made it smell.'),
    ('A/C Evaporator Cleaning', 'A/C Vent Disinfection', 'The vents are fogged after the evaporator is cleaned, otherwise the smell comes straight back.'),
    ('A/C Vent Disinfection', 'A/C Evaporator Cleaning', 'Done after the evaporator is cleaned so the ducts are treated too.'),
    ('A/C Vent Disinfection', 'Cabin A/C Filter', 'A new filter goes in at the same time.'),
    ('Blower motor', 'Cabin A/C Filter', 'The filter sits beside the blower and is changed while it is out.'),
    ('Blower motor', 'Blower resistor', 'A failed resistor is often what killed the motor, so it is checked and renewed with it.'),
    ('Blower resistor', 'Blower motor', 'Checked and usually renewed together, because a seized motor burns out the resistor.'),
    ('Cooler evaporator', 'Cooler expansion valve', 'The valve bolts straight to the evaporator and is renewed with it.'),
    ('Cooler evaporator', 'A/C Evaporator Cleaning', 'The whole dash is apart, so the housing is cleaned out in the same visit.'),
    ('Cooler expansion valve', 'Cooler evaporator', 'Fitted directly to the evaporator, so both are done in one visit.'),
    ('Cooler expansion valve', 'A/C Recharge', 'The system is opened, so it has to be recharged afterwards.'),
    ('Electric A/C Compressor', 'Cooler expansion valve', 'A new compressor needs a new expansion valve, because debris from a failed one blocks it.'),
    ('Heater radiator unit', 'Heater hose', 'The hoses come off the heater core and are renewed with it.'),
    ('Heater radiator unit', 'Radiator Coolant Flush', 'The cooling system is drained and refilled anyway.'),
    ('Ptc heater relay', 'Quick heater', 'When the quick heater does not work, the relay and the heater are both checked and one is replaced.'),
    ('Quick heater', 'Ptc heater relay', 'Checked and renewed together.')
  ) as v(from_name, to_name, note)
  join public.maintenance_service_categories f
    on f.name = v.from_name and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_hvac' and kind = 'system')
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
    ('Air conditioner amplifier', 'supply', 'Electrical Contact Cleaner', 'sometimes', 1::numeric, 'On the multi-plug before the new amplifier goes in.'),
    ('Blower motor', 'supply', 'Cabin Filter Housing Cleaner', 'sometimes', 1::numeric, 'The housing is usually full of leaves and dirt.'),
    ('Electric A/C Compressor', 'part_type', 'Cooler expansion valve', 'usually', 1::numeric, 'Renewed with the compressor so the new one is not contaminated.'),
    ('Heater radiator unit', 'supply', 'Coolant / Antifreeze', 'usually', null::numeric, 'The cooling system is drained for the heater core.'),
    ('Heater radiator unit', 'supply', 'RTV Gasket Sealant', 'sometimes', 1::numeric, 'Where the housing is sealed with sealant rather than a gasket.')
  ) as v(job, kind, item, need, qty, note)
  join public.maintenance_service_categories f
    on f.name = v.job and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_hvac' and kind = 'system')
  left join lateral (select id from public.maintenance_service_categories
                      where v.kind = 'part_type' and name = v.item and kind = 'component' and is_part and status = 'active' limit 1) p on true
  left join lateral (select id from public.maintenance_supply where v.kind = 'supply' and name = v.item and status = 'active' limit 1) s on true
 where (p.id is not null or s.id is not null)
   and not exists (select 1 from public.maintenance_job_item i where i.job_id = f.id and i.removed_at is null
                    and (i.part_type_id = p.id or i.supply_id = s.id))
   and not exists (select 1 from public.maintenance_job_relations r where r.from_category_id = f.id and r.to_category_id = p.id);
