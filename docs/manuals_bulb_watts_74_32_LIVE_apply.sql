-- ============================================================================
-- 74-32 — bulbs: the printed wattage instead of "Unknown"  (owner pastes this whole file once, Supabase SQL editor)
-- Live project csfllzzastacofsvcdsc. Trial on live 3 Dec (rolled back) passed: 75 values, 205 car rows, 366 books / 380 pages.
-- PART 1 is migration 20261203025843_mm_bulb_watts_approve. PART 2 + 3 are data only.
-- ============================================================================

-- PART 1 — MIGRATION: a bulb printed with only its wattage can be saved and approved
-- 74-32 (3 Dec 2026): a bulb the page prints with only its wattage can be approved.
-- The reader keeps such a lamp as {"watts": 21} with no bulb number (BU-ENG-57, live 1 Dec), but this function still
-- refused any bulb without a bulb_ref ("a bulb value needs the bulb the page prints"), so those values could never be
-- approved. Now: the word Unknown is no bulb; watts come from wattage_w or watts; a bulb needs a bulb number, a
-- wattage or LED. vehicle_bulb.bulb_ref is NOT NULL, so a watts-only lamp stores '' there and its watts in wattage_w.
-- Body otherwise unchanged from 20261201021821 (live body md5 3fb96192355f2764f7912b103273454e checked 3 Dec).

-- The car's bulb row: a bulb number, a printed wattage, or LED (a watts-only lamp keeps bulb_ref empty).
ALTER TABLE public.vehicle_bulb DROP CONSTRAINT IF EXISTS vehicle_bulb_bulb_ref_check;
ALTER TABLE public.vehicle_bulb ADD CONSTRAINT vehicle_bulb_bulb_ref_check
  CHECK (length(btrim(bulb_ref)) >= 1 OR length(btrim(COALESCE(wattage_w, ''))) >= 1 OR is_led);

