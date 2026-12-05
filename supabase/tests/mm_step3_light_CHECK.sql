-- ============================================================================
-- R3-06 / step 3 made light - CHECK.
-- Run on the GoRide project (csfllzzastacofsvcdsc) AFTER supabase/migrations/<date>_mm_step3_light.sql is applied.
-- Everything runs inside ONE transaction that is ROLLED BACK at the end: nothing is kept and no live value changes.
--
-- What it proves:
--   1. The decision's claims set is the book's OWN cars only: the unnest is aliased `vc` and the predicate is
--      `sc.car = vc` (the ambiguous `sc.car = car` that silently dropped the car filter is gone).
--   2. A live "another book disagrees" value really has another book's row on the SAME car and key - the flag did not
--      become a cross-car false positive.
--   3. One book is applied in ONE call, through the ONE writer, and every approval it makes carries the run id and
--      approved_by_rule - the walk's undo can find them.
--   4. The worker's apply and the walk take the SAME transaction advisory lock, so only one decide runs at a time.
--   5. A book the walk decided disappears from mm_decide_books_ready: the worker cannot redo it.
-- Every test has a can-fail control: the same assertion, inverted, must raise.
--
-- An error stops the script; PASS lines are printed at the end.
-- ============================================================================

begin;

create or replace function pg_temp.mm_assert(p_ok boolean, p_label text)
returns void
language plpgsql
as $fn$
begin
  if p_ok is not true then
    raise exception 'CHECK FAILED: %', p_label;
  end if;
end;
$fn$;

create or replace function pg_temp.mm_assert_can_fail(p_ok boolean, p_label text)
returns void
language plpgsql
as $fn$
declare
  v_caught boolean := false;
begin
  begin
    perform pg_temp.mm_assert(p_ok, p_label);
  exception when others then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'CHECK FAILED: the test "%" cannot fail - it passes on the opposite outcome too.', p_label;
  end if;
end;
$fn$;

-- The biggest books, so the checks below never walk the whole library.
create or replace function pg_temp.mm_big_books(p_n integer default 10)
returns setof uuid
language sql
stable
as $fn$
  select s.manual_id
  from public.maintenance_manual_spec_row s
  where s.status = 'draft'
  group by s.manual_id
  order by count(*) desc
  limit greatest(1, p_n);
$fn$;

-- ============================================================================
-- 1. The claims set is the book's own cars only (the R3-06 bug).
-- ============================================================================
do $check$
declare
  v_def text;
begin
  v_def := pg_get_functiondef('public.mm_decide_classify(uuid,uuid,uuid,integer)'::regprocedure);

  perform pg_temp.mm_assert(
    position('JOIN unnest(s.version_ids) AS vc' in v_def) > 0,
    'the claims unnest is aliased vc');
  perform pg_temp.mm_assert(
    position('sc.car = vc' in v_def) > 0,
    'the claims predicate compares the scope car with the claims car (sc.car = vc)');
  perform pg_temp.mm_assert(
    position('sc.car = car' in v_def) = 0,
    'the ambiguous sc.car = car is gone (it resolved to sc.car = sc.car)');

  -- Can the test fail? The same assertion on text that does not contain it must raise.
  perform pg_temp.mm_assert_can_fail(position('sc.car = vc' in 'no predicate here') > 0, 'the claims car predicate is present');

  raise notice 'PASS 1: the claims set is the book''s own cars only (sc.car = vc).';
end
$check$;

-- ============================================================================
-- 2. A live cross-book disagreement is a real clash on a SHARED car.
-- ============================================================================
do $check$
declare
  v_book uuid;
  v_row record;
  v_other record;
