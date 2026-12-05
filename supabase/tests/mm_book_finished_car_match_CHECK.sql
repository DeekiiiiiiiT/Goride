-- ============================================================================
-- BU-ENG-38 §4 check — a car changed while its book is still reading is re-placed when the book finishes.
-- Run on live AFTER docs/manuals_book_finished_car_match_LIVE_apply.sql is pasted.
-- Read-only: the simulation runs inside a transaction that is rolled back at the end, so nothing changes.
--
-- What it proves:
--   1. public.maintenance_manual_refresh_progress carries the queue step (and still runs mm_engine_from_book).
--   2. The worker's gate public.mm_books_for_car already returns the book for the car that exposed the gap (the Pixis
--      Van BEV car), so a queued car is picked up.
--   3. The real transition: a book put back to 'reading' and taken through refresh_progress (the function every
--      finished page calls) ends 'waiting_check' and leaves EXACTLY its covered car in maintenance_manual_car_match.
-- Errors stop the script; a PASS line is printed at the end.
-- ============================================================================

begin;

do $do$
declare
  v_def text;
  v_n integer;
  v_bev_car constant uuid := '5afcdd0f-05e6-4bc4-af3c-5bec769b8640';
  v_bev_book constant uuid := 'bc037ad9-42cd-4400-9169-5aadcf716e71';
begin
  -- 1. the function
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'maintenance_manual_refresh_progress';
  if v_def is null then
    raise exception 'CHECK FAILED: public.maintenance_manual_refresh_progress is missing.';
  end if;
  if position('maintenance_manual_car_match' in v_def) = 0 or position('v_status = ''reading''' in v_def) = 0 then
    raise exception 'CHECK FAILED: the function has no queue step for a book that leaves reading.';
  end if;
  if position('mm_engine_from_book' in v_def) = 0
     or position('mm_manual_covers_car(p_manual_id, vc.id) IS NULL' in v_def) = 0 then
    raise exception 'CHECK FAILED: the queue step is not the one written (engine read or covers-car gate missing).';
  end if;

  -- 2. the worker's gate picks the book up for the car that exposed the gap
  select count(*) into v_n from public.mm_books_for_car(v_bev_car);
  if v_n <> 1 then
    raise exception 'CHECK FAILED: mm_books_for_car returns % books for the BEV car, not 1.', v_n;
  end if;
  if public.mm_manual_covers_car(v_bev_book, v_bev_car) is not null then
    raise exception 'CHECK FAILED: the BEV book does not cover its own car: %', public.mm_manual_covers_car(v_bev_book, v_bev_car);
  end if;

  -- 3. the real transition, rolled back with the transaction
  delete from public.maintenance_manual_car_match;
  update public.maintenance_manual set status = 'reading' where id = v_bev_book;
  perform public.maintenance_manual_refresh_progress(v_bev_book);
  select count(*) into v_n from public.maintenance_manual_car_match;
  if v_n <> 1 then
    raise exception 'CHECK FAILED: finishing the read queued % car(s), not the one the book covers.', v_n;
  end if;
  if not exists (select 1 from public.maintenance_manual_car_match where vehicle_catalog_id = v_bev_car) then
    raise exception 'CHECK FAILED: the covered BEV car was not the car queued.';
  end if;
  select count(*) into v_n from public.maintenance_manual where id = v_bev_book and status = 'waiting_check';
  if v_n <> 1 then
    raise exception 'CHECK FAILED: the book did not return to waiting_check.';
  end if;

  raise notice 'CHECK PASSED: a book leaving reading queues exactly the cars it covers, and mm_books_for_car returns it.';
end $do$;

rollback;

select 'CHECK PASSED (rolled back)' as result;
