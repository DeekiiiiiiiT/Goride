-- JUTC's buses, step 2: publish them, and show them beside taxis in Go (docs/plans/jutc-buses.md).
-- What the phone app people already have reads stays exactly as it is: plug_go, plug_ways and plug_destinations are not touched. New screens ask the *_all ones.
-- Undo: drop what is created here, and put save_item, my_reports, plug_person and bus_home back from their last files.

-- 1. A bus as it is now --------------------------------------------------------------------------------------------------
-- Its checked stops in order. One that isn't checked is left out; two in a row at one place are one.
create view places.bus_line with (security_invoker = true) as
  select l.route_id, (row_number() over (partition by l.route_id order by l.at))::integer as n, l.stop_id, l.place_id, l.name, l.place_type, l.pcode, l.lat, l.lng, l.geog, l.details, l.how
  from (select x.route_id, x.n as at, s.id as stop_id, v.id as place_id, v.name, v.place_type, p.pcode, v.lat, v.lng, v.geog, v.details, v.address as how, lag(v.id) over (partition by x.route_id order by x.n) as before
    from places.bus_route_stop x join places.bus_stop s on s.id = x.stop_id join places.public_place v on v.id = s.place_id join places.place p on p.id = v.id) l
  where l.before is distinct from l.place_id;
