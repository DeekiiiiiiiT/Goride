-- Roam Plug Mechanics, slice 2: Roam's list of services, a shop's services and prices, and finding a shop.
-- Plan: docs/plans/plug-mechanics.md, rules R3 and R7 to R17.
-- Only the functions touch the tables. A closed day also counts as closed for asks to hold a part (partners.shop_day).
-- Undo: put partners.garage_checklist, partners.shop_day and partners.clean_business back as in 20261231170736 and 20261227032207,
-- drop the new functions and the view, then the two tables and the new columns on partners.location.

-- 1. Tables ---------------------------------------------------------------------------------------
create table partners.service_kind (
  code text primary key check (code ~ '^[a-z_]{2,40}$'),
  name text not null check (length(btrim(name)) between 1 and 40),
  group_name text not null,
  -- What goes in the car's own history. 'other' is saved with the name.
  log_codes text[] not null check (cardinality(log_codes) between 1 and 4),
  -- No: only for a shop's price list after a look.
  can_set_price boolean not null default true,
  sort integer not null,
  is_on boolean not null default true
);
insert into partners.service_kind (code, name, group_name, log_codes, can_set_price, sort) values
  ('oil_filter', 'Oil and filter', 'Service', '{oil,oil_filter}', true, 10), ('tyre_repair', 'Tyre repair', 'Tyres', '{puncture_repair}', true, 20),
  ('new_tyres', 'Fit new tyres', 'Tyres', '{tires}', true, 30), ('brakes', 'Brakes', 'Repairs', '{brakes}', true, 40),
  ('battery', 'Battery change', 'Electrics', '{battery}', true, 50), ('balancing', 'Wheel balancing', 'Tyres', '{wheel_balancing}', true, 60),
  ('alignment', 'Wheel alignment', 'Tyres', '{other}', true, 70), ('ac_gas', 'A/C gas', 'Repairs', '{ac_recharge}', true, 80),
  ('computer_check', 'Computer check', 'Checks', '{inspection_diagnostic_fee}', true, 90), ('lights_wipers', 'Lights and wipers', 'Electrics', '{lights,wipers}', true, 100),
  ('suspension', 'Suspension', 'Repairs', '{suspension}', true, 110), ('rotate_tyres', 'Rotate tyres', 'Tyres', '{rotate_tires}', true, 120),
  ('brake_fluid', 'Brake fluid', 'Service', '{brake_fluid}', true, 130), ('air_filter', 'Air filter', 'Service', '{air_filter}', true, 140),
  ('cabin_filter', 'Cabin filter', 'Service', '{cabin_filter}', true, 150), ('coolant', 'Coolant change', 'Service', '{coolant_flush}', true, 160),
  ('gearbox_oil', 'Gearbox oil change', 'Service', '{transmission}', true, 170), ('spark_plugs', 'Spark plugs', 'Service', '{spark_plugs}', true, 180),
  ('belts', 'Belts', 'Repairs', '{belt}', true, 190), ('buy_check', 'Check a car before you buy', 'Checks', '{other}', true, 200),
  ('engine', 'Engine', 'Repairs', '{other}', false, 300), ('steering', 'Steering', 'Repairs', '{other}', false, 310), ('electrics', 'Electrics', 'Electrics', '{other}', false, 320),
  ('exhaust', 'Exhaust', 'Repairs', '{other}', false, 330), ('leak', 'Leak', 'Repairs', '{other}', false, 340), ('other', 'Other work', 'Repairs', '{other}', false, 350);

create table partners.shop_service (
  location_id uuid not null,
  business_id uuid not null,
  service text not null references partners.service_kind (code),
  mode text not null check (mode in ('set', 'look')),
  -- The full price, tax included, for each size. Empty: they don't do that size.
  car_jmd numeric(12, 2) check (car_jmd between 0 and 9999999.99),
  suv_jmd numeric(12, 2) check (suv_jmd between 0 and 9999999.99),
  pickup_jmd numeric(12, 2) check (pickup_jmd between 0 and 9999999.99),
  parts text check (parts in ('included', 'bring', 'none')),
  note text check (length(btrim(note)) between 1 and 80),
  is_on boolean not null default true,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (location_id, service),
  foreign key (location_id, business_id) references partners.location (id, business_id),
  constraint service_price_fits_mode check ((mode = 'set') = (coalesce(car_jmd, suv_jmd, pickup_jmd) is not null) and (mode = 'set') = (parts is not null))
);
create index shop_service_business_idx on partners.shop_service (business_id);
create index shop_service_kind_idx on partners.shop_service (service) where is_on;

