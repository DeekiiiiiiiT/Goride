-- Battery & electrical job list fill (research: docs/jobs-fill/battery-electrical.json, trimmed in review).
-- Data only, written to be safe to re-run: every insert skips rows that already exist,
-- and anything whose job, group or section is missing (e.g. a fresh local database) is skipped.
-- Other names are added as 'owner' so they can be removed in Dominion > Jobs.

-- 3. Missing Battery & electrical jobs (the high-confidence ones), each in its section.
do $$
declare
  eng uuid;
  j record;
  v_code text; v_op text; n int; v_initials text; new_id uuid;
begin
  select id into eng from public.maintenance_service_categories where code = 'sys_electrical' and kind = 'system';
  if eng is null then return; end if;
  for j in select * from (values
    ('Battery cable', null::text, true, 'replace', 'The thick positive and earth cables between the battery, the starter and the body. Replaced when they are corroded, brittle or the earth strap has rotted away.'),
    ('Battery terminal clamp', null::text, true, 'replace', 'The metal clamp that bolts the cable onto the battery post, replaced when it is eaten away by corrosion or will not tighten.'),
    ('Horn', null::text, true, 'replace', 'The horn itself, replaced when it is silent or croaks. A working horn is a roadworthy requirement.'),
    ('Main relay / EFI relay', null::text, true, 'replace', 'The main relay that powers the engine computer and the fuel pump on a Toyota. A failed one gives a crank-but-no-start with no spark and no fuel.')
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
    v_op := 'ELEC-' || v_initials; n := 1;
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
select v.term, c.id, c.name, 'owner', now(), 'Job list fill (Battery & electrical)'
  from (values
    ('earth strap', 'Battery cable'),
    ('earth cable', 'Battery cable'),
    ('negative cable', 'Battery cable'),
    ('starter cable', 'Battery cable'),
    ('ground strap', 'Battery cable'),
    ('battery terminal', 'Battery terminal clamp'),
    ('battery clamp', 'Battery terminal clamp'),
    ('terminal end', 'Battery terminal clamp'),
    ('battery post clamp', 'Battery terminal clamp'),
    ('hooter', 'Horn'),
    ('klaxon', 'Horn'),
    ('horn unit', 'Horn'),
    ('efi relay', 'Main relay / EFI relay'),
    ('main relay', 'Main relay / EFI relay'),
    ('engine main relay', 'Main relay / EFI relay'),
    ('circuit opening relay', 'Main relay / EFI relay'),
    ('dynamo', 'Alternator'),
    ('charging alternator', 'Alternator'),
    ('generator', 'Alternator'),
    ('lead acid battery', 'Battery'),
    ('maintenance free battery', 'Battery'),
    ('current sensor', 'Battery current sensor'),
    ('terminal cleaning', 'Battery Terminal Cleaning'),
    ('clean battery terminals', 'Battery Terminal Cleaning'),
    ('battery post cleaning', 'Battery Terminal Cleaning'),
    ('indicator switch', 'Combination switch'),
    ('stalks', 'Combination switch'),
    ('multi function switch', 'Combination switch'),
    ('wiper and light switch', 'Combination switch'),
    ('radiator fan motor', 'Cooling fan motor'),
    ('fan motor', 'Cooling fan motor'),
    ('condenser fan motor', 'Cooling fan motor'),
    ('fan relay', 'Cooling fan relay'),
    ('radiator fan relay', 'Cooling fan relay'),
    ('cruise cancel switch', 'Cruise control cancel switch'),
    ('rear defogger relay', 'Defogger relay'),
    ('demister relay', 'Defogger relay'),
    ('rear window heater relay', 'Defogger relay'),
    ('door ajar switch', 'Door control switch'),
    ('door switch', 'Door control switch'),
    ('door jamb switch', 'Door control switch'),
    ('camera switch', 'Front wide view switch'),
    ('wide view switch', 'Front wide view switch'),
    ('fuse box', 'Fuse block'),
    ('relay box', 'Fuse block'),
    ('fuse board', 'Fuse block'),
    ('fuse', 'Fusee'),
    ('blade fuse', 'Fusee'),
    ('cartridge fuse', 'Fusee'),
    ('fuse link', 'Fusee'),
    ('hazard switch', 'Hazard warning signal switch'),
    ('hazard light switch', 'Hazard warning signal switch'),
    ('four way switch', 'Hazard warning signal switch'),
    ('knock sensor', 'Knock control sensor'),
    ('detonation sensor', 'Knock control sensor'),
    ('radar sensor', 'Laser radar sensor'),
    ('millimeter wave sensor', 'Laser radar sensor'),
    ('pre crash sensor', 'Laser radar sensor'),
    ('gateway ecu', 'Network gateway computer'),
    ('network gateway module', 'Network gateway computer'),
    ('can gateway', 'Network gateway computer'),
    ('inhibitor switch', 'Neutral start switch'),
    ('park neutral switch', 'Neutral start switch'),
    ('transmission range switch', 'Neutral start switch'),
    ('oil pressure switch', 'Oil pressure for engine switch'),
    ('oil pressure sender', 'Oil pressure for engine switch'),
    ('oil light switch', 'Oil pressure for engine switch'),
    ('12v socket', 'Power outlet socket'),
    ('cigarette lighter socket', 'Power outlet socket'),
    ('power socket', 'Power outlet socket'),
    ('aux socket', 'Power outlet socket'),
    ('window switch', 'Power window regulator switch'),
    ('power window switch', 'Power window regulator switch'),
    ('master window switch', 'Power window regulator switch'),
    ('start button', 'Push start switch'),
    ('engine start button', 'Push start switch'),
    ('power button', 'Push start switch'),
    ('sliding door module', 'Slide door control computer'),
    ('power door module', 'Slide door control computer'),
    ('starter', 'Starter motor'),
    ('self starter', 'Starter motor'),
    ('starting motor', 'Starter motor'),
    ('start relay', 'Starter relay'),
    ('manifold absolute pressure sensor', 'Vacuum sensor'),
    ('vacuum switch', 'Vacuum sensor'),
    ('fan assembly', 'W/motor fan'),
    ('cooling fan assembly', 'W/motor fan'),
    ('fan with motor', 'W/motor fan'),
    ('coolant temperature sensor', 'Water temperature sensor'),
    ('water temp sender', 'Water temperature sensor'),
    ('ect sensor', 'Water temperature sensor')
  ) as v(term, job)
  join public.maintenance_service_categories c
    on c.name = v.job and c.kind = 'component' and c.status = 'active'
   and c.parent_id = (select id from public.maintenance_service_categories where code = 'sys_electrical' and kind = 'system')
 where not exists (select 1 from public.part_term_synonym s where s.term = v.term)
   and not exists (select 1 from public.maintenance_service_categories o
                    where o.kind = 'component' and o.status = 'active' and o.id <> c.id and lower(o.name) = v.term)
on conflict (term) do nothing;

-- 5. Also do (only the strong ones, at most two new per job). Targets may be in any group.
insert into public.maintenance_job_relations (from_category_id, to_category_id, relation_type, note)
select f.id, t.id, 'recommended_with', v.note
  from (values
    ('Acc socket relay', 'Power outlet socket', 'When the 12V socket is dead the relay and the socket are both checked in the same visit.'),
    ('Alternator', 'Drive / Serpentine Belt', 'The belt comes off the alternator, so a worn one is renewed while the job is open.'),
    ('Battery', 'Battery Terminal Cleaning', 'The terminals are always cleaned before a new battery goes on.'),
    ('Battery', 'Alternator', 'Charging is tested when the battery is replaced, and a failing alternator is the usual cause.'),
    ('Battery', 'Battery terminal clamp', 'A corroded or cracked clamp is replaced when the battery goes in.'),
    ('Battery Terminal Cleaning', 'Battery', 'Done whenever a battery is fitted or a slow crank is traced.'),
    ('Combination switch', 'Headlamp dimmer switch', 'The dip switch is inside this stalk, so both read as one repair.'),
    ('Combination switch', 'Light control switch', 'The light switch is part of the same unit.'),
    ('Cooling fan motor', 'Cooling fan relay', 'The relay is what usually kills the motor, so it is checked and renewed with it.'),
    ('Cooling fan relay', 'Cooling fan motor', 'Both are checked together when the engine overheats in traffic.'),
    ('Fuse block', 'Fusee', 'Fuses and the block are checked together; a blown fuse is what sends the car in.'),
    ('Fusee', 'Fuse block', 'A blown fuse is always traced through the block it sits in.'),
    ('Power outlet socket', 'Acc socket relay', 'The relay and socket are checked together when the outlet is dead.'),
    ('Starter motor', 'Starter relay', 'The relay is checked with the starter, because a failed relay looks exactly like a failed starter.'),
    ('Starter relay', 'Starter motor', 'Checked and replaced together on a crank fault.')
  ) as v(from_name, to_name, note)
  join public.maintenance_service_categories f
    on f.name = v.from_name and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_electrical' and kind = 'system')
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
    ('Acc socket relay', 'supply', 'Electrical Contact Cleaner', 'sometimes', 1::numeric, 'On the relay socket.'),
    ('Cooling fan motor', 'supply', 'Electrical Contact Cleaner', 'sometimes', 1::numeric, 'On the fan connector.'),
    ('Fuse block', 'supply', 'Electrical Contact Cleaner', 'sometimes', 1::numeric, 'Corroded fuse contacts.'),
    ('Water temperature sensor', 'supply', 'Coolant / Antifreeze', 'sometimes', null::numeric, 'Coolant is lost when the sensor is unscrewed from the housing.')
  ) as v(job, kind, item, need, qty, note)
  join public.maintenance_service_categories f
    on f.name = v.job and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_electrical' and kind = 'system')
  left join lateral (select id from public.maintenance_service_categories
                      where v.kind = 'part_type' and name = v.item and kind = 'component' and is_part and status = 'active' limit 1) p on true
  left join lateral (select id from public.maintenance_supply where v.kind = 'supply' and name = v.item and status = 'active' limit 1) s on true
 where (p.id is not null or s.id is not null)
   and not exists (select 1 from public.maintenance_job_item i where i.job_id = f.id and i.removed_at is null
                    and (i.part_type_id = p.id or i.supply_id = s.id))
   and not exists (select 1 from public.maintenance_job_relations r where r.from_category_id = f.id and r.to_category_id = p.id);
