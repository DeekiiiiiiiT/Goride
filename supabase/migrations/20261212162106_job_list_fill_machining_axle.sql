-- Rotor and drum machining are done per axle, like the Brake rotor and Brake drum jobs they belong to.
update public.maintenance_service_categories c
   set position_scheme = 'axle', position_aware = true, updated_at = now()
 where c.kind = 'component' and c.status = 'active' and c.position_scheme = 'none'
   and c.name in ('Brake Rotor Machining', 'Brake Drum Machining');
