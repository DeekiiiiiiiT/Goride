-- Places steps 3 and 5 (docs/plans/places-architecture.md): some ticks are really places of their own (an ATM has a bank and a check of its own),
-- and everything a new kind of place needs is a setting in Categories.
-- Undo: put back the functions from the migrations before this one and drop the columns. No place is lost.
set local lock_timeout = '5s';

alter table places.place_type
  add column if not exists needs_brand boolean not null default false,
  add column if not exists brand_label text,
  add column if not exists plug_add boolean not null default false;
comment on column places.place_type.needs_brand is 'Can''t be verified without its brand (an ATM and its bank).';
comment on column places.place_type.brand_label is 'The word for its brand. Empty = Brand.';
comment on column places.place_type.plug_add is 'People can add one from Roam Plug.';
alter table places.facility_type add column if not exists own_type text references places.place_type (slug);
comment on column places.facility_type.own_type is 'This tick stands for a place of its own. It is asked about when staff check the place, and never shown as a tick.';
alter table places.place add column if not exists checked_at timestamptz, add column if not exists checked_by text;
comment on column places.place.checked_at is 'When the pin was last checked. verified_at is for the whole place.';

update places.place_type set needs_brand = true, brand_label = 'Bank' where slug = 'atm';
update places.facility_type set own_type = slug where slug in ('atm', 'pharmacy', 'restaurant', 'taxi_stand') and slug in (select slug from places.place_type);
update places.place_type set default_facilities = array(select f from unnest(default_facilities) with ordinality u (f, n) where f not in (select slug from places.facility_type where own_type is not null) order by n)
  where default_facilities && array(select slug from places.facility_type where own_type is not null);

-- The banks with machines in Jamaica. Logos are added in Dominion, Categories.
insert into places.brand (slug, name, aliases, place_types) values
  ('ncb', 'NCB', '{National Commercial Bank}', '{atm}'),
  ('scotiabank', 'Scotiabank', '{Bank of Nova Scotia,BNS}', '{atm}'),
  ('sagicor_bank', 'Sagicor Bank', '{Sagicor}', '{atm}'),
  ('jn_bank', 'JN Bank', '{Jamaica National}', '{atm}'),
  ('cibc_caribbean', 'CIBC Caribbean', '{CIBC FirstCaribbean,CIBC}', '{atm}'),
  ('first_global_bank', 'First Global Bank', '{FGB}', '{atm}'),
  ('jmmb_bank', 'JMMB Bank', '{JMMB}', '{atm}')
on conflict (slug) do nothing;

-- Whoever verifies it, and from wherever.
create or replace function places.needs_its_brand() returns trigger
language plpgsql security definer set search_path = '' as $$
declare word text;
begin
  select coalesce(t.brand_label, 'Brand') into word from places.place_type t where t.slug = new.place_type and t.needs_brand;
  if word is not null then raise exception using errcode = 'PT409', message = 'Not ready. Missing: ' || word; end if;
  return new;
end $$;
drop trigger if exists place_needs_its_brand on places.place;
create trigger place_needs_its_brand before insert on places.place
  for each row when (new.status = 'verified' and new.brand_id is null) execute function places.needs_its_brand();
-- Only when one of the three really changes: a phone number can still be put right on a place checked before its kind asked for a brand.
drop trigger if exists place_still_needs_its_brand on places.place;
create trigger place_still_needs_its_brand before update on places.place
  for each row when (new.status = 'verified' and new.brand_id is null and (old.status is distinct from new.status or old.brand_id is distinct from new.brand_id or old.place_type is distinct from new.place_type)) execute function places.needs_its_brand();

create or replace function places.pin_checked() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.checked_at := case when new.pin_state = 'confirmed' then now() end;
  new.checked_by := case when new.pin_state = 'confirmed' then nullif(current_setting('app.actor', true), '') end;
  return new;
end $$;
drop trigger if exists place_pin_checked on places.place;
create trigger place_pin_checked before update of pin_state on places.place
  for each row when (new.pin_state is distinct from old.pin_state) execute function places.pin_checked();
drop trigger if exists place_pin_checked_new on places.place;
create trigger place_pin_checked_new before insert on places.place
  for each row when (new.pin_state = 'confirmed') execute function places.pin_checked();

/* One thing at a place, made from its brand or its name. It waits to be checked like any other. */
create or replace function places.add_here(p_host text, p_new jsonb, p_actor text) returns text
language plpgsql security definer set search_path = '' as $$
declare h places.place; t places.place_type; b places.brand; v_id text := p_new ->> 'id'; v_name text := nullif(btrim(p_new ->> 'name'), '');
begin
  select * into h from places.place where id = p_host for update;
  select * into t from places.place_type where slug = p_new ->> 'place_type' and active;
  if t.slug is null then raise exception using errcode = 'PT409', message = 'Pick what is here'; end if;
  if v_id is null or v_id !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then raise exception 'A new place needs an id'; end if;
  if nullif(p_new ->> 'brand_id', '') is not null then select * into b from places.brand where id = (p_new ->> 'brand_id')::uuid and active; end if;
  if t.needs_brand and b.id is null then raise exception using errcode = 'PT409', message = t.label || ': pick the ' || lower(coalesce(t.brand_label, 'Brand')); end if;
  v_name := coalesce(v_name, b.name || ' ' || t.label);
  if v_name is null then raise exception using errcode = 'PT409', message = t.label || ': type its name'; end if;
  insert into places.place (id, place_type, name, lat, lng, address, brand_id, status, pin_state, origin_app)
    values (v_id, t.slug, v_name, h.lat, h.lng, h.address, b.id, 'pending', 'unchecked', 'manual') on conflict (id) do nothing;
  if found then perform places.save_link(v_id, h.id, p_actor); end if;
  delete from places.place_facility f using places.facility_type k where f.place_id = h.id and k.slug = f.facility_type and k.own_type = t.slug;
  return v_id;
