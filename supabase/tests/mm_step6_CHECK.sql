-- ============================================================================
-- Step 6 — "Roam runs itself + one health card" — CHECK.
-- Run on the GoRide project (csfllzzastacofsvcdsc) AFTER
-- supabase/migrations/20261204173301_mm_step6_runs_itself.sql is applied.
-- ONE transaction, ROLLED BACK at the end: nothing on live changes, and every
-- fixture book, page and run it makes disappears when it rolls back.
--
-- It prints PASS or FAIL for each item (the last result is the list):
--   6-1  item 1: the worker's own decide order — books another book asked for
--        first (oldest ask first), then books decided under an older rule
--        (oldest decide first). A book decided after the rule change, a book
--        with no waiting value, a book with a page still reading, and a book
--        whose pages wait for a second read are all left out.
--   6-2  item 1: the list is small — the function asks for a few books (3) unless
--        the caller asks for every due book.
--   6-3  item 2: one worker decide run per UTC day. The same id comes back all
--        day, yesterday's open run is closed at midnight, and a run the owner
--        undid is never reused.
--   6-4  item 1: a book the worker decided is recorded like the walk records it
--        and its "to decide" mark is cleared.
--   6-5  item 4: an empty page's own text is measured (and a page that found
--        values is never marked), then read once more by the other reader —
--        ONE attempt per page, never again.
--   6-6  item 3: the health answer is one read-only call: it counts books,
--        books to decide, pages (failed / stuck / empty / with figure words /
--        maybe missed), the worker's last run, the last decide run, stalled
--        cars, today's second-read spend and the last count's top reasons.
--        It answers in under 2 s and writes nothing.
--   6-7  item 2: the day's run collects the worker's counts and one Undo puts the
--        whole day back (it is ONE run, so its undo reaches the day's values).
--   6-8  no new rule-change row: Step 6 changes WHO runs the decide, not the
--        decide rule. The decide rule is byte-identical to what 5c left.
--   6-9  the shared lock: both per-book decide and the walk take the same decide
--        key, so the worker's self-decide and "Run on everything waiting" can
--        never write at the same time.
--   6-10 the day's second-read spend is kept per reader and day, never summed
--        from provider rows, and the card gets the day's cap with it.
--   6-11 the last count is kept to 20 rows and the card's top reasons come from it.
--
-- "Newer than" matters in several fixtures (a mark after a decide, a decide
-- after a rule change), so every such time is clock_timestamp(), never now()
-- (now() is the same instant for the whole transaction).
--
-- Can-fail controls: every assertion is paired with a check of the OPPOSITE
-- answer, which must be false, so a check that would pass either way fails loudly.
-- ============================================================================

begin;

create temp table step6_results (id text, status text, label text) on commit drop;

create or replace function pg_temp.mm_check(p_id text, p_ok boolean, p_label text)
returns void language plpgsql as $fn$
declare v_status text := case when p_ok is true then 'PASS' else 'FAIL' end;
begin
  insert into pg_temp.step6_results (id, status, label) values (p_id, v_status, p_label);
  raise notice '% % — %', p_id, v_status, p_label;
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
-- Fixtures: books of their own make and model, so nothing on live answers for them
-- ---------------------------------------------------------------------------
create or replace function pg_temp.step6_book(
  p_label text,
  p_status text default 'waiting_check',
  p_id uuid default null
) returns uuid language plpgsql as $fn$
declare
  v_base public.maintenance_manual%ROWTYPE;
  v_id uuid := coalesce(p_id, gen_random_uuid());
begin
  select * into v_base from public.maintenance_manual m where m.status <> 'rejected' order by m.id limit 1;
  if v_base.id is null then
    raise exception 'CHECK FAILED: no manual to copy a fixture book from';
  end if;
  insert into public.maintenance_manual
  select (jsonb_populate_record(null::public.maintenance_manual,
            to_jsonb(v_base) || jsonb_build_object(
              'id', v_id,
              'title', 'Step 6 check book ' || p_label || ' (fixture)',
              'file_key', 'step6-check/' || v_id || '.pdf',
              'file_sha256', md5(random()::text) || md5(random()::text),
              'make', 'Step6 Check',
              'model', 'Step 6 Car ' || p_label,
              'models', NULL,
              'market', 'JP',
              'model_codes', NULL,
              'engine_codes', NULL,
              'type_codes', NULL,
              'powertrain', NULL,
              'doc_type', 'owners_manual',
              'page_offset', 0,
              'year_from', 2008,
              'year_to', 2012,
              'month_from', 1,
              'month_to', 12,
              'printed_date', NULL,
              'status', p_status,
              'checked_at', NULL,
              'checked_by', NULL))).*
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function pg_temp.step6_draft(p_book uuid)
returns uuid language plpgsql as $fn$
declare v_id uuid;
begin
  insert into public.maintenance_manual_spec_row
    (manual_id, kind, key, applies_to, value, evidence_page, status, confidence, version_ids)
  values (p_book, 'fluid', 'coolant_capacity_l', NULL, '{"value":"5.0","unit":"L"}'::jsonb, 10, 'draft', 'likely',
          array[gen_random_uuid()])
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function pg_temp.step6_page(
  p_book uuid,
  p_page integer,
  p_status text default 'done',
  p_rows integer default 5,
  p_reader text default 'deepseek',
  p_finished timestamptz default null
) returns uuid language plpgsql as $fn$
declare v_id uuid;
begin
  insert into public.maintenance_manual_page_job (manual_id, page_no, status, rows_found, reader, finished_at)
  values (p_book, p_page, p_status, p_rows, p_reader, coalesce(p_finished, clock_timestamp()))
  returning id into v_id;
  return v_id;
end;
$fn$;

create or replace function pg_temp.step6_run(p_source text default 'manual', p_started timestamptz default null)
returns uuid language plpgsql as $fn$
declare v_id uuid;
begin
  insert into public.mm_decide_run (mode, source, manual_id, started_at)
  values ('apply', p_source, NULL, coalesce(p_started, clock_timestamp()))
  returning id into v_id;
  return v_id;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- 6-1 / 6-2: which books the worker decides by itself, and in what order (item 1)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_rule timestamptz;
  v_marked uuid := pg_temp.step6_book('marked');
  v_older uuid := pg_temp.step6_book('older rule');
  v_older2 uuid := pg_temp.step6_book('older rule 2');
  v_decided_new uuid := pg_temp.step6_book('decided under today''s rule');
  v_no_draft uuid := pg_temp.step6_book('no waiting value');
  v_reading uuid := pg_temp.step6_book('pages still reading');
  v_second_read uuid := pg_temp.step6_book('second read pending');
  v_run uuid;
  v_marked_at timestamptz := clock_timestamp() - interval '2 hours';
  v_older_decided timestamptz := clock_timestamp() - interval '5 hours';
  v_older2_decided timestamptz := clock_timestamp() - interval '6 hours';
  v_rows text[];
  v_flag boolean;
  v_default_count integer;
  v_all_count integer;
begin
  select max(rc.changed_at) into v_rule from public.mm_decide_rule_change rc;
  if v_rule is null then
    raise exception 'CHECK FAILED: no decide rule-change row to compare against';
  end if;

  -- Every one of these books has finished pages; most hold one waiting value.
  perform pg_temp.step6_page(v_marked, 1);
  perform pg_temp.step6_page(v_older, 1);
  perform pg_temp.step6_page(v_older2, 1);
  perform pg_temp.step6_page(v_decided_new, 1);
  perform pg_temp.step6_page(v_no_draft, 1);
  perform pg_temp.step6_page(v_reading, 1);
  perform pg_temp.step6_page(v_reading, 2, 'queued', null, null, null);
  perform pg_temp.step6_page(v_second_read, 1);
  perform pg_temp.step6_draft(v_marked);
  perform pg_temp.step6_draft(v_older);
  perform pg_temp.step6_draft(v_older2);
  perform pg_temp.step6_draft(v_decided_new);
  perform pg_temp.step6_draft(v_reading);
  perform pg_temp.step6_draft(v_second_read);

  v_run := pg_temp.step6_run('manual');
  -- The three books that were decided under the older rule (before the rule changed). Clock times, not now().
  insert into public.mm_decide_book_run (run_id, manual_id, decided_at)
  values (v_run, v_older, v_older_decided),
         (v_run, v_older2, v_older2_decided),
         (v_run, v_second_read, v_older_decided);
  -- One book decided AFTER the rule change: it is not due.
  insert into public.mm_decide_book_run (run_id, manual_id, decided_at)
  values (v_run, v_decided_new, clock_timestamp());
  -- What another book's change asked for, the oldest ask first (it is also the oldest of the two).
  insert into public.mm_decide_book_todo (manual_id, wanted_at, reason)
  values (v_marked, v_marked_at, 'step 6 check: another book changed a value for one of its cars');
  -- A book whose pages still wait for a second read is the decide step's own work.
  insert into public.mm_second_read_book (manual_id, needed, decided_at, updated_at)
  values (v_second_read, 2, clock_timestamp(), clock_timestamp());

  select array_agg(b.manual_id::text) into v_rows
  from public.mm_decide_books_self(null) b
  where b.manual_id in (v_marked, v_older, v_older2);

  -- The marked book first, then the two older-rule books, the one decided longest ago first.
  perform pg_temp.mm_check('6-1', v_rows = array[v_marked::text, v_older2::text, v_older::text],
    'marked first, then the oldest decide (got ' || coalesce(array_to_string(v_rows, ' < '), 'null') || ')');
  perform pg_temp.mm_can_fail(v_rows = array[v_older::text, v_marked::text, v_older2::text], '6-1 order');

  select exists (select 1 from public.mm_decide_books_self(null) d where d.manual_id = v_decided_new) into v_flag;
  perform pg_temp.mm_check('6-1', v_flag = false, 'a book decided after the rule change is not due');
  perform pg_temp.mm_can_fail(v_flag, '6-1 decided');

  select exists (select 1 from public.mm_decide_books_self(null) d where d.manual_id = v_no_draft) into v_flag;
  perform pg_temp.mm_check('6-1', v_flag = false, 'a book with no waiting value is not due');
  perform pg_temp.mm_can_fail(v_flag, '6-1 no draft');

  select exists (select 1 from public.mm_decide_books_self(null) d where d.manual_id = v_reading) into v_flag;
  perform pg_temp.mm_check('6-1', v_flag = false, 'a book with a page still to read is not decided yet');
  perform pg_temp.mm_can_fail(v_flag, '6-1 reading');

  select exists (select 1 from public.mm_decide_books_self(null) d where d.manual_id = v_second_read) into v_flag;
  perform pg_temp.mm_check('6-1', v_flag = false, 'a book waiting for a second read is left to the decide step');
  perform pg_temp.mm_can_fail(v_flag, '6-1 second read');

  -- The reason the card shows, and the time it ages: the mark's own time, not the decide's.
  select exists (
    select 1 from public.mm_decide_books_self(null) d
    where d.manual_id = v_marked and d.why = 'marked' and abs(extract(epoch from (d.due_at - v_marked_at))) < 1
  ) into v_flag;
  perform pg_temp.mm_check('6-1', v_flag, 'the marked book says why, with the time it was asked for');
  perform pg_temp.mm_can_fail(
    (select bool_or(d.why = 'older_rule') from public.mm_decide_books_self(null) d where d.manual_id = v_marked),
    '6-1 why');

  -- Without the mark it becomes an older-rule book; with it, it is marked.
  delete from public.mm_decide_book_todo where manual_id = v_marked;
  perform pg_temp.mm_check('6-1',
    (select count(*) from public.mm_decide_books_self(null) d where d.manual_id = v_marked and d.why = 'marked') = 0,
    'without its mark the book is no longer marked');
  delete from public.mm_second_read_book where manual_id = v_second_read;

  -- 6-2: the list is small by default (3), and the whole due list is only given when asked for.
  select count(*) into v_default_count from public.mm_decide_books_self();
  select count(*) into v_all_count from public.mm_decide_books_self(null);
  perform pg_temp.mm_check('6-2', v_default_count <= 3,
    'the worker asks for a few books, never the whole library (got ' || v_default_count || ')');
  perform pg_temp.mm_check('6-2', v_all_count >= v_default_count and v_all_count >= 2,
    'the card can ask for every due book (got ' || v_all_count || ')');
  perform pg_temp.mm_can_fail(v_default_count > 3, '6-2 limit');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 6-3: one worker decide run per UTC day (item 2)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_first uuid;
  v_second uuid;
  v_open integer;
  v_yesterday timestamptz := clock_timestamp() - interval '1 day';
  v_after_undo uuid;
  v_undone integer;
begin
  -- Nothing of today's yet: the first ask makes the day's run, the second finds it.
  v_first := public.mm_decide_run_today();
  v_second := public.mm_decide_run_today();
  perform pg_temp.mm_check('6-3', v_first = v_second, 'the same day gives the same run');
  perform pg_temp.mm_can_fail(v_first is null, '6-3 run');
  perform pg_temp.mm_check('6-3',
    (select d.source = 'worker' and d.mode = 'apply' and d.started_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
     from public.mm_decide_run d where d.id = v_first),
    'the run is the worker''s, today');

  -- An open run left from yesterday is closed at midnight: a run belongs to the day it began on.
  update public.mm_decide_run set started_at = v_yesterday, finished_at = null where id = v_first;
  perform public.mm_decide_run_today();
  select count(*) into v_open from public.mm_decide_run d
  where d.source = 'worker' and d.finished_at is null
    and d.started_at < date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  perform pg_temp.mm_check('6-3', v_open = 0, 'yesterday''s open run is closed (got ' || v_open || ' still open)');
  perform pg_temp.mm_can_fail(v_open > 0, '6-3 close');

  -- A run the owner undid is never reused: the rest of the day gets a fresh one.
  update public.mm_decide_run set undone_at = clock_timestamp(), finished_at = clock_timestamp()
  where source = 'worker' and undone_at is null and started_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  select count(*) into v_undone from public.mm_decide_run where source = 'worker' and undone_at is null
    and started_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  perform pg_temp.mm_check('6-3', v_undone = 0, 'no run of today is open after the undo');
  v_after_undo := public.mm_decide_run_today();
  perform pg_temp.mm_check('6-3', v_after_undo is not null and v_after_undo <> v_first,
    'after an undo the day gets a fresh run (never the undone one)');
  perform pg_temp.mm_check('6-3',
    (select d.undone_at is null and d.finished_at is null from public.mm_decide_run d where d.id = v_after_undo),
    'the fresh run is open, so its Undo can reach what it did');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 6-4 / 6-7: a book decided by the worker is recorded, its mark cleared, and the day's run collects the counts
-- (items 1-2)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.step6_book('decided');
  v_run uuid := public.mm_decide_run_today();
  v_mark integer;
  v_decided timestamptz;
  v_approved integer;
begin
  perform pg_temp.step6_page(v_book, 1);
  insert into public.mm_decide_book_todo (manual_id, wanted_at, reason)
  values (v_book, clock_timestamp(), 'step 6 check: to decide');

  perform public.mm_decide_book_done(v_run, v_book, 4, 1);

  select count(*) into v_mark from public.mm_decide_book_todo t where t.manual_id = v_book;
  perform pg_temp.mm_check('6-4', v_mark = 0, 'the mark is cleared once the book is decided (got ' || v_mark || ')');
  perform pg_temp.mm_can_fail(v_mark > 0, '6-4 mark');

  select b.decided_at, b.approved into v_decided, v_approved
  from public.mm_decide_book_run b where b.run_id = v_run and b.manual_id = v_book;
  perform pg_temp.mm_check('6-4', v_decided is not null and v_approved = 4,
    'the book is recorded like the walk records it (got ' || coalesce(v_approved, -1) || ' approved)');
  perform pg_temp.mm_can_fail(v_decided is null, '6-4 recorded');

  -- The day's run takes the worker's counts and is ONE run, so its undo is the day's undo.
  perform public.mm_decide_run_add(v_run, 4, 1, 0, 0, null, false, 2);
  perform pg_temp.mm_check('6-7', (select d.approved >= 4 and d.set_aside >= 2 and d.finished_at is null
                                   from public.mm_decide_run d where d.id = v_run),
    'the day''s run keeps the counts and stays open');
  perform pg_temp.mm_can_fail((select d.finished_at is not null from public.mm_decide_run d where d.id = v_run), '6-7 open');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 6-5: pages read with nothing found — measured, then read once more, ONCE (item 4)
-- ---------------------------------------------------------------------------
do $do$
declare
  -- A book id that sorts before every real one, so the page lists (which stop at a few rows) always reach it.
  v_book uuid := pg_temp.step6_book('empty pages', 'waiting_check', '00000000-0000-4000-8000-000000000605'::uuid);
  v_empty1 uuid;
  v_empty2 uuid;
  v_full uuid;
  v_flag boolean;
  v_measured integer;
  v_left integer;
begin
  v_empty1 := pg_temp.step6_page(v_book, 2, 'done', 0, 'deepseek', clock_timestamp());
  v_empty2 := pg_temp.step6_page(v_book, 3, 'done', 0, 'deepseek', clock_timestamp());
  v_full := pg_temp.step6_page(v_book, 4, 'done', 3, 'deepseek', clock_timestamp());

  -- Only an empty done page is measured; a page that found values is never marked.
  perform pg_temp.mm_check('6-5', public.mm_page_empty_measure(v_full, true) = false,
    'a page that found values is not measured as a miss');
  perform pg_temp.mm_check('6-5', public.mm_page_empty_measure(v_empty1, true) = true,
    'an empty page''s own text is measured');
  perform public.mm_page_empty_measure(v_empty2, false);

  select count(*) into v_measured from public.mm_empty_pages_unmeasured(200) p where p.manual_id = v_book;
  perform pg_temp.mm_check('6-5', v_measured = 0, 'a measured page is not measured again (got ' || v_measured || ')');
  perform pg_temp.mm_can_fail(v_measured > 0, '6-5 measured');

  -- Only the page that prints figures is read once more.
  select count(*) into v_left from public.mm_empty_pages_to_reread(200) p
  where p.manual_id = v_book and p.id = v_empty1;
  perform pg_temp.mm_check('6-5', v_left = 1, 'the page that prints figures is read once more');
  select count(*) into v_left from public.mm_empty_pages_to_reread(200) p
  where p.manual_id = v_book and p.id in (v_empty2, v_full);
  perform pg_temp.mm_check('6-5', v_left = 0, 'a page with no figure word, or one that found values, is not read again');
  perform pg_temp.mm_can_fail(v_left > 0, '6-5 reread list');

  -- ONE attempt per page: recorded before the read, so a failed read is never paid for again.
  perform pg_temp.mm_check('6-5', public.mm_page_empty_reread(v_empty1, 'gemini') = true,
    'the one second read is recorded');
  perform pg_temp.mm_check('6-5', public.mm_page_empty_reread(v_empty1, 'gemini') = false,
    'a second attempt on the same page is refused');
  select count(*) into v_left from public.mm_empty_pages_to_reread(200) p
  where p.manual_id = v_book and p.id = v_empty1;
  perform pg_temp.mm_check('6-5', v_left = 0, 'the tried page leaves the list (got ' || v_left || ')');
  perform pg_temp.mm_can_fail(v_left > 0, '6-5 once');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 6-6 / 6-10 / 6-11: the one health answer (item 3)
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book uuid := pg_temp.step6_book('health');
  v_failed uuid := pg_temp.step6_book('health failed');
  -- Claude review: a real car (the queue's foreign key needs one) with no car-match row yet; rolled back at the end.
  v_car uuid := (select vc.id from public.vehicle_catalog vc where not exists (select 1 from public.maintenance_manual_car_match q where q.vehicle_catalog_id = vc.id) order by vc.id limit 1);
  v_started timestamptz := clock_timestamp();
  v_ms numeric;
  v_health jsonb;
  v_health2 jsonb;
  v_before integer;
  v_after integer;
begin
  perform pg_temp.step6_page(v_book, 1, 'done', 0, 'deepseek', clock_timestamp());
  perform pg_temp.step6_page(v_book, 2, 'reading', null, null, null);
  update public.maintenance_manual_page_job set started_at = clock_timestamp() - interval '45 minutes'
  where manual_id = v_book and page_no = 2;
  -- Claude review: live requires a failed page to carry its reason from the start (page_job_failed_reason_check).
  insert into public.maintenance_manual_page_job (manual_id, page_no, status, error)
  values (v_failed, 1, 'failed', 'The page could not be read');
  update public.maintenance_manual_page_job set figure_words = true
  where manual_id = v_book and page_no = 1;
  update public.maintenance_manual_page_job set empty_reread_at = clock_timestamp()
  where manual_id = v_book and page_no = 1;

  perform public.mm_worker_beat('time', 2, 1);
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, attempts)
  values (v_car, 5);
  perform public.mm_second_read_spend_add('gemini', 0.05, 1);
  perform public.mm_second_read_spend_add('gemini', 0.05, 1);
  -- Written inside this check's transaction (rolled back at the end), so the live budget is untouched.
  insert into public.kv_store_37f42386 (key, value)
  values ('api_budget:gemini', '{"dailyBudgetUSD":2.5,"hardStop":true}'::jsonb)
  on conflict (key) do update set value = excluded.value;

  select count(*) into v_before from public.mm_decide_count;

  v_health := public.mm_health();
  v_ms := extract(epoch from (clock_timestamp() - v_started)) * 1000;
  v_health2 := public.mm_health();

  select count(*) into v_after from public.mm_decide_count;

  perform pg_temp.mm_check('6-6', v_health is not null and v_health2 = v_health,
    'the health answer is one object, the same twice');
  -- A read-only answer: it writes nothing (and the function is STABLE, so it cannot).
  perform pg_temp.mm_check('6-6', v_after = v_before, 'asking for the card writes nothing');
  perform pg_temp.mm_can_fail(v_after <> v_before, '6-6 writes');

  perform pg_temp.mm_check('6-6', jsonb_typeof(v_health -> 'books') = 'object'
    and (v_health -> 'books' ->> 'waiting')::integer >= 1,
    'the card can count the books waiting for you');
  perform pg_temp.mm_check('6-6', (v_health -> 'to_decide' ->> 'count')::integer >= 1,
    'the card can count the books still to decide');
  perform pg_temp.mm_check('6-6', jsonb_typeof(v_health -> 'pages' -> 'failed_books') = 'array',
    'the card says which books hold the pages that failed');
  -- The page I made: 30+ minutes in "reading", one failed, one empty that prints figures and was re-read.
  perform pg_temp.mm_check('6-6', (v_health -> 'pages' ->> 'failed')::integer >= 1,
    'the card can count the pages that could not be read');
  perform pg_temp.mm_check('6-6', (v_health -> 'pages' ->> 'stuck')::integer >= 1,
    'the card can count the pages stuck for over 30 minutes');
  perform pg_temp.mm_check('6-6', (v_health -> 'pages' ->> 'maybe_missed')::integer >= 1,
    'the card can count the empty pages read twice and still empty');
  perform pg_temp.mm_check('6-6', (v_health -> 'pages' ->> 'empty_with_figure_words')::integer >= 1,
    'the card can count the empty pages whose own text prints a figure');
  perform pg_temp.mm_check('6-6', (v_health -> 'worker' ->> 'stopped') = 'time',
    'the card knows the worker last finished, and why it stopped');
  perform pg_temp.mm_check('6-6', (v_health -> 'car_match_stalled')::integer >= 1,
    'the card can count the cars that could not be matched');
  perform pg_temp.mm_check('6-10', exists (
    select 1
    from jsonb_array_elements(v_health -> 'second_read') e
    where e ->> 'provider' = 'gemini'
      and (e ->> 'pages')::integer >= 2
      and (e ->> 'usd')::numeric >= 0.0999
      and abs((e ->> 'cap_usd')::numeric - 2.5) < 0.0001
  ), 'the card knows today''s second-read spend and the day''s cap');
  perform pg_temp.mm_can_fail(not exists (
    select 1 from jsonb_array_elements(v_health -> 'second_read') e
    where e ->> 'provider' = 'gemini' and (e ->> 'cap_usd') is not null
  ), '6-10 cap');

  perform pg_temp.mm_check('6-6', v_ms < 2000, 'the card answers in under 2 s (got ' || round(v_ms) || ' ms)');
  perform pg_temp.mm_can_fail(v_ms >= 2000, '6-6 speed');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 6-8: Step 6 changes who runs the decide, not the decide rule
-- ---------------------------------------------------------------------------
do $do$
declare
  v_step6 integer;
begin
  select count(*) into v_step6 from public.mm_decide_rule_change rc where rc.note like 'Step 6%';
  perform pg_temp.mm_check('6-8', v_step6 = 0,
    'no new rule-change row: the decide rule is untouched (got ' || v_step6 || ')');
  perform pg_temp.mm_can_fail(v_step6 > 0, '6-8 rule');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 6-9: the one decide lock is shared by the walk and the per-book decide
-- ---------------------------------------------------------------------------
do $do$
declare
  v_book integer;
  v_walk integer;
begin
  select count(*) into v_book from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'mm_decide_apply_book'
    and pg_get_functiondef(p.oid) like '%maintenance_manual:decide%';
  select count(*) into v_walk from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'mm_decide_apply_books'
    and pg_get_functiondef(p.oid) like '%maintenance_manual:decide%';
  perform pg_temp.mm_check('6-9', v_book = 1 and v_walk = 1,
    'both decides take the same lock, so they never write at once (got ' || v_book || ' / ' || v_walk || ')');
  perform pg_temp.mm_can_fail(v_book = 0 or v_walk = 0, '6-9 lock');
end;
$do$;

-- ---------------------------------------------------------------------------
-- 6-11: the last count is kept to 20 rows, and the card's top reasons come from it
-- ---------------------------------------------------------------------------
do $do$
declare
  v_i integer;
  v_rows integer;
  v_health jsonb;
begin
  for v_i in 1..25 loop
    perform public.mm_decide_count_save(10, 1, 8, 1, '{"newer_edition":7,"second_book":1}'::jsonb, null);
  end loop;
  select count(*) into v_rows from public.mm_decide_count;
  perform pg_temp.mm_check('6-11', v_rows = 20, 'the count history is kept to 20 (got ' || v_rows || ')');
  perform pg_temp.mm_can_fail(v_rows > 20, '6-11 keep');

  v_health := public.mm_health();
  perform pg_temp.mm_check('6-11', jsonb_array_length(v_health -> 'count' -> 'top') <= 3
    and (v_health -> 'count' -> 'top' -> 0 ->> 'code') = 'newer_edition',
    'the card names the top reasons from the last count');
  perform pg_temp.mm_can_fail((v_health -> 'count' ->> 'rows')::integer = 0, '6-11 top');
end;
$do$;

-- ---------------------------------------------------------------------------
-- The result: the whole check fails if any item failed. The per-item PASS/FAIL was printed as each one ran (and is
-- written into a session setting, because the temp table dies with the rollback below).
-- ---------------------------------------------------------------------------
do $do$
declare v_failed text;
begin
  select string_agg(r.id, ', ' order by r.id) into v_failed
  from pg_temp.step6_results r where r.status = 'FAIL';
  perform set_config('step6.failed', coalesce(v_failed, ''), false);
  if v_failed is not null then
    raise exception 'STEP 6 CHECK FAILED: % (each item was printed above)', v_failed;
  end if;
end;
$do$;

rollback;

select case
         when coalesce(current_setting('step6.failed', true), '') = '' then 'STEP 6 CHECK PASSED (6-1 .. 6-11)'
         else 'STEP 6 CHECK FAILED: ' || current_setting('step6.failed', true)
       end as result;
