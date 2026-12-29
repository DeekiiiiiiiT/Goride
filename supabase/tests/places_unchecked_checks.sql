-- Places nobody has checked, plus codes, "I'm here" and "it isn't here" (docs/plans/places-architecture.md). Everything is rolled back.
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.pin(p_id text) returns text language sql as $$ select pin_state from places.place where id = p_id $$;
create function pg_temp.live(p_id text) returns boolean language sql as $$ select exists (select 1 from places.public_place where id = p_id) $$;
create function pg_temp.asks(p_id text) returns int language sql as $$ select count(*)::int from places.place_change_proposal where place_id = p_id and kind = 'move' and status = 'pending' $$;
/* Someone standing so many metres north of the pin. */
create function pg_temp.stand(p_id text, p_who text, p_north numeric, p_acc numeric default 8, p_trusted boolean default false) returns jsonb language sql as $$
  select places.capture_place(p_id, p_who, p.lat + p_north / 111195.0, p.lng, p_acc, p_trusted, 'uc-staff') from places.place p where p.id = p_id $$;

insert into places.place (id, place_type, name, lat, lng, status, pin_state, country) values
  ('uc-a', 'restaurant', 'UC Alpha', 17.9911, -76.9571, 'verified', 'unchecked', 'JM'),
  ('uc-b', 'restaurant', 'UC Bravo', 17.9931, -76.9571, 'verified', 'unchecked', 'JM'),
  ('uc-ok', 'restaurant', 'UC Checked', 17.9951, -76.9571, 'verified', 'confirmed', 'JM'),
  ('uc-later', 'restaurant', 'UC Later', 17.9971, -76.9571, 'pending', 'unchecked', 'JM'),
  ('uc-stand', 'taxi_stand', 'UC Stand', 17.9991, -76.9571, 'verified', 'unchecked', 'JM'),
  ('uc-gas', 'gas_station', 'UC Gas', 18.0011, -76.9571, 'verified', 'unchecked', 'JM');
select places.refresh_public_place(id) from places.place where id like 'uc-%';

-- Live without a check; saved for later stays off.
select pg_temp.is(pg_temp.live('uc-a'), true, 'an unchecked place is on Roam Plug');
select pg_temp.is(pg_temp.live('uc-later'), false, 'saved for later is not');
select pg_temp.is((select pin_unchecked from places.place_list_row where id = 'uc-a'), true, 'Dominion says it is unchecked');
select pg_temp.is((select places.plug_row(v) ?| array['pin_state', 'status', 'pin_unchecked', 'hidden_at'] from places.public_place v where id = 'uc-a'), false, 'Roam Plug is never told');

-- Plus codes: made here, whatever was typed, and again when the pin moves.
select pg_temp.is((select plus_code = places.encode_plus_code(lat, lng) and length(plus_code) = 12 from places.place where id = 'uc-a'), true, 'a new place has a full code');
update places.place set plus_code = 'WRONG' where id = 'uc-a';
select pg_temp.is((select plus_code = places.encode_plus_code(lat, lng) from places.place where id = 'uc-a'), true, 'a typed code never wins');
select places.save_register_update('uc-b', '{"lat": 17.9935}'::jsonb, null, 'uc-staff', 'test');
select pg_temp.is((select plus_code = places.encode_plus_code(17.9935, -76.9571) from places.place where id = 'uc-b'), true, 'a moved pin gets a new code');
select pg_temp.is((select places.plug_row(v) ->> 'plus_code' from places.public_place v where id = 'uc-b'), places.encode_plus_code(17.9935, -76.9571), 'and Roam Plug shows it');
select pg_temp.is((select count(*)::int from places.place where plus_code is distinct from places.encode_plus_code(lat, lng) and lat is not null and lng is not null), 0, 'every place has the code of its pin');
select pg_temp.is((select (places.plug_search('JM', split_part(plus_code, '+', 1) || '+' || split_part(plus_code, '+', 2), null, null) -> 0 ->> 'id') from places.place where id = 'uc-b'), 'uc-b', 'the whole code finds it');
select pg_temp.is((select (places.plug_search('JM', lower(substr(plus_code, 5)) || ' Spanish Town', null, null) -> 0 ->> 'id') from places.place where id = 'uc-b'), 'uc-b', 'the short code and a town finds it');

