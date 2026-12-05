-- ============================================================================
-- Step 3 / the decide step (G1 + G7) - CHECK.
-- Run on the GoRide project (csfllzzastacofsvcdsc) AFTER the step-3 SQL is applied.
-- Everything runs inside ONE transaction that is ROLLED BACK at the end: nothing is kept and no live value changes.
--
-- What it proves, with today's live books and cars:
--   1. The HiAce coolant split by "with / without rear heater" is NEVER approved.
--   2. A value another book prints for the same car is approved, and the reason is "second book <title>".
--   3. A value the catalogue already holds is approved, and the reason is "catalogue already holds it".
--   4. A value inside its normal range with no second book needs a second read: the agreeing read approves it
--      ("range + second read"), the disagreeing read keeps both numbers and approves nothing.
--   5. A bulb row is never approved.
--   6. A cross-book disagreement waits, and its reason names the other book.
--   7. The decision writes NOTHING: the live catalogue and the value rows are byte-identical before and after a dry run.
--   8. The undo puts back the value mm_spec_history recorded, and returns the row to draft.
-- Every test has a can-fail control: the same assertion, inverted, must raise.
--
-- An error stops the script; PASS lines are printed at the end.
-- ============================================================================

begin;

-- A tiny assertion helper. It raises on the first false expectation, so the whole file stops.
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

-- The inverted assertion, caught and counted: the same test would fail if the outcome were the other one.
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

-- Walk the whole library's waiting values in batches and return the first row with this outcome.
create or replace function pg_temp.mm_find(p_verdict text, p_test text, p_code text, p_max_rows integer default 6000)
returns uuid
language plpgsql
as $fn$
declare
  v_after uuid := null;
  v_row record;
  v_scanned integer := 0;
  v_batch integer := 500;
  v_in_batch integer;
begin
  loop
    v_in_batch := 0;
    for v_row in
      select c.spec_row_id, c.verdict, c.test, c.code
      from public.mm_decide_classify(null, null, v_after, v_batch) c
      order by c.spec_row_id
    loop
      v_in_batch := v_in_batch + 1;
      v_scanned := v_scanned + 1;
      v_after := v_row.spec_row_id;
      if v_row.verdict = p_verdict
         and (p_test is null or v_row.test = p_test)
         and (p_code is null or v_row.code = p_code) then
        return v_row.spec_row_id;
      end if;
      exit when v_scanned >= p_max_rows;
    end loop;
    exit when v_in_batch < v_batch;
    exit when v_scanned >= p_max_rows;
  end loop;
  return null;
end;
$fn$;

-- ============================================================================
-- 1. The HiAce coolant, with and without rear heater: never approved.
-- ============================================================================
do $check$
declare
  v_ids uuid[];
  v_id uuid;
  v_decision record;
  v_seen integer := 0;
begin
  select array_agg(id) into v_ids
  from (
    select r.id
    from public.maintenance_manual_spec_row r
    join public.maintenance_manual m on m.id = r.manual_id
    where r.status = 'draft'
      and r.key = 'coolant_capacity_l'
      and r.applies_to ilike '%rear heater%'
      and m.title ilike '%HiAce%'
    order by r.id
    limit 5
  ) s;

  if v_ids is null or cardinality(v_ids) = 0 then
    raise exception 'CHECK FAILED (1): no live HiAce coolant row split by rear heater was found.';
  end if;

  foreach v_id in array v_ids loop
    v_seen := v_seen + 1;
    select * into v_decision from public.mm_decide_spec_row(v_id);
    if v_decision.verdict = 'approve' then
      raise exception 'CHECK FAILED (1): HiAce coolant % was approved by the rule (reason: %).', v_id, v_decision.reason;
    end if;
  end loop;

  -- The rule refuses it for a named reason, not by accident.
  select * into v_decision from public.mm_decide_spec_row(v_ids[1]);
  perform pg_temp.mm_assert(
    v_decision.code in ('not_sure', 'no_car', 'waits_note', 'same_book', 'not_covered'),
    'the HiAce coolant waits with a reason, not an accident: ' || coalesce(v_decision.code, 'none'));

  -- Can the test fail? Ask the same assertion as "the first row IS approved" - it must raise.
  perform pg_temp.mm_assert_can_fail(v_decision.verdict = 'approve', 'the HiAce coolant is approved');

  raise notice 'PASS 1: % HiAce rear-heater coolant rows are never approved (code %, reason: %)',
    v_seen, v_decision.code, left(v_decision.reason, 90);
