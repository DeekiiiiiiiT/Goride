-- JUTC's buses, step 3: look at their page every day, and let the owner say yes or no to what changed (docs/plans/jutc-buses.md §8).
-- What people see changes only on the owner's yes, and only to what the owner saw.
-- Undo: unschedule plug-bus-check, drop the functions below, and put explorer.plug_jobs back from 20261227175652.

-- 1. What is waiting ---------------------------------------------------------------------------------------------------
-- p_part: fares; buses (new, a new number, other stops, another kind, gone); stops (moved, or staff asked); away (put away). For a line of stops, ends = how many of its two ends still have to be checked.
create function places.bus_names(p_stops jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', coalesce(v.name, s.name), 'checked', v.id is not null) order by x.n), '[]'::jsonb) from jsonb_array_elements_text(p_stops) with ordinality x (id, n) join places.bus_stop s on s.id = x.id::uuid left join places.public_place v on v.id = s.place_id;
$$;
create function places.bus_part(p_source text, p_part text) returns table (key text, what text, route_id uuid, stop_id uuid, old jsonb, new jsonb, rev text, at timestamptz, number text, no numeric, name text, hides boolean, live boolean)
language sql stable security definer set search_path = '' as $$
  select i.key, i.what, i.route_id, i.stop_id, i.old, i.new, i.rev, i.at, n.number, coalesce(substring(n.number from '^\d+')::numeric, 1e9), coalesce(v.name, s.name),
    i.what = 'fare' and i.new ->> 'card' is null and (i.new ->> 'cash' is null or r.kind = 'premium'), coalesce(r.state = 'published', i.what = 'asked' or i.stop_id is not null and exists (select 1 from places.bus_route_stop x join places.bus_route b on b.id = x.route_id where x.stop_id = i.stop_id and b.state = 'published'))
  from places.bus_item i left join places.bus_route r on r.id = i.route_id left join places.bus_stop s on s.id = i.stop_id left join places.public_place v on v.id = s.place_id cross join lateral (select coalesce(r.number, i.new ->> 'number') as number) n
  where i.source = p_source and case p_part when 'away' then i.state = 'not_now' else i.state = 'waiting' and case p_part when 'fares' then i.what = 'fare' when 'stops' then i.what in ('moved', 'asked') else i.what in ('new', 'number', 'stops', 'kind', 'gone') end end;
$$;
-- Every fare that can be used together. A blank one would hide its bus, so it is only ever used by itself.
create function places.bus_fares_mark(p_source text) returns text language sql stable security definer set search_path = '' as $$ select md5(string_agg(key || rev, ',' order by key)) from places.bus_part(p_source, 'fares') where not hides $$;
create function places.bus_changes(p_source text, p_part text, p_skip integer) returns jsonb language sql stable security definer set search_path = '' as $$
  with l as materialized (select * from places.bus_part(p_source, p_part)), page as (select * from l order by no, number, name, key limit 50 offset greatest(p_skip, 0))
  select jsonb_build_object('total', (select count(*) from l), 'mark', case when p_part = 'fares' then places.bus_fares_mark(p_source) end, 'all', case when p_part = 'fares' then (select count(*) from l where not hides) else 0 end,
    'counts', (select jsonb_build_object('fares', count(*) filter (where what = 'fare' and state = 'waiting'), 'stops', count(*) filter (where what in ('moved', 'asked') and state = 'waiting'), 'buses', count(*) filter (where what not in ('fare', 'moved', 'asked') and state = 'waiting'), 'away', count(*) filter (where state = 'not_now')) from places.bus_item where source = p_source),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'what', p.what, 'rev', p.rev, 'at', p.at, 'number', p.number, 'live', p.live, 'hides', p.hides, 'route', p.route_id, 'stop', p.stop_id, 'name', p.name,
      'from', coalesce(b.first_name, n.list -> 0 ->> 'name'), 'to', coalesce(b.last_name, n.list -> -1 ->> 'name'), 'kind', coalesce(b.kind, p.new ->> 'kind'),
      'old', case when p.what = 'stops' then jsonb_build_object('stops', places.bus_names(p.old -> 'stops')) else p.old end,
      'new', case p.what when 'stops' then jsonb_build_object('stops', n.list) when 'new' then jsonb_build_object('stops', n.list, 'cash', p.new -> 'fares' -> 'cash', 'card', p.new -> 'fares' -> 'card')
        when 'asked' then p.new || jsonb_build_object('town', (select g.name from geo.boundaries g where g.pcode = p.new ->> 'town'), 'place', w.name, 'lat', coalesce(w.lat, (p.new ->> 'lat')::double precision), 'lng', coalesce(w.lng, (p.new ->> 'lng')::double precision)) else p.new end,
      'buses', case when p.stop_id is not null then (select count(distinct x.route_id) from places.bus_route_stop x join places.bus_route r on r.id = x.route_id and r.state <> 'taken_down' where x.stop_id = p.stop_id) end,
      'ends', case when p.what = 'stops' then (select count(distinct e ->> 'id') from (values (n.list -> 0), (n.list -> -1)) z (e) where not (e ->> 'checked')::boolean) else 0 end) order by p.no, p.number, p.name, p.key), '[]'::jsonb)
      from page p left join places.bus_now b on b.id = p.route_id
        left join lateral (select case p.what when 'stops' then places.bus_names(p.new -> 'stops') when 'new' then places.bus_names(to_jsonb(places.bus_line_ids(p_source, p.new))) end as list) n on true
        left join lateral (select v.name, v.lat, v.lng from places.public_place v where v.id = coalesce(p.new ->> 'place', (select o.place_id from places.bus_stop o where o.id = (p.new ->> 'same')::uuid))) w on p.what = 'asked'));
