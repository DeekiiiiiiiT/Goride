-- Brakes job list fill (research: docs/jobs-fill/brakes.json, trimmed in review).
-- Data only, written to be safe to re-run: every insert skips rows that already exist,
-- and anything whose job, group or section is missing (e.g. a fresh local database) is skipped.
-- Other names are added as 'owner' so they can be removed in Dominion > Jobs.

-- 3. Missing Brakes jobs (the high-confidence ones), each in its section.
do $$
declare
  eng uuid;
  j record;
  v_code text; v_op text; n int; v_initials text; new_id uuid;
begin
  select id into eng from public.maintenance_service_categories where code = 'sys_brakes' and kind = 'system';
  if eng is null then return; end if;
  for j in select * from (values
    ('Brake booster', null::text, true, 'replace', 'The big vacuum drum on the firewall that makes the pedal light to press. Replaced when the pedal goes hard or the engine idle changes when you press it.'),
    ('Brake line', null::text, true, 'replace', 'The rigid metal pipe that runs brake fluid along the car to each wheel, replaced when it is rusted or burst.'),
    ('ABS Hydraulic Unit', null::text, true, 'replace', 'The pump and valve block that pulses the brakes for ABS. Replaced when the ABS light stays on and the unit will not pump or hold pressure.'),
    ('Parking brake shoes', null::text, true, 'replace', 'The small shoes inside the rear disc that work the handbrake only, on cars with discs at the back.'),
    ('Brake Rotor Machining', null::text, false, 'machine', 'Skimming a scored or warped brake disc on the lathe instead of fitting a new one, then refitting it with new pads.')
  ) as t(name, section, is_part, action, description)
  loop
    continue when exists (select 1 from public.maintenance_service_categories where parent_id = eng and lower(name) = lower(j.name));
    v_code := regexp_replace(regexp_replace(lower(trim(j.name)), '[^a-z0-9]+', '_', 'g'), '^_+|_+$', '', 'g');
    n := 1;
    while exists (select 1 from public.maintenance_service_categories where code = case when n = 1 then v_code else v_code || '_' || n end) loop n := n + 1; end loop;
    if n > 1 then v_code := v_code || '_' || n; end if;
    select string_agg(upper(left(w, 1)), '') into v_initials from regexp_split_to_table(trim(j.name), '\s+') w;
    if position(' ' in trim(j.name)) = 0 then v_initials := upper(regexp_replace(j.name, '[^a-zA-Z]', '', 'g')); end if;
    v_initials := left(v_initials, 6);
    v_op := 'BRK-' || v_initials; n := 1;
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
select v.term, c.id, c.name, 'owner', now(), 'Job list fill (Brakes)'
  from (values
    ('brake servo', 'Brake booster'),
    ('vacuum booster', 'Brake booster'),
    ('power brake unit', 'Brake booster'),
    ('brake pipe', 'Brake line'),
    ('brake tube', 'Brake line'),
    ('metal brake pipe', 'Brake line'),
    ('abs pump', 'ABS Hydraulic Unit'),
    ('abs modulator', 'ABS Hydraulic Unit'),
    ('abs actuator', 'ABS Hydraulic Unit'),
    ('brake actuator', 'ABS Hydraulic Unit'),
    ('abs unit', 'ABS Hydraulic Unit'),
    ('handbrake shoes', 'Parking brake shoes'),
    ('rear parking shoes', 'Parking brake shoes'),
    ('drum in hat shoes', 'Parking brake shoes'),
    ('disc machining', 'Brake Rotor Machining'),
    ('rotor skimming', 'Brake Rotor Machining'),
    ('skim discs', 'Brake Rotor Machining'),
    ('turn the rotors', 'Brake Rotor Machining'),
    ('resurface rotors', 'Brake Rotor Machining'),
    ('abs sensor', 'ABS wheel sensor'),
    ('wheel speed sensor', 'ABS wheel sensor'),
    ('abs speed sensor', 'ABS wheel sensor'),
    ('adjuster lock', 'Adjuster lock for rear brake spring'),
    ('brake adjuster lock', 'Adjuster lock for rear brake spring'),
    ('backing plate', 'Brake backing rear plate'),
    ('brake backing plate', 'Brake backing rear plate'),
    ('dust plate', 'Brake backing rear plate'),
    ('front caliper', 'Brake caliper'),
    ('rear caliper', 'Brake caliper'),
    ('rear drum', 'Brake drum'),
    ('brake drum assembly', 'Brake drum'),
    ('brake oil', 'Brake Fluid'),
    ('brake fluid flush', 'Brake Fluid'),
    ('brake bleed', 'Brake Fluid'),
    ('bleed the brakes', 'Brake Fluid'),
    ('flexi hose', 'Brake hose'),
    ('brake flexi', 'Brake hose'),
    ('brake flexible hose', 'Brake hose'),
    ('pad set', 'Brake pads'),
    ('brake pad set', 'Brake pads'),
    ('front brake pads', 'Brake pads'),
    ('rear brake pads', 'Brake pads'),
    ('brake disc', 'Brake rotor'),
    ('front disc', 'Brake rotor'),
    ('vented disc', 'Brake rotor'),
    ('shoe set', 'Brake shoes'),
    ('brake shoe set', 'Brake shoes'),
    ('drum shoes', 'Brake shoes'),
    ('brake warning switch', 'Brake warning test switch'),
    ('low brake fluid switch', 'Brake warning test switch'),
    ('brake warning light switch', 'Brake warning test switch'),
    ('parking brake cable', 'Handbrake cable'),
    ('hand brake cable', 'Handbrake cable'),
    ('emergency brake cable', 'Handbrake cable'),
    ('handbrake wire', 'Handbrake cable'),
    ('brake master', 'Master cylinder'),
    ('brake master cylinder', 'Master cylinder'),
    ('master brake cylinder', 'Master cylinder'),
    ('parking brake strut', 'Parking brake shoe strut set'),
    ('brake shoe strut', 'Parking brake shoe strut set'),
    ('adjuster lever', 'Rear brake automatic adjust lever'),
    ('self adjuster', 'Rear brake automatic adjust lever'),
    ('automatic adjuster', 'Rear brake automatic adjust lever'),
    ('return spring', 'Shoe return for rear brake spring'),
    ('shoe return spring', 'Shoe return for rear brake spring'),
    ('brake spring kit', 'Shoe return for rear brake spring'),
    ('hold down spring', 'Spring for rear brake shoe hold down'),
    ('hold down pin', 'Spring for rear brake shoe hold down'),
    ('brake shoe hold down', 'Spring for rear brake shoe hold down'),
    ('horn pad', 'Steering pad switch'),
    ('horn pad switch', 'Steering pad switch'),
    ('rear wheel cylinder', 'Wheel cylinder'),
    ('brake wheel cylinder', 'Wheel cylinder')
  ) as v(term, job)
  join public.maintenance_service_categories c
    on c.name = v.job and c.kind = 'component' and c.status = 'active'
   and c.parent_id = (select id from public.maintenance_service_categories where code = 'sys_brakes' and kind = 'system')
 where not exists (select 1 from public.part_term_synonym s where s.term = v.term)
   and not exists (select 1 from public.maintenance_service_categories o
                    where o.kind = 'component' and o.status = 'active' and o.id <> c.id and lower(o.name) = v.term)
