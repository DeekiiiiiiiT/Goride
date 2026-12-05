-- ============================================================================
-- BU-ENG-69 (Hilux) — the one Hilux car the Japanese books print gets market JP
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (read-only, 2 Dec 2026 ~03:40 UTC):
--   * 11 Toyota "Hilux" books (JP); 283 values wait, every one "no proven market yet". 0 approved.
--   * Catalogue: 6d65eb6e GUN125 2GD-FTV 4WD 6AT Pick up (8th Gen, family 7c3001db), no market;
--     KUN25 (2004–2015) and TRN215W (2002–2009) — no book prints them: left as they are.
--
-- WHAT THE BOOKS PRINT (pdf.js + apps/admin/public/pdfjs-cmaps; PDF page, printed page in brackets):
--   型式 GUN125 2GD-FTV（2.4L ディーゼル） 4WD（4 輪駆動） — the only row, in every book:
--   hilux_201709.pdf p.369 (367), _201806 p.369, _201906 p.385, _202007 p.409, _202111 p.420,
--   HILUX_OM_JP_M0K785_1_2208 p.418, _M0K795_1_2308 p.387, _M0KA74_1_2403 p.387.
--   Fluid table: オートフルード WS 9.5 (an automatic, as the catalogue already says).
--
-- WHAT THIS DOES: GUN125 gets market JP (source 'manual', the page as evidence) and is queued. Nothing else changes.
-- ============================================================================

begin;

do $do$
declare
  v_gun125 uuid := '6d65eb6e-9162-447a-976a-d7294cca8a0d';
  v_ev text := '型式 GUN125 2GD-FTV（2.4L ディーゼル） 4WD（4 輪駆動） — the only row of the 型式 table in every Hilux owner''s manual (JP), e.g. hilux_201709.pdf PDF p. 369 (printed p. 367) and HILUX_OM_JP_M0KA74_1_2403.pdf p. 387 (printed p. 385)';
  v_row jsonb;
  v_n integer;
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_69_hilux%';
  if v_n > 0 then
    raise exception 'BU-ENG-69 Hilux audit rows already exist (%): this paste looks already applied. Nothing changed.', v_n;
  end if;
  select to_jsonb(c) into v_row from public.vehicle_catalog c
  where c.id = v_gun125 and c.make = 'Toyota' and c.model = 'Hilux' and upper(c.chassis_code) = 'GUN125'
    and c.engine_code = '2GD-FTV' and c.market is null and c.merged_into_id is null;
  if v_row is null then
    raise exception 'GUN125 is not the no-market row read on 2 Dec. Nothing changed.';
  end if;
  select count(*) into v_n from public.maintenance_manual where make = 'Toyota' and model = 'Hilux' and market = 'JP';
  if v_n <> 11 then
    raise exception 'the Hilux books are % JP rows, not the 11 read on 2 Dec. Nothing changed.', v_n;
  end if;
  select count(*) into v_n from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and m.model = 'Hilux' and r.status = 'active';
  if v_n <> 0 then
    raise exception '% Hilux value(s) are approved: this file never runs over approved values. Nothing changed.', v_n;
  end if;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_hilux_market_before', 'vehicle_catalog', v_gun125::text, v_row, null);
  update public.vehicle_catalog
     set market = 'JP', market_source = 'manual', market_set_at = now(), market_evidence = v_ev, updated_at = now()
   where id = v_gun125;
  select to_jsonb(c) into v_row from public.vehicle_catalog c where c.id = v_gun125;
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_69_hilux_market_set', 'vehicle_catalog', v_gun125::text, null, v_row);

  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  values (v_gun125, now(), 0, null)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  raise notice 'BU-ENG-69 Hilux: GUN125 set JP and queued.';
end
$do$;

commit;