$$;

-- 2. The owner's answer ------------------------------------------------------------------------------------------------
create function places.bus_item_seen(p_source text, p_key text, p_rev text) returns places.bus_item language plpgsql security definer set search_path = '' as $$
declare i places.bus_item;
begin
  perform pg_advisory_xact_lock(hashtextextended('places.bus.' || p_source, 0));
  select * into i from places.bus_item where source = p_source and key = p_key for update;
  if i.key is null or i.rev is distinct from p_rev then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
  return i;
end $$;
create function places.bus_use(p_source text, p_key text, p_rev text, p_actor uuid) returns void language plpgsql security definer set search_path = '' as $$
declare i places.bus_item := places.bus_item_seen(p_source, p_key, p_rev); r places.bus_route; b places.bus_stop; v_ids uuid[]; v_town text; v_number text;
begin
  select * into r from places.bus_route where id = i.route_id for update;
  if i.what in ('new', 'number') then
    v_number := i.new ->> 'number';
    if exists (select 1 from places.bus_route where source = p_source and lower(number) = lower(v_number) and state <> 'taken_down') then raise exception using errcode = 'PT409', message = 'We still have another bus ' || v_number || '. Take that one down first'; end if;
  end if;
  case i.what
    when 'fare' then perform places.bus_put_fares(r.id, i.new, array['cash', 'card'], places.bus_today(p_source), p_actor);
    when 'new' then perform places.bus_add(p_source, i.new);
    when 'number' then update places.bus_route set number = v_number, updated_at = clock_timestamp() where id = r.id;
    when 'kind' then update places.bus_route set kind = i.new ->> 'kind', updated_at = clock_timestamp() where id = r.id;
    when 'gone' then perform places.bus_down(p_source, r.id, r.updated_at, true);
    when 'stops' then
      select array_agg(x::uuid order by n) into v_ids from jsonb_array_elements_text(i.new -> 'stops') with ordinality t (x, n);
      -- Without a checked stop at each end people would stop seeing it.
      if exists (select 1 from places.bus_stop s where s.id in (v_ids[1], v_ids[cardinality(v_ids)]) and not exists (select 1 from places.public_place v where v.id = s.place_id)) then raise exception using errcode = 'PT409', message = 'Check its first and last stop first'; end if;
      perform places.bus_put_stops(r.id, v_ids);
    when 'moved' then
      select * into b from places.bus_stop where id = i.stop_id;
      v_town := geo.town_at((i.new ->> 'lat')::double precision, (i.new ->> 'lng')::double precision);
      if v_town is null then raise exception using errcode = 'PT409', message = 'Their new spot isn''t in a town we know. Open the stop and choose'; end if;
      perform places.bus_save(p_source, b.id, b.updated_at, i.new || jsonb_build_object('town', v_town), p_actor, true);
    when 'asked' then
      select * into b from places.bus_stop where id = i.stop_id;
      perform places.bus_save(p_source, b.id, b.updated_at, i.new, i.asked_by, true);
  end case;
  delete from places.bus_item where source = p_source and key = p_key;