begin
  for v_book in select pg_temp.mm_big_books(10) loop
    select c.spec_row_id, c.manual_id, c.kind, c.spec_key
      into v_row
    from public.mm_decide_classify(v_book, null, null, null) c
    where c.code = 'cross_book'
    limit 1;
    exit when v_row.spec_row_id is not null;
  end loop;

  if v_row.spec_row_id is null then
    raise exception 'CHECK FAILED (2): no live cross-book disagreement was found in the 10 biggest books.';
  end if;

  select s.manual_id, s.version_ids
    into v_other
  from public.maintenance_manual_spec_row s
  where s.id = v_row.spec_row_id;

  perform pg_temp.mm_assert(
    exists (
      select 1
      from public.maintenance_manual_spec_row o
      where o.manual_id <> v_row.manual_id
        and o.status in ('draft', 'active')
        and o.kind = v_row.kind
        and public.mm_spec_key_for(o.key, o.applies_to) = v_row.spec_key
        and o.version_ids && v_other.version_ids
        and private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
            <> private.mm_spec_value_core(private.mm_spec_value_text(
                 (select r.kind from public.maintenance_manual_spec_row r where r.id = v_row.spec_row_id),
                 (select r.value from public.maintenance_manual_spec_row r where r.id = v_row.spec_row_id)))
    ),
    'the cross-book disagreement has another book on the same car');

  perform pg_temp.mm_assert_can_fail(
    not exists (
      select 1
      from public.maintenance_manual_spec_row o
      where o.manual_id <> v_row.manual_id
        and o.status in ('draft', 'active')
        and o.kind = v_row.kind
        and public.mm_spec_key_for(o.key, o.applies_to) = v_row.spec_key
        and o.version_ids && v_other.version_ids
    ),
    'a cross-book disagreement is backed by a real shared-car row');

  raise notice 'PASS 2: cross-book disagreement % is a real clash on a shared car (book %).', v_row.spec_row_id, v_row.manual_id;
end
$check$;

-- ============================================================================
-- 3. One book is applied in ONE call, through the one writer, stamped with the run.
-- ============================================================================
do $check$
declare
  v_book uuid;
  v_run uuid;
  v_counts record;
  v_ok_row uuid;
  v_stamped integer;
