-- Suspension & steering job list fill (research: docs/jobs-fill/suspension-steering.json, trimmed in review).
-- Data only, written to be safe to re-run: every insert skips rows that already exist,
-- and anything whose job, group or section is missing (e.g. a fresh local database) is skipped.
-- Other names are added as 'owner' so they can be removed in Dominion > Jobs.

-- 3. Missing Suspension & steering jobs (the high-confidence ones), each in its section.
do $$
declare
  eng uuid;
  j record;
  v_code text; v_op text; n int; v_initials text; new_id uuid;
begin
  select id into eng from public.maintenance_service_categories where code = 'sys_suspension' and kind = 'system';
  if eng is null then return; end if;
  for j in select * from (values
    ('Control arm', null::text, true, 'replace', 'The arm that hinges the wheel to the body, carrying the ball joint and the bushes. Replaced when it is bent by a pothole or its bushes are worn through.'),
    ('Control arm bush', null::text, true, 'replace', 'The rubber bush that lets the control arm move without transmitting noise, replaced when it is perished, split or knocking.'),
    ('Power steering rack', null::text, true, 'replace', 'The steering rack that turns the wheels, with the hydraulic ram built in on hydraulic cars. Replaced when it leaks or the steering is loose and clunks.'),
    ('Power steering pump', null::text, true, 'replace', 'The belt-driven pump that pressurises the power steering fluid. Replaced when the steering goes heavy or the pump whines and leaks.'),
    ('Power steering pressure hose', null::text, true, 'replace', 'The high-pressure hose from the pump to the rack, replaced when it weeps or bursts and the steering goes heavy.'),
    ('Inner tie rod', null::text, true, 'replace', 'The joint at the inner end of the tie rod, screwed into the rack. Replaced when it knocks or the steering has play.'),
    ('Steering rack boot', null::text, true, 'replace', 'The rubber gaiter over the end of the steering rack that keeps dirt out. Replaced when split, which is a roadworthy fail.')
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
    v_op := 'SUS-' || v_initials; n := 1;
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
select v.term, c.id, c.name, 'owner', now(), 'Job list fill (Suspension & steering)'
  from (values
    ('lower arm', 'Control arm'),
    ('wishbone', 'Control arm'),
    ('suspension arm', 'Control arm'),
    ('lower control arm', 'Control arm'),
    ('arm bush', 'Control arm bush'),
    ('control arm bushing', 'Control arm bush'),
    ('lower arm bush', 'Control arm bush'),
    ('wishbone bush', 'Control arm bush'),
    ('steering rack', 'Power steering rack'),
    ('rack and pinion', 'Power steering rack'),
    ('steering pump', 'Power steering pump'),
    ('ps pump', 'Power steering pump'),
    ('power steering hose', 'Power steering pressure hose'),
    ('steering pressure hose', 'Power steering pressure hose'),
    ('ps high pressure hose', 'Power steering pressure hose'),
    ('steering return hose', 'Power steering pressure hose'),
    ('rack end', 'Inner tie rod'),
    ('inner track rod', 'Inner tie rod'),
    ('tie rod inner', 'Inner tie rod'),
    ('steering rack end', 'Inner tie rod'),
    ('rack boot', 'Steering rack boot'),
    ('rack gaiter', 'Steering rack boot'),
    ('steering boot', 'Steering rack boot'),
    ('tie rod boot', 'Steering rack boot'),
    ('lower ball joint', 'Ball joint'),
    ('upper ball joint', 'Ball joint'),
    ('ball pin', 'Ball joint'),
    ('spring insulator', 'Front coil spring upper insulator'),
    ('upper spring rubber', 'Front coil spring upper insulator'),
    ('bump stop', 'Front spring bumper'),
    ('bump rubber', 'Front spring bumper'),
    ('suspension bump stop', 'Front spring bumper'),
    ('spring seat', 'Front spring seat'),
    ('lower spring seat', 'Front spring seat'),
    ('sway bar', 'Front Stabilizer Bar'),
    ('anti roll bar', 'Front Stabilizer Bar'),
    ('front sway bar', 'Front Stabilizer Bar'),
    ('stabilizer bar', 'Front Stabilizer Bar'),
    ('sway bar link', 'Front Stabilizer Link'),
    ('anti roll bar link', 'Front Stabilizer Link'),
    ('drop link', 'Front Stabilizer Link'),
    ('stabilizer link', 'Front Stabilizer Link'),
    ('power steering module', 'Power steering computer'),
    ('eps module', 'Power steering computer'),
    ('steering control module', 'Power steering computer'),
    ('rear sway bar', 'Rear Stabilizer Bar'),
    ('rear anti roll bar', 'Rear Stabilizer Bar'),
    ('rear sway bar link', 'Rear Stabilizer Link'),
    ('rear drop link', 'Rear Stabilizer Link'),
    ('shock', 'Shock absorber'),
    ('gas shock', 'Shock absorber'),
    ('absorbers', 'Shock absorber'),
    ('sway bar bush', 'Stabilizer bar bush'),
    ('anti roll bar bush', 'Stabilizer bar bush'),
    ('stabilizer bush', 'Stabilizer bar bush'),
    ('strut top mount', 'Strut mount'),
    ('top mount', 'Strut mount'),
    ('strut bearing', 'Strut mounting bearing'),
    ('top mount bearing', 'Strut mounting bearing'),
    ('track rod end', 'Tie rod end'),
    ('outer tie rod', 'Tie rod end'),
    ('steering tie rod end', 'Tie rod end'),
    ('hub bearing', 'Wheel bearing'),
    ('front wheel bearing', 'Wheel bearing'),
    ('rear wheel bearing', 'Wheel bearing')
  ) as v(term, job)
  join public.maintenance_service_categories c
    on c.name = v.job and c.kind = 'component' and c.status = 'active'
   and c.parent_id = (select id from public.maintenance_service_categories where code = 'sys_suspension' and kind = 'system')
 where not exists (select 1 from public.part_term_synonym s where s.term = v.term)
   and not exists (select 1 from public.maintenance_service_categories o
                    where o.kind = 'component' and o.status = 'active' and o.id <> c.id and lower(o.name) = v.term)
on conflict (term) do nothing;

-- 5. Also do (only the strong ones, at most two new per job). Targets may be in any group.
insert into public.maintenance_job_relations (from_category_id, to_category_id, relation_type, note)
select f.id, t.id, 'recommended_with', v.note
  from (values
    ('Ball joint', 'Tie rod end', 'Both are done in one front-end rebuild, and the tracking is set afterwards.'),
    ('Ball joint', 'Wheel Alignment', 'The alignment must be reset after a ball joint is changed.'),
    ('Coil spring', 'Shock absorber', 'The strut has to be stripped to change the spring, so the shocker goes back in new.'),
    ('Coil spring', 'Strut mount', 'The top mount is off anyway and is usually perished.'),
    ('Front coil spring upper insulator', 'Shock absorber', 'Only reachable with the strut stripped down.'),
    ('Front coil spring upper insulator', 'Strut mount', 'Sits directly under the mount, so both are done in one visit.'),
    ('Front spring bumper', 'Shock absorber', 'The bump stop clips onto the shocker rod, so it is changed when the shocker is.'),
    ('Front spring seat', 'Coil spring', 'The spring has to come out to change its seat.'),
    ('Front spring seat', 'Shock absorber', 'Done with the strut stripped.'),
    ('Front Stabilizer Bar', 'Front Stabilizer Link', 'The links have to come off to drop the bar and are usually worn as well.'),
    ('Front Stabilizer Bar', 'Stabilizer bar bush', 'New bushes go on a new or refitted bar.'),
    ('Front Stabilizer Link', 'Front Stabilizer Bar', 'Done together when the bar itself is bent or rusted through.'),
    ('Rear Stabilizer Bar', 'Rear Stabilizer Link', 'The links come off to drop the bar.'),
    ('Rear Stabilizer Bar', 'Stabilizer bar bush', 'New bushes with the bar.'),
    ('Rear Stabilizer Link', 'Rear Stabilizer Bar', 'Done together when the bar is also bad.'),
    ('Shock absorber', 'Strut mount', 'The top mount is off with the strut and is usually perished.'),
    ('Shock absorber', 'Strut mounting bearing', 'Renewed while the strut is apart.'),
    ('Stabilizer bar bush', 'Front Stabilizer Bar', 'Bushes are fitted whenever the front bar is off.'),
    ('Stabilizer bar bush', 'Rear Stabilizer Bar', 'Bushes are fitted whenever the rear bar is off.'),
    ('Strut mount', 'Strut mounting bearing', 'The bearing sits inside the mount and is renewed with it.'),
    ('Strut mount', 'Shock absorber', 'The strut comes out to change the mount, and the shocker is usually replaced then.'),
    ('Strut mounting bearing', 'Strut mount', 'Fitted inside the mount, so both are done together.'),
    ('Strut mounting bearing', 'Shock absorber', 'The strut is apart anyway.'),
    ('Tie rod end', 'Wheel Alignment', 'The tracking must be reset after a tie rod end is changed.')
  ) as v(from_name, to_name, note)
  join public.maintenance_service_categories f
    on f.name = v.from_name and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_suspension' and kind = 'system')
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
    ('Ball joint', 'supply', 'Penetrating Oil', 'usually', 1::numeric, 'The taper pin is usually seized in the arm.'),
    ('Ball joint', 'supply', 'Thread-Locking Fluid', 'sometimes', 1::numeric, 'On the retaining bolts.'),
    ('Coil spring', 'supply', 'Penetrating Oil', 'usually', 1::numeric, 'Rusted strut pinch bolts and top nuts.'),
    ('Front Stabilizer Bar', 'part_type', 'Stabilizer bar bush', 'usually', 2::numeric, 'One at each mounting point.'),
    ('Rear Stabilizer Bar', 'part_type', 'Stabilizer bar bush', 'usually', 2::numeric, 'One at each mounting point.'),
    ('Stabilizer bar bush', 'supply', 'Silicone Rubber Grease', 'usually', 1::numeric, 'On the bush so it does not squeak.'),
    ('Strut mount', 'supply', 'Penetrating Oil', 'sometimes', 1::numeric, 'For rusted top nuts.'),
    ('Tie rod end', 'supply', 'Penetrating Oil', 'usually', 1::numeric, 'The taper is usually seized.'),
    ('Wheel bearing', 'supply', 'High-Temp Bearing Grease', 'sometimes', 1::numeric, 'Only for the older repackable bearings; the sealed ones come greased.')
  ) as v(job, kind, item, need, qty, note)
  join public.maintenance_service_categories f
    on f.name = v.job and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_suspension' and kind = 'system')
  left join lateral (select id from public.maintenance_service_categories
                      where v.kind = 'part_type' and name = v.item and kind = 'component' and is_part and status = 'active' limit 1) p on true
  left join lateral (select id from public.maintenance_supply where v.kind = 'supply' and name = v.item and status = 'active' limit 1) s on true
 where (p.id is not null or s.id is not null)
   and not exists (select 1 from public.maintenance_job_item i where i.job_id = f.id and i.removed_at is null
                    and (i.part_type_id = p.id or i.supply_id = s.id))
   and not exists (select 1 from public.maintenance_job_relations r where r.from_category_id = f.id and r.to_category_id = p.id);