end $$;

/* As before, plus: new (made here), no (somebody ticked it, and it isn't here). */
create or replace function places.save_links(p_id text, p_links jsonb, p_actor text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare other text; made jsonb;
begin
  if coalesce(p_links, '{}') = '{}' then return; end if;
  for other in select jsonb_array_elements_text(coalesce(p_links -> 'another', '[]')) loop
    insert into places.place_not_duplicate (place_a, place_b, reason, actor)
      select least(p.id collate "C", p_id collate "C"), greatest(p.id collate "C", p_id collate "C"), 'Added as another one', p_actor from places.place p where p.id = other and p.id <> p_id on conflict do nothing;
  end loop;
  -- Taken off first, so "not there" can be kept for the place it was at.
  if p_links ? 'at' then perform places.save_link(p_id, p_links ->> 'at', p_actor, coalesce(nullif(btrim(p_reason), ''), 'On its own')); end if;
  for other in select jsonb_array_elements_text(coalesce(p_links -> 'not_at', '[]')) loop perform places.not_at(p_id, other, p_actor); end loop;
  for other in select jsonb_array_elements_text(coalesce(p_links -> 'not_here', '[]')) loop perform places.not_at(other, p_id, p_actor); end loop;
  for other in select jsonb_array_elements_text(coalesce(p_links -> 'here', '[]')) loop perform places.save_link(other, p_id, p_actor, p_reason); end loop;
  for made in select jsonb_array_elements(coalesce(p_links -> 'new', '[]')) loop perform places.add_here(p_id, made, p_actor); end loop;
  delete from places.place_facility f using places.facility_type k where f.place_id = p_id and k.slug = f.facility_type and k.own_type is not null
    and f.facility_type in (select jsonb_array_elements_text(coalesce(p_links -> 'no', '[]')));
end $$;

/* An edit and its links: all or nothing. */
create or replace function places.save_place(p_id text, p_patch jsonb, p_facilities jsonb, p_links jsonb, p_actor text, p_reason text, p_add_alias jsonb default null, p_remove_alias uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform places.save_register_update(p_id, coalesce(p_patch, '{}'), p_facilities, p_actor, p_reason, p_add_alias, p_remove_alias);
  perform places.save_links(p_id, p_links, p_actor, p_reason);
end $$;

CREATE OR REPLACE FUNCTION places.refresh_public_place(p_place_id text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'places', 'public'
AS $function$
declare
  place places.place%rowtype;
  next_brand text;
  next_kind text;
  next_category text;
  next_group text;
  next_facilities jsonb;
  next_types text[];
  next_categories text[];
  next_prices jsonb;
  next_price_at timestamptz;
begin
  select * into place from places.place where id = p_place_id;
  if not found or place.status <> 'verified' or place.pin_state = 'offset' then
    delete from places.public_place where id = p_place_id;
    return;
  end if;

  select b.name into next_brand from places.brand b where b.id = place.brand_id;
  if next_brand is null then
    next_brand := 'Independent';
  end if;
  next_kind := places.plug_kind(place.place_type);

  select t.category_code, c.group_code
    into next_category, next_group
  from places.place_type t
  join places.category c on c.code = t.category_code
  where t.slug = place.place_type;

  select
    coalesce(jsonb_agg(jsonb_build_object(
      'id', f.id,
      'type', f.facility_type,
      'category', ft.category_code,
      'label', coalesce(f.label, ft.label),
      'attributes', f.attributes
    ) order by ft.label), '[]'::jsonb),
    coalesce(array_agg(distinct f.facility_type), '{}'),
    coalesce(array_agg(distinct ft.category_code), '{}')
  into next_facilities, next_types, next_categories
  from places.place_facility f
  join places.facility_type ft on ft.slug = f.facility_type
  where f.place_id = place.id and ft.own_type is null;

  select
    case
      when count(pc.grade) = 0 then null
      else coalesce(jsonb_object_agg(pc.grade, to_jsonb(pc.price_per_litre)), '{}'::jsonb)
        || coalesce(jsonb_object_agg(
          pc.grade || '_card',
          jsonb_build_object(
            'price', pc.price_per_litre,
            'confidence', pc.confidence,
            'reports', pc.report_count,
            'petrojam_week', pc.petrojam_week,
            'observed_at', pc.observed_at,
            'outdated', not places.price_is_live(pc.valid_until, pc.outdated)
          )
        ), '{}'::jsonb)
    end,
    max(pc.observed_at)
    into next_prices, next_price_at
  from places.price_current pc
  where pc.place_id = place.id or pc.station_id = place.id;

  if next_prices is null then
    begin
      execute 'select prices, price_updated_at from saved_station_prices where id = $1'
        into next_prices, next_price_at
        using place.id;
    exception when undefined_table then
      next_prices := null;
    end;
  end if;
  if next_prices is null then
    select prices, price_updated_at into next_prices, next_price_at
    from places.public_place
    where id = place.id;
  end if;
  next_prices := coalesce(next_prices, '{}'::jsonb);

  insert into places.public_place (
    id, name, brand, kind, place_type, category_code, group_code,
    lat, lng, pcode, plus_code, address, details,
    facilities, facility_types, facility_categories,
    prices, price_updated_at, updated_at
  ) values (
    place.id, place.name, next_brand, next_kind, place.place_type,
    next_category, next_group, place.lat, place.lng, place.pcode, place.plus_code,
    place.address, place.attributes,
    coalesce(next_facilities, '[]'::jsonb),
    coalesce(next_types, '{}'),
    coalesce(next_categories, '{}'),
    next_prices, next_price_at, now()
  )
  on conflict (id) do update set
    name = excluded.name,
    brand = excluded.brand,
    kind = excluded.kind,
    place_type = excluded.place_type,
    category_code = excluded.category_code,
    group_code = excluded.group_code,
    lat = excluded.lat,
    lng = excluded.lng,
    pcode = excluded.pcode,
    plus_code = excluded.plus_code,
    address = excluded.address,
    details = excluded.details,
    facilities = excluded.facilities,
    facility_types = excluded.facility_types,
    facility_categories = excluded.facility_categories,
    prices = excluded.prices,
    price_updated_at = excluded.price_updated_at,
    updated_at = now();
end;
$function$;
CREATE OR REPLACE FUNCTION places.save_register_update(p_id text, p_patch jsonb, p_facilities jsonb, p_actor text, p_reason text, p_add_alias jsonb DEFAULT NULL::jsonb, p_remove_alias uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'places', 'public'
AS $function$
declare
  k text;
  allowed text[] := array[
    'place_type','name','lat','lng','address','parish','phone','website',
    'brand_id','geofence_m','attributes','pin_state','plus_code','status',
    'duplicate_of','verified_at','verified_by'
  ];
  facility_slug text;
  facility_item record;
  facility_row jsonb;
begin
  if p_id is null or btrim(p_id) = '' then
    raise exception 'Place id is required';
  end if;
  if not exists (select 1 from places.place where id = p_id) then
    raise exception 'Place not found';
  end if;

  perform set_config('app.actor', coalesce(p_actor, ''), true);
  perform set_config('app.reason', coalesce(p_reason, ''), true);

  if p_patch is not null and p_patch <> '{}'::jsonb then
    for k in select jsonb_object_keys(p_patch)
    loop
      if not (k = any (allowed)) then
        raise exception 'Unknown field %', k;
      end if;
    end loop;

    update places.place set
      place_type = case when p_patch ? 'place_type' then p_patch->>'place_type' else place_type end,
      name = case when p_patch ? 'name' then p_patch->>'name' else name end,
      lat = case when p_patch ? 'lat' then (p_patch->>'lat')::double precision else lat end,
      lng = case when p_patch ? 'lng' then (p_patch->>'lng')::double precision else lng end,
      address = case when p_patch ? 'address' then nullif(p_patch->>'address', '') else address end,
      parish = case when p_patch ? 'parish' then nullif(p_patch->>'parish', '') else parish end,
      phone = case when p_patch ? 'phone' then nullif(p_patch->>'phone', '') else phone end,
      website = case when p_patch ? 'website' then nullif(p_patch->>'website', '') else website end,
      brand_id = case when p_patch ? 'brand_id' then nullif(p_patch->>'brand_id', '')::uuid else brand_id end,
      geofence_m = case when p_patch ? 'geofence_m' then nullif(p_patch->>'geofence_m', '')::int else geofence_m end,
      attributes = case when p_patch ? 'attributes' then coalesce(p_patch->'attributes', '{}'::jsonb) else attributes end,
      pin_state = case when p_patch ? 'pin_state' then p_patch->>'pin_state' else pin_state end,
      plus_code = case when p_patch ? 'plus_code' then nullif(p_patch->>'plus_code', '') else plus_code end,
      status = case when p_patch ? 'status' then p_patch->>'status' else status end,
      duplicate_of = case when p_patch ? 'duplicate_of' then nullif(p_patch->>'duplicate_of', '') else duplicate_of end,
      verified_by = case when p_patch ? 'verified_by' then nullif(p_patch->>'verified_by', '')::uuid else verified_by end,
      verified_at = case
        when p_patch ? 'verified_at' and (p_patch->'verified_at' = 'null'::jsonb or nullif(p_patch->>'verified_at', '') is null) then null
        when p_patch ? 'verified_at' then (p_patch->>'verified_at')::timestamptz
        else verified_at
      end,
      updated_at = now()
    where id = p_id;
  end if;

  if p_facilities is not null then
    delete from places.place_facility
    where place_id = p_id and facility_type <> 'fuel_pump'
      and facility_type not in (select slug from places.facility_type where own_type is not null);
    for facility_item in
      select value as item from jsonb_array_elements(p_facilities)
    loop
      facility_row := facility_item.item;
      facility_slug := case
        when jsonb_typeof(facility_row) = 'string' then facility_row #>> '{}'
        else coalesce(facility_row->>'type', facility_row->>'facility_type')
      end;
      if facility_slug is null or facility_slug = '' or facility_slug = 'fuel_pump'
        or exists (select 1 from places.facility_type t where t.slug = facility_slug and t.own_type is not null) then
        continue;
      end if;
      if exists (
        select 1 from places.place_facility existing
        where existing.place_id = p_id
          and existing.facility_type = facility_slug
          and existing.label is not distinct from nullif(facility_row->>'label', '')
      ) then
        continue;
      end if;
      insert into places.place_facility (place_id, facility_type, label, attributes, source)
      values (
        p_id,
        facility_slug,
        nullif(facility_row->>'label', ''),
        case when jsonb_typeof(facility_row) = 'object' then coalesce(facility_row->'attributes', '{}'::jsonb) else '{}'::jsonb end,
        'admin'
      );
    end loop;
  end if;

  if p_add_alias is not null then
    insert into places.place_alias (place_id, kind, raw_value, normalized_value, lat, lng, source)
    values (
      p_id,
      'gps',
      nullif(p_add_alias->>'raw', ''),
      lower(nullif(p_add_alias->>'raw', '')),
      nullif(p_add_alias->>'lat', '')::double precision,
      nullif(p_add_alias->>'lng', '')::double precision,
      'admin_link'
    );
  end if;

  if p_remove_alias is not null then
    delete from places.place_alias where id = p_remove_alias and place_id = p_id;
  end if;
end;
$function$;
CREATE OR REPLACE FUNCTION places.taxonomy()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'places', 'public'
AS $function$
  select jsonb_build_object(
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', g.code, 'slug', g.slug, 'label', g.label, 'colour', g.colour, 'icon', g.icon, 'sort', g.sort, 'active', g.active
      ) order by g.sort, g.code)
      from places.category_group g
      where g.active
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', c.code, 'group_code', c.group_code, 'slug', c.slug, 'label', c.label,
        'icon', c.icon, 'sort', c.sort, 'active', c.active
      ) order by c.sort, c.code)
      from places.category c
      where c.active
    ), '[]'::jsonb),
    'placeTypes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', t.slug, 'category_code', t.category_code, 'label', t.label, 'icon', t.icon,
        'default_geofence_m', t.default_geofence_m, 'default_facilities', t.default_facilities,
        'match_profile', t.match_profile, 'search_as_facility', t.search_as_facility,
        'attribute_schema', t.attribute_schema, 'active', t.active,
        'needs_brand', t.needs_brand, 'brand_label', t.brand_label, 'can_host', t.can_host, 'can_be_at', t.can_be_at,
        'sort', t.sort, 'plug_add', t.plug_add
      ) order by t.label)
      from places.place_type t
      where t.active
    ), '[]'::jsonb),
    'facilityTypes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', f.slug, 'category_code', f.category_code, 'label', f.label, 'icon', f.icon,
        'searchable', f.searchable, 'attribute_schema', f.attribute_schema, 'active', f.active, 'own_type', f.own_type
      ) order by f.label)
      from places.facility_type f
      where f.active
    ), '[]'::jsonb),
    'brands', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'slug', b.slug, 'name', b.name, 'aliases', b.aliases, 'logo_url', b.logo_url, 'place_types', b.place_types, 'active', b.active
      ) order by b.name)
      from places.brand b
      where b.active
    ), '[]'::jsonb),
    'plugChips', coalesce((
      select jsonb_agg(jsonb_build_object(
        'chip', t.plug_chip,
        'placeType', t.slug,
        'label', t.plug_label,
        'mapLabel', t.plug_map_label,
        'icon', t.grid_icon,
        'empty', t.empty_hint,
        'sort', t.grid_sort
      ) order by t.grid_sort)
      from places.place_type t
      where t.active and t.plug_chip is not null
    ), '[]'::jsonb)
  );