alter table partners.service_kind enable row level security;
alter table partners.shop_service enable row level security;
revoke all on partners.service_kind, partners.shop_service from public, anon, authenticated, service_role;

alter table partners.location
  add column orders_on boolean not null default false,
  -- Three missed in a row count from here: when orders were last turned on.
  add column orders_since timestamptz,
  -- Set only when nobody answered three times and orders turned themselves off.
  add column orders_off_at timestamptz,
  add column takes_problems boolean not null default false,
  add column check_fee_jmd numeric(12, 2) check (check_fee_jmd between 0 and 9999999.99),
  add column fee_off_if_fixed boolean not null default true,
  add column cars_an_hour smallint not null default 2 check (cars_an_hour between 1 and 20),
  add column closed_days date[] not null default '{}' check (cardinality(closed_days) <= 60),
  add constraint location_orders_off_when_off check (orders_off_at is null or not orders_on),
  add constraint location_problem_has_fee check (not takes_problems or check_fee_jmd is not null);

-- 2. The shop's clock -----------------------------------------------------------------------------
-- When a shop is open on one day, by its own clock. Null: closed, or its hours aren't known. A day it said it's closed counts too.
create or replace function partners.shop_day(l partners.location, p_day date) returns tstzrange language sql stable set search_path = '' as $$
  select tstzrange((p_day + (h.d ->> 0)::interval) at time zone t.z, (p_day + (h.d ->> 1)::interval) at time zone t.z)
  from (select l.hours -> to_char(p_day, 'dy') as d) h cross join (select partners.tz(l.business_id) as z) t
  where jsonb_typeof(h.d) = 'array' and (h.d ->> 0)::interval < (h.d ->> 1)::interval and p_day <> all (l.closed_days);
$$;

-- When p_minutes of the shop's own opening time have passed since p_from. Null: it isn't open enough in the next 90 days.
create function partners.open_after(l partners.location, p_from timestamptz, p_minutes integer) returns timestamptz language plpgsql stable set search_path = '' as $$
declare v_day date := (p_from at time zone partners.tz(l.business_id))::date; v_left interval := make_interval(mins => p_minutes); d tstzrange; v_start timestamptz;
begin
  for n in 0..90 loop
    d := partners.shop_day(l, v_day + n);
    continue when d is null or upper(d) <= p_from;
    v_start := greatest(lower(d), p_from);
    if upper(d) - v_start >= v_left then return v_start + v_left; end if;
    v_left := v_left - (upper(d) - v_start);
  end loop;
  return null;
end $$;

-- Open now, and when that changes. Null: closed for the next two weeks, or no hours.
create function partners.open_now(l partners.location) returns jsonb language plpgsql stable set search_path = '' as $$
declare v_today date := partners.today(l.business_id); d tstzrange;
begin
  for n in 0..14 loop
    d := partners.shop_day(l, v_today + n);
    if d is not null and upper(d) > now() then return jsonb_build_object('open', lower(d) <= now(), 'at', case when lower(d) <= now() then upper(d) else lower(d) end); end if;
  end loop;
  return null;
end $$;

-- How many orders already have that hour. Slice 3 fills it in, once there are orders.
create function partners.hour_taken(p_shop uuid, p_at timestamptz) returns integer language sql stable set search_path = '' as $$ select 0; $$;

-- The hours someone can come on one day: on the hour, ending 1 hour before closing, never before the shop's time to answer is up.
create function partners.order_hours(l partners.location, p_day date, p_answer_by timestamptz) returns table (at timestamptz, free boolean) language sql stable set search_path = '' as $$
  select x.at, partners.hour_taken(l.id, x.at) < l.cars_an_hour
  from partners.shop_day(l, p_day) d cross join (select partners.tz(l.business_id) as z) t
    cross join lateral generate_series(date_trunc('hour', (lower(d) at time zone t.z) + interval '59 minutes 59 seconds'), (upper(d) at time zone t.z) - interval '1 hour', interval '1 hour') g
    cross join lateral (select g at time zone t.z as at) x
  where d is not null and x.at >= p_answer_by and p_day between partners.today(l.business_id) and partners.today(l.business_id) + 14 order by 1;
