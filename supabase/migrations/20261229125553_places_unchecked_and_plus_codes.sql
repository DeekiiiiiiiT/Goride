-- Places nobody has visited are still on Roam Plug, and every place has a plus code.
-- Plan: docs/plans/places-architecture.md, "Unchecked places and plus codes".
set local lock_timeout = '5s';

-- 1. Hidden: said not to be there, until staff decide --------------------------------------------------
alter table places.place add column if not exists hidden_at timestamptz;
alter table places.place add column if not exists hidden_why text check (hidden_why in ('reports', 'staff'));
comment on column places.place.hidden_at is 'Off Roam Plug for now. Two people said it is not there, or staff took it off.';

-- 2. The plus code is always the pin's own, whoever saves it --------------------------------------------
create or replace function places.set_plus_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.plus_code := places.encode_plus_code(new.lat, new.lng);
  return new;
end $$;
drop trigger if exists place_plus_code on places.place;
create trigger place_plus_code before insert or update of lat, lng, plus_code on places.place for each row execute function places.set_plus_code();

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
  if not found or place.status <> 'verified' or place.pin_state = 'offset' or place.hidden_at is not null then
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

create or replace view places.place_list_row with (security_invoker = true) as
SELECT p.id,
    p.name,
    p.place_type,
    pt.label AS type_label,
    pt.match_profile,
    pt.category_code,
    c.group_code,
    pt.default_geofence_m,
    p.address,
    p.plus_code,
    p.status,
    p.pin_state,
    p.geofence_m,
    (p.geofence_m IS NOT NULL) AS geofence_override,
    COALESCE(p.geofence_m, pt.default_geofence_m) AS geofence_display,
    p.phone,
    ((p.phone IS NULL) OR (btrim(p.phone) = ''::text)) AS no_phone,
    p.origin_app,
    p.updated_at,
    p.verified_at,
    p.lat,
    p.lng,
    p.brand_id,
    b.name AS brand_name,
    (p.brand_id IS NULL) AS no_brand,
    parish.pcode AS pcode1,
    parish.name AS parish_name,
    town_boundary.name AS town_name,
    p.parish AS parish_text,
    ((parish.name IS NOT NULL) AND (p.parish IS NOT NULL) AND (places.parish_text_key(regexp_replace(btrim(p.parish), '\s+parish$'::text, ''::text, 'i'::text)) IS DISTINCT FROM places.parish_text_key(parish.name))) AS parish_text_mismatch,
    (p.country IS NULL) AS outside_jamaica,
    (p.pin_state <> 'confirmed'::text) AS pin_unchecked,
        CASE
            WHEN (COALESCE((p.legacy_payload ->> 'dataSource'::text), ''::text) = 'import'::text) THEN 'import'::text
            WHEN (p.origin_app = 'roam_fleet'::text) THEN 'fleet'::text
            WHEN (p.origin_app = 'roam_plug'::text) THEN 'plug'::text
            ELSE 'manual'::text
        END AS source,
    ( SELECT (count(*))::integer AS count
           FROM places.place_facility f
          WHERE (f.place_id = p.id)) AS facility_count,
    ((p.status = 'verified'::text) AND (p.pin_state <> 'confirmed'::text)) AS verified_pin_unchecked,
    (COALESCE((loc.admin_level)::integer, 1) <= 1) AS area_parish_only,
    p.country,
    (p.hidden_at IS NOT NULL) AS hidden
   FROM ((((((places.place p
     LEFT JOIN places.place_type pt ON ((pt.slug = p.place_type)))
     LEFT JOIN places.category c ON ((c.code = pt.category_code)))
     LEFT JOIN places.brand b ON ((b.id = p.brand_id)))
     LEFT JOIN geo.boundaries loc ON ((loc.pcode = p.pcode)))
     LEFT JOIN geo.boundaries town_boundary ON ((town_boundary.pcode =
        CASE
            WHEN (loc.admin_level = 2) THEN loc.pcode
            WHEN (loc.admin_level = 3) THEN loc.parent_pcode
            ELSE NULL::text
        END)))
     LEFT JOIN geo.boundaries parish ON (((parish.admin_level = 1) AND (parish.pcode =
        CASE loc.admin_level
            WHEN 1 THEN loc.pcode
            WHEN 2 THEN loc.parent_pcode
            WHEN 3 THEN town_boundary.parent_pcode
            ELSE NULL::text
        END))));

-- 3. Moving a pin unchecks it, unless the same save says the new spot was checked ------------------------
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
      pin_state = case when p_patch ? 'pin_state' then p_patch->>'pin_state'
        when (p_patch ? 'lat' and (p_patch->>'lat')::double precision is distinct from lat) or (p_patch ? 'lng' and (p_patch->>'lng')::double precision is distinct from lng) then 'unchecked'
        else pin_state end,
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

