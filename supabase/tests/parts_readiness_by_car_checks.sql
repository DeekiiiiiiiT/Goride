-- Checks for *_parts_readiness_by_car.sql: after every kind of change, working out only the marked cars gives exactly
-- what a full rebuild gives. Test copy only; everything is rolled back.
-- docker exec -i <db container> psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/parts_readiness_by_car_checks.sql
begin;
set local client_min_messages = notice;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as $$ select ('c4a50000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- Platforms: 1 parent, 2 and 3 its children, 4 linked to 2, 5 apart, 6 empty, 100+ for cars that have nothing to do with it.
insert into public.vehicle_platform (id, code, label) select pg_temp.u(n), 'RDY-' || n, 'Ready ' || n from unnest(array[1, 4, 5, 6]) n;
insert into public.vehicle_platform (id, code, label, parent_id, family_evidence_url) values (pg_temp.u(2), 'RDY-2', 'Ready 2', pg_temp.u(1), 'https://example.com/f'), (pg_temp.u(3), 'RDY-3', 'Ready 3', pg_temp.u(1), 'https://example.com/f');
insert into public.vehicle_platform (id, code, label) select pg_temp.u(n), 'RDY-' || n, 'Ready ' || n from generate_series(100, 159) n;
insert into public.engine_family (id, code) values (pg_temp.u(11), 'RDY-E1'), (pg_temp.u(12), 'RDY-E2');
insert into public.maintenance_service_categories (id, code, name, kind, icon_key, sort_order) values (pg_temp.u(20), 'rdy-area', 'Ready area', 'system', 'wrench', 990);
insert into public.maintenance_service_categories (id, code, name, kind, op_code, parent_id, icon_key, sort_order, is_part, part_type_status, position_scheme)
select pg_temp.u(20 + row_number() over ()::integer), 'rdy-' || lower(o), o, 'component', o, pg_temp.u(20), 'wrench', 991, true, 'active', 'none'
from unnest(array['BRK-PADS', 'ENG-OIL', 'FILT-AIR']) o where not exists (select 1 from public.maintenance_service_categories c where c.op_code = o);
create function pg_temp.part_type(p text) returns uuid language sql stable as $$ select id from public.maintenance_service_categories where op_code = p order by id limit 1 $$;
insert into public.part_category (id, slug, label) values (pg_temp.u(30), 'rdy', 'Ready category');

-- Cars: 201 on the parent, 202 and 203 on its children, 204 on the linked one, 205 apart with the same engine as 202, 206 same make and model as 202, no platform.
insert into public.vehicle_catalog (id, make, model, chassis_code, production_start_year, production_end_year, platform_id, engine_family_id, powertrain_status) values
  (pg_temp.u(201), 'Rdy', 'Parent', 'R1', 2010, 2020, pg_temp.u(1), null, 'needs_check'),
  (pg_temp.u(202), 'Rdy', 'Child', 'R2', 2012, 2020, pg_temp.u(2), pg_temp.u(11), 'needs_check'),
  (pg_temp.u(203), 'Rdy', 'Sibling', 'R3', 2014, 2020, pg_temp.u(3), pg_temp.u(12), 'needs_check'),
  (pg_temp.u(204), 'Rdy', 'Linked', 'R4', 2014, 2020, pg_temp.u(4), null, 'needs_check'),
  (pg_temp.u(205), 'Rdy', 'Engine', 'R5', 2014, 2020, pg_temp.u(5), pg_temp.u(11), 'needs_check'),
  (pg_temp.u(206), 'RDY', 'child', 'R2', 2013, 2020, null, null, 'needs_check');
insert into public.vehicle_catalog (id, make, model, chassis_code, production_start_year, platform_id, powertrain_status)
select pg_temp.u(300 + n), 'Rdy', 'Other ' || n, 'X' || n, 2015, pg_temp.u(100 + n), 'needs_check' from generate_series(0, 59) n;
insert into public.platform_feature_flags (name, enabled) values ('parts_auto_match_enabled', true) on conflict (name) do update set enabled = true;
insert into public.part_interchange_group (id, code, fit_scope) values (pg_temp.u(41), 'RDY-G1', 'body'), (pg_temp.u(42), 'RDY-G2', 'powertrain'), (pg_temp.u(43), 'RDY-G3', 'body');
insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, part_kind, interchange_group_id, maintenance_component_id, catalog_decision, evidence_url) values
  (pg_temp.u(51), pg_temp.u(30), 'Rdy pads', 'RDY-PADS', 'Toyota', 'oem', pg_temp.u(41), pg_temp.part_type('BRK-PADS'), 'confirmed', 'https://example.com/a'),
  (pg_temp.u(52), pg_temp.u(30), 'Rdy oil filter', 'RDY-OIL', 'Toyota', 'oem', pg_temp.u(42), pg_temp.part_type('ENG-OIL'), 'confirmed', 'https://example.com/b');

