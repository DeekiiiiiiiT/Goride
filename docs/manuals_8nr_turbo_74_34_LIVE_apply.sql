-- ============================================================================
-- 74-34 — three 8NR-FTS cars had no engine type, so the turbo-only intercooler coolant skipped them
-- Live project csfllzzastacofsvcdsc. The owner pastes this whole file once. DATA ONLY: no migration, no logbook line.
--
-- FOUND 3 Dec checking the approved C-HR 2022 JP petrol book (7fa3dd90, C-HR_OM_JP_M10605_1_2208.pdf PDF p.464 /
-- printed p.462): the radiator table prints engine 6.5 L and intercooler 1.9 L with no drive split, so both 8NR-FTS
-- cars of the book (NGX10 FF and NGX50 4WD, 2019-2023) take 1.9 L. Only NGX10 got it: NGX50 767b4928 has
-- engine_type NULL, so the intercooler rule (turbo cars only) left it out. Its sister cars all say Turbo.
-- 8NR-FTS is the 1.2 L turbo in every book. The same gap is on the JP Corolla NRE210 and Corolla Touring NRE210W.
--
-- WHAT IT DOES: engine_type = 'Turbo' on those three cars; the book's 1.9 L intercooler figure on NGX50 767b4928
-- (same key, trust and evidence as on NGX10) and that car added to the approved value's cars; the three cars queued
-- so their waiting values are placed again by the same rule.
-- ============================================================================

begin;

do $do$
declare
  v_n integer;
  v_row uuid := '9b4ac27f-8dd0-49ed-aac0-7c5b4b5822c7';
  v_car uuid := '767b4928-18a9-4031-be55-b8f8eb12025f';
begin
  select count(*) into v_n from public.dominion_audit_log where action like 'mm_74_34%';
  if v_n > 0 then raise exception '74-34 already applied. Nothing changed.'; end if;

  select count(*) into v_n from public.vehicle_catalog
  where id in ('767b4928-18a9-4031-be55-b8f8eb12025f', '26453091-7194-40ef-9a97-cd51283eed47', '9f3ff4f3-9b37-4c27-86c2-268da387d54b')
    and engine_code = '8NR-FTS' and engine_type is null;
  if v_n <> 3 then raise exception 'expected the three 8NR-FTS cars with no engine type; found %. Nothing changed.', v_n; end if;

  select count(*) into v_n from public.maintenance_manual_spec_row
  where id = v_row and status = 'active' and key = 'coolant_capacity_l' and applies_to = 'intercooler'
    and value->>'value' = '1.9' and not (v_car = any(version_ids));
  if v_n <> 1 then raise exception 'the C-HR 2022 intercooler value is not as read (approved 1.9 L without NGX50). Nothing changed.'; end if;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'mm_74_34_engine_type', 'vehicle_catalog', c.id,
         jsonb_build_object('engine_type', c.engine_type), jsonb_build_object('engine_type', 'Turbo')
  from public.vehicle_catalog c
  where c.id in ('767b4928-18a9-4031-be55-b8f8eb12025f', '26453091-7194-40ef-9a97-cd51283eed47', '9f3ff4f3-9b37-4c27-86c2-268da387d54b');

  update public.vehicle_catalog set engine_type = 'Turbo'
  where id in ('767b4928-18a9-4031-be55-b8f8eb12025f', '26453091-7194-40ef-9a97-cd51283eed47', '9f3ff4f3-9b37-4c27-86c2-268da387d54b')
    and engine_code = '8NR-FTS' and engine_type is null;

  if public.mm_manual_covers_car('7fa3dd90-c39b-456d-8213-dd53a5160409', v_car) is not null then
    raise exception 'the book does not cover NGX50 767b4928. Rolled back.';
  end if;

  insert into public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, evidence_url, verified_at,
                                         trust, trust_route, source_note)
  values ('intercooler_coolant_capacity_l', 'variant', v_car, '1.9',
          'r2:private/maintenance-manuals/7fa3dd90-c39b-456d-8213-dd53a5160409.pdf', now(), 'confirmed', 'maker_document',
          'Read from Toyota C-HR 2022 owner''s manual (JP), printed page 462.')
  on conflict (spec_key, vehicle_catalog_id) where scope = 'variant' do update
  set value = excluded.value, evidence_url = excluded.evidence_url, verified_at = now(), trust = excluded.trust,
      trust_route = excluded.trust_route, source_note = excluded.source_note;

  update public.maintenance_manual_spec_row set version_ids = version_ids || v_car, updated_at = now() where id = v_row;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'mm_74_34_intercooler', 'catalog_spec_value', v_car, null,
          jsonb_build_object('spec_key', 'intercooler_coolant_capacity_l', 'value', '1.9', 'spec_row_id', v_row));

  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select id, now(), 0, null from public.vehicle_catalog
  where id in ('767b4928-18a9-4031-be55-b8f8eb12025f', '26453091-7194-40ef-9a97-cd51283eed47', '9f3ff4f3-9b37-4c27-86c2-268da387d54b')
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;

  -- after-checks
  select count(*) into v_n from public.vehicle_catalog where engine_code = '8NR-FTS' and engine_type is null;
  if v_n > 0 then raise exception 'after the fix % 8NR-FTS car(s) still have no engine type. Rolled back.', v_n; end if;
  select count(*) into v_n from public.catalog_spec_value
  where scope = 'variant' and spec_key = 'intercooler_coolant_capacity_l' and value = '1.9'
    and vehicle_catalog_id in ('767b4928-18a9-4031-be55-b8f8eb12025f', '945784c0-816d-44cf-9efb-7073d1e9ca3b');
  if v_n <> 2 then raise exception 'after the fix % of the two C-HR 2019-2023 turbos carry 1.9 L. Rolled back.', v_n; end if;
end $do$;

commit;
