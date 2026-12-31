-- One job per car: which car it is, its manual and schedule, its catalogue page and its key parts
-- (docs/plans/dominion-pending-catalog.md, sections 5 and 9). The steps are worked out from the data each time, never saved.
-- Nothing in cars, parts, manuals or schedules is changed here.

-- 1. The key parts, in one place. Engine oil is ready from its grade and amount, not from a part number.
create table public.key_part (
  op_code text primary key,
  label text not null,
  sort_order integer not null,
  kinds text[] not null check (cardinality(kinds) > 0),
  -- The names a parts catalogue gives the section that holds it.
  section_words text
);
insert into public.key_part (op_code, label, sort_order, kinds, section_words) values
  ('ENG-OIL', 'Engine oil', 10, '{petrol,hybrid,diesel,diesel_hybrid,motorbike}', null),
  ('FILT-OF', 'Oil filter', 20, '{petrol,hybrid,diesel,diesel_hybrid,motorbike}', 'oil filter'),
  ('FILT-AIR', 'Air filter', 30, '{petrol,hybrid,diesel,diesel_hybrid,motorbike}', 'air (cleaner|filter)'),
  ('HVAC-CABIN', 'Cabin filter', 40, '{petrol,hybrid,diesel,diesel_hybrid,electric}', 'cabin|cooler unit|heater unit|heating|cooling unit|blower'),
  ('ENG-SPARK', 'Spark plugs', 50, '{petrol,hybrid,motorbike}', 'spark plug'),
  ('FILT-FUELFILT', 'Fuel filter', 60, '{diesel,diesel_hybrid}', 'fuel filter|fuel pipe'),
  ('EXH-GLOW', 'Glow plugs', 70, '{diesel,diesel_hybrid}', 'glow plug'),
  ('BELT-SERP', 'Drive belt', 80, '{petrol,diesel}', 'v-?belt|drive belt|fan belt'),
  ('ENG-THERM', 'Thermostat', 90, '{petrol,hybrid,diesel,diesel_hybrid}', 'thermostat|water (pump|outlet|inlet)'),
  ('BRK-PADS', 'Brake pads', 100, '{petrol,hybrid,diesel,diesel_hybrid,electric,motorbike}', 'brake caliper|brake pad'),
  ('BRK-ROTOR', 'Brake rotors', 110, '{petrol,hybrid,diesel,diesel_hybrid,electric}', 'axle hub|brake disc|brake rotor'),
  ('SUS-SHOCK', 'Shock absorbers', 120, '{petrol,hybrid,diesel,diesel_hybrid,electric}', 'shock absorber'),
  ('LGT-WIPER', 'Wiper blades', 130, '{petrol,hybrid,diesel,diesel_hybrid,electric}', '^(windshield |front |rear )?wiper');

