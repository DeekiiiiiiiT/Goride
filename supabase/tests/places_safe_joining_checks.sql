-- Joining two places, for every kind (docs/plans/places-architecture.md, step 1). Everything is rolled back.
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
-- These ATMs only stand for a place: no bank is asked here.
update places.place_type set needs_brand = false where slug = 'atm';
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.refused(p_sql text, p_like text, p_label text) returns void language plpgsql as $$
begin begin execute p_sql; exception when others then if sqlstate <> 'PT409' or sqlerrm not like p_like then raise exception '%: % %', p_label, sqlstate, sqlerrm; end if; return; end; raise exception '%: was allowed', p_label; end $$;

-- 1. Every column that holds a place's id has an answer here. A new one fails this until somebody says what joining does with it.
create temp table answer (col text primary key, how text not null);
insert into answer values
  ('places.place_alias.place_id', 'merge_place'), ('places.place_facility.place_id', 'merge_place'), ('places.place_evidence.place_id', 'merge_place'), ('places.place_change_proposal.place_id', 'merge_place'),
  ('places.place_capability.place_id', 'merge_place'), ('places.place_capability.station_id', 'merge_place'), ('places.price_observation.place_id', 'merge_place'), ('places.price_observation.station_id', 'merge_place'),
  ('places.price_current.place_id', 'merge_place'), ('places.price_current.station_id', 'merge_place'), ('places.published_fuel_price.place_id', 'merge_place'), ('places.fleet_price_report.place_id', 'merge_place'),
  ('places.plug_price_report.place_id', 'merge_place'), ('places.station_check.place_id', 'merge_place'), ('places.station_check.resolved_place_id', 'merge_place'),
  ('places.route_stand.place_id', 'keep_stand_links'), ('places.stand_lead.place_id', 'keep_stand_links'), ('places.bus_stop.place_id', 'keep_stand_links'),
  ('places.centre.place_id', 'keep_centre_links: read through duplicate_of'), ('places.stand_centre.stand_id', 'keep_centre_links'), ('places.stand_centre.centre_id', 'keep_centre_links'),
  ('places.lead.place_id', 'stays: which place the visit made; read through live_id'),   ('places.place_link.child_id', 'keep_place_links'), ('places.place_link.host_id', 'keep_place_links'), ('places.place.duplicate_of', 'keep_joined_things'), ('places.place_not_duplicate.place_a', 'keep_joined_things'), ('places.place_not_duplicate.place_b', 'keep_joined_things'), ('fuel.refinery.place_id', 'keep_joined_things'),
  ('places.jaa_not_match.place_id', 'keep_joined_things'), ('explorer.place_report.place_id', 'keep_joined_things'), ('explorer.bus_report.stop_place', 'keep_joined_things'), ('explorer.fuel_log.station_id', 'keep_joined_things'),
  ('explorer.saved_item.item_id', 'keep_joined_things'),
  ('places.jaa_site.place_id', 'stays: the JAA functions read through duplicate_of'), ('places.jaa_not_listed.place_id', 'stays: said about the listing that is gone'),
  ('places.stand_survey.place_id', 'stays: what was sent from the street, and moving it would let that phone rewrite the kept stand'), ('explorer.pin_receipt.place_id', 'stays: who sent which pin'),
  ('fleet.fuel_fill_tracker_check.station_id', 'stays: what was checked that day'), ('partners.location.place_id', 'refused: the shop is kept in Plug Partners'),
  ('toll.charges.plaza_id', 'refused: may_join'), ('toll.plaza_rules.plaza_id', 'refused: may_join'), ('toll.plaza_rates.plaza_id', 'refused: may_join'), ('fleet.toll_ledger.plaza_id', 'refused: may_join'), ('rides.ride_toll_crossings.toll_plaza_id', 'refused: may_join');
do $$
declare missing text; gone text;
begin
  with found as (
    select c.conrelid::regclass::text || '.' || a.attname as col from pg_constraint c join unnest(c.conkey) u(n) on true join pg_attribute a on a.attrelid = c.conrelid and a.attnum = u.n where c.contype = 'f' and c.confrelid = 'places.place'::regclass
    union
    select c.table_schema || '.' || c.table_name || '.' || c.column_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
      where t.table_type = 'BASE TABLE' and c.udt_name = 'text' and c.table_schema in ('places', 'explorer', 'partners', 'fuel', 'fleet', 'toll', 'rides')
        and (c.column_name ~ '(^|_)(place|station|plaza|stand|centre)_id$' or c.column_name = 'stop_place'))
  select (select string_agg(col, ', ') from found where col not in (select a.col from answer a)), (select string_agg(a.col, ', ') from answer a where a.col not in (select col from found) and a.col <> 'explorer.saved_item.item_id') into missing, gone;
  if missing is not null then raise exception 'Say what joining two places does with: %', missing; end if;
  if gone is not null then raise exception 'No longer there: %', gone; end if;
