-- Borders for the small communities (level 4), docs/plans/small-community-borders.md.
-- They are only a picture for Roam Plug, so they live in their own table. geo.boundaries.current_version_id stays empty
-- for level 4, and nothing here touches an uploaded map file, a border, a draft or the publish history that is already there.
-- Undo: put geo.town_border, geo.search_areas, geo.save_import_drafts and places.places_overview back as they were in
-- 20261228225213, 20261227201443, 20261030000526 and 20261225002051; drop trigger no_small_community on geo.boundary_versions;
-- drop the functions below, then geo.small_border_log and geo.small_border.

-- 1. The borders and who changed them ---------------------------------------------------------------------------------
create table geo.small_border (
  id uuid primary key default gen_random_uuid(),
  pcode text not null references geo.boundaries (pcode),
  version integer not null check (version > 0),
  geom public.geometry(MultiPolygon, 4326) not null,
  geom_display public.geometry(MultiPolygon, 4326) not null,
  area_sqkm numeric not null,
  source text not null default 'manual',
  notes text,
  status text not null default 'draft' check (status in ('draft', 'published', 'retired', 'removed', 'discarded')),
  checks jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_at timestamptz not null default now(),
  -- When it last went live.
  live_at timestamptz,
  unique (pcode, version)
);
comment on table geo.small_border is 'Borders of the small communities (level 4). Only a picture: never used to decide which area a place, stop, fare or delivery is in.';
create unique index small_border_one_live on geo.small_border (pcode) where status = 'published';
create index small_border_drafts on geo.small_border (created_at desc) where status = 'draft';

create table geo.small_border_log (
  id bigint generated always as identity primary key,
  pcode text not null references geo.boundaries (pcode),
  version_id uuid not null references geo.small_border (id),
  action text not null check (action in ('published', 'restored', 'removed')),
  actor_id uuid,
  at timestamptz not null default now()
);
create index small_border_log_pcode on geo.small_border_log (pcode, at desc);
create index small_border_log_version on geo.small_border_log (version_id);

alter table geo.small_border enable row level security;
alter table geo.small_border_log enable row level security;
revoke all on geo.small_border, geo.small_border_log from public, anon, authenticated;
grant select on geo.small_border, geo.small_border_log to service_role;