on conflict (term) do nothing;

-- 5. Also do (only the strong ones, at most two new per job). Targets may be in any group.
insert into public.maintenance_job_relations (from_category_id, to_category_id, relation_type, note)
select f.id, t.id, 'recommended_with', v.note
  from (values
    ('Adjuster lock for rear brake spring', 'Brake shoes', 'It sits inside the rear drum and only comes out when the shoes come off.'),
    ('Adjuster lock for rear brake spring', 'Rear brake automatic adjust lever', 'The lock and the lever are fitted as a pair.'),
    ('Brake backing rear plate', 'Brake shoes', 'Everything inside the drum has to come off to change the plate.'),
    ('Brake backing rear plate', 'Wheel cylinder', 'The cylinder bolts to the backing plate, so it is undone and resealed anyway.'),
    ('Brake caliper', 'Brake pads', 'New pads go in whenever a caliper is changed.'),
    ('Brake caliper', 'Brake rotor', 'A seized caliper usually has scored the disc as well.'),
    ('Brake caliper', 'Brake Fluid', 'The caliper is bled after it is fitted.'),
    ('Brake drum', 'Brake shoes', 'New shoes go on with a new or machined drum.'),
    ('Brake drum', 'Wheel cylinder', 'A leaking cylinder is what usually ruins the drum, so it is replaced in the same visit.'),
    ('Brake hose', 'Brake caliper', 'The hose is undone from the caliper and a seized caliper usually means both are done.'),
    ('Brake pads', 'Brake rotor', 'Pads and discs are done together when the disc is scored or below thickness.'),
    ('Brake pads', 'Brake Rotor Machining', 'The discs are skimmed flat when new pads go on a disc that is still thick enough.'),
    ('Brake rotor', 'Brake pads', 'New discs always get new pads.'),
    ('Brake shoes', 'Brake drum', 'The drum comes off to reach the shoes; it is machined or replaced at the same time.'),
    ('Brake shoes', 'Wheel cylinder', 'A leaking cylinder is what often started the job, and it is right there with the shoes off.'),
    ('Brake warning test switch', 'Master cylinder', 'The switch screws into the master cylinder, so it is off when the cylinder is changed.'),
    ('Handbrake cable', 'Brake shoes', 'A seized handbrake is often found with worn rear shoes, and both are done in one visit.'),
    ('Master cylinder', 'Brake warning test switch', 'The switch comes out of the old cylinder and goes into the new one.'),
    ('Master cylinder', 'Brake Fluid', 'The system is bled and refilled after the cylinder is changed.'),
    ('Parking brake shoe strut set', 'Brake shoes', 'Inside the rear drum, only reachable with the shoes off.'),
    ('Parking brake shoe strut set', 'Rear brake automatic adjust lever', 'Fitted in the same drum as the adjuster.'),
    ('Rear brake automatic adjust lever', 'Brake shoes', 'Only reachable with the shoes off.'),
    ('Rear brake automatic adjust lever', 'Adjuster lock for rear brake spring', 'The lever and its lock are fitted as a pair.'),
    ('Shoe return for rear brake spring', 'Brake shoes', 'Return springs are always renewed with new shoes.'),
    ('Shoe return for rear brake spring', 'Spring for rear brake shoe hold down', 'Both spring sets are sold and fitted together.'),
    ('Spring for rear brake shoe hold down', 'Brake shoes', 'Renewed with the shoes.'),
    ('Spring for rear brake shoe hold down', 'Shoe return for rear brake spring', 'Both spring sets are fitted together.'),
    ('Wheel cylinder', 'Brake shoes', 'A leaking cylinder soaks the shoes, so they are replaced together.'),
    ('Wheel cylinder', 'Brake drum', 'The drum comes off to get at the cylinder, and is often scored or rusted.')
  ) as v(from_name, to_name, note)
  join public.maintenance_service_categories f
    on f.name = v.from_name and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_brakes' and kind = 'system')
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
    ('Adjuster lock for rear brake spring', 'supply', 'Brake Cleaner', 'usually', 1::numeric, 'The drum is full of dust once it is off.'),
    ('Adjuster lock for rear brake spring', 'supply', 'Silicone Brake Grease', 'sometimes', 1::numeric, 'On the pivot so the adjuster moves freely.'),
    ('Brake backing rear plate', 'supply', 'Brake Cleaner', 'usually', 1::numeric, ''),
    ('Brake backing rear plate', 'supply', 'Silicone Brake Grease', 'sometimes', 1::numeric, 'On the shoe contact pads.'),
    ('Brake caliper', 'part_type', 'Brake hose', 'sometimes', 1::numeric, 'If the old hose is cracked or the fitting is seized.'),
    ('Brake shoes', 'part_type', 'Wheel cylinder', 'sometimes', 1::numeric, 'Found leaking once the drum is off.'),
    ('Brake warning test switch', 'supply', 'Brake Fluid', 'sometimes', 1::numeric, 'Fluid is lost when the switch is unscrewed, so the reservoir is topped up.'),
    ('Parking brake shoe strut set', 'supply', 'Brake Cleaner', 'usually', 1::numeric, ''),
    ('Rear brake automatic adjust lever', 'supply', 'Brake Cleaner', 'usually', 1::numeric, ''),
    ('Shoe return for rear brake spring', 'supply', 'Brake Cleaner', 'usually', 1::numeric, ''),
    ('Spring for rear brake shoe hold down', 'supply', 'Brake Cleaner', 'usually', 1::numeric, ''),
    ('Wheel cylinder', 'part_type', 'Rear wheel cylinder kit', 'sometimes', 1::numeric, 'The cheaper repair when the bore is clean: reseal instead of replacing the cylinder.')
  ) as v(job, kind, item, need, qty, note)
  join public.maintenance_service_categories f
    on f.name = v.job and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_brakes' and kind = 'system')
  left join lateral (select id from public.maintenance_service_categories
                      where v.kind = 'part_type' and name = v.item and kind = 'component' and is_part and status = 'active' limit 1) p on true
  left join lateral (select id from public.maintenance_supply where v.kind = 'supply' and name = v.item and status = 'active' limit 1) s on true
 where (p.id is not null or s.id is not null)
   and not exists (select 1 from public.maintenance_job_item i where i.job_id = f.id and i.removed_at is null
                    and (i.part_type_id = p.id or i.supply_id = s.id))
   and not exists (select 1 from public.maintenance_job_relations r where r.from_category_id = f.id and r.to_category_id = p.id);
