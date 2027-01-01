-- ============================================================================
-- Lamps and right cars (migration *_lamps_and_right_cars.sql) - CHECK.
-- ONE transaction, ROLLED BACK at the end: every fixture book, car and value disappears.
--   L-1  every lamp name the live library threw out has a lamp now; a lamp already filed does not move.
--   L-2  a transfer or rear-differential oil is refused for a car without that part, and only for that car.
--   L-3  two sheets for two versions: each figure reaches its own version, a figure on both sheets reaches both.
--   L-4  an approved figure on a wrong car comes off it, and the other car keeps it.
--   L-5  the same lamp on two sheets for different cars is not "a repeat".
--   L-6  a later sheet printing an approved figure queues the book's cars again.
-- ============================================================================
begin;
create temp table lamps_results (id text, status text, label text) on commit drop;

create or replace function pg_temp.mm_check(p_id text, p_ok boolean, p_label text)
returns void language plpgsql as $fn$
declare v_status text := case when p_ok is true then 'PASS' else 'FAIL' end;
begin
  insert into pg_temp.lamps_results (id, status, label) values (p_id, v_status, p_label);
  raise notice '% % - %', p_id, v_status, p_label;
end;
$fn$;

create or replace function pg_temp.mm_can_fail(p_opposite boolean, p_label text)
returns void language plpgsql as $fn$
begin
  if coalesce(p_opposite, false) then
    raise exception 'CHECK FAILED: the test "%" cannot fail - it passes on the opposite outcome too.', p_label;
  end if;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Fixtures: books and cars of their own make and model, so nothing on live answers for them.
-- A fixture book COPIES a real manual row and only overrides the facts a check needs: every required column
-- (platform_id, extra_platform_ids, pages, page_from, page_to and the rest) keeps the copied row's own value.
-- ---------------------------------------------------------------------------
create or replace function pg_temp.lc_book(
  p_label text,
  p_from integer,
  p_to integer,
  p_model text,
  p_pages integer default null
) returns uuid language plpgsql as $fn$
declare
  v_base public.maintenance_manual%ROWTYPE;
  v_id uuid := gen_random_uuid();
  -- Two fixture books must never look like two copies of ONE edition (public.mm_decide_same_edition: same printed
  -- date and page count), or a second book could never agree with the first. Each label gets its own page count.
  v_pages integer := COALESCE(p_pages, 300 + (abs(hashtext(p_label)) % 700));
begin
  select * into v_base
  from public.maintenance_manual m
  where m.status <> 'rejected' and coalesce(m.make, '') not like 'LampsCars%'
  order by m.id
  limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no manual to copy a fixture book from';
  end if;
  insert into public.maintenance_manual
  select (jsonb_populate_record(null::public.maintenance_manual,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'title', 'Lamps and cars check book ' || p_label || ' (fixture)',
              'file_key', 'lampscars-check/' || v_id || '.pdf',
              'file_sha256', md5(random()::text) || md5(random()::text),
              'make', 'LampsCars Check',
              'model', p_model,
              'models', NULL,
              'market', 'JP',
              'model_codes', NULL,
              'engine_codes', NULL,
              'type_codes', NULL,
              'page_engine_cc', NULL,
              'powertrain', NULL,
              'doc_type', 'owners_manual',
              'page_offset', 0,
              'page_count', v_pages,
              'pages', jsonb_build_array(10, 11, 12),
              'page_from', 10,
              'page_to', 12,
              'year_from', p_from,
              'year_to', p_to,
              'month_from', 1,
              'month_to', 12,
              'printed_date', NULL,
              'uploaded_at', now() - interval '1 hour',
              'status', 'waiting_check',
              'checked_at', NULL,
              'checked_by', NULL))).*
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function pg_temp.lc_car(
  p_code text,
  p_model text,
  p_from integer,
  p_to integer,
  p_drive text default '2WD'
) returns uuid language plpgsql as $fn$
declare
  v_base public.vehicle_catalog%ROWTYPE;
  v_id uuid := gen_random_uuid();