end
$check$;

-- ============================================================================
-- 2. A value two books agree on: approved, and the reason is "second book <title>".
-- ============================================================================
do $check$
declare
  v_row uuid;
  v_decision record;
  v_title text;
begin
  v_row := pg_temp.mm_find('approve', 'second_book', null, 2500);
  if v_row is null then
    raise exception 'CHECK FAILED (2): no live value approved by a second book was found.';
  end if;

  select * into v_decision from public.mm_decide_spec_row(v_row);
  perform pg_temp.mm_assert(v_decision.test = 'second_book', 'the test that passed is the second book');
  perform pg_temp.mm_assert(v_decision.reason like 'second book %', 'the reason starts with "second book": ' || v_decision.reason);

  -- The title in the reason is a real book in the library, and it really prints the same value for the same car.
  select mm2.title into v_title
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual_spec_row o
    on o.manual_id <> r.manual_id
   and o.status in ('draft', 'active')
   and o.kind = r.kind
   and public.mm_spec_key_for(o.key, o.applies_to) = public.mm_spec_key_for(r.key, r.applies_to)
   and o.version_ids && r.version_ids
   and private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
       = private.mm_spec_value_core(private.mm_spec_value_text(r.kind, r.value))
  join public.maintenance_manual mm2 on mm2.id = o.manual_id
  where r.id = v_row
  order by mm2.title
  limit 1;

  if v_title is null then
    raise exception 'CHECK FAILED (2): the approved row has no agreeing book to name.';
  end if;
  perform pg_temp.mm_assert(exists (select 1 from public.maintenance_manual m where m.title = v_title),
    'the reason names a real book: ' || v_title);
  perform pg_temp.mm_assert(position(v_title in v_decision.reason) > 0,
    'the reason names the agreeing book (' || v_title || '): ' || v_decision.reason);

  -- It is a live shaping, not a fixture: the row has a car and a page.
  perform pg_temp.mm_assert(
    (select cardinality(r.version_ids) > 0 and r.evidence_page >= 1 from public.maintenance_manual_spec_row r where r.id = v_row),
    'the approved value is on at least one car and was read from a page');

  perform pg_temp.mm_assert_can_fail(v_decision.test = 'catalogue', 'the second-book value passed the catalogue test');

  raise notice 'PASS 2: % approved by the second book "%"; reason: %',
    v_decision.spec_key, v_title, v_decision.reason;
end
$check$;

-- ============================================================================
-- 3. A value the catalogue already holds: approved, reason "catalogue already holds it".
-- ============================================================================
do $check$
declare
  v_row uuid;
  v_decision record;
begin
  v_row := pg_temp.mm_find('approve', 'catalogue', null, 12000);
  if v_row is null then
    raise exception 'CHECK FAILED (3): no live value already held by the catalogue was approved.';
  end if;

  select * into v_decision from public.mm_decide_spec_row(v_row);
  perform pg_temp.mm_assert(v_decision.reason = 'catalogue already holds it', 'the catalogue reason is the owner''s words: ' || v_decision.reason);
  perform pg_temp.mm_assert_can_fail(v_decision.reason = 'range + second read', 'the catalogue approval passed the range test');

  raise notice 'PASS 3: % approved because the catalogue already holds it.', v_decision.spec_key;
end
$check$;

-- ============================================================================
-- 4. In range with no second book: needs a second read; agrees -> approved; disagrees -> waits with both numbers.
-- ============================================================================
do $check$
declare
  v_row uuid;
  v_decision record;
  v_value text;
  v_reason text;
