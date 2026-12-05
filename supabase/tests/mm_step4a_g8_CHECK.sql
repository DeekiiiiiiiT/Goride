-- ============================================================================
-- Step 4a / G8 - CHECK.
-- Run on the GoRide project (csfllzzastacofsvcdsc) AFTER supabase/migrations/<date>_mm_step4a_g8.sql is applied.
-- ONE transaction, ROLLED BACK at the end: no live value changes.
--
-- Proves the four rules, each with a can-fail control:
--   G8-1 a tyre never clashes because the other book prints ANOTHER SIZE; a same size + another pressure still waits.
--   G8-2 a fluid is compared by the maker's code: "Auto Fluid WS" IS "ATF WS"; "CVT Fluid FE" is not "TC".
--   G8-3 an older edition of the same market is set aside (newer_edition) and names the newer book.
--   G8-4 a newer draft writes over an older LIVE value through the one writer, with history.
-- ============================================================================

begin;

create or replace function pg_temp.mm_assert(p_ok boolean, p_label text)
returns void language plpgsql as $fn$
begin
  if p_ok is not true then raise exception 'CHECK FAILED: %', p_label; end if;
end;
$fn$;

create or replace function pg_temp.mm_assert_can_fail(p_ok boolean, p_label text)
returns void language plpgsql as $fn$
declare v_caught boolean := false;
begin
  begin
    perform pg_temp.mm_assert(p_ok, p_label);
  exception when others then v_caught := true;
  end;
  if not v_caught then
    raise exception 'CHECK FAILED: the test "%" cannot fail - it passes on the opposite outcome too.', p_label;
  end if;
end;
$fn$;

create or replace function pg_temp.mm_big_books(p_n integer default 12)
returns setof uuid language sql stable as $fn$
  select s.manual_id from public.maintenance_manual_spec_row s
  where s.status = 'draft' group by s.manual_id order by count(*) desc limit greatest(1, p_n);
$fn$;

-- ============================================================================
-- G8-1: another SIZE is never a clash; same size + another pressure is.
-- ============================================================================
do $check$
declare
  v_row uuid;
  v_code text;
  v_book uuid;
  v_strict uuid;
  v_strict_code text;
begin
  select r.id, r.manual_id into v_row, v_book
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual_spec_row o
    on o.kind = 'tyre' and o.status in ('draft', 'active') and o.manual_id <> r.manual_id and o.key = r.key
   and o.version_ids && r.version_ids
   and upper(regexp_replace(COALESCE(o.value ->> 'size', ''), '\s+', '', 'g'))
       <> upper(regexp_replace(COALESCE(r.value ->> 'size', ''), '\s+', '', 'g'))
  where r.kind = 'tyre' and r.status = 'draft'
  limit 1;

  if v_row is null then
    raise exception 'CHECK FAILED (G8-1): no two live books print another tyre size at the same position.';
  end if;

  select c.code into v_code from public.mm_decide_classify(v_book, null, null, null) c where c.spec_row_id = v_row;
  perform pg_temp.mm_assert(v_code is distinct from 'cross_book', 'another tyre size is not a cross-book clash');
  perform pg_temp.mm_assert_can_fail(v_code = 'cross_book', 'another tyre size is a cross-book clash');

  -- The real disagreement (same size, another pressure) must still block.
  select r.id, r.manual_id into v_strict, v_book
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual_spec_row o
    on o.kind = 'tyre' and o.status in ('draft', 'active') and o.manual_id <> r.manual_id and o.key = r.key
   and o.version_ids && r.version_ids
   and upper(regexp_replace(COALESCE(o.value ->> 'size', ''), '\s+', '', 'g'))
       = upper(regexp_replace(COALESCE(r.value ->> 'size', ''), '\s+', '', 'g'))
   -- Both books must print a pressure (a row with none waits as no_number, which proves nothing here),
   -- and r is the OLDER book: the newer book's value is the one that goes ahead (G8-3).
   and COALESCE(r.value ->> 'pressure_kpa', '') <> '' and COALESCE(o.value ->> 'pressure_kpa', '') <> ''
   and (o.value ->> 'pressure_kpa') <> (r.value ->> 'pressure_kpa')
   and public.mm_edition_date(o.manual_id) > public.mm_edition_date(r.manual_id)
  where r.kind = 'tyre' and r.status = 'draft'
  limit 1;

  if v_strict is not null then
    select c.code into v_strict_code from public.mm_decide_classify(v_book, null, null, null) c where c.spec_row_id = v_strict;
    perform pg_temp.mm_assert(v_strict_code in ('cross_book', 'newer_edition', 'same_book', 'out_of_range'), 'the same size with another pressure still waits');
    perform pg_temp.mm_assert_can_fail(v_strict_code is null, 'the same size with another pressure is approved');
  end if;

  raise notice 'PASS G8-1: another size is not a clash (%); same size + other pressure code %.', v_code, v_strict_code;