$$;

create function partners.first_hour(l partners.location) returns timestamptz language plpgsql stable set search_path = '' as $$
declare v_by timestamptz := partners.open_after(l, now(), 30); v_at timestamptz; v_today date := partners.today(l.business_id);
begin
  if v_by is null then return null; end if;
  for n in 0..14 loop
    select h.at into v_at from partners.order_hours(l, v_today + n, v_by) h where h.free order by h.at limit 1;
    if v_at is not null then return v_at; end if;
  end loop;
  return null;
end $$;

-- 3. Who takes orders -----------------------------------------------------------------------------
-- Everything in R3. The section and the shop itself are in on_plug_garage.
create view partners.on_plug_orders as
  select g.* from partners.on_plug_garage g join partners.location l on l.id = g.shop_id
  where l.orders_on and nullif(btrim(l.phone), '') is not null and exists (select 1 from jsonb_each(l.hours) h where jsonb_typeof(h.value) = 'array')
    and exists (select 1 from partners.shop_photo f join partners.photo p on p.id = f.photo_id where f.location_id = l.id and p.plug_answer = 'yes')
    and exists (select 1 from partners.shop_service s join partners.service_kind k on k.code = s.service and k.is_on where s.location_id = l.id and s.is_on)
  offset 0;
revoke all on partners.on_plug_orders from public, anon, authenticated, service_role;

create or replace function partners.garage_checklist(l partners.location) returns jsonb language sql stable set search_path = '' as $function$
  select jsonb_build_array(
    jsonb_build_object('key', 'business', 'state', case b.status when 'approved' then 'done' when 'waiting' then 'waiting' else 'no' end, 'why', b.status_reason),
    jsonb_build_object('key', 'map', 'state', case
      when not l.on_plug or l.lat is null then 'todo' when l.plug_refused_for = partners.plug_print(l) then 'no'
      when l.place_id is not null and l.plug_checked_for = partners.plug_print(l) then 'done' else 'waiting' end,
      'why', case when l.on_plug and l.lat is not null and l.plug_refused_for = partners.plug_print(l) then l.plug_refused_why end),
    jsonb_build_object('key', 'hours', 'state', case when exists (select 1 from jsonb_each(l.hours) h where jsonb_typeof(h.value) = 'array') then 'done' else 'todo' end, 'why', null),
    jsonb_build_object('key', 'phone', 'state', case when nullif(btrim(l.phone), '') is null then 'todo' else 'done' end, 'why', null),
    jsonb_build_object('key', 'photo', 'state', case when f.id is null then 'todo' when f.plug_answer = 'yes' then 'done' when f.plug_answer = 'no' then 'no' else 'waiting' end, 'why', f.plug_why),
    jsonb_build_object('key', 'mechanics', 'state', case s.x ->> 'state' when 'on' then 'done' when 'checking' then 'waiting' when 'no' then 'no' else 'todo' end, 'why', s.x -> 'why'),
    jsonb_build_object('key', 'services', 'state', case when exists (select 1 from partners.shop_service v join partners.service_kind k on k.code = v.service and k.is_on where v.location_id = l.id and v.is_on) then 'done' else 'todo' end, 'why', null),
    jsonb_build_object('key', 'orders', 'state', case when l.orders_on then 'done' when l.orders_off_at is not null then 'no' else 'todo' end, 'why', case when l.orders_off_at is not null then 'Nobody answered 3 orders in a row' end))
  from partners.business b cross join lateral (select partners.section_states(b.id) -> 'mechanics' as x) s
    left join lateral (select p.* from partners.shop_photo o join partners.photo p on p.id = o.photo_id where o.location_id = l.id) f on true
  where b.id = l.business_id;
$function$;

-- 4. The shop's own page --------------------------------------------------------------------------
create function partners.service_json(k partners.service_kind, s partners.shop_service) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('service', k.code, 'name', k.name, 'on', coalesce(s.is_on, false), 'mode', s.mode, 'car', s.car_jmd, 'suv', s.suv_jmd, 'pickup', s.pickup_jmd, 'parts', s.parts, 'note', s.note);
$$;