begin
  -- A value the rule approves AND that the one writer will accept: no newer ACTIVE edition already holds that figure
  -- for one of its cars (the writer's own extra refusal, which the decision leaves to it).
  for v_book in select pg_temp.mm_big_books(10) loop
    select c.spec_row_id into v_ok_row
    from public.mm_decide_classify(v_book, null, null, null) c
    where c.verdict = 'approve'
      and not exists (
        select 1
        from unnest((select s.version_ids from public.maintenance_manual_spec_row s where s.id = c.spec_row_id)) car
        where public.mm_newer_edition_value(c.spec_row_id, car) is not null
      )
    limit 1;
    exit when v_ok_row is not null;
  end loop;

  if v_ok_row is null then
    raise exception 'CHECK FAILED (3): no book with a value the rule and the writer both accept was found.';
  end if;

  v_run := public.mm_decide_run_start('apply', 'manual', v_book, null);

  select * into v_counts
  from public.mm_decide_apply_book(v_run, v_book, 500);

  perform pg_temp.mm_assert(v_counts.skipped = false, 'the apply took the decide lock');
  perform pg_temp.mm_assert(v_counts.approved >= 1, 'the apply approved at least the value the rule proved');
  perform pg_temp.mm_assert_can_fail(v_counts.approved = 0, 'the apply approved something');

  select count(*) into v_stamped
  from public.maintenance_manual_spec_row s
  where s.manual_id = v_book
    and s.status = 'active'
    and s.approval_run_id = v_run
    and s.approved_by_rule = true
    and s.approval_reason is not null;

  perform pg_temp.mm_assert(v_stamped >= 1, 'the approvals carry the run id and approved_by_rule');
  perform pg_temp.mm_assert_can_fail(v_stamped = 0, 'the approvals are stamped with the run');

  raise notice 'PASS 3: book % applied in one call: % approved, % wait, % need a read; % rows stamped with run %.',
    v_book, v_counts.approved, v_counts.waited, v_counts.second_reads_needed, v_stamped, v_run;
end
$check$;

-- ============================================================================
-- 4. The worker's per-book apply and the walk take the SAME transaction advisory lock.
-- ============================================================================
do $check$
declare
  v_book_def text;
  v_walk_def text;
  v_ready_def text;
  v_key text := 'pg_try_advisory_xact_lock(hashtextextended(''maintenance_manual:decide'', 0))';
begin
  v_book_def := pg_get_functiondef('public.mm_decide_apply_book(uuid,uuid,integer)'::regprocedure);
  v_walk_def := pg_get_functiondef('public.mm_decide_apply_books(uuid,uuid,integer,integer,uuid)'::regprocedure);
  v_ready_def := pg_get_functiondef('public.mm_decide_books_ready(integer)'::regprocedure);

  perform pg_temp.mm_assert(position(v_key in v_book_def) > 0, 'the worker''s apply takes the one decide lock');
  perform pg_temp.mm_assert(position(v_key in v_walk_def) > 0, 'the walk takes the SAME decide lock');
  perform pg_temp.mm_assert(position(v_key in v_ready_def) = 0, 'a read-only helper takes no lock');
  perform pg_temp.mm_assert_can_fail(position(v_key in v_ready_def) > 0, 'the read-only helper takes the decide lock');

  raise notice 'PASS 4: one transaction advisory lock, shared by the worker''s apply and the walk.';
end
$check$;

-- ============================================================================
-- 5. A book the walk decided disappears from mm_decide_books_ready.
-- ============================================================================
do $check$
declare
  v_platform uuid := gen_random_uuid();
  v_car uuid := gen_random_uuid();
  v_book uuid := gen_random_uuid();
  v_run uuid;
  v_in_ready integer;
begin
  insert into public.vehicle_platform (id, code, maker) values (v_platform, 'CHECK_R3_06', 'Toyota');

  insert into public.vehicle_catalog (
    id, make, model, platform_id, market, powertrain, powertrain_status, production_start_year, production_end_year, status
  ) values (
    v_car, 'Toyota', 'R3-06 check model', v_platform, 'JP', 'ice', 'needs_check', 2020, 2022, 'active'
  );

  insert into public.maintenance_manual (
    id, platform_id, make, model, market, title, file_key, file_sha256, page_count, page_from, page_to, pages,
    status, uploaded_at, year_from, year_to
  ) values (
    v_book, v_platform, 'Toyota', 'R3-06 check model', 'JP', 'R3-06 check book', 'check/r3-06.pdf',
    repeat('a', 64), 10, 1, 10, '{1,2,3,4,5,6,7,8,9,10}'::integer[], 'waiting_check', '2000-01-01', 2020, 2022
  );

  insert into public.maintenance_manual_page_job (manual_id, page_no, status, finished_at)
  values (v_book, 1, 'done', '2000-01-01');

  insert into public.maintenance_manual_spec_row (
    manual_id, evidence_page, kind, key, value, version_ids, status, confidence
  ) values (
    v_book, 1, 'fluid', 'coolant_capacity_l', '{"value":"4.6"}'::jsonb, array[v_car], 'draft', 'likely'
  );

  -- Its page finished in 2000, so it sorts first: it is what the worker would decide next.
  select count(*) into v_in_ready from public.mm_decide_books_ready(1) r where r.manual_id = v_book;
  perform pg_temp.mm_assert(v_in_ready = 1, 'a finished book with a waiting value is ready for the worker');

  v_run := public.mm_decide_run_start('apply', 'bulk', null, null);
  insert into public.mm_decide_book_run (run_id, manual_id, approved, waited, second_reads_needed)
  values (v_run, v_book, 0, 1, 0);

  select count(*) into v_in_ready from public.mm_decide_books_ready(1) r where r.manual_id = v_book;
  perform pg_temp.mm_assert(v_in_ready = 0, 'a book the walk decided is NOT ready again');
  perform pg_temp.mm_assert_can_fail(v_in_ready = 1, 'the walk-decided book is still ready');

  raise notice 'PASS 5: a book the walk decided is not offered to the worker again.';
end
$check$;

-- Everything above is undone: no fixture, no approval, no run, no catalogue value is kept.
rollback;