begin
  v_row := pg_temp.mm_find('second_read', null, 'needs_second_read', 8000);
  if v_row is null then
    raise exception 'CHECK FAILED (4): no live value needing a second read was found.';
  end if;

  select * into v_decision from public.mm_decide_spec_row(v_row);
  perform pg_temp.mm_assert(v_decision.needs_second_read, 'the value needs a second read before anything is approved');
  perform pg_temp.mm_assert(v_decision.reason like '%normal range%', 'the reason says the value is inside its normal range: ' || v_decision.reason);
  v_value := v_decision.value_text;

  -- Can it fail? With no second read stored, approval must not be the outcome.
  perform pg_temp.mm_assert_can_fail(v_decision.verdict = 'approve', 'the un-read range value was approved');

  -- The other reader read the same figure: now it is proved and approved.
  perform public.mm_second_read_save(v_row, 'gemini', v_value, NULL, true);
  select * into v_decision from public.mm_decide_spec_row(v_row);
  perform pg_temp.mm_assert(v_decision.verdict = 'approve', 'an agreeing second read approves the range value (got ' || v_decision.verdict || ', ' || coalesce(v_decision.code, '-') || ')');
  perform pg_temp.mm_assert(v_decision.test = 'range_second_read', 'the test that passed is the range + second read');
  perform pg_temp.mm_assert(v_decision.reason = 'range + second read', 'the range approval reason is the owner''s words: ' || v_decision.reason);

  -- The other reader read a different figure: it waits, and the reason keeps both numbers.
  perform public.mm_second_read_save(v_row, 'deepseek', '999.9', NULL, false);
  select * into v_decision from public.mm_decide_spec_row(v_row);
  perform pg_temp.mm_assert(v_decision.verdict = 'wait', 'a disagreeing second read waits');
  perform pg_temp.mm_assert(v_decision.code = 'second_read_disagrees', 'the reason code is the disagreement: ' || coalesce(v_decision.code, '-'));
  v_reason := v_decision.reason;
  perform pg_temp.mm_assert(position('999.9' in v_reason) > 0 and position(v_value in v_reason) > 0,
    'the reason keeps both numbers (' || v_value || ' and 999.9): ' || v_reason);

  raise notice 'PASS 4: range value % needs a read; agrees -> approved; disagrees -> %, reason: %',
    v_value, v_decision.code, left(v_reason, 100);
end
$check$;

-- ============================================================================
-- 5. A bulb row is never approved.
-- ============================================================================
do $check$
declare
  v_row uuid;
  v_decision record;
begin
  select r.id into v_row
  from public.maintenance_manual_spec_row r
  where r.status = 'draft' and r.confidence = 'likely' and r.kind = 'bulb'
  order by r.id
  limit 1;

  if v_row is null then
    raise exception 'CHECK FAILED (5): no live bulb row was found.';
  end if;

  select * into v_decision from public.mm_decide_spec_row(v_row);
  perform pg_temp.mm_assert(v_decision.verdict <> 'approve', 'a bulb row is never approved by the rule');
  perform pg_temp.mm_assert(v_decision.code = 'bulb', 'a bulb row waits for a person with the CR-05 reason');
  perform pg_temp.mm_assert(v_decision.reason like '%free text%', 'the bulb reason explains itself: ' || v_decision.reason);

  perform pg_temp.mm_assert_can_fail(v_decision.verdict = 'approve', 'the bulb row was approved');

  raise notice 'PASS 5: a bulb row is never approved (code %, reason: %)', v_decision.code, left(v_decision.reason, 90);
end
$check$;

-- ============================================================================
-- 6. A cross-book disagreement waits with both books named.
-- ============================================================================
do $check$
declare
  v_row uuid;
  v_decision record;
  v_title text;