create function partners.shop_services(p_actor uuid, p_business uuid, p_shop uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l partners.location; v_list jsonb;
begin
  perform partners.read_role(p_actor, p_business);
  select * into l from partners.location x where x.id = p_shop and x.business_id = p_business;
  if l.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  v_list := partners.garage_checklist(l);
  return jsonb_build_object('shopId', l.id,
    'orders', jsonb_build_object('on', l.orders_on, 'offAt', l.orders_off_at, 'problems', l.takes_problems, 'fee', l.check_fee_jmd, 'feeOff', l.fee_off_if_fixed, 'carsAnHour', l.cars_an_hour,
      'closedDays', (select coalesce(jsonb_agg(d order by d), '[]') from unnest(l.closed_days) d where d >= partners.today(p_business)),
      'today', partners.today(p_business), 'taking', exists (select 1 from partners.on_plug_orders o where o.shop_id = l.id)),
    'checklist', v_list,
    'services', (select coalesce(jsonb_agg(partners.service_json(k, s) order by k.sort), '[]') from partners.service_kind k left join partners.shop_service s on s.location_id = l.id and s.service = k.code where k.is_on and k.can_set_price));
end $$;

-- A shop doesn't leave its number or a link in a line people read before they order.
create function partners.says_contact(p_business uuid, p_text text) returns boolean language sql stable set search_path = '' as $$
  select coalesce(p_text ~* '@|https?:|www\.|[a-z0-9]\.(com|net|org|app|me|co|jm|info|biz|shop)\M' or p_text ~ (select c.phone_in_text from partners.business b join geo.country c on c.code = b.country where b.id = p_business)
    or p_text ~ '\d{3}[ .-]?\d{4}\M', false);
$$;

create function partners.need_garage_shop(p_business uuid, p_shop uuid) returns partners.location language plpgsql set search_path = '' as $$
declare l partners.location;
begin
  select * into l from partners.location x where x.id = p_shop and x.business_id = p_business for update;
  if l.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  perform partners.need_open_location(p_business, p_shop);
  if not exists (select 1 from partners.business_section s where s.business_id = p_business and s.section = 'mechanics' and s.is_on) then
    perform partners.fail('409', 'section_off', 'Mechanics is off. Turn it on in Sections.');
  end if;
  return l;
end $$;

-- d: { services: [{ service, on, mode, car, suv, pickup, parts, note }] }. Off keeps what was set.
create function partners.save_services(p_actor uuid, p_business uuid, p_shop uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; s jsonb;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'save_services');
  if v is not null then return v; end if;
  perform partners.need_garage_shop(p_business, p_shop);
  for s in select x from jsonb_array_elements(d -> 'services') x order by x ->> 'service' loop
    if not exists (select 1 from partners.service_kind k where k.code = s ->> 'service' and k.is_on and k.can_set_price) then
      perform partners.fail('404', 'service_gone', 'Roam took this service off the list.');
    end if;
    if not (s ->> 'on')::boolean then
      update partners.shop_service x set is_on = false, updated_by = p_actor, updated_at = now() where x.location_id = p_shop and x.service = s ->> 'service';
      continue;
    end if;
    if partners.says_contact(p_business, s ->> 'note') then perform partners.fail_field('note', 'Leave out phone numbers and links'); end if;
    insert into partners.shop_service as x (location_id, business_id, service, mode, car_jmd, suv_jmd, pickup_jmd, parts, note, is_on, updated_by)
      values (p_shop, p_business, s ->> 'service', s ->> 'mode', (s ->> 'car')::numeric, (s ->> 'suv')::numeric, (s ->> 'pickup')::numeric, s ->> 'parts', nullif(btrim(s ->> 'note'), ''), true, p_actor)
      on conflict (location_id, service) do update set mode = excluded.mode, car_jmd = excluded.car_jmd, suv_jmd = excluded.suv_jmd, pickup_jmd = excluded.pickup_jmd, parts = excluded.parts, note = excluded.note,
        is_on = true, updated_by = excluded.updated_by, updated_at = now();
  end loop;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('shopId', p_shop));
end $$;