select public.refresh_variant_parts_readiness_if_dirty();
select pg_temp.check((select count(*) from public.variant_parts_readiness) = (select count(*) from public.vehicle_catalog), 'the first run does every car');
select pg_temp.check((select count(*) from private.variant_part_tiers) = (select count(*) from public.vehicle_catalog), 'and stores the parts per tier for each');

-- p_changes: did this change the answer for a car? p_all: may this one do every car?
create function pg_temp.same(what text, p_changes boolean default true, p_all boolean default false) returns void language plpgsql as $$
declare v_cars uuid[]; v_changed integer; v_diff integer;
begin
  create temp table before_change on commit drop as select variant_id, cells from public.variant_parts_readiness;
  v_cars := private.readiness_cars((select array_agg(id) from private.variant_parts_readiness_marks));
  if not p_all and v_cars is null then raise exception 'FAILED: % did every car', what; end if;
  if v_cars && (select array_agg(pg_temp.u(300 + n)) from generate_series(0, 59) n) then raise exception 'FAILED: % did cars it does not touch', what; end if;
  perform public.refresh_variant_parts_readiness_if_dirty();
  select count(*) into v_diff from (
    (select variant_id, components_ready, ready, cells from public.variant_parts_readiness except select * from private.variant_parts_readiness_rows())
    union all (select * from private.variant_parts_readiness_rows() except select variant_id, components_ready, ready, cells from public.variant_parts_readiness)) d;
  if v_diff > 0 then raise exception 'FAILED: % differs from a full rebuild (% rows)', what, v_diff; end if;
  select count(*) into v_changed from before_change b full join public.variant_parts_readiness t using (variant_id) where b.cells is distinct from t.cells;
  drop table before_change;
  if p_changes and v_changed = 0 then raise exception 'FAILED: % changed nothing, so it proves nothing', what; end if;
  if exists (select 1 from private.variant_parts_readiness_marks) then raise exception 'FAILED: % left marks behind', what; end if;
  raise notice 'ok: % (% cars done, % changed)', what, coalesce(cardinality(v_cars)::text, 'all'), v_changed;
end $$;

