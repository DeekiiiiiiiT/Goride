-- Engine job list fill (research: docs/jobs-fill/engine.json, trimmed in review).
-- Data only, written to be safe to re-run: every insert skips rows that already exist,
-- and anything whose job, group or section is missing (e.g. a fresh local database) is skipped.
-- Other names are added as 'owner' so they can be removed in Dominion > Jobs.

-- 1. Wrong other names: they send a search to the wrong job.
delete from public.part_term_synonym s
 using public.maintenance_service_categories c
 where c.id = s.maintenance_component_id and c.name = 'Engine oil' and s.term in ('oil filter', 'lube filter');
delete from public.part_term_synonym s
 using public.maintenance_service_categories c
 where c.id = s.maintenance_component_id and c.name = 'Brake pads' and s.term = 'brake shoes';

-- 2. New supply used by Fuel Injector Replacement.
insert into public.maintenance_supply (code, name, description, icon_key, unit_id, status, family)
select (select 'SUP-' || lpad((coalesce(max(substring(code from 5)::int), 0) + 1)::text, 5, '0')
          from public.maintenance_supply where code ~ '^SUP-[0-9]+$'),
       'Fuel Injector O-Ring Kit',
       'New O-rings and insulators for each fuel injector taken out, so it seals without a fuel leak.',
       'tube', u.id, 'active', 'sealant'
  from public.maintenance_unit u
 where u.code = 'kit'
   and not exists (select 1 from public.maintenance_supply where lower(name) = lower('Fuel Injector O-Ring Kit') and status = 'active')
 limit 1;

-- 3. Missing Engine jobs (the high-confidence ones), each in its section.
do $$
declare
  eng uuid;
  j record;
  v_code text; v_op text; n int; v_initials text; new_id uuid;
begin
  select id into eng from public.maintenance_service_categories where code = 'sys_engine' and kind = 'system';
  if eng is null then return; end if;
  for j in select * from (values
    ('Fuel pump', 'Fuel System', true, 'replace', 'The electric pump in the fuel tank that sends petrol or diesel to the engine. Replaced when the car cranks but will not start, or cuts out under load.'),
    ('Camshaft position sensor', 'Ignition System', true, 'replace', 'The sensor that tells the engine computer where the camshaft is so it can time the spark and injection. A failed one causes a no-start or a sudden cut-out.'),
    ('Crankshaft position sensor', 'Ignition System', true, 'replace', 'The sensor that reads the crank pulley or flywheel so the computer knows the engine speed and position. A failed one stops the spark and the injectors dead.'),
    ('Camshaft oil seal', 'Cylinder Head', true, 'replace', 'The seal at the end of the camshaft that stops oil leaking out past the cam pulley. Replaced when oil runs down the front of the engine or onto the timing belt.'),
    ('Crankshaft front oil seal', 'Crankshaft & Rotating Assembly', true, 'replace', 'The seal behind the crank pulley that stops oil escaping at the front of the engine. Replaced when oil is thrown off the crank pulley.'),
    ('Rear main oil seal', 'Crankshaft & Rotating Assembly', true, 'replace', 'The seal at the back of the crankshaft that stops oil getting onto the clutch or the flywheel. Replaced when oil drips from between the engine and gearbox.'),
    ('Oil pump', 'Crankshaft & Rotating Assembly', true, 'replace', 'The pump that pushes oil round the engine, driven off the crank or the timing chain. Replaced when oil pressure is low or the pump is worn out.'),
    ('EGR valve', 'Fluids & Emissions', true, 'replace', 'The valve that recirculates exhaust gas into the intake. Replaced when it is stuck and the engine surges, pings or throws an EGR fault.'),
    ('Turbocharger', 'Air Intake & Induction', true, 'replace', 'The turbo that forces extra air into a diesel or small petrol engine. Replaced when it is worn, seized, smoking or whistling.'),
    ('Idler pulley', 'Accessory & Timing Drive', true, 'replace', 'The smooth pulley the drive belt runs on that is not the tensioner. Replaced when its bearing rumbles or squeals.'),
    ('Crank pulley', 'Accessory & Timing Drive', true, 'replace', 'The pulley on the front of the crankshaft that drives the belts and carries the harmonic balancer. Replaced when the rubber bond fails or it is damaged.')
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
    v_op := 'ENG-' || v_initials; n := 1;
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
       false, false, 0, eng, 'component', v_op, false, j.is_part, case when j.is_part then 'engine' else null end,
       'active', 'none', 'active', j.action)
    returning id into new_id;
    insert into public.maintenance_job_section_members (section_id, category_id, system_id, sort_order)
    select s.id, new_id, eng, coalesce((select max(sort_order) from public.maintenance_job_section_members where section_id = s.id), 0) + 10
      from public.maintenance_job_sections s where s.system_id = eng and s.name = j.section;
  end loop;