-- 4. An unchecked pin sets no price. Once it is checked, the prices that waited come out ------------------
create or replace function places.price_engine_publish(p_place_id text, p_grade text)
returns void
language plpgsql
security definer
set search_path = places, public
as $$
declare
  settings places.price_engine_settings%rowtype;
  week date;
  window_start timestamptz;
  published numeric;
  spread numeric;
  n int;
  fleet_n int;
  plug_n int;
  confidence text;
  history_id uuid;
  current_price numeric;
  stale boolean := false;
  fallback_at timestamptz;
  last_seen timestamptz;
begin
  if p_place_id is null or p_grade is null or p_grade = 'unknown' then
    return;
  end if;
  -- A pin nobody checked may be the wrong place: its prices wait until it is.
  if exists (select 1 from places.place where id = p_place_id and status = 'verified' and pin_state <> 'confirmed') then
    return;
  end if;
  select * into settings from places.price_engine_settings where id = 1;
  week := places.latest_petrojam_date();
  if week is null then
    return;
  end if;
  window_start := greatest(week::timestamptz, now() - make_interval(days => settings.window_days));

  with rows as (
    select places.effective_report_price(r.source, r.id, r.price_per_litre) as price, c.weight, r.source
    from places.price_report r
    join places.price_report_check c on c.source = r.source and c.report_id = r.id
    where r.place_id = p_place_id
      and r.grade = p_grade
      and c.status in ('accepted', 'approved')
      and c.weight > 0
      and not ('DUPLICATE' = any (c.reasons))
      and places.price_report_counts(r.source, r.id)
      and r.reported_at >= window_start
  ),
  ordered as (
    select
      price,
      sum(weight) over (order by price) as cum,
      sum(weight) over () as total,
      count(*) over () as row_n,
      count(*) filter (where source = 'fleet') over () as row_fleet,
      count(*) filter (where source = 'plug') over () as row_plug,
      max(price) over () as max_price,
      min(price) over () as min_price
    from rows
  )
  select price, row_n::int, row_fleet::int, row_plug::int,
         case when price > 0 then (max_price - min_price) / price else null end
    into published, n, fleet_n, plug_n, spread
  from ordered
  where cum >= total / 2
  order by price
  limit 1;

  if published is null then
    select places.effective_report_price(r.source, r.id, r.price_per_litre), 1,
           case when r.source = 'fleet' then 1 else 0 end,
           case when r.source = 'plug' then 1 else 0 end,
           0,
           r.reported_at
      into published, n, fleet_n, plug_n, spread, fallback_at
    from places.price_report r
    join places.price_report_check c on c.source = r.source and c.report_id = r.id
    where r.place_id = p_place_id
      and r.grade = p_grade
      and c.status in ('accepted', 'approved')
      and c.weight > 0
      and not ('DUPLICATE' = any (c.reasons))
      and places.price_report_counts(r.source, r.id)
    order by r.reported_at desc
    limit 1;
    if published is not null then
      select max(price_date) into week
      from fuel.petrojam_prices
      where price_date <= fallback_at::date;
    end if;
    if published is null or week is null then
      update places.price_current
      set outdated = true
      where place_id = p_place_id
        and grade = p_grade
        and (
          valid_until < now()
          or (published is null and published_id is not null)
          or (week is not null and petrojam_week is not null and petrojam_week < week)
        );
      perform places.refresh_public_place(p_place_id);
      return;
    end if;
    stale := true;
  end if;

  if n >= 3 and spread is not null and spread <= 0.02 then
    confidence := 'high';
  elsif n >= 2 or fleet_n >= 1 then
    confidence := 'medium';
  else
    confidence := 'low';
  end if;

  select max(r.reported_at)
    into last_seen
  from places.price_report r
  join places.price_report_check c on c.source = r.source and c.report_id = r.id
  where r.place_id = p_place_id
    and r.grade = p_grade
    and c.status in ('accepted', 'approved')
    and c.weight > 0
    and not ('DUPLICATE' = any (coalesce(c.reasons, '{}'::text[])))
      and places.price_report_counts(r.source, r.id)
    and (
      (stale and r.reported_at = fallback_at)
      or (not stale and r.reported_at >= window_start)
    );
  if last_seen is null then
    last_seen := fallback_at;
  end if;

  select price_per_litre into current_price
  from places.price_current
  where place_id = p_place_id and grade = p_grade
  limit 1;

  if current_price is null or round(current_price, 4) is distinct from round(published, 4) then
    insert into places.published_fuel_price (
      place_id, grade, price_per_litre, report_count, fleet_count, plug_count,
      spread_pct, confidence, petrojam_week, window_start, window_end, valid_until,
      last_report_at
    ) values (
      p_place_id, p_grade, published, n, fleet_n, plug_n,
      spread, confidence, week, window_start, now(), (week + 8)::timestamptz,
      last_seen
    )
    returning id into history_id;
  else
    select published_id into history_id
    from places.price_current
    where place_id = p_place_id and grade = p_grade
    limit 1;
  end if;

  perform places.upsert_price_current(
    p_place_id, p_grade, published, confidence, n, fleet_n, plug_n,
    week, (week + 8)::timestamptz, history_id
  );

  update places.price_current
  set last_report_at = last_seen
  where place_id = p_place_id and grade = p_grade;

  if history_id is not null then
    update places.published_fuel_price
    set last_report_at = last_seen
    where id = history_id;
  end if;

  update places.price_reporter rep
  set trust_weight = least(3.0, greatest(0.1, rep.trust_weight + delta.change)),
      accepted = rep.accepted + delta.n,
      updated_at = now()
  from (
    select reporter_key, coalesce(sum(change), 0) as change, count(*)::int as n
    from (
      select r.reporter_key,
        case
          when published = 0 then 0
          when abs(places.effective_report_price(r.source, r.id, r.price_per_litre) - published) / published <= 0.03 then 0.05
          when abs(places.effective_report_price(r.source, r.id, r.price_per_litre) - published) / published > 0.10 then -0.10
          else 0
        end as change
      from places.price_report r
      join places.price_report_check c on c.source = r.source and c.report_id = r.id
      where r.place_id = p_place_id
        and r.grade = p_grade
        and c.status in ('accepted', 'approved')
        and c.trust_applied = false
        and r.reported_at >= window_start
    ) raw
    group by reporter_key
  ) delta
  where rep.reporter_key = delta.reporter_key;

  update places.price_report_check c
  set trust_applied = true
  from places.price_report r
  where c.source = r.source
    and c.report_id = r.id
    and r.place_id = p_place_id
    and r.grade = p_grade
    and c.status in ('accepted', 'approved')
    and c.trust_applied = false
    and r.reported_at >= window_start;

  if stale or week < places.latest_petrojam_date() then
    update places.price_current
    set outdated = true
    where place_id = p_place_id and grade = p_grade;
  end if;
  perform places.refresh_public_place(p_place_id);
