-- A community has no stand: people get the taxi anywhere in it (docs/plans/plug-transport-centres.md).
-- One end of a route either has stands or is "anywhere". Roam Plug then shows the community's name and its area, never a pin.
-- Undo: put the two views and places.save_way, desk_route and plug_trip back as they were, drop places.plug_route and geo.town_border, then drop the two columns.
alter table places.route add column anywhere_a boolean not null default false, add column anywhere_b boolean not null default false;
comment on column places.route.anywhere_a is 'Taxis pick people up anywhere in town_a: no stand needed there.';
comment on column places.route.anywhere_b is 'Taxis pick people up anywhere in town_b: no stand needed there.';

create or replace view places.live_way with (security_invoker = true) as
 SELECT r.id AS route_id,
    w.way,
    r.country,
    r.type,
    r.via,
    f.amount,
    f.currency,
    f.checked_on,
        CASE w.way
            WHEN 'ab'::text THEN r.town_a
            ELSE r.town_b
        END AS from_town,
        CASE w.way
            WHEN 'ab'::text THEN r.town_b
            ELSE r.town_a
        END AS to_town,
        CASE w.way
            WHEN 'ab'::text THEN 'a'::text
            ELSE 'b'::text
        END AS from_end,
        CASE w.way
            WHEN 'ab'::text THEN 'b'::text
            ELSE 'a'::text
        END AS to_end,
    f.source,
    f.source_start,
        CASE w.way
            WHEN 'ab'::text THEN r.anywhere_a
            ELSE r.anywhere_b
        END AS anywhere
   FROM ((places.route r
     JOIN places.route_way w ON (((w.route_id = r.id) AND (w.state = 'published'::text))))
     JOIN places.route_fare f ON (((f.route_id = r.id) AND (f.way = w.way) AND (f.ended_at IS NULL))))
  WHERE (CASE w.way
            WHEN 'ab'::text THEN r.anywhere_a
            ELSE r.anywhere_b
        END OR EXISTS ( SELECT 1
           FROM places.route_stand s
          WHERE ((s.route_id = r.id) AND (s.route_end =
                CASE w.way
                    WHEN 'ab'::text THEN 'a'::text
                    ELSE 'b'::text
                END))));

create or replace view places.desk_way with (security_invoker = true) as
 SELECT r.id AS route_id,
    w.way,
    r.country,
    r.type,
    r.type_sure,
    r.via,
    r.updated_at,
    w.state,
    w.published_at,
        CASE w.way
            WHEN 'ab'::text THEN r.town_a
            ELSE r.town_b
        END AS from_town,
        CASE w.way
            WHEN 'ab'::text THEN r.town_b
            ELSE r.town_a
        END AS to_town,
        CASE w.way
            WHEN 'ab'::text THEN 'a'::text
            ELSE 'b'::text
        END AS from_end,
    f.amount AS live_fare,
    f.checked_on,
    w.fare_next,
    w.fare_from,
    (w.fare_checked_at IS NOT NULL) AS fare_checked,
    COALESCE(w.fare_next, f.amount) AS fare,
    (CASE w.way
            WHEN 'ab'::text THEN r.anywhere_a
            ELSE r.anywhere_b
        END OR EXISTS ( SELECT 1
           FROM (places.route_stand s
             JOIN places.public_place v ON ((v.id = s.place_id)))
          WHERE ((s.route_id = r.id) AND (s.route_end =
                CASE w.way
                    WHEN 'ab'::text THEN 'a'::text
                    ELSE 'b'::text
                END)))) AS has_stand,
        CASE w.way
            WHEN 'ab'::text THEN r.anywhere_a
            ELSE r.anywhere_b
        END AS anywhere
   FROM ((places.route r
     JOIN places.route_way w ON ((w.route_id = r.id)))
     LEFT JOIN places.route_fare f ON (((f.route_id = r.id) AND (f.way = w.way) AND (f.ended_at IS NULL))));