begin
  v_row := pg_temp.mm_find('wait', null, 'cross_book', 8000);
  if v_row is null then
    raise exception 'CHECK FAILED (6): no live cross-book disagreement was found.';
  end if;

  select * into v_decision from public.mm_decide_spec_row(v_row);
  perform pg_temp.mm_assert(v_decision.code = 'cross_book', 'the wait code is the cross-book disagreement');
  perform pg_temp.mm_assert(v_decision.reason like 'Another book disagrees:%', 'the reason names the disagreement: ' || v_decision.reason);

  -- The other book the reason names is a real title, and it is not this row's own book.
  select mm2.title into v_title
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual_spec_row o
    on o.manual_id <> r.manual_id
   and o.status in ('draft', 'active')
   and o.kind = r.kind
   and public.mm_spec_key_for(o.key, o.applies_to) = public.mm_spec_key_for(r.key, r.applies_to)
   and o.version_ids && r.version_ids
   and private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
       <> private.mm_spec_value_core(private.mm_spec_value_text(r.kind, r.value))
  join public.maintenance_manual mm2 on mm2.id = o.manual_id
  where r.id = v_row
  order by mm2.title
  limit 1;

  if v_title is null then
    raise exception 'CHECK FAILED (6): the waiting row has no disagreeing book to name.';
  end if;
  perform pg_temp.mm_assert(position(v_title in v_decision.reason) > 0,
    'the reason names the other book (' || v_title || '): ' || v_decision.reason);

  perform pg_temp.mm_assert_can_fail(v_decision.verdict = 'approve', 'the cross-book disagreement was approved');

  raise notice 'PASS 6: a cross-book disagreement waits; the reason names "%"', v_title;
end
$check$;

-- ============================================================================
-- 7. The decision writes nothing: a dry run over the library changes no value and no row.
-- (The switch itself is a platform setting and is proven by the route test
--  maintenance_manual_decide_routes.test.ts: "with the switch OFF, run refuses and writes nothing at all".)
-- ============================================================================
do $check$
declare
  v_catalog_before text;
  v_catalog_after text;
  v_specs_before text;
  v_specs_after text;
  v_active_before integer;
  v_active_after integer;
  v_audit_before integer;
  v_audit_after integer;
  v_row record;
  v_ids uuid[] := array[]::uuid[];
  v_batch integer := 0;
begin
  select md5(string_agg(id::text || ':' || COALESCE(engine_oil_capacity_l::text, '') || ':' || COALESCE(coolant_capacity_l::text, '') || ':' || COALESCE(fuel_tank_capacity::text, ''), ',' order by id))
    into v_catalog_before from public.vehicle_catalog;
  select md5(string_agg(value, ',' order by id)) into v_specs_before from public.catalog_spec_value;
  select count(*) into v_active_before from public.maintenance_manual_spec_row where status = 'active';
  select count(*) into v_audit_before from public.dominion_audit_log;

  -- A dry run: the same classifier the panel calls, and the per-row decision over its first rows.
  for v_row in select c.spec_row_id from public.mm_decide_classify(null, null, null, 300) c order by c.spec_row_id loop
    v_batch := v_batch + 1;
    if v_batch <= 40 then
      v_ids := v_ids || v_row.spec_row_id;
    end if;
  end loop;
  perform public.mm_decide_reasons(v_ids);

  select md5(string_agg(id::text || ':' || COALESCE(engine_oil_capacity_l::text, '') || ':' || COALESCE(coolant_capacity_l::text, '') || ':' || COALESCE(fuel_tank_capacity::text, ''), ',' order by id))
    into v_catalog_after from public.vehicle_catalog;
  select md5(string_agg(value, ',' order by id)) into v_specs_after from public.catalog_spec_value;
  select count(*) into v_active_after from public.maintenance_manual_spec_row where status = 'active';
  select count(*) into v_audit_after from public.dominion_audit_log;

  perform pg_temp.mm_assert(v_batch > 0, 'the dry run saw a waiting value');
  perform pg_temp.mm_assert(v_catalog_before = v_catalog_after, 'the catalogue columns are identical after the dry run');
  perform pg_temp.mm_assert(v_specs_before = v_specs_after, 'the named spec values are identical after the dry run');
  perform pg_temp.mm_assert(v_active_before = v_active_after, 'no value was approved by the dry run');
  perform pg_temp.mm_assert(v_audit_before = v_audit_after, 'the dry run wrote no history line');

  perform pg_temp.mm_assert_can_fail(v_catalog_before <> v_catalog_after, 'the dry run changed the catalogue');

  raise notice 'PASS 7: the dry run counted % values and wrote nothing (catalogue, spec values, active rows and history unchanged).', v_batch;
end
$check$;