-- Moving a checked pin: unchecked, unless the same save says it was checked.
select places.save_register_update('uc-ok', '{"lat": 17.9952}'::jsonb, null, 'uc-staff', 'test');
select pg_temp.is(pg_temp.pin('uc-ok'), 'unchecked', 'a moved pin is unchecked');
select places.save_register_update('uc-ok', '{"lat": 17.9951, "pin_state": "confirmed"}'::jsonb, null, 'uc-staff', 'test');
select pg_temp.is(pg_temp.pin('uc-ok'), 'confirmed', 'unless they said they checked it');
select places.save_register_update('uc-ok', '{"name": "UC Checked Two"}'::jsonb, null, 'uc-staff', 'test');
select pg_temp.is(pg_temp.pin('uc-ok'), 'confirmed', 'another change leaves it alone');

-- "I'm here": one stranger isn't enough, the same one twice isn't either, two are.
select pg_temp.is((pg_temp.stand('uc-a', 'h1', 5) ->> 'plus_code') is not null, true, 'the spot has its code');
select pg_temp.stand('uc-a', 'h1', 6);
select pg_temp.is(pg_temp.pin('uc-a'), 'unchecked', 'one person is not enough');
select pg_temp.is((select count(*)::int from places.place_evidence where place_id = 'uc-a' and at_place), 1, 'one spot for each person');
select pg_temp.stand('uc-a', 'h2', 5, 40);
select pg_temp.is(pg_temp.pin('uc-a'), 'unchecked', 'a weak reading does not count');
select pg_temp.stand('uc-a', 'h2', 5);
select pg_temp.is(pg_temp.pin('uc-a'), 'confirmed', 'two people are');
select pg_temp.stand('uc-a', 'h2', 5, 40);
select pg_temp.is((select accuracy_m::int from places.place_evidence where place_id = 'uc-a' and user_hash = 'h2'), 8, 'a weaker reading never replaces a good one');
select pg_temp.stand('uc-b', 'driver', 5, 8, true);
select pg_temp.is(pg_temp.pin('uc-b'), 'confirmed', 'one driver is enough');
select pg_temp.stand('uc-stand', 'driver', 5, 8, true); select pg_temp.stand('uc-stand', 'h1', 5);
select pg_temp.stand('uc-gas', 'driver', 5, 8, true); select pg_temp.stand('uc-gas', 'h1', 5);
select pg_temp.is(pg_temp.pin('uc-stand') || pg_temp.pin('uc-gas'), 'uncheckedunchecked', 'only staff check a stand or a gas station');

insert into places.place (id, place_type, name, lat, lng, status, pin_state, country) values ('uc-fleet', 'restaurant', 'UC Fleet', 18.0031, -76.9571, 'verified', 'unchecked', 'JM');
select places.refresh_public_place('uc-fleet');
select places.capture_place('uc-fleet', 'fd', 18.0031, -76.9571, 8, false, (select id::text from fleet.drivers where organization_id is not null and lower(coalesce(status, 'active')) = 'active' limit 1)) where exists (select 1 from fleet.drivers where organization_id is not null and lower(coalesce(status, 'active')) = 'active');
select pg_temp.is(pg_temp.pin('uc-fleet'), case when exists (select 1 from fleet.drivers where organization_id is not null and lower(coalesce(status, 'active')) = 'active') then 'confirmed' else 'unchecked' end, 'the database knows a fleet''s driver by itself');