$function$;
CREATE OR REPLACE FUNCTION places.taxonomy_admin()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'places', 'public'
AS $function$
  select jsonb_build_object(
    'summary', jsonb_build_object(
      'groups', (select count(*) from places.category_group),
      'categories', (select count(*) from places.category),
      'categories_in_use', (
        select count(*) from places.category c
        where exists (select 1 from places.place_type t where t.category_code = c.code)
      ),
      'place_types', (select count(*) from places.place_type),
      'place_types_in_use', (
        select count(*) from places.place_type t
        where exists (select 1 from places.place p where p.place_type = t.slug)
      ),
      'facility_types', (select count(*) from places.facility_type),
      'facility_types_in_use', (
        select count(*) from places.facility_type f
        where exists (select 1 from places.place_facility pf where pf.facility_type = f.slug)
      ),
      'brands', (select count(*) from places.brand),
      'logos', (select count(*) from places.brand where logo_url is not null and btrim(logo_url) <> ''),
      'retired', (
        (select count(*) from places.category_group where active is false)
        + (select count(*) from places.category where active is false)
        + (select count(*) from places.place_type where active is false)
        + (select count(*) from places.facility_type where active is false)
        + (select count(*) from places.brand where active is false)
      )
    ),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', g.code, 'slug', g.slug, 'label', g.label, 'colour', g.colour, 'icon', g.icon, 'sort', g.sort, 'active', g.active,
        'type_count', (
          select count(*) from places.place_type t
          join places.category c on c.code = t.category_code
          where c.group_code = g.code
        ),
        'places', (
          select count(*) from places.place p
          join places.place_type t on t.slug = p.place_type
          join places.category c on c.code = t.category_code
          where c.group_code = g.code
        ),
        'blocked_by', places.taxonomy_blocked('category_group', g.code)
      ) order by g.sort, g.code)
      from places.category_group g
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', c.code, 'group_code', c.group_code, 'slug', c.slug, 'label', c.label,
        'icon', c.icon, 'sort', c.sort, 'active', c.active,
        'type_count', (select count(*) from places.place_type t where t.category_code = c.code),
        'facility_count', (select count(*) from places.facility_type f where f.category_code = c.code),
        'parent_label', g.label,
        'parent_active', g.active,
        'blocked_by', places.taxonomy_blocked('category', c.code)
      ) order by c.sort, c.code)
      from places.category c
      join places.category_group g on g.code = c.group_code
    ), '[]'::jsonb),
    'placeTypes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', t.slug, 'category_code', t.category_code, 'label', t.label, 'icon', t.icon, 'sort', t.sort,
        'default_geofence_m', t.default_geofence_m, 'default_facilities', t.default_facilities,
        'match_profile', t.match_profile, 'search_as_facility', t.search_as_facility,
        'attribute_schema', t.attribute_schema, 'active', t.active,
        'needs_brand', t.needs_brand, 'brand_label', t.brand_label, 'can_host', t.can_host, 'can_be_at', t.can_be_at, 'plug_add', t.plug_add,
        'plug_chip', t.plug_chip, 'plug_label', t.plug_label, 'plug_map_label', t.plug_map_label,
        'grid_icon', t.grid_icon, 'grid_sort', t.grid_sort, 'empty_hint', t.empty_hint,
        'places', (select count(*) from places.place p where p.place_type = t.slug),
        'in_plug', t.plug_chip is not null and btrim(t.plug_chip) <> '',
        'parent_label', c.label,
        'parent_active', c.active and g.active,
        'parent_restore_label', case when g.active is false then g.label when c.active is false then c.label else null end,
        'group_label', g.label,
        'group_code', g.code,
        'blocked_by', places.taxonomy_blocked('place_type', t.slug)
      ) order by t.sort, t.label)
      from places.place_type t
      join places.category c on c.code = t.category_code
      join places.category_group g on g.code = c.group_code
    ), '[]'::jsonb),
    'facilityTypes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', f.slug, 'category_code', f.category_code, 'label', f.label, 'icon', f.icon, 'sort', f.sort,
        'searchable', f.searchable, 'attribute_schema', f.attribute_schema, 'active', f.active, 'own_type', f.own_type,
        'facilities_used', (select count(*) from places.place_facility pf where pf.facility_type = f.slug),
        'parent_label', c.label,
        'parent_active', c.active and g.active,
        'parent_restore_label', case when g.active is false then g.label when c.active is false then c.label else null end,
        'group_label', g.label,
        'blocked_by', places.taxonomy_blocked('facility_type', f.slug)
      ) order by f.sort, f.label)
      from places.facility_type f
      join places.category c on c.code = f.category_code
      join places.category_group g on g.code = c.group_code
    ), '[]'::jsonb),
    'brands', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'slug', b.slug, 'name', b.name, 'aliases', b.aliases, 'logo_url', b.logo_url,
        'place_types', b.place_types, 'sort', b.sort, 'active', b.active,
        'places', (select count(*) from places.place p where p.brand_id = b.id),
        'blocked_by', places.taxonomy_blocked('brand', b.id::text)
      ) order by b.name)
      from places.brand b
    ), '[]'::jsonb),
    'plugChips', coalesce((
      select jsonb_agg(jsonb_build_object(
        'chip', t.plug_chip,
        'placeType', t.slug,
        'label', t.plug_label,
        'mapLabel', t.plug_map_label,
        'icon', t.grid_icon,
        'empty', t.empty_hint,
        'sort', t.grid_sort
      ) order by t.grid_sort)
      from places.place_type t
      where t.active and t.plug_chip is not null
    ), '[]'::jsonb)
  );
