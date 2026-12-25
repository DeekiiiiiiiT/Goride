-- Places and Maps Home: "To review" counts exactly what Review lists, waiting places are counted apart,
-- and "Latest changes" names the place, border or file. Old keys stay, so the page that is live keeps working.
create index if not exists master_change_log_place_created_idx
  on fleet.master_change_log (created_at desc) where dataset = 'place';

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
    count(*) filter (where admin_level >= 3)::int,
    count(*)::int,
    count(*) filter (where exists (
      select 1
      from geo.boundary_versions v
      where v.id = b.current_version_id
        and v.status = 'published'
        and v.geom is not null
    ))::int
  into v_country, v_parishes, v_towns, v_communities, v_borders, v_borders_pass
  from geo.boundaries b;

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

revoke all on function places.places_overview() from public, anon, authenticated;
grant execute on function places.places_overview() to service_role;
