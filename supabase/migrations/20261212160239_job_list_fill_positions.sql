-- Job list fill follow-up: new jobs that come in pairs or fours get the same position type as their
-- nearest existing job (e.g. Control arm like Tie rod end, Wheel hub like Wheel bearing).
-- Only touches jobs still on 'none', so a choice made in Dominion is never overwritten.
update public.maintenance_service_categories c
   set position_scheme = v.scheme, position_aware = v.aware, updated_at = now()
  from (values
    ('Control arm', 'axle_left_right', false),
    ('Control arm bush', 'axle_left_right', false),
    ('Inner tie rod', 'axle_left_right', false),
    ('Steering rack boot', 'axle_left_right', false),
    ('Wheel hub', 'four_corners', false),
    ('CV Joint / Drive Shaft', 'axle_left_right', false),
    ('CV Boot', 'axle_left_right', false),
    ('Parking brake shoes', 'axle_left_right', false),
    ('Brake line', 'axle_numbered', true),
    ('Side Mirror Assembly', 'driver_passenger_rear', false),
    ('Tail Lamp Assembly', 'axle_left_right', false),
    ('Wheel Stud', 'four_corners', false),
    ('Wheel Rim', 'four_corners', false),
    ('Tire Pressure Sensor', 'four_corners', false)
  ) as v(name, scheme, aware)
 where c.name = v.name and c.kind = 'component' and c.status = 'active' and c.position_scheme = 'none';