$function$;
CREATE OR REPLACE FUNCTION places.create_taxonomy(p_table text, p_row jsonb, p_reason text, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'places', 'public'
AS $function$
declare
  new_id text;
  key_text text;
begin
  if p_table not in ('category_group', 'category', 'place_type', 'facility_type', 'brand') then
    raise exception 'That list cannot be edited' using errcode = '22023';
  end if;
  perform places.taxonomy_require_reason(p_reason);
  if p_table = 'brand' then
    key_text := lower(btrim(coalesce(p_row->>'slug', '')));
    if key_text !~ '^[a-z0-9_]+$' then
      raise exception 'bad slug' using errcode = '22023';
    end if;
  elsif p_table in ('category_group', 'category') then
    key_text := lower(btrim(coalesce(p_row->>'code', '')));
    if key_text !~ '^[a-z0-9_.]+$' or lower(btrim(coalesce(p_row->>'slug', ''))) !~ '^[a-z0-9_]+$' then
      raise exception 'bad slug' using errcode = '22023';
    end if;
  else
    key_text := lower(btrim(coalesce(p_row->>'slug', '')));
    if key_text !~ '^[a-z0-9_]+$' then
      raise exception 'bad slug' using errcode = '22023';
    end if;
  end if;
  if btrim(coalesce(p_row->>'label', p_row->>'name', '')) = '' then
    raise exception 'A name is required' using errcode = '22023';
  end if;
  if p_table = 'place_type' and nullif(p_row->>'plug_chip', '') is not null
     and exists (select 1 from places.place_type where plug_chip = p_row->>'plug_chip') then
    raise exception 'Another type already uses that Roam Plug filter' using errcode = '22023';
  end if;
  perform places.taxonomy_stamp(p_reason, p_actor);
  if p_table = 'category_group' then
    insert into places.category_group (code, slug, label, colour, icon, sort)
    values (
      key_text,
      lower(btrim(p_row->>'slug')),
      btrim(p_row->>'label'),
      coalesce(nullif(btrim(p_row->>'colour'), ''), '#e1e2ed'),
      nullif(p_row->>'icon', ''),
      coalesce((p_row->>'sort')::int, 0)
    );
    new_id := key_text;
  elsif p_table = 'category' then
    insert into places.category (code, group_code, slug, label, icon, sort)
    values (
      key_text,
      p_row->>'group_code',
      lower(btrim(p_row->>'slug')),
      btrim(p_row->>'label'),
      nullif(p_row->>'icon', ''),
      coalesce((p_row->>'sort')::int, 0)
    );
    new_id := key_text;
  elsif p_table = 'place_type' then
    insert into places.place_type (
      slug, category_code, label, icon, default_geofence_m, default_facilities, sort,
      plug_chip, plug_label, plug_map_label, grid_icon, grid_sort, empty_hint,
      attribute_schema, needs_brand, brand_label, can_host, can_be_at, plug_add
    )
    values (
      key_text,
      p_row->>'category_code',
      btrim(p_row->>'label'),
      nullif(p_row->>'icon', ''),
      coalesce((p_row->>'default_geofence_m')::int, 50),
      coalesce(places.jsonb_text_array(p_row->'default_facilities'), '{}'),
      coalesce((p_row->>'sort')::int, 0),
      nullif(p_row->>'plug_chip', ''),
      nullif(p_row->>'plug_label', ''),
      nullif(p_row->>'plug_map_label', ''),
      nullif(p_row->>'grid_icon', ''),
      nullif(p_row->>'grid_sort', '')::int,
      nullif(p_row->>'empty_hint', ''),
      case when jsonb_typeof(p_row->'attribute_schema') = 'object' then p_row->'attribute_schema' else '{}'::jsonb end,
      coalesce((p_row->>'needs_brand')::boolean, false),
      nullif(btrim(p_row->>'brand_label'), ''),
      coalesce((p_row->>'can_host')::boolean, true),
      coalesce((p_row->>'can_be_at')::boolean, true),
      coalesce((p_row->>'plug_add')::boolean, false)
    );
    new_id := key_text;
  elsif p_table = 'facility_type' then
    insert into places.facility_type (slug, category_code, label, icon, searchable, own_type, sort)
    values (
      key_text,
      p_row->>'category_code',
      btrim(p_row->>'label'),
      nullif(p_row->>'icon', ''),
      coalesce((p_row->>'searchable')::boolean, true),
      nullif(p_row->>'own_type', ''),
      coalesce((p_row->>'sort')::int, 0)
    );
    new_id := key_text;
  else
    insert into places.brand (slug, name, aliases, logo_url, place_types, sort)
    values (
      key_text,
      btrim(p_row->>'name'),
      coalesce(places.jsonb_text_array(p_row->'aliases'), '{}'),
      nullif(p_row->>'logo_url', ''),
      coalesce(places.jsonb_text_array(p_row->'place_types'), '{}'),
      coalesce((p_row->>'sort')::int, 0)
    )
    returning id::text into new_id;
  end if;
  return jsonb_build_object('ok', true, 'id', new_id);
end;
$function$;
CREATE OR REPLACE FUNCTION places.save_taxonomy(p_table text, p_id text, p_patch jsonb, p_reason text, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'places', 'public'
AS $function$
declare
  patch jsonb := coalesce(p_patch, '{}'::jsonb) - 'match_profile' - 'code' - 'slug' - 'id' - 'retire' - 'restore';
  updated int;
begin
  if p_table not in ('category_group', 'category', 'place_type', 'facility_type', 'brand') then
    raise exception 'That list cannot be edited' using errcode = '22023';
  end if;
  perform places.taxonomy_require_reason(p_reason);
  if patch = '{}'::jsonb then
    raise exception 'Nothing to change' using errcode = '22023';
  end if;
  if p_table = 'category' and patch ? 'group_code'
     and not exists (select 1 from places.category_group where code = patch->>'group_code' and active) then
    raise exception 'Choose where it sits' using errcode = '22023';
  end if;
  if p_table in ('place_type', 'facility_type') and patch ? 'category_code'
     and not exists (select 1 from places.category where code = patch->>'category_code' and active) then
    raise exception 'Choose where it sits' using errcode = '22023';
  end if;
  if p_table = 'place_type' and nullif(patch->>'plug_chip', '') is not null
     and exists (select 1 from places.place_type where plug_chip = patch->>'plug_chip' and slug <> p_id) then
    raise exception 'Another type already uses that Roam Plug filter' using errcode = '22023';
  end if;
  perform places.taxonomy_stamp(p_reason, p_actor);
  if p_table = 'category_group' then
    update places.category_group g set
      label = case when patch ? 'label' then patch->>'label' else g.label end,
      icon = case when patch ? 'icon' then nullif(patch->>'icon', '') else g.icon end,
      colour = case when patch ? 'colour' then patch->>'colour' else g.colour end,
      sort = case when patch ? 'sort' then (patch->>'sort')::int else g.sort end
    where g.code = p_id;
  elsif p_table = 'category' then
    update places.category c set
      label = case when patch ? 'label' then patch->>'label' else c.label end,
      group_code = case when patch ? 'group_code' then patch->>'group_code' else c.group_code end,
      icon = case when patch ? 'icon' then nullif(patch->>'icon', '') else c.icon end,
      sort = case when patch ? 'sort' then (patch->>'sort')::int else c.sort end
    where c.code = p_id;
  elsif p_table = 'place_type' then
    update places.place_type t set
      label = case when patch ? 'label' then patch->>'label' else t.label end,
      category_code = case when patch ? 'category_code' then patch->>'category_code' else t.category_code end,
      icon = case when patch ? 'icon' then nullif(patch->>'icon', '') else t.icon end,
      sort = case when patch ? 'sort' then (patch->>'sort')::int else t.sort end,
      default_geofence_m = case when patch ? 'default_geofence_m' then (patch->>'default_geofence_m')::int else t.default_geofence_m end,
      default_facilities = case when patch ? 'default_facilities' then places.jsonb_text_array(patch->'default_facilities') else t.default_facilities end,
      attribute_schema = case when patch ? 'attribute_schema' then patch->'attribute_schema' else t.attribute_schema end,
      plug_chip = case when patch ? 'plug_chip' then nullif(patch->>'plug_chip', '') else t.plug_chip end,
      plug_label = case when patch ? 'plug_label' then nullif(patch->>'plug_label', '') else t.plug_label end,
      plug_map_label = case when patch ? 'plug_map_label' then nullif(patch->>'plug_map_label', '') else t.plug_map_label end,
      grid_icon = case when patch ? 'grid_icon' then nullif(patch->>'grid_icon', '') else t.grid_icon end,
      grid_sort = case when patch ? 'grid_sort' then nullif(patch->>'grid_sort', '')::int else t.grid_sort end,
      empty_hint = case when patch ? 'empty_hint' then nullif(patch->>'empty_hint', '') else t.empty_hint end,
      needs_brand = case when patch ? 'needs_brand' then (patch->>'needs_brand')::boolean else t.needs_brand end,
      brand_label = case when patch ? 'brand_label' then nullif(btrim(patch->>'brand_label'), '') else t.brand_label end,
      can_host = case when patch ? 'can_host' then (patch->>'can_host')::boolean else t.can_host end,
      can_be_at = case when patch ? 'can_be_at' then (patch->>'can_be_at')::boolean else t.can_be_at end,
      plug_add = case when patch ? 'plug_add' then (patch->>'plug_add')::boolean else t.plug_add end
    where t.slug = p_id;
  elsif p_table = 'facility_type' then
    update places.facility_type f set
      label = case when patch ? 'label' then patch->>'label' else f.label end,
      category_code = case when patch ? 'category_code' then patch->>'category_code' else f.category_code end,
      icon = case when patch ? 'icon' then nullif(patch->>'icon', '') else f.icon end,
      sort = case when patch ? 'sort' then (patch->>'sort')::int else f.sort end,
      searchable = case when patch ? 'searchable' then (patch->>'searchable')::boolean else f.searchable end,
      attribute_schema = case when patch ? 'attribute_schema' then patch->'attribute_schema' else f.attribute_schema end,
      own_type = case when patch ? 'own_type' then nullif(patch->>'own_type', '') else f.own_type end
    where f.slug = p_id;
  else
    update places.brand b set
      name = case when patch ? 'name' then patch->>'name' else b.name end,
      aliases = case when patch ? 'aliases' then places.jsonb_text_array(patch->'aliases') else b.aliases end,
      logo_url = case when patch ? 'logo_url' then nullif(patch->>'logo_url', '') else b.logo_url end,
      place_types = case when patch ? 'place_types' then places.jsonb_text_array(patch->'place_types') else b.place_types end,
      sort = case when patch ? 'sort' then (patch->>'sort')::int else b.sort end
    where b.id::text = p_id;
  end if;
  get diagnostics updated = row_count;
  if updated = 0 then
    raise exception 'That item was not found' using errcode = '22023';
  end if;
  -- The apps read a ready-made copy of each place, with its category, group and facility names on it.
  if p_table = 'place_type' and patch ? 'category_code' then
    perform places.refresh_public_place(p.id) from places.place p where p.place_type = p_id;
  elsif p_table = 'category' and patch ? 'group_code' then
    perform places.refresh_public_place(p.id)
    from places.place p join places.place_type t on t.slug = p.place_type where t.category_code = p_id;
  elsif p_table = 'facility_type' and (patch ? 'category_code' or patch ? 'label' or patch ? 'own_type') then
    perform places.refresh_public_place(f.place_id)
    from (select distinct place_id from places.place_facility where facility_type = p_id) f;
  end if;
  return jsonb_build_object('ok', true);
end;
$function$;
CREATE OR REPLACE FUNCTION places.plug_row(v places.public_place)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id', v.id, 'name', v.name, 'type', v.place_type, 'lat', v.lat, 'lng', v.lng, 'address', v.address,
    'area', p.parish, 'country', p.country, 'phone', coalesce(p.phone, v.details ->> 'phone'),
    'shop', coalesce((v.details ->> 'partnerShop')::boolean, false),
    'hours', coalesce((select s.hours from partners.on_plug_shop s where s.place_id = v.id), case when jsonb_typeof(v.details -> 'opening') = 'object' then v.details -> 'opening' end),
    'has', to_jsonb(v.facility_types), 'prices', coalesce(v.prices, '{}'::jsonb), 'price_updated_at', v.price_updated_at,
    'brand', b.name, 'logo', b.logo_url,
    'at', (select jsonb_build_object('id', h.id, 'name', h.name, 'type', h.place_type) from places.place_link l join places.public_place h on h.id = l.host_id where l.child_id = v.id and l.state = 'confirmed'),
    'here', coalesce((select jsonb_agg(distinct c.place_type) from places.place_link l join places.public_place c on c.id = l.child_id where l.host_id = v.id and l.state = 'confirmed'), '[]'))
  from places.place p left join places.brand b on b.id = p.brand_id and b.slug <> 'independent' where p.id = v.id;
$function$;
CREATE OR REPLACE FUNCTION places.plug_nearby(p_country text, p_lat double precision, p_lng double precision, p_types text[], p_has text[], p_must text[], p_metres integer, p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with here as (select public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography as at),
  found as (
    select v as place, public.st_distance(v.geog, here.at) as metres, v.name, v.id
    from places.public_place v join places.place p on p.id = v.id cross join here
    where p.country = p_country and public.st_dwithin(v.geog, here.at, least(greatest(p_metres, 100), 60000))
      and (coalesce(cardinality(p_types), 0) + coalesce(cardinality(p_has), 0) = 0 or v.place_type = any (p_types) or v.facility_types && p_has)
      and (coalesce(cardinality(p_must), 0) = 0 or v.facility_types @> p_must or not exists (
        select 1 from unnest(p_must) m where m <> all (v.facility_types) and not exists (
          select 1 from places.facility_type f join places.public_place c on c.place_type = f.own_type join places.place_link l on l.child_id = c.id and l.host_id = v.id and l.state = 'confirmed' where f.slug = m)))
    order by 2, 3, 4 limit least(greatest(p_limit, 1), 200)
  )
  select coalesce(jsonb_agg(places.plug_row(place) order by metres, name, id), '[]'::jsonb) from found;
$function$;
CREATE OR REPLACE FUNCTION places.plug_place(p_id text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select places.plug_row(v) || jsonb_build_object(
    'inside', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'type', c.place_type, 'logo', b.logo_url) order by c.name, c.id), '[]'::jsonb) from places.place_link l join places.public_place c on c.id = l.child_id join places.place p on p.id = c.id left join places.brand b on b.id = p.brand_id where l.host_id = v.id and l.state = 'confirmed'),
    'photo', v.details ->> 'photo_key', 'photo2', v.details ->> 'photo2_key', 'park', v.details ->> 'park', 'routes', (select coalesce(jsonb_agg(places.plug_trip(l.route_id || '.' || l.way) order by b.name, l.amount, l.route_id), '[]'::jsonb)
      from places.route_stand s join places.live_way l on l.route_id = s.route_id and l.from_end = s.route_end join geo.boundaries b on b.pcode = l.to_town where s.place_id = v.id))
  from places.public_place v where v.id = places.live_id(p_id);
$function$;
/* Ticks that stand for a place, said by people on Roam Plug: staff answer them when they check the place. */
create or replace function places.asked_here(p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('facility', f.slug, 'place_type', f.own_type, 'label', f.label) order by f.label), '[]')
  from (select distinct k.slug, k.own_type, k.label from places.place_facility pf join places.facility_type k on k.slug = pf.facility_type where pf.place_id = p_id and k.own_type is not null) f
$$;

-- Today's add list on Roam Plug becomes a setting (step 5).
update places.place_type set plug_add = true where slug in ('taxi_stand', 'restaurant', 'public_restroom', 'atm', 'pharmacy', 'shop', 'gas_station', 'mechanic_garage', 'parking', 'hospital', 'police_station', 'other_place');

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places'
    and p.proname in ('needs_its_brand', 'pin_checked', 'add_here', 'save_links', 'save_place', 'asked_here') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
