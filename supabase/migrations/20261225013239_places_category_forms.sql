-- Categories: a group can have its own picture, things can move to another category or group,
-- and a new place type keeps the Roam Plug details typed on the form (they were dropped before).
-- Undo: alter table places.category_group drop column icon; then re-run the four functions from their earlier migrations.
set lock_timeout = '5s';

alter table places.category_group add column if not exists icon text;
comment on column places.category_group.icon is 'Colour picture chosen in Dominion. Empty = the built-in one.';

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
      empty_hint = case when patch ? 'empty_hint' then nullif(patch->>'empty_hint', '') else t.empty_hint end
    where t.slug = p_id;
  elsif p_table = 'facility_type' then
    update places.facility_type f set
      label = case when patch ? 'label' then patch->>'label' else f.label end,
      category_code = case when patch ? 'category_code' then patch->>'category_code' else f.category_code end,
      icon = case when patch ? 'icon' then nullif(patch->>'icon', '') else f.icon end,
      sort = case when patch ? 'sort' then (patch->>'sort')::int else f.sort end,
      searchable = case when patch ? 'searchable' then (patch->>'searchable')::boolean else f.searchable end,
      attribute_schema = case when patch ? 'attribute_schema' then patch->'attribute_schema' else f.attribute_schema end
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
  elsif p_table = 'facility_type' and (patch ? 'category_code' or patch ? 'label') then
    perform places.refresh_public_place(f.place_id)
    from (select distinct place_id from places.place_facility where facility_type = p_id) f;
  end if;
  return jsonb_build_object('ok', true);
end;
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
      plug_chip, plug_label, plug_map_label, grid_icon, grid_sort, empty_hint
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
      nullif(p_row->>'empty_hint', '')
    );
    new_id := key_text;
  elsif p_table = 'facility_type' then
    insert into places.facility_type (slug, category_code, label, icon, searchable, sort)
    values (
      key_text,
      p_row->>'category_code',
      btrim(p_row->>'label'),
      nullif(p_row->>'icon', ''),
      coalesce((p_row->>'searchable')::boolean, true),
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
        'searchable', f.searchable, 'attribute_schema', f.attribute_schema, 'active', f.active,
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
        'attribute_schema', t.attribute_schema, 'active', t.active
      ) order by t.label)
      from places.place_type t
      where t.active
    ), '[]'::jsonb),
    'facilityTypes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', f.slug, 'category_code', f.category_code, 'label', f.label, 'icon', f.icon,
        'searchable', f.searchable, 'attribute_schema', f.attribute_schema, 'active', f.active
      ) order by f.label)
      from places.facility_type f
      where f.active
    ), '[]'::jsonb),
    'brands', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'slug', b.slug, 'name', b.name, 'aliases', b.aliases, 'logo_url', b.logo_url, 'active', b.active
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

notify pgrst, 'reload schema';