/** What a car runs on, as the key parts know it. Null when we don't know. A mild hybrid keeps its belt; a plug-in is a hybrid. */
create function private.key_part_kind(p_class text, p_powertrain text, p_fuel text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_class = 'motorcycle' then 'motorbike'
    when p_powertrain in ('bev', 'fcev') then 'electric'
    when p_powertrain in ('hev', 'phev', 'erev') then case when p_fuel = 'diesel' then 'diesel_hybrid' else 'hybrid' end
    when p_powertrain in ('ice', 'mhev') then case when p_fuel = 'diesel' then 'diesel' else 'petrol' end
  end $$;

-- 2. "How many key parts are ready", kept for every car, now counts the parts that car has.
create or replace function private.readiness_part_types() returns text[]
language sql stable security definer set search_path = '' as $$ select array_agg(k.op_code order by k.sort_order) from public.key_part k $$;

alter table public.variant_parts_readiness add column components_needed integer;

drop function private.variant_parts_readiness_rows();
drop function private.variant_parts_readiness_rows_for(uuid[]);
create function private.variant_parts_readiness_rows_for(p_cars uuid[])
returns table(variant_id uuid, components_ready integer, ready boolean, cells jsonb, components_needed integer)
language sql stable security definer set search_path to 'public' as $function$
  WITH need AS (
    -- A car whose fuel isn't known is counted as a petrol one until somebody says.
    SELECT vc.id AS variant_id, vc.platform_id, vc.engine_family_id, mine.parent_id, c.id AS component_id, k.op_code
    FROM vehicle_catalog vc
    JOIN key_part k ON coalesce(private.key_part_kind(vc.vehicle_class, vc.powertrain, vc.fuel), 'petrol') = ANY (k.kinds)
    LEFT JOIN maintenance_service_categories c ON c.op_code = k.op_code
    LEFT JOIN vehicle_platform mine ON mine.id = vc.platform_id
    WHERE p_cars IS NULL OR vc.id = ANY (p_cars)
  ), na AS (
    SELECT DISTINCT ON (n.variant_id, n.op_code) n.variant_id, n.op_code, a.applicable
    FROM need n
    JOIN catalog_component_applicability a ON a.component_id = n.component_id
      AND ((a.scope = 'variant' AND a.vehicle_catalog_id = n.variant_id)
        OR (a.scope = 'platform' AND a.platform_id IN (n.platform_id, n.parent_id))
        OR (a.scope = 'engine_family' AND a.engine_family_id = n.engine_family_id))
    ORDER BY n.variant_id, n.op_code, CASE a.scope WHEN 'variant' THEN 1 WHEN 'platform' THEN 2 ELSE 3 END
  ), spec_hit AS (
    SELECT n.variant_id, n.op_code
    FROM need n
    JOIN catalog_spec_value sv ON sv.trust = 'confirmed' AND btrim(coalesce(sv.value, '')) <> ''
      AND ((sv.scope = 'variant' AND sv.vehicle_catalog_id = n.variant_id)
        OR (sv.scope = 'platform' AND sv.platform_id IN (n.platform_id, n.parent_id))
        OR (sv.scope = 'engine_family' AND sv.engine_family_id = n.engine_family_id))
    LEFT JOIN spec_key sk ON sk.key = sv.spec_key
    WHERE CASE WHEN n.op_code = 'ENG-OIL' THEN sv.spec_key IN ('engine_oil_grade', 'engine_oil_capacity_with_filter_l', 'engine_oil_capacity_l')
               ELSE sk.component_id = n.component_id END
    GROUP BY n.variant_id, n.op_code
    HAVING n.op_code <> 'ENG-OIL' OR (bool_or(sv.spec_key = 'engine_oil_grade') AND bool_or(sv.spec_key <> 'engine_oil_grade'))
  ), hits AS (
    SELECT n.variant_id, n.op_code,
           (coalesce(bool_or(p.tier BETWEEN 1 AND 3 AND (pm.catalog_decision = 'confirmed' OR EXISTS (
              SELECT 1 FROM part_listing pl
              WHERE pl.vehicle_catalog_id = n.variant_id AND pl.interchange_group_id = pm.interchange_group_id AND pl.trust = 'confirmed'))), false)
            OR bool_or(sh.op_code IS NOT NULL)) AS verified,
           bool_or(p.part_id IS NOT NULL AND pm.catalog_decision IS DISTINCT FROM 'rejected' AND p.tier BETWEEN 1 AND 3) AS any_part,
           bool_or(na.applicable = false) AS not_applicable
    FROM need n
    LEFT JOIN LATERAL (SELECT q.tier, q.part_id FROM parts_for_vehicle(n.variant_id, n.component_id, NULL::integer) q WHERE n.component_id IS NOT NULL) p ON true
    LEFT JOIN part_master pm ON pm.id = p.part_id
    LEFT JOIN na ON na.variant_id = n.variant_id AND na.op_code = n.op_code
    LEFT JOIN spec_hit sh ON sh.variant_id = n.variant_id AND sh.op_code = n.op_code
    GROUP BY n.variant_id, n.op_code
  )
  SELECT h.variant_id,
         (count(*) FILTER (WHERE h.verified OR h.not_applicable))::integer,
         count(*) FILTER (WHERE h.verified OR h.not_applicable) = count(*),
         jsonb_object_agg(h.op_code, CASE WHEN h.verified THEN 'verified' WHEN h.not_applicable THEN 'not_applicable' WHEN h.any_part THEN 'unverified' ELSE 'missing' END),
         count(*)::integer
  FROM hits h
  GROUP BY h.variant_id;
$function$;
create function private.variant_parts_readiness_rows()
returns table(variant_id uuid, components_ready integer, ready boolean, cells jsonb, components_needed integer)
language sql stable security definer set search_path = '' as $$ select * from private.variant_parts_readiness_rows_for(null) $$;

create or replace function private.refresh_readiness_for(p_cars uuid[]) returns void
language plpgsql security definer set search_path to '' as $function$
BEGIN
  IF cardinality(p_cars) = 0 THEN
    RETURN;
  END IF;
  -- Worked out first, so the table is only locked for the write.
  CREATE TEMP TABLE IF NOT EXISTS _vpr_rows (variant_id uuid PRIMARY KEY, components_ready integer, ready boolean, cells jsonb, components_needed integer)
    ON COMMIT DROP;
  TRUNCATE pg_temp._vpr_rows;
  INSERT INTO pg_temp._vpr_rows SELECT r.variant_id, r.components_ready, r.ready, r.cells, r.components_needed
  FROM private.variant_parts_readiness_rows_for(p_cars) r;

  DELETE FROM public.variant_parts_readiness t
  WHERE (p_cars IS NULL OR t.variant_id = ANY (p_cars)) AND NOT EXISTS (SELECT 1 FROM pg_temp._vpr_rows n WHERE n.variant_id = t.variant_id);

  INSERT INTO public.variant_parts_readiness AS t (variant_id, components_ready, ready, cells, components_needed)
  SELECT n.variant_id, n.components_ready, n.ready, n.cells, n.components_needed FROM pg_temp._vpr_rows n
  ON CONFLICT (variant_id) DO UPDATE
    SET components_ready = excluded.components_ready, ready = excluded.ready, cells = excluded.cells, components_needed = excluded.components_needed
    WHERE (t.components_ready, t.ready, t.cells, t.components_needed) IS DISTINCT FROM (excluded.components_ready, excluded.ready, excluded.cells, excluded.components_needed);
END;
$function$;

-- What a car runs on now decides which parts it needs.
drop trigger readiness_marks_update on public.vehicle_catalog;
create trigger readiness_marks_update after update on public.vehicle_catalog
  referencing old table as old_rows new table as new_rows for each statement
  execute function private.mark_readiness('id, make, model, platform_id, engine_family_id, chassis_code, production_start_year, vehicle_class, powertrain, fuel',
    '(''car'', r.id::text), (''platform'', r.platform_id::text), (''engine'', r.engine_family_id::text), (''model'', lower(r.make) || ''|'' || lower(r.model))');
select private.mark_all_readiness();

-- 3. What only a person can say: the owner started this car, and this can't be found.
create table public.car_job (
  vehicle_catalog_id uuid primary key references public.vehicle_catalog (id) on delete cascade,
  started_by uuid,
  started_at timestamptz not null default now()
);
create table public.car_job_gap (
  vehicle_catalog_id uuid not null references public.vehicle_catalog (id) on delete cascade,
  what text not null,
  -- What was on file when it was closed. When that changes, the step opens again by itself.
  on_file text[] not null default '{}',
  closed_by uuid,
  closed_at timestamptz not null default now(),
  primary key (vehicle_catalog_id, what)
);

-- 4. The words that find a maker's book on the web. {model}, {frame} and {years} are filled in from the car.
create table public.book_search_words (
  make text not null,
  market text not null default '',
  model text not null default '',
  manual_words text,
  schedule_words text,
  -- What the maker calls this model at home.
  local_name text,
  primary key (make, market, model),
  check (model = '' or local_name is not null)
);
insert into public.book_search_words (make, market, manual_words, schedule_words) values
  ('toyota', 'JP', 'トヨタ {model} 取扱説明書 {frame} pdf', '点検整備方式 {model} 自家用乗用車 maintenancelist'),
  ('lexus', 'JP', 'レクサス {model} 取扱説明書 {frame} pdf', 'レクサス {model} 点検整備方式 自家用乗用車'),
  ('nissan', 'JP', '日産 {model} 取扱説明書 {frame} pdf', '日産 {model} メンテナンスノート 点検整備方式 {frame}'),
  ('honda', 'JP', 'ホンダ {model} 取扱説明書 {frame} pdf', 'ホンダ {model} メンテナンスノート 定期点検整備 {frame}'),
  ('suzuki', 'JP', 'スズキ {model} 取扱説明書 {frame} pdf', 'スズキ {model} メンテナンスノート 点検整備 {frame}'),
  ('mazda', 'JP', 'マツダ {model} 取扱説明書 {frame} pdf', 'マツダ {model} メンテナンスノート 定期点検 {frame}'),
  ('subaru', 'JP', 'スバル {model} 取扱説明書 {frame} pdf', 'スバル {model} メンテナンスノート 定期点検 {frame}'),
  ('mitsubishi', 'JP', '三菱 {model} 取扱説明書 {frame} pdf', '三菱 {model} メンテナンスノート 定期点検 {frame}'),
  ('daihatsu', 'JP', 'ダイハツ {model} 取扱説明書 {frame} pdf', 'ダイハツ {model} メンテナンスノート 点検整備方式 {frame}');
insert into public.book_search_words (make, market, model, local_name)
select make, 'JP', model, name from (values
  ('toyota', 'roomy', 'ルーミー'), ('toyota', 'tank', 'タンク'), ('toyota', 'aqua', 'アクア'), ('toyota', 'vitz', 'ヴィッツ'), ('toyota', 'yaris', 'ヤリス'), ('toyota', 'axio', 'カローラ アクシオ'),
  ('toyota', 'corolla axio', 'カローラ アクシオ'), ('toyota', 'corolla fielder', 'カローラ フィールダー'), ('toyota', 'fielder', 'カローラ フィールダー'), ('toyota', 'corolla', 'カローラ'), ('toyota', 'noah', 'ノア'), ('toyota', 'voxy', 'ヴォクシー'),
  ('toyota', 'esquire', 'エスクァイア'), ('toyota', 'sienta', 'シエンタ'), ('toyota', 'probox', 'プロボックス'), ('toyota', 'succeed', 'サクシード'), ('toyota', 'prius', 'プリウス'), ('toyota', 'harrier', 'ハリアー'), ('toyota', 'wish', 'ウィッシュ'),
  ('toyota', 'premio', 'プレミオ'), ('toyota', 'allion', 'アリオン'), ('toyota', 'passo', 'パッソ'), ('toyota', 'hiace', 'ハイエース'), ('toyota', 'crown', 'クラウン'), ('toyota', 'mark x', 'マークX'), ('toyota', 'alphard', 'アルファード'),
  ('toyota', 'vellfire', 'ヴェルファイア'), ('toyota', 'estima', 'エスティマ'), ('toyota', 'isis', 'アイシス'), ('toyota', 'spade', 'スペイド'), ('toyota', 'porte', 'ポルテ'), ('toyota', 'ractis', 'ラクティス'), ('toyota', 'auris', 'オーリス'), ('toyota', 'raize', 'ライズ'),
  ('nissan', 'note', 'ノート'), ('nissan', 'tiida', 'ティーダ'), ('nissan', 'latio', 'ラティオ'), ('nissan', 'lafesta', 'ラフェスタ'), ('nissan', 'march', 'マーチ'), ('nissan', 'juke', 'ジューク'), ('nissan', 'x-trail', 'エクストレイル'), ('nissan', 'serena', 'セレナ'),
  ('nissan', 'sylphy', 'シルフィ'), ('nissan', 'skyline', 'スカイライン'), ('nissan', 'leaf', 'リーフ'), ('nissan', 'wingroad', 'ウイングロード'), ('nissan', 'caravan', 'キャラバン'), ('nissan', 'cube', 'キューブ'), ('nissan', 'teana', 'ティアナ'), ('nissan', 'dualis', 'デュアリス'),
  ('honda', 'fit', 'フィット'), ('honda', 'vezel', 'ヴェゼル'), ('honda', 'freed', 'フリード'), ('honda', 'stepwgn', 'ステップワゴン'), ('honda', 'step wgn', 'ステップワゴン'), ('honda', 'grace', 'グレイス'), ('honda', 'shuttle', 'シャトル'), ('honda', 'insight', 'インサイト'),
  ('honda', 'stream', 'ストリーム'), ('honda', 'civic', 'シビック'), ('honda', 'accord', 'アコード'), ('honda', 'odyssey', 'オデッセイ'),
  ('mazda', 'demio', 'デミオ'), ('mazda', 'axela', 'アクセラ'), ('mazda', 'atenza', 'アテンザ'), ('mazda', 'premacy', 'プレマシー'), ('mazda', 'biante', 'ビアンテ'), ('mazda', 'verisa', 'ベリーサ'), ('mazda', 'flair', 'フレア'),
  ('suzuki', 'swift', 'スイフト'), ('suzuki', 'wagon r', 'ワゴンR'), ('suzuki', 'alto', 'アルト'), ('suzuki', 'solio', 'ソリオ'), ('suzuki', 'jimny', 'ジムニー'), ('suzuki', 'every', 'エブリイ'), ('suzuki', 'escudo', 'エスクード'), ('suzuki', 'hustler', 'ハスラー'),
  ('subaru', 'impreza', 'インプレッサ'), ('subaru', 'forester', 'フォレスター'), ('subaru', 'legacy', 'レガシィ'), ('subaru', 'justy', 'ジャスティ'), ('subaru', 'exiga', 'エクシーガ'), ('subaru', 'levorg', 'レヴォーグ'),
  ('daihatsu', 'thor', 'トール'), ('daihatsu', 'move', 'ムーヴ'), ('daihatsu', 'mira', 'ミラ'), ('daihatsu', 'tanto', 'タント'), ('daihatsu', 'terios', 'テリオス'), ('daihatsu', 'hijet', 'ハイゼット'), ('daihatsu', 'boon', 'ブーン'),
  ('mitsubishi', 'lancer', 'ランサー'), ('mitsubishi', 'outlander', 'アウトランダー'), ('mitsubishi', 'pajero', 'パジェロ'), ('mitsubishi', 'mirage', 'ミラージュ'), ('mitsubishi', 'colt', 'コルト'), ('mitsubishi', 'galant fortis', 'ギャラン フォルティス')
) v(make, model, name);

-- 5. Which cars have a job, why, and since when. The answers never say who, or how many.
create function private.car_job_cars() returns table(car uuid, why text, since timestamptz)
language sql stable security definer set search_path = '' as $$
  select distinct on (x.car) x.car, x.why, x.since
  from (
    select v.vehicle_catalog_uuid as car, 'in_use' as why, min(v.created_at) as since, 1 as n from fleet.vehicles v
    where v.vehicle_catalog_uuid is not null and lower(coalesce(v.status, 'active')) not in ('retired', 'sold', 'archived') group by 1
    union all
    select u.catalog_variant_id, 'in_use', min(u.created_at), 1 from explorer.user_vehicle u where u.catalog_variant_id is not null and u.removed_at is null group by 1
    union all
    select j.vehicle_catalog_id, 'started', j.started_at, 2 from public.car_job j
  ) x join public.vehicle_catalog_live c on c.id = x.car
  order by x.car, x.n, x.since $$;

-- 6. The car's own books, with the months each one covers.
create function private.car_job_books(p_cars uuid[]) returns table(car uuid, manual_id uuid, title text, doc_type text, status text, from_month integer, to_month integer, rules integer, has_oil boolean, to_check integer)
language sql stable security definer set search_path = '' as $$
  with cars as materialized (
    select c.id, c.platform_id, p.parent_id, c.engine_family_id, lower(btrim(c.make)) as make, regexp_replace(lower(btrim(c.model)), '[[:space:]-]', '', 'g') as model
    from public.vehicle_catalog c left join public.vehicle_platform p on p.id = c.platform_id where c.id = any (p_cars)
  ), named as materialized (
    select m.id, lower(btrim(m.make)) as make, regexp_replace(lower(btrim(x.name)), '[[:space:]-]', '', 'g') as model
    from public.maintenance_manual m
    cross join lateral unnest(case when cardinality(m.models) > 0 then m.models else array[m.model] end) x(name)
    where m.status in ('reading', 'waiting_check', 'checked') and m.make is not null
  ), maybe as (
    select c.id as car, n.id from cars c join named n on n.make = c.make and n.model = c.model
    union
    select c.id, m.id from cars c join public.maintenance_manual m on m.make is null and m.status in ('reading', 'waiting_check', 'checked')
      and (m.platform_id in (c.platform_id, c.parent_id) or m.extra_platform_ids && array[c.platform_id, c.parent_id])
  ), covers as materialized (
    select b.car, m.* from maybe b join public.maintenance_manual m on m.id = b.id where public.mm_manual_covers_car(b.id, b.car) is null
  )
  select v.car, v.id, v.title, v.doc_type, v.status,
    case when v.year_from is null then null else v.year_from * 12 + coalesce(v.month_from, 1) end,
    case when v.year_to is null then null else v.year_to * 12 + coalesce(v.month_to, 12) end,
    coalesce(r.rules, 0), coalesce(r.has_oil, false), coalesce(r.to_check, 0)
  from covers v join cars c on c.id = v.car
  left join lateral (
    select count(distinct t.component_id) filter (where t.status = 'active')::int as rules, bool_or(t.status = 'active' and s.op_code = 'ENG-OIL') as has_oil,
      count(distinct t.component_id) filter (where t.status = 'needs_checking')::int as to_check
    from public.maintenance_task_templates t join public.maintenance_service_categories s on s.id = t.component_id
    where t.manual_id = v.id and t.archived_at is null and coalesce(t.frequency_kind, 'recurring') <> 'manual_only'
      and public.maintenance_rule_fits_car(t.task_name, t.manual_id, v.car)
      and not exists (select 1 from public.catalog_component_applicability a where a.component_id = t.component_id and a.applicable is false
        and ((a.scope = 'variant' and a.vehicle_catalog_id = c.id) or (a.scope = 'platform' and a.platform_id in (c.platform_id, c.parent_id)) or (a.scope = 'engine_family' and a.engine_family_id = c.engine_family_id)))
  ) r on true $$;

/** The months of a car's build. A year with no month can't prove a gap inside that year. */
create function private.car_build(c public.vehicle_catalog) returns int4range
language sql stable set search_path = '' as $$
  select int4range(b.f, greatest(b.f, least(coalesce(c.production_end_year * 12 + coalesce(c.production_end_month, 1), 999999), extract(year from now())::int * 12 + extract(month from now())::int)) + 1)
  from (select coalesce(c.production_start_year * 12 + coalesce(c.production_start_month, 12), c.year * 12 + 12) as f) b
  where b.f is not null $$;
create function private.month_pairs(r int4multirange) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(lower(x), upper(x) - 1) order by lower(x)), '[]') from unnest(r) x $$;