-- 2. Save, throw away, publish, remove --------------------------------------------------------------------------------
create function geo.save_small_border(p_pcode text, p_geojson jsonb, p_notes text, p_actor uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_place geo.boundaries;
  g public.geometry;
  v_box geo.country;
  v_area double precision;
  v_live public.geometry;
  v_parent public.geometry;
  v_parent_name text;
  v_outside numeric := 0;
  v_overlap numeric := 0;
  v_overlap_name text;
  v_points integer;
  v_away integer := 0;
  v_warnings text[] := '{}';
  v_id uuid;
begin
  -- One change at a time for each place.
  select * into v_place from geo.boundaries where pcode = p_pcode and admin_level = 4 and status = 'active' for update;
  if not found then raise exception 'place_not_found'; end if;

  begin
    g := public.st_force2d(public.st_setsrid(public.st_geomfromgeojson(p_geojson::text), 4326));
  exception when others then
    raise exception 'invalid_shape';
  end;
  if g is null or public.geometrytype(g) not in ('POLYGON', 'MULTIPOLYGON') or public.st_isempty(g) or not public.st_isvalid(g) then raise exception 'invalid_shape'; end if;
  g := public.st_multi(g);
  v_area := public.st_area(g::public.geography);
  if v_area < 1 then raise exception 'invalid_shape'; end if;
  v_points := public.st_npoints(g);
  if v_points > 50000 then raise exception 'too_many_points'; end if;
  select * into v_box from geo.country where code = left(p_pcode, 2);
  if not found or public.st_xmin(g) < v_box.min_lng or public.st_xmax(g) > v_box.max_lng or public.st_ymin(g) < v_box.min_lat or public.st_ymax(g) > v_box.max_lat then
    raise exception 'outside_country';
  end if;

  select public.st_makevalid(v.geom), p.name into v_parent, v_parent_name
  from geo.boundaries p left join geo.boundary_versions v on v.id = p.current_version_id where p.pcode = v_place.parent_pcode;
  if v_parent is not null then
    v_outside := round((public.st_area(public.st_difference(g, v_parent)::public.geography) / v_area * 100)::numeric, 1);
    if v_outside > 2 then v_warnings := array_append(v_warnings, 'outside_parent'); end if;
  end if;

  -- Any other small community, in the same area or the next one. Measured against the smaller of the two, so a big shape over a tiny one still counts.
  select round((public.st_area(public.st_intersection(g, s.geom)::public.geography) / least(v_area, public.st_area(s.geom::public.geography)) * 100)::numeric, 1), b.name
  into v_overlap, v_overlap_name
  from geo.small_border s join geo.boundaries b on b.pcode = s.pcode and b.status = 'active'
  where s.status = 'published' and s.pcode <> p_pcode and s.geom operator(public.&&) g
  order by 1 desc, b.name limit 1;
  v_overlap := coalesce(v_overlap, 0);
  if v_overlap > 1 then v_warnings := array_append(v_warnings, 'sibling_overlap'); end if;
  if v_points > 8000 then v_warnings := array_append(v_warnings, 'too_many_points'); end if;

  if v_place.center_lat is not null and v_place.center_lng is not null then
    v_away := ceil(public.st_distance(g::public.geography, public.st_setsrid(public.st_makepoint(v_place.center_lng, v_place.center_lat), 4326)::public.geography));
    if v_away > 0 then v_warnings := array_append(v_warnings, 'away_from_point'); end if;
  end if;

  select s.geom into v_live from geo.small_border s where s.pcode = p_pcode and s.status = 'published';

  insert into geo.small_border (pcode, version, geom, geom_display, area_sqkm, notes, checks, created_by)
  values (p_pcode, (select coalesce(max(version), 0) + 1 from geo.small_border where pcode = p_pcode), g,
    -- About 2 metres: these are small, so the 15 metres used for towns would change their shape.
    public.st_multi(public.st_collectionextract(public.st_makevalid(public.st_simplifypreservetopology(g, 0.00002)), 3)),
    round((v_area / 1000000)::numeric, 4), left(p_notes, 300),
    jsonb_build_object('valid', true, 'outside_parent_pct', v_outside, 'outside_parent_name', v_parent_name, 'overlap_pct', v_overlap, 'overlap_with', v_overlap_name,
      'away_from_point_m', v_away, 'vertex_count', v_points, 'warnings', to_jsonb(v_warnings),
      'area_change_pct', case when v_live is not null then round((public.st_area(public.st_symdifference(v_live, g)::public.geography) / public.st_area(v_live::public.geography) * 100)::numeric, 1) end),
    p_actor)
  returning id into v_id;
  return v_id;
end $$;

create function geo.discard_small_border(p_pcode text, p_version_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  -- The same lock as publishing, so a draft can't be thrown away while it goes live.
  perform 1 from geo.boundaries where pcode = p_pcode and admin_level = 4 for update;
  select status into v_status from geo.small_border where id = p_version_id and pcode = p_pcode for update;
  if v_status is null then raise exception 'version_not_found'; end if;
  if v_status <> 'draft' then raise exception 'not_a_draft'; end if;
  update geo.small_border set status = 'discarded' where id = p_version_id;
end $$;

-- Puts a draft live, or brings back an old or removed one. p_accept: the person ticked every warning.
create function geo.publish_small_border(p_pcode text, p_version_id uuid, p_accept boolean, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v geo.small_border;
begin
  perform 1 from geo.boundaries where pcode = p_pcode and admin_level = 4 and status = 'active' for update;
  if not found then raise exception 'place_not_found'; end if;
  select * into v from geo.small_border where id = p_version_id and pcode = p_pcode;
  if not found or v.status = 'discarded' then raise exception 'version_not_found'; end if;
  if v.status = 'published' then return jsonb_build_object('ok', true, 'unchanged', true); end if;
  if jsonb_array_length(coalesce(v.checks -> 'warnings', '[]'::jsonb)) > 0 and p_accept is distinct from true then raise exception 'warnings_not_accepted'; end if;
  update geo.small_border set status = 'retired' where pcode = p_pcode and status = 'published';
  update geo.small_border set status = 'published', live_at = now() where id = p_version_id;
  insert into geo.small_border_log (pcode, version_id, action, actor_id) values (p_pcode, p_version_id, case when v.status = 'draft' then 'published' else 'restored' end, p_actor);
  return jsonb_build_object('ok', true, 'unchanged', false);
end $$;

-- Back to the circle. The border is kept and can be brought back. p_version_id: the one the person was looking at.
create function geo.remove_small_border(p_pcode text, p_version_id uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from geo.boundaries where pcode = p_pcode and admin_level = 4 for update;
  update geo.small_border set status = 'removed' where id = p_version_id and pcode = p_pcode and status = 'published';
  if not found then raise exception 'not_live'; end if;
  insert into geo.small_border_log (pcode, version_id, action, actor_id) values (p_pcode, p_version_id, 'removed', p_actor);
end $$;

-- 3. What Dominion reads ----------------------------------------------------------------------------------------------
-- The live border's facts. Null when there is none.
create function geo.small_live(p_pcode text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'area_sqkm', s.area_sqkm, 'vertex_count', public.st_npoints(s.geom), 'version', s.version, 'source', s.source, 'status', s.status, 'created_at', s.created_at)
  from geo.small_border s where s.pcode = p_pcode and s.status = 'published';
$$;

create function geo.small_shape(p_pcode text, p_version_id uuid) returns jsonb language sql stable security definer set search_path = 'geo', 'delivery', 'public' as $$
  select jsonb_build_object('pcode', s.pcode, 'version_id', s.id, 'version', s.version, 'status', s.status, 'vertex_count', st_npoints(s.geom),
    'rings', delivery.display_rings_json(s.geom_display), 'parts', delivery.geom_to_coverage_parts(s.geom))
  from geo.small_border s where s.id = p_version_id and s.pcode = p_pcode;
$$;

-- Live small borders inside a box: the guide lines in the editor.
create function geo.small_shapes(p_bbox double precision[]) returns jsonb language sql stable security definer set search_path = 'geo', 'delivery', 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object('pcode', b.pcode, 'admin_level', b.admin_level, 'parent_pcode', b.parent_pcode, 'name', b.name, 'slug', b.slug,
    'center_lat', b.center_lat, 'center_lng', b.center_lng, 'rings', delivery.display_rings_json(s.geom_display)) order by b.name, b.pcode), '[]'::jsonb)
  from geo.small_border s join geo.boundaries b on b.pcode = s.pcode
  where s.status = 'published' and b.status = 'active' and (cardinality(p_bbox) is distinct from 4 or st_intersects(s.geom, st_makeenvelope(p_bbox[1], p_bbox[2], p_bbox[3], p_bbox[4], 4326)));
$$;

-- The list, with the same columns as geo.list_boundaries_admin.
create function geo.list_small_communities() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('pcode', b.pcode, 'admin_level', b.admin_level, 'parent_pcode', b.parent_pcode, 'name', b.name,
    'parent_name', concat_ws(' › ', area.name, parish.name), 'parish_pcode', parish.pcode, 'town_pcode', null,
    'area_sqkm', s.area_sqkm, 'vertex_count', coalesce(public.st_npoints(s.geom), 0), 'children', 0, 'version', s.version, 'published_at', s.live_at,
    'has_draft', exists (select 1 from geo.small_border d where d.pcode = b.pcode and d.status = 'draft'),
    'same_name_count', (select count(*) from geo.boundaries o where o.admin_level = 4 and o.status = 'active' and lower(o.name) = lower(b.name))) order by b.name, b.pcode), '[]'::jsonb)
  from geo.boundaries b
  left join geo.boundaries area on area.pcode = b.parent_pcode
  left join geo.boundaries parish on parish.pcode = geo.first_area(b.pcode)
  left join geo.small_border s on s.pcode = b.pcode and s.status = 'published'
  where b.admin_level = 4 and b.status = 'active';