-- ============================================================================
-- 8. Undo restores the value mm_spec_history recorded, and returns the row to draft.
-- ============================================================================
do $check$
declare
  v_row uuid;
  v_decision record;
  v_rows uuid[];
  v_run uuid;
  v_w record;
  v_car uuid;
  v_target text;
  v_old text;
  v_new text;
  v_after text;
  v_rows_back integer;
  v_values_back integer;
  v_undone boolean := false;
begin
  -- An approvable value whose target is catalog_spec_value (a grade or a fluid word), so the whole path is simple.
  select c.spec_row_id into v_row
  from public.mm_decide_classify(null, null, null, 2000) c
  where c.verdict = 'approve'
    and c.kind in ('fluid', 'fuel', 'battery')
    and c.spec_key not in ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity')
  order by c.spec_row_id
  limit 1;

  if v_row is null then
    raise exception 'CHECK FAILED (8): no live value approvable into a named spec was found.';
  end if;

  select * into v_decision from public.mm_decide_spec_row(v_row);
  select version_ids into v_rows from public.maintenance_manual_spec_row where id = v_row;

  v_run := public.mm_decide_run_start('apply', 'manual', null, null);
  v_car := null;
  for v_w in select * from public.maintenance_manual_spec_approve(v_row, null::uuid[], null::uuid, v_decision.reason, v_run) loop
    if v_w.refused_reason is null then
      v_car := v_w.written_version_id;
      v_target := v_w.target_table;
      v_old := v_w.old_value;
      v_new := v_w.new_value;
      exit;
    end if;
  end loop;

  if v_car is null then
    raise exception 'CHECK FAILED (8): the rule approval wrote no car for %.', v_decision.spec_key;
  end if;
  perform pg_temp.mm_assert(v_target = 'catalog_spec_value', 'the chosen value writes a named spec (got ' || COALESCE(v_target, '-') || ')');

  -- The approval was stamped as the rule's, with the test and the run.
  perform pg_temp.mm_assert(
    (select approved_by_rule and approval_reason = v_decision.reason and approval_run_id = v_run
       from public.maintenance_manual_spec_row where id = v_row),
    'the approval is stamped WHO=rule, the test, and the run');
  perform pg_temp.mm_assert(
    (select status = 'active' from public.maintenance_manual_spec_row where id = v_row),
    'the row is live after the rule approval');

  select value into v_new from public.catalog_spec_value
  where scope = 'variant' and spec_key = v_decision.spec_key and vehicle_catalog_id = v_car;
  perform pg_temp.mm_assert(btrim(v_new) = btrim(v_decision.value_text), 'the car holds the approved value');

  -- Undo: the old value goes back from the history, and the row returns to draft.
  for v_w in select * from public.mm_decide_undo(v_run, null) loop
    v_rows_back := v_w.rows_returned;
    v_values_back := v_w.values_restored;
  end loop;
  perform pg_temp.mm_assert(v_rows_back = 1, 'the undo returned one row to draft (got ' || v_rows_back || ')');
  perform pg_temp.mm_assert(v_values_back >= 1, 'the undo put a value back (got ' || v_values_back || ')');
  perform pg_temp.mm_assert(
    (select status = 'draft' and not approved_by_rule and approval_run_id is null and approval_reason is null
       from public.maintenance_manual_spec_row where id = v_row),
    'the row is a waiting value again, with no rule stamp');

  select value into v_after from public.catalog_spec_value
  where scope = 'variant' and spec_key = v_decision.spec_key and vehicle_catalog_id = v_car;
  if v_old is null then
    perform pg_temp.mm_assert(v_after is null, 'the value the approval created was removed (old was nothing)');
  else
    perform pg_temp.mm_assert(v_after = v_old, 'the old value is back (' || COALESCE(v_old, 'nothing') || ', got ' || COALESCE(v_after, 'nothing') || ')');
  end if;

  -- Can it fail? Undoing the same run twice must be refused.
  begin
    perform public.mm_decide_undo(v_run, null);
  exception when others then
    v_undone := true;
  end;
  perform pg_temp.mm_assert(v_undone, 'a run cannot be undone twice');

  raise notice 'PASS 8: undo restored % on % (old %, new %) and returned the row to draft.',
    v_decision.spec_key, v_car, COALESCE(v_old, 'nothing'), COALESCE(v_new, 'nothing');
