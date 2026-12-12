-- Lighting & visibility job list fill (research: docs/jobs-fill/lighting-visibility.json, trimmed in review).
-- Data only, written to be safe to re-run: every insert skips rows that already exist,
-- and anything whose job, group or section is missing (e.g. a fresh local database) is skipped.
-- Other names are added as 'owner' so they can be removed in Dominion > Jobs.

-- 3. Missing Lighting & visibility jobs (the high-confidence ones), each in its section.
do $$
declare
  eng uuid;
  j record;
  v_code text; v_op text; n int; v_initials text; new_id uuid;
begin
  select id into eng from public.maintenance_service_categories where code = 'sys_lighting' and kind = 'system';
  if eng is null then return; end if;
  for j in select * from (values
    ('Wiper Motor', null::text, true, 'replace', 'The electric motor under the bonnet that drives the wipers. Replaced when the wipers stop, only run on one speed, or will not park.'),
    ('Wiper Linkage', null::text, true, 'replace', 'The arms and rods under the cowl that link the wiper motor to the two wipers. Replaced when the wipers flop loose or jam because the bushes have worn out.'),
    ('Washer Pump', null::text, true, 'replace', 'The small electric pump on the washer bottle that squirts water onto the windscreen. Replaced when the washers stop but the bottle is full.'),
    ('Headlight Lens Restoration', null::text, false, 'clean', 'Wet sanding and polishing the cloudy plastic cover on a headlight so it passes the light test and looks clear again.'),
    ('Windscreen Replacement', null::text, true, 'replace', 'Fitting a new windscreen after a crack or stone chip has spread, then sealing and refitting the trims.')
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
    v_op := 'LGT-' || v_initials; n := 1;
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
select v.term, c.id, c.name, 'owner', now(), 'Job list fill (Lighting & visibility)'
  from (values
    ('windscreen wiper motor', 'Wiper Motor'),
    ('front wiper motor', 'Wiper Motor'),
    ('rear wiper motor', 'Wiper Motor'),
    ('wiper transmission', 'Wiper Linkage'),
    ('wiper arms linkage', 'Wiper Linkage'),
    ('wiper linkage assembly', 'Wiper Linkage'),
    ('windscreen washer pump', 'Washer Pump'),
    ('washer motor', 'Washer Pump'),
    ('screen wash pump', 'Washer Pump'),
    ('headlight polishing', 'Headlight Lens Restoration'),
    ('headlight restoration', 'Headlight Lens Restoration'),
    ('polish headlights', 'Headlight Lens Restoration'),
    ('buff headlights', 'Headlight Lens Restoration'),
    ('windshield', 'Windscreen Replacement'),
    ('windscreen glass', 'Windscreen Replacement'),
    ('tail light bulb', 'Brake and tail bulb'),
    ('brake light bulb', 'Brake and tail bulb'),
    ('stop tail bulb', 'Brake and tail bulb'),
    ('double filament bulb', 'Brake and tail bulb'),
    ('door light switch', 'Courtesy lamp switch'),
    ('interior light switch', 'Courtesy lamp switch'),
    ('dome light switch', 'Courtesy lamp switch'),
    ('fog light relay', 'Fog lamp relay'),
    ('fog relay', 'Fog lamp relay'),
    ('fog bulb', 'Fog light bulb'),
    ('fog lamp bulb', 'Fog light bulb'),
    ('wiper deicer switch', 'Fr wiper deicer switch'),
    ('windscreen heater switch', 'Fr wiper deicer switch'),
    ('dimmer switch', 'Headlamp dimmer switch'),
    ('high low beam switch', 'Headlamp dimmer switch'),
    ('dip switch', 'Headlamp dimmer switch'),
    ('headlight leveling module', 'Headlamp leveling computer'),
    ('headlamp leveling module', 'Headlamp leveling computer'),
    ('headlamp assembly', 'Headlight assembly'),
    ('headlight unit', 'Headlight assembly'),
    ('headlight housing', 'Headlight assembly'),
    ('headlight lamp', 'Headlight bulb'),
    ('halogen bulb', 'Headlight bulb'),
    ('headlight globe', 'Headlight bulb'),
    ('turn signal bulb', 'Indicator bulb'),
    ('indicator lamp', 'Indicator bulb'),
    ('blinker bulb', 'Indicator bulb'),
    ('corner bulb', 'Indicator bulb'),
    ('headlight switch', 'Light control switch'),
    ('park light switch', 'Light control switch'),
    ('light check', 'Lights Check'),
    ('check lights', 'Lights Check'),
    ('lamp check', 'Lights Check'),
    ('mirror switch', 'Outer mirror switch'),
    ('side mirror switch', 'Outer mirror switch'),
    ('power mirror switch', 'Outer mirror switch'),
    ('brake light switch', 'Stop lamp switch'),
    ('stop light switch', 'Stop lamp switch'),
    ('brake pedal switch', 'Stop lamp switch'),
    ('wiper switch', 'Windshield wiper switch'),
    ('wiper stalk', 'Windshield wiper switch'),
    ('wiper blade set', 'Wiper Blades'),
    ('wiper rubbers', 'Wiper Blades'),
    ('blade refill', 'Wiper Blades'),
    ('windscreen wiper blade', 'Wiper Blades')
  ) as v(term, job)
  join public.maintenance_service_categories c
    on c.name = v.job and c.kind = 'component' and c.status = 'active'
   and c.parent_id = (select id from public.maintenance_service_categories where code = 'sys_lighting' and kind = 'system')
 where not exists (select 1 from public.part_term_synonym s where s.term = v.term)
   and not exists (select 1 from public.maintenance_service_categories o
                    where o.kind = 'component' and o.status = 'active' and o.id <> c.id and lower(o.name) = v.term)
on conflict (term) do nothing;

-- 5. Also do (only the strong ones, at most two new per job). Targets may be in any group.
insert into public.maintenance_job_relations (from_category_id, to_category_id, relation_type, note)
select f.id, t.id, 'recommended_with', v.note
  from (values
    ('Brake and tail bulb', 'Lights Check', 'A failed bulb is found during the light check and changed in the same visit.'),
    ('Headlamp dimmer switch', 'Combination switch', 'On most Toyotas the dip switch is inside the combination stalk, so the whole switch is replaced in one visit.'),
    ('Headlight assembly', 'Headlight bulb', 'New bulbs go into a new headlight unit.'),
    ('Headlight bulb', 'Lights Check', 'Found and changed during a light check.'),
    ('Indicator bulb', 'Lights Check', 'The indicator bulbs are part of the walk-around light check.'),
    ('Light control switch', 'Combination switch', 'The light switch is one part of the combination stalk, so the whole unit is replaced.'),
    ('Windshield wiper switch', 'Combination switch', 'The wiper switch is part of the combination stalk, so the whole unit goes in.')
  ) as v(from_name, to_name, note)
  join public.maintenance_service_categories f
    on f.name = v.from_name and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_lighting' and kind = 'system')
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
    ('Fog lamp relay', 'supply', 'Electrical Contact Cleaner', 'sometimes', 1::numeric, 'On the relay socket before the new relay goes in.')
  ) as v(job, kind, item, need, qty, note)
  join public.maintenance_service_categories f
    on f.name = v.job and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_lighting' and kind = 'system')
  left join lateral (select id from public.maintenance_service_categories
                      where v.kind = 'part_type' and name = v.item and kind = 'component' and is_part and status = 'active' limit 1) p on true
  left join lateral (select id from public.maintenance_supply where v.kind = 'supply' and name = v.item and status = 'active' limit 1) s on true
 where (p.id is not null or s.id is not null)
   and not exists (select 1 from public.maintenance_job_item i where i.job_id = f.id and i.removed_at is null
                    and (i.part_type_id = p.id or i.supply_id = s.id))
   and not exists (select 1 from public.maintenance_job_relations r where r.from_category_id = f.id and r.to_category_id = p.id);