CREATE OR REPLACE FUNCTION places.save_way(p_route uuid, p_way text, p_seen timestamp with time zone, p_actor uuid, p_owner boolean, p_change jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r places.route; w places.route_way; o places.route_way; v_end text := case p_way when 'ab' then 'a' else 'b' end; v_other text := case p_way when 'ab' then 'ba' else 'ab' end;
  v_live boolean; v_new text; v_ids text[]; v_was text; v_fare numeric; v_had numeric; v_any boolean; v_had_any boolean; v_town text;
begin
  r := places.hold_route(p_route, p_seen);
  select * into w from places.route_way where route_id = p_route and way = p_way;
  if w.route_id is null then raise exception using errcode = 'PT404', message = 'That route is gone'; end if;
  select exists (select 1 from places.route_way where route_id = p_route and state = 'published') into v_live;

  if p_change ? 'type' then
    v_new := p_change ->> 'type';
    if not exists (select 1 from places.transport_type where country = r.country and slug = v_new) then raise exception using errcode = 'PT400', message = 'Choose the kind of taxi'; end if;
    if v_new <> r.type and v_live and not p_owner then raise exception using errcode = 'PT403', message = 'People see this route now. Only the owner can change its kind'; end if;
    begin update places.route set type = v_new, type_sure = true where id = p_route;
    exception when unique_violation then raise exception using errcode = 'PT409', message = 'That route is already here'; end;
    if v_new <> r.type then insert into places.route_change (route_id, what, was, now, actor) values (p_route, 'kind', r.type, v_new, p_actor); end if;
  end if;
  if p_change ? 'via' then
    v_new := nullif(regexp_replace(btrim(coalesce(p_change ->> 'via', '')), '\s+', ' ', 'g'), '');
    if v_new is distinct from r.via then
      if v_live and not p_owner then raise exception using errcode = 'PT403', message = 'People see this route now. Only the owner can change where it passes'; end if;
      begin update places.route set via = v_new where id = p_route;
      exception when unique_violation then raise exception using errcode = 'PT409', message = 'That route is already here'; end;
      insert into places.route_change (route_id, what, was, now, actor) values (p_route, 'via', r.via, v_new, p_actor);
    end if;
  end if;
  if p_change ? 'stands' or p_change ? 'anywhere' then
    v_had_any := case p_way when 'ab' then r.anywhere_a else r.anywhere_b end;
    select 'anywhere in ' || name into v_town from geo.boundaries where pcode = case p_way when 'ab' then r.town_a else r.town_b end;
    if p_change ? 'stands' then select coalesce(array_agg(distinct x), '{}') into v_ids from jsonb_array_elements_text(p_change -> 'stands') x;
    else select coalesce(array_agg(place_id), '{}') into v_ids from places.route_stand where route_id = p_route and route_end = v_end; end if;
    -- Stands or anywhere, never both. A stand somebody pins later takes over.
    v_any := coalesce((p_change ->> 'anywhere')::boolean, v_had_any and cardinality(v_ids) = 0);
    if v_any then v_ids := '{}'; end if;
    if exists (select 1 from unnest(v_ids) x where not exists (select 1 from places.place p where p.id = x and p.country = r.country and p.place_type in ('taxi_stand', 'bus_terminal', 'bus_stop') and p.status in ('verified', 'pending', 'learnt'))) then
      raise exception using errcode = 'PT400', message = 'Choose a stand from the list'; end if;
    if w.state = 'published' and not v_any and not exists (select 1 from places.public_place where id = any (v_ids)) then raise exception using errcode = 'PT409', message = 'People see this way now, so it needs a stand on the map'; end if;
    select case when v_had_any then v_town else string_agg(p.name, ', ' order by p.name) end into v_was from places.route_stand s join places.place p on p.id = s.place_id where s.route_id = p_route and s.route_end = v_end;
    delete from places.route_stand where route_id = p_route and route_end = v_end and place_id <> all (v_ids);
    insert into places.route_stand (route_id, route_end, place_id) select p_route, v_end, x from unnest(v_ids) x on conflict do nothing;
    update places.route set anywhere_a = case p_way when 'ab' then v_any else anywhere_a end, anywhere_b = case p_way when 'ba' then v_any else anywhere_b end where id = p_route;
    select case when v_any then v_town else string_agg(p.name, ', ' order by p.name) end into v_new from places.route_stand s join places.place p on p.id = s.place_id where s.route_id = p_route and s.route_end = v_end;
    if v_new is distinct from v_was then insert into places.route_change (route_id, way, what, was, now, actor) values (p_route, p_way, 'stand', v_was, v_new, p_actor); end if;
  end if;
  if p_change ? 'fare' then
    v_fare := (p_change ->> 'fare')::numeric;
    select amount into v_had from places.route_fare where route_id = p_route and way = p_way and ended_at is null;
    update places.route_way set fare_next = v_fare, fare_from = 'staff', fare_checked_at = now(), fare_checked_by = p_actor where route_id = p_route and way = p_way;
    if v_fare is distinct from coalesce(w.fare_next, v_had) then insert into places.route_change (route_id, way, what, was, now, actor) values (p_route, p_way, 'fare', coalesce(w.fare_next, v_had)::text, v_fare::text, p_actor); end if;
    if coalesce((p_change ->> 'asked')::boolean, false) then update places.route_way set stand_fare = v_fare, stand_fare_at = now(), stand_fare_by = p_actor where route_id = p_route and way = p_way; end if;
    -- The live fare looked at again and still right: only its date changes, so nothing has to wait for the owner.
    if v_fare = v_had and w.state = 'published' then perform places.put_fare_live(p_route, p_way); end if;
  end if;
  if p_change ? 'back' then
    select * into o from places.route_way where route_id = p_route and way = v_other for update;
    if (p_change ->> 'back')::boolean then
      if o.state in ('unknown', 'taken_down') then
        update places.route_way set state = 'to_check' where route_id = p_route and way = v_other;
        insert into places.route_change (route_id, way, what, actor) values (p_route, v_other, 'goes_back', p_actor);
        if p_change ->> 'back_fare' is not null then
          update places.route_way set fare_next = (p_change ->> 'back_fare')::numeric, fare_from = 'staff', fare_checked_at = now(), fare_checked_by = p_actor where route_id = p_route and way = v_other;
          insert into places.route_change (route_id, way, what, now, actor) values (p_route, v_other, 'fare', p_change ->> 'back_fare', p_actor);
        end if;
      end if;
    elsif o.state = 'published' then raise exception using errcode = 'PT409', message = 'People see the way back now. Take it down first';
    elsif o.state in ('to_check', 'ready') then
      update places.route_way set state = 'unknown' where route_id = p_route and way = v_other;
      insert into places.route_change (route_id, way, what, actor) values (p_route, v_other, 'not_back', p_actor);
    end if;
  end if;

  v_ids := places.way_missing(p_route, p_way);
  if coalesce((p_change ->> 'ready')::boolean, false) then
    if cardinality(v_ids) > 0 then raise exception using errcode = 'PT409', message = 'Check everything first', detail = array_to_string(v_ids, ','); end if;
    if w.state <> 'published' then
      update places.route_way set state = 'ready', checked_by = p_actor, checked_at = now() where route_id = p_route and way = p_way;
      if w.state <> 'ready' then insert into places.route_change (route_id, way, what, actor) values (p_route, p_way, 'ready', p_actor); end if;
    end if;
  elsif w.state in ('unknown', 'taken_down') or (w.state = 'ready' and cardinality(v_ids) > 0) then
    update places.route_way set state = 'to_check' where route_id = p_route and way = p_way;
  end if;
  update places.route set updated_at = clock_timestamp() where id = p_route;
end $function$;

CREATE OR REPLACE FUNCTION places.desk_route(p_route uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id', r.id, 'country', r.country, 'type', r.type, 'type_sure', r.type_sure, 'via', r.via, 'seen', r.updated_at, 'a', geo.plug_town(r.town_a), 'b', geo.plug_town(r.town_b),
    'ways', (select jsonb_object_agg(w.way, jsonb_build_object('state', w.state, 'live_fare', w.live_fare, 'checked_on', w.checked_on, 'fare_next', w.fare_next, 'fare_from', w.fare_from, 'fare_checked', w.fare_checked, 'anywhere', w.anywhere, 'missing', to_jsonb(places.way_missing(w.route_id, w.way)),
      'official', (select case when x.official_fare is not null then jsonb_build_object('fare', x.official_fare, 'from', x.official_start) end from places.route_way x where x.route_id = w.route_id and x.way = w.way),
      'stand_fare', (select case when x.stand_fare is not null then jsonb_build_object('fare', x.stand_fare, 'at', x.stand_fare_at) end from places.route_way x where x.route_id = w.route_id and x.way = w.way),
      'stands', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'type', p.place_type, 'lat', p.lat, 'lng', p.lng, 'on_map', v.id is not null) order by p.name, p.id), '[]'::jsonb)
        from places.route_stand s join places.place p on p.id = s.place_id left join places.public_place v on v.id = p.id where s.route_id = w.route_id and s.route_end = w.from_end))) from places.desk_way w where w.route_id = r.id),
    'history', (select coalesce(jsonb_agg(to_jsonb(h) order by h.id desc), '[]'::jsonb) from (select id, way, what, was, now, reason, actor, at from places.route_change where route_id = r.id order by id desc limit 50) h))
  from places.route r where r.id = p_route;