-- 7. Every job and its steps.
create function private.car_job_rows(p_cars uuid[]) returns table(
  car uuid, kind text, build int4range, manual_ok boolean, manual_missing int4multirange, manual_file text[], schedule_ok boolean, schedule_missing int4multirange, schedule_file text[],
  pages integer, page_file text[], cells jsonb, gaps jsonb, questions integer, part_questions jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_marks bigint[];
  v_dirty uuid[];
  v_live uuid[];
begin
  -- The kept counts are up to ten minutes old. Cars touched since are worked out again now; a few at a time, or the list would wait.
  select array_agg(m.id) into v_marks from private.variant_parts_readiness_marks m;
  if v_marks is not null then
    v_dirty := private.readiness_cars(v_marks);
  end if;
  select coalesce(array_agg(x.id), '{}') into v_live from (
    select u.id from unnest(p_cars) u(id) left join public.variant_parts_readiness r on r.variant_id = u.id
    where r.variant_id is null or r.components_needed is null or (v_marks is not null and (v_dirty is null or u.id = any (v_dirty))) limit 25) x;
  return query
  with cars as (
    select c.id, private.key_part_kind(c.vehicle_class, c.powertrain, c.fuel) as kind, private.car_build(c) as build from public.vehicle_catalog c where c.id = any (p_cars)
  ), books as materialized (
    select b.*, int4range(b.from_month, b.to_month + 1) as months from private.car_job_books(p_cars) b where b.status = 'checked'
  ), manual as (
    select b.car, range_agg(b.months) as months, array_agg(b.manual_id::text order by b.manual_id) as ids from books b where b.doc_type = 'owners_manual' group by 1
  ), schedule as (
    select b.car, range_agg(b.months) as months, array_agg(b.manual_id::text order by b.manual_id) as ids from books b join cars c on c.id = b.car
    where b.rules >= 2 and (b.has_oil or c.kind = 'electric') group by 1
  ), page as (
    select p.vehicle_catalog_id as car, count(*)::int as n, array_agg(p.id::text order by p.id) as ids from public.car_catalogue_page p where p.vehicle_catalog_id = any (p_cars) group by 1
  ), live as (
    select r.variant_id, r.cells from private.variant_parts_readiness_rows_for(v_live) r where cardinality(v_live) > 0
  ), asked as (
    select j.vehicle_catalog_id as car, count(*)::int as n,
      jsonb_object_agg(s.op_code, 1) filter (where s.op_code is not null) as parts
    from public.catalog_research_job j left join public.maintenance_service_categories s on s.id = j.maintenance_component_id
    where j.vehicle_catalog_id = any (p_cars) and j.state in ('needs_review', 'browser_check') group by 1
  )
  select c.id, c.kind, c.build,
    m.car is not null and coalesce(m.months @> c.build, true), case when c.build is null then '{}'::int4multirange else int4multirange(c.build) - coalesce(m.months, '{}'::int4multirange) end, coalesce(m.ids, '{}'),
    s.car is not null and coalesce(s.months @> c.build, true), case when c.build is null then '{}'::int4multirange else int4multirange(c.build) - coalesce(s.months, '{}'::int4multirange) end, coalesce(s.ids, '{}'),
    coalesce(p.n, 0), coalesce(p.ids, '{}'),
    coalesce(l.cells, r.cells, '{}'::jsonb),
    coalesce((select jsonb_object_agg(g.what, jsonb_build_object('on_file', to_jsonb(g.on_file), 'at', g.closed_at)) from public.car_job_gap g where g.vehicle_catalog_id = c.id), '{}'::jsonb),
    coalesce(a.n, 0), coalesce(a.parts, '{}'::jsonb)
  from cars c
  left join manual m on m.car = c.id left join schedule s on s.car = c.id left join page p on p.car = c.id
  left join live l on l.variant_id = c.id left join public.variant_parts_readiness r on r.variant_id = c.id left join asked a on a.car = c.id;
end $$;

/** One key part of one car: ready, not_on_car, question, checking, missing, or closed because nobody could find it. */
create function private.car_part_state(p_cell text, p_asked boolean, p_gap jsonb, p_page_file text[]) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_cell = 'verified' then 'ready'
    when p_cell = 'not_applicable' then 'not_on_car'
    when p_asked then 'question'
    when p_cell = 'unverified' then 'checking'
    when p_gap is not null and p_gap -> 'on_file' = to_jsonb(p_page_file) then 'not_found'
    else 'missing' end $$;

create function private.car_job_summary(p_cars uuid[]) returns table(car uuid, steps jsonb, next_step text, counts jsonb, gaps text[])
language sql stable security definer set search_path = '' as $$
  with r as (select * from private.car_job_rows(p_cars)),
  part as (
    select r.car, count(*)::int as n, count(*) filter (where s.st in ('ready', 'not_on_car'))::int as ready, count(*) filter (where s.st = 'question')::int as question,
      count(*) filter (where s.st = 'checking')::int as checking, count(*) filter (where s.st = 'missing')::int as missing, array_agg(k.op_code order by k.sort_order) filter (where s.st = 'not_found') as closed
    from r join public.key_part k on r.kind = any (k.kinds)
    cross join lateral (select private.car_part_state(r.cells ->> k.op_code, r.part_questions ? k.op_code, r.gaps -> k.op_code, r.page_file) as st) s
    group by 1
  ), step as (
    select r.*, p.n, p.ready, p.question, p.checking, p.missing, p.closed,
      case when r.manual_ok then 'done' when r.gaps ? 'manual' and r.gaps #> '{manual,on_file}' = to_jsonb(r.manual_file) then 'closed' else 'open' end as manual,
      case when r.schedule_ok then 'done' when r.gaps ? 'schedule' and r.gaps #> '{schedule,on_file}' = to_jsonb(r.schedule_file) then 'closed' else 'open' end as schedule,
      case when r.pages > 0 then 'done' when r.gaps ? 'main_page' and r.gaps #> '{main_page,on_file}' = to_jsonb(r.page_file) then 'closed' else 'open' end as page,
      case when r.kind is null then 'open' when p.question + p.checking + p.missing > 0 then 'open' when p.closed is not null then 'closed' else 'done' end as parts
    from r left join part p on p.car = r.car
  )
  select s.car,
    jsonb_build_object('car', case when s.kind is null then 'open' else 'done' end, 'manual', s.manual, 'schedule', s.schedule, 'page', s.page, 'parts', s.parts),
    case when s.kind is null then 'kind' when s.manual = 'open' then 'manual' when s.schedule = 'open' then 'schedule' when s.page = 'open' then 'page'
      when s.question > 0 then 'answer' when s.missing > 0 then 'parts' when s.checking > 0 then 'check' end,
    jsonb_build_object('parts', coalesce(s.n, 0), 'ready', coalesce(s.ready, 0), 'missing', coalesce(s.missing, 0), 'question', coalesce(s.question, 0), 'checking', coalesce(s.checking, 0), 'questions', s.questions, 'pages', s.pages),
    array_remove(array[case when s.manual = 'closed' then 'manual' end, case when s.schedule = 'closed' then 'schedule' end, case when s.page = 'closed' then 'main_page' end], null) || coalesce(s.closed, '{}')
  from step s $$;

/** A car as every card shows it. Nothing about whose it is. */
create function private.car_job_face(c public.vehicle_catalog) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'make', c.make, 'model', c.model, 'trim', nullif(btrim(c.catalog_trim), ''), 'frame', nullif(btrim(c.chassis_code), ''), 'engine', nullif(btrim(c.engine_code), ''), 'cc', c.engine_displacement_cc,
    'powertrain', c.powertrain, 'fuel', c.fuel, 'market', c.market, 'from', coalesce(c.production_start_year, c.year), 'fromMonth', c.production_start_month, 'to', c.production_end_year, 'toMonth', c.production_end_month) $$;