end $$;

-- 4. Other names ("Also called"). A name already used anywhere is left as it is.
insert into public.part_term_synonym (term, maintenance_component_id, canonical, added_by, added_at, reason)
select v.term, c.id, c.name, 'owner', now(), 'Job list fill (Engine)'
  from (values
    ('in tank pump', 'Fuel pump'),
    ('petrol pump', 'Fuel pump'),
    ('diesel pump', 'Fuel pump'),
    ('fuel pump assembly', 'Fuel pump'),
    ('cam sensor', 'Camshaft position sensor'),
    ('camshaft sensor', 'Camshaft position sensor'),
    ('crank sensor', 'Crankshaft position sensor'),
    ('crankshaft sensor', 'Crankshaft position sensor'),
    ('engine speed sensor', 'Crankshaft position sensor'),
    ('ckp sensor', 'Crankshaft position sensor'),
    ('cam seal', 'Camshaft oil seal'),
    ('camshaft seal', 'Camshaft oil seal'),
    ('cam oil seal', 'Camshaft oil seal'),
    ('camshaft front seal', 'Camshaft oil seal'),
    ('front crank seal', 'Crankshaft front oil seal'),
    ('crank seal', 'Crankshaft front oil seal'),
    ('front main seal', 'Crankshaft front oil seal'),
    ('oil pump seal', 'Crankshaft front oil seal'),
    ('rear main seal', 'Rear main oil seal'),
    ('crank rear seal', 'Rear main oil seal'),
    ('rear crank seal', 'Rear main oil seal'),
    ('flywheel seal', 'Rear main oil seal'),
    ('engine oil pump', 'Oil pump'),
    ('lubrication pump', 'Oil pump'),
    ('egr valve assembly', 'EGR valve'),
    ('exhaust gas recirculation valve', 'EGR valve'),
    ('turbo', 'Turbocharger'),
    ('turbo charger', 'Turbocharger'),
    ('turbo unit', 'Turbocharger'),
    ('turbo assembly', 'Turbocharger'),
    ('belt idler', 'Idler pulley'),
    ('harmonic balancer', 'Crank pulley'),
    ('crankshaft pulley', 'Crank pulley'),
    ('front pulley', 'Crank pulley'),
    ('damper pulley', 'Crank pulley'),
    ('air box', 'Air cleaner housing'),
    ('air filter box', 'Air cleaner housing'),
    ('air cleaner box', 'Air cleaner housing'),
    ('air intake pipe', 'Air cleaner inlet'),
    ('air inlet pipe', 'Air cleaner inlet'),
    ('carb clean', 'Carburetor Cleaning'),
    ('clean carburetor', 'Carburetor Cleaning'),
    ('carburettor cleaning', 'Carburetor Cleaning'),
    ('drain cock', 'Cock'),
    ('coolant drain tap', 'Cock'),
    ('drain tap', 'Cock'),
    ('radiator drain plug', 'Cock'),
    ('coolant drain cock', 'Cock'),
    ('big end bearings', 'Connecting Rod Bearing Replacement'),
    ('con rod bearings', 'Connecting Rod Bearing Replacement'),
    ('rod bearings', 'Connecting Rod Bearing Replacement'),
    ('big end shells', 'Connecting Rod Bearing Replacement'),
    ('crank grinding', 'Crankshaft Machining / Polishing'),
    ('crankshaft grinding', 'Crankshaft Machining / Polishing'),
    ('crank polishing', 'Crankshaft Machining / Polishing'),
    ('crankshaft regrind', 'Crankshaft Machining / Polishing'),
    ('head skimming', 'Cylinder Head Machining / Resurfacing'),
    ('head resurfacing', 'Cylinder Head Machining / Resurfacing'),
    ('skim head', 'Cylinder Head Machining / Resurfacing'),
    ('head machining', 'Cylinder Head Machining / Resurfacing'),
    ('rebore', 'Cylinder Honing / Boring'),
    ('cylinder rebore', 'Cylinder Honing / Boring'),
    ('bore out', 'Cylinder Honing / Boring'),
    ('egr clean', 'EGR Valve Cleaning'),
    ('clean egr', 'EGR Valve Cleaning'),
    ('egr valve clean', 'EGR Valve Cleaning'),
    ('engine wash', 'Engine Bay Degreasing'),
    ('engine degrease', 'Engine Bay Degreasing'),
    ('wash engine bay', 'Engine Bay Degreasing'),
    ('steam clean engine', 'Engine Bay Degreasing'),
    ('engine mounting', 'Engine mount'),
    ('motor mount', 'Engine mount'),
    ('engine mount bracket', 'Engine mount'),
    ('engine lube', 'Engine oil'),
    ('oil service', 'Engine oil'),
    ('change oil', 'Engine oil'),
    ('engine rebuild', 'Engine Overhaul / Rebuild'),
    ('full overhaul', 'Engine Overhaul / Rebuild'),
    ('top overhaul', 'Engine Overhaul / Rebuild'),
    ('engine labour', 'Engine service labor'),
    ('service labour', 'Engine service labor'),
    ('fan blade', 'Fan'),
    ('mechanical fan', 'Fan'),
    ('cooling fan blade', 'Fan'),
    ('injector clean', 'Fuel Injector Cleaning / Induction Service'),
    ('fuel injection service', 'Fuel Injector Cleaning / Induction Service'),
    ('induction clean', 'Fuel Injector Cleaning / Induction Service'),
    ('injector service', 'Fuel Injector Cleaning / Induction Service'),
    ('injector set', 'Fuel Injector Replacement'),
    ('fuel injectors', 'Fuel Injector Replacement'),
    ('fuel gauge sender', 'Fuel sender gage'),
    ('fuel level sender', 'Fuel sender gage'),
    ('fuel sender unit', 'Fuel sender gage'),
    ('fuel gauge unit', 'Fuel sender gage'),
    ('fuel sender gauge', 'Fuel sender gage'),
    ('cylinder head gasket', 'Head Gasket'),
    ('head gasket set', 'Head Gasket'),
    ('blown head gasket', 'Head Gasket'),
    ('coil pack', 'Ignition coil'),
    ('ignition coil pack', 'Ignition coil'),
    ('plug coil', 'Ignition coil'),
    ('inlet manifold gasket', 'Intake Manifold Gasket'),
    ('intake gasket', 'Intake Manifold Gasket'),
    ('walnut blasting', 'Intake Valve Carbon Cleaning (Walnut Blasting)'),
    ('carbon clean', 'Intake Valve Carbon Cleaning (Walnut Blasting)'),
    ('intake cleaning', 'Intake Valve Carbon Cleaning (Walnut Blasting)'),
    ('intercooler flush', 'Intercooler Cleaning'),
    ('clean intercooler', 'Intercooler Cleaning'),
    ('charge cooler cleaning', 'Intercooler Cleaning'),
    ('oil leak check', 'Leak Inspection'),
    ('find oil leak', 'Leak Inspection'),
    ('leak test', 'Leak Inspection'),
    ('leak finding', 'Leak Inspection'),
    ('maf cleaning', 'MAF / MAP Sensor Cleaning'),
    ('air flow sensor cleaning', 'MAF / MAP Sensor Cleaning'),
    ('map sensor cleaning', 'MAF / MAP Sensor Cleaning'),
    ('mass air flow cleaning', 'MAF / MAP Sensor Cleaning'),
    ('main bearings', 'Main Bearing Replacement'),
    ('crankshaft bearings', 'Main Bearing Replacement'),
    ('main shells', 'Main Bearing Replacement'),
    ('maf sensor', 'Mass air flow sensor'),
    ('air flow meter', 'Mass air flow sensor'),
    ('air flow sensor', 'Mass air flow sensor'),
    ('sump gasket', 'Oil Pan Gasket'),
    ('oil sump gasket', 'Oil Pan Gasket'),
    ('sump pan gasket', 'Oil Pan Gasket'),
    ('air fuel ratio sensor', 'Oxygen sensor'),
    ('upstream sensor', 'Oxygen sensor'),
    ('breather valve', 'PCV Valve'),
    ('crankcase vent valve', 'PCV Valve'),
    ('positive crankcase ventilation valve', 'PCV Valve'),
    ('piston set', 'Piston Replacement'),
    ('oversize pistons', 'Piston Replacement'),
    ('piston rings', 'Piston Ring Replacement'),
    ('ring set', 'Piston Ring Replacement'),
    ('oil control rings', 'Piston Ring Replacement'),
    ('cooling radiator', 'Radiator'),
    ('radiator assembly', 'Radiator'),
    ('radiator pressure cap', 'Radiator cap'),
    ('coolant cap', 'Radiator cap'),
    ('overflow bottle', 'Radiator reserve tank'),
    ('coolant bottle', 'Radiator reserve tank'),
    ('expansion tank', 'Radiator reserve tank'),
    ('overflow cap', 'Reserve tank cap'),
    ('coolant bottle cap', 'Reserve tank cap'),
    ('plug leads', 'Spark Plug Wires'),
    ('ht leads', 'Spark Plug Wires'),
    ('ignition leads', 'Spark Plug Wires'),
    ('spark plug leads', 'Spark Plug Wires'),
    ('plug set', 'Spark Plugs'),
    ('spark plug set', 'Spark Plugs'),
    ('thermostat valve', 'Thermostat'),
    ('coolant thermostat', 'Thermostat'),
    ('throttle cleaning', 'Throttle Body Cleaning'),
    ('clean throttle body', 'Throttle Body Cleaning'),
    ('throttle body service', 'Throttle Body Cleaning'),
    ('throttle relearn', 'Throttle Body Relearn'),
    ('idle relearn', 'Throttle Body Relearn'),
    ('throttle reset', 'Throttle Body Relearn'),
    ('idle learn', 'Throttle Body Relearn'),
    ('cambelt', 'Timing Belt'),
    ('cam belt', 'Timing Belt'),
    ('timing belt kit', 'Timing Belt'),
    ('timing chain', 'Timing Chain & Tensioner'),
    ('cam chain', 'Timing Chain & Tensioner'),
    ('chain and tensioner', 'Timing Chain & Tensioner'),
    ('timing chain kit', 'Timing Chain & Tensioner'),
    ('turbo clean', 'Turbo Decoking'),
    ('turbo cleaning', 'Turbo Decoking'),
    ('decoke turbo', 'Turbo Decoking'),
    ('turbo carbon clean', 'Turbo Decoking'),
    ('tappet adjustment', 'Valve Clearance Adjustment'),
    ('valve lash', 'Valve Clearance Adjustment'),
    ('rockers adjust', 'Valve Clearance Adjustment'),
    ('valve clearance', 'Valve Clearance Adjustment'),
    ('rocker cover gasket', 'Valve Cover Gasket'),
    ('cam cover gasket', 'Valve Cover Gasket'),
    ('tappet cover gasket', 'Valve Cover Gasket'),
    ('valve job', 'Valve Grinding & Seating'),
    ('lapping valves', 'Valve Grinding & Seating'),
    ('valve seat grinding', 'Valve Grinding & Seating'),
    ('grind valves', 'Valve Grinding & Seating'),
    ('valve seals', 'Valve Stem Seal Replacement'),
    ('stem seals', 'Valve Stem Seal Replacement'),
    ('valve guide seals', 'Valve Stem Seal Replacement'),
    ('breather pipe', 'Ventilation pipe'),
    ('breather hose', 'Ventilation pipe'),
    ('crankcase breather hose', 'Ventilation pipe'),
    ('water inlet housing', 'Water inlet'),
    ('coolant inlet', 'Water inlet'),
    ('coolant pump', 'Water pump'),
    ('water pump kit', 'Water pump')
  ) as v(term, job)
  join public.maintenance_service_categories c
    on c.name = v.job and c.kind = 'component' and c.status = 'active'
   and c.parent_id = (select id from public.maintenance_service_categories where code = 'sys_engine' and kind = 'system')
 where not exists (select 1 from public.part_term_synonym s where s.term = v.term)
   and not exists (select 1 from public.maintenance_service_categories o
                    where o.kind = 'component' and o.status = 'active' and o.id <> c.id and lower(o.name) = v.term)
