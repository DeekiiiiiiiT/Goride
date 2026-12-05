-- ============================================================================
-- BU-ENG-41 §live check — the FC-stack coolant's own key, the book's proved powertrain, and the fuels the catalogue
-- could not name. Run on the GoRide project (csfllzzastacofsvcdsc) AFTER docs/manuals_bu_eng_41_LIVE_apply.sql.
-- Read-only: every statement is a select (no writes, no transaction needed). An error stops the script.
--
-- What it proves:
--   1. the FC-stack coolant has its own key, and a coolant line's key is routed by one function (mm_spec_key_for):
--      the engine's coolant stays coolant_capacity_l, the PCU / inverter's goes to hybrid_coolant_capacity_l, the
--      intercooler's to intercooler_coolant_capacity_l, the FC stack's to fc_stack_coolant_capacity_l — never over the
--      car's main coolant;
--   2. the three fuel words the catalogue could not name derive: LPG → ice/petrol, an LPG hybrid → hev/petrol,
--      E85 → ice/petrol, and a hydrogen engine → ice/hydrogen (never a fuel-cell car, never needs_check);
--   3. no existing car's derived powertrain changes: every non-confirmed row's stored (powertrain, fuel) is what the
--      new function derives (read 1 Dec 2026: 2725 rows checked, 0 would change);
--   4. every book uploaded before this has powertrain and model_codes NULL, so the new placement gates are dormant and
--      no live book's ticks change. The per-model counts below are the baseline read at 1 Dec 2026
--      (books / values / values with a car ticked), for the owner to compare after the deploy.
-- ============================================================================

do $check$
declare
  v_text text;
  v_n integer;
  v_books integer;
  v_left integer;
begin
  -- 1. the key, and the one routing rule.
  select count(*) into v_n from public.spec_key where key = 'fc_stack_coolant_capacity_l';
  if v_n <> 1 then
    raise exception 'CHECK FAILED: spec_key has no fc_stack_coolant_capacity_l.';
  end if;
  if public.mm_spec_key_for('coolant_capacity_l', 'エンジン') <> 'coolant_capacity_l' then
    raise exception 'CHECK FAILED: a plain coolant line does not stay coolant_capacity_l.';
  end if;
  if public.mm_spec_key_for('coolant_capacity_l', 'パワーコントロールユニット') <> 'hybrid_coolant_capacity_l' then
    raise exception 'CHECK FAILED: the PCU coolant is not routed to hybrid_coolant_capacity_l.';
  end if;
  if public.mm_spec_key_for('coolant_capacity_l', 'インバーター') <> 'hybrid_coolant_capacity_l' then
    raise exception 'CHECK FAILED: the inverter coolant is not routed to hybrid_coolant_capacity_l.';
  end if;
  if public.mm_spec_key_for('coolant_capacity_l', 'インタークーラー') <> 'intercooler_coolant_capacity_l' then
    raise exception 'CHECK FAILED: the intercooler coolant is not routed to intercooler_coolant_capacity_l.';
  end if;
  if public.mm_spec_key_for('coolant_capacity_l', 'FC スタック') <> 'fc_stack_coolant_capacity_l' then
    raise exception 'CHECK FAILED: the FC stack coolant is not routed to fc_stack_coolant_capacity_l.';
  end if;
  if public.mm_spec_key_for('coolant_capacity_l', 'トヨタ純正 FC スタッククーラント') <> 'fc_stack_coolant_capacity_l' then
    raise exception 'CHECK FAILED: the printed FC stack coolant line is not routed to its own key.';
  end if;
  if public.mm_spec_key_for('coolant_capacity_l', 'Fuel cell stack') <> 'fc_stack_coolant_capacity_l' then
    raise exception 'CHECK FAILED: an English fuel-cell-stack coolant line is not routed to its own key.';
  end if;

  -- 2. the fuels the catalogue could not name.
  select powertrain || '/' || fuel into v_text from public.vehicle_catalog_derive_powertrain('LPG', null, 'LPG');
  if v_text <> 'ice/petrol' then
    raise exception 'CHECK FAILED: LPG derives % (expected ice/petrol).', v_text;
  end if;
  select powertrain || '/' || fuel into v_text from public.vehicle_catalog_derive_powertrain('Hybrid(LPG)', null, 'Hybrid');
  if v_text <> 'hev/petrol' then
    raise exception 'CHECK FAILED: an LPG hybrid derives % (expected hev/petrol).', v_text;
  end if;
  select powertrain || '/' || fuel into v_text from public.vehicle_catalog_derive_powertrain('Petrol/E85', null, 'Gas');
  if v_text <> 'ice/petrol' then
    raise exception 'CHECK FAILED: E85 derives % (expected ice/petrol).', v_text;
  end if;
  select powertrain || '/' || fuel into v_text from public.vehicle_catalog_derive_powertrain('Hydrogen', 'Hydrogen', 'Hydrogen');
  if v_text <> 'ice/hydrogen' then
    raise exception 'CHECK FAILED: a hydrogen engine derives % (expected ice/hydrogen).', v_text;
  end if;
  select powertrain || '/' || fuel into v_text from public.vehicle_catalog_derive_powertrain('Hydrogen', 'Fuel Cell', 'Hydrogen');
  if v_text <> 'fcev/hydrogen' then
    raise exception 'CHECK FAILED: a fuel-cell car derives % (expected fcev/hydrogen).', v_text;
  end if;

  -- 3. no existing car's derived powertrain changes.
  select count(*) into v_n
  from public.vehicle_catalog c
  cross join lateral public.vehicle_catalog_derive_powertrain(c.fuel_type, c.engine_type, c.fuel_category) d
  where c.powertrain_status <> 'confirmed'
    and (c.powertrain is distinct from d.powertrain or c.fuel is distinct from d.fuel);
  if v_n <> 0 then
    raise exception 'CHECK FAILED: % car rows would derive a different powertrain than the one stored.', v_n;
  end if;

  -- 4. the new gates are dormant: no book has a proved powertrain or a printed 型式 list yet.
  select count(*) into v_books from public.maintenance_manual;
  select count(*) into v_left from public.maintenance_manual where powertrain is not null or coalesce(cardinality(model_codes), 0) > 0;
  if v_left <> 0 then
    raise exception 'CHECK FAILED: % of % books carry a powertrain / 型式 list; the per-model tick counts below no longer describe the same books.', v_left, v_books;
  end if;

  raise notice 'CHECK PASSED: FC-stack coolant key + routing, LPG / flex / hydrogen-engine words, 0 changed car rows, % books all dormant.', v_books;
end;
$check$;

-- The baseline read at 1 Dec 2026, per model: books / values / values with a car ticked (unchanged by this work, because
-- every book keeps powertrain and model_codes NULL). Compare it after the deploy.
select m.model,
       count(distinct m.id) as books,
       count(s.id) as values_total,
       count(s.id) filter (where coalesce(cardinality(s.version_ids), 0) > 0) as values_ticked,
       count(s.id) filter (where s.status = 'active') as approved
from public.maintenance_manual m
left join public.maintenance_manual_spec_row s on s.manual_id = m.id
where m.make = 'Toyota'
  and m.model in ('Liteace', 'Townace', 'Regiusace', 'Pixis Van', 'Pixis Van (BEV)', 'Probox', 'Succeed', 'Noah', 'Voxy', 'C-HR')
group by 1
order by 1;