-- Somewhere else: never moved by itself. A checked pin needs two who agree.
select pg_temp.stand('uc-stand', 'h3', 90);
select pg_temp.is(pg_temp.asks('uc-stand'), 1, 'an unchecked pin: one is enough to ask');
select pg_temp.stand('uc-ok', 'h1', 90);
select pg_temp.is(pg_temp.asks('uc-ok'), 0, 'a checked pin: one is not');
select pg_temp.stand('uc-ok', 'h2', 92);
select pg_temp.is(pg_temp.asks('uc-ok'), 1, 'two who agree are');
select pg_temp.stand('uc-ok', 'h3', 91);
select pg_temp.is(pg_temp.asks('uc-ok'), 1, 'and there is only ever one');
select pg_temp.is((select round((payload ->> 'distance_m')::numeric)::int || '/' || distinct_users from places.place_change_proposal where place_id = 'uc-ok' and kind = 'move'), '91/3', 'it says how far and how many');
select pg_temp.is((select lat from places.place where id = 'uc-ok'), 17.9951::double precision, 'the pin stayed');
update places.place_change_proposal set status = 'rejected' where place_id = 'uc-ok' and kind = 'move';
select pg_temp.stand('uc-ok', 'h4', 93);
select pg_temp.is(pg_temp.asks('uc-ok'), 0, 'staff said no to that spot: not asked again');
do $$ begin perform pg_temp.stand('uc-ok', 'h9', 2500); raise exception 'was allowed'; exception when sqlstate 'PT409' then null; end $$;
do $$ begin perform pg_temp.stand('uc-later', 'h9', 1); raise exception 'was allowed'; exception when sqlstate 'PT404' then null; end $$;

-- "It isn't here".
create temp table who as select gen_random_uuid() as id, n from generate_series(1, 3) n;
insert into auth.users (id, email) select id, 'uc-' || n || '@local.test' from who;
insert into explorer.profile (user_id) select id from who on conflict do nothing;
create function pg_temp.say(p_place text, p_n int, p_what text default 'not_here') returns void language sql as $$
  insert into explorer.place_report (id, user_id, place_id, what) select gen_random_uuid(), id, p_place, p_what from who where n = p_n $$;
select pg_temp.say('uc-ok', 1);
select pg_temp.is(pg_temp.live('uc-ok'), true, 'one report hides nothing');
select pg_temp.say('uc-ok', 1);
select pg_temp.is(pg_temp.live('uc-ok'), true, 'the same person twice hides nothing');
select pg_temp.say('uc-ok', 2, 'closed');
select pg_temp.is(pg_temp.live('uc-ok'), true, 'closed is not the same thing');
select pg_temp.say('uc-ok', 2);
select pg_temp.is(pg_temp.live('uc-ok'), false, 'two different people do');
select pg_temp.is((select hidden from places.place_list_row where id = 'uc-ok'), true, 'Dominion says it is hidden');
select pg_temp.is((select (r ->> 'hidden')::boolean from jsonb_array_elements(places.desk_place_reports('JM')) r where r ->> 'place' = 'uc-ok'), true, 'and so does Sent in');
select places.refresh_public_place('uc-ok');
select pg_temp.is(pg_temp.live('uc-ok'), false, 'a refresh keeps it off');
update explorer.place_report set status = 'not_used' where place_id = 'uc-ok' and what = 'not_here';
select pg_temp.is(pg_temp.live('uc-ok'), true, 'staff say it is there: back on');
select pg_temp.say('uc-ok', 1); select pg_temp.say('uc-ok', 2);
select pg_temp.is(pg_temp.live('uc-ok'), true, 'people who were wrong before no longer count');
select pg_temp.say('uc-gas', 1); select pg_temp.say('uc-gas', 2);
select pg_temp.is(pg_temp.live('uc-gas'), true, 'a gas station is never hidden by reports');
select places.hide_place('uc-ok', true, 'uc-staff');
select pg_temp.is(pg_temp.live('uc-ok'), false, 'staff can hide one');
delete from explorer.place_report where place_id = 'uc-ok';
select pg_temp.is(pg_temp.live('uc-ok'), false, 'and reports never bring that back');
select places.hide_place('uc-ok', false, 'uc-staff');
select pg_temp.is(pg_temp.live('uc-ok'), true, 'staff can show it again');