end
$check$;

-- ============================================================================
-- 9. (Claude's review) Undo never wipes a newer value: if the catalogue no longer holds what the run wrote, the newer
--    value stays and is counted as kept. Control: the same undo without the newer write puts the old value back (8).
-- ============================================================================
do $check$
declare
  v_row uuid;
  v_decision record;
  v_run uuid;
  v_w record;
  v_car uuid;
  v_after text;
  v_kept integer := 0;
begin
  select c.spec_row_id into v_row
  from public.mm_decide_classify(null, null, null, 2000) c
  where c.verdict = 'approve'
    and c.kind in ('fluid', 'fuel', 'battery')
    and c.spec_key not in ('engine_oil_capacity_l', 'coolant_capacity_l', 'fuel_tank_capacity')
  order by c.spec_row_id desc
  limit 1;
  if v_row is null then
    raise exception 'CHECK FAILED (9): no live value approvable into a named spec was found.';
  end if;

  select * into v_decision from public.mm_decide_spec_row(v_row);
  v_run := public.mm_decide_run_start('apply', 'manual', null, null);
  for v_w in select * from public.maintenance_manual_spec_approve(v_row, null::uuid[], null::uuid, v_decision.reason, v_run) loop
    if v_w.refused_reason is null and v_car is null then
      v_car := v_w.written_version_id;
    end if;
  end loop;
  if v_car is null then
    raise exception 'CHECK FAILED (9): the rule approval wrote no car.';
  end if;

  -- A person writes a newer figure on that car after the run.
  update public.catalog_spec_value set value = 'NEWER BY A PERSON'
  where scope = 'variant' and spec_key = v_decision.spec_key and vehicle_catalog_id = v_car;

  for v_w in select * from public.mm_decide_undo(v_run, null) loop
    v_kept := v_w.values_kept;
  end loop;

  select value into v_after from public.catalog_spec_value
  where scope = 'variant' and spec_key = v_decision.spec_key and vehicle_catalog_id = v_car;
  perform pg_temp.mm_assert(v_after = 'NEWER BY A PERSON', 'the newer value survived the undo (got ' || COALESCE(v_after, 'nothing') || ')');
  perform pg_temp.mm_assert(v_kept >= 1, 'the undo counted the kept value (got ' || v_kept || ')');
  perform pg_temp.mm_assert(
    (select status = 'draft' from public.maintenance_manual_spec_row where id = v_row),
    'the row still returns to draft');

  raise notice 'PASS 9: undo kept the newer value on % (% kept).', v_car, v_kept;
end
$check$;

-- ============================================================================
-- 10. (Claude's review) One walk = one run: counts add up across calls, the last call finishes it, a finished run
--     takes nothing more.
-- ============================================================================
do $check$
declare
  v_run uuid;
  v_refused boolean := false;
begin
  v_run := public.mm_decide_run_start('apply', 'bulk', null, null);
  perform public.mm_decide_run_add(v_run, 3, 2, 1, 0, null, false);
  perform public.mm_decide_run_add(v_run, 4, 1, 0, 5, 'second_read_cap', true);
  perform pg_temp.mm_assert(
    (select approved = 7 and waited = 3 and second_reads = 1 and second_reads_needed = 5
            and stopped = 'second_read_cap' and finished_at is not null
       from public.mm_decide_run where id = v_run),
    'the walk run holds the sum of both calls and is finished');
  begin
    perform public.mm_decide_run_add(v_run, 1, 0, 0, 0, null, false);
  exception when others then
    v_refused := true;
  end;
  perform pg_temp.mm_assert(v_refused, 'a finished run takes no more counts');
  raise notice 'PASS 10: one walk run added both calls and refused a third after finishing.';
end
$check$;

-- ============================================================================
-- Done. Nothing above is kept.
-- ============================================================================
do $check$
begin
  raise notice 'PASS: every step-3 decide check passed. Rolling back; no live value changed.';
end
$check$;

rollback;
