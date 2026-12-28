-- Transport centres (docs/plans/plug-transport-centres.md): the whole place where taxis and buses park, pinned once, with the taxi stands inside it.

insert into places.place_type (slug, category_code, label, icon, default_geofence_m, search_as_facility) values ('transport_centre', '5.3', 'Transport centre', 'office-building', 150, null) on conflict (slug) do nothing;

-- 1. The centre is a place like any other. Kept here: the town everything in it leaves from, and the phone's own key, so it is saved once.
create table places.centre (
  place_id text primary key references places.place (id) on delete cascade,
  key uuid not null unique,
  town text not null references geo.boundaries (pcode),
  made_by uuid,
  made_at timestamptz not null default now()
);
create index centre_town on places.centre (town);
create table places.stand_centre (
  stand_id text primary key references places.place (id) on delete cascade,
  centre_id text not null references places.centre (place_id) on delete cascade
);
create index stand_centre_centre on places.stand_centre (centre_id);

-- 2. Roam Plug shows "In Spanish Town Bus Terminus" from the stand itself, so the stand's own words follow the centre.
create function places.stand_centre_words() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    update places.place set attributes = coalesce(attributes, '{}'::jsonb) - 'park' where id = old.stand_id and attributes ? 'park';
    return null;
  end if;
  update places.place s set attributes = coalesce(s.attributes, '{}'::jsonb) || jsonb_build_object('park', c.name) from places.place c where s.id = new.stand_id and c.id = new.centre_id and s.attributes ->> 'park' is distinct from c.name;
  return null;
end $$;
create trigger stand_centre_words after insert or update or delete on places.stand_centre for each row execute function places.stand_centre_words();

create function places.centre_renamed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update places.place s set attributes = coalesce(s.attributes, '{}'::jsonb) || jsonb_build_object('park', new.name) from places.stand_centre l where l.centre_id = new.id and s.id = l.stand_id;
  return null;
end $$;
create trigger place_centre_renamed after update of name on places.place for each row when (new.name is distinct from old.name and new.place_type = 'transport_centre') execute function places.centre_renamed();

-- 3. Joining two of the same: a stand takes its centre with it, and a centre its stands.
create function places.keep_centre_links() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from places.place k where k.id = new.duplicate_of and places.is_stand(k.place_type)) then
    insert into places.stand_centre (stand_id, centre_id) select new.duplicate_of, centre_id from places.stand_centre where stand_id = new.id on conflict (stand_id) do nothing;
  end if;
  delete from places.stand_centre where stand_id = new.id;
  if exists (select 1 from places.centre where place_id = new.duplicate_of) then
    update places.stand_centre set centre_id = new.duplicate_of where centre_id = new.id;
  end if;
  return null;
end $$;
create trigger place_keep_centre_links after update of duplicate_of on places.place
  for each row when (new.duplicate_of is not null and new.duplicate_of is distinct from old.duplicate_of) execute function places.keep_centre_links();

