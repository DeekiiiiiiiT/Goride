-- ============================================================================
-- S4 + CR-06 check - the approve guard, and refused cars that no longer lose the value.
-- Run on the GoRide project (csfllzzastacofsvcdsc) AFTER docs/manuals_S1_S5_LIVE_apply.sql is pasted.
-- Everything runs inside one transaction that is ROLLED BACK at the end: nothing is kept and no live value changes.
--
-- What it proves:
--   1. CR-06: a 3-car value with 1 car the book does not cover writes the 2 covered cars and RETURNS the third as
--      refused with a reason.
--   2. S4 / CR-01: a 2-car value whose first car already holds a DIFFERENT value from this book is refused for THAT
--      car only - the reason names both figures (13.2 and 11.2) - and the clean car is still written. No error, no
--      rollback: 1 written, 1 refused.
--   3. The refused car still holds the first value (13.2), and each row is live with only the cars it wrote.
-- An error stops the script; a PASS line is printed at the end.
-- ============================================================================

begin;

do $check$
declare
  v_book uuid;
  v_car1 uuid;
  v_car2 uuid;
  v_car3 uuid;
  v_other uuid;
  v_row_a uuid;
  v_row_b uuid;
  v_written integer;
  v_refused integer;
  v_reason text;
  v_rec record;
  v_held text;
  v_live_ids uuid[];
begin
  -- A live book and three cars it covers. The differential key used below has no active value on those cars from any
  -- book yet, so the guard starts clean (the transaction is rolled back in any case).
  select r.manual_id, r.version_ids[1], r.version_ids[2], r.version_ids[3]
    into v_book, v_car1, v_car2, v_car3
  from public.maintenance_manual_spec_row r
  where r.status = 'draft'
    and cardinality(r.version_ids) >= 3
    and public.mm_manual_covers_car(r.manual_id, r.version_ids[1]) is null
    and public.mm_manual_covers_car(r.manual_id, r.version_ids[2]) is null
    and public.mm_manual_covers_car(r.manual_id, r.version_ids[3]) is null
    and not exists (
      select 1 from public.maintenance_manual_spec_row a
      where a.status = 'active'
        and a.kind = 'fluid'
        and a.key = 'differential_oil_capacity_l'
        and (r.version_ids[1] = any (a.version_ids)
             or r.version_ids[2] = any (a.version_ids)
             or r.version_ids[3] = any (a.version_ids))
    )
  order by r.manual_id
  limit 1;
  if v_book is null then
    raise exception 'CHECK FAILED: no live book with three covered cars was found to test with.';
  end if;

  -- A fourth car the book does NOT cover (another model, another market or another engine).
  select vc.id into v_other
  from public.vehicle_catalog vc
  where public.mm_manual_covers_car(v_book, vc.id) is not null
    and vc.id <> all (array[v_car1, v_car2, v_car3])
  limit 1;
  if v_other is null then
    raise exception 'CHECK FAILED: no car outside the book was found to test the refusal with.';
  end if;

  -- 1. One value ticked on three cars, one of which the book does not cover.
  insert into public.maintenance_manual_spec_row (manual_id, evidence_page, kind, key, value, applies_to, version_ids)
  values (v_book, 1, 'fluid', 'differential_oil_capacity_l', '{"value":"13.2","unit":"L"}', 'Rear differential', array[v_car1, v_car2, v_other])
  returning id into v_row_a;

  v_written := 0;
  v_refused := 0;
  for v_rec in select * from public.maintenance_manual_spec_approve(v_row_a, null::uuid[], null::uuid) loop
    if v_rec.refused_reason is null then
      v_written := v_written + 1;
    else
      v_refused := v_refused + 1;
      v_reason := v_rec.refused_reason;
    end if;
  end loop;

  if v_written <> 2 then
    raise exception 'CHECK FAILED (CR-06): % cars were written, not 2.', v_written;
  end if;
  if v_refused <> 1 then
    raise exception 'CHECK FAILED (CR-06): % cars were refused, not 1.', v_refused;
  end if;
  if coalesce(btrim(v_reason), '') = '' then
    raise exception 'CHECK FAILED (CR-06): the refused car was returned with no reason.';
  end if;

  select version_ids into v_live_ids from public.maintenance_manual_spec_row where id = v_row_a;
  if cardinality(v_live_ids) <> 2 or v_other = any (v_live_ids) then
    raise exception 'CHECK FAILED (CR-06): the live row records % cars (the refused car must not be one).', cardinality(v_live_ids);
  end if;

  select value into v_held
  from public.catalog_spec_value
  where scope = 'variant' and spec_key = 'differential_oil_capacity_l' and vehicle_catalog_id = v_car1;
  if v_held is distinct from '13.2' then
    raise exception 'CHECK FAILED: the first value did not reach the car (got %).', coalesce(v_held, 'nothing');
  end if;

  -- 2. A 2-car value: one car already holds 13.2 from this book, one is clean. The clean car must still be written.
  insert into public.maintenance_manual_spec_row (manual_id, evidence_page, kind, key, value, applies_to, version_ids)
  values (v_book, 2, 'fluid', 'differential_oil_capacity_l', '{"value":"11.2","unit":"L"}', 'Rear differential, FR', array[v_car1, v_car3])
  returning id into v_row_b;

  v_written := 0;
  v_refused := 0;
  v_reason := null;
  for v_rec in select * from public.maintenance_manual_spec_approve(v_row_b, null::uuid[], null::uuid) loop
    if v_rec.refused_reason is null then
      v_written := v_written + 1;
    else
      v_refused := v_refused + 1;
      v_reason := v_rec.refused_reason;
    end if;
  end loop;

  if v_written <> 1 then
    raise exception 'CHECK FAILED (S4): % cars were written, not 1 (the clean car must still be written).', v_written;
  end if;
  if v_refused <> 1 then
    raise exception 'CHECK FAILED (S4): % cars were refused, not 1.', v_refused;
  end if;
  if coalesce(btrim(v_reason), '') = '' then
    raise exception 'CHECK FAILED (S4): the refused car was returned with no reason.';
  end if;
  if position('13.2' in v_reason) = 0 or position('11.2' in v_reason) = 0 then
    raise exception 'CHECK FAILED (S4): the reason does not name both values: %', v_reason;
  end if;

  select version_ids into v_live_ids from public.maintenance_manual_spec_row where id = v_row_b;
  if cardinality(v_live_ids) <> 1 or v_car3 <> all (v_live_ids) then
    raise exception 'CHECK FAILED (S4): the live row does not hold exactly the clean car.';
  end if;

  -- 3. The refused car still holds the first value; the clean car holds the second.
  select value into v_held
  from public.catalog_spec_value
  where scope = 'variant' and spec_key = 'differential_oil_capacity_l' and vehicle_catalog_id = v_car1;
  if v_held is distinct from '13.2' then
    raise exception 'CHECK FAILED (S4): the refused car changed value (now %).', coalesce(v_held, 'nothing');
  end if;
  select value into v_held
  from public.catalog_spec_value
  where scope = 'variant' and spec_key = 'differential_oil_capacity_l' and vehicle_catalog_id = v_car3;
  if v_held is distinct from '11.2' then
    raise exception 'CHECK FAILED (S4): the clean car did not get the second value (got %).', coalesce(v_held, 'nothing');
  end if;

  raise notice 'PASS: 3-car value wrote 2 and refused 1; 2-car value wrote the clean car and refused the clashing one, naming both 13.2 and 11.2; the refused car still holds 13.2.';
end
$check$;

rollback;