end
$check$;

-- ============================================================================
-- G8-2: the maker's code decides, the wrapper words never do.
-- ============================================================================
do $check$
begin
  perform pg_temp.mm_assert(
    private.mm_spec_value_core('Toyota Genuine ATF WS') = private.mm_spec_value_core('Toyota Genuine Auto Fluid WS'),
    'ATF WS and Auto Fluid WS are one value');
  perform pg_temp.mm_assert(
    private.mm_spec_value_core('ATF Type T-IV') = private.mm_spec_value_core('Auto Fluid T-IV'),
    'ATF T-IV and Auto Fluid T-IV are one value');
  perform pg_temp.mm_assert(
    private.mm_spec_value_core('CVT Fluid FE') <> private.mm_spec_value_core('Toyota CVT Fluid TC'),
    'CVT FE and TC are different fluids');
  perform pg_temp.mm_assert(
    private.mm_spec_value_core('Hypoid Gear Oil SX') = private.mm_spec_value_core('Toyota Genuine Hypoid Gear Oil SX'),
    'Hypoid Gear Oil SX is one code');
  perform pg_temp.mm_assert(
    private.mm_spec_value_core('Brake Fluid 2500H-A') = private.mm_spec_value_core('Toyota Genuine Brake Fluid 2500H-A'),
    'Brake Fluid 2500H-A is one code');
  perform pg_temp.mm_assert_can_fail(
    private.mm_spec_value_core('Toyota Genuine ATF WS') = private.mm_spec_value_core('Toyota Genuine ATF Type T-IV'),
    'ATF WS and ATF T-IV are one value');
  raise notice 'PASS G8-2: a fluid compares by its maker code.';
end
$check$;

-- ============================================================================
-- G8-3: an older edition of the same market is set aside and names the newer book.
-- ============================================================================
do $check$
declare
  v_old uuid;
  v_old_book uuid;
  v_new_book text;
  v_code text;
  v_reason text;
begin
  select r.id, r.manual_id, mm.title
    into v_old, v_old_book, v_new_book
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  join public.maintenance_manual_spec_row o
    on o.kind = r.kind and public.mm_spec_key_for(o.key, o.applies_to) = public.mm_spec_key_for(r.key, r.applies_to)
   and o.status in ('draft', 'active') and o.manual_id <> r.manual_id
   and o.version_ids && r.version_ids
  join public.maintenance_manual mm
    on mm.id = o.manual_id and mm.status <> 'rejected' and mm.market = m.market
   and (public.mm_edition_date(mm.id), mm.uploaded_at) > (public.mm_edition_date(m.id), m.uploaded_at)
  where r.status = 'draft'
    and r.kind <> 'tyre'
    and private.mm_spec_value_core(private.mm_spec_value_text(r.kind, r.value))
        <> private.mm_spec_value_core(private.mm_spec_value_text(o.kind, o.value))
    and exists (
      select 1 from unnest(r.version_ids) car
      where car = any (o.version_ids) and public.mm_manual_covers_car(mm.id, car) is null
    )
    -- R3-08: the newer book does not ALSO print this value for that car.
    and not exists (
      select 1 from public.maintenance_manual_spec_row n
      where n.manual_id = mm.id and n.kind = r.kind and n.status in ('draft', 'active')
        and public.mm_spec_key_for(n.key, n.applies_to) = public.mm_spec_key_for(r.key, r.applies_to)
        and n.version_ids && r.version_ids
        and private.mm_spec_value_core(private.mm_spec_value_text(n.kind, n.value))
            = private.mm_spec_value_core(private.mm_spec_value_text(r.kind, r.value))
    )
    -- Nothing from its own book blocks it first (the rule checks same_book before newer_edition).
    and not exists (
      select 1 from public.maintenance_manual_spec_row b
      where b.manual_id = r.manual_id and b.status = 'active' and b.id <> r.id and b.kind = r.kind
        and public.mm_spec_key_for(b.key, b.applies_to) = public.mm_spec_key_for(r.key, r.applies_to)
        and b.version_ids && r.version_ids
        and private.mm_spec_value_core(private.mm_spec_value_text(b.kind, b.value))
            <> private.mm_spec_value_core(private.mm_spec_value_text(r.kind, r.value))
    )
  order by public.mm_edition_date(mm.id) desc
  limit 1;

  if v_old is null then
    raise exception 'CHECK FAILED (G8-3): no live older/newer same-market pair was found.';
  end if;

  select c.code into v_code from public.mm_decide_classify(v_old_book, null, null, null) c where c.spec_row_id = v_old;
  perform pg_temp.mm_assert(v_code = 'newer_edition', 'the older value is set aside by the newer edition (was ' || COALESCE(v_code, 'approve') || ')');
  perform pg_temp.mm_assert_can_fail(v_code is null, 'the older value is approved over the newer edition');

  select d.reason into v_reason from public.mm_decide_spec_row(v_old) d;
  perform pg_temp.mm_assert(v_reason like '%newer edition%', 'the reason names the newer edition: ' || left(v_reason, 90));

  raise notice 'PASS G8-3: older value set aside; newer book named (%): %', v_new_book, left(v_reason, 120);