-- What it still needs before people can see it: start, end (that stop isn't checked), same (it goes nowhere), fare.
create view places.bus_now with (security_invoker = true) as
  select r.id, r.source, r.number, r.name, r.kind, r.state, r.missed, r.updated_at, r.published_at, s.country, s.currency, s.name as company, coalesce(a.place_name, a.name) as first_name, coalesce(z.place_name, z.name) as last_name,
    a.id = z.id or coalesce(a.place = z.place, false) as loop, c.amount as cash, d.amount as card, least(coalesce(c.checked_on, d.checked_on), coalesce(d.checked_on, c.checked_on)) as checked_on,
    array_remove(array[case when a.place is null then 'start' end, case when z.place is null and z.id <> a.id then 'end' end,
      case when a.place is not null and z.place is not null and (select count(distinct l.place_id) from places.bus_line l where l.route_id = r.id) < 2 then 'same' end, case when (c.amount is null or r.kind = 'premium') and d.amount is null then 'fare' end], null) as missing -- premium takes the card only
  from places.bus_route r join places.bus_source s on s.id = r.source
    join lateral (select b.id, b.name, v.id as place, v.name as place_name from places.bus_route_stop x join places.bus_stop b on b.id = x.stop_id left join places.public_place v on v.id = b.place_id where x.route_id = r.id order by x.n limit 1) a on true
    join lateral (select b.id, b.name, v.id as place, v.name as place_name from places.bus_route_stop x join places.bus_stop b on b.id = x.stop_id left join places.public_place v on v.id = b.place_id where x.route_id = r.id order by x.n desc limit 1) z on true
    left join places.bus_fare c on c.route_id = r.id and c.kind = 'cash' and c.ended_at is null left join places.bus_fare d on d.route_id = r.id and d.kind = 'card' and d.ended_at is null;
create view places.live_bus with (security_invoker = true) as select * from places.bus_now where state = 'published' and missing = '{}';

-- 2. Trips by bus ----------------------------------------------------------------------------------------------------------
-- Every pair of stops a bus really runs between, in the order it runs. A loop runs one way and carries on past its end.
create view places.bus_hop with (security_invoker = true) as
  with l as (select b.id, b.loop, b.kind, b.number, case b.kind when 'premium' then b.card else coalesce(b.cash, b.card) end as amount, k.n, k.place_id, k.pcode, k.geog, max(k.n) over (partition by b.id) as last from places.live_bus b join places.bus_line k on k.route_id = b.id)
  select a.id, a.number, a.n as on_n, z.n as off_n, a.pcode as on_town, z.pcode as off_town, a.geog as on_at, z.geog as off_at, w.way, w.hops,
    case when a.kind <> 'country' or (not a.loop and w.hops = a.last - 1) then a.amount end as fare -- a country fare is for the whole way only
  from l a join l z on z.id = a.id and z.place_id <> a.place_id
    cross join lateral (select case when a.loop or a.n < z.n then 'ab' else 'ba' end as way, case when a.loop then mod(z.n - a.n + a.last - 1, a.last - 1) else abs(z.n - a.n) end as hops) w
  where not (a.loop and (a.n = a.last or z.n = a.last));
create function places.bus_spot(p_bus uuid, p_n integer) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', place_id, 'name', name, 'type', place_type, 'lat', lat, 'lng', lng, 'how', how, 'photo', details ->> 'photo_key', 'photo2', details ->> 'photo2_key', 'town', (select b.name from geo.boundaries b where b.pcode = l.pcode)) from places.bus_line l where route_id = p_bus and n = p_n;
$$;
-- One row for each bus between two towns: get on near you or in the town you leave from, get off in the one you want or within 1 km of its middle.
create function places.plug_buses(p_from text, p_to text, p_lat double precision, p_lng double precision) returns jsonb language sql stable security definer set search_path = '' as $$
  with a as (select public.st_setsrid(public.st_makepoint(center_lng, center_lat), 4326)::public.geography as at from geo.boundaries where pcode = p_from), z as (select public.st_setsrid(public.st_makepoint(center_lng, center_lat), 4326)::public.geography as at from geo.boundaries where pcode = p_to),
  me as (select public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography as at where p_lat is not null and p_lng is not null),
  here as (select me.at from me, a where public.st_dwithin(me.at, a.at, 3000) or geo.town_at(p_lat, p_lng) = p_from), -- planning from somewhere else: near you means nothing
  hop as (select distinct on (h.id) h.*, public.st_distance(h.on_at, here.at) as metres from places.bus_hop h left join here on true cross join z
    where (h.on_town = p_from or public.st_dwithin(h.on_at, here.at, 1000)) and (h.off_town = p_to or public.st_dwithin(h.off_at, z.at, 1000))
    order by h.id, public.st_distance(h.on_at, here.at) nulls last, h.hops, public.st_distance(h.off_at, z.at), h.on_n, h.off_n)
  select coalesce(jsonb_agg(t.row order by t.fare nulls last, t.metres nulls last, length(t.number), t.number), '[]'::jsonb) from (
    select h.fare, h.metres, h.number, jsonb_build_object('id', h.id || '.' || h.way, 'number', b.number, 'kind', b.kind, 'company', b.company, 'country', b.country, 'currency', b.currency, 'loop', b.loop, 'cash', b.cash, 'card', b.card, 'fare', h.fare, 'checked', b.checked_on, 'stops', h.hops,
      'from', case h.way when 'ab' then b.first_name else b.last_name end, 'to', case h.way when 'ab' then b.last_name else b.first_name end, 'on', places.bus_spot(h.id, h.on_n), 'off', places.bus_spot(h.id, h.off_n)) as row
    from hop h join places.live_bus b on b.id = h.id order by h.fare nulls last, h.metres nulls last, length(h.number), h.number limit 40) t;
$$;
-- Where the buses from a town go, the cheapest of each.
create function places.bus_towns(p_from text) returns table (town text, fare numeric, trip text, number text, buses integer) language sql stable security definer set search_path = '' as $$
  with h as (select * from places.bus_hop where on_town = p_from),
  spot as (select distinct off_n, id, off_at, off_town from h),
  t as (select id, off_n, off_town as town from spot union
    select s.id, s.off_n, b.pcode from spot s join geo.boundaries b on b.admin_level in (3, 4) and b.status = 'active' and b.center_lat between public.st_y(s.off_at::public.geometry) - 0.01 and public.st_y(s.off_at::public.geometry) + 0.01 and b.center_lng between public.st_x(s.off_at::public.geometry) - 0.011 and public.st_x(s.off_at::public.geometry) + 0.011
      and public.st_dwithin(public.st_setsrid(public.st_makepoint(b.center_lng, b.center_lat), 4326)::public.geography, s.off_at, 1000)),
  one as (select t.town, h.fare, h.id || '.' || h.way as trip, h.number, h.id from t join h on h.id = t.id and h.off_n = t.off_n where t.town <> p_from)
  select distinct on (o.town) o.town, o.fare, o.trip, o.number, (select count(distinct x.id)::integer from one x where x.town = o.town) from one o order by o.town, o.fare nulls last, length(o.number), o.number, o.trip;
$$;

-- 3. Go, with buses beside the taxis. The taxi part is the same answer the older app gets.
create function places.plug_go_all(p_country text, p_from text, p_lat double precision, p_lng double precision) returns jsonb language sql stable security definer set search_path = '' as $$
  with here as (select public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography as at where p_lat is not null and p_lng is not null),
  bus as materialized (select distinct on_town from places.bus_hop),
  start as (select coalesce((select b.pcode from geo.boundaries b where b.pcode = p_from and left(b.pcode, 2) = p_country), (select x.pcode from (select b.pcode, public.st_distance(public.st_setsrid(public.st_makepoint(b.center_lng, b.center_lat), 4326)::public.geography, here.at) as metres
      from geo.boundaries b, here where b.admin_level in (3, 4) and b.status = 'active' and b.center_lat is not null and b.center_lng is not null and left(b.pcode, 2) = p_country) x
    where x.metres < 15000 and (exists (select 1 from places.live_way w where w.from_town = x.pcode) or exists (select 1 from bus where on_town = x.pcode)) order by x.metres, x.pcode limit 1)) as pcode),
  taxi as (select places.plug_go(p_country, coalesce((select pcode from start), p_from), p_lat, p_lng) as body)
  select body || jsonb_build_object('buses', (select coalesce(jsonb_agg(t.town || jsonb_build_object('fare', t.fare, 'trip', t.trip, 'number', t.number) order by t.buses desc, t.town ->> 'name'), '[]'::jsonb)
    from (select geo.plug_town(f.town) as town, f.fare, f.trip, f.number, f.buses from places.bus_towns(body -> 'from' ->> 'id') f where geo.plug_town(f.town) is not null order by f.buses desc, 1 limit 12) t)) from taxi;
$$;
create function places.plug_ways_all(p_country text, p_from text, p_to text, p_lat double precision, p_lng double precision) returns jsonb language sql stable security definer set search_path = '' as $$
  select w.body || jsonb_build_object('buses', case when w.body -> 'from' <> 'null'::jsonb and w.body -> 'to' <> 'null'::jsonb then places.plug_buses(p_from, p_to, p_lat, p_lng) else '[]'::jsonb end) from (select places.plug_ways(p_country, p_from, p_to, p_lat, p_lng) as body) w where w.body is not null;
$$;
create function places.plug_destinations_all(p_country text, p_words text, p_from text, p_limit integer default 30) returns jsonb language sql stable security definer set search_path = '' as $$
  with t as (select x.town, min(x.fare) as fare from (select town, fare from places.towns_from(p_from) union all select town, fare from places.bus_towns(p_from)) x group by x.town)
  select coalesce(case when btrim(coalesce(p_words, '')) = '' and left(p_from, 2) = p_country and exists (select 1 from t)
    then (select jsonb_agg(geo.plug_town(t.town) || jsonb_build_object('fare', t.fare) order by geo.plug_town(t.town) ->> 'name') from t where geo.plug_town(t.town) is not null)
    else (select jsonb_agg(g.town || jsonb_build_object('fare', t.fare) order by g.n) from jsonb_array_elements(geo.plug_towns(p_country, p_words, p_limit)) with ordinality g (town, n) left join t on t.town = g.town ->> 'id') end, '[]'::jsonb);
$$;
-- One bus, one way: "id.ab" or "id.ba". Its id never changes, so a new number keeps old links. The lower fares (c1, c2) are never in here.
create function places.plug_bus(p_id text) returns jsonb language sql stable security definer set search_path = '' as $$
  with b as (select l.*, case when l.loop or split_part(p_id, '.', 2) <> 'ba' then 'ab' else 'ba' end as way from places.live_bus l where p_id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(\.(ab|ba))?$' and l.id::text = split_part(p_id, '.', 1))
  select jsonb_build_object('id', b.id || '.' || b.way, 'back', case when not b.loop then b.id || '.' || case b.way when 'ab' then 'ba' else 'ab' end end, 'number', b.number, 'kind', b.kind, 'company', b.company, 'country', b.country, 'currency', b.currency, 'loop', b.loop, 'cash', b.cash, 'card', b.card, 'checked', b.checked_on,
    'from', case b.way when 'ab' then b.first_name else b.last_name end, 'to', case b.way when 'ab' then b.last_name else b.first_name end,
    'stops', (select jsonb_agg(places.bus_spot(b.id, k.n) order by case b.way when 'ab' then k.n else -k.n end) from places.bus_line k where k.route_id = b.id)) from b;
$$;

-- 4. What people keep and send about a bus -----------------------------------------------------------------------------------
alter table explorer.saved_item drop constraint saved_item_kind_check, add constraint saved_item_kind_check check (kind in ('place', 'route', 'bus'));
create function explorer.saved_buses(p_user uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(t.bus order by s.created_at desc) filter (where t.bus is not null), '[]'::jsonb) from explorer.saved_item s cross join lateral (select places.plug_bus(s.item_id) as bus) t where s.user_id = p_user and s.kind = 'bus';
$$;
create table explorer.bus_report (
  id uuid primary key, user_id uuid not null references explorer.profile (user_id) on delete cascade, route_id uuid not null references places.bus_route (id) on delete cascade,
  what text not null check (what in ('fare', 'stop', 'not_running', 'other')), stop_place text references places.place (id) on delete set null, stop_name text check (length(stop_name) <= 200), amount numeric(10, 2) check (amount > 0), note text check (length(note) <= 300),
  status text not null default 'pending' check (status in ('pending', 'used', 'not_used')), reason text check (length(reason) <= 200), decided_at timestamptz, created_at timestamptz not null default now()
);
comment on table explorer.bus_report is 'What someone says is wrong with what we show about a bus. For Roam to fix our own information: never a complaint to the bus company, and it changes nothing by itself.';
create index bus_report_waiting on explorer.bus_report (route_id, created_at) where status = 'pending';
create index bus_report_user on explorer.bus_report (user_id, created_at desc);
create index bus_report_stop on explorer.bus_report (stop_place);
alter table explorer.bus_report enable row level security;
revoke all on explorer.bus_report from public, anon, authenticated;
grant select, insert, update, delete on explorer.bus_report to service_role;
-- 10 a day for each person. Sent twice from one phone counts once.
create function explorer.send_bus_report(p_user uuid, p_id uuid, p_bus text, p_what text, p_stop text, p_amount numeric, p_note text) returns text language plpgsql security definer set search_path = '' as $$
declare v_bus uuid; v_stop text; v_had uuid;
begin
  perform 1 from explorer.profile where user_id = p_user for update;
  select user_id into v_had from explorer.bus_report where id = p_id;
  if v_had is not null then return case when v_had = p_user then 'ok' else 'again' end; end if;
  select b.id into v_bus from places.live_bus b where b.id::text = split_part(p_bus, '.', 1);
  if v_bus is null then return 'missing'; end if;
  if p_what = 'stop' then select l.name into v_stop from places.bus_line l where l.route_id = v_bus and l.place_id = p_stop limit 1; if v_stop is null then return 'stop'; end if; end if;
  if (select count(*) from explorer.bus_report where user_id = p_user and created_at > now() - interval '1 day') >= 10 then return 'full'; end if;
  insert into explorer.bus_report (id, user_id, route_id, what, stop_place, stop_name, amount, note) values (p_id, p_user, v_bus, p_what, case when p_what = 'stop' then p_stop end, v_stop, case when p_what = 'fare' then p_amount end, p_note);
  return 'ok';
end $$;

-- 5. The desk: publish, take down, type a fare -----------------------------------------------------------------------------------
create or replace function places.bus_home(p_source text) returns jsonb language sql stable security definer set search_path = '' as $$
  with l as materialized (select * from places.bus_look(p_source)), n as materialized (select * from places.bus_now where source = p_source and state <> 'taken_down')
  select jsonb_build_object('name', s.name, 'read_at', s.read_at, 'error', s.last_error, 'running', coalesce(s.claim_until > now(), false), 'more', s.read_at is not null and s.loaded_at is distinct from s.read_at, 'held', s.held_why,
    'daily', s.daily, 'failing', s.failing_since, 'changes', (select count(*) from places.bus_item where source = s.id and state = 'waiting'),
    'buses', (select count(*) from n), 'live', (select count(*) from n where state = 'published' and missing = '{}'), 'hidden', (select count(*) from n where state = 'published' and missing <> '{}'),
    'ready', (select count(*) from n where state = 'to_check' and missing = '{}'), 'ready_mark', (select md5(string_agg(id::text || updated_at::text || first_name || last_name || loop::text, ',' order by id)) from n where state = 'to_check' and missing = '{}'),
    'reports', (select count(distinct r.route_id) from explorer.bus_report r join places.bus_route b on b.id = r.route_id where r.status = 'pending' and b.source = s.id),
    'left', (select count(*) from l where not checked), 'done', (select count(*) from l where checked), 'first_left', (select count(*) from l where first and not checked), 'first_all', (select count(*) from l where first), 'first_name', (select name from places.bus_stop where source = s.id and key = s.first_stop))
  from places.bus_source s where s.id = p_source;
$$;
-- part: ready, live, hidden (published, and it lost something it needs), waiting, down, reports, or all.
create function places.bus_list(p_source text, p_part text, p_kind text, p_words text, p_skip integer) returns jsonb language sql stable security definer set search_path = '' as $$
  with q as (select lower(btrim(coalesce(p_words, ''))) as w),
  l as materialized (select b.*, (select count(*) from explorer.bus_report r where r.route_id = b.id and r.status = 'pending') as reports, coalesce(substring(b.number from '^\d+')::numeric, 1e9) as no from places.bus_now b, q
    where b.source = p_source and (p_kind = '' or b.kind = p_kind)
      and (q.w = '' or starts_with(lower(b.number), q.w) or exists (select 1 from places.bus_route_stop x join places.bus_stop s on s.id = x.stop_id left join places.public_place v on v.id = s.place_id where x.route_id = b.id and (strpos(lower(s.name), q.w) > 0 or strpos(lower(v.name), q.w) > 0)))),
  k as (select * from l where case p_part when 'ready' then state = 'to_check' and missing = '{}' when 'live' then state = 'published' and missing = '{}' when 'hidden' then state = 'published' and missing <> '{}' when 'waiting' then state = 'to_check' and missing <> '{}' when 'down' then state = 'taken_down' when 'reports' then reports > 0 else state <> 'taken_down' end),
  page as (select * from k order by no, number, id limit 50 offset greatest(p_skip, 0))
  select jsonb_build_object('total', (select count(*) from k), 'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'number', number, 'kind', kind, 'state', state, 'from', first_name, 'to', last_name, 'loop', loop, 'cash', cash, 'card', card, 'missing', to_jsonb(missing), 'reports', reports) order by no, number, id), '[]'::jsonb) from page));
$$;
create function places.bus_desk(p_source text, p_route uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', b.id, 'number', b.number, 'name', b.name, 'kind', b.kind, 'state', b.state, 'from', b.first_name, 'to', b.last_name, 'loop', b.loop, 'missing', to_jsonb(b.missing), 'seen', b.updated_at, 'missed', b.missed, 'company', b.company, 'published_at', b.published_at,
    'stops', (select jsonb_agg(jsonb_build_object('id', s.id, 'name', coalesce(v.name, s.name), 'lat', coalesce(v.lat, s.lat), 'lng', coalesce(v.lng, s.lng), 'town', (select g.name from geo.boundaries g join places.place p on p.pcode = g.pcode where p.id = v.id), 'checked', v.id is not null) order by x.n) from places.bus_route_stop x join places.bus_stop s on s.id = x.stop_id left join places.public_place v on v.id = s.place_id where x.route_id = b.id),
    'fares', (select coalesce(jsonb_object_agg(f.kind, jsonb_build_object('amount', f.amount, 'came_from', f.came_from, 'note', f.note, 'checked', f.checked_on)), '{}'::jsonb) from places.bus_fare f where f.route_id = b.id and f.ended_at is null),
    'reports', (select coalesce(jsonb_agg(jsonb_build_object('what', r.what, 'stop', r.stop_name, 'amount', r.amount, 'note', r.note, 'at', r.created_at) order by r.created_at desc), '[]'::jsonb) from explorer.bus_report r where r.route_id = b.id and r.status = 'pending'))
  from places.bus_now b where b.id = p_route and b.source = p_source;
$$;
create function places.bus_today(p_source text) returns date language sql stable security definer set search_path = '' as $$ select (now() at time zone c.time_zone)::date from places.bus_source s join geo.country c on c.code = s.country where s.id = p_source; $$;
-- Its fares are what the owner is looking at, so today is the day they were checked.
create function places.bus_put_out(p_source text, p_ids uuid[], p_actor uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update places.bus_fare set checked_on = case when came_from = 'typed' then checked_on else places.bus_today(p_source) end, checked_by = coalesce(checked_by, p_actor) where route_id = any (p_ids) and ended_at is null and kind in ('cash', 'card');
  update places.bus_route set state = 'published', published_by = p_actor, published_at = now(), updated_at = clock_timestamp() where id = any (p_ids);
end $$;
create function places.bus_publish(p_source text, p_route uuid, p_seen timestamptz, p_actor uuid) returns void language plpgsql security definer set search_path = '' as $$
declare r places.bus_route;
begin
  perform pg_advisory_xact_lock(hashtextextended('places.bus.' || p_source, 0));
  select * into r from places.bus_route where id = p_route and source = p_source for update;
  if r.id is null then raise exception using errcode = 'PT404', message = 'That bus is gone'; end if;
  if r.updated_at <> p_seen or r.state <> 'to_check' then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
  if (select missing from places.bus_now where id = r.id) <> '{}' then raise exception using errcode = 'PT409', message = 'It still needs something first'; end if;
  perform places.bus_put_out(p_source, array[r.id], p_actor);
end $$;
-- Every ready one, only if they are the ones the owner saw.
create function places.bus_publish_all(p_source text, p_mark text, p_actor uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_ids uuid[];
begin
  perform pg_advisory_xact_lock(hashtextextended('places.bus.' || p_source, 0));
  perform 1 from places.bus_route where source = p_source and state = 'to_check' order by id for update;
  if (places.bus_home(p_source) ->> 'ready_mark') is distinct from p_mark or p_mark is null then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
  select array_agg(id) into v_ids from places.bus_now where source = p_source and state = 'to_check' and missing = '{}';
  perform places.bus_put_out(p_source, v_ids, p_actor);
  return jsonb_build_object('published', cardinality(v_ids));
end $$;
-- Taken down, or put back among the ones to check. Then the page is loaded again, so nothing old goes out.
create function places.bus_down(p_source text, p_route uuid, p_seen timestamptz, p_down boolean) returns void language plpgsql security definer set search_path = '' as $$
declare r places.bus_route;
begin
  perform pg_advisory_xact_lock(hashtextextended('places.bus.' || p_source, 0));
  select * into r from places.bus_route where id = p_route and source = p_source for update;
  if r.id is null then raise exception using errcode = 'PT404', message = 'That bus is gone'; end if;
  if r.updated_at <> p_seen or (r.state = 'taken_down') = p_down then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
  if not p_down and exists (select 1 from places.bus_route where source = p_source and lower(number) = lower(r.number) and state <> 'taken_down') then raise exception using errcode = 'PT409', message = 'Another bus has that number now'; end if;
  update places.bus_route set state = case when p_down then 'taken_down' else 'to_check' end, updated_at = clock_timestamp() where id = r.id;
  delete from places.bus_item where route_id = r.id;
  if not p_down then update places.bus_source set loaded_at = null where id = p_source and reading is not null; end if;
end $$;
-- A fare the page leaves blank, with where it came from. The page's own fare is never typed over.
create function places.bus_type_fare(p_source text, p_route uuid, p_seen timestamptz, p_kind text, p_amount numeric, p_note text, p_day date, p_actor uuid) returns void language plpgsql security definer set search_path = '' as $$
declare r places.bus_route; v_company text; v_currency text;
begin
  perform pg_advisory_xact_lock(hashtextextended('places.bus.' || p_source, 0));
  select * into r from places.bus_route where id = p_route and source = p_source for update;
  select name, currency into v_company, v_currency from places.bus_source where id = p_source;
  if r.id is null then raise exception using errcode = 'PT404', message = 'That bus is gone'; end if;
  if r.updated_at <> p_seen then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
  if r.kind = 'premium' and p_kind <> 'card' then raise exception using errcode = 'PT400', message = 'This bus takes the card only'; end if;
  if p_day > places.bus_today(p_source) then raise exception using errcode = 'PT400', message = 'That day hasn''t come yet'; end if;
  if exists (select 1 from places.bus_fare where route_id = r.id and kind = p_kind and ended_at is null and came_from = 'page') then raise exception using errcode = 'PT409', message = v_company || '''s page already has this fare'; end if;
  update places.bus_fare set ended_at = now() where route_id = r.id and kind = p_kind and ended_at is null;
  insert into places.bus_fare (route_id, kind, amount, currency, came_from, note, checked_on, checked_by) values (r.id, p_kind, p_amount, v_currency, 'typed', p_note, p_day, p_actor);
  update places.bus_route set updated_at = clock_timestamp() where id = r.id;
end $$;

-- 6. A stop a published bus uses is moved, or joined to another place, from the Buses page only, by the owner. Every other screen is told so.
create function places.keep_bus_stop() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('places.bus_move', true), '') <> '1' and exists (select 1 from places.bus_stop s join places.bus_route_stop x on x.stop_id = s.id join places.bus_route r on r.id = x.route_id where s.place_id = old.id and r.state = 'published') then
    raise exception using errcode = 'PT409', message = 'Buses use this stop. Move it from the Buses page';
  end if;
  return new;
end $$;
create trigger place_bus_stop_kept before update on places.place for each row when ((old.lat, old.lng, old.duplicate_of) is distinct from (new.lat, new.lng, new.duplicate_of)) execute function places.keep_bus_stop();

-- 7. The lists that show everything a person sent or saved.
CREATE OR REPLACE FUNCTION explorer.save_item(p_user uuid, p_kind text, p_item text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_kind = 'place' and not exists (select 1 from places.public_place where id = p_item) then return 'missing'; end if;
  if p_kind = 'route' and places.plug_trip(p_item) is null then return 'missing'; end if;
  if p_kind = 'bus' then p_item := places.plug_bus(p_item) ->> 'id'; if p_item is null then return 'missing'; end if; end if;
  perform 1 from explorer.profile where user_id = p_user for update;
  if exists (select 1 from explorer.saved_item where user_id = p_user and kind = p_kind and item_id = p_item) then return 'ok'; end if;
  if (select count(*) from explorer.saved_item where user_id = p_user) >= 200 then return 'full'; end if;
  insert into explorer.saved_item (user_id, kind, item_id) values (p_user, p_kind, p_item);
  return 'ok';
end $function$
;
CREATE OR REPLACE FUNCTION explorer.my_reports(p_user uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with sent as (
    select 'place' as kind, p.id, p.name as title, null::text as what, p.place_type as type, r.created_at,
      case when p.status in ('verified', 'learnt') then 'live' when p.status = 'pending' then 'waiting' else 'not_used' end as state,
      (select x.reason from places.place_change_proposal x where x.place_id = p.id and x.status = 'rejected' order by x.decided_at desc nulls last limit 1) as reason,
      case when p.status = 'verified' then '/places/' || p.id end as link
    from explorer.pin_receipt r join places.place p on p.id = r.place_id where r.user_id = p_user
    union all
    select 'report', r.id::text, p.name, r.what, p.place_type, r.created_at, case r.status when 'pending' then 'waiting' when 'used' then 'live' else 'not_used' end, r.reason, '/places/' || p.id
    from explorer.place_report r join places.place p on p.id = r.place_id where r.user_id = p_user
    union all
    select 'fare', f.id::text, coalesce(case f.way when 'ab' then a.name || ' – ' || b.name else b.name || ' – ' || a.name end, 'Taxi route'), 'fare', 'taxi_stand', f.created_at, case f.status when 'pending' then 'waiting' when 'used' then 'live' else 'not_used' end, f.reason, null
    from explorer.fare_report f join places.route r on r.id = f.route_id left join geo.boundaries a on a.pcode = r.town_a left join geo.boundaries b on b.pcode = r.town_b where f.user_id = p_user
    union all
    select 'route', s.id::text, s.from_name || ' – ' || s.to_name, 'route', 'taxi_stand', s.created_at, case s.status when 'pending' then 'waiting' when 'used' then 'live' else 'not_used' end, s.reason, null
    from explorer.route_suggestion s where s.user_id = p_user
    union all
    select 'bus', b.id::text, 'Bus ' || r.number, b.what, 'bus_stop', b.created_at, case b.status when 'pending' then 'waiting' when 'used' then 'live' else 'not_used' end, b.reason, case when places.plug_bus(r.id::text) is not null then '/buses/' || r.id end
    from explorer.bus_report b join places.bus_route r on r.id = b.route_id where b.user_id = p_user
  )
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb) from (select * from sent order by created_at desc limit 200) t
$function$
;
CREATE OR REPLACE FUNCTION explorer.plug_person(p_actor uuid, p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb;
begin
  perform partners.need_roam(p_actor, false);
  with sent as (
    select true as is_place, case when p.status in ('verified', 'learnt') then 'used' when p.status = 'pending' then 'pending' else 'not_used' end as state from explorer.pin_receipt r join places.place p on p.id = r.place_id where r.user_id = p_user
    union all select false, x.status from explorer.place_report x where x.user_id = p_user
    union all select false, x.status from explorer.fare_report x where x.user_id = p_user
    union all select false, x.status from explorer.route_suggestion x where x.user_id = p_user
    union all select false, x.status from explorer.bus_report x where x.user_id = p_user)
  select jsonb_build_object('id', p.user_id, 'name', explorer.plug_name(p.user_id), 'email', u.email, 'joinedAt', p.created_at, 'lastIn', u.last_sign_in_at, 'you', p.user_id = p_actor, 'staff', explorer.staff_access(p.user_id) is not null,
      'state', case when p.suspended_at is null then 'active' else 'suspended' end,
      'suspended', case when p.suspended_at is not null then jsonb_build_object('at', p.suspended_at, 'by', partners.person_name(p.suspended_by), 'reason', p.suspended_reason) end,
      'sent', (select jsonb_build_object('places', count(*) filter (where s.is_place), 'reports', count(*) filter (where not s.is_place), 'used', count(*) filter (where s.state = 'used'), 'notUsed', count(*) filter (where s.state = 'not_used')) from sent s),
      'businesses', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'role', m.role) order by lower(b.name), b.id), '[]') from partners.member m join partners.business b on b.id = m.business_id where m.user_id = p.user_id and m.status = 'active'))
    into v from explorer.profile p join auth.users u on u.id = p.user_id and u.deleted_at is null where p.user_id = p_user;
  if v is null then perform partners.fail('404', 'not_found', 'We couldn''t find that person.'); end if;
  perform explorer.note_look(p_actor, 'person_open', p_user::text, null);
  return v;
end $function$
;

-- 8. Closed to everyone but the server.
do $$
declare t text; f regprocedure;
begin
  foreach t in array array['places.bus_line', 'places.bus_now', 'places.live_bus', 'places.bus_hop'] loop
    execute format('revoke all on %s from public, anon, authenticated', t);
    execute format('grant select on %s to service_role', t);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'places' and (p.proname like 'bus\_%' or p.proname in ('plug_buses', 'plug_bus', 'plug_go_all', 'plug_ways_all', 'plug_destinations_all', 'keep_bus_stop')) or n.nspname = 'explorer' and p.proname in ('saved_buses', 'send_bus_report') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