-- 4. Save a centre. The same key, or the same name in the same town, is the same centre.
create function places.save_centre(p_country text, p_key uuid, p_actor uuid, p_centre jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id text; v_key uuid; v_town text := p_centre ->> 'town'; v_name text := btrim(p_centre ->> 'name');
begin
  perform pg_advisory_xact_lock(hashtextextended('places.centres.' || p_country, 0));
  if coalesce(length(v_name), 0) < 3 then raise exception using errcode = 'PT400', message = 'Give the transport centre a name'; end if;
  if geo.plug_town(v_town) is null or left(v_town, 2) <> p_country then raise exception using errcode = 'PT400', message = 'Choose the town the transport centre is in'; end if;
  select c.place_id, c.key into v_id, v_key from places.centre c join places.place p on p.id = c.place_id
    where p.country = p_country and p.status = 'verified' and (c.key = p_key or (c.town = v_town and lower(btrim(p.name)) = lower(v_name))) order by (c.key = p_key) desc, c.made_at limit 1;
  if v_id is not null then return jsonb_build_object('id', v_id, 'key', v_key, 'already', true); end if;
  -- Joined to another since: that one.
  select k.place_id, k.key into v_id, v_key from places.centre c join places.place p on p.id = c.place_id join places.centre k on k.place_id = p.duplicate_of join places.place q on q.id = k.place_id and q.status = 'verified' where c.key = p_key;
  if v_id is not null then return jsonb_build_object('id', v_id, 'key', v_key, 'already', true); end if;
  if exists (select 1 from places.centre where key = p_key) then raise exception using errcode = 'PT409', message = 'That transport centre was removed'; end if;
  insert into places.place (place_type, name, lat, lng, attributes, status, pin_state, origin_app, verified_at, verified_by)
    values ('transport_centre', v_name, (p_centre ->> 'lat')::double precision, (p_centre ->> 'lng')::double precision, '{}'::jsonb, 'verified', 'confirmed', 'manual', now(), p_actor) returning id into v_id;
  if not exists (select 1 from places.place where id = v_id and country = p_country) then raise exception using errcode = 'PT400', message = 'That pin is outside the country'; end if;
  insert into places.centre (place_id, key, town, made_by) values (v_id, p_key, v_town, p_actor);
  return jsonb_build_object('id', v_id, 'key', p_key);
end $$;

-- 5. Change its name, pin or town. The town stays once taxis leave from it: their routes start there.
create function places.change_centre(p_country text, p_key uuid, p_centre jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare c places.centre; v_town text := p_centre ->> 'town'; v_name text := btrim(p_centre ->> 'name');
begin
  perform pg_advisory_xact_lock(hashtextextended('places.centres.' || p_country, 0));
  select x.* into c from places.centre x join places.place p on p.id = x.place_id where x.key = p_key and p.country = p_country and p.status = 'verified';
  if c.place_id is null then raise exception using errcode = 'PT404', message = 'That transport centre is gone'; end if;
  if coalesce(length(v_name), 0) < 3 then raise exception using errcode = 'PT400', message = 'Give the transport centre a name'; end if;
  if geo.plug_town(v_town) is null or left(v_town, 2) <> p_country then raise exception using errcode = 'PT400', message = 'Choose the town the transport centre is in'; end if;
  if v_town <> c.town and exists (select 1 from places.stand_centre where centre_id = c.place_id) then raise exception using errcode = 'PT409', message = 'The town can''t change while there are taxi stands here'; end if;
  if exists (select 1 from places.centre x join places.place p on p.id = x.place_id where x.place_id <> c.place_id and x.town = v_town and p.status = 'verified' and lower(btrim(p.name)) = lower(v_name)) then raise exception using errcode = 'PT409', message = 'There is already a transport centre with that name in this town'; end if;
  update places.place set name = v_name, lat = (p_centre ->> 'lat')::double precision, lng = (p_centre ->> 'lng')::double precision where id = c.place_id;
  if not exists (select 1 from places.place where id = c.place_id and country = p_country) then raise exception using errcode = 'PT400', message = 'That pin is outside the country'; end if;
  update places.centre set town = v_town where place_id = c.place_id and town <> v_town;
end $$;

-- 6. Only an empty one is deleted.
create function places.drop_centre(p_country text, p_key uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id text;
begin
  perform pg_advisory_xact_lock(hashtextextended('places.centres.' || p_country, 0));
  select c.place_id into v_id from places.centre c join places.place p on p.id = c.place_id where c.key = p_key and p.country = p_country;
  if v_id is null then return; end if;
  if exists (select 1 from places.stand_centre where centre_id = v_id) then raise exception using errcode = 'PT409', message = 'There are taxi stands here. Move them first'; end if;
  -- Taken off the map, not wiped: another place may have been joined into it.
  delete from places.centre where place_id = v_id;
  update places.place set status = 'rejected' where id = v_id;
end $$;

-- 7. A stand inside a centre leaves from the centre's town, and says which centre it is in.
create function places.save_centre_stand(p_country text, p_key uuid, p_actor uuid, p_owner boolean, p_stand jsonb, p_centre jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_got jsonb; v_centre places.centre;
begin
  -- Sent twice: saved once, whatever happened to the centre since.
  if exists (select 1 from places.stand_survey where key = p_key) then return places.save_stand(p_country, p_key, p_actor, p_owner, p_stand); end if;
  v_got := places.save_centre(p_country, (p_centre ->> 'key')::uuid, p_actor, p_centre);
  select * into v_centre from places.centre where place_id = v_got ->> 'id';
  v_got := places.save_stand(p_country, p_key, p_actor, p_owner, p_stand || jsonb_build_object('town', v_centre.town, 'park', null));
  if v_got ->> 'id' is null or coalesce((v_got ->> 'already')::boolean, false) then return v_got; end if;
  insert into places.stand_centre (stand_id, centre_id) values (v_got ->> 'id', v_centre.place_id) on conflict (stand_id) do nothing;
  -- Put right after a lost answer: it was in the centre already, so its words are put back here.
  update places.place s set attributes = coalesce(s.attributes, '{}'::jsonb) || jsonb_build_object('park', c.name) from places.stand_centre l join places.place c on c.id = l.centre_id where l.stand_id = s.id and s.id = v_got ->> 'id' and s.attributes ->> 'park' is distinct from c.name;
  return v_got;
end $$;

-- 8. Put a stand that is already there into a centre, or take it out.
create function places.move_stand(p_country text, p_stand text, p_key uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_centre places.centre;
begin
  perform pg_advisory_xact_lock(hashtextextended('places.centres.' || p_country, 0));
  if not exists (select 1 from places.place where id = p_stand and country = p_country and places.is_stand(place_type) and status in ('verified', 'pending', 'learnt')) then raise exception using errcode = 'PT404', message = 'That stand is gone'; end if;
  if p_key is null then delete from places.stand_centre where stand_id = p_stand; return; end if;
  select c.* into v_centre from places.centre c join places.place p on p.id = c.place_id where c.key = p_key and p.country = p_country and p.status = 'verified';
  if v_centre.place_id is null then raise exception using errcode = 'PT404', message = 'That transport centre is gone'; end if;
  if exists (select 1 from places.route_stand s join places.route r on r.id = s.route_id where s.place_id = p_stand and case s.route_end when 'a' then r.town_a else r.town_b end <> v_centre.town) then
    raise exception using errcode = 'PT409', message = 'This stand''s routes leave from another town than that transport centre';
  end if;
  insert into places.stand_centre (stand_id, centre_id) values (p_stand, v_centre.place_id) on conflict (stand_id) do update set centre_id = excluded.centre_id;
end $$;

-- 9. One stand for each route, even on the same spot: taxis to somewhere else are another stand, and nobody is asked. Only a stand for the same place, or one that says nothing, is asked about.
create function places.apart_stands(p_country text, p_stand jsonb) returns text[]
language sql stable security definer set search_path = '' as $$
  with near as (select p.id, p.place_type from jsonb_array_elements(places.near_stands(p_country, (p_stand ->> 'lat')::double precision, (p_stand ->> 'lng')::double precision, '{}')) n join places.place p on p.id = n ->> 'id'),
  goes as (select lower(btrim(coalesce(b.name, g ->> 'name'))) as name from jsonb_array_elements(coalesce(p_stand -> 'goes', '[]'::jsonb)) g left join geo.boundaries b on b.pcode = g ->> 'town'),
  serves as (select s.place_id, lower(btrim(b.name)) as name from places.route_stand s join places.route r on r.id = s.route_id join geo.boundaries b on b.pcode = case s.route_end when 'a' then r.town_b else r.town_a end
    union select place_id, lower(btrim(to_name)) from places.stand_lead)
  select coalesce(array_agg(n.id), '{}') from near n where exists (select 1 from goes)
    and (n.place_type <> 'taxi_stand' or (exists (select 1 from serves s where s.place_id = n.id) and not exists (select 1 from serves s join goes g on g.name = s.name where s.place_id = n.id)));
$$;

-- 10. The centres with their stands, and the stands on the roadside.
create function places.desk_centres(p_country text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with live as (select c.*, p.name, p.lat, p.lng from places.centre c join places.place p on p.id = c.place_id where p.country = p_country and p.status = 'verified'),
  goes as (select s.place_id, b.name from places.route_stand s join places.route_way w on w.route_id = s.route_id and w.way = case s.route_end when 'a' then 'ab' else 'ba' end and w.state <> 'unknown' join places.route r on r.id = s.route_id
      join geo.boundaries b on b.pcode = case s.route_end when 'a' then r.town_b else r.town_a end union select place_id, to_name from places.stand_lead),
  stands as (select p.id, p.name, p.lat, p.lng, l.key as centre, (select coalesce(jsonb_agg(g.name order by g.name), '[]'::jsonb) from goes g where g.place_id = p.id) as goes
    from places.place p left join places.stand_centre s on s.stand_id = p.id left join live l on l.place_id = s.centre_id
    where p.country = p_country and p.status in ('verified', 'pending', 'learnt') and (l.key is not null or p.place_type = 'taxi_stand'))
  select jsonb_build_object(
    'centres', (select coalesce(jsonb_agg(jsonb_build_object('key', l.key, 'id', l.place_id, 'name', l.name, 'town', geo.plug_town(l.town), 'lat', l.lat, 'lng', l.lng,
      'stands', (select coalesce(jsonb_agg(to_jsonb(s) - 'centre' order by s.name, s.id), '[]'::jsonb) from stands s where s.centre = l.key)) order by l.name, l.key), '[]'::jsonb) from live l),
    'roadside', (select coalesce(jsonb_agg(to_jsonb(s) - 'centre' order by s.name, s.id), '[]'::jsonb) from stands s where s.centre is null));
$$;

-- 11. Closed to everyone but the server.
do $$
declare t text; f regprocedure;
begin
  foreach t in array array['places.centre', 'places.stand_centre'] loop
    execute format('alter table %s enable row level security', t);
    execute format('revoke all on %s from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on %s to service_role', t);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places' and p.proname in ('stand_centre_words', 'centre_renamed', 'keep_centre_links', 'save_centre', 'change_centre', 'drop_centre', 'save_centre_stand', 'move_stand', 'apart_stands', 'desk_centres') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