CREATE OR REPLACE FUNCTION public.maintenance_manual_spec_approve(
  p_spec_id uuid,
  p_version_ids uuid[] DEFAULT NULL::uuid[],
  p_actor uuid DEFAULT NULL::uuid
)
RETURNS TABLE(written_version_id uuid, target_table text, old_value text, new_value text, changed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_watts text;
  r public.maintenance_manual_spec_row%ROWTYPE;
  m public.maintenance_manual%ROWTYPE;
  v_ids uuid[];
  v_id uuid;
  v_printed integer;
  v_text text;
  v_old text;
  v_target text;
  v_note text;
  v_before jsonb;
  v_after jsonb;
  v_reason text;
  v_newer text;
  v_key text;
BEGIN
  SELECT * INTO r FROM public.maintenance_manual_spec_row s WHERE s.id = p_spec_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'spec row % not found', p_spec_id;
  END IF;

  SELECT * INTO m FROM public.maintenance_manual mm WHERE mm.id = r.manual_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'manual % not found', r.manual_id;
  END IF;

  IF r.status <> 'draft' THEN
    RAISE EXCEPTION 'this value is already %', r.status
      USING HINT = 'Only a draft can be approved.';
  END IF;

  v_ids := COALESCE(NULLIF(p_version_ids, ARRAY[]::uuid[]), r.version_ids);
  IF v_ids IS NULL OR cardinality(v_ids) = 0 THEN
    RAISE EXCEPTION 'choose at least one version for this value'
      USING HINT = 'A value is written to catalogue versions, never to the whole model.';
  END IF;

  -- Which figure this coolant line is: the engine's, the power control unit's, the intercooler's or the fuel-cell
  -- stack's (BU-ENG-41). Each keeps its own key, so none is ever written over the car's main coolant.
  v_key := public.mm_spec_key_for(r.key, r.applies_to);

  v_printed := r.evidence_page - COALESCE(m.page_offset, 0);
  v_note := format(
    'Read from %s (%s), printed page %s.',
    m.title,
    COALESCE(m.market, 'market unknown'),
    v_printed
  );

  FOREACH v_id IN ARRAY v_ids LOOP
    v_reason := public.mm_manual_covers_car(m.id, v_id);
    IF v_reason IS NOT NULL THEN
      RAISE EXCEPTION 'this book does not cover that car: %', v_reason
        USING HINT = 'A value can only be written to a car the book is for (its model, its dates, its engine).';
    END IF;

    v_newer := public.mm_newer_edition_value(r.id, v_id);
    IF v_newer IS NOT NULL THEN
      RAISE EXCEPTION 'a newer edition already gives this figure for that car: %', v_newer
        USING HINT = 'The newest edition that covers a car wins; this older book stays as evidence.';
    END IF;

    v_old := NULL;
    v_target := NULL;
    v_before := NULL;
    v_after := NULL;

    -- --- a plain catalogue column: oil capacity, coolant capacity, fuel tank -------------------------
    IF r.kind IN ('fluid', 'fuel')
       AND v_key IN ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity') THEN
      v_target := 'vehicle_catalog';
      v_text := btrim(COALESCE(r.value ->> 'value', ''));
      IF v_text = '' THEN
        RAISE EXCEPTION 'the value for % is empty', r.key;
      END IF;

      EXECUTE format('SELECT %I::text FROM public.vehicle_catalog WHERE id = $1', r.key)
        INTO v_old USING v_id;
      EXECUTE format('UPDATE public.vehicle_catalog SET %I = $1::numeric WHERE id = $2', r.key)
        USING v_text, v_id;

      v_before := jsonb_build_object('column', r.key, 'value', v_old);
      v_after := jsonb_build_object(
        'column', r.key, 'value', v_text, 'spec_key', r.key,
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := v_text;
      changed := v_old IS DISTINCT FROM v_text;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text, v_before, v_after);

      -- The same value kept as a named spec on this version (an older import) takes the maker's number too.
      UPDATE public.catalog_spec_value s
      SET value = v_text,
          evidence_url = 'r2:private/' || m.file_key,
          verified_by = p_actor,
          verified_at = now(),
          trust = 'confirmed',
          trust_route = 'maker_document',
          source_note = v_note
      WHERE s.scope = 'variant' AND s.spec_key = r.key AND s.vehicle_catalog_id = v_id;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- tyres: one row per position and size -------------------------------------------------------
    IF r.kind = 'tyre' THEN
      v_target := 'vehicle_tyre';
      v_text := btrim(COALESCE(r.value ->> 'size', ''));
      IF v_text = '' OR r.key NOT IN ('front', 'rear', 'spare') THEN
        RAISE EXCEPTION 'a tyre value needs a position (front/rear/spare) and a size';
      END IF;

      SELECT concat_ws(' ', t.size, t.pressure_kpa || ' kPa')
        INTO v_old
      FROM public.vehicle_tyre t
      WHERE t.vehicle_catalog_id = v_id
        AND t.position = r.key
      ORDER BY (t.is_optional = COALESCE((r.value ->> 'is_optional')::boolean, false)) DESC, t.size
      LIMIT 1;

      INSERT INTO public.vehicle_tyre (
        vehicle_catalog_id, position, size, load_speed_index, wheel_size, pressure_kpa, is_optional,
        source_note, evidence_url, manual_id, evidence_page
      ) VALUES (
        v_id,
        r.key,
        v_text,
        NULLIF(btrim(COALESCE(r.value ->> 'load_speed_index', '')), ''),
        NULLIF(btrim(COALESCE(r.value ->> 'wheel_size', '')), ''),
        NULLIF(btrim(COALESCE(r.value ->> 'pressure_kpa', '')), '')::integer,
        COALESCE((r.value ->> 'is_optional')::boolean, false),
        v_note,
        'r2:private/' || m.file_key,
        m.id,
        r.evidence_page
      )
      ON CONFLICT (vehicle_catalog_id, position, size) DO UPDATE
      SET load_speed_index = EXCLUDED.load_speed_index,
          wheel_size = EXCLUDED.wheel_size,
          pressure_kpa = EXCLUDED.pressure_kpa,
          is_optional = EXCLUDED.is_optional,
          source_note = EXCLUDED.source_note,
          evidence_url = EXCLUDED.evidence_url,
          manual_id = EXCLUDED.manual_id,
          evidence_page = EXCLUDED.evidence_page,
          updated_at = now();

      v_after := jsonb_build_object(
        'position', r.key, 'size', v_text,
        'pressure_kpa', r.value ->> 'pressure_kpa',
        'is_optional', COALESCE((r.value ->> 'is_optional')::boolean, false),
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := concat_ws(' ', v_text, COALESCE(r.value ->> 'pressure_kpa', '') || ' kPa');
      changed := true;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
        jsonb_build_object('position', r.key, 'value', v_old), v_after);
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- bulbs: one row per lamp position -----------------------------------------------------------
    IF r.kind = 'bulb' THEN
      v_target := 'vehicle_bulb';
      v_text := btrim(COALESCE(r.value ->> 'bulb_ref', ''));
      -- 74-32: the word Unknown is not a bulb; a lamp table that prints only watts is stored as its watts (BU-ENG-57).
      IF v_text ~* '^[[:space:]]*unknown[[:space:]]*$' THEN
        v_text := '';
      END IF;
      v_watts := btrim(regexp_replace(COALESCE(r.value ->> 'wattage_w', r.value ->> 'watts', ''), '[[:space:]]*W$', '', 'i'));
      IF v_text = '' AND v_watts = '' AND NOT COALESCE((r.value ->> 'is_led')::boolean, false) THEN
        RAISE EXCEPTION 'a bulb value needs the bulb or the wattage the page prints';
      END IF;

      SELECT NULLIF(concat_ws(' ', NULLIF(b.bulb_ref, ''), b.wattage_w || ' W'), '') INTO v_old
      FROM public.vehicle_bulb b
      WHERE b.vehicle_catalog_id = v_id AND b.position = r.key;

      INSERT INTO public.vehicle_bulb (
        vehicle_catalog_id, position, bulb_ref, wattage_w, is_led, grade_note, source_note,
        evidence_url, manual_id, evidence_page
      ) VALUES (
        v_id,
        r.key,
        v_text,
        NULLIF(v_watts, ''),
        COALESCE((r.value ->> 'is_led')::boolean, false),
        NULLIF(btrim(COALESCE(r.value ->> 'grade_note', '')), ''),
        v_note,
        'r2:private/' || m.file_key,
        m.id,
        r.evidence_page
      )
      ON CONFLICT (vehicle_catalog_id, position) DO UPDATE
      SET bulb_ref = EXCLUDED.bulb_ref,
          wattage_w = EXCLUDED.wattage_w,
          is_led = EXCLUDED.is_led,
          grade_note = EXCLUDED.grade_note,
          source_note = EXCLUDED.source_note,
          evidence_url = EXCLUDED.evidence_url,
          manual_id = EXCLUDED.manual_id,
          evidence_page = EXCLUDED.evidence_page,
          updated_at = now();

      v_after := jsonb_build_object(
        'position', r.key, 'bulb_ref', v_text,
        'wattage_w', NULLIF(v_watts, ''),
        'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
        'printed_page', v_printed, 'spec_row_id', r.id
      );
      written_version_id := v_id;
      target_table := v_target;
      old_value := v_old;
      new_value := NULLIF(concat_ws(' ', NULLIF(v_text, ''), NULLIF(v_watts, '') || ' W'), '');
      changed := v_old IS DISTINCT FROM new_value;
      PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
        jsonb_build_object('position', r.key, 'value', v_old), v_after);
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- --- everything else is a named spec value on the version ---------------------------------------
    v_target := 'catalog_spec_value';
    v_text := btrim(COALESCE(r.value ->> 'value', ''));
    IF v_text = '' THEN
      RAISE EXCEPTION 'the value for % is empty', v_key;
    END IF;

    SELECT s.value INTO v_old
    FROM public.catalog_spec_value s
    WHERE s.scope = 'variant' AND s.spec_key = v_key AND s.vehicle_catalog_id = v_id;

    INSERT INTO public.catalog_spec_value (
      spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_by, verified_at,
      trust, trust_route, source_note
    ) VALUES (
      v_key, 'variant', v_id, v_text, 'r2:private/' || m.file_key, p_actor, now(),
      'confirmed', 'maker_document',
      v_note || COALESCE(' ' || NULLIF(btrim(COALESCE(r.value ->> 'note', '')), ''), '')
    )
    ON CONFLICT (spec_key, vehicle_catalog_id) WHERE scope = 'variant' DO UPDATE
    SET value = EXCLUDED.value,
        evidence_url = EXCLUDED.evidence_url,
        verified_by = EXCLUDED.verified_by,
        verified_at = EXCLUDED.verified_at,
        trust = EXCLUDED.trust,
        trust_route = EXCLUDED.trust_route,
        source_note = EXCLUDED.source_note;

    v_after := jsonb_build_object(
      'spec_key', v_key, 'value', v_text,
      'vehicle_catalog_id', v_id, 'manual_id', m.id, 'pdf_page', r.evidence_page,
      'printed_page', v_printed, 'spec_row_id', r.id
    );
    written_version_id := v_id;
    target_table := v_target;
    old_value := v_old;
    new_value := v_text;
    changed := v_old IS DISTINCT FROM v_text;
    PERFORM public.mm_spec_history(p_actor, v_target, v_id::text,
      jsonb_build_object('spec_key', v_key, 'value', v_old), v_after);
    RETURN NEXT;
  END LOOP;

  UPDATE public.maintenance_manual_spec_row
  SET status = 'active',
      confidence = 'confirmed',
      version_ids = v_ids,
      verified_by = p_actor,
      verified_at = now(),
      updated_at = now()
  WHERE id = p_spec_id;