/** Open questions that no car's job holds: the car isn't on file, or nobody has it. */
create function private.car_job_other(p_cars uuid[]) returns integer
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.catalog_research_job j where j.state in ('needs_review', 'browser_check')
      and not (j.job_type = 'vehicle' and j.origin in ('plug', 'fleet')) and (j.vehicle_catalog_id is null or not (j.vehicle_catalog_id = any (p_cars))))::int $$;

create function public.car_jobs(p_list text default 'needs', p_q text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_cars uuid[];
  v_out jsonb;
begin
  select coalesce(array_agg(j.car), '{}') into v_cars from private.car_job_cars() j;
  with waiting as (
    select jsonb_build_object('job', w.job, 'app', 'plug', 'make', w.make, 'model', w.model, 'frame', nullif(w.starts_with, ''), 'from', w.from_year, 'to', w.to_year, 'cc', w.cc, 'fuel', w.fuel, 'waiting', w.waiting) as x, j.created_at as since
    from explorer.waiting_cars() w join public.catalog_research_job j on j.id = w.job
    union all
    select jsonb_build_object('job', j.id, 'app', 'fleet', 'make', q.proposed_make, 'model', q.proposed_model, 'frame', q.proposed_facts ->> 'frame', 'from', q.proposed_year, 'to', q.proposed_year, 'cc', q.proposed_facts -> 'cc', 'fuel', q.proposed_facts ->> 'fuel', 'waiting', 1), q.created_at
    from public.catalog_research_job j join public.vehicle_catalog_pending_requests q on q.id = j.pending_request_id
    where j.origin = 'fleet' and j.job_type = 'vehicle' and j.state = 'needs_review' and q.status in ('pending', 'needs_info')
  ), known as (
    select private.car_job_face(c) || jsonb_build_object('why', w.why, 'steps', s.steps, 'next', s.next_step, 'counts', s.counts, 'gaps', to_jsonb(s.gaps)) as x, s.next_step is not null as needs, w.why, w.since,
      row_number() over (order by c.make, c.model, c.production_start_year, c.id) as n
    from private.car_job_cars() w join public.vehicle_catalog c on c.id = w.car join private.car_job_summary(v_cars) s on s.car = w.car
  ), listed as (
    select 0 as rank, w.since, 0::bigint as n, w.x from waiting w where p_list = 'needs'
    union all
    select case when k.why = 'in_use' then 1 else 2 end, k.since, k.n, k.x from known k where k.needs = (p_list = 'needs')
  )
  select jsonb_build_object(
    'needs', (select count(*) from waiting) + (select count(*) from known k where k.needs),
    'history', (select count(*) from known k where not k.needs),
    'other', private.car_job_other(v_cars),
    'items', coalesce((select jsonb_agg(l.x order by case when p_list = 'needs' then l.rank else 0 end, case when p_list = 'needs' then l.since end, l.n, l.x ->> 'job') from listed l
      where not exists (select 1 from regexp_split_to_table(lower(btrim(coalesce(p_q, ''))), '\s+') w(word) where w.word <> '' and position(w.word in lower(concat_ws(' ', l.x ->> 'make', l.x ->> 'model', l.x ->> 'frame', l.x ->> 'trim'))) = 0)), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;

/** How many things on this page wait for the owner. One number for every badge. */
create function public.car_jobs_waiting() returns integer
language sql stable security definer set search_path = '' as $$ select ((j ->> 'needs')::int + (j ->> 'other')::int) from public.car_jobs('needs') j $$;

-- 8. One car in full. Any car on file can be looked at; "job" says whether it has one.
create function public.car_job(p_car uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.vehicle_catalog%rowtype;
  r record;
  s record;
  w record;
  v_make public.book_search_words%rowtype;
  v_name text;
begin
  select * into c from public.vehicle_catalog where id = p_car;
  if c.id is not null and c.merged_into_id is not null then return jsonb_build_object('movedTo', c.merged_into_id); end if;
  if c.id is null or c.status = 'retired' or c.retired_at is not null then return null; end if;
  select * into r from private.car_job_rows(array[p_car]);
  select * into s from private.car_job_summary(array[p_car]);
  select * into w from private.car_job_cars() j where j.car = p_car;
  select * into v_make from public.book_search_words b where b.make = lower(btrim(c.make)) and b.market in (coalesce(c.market, ''), '') and b.model = '' order by b.market desc limit 1;
  select b.local_name into v_name from public.book_search_words b where b.make = lower(btrim(c.make)) and b.market in (coalesce(c.market, ''), '') and b.model = lower(btrim(c.model)) order by b.market desc limit 1;
  return private.car_job_face(c) || jsonb_build_object(
    'job', w.car is not null, 'why', w.why, 'kind', r.kind, 'steps', s.steps, 'next', s.next_step, 'counts', s.counts, 'gaps', to_jsonb(s.gaps),
    'build', case when r.build is null then null else jsonb_build_array(lower(r.build), upper(r.build) - 1) end,
    'manual', jsonb_build_object('missing', private.month_pairs(r.manual_missing)), 'schedule', jsonb_build_object('missing', private.month_pairs(r.schedule_missing)),
    'books', coalesce((select jsonb_agg(jsonb_build_object('id', b.manual_id, 'title', b.title, 'type', b.doc_type, 'status', b.status, 'from', b.from_month, 'to', b.to_month, 'rules', b.rules, 'oil', b.has_oil, 'toCheck', b.to_check) order by b.from_month nulls first, b.title)
      from private.car_job_books(array[p_car]) b), '[]'::jsonb),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'site', p.site, 'grade', p.grade, 'url', p.source_url, 'sections', (select count(*) from public.car_catalogue_section x where x.page_id = p.id)) order by p.created_at) from public.car_catalogue_page p where p.vehicle_catalog_id = p_car), '[]'::jsonb),
    'parts', coalesce((select jsonb_agg(jsonb_build_object('code', k.op_code, 'label', k.label, 'componentId', m.id,
        'state', private.car_part_state(r.cells ->> k.op_code, r.part_questions ? k.op_code, r.gaps -> k.op_code, r.page_file),
        'numbers', case when k.op_code = 'ENG-OIL' or m.id is null then null else (select jsonb_agg(distinct q.oem_part_number) from (select f.oem_part_number from public.parts_for_vehicle(p_car, m.id, null) f where f.tier between 1 and 3 and f.oem_part_number is not null limit 4) q) end,
        'notOnCar', (select jsonb_build_object('scope', a.scope, 'reason', a.reason) from public.catalog_component_applicability a left join public.vehicle_platform y on y.id = c.platform_id
          where a.component_id = m.id and a.applicable is false and (a.vehicle_catalog_id = p_car or a.platform_id in (c.platform_id, y.parent_id) or a.engine_family_id = c.engine_family_id) order by a.scope desc limit 1),
        'question', (select j.id from public.catalog_research_job j where j.vehicle_catalog_id = p_car and j.maintenance_component_id = m.id and j.state in ('needs_review', 'browser_check') order by j.state desc, j.created_at limit 1),
        'section', (select jsonb_build_object('id', x.id, 'number', x.number, 'name', x.name, 'url', l.source_url, 'drawing', l.drawing_id) from public.car_catalogue_section l join public.catalogue_section x on x.id = l.section_id
          where l.vehicle_catalog_id = p_car and x.name ~* k.section_words order by (l.source_url is not null) desc, x.sort_order limit 1)
      ) order by k.sort_order) from public.key_part k left join public.maintenance_service_categories m on m.op_code = k.op_code where r.kind = any (k.kinds)), '[]'::jsonb),
    'oil', (select jsonb_object_agg(f.spec_key, concat_ws(' ', f.value, f.unit)) from public.specs_for_variant(p_car) f where f.trust = 'confirmed' and f.spec_key in ('engine_oil_grade', 'engine_oil_capacity_with_filter_l', 'engine_oil_capacity_l')),
    'find', jsonb_build_object('name', coalesce(v_name, c.model), 'manual', v_make.manual_words, 'schedule', v_make.schedule_words));
end $$;

/** What one book does for the jobs: which of its months this car still needs, and how many cars it covers. */
create function public.car_job_book(p_car uuid, p_manual uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'title', m.title, 'type', m.doc_type, 'status', m.status, 'why', public.mm_manual_covers_car(m.id, p_car),
    'from', case when m.year_from is not null then m.year_from * 12 + coalesce(m.month_from, 1) end, 'to', case when m.year_to is not null then m.year_to * 12 + coalesce(m.month_to, 12) end,
    'cars', (select count(*) from private.car_job_cars() j where j.car <> p_car and public.mm_manual_covers_car(m.id, j.car) is null))
  from public.maintenance_manual m where m.id = p_manual $$;