on conflict (term) do nothing;

-- 5. Also do (only the strong ones, at most two new per job). Targets may be in any group.
insert into public.maintenance_job_relations (from_category_id, to_category_id, relation_type, note)
select f.id, t.id, 'recommended_with', v.note
  from (values
    ('Air cleaner housing', 'Engine Air Filter', 'The filter lives in the housing, so the two are always opened together.'),
    ('Air cleaner housing', 'Air cleaner hose', 'The hose clamps to the housing and is renewed with it.'),
    ('Air cleaner inlet', 'Air cleaner housing', 'The inlet is part of the air box and is replaced with it.'),
    ('Cock', 'Radiator Coolant Flush', 'The drain tap is opened to drain the coolant and is renewed if it weeps.'),
    ('Connecting Rod Bearing Replacement', 'Main Bearing Replacement', 'A bottom-end build does the rods and the mains in one tear-down.'),
    ('Crankshaft Machining / Polishing', 'Main Bearing Replacement', 'A reground crank needs new mains, measured to the new journal size.'),
    ('Crankshaft Machining / Polishing', 'Connecting Rod Bearing Replacement', 'Same reason: the rod bearings are matched to the ground journals.'),
    ('Cylinder Honing / Boring', 'Piston Ring Replacement', 'Fresh rings need freshly honed bores, so the two always go together.'),
    ('Cylinder Honing / Boring', 'Piston Replacement', 'A rebore is done to fit oversize pistons.'),
    ('EGR Valve Cleaning', 'DPF Cleaning / Regeneration', 'On a diesel the coked EGR and the blocked DPF are the same soot problem and are cleaned together.'),
    ('Engine Bay Degreasing', 'Leak Inspection', 'The bay is cleaned so a fresh oil leak can actually be seen.'),
    ('Engine Overhaul / Rebuild', 'Engine oil', 'Fresh oil and filter after a rebuild.'),
    ('Fuel Injector Cleaning / Induction Service', 'Throttle Body Cleaning', 'The induction clean goes through the throttle body, so both are cleaned in one visit.'),
    ('Fuel sender gage', 'Fuel pump', 'The sender and the pump come out of the tank together.'),
    ('Ignition coil', 'Spark Plugs', 'A misfire is traced through the coil and the plug, so the plugs are changed in the same visit.'),
    ('Leak Inspection', 'Engine Bay Degreasing', 'The bay is washed first so the leak can be traced.'),
    ('MAF / MAP Sensor Cleaning', 'Engine Air Filter', 'A dirty filter is what contaminates the sensor, so it is changed in the same visit.'),
    ('Mass air flow sensor', 'Engine Air Filter', 'A dirty filter is what usually kills the sensor, so it goes in the same visit.'),
    ('Oil Pan Gasket', 'Engine oil', 'The oil is drained to drop the pan, so it is refilled with fresh oil.'),
    ('PCV Valve', 'Ventilation pipe', 'The breather pipe and the valve are the same system and are usually renewed together.'),
    ('Piston Replacement', 'Piston Ring Replacement', 'New pistons always get new rings.'),
    ('Piston Replacement', 'Cylinder Honing / Boring', 'The bores are honed or rebored to match the new pistons.'),
    ('Piston Ring Replacement', 'Piston Replacement', 'Pistons and rings go in together on a bottom-end build.'),
    ('Radiator', 'Radiator Coolant Flush', 'The cooling system is drained and refilled with the new radiator.'),
    ('Radiator', 'Radiator hose', 'New hoses go on a new radiator.'),
    ('Reserve tank cap', 'Radiator reserve tank', 'The cap is fitted with the tank.'),
    ('Spark Plug Wires', 'Spark Plugs', 'Leads and plugs are changed together on a misfire service.'),
    ('Thermostat', 'Radiator Coolant Flush', 'The coolant is drained for the thermostat and refilled in the same visit.'),
    ('Throttle Body Cleaning', 'Fuel Injector Cleaning / Induction Service', 'Cleaned in the same visit on a rough idle or a carbon complaint.'),
    ('Throttle Body Relearn', 'Throttle Body Cleaning', 'The idle must be relearned after the throttle body is cleaned or it will hunt.'),
    ('Timing Belt', 'Camshaft oil seal', 'The seal sits behind the belt; a leaking one ruins the new belt, so it is renewed while the belt is off.'),
    ('Timing Belt', 'Crankshaft front oil seal', 'Same reason: renewed while the timing belt is off.'),
    ('Timing Chain & Tensioner', 'Engine oil', 'The oil is drained for the chain cover and refilled fresh.'),
    ('Turbo Decoking', 'EGR Valve Cleaning', 'The same soot that cokes the turbo blocks the EGR, so both are cleaned in one visit.'),
    ('Valve Clearance Adjustment', 'Valve Cover Gasket', 'The cover has to come off to adjust the tappets, so the gasket is renewed at the same time.'),
    ('Valve Grinding & Seating', 'Cylinder Head Machining / Resurfacing', 'Both are done with the head on the bench.'),
    ('Valve Stem Seal Replacement', 'Valve Cover Gasket', 'The cover is off for the seals anyway.'),
    ('Valve Stem Seal Replacement', 'Valve Grinding & Seating', 'Done with the valves out during a head job.'),
    ('Ventilation pipe', 'PCV Valve', 'The breather pipe and the PCV valve are the same system and are renewed together.'),
    ('Water inlet', 'Thermostat', 'The thermostat sits in this housing, so both are done in one visit.'),
    ('Water pump', 'Radiator Coolant Flush', 'The coolant is drained for the pump and refilled fresh.')
  ) as v(from_name, to_name, note)
  join public.maintenance_service_categories f
    on f.name = v.from_name and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_engine' and kind = 'system')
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
    ('Engine oil', 'part_type', 'Oil filter', 'usually', 1::numeric, 'The filter that goes with this oil.'),
    ('Fuel Injector Replacement', 'part_type', 'Intake Manifold Gasket', 'sometimes', 1::numeric, 'Only if the manifold has to come off to reach the rail.'),
    ('Water inlet', 'supply', 'Coolant / Antifreeze', 'usually', null::numeric, 'The cooling system is drained to change the housing.'),
    ('Water inlet', 'supply', 'RTV Gasket Sealant', 'sometimes', 1::numeric, 'Where the housing has no rubber gasket.'),
    ('Fuel Injector Replacement', 'supply', 'Fuel Injector O-Ring Kit', 'usually', 1::numeric, 'One kit per injector taken out')
  ) as v(job, kind, item, need, qty, note)
  join public.maintenance_service_categories f
    on f.name = v.job and f.kind = 'component' and f.status = 'active'
   and f.parent_id = (select id from public.maintenance_service_categories where code = 'sys_engine' and kind = 'system')
  left join lateral (select id from public.maintenance_service_categories
                      where v.kind = 'part_type' and name = v.item and kind = 'component' and is_part and status = 'active' limit 1) p on true
  left join lateral (select id from public.maintenance_supply where v.kind = 'supply' and name = v.item and status = 'active' limit 1) s on true
 where (p.id is not null or s.id is not null)
   and not exists (select 1 from public.maintenance_job_item i where i.job_id = f.id and i.removed_at is null
                    and (i.part_type_id = p.id or i.supply_id = s.id))
   and not exists (select 1 from public.maintenance_job_relations r where r.from_category_id = f.id and r.to_category_id = p.id);