END;
$function$;

-- ============================================================================
-- PART 2 — DATA: the 75 approved bulb values that say "Unknown" get the wattage their book prints
-- ============================================================================
-- Read 3 Dec 2026 from each book's own lamp table (pdf.js + CJK cmaps; the EU book through the stored page):
--   C-HR JP 2017 (c-hr_hybrid_201612.pdf p.420), 2018 (c-hr_hybrid_201805.pdf p.432), 2019 (c-hr_201805.pdf p.393),
--   2022 (C-HR-HEV_OM_JP_M10606_1_2208.pdf p.485): front/rear turn 21, back-up 16, number plate 5, rear fog 21,
--   front interior/personal 5, rear interior 8, vanity 8, luggage 5.
--   C-HR EU (OM10571E p.839): the same, plus side turn 5.
--   Pixis Van 2026 (PIXIS-VAN_OM_JP_MB5285_1_2606.pdf p.409): front/side turn 21, rear turn 21, back-up 16,
--   number plate 5, room lamp 8, luggage (荷室灯) 8.
--   Roomy 2019 (p.453) / 2021 (p.529): front turn 21, side turn 5, rear turn 21, back-up 16, number plate 5,
--   front personal 5, room lamp 8, deck side lamps 5, luggage 5, rear seat step lamp 5.
-- The approved value keeps its cars; only "Unknown" becomes the printed watts, on the value and on its cars.