-- ── parts ──
insert into public.part_listing (id, interchange_group_id, vehicle_catalog_id, position, evidence_url, trust) values (pg_temp.u(61), pg_temp.u(41), pg_temp.u(202), 'front', 'https://example.com/l', 'confirmed');
select pg_temp.check((select array_agg(kind) from private.variant_parts_readiness_marks) = array['near'], 'one saved part leaves one mark, not "all"');
select pg_temp.same('a part listed on a car reaches its family');
insert into public.part_listing (id, interchange_group_id, vehicle_catalog_id, position, evidence_url, trust) values (pg_temp.u(62), pg_temp.u(42), pg_temp.u(202), 'front', 'https://example.com/l', 'confirmed');
select pg_temp.same('an engine part reaches the cars with that engine');
select pg_temp.check((select cells->>'ENG-OIL' from public.variant_parts_readiness where variant_id = pg_temp.u(205)) = 'verified', 'also the one on another platform');
insert into public.platform_component_link (id, platform_a_id, platform_b_id, scope, maintenance_component_id, evidence_url) values (pg_temp.u(71), pg_temp.u(2), pg_temp.u(4), 'component', pg_temp.part_type('BRK-PADS'), 'https://example.com/k');
select pg_temp.same('a link between two platforms');
update public.part_listing set year_from = 2013 where id = pg_temp.u(61);
select pg_temp.same('the years of a listing');
update public.part_listing set year_from = null, note = 'x' where id = pg_temp.u(61);
select pg_temp.same('and back');
update public.part_listing set note = 'y', verified_at = now() where id = pg_temp.u(61);
select pg_temp.check(not exists (select 1 from private.variant_parts_readiness_marks), 'a note on a listing marks nothing');
update public.part_master set catalog_decision = 'rejected' where id = pg_temp.u(51);
select pg_temp.same('a rejected part');
update public.part_master set catalog_decision = 'confirmed' where id = pg_temp.u(51);
select pg_temp.same('a confirmed part');
update public.part_master set maintenance_component_id = pg_temp.part_type('FILT-AIR') where id = pg_temp.u(51);
select pg_temp.same('a part of another type');
update public.part_master set maintenance_component_id = pg_temp.part_type('BRK-PADS'), part_kind = 'aftermarket' where id = pg_temp.u(51);
select pg_temp.same('an aftermarket part');
update public.part_master set part_kind = 'oem' where id = pg_temp.u(51);
select pg_temp.same('a car maker part again');
update public.part_master set interchange_group_id = pg_temp.u(43) where id = pg_temp.u(51);
select pg_temp.same('a part moved to another group');
update public.part_master set interchange_group_id = pg_temp.u(41) where id = pg_temp.u(51);
select pg_temp.same('and moved back');
update public.part_interchange_group set fit_scope = 'body' where id = pg_temp.u(42);
select pg_temp.same('a group that fits by body');
update public.part_interchange_group set fit_scope = 'powertrain' where id = pg_temp.u(42);
select pg_temp.same('and by engine again');
insert into public.part_listing_exclusion (id, interchange_group_id, vehicle_catalog_id, reason, evidence_url) values (pg_temp.u(81), pg_temp.u(41), pg_temp.u(203), 'no', 'https://example.com/x');
select pg_temp.same('a part ruled out for one car');
delete from public.part_listing_exclusion where id = pg_temp.u(81);
select pg_temp.same('and allowed again');

-- ── cars and families ──
update public.vehicle_catalog set platform_id = pg_temp.u(5) where id = pg_temp.u(202);
select pg_temp.same('a car moved to another platform: its old family loses the part');
update public.vehicle_catalog set platform_id = pg_temp.u(2) where id = pg_temp.u(202);
select pg_temp.same('and moved back');
update public.vehicle_catalog set engine_family_id = pg_temp.u(12) where id = pg_temp.u(202);
select pg_temp.same('a car with another engine');
update public.vehicle_catalog set model = 'Renamed' where id = pg_temp.u(202);
select pg_temp.same('a renamed car: its namesake loses the part');
update public.vehicle_catalog set model = 'Child', engine_family_id = pg_temp.u(11) where id = pg_temp.u(202);
select pg_temp.same('and all put back');
update public.vehicle_catalog set description = 'x', updated_at = now() where id = pg_temp.u(202);
select pg_temp.check(not exists (select 1 from private.variant_parts_readiness_marks), 'a description marks nothing');
update public.vehicle_platform set parent_id = pg_temp.u(6) where id = pg_temp.u(2);
select pg_temp.same('a platform with another parent');
update public.vehicle_platform set parent_id = pg_temp.u(1) where id = pg_temp.u(2);
select pg_temp.same('and back again');
update public.platform_component_link set platform_b_year_from = 2030 where id = pg_temp.u(71);
select pg_temp.same('the years of a link');
delete from public.platform_component_link where id = pg_temp.u(71);
select pg_temp.same('a link removed', false);