-- d: { on, problems, fee, feeOff, carsAnHour, closedDays }, any of them. On can be set before the rest of the list is done.
create function partners.set_orders(p_actor uuid, p_business uuid, p_shop uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; l partners.location; v_today date := partners.today(p_business); v_days date[]; v_on boolean := (d ->> 'on')::boolean;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'set_orders');
  if v is not null then return v; end if;
  l := partners.need_garage_shop(p_business, p_shop);
  if d ? 'closedDays' then
    v_days := array(select distinct x::date from jsonb_array_elements_text(d -> 'closedDays') x where x::date >= v_today order by 1);
    if v_days[cardinality(v_days)] > v_today + 366 then perform partners.fail_field('closedDays', 'Pick days within a year'); end if;
  end if;
  if coalesce((d ->> 'problems')::boolean, l.takes_problems) and coalesce((d ->> 'fee')::numeric, l.check_fee_jmd) is null then perform partners.fail_field('fee', 'Enter the checking fee, or 0'); end if;
  update partners.location x set
    orders_on = coalesce(v_on, x.orders_on), orders_since = case when v_on and not x.orders_on then now() else x.orders_since end, orders_off_at = case when v_on is not null then null else x.orders_off_at end,
    takes_problems = coalesce((d ->> 'problems')::boolean, x.takes_problems), check_fee_jmd = coalesce((d ->> 'fee')::numeric, x.check_fee_jmd), fee_off_if_fixed = coalesce((d ->> 'feeOff')::boolean, x.fee_off_if_fixed),
    cars_an_hour = coalesce((d ->> 'carsAnHour')::smallint, x.cars_an_hour), closed_days = coalesce(v_days, x.closed_days)
    where x.id = p_shop;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('shopId', p_shop));
end $$;

