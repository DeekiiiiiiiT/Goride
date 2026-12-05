-- ============================================================================
-- BU-ENG-69 (Land Cruiser) — URJ202W, the one car the 2015–2020 Japanese books print, gets market JP
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026):
--   * 18 Toyota "Land Cruiser" books (all JP). The 7 books dated 2015-08 to 2020-06 print model code URJ202W;
--     ~249 of their values wait "no proven market yet". 0 approved.
--   * Catalogue: 78efd6bf URJ202W 1UR-FE 4WD 6AT SUV (family 198936cd, the same family as those books), no market.
--     URJ202 (0bdcf8b7), VJA300W, FJA300W, VJH300W already JP: left as they are.
--
-- WHAT THE BOOKS PRINT (pdf.js + apps/admin/public/pdfjs-cmaps; PDF page):
--   型式 URJ202W 1UR-FE（4.6L ガソリン） 4WD（4 輪駆動） — the only row of the 車両仕様 table, in every book:
--   landcruiser_201508.pdf p.540, _201608 p.540, _201703 p.540, _201708 p.544, _201808 p.546,
--   _201908 p.548, _202006 p.550.
--
--   The 4 older books (landcruiser_201007 p.425, _201201 p.483, _201301 p.490, _201308 p.490) print the same row
--   as "URJ202" (no W). mm_manual_covers_car already treats URJ202 = URJ202W, so after this they fill URJ202W too
--   (trial, rolled back: 11 books cover it). Right car, same engine and drive. URJ202 (0bdcf8b7) and URJ202W are
--   then two catalogue rows for one car — housekeeping, not changed here.
--
-- WHAT THIS DOES: URJ202W gets market JP (source 'manual', the page as evidence) and is queued. Nothing else changes.
-- ============================================================================

begin;

do $do$
declare
  v_car uuid := '78efd6bf-b6a9-4b0e-ba7d-6c9af9f611f6';
  v_ev text := '型式 URJ202W 1UR-FE（4.6L ガソリン） 4WD（4 輪駆動） — the only row of the 車両仕様 型式 table in every Land Cruiser owner''s manual (JP) from 2015-08 to 2020-06, e.g. landcruiser_201508.pdf PDF p. 540 and landcruiser_202006.pdf PDF p. 550';
  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_landcruiser%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Land Cruiser audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select to_jsonb(c) into v_row from public.vehicle_catalog c
  where c.id = v_car and c.make = 'Toyota' and c.model = 'Land Cruiser' and upper(c.chassis_code) = 'URJ202W'
    and c.engine_code = '1UR-FE' and c.market is null and c.merged_into_id is null;
  if v_row is null then
    raise exception 'URJ202W is not the no-market row read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual
  where make = 'Toyota' and model = 'Land Cruiser' and market = 'JP' and 'URJ202W' = any(model_codes);
  if v_n <> 7 then
    raise exception 'the URJ202W Land Cruiser books are % JP rows, not the 7 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model = 'Land Cruiser' and 'URJ202W' = any(m.model_codes) and r.status = 'active';
  if v_n <> 0 then
    raise exception '% URJ202W value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_landcruiser_market_before', 'vehicle_catalog', v_car::text, v_row, null);
  update public.vehicle_catalog
     set market = 'JP', market_source = 'manual', market_set_at = now(), market_evidence = v_ev, updated_at = now()
   where id = v_car;
  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = v_car;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_landcruiser_market_set', 'vehicle_catalog', v_car::text, null, v_row);

  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  values (v_car, now(), 0, null)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  raise notice 'BU-ENG-69 Land Cruiser: URJ202W set JP and queued.';
end
$do$;

commit;