$$;

create function geo.small_summary() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'total', (select count(*) from geo.boundaries where admin_level = 4 and status = 'active'),
    'with_border', (select count(*) from geo.small_border s join geo.boundaries b on b.pcode = s.pcode and b.status = 'active' where s.status = 'published'),
    'draft_list', (select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at desc), '[]'::jsonb) from (
      select distinct on (b.pcode) b.pcode, b.name, b.admin_level, s.version, s.created_at
      from geo.small_border s join geo.boundaries b on b.pcode = s.pcode and b.status = 'active' where s.status = 'draft' order by b.pcode, s.version desc) d),
    'recent', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc), '[]'::jsonb) from (
      select b.pcode, b.name, b.admin_level, s.version, s.source, l.at as created_at, l.actor_id, l.action
      from geo.small_border_log l join geo.boundaries b on b.pcode = l.pcode join geo.small_border s on s.id = l.version_id order by l.at desc, l.id desc limit 5) r));
$$;

-- 4. What Roam Plug reads: a small community's own border, and every other place's border as before ---------------------
create or replace function geo.town_border(p_pcode text) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.st_asgeojson(coalesce(s.geom_display, v.geom_display, v.geom), 5)::jsonb
  from geo.boundaries b
  left join geo.small_border s on b.admin_level = 4 and s.pcode = b.pcode and s.status = 'published'
  left join geo.boundary_versions v on b.admin_level < 4 and v.id = b.current_version_id
  where b.pcode = p_pcode and (s.id is not null or v.id is not null);