end
$check$;

-- ============================================================================
-- G8-4: an older LIVE value does not block the newer draft; the one writer replaces it with history.
-- ============================================================================
do $check$
declare
  v_new uuid;
  v_car uuid;
  v_book uuid;
  v_newer text;
  v_before integer;
  v_writes integer;
begin
  select r.id, r.manual_id, car
    into v_new, v_book, v_car
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  join public.maintenance_manual_spec_row a
    on a.kind = r.kind and public.mm_spec_key_for(a.key, a.applies_to) = public.mm_spec_key_for(r.key, r.applies_to)
   and a.status = 'active' and a.manual_id <> r.manual_id
   and a.version_ids && r.version_ids
  join public.maintenance_manual mo
    on mo.id = a.manual_id and mo.market = m.market
   and (public.mm_edition_date(m.id), m.uploaded_at) > (public.mm_edition_date(mo.id), mo.uploaded_at)
  join lateral (select car from unnest(r.version_ids) car where car = any (a.version_ids) limit 1) c on true
  where r.status = 'draft'
    and private.mm_spec_value_core(private.mm_spec_value_text(r.kind, r.value))
        <> private.mm_spec_value_core(private.mm_spec_value_text(a.kind, a.value))
    and public.mm_manual_covers_car(m.id, c.car) is null
    -- A tyre of another size is one more allowed size, not a replacement (G8-1); test a real replacement.
    and r.kind <> 'tyre'
    -- Nothing from its own book blocks the write first (the writer's S4 refusal).
    and not exists (
      select 1 from public.maintenance_manual_spec_row b
      where b.manual_id = r.manual_id and b.status = 'active' and b.id <> r.id and b.kind = r.kind
        and public.mm_spec_key_for(b.key, b.applies_to) = public.mm_spec_key_for(r.key, r.applies_to)
        and c.car = any (b.version_ids)
        and private.mm_spec_value_core(private.mm_spec_value_text(b.kind, b.value))
            <> private.mm_spec_value_core(private.mm_spec_value_text(r.kind, r.value))
    )
  limit 1;

  if v_new is null then
    -- 3 Dec: none exists on live yet (almost nothing from an older book is live with a newer draft that differs).
    raise notice 'SKIPPED G8-4: no older-live / newer-draft pair on live yet - nothing to test.';
    return;
  end if;

  -- The older live value must NOT block the newer draft (would be 'a newer edition already gives this figure').
  v_newer := public.mm_newer_edition_value(v_new, v_car);
  perform pg_temp.mm_assert(v_newer is null, 'the older live value does not block the newer draft');
  perform pg_temp.mm_assert_can_fail(v_newer is not null, 'the older live value blocks the newer draft');

  select count(*) into v_before from public.dominion_audit_log a where a.action = 'spec_approve' and a.after ->> 'spec_row_id' = v_new::text;

  -- Write it through the ONE writer, inside this rolled-back transaction.
  perform public.maintenance_manual_spec_approve(v_new, array[v_car], null, 'G8-4 check', null);

  select count(*) into v_writes from public.dominion_audit_log a where a.action = 'spec_approve' and a.after ->> 'spec_row_id' = v_new::text;
  perform pg_temp.mm_assert(v_writes > v_before, 'the newer value was written through the one writer, with history');
  perform pg_temp.mm_assert_can_fail(v_writes = v_before, 'the newer value left no history');

  raise notice 'PASS G8-4: the newer draft wrote over the older live value through maintenance_manual_spec_approve (% history rows).', v_writes - v_before;
end
$check$;

rollback;
