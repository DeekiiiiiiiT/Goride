-- Crown FCEV / Crown Estate PHEV cars: the powertrain their own books prove (BU-ENG-41 follow-up, 1 Dec 2026).
--
-- DATA ONLY: no schema change, so there is no migration file and no schema_migrations line.
--
-- What happened (read live 1 Dec ~03:08 UTC): the batch built each car from the book's SPECIFICATIONS page only, so the
-- car step never saw the contents chapter that proves the powertrain. The books themselves were saved right
-- (KZSM30 books powertrain 'fcev', AZSH39W books 'phev'), but two cars were created wrong:
--   KZSM30  (Crown FCEV, 95cb12b2)       Electric / Electric / engine_type Electric → derived bev  (book: fcev)
--   AZSH39W (Crown Estate PHEV, fc4b4a13) Hybrid(petrol) / Hybrid / engine_type null → derived hev  (book: phev)
-- With the BU-ENG-41 gate a fcev / phev book never fills a bev / hev car, so nothing wrong was written; their values
-- would only have waited. The code is fixed (bookCar.ts specsWithBookPowertrain); this paste fixes the two rows.
--
-- The books' own words: CROWN-SEDAN-FCEV p.3 `FC システム`, p.540 `指定燃料 … 圧縮水素ガス`; CROWN-PHEV p.3
-- `プラグインハイブリッドシステム`, p.640 `AZSH39W A25A-FXS（2.5L ガソリン） 5NM 4NM 4WD`.
--
-- Also: both Crown Estate cars (AZSH38W b2f7baf8, AZSH39W fc4b4a13) were created from the 2026-11 edition and start
-- 2026-11, but each has a 2025-02 edition on file (books 05d771c3 / f9b74065, year_from 2025 month_from 2). The build
-- start becomes the earliest edition the owner holds: 2025-02.
--
-- Guards: the exact rows read live, 0 values ticking or approved on any of the three cars. Every change writes a
-- dominion_audit_log row (before / after). The two cars are queued for the car-match worker afterwards.

begin;

do $do$
declare
  v_fc public.vehicle_catalog%rowtype;
  v_ph public.vehicle_catalog%rowtype;
  v_hv public.vehicle_catalog%rowtype;
  v_n integer;