-- Staff answer the reports in one step.
create function pg_temp.answer(p_place text, p_said text, p_only text default null, p_until timestamptz default null) returns int language sql as $$ select jsonb_array_length(places.decide_place_reports(p_place, p_said, p_only, p_until, 'We looked', 'uc-staff')) $$;
create function pg_temp.refused(p_sql text, p_words text) returns void language plpgsql as $$
begin begin execute p_sql; exception when sqlstate 'PT409' then perform pg_temp.is(sqlerrm, p_words, 'the refusal'); return; end; raise exception 'was allowed: %', p_words; end $$;
create function pg_temp.said(p_place text, p_what text) returns text language sql as $$ select string_agg(distinct status, ',') from explorer.place_report where place_id = p_place and what = p_what $$;
select pg_temp.say('uc-b', 1); select pg_temp.say('uc-b', 2); select pg_temp.say('uc-b', 3, 'hours');
select pg_temp.is(pg_temp.answer('uc-b', 'not_used', 'not_here'), 2, 'it is there: the two who said it wasn''t are told');
select pg_temp.is(pg_temp.said('uc-b', 'hours') || pg_temp.live('uc-b')::text, 'pendingtrue', 'and the wrong hours still wait, with the place back on');
select pg_temp.is(pg_temp.answer('uc-b', 'not_used'), 1, 'Sent in answers the rest');
select pg_temp.refused($q$select pg_temp.answer('uc-b', 'gone')$q$, 'Someone already decided this one');
select pg_temp.is((select status from places.place where id = 'uc-b') || pg_temp.live('uc-b')::text, 'verifiedtrue', 'a stale "It''s gone" closes nothing');
select pg_temp.say('uc-a', 3, 'closed');
select pg_temp.is(pg_temp.answer('uc-a', 'gone'), 1, 'it is gone');
select pg_temp.is((select status from places.place where id = 'uc-a') || pg_temp.live('uc-a')::text || pg_temp.said('uc-a', 'closed'), 'closedfalseused', 'closed, off Roam Plug, and answered');

-- A transport centre with stands in it isn't closed.
insert into places.place (id, place_type, name, lat, lng, status, pin_state, country) values ('uc-centre', 'transport_centre', 'UC Centre', 18.0051, -76.9571, 'verified', 'confirmed', 'JM');
select places.refresh_public_place('uc-centre');
insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug) values ('JM960001', 1, null, 'UC Parish', 'uc-p'), ('JM96000101', 2, 'JM960001', 'UC mid', 'uc-m'), ('JM96000101A', 3, 'JM96000101', 'UC Town', 'uc-t');
insert into places.centre (place_id, key, town) values ('uc-centre', gen_random_uuid(), 'JM96000101A');
insert into places.stand_centre (stand_id, centre_id) values ('uc-stand', 'uc-centre');
select pg_temp.say('uc-centre', 3, 'closed');
select pg_temp.refused($q$select pg_temp.answer('uc-centre', 'gone')$q$, 'There are taxi stands here. Move them first');
select pg_temp.is((select status from places.place where id = 'uc-centre') || pg_temp.said('uc-centre', 'closed'), 'verifiedpending', 'nothing was answered either');
delete from places.stand_centre where centre_id = 'uc-centre';
select pg_temp.is(pg_temp.answer('uc-centre', 'gone'), 1, 'an empty one is');

-- A live place turned into a gas station has to be checked.
insert into places.place (id, place_type, name, lat, lng, status, pin_state, country) values ('uc-turn', 'mechanic_garage', 'UC Turn', 18.0071, -76.9571, 'verified', 'unchecked', 'JM'), ('uc-turn2', 'mechanic_garage', 'UC Turn Two', 18.0091, -76.9571, 'pending', 'unchecked', 'JM');
select pg_temp.refused($q$select places.save_register_update('uc-turn', '{"place_type": "gas_station"}', null, 'uc-staff', 'test')$q$, 'A gas station needs a checked pin. Mark it as checked first');
select places.save_register_update('uc-turn2', '{"place_type": "gas_station"}', null, 'uc-staff', 'test');
select places.save_register_update('uc-turn', '{"place_type": "gas_station", "pin_state": "confirmed"}', null, 'uc-staff', 'test');
select pg_temp.is((select string_agg(place_type, ',') from places.place where id like 'uc-turn%'), 'gas_station,gas_station', 'a checked one, or one that isn''t live yet, can');

