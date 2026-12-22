-- Gas-card programs get their own table (docs/plans/dominion-fuel-revamp.md §R4.4).
-- Until now they were KV rows `jaa_program:<id>` in public.kv_store_37f42386. Roam Fleet's server and
-- Dominion's functions now read and write places.gas_card_program. The KV rows are copied once here and
-- removed by a later migration, after Roam Fleet's server reads the table.

-- 1. The table. Only the servers (service_role) touch it.
create table if not exists places.gas_card_program (
  id text primary key,
  code text not null check (code ~ '^[0-9]{1,20}$'),
  display_name text not null check (length(display_name) between 1 and 80),
  mode text not null check (mode in ('roam_managed', 'self_serve')),
  organization_id text,
  card_fee_to_fleet numeric(12, 2) check (card_fee_to_fleet is null or card_fee_to_fleet >= 0),
  status text not null default 'active' check (status in ('active', 'paused')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint gas_card_program_code_key unique (code),
  constraint gas_card_program_self_serve_org check (mode = 'roam_managed' or nullif(organization_id, '') is not null)
);
alter table places.gas_card_program enable row level security;
revoke all on places.gas_card_program from public, anon, authenticated;
grant select, insert, update, delete on places.gas_card_program to service_role;

-- 2. Copy the KV rows once (re-running changes nothing).
insert into places.gas_card_program (id, code, display_name, mode, organization_id, card_fee_to_fleet, status, created_at, updated_at)
select
  coalesce(nullif(k.value->>'id', ''), substr(k.key, 13)),
  regexp_replace(coalesce(k.value->>'companyCode', ''), '\D', '', 'g'),
  left(coalesce(nullif(btrim(k.value->>'displayName'), ''), regexp_replace(coalesce(k.value->>'companyCode', ''), '\D', '', 'g')), 80),
  case when k.value->>'mode' = 'self_serve' then 'self_serve' else 'roam_managed' end,
  nullif(k.value->>'organizationId', ''),
  case when jsonb_typeof(k.value->'cardFeeToFleet') = 'number' and (k.value->>'cardFeeToFleet')::numeric >= 0
       then round((k.value->>'cardFeeToFleet')::numeric, 2) end,
  case when k.value->>'status' = 'paused' then 'paused' else 'active' end,
  coalesce((k.value->>'createdAt')::timestamptz, now()),
  coalesce((k.value->>'updatedAt')::timestamptz, now())
from public.kv_store_37f42386 k
where k.key like 'jaa_program:%'
  and regexp_replace(coalesce(k.value->>'companyCode', ''), '\D', '', 'g') ~ '^[0-9]{1,20}$'
  and (k.value->>'mode' is distinct from 'self_serve' or nullif(k.value->>'organizationId', '') is not null)
on conflict do nothing;

-- 3. A table row in the shape Dominion's list already uses.
create or replace function places.gas_card_program_json(p places.gas_card_program)
returns jsonb
language sql
stable
security definer
set search_path = places, public
as $$
  select jsonb_build_object(
    'id', p.id,
    'code', p.code,
    'name', p.display_name,
    'mode', p.mode,
    'status', p.status,
    'card_fee', p.card_fee_to_fleet,
    'companies', places.gas_card_program_companies(p.code),
    'updated_at', to_char(p.updated_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );
$$;
revoke all on function places.gas_card_program_json(places.gas_card_program) from public, anon, authenticated;
grant execute on function places.gas_card_program_json(places.gas_card_program) to service_role;

-- 4. The list, by name.
create or replace function places.gas_card_program_list()
returns jsonb
language sql
stable
security definer
set search_path = places, public
as $$
  select coalesce(jsonb_agg(places.gas_card_program_json(p) order by lower(p.display_name), p.id), '[]'::jsonb)
  from places.gas_card_program p;
$$;
revoke all on function places.gas_card_program_list() from public, anon, authenticated;
grant execute on function places.gas_card_program_list() to service_role;

-- 5. Add or edit. Same rules as before; the change log keeps the before and after.
create or replace function places.gas_card_program_save(
  p_id text,
  p_code text,
  p_name text,
  p_mode text,
  p_card_fee numeric,
  p_status text,
  p_actor uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = places, public
as $$
declare
  v_code text := places.gas_card_digits(p_code);
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_mode text := p_mode;
  v_status text := coalesce(nullif(p_status, ''), 'active');
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_id text := nullif(btrim(coalesce(p_id, '')), '');
  v_before places.gas_card_program;
  v_after places.gas_card_program;
begin
  if v_code = '' then raise exception 'Enter the JAA company code (digits).'; end if;
  if length(v_code) > 20 then raise exception 'The code is too long.'; end if;
  if v_name is not null and length(v_name) > 80 then raise exception 'The name is too long (80 letters at most).'; end if;
  if v_mode not in ('roam_managed', 'self_serve') then raise exception 'Pick a mode.'; end if;
  if v_status not in ('active', 'paused') then raise exception 'Pick Active or Paused.'; end if;
  if p_card_fee is not null and p_card_fee < 0 then raise exception 'The card fee can''t be below zero.'; end if;
  if v_reason is not null and length(v_reason) > 500 then raise exception 'The reason is too long (500 letters at most).'; end if;

  if v_id is not null then
    select * into v_before from places.gas_card_program where id = v_id for update;
    if v_before.id is null then raise exception 'This program is gone. Refresh the list.'; end if;
    if v_reason is null then raise exception 'Say why you are changing this program.'; end if;
  end if;

  if exists (select 1 from places.gas_card_program where code = v_code and id <> coalesce(v_id, '')) then
    raise exception 'Code % is already used by another program.', v_code;
  end if;

  if v_before.id is null then
    if v_mode = 'self_serve' then raise exception 'Self-serve programs are added by the company in Roam Fleet.'; end if;
    insert into places.gas_card_program (id, code, display_name, mode, organization_id, card_fee_to_fleet, status)
    values (gen_random_uuid()::text, v_code, coalesce(v_name, v_code), v_mode, null,
            case when p_card_fee is null then null else round(p_card_fee, 2) end, v_status)
    returning * into v_after;
  else
    -- Cards link to a program by its code: changing the code while companies use it would cut them off.
    if v_before.code <> v_code and places.gas_card_program_companies(v_before.code) > 0 then
      raise exception 'Companies use this code, so it can''t change. Add a new program instead.';
    end if;
    if v_mode = 'self_serve' and nullif(v_before.organization_id, '') is null then
      raise exception 'Self-serve programs are added by the company in Roam Fleet.';
    end if;
    update places.gas_card_program
    set code = v_code,
        display_name = coalesce(v_name, v_code),
        mode = v_mode,
        card_fee_to_fleet = case when p_card_fee is null then null else round(p_card_fee, 2) end,
        status = v_status,
        updated_at = now()
    where id = v_id
    returning * into v_after;
  end if;

  insert into places.gas_card_program_change (program_id, action, reason, actor, before, after)
  values (v_after.id, case when v_before.id is null then 'create' else 'edit' end, v_reason, p_actor,
          case when v_before.id is null then null else to_jsonb(v_before) end, to_jsonb(v_after));

  return places.gas_card_program_json(v_after);
end;
$$;
revoke all on function places.gas_card_program_save(text, text, text, text, numeric, text, uuid, text) from public, anon, authenticated;
grant execute on function places.gas_card_program_save(text, text, text, text, numeric, text, uuid, text) to service_role;

-- 6. Pause or resume. Paused: Roam Fleet refuses new cards on it; cards already on it keep working.
create or replace function places.gas_card_program_set_status(p_id text, p_status text, p_actor uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = places, public
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_before places.gas_card_program;
  v_after places.gas_card_program;
begin
  if p_status not in ('active', 'paused') then raise exception 'Pick Active or Paused.'; end if;
  if v_reason is null then raise exception 'Say why.'; end if;
  if length(v_reason) > 500 then raise exception 'The reason is too long (500 letters at most).'; end if;
  select * into v_before from places.gas_card_program where id = p_id for update;
  if v_before.id is null then raise exception 'This program is gone. Refresh the list.'; end if;
  update places.gas_card_program set status = p_status, updated_at = now() where id = p_id returning * into v_after;
  insert into places.gas_card_program_change (program_id, action, reason, actor, before, after)
  values (p_id, case when p_status = 'paused' then 'pause' else 'resume' end, v_reason, p_actor, to_jsonb(v_before), to_jsonb(v_after));
  return places.gas_card_program_json(v_after);
end;
$$;
revoke all on function places.gas_card_program_set_status(text, text, uuid, text) from public, anon, authenticated;
grant execute on function places.gas_card_program_set_status(text, text, uuid, text) to service_role;

-- 7. Delete, only when no company holds a card on it.
create or replace function places.gas_card_program_delete(p_id text, p_actor uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = places, public
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_before places.gas_card_program;
  v_n int;
begin
  if v_reason is null then raise exception 'Say why.'; end if;
  if length(v_reason) > 500 then raise exception 'The reason is too long (500 letters at most).'; end if;
  select * into v_before from places.gas_card_program where id = p_id for update;
  if v_before.id is null then raise exception 'This program is gone. Refresh the list.'; end if;
  v_n := places.gas_card_program_companies(v_before.code);
  if v_n > 0 then
    raise exception '% use this program, so it can''t be deleted. Pause it instead.',
      case when v_n = 1 then '1 company' else v_n || ' companies' end;
  end if;
  delete from places.gas_card_program where id = p_id;
  insert into places.gas_card_program_change (program_id, action, reason, actor, before, after)
  values (p_id, 'delete', v_reason, p_actor, to_jsonb(v_before), null);
  return jsonb_build_object('deleted', true);
end;
$$;
revoke all on function places.gas_card_program_delete(text, uuid, text) from public, anon, authenticated;
grant execute on function places.gas_card_program_delete(text, uuid, text) to service_role;

-- 8. The KV-shaped view function is no longer used.
drop function if exists places.gas_card_program_view(jsonb);

-- 9. Fuel home: the program count comes from the table (rest of the function unchanged from S2).
create or replace function places.fuel_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = places, fuel, fleet, geo, public
as $$
declare
  v_total int;
  v_verified int;
  v_pending int;
  v_score int;
  v_failing int;
  v_checked timestamptz;
  v_pin_pass int;
  v_pin_fail int;
  v_brand_pass int;
  v_brand_fail int;
  v_parish_pass int;
  v_parish_fail int;
  v_live int;
  v_priced int;
  v_coverage int;
  v_review int;
  v_oldest_review timestamptz;
  v_top_share numeric;
  v_outdated_share numeric;
  v_reports_7d int;
  v_last_report timestamptz;
  v_last_publish timestamptz;
  v_bench_slug text;
  v_bench_name text;
  v_refineries int;
  v_week date;
  v_expected date;
  v_late int;
  v_freshness text;
  v_bench_price numeric;
  v_last_run timestamptz;
  v_programs int;
  v_station_edit timestamptz;
  v_grades jsonb;
  v_activity jsonb;
begin
  select count(*)::int,
         count(*) filter (where status = 'verified')::int
    into v_total, v_verified
  from places.station_list_row;

  select count(*)::int into v_pending
  from places.station_list_row
  where status = 'pending';

  select q.score, q.failing, q.checked_at
    into v_score, v_failing, v_checked
  from fleet.dataset_quality q
  where q.dataset = 'stations';

  select
    count(*) filter (where p.pin_state is not null and p.pin_state <> 'unchecked')::int,
    count(*) filter (where p.pin_state is null or p.pin_state = 'unchecked')::int,
    count(*) filter (where p.brand_id is not null)::int,
    count(*) filter (where p.brand_id is null)::int,
    count(*) filter (where
      p.parish is null
      or exists (
        select 1
        from geo.boundaries b
        where b.admin_level = 1
          and b.pcode = left(p.pcode, 4)
          and places.parish_text_key(b.name) = places.parish_text_key(p.parish)
      )
    )::int,
    count(*) filter (where
      p.parish is not null
      and not exists (
        select 1
        from geo.boundaries b
        where b.admin_level = 1
          and b.pcode = left(p.pcode, 4)
          and places.parish_text_key(b.name) = places.parish_text_key(p.parish)
      )
    )::int
  into v_pin_pass, v_pin_fail, v_brand_pass, v_brand_fail, v_parish_pass, v_parish_fail
  from places.place p
  where p.place_type = 'gas_station';

  select
    count(distinct place_id) filter (where places.price_is_live(valid_until, outdated))::int,
    count(distinct place_id) filter (where places.price_is_live(valid_until, outdated))::int
  into v_live, v_priced
  from places.price_current;

  v_coverage := case
    when coalesce(v_total, 0) = 0 then 0
    else round(v_priced * 100.0 / v_total)::int
  end;

  select count(*)::int, min(checked_at)
    into v_review, v_oldest_review
  from places.price_report_check
  where status = 'review';

  select case
    when coalesce(sum(reports), 0) = 0 then 0
    else round(max(reports)::numeric / sum(reports), 4)
  end
  into v_top_share
  from places.price_reporter;

  select case
    when count(*) = 0 then 0
    else round(count(*) filter (where not places.price_is_live(valid_until, outdated))::numeric / count(*), 4)
  end
  into v_outdated_share
  from places.price_current;

  select count(*)::int into v_reports_7d
  from places.price_report
  where reported_at > now() - interval '7 days';

  select max(reported_at) into v_last_report from places.price_report;
  select max(published_at) into v_last_publish from places.published_fuel_price;

  select r.slug, r.name
    into v_bench_slug, v_bench_name
  from fuel.refinery r
  where r.is_benchmark
  order by r.country
  limit 1;

  select count(*)::int into v_refineries from fuel.refinery;

  v_week := places.latest_petrojam_date();
  v_expected := current_date - ((extract(dow from current_date)::int + 3) % 7);
  v_late := case when v_week is null then null else (v_expected - v_week) end;
  v_freshness := case
    when v_week is null then 'stale'
    when v_late <= 0 then 'current'
    when v_late <= 7 then 'due'
    else 'stale'
  end;

  v_bench_price := places.wholesale_on('e10_87', current_date);

  select max(finished_at) into v_last_run
  from fuel.refinery_sync_run;

  select count(*)::int into v_programs
  from places.gas_card_program;

  select max(updated_at) into v_station_edit
  from places.place
  where place_type = 'gas_station';

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'grade', pr.engine_grade,
      'label', pr.label,
      'live', coalesce(live.live, 0),
      'avg_pump', live.avg_pump,
      'benchmark', bench.price,
      'diff', case
        when live.avg_pump is null or bench.price is null then null
        else round(live.avg_pump - bench.price, 2)
      end,
      'diff_pct', case
        when live.avg_pump is null or bench.price is null or bench.price = 0 then null
        else round((live.avg_pump - bench.price) / bench.price * 100, 1)
      end
    )
    order by pr.sort
  ), '[]'::jsonb)
  into v_grades
  from fuel.refinery_product pr
  left join lateral (
    select
      count(*)::int as live,
      round(avg(pc.price_per_litre), 2) as avg_pump
    from places.price_current pc
    where pc.grade = pr.engine_grade
      and places.price_is_live(pc.valid_until, pc.outdated)
  ) live on true
  left join lateral (
    select round(places.wholesale_on(pr.engine_grade, current_date), 2) as price
  ) bench on true
  where pr.board_group = 'motor'
    and pr.engine_grade is not null;

  v_activity := jsonb_build_array(
    jsonb_build_object('kind', 'report', 'at', v_last_report),
    jsonb_build_object('kind', 'publish', 'at', v_last_publish),
    jsonb_build_object('kind', 'refinery_week', 'at', v_week),
    jsonb_build_object('kind', 'station_edit', 'at', v_station_edit)
  );

  return jsonb_build_object(
    'generated_at', now(),
    'stations', jsonb_build_object(
      'total', coalesce(v_total, 0),
      'verified', coalesce(v_verified, 0),
      'pending', coalesce(v_pending, 0)
    ),
    'quality', jsonb_build_object(
      'score', v_score,
      'failing', coalesce(v_failing, 0),
      'rules', jsonb_build_array(
        jsonb_build_object('key', 'pin_checked', 'label', 'Pin checked', 'pass', coalesce(v_pin_pass, 0), 'fail', coalesce(v_pin_fail, 0)),
        jsonb_build_object('key', 'brand_set', 'label', 'Brand set', 'pass', coalesce(v_brand_pass, 0), 'fail', coalesce(v_brand_fail, 0)),
        jsonb_build_object('key', 'parish_match', 'label', 'Parish matches map', 'pass', coalesce(v_parish_pass, 0), 'fail', coalesce(v_parish_fail, 0))
      ),
      'checked_at', v_checked
    ),
    'prices', jsonb_build_object(
      'live', coalesce(v_live, 0),
      'priced_stations', coalesce(v_priced, 0),
      'coverage_pct', coalesce(v_coverage, 0),
      'by_grade', v_grades,
      'review_waiting', coalesce(v_review, 0),
      'oldest_review_at', v_oldest_review,
      'top_reporter_share', coalesce(v_top_share, 0),
      'outdated_share', coalesce(v_outdated_share, 0),
      'reports_7d', coalesce(v_reports_7d, 0),
      'last_report_at', v_last_report,
      'last_published_at', v_last_publish
    ),
    'benchmark', jsonb_build_object(
      'slug', v_bench_slug,
      'name', v_bench_name,
      'refineries', coalesce(v_refineries, 0),
      'latest_week', v_week,
      'freshness', v_freshness,
      'headline', jsonb_build_object(
        'product', 'gasolene_87',
        'label', 'Gasolene 87',
        'price', case when v_bench_price is null then null else round(v_bench_price, 2) end
      ),
      'last_run_at', v_last_run
    ),
    'gas_cards', jsonb_build_object('programs', coalesce(v_programs, 0)),
    'activity', v_activity
  );
end;
$$;

revoke all on function places.fuel_overview() from public, anon, authenticated;
grant execute on function places.fuel_overview() to service_role;