begin
  select * into v_base
  from public.vehicle_catalog vc
  where vc.status = 'active' and vc.merged_into_id is null and coalesce(vc.make, '') not like 'LampsCars%'
  order by vc.id
  limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no car to copy a fixture car from';
  end if;
  insert into public.vehicle_catalog
  select (jsonb_populate_record(null::public.vehicle_catalog,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'make', 'LampsCars Check',
              'model', p_model,
              'platform_id', NULL,
              'chassis_code', p_code,
              'engine_code', 'SC-ENG',
              'engine_type', 'Petrol',
              'drivetrain', p_drive,
              'transmission', 'AT',
              'fuel_type', 'Petrol',
              'fuel_category', 'Gas',
              'fuel', 'petrol',
              'engine_type_source', 'owner',
              'engine_type_evidence', NULL,
              'engine_type_set_at', NULL,
              'market', 'JP',
              'market_source', 'manual',
              'market_evidence', 'Lamps and cars check fixture',
              'market_set_by', NULL,
              'market_set_at', now(),
              'status', 'active',
              'merged_into_id', NULL,
              'added_from_manual_id', NULL,
              'added_from_page', NULL,
              'production_start_year', p_from,
              'production_start_month', 1,
              'production_end_year', p_to,
              'production_end_month', 12,
              'engine_displacement_cc', 1500,
              'engine_displacement_l', 1.5,
              'engine_oil_capacity_l', NULL,
              'coolant_capacity_l', NULL,
              'fuel_tank_capacity', NULL))).*
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function pg_temp.lc_row(
  p_book uuid,
  p_kind text,
  p_key text,
  p_value jsonb,
  p_cars uuid[],
  p_applies text default null,
  p_page integer default 10
) returns uuid language plpgsql as $fn$
declare v_id uuid;
begin
  insert into public.maintenance_manual_spec_row
    (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids)
  values (p_book, p_kind, p_key, p_applies, p_value, p_page, 'draft', 'likely', p_cars)
  returning id into v_id;
  return v_id;
end;
$fn$;


create or replace function pg_temp.lc_read(p_book uuid, p_page integer, p_rows jsonb) returns integer language sql as $fn$
  select public.maintenance_manual_replace_page_specs(p_book, p_page, p_rows);
$fn$;

-- L-1
do $do$
declare r record;
begin
  for r in select * from (values
    ('アクティブコーナリングライト — ハロゲンバルブ', 'cornering_lamp'), ('Active cornering light', 'cornering_lamp'),
    ('アクセサリーランプ', 'accessory_lamp'), ('Accessory light', 'accessory_lamp'), ('スライドドア開閉灯', 'step_lamp'),
    ('スライドア開閉灯 — with second seat heater', 'step_lamp'), ('スライドドア・アウターカーテーシーライト', 'slide_door_outer_lamp'),
    ('サブドア照明灯 — LED sub door lamp equipped cars', 'sub_door_lamp'), ('フロントドア照明灯', 'door_courtesy_lamp'),
    ('カーゴスペース照明灯', 'luggage_room_lamp'), ('テールゲート照明灯', 'tailgate_lamp'), ('車暗灯', 'front_position'),
    ('車外ドアハンドルランプ', 'outside_handle_lamp'), ('車内ドアハンドルランプ', 'inside_handle_illumination'),
    ('助手席アッパーボックス照明灯', 'upper_box_lamp'), ('センターポケットランプ', 'center_pocket_lamp'),
    ('アンダートレイランプ', 'under_tray_lamp'), ('アンビエントランプ', 'ambient_lamp'), ('後部側方灯', 'side_marker'),
    ('Second seat lamp / Third seat lamp', 'second_third_seat_lamp'), ('コンソールボックスランプ', 'console_illumination'),
    ('Front seat foot lamp', 'footwell_illumination'),
    ('Accessory light / position', 'front_position'), ('Front fog lamp — with cornering light', 'front_fog'),
    ('Tailgate guide lamp', 'tailgate_guide_lamp'), ('Room lamp', 'room_lamp'), ('Second row', null)) v(printed, want)
  loop
    perform pg_temp.mm_check('L-1', private.mm_bulb_position_for(r.printed, null) is not distinct from r.want,
      r.printed || ' -> ' || coalesce(private.mm_bulb_position_for(r.printed, null), 'unknown'));
    perform pg_temp.mm_check('L-1', r.want is null or exists (select 1 from public.bulb_position b where b.code = r.want), coalesce(r.want, '-') || ' is on the list');
  end loop;