-- 5. Roam Plug ------------------------------------------------------------------------------------
create function partners.front_photo(p_shop uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('big', p.big_key, 'small', p.small_key, 'width', p.width, 'height', p.height) from partners.shop_photo f join partners.photo p on p.id = f.photo_id where f.location_id = p_shop and p.plug_answer = 'yes';
$$;
create function partners.size_price(s partners.shop_service, p_size text) returns numeric language sql immutable set search_path = '' as $$
  select case p_size when 'suv' then s.suv_jmd when 'pickup' then s.pickup_jmd else s.car_jmd end;
$$;

-- What people can order in one country now.
create function partners.plug_services(p_country text) returns jsonb language sql stable security definer set search_path = '' as $$
  with open as materialized (select o.shop_id, l.takes_problems from partners.on_plug_orders o join partners.location l on l.id = o.shop_id join partners.business b on b.id = o.business_id where b.country = p_country)
  select jsonb_build_object('problems', exists (select 1 from open where takes_problems),
    'services', (select coalesce(jsonb_agg(jsonb_build_object('code', k.code, 'name', k.name) order by k.sort), '[]') from partners.service_kind k
      where k.is_on and k.can_set_price and exists (select 1 from partners.shop_service s join open o on o.shop_id = s.location_id where s.service = k.code and s.is_on)));
$$;

-- One garage: what it does and what it costs. Null: not a garage on Roam Plug.
create function partners.plug_garage(p_place text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('place', g.place_id, 'name', g.name, 'business', g.business, 'address', g.address, 'parish', g.parish, 'lat', g.lat, 'lng', g.lng, 'phone', g.phone, 'whatsapp', g.whatsapp,
    'country', b.country, 'timeZone', partners.tz(g.business_id), 'open', partners.open_now(l), 'photo', partners.front_photo(l.id),
    'taking', t.yes, 'problems', t.yes and l.takes_problems, 'fee', case when l.takes_problems then l.check_fee_jmd end, 'feeOff', l.takes_problems and l.fee_off_if_fixed,
    'first', case when t.yes then partners.first_hour(l) end, 'answerBy', case when t.yes then partners.open_after(l, now(), 30) end,
    'services', (select coalesce(jsonb_agg(partners.service_json(k, s) - 'on' order by k.sort), '[]') from partners.shop_service s join partners.service_kind k on k.code = s.service and k.is_on where s.location_id = l.id and s.is_on))
  from partners.on_plug_garage g join partners.location l on l.id = g.shop_id join partners.business b on b.id = g.business_id
    cross join lateral (select exists (select 1 from partners.on_plug_orders o where o.shop_id = g.shop_id) as yes) t
  where g.place_id = p_place;
$$;

-- Shops that do all of it, 20 at a time. p: { country, services: [], problem, size, lat, lng, sort: near|price, not, after }.
-- missing: what no shop does for this size. The position is used once and never kept.
create function partners.plug_garages(p jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_want text[] := array(select distinct jsonb_array_elements_text(p -> 'services')); v_size text := p ->> 'size'; v_problem boolean := coalesce((p ->> 'problem')::boolean, false);
  v_lat double precision := (p ->> 'lat')::double precision; v_lng double precision := (p ->> 'lng')::double precision; v_after integer := coalesce((p ->> 'after')::integer, 0); v_rows jsonb; v_all integer; v_missing jsonb := '[]';
begin
  with shops as materialized (
    select o.shop_id, o.place_id, o.name, o.parish, o.lat, o.lng, l.takes_problems, case when v_problem then l.check_fee_jmd end as fee from partners.on_plug_orders o
      join partners.location l on l.id = o.shop_id join partners.business b on b.id = o.business_id
      where b.country = p ->> 'country' and (not v_problem or l.takes_problems) and o.place_id is distinct from p ->> 'not'),
  does as (
    select s.location_id, count(*) as n, sum(partners.size_price(s, v_size)) as total, bool_or(s.mode = 'look') as look from partners.shop_service s join partners.service_kind k on k.code = s.service and k.is_on
      where s.service = any (v_want) and s.is_on and (s.mode = 'look' or partners.size_price(s, v_size) is not null) and s.location_id in (select x.shop_id from shops x) group by s.location_id),
  fit as (
    select x.*, coalesce(d.look, false) or v_problem as look, case when d.total is null and x.fee is null then null else coalesce(d.total, 0) + coalesce(x.fee, 0) end as total,
      case when v_lat is not null and v_lng is not null then 2 * 6371000 * asin(least(1, sqrt(sin(radians(x.lat - v_lat) / 2) ^ 2 + cos(radians(v_lat)) * cos(radians(x.lat)) * sin(radians(x.lng - v_lng) / 2) ^ 2))) end as metres
    from shops x left join does d on d.location_id = x.shop_id where coalesce(d.n, 0) = cardinality(v_want)),
  sorted as (select f.*, row_number() over (order by case when p ->> 'sort' = 'price' then f.total end nulls last, f.metres nulls last, f.name, f.shop_id) as r, count(*) over () as n from fit f),
  page as materialized (select * from sorted s where s.r > v_after and s.r <= v_after + 20)
  select coalesce(jsonb_agg(jsonb_build_object('place', s.place_id, 'name', s.name, 'parish', s.parish, 'lat', s.lat, 'lng', s.lng, 'photo', partners.front_photo(s.shop_id), 'open', partners.open_now(l), 'timeZone', partners.tz(l.business_id),
      'total', s.total, 'look', s.look, 'fee', s.fee, 'first', partners.first_hour(l)) order by s.r), '[]'), max(s.n) into v_rows, v_all
    from page s join partners.location l on l.id = s.shop_id;
  if v_after = 0 and v_rows = '[]' then
    select coalesce(jsonb_agg(w), '[]') into v_missing from unnest(v_want) w where not exists (
      select 1 from partners.shop_service s join partners.on_plug_orders o on o.shop_id = s.location_id join partners.business b on b.id = o.business_id and b.country = p ->> 'country'
        where s.service = w and s.is_on and (s.mode = 'look' or partners.size_price(s, v_size) is not null));
  end if;
  return jsonb_build_object('rows', v_rows, 'next', case when v_all > v_after + 20 then v_after + 20 end, 'missing', v_missing);
end $$;

-- The days along the top, and one day's hours. Null: it takes no orders.
create function partners.plug_times(p_place text, p_day date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l partners.location; v_by timestamptz; v_today date; v_day date; v_days jsonb;
begin
  select x.* into l from partners.on_plug_orders o join partners.location x on x.id = o.shop_id where o.place_id = p_place;
  if l.id is null then return null; end if;
  v_today := partners.today(l.business_id);
  v_by := partners.open_after(l, now(), 30);
  select jsonb_agg(jsonb_build_object('day', v_today + n, 'open', partners.shop_day(l, v_today + n) is not null, 'free', coalesce((select bool_or(h.free) from partners.order_hours(l, v_today + n, v_by) h), false)) order by n) into v_days from generate_series(0, 14) n;
  v_day := coalesce(p_day, (partners.first_hour(l) at time zone partners.tz(l.business_id))::date);
  return jsonb_build_object('timeZone', partners.tz(l.business_id), 'answerBy', v_by, 'days', v_days, 'day', v_day,
    'times', (select coalesce(jsonb_agg(jsonb_build_object('at', h.at, 'free', h.free) order by h.at), '[]') from partners.order_hours(l, v_day, v_by) h));
end $$;

-- 6. Cleaning up a closed business ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION partners.clean_business(p_business uuid, p_max integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_left integer := p_max; n integer; r record; v_requests uuid[];
begin
  -- What it asked Roam for. A number nobody else asks for goes too.
  with q as (delete from partners.part_request q where q.stock_item_id in (select x.stock_item_id from partners.part_request x where x.business_id = p_business order by x.stock_item_id limit v_left) returning q.request_id)
  select array_agg(distinct q.request_id), count(*) into v_requests, n from q;
  v_left := v_left - n;
  perform partners.drop_lonely_request(x) from unnest(v_requests) x;
  -- Table, its own key, what goes first. Moves point back at older moves, and price changes at older ones: newest first.
  for r in select * from (values
      (1, 'cleanup_notice', 'id', 'id'), (2, 'morning_email', 'id', 'id'), (3, 'hold_ask', 'id', 'id'), (4, 'hold', 'id', 'id'),
      (5, 'item_photo', '(stock_item_id, photo_id)', 'stock_item_id'), -- the photos' files and rows go with the photo clean-up
      (6, 'stock_count_line', '(count_id, stock_item_id)', 'count_id'), (7, 'price_log', 'id', 'id'), (8, 'stock_move', 'id', 'seq desc'),
      (9, 'late_sale', 'id', 'id'), (10, 'sale', 'id', 'id'), (11, 'price_change', 'id', 'created_at desc, id desc'), (12, 'stock_count', 'id', 'id'),
      (13, 'upload_row', '', ''), (14, 'upload_batch', 'id', 'id'), (15, 'stock_item', 'id', 'id'), (16, 'supplier', 'id', 'id'),
      (17, 'invite', 'id', 'id'), (18, 'member', 'id', 'id'), (19, 'business_section', '(business_id, section)', 'section'),
      (20, 'shop_service', '(location_id, service)', 'location_id'), (21, 'shop_photo', 'location_id', 'location_id'), (22, 'plug_week', '(location_id, week, kind)', 'week'), (23, 'location', 'id', 'id')
    ) t(step, tbl, k, o) order by step loop
    exit when v_left <= 0;
    if r.tbl = 'upload_row' then
      delete from partners.upload_row d where (d.batch_id, d.row_no) in (select x.batch_id, x.row_no from partners.upload_row x join partners.upload_batch b on b.id = x.batch_id where b.business_id = p_business limit v_left);
    else
      -- Roam's actions keep their dates; the part they were about goes.
      if r.tbl = 'stock_item' then
        update partners.admin_action a set stock_item_id = null, reason = case when a.reason is not null then 'Removed' end
          where a.business_id = p_business and (a.stock_item_id is not null or a.reason <> 'Removed');
      end if;
      execute format('delete from partners.%I where %s in (select %s from partners.%I where business_id = $1 order by %s limit $2)', r.tbl, r.k, trim(both '()' from r.k), r.tbl, r.o) using p_business, v_left;
    end if;
    get diagnostics n = row_count;
    v_left := v_left - n;
  end loop;
  return p_max - v_left;
end $function$;

-- 7. Who may call what ----------------------------------------------------------------------------
revoke all on function partners.open_after(partners.location, timestamptz, integer), partners.open_now(partners.location), partners.hour_taken(uuid, timestamptz), partners.order_hours(partners.location, date, timestamptz),
  partners.first_hour(partners.location), partners.service_json(partners.service_kind, partners.shop_service), partners.says_contact(uuid, text), partners.need_garage_shop(uuid, uuid), partners.front_photo(uuid),
  partners.size_price(partners.shop_service, text) from public, anon, authenticated, service_role;
revoke all on function partners.shop_services(uuid, uuid, uuid), partners.save_services(uuid, uuid, uuid, jsonb, text), partners.set_orders(uuid, uuid, uuid, jsonb, text), partners.plug_services(text), partners.plug_garage(text),
  partners.plug_garages(jsonb), partners.plug_times(text, date) from public, anon, authenticated;
grant execute on function partners.shop_services(uuid, uuid, uuid), partners.save_services(uuid, uuid, uuid, jsonb, text), partners.set_orders(uuid, uuid, uuid, jsonb, text), partners.plug_services(text), partners.plug_garage(text),
  partners.plug_garages(jsonb), partners.plug_times(text, date) to service_role;