end $$;

-- 2. Only the server.
do $$
declare r record;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places' and p.proname in ('live_id', 'may_join', 'brought_back', 'keep_joined_things') loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception 'public can run %', r.proname; end if;
  end loop;
  perform pg_temp.is(has_function_privilege('service_role', 'places.live_id(text)', 'execute'), true, 'the server can');
end $$;

insert into auth.users (id, email) values ('00000000-0000-4000-9000-0000000000e1', 'psj1@local.test'), ('00000000-0000-4000-9000-0000000000e2', 'psj2@local.test');
insert into explorer.profile (user_id) values ('00000000-0000-4000-9000-0000000000e1'), ('00000000-0000-4000-9000-0000000000e2') on conflict do nothing;
insert into places.place (id, place_type, name, lat, lng, status, pin_state) values
  ('psj-a', 'gas_station', 'Psj A', 18.10, -77.10, 'verified', 'confirmed'), ('psj-b', 'gas_station', 'Psj B', 18.1001, -77.1001, 'verified', 'confirmed'), ('psj-c', 'gas_station', 'Psj C', 18.1002, -77.1002, 'verified', 'confirmed'),
  ('psj-other', 'gas_station', 'Psj other', 18.1003, -77.1003, 'verified', 'confirmed'), ('psj-atm', 'atm', 'Psj ATM', 18.1004, -77.1004, 'verified', 'confirmed'), ('psj-pin', 'other_place', 'Psj pin', 18.1005, -77.1005, 'pending', 'unchecked'),
  ('psj-toll', 'toll_plaza', 'Psj toll', 18.11, -77.11, 'verified', 'confirmed'), ('psj-toll2', 'toll_plaza', 'Psj toll two', 18.1101, -77.1101, 'verified', 'confirmed'), ('psj-abroad', 'gas_station', 'Psj abroad', 18.12, -77.12, 'verified', 'confirmed'),
  ('psj-stand', 'taxi_stand', 'Psj stand', 18.13, -77.13, 'verified', 'confirmed'), ('psj-stop', 'bus_stop', 'Psj stop', 18.1301, -77.1301, 'verified', 'confirmed');

-- 3. What can't be joined, and nothing is half done.
do $$
declare before jsonb;
begin
  select jsonb_agg(to_jsonb(p) order by id) into before from places.place p where id like 'psj-%';
  insert into toll.plaza_rules (plaza_id) values ('psj-toll');
  perform pg_temp.refused($q$select places.merge_place('psj-toll2', 'psj-toll', 'x', 'x')$q$, '%toll records%', 'a plaza with toll records');
  perform pg_temp.refused($q$select places.merge_place('psj-a', 'psj-atm', 'x', 'x')$q$, '%different kinds%', 'an ATM into a station');
  perform pg_temp.is((select jsonb_agg(to_jsonb(p) order by id) from places.place p where id like 'psj-%'), before, 'a refused join changes nothing');
  perform places.merge_place('psj-toll', 'psj-toll2', 'The one with records is kept', 'x');
  perform pg_temp.is(places.live_id('psj-toll2'), 'psj-toll', 'the other way round is fine');
  perform places.merge_place('psj-a', 'psj-pin', 'An unchecked pin can have the wrong kind', 'x');
  perform places.merge_place('psj-stand', 'psj-stop', 'Both are stands', 'x');
end $$;