-- ── facts ──
insert into public.catalog_component_applicability (id, scope, platform_id, component_id, applicable, reason) values (pg_temp.u(91), 'platform', pg_temp.u(1), pg_temp.part_type('FILT-AIR'), false, 'none');
select pg_temp.same('a part type a whole family does not have');
delete from public.catalog_component_applicability where id = pg_temp.u(91);
select pg_temp.same('and has again');
insert into public.spec_key (key, label, value_type, component_id) values ('rdy_key', 'Ready', 'text', pg_temp.part_type('FILT-AIR'));
select pg_temp.same('a new fact about a part type may do every car', false, true);
insert into public.catalog_spec_value (id, spec_key, scope, engine_family_id, value, evidence_url, trust) values (pg_temp.u(92), 'rdy_key', 'engine_family', pg_temp.u(11), '5', 'https://example.com/s', 'confirmed');
select pg_temp.same('a fact about an engine');
update public.catalog_spec_value set trust = 'needs_checking' where id = pg_temp.u(92);
select pg_temp.same('a fact no longer confirmed');

-- ── worked-out fits ──
delete from public.part_listing where id = pg_temp.u(61);
select pg_temp.same('a listing removed');
insert into public.part_fit_derived (id, interchange_group_id, vehicle_catalog_id, position, rule, reason_code, status, engine_version) values (pg_temp.u(95), pg_temp.u(41), pg_temp.u(202), 'front', 'oe_number', 'oe_number', 'live', 1);
select pg_temp.same('a fit the matcher found');
update public.part_fit_derived set status = 'suppressed' where id = pg_temp.u(95);
select pg_temp.same('a fit it took back');
update public.part_fit_derived set status = 'live' where id = pg_temp.u(95);
select pg_temp.same('a fit it found again');
update public.platform_feature_flags set enabled = false where name = 'parts_auto_match_enabled';
select pg_temp.same('the matcher switched off does every car', true, true);

-- ── gone ──
delete from public.part_fit_derived where vehicle_catalog_id = pg_temp.u(202);
delete from public.part_listing where vehicle_catalog_id = pg_temp.u(202);
delete from public.vehicle_catalog where id = pg_temp.u(202);
select pg_temp.same('a deleted car takes its parts along');
insert into public.vehicle_catalog (id, make, model, chassis_code, production_start_year, powertrain_status) values (pg_temp.u(210), 'Rdy', 'New', 'N1', 2020, 'needs_check');
select pg_temp.same('a new car');

-- ── the health page reads the stored counts ──
insert into public.part_listing (interchange_group_id, vehicle_catalog_id, position, evidence_url, trust) values (pg_temp.u(41), pg_temp.u(201), 'front', 'https://example.com/l', 'confirmed');
select public.refresh_variant_parts_readiness_if_dirty();
select pg_temp.check(public.part_match_health(null)->'tierBreakdown' = (select coalesce(jsonb_object_agg(t.tier::text, t.cnt), '{}') from (
  select pf.tier, count(*) as cnt from public.vehicle_catalog_live vc cross join lateral public.parts_for_vehicle(vc.id, null, vc.production_start_year) pf group by pf.tier) t)
  and public.part_match_health(null)->'tierBreakdown' <> '{}', 'health shows the same parts per tier as working out every car');
update private.variant_part_tiers set tiers = '{"7": 1}' where variant_id = pg_temp.u(300);
select pg_temp.check(public.part_match_health(null)->'tierBreakdown' ? '7', 'and gets them from the stored counts');
select public.refresh_catalog_demand_and_readiness();
select pg_temp.check(not public.part_match_health(null)->'tierBreakdown' ? '7', 'the nightly run does every car again');
select pg_temp.check(not bool_or(has_table_privilege(r, t, 'select')), 'nobody outside can read the marks or counts')
  from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['private.variant_parts_readiness_marks', 'private.variant_part_tiers']) t;
rollback;