end;
$do$;

-- L-2
do $do$
declare
  v_book uuid := pg_temp.lc_book('oils', 2015, 2020, 'LC Oils');
  v_ff uuid := pg_temp.lc_car('LCFF', 'LC Oils', 2015, 2020, 'FF');
  v_two uuid := pg_temp.lc_car('LCFF', 'LC Oils', 2016, 2020, '2WD');
  v_fr uuid := pg_temp.lc_car('LCFR', 'LC Oils', 2015, 2020, 'FR');
  v_van uuid := pg_temp.lc_car('LCVAN', 'LC Oils', 2015, 2020, '2WD');
  v_four uuid := pg_temp.lc_car('LC4', 'LC Oils', 2015, 2020, '4WD');
  v_all uuid[] := array[v_ff, v_two, v_fr, v_van, v_four];
  v_diff uuid := pg_temp.lc_row(v_book, 'fluid', 'differential_oil_capacity_l', '{"value":"1.2","unit":"L"}', v_all);
  v_diff2 uuid := pg_temp.lc_row(v_book, 'fluid', 'differential_oil_grade', '{"value":"GL-5"}', v_all, '2WD');
  v_trans uuid := pg_temp.lc_row(v_book, 'fluid', 'transfer_oil_capacity_l', '{"value":"0.8","unit":"L"}', v_all);
  v_got uuid[];
begin
  select array_agg(c order by c) into v_got from unnest(v_all) c where private.mm_spec_wrong_car(v_diff, c) is not null;
  perform pg_temp.mm_check('L-2', v_got @> array[v_ff, v_two] and cardinality(v_got) = 2, 'rear differential oil: only the two front-wheel-drive cars are refused');
  select array_agg(c order by c) into v_got from unnest(v_all) c where private.mm_spec_wrong_car(v_trans, c) is not null;
  perform pg_temp.mm_check('L-2', cardinality(v_got) = 4 and not (v_four = any (v_got)), 'transfer oil: every two-wheel-drive car is refused, the 4WD car is not');
  perform pg_temp.mm_check('L-2', not exists (select 1 from unnest(v_all) c where private.mm_spec_wrong_car(v_diff2, c) is not null), 'a row that names 2WD is left alone');
  update public.maintenance_manual_spec_row set applies_to = '２ＷＤ車' where id = v_diff2;
  perform pg_temp.mm_check('L-2', private.mm_spec_wrong_car(v_diff2, v_ff) is null, 'nor one that names it in Japanese');
  perform private.mm_untick_uncovered_cars(v_book);
  perform pg_temp.mm_check('L-2', (select version_ids from public.maintenance_manual_spec_row where id = v_trans) = array[v_four], 'the waiting transfer oil keeps the 4WD car only');
  update public.maintenance_manual_spec_row set version_ids = '{}' where id in (v_trans, v_diff);
  perform pg_temp.mm_check('L-2', private.mm_set_aside_another_cars(v_book) = 0, 'a car of the book still takes them: nothing is set aside');
  update public.maintenance_manual_spec_row set version_ids = array[v_ff] where id = v_diff2;
  perform pg_temp.mm_check('L-2', private.mm_set_aside_another_cars(v_book) = 2, 'no car of the book takes them: both are set aside');
  perform pg_temp.mm_check('L-2', (select set_aside_kind = 'no_car' and reject_reason like '%no transfer%' from public.maintenance_manual_spec_row where id = v_trans), 'and each says why');
  update public.maintenance_manual_spec_row set status = 'draft', set_aside_kind = null, reject_reason = null, version_ids = array[v_four] where id = v_trans;
  perform pg_temp.mm_check('L-2', (select count(*) from public.maintenance_manual_spec_approve(v_trans, array[v_fr]) a where a.refused_reason like '%no transfer%') = 1, 'approving it on a rear-drive car is refused with the reason');