-- 9. The three things a person saves.
create function public.start_car_job(p_car uuid, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.vehicle_catalog_live where id = p_car;
  if not found then return jsonb_build_object('refused', 'no_car'); end if;
  insert into public.car_job (vehicle_catalog_id, started_by) values (p_car, p_actor) on conflict do nothing;
  if not found then return jsonb_build_object('id', p_car, 'already', true); end if;
  insert into public.dominion_audit_log (actor, action, table_name, row_id) values (p_actor, 'car_job_started', 'vehicle_catalog', p_car::text);
  return jsonb_build_object('id', p_car, 'already', false);
end $$;

create function public.close_car_job_gap(p_car uuid, p_what text, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_state text;
  v_file text[];
begin
  perform 1 from public.vehicle_catalog_live where id = p_car for update;
  if not found then return jsonb_build_object('refused', 'no_car'); end if;
  select * into r from private.car_job_rows(array[p_car]);
  if p_what in ('manual', 'schedule', 'main_page') then
    v_file := case p_what when 'manual' then r.manual_file when 'schedule' then r.schedule_file else r.page_file end;
    v_state := case when case p_what when 'manual' then r.manual_ok when 'schedule' then r.schedule_ok else r.pages > 0 end then 'ready' else 'missing' end;
  elsif exists (select 1 from public.key_part k where k.op_code = p_what and r.kind = any (k.kinds)) then
    v_file := r.page_file;
    v_state := private.car_part_state(r.cells ->> p_what, r.part_questions ? p_what, null, v_file);
  else
    return jsonb_build_object('refused', 'what');
  end if;
  if v_state in ('ready', 'not_on_car') then return jsonb_build_object('refused', 'have'); end if;
  if v_state in ('question', 'checking') then return jsonb_build_object('refused', 'answer'); end if;
  insert into public.car_job_gap (vehicle_catalog_id, what, on_file, closed_by) values (p_car, p_what, v_file, p_actor)
  on conflict (vehicle_catalog_id, what) do update set on_file = excluded.on_file, closed_by = excluded.closed_by, closed_at = now();
  insert into public.dominion_audit_log (actor, action, table_name, row_id, after) values (p_actor, 'car_job_gap_closed', 'vehicle_catalog', p_car::text, jsonb_build_object('what', p_what));
  return jsonb_build_object('ok', true);
end $$;

create function public.open_car_job_gap(p_car uuid, p_what text, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.car_job_gap where vehicle_catalog_id = p_car and what = p_what;
  if found then insert into public.dominion_audit_log (actor, action, table_name, row_id, after) values (p_actor, 'car_job_gap_opened', 'vehicle_catalog', p_car::text, jsonb_build_object('what', p_what)); end if;
  return jsonb_build_object('ok', true);
end $$;

create function public.set_part_not_on_car(p_car uuid, p_part text, p_reason text, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_component uuid;
begin
  perform 1 from public.vehicle_catalog_live where id = p_car for update;
  if not found then return jsonb_build_object('refused', 'no_car'); end if;
  select * into r from private.car_job_rows(array[p_car]);
  select m.id into v_component from public.key_part k join public.maintenance_service_categories m on m.op_code = k.op_code where k.op_code = p_part and k.op_code <> 'ENG-OIL' and r.kind = any (k.kinds);
  if v_component is null then return jsonb_build_object('refused', 'what'); end if;
  if btrim(coalesce(p_reason, '')) = '' then return jsonb_build_object('refused', 'reason'); end if;
  if r.cells ->> p_part = 'verified' then return jsonb_build_object('refused', 'listed'); end if;
  insert into public.catalog_component_applicability (scope, vehicle_catalog_id, component_id, applicable, reason, created_by) values ('variant', p_car, v_component, false, btrim(p_reason), p_actor)
  on conflict (component_id, vehicle_catalog_id) where scope = 'variant' do update set applicable = false, reason = excluded.reason, created_by = excluded.created_by;
  delete from public.car_job_gap where vehicle_catalog_id = p_car and what = p_part;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, after) values (p_actor, 'part_not_on_car', 'vehicle_catalog', p_car::text, jsonb_build_object('part', p_part, 'reason', btrim(p_reason)));
  return jsonb_build_object('ok', true);
end $$;

/** Taking it back. One that was set for a whole body or engine is taken back for all of its cars, and only when that is asked for. */
create function public.unset_part_not_on_car(p_car uuid, p_part text, p_all boolean, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.vehicle_catalog%rowtype;
  v_component uuid;
  v_gone jsonb;
begin
  select * into c from public.vehicle_catalog where id = p_car;
  select m.id into v_component from public.key_part k join public.maintenance_service_categories m on m.op_code = k.op_code where k.op_code = p_part;
  if c.id is null or v_component is null then return jsonb_build_object('refused', 'what'); end if;
  if not coalesce(p_all, false) and exists (select 1 from public.catalog_component_applicability a where a.component_id = v_component and a.applicable is false and a.scope <> 'variant'
    and (a.platform_id in (c.platform_id, (select y.parent_id from public.vehicle_platform y where y.id = c.platform_id)) or a.engine_family_id = c.engine_family_id)) then
    return jsonb_build_object('refused', 'wider');
  end if;
  with gone as (
    delete from public.catalog_component_applicability a where a.component_id = v_component and a.applicable is false
      and (a.vehicle_catalog_id = p_car or (coalesce(p_all, false) and (a.platform_id in (c.platform_id, (select y.parent_id from public.vehicle_platform y where y.id = c.platform_id)) or a.engine_family_id = c.engine_family_id)))
    returning a.*
  ) select jsonb_agg(to_jsonb(g)) into v_gone from gone g;
  if v_gone is not null then
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before) values (p_actor, 'part_on_car_again', 'vehicle_catalog', p_car::text, jsonb_build_object('part', p_part, 'rows', v_gone));
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- 10. Joining two copies of one car moves its job, what couldn't be found and what isn't on it. The kept car's own always stay.
create function private.move_car_job(p_from uuid, p_to uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_job boolean; v_gaps text[]; v_not uuid[];
begin
  update public.car_job j set vehicle_catalog_id = p_to where j.vehicle_catalog_id = p_from and not exists (select 1 from public.car_job k where k.vehicle_catalog_id = p_to);
  v_job := found;
  with m as (update public.car_job_gap g set vehicle_catalog_id = p_to where g.vehicle_catalog_id = p_from and not exists (select 1 from public.car_job_gap k where k.vehicle_catalog_id = p_to and k.what = g.what) returning g.what)
  select array_agg(what) into v_gaps from m;
  with m as (update public.catalog_component_applicability a set vehicle_catalog_id = p_to where a.scope = 'variant' and a.vehicle_catalog_id = p_from
    and not exists (select 1 from public.catalog_component_applicability k where k.scope = 'variant' and k.vehicle_catalog_id = p_to and k.component_id = a.component_id) returning a.id)
  select array_agg(id) into v_not from m;
  return jsonb_build_object('job', v_job, 'gaps', coalesce(to_jsonb(v_gaps), '[]'::jsonb), 'not_on_car', coalesce(to_jsonb(v_not), '[]'::jsonb));
end $$;
create function private.give_back_car_job(p_keep uuid, p_drop uuid, p_moved jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (p_moved ->> 'job')::boolean then update public.car_job set vehicle_catalog_id = p_drop where vehicle_catalog_id = p_keep and not exists (select 1 from public.car_job where vehicle_catalog_id = p_drop); end if;
  update public.car_job_gap set vehicle_catalog_id = p_drop where vehicle_catalog_id = p_keep and what in (select jsonb_array_elements_text(coalesce(p_moved -> 'gaps', '[]'::jsonb)));
  update public.catalog_component_applicability set vehicle_catalog_id = p_drop where vehicle_catalog_id = p_keep and id::text in (select jsonb_array_elements_text(coalesce(p_moved -> 'not_on_car', '[]'::jsonb)));
end $$;

CREATE OR REPLACE FUNCTION public.catalog_join_cars(p_keep uuid, p_drop uuid, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  k public.vehicle_catalog%ROWTYPE;
  d public.vehicle_catalog%ROWTYPE;
  v_moved jsonb;
  v_rows uuid[];
  v_fleet text[];
  v_plug uuid[];
  v_new_rows uuid[];
  v_facts jsonb;
BEGIN
  SELECT * INTO k FROM public.vehicle_catalog WHERE id = least(p_keep, p_drop) FOR UPDATE;
  SELECT * INTO d FROM public.vehicle_catalog WHERE id = greatest(p_keep, p_drop) FOR UPDATE;
  SELECT * INTO k FROM public.vehicle_catalog WHERE id = p_keep;
  SELECT * INTO d FROM public.vehicle_catalog WHERE id = p_drop;
  IF k.id IS NULL OR d.id IS NULL OR k.id = d.id
     OR k.status = 'retired' OR d.status = 'retired' OR k.merged_into_id IS NOT NULL OR d.merged_into_id IS NOT NULL THEN
    RAISE EXCEPTION 'One of these cars is no longer in the catalogue' USING ERRCODE = 'P0001';
  END IF;
  IF private.car_twin_key(k) <> private.car_twin_key(d) THEN
    RAISE EXCEPTION 'These two are no longer the same car' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.part_listing x WHERE x.vehicle_catalog_id = d.id)
     OR EXISTS (SELECT 1 FROM public.part_fitment x WHERE x.vehicle_catalog_id = d.id)
     OR EXISTS (SELECT 1 FROM public.vehicle_oe_number x WHERE x.vehicle_catalog_id = d.id)
     OR EXISTS (SELECT 1 FROM public.car_catalogue_page x WHERE x.vehicle_catalog_id = d.id)
     OR EXISTS (SELECT 1 FROM public.maintenance_task_templates x WHERE x.vehicle_catalog_id = d.id) THEN
    RAISE EXCEPTION 'Both cars have parts or schedules. They cannot be joined here' USING ERRCODE = 'P0001';
  END IF;

  -- First out of the lists: the kept car may take a fact that made the two differ, and both can't be live and equal.
  UPDATE public.vehicle_catalog
  SET merged_into_id = k.id, status = 'retired', status_reason = 'joined:' || d.status, retired_at = now(), updated_at = now(), updated_by = p_actor
  WHERE id = d.id;

  WITH m AS (
    UPDATE fleet.vehicles SET vehicle_catalog_id = k.id::text WHERE vehicle_catalog_uuid = d.id RETURNING id::text
  ) SELECT array_agg(id) INTO v_fleet FROM m;
  WITH m AS (
    UPDATE explorer.user_vehicle SET catalog_variant_id = k.id WHERE catalog_variant_id = d.id RETURNING id
  ) SELECT array_agg(id) INTO v_plug FROM m;
  -- What the manuals say about the dropped copy now speaks for the kept car. Undo needs to know what was new to it.
  SELECT array_agg(s.id) INTO v_new_rows FROM public.maintenance_manual_spec_row s
  WHERE d.id = ANY (s.version_ids) AND NOT (k.id = ANY (s.version_ids));
  SELECT jsonb_agg(jsonb_build_object('key', s.spec_key, 'value', s.value, 'before', to_jsonb(b))) INTO v_facts
  FROM public.catalog_spec_value s
  LEFT JOIN public.catalog_spec_value b ON b.scope = 'variant' AND b.vehicle_catalog_id = k.id AND b.spec_key = s.spec_key
  WHERE s.vehicle_catalog_id = d.id AND s.scope = 'variant' AND s.trust = 'confirmed'
    AND (b.id IS NULL OR b.trust = 'needs_checking');
  WITH m AS (
    UPDATE public.maintenance_manual_spec_row s
    SET version_ids = (SELECT array_agg(DISTINCT x) FROM unnest(array_append(array_remove(s.version_ids, d.id), k.id)) x)
    WHERE d.id = ANY (s.version_ids)
    RETURNING s.id
  ) SELECT array_agg(id) INTO v_rows FROM m;
  INSERT INTO public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_by, verified_at,
    trust, trust_route, trust_set_by, evidence_read_ids, source_note)
  SELECT s.spec_key, 'variant', k.id, s.value, s.evidence_url, s.verified_by, s.verified_at,
         s.trust, s.trust_route, s.trust_set_by, s.evidence_read_ids, s.source_note
  FROM public.catalog_spec_value s
  WHERE s.vehicle_catalog_id = d.id AND s.scope = 'variant' AND s.trust = 'confirmed'
  ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant'
  DO UPDATE SET value = excluded.value, evidence_url = excluded.evidence_url, trust = 'confirmed',
    trust_route = excluded.trust_route, trust_set_by = excluded.trust_set_by, source_note = excluded.source_note
  WHERE catalog_spec_value.trust = 'needs_checking';
  PERFORM private.car_copy_refresh(k.id);

  v_moved := jsonb_build_object('new_rows', coalesce(to_jsonb(v_new_rows), '[]'::jsonb), 'facts', coalesce(v_facts, '[]'::jsonb), 'into', k.id, 'fleet', coalesce(to_jsonb(v_fleet), '[]'::jsonb),
    'job', private.move_car_job(d.id, k.id), 'plug', coalesce(to_jsonb(v_plug), '[]'::jsonb), 'manual_rows', coalesce(to_jsonb(v_rows), '[]'::jsonb));
  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (p_actor, 'catalog_cars_joined', 'vehicle_catalog', d.id::text, to_jsonb(d), v_moved);
  RETURN v_moved;
END;
$function$;

CREATE OR REPLACE FUNCTION public.catalog_unjoin_car(p_drop uuid, p_actor uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v jsonb;
  v_keep uuid;
  f jsonb;
BEGIN
  SELECT a.after INTO v FROM public.dominion_audit_log a
  WHERE a.action = 'catalog_cars_joined' AND a.row_id = p_drop::text
  ORDER BY a.at DESC LIMIT 1;
  IF v IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.vehicle_catalog c WHERE c.id = p_drop AND c.merged_into_id = (v ->> 'into')::uuid AND c.status_reason LIKE 'joined:%'
  ) THEN
    RAISE EXCEPTION 'This car was not joined here' USING ERRCODE = 'P0001';
  END IF;
  v_keep := (v ->> 'into')::uuid;
  -- The kept car gives back what the join gave it, unless somebody changed it since.
  UPDATE public.maintenance_manual_spec_row
  SET version_ids = array_remove(version_ids, v_keep)
  WHERE id::text IN (SELECT jsonb_array_elements_text(coalesce(v -> 'new_rows', '[]'::jsonb)));
  FOR f IN SELECT * FROM jsonb_array_elements(coalesce(v -> 'facts', '[]'::jsonb)) LOOP
    IF jsonb_typeof(f -> 'before') = 'object' THEN
      UPDATE public.catalog_spec_value s
      SET value = f -> 'before' ->> 'value', trust = 'needs_checking', trust_route = NULL,
          trust_set_by = f -> 'before' ->> 'trust_set_by', evidence_url = f -> 'before' ->> 'evidence_url',
          source_note = f -> 'before' ->> 'source_note'
      WHERE s.scope = 'variant' AND s.vehicle_catalog_id = v_keep AND s.spec_key = f ->> 'key' AND s.value = f ->> 'value';
    ELSE
      DELETE FROM public.catalog_spec_value s
      WHERE s.scope = 'variant' AND s.vehicle_catalog_id = v_keep AND s.spec_key = f ->> 'key' AND s.value = f ->> 'value';
    END IF;
  END LOOP;
  UPDATE public.vehicle_catalog
  SET merged_into_id = NULL, status = coalesce(nullif(split_part(status_reason, ':', 2), ''), 'active'), status_reason = NULL,
      retired_at = NULL, updated_at = now(), updated_by = p_actor
  WHERE id = p_drop;
  UPDATE fleet.vehicles SET vehicle_catalog_id = p_drop::text
  WHERE vehicle_catalog_uuid = v_keep AND id::text IN (SELECT jsonb_array_elements_text(v -> 'fleet'));
  UPDATE explorer.user_vehicle SET catalog_variant_id = p_drop
  WHERE catalog_variant_id = v_keep AND id::text IN (SELECT jsonb_array_elements_text(v -> 'plug'));
  PERFORM private.give_back_car_job(v_keep, p_drop, v -> 'job');
  UPDATE public.maintenance_manual_spec_row
  SET version_ids = array_append(version_ids, p_drop)
  WHERE id::text IN (SELECT jsonb_array_elements_text(v -> 'manual_rows')) AND NOT (p_drop = ANY (version_ids));
  INSERT INTO public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  VALUES (p_actor, 'catalog_cars_unjoined', 'vehicle_catalog', p_drop::text, v, NULL);
END;
$function$;

-- 11. The car page's ring, research and the older counts use the same list of parts and the same number.
CREATE OR REPLACE FUNCTION public.catalog_research_coverage(p_vehicle_catalog_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_car public.vehicle_catalog%ROWTYPE;
  v_cells jsonb;
  v_ready integer;
  v_parts jsonb := '[]'::jsonb;
  v_specs jsonb := '[]'::jsonb;
  v_comp record;
  v_key text;
  v_part record;
  v_job record;
  v_conflict uuid;
  v_spec record;
  v_all_specs jsonb;
BEGIN
  SELECT * INTO v_car FROM public.vehicle_catalog WHERE id = p_vehicle_catalog_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'car_not_found'; END IF;

  SELECT r.cells, r.components_ready INTO v_cells, v_ready
  FROM private.variant_parts_readiness_rows_for(ARRAY[p_vehicle_catalog_id]) r;

  FOR v_comp IN
    SELECT c.id, c.op_code, k.label AS name, k.sort_order AS ord
    FROM public.key_part k
    JOIN public.maintenance_service_categories c ON c.op_code = k.op_code AND c.kind = 'component'
    WHERE coalesce(private.key_part_kind(v_car.vehicle_class, v_car.powertrain, v_car.fuel), 'petrol') = ANY (k.kinds)
    ORDER BY k.sort_order
  LOOP
    SELECT p.oem_part_number, p.manufacturer, p.evidence_url, p.tier
      INTO v_part
    FROM public.parts_for_vehicle(p_vehicle_catalog_id, v_comp.id, NULL::integer) p
    WHERE p.tier BETWEEN 1 AND 3
    ORDER BY p.tier
    LIMIT 1;

    SELECT j.id, j.state INTO v_job
    FROM public.catalog_research_job j
    WHERE j.job_type = 'part' AND j.vehicle_catalog_id = p_vehicle_catalog_id AND j.maintenance_component_id = v_comp.id
    ORDER BY j.updated_at DESC
    LIMIT 1;

    SELECT n.id INTO v_conflict
    FROM public.research_number_conflict n
    WHERE n.vehicle_catalog_id = p_vehicle_catalog_id AND n.platform_component_id = v_comp.id AND n.closed_at IS NULL
    LIMIT 1;

    v_parts := v_parts || jsonb_build_object(
      'componentId', v_comp.id,
      'opCode', v_comp.op_code,
      'name', v_comp.name,
      'cell', coalesce(v_cells->>v_comp.op_code, 'missing'),
      'partNumber', v_part.oem_part_number,
      'maker', v_part.manufacturer,
      'sourceUrl', v_part.evidence_url,
      'jobId', v_job.id,
      'jobState', v_job.state,
      'conflictId', v_conflict
    );
    v_part := NULL; v_job := NULL; v_conflict := NULL;
  END LOOP;

  FOREACH v_key IN ARRAY public.catalog_research_core_spec_keys() LOOP
    SELECT s.value, s.unit, s.trust, s.source_note, s.evidence_url, sk.label, own.trust_route, own.verified_at
      INTO v_spec
    FROM public.spec_key sk
    LEFT JOIN LATERAL (
      SELECT f.value, f.unit, f.trust, f.source_note, f.evidence_url
      FROM public.specs_for_variant(p_vehicle_catalog_id) f
      WHERE f.spec_key = sk.key
      LIMIT 1
    ) s ON true
    LEFT JOIN LATERAL (
      SELECT v.trust_route, v.verified_at
      FROM public.catalog_spec_value v
      WHERE v.spec_key = sk.key AND v.scope = 'variant' AND v.vehicle_catalog_id = p_vehicle_catalog_id
      LIMIT 1
    ) own ON true
    WHERE sk.key = v_key;
    IF NOT FOUND THEN CONTINUE; END IF;

    SELECT j.id, j.state INTO v_job
    FROM public.catalog_research_job j
    WHERE j.job_type = 'spec' AND j.vehicle_catalog_id = p_vehicle_catalog_id AND j.spec_key = v_key
    ORDER BY j.updated_at DESC
    LIMIT 1;

    v_specs := v_specs || jsonb_build_object(
      'specKey', v_key,
      'label', v_spec.label,
      'value', v_spec.value,
      'unit', v_spec.unit,
      'trust', v_spec.trust,
      'sourceNote', v_spec.source_note,
      'sourceUrl', v_spec.evidence_url,
      'trustRoute', v_spec.trust_route,
      'checkedAt', v_spec.verified_at,
      'jobId', v_job.id,
      'jobState', v_job.state
    );
    v_spec := NULL; v_job := NULL;
  END LOOP;

  -- S7: every spec on file for this car with its trust and source, plus the latest research job per key.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'specKey', f.spec_key,
           'label', f.label,
           'value', f.value,
           'unit', f.unit,
           'trust', f.trust,
           'sourceNote', f.source_note,
           'sourceUrl', f.evidence_url,
           'trustRoute', own.trust_route,
           'checkedAt', own.verified_at,
           'jobId', jb.id,
           'jobState', jb.state
         ) ORDER BY f.label), '[]'::jsonb)
    INTO v_all_specs
  FROM public.specs_for_variant(p_vehicle_catalog_id) f
  LEFT JOIN LATERAL (
    SELECT v.trust_route, v.verified_at FROM public.catalog_spec_value v
    WHERE v.spec_key = f.spec_key AND v.scope = 'variant' AND v.vehicle_catalog_id = p_vehicle_catalog_id LIMIT 1
  ) own ON true
  LEFT JOIN LATERAL (
    SELECT j.id, j.state FROM public.catalog_research_job j
    WHERE j.job_type = 'spec' AND j.vehicle_catalog_id = p_vehicle_catalog_id AND j.spec_key = f.spec_key
    ORDER BY j.updated_at DESC LIMIT 1
  ) jb ON true;

  RETURN jsonb_build_object(
    'allSpecs', v_all_specs,
    'vehicleCatalogId', v_car.id,
    'make', v_car.make,
    'model', v_car.model,
    'chassisCode', nullif(btrim(coalesce(v_car.chassis_code, '')), ''),
    'engineCode', v_car.engine_code,
    'partsReady', coalesce(v_ready, 0),
    'parts', v_parts,
    'specs', v_specs
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.catalog_research_fill_car(p_vehicle_catalog_id uuid, p_origin text DEFAULT 'owner_fill'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_car public.vehicle_catalog%ROWTYPE;
  v_cells jsonb;
  v_comp record;
  v_key text;
  v_axle text;
  v_r jsonb;
  v_new integer := 0;
  v_joined integer := 0;
BEGIN
  SELECT * INTO v_car FROM public.vehicle_catalog WHERE id = p_vehicle_catalog_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'car_not_found'; END IF;

  -- RE-04: no frame code → find the identity first; parts and specs wait for it.
  IF nullif(btrim(coalesce(v_car.chassis_code, '')), '') IS NULL THEN
    v_r := public.catalog_research_queue_identity(p_vehicle_catalog_id);
    RETURN jsonb_build_object('identityFirst', true, 'identityJobId', v_r->>'jobId', 'newJobs', 0, 'joined', 0);
  END IF;

  SELECT r.cells INTO v_cells FROM private.variant_parts_readiness_rows_for(ARRAY[p_vehicle_catalog_id]) r;

  FOR v_comp IN
    SELECT c.id, c.op_code, c.position_scheme
    FROM public.maintenance_service_categories c
    JOIN public.key_part k ON k.op_code = c.op_code
    WHERE c.kind = 'component' AND c.op_code <> 'ENG-OIL' -- its grade and amount are asked for below
      AND coalesce(private.key_part_kind(v_car.vehicle_class, v_car.powertrain, v_car.fuel), 'petrol') = ANY (k.kinds)
  LOOP
    IF coalesce(v_cells->>v_comp.op_code, 'missing') = 'not_applicable' THEN CONTINUE; END IF;
    IF v_comp.position_scheme IN ('axle', 'four_corners', 'axle_left_right', 'axle_inner_outer') THEN
      -- An open job from before per-axle filling (no position) already covers both axles: join it, don't duplicate.
      IF EXISTS (
        SELECT 1 FROM public.catalog_research_job j
        WHERE j.vehicle_catalog_id = p_vehicle_catalog_id AND j.maintenance_component_id = v_comp.id
          AND nullif(btrim(coalesce(j.fit_descriptor, '')), '') IS NULL
          AND j.state IN ('queued', 'researching', 'checking', 'needs_review', 'browser_check', 'browser_check_queued')
      ) THEN
        v_joined := v_joined + 1;
        CONTINUE;
      END IF;
      -- RE-69: one job per axle, skipping an axle that already has a confirmed part on this car.
      FOREACH v_axle IN ARRAY ARRAY['front', 'rear'] LOOP
        -- RE-72 / RE-73: no disc-only part on an axle with drum brakes (shared rule).
        IF NOT public.catalog_part_fits_axle(p_vehicle_catalog_id, v_comp.id, v_axle) THEN
          CONTINUE;
        END IF;
        IF EXISTS (
          SELECT 1
          FROM public.parts_for_vehicle(p_vehicle_catalog_id, v_comp.id, NULL) p
          JOIN public.part_listing pl
            ON pl.vehicle_catalog_id = p_vehicle_catalog_id AND pl.interchange_group_id = p.interchange_group_id
          WHERE pl.trust = 'confirmed' AND lower(coalesce(pl.position, '')) = v_axle
        ) THEN
          CONTINUE;
        END IF;
        v_r := public.catalog_research_queue_item(p_vehicle_catalog_id, v_comp.id, NULL, v_axle, p_origin);
        IF (v_r->>'newJob')::boolean THEN v_new := v_new + 1; ELSE v_joined := v_joined + 1; END IF;
      END LOOP;
    ELSE
      IF coalesce(v_cells->>v_comp.op_code, 'missing') = 'verified' THEN CONTINUE; END IF;
      -- RE-71: the readiness summary can be stale; a confirmed part on this car is enough to skip it.
      IF EXISTS (
        SELECT 1
        FROM public.parts_for_vehicle(p_vehicle_catalog_id, v_comp.id, NULL) p
        JOIN public.part_listing pl
          ON pl.vehicle_catalog_id = p_vehicle_catalog_id AND pl.interchange_group_id = p.interchange_group_id
        WHERE pl.trust = 'confirmed'
      ) THEN
        CONTINUE;
      END IF;
      v_r :=public.catalog_research_queue_item(p_vehicle_catalog_id, v_comp.id, NULL, NULL, p_origin);
      IF (v_r->>'newJob')::boolean THEN v_new := v_new + 1; ELSE v_joined := v_joined + 1; END IF;
    END IF;
  END LOOP;

  FOREACH v_key IN ARRAY public.catalog_research_core_spec_keys() LOOP
    IF EXISTS (SELECT 1 FROM public.specs_for_variant(p_vehicle_catalog_id) s WHERE s.spec_key = v_key AND s.sourced) THEN
      CONTINUE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.spec_key k WHERE k.key = v_key) THEN CONTINUE; END IF;
    v_r := public.catalog_research_queue_item(p_vehicle_catalog_id, NULL, v_key, NULL, p_origin);
    IF (v_r->>'newJob')::boolean THEN v_new := v_new + 1; ELSE v_joined := v_joined + 1; END IF;
  END LOOP;

  RETURN jsonb_build_object('identityFirst', false, 'newJobs', v_new, 'joined', v_joined);
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_vehicles_dashboard(p_car_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH vc AS (
    SELECT c.id, c.platform_id, c.engine_family_id, p.parent_id AS platform_parent_id
    FROM public.vehicle_catalog c
    LEFT JOIN public.vehicle_platform p ON p.id = c.platform_id
    WHERE c.status IS DISTINCT FROM 'retired'
  ),
  ready AS (
    SELECT vc.id, coalesce(r.components_ready, 0) AS key_parts, coalesce(r.components_needed, 0) AS key_parts_of
    FROM vc
    LEFT JOIN public.variant_parts_readiness r ON r.variant_id = vc.id
  ),
  specs AS (
    SELECT vc.id, count(DISTINCT sv.spec_key)::int AS spec_count
    FROM vc
    JOIN public.catalog_spec_value sv
      ON (sv.scope = 'variant' AND sv.vehicle_catalog_id = vc.id)
      OR (sv.scope = 'platform' AND (sv.platform_id = vc.platform_id OR sv.platform_id = vc.platform_parent_id))
      OR (sv.scope = 'engine_family' AND sv.engine_family_id = vc.engine_family_id)
    GROUP BY vc.id
  ),
  per_car AS (
    SELECT r.id, r.key_parts, r.key_parts_of, coalesce(s.spec_count, 0) AS spec_count
    FROM ready r
    LEFT JOIN specs s ON s.id = r.id
  ),
  changes AS (
    SELECT
      pr.id,
      pr.created_at,
      pr.entity_table,
      CASE
        WHEN pr.entity_table = 'vehicle_catalog' THEN pr.entity_id
        ELSE nullif(coalesce(pr.new_row, pr.old_row) ->> 'vehicle_catalog_id', '')::uuid
      END AS car_id,
      coalesce(pr.new_row, pr.old_row) ->> 'spec_key' AS spec_key,
      CASE
        WHEN pr.old_row IS NULL THEN 'added'
        WHEN pr.new_row IS NULL THEN 'removed'
        ELSE 'edited'
      END AS action,
      CASE
        WHEN pr.entity_table = 'vehicle_catalog' AND pr.old_row IS NOT NULL AND pr.new_row IS NOT NULL THEN (
          SELECT coalesce(jsonb_agg(k ORDER BY k), '[]'::jsonb)
          FROM jsonb_object_keys(pr.new_row) k
          WHERE k NOT IN ('id', 'updated_at', 'created_at', 'created_by', 'updated_by', 'search_text', 'fts')
            AND (pr.old_row -> k) IS DISTINCT FROM (pr.new_row -> k)
        )
        ELSE '[]'::jsonb
      END AS fields,
      coalesce(
        nullif(u.raw_user_meta_data ->> 'name', ''),
        nullif(u.raw_user_meta_data ->> 'full_name', ''),
        split_part(u.email, '@', 1)
      ) AS actor_name
    FROM public.platform_revision pr
    LEFT JOIN auth.users u ON u.id = coalesce(pr.actor, pr.created_by)
    WHERE pr.entity_table IN ('vehicle_catalog', 'catalog_spec_value')
    ORDER BY pr.created_at DESC
    LIMIT 200
  ),
  recent AS (
    SELECT ch.*, sk.label AS spec_label
    FROM changes ch
    JOIN vc ON vc.id = ch.car_id
    LEFT JOIN public.spec_key sk ON sk.key = ch.spec_key
    ORDER BY ch.created_at DESC
    LIMIT 5
  )
  SELECT jsonb_build_object(
    'versions', (SELECT count(*) FROM vc),
    'completeness', jsonb_build_object(
      'high', (SELECT count(*) FROM per_car WHERE key_parts >= 8),
      'mid',  (SELECT count(*) FROM per_car WHERE key_parts BETWEEN 4 AND 7),
      'low',  (SELECT count(*) FROM per_car WHERE key_parts BETWEEN 1 AND 3),
      'none', (SELECT count(*) FROM per_car WHERE key_parts = 0)
    ),
    'withSpecs', (SELECT count(*) FROM per_car WHERE spec_count > 0),
    'withoutSpecs', (SELECT count(*) FROM per_car WHERE spec_count = 0),
    'mostComplete', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', t.id, 'keyParts', t.key_parts, 'keyPartsOf', nullif(t.key_parts_of, 0), 'specCount', t.spec_count)
                       ORDER BY t.key_parts DESC, t.spec_count DESC)
      FROM (
        SELECT * FROM per_car
        WHERE key_parts > 0 OR spec_count > 0
        ORDER BY key_parts DESC, spec_count DESC, id
        LIMIT 20
      ) t
    ), '[]'::jsonb),
    'cars', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', pc.id, 'keyParts', pc.key_parts, 'keyPartsOf', nullif(pc.key_parts_of, 0), 'specCount', pc.spec_count))
      FROM per_car pc
      WHERE pc.id = ANY (coalesce(p_car_ids, ARRAY[]::uuid[]))
    ), '[]'::jsonb),
    'pendingApproval', public.car_jobs_waiting(),
    'recentParts', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', p.id,
        'name', p.name,
        'brand', p.manufacturer,
        'at', p.created_at,
        'cars', p.cars,
        'carCount', p.car_count
      ) ORDER BY p.created_at DESC)
      FROM (
        SELECT pm.id, pm.name, pm.manufacturer, pm.created_at,
          coalesce((
            SELECT jsonb_agg(m.label ORDER BY m.label)
            FROM (
              SELECT DISTINCT c.make || ' ' || c.model AS label
              FROM public.part_listing pl
              JOIN public.vehicle_catalog c ON c.id = pl.vehicle_catalog_id
              WHERE pl.interchange_group_id = pm.interchange_group_id
              ORDER BY 1
              LIMIT 3
            ) m
          ), '[]'::jsonb) AS cars,
          (
            SELECT count(DISTINCT c.make || ' ' || c.model)
            FROM public.part_listing pl
            JOIN public.vehicle_catalog c ON c.id = pl.vehicle_catalog_id
            WHERE pl.interchange_group_id = pm.interchange_group_id
          ) AS car_count
        FROM public.part_master pm
        WHERE pm.catalog_decision IS DISTINCT FROM 'rejected'
        ORDER BY pm.created_at DESC
        LIMIT 5
      ) p
    ), '[]'::jsonb),
    'recentChanges', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', r.id,
        'carId', r.car_id,
        'at', r.created_at,
        'kind', CASE WHEN r.entity_table = 'vehicle_catalog' THEN 'car' ELSE 'spec' END,
        'action', r.action,
        'specLabel', r.spec_label,
        'fields', r.fields,
        'actor', r.actor_name
      ) ORDER BY r.created_at DESC)
      FROM recent r
    ), '[]'::jsonb)
  );