end $$;
-- Every fare on the list, only if they are the ones the owner saw.
create function places.bus_use_fares(p_source text, p_mark text, p_actor uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_n integer := 0; i record;
begin
  perform pg_advisory_xact_lock(hashtextextended('places.bus.' || p_source, 0));
  if p_mark is null or places.bus_fares_mark(p_source) is distinct from p_mark then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
  for i in select key, rev from places.bus_part(p_source, 'fares') where not hides loop perform places.bus_use(p_source, i.key, i.rev, p_actor); v_n := v_n + 1; end loop;
  return jsonb_build_object('used', v_n);
end $$;
-- Put away until the page says something else, or brought back. What staff asked for is simply turned down.
create function places.bus_later(p_source text, p_key text, p_rev text, p_away boolean) returns void language plpgsql security definer set search_path = '' as $$
declare i places.bus_item := places.bus_item_seen(p_source, p_key, p_rev);
begin
  if i.what = 'asked' then delete from places.bus_item where source = p_source and key = p_key; else update places.bus_item set state = case when p_away then 'not_now' else 'waiting' end where source = p_source and key = p_key; end if;
end $$;

-- 3. By itself ---------------------------------------------------------------------------------------------------------
create function places.bus_daily(p_source text, p_on boolean) returns void language sql security definer set search_path = '' as $$ update places.bus_source set daily = p_on where id = p_source $$;
-- Every ten minutes it asks: is a day due, or is something read and not compared yet? One short step each time. A step that didn't work waits for its next try.
create function private.invoke_plug_bus_check() returns void language plpgsql security definer set search_path = '' as $$
declare secret text;
begin
  if not exists (select 1 from places.bus_source where id = 'jutc' and daily and (claim_until is null or claim_until <= now()) and read_at is not null and (next_at <= now() or (loaded_at is distinct from read_at and tries = 0))) then return; end if;
  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then raise exception 'fleet_cron_secret missing'; end if;
  perform net.http_post(url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/explorer/jobs/bus-check', headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', secret), body := '{}'::jsonb, timeout_milliseconds := 60000);
end $$;
revoke all on function private.invoke_plug_bus_check() from public, anon, authenticated, service_role;
select cron.schedule('plug-bus-check', '*/10 * * * *', 'select private.invoke_plug_bus_check()');
create or replace function explorer.plug_jobs() returns table (job text, quiet interval) language sql immutable set search_path = '' as $$
  values ('partners-morning-list', interval '26 hours'), ('partners-morning-email', '30 minutes'), ('partners-morning-push', '30 minutes'), ('partners-hold-asks', '30 minutes'), ('plug-daily-alerts', '26 hours'), ('plug-messages', '10 minutes'), ('plug-ta-check', '40 minutes'), ('plug-bus-check', '40 minutes'),
    ('partners-closing-notice', '3 hours'), ('partners-photo-clean-up', '26 hours'), ('partners-clean-up', '26 hours'), ('partners-old-businesses', '26 hours'), ('plug-paper-reads-clean', '3 hours'), ('plug-messages-clean', '26 hours'), ('plug-ta-clean', '26 hours');
$$;

-- 4. Closed to everyone but the server.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places' and p.proname like 'bus\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