end;
$$;
create or replace function places.price_engine_on_verified() returns trigger
language plpgsql security definer set search_path = places, public as $$
declare row record;
begin
  if new.status = 'verified' and old.status is distinct from 'verified' then
    for row in select r.source, r.id, r.grade from places.price_report r join places.price_report_check c on c.source = r.source and c.report_id = r.id where r.place_id = new.id and c.status = 'waiting_place' loop
      perform places.price_engine_check(row.source, row.id);
      perform places.price_engine_publish(new.id, row.grade);
    end loop;
  end if;
  if new.status = 'verified' and new.pin_state = 'confirmed' and old.status = 'verified' and old.pin_state is distinct from 'confirmed' then
    for row in select distinct r.grade from places.price_report r where r.place_id = new.id loop perform places.price_engine_publish(new.id, row.grade); end loop;
  end if;
  return new;
end $$;
drop trigger if exists place_price_engine_verified on places.place;
create trigger place_price_engine_verified after update of status, pin_state on places.place for each row execute function places.price_engine_on_verified();

-- 5. What Roam Plug says ---------------------------------------------------------------------------------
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
    'plus_code', v.plus_code, 'brand', b.name, 'logo', b.logo_url,
    'at', (select jsonb_build_object('id', h.id, 'name', h.name, 'type', h.place_type) from places.place_link l join places.public_place h on h.id = l.host_id where l.child_id = v.id and l.state = 'confirmed'),
    'here', coalesce((select jsonb_agg(distinct c.place_type) from places.place_link l join places.public_place c on c.id = l.child_id where l.host_id = v.id and l.state = 'confirmed'), '[]'))
  from places.place p left join places.brand b on b.id = p.brand_id and b.slug <> 'independent' where p.id = v.id;