end;
$do$;

-- L-3 to L-6
do $do$
declare
  v_book uuid := pg_temp.lc_book('sheets', 2015, 2020, 'LC Van');
  v_plain uuid := pg_temp.lc_car('LCP1', 'LC Van', 2015, 2020);
  v_spada uuid := pg_temp.lc_car('LCS1', 'LC Van', 2015, 2020);
  v_both uuid := pg_temp.lc_car('LCB1', 'LC Van', 2015, 2020);
  v_all uuid[] := array[v_plain, v_spada, v_both];
  v_16 uuid; v_15 uuid; v_17 uuid; v_led uuid; v_5w uuid; v_c1 uuid; v_c2 uuid;
  v_msg text;
  v_n integer;
begin
  insert into private.mm_model_version values ('LampsCars Check', 'LC Van', 'Spada', array['spada', 'スパーダ'], array['LCS1'], array['LCP1']);
  v_n := pg_temp.lc_read(v_book, 10, jsonb_build_array(
    jsonb_build_object('kind','tyre','key','front','value',jsonb_build_object('size','195/65R15','pressure_kpa',220),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン')),
    jsonb_build_object('kind','tyre','key','front','value',jsonb_build_object('size','205/60R16','pressure_kpa',220),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン')),
    jsonb_build_object('kind','bulb','key','Front position lamp','value',jsonb_build_object('wattage_w','5'),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン')),
    jsonb_build_object('kind','bulb','key','Active cornering light','value',jsonb_build_object('wattage_w','35'),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン'))));
  select id into v_15 from public.maintenance_manual_spec_row where manual_id = v_book and value ->> 'size' = '195/65R15';
  select id into v_16 from public.maintenance_manual_spec_row where manual_id = v_book and value ->> 'size' = '205/60R16';
  select id into v_5w from public.maintenance_manual_spec_row where manual_id = v_book and key = 'Front position lamp';
  select id into v_c1 from public.maintenance_manual_spec_row where manual_id = v_book and key = 'Active cornering light';
  perform pg_temp.mm_check('L-3', v_n = 4 and private.mm_spec_wrong_car(v_15, v_spada) is null, 'a book with one sheet so far is every version''s');
  -- L-6: the 16-inch tyre is approved before the second sheet is read.
  update public.maintenance_manual_spec_row set status = 'active', verified_at = now() where id = v_16;
  delete from public.maintenance_manual_car_match where vehicle_catalog_id = any (v_all);
  v_n := pg_temp.lc_read(v_book, 11, jsonb_build_array(
    jsonb_build_object('kind','tyre','key','front','value',jsonb_build_object('size','205/55R17','pressure_kpa',220),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン スパーダ')),
    jsonb_build_object('kind','tyre','key','front','value',jsonb_build_object('size','205/60R16','pressure_kpa',220),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン スパーダ')),
    jsonb_build_object('kind','bulb','key','車幅灯','value',jsonb_build_object('is_led',true,'bulb_ref','LED'),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン スパーダ')),
    jsonb_build_object('kind','bulb','key','アクティブコーナリングライト','value',jsonb_build_object('wattage_w','35'),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン スパーダ'))));
  select id into v_17 from public.maintenance_manual_spec_row where manual_id = v_book and value ->> 'size' = '205/55R17';
  select id into v_led from public.maintenance_manual_spec_row where manual_id = v_book and key = '車幅灯';
  select id into v_c2 from public.maintenance_manual_spec_row where manual_id = v_book and key = 'アクティブコーナリングライト';
  perform pg_temp.mm_check('L-3', v_n = 3, 'the figure both sheets print is not stored twice (new rows: ' || v_n || ')');
  perform pg_temp.mm_check('L-3', (select cardinality(sheet_cars) from public.maintenance_manual_spec_row where id = v_16) = 2, 'it remembers both sheets');
  perform pg_temp.mm_check('L-3', not exists (select 1 from unnest(v_all) c where private.mm_spec_wrong_car(v_16, c) is not null), 'and is every version''s');
  perform pg_temp.mm_check('L-6', (select count(*) from public.maintenance_manual_car_match where vehicle_catalog_id = any (v_all)) = 3, 'the book''s cars are matched again');
  perform pg_temp.mm_check('L-3', private.mm_spec_wrong_car(v_15, v_spada) is not null and private.mm_spec_wrong_car(v_15, v_plain) is null, '15-inch: the plain car only');
  perform pg_temp.mm_check('L-3', private.mm_spec_wrong_car(v_17, v_plain) is not null and private.mm_spec_wrong_car(v_17, v_spada) is null, '17-inch: the Spada only');
  perform pg_temp.mm_check('L-3', private.mm_spec_wrong_car(v_15, v_both) is null and private.mm_spec_wrong_car(v_17, v_both) is null, 'a code sold as both versions is never narrowed');
  perform pg_temp.mm_check('L-3', (select count(*) from public.mm_manual_wrong_cars(v_book, v_all)) = 6, 'the placing question answers the same six');

  -- one page read again: a figure both sheets print stays both sheets', an old one with no name recorded stays everyone's
  update public.maintenance_manual_spec_row set status = 'draft' where id = v_16;
  perform pg_temp.lc_read(v_book, 10, jsonb_build_array(
    jsonb_build_object('kind','tyre','key','front','value',jsonb_build_object('size','205/60R16','pressure_kpa',220),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン')),
    jsonb_build_object('kind','tyre','key','front','value',jsonb_build_object('size','195/65R15','pressure_kpa',220),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン')),
    jsonb_build_object('kind','bulb','key','Active cornering light','value',jsonb_build_object('wattage_w','35'),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン'))));
  select id into v_16 from public.maintenance_manual_spec_row where manual_id = v_book and value ->> 'size' = '205/60R16';
  select id into v_15 from public.maintenance_manual_spec_row where manual_id = v_book and value ->> 'size' = '195/65R15';
  select id into v_c1 from public.maintenance_manual_spec_row where manual_id = v_book and key = 'Active cornering light';
  perform pg_temp.mm_check('L-3', (select cardinality(sheet_cars) from public.maintenance_manual_spec_row where id = v_16) = 2, 'a page read again keeps the other sheet''s name');
  update public.maintenance_manual_spec_row set status = 'active', sheet_cars = null where id = v_16;
  perform pg_temp.lc_read(v_book, 11, jsonb_build_array(
    jsonb_build_object('kind','tyre','key','front','value',jsonb_build_object('size','205/60R16','pressure_kpa',220),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン スパーダ')),
    jsonb_build_object('kind','tyre','key','front','value',jsonb_build_object('size','205/55R17','pressure_kpa',220),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン スパーダ')),
    jsonb_build_object('kind','bulb','key','車幅灯','value',jsonb_build_object('is_led',true,'bulb_ref','LED'),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン スパーダ')),
    jsonb_build_object('kind','bulb','key','アクティブコーナリングライト','value',jsonb_build_object('wattage_w','35'),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン スパーダ'))));
  perform pg_temp.mm_check('L-3', (select sheet_cars from public.maintenance_manual_spec_row where id = v_16) is null, 'an old approved figure is never narrowed by one page');
  select id into v_17 from public.maintenance_manual_spec_row where manual_id = v_book and value ->> 'size' = '205/55R17';
  select id into v_led from public.maintenance_manual_spec_row where manual_id = v_book and key = '車幅灯';
  select id into v_c2 from public.maintenance_manual_spec_row where manual_id = v_book and key = 'アクティブコーナリングライト';
  -- a figure no car took, printed by a second sheet too
  update public.maintenance_manual_spec_row set status = 'rejected', set_aside_kind = 'no_car', reject_reason = 'No car takes it.', version_ids = '{}', sheet_cars = array['x スパーダ'] where id = v_16;
  delete from public.maintenance_manual_car_match where vehicle_catalog_id = any (v_all);
  perform pg_temp.lc_read(v_book, 12, jsonb_build_array(
    jsonb_build_object('kind','tyre','key','front','value',jsonb_build_object('size','205/60R16','pressure_kpa',220),'version_ids',to_jsonb(v_all),'confidence','likely','sheet_cars',jsonb_build_array('ステップワゴン'))));
  perform pg_temp.mm_check('L-6', (select count(*) from public.maintenance_manual_car_match where vehicle_catalog_id = any (v_all)) = 3, 'a figure no car took is matched again once another sheet prints it');

  -- L-4: a 17-inch tyre already approved on all three.
  perform public.maintenance_manual_spec_approve(v_17, array[v_spada, v_both]);
  update public.maintenance_manual_spec_row set sheet_cars = null where id = v_17;
  begin
    perform public.maintenance_manual_car_match_extend(v_17, v_plain);
  exception when others then
    -- an approval with no person behind it cannot be extended by the audit rule on some databases
    raise notice 'extend: %', sqlerrm;
  end;
  update public.maintenance_manual_spec_row set sheet_cars = array['ステップワゴン スパーダ'] where id = v_17;
  perform pg_temp.mm_check('L-4', (select v_plain = any (version_ids) from public.maintenance_manual_spec_row where id = v_17)
    and exists (select 1 from public.vehicle_tyre where vehicle_catalog_id = v_plain and size = '205/55R17'), 'set-up: the wrong car holds the tyre');
  v_n := private.mm_take_off_wrong_cars(v_book);
  perform pg_temp.mm_check('L-4', v_n = 1 and not exists (select 1 from public.vehicle_tyre where vehicle_catalog_id = v_plain and size = '205/55R17'), 'it comes off the wrong car (' || v_n || ')');
  perform pg_temp.mm_check('L-4', exists (select 1 from public.vehicle_tyre where vehicle_catalog_id = v_spada and size = '205/55R17')
    and (select version_ids @> array[v_spada, v_both] and status = 'active' from public.maintenance_manual_spec_row where id = v_17), 'the right cars keep it');
  perform pg_temp.mm_check('L-4', private.mm_take_off_wrong_cars(v_book) = 0, 'a second pass finds nothing');
  begin
    perform public.maintenance_manual_car_match_extend(v_17, v_plain);
    v_msg := 'no error';
  exception when others then v_msg := sqlerrm;
  end;
  perform pg_temp.mm_check('L-4', v_msg like '%exclude that car%', 'the car match is refused in the words the worker knows (' || v_msg || ')');

  -- L-5
  perform private.mm_untick_uncovered_cars(v_book);
  perform pg_temp.mm_check('L-5', (select version_ids from public.maintenance_manual_spec_row where id = v_led) @> array[v_spada]
    and not ((select version_ids from public.maintenance_manual_spec_row where id = v_led) @> array[v_plain]), 'the LED position lamp waits on the Spada, not the plain car');
  perform pg_temp.mm_check('L-5', (select code from public.mm_decide_classify(v_book, null, null, null) where spec_row_id = v_c2) is distinct from 'duplicate_row',
    'the Spada''s cornering lamp is not a repeat of the plain car''s (got ' || coalesce((select code from public.mm_decide_classify(v_book, null, null, null) where spec_row_id = v_c2), '-') || ')');
  update public.maintenance_manual_spec_row set version_ids = array[v_both] where id in (v_c1, v_c2);
  perform pg_temp.mm_check('L-5', (select count(*) from public.mm_decide_classify(v_book, null, null, null) where code = 'duplicate_row') = 1, 'on the same car it still is');
end;
$do$;

-- L-7: a gearbox the book prints for another engine adds no car; the same words with the car's own engine do.
do $do$
declare
  v_body uuid := gen_random_uuid();
  v_book uuid := pg_temp.lc_book('gearbox', 2024, 2026, 'Lamps Gearbox');
  v_car uuid := pg_temp.lc_car('ZZL-71', 'Lamps Gearbox', 2024, 2026);
  v_pair uuid;
  v_out record;
begin
  insert into public.vehicle_platform (id, code, maker) values (v_body, 'ZZL7', 'LampsCars Check');
  update public.maintenance_manual set platform_id = v_body, extra_platform_ids = '{}' where id = v_book;
  update public.vehicle_catalog set platform_id = v_body, transmission = '6MT', engine_displacement_cc = 1995, engine_displacement_l = 2.0 where id = v_car;
  perform pg_temp.lc_row(v_book, 'fluid', 'transmission_fluid', '{"value":"HCF-2"}', '{}', 'CVT');
  v_pair := pg_temp.lc_row(v_book, 'fluid', 'coolant_capacity_l', '{"value":"5.72","unit":"L"}', '{}', '1.5 L engine model, CVT');
  select * into v_out from public.mm_add_missing_cars_from_book(v_book, null, 8);
  perform pg_temp.mm_check('L-7', v_out.cars_added = 0, 'a CVT printed for the 1.5 L engine makes no 2.0 L CVT car (added ' || v_out.cars_added || ')');
  update public.maintenance_manual_spec_row set applies_to = 'CVT, except 1.5 L engine model' where id = v_pair;
  perform pg_temp.mm_check('L-7', not private.mm_word_is_other_engines(v_book, 'gearbox_automatic', array[v_car]), '"except 1.5 L" is not the 1.5 L''s');
  update public.maintenance_manual_spec_row set applies_to = '1.5L/2.0L CVT' where id = v_pair;
  perform pg_temp.mm_check('L-7', not private.mm_word_is_other_engines(v_book, 'gearbox_automatic', array[v_car]), 'every size in a line is read');
  update public.maintenance_manual_spec_row set applies_to = '1.5リットル車 CVT' where id = v_pair;
  perform pg_temp.mm_check('L-7', private.mm_word_is_other_engines(v_book, 'gearbox_automatic', array[v_car]), 'リットル is a size');
  update public.maintenance_manual_spec_row set applies_to = 'CVT 1,496 cc' where id = v_pair;
  perform pg_temp.mm_check('L-7', private.mm_word_is_other_engines(v_book, 'gearbox_automatic', array[v_car])
    = (private.mm_spec_condition_for('fluid', 'coolant_capacity_l', 'CVT 1,496 cc', '{}'::jsonb) like '%gearbox_automatic%'), 'and so is cc');
  update public.maintenance_manual_spec_row set applies_to = '２.０Ｌ車 CVT' where id = v_pair;
  select * into v_out from public.mm_add_missing_cars_from_book(v_book, null, 8);
  perform pg_temp.mm_check('L-7', v_out.cars_added = 1 and exists (select 1 from public.vehicle_catalog where added_from_manual_id = v_book and transmission = 'CVT'),
    'printed for the car''s own 2.0 L engine it does (added ' || v_out.cars_added || ')');
  perform pg_temp.mm_check('L-7', not private.mm_word_is_other_engines(v_book, 'drive_4wd', array[v_car]), 'a word with no engine beside it is not held back');
end;
$do$;

do $do$
declare v_failed text; v_n integer;
begin
  select string_agg(r.id || ' ' || r.label, '; '), count(*) into v_failed, v_n from pg_temp.lamps_results r where r.status = 'FAIL';
  if v_n > 0 then raise exception 'LAMPS AND CARS CHECK FAILED: %', v_failed; end if;
end;
$do$;
select 'LAMPS AND CARS CHECK PASSED (' || count(*) || ' tests)' as result from pg_temp.lamps_results;
rollback;