begin;

do $do$
declare
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'mm_74_32%';
  if v_n > 0 then raise exception '74-32 audit rows already exist (%): already applied. Nothing changed.', v_n; end if;

  create temp table t_fix on commit drop as
  select r.id, r.manual_id, r.key, r.version_ids, r.value as old_value,
    case
      when r.manual_id = 'd5ff127b-96c8-4d82-b702-a79ad16af243' then
        case when r.key ~* 'turn signal' then 21 when r.key ~* 'back-up' then 16 when r.key ~* 'licen[cs]e plate' then 5
             when r.key ~* 'room lamp' then 8 when r.key ~* 'luggage' then 8 end
      when r.manual_id in ('8d01c2c7-df29-437e-85a9-e5d93fdeb7aa', 'a9a56b3f-d01a-4199-bb99-daddb1baa356') then
        case when r.key ~* 'side turn' then 5 when r.key ~* 'turn signal' then 21 when r.key ~* 'back-up' then 16
             when r.key ~* 'licen[cs]e plate' then 5 when r.key ~* 'front personal' then 5
             when r.key ~* 'room lamp' and r.key !~* 'luggage' then 8 when r.key ~* 'deck side' then 5
             when r.key ~* 'luggage' then 5 when r.key ~* 'step lamp' then 5 end
      when r.manual_id in ('4f3269da-803c-41d7-9dd2-349101c6be27', '04e225a9-5f60-4eb3-b32b-a7d9863362b0',
                           '192648b3-ff93-41d1-b08b-674a29e21843', 'c89ad743-ef84-4cb7-b2bd-2710b8083d7f',
                           '82eb6ba9-4ad4-4700-8707-ae4a6af3c248') then
        case when r.key ~* 'side turn' then 5 when r.key ~* 'turn signal' then 21 when r.key ~* 'back-up' then 16
             when r.key ~* 'licen[cs]e plate' then 5 when r.key ~* 'rear fog' then 21
             when r.key ~* 'front interior|personal' then 5 when r.key ~* 'rear interior' then 8
             when r.key ~* 'vanity' then 8 when r.key ~* 'luggage' then 5 end
    end as watts
  from public.maintenance_manual_spec_row r
  where r.kind = 'bulb' and r.status = 'active' and r.set_aside_kind is null
    and coalesce(r.value->>'bulb_ref', '') ilike 'unknown' and coalesce(r.value->>'wattage_w', '') = '';

  select count(*) into v_n from t_fix;
  if v_n <> 75 then raise exception 'expected the 75 approved Unknown bulb values; found %. Nothing changed.', v_n; end if;
  select count(*) into v_n from t_fix where watts is null;
  if v_n > 0 then raise exception '% approved Unknown bulb value(s) have no printed wattage in this file. Nothing changed.', v_n; end if;
  select count(*) into v_n from public.vehicle_bulb b join t_fix f
    on b.manual_id = f.manual_id and b.position = f.key and b.vehicle_catalog_id = any(f.version_ids)
    where b.bulb_ref = 'Unknown' and b.wattage_w is null;
  if v_n <> 205 then raise exception 'expected the 205 car bulb rows those values wrote; found %. Nothing changed.', v_n; end if;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'mm_74_32_bulb_watts', 'maintenance_manual_spec_row', f.id,
         jsonb_build_object('value', f.old_value),
         jsonb_build_object('value', jsonb_build_object('watts', f.watts))
  from t_fix f;

  update public.maintenance_manual_spec_row r
  set value = jsonb_build_object('watts', f.watts), updated_at = now()
  from t_fix f where r.id = f.id;

  update public.vehicle_bulb b
  set bulb_ref = '', wattage_w = f.watts::text, grade_note = null, updated_at = now()
  from t_fix f
  where b.manual_id = f.manual_id and b.position = f.key and b.vehicle_catalog_id = any(f.version_ids)
    and b.bulb_ref = 'Unknown' and b.wattage_w is null;

  select count(*) into v_n from public.vehicle_bulb where bulb_ref ilike 'unknown';
  if v_n > 0 then raise exception 'after the fix % car bulb row(s) still say Unknown. Rolled back.', v_n; end if;
  select count(*) into v_n from public.maintenance_manual_spec_row
    where kind = 'bulb' and status = 'active' and coalesce(value->>'bulb_ref', '') ilike 'unknown';
  if v_n > 0 then raise exception 'after the fix % approved bulb value(s) still say Unknown. Rolled back.', v_n; end if;