$function$;

CREATE OR REPLACE FUNCTION public.admin_parts_overview()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'vehicles', (SELECT count(*) FROM public.vehicle_catalog_live),
    'partsOnFile', (SELECT count(*) FROM public.part_master WHERE catalog_decision IS DISTINCT FROM 'rejected'),
    'fitmentsOnFile', (SELECT count(*) FROM public.part_listing),
    'vehiclesWithParts', (
      SELECT count(DISTINCT l.vehicle_catalog_id) FROM public.part_listing l JOIN public.vehicle_catalog_live v ON v.id = l.vehicle_catalog_id
    ),
    'waiting', (
      (SELECT count(*) FROM public.part_master WHERE catalog_decision = 'pending')
      + public.car_jobs_waiting()
    ),
    'lastCatalogChangeAt', (
      SELECT max(ts) FROM (
        SELECT max(updated_at) AS ts FROM public.part_master
        UNION ALL
        SELECT max(verified_at) FROM public.part_listing
      ) times
    )
  );
$function$;

CREATE OR REPLACE FUNCTION public.catalog_coverage_matrix()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH base AS (
    SELECT
      vc.id,
      vc.make,
      vc.model,
      vc.chassis_code,
      vc.engine_code,
      vc.platform_id,
      vc.engine_family_id,
      vc.production_start_year,
      vc.production_end_year,
      COALESCE(d.vehicle_count, 0) AS demand,
      COALESCE(d.fleet_count, 0) AS fleet_count,
      COALESCE(r.ready, false) AS ready,
      COALESCE(r.cells, '{}'::jsonb) AS cells
    FROM public.vehicle_catalog_live vc
    LEFT JOIN public.catalog_variant_demand d ON d.variant_id = vc.id
    LEFT JOIN public.variant_parts_readiness r ON r.variant_id = vc.id
  )
  SELECT jsonb_build_object(
    'components', (SELECT jsonb_agg(k.op_code ORDER BY k.sort_order) FROM public.key_part k),
    'specKeys', jsonb_build_array(
      'wiper_driver_mm', 'wiper_passenger_mm', 'engine_oil_grade', 'battery_jis'
    ),
    'refreshedAt', (SELECT max(refreshed_at) FROM public.catalog_variant_demand),
    'inUseReadyPct', (
      SELECT CASE WHEN count(*) FILTER (WHERE demand > 0) = 0 THEN 0
        ELSE round(100.0 * count(*) FILTER (WHERE demand > 0 AND ready) / count(*) FILTER (WHERE demand > 0), 1)
      END
      FROM base
    ),
    'allReadyPct', (
      SELECT CASE WHEN count(*) = 0 THEN 0
        ELSE round(100.0 * count(*) FILTER (WHERE ready) / count(*), 1)
      END
      FROM base
    ),
    'variants', (
      SELECT COALESCE(jsonb_agg(row_json), '[]'::jsonb)
      FROM (
        SELECT jsonb_build_object(
          'variantId', b.id,
          'make', b.make,
          'model', b.model,
          'chassisCode', b.chassis_code,
          'engineCode', b.engine_code,
          'platformId', b.platform_id,
          'engineFamilyId', b.engine_family_id,
          'yearFrom', b.production_start_year,
          'yearTo', b.production_end_year,
          'demand', b.demand,
          'fleetCount', b.fleet_count,
          'ready', b.ready,
          'cells', b.cells,
          'specCells', (
            SELECT COALESCE(jsonb_object_agg(s.spec_key, s.value), '{}'::jsonb)
            FROM public.specs_for_variant(b.id, NULL) s
            WHERE s.sourced
              AND s.spec_key IN ('wiper_driver_mm', 'wiper_passenger_mm', 'engine_oil_grade', 'battery_jis')
          )
        ) AS row_json
        FROM base b
        ORDER BY b.demand DESC, b.make, b.model
      ) s
    )
  );