-- 4. Everything follows, twice over: C into B, then B into A.
do $$
declare u1 uuid := '00000000-0000-4000-9000-0000000000e1'; u2 uuid := '00000000-0000-4000-9000-0000000000e2'; site uuid; fills jsonb; n integer;
begin
  insert into explorer.saved_item (user_id, kind, item_id) values (u1, 'place', 'psj-c'), (u2, 'place', 'psj-c'), (u2, 'place', 'psj-b');
  insert into explorer.place_report (id, user_id, place_id, what) values (gen_random_uuid(), u1, 'psj-c', 'closed');
  insert into fuel.refinery (slug, name, country, place_id, source_kind) values ('psj-ref', 'Psj', 'JM', 'psj-c', 'manual');
  insert into places.place_not_duplicate (place_a, place_b, reason, actor) values ('psj-c', 'psj-other', 'Two pumps', 'x'), ('psj-b', 'psj-c', 'Said wrongly', 'x');
  insert into fleet.fuel_entries (id, legacy_kv_id, organization_id, date, payload_json) values
    ('psj-f1', 'psj-f1', 'psj-org', current_date, jsonb_build_object('date', current_date::text, 'matchedStationId', 'psj-c')), ('psj-f2', 'psj-f2', 'psj-org', current_date, jsonb_build_object('date', current_date::text, 'matchedStationId', 'psj-a'));
  select jsonb_agg(to_jsonb(e) order by id) into fills from fleet.fuel_entries e where id like 'psj-f%';

  perform places.merge_place('psj-b', 'psj-c', 'Same', 'x');
  perform places.merge_place('psj-a', 'psj-b', 'Same', 'x');

  perform pg_temp.is(places.live_id('psj-c'), 'psj-a', 'one step, however many joins');
  perform pg_temp.is(places.live_id('psj-a'), 'psj-a', 'the kept one is itself');
  perform pg_temp.is(places.live_id('nobody'), 'nobody', 'an id nobody has');
  perform pg_temp.is(places.plug_place('psj-c') ->> 'id', 'psj-a', 'the old link opens the kept place');
  perform pg_temp.is(places.plug_place('nobody'), null::jsonb, 'an unknown link opens nothing');
  perform pg_temp.is((select count(*)::int from explorer.saved_item where item_id = 'psj-a'), 2, 'saved once each');
  perform pg_temp.is((select count(*)::int from explorer.saved_item where item_id in ('psj-b', 'psj-c')), 0, 'and not under the old ids');
  perform pg_temp.is(explorer.save_item(u1, 'place', 'psj-b'), 'ok', 'saving from an old link');
  perform pg_temp.is((select count(*)::int from explorer.saved_item where user_id = u1), 1, 'is the same save');
  perform pg_temp.is((select place_id from explorer.place_report where user_id = u1), 'psj-a', 'the report');
  perform pg_temp.is((select place_id from fuel.refinery where slug = 'psj-ref'), 'psj-a', 'the refinery');
  perform pg_temp.is((select count(*)::int from places.place_not_duplicate where place_a = 'psj-a' and place_b = 'psj-other'), 1, 'not a duplicate of the other');
  perform pg_temp.is((select count(*)::int from places.place_not_duplicate where 'psj-b' in (place_a, place_b) or 'psj-c' in (place_a, place_b)), 0, 'and nothing left on the old ones');
  -- The fills are not touched, and they count for the kept station.
  perform pg_temp.is((select jsonb_agg(to_jsonb(e) order by id) from fleet.fuel_entries e where id like 'psj-f%'), fills, 'the fills are as they were');
  perform pg_temp.is((select fill_count from fleet.station_fill_summary() where station_id = 'psj-a'), 2, 'both fills count');
  perform pg_temp.is((select count(*)::int from fleet.station_fill_summary() where station_id = 'psj-c'), 0, 'not for the old one');
  perform pg_temp.is((select sum(w.fills)::int from fleet.station_fill_weeks('psj-a', 2) w), 2, 'by week too');
  perform pg_temp.is((select count(*)::int from places.public_place where id in ('psj-b', 'psj-c')), 0, 'shown once');

  perform pg_temp.refused($q$select places.merge_place('psj-c', 'psj-other', 'x', 'x')$q$, '%already joined%', 'into one that is gone');
  perform pg_temp.refused($q$select places.merge_place('psj-c', 'psj-a', 'x', 'x')$q$, '%already joined%', 'in a circle');
  -- Joined by mistake, and brought back.
  perform places.save_register_update('psj-c', '{"status":"verified"}', null, 'x', 'Not the same', null, null);
  perform pg_temp.is(places.live_id('psj-c'), 'psj-c', 'brought back, it is its own place');
  perform pg_temp.is(places.plug_place('psj-c') ->> 'id', 'psj-c', 'and its link opens it');
  perform places.merge_place('psj-a', 'psj-c', 'Same after all', 'x');
  perform pg_temp.is(places.live_id('psj-c'), 'psj-a', 'joined again');
end $$;

-- 5. Another country.
do $$
begin
  insert into geo.country (code, name) values ('ZZ', 'Psj land') on conflict do nothing;
  alter table places.place disable trigger place_fill_pcode;
  update places.place set country = 'ZZ' where id = 'psj-abroad';
  alter table places.place enable trigger place_fill_pcode;
  perform pg_temp.refused($q$select places.merge_place('psj-abroad', 'psj-other', 'x', 'x')$q$, '%different countries%', 'across a border');
  perform pg_temp.refused($q$select places.merge_place('psj-abroad', 'psj-c', 'x', 'x')$q$, '%different countries%', 'nor one that was joined before');
end $$;
rollback;
\echo 'places_safe_joining_checks: OK'