end $do$;

-- ============================================================================
-- PART 3 — the waiting books read before 1 Dec 19:21 UTC: read their bulb page again
-- ============================================================================
-- 366 books / 380 pages still hold "Unknown" bulb drafts from the old reader. The reader live since 1 Dec (BU-ENG-57)
-- keeps the printed watts. Reading a page again replaces only that page's waiting values; approved values are never
-- touched (maintenance_manual_spec_row save rule).
do $do$
declare
  b record;
  v_books integer := 0;
  v_pages integer := 0;
begin
  for b in
    select r.manual_id, array_agg(distinct r.evidence_page order by r.evidence_page) as pages
    from public.maintenance_manual_spec_row r
    join public.maintenance_manual m on m.id = r.manual_id
    where r.kind = 'bulb' and r.status = 'draft'
      and coalesce(r.value->>'bulb_ref', '') ilike 'unknown' and coalesce(r.value->>'wattage_w', '') = ''
      and m.status <> 'rejected'
      and r.evidence_page = any(m.pages)
    group by r.manual_id
  loop
    v_pages := v_pages + public.maintenance_manual_queue_pages(b.manual_id, b.pages);
    v_books := v_books + 1;
  end loop;
  if v_books < 300 then raise exception 'only % books queued (expected about 366). Rolled back.', v_books; end if;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'mm_74_32_done', 'maintenance_manual_spec_row', null,
          jsonb_build_object('approved_bulbs_fixed', 75, 'car_bulb_rows_fixed', 205),
          jsonb_build_object('books_read_again', v_books, 'pages_read_again', v_pages));
end $do$;

commit;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261203025843', 'mm_bulb_watts_approve') ON CONFLICT (version) DO NOTHING;
