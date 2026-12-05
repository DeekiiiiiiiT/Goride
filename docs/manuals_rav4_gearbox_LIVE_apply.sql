-- ============================================================================
-- BU-ENG-64 — the RAV4 cars a book created carry no gearbox, so the petrol books' CVT fluid waits.
--
-- Live project csfllzzastacofsvcdsc. The owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so no migration file and no schema_migrations line. No logbook line.
--
-- WHAT WAS READ LIVE (read-only, 1 Dec 2026): the five RAV4 cars below are `active`, `merged_into_id` NULL and
-- `transmission` NULL, and every RAV4 book has 0 approved values (27 waiting). The five `Toyota Genuine CVT Fluid FE`
-- rows (2019 / 2020 / 2021 / 2023 / 2024 petrol books) wait with "no CVT version"; the 2026 plug-in book's two
-- `Drive battery coolant` rows wait for BU-ENG-65, not for this file.
--
-- WHAT EACH BOOK PRINTS (pdf.js + apps/admin/public/pdfjs-cmaps, the bulk upload's own reader; page numbers are PDF):
--   * 2019 petrol RAV4 (rav4_201904.pdf), PDF p.384 / printed p.382 — the 型式 table names the cars and no gearbox:
--       `車両仕様 名称 型式 エンジン 駆動方式  MXAA52 FF（前輪駆動） M20A-FKS RAV4（2.0L ガソリン）  MXAA54 4WD（4 輪駆動）`
--     and PDF p.381 / printed p.379 — its own maintenance-data table names the gearbox beside the fluid:
--       `トランスミッション … トヨタ純正 CVT フルード FE 8.6`
--     So MXAA52 / MXAA54 take the catalogue's own word `CVT`. The 2020 (p.371) / 2021 (p.367) / 2023 (p.423) /
--     2024 (p.421) petrol books print the same `CVT フルード FE` line.
--   * 2020 plug-in RAV4 (rav4phv_202007.pdf), PDF p.474 / printed p.472 — the maintenance-data table:
--       `トランスミッション … トヨタ純正オートフルード WS 4.4 … リヤディファレンシャル（リヤ電動モーター）`
--     The car is the plug-in (its 型式 table p.476 prints `RAV4 PHV AXAP54 … 4WD（4 輪駆動）` and the book proves the
--     hybrid system on every page), so the automatic transaxle the table names is the hybrid transaxle: the
--     catalogue's own word for that part is `eCVT` (every one of its 51 Toyota hybrid cars). The 2022 / 2023 / 2024
--     plug-in books print the same `オートフルード WS` table (PDF p.498 / 498 / 502).
--   * 2026 hybrid RAV4 (PDF p.526 / printed p.524) — `トランスミッション … トヨタ純正 e- トランスアクスルフルード TE
--     3.67`. The e-Transaxle is the catalogue's `eCVT`. AXAN64 is the car this book prints (型式 table p.586).
--   * 2026 plug-in RAV4 (PDF p.622 / printed p.620) — the same `e- トランスアクスルフルード TE 3.45` line, beside the
--     traction battery (`駆動用電池`). The e-Transaxle is the catalogue's `eCVT`. AXAP64 is the car this book prints
--     (型式 table p.624 / printed p.622).
--
-- NOTHING IS GUESSED: only the gearbox word each page names is written, on the car that page's own 型式 table prints.
-- No body, engine, drive, date or value is touched. No approved value exists on a RAV4 book, and the guards refuse
-- the paste if one appears.
--
-- WHAT IT DOES: sets `transmission` on exactly those five cars (`CVT` for the two petrol cars, `eCVT` for the three
-- electric-drive cars), writes one audit row per car quoting its page, and queues exactly those five cars so the
-- car-match worker re-places the RAV4 books' waiting values within a minute. The five CVT Fluid FE rows then reach
-- MXAA52 / MXAA54, and no value lands on a car of another gearbox.
-- ============================================================================

begin;

do $do$
declare
  v_n integer;
begin
  -- 1. Guards: this file has not run, the five cars are exactly as read, and no approved value exists on a RAV4 book.
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_64%';
  if v_n > 0 then raise exception 'BU-ENG-64 audit rows already exist (%): already applied. Nothing changed.', v_n; end if;

  select count(*) into v_n
  from public.vehicle_catalog
  where id in (
    'a4cb28c7-0c9e-47bd-bc8b-9c48758afd8e', 'bd170aab-99db-4628-a72e-d4875ffb7c0e',
    '8f75baf6-34ee-4040-a924-3ca3b5bfb928', '4b501a3f-ad3b-4a0c-a42e-626765d4d41c',
    'd769bc6a-d948-478f-b8db-1401345d6a71'
  )
    and make = 'Toyota' and model = 'RAV4' and status = 'active' and merged_into_id is null
    and transmission is null;
  if v_n <> 5 then raise exception 'expected the five RAV4 cars still with no gearbox (active, not merged); found %. Nothing changed.', v_n; end if;

  -- Each car is the one its own book prints.
  if not exists (select 1 from public.vehicle_catalog where id = 'a4cb28c7-0c9e-47bd-bc8b-9c48758afd8e' and chassis_code = 'MXAA52' and engine_code = 'M20A-FKS') then
    raise exception 'MXAA52 is not the car this file read. Nothing changed.';
  end if;
  if not exists (select 1 from public.vehicle_catalog where id = 'bd170aab-99db-4628-a72e-d4875ffb7c0e' and chassis_code = 'MXAA54' and engine_code = 'M20A-FKS') then
    raise exception 'MXAA54 is not the car this file read. Nothing changed.';
  end if;
  if not exists (select 1 from public.vehicle_catalog where id = '8f75baf6-34ee-4040-a924-3ca3b5bfb928' and chassis_code = 'AXAP54' and engine_code = 'A25A-FXS' and powertrain = 'phev') then
    raise exception 'AXAP54 is not the plug-in car this file read. Nothing changed.';
  end if;
  if not exists (select 1 from public.vehicle_catalog where id = '4b501a3f-ad3b-4a0c-a42e-626765d4d41c' and chassis_code = 'AXAN64' and engine_code = 'A25A-FXS' and powertrain = 'hev') then
    raise exception 'AXAN64 is not the hybrid car this file read. Nothing changed.';
  end if;
  if not exists (select 1 from public.vehicle_catalog where id = 'd769bc6a-d948-478f-b8db-1401345d6a71' and chassis_code = 'AXAP64' and engine_code = 'A25A-FXS' and powertrain = 'phev') then
    raise exception 'AXAP64 is not the plug-in car this file read. Nothing changed.';
  end if;

  select count(*) into v_n
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and (m.model like 'RAV4%' or m.title like '%RAV4%') and r.status = 'active';
  if v_n > 0 then raise exception '% approved RAV4 value(s) exist: this file never touches one. Nothing changed.', v_n; end if;

  -- The four books that prove the pages still hold them, and still print the cars they prove.
  if not exists (select 1 from public.maintenance_manual where id = 'a32242b0-7b1f-4ec8-a5a1-352a48277a3a' and 381 = any(pages) and 'MXAA52' = any(model_codes) and 'MXAA54' = any(model_codes)) then
    raise exception 'the 2019 petrol RAV4 book no longer holds p.381 / MXAA52 / MXAA54. Nothing changed.';
  end if;
  if not exists (select 1 from public.maintenance_manual where id = 'db45895d-8d74-4f8d-97db-483222348e4c' and 474 = any(pages) and 'AXAP54' = any(model_codes)) then
    raise exception 'the 2020 plug-in RAV4 book no longer holds p.474 / AXAP54. Nothing changed.';
  end if;
  if not exists (select 1 from public.maintenance_manual where id in ('737998e4-f5ab-4f73-80e7-cb74822c4af9', '2b318217-1f8e-4b73-9a28-8b65a67618fa') and 526 = any(pages) and 'AXAN64' = any(model_codes)) then
    raise exception 'the 2026 hybrid RAV4 books no longer hold p.526 / AXAN64. Nothing changed.';
  end if;
  if not exists (select 1 from public.maintenance_manual where id = 'aa95e878-441b-4e4d-8c3f-56af701f0d07' and 622 = any(pages) and 'AXAP64' = any(model_codes)) then
    raise exception 'the 2026 plug-in RAV4 book no longer holds p.622 / AXAP64. Nothing changed.';
  end if;

  -- 2. The fix: one word per car, the word its own page names.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_64_gearbox', 'vehicle_catalog', c.id,
         jsonb_build_object('transmission', c.transmission),
         jsonb_build_object(
           'transmission', case c.chassis_code when 'MXAA52' then 'CVT' when 'MXAA54' then 'CVT' else 'eCVT' end,
           'book_page', case
                          when c.chassis_code = 'MXAA52' then '2019 petrol RAV4, PDF p.381: トランスミッション … トヨタ純正 CVT フルード FE 8.6; 型式 table p.384'
                          when c.chassis_code = 'MXAA54' then '2019 petrol RAV4, PDF p.381: トランスミッション … トヨタ純正 CVT フルード FE 8.6; 型式 table p.384'
                          when c.chassis_code = 'AXAP54' then '2020 plug-in RAV4, PDF p.474: トランスミッション … トヨタ純正オートフルード WS 4.4 (hybrid transaxle); 型式 table p.476'
                          when c.chassis_code = 'AXAN64' then '2026 hybrid RAV4, PDF p.526: トランスミッション … トヨタ純正 e- トランスアクスルフルード TE 3.67; 型式 table p.586'
                          else '2026 plug-in RAV4, PDF p.622: トランスミッション … トヨタ純正 e- トランスアクスルフルード TE 3.45; 型式 table p.624'
                        end,
           'approved_touched', 0)
  from public.vehicle_catalog c
  where c.id in (
    'a4cb28c7-0c9e-47bd-bc8b-9c48758afd8e', 'bd170aab-99db-4628-a72e-d4875ffb7c0e',
    '8f75baf6-34ee-4040-a924-3ca3b5bfb928', '4b501a3f-ad3b-4a0c-a42e-626765d4d41c',
    'd769bc6a-d948-478f-b8db-1401345d6a71'
  );

  update public.vehicle_catalog
  set transmission = 'CVT', updated_at = now()
  where id in ('a4cb28c7-0c9e-47bd-bc8b-9c48758afd8e', 'bd170aab-99db-4628-a72e-d4875ffb7c0e')
    and transmission is null;

  update public.vehicle_catalog
  set transmission = 'eCVT', updated_at = now()
  where id in ('8f75baf6-34ee-4040-a924-3ca3b5bfb928', '4b501a3f-ad3b-4a0c-a42e-626765d4d41c', 'd769bc6a-d948-478f-b8db-1401345d6a71')
    and transmission is null;

  -- 3. Queue exactly its own five cars, so the worker re-places the RAV4 books' waiting values.
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null
  from public.vehicle_catalog c
  where c.id in (
    'a4cb28c7-0c9e-47bd-bc8b-9c48758afd8e', 'bd170aab-99db-4628-a72e-d4875ffb7c0e',
    '8f75baf6-34ee-4040-a924-3ca3b5bfb928', '4b501a3f-ad3b-4a0c-a42e-626765d4d41c',
    'd769bc6a-d948-478f-b8db-1401345d6a71'
  )
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;

  -- 4. After-checks: the five words, the five queue rows, and still 0 approved.
  select count(*) into v_n
  from public.vehicle_catalog
  where (id = 'a4cb28c7-0c9e-47bd-bc8b-9c48758afd8e' and transmission = 'CVT')
     or (id = 'bd170aab-99db-4628-a72e-d4875ffb7c0e' and transmission = 'CVT')
     or (id = '8f75baf6-34ee-4040-a924-3ca3b5bfb928' and transmission = 'eCVT')
     or (id = '4b501a3f-ad3b-4a0c-a42e-626765d4d41c' and transmission = 'eCVT')
     or (id = 'd769bc6a-d948-478f-b8db-1401345d6a71' and transmission = 'eCVT');
  if v_n <> 5 then raise exception 'after the fix % of the five cars carry the expected gearbox, not five. Rolled back.', v_n; end if;

  select count(*) into v_n
  from public.maintenance_manual_car_match
  where vehicle_catalog_id in (
    'a4cb28c7-0c9e-47bd-bc8b-9c48758afd8e', 'bd170aab-99db-4628-a72e-d4875ffb7c0e',
    '8f75baf6-34ee-4040-a924-3ca3b5bfb928', '4b501a3f-ad3b-4a0c-a42e-626765d4d41c',
    'd769bc6a-d948-478f-b8db-1401345d6a71'
  );
  if v_n <> 5 then raise exception 'after the fix % of the five cars are queued, not five. Rolled back.', v_n; end if;

  select count(*) into v_n
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where m.make = 'Toyota' and (m.model like 'RAV4%' or m.title like '%RAV4%') and r.status = 'active';
  if v_n > 0 then raise exception 'after the fix % approved RAV4 value(s) exist: this file never touches one. Rolled back.', v_n; end if;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_64_done', 'vehicle_catalog', null,
          jsonb_build_object('cars', 5, 'gearboxes', 'CVT / CVT / eCVT / eCVT / eCVT'),
          jsonb_build_object('approved_touched', 0, 'queued', 5));