$function$;
create or replace function places.plug_search(p_country text, p_words text, p_lat double precision, p_lng double precision, p_limit integer default 5) returns jsonb
language sql stable security definer set search_path = '' as $$
  with w as (select lower(btrim(p_words)) as q),
  found as (
    select v as place, (strpos(lower(v.name), w.q) <> 1) as later,
      case when p_lat is null or p_lng is null then null else public.st_distance(v.geog, public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography) end as metres, v.name, v.id
    from places.public_place v join places.place p on p.id = v.id cross join w
    where p.country = p_country and length(w.q) >= 2
      and (p.name ilike '%' || replace(replace(replace(w.q, '\', '\\'), '%', '\%'), '_', '\_') || '%'
        -- "X3W6+H7", "77CXX3W6+H7J" or "X3W6+H7 Spanish Town": the code, short or whole.
        or (w.q ~ '^[23456789cfghjmpqrvwx]{4,8}\+[23456789cfghjmpqrvwx]{2,3}(\s|,|$)' and v.plus_code like '%' || upper(substring(w.q from '^\S*\+[23456789cfghjmpqrvwx]{2,3}')) || '%'))
    order by 2, 3 nulls last, 4, 5 limit least(greatest(p_limit, 1), 20)
  )
  select coalesce(jsonb_agg(places.plug_row(place) order by later, metres nulls last, name, id), '[]'::jsonb) from found;
$$;

-- 6. "I'm here": a phone's own spot at a place, with its plus code ---------------------------------------
alter table places.place_evidence add column if not exists at_place boolean not null default false;
alter table places.place_evidence add column if not exists plus_code text;
comment on column places.place_evidence.at_place is 'Where the phone itself was, standing at the place. Otherwise it is where somebody put the pin.';
create index if not exists place_evidence_at_place on places.place_evidence (place_id) where at_place;

create or replace function places.capture_place(p_id text, p_user_hash text, p_lat double precision, p_lng double precision, p_accuracy numeric, p_trusted boolean, p_actor text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p places.place; here public.geography := public.st_setsrid(public.st_makepoint(p_lng, p_lat), 4326)::public.geography;
  metres double precision; code text := places.encode_plus_code(p_lat, p_lng); said int; ask places.place_change_proposal;
begin
  -- A fleet's own driver counts like Roam's staff.
  p_trusted := coalesce(p_trusted, false) or exists (select 1 from fleet.drivers d where p_actor in (d.id::text, d.user_id::text) and d.organization_id is not null and lower(coalesce(d.status, 'active')) = 'active');
  select * into p from places.place where id = p_id for update;
  if p.id is null or not exists (select 1 from places.public_place where id = p_id) then raise exception using errcode = 'PT404', message = 'We couldn''t find that'; end if;
  metres := public.st_distance(p.geog, here);
  if metres > 2000 then raise exception using errcode = 'PT409', message = 'You''re too far from it'; end if;
  -- One spot for each person. The newest is kept, unless the phone knew better last time.
  if p_accuracy > 20 and exists (select 1 from places.place_evidence where place_id = p_id and user_hash = p_user_hash and at_place and accuracy_m <= 20) then return jsonb_build_object('ok', true, 'plus_code', code); end if;
  delete from places.place_evidence where place_id = p_id and user_hash = p_user_hash and at_place;
  insert into places.place_evidence (place_id, user_hash, origin_app, lat, lng, accuracy_m, at_place, plus_code, note)
    values (p_id, p_user_hash, 'roam_plug', p_lat, p_lng, p_accuracy, true, code, 'Someone stood here');
  if p_accuracy > 20 then return jsonb_build_object('ok', true, 'plus_code', code); end if;

  if metres <= 25 then
    -- Money and routes depend on these: only staff check them.
    if p.pin_state <> 'confirmed' and p.origin_app is distinct from 'plug_partners' and p.place_type not in ('gas_station', 'toll_plaza', 'taxi_stand', 'bus_stop', 'bus_terminal', 'transport_centre') then
      select count(distinct e.user_hash) into said from places.place_evidence e
        where e.place_id = p_id and e.at_place and e.accuracy_m <= 20 and public.st_dwithin(p.geog, public.st_setsrid(public.st_makepoint(e.lng, e.lat), 4326)::public.geography, 25);
      if p_trusted or said >= 2 then
        perform set_config('app.actor', case when p_trusted then coalesce(p_actor, '') else '' end, true);
        perform set_config('app.reason', case when p_trusted then 'Checked by someone from Roam who was there' else 'Two people were there' end, true);
        update places.place set pin_state = 'confirmed', updated_at = now() where id = p_id;
      end if;
    end if;
    return jsonb_build_object('ok', true, 'plus_code', code);
  end if;

  -- Somewhere else: staff look at it. A pin somebody checked needs two people who agree.
  if p.origin_app is distinct from 'plug_partners' then
    select count(distinct e.user_hash) into said from places.place_evidence e
      where e.place_id = p_id and e.at_place and e.accuracy_m <= 20 and public.st_dwithin(here, public.st_setsrid(public.st_makepoint(e.lng, e.lat), 4326)::public.geography, 20);
    if (p.pin_state <> 'confirmed' or p_trusted or said >= 2) and not exists (select 1 from places.place_change_proposal c where c.place_id = p_id and c.kind = 'move' and c.status = 'rejected'
        and public.st_dwithin(here, public.st_setsrid(public.st_makepoint((c.payload ->> 'lng')::double precision, (c.payload ->> 'lat')::double precision), 4326)::public.geography, 20)) then
      select * into ask from places.place_change_proposal where place_id = p_id and kind = 'move' and status = 'pending' for update;
      if ask.id is null then
        insert into places.place_change_proposal (place_id, kind, payload, distinct_users, best_accuracy_m) values (p_id, 'move', jsonb_build_object('lat', p_lat, 'lng', p_lng, 'plus_code', code, 'distance_m', round(metres)), said, p_accuracy);
      elsif said >= ask.distinct_users then
        update places.place_change_proposal set payload = jsonb_build_object('lat', p_lat, 'lng', p_lng, 'plus_code', code, 'distance_m', round(metres)), distinct_users = said, best_accuracy_m = p_accuracy where id = ask.id;
      end if;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'plus_code', code);
end $$;

-- 7. Two people say it isn't there: off the map until staff decide ----------------------------------------
/* Counts again whenever a report is sent, taken back or decided. A shop is kept by its store, and a gas station by staff. */
create or replace function places.count_not_here(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare p places.place; people int;
begin
  select * into p from places.place where id = p_id for update;
  if p.id is null or p.origin_app is not distinct from 'plug_partners' or p.place_type = 'gas_station' then return; end if;
  -- Someone staff already answered can't say it again and count.
  select count(distinct r.user_id) into people from explorer.place_report r where r.place_id = p_id and r.what = 'not_here' and r.status = 'pending'
    and not exists (select 1 from explorer.place_report o where o.place_id = p_id and o.user_id = r.user_id and o.what = 'not_here' and o.status = 'not_used');
  if people >= 2 and p.hidden_at is null then
    update places.place set hidden_at = now(), hidden_why = 'reports' where id = p_id;
  elsif people < 2 and p.hidden_why = 'reports' then
    update places.place set hidden_at = null, hidden_why = null where id = p_id;
  else return;
  end if;
  perform places.refresh_public_place(p_id);
end $$;
create or replace function places.not_here_said() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform places.count_not_here(coalesce(new.place_id, old.place_id));
  return null;
end $$;
drop trigger if exists place_report_new on explorer.place_report;
create trigger place_report_new after insert or update of status on explorer.place_report for each row when (new.what = 'not_here') execute function places.not_here_said();
drop trigger if exists place_report_gone on explorer.place_report;
create trigger place_report_gone after delete on explorer.place_report for each row when (old.what = 'not_here') execute function places.not_here_said();

/* Staff take one off, or put it back. */
create or replace function places.hide_place(p_id text, p_hide boolean, p_actor text) returns void
language plpgsql security definer set search_path = '' as $$
declare p places.place;
begin
  select * into p from places.place where id = p_id for update;
  if p.id is null then raise exception 'Place not found'; end if;
  if p.origin_app is not distinct from 'plug_partners' then raise exception using errcode = 'PT409', message = 'This shop is kept in Roam Plug Partners. Change it there.'; end if;
  perform set_config('app.actor', coalesce(p_actor, ''), true);
  perform set_config('app.reason', case when p_hide then 'Hidden from Roam Plug' else 'Shown on Roam Plug again' end, true);
  if not p_hide then
    update explorer.place_report set status = 'not_used', reason = 'We checked, it''s there', decided_at = now() where place_id = p_id and what = 'not_here' and status = 'pending';
  end if;
  update places.place set hidden_at = case when p_hide then coalesce(hidden_at, now()) end, hidden_why = case when p_hide then 'staff' end, updated_at = now() where id = p_id;
  perform places.refresh_public_place(p_id);
end $$;
create or replace function places.desk_place_reports(p_country text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('place', p.id, 'name', p.name, 'type', p.place_type, 'area', p.parish, 'phone', p.phone, 'hidden', p.hidden_at is not null, 'last_at', g.last_at, 'people', g.people, 'said', g.said) order by g.people desc, g.first_at, p.id), '[]'::jsonb)
  from (select place_id, count(distinct user_id) as people, min(created_at) as first_at, max(created_at) as last_at,
      jsonb_agg(jsonb_build_object('what', what, 'grade', grade, 'price', price, 'note', note, 'at', created_at) order by created_at desc) as said
    from explorer.place_report where status = 'pending' group by place_id) g join places.place p on p.id = g.place_id where p.country = p_country;
$$;

/* Staff answer what people said about a place, all in one step: 'used', 'not_used', or 'gone' (it is closed). p_only = just that kind of report. Gives back who to tell. */
create or replace function places.decide_place_reports(p_id text, p_said text, p_only text, p_until timestamptz, p_reason text, p_actor text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p places.place; users jsonb;
begin
  if p_said is null or p_said not in ('used', 'not_used', 'gone') then raise exception 'Unknown answer'; end if;
  select * into p from places.place where id = p_id;
  -- Nobody puts a stand in a centre while it is being closed.
  if p_said = 'gone' and p.place_type = 'transport_centre' then perform pg_advisory_xact_lock(hashtextextended('places.centres.' || p.country, 0)); end if;
  perform 1 from places.place where id = p_id for update;
  with done as (
    update explorer.place_report set status = case when p_said = 'not_used' then 'not_used' else 'used' end, reason = case when p_said = 'not_used' then p_reason end, decided_at = now()
    where place_id = p_id and status = 'pending' and (p_only is null or what = p_only) and (p_until is null or created_at <= p_until) returning user_id)
  select jsonb_agg(distinct user_id) into users from done;
  if users is null then raise exception using errcode = 'PT409', message = 'Someone already decided this one'; end if;
  if p_said = 'gone' then
    if exists (select 1 from places.stand_centre where centre_id = p_id) then raise exception using errcode = 'PT409', message = 'There are taxi stands here. Move them first'; end if;
    delete from places.centre where place_id = p_id;
    perform places.save_register_update(p_id, '{"status": "closed"}', null, p_actor, 'It isn''t there any more');
    perform places.refresh_public_place(p_id);
  end if;
  return users;
end $$;

-- 8. A gas station is live only once it is checked, also when it was something else before ----------------
create or replace function places.fuel_needs_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  raise exception using errcode = 'PT409', message = 'A gas station needs a checked pin. Mark it as checked first';
end $$;
drop trigger if exists place_fuel_needs_check on places.place;
create trigger place_fuel_needs_check before update of place_type on places.place
  for each row when (new.status = 'verified' and new.place_type = 'gas_station' and old.place_type is distinct from 'gas_station' and new.pin_state is distinct from 'confirmed') execute function places.fuel_needs_check();

-- 9. What was added at a place goes live with it: an ATM at a market --------------------------------------
alter table places.place_link add column if not exists with_host boolean not null default false;
comment on column places.place_link.with_host is 'Added on the form of the place it is at, so it goes on Roam Plug when that place does.';
/* One that isn't ready (no bank, or a copy) waits, as it would on its own. One that was live before is left alone. */
create or replace function places.show_added(p_host text, p_actor text) returns void
language plpgsql security definer set search_path = '' as $$
declare c record; v_actor text := coalesce(current_setting('app.actor', true), ''); v_reason text := coalesce(current_setting('app.reason', true), '');
begin
  for c in select p.id from places.place_link l join places.place p on p.id = l.child_id join places.place_type t on t.slug = p.place_type
      where l.host_id = p_host and l.state = 'confirmed' and l.with_host and p.status = 'pending' and p.verified_at is null and p.place_type <> 'gas_station'
        and p.country is not null and nullif(btrim(p.name), '') is not null and (p.brand_id is not null or not t.needs_brand)
        and not exists (select 1 from places.same_place(p.lat, p.lng, p.place_type, p.brand_id, p.id)) order by p.id loop
    perform places.save_register_update(c.id, jsonb_build_object('status', 'verified', 'verified_at', now(), 'verified_by', case when p_actor ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p_actor end), null, p_actor, 'Shown on Roam Plug');
    perform places.refresh_public_place(c.id);
  end loop;
  perform set_config('app.actor', v_actor, true);
  perform set_config('app.reason', v_reason, true);
end $$;
create or replace function places.host_shown() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform places.show_added(new.id, current_setting('app.actor', true));
  return null;
end $$;
drop trigger if exists place_host_shown on places.place;
create trigger place_host_shown after update of status on places.place
  for each row when (new.status = 'verified' and old.status is distinct from 'verified') execute function places.host_shown();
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
  if found then
    perform places.save_link(v_id, h.id, p_actor);
    update places.place_link set with_host = true where child_id = v_id and state = 'confirmed';
  end if;
  delete from places.place_facility f using places.facility_type k where f.place_id = h.id and k.slug = f.facility_type and k.own_type = t.slug;
  if h.status = 'verified' then perform places.show_added(h.id, p_actor); end if;
  return v_id;
end $$;

-- 10. A bus stop that is hidden is still that stop: it is never asked for, or made, a second time ----------
create or replace function places.bus_look(p_source text) returns table (id uuid, key text, name text, area text, lat double precision, lng double precision, place_id text, own boolean, alone boolean, skipped_at timestamptz, said_by uuid, said_at timestamptz, updated_at timestamptz,
  checked boolean, town text, buses integer, first boolean, live boolean, doubt text[]) language sql stable security definer set search_path = public as $$
  with src as (select * from places.bus_source where id = p_source),
  used as (select rs.stop_id, count(distinct r.id)::integer as buses, bool_or(rs.now and r.state = 'published') as live,
      bool_or(exists (select 1 from places.bus_route_stop f join places.bus_stop fs on fs.id = f.stop_id where f.route_id = r.id and fs.key = (select first_stop from src))) as first
    from (select route_id, stop_id, true as now from places.bus_route_stop union all select i.route_id, x.id::uuid, false from places.bus_item i cross join jsonb_array_elements_text(i.new -> 'stops') x (id) where i.source = p_source and i.what = 'stops' and i.state = 'waiting') rs join places.bus_route r on r.id = rs.route_id where r.source = p_source and r.state <> 'taken_down' group by rs.stop_id),
  s as (select b.*, u.buses, u.live, u.first, p.id is not null as checked, p.pcode,
      case when b.lat is not null and geo.country_at(b.lat, b.lng) = (select country from src) then public.st_setsrid(public.st_makepoint(b.lng, b.lat), 4326)::public.geography end as at
    from places.bus_stop b join used u on u.stop_id = b.id left join places.place p on p.id = b.place_id and p.status = 'verified' and p.pin_state <> 'offset' where b.source = p_source),
  t as (select s.*, case when s.checked then s.pcode when s.at is not null then geo.town_at(s.lat, s.lng) end as town_in from s)
  select t.id, t.key, t.name, t.area, t.lat, t.lng, t.place_id, t.own, t.alone, t.skipped_at, t.said_by, t.said_at, t.updated_at, t.checked, t.town_in, t.buses, t.first, t.live,
    case when t.checked then '{}'::text[] when t.at is null then array['no_pin'] else array_remove(array[
      case when t.town_in is null then 'no_town' end,
      case when t.area is not null and exists (select 1 from geo.boundaries a where a.pcode = places.parish_pcode(t.lat, t.lng) and places.parish_text_key(a.name) <> places.parish_text_key(t.area)
        and not (places.parish_text_key(a.name) in ('kingston', 'saint andrew') and places.parish_text_key(t.area) in ('kingston', 'saint andrew'))) then 'area' end, -- one city, two parishes
      case when exists (select 1 from s o where o.id <> t.id and o.at is not null and not o.checked and public.st_dwithin(o.at, t.at, 50)) then 'shared' end,
      case when (select not (public.st_dwithin(n.at, t.at, 1500) or n.inside) from (select public.st_setsrid(public.st_makepoint(b.center_lng, b.center_lat), 4326)::public.geography as at, coalesce(public.st_covers(bv.geom, t.at::public.geometry), false) as inside, b.name
            from geo.boundaries b left join geo.boundary_versions bv on bv.id = b.current_version_id
            where b.admin_level in (3, 4) and b.status = 'active' and b.center_lat is not null and b.center_lng is not null and left(b.pcode, 2) = (select country from src) and starts_with(lower(t.name) || ' ', lower(b.name) || ' ')) n order by length(n.name) desc, n.inside desc, public.st_distance(n.at, t.at) limit 1)
        or (select min(public.st_distance(p.geog, t.at)) > 1500 from places.public_place v join places.place p on p.id = v.id where p.country = (select country from src) and lower(btrim(p.name)) = lower(btrim(t.name))) then 'named' end,
      case when exists (select 1 from places.public_place v join places.place p on p.id = v.id where p.place_type in ('bus_stop', 'bus_terminal') and public.st_dwithin(p.geog, t.at, case when lower(btrim(p.name)) = lower(btrim(t.name)) then 1500 else 50 end)) then 'ours' end], null) end
  from t;
$$;
create or replace function places.bus_right(p_source text, p_right jsonb, p_wrong uuid[], p_actor uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_n integer := 0; k record; b places.bus_stop; v_changed constant text := 'These changed. Look again';
begin
  perform pg_advisory_xact_lock(hashtextextended('places.bus.' || p_source, 0));
  if jsonb_array_length(p_right) > 10 then raise exception using errcode = 'PT400', message = 'Ten at a time'; end if;
  if exists (select 1 from jsonb_array_elements(p_right) x where (x ->> 'id')::uuid = any (p_wrong)) then raise exception using errcode = 'PT400', message = v_changed; end if;
  for k in select l.*, x.seen from (select (e ->> 'id')::uuid as id, (e ->> 'seen')::timestamptz as seen from jsonb_array_elements(p_right) e) x left join places.bus_look(p_source) l on l.id = x.id loop
    if k.id is null or k.updated_at <> k.seen or k.checked or k.alone or cardinality(k.doubt) > 0 then raise exception using errcode = 'PT409', message = v_changed; end if;
    select * into b from places.bus_stop where id = k.id for update;
    update places.bus_stop set place_id = places.bus_place(b, b.lat, b.lng, k.town, p_actor), own = true, known_lat = b.lat, known_lng = b.lng, skipped_at = null, said_by = p_actor, said_at = now(), updated_at = clock_timestamp() where id = b.id;
    v_n := v_n + 1;
  end loop;
  update places.bus_stop set alone = true, updated_at = clock_timestamp() where source = p_source and id = any (p_wrong) and not exists (select 1 from places.place v where v.id = place_id and v.status = 'verified' and v.pin_state <> 'offset');
  return jsonb_build_object('saved', v_n);
end $$;
create or replace function places.bus_save(p_source text, p_stop uuid, p_seen timestamptz, p_say jsonb, p_actor uuid, p_owner boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare b places.bus_stop; v_to text; v_own boolean := false; v_lat double precision := (p_say ->> 'lat')::double precision; v_lng double precision := (p_say ->> 'lng')::double precision; v_town text := p_say ->> 'town'; v_country text; v_mine boolean; v_was jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('places.bus.' || p_source, 0));
  select * into b from places.bus_stop where id = p_stop and source = p_source for update;
  if b.id is null then raise exception using errcode = 'PT404', message = 'That stop is gone'; end if;
  if b.updated_at <> p_seen then raise exception using errcode = 'PT409', message = 'These changed. Look again'; end if;
  if not p_owner and exists (select 1 from places.bus_route_stop x join places.bus_route r on r.id = x.route_id and r.state = 'published' join places.bus_stop o on o.id = x.stop_id where o.id = b.id or o.place_id = b.place_id) then
    -- Tried as the owner and put back, so what waits is something that works.
    begin
      perform places.bus_save(p_source, p_stop, p_seen, p_say, p_actor, true); raise exception using errcode = 'PTBUS';
    exception when sqlstate 'PTBUS' then null; end;
    select jsonb_build_object('place', b.place_id, 'lat', p.lat, 'lng', p.lng) into v_was from places.place p where p.id = b.place_id;
    perform places.bus_offer(b.source, 'asked', b.id::text, null, b.id, coalesce(v_was, '{}'), p_say, p_actor);
    return jsonb_build_object('asked', true);
  end if;
  -- Its own place, still on the map.
  v_mine := b.own and exists (select 1 from places.place where id = b.place_id and status = 'verified' and pin_state <> 'offset');
  if p_say ? 'place' or p_say ? 'same' then
    if p_say ? 'same' then select o.place_id into v_to from places.bus_stop o join places.public_place v on v.id = o.place_id where o.id = (p_say ->> 'same')::uuid and o.source = b.source and o.id <> b.id;
    else select p.id into v_to from places.place p join places.public_place v on v.id = p.id where p.id = p_say ->> 'place' and p.place_type in ('bus_stop', 'bus_terminal') and p.country = (select country from places.bus_source where id = b.source); end if;
    if v_to is null then raise exception using errcode = 'PT409', message = 'That place is gone. Choose again'; end if;
    -- The one it had is joined to the new one, and every stop and route on it goes along.
    if v_mine and v_to <> b.place_id then perform set_config('places.bus_move', '1', true); update places.place set status = 'duplicate', duplicate_of = v_to where id = b.place_id; perform set_config('places.bus_move', '', true); perform places.refresh_public_place(b.place_id);
    elsif v_mine then v_own := true; end if;
  else
    if v_lat is null or v_lng is null then raise exception using errcode = 'PT400', message = 'Put the pin where the stop is'; end if;
    v_own := true;
    if v_mine then
      if geo.plug_town(v_town) is null or left(v_town, 2) <> (select country from places.bus_source where id = b.source) then raise exception using errcode = 'PT400', message = 'Choose the town this stop is in'; end if;
      perform set_config('places.bus_move', '1', true);
      update places.place set lat = v_lat, lng = v_lng, pcode = v_town, pin_state = 'confirmed', verified_at = now(), verified_by = p_actor where id = b.place_id returning country into v_country;
      if v_country is distinct from (select country from places.bus_source where id = b.source) then raise exception using errcode = 'PT400', message = 'That pin is outside the country'; end if;
      perform set_config('places.bus_move', '', true);
      perform places.refresh_public_place(b.place_id); v_to := b.place_id;
    else v_to := places.bus_place(b, v_lat, v_lng, v_town, p_actor); end if;
  end if;
  update places.bus_stop set place_id = v_to, own = v_own, known_lat = lat, known_lng = lng, alone = false, skipped_at = null, said_by = p_actor, said_at = now(), updated_at = clock_timestamp() where id = b.id;
  -- Said now, so whatever was waiting about where it is has its answer.
  delete from places.bus_item where source = b.source and stop_id = b.id;
  return jsonb_build_object('place', v_to);
end $$;

-- 11. The places already here get their code --------------------------------------------------------------
select set_config('app.reason', 'Plus code filled in', true);
update places.place set plus_code = null where lat is not null and lng is not null and plus_code is distinct from places.encode_plus_code(lat, lng);
update places.public_place v set plus_code = p.plus_code from places.place p where p.id = v.id and v.plus_code is distinct from p.plus_code;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places'
    and p.proname in ('set_plus_code', 'capture_place', 'count_not_here', 'not_here_said', 'hide_place', 'price_engine_on_verified', 'decide_place_reports', 'fuel_needs_check', 'show_added', 'host_shown', 'add_here', 'bus_look', 'bus_right', 'bus_save') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