$function$;

-- 12. Only the server asks.
alter table public.key_part enable row level security;
alter table public.car_job enable row level security;
alter table public.car_job_gap enable row level security;
alter table public.book_search_words enable row level security;
revoke all on public.key_part from public, anon, authenticated;
revoke all on public.car_job from public, anon, authenticated;
revoke all on public.car_job_gap from public, anon, authenticated;
revoke all on public.book_search_words from public, anon, authenticated;
grant select, insert, update, delete on public.key_part to service_role;
grant select, insert, update, delete on public.car_job to service_role;
grant select, insert, update, delete on public.car_job_gap to service_role;
grant select, insert, update, delete on public.book_search_words to service_role;
revoke all on function private.key_part_kind(text, text, text) from public, anon, authenticated;
revoke all on function private.variant_parts_readiness_rows_for(uuid[]) from public, anon, authenticated;
revoke all on function private.variant_parts_readiness_rows() from public, anon, authenticated;
revoke all on function private.car_job_cars() from public, anon, authenticated;
revoke all on function private.car_job_books(uuid[]) from public, anon, authenticated;
revoke all on function private.car_build(public.vehicle_catalog) from public, anon, authenticated;
revoke all on function private.month_pairs(int4multirange) from public, anon, authenticated;
revoke all on function private.car_job_rows(uuid[]) from public, anon, authenticated;
revoke all on function private.car_part_state(text, boolean, jsonb, text[]) from public, anon, authenticated;
revoke all on function private.car_job_summary(uuid[]) from public, anon, authenticated;
revoke all on function private.car_job_face(public.vehicle_catalog) from public, anon, authenticated;
revoke all on function private.car_job_other(uuid[]) from public, anon, authenticated;
revoke all on function private.move_car_job(uuid, uuid) from public, anon, authenticated;
revoke all on function private.give_back_car_job(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.car_jobs(text, text) from public, anon, authenticated;
grant execute on function public.car_jobs(text, text) to service_role;
revoke all on function public.car_jobs_waiting() from public, anon, authenticated;
grant execute on function public.car_jobs_waiting() to service_role;
revoke all on function public.car_job(uuid) from public, anon, authenticated;
grant execute on function public.car_job(uuid) to service_role;
revoke all on function public.car_job_book(uuid, uuid) from public, anon, authenticated;
grant execute on function public.car_job_book(uuid, uuid) to service_role;
revoke all on function public.start_car_job(uuid, uuid) from public, anon, authenticated;
grant execute on function public.start_car_job(uuid, uuid) to service_role;
revoke all on function public.close_car_job_gap(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.close_car_job_gap(uuid, text, uuid) to service_role;
revoke all on function public.open_car_job_gap(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.open_car_job_gap(uuid, text, uuid) to service_role;
revoke all on function public.set_part_not_on_car(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.set_part_not_on_car(uuid, text, text, uuid) to service_role;
revoke all on function public.unset_part_not_on_car(uuid, text, boolean, uuid) from public, anon, authenticated;
grant execute on function public.unset_part_not_on_car(uuid, text, boolean, uuid) to service_role;