end $do$;

-- The report: the five cars, now with their gearbox, and the five queue rows (after the worker runs the books are
-- re-placed, and the five petrol-book CVT Fluid FE rows reach MXAA52 / MXAA54).
select id, model, chassis_code, engine_code, transmission, powertrain, status
from public.vehicle_catalog
where id in (
  'a4cb28c7-0c9e-47bd-bc8b-9c48758afd8e', 'bd170aab-99db-4628-a72e-d4875ffb7c0e',
  '8f75baf6-34ee-4040-a924-3ca3b5bfb928', '4b501a3f-ad3b-4a0c-a42e-626765d4d41c',
  'd769bc6a-d948-478f-b8db-1401345d6a71'
)
order by chassis_code;

select m.title, s.key, s.value, s.applies_to, s.version_ids,
       (select string_agg(c.chassis_code || ' ' || coalesce(c.transmission, 'none'), ', ')
        from public.vehicle_catalog c where c.id = any(s.version_ids)) as cars
from public.maintenance_manual_spec_row s
join public.maintenance_manual m on m.id = s.manual_id
where m.make = 'Toyota' and (m.model like 'RAV4%' or m.title like '%RAV4%')
  and s.key = 'transmission_fluid' and s.value->>'value' ilike '%CVT%'
order by m.title;

commit;
