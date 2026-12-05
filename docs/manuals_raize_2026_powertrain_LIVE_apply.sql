-- ============================================================================
-- BU-ENG-54 — the 2026 Raize book was saved as a hybrid-only book
-- Live project csfllzzastacofsvcdsc. The owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (1 Dec 2026 ~18:20 UTC): book 24774a5f-fd97-4500-bbea-473b0bf18866 "Toyota Raize 2026 owner's
-- manual" (RAIZE_OM_JP_MB1269_1_2610.pdf, sha 84c8ca64…) has powertrain 'hev'. The four other newer Raize books
-- (the same book, other editions) have powertrain NULL, and the 2021 book has 'ice'.
--
-- WHY IT IS WRONG: the book is written for the petrol AND the hybrid car. Its own note, "ガソリン車／ハイブリッド車の
-- 表現の違いについて … ハイブリッド車特有の語句はガソリン車特有の語句の後ろに書かれています", is on PDF p.16. In the
-- 2205 edition the same note is on p.14. The reader looks for that note only on pages 1–15, so it missed it, saw
-- ハイブリッド車 in the contents (p.6–13) and saved the book as hybrid-only. Its own 型式 table (PDF p.596 / printed
-- p.592) prints two petrol cars, A201A (WA-VE) and A210A (1KR-VET), beside the hybrid A202A (WA-VEX).
--
-- WHAT IT DOES: sets that one book's powertrain to NULL (a petrol-and-hybrid book proves no single powertrain,
-- BU-ENG-41), exactly as its four sister editions are, and queues the four Raize cars so the worker re-places its
-- values within a minute. No value is written, and no approved value exists on any Raize book.
-- ============================================================================

begin;

do $do$
declare
  v_book uuid := '24774a5f-fd97-4500-bbea-473b0bf18866';
  v_n integer;
begin
  -- guards
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_54%';
  if v_n > 0 then raise exception 'BU-ENG-54 audit rows already exist (%): already applied. Nothing changed.', v_n; end if;

  select count(*) into v_n from public.maintenance_manual m
  where m.id = v_book and m.make = 'Toyota' and lower(m.model) = 'raize' and m.powertrain = 'hev'
    and left(m.file_sha256, 8) = '84c8ca64';
  if v_n <> 1 then raise exception 'the 2026 Raize book is not the hev row read on 1 Dec. Nothing changed.'; end if;

  select count(*) into v_n from public.maintenance_manual m
  where lower(coalesce(m.model, '')) = 'raize' and m.id <> v_book and m.powertrain = 'hev';
  if v_n > 0 then raise exception '% other Raize book(s) are hev too: read again before pasting. Nothing changed.', v_n; end if;

  select count(*) into v_n from public.maintenance_manual_spec_row r
  where r.status = 'active' and r.manual_id in (select m.id from public.maintenance_manual m where lower(coalesce(m.model, '')) = 'raize');
  if v_n > 0 then raise exception '% approved value(s) on Raize books: this file never runs over approved values. Nothing changed.', v_n; end if;

  -- the fix
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_54_book_powertrain', 'maintenance_manual', m.id,
         jsonb_build_object('powertrain', m.powertrain),
         jsonb_build_object('powertrain', null, 'reason', 'petrol-and-hybrid book: its note is on PDF p.16, past the reader''s 15-page front')
  from public.maintenance_manual m where m.id = v_book;

  update public.maintenance_manual m set powertrain = null, updated_at = now() where m.id = v_book;

  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c
  where c.make = 'Toyota' and lower(c.model) = 'raize' and c.merged_into_id is null
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;

  -- after-checks
  select count(*) into v_n from public.maintenance_manual m where m.id = v_book and m.powertrain is null;
  if v_n <> 1 then raise exception 'after the fix the book is not NULL. Rolled back.'; end if;
  select count(*) into v_n from public.maintenance_manual_car_match q
  join public.vehicle_catalog c on c.id = q.vehicle_catalog_id
  where c.make = 'Toyota' and lower(c.model) = 'raize' and c.merged_into_id is null;
  if v_n <> 4 then raise exception 'after the fix % Raize cars queued, not four. Rolled back.', v_n; end if;
end $do$;

-- The report: every Raize book's powertrain (expect NULL for the five newer books, ice for 2021).
select m.title, m.powertrain, m.status from public.maintenance_manual m
where lower(coalesce(m.model, '')) = 'raize' order by m.printed_date nulls first;

commit;
