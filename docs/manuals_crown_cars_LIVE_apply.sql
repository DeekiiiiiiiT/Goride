-- ============================================================================
-- BU-ENG-69 (Crown crossover) — the A25A-FXS cars the 2022+ Crown books print: AZSH35 and AZSH34
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026):
--   * 5 Crown books (family e829e4b1, hev, engine_codes [A25A-FXS, T24A-FTS]) carry model_codes [AZSH35, TZSH35]
--     (2022-07 … 2025-04) or [AZSH34, TZSH35] (2026-08). The catalogue has only TZSH35 (c4f2f9cc, T24A-FTS), so the
--     62 values tagged "A25A-FXS" wait "covers none". 0 approved.
--
-- WHAT THE BOOKS PRINT (車両仕様, PDF page):
--   CROWN_OM_JP_M30J97V_1_2210 p.547: AZSH35 A25A-FXS（2.5L ガソリン）3NM / 4NM 4WD; TZSH35 T24A-FTS 1ZM / 1YM 4WD.
--   CROWN-CROSSOVER-HEV_OM_JP_M30K52V_1_2608 p.533: AZSH34 A25A-FXS（2.5L ガソリン）1VM / 4NM 4WD; TZSH35.
--
-- WHAT THIS DOES:
--   1. Adds AZSH35 (2022-07 → 2026-07) and AZSH34 (from 2026-08): A25A-FXS (3e1d9e28) 2487 cc petrol hybrid 4WD,
--      market JP, body / generation / doors copied from TZSH35. Gearbox and fuel grade left blank (the table prints
--      neither for the A25A-FXS). Keeping them apart: both checks (database and worker) let any car in the book's own
--      family through whatever its 型式, and the 2022–2025 books have no end date. So AZSH35 sits in family e829e4b1 and
--      ends 2026-07 (the 2026-08 book prints AZSH34 in its place), and AZSH34 gets no family — the 2026 book reaches it
--      by its 型式, the older books (which do not print AZSH34) never do. Trial: 2022–2025 books → AZSH35 + TZSH35,
--      2026 book → AZSH34 + TZSH35.
--   2. Queues every Crown car in family e829e4b1.
-- ============================================================================

begin;