begin
  select * into v_fc from public.vehicle_catalog where id = '95cb12b2-5502-4849-b196-a2382cfc94b7' for update;
  if not found or v_fc.chassis_code <> 'KZSM30' or v_fc.engine_code <> '3KM' or v_fc.fuel_type <> 'Electric'
     or v_fc.powertrain is distinct from 'bev' or v_fc.merged_into_id is not null then
    raise exception 'the Crown KZSM30 car is not the Electric / bev row read on 1 Dec: %', to_jsonb(v_fc);
  end if;
  select * into v_ph from public.vehicle_catalog where id = 'fc4b4a13-1e88-4cc8-9ed6-d3b669365a91' for update;
  if not found or v_ph.chassis_code <> 'AZSH39W' or v_ph.engine_code <> 'A25A-FXS' or v_ph.fuel_type <> 'Hybrid(petrol)'
     or v_ph.engine_type is not null or v_ph.powertrain is distinct from 'hev'
     or v_ph.production_start_year <> 2026 or v_ph.production_start_month <> 11 or v_ph.merged_into_id is not null then
    raise exception 'the Crown Estate AZSH39W car is not the hev 2026-11 row read on 1 Dec: %', to_jsonb(v_ph);
  end if;
  select * into v_hv from public.vehicle_catalog where id = 'b2f7baf8-b27b-4b62-b38b-7136712b3c36' for update;
  if not found or v_hv.chassis_code <> 'AZSH38W' or v_hv.powertrain is distinct from 'hev'
     or v_hv.production_start_year <> 2026 or v_hv.production_start_month <> 11 or v_hv.merged_into_id is not null then
    raise exception 'the Crown Estate AZSH38W car is not the hev 2026-11 row read on 1 Dec: %', to_jsonb(v_hv);
  end if;

  select count(*) into v_n from public.maintenance_manual_spec_row r
  where r.version_ids && array[v_fc.id, v_ph.id, v_hv.id]::uuid[];
  if v_n <> 0 then
    raise exception '% value(s) already tick these cars: re-read them first. Nothing changed.', v_n;
  end if;

  -- The books that prove it (guard: still saved fcev / phev / hev with these codes, and the 2025-02 editions exist).
  select count(*) into v_n from public.maintenance_manual where powertrain = 'fcev' and model_codes = array['KZSM30'];
  if v_n < 1 then raise exception 'no Crown book proves fcev KZSM30. Nothing changed.'; end if;
  select count(*) into v_n from public.maintenance_manual where powertrain = 'phev' and model_codes = array['AZSH39W']
    and year_from = 2025 and month_from = 2;
  if v_n < 1 then raise exception 'no 2025-02 Crown Estate book proves phev AZSH39W. Nothing changed.'; end if;
  select count(*) into v_n from public.maintenance_manual where powertrain = 'hev' and model_codes = array['AZSH38W']
    and year_from = 2025 and month_from = 2;
  if v_n < 1 then raise exception 'no 2025-02 Crown Estate book proves hev AZSH38W. Nothing changed.'; end if;

  -- 1. KZSM30 → the catalogue's fuel-cell words (the trigger derives fcev).
  update public.vehicle_catalog
  set fuel_type = 'Hydrogen', fuel_category = 'Hydrogen', engine_type = 'Fuel Cell', updated_at = now()
  where id = v_fc.id;
  -- 2. AZSH39W → the catalogue's plug-in words (the trigger derives phev); build start = earliest edition.
  update public.vehicle_catalog
  set engine_type = 'Plug-in Hybrid', production_start_year = 2025, production_start_month = 2, updated_at = now()
  where id = v_ph.id;
  -- 3. AZSH38W → build start = earliest edition.
  update public.vehicle_catalog
  set production_start_year = 2025, production_start_month = 2, updated_at = now()
  where id = v_hv.id;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_41_crown_car_fixed', 'vehicle_catalog', c.id::text,
         case c.id when v_fc.id then to_jsonb(v_fc) when v_ph.id then to_jsonb(v_ph) else to_jsonb(v_hv) end,
         to_jsonb(c) || jsonb_build_object('reason',
           'BU-ENG-41: the car was built from the specifications page only; its own books prove the powertrain (FC システム / プラグインハイブリッドシステム) and a 2025-02 first edition')
  from public.vehicle_catalog c where c.id in (v_fc.id, v_ph.id, v_hv.id);

  insert into public.maintenance_manual_car_match (vehicle_catalog_id)
  values (v_fc.id), (v_ph.id), (v_hv.id)
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;

  -- After: the trigger derived what the books prove.
  select count(*) into v_n from public.vehicle_catalog where id = v_fc.id and powertrain = 'fcev' and fuel = 'hydrogen';
  if v_n <> 1 then raise exception 'KZSM30 did not derive fcev / hydrogen. Rolled back.'; end if;
  select count(*) into v_n from public.vehicle_catalog where id = v_ph.id and powertrain = 'phev'
    and production_start_year = 2025 and production_start_month = 2;
  if v_n <> 1 then raise exception 'AZSH39W did not derive phev from 2025-02. Rolled back.'; end if;
  select count(*) into v_n from public.vehicle_catalog where id = v_hv.id and powertrain = 'hev'
    and production_start_year = 2025 and production_start_month = 2;
  if v_n <> 1 then raise exception 'AZSH38W is not hev from 2025-02. Rolled back.'; end if;
end $do$;

-- The report.
select chassis_code, model, engine_code, fuel_type, engine_type, powertrain, fuel,
       production_start_year || '-' || lpad(production_start_month::text, 2, '0') as built_from
from public.vehicle_catalog
where id in ('95cb12b2-5502-4849-b196-a2382cfc94b7', 'fc4b4a13-1e88-4cc8-9ed6-d3b669365a91', 'b2f7baf8-b27b-4b62-b38b-7136712b3c36')
order by chassis_code;

commit;