$function$;

CREATE OR REPLACE FUNCTION places.plug_trip(p_id text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with asked as (
    select split_part(leg, '.', 1)::uuid as route_id, split_part(leg, '.', 2) as way, n
    from unnest(case when p_id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(ab|ba)(~[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(ab|ba))?$' then string_to_array(p_id, '~') else '{}'::text[] end) with ordinality t (leg, n)
  ),
  leg as (select w.*, a.n from asked a join places.live_way w using (route_id, way)),
  sums as (select count(*) as legs, sum(amount) as total, min(country) as country, count(distinct currency) as currencies, min(currency) as currency,
      min(from_town) filter (where n = 1) as starts, min(to_town) filter (where n = 1) as first_stop, min(from_town) filter (where n = 2) as second_start, min(to_town) filter (where n = 2) as ends
    from leg),
  back as (select string_agg(w.route_id || '.' || w.way, '~' order by l.n desc) as id, count(*) as legs
    from leg l join places.live_way w on w.route_id = l.route_id and w.way <> l.way)
  select jsonb_build_object('id', p_id, 'country', s.country, 'total', s.total, 'currency', s.currency, 'back', case when b.legs = s.legs then b.id end,
    'legs', (select jsonb_agg(jsonb_build_object('route', l.route_id, 'way', l.way, 'type', t.short_name, 'icon', t.icon, 'via', l.via, 'anywhere', l.anywhere, 'fare', l.amount, 'checked', l.checked_on, 'official', case when l.source = 'official' then l.source_start end,
        'officialFare', (select x.official_fare from places.route_way x where x.route_id = l.route_id and x.way = l.way and x.official_fare > 0
          and not exists (select 1 from places.ta_item i where i.route_id = x.route_id and i.way = x.way and i.why = 'odd' and i.state in ('waiting', 'not_now'))),
        'from', geo.plug_town(l.from_town), 'to', geo.plug_town(l.to_town), 'stands', places.route_stands(l.route_id, l.from_end), 'arrives', places.route_stands(l.route_id, l.to_end)) order by l.n)
      from leg l join places.transport_type t on t.country = l.country and t.slug = l.type))
  from sums s cross join back b
  where s.legs > 0 and s.legs = (select count(*) from asked) and s.currencies = 1
    and (s.legs = 1 or (s.first_stop = s.second_start and s.ends <> s.starts));
$function$;

-- The edge of a town or community to draw on a small map. Null for one we only know the middle of.
create function geo.town_border(p_pcode text) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.st_asgeojson(coalesce(v.geom_display, v.geom), 5)::jsonb from geo.boundaries b join geo.boundary_versions v on v.id = b.current_version_id where b.pcode = p_pcode;
$$;
-- One trip on its own page: the same as in a list, with the border of the community it leaves from.
create function places.plug_route(p_id text) returns jsonb language sql stable security definer set search_path = '' as $$
  select t.trip || case when (t.trip #>> '{legs,0,anywhere}')::boolean then jsonb_build_object('border', geo.town_border(t.trip #>> '{legs,0,from,id}')) else '{}'::jsonb end from (select places.plug_trip(p_id) as trip) t;
$$;
do $$ declare f text; begin
  foreach f in array array['geo.town_border(text)', 'places.plug_route(text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon, authenticated'; execute 'grant execute on function ' || f || ' to service_role';
  end loop;
end $$;