do $do$
declare
  v_twin uuid := 'c4f2f9cc-a984-4549-91b9-73d3f5ab5b04';
  v_eng uuid := '3e1d9e28-7011-49af-95ab-191cb2a467cf';
  v_b35 uuid := '8fd5405c-693d-4ddb-be5d-91d88e3cdea1';
  v_b34 uuid := 'a4939836-fecc-4f8f-b42a-d78608464843';
  v_35 uuid := gen_random_uuid();
  v_34 uuid := gen_random_uuid();
  v_ev35 text := 'AZSH35 A25A-FXS（2.5L ガソリン）3NM / 4NM 4WD — Crown owner''s manual (JP): CROWN_OM_JP_M30J97V_1_2210.pdf PDF p. 547';
  v_ev34 text := 'AZSH34 A25A-FXS（2.5L ガソリン）1VM / 4NM 4WD — Crown Crossover owner''s manual (JP): CROWN-CROSSOVER-HEV_OM_JP_M30K52V_1_2608.pdf PDF p. 533';
  v_fam uuid;
  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_crown%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Crown audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.vehicle_catalog where make = 'Toyota' and upper(coalesce(chassis_code, '')) in ('AZSH35', 'AZSH34');
  if v_n <> 0 then
    raise exception '% AZSH35 / AZSH34 car(s) already exist. Nothing changed.', v_n;
  end if;
  select to_jsonb(c) into v_row from public.vehicle_catalog c
  where c.id = v_twin and c.make = 'Toyota' and c.model = 'Crown' and upper(c.chassis_code) = 'TZSH35' and c.market = 'JP' and c.powertrain = 'hev';
  if v_row is null then
    raise exception 'TZSH35 c4f2f9cc is not the row read on 2 Dec. Nothing changed.';
  end if;
  v_fam := (v_row ->> 'platform_id')::uuid;
  select count(*) into v_n from public.maintenance_manual
  where (id = v_b35 and model_codes = array['AZSH35', 'TZSH35'] and year_from = 2022 and month_from = 7)
     or (id = v_b34 and model_codes = array['AZSH34', 'TZSH35'] and year_from = 2026 and month_from = 8);
  if v_n <> 2 then
    raise exception 'the 2022 / 2026 Crown books are not the rows read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.engine_family where id = v_eng and upper(code) = 'A25A-FXS';
  if v_n <> 1 then
    raise exception 'the engine family A25A-FXS is not the row this file guards. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.platform_id = v_fam and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Crown value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  -- 1. AZSH35 and AZSH34.
  insert into public.vehicle_catalog (
    id, make, model, chassis_code, engine_code, engine_family_id, engine_displacement_cc, engine_displacement_l,
    fuel, fuel_type, fuel_category, drivetrain, body_type, doors, vehicle_class, generation, powertrain,
    production_start_year, production_start_month, production_end_year, production_end_month,
    platform_id, market, market_source, market_evidence, market_set_at, added_from_manual_id,
    source, status, created_at, updated_at
  )
  select x.id, c.make, c.model, x.code, 'A25A-FXS', v_eng, 2487, 2.5,
    c.fuel, c.fuel_type, c.fuel_category, c.drivetrain, c.body_type, c.doors, c.vehicle_class, c.generation, c.powertrain,
    x.y, x.m, x.ey, x.em, x.fam, 'JP', 'manual', x.ev, now(), x.book,
    'manual', 'active', now(), now()
  from public.vehicle_catalog c
  cross join (values (v_35, 'AZSH35', 2022, 7::smallint, 2026, 7::smallint, v_fam, v_ev35, v_b35),
                    (v_34, 'AZSH34', 2026, 8::smallint, null::integer, null::smallint, null::uuid, v_ev34, v_b34)) x(id, code, y, m, ey, em, fam, ev, book)
  where c.id = v_twin;
  for v_row in select to_jsonb(c) from public.vehicle_catalog c where c.id in (v_35, v_34) loop
    insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
    values (null, 'bu_eng_69_crown_car_created', 'vehicle_catalog', v_row ->> 'id', null, v_row);
    if v_row ->> 'powertrain' is distinct from 'hev' or v_row ->> 'powertrain_status' is distinct from 'derived' then
      raise exception '% did not derive as a hybrid (% / %). Nothing changed.',
        v_row ->> 'chassis_code', v_row ->> 'powertrain', v_row ->> 'powertrain_status';
    end if;
  end loop;

  -- Each book reaches only the A25A-FXS car it prints.
  select count(*) into v_n from public.maintenance_manual m
  where m.platform_id = v_fam and m.model_codes is not null
    and ((m.id = v_b34) = (public.mm_manual_covers_car(m.id, v_35) is not null))
    and ((m.id = v_b34) = (public.mm_manual_covers_car(m.id, v_34) is null));
  if v_n <> (select count(*) from public.maintenance_manual m where m.platform_id = v_fam and m.model_codes is not null) then
    raise exception 'the Crown books do not each reach only the A25A-FXS car they print. Nothing changed.';
  end if;

  -- 2. Queue every Crown car of the family, and AZSH34.
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c where (c.platform_id = v_fam or c.id = v_34) and c.merged_into_id is null
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  get diagnostics v_n = row_count;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_crown_cars_queued', 'maintenance_manual_car_match', null, null,
          jsonb_build_object('cars', v_n, 'reason', 'BU-ENG-69: AZSH35 / AZSH34 from the Crown books'));
  raise notice 'BU-ENG-69 Crown: 2 cars added, % queued.', v_n;
end
$do$;

commit;