-- An ATM added at a place goes live with it.
insert into places.brand (slug, name, place_types) values ('uc-bank', 'UC Bank', '{atm}');
create function pg_temp.atm(p_host text, p_id uuid) returns void language sql as $$ select places.save_links(p_host, jsonb_build_object('new', jsonb_build_array(jsonb_build_object('id', p_id, 'place_type', 'atm', 'brand_id', (select id from places.brand where slug = 'uc-bank')))), 'uc-staff', 'test') $$;
select pg_temp.atm('uc-later', '00000000-0000-4000-9000-00000000c001');
insert into places.place (id, place_type, name, lat, lng, status, pin_state, country) values ('uc-own', 'restaurant', 'UC Own', 17.9971, -76.9572, 'pending', 'unchecked', 'JM');
select places.save_link('uc-own', 'uc-later', 'uc-staff');
select pg_temp.is(pg_temp.live('00000000-0000-4000-9000-00000000c001'), false, 'saved for later: both wait');
select places.save_register_update('uc-later', '{"status": "verified"}', null, 'uc-staff', 'test'); select places.refresh_public_place('uc-later');
select pg_temp.is(pg_temp.live('00000000-0000-4000-9000-00000000c001'), true, 'shown: the ATM too');
select pg_temp.is(pg_temp.live('uc-own'), false, 'one saved for later by itself still waits');
select pg_temp.is(pg_temp.pin('00000000-0000-4000-9000-00000000c001'), 'unchecked', 'and nobody has checked it');
select pg_temp.atm('uc-b', '00000000-0000-4000-9000-00000000c002');
select pg_temp.is(pg_temp.live('00000000-0000-4000-9000-00000000c002'), true, 'added at a live place: live at once');
select pg_temp.atm('uc-b', '00000000-0000-4000-9000-00000000c003');
select pg_temp.is(pg_temp.live('00000000-0000-4000-9000-00000000c003'), false, 'a copy waits');

-- A hidden bus stop is still the same stop.
insert into places.place (id, place_type, name, lat, lng, status, pin_state, country) values ('uc-bus', 'bus_stop', 'UC Bus Stop', 18.0111, -76.9571, 'verified', 'confirmed', 'JM');
select places.refresh_public_place('uc-bus');
insert into places.bus_source (id, country, name, currency, path) values ('ucbus', 'JM', 'UC Buses', 'JMD', '/x');
insert into places.bus_stop (id, source, key, name, lat, lng, place_id, own) values ('00000000-0000-4000-9000-00000000c0b1', 'ucbus', 'a', 'UC Bus Stop', 18.0111, -76.9571, 'uc-bus', true);
insert into places.bus_route (id, source, number, name, kind) values ('00000000-0000-4000-9000-00000000c0b2', 'ucbus', 'UC1', 'UC1', 'city');
insert into places.bus_route_stop (route_id, n, stop_id) values ('00000000-0000-4000-9000-00000000c0b2', 1, '00000000-0000-4000-9000-00000000c0b1');
select places.hide_place('uc-bus', true, 'uc-staff');
select pg_temp.is(pg_temp.live('uc-bus') || '/' || (select checked from places.bus_look('ucbus')), 'false/true', 'hidden, and not asked for again');
update places.place set status = 'closed' where id = 'uc-bus';
select pg_temp.is((select checked from places.bus_look('ucbus')), false, 'a closed one is');

-- Only the server may call these.
select pg_temp.is(has_function_privilege('authenticated', 'places.capture_place(text,text,double precision,double precision,numeric,boolean,text)', 'execute') or has_function_privilege('anon', 'places.hide_place(text,boolean,text)', 'execute') or has_function_privilege('authenticated', 'places.hide_place(text,boolean,text)', 'execute') or has_function_privilege('authenticated', 'places.decide_place_reports(text,text,text,timestamptz,text,text)', 'execute') or has_function_privilege('authenticated', 'places.show_added(text,text)', 'execute'), false, 'nobody else can');
rollback;