$$;

-- 5. The big map's borders never take a small community's ---------------------------------------------------------------
create function geo.no_small_community() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from geo.boundaries where pcode = new.pcode and admin_level = 4) then raise exception 'small_community'; end if;
  return new;
end $$;
create trigger no_small_community before insert or update of pcode on geo.boundary_versions for each row execute function geo.no_small_community();

-- A map file can hold a small community's code: that one is left out, the rest is saved. (As before, and "admin_level < 4".)
CREATE OR REPLACE FUNCTION geo.save_import_drafts(p_run_id uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = geo, public
AS $$
DECLARE
  feature jsonb;
  saved jsonb := '[]'::jsonb;
  broken integer;
  new_id uuid;
BEGIN
  SELECT COALESCE((counts->>'broken')::int, 0) INTO broken
  FROM geo.import_runs
  WHERE id = p_run_id;
  IF broken IS NULL THEN
    RAISE EXCEPTION 'run_not_found';
  END IF;
  IF broken > 0 THEN
    RAISE EXCEPTION 'import_has_broken_rows';
  END IF;
  FOR feature IN
    SELECT value FROM geo.import_runs r, jsonb_array_elements(COALESCE(r.features, '[]'::jsonb))
    WHERE r.id = p_run_id
  LOOP
    IF COALESCE(feature->>'pcode', feature#>>'{properties,pcode}', '') = '' THEN
      CONTINUE;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM geo.boundaries
      WHERE pcode = btrim(COALESCE(feature->>'pcode', feature#>>'{properties,pcode}', feature#>>'{properties,PCODE}'))
        AND admin_level < 4
    ) THEN
      CONTINUE;
    END IF;
    new_id := geo.save_draft_border(
      btrim(COALESCE(feature->>'pcode', feature#>>'{properties,pcode}', feature#>>'{properties,PCODE}')),
      COALESCE(feature->'geometry', feature->'geojson'),
      'Draft from import ' || p_run_id::text,
      p_actor
    );
    saved := saved || jsonb_build_array(jsonb_build_object(
      'pcode', btrim(COALESCE(feature->>'pcode', feature#>>'{properties,pcode}', feature#>>'{properties,PCODE}')),
      'version_id', new_id
    ));
  END LOOP;
  UPDATE geo.import_runs
  SET counts = counts || jsonb_build_object('drafts_saved', jsonb_array_length(saved))
  WHERE id = p_run_id;
  RETURN saved;
END;
$$;

-- 6. The map's search finds them too. (As before, without "admin_level < 4".) --------------------------------------------
CREATE OR REPLACE FUNCTION geo.search_areas(p_query text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'geo', 'public'
AS $function$
  SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.rank, s.admin_level, s.name), '[]'::jsonb)
  FROM (
    SELECT
      b.pcode,
      b.name,
      b.admin_level,
      parent.name AS parent_name,
      b.center_lat,
      b.center_lng,
      CASE
        WHEN b.name ILIKE btrim(p_query) || '%' THEN 0
        WHEN b.pcode ILIKE btrim(p_query) || '%' THEN 1
        ELSE 2
      END AS rank
    FROM geo.boundaries b
    LEFT JOIN geo.boundaries parent ON parent.pcode = b.parent_pcode
    WHERE b.status = 'active'
      AND length(btrim(p_query)) >= 2
      AND (
        b.name ILIKE '%' || btrim(p_query) || '%'
        OR b.pcode ILIKE btrim(p_query) || '%'
      )
    ORDER BY
      CASE
        WHEN b.name ILIKE btrim(p_query) || '%' THEN 0
        WHEN b.pcode ILIKE btrim(p_query) || '%' THEN 1
        ELSE 2
      END,
      similarity(b.name, btrim(p_query)) DESC,
      b.admin_level,
      b.name
    LIMIT 10
  ) s;
$function$;

-- 7. Places home: 775 communities, not 1,010. (As before, with small communities left out of the areas.) ----------------
create or replace function places.places_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = places, geo, fleet, public
as $$
declare
  v_total int;
  v_verified int;
  v_pending int;
  v_learnt int;
  v_on_plug int;
  v_types_used int;
  v_types_active int;
  v_by_type jsonb;
  v_parish int;
  v_town int;
  v_community int;
  v_places_score int;
  v_places_failing int;
  v_places_checked timestamptz;
  v_pin_pass int;
  v_pin_fail int;
  v_area_pass int;
  v_area_fail int;
  v_brand_pass int;
  v_brand_fail int;
  v_brand_applies int;
  v_map_score int;
  v_map_checked timestamptz;
  v_country int;
  v_parishes int;
  v_towns int;
  v_communities int;
  v_drafts int;
  v_last_publish timestamptz;
  v_publishes int;
  v_pins int;
  v_pins_pass int;
  v_borders int;
  v_borders_pass int;
  v_imports int;
  v_last_import timestamptz;
  v_checks int;
  v_new_places int;
  v_suggestions int;
  v_evidence int;
  v_oldest timestamptz;
  v_place_edit timestamptz;
  v_review_at timestamptz;
  v_verified_unchecked int;
  v_no_brand int;
  v_parish_only int;
  v_to_review int;
  v_review_oldest timestamptz;
  v_waiting int;
  v_draft_names jsonb;
  v_latest jsonb;
begin
  select
    count(*)::int,
    count(*) filter (where status = 'verified')::int,
    count(*) filter (where status = 'pending')::int,
    count(*) filter (where status = 'learnt')::int,
    count(distinct place_type)::int,
    max(updated_at)
  into v_total, v_verified, v_pending, v_learnt, v_types_used, v_place_edit
  from places.place;

  select count(*)::int into v_on_plug from places.public_place;
  select count(*)::int into v_types_active from places.place_type where active;

  select coalesce(jsonb_agg(jsonb_build_object(
    'type', slug,
    'label', label,
    'count', n
  ) order by n desc, label), '[]'::jsonb)
  into v_by_type
  from (
    select t.slug, t.label, count(*)::int as n
    from places.place p
    join places.place_type t on t.slug = p.place_type
    group by t.slug, t.label
  ) typed;

  select
    count(*) filter (where coalesce(b.admin_level, 1) <= 1)::int,
    count(*) filter (where b.admin_level = 2)::int,
    count(*) filter (where b.admin_level >= 3)::int
  into v_parish, v_town, v_community
  from places.place p
  left join geo.boundaries b on b.pcode = p.pcode;

  select q.score, q.failing, q.checked_at
  into v_places_score, v_places_failing, v_places_checked
  from fleet.dataset_quality q
  where q.dataset = 'places';

  select q.score, q.checked_at
  into v_map_score, v_map_checked
  from fleet.dataset_quality q
  where q.dataset = 'maps';

  select
    count(*) filter (where p.pin_state in ('confirmed', 'offset'))::int,
    count(*) filter (where p.pin_state not in ('confirmed', 'offset'))::int,
    count(*) filter (where nullif(btrim(p.pcode), '') is not null)::int,
    count(*) filter (where nullif(btrim(p.pcode), '') is null)::int
  into v_pin_pass, v_pin_fail, v_area_pass, v_area_fail
  from places.place p;

  select
    count(*) filter (where p.brand_id is not null)::int,
    count(*) filter (where p.brand_id is null)::int,
    count(*)::int
  into v_brand_pass, v_brand_fail, v_brand_applies
  from places.place p
  join places.place_type t on t.slug = p.place_type
  where t.match_profile = 'fuel';

  select
    count(*) filter (where admin_level = 0)::int,
    count(*) filter (where admin_level = 1)::int,
    count(*) filter (where admin_level = 2)::int,
    count(*) filter (where admin_level = 3)::int,
    count(*)::int,
    count(*) filter (where exists (
      select 1
      from geo.boundary_versions v
      where v.id = b.current_version_id
        and v.status = 'published'
        and v.geom is not null
    ))::int
  into v_country, v_parishes, v_towns, v_communities, v_borders, v_borders_pass
  from geo.boundaries b
  where b.admin_level < 4;

  select count(*)::int into v_drafts
  from geo.boundary_versions
  where status = 'draft';

  select count(*)::int, max(created_at) filter (where status = 'published')
  into v_publishes, v_last_publish
  from geo.publish_log;

  select
    count(*)::int,
    count(*) filter (where name is not null and lat is not null and lng is not null)::int
  into v_pins, v_pins_pass
  from geo.places;

  select count(*)::int, max(created_at)
  into v_imports, v_last_import
  from geo.import_runs;

  v_checks := 0;
  if to_regclass('geo.quality_issues') is not null then
    select count(*)::int into v_checks from geo.quality_issues;
  elsif to_regclass('geo.quality_issues_mv') is not null then
    select count(*)::int into v_checks from geo.quality_issues_mv where severity <> 'info';
  end if;

  v_new_places := coalesce(v_pending, 0);
  select count(*)::int into v_suggestions
  from places.place_change_proposal
  where status = 'pending';
  select count(*)::int into v_evidence from places.place_evidence;
  select min(created_at) into v_oldest
  from places.place
  where status in ('pending', 'learnt');
  select max(decided_at) into v_review_at
  from places.place_change_proposal
  where decided_at is not null;

  select
    count(*) filter (where p.status = 'verified' and p.pin_state not in ('confirmed', 'offset'))::int,
    count(*) filter (where t.match_profile = 'fuel' and p.brand_id is null)::int,
    count(*) filter (where coalesce(b.admin_level, 1) <= 1)::int
  into v_verified_unchecked, v_no_brand, v_parish_only
  from places.place p
  left join places.place_type t on t.slug = p.place_type
  left join geo.boundaries b on b.pcode = p.pcode;

  -- What Review lists: every undecided suggestion, plus places the apps found that nobody suggested.
  with undecided as (
    select place_id, created_at from places.place_change_proposal where status = 'pending'
  ), queue as (
    select created_at from undecided
    union all
    select p.created_at from places.place p
    where p.status = 'learnt' and not exists (select 1 from undecided u where u.place_id = p.id)
  )
  select count(*)::int, min(created_at) into v_to_review, v_review_oldest from queue;

  -- Waiting places Review does not list (added by hand or from a file).
  select count(*)::int into v_waiting
  from places.place p
  where p.status = 'pending'
    and not exists (select 1 from places.place_change_proposal c where c.place_id = p.id and c.status = 'pending');

  select coalesce(jsonb_agg(jsonb_build_object('pcode', d.pcode, 'name', d.name, 'level', d.admin_level) order by d.at desc), '[]'::jsonb)
  into v_draft_names
  from (
    select b.pcode, b.name, b.admin_level, max(v.created_at) as at
    from geo.boundary_versions v join geo.boundaries b on b.pcode = v.pcode
    where v.status = 'draft'
    group by b.pcode, b.name, b.admin_level
    order by max(v.created_at) desc
    limit 3
  ) d;

  with place_rows as (
    select l.record_id, l.action, l.created_at, l.before_json ->> 'status' as was, l.after_json ->> 'status' as now_is
    from fleet.master_change_log l
    where l.dataset = 'place'
    order by l.created_at desc
    limit 60
  ), place_last as (
    select distinct on (r.record_id) r.* from place_rows r order by r.record_id, r.created_at desc
  ), publishes as (
    select g.pcode, g.created_at from geo.publish_log g where g.status = 'published' order by g.created_at desc limit 5
  ), decisions as (
    select c.place_id, c.status, c.decided_at from places.place_change_proposal c
    where c.decided_at is not null order by c.decided_at desc limit 5
  ), files as (
    select i.file_name, i.created_at from geo.import_runs i where not i.dry_run order by i.created_at desc limit 5
  ), latest as (
    -- A bulk change writes many rows at the same moment: show it once.
    select 'places_changed' as kind, 'Many places' as name, null::text as place_type, null::text as ref, r.created_at as at
    from place_last r group by r.created_at having count(*) > 3
    union all
    select case
        when r.action = 'insert' then 'place_added'
        when r.now_is = 'verified' and r.was is distinct from 'verified' then 'place_verified'
        else 'place_edited' end as kind,
      p.name, p.place_type, p.id::text as ref, r.created_at as at
    from place_last r join places.place p on p.id = r.record_id
    where (select count(*) from place_last s where s.created_at = r.created_at) <= 3
      and not exists (select 1 from decisions d where d.place_id = r.record_id and abs(extract(epoch from d.decided_at - r.created_at)) < 60)
    union all
    select 'border_published', b.name, null, x.pcode, x.created_at from publishes x join geo.boundaries b on b.pcode = x.pcode
    union all
    select case when d.status = 'approved' then 'review_approved' else 'review_rejected' end, p.name, p.place_type, p.id::text, d.decided_at
    from decisions d join places.place p on p.id = d.place_id
    union all
    select 'map_file', coalesce(f.file_name, 'Map file'), null, null, f.created_at from files f
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'name', name, 'type', place_type, 'ref', ref, 'at', at) order by at desc, name), '[]'::jsonb)
  into v_latest
  from (select * from latest order by at desc, name limit 5) top_rows;

  return jsonb_build_object(
    'generated_at', now(),
    'places', jsonb_build_object(
      'total', coalesce(v_total, 0),
      'verified', coalesce(v_verified, 0),
      'pending', coalesce(v_pending, 0),
      'learnt', coalesce(v_learnt, 0),
      'on_plug', coalesce(v_on_plug, 0),
      'types_used', coalesce(v_types_used, 0),
      'types_active', coalesce(v_types_active, 0),
      'by_type', coalesce(v_by_type, '[]'::jsonb),
      'area_depth', jsonb_build_object(
        'parish', coalesce(v_parish, 0),
        'town', coalesce(v_town, 0),
        'community', coalesce(v_community, 0)
      )
    ),
    'places_quality', jsonb_build_object(
      'score', v_places_score,
      'failing', coalesce(v_places_failing, 0),
      'checked_at', v_places_checked,
      'rules', jsonb_build_array(
        jsonb_build_object('key', 'pin_checked', 'label', 'Pin checked', 'pass', coalesce(v_pin_pass, 0), 'fail', coalesce(v_pin_fail, 0)),
        jsonb_build_object('key', 'area_code', 'label', 'Area code', 'pass', coalesce(v_area_pass, 0), 'fail', coalesce(v_area_fail, 0)),
        jsonb_build_object('key', 'brand_set', 'label', 'Brand set', 'pass', coalesce(v_brand_pass, 0), 'fail', coalesce(v_brand_fail, 0), 'applies_to', coalesce(v_brand_applies, 0))
      )
    ),
    'map', jsonb_build_object(
      'score', v_map_score,
      'checked_at', v_map_checked,
      'areas', jsonb_build_object(
        'country', coalesce(v_country, 0),
        'parish', coalesce(v_parishes, 0),
        'town', coalesce(v_towns, 0),
        'community', coalesce(v_communities, 0)
      ),
      'drafts', coalesce(v_drafts, 0),
      'draft_areas', v_draft_names,
      'last_publish_at', v_last_publish,
      'publishes', coalesce(v_publishes, 0),
      'pins', coalesce(v_pins, 0),
      'pins_pass', coalesce(v_pins_pass, 0),
      'borders_total', coalesce(v_borders, 0),
      'borders_pass', coalesce(v_borders_pass, 0),
      'imports', coalesce(v_imports, 0),
      'last_import_at', v_last_import,
      'open_checks', coalesce(v_checks, 0)
    ),
    'review', jsonb_build_object(
      'new_places', coalesce(v_new_places, 0),
      'learnt', coalesce(v_learnt, 0),
      'suggestions', coalesce(v_suggestions, 0),
      'evidence', coalesce(v_evidence, 0),
      'oldest_at', v_oldest,
      'to_review', coalesce(v_to_review, 0),
      'review_oldest_at', v_review_oldest,
      'waiting', coalesce(v_waiting, 0)
    ),
    'issues', jsonb_build_object(
      'pin_unchecked', coalesce(v_pin_fail, 0),
      'verified_pin_unchecked', coalesce(v_verified_unchecked, 0),
      'no_brand', coalesce(v_no_brand, 0),
      'area_parish_only', coalesce(v_parish_only, 0)
    ),
    'latest', v_latest,
    'activity', jsonb_build_array(
      jsonb_build_object('kind', 'place_edit', 'at', v_place_edit),
      jsonb_build_object('kind', 'border_publish', 'at', v_last_publish),
      jsonb_build_object('kind', 'import', 'at', v_last_import),
      jsonb_build_object('kind', 'review', 'at', v_review_at)
    )
  );
end;
$$;

do $$ declare f text; begin
  foreach f in array array['geo.save_small_border(text, jsonb, text, uuid)', 'geo.discard_small_border(text, uuid)', 'geo.publish_small_border(text, uuid, boolean, uuid)', 'geo.remove_small_border(text, uuid, uuid)',
    'geo.small_live(text)', 'geo.small_shape(text, uuid)', 'geo.small_shapes(double precision[])', 'geo.list_small_communities()', 'geo.small_summary()', 'geo.town_border(text)', 'geo.no_small_community()',
    'geo.save_import_drafts(uuid, uuid)', 'geo.search_areas(text)', 'places.places_overview()'] loop
    execute 'revoke all on function ' || f || ' from public, anon, authenticated'; execute 'grant execute on function ' || f || ' to service_role';
  end loop;
end $$;
notify pgrst, 'reload schema';
