-- Roam Plug, slice 3: ask a shop to hold a part (docs/plans/plug-store-stock.md §16). Test copy or CI only; leaves nothing behind.
begin;
create function pg_temp.id(n int) returns uuid language sql immutable as $$ select ('51100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.refused(p_sql text, p_code text) returns jsonb language plpgsql as $$
declare d text;
begin
  begin execute p_sql;
  exception when others then
    get stacked diagnostics d = pg_exception_detail;
    if coalesce(nullif(d, ''), '{}')::jsonb ->> 'code' is distinct from p_code then raise exception 'wrong refusal, wanted %: % / % / %', p_code, p_sql, sqlerrm, d; end if;
    return d::jsonb;
  end;
  raise exception 'was allowed, wanted %: %', p_code, p_sql;
end $$;
create function pg_temp.is(p_got anyelement, p_want anyelement, p_what text) returns void language plpgsql as $$
begin if p_got is distinct from p_want then raise exception '%: got %, wanted %', p_what, p_got, p_want; end if; end $$;

-- 1 owner, 2 manager, 3 staff; 4 another store's owner; 5 and 6 customers; 7 a customer with no Roam Plug account.
insert into auth.users (instance_id, id, aud, role, email) select '00000000-0000-0000-0000-000000000000', pg_temp.id(n), 'authenticated', 'authenticated', 'hold-ask-check-' || n || '@local.test' from generate_series(1, 7) n;
insert into explorer.profile (user_id, email, display_name) select pg_temp.id(n), 'hold-ask-check-' || n || '@local.test', 'Asker ' || n from generate_series(5, 6) n;
-- Two countries. In both it's between noon and 1 pm now, whenever this runs, so the shops are open.
insert into geo.country (code, name, min_lat, max_lat, min_lng, max_lng, has_land_border, currency, money_sign, time_zone, week_starts_on, area_name, area_name_plural, areas, dial_code, phone_pattern, phone_example, local_area_code)
  select 'ZY', 'Noonland', 49, 53, 9, 13, false, 'EUR', '€', 'Etc/GMT' || case when h > 12 then '+' || h - 12 when h < 12 then '-' || 12 - h else '' end, 7, 'County', 'Counties', array['North County'], '49', '^30[0-9]{7}$', '30 555 0100', '30'
  from (select extract(hour from now() at time zone 'UTC')::int as h) x;
insert into partners.business (id, name, parish, country, status, created_by, approved_at) values (pg_temp.id(10), 'Hac Auto', 'North County', 'ZY', 'approved', pg_temp.id(1), now()), (pg_temp.id(20), 'Hac Spares', 'North County', 'ZY', 'approved', pg_temp.id(4), now());
insert into partners.business_section (business_id, section, is_on, created_by, approved_at) select b.id, 'auto_parts', true, b.created_by, now() from partners.business b where b.id in (pg_temp.id(10), pg_temp.id(20));
insert into partners.member (business_id, user_id, role, created_by) values (pg_temp.id(10), pg_temp.id(1), 'owner', pg_temp.id(1)), (pg_temp.id(10), pg_temp.id(2), 'manager', pg_temp.id(1)), (pg_temp.id(10), pg_temp.id(3), 'staff', pg_temp.id(1)), (pg_temp.id(20), pg_temp.id(4), 'owner', pg_temp.id(4));
create function pg_temp.hours(a text, b text) returns jsonb language sql as $$ select jsonb_object_agg(d, jsonb_build_array(a, b)) from unnest(array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) d $$;
insert into places.place (id, place_type, name, operator, lat, lng, status, pin_state, origin_app) values ('hac-place-1', 'parts_store', 'Hac shop', 'Hac Auto', 51, 11, 'verified', 'confirmed', 'plug_partners'), ('hac-place-2', 'parts_store', 'Hac two', 'Hac Spares', 51.2, 11, 'verified', 'confirmed', 'plug_partners');
insert into partners.location (id, business_id, name, parish, lat, lng, hours, place_id, created_by) values
  (pg_temp.id(11), pg_temp.id(10), 'Hac shop', 'North County', 51, 11, pg_temp.hours('08:00', '17:00'), 'hac-place-1', pg_temp.id(1)), (pg_temp.id(21), pg_temp.id(20), 'Hac two', 'North County', 51.2, 11, pg_temp.hours('08:00', '17:00'), 'hac-place-2', pg_temp.id(4));
create temp table made (k text primary key, id uuid);
insert into made select k, (partners.create_item(o, b, s, jsonb_build_object('name', n, 'price', p), c, 'hac-item-' || k) ->> 'itemId')::uuid from (values
  ('pads', pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), 'Hac pads', 6800, 2), ('oil', pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), 'Hac oil', 1500.5, 5), ('belt', pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), 'Hac belt', null, 5),
  ('lamp', pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), 'Hac lamp', 100, 5), ('other', pg_temp.id(4), pg_temp.id(20), pg_temp.id(21), 'Hac other', 100, 5)) x (k, o, b, s, n, p, c);
create function pg_temp.item(p text) returns uuid language sql as $$ select id from made where k = p $$;
create sequence pg_temp.keys;
create function pg_temp.key() returns text language sql as $$ select 'hac-key-' || nextval('pg_temp.keys') || '|x' $$;
create function pg_temp.d(p_item text, p jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('place', case when p_item = 'other' then 'hac-place-2' else 'hac-place-1' end, 'item', pg_temp.item(p_item), 'qty', 1, 'price', (select price_jmd from partners.stock_item where id = pg_temp.item(p_item)), 'name', 'Andre Hactest', 'phone', '555 0142' , 'day', 'today') || p $$;
create function pg_temp.ask(p_user int, p_item text, p jsonb default '{}') returns uuid language sql as $$ select (partners.plug_ask_hold(pg_temp.id(p_user), pg_temp.d(p_item, p), pg_temp.key()) ->> 'id')::uuid $$;
create function pg_temp.state(p_user int, p_ask uuid) returns text language sql as $$ select partners.plug_my_holds(pg_temp.id(p_user), p_ask) -> 0 ->> 'state' $$;
create function pg_temp.told(p_ask uuid) returns text language sql as $$ select coalesce(string_agg(n.kind || ':' || right(n.user_id::text, 1), ' ' order by n.kind, n.user_id), '') from partners.ask_notice n where n.ask_id = p_ask $$;
create function pg_temp.words(p_ask uuid) returns text language sql as $$ select string_agg(n.title || ' / ' || n.body, ' + ' order by n.title) from explorer.notification n where n.link = '/me/holds/' || p_ask $$;
create function pg_temp.late(p_ask uuid) returns void language sql as $$ update partners.hold_ask set answer_by = now() - interval '1 minute' where id = p_ask $$;
create function pg_temp.nothing_left() returns void language plpgsql as $$
begin
  perform pg_temp.is((select count(*) from partners.hold_ask where status <> 'asked' and (customer_name is not null or customer_phone is not null)), 0::bigint, 'no name or phone after an ending');
  perform pg_temp.is((select count(*) from (select row_to_json(n)::text as t from partners.ask_notice n union all select row_to_json(r)::text from partners.request_log r union all select row_to_json(x)::text from explorer.notification x) y where t ilike '%hactest%' or t like '%5550142%'), 0::bigint, 'no name or phone in an alert, a request or an email row');
end $$;

-- 1. The shop's hours, the phone and the price text ------------------------------------------------
do $$
declare l partners.location; v jsonb; t date := partners.today(pg_temp.id(10)); dow text := to_char(partners.today(pg_temp.id(10)), 'dy'); next_dow text := to_char(partners.today(pg_temp.id(10)) + 1, 'dy');
begin
  select * into l from partners.location where id = pg_temp.id(11);
  v := partners.ask_times(l); perform pg_temp.is((v ->> 'now')::boolean and (v ->> 'tomorrow')::boolean and v ->> 'from' is null, true, 'open now');
  l.hours := pg_temp.hours('08:00', '12:00'); v := partners.ask_times(l); perform pg_temp.is((v ->> 'now')::boolean, false, 'closed since noon');
  perform pg_temp.is((v ->> 'from')::timestamptz, (t + 1 + time '08:00') at time zone partners.tz(l.business_id), 'from 8 tomorrow, its own clock');
  l.hours := pg_temp.hours('08:00', to_char(now() at time zone partners.tz(l.business_id) + interval '20 minutes', 'HH24:MI')); perform pg_temp.is((partners.ask_times(l) ->> 'now')::boolean, false, 'closing in 20 minutes');
  l.hours := pg_temp.hours('08:00', to_char(now() at time zone partners.tz(l.business_id) + interval '32 minutes', 'HH24:MI')); perform pg_temp.is((partners.ask_times(l) ->> 'now')::boolean, true, 'closing in 32 minutes');
  l.hours := pg_temp.hours('00:00', '24:00'); perform pg_temp.is((partners.ask_times(l) ->> 'now')::boolean, true, 'open all day');
  l.hours := pg_temp.hours('08:00', '17:00') || jsonb_build_object(next_dow, null); perform pg_temp.is((partners.ask_times(l) ->> 'tomorrow')::boolean, false, 'closed tomorrow');
  l.hours := pg_temp.hours('08:00', '17:00') || jsonb_build_object(dow, null); perform pg_temp.is((partners.ask_times(l) ->> 'now')::boolean, false, 'closed today');
  l.hours := '{}'; perform pg_temp.is(partners.ask_times(l), null::jsonb, 'no hours'); l.hours := null; perform pg_temp.is(partners.ask_times(l), null::jsonb, 'never set');
  perform pg_temp.is(partners.local_phone('ZY', '5550142'), '305550142', 'the local part'); perform pg_temp.is(partners.local_phone('ZY', '+49 30 555-0142'), '305550142', 'with the country code'); perform pg_temp.is(partners.local_phone('JM', '(876) 555 0142'), '8765550142', 'Jamaica'); perform pg_temp.is(partners.local_phone('JM', '12345'), null::text, 'too short');
  perform pg_temp.is(partners.money_text(pg_temp.id(10), 6800), '€6,800', 'whole'); perform pg_temp.is(partners.money_text(pg_temp.id(10), 1500.5), '€1,500.50', 'cents'); perform pg_temp.is(partners.money_text(pg_temp.id(10), 0.5), '€0.50', 'below one'); perform pg_temp.is(partners.money_text(pg_temp.id(10), null), null::text, 'no price');
end $$;

-- 2. Ask, yes, picked up ---------------------------------------------------------------------------
do $$
declare a uuid; v jsonb; k text := pg_temp.key(); h uuid; r jsonb; z text := partners.tz(pg_temp.id(10));
begin
  v := partners.plug_ask_hold(pg_temp.id(5), pg_temp.d('pads'), k); a := (v ->> 'id')::uuid;
  perform pg_temp.is(partners.plug_ask_hold(pg_temp.id(5), pg_temp.d('pads'), k), v, 'the same ask twice is one'); perform pg_temp.is(v, jsonb_build_object('id', a), 'the answer says nothing else');
  perform pg_temp.is(pg_temp.state(5, a), 'waiting', 'waiting'); perform pg_temp.is(pg_temp.told(a), 'asked:1 asked:2', 'owner and manager are told, not staff');
  perform pg_temp.is(partners.held_qty(pg_temp.item('pads')), 0, 'an ask holds nothing (R41)');
  perform pg_temp.is(partners.plug_my_holds(pg_temp.id(6), a), '[]', 'not someone else''s');
  r := partners.list_holds(pg_temp.id(3), pg_temp.id(10), null, null) -> 'asks'; perform pg_temp.is(jsonb_array_length(r), 1, 'the shop sees it');
  perform pg_temp.is(r -> 0 ->> 'customer', 'Andre Hactest', 'the name'); perform pg_temp.is(r -> 0 ->> 'phone', '305550142', 'the phone'); perform pg_temp.is((r -> 0 ->> 'free')::int, 2, 'free now'); perform pg_temp.is((r -> 0 ->> 'tomorrow')::boolean, false, 'today');
  perform pg_temp.is((partners.home_tiles(pg_temp.id(3), pg_temp.id(10), null) -> 'holds' ->> 'asking')::int, 1, 'Home says 1');
  perform pg_temp.refused(format('select partners.list_holds(%L, %L, null, null)', pg_temp.id(4), pg_temp.id(10)), 'not_found');
  perform pg_temp.refused(format('select partners.answer_ask_yes(%L, %L, %L, ''{}'', %L)', pg_temp.id(4), pg_temp.id(20), a, pg_temp.key()), 'not_found');
  perform pg_temp.refused(format('select partners.answer_ask_no(%L, %L, %L, ''sold'', %L)', pg_temp.id(4), pg_temp.id(10), a, pg_temp.key()), 'not_found');
  k := pg_temp.key(); v := partners.answer_ask_yes(pg_temp.id(3), pg_temp.id(10), a, '{}', k); perform pg_temp.is(partners.answer_ask_yes(pg_temp.id(3), pg_temp.id(10), a, '{}', k), v, 'yes twice is one'); h := (v ->> 'holdId')::uuid;
  perform pg_temp.is(partners.held_qty(pg_temp.item('pads')), 1, 'now it holds one'); perform pg_temp.is((select until from partners.hold where id = h), (partners.today(pg_temp.id(10)) + 1)::timestamp at time zone z, 'to the end of today, its own clock (R45)');
  perform pg_temp.is(pg_temp.state(5, a), 'held', 'held'); perform pg_temp.is(pg_temp.told(a), 'asked:1 asked:2 yes:5', 'the customer is told');
  perform pg_temp.is(pg_temp.words(a), 'It''s held for you / Hac pads at Hac shop, until ' || to_char(partners.today(pg_temp.id(10)), 'Dy FMDD Mon') || '. €6,800', 'the words');
  perform pg_temp.is((select kind from explorer.notification where link = '/me/holds/' || a), 'holds', 'its kind');
  perform pg_temp.is((partners.list_holds(pg_temp.id(3), pg_temp.id(10), null, null) -> 'holds' -> 0 ->> 'asked')::boolean, true, 'the hold says it came from Roam Plug');
  perform pg_temp.refused(format('select partners.answer_ask_no(%L, %L, %L, ''sold'', %L)', pg_temp.id(1), pg_temp.id(10), a, pg_temp.key()), 'answered');
  perform pg_temp.refused(format('select partners.plug_ask_hold(%L, pg_temp.d(''pads''), %L)', pg_temp.id(5), pg_temp.key()), 'already_asked');
  perform pg_temp.nothing_left();
  perform partners.record_sale(pg_temp.id(3), pg_temp.id(10), pg_temp.id(11), jsonb_build_array(jsonb_build_object('itemId', pg_temp.item('pads'), 'qty', 1, 'holdId', h)), null, pg_temp.key());
  perform pg_temp.is(pg_temp.state(5, a), 'picked_up', 'picked up'); perform pg_temp.is(pg_temp.told(a), 'asked:1 asked:2 yes:5', 'a sale tells nobody (R49)');
  v := partners.plug_my_holds(pg_temp.id(5), a) -> 0; perform pg_temp.is(v ->> 'name', null, 'the name went with the sale'); perform pg_temp.is(v::text like '%answered%' or v ? 'onHand' or v ? 'free', false, 'never who answered or how many are left');
end $$;

-- 3. No, and each ending ---------------------------------------------------------------------------
do $$
declare a uuid; h uuid; r text; n int := 0;
begin
  foreach r in array array['sold', 'not_enough', 'cant_hold', 'not_sure'] loop
    a := pg_temp.ask(5, 'oil', '{"day":"tomorrow","qty":3}'); perform partners.answer_ask_no(pg_temp.id(3), pg_temp.id(10), a, r, pg_temp.key());
    perform pg_temp.is(partners.plug_my_holds(pg_temp.id(5), a) -> 0 ->> 'reason', r, r); perform pg_temp.is(pg_temp.state(5, a), 'no', r);
  end loop;
  perform pg_temp.is(pg_temp.words(a), 'They can''t hold it / Hac oil at Hac shop: not sure it''s the right part', 'the reason in words');
  -- Nobody answers: over the moment the clock says so, erased by the timer.
  a := pg_temp.ask(6, 'oil'); perform pg_temp.late(a);
  perform pg_temp.is(pg_temp.state(6, a), 'no_answer', 'the clock decides (R44)'); perform pg_temp.is(partners.list_holds(pg_temp.id(1), pg_temp.id(10), null, null) -> 'asks', '[]', 'gone from the shop at once');
  perform pg_temp.refused(format('select partners.answer_ask_yes(%L, %L, %L, ''{}'', %L)', pg_temp.id(3), pg_temp.id(10), a, pg_temp.key()), 'ask_ended'); perform pg_temp.refused(format('select partners.plug_cancel_hold(%L, %L, %L)', pg_temp.id(6), a, pg_temp.key()), 'ended');
  perform partners.run_hold_asks(); perform partners.run_hold_asks(); perform pg_temp.is(pg_temp.told(a), 'asked:1 asked:2 no_answer:6', 'told once, the timer ran twice');
  -- A new ask for the same part right after a late one the timer hasn't seen.
  a := pg_temp.ask(6, 'belt'); perform pg_temp.late(a); perform pg_temp.is(pg_temp.ask(6, 'belt') <> a, true, 'asks again');
  perform partners.plug_cancel_hold(pg_temp.id(6), id, pg_temp.key()) from partners.hold_ask where user_id = pg_temp.id(6) and status = 'asked';
  perform pg_temp.is((select count(*) from partners.ask_notice x join partners.hold_ask y on y.id = x.ask_id where y.status = 'cancelled' and x.kind <> 'asked'), 0::bigint, 'a cancelled ask tells nobody');
  -- Cancel a hold: free at once, the shop is told.
  a := pg_temp.ask(6, 'pads'); h := (partners.answer_ask_yes(pg_temp.id(1), pg_temp.id(10), a, '{}', pg_temp.key()) ->> 'holdId')::uuid;
  perform pg_temp.is(partners.plug_find('hac-place-1', 'Hac pads', null, null, null) -> 'rows', '[]', 'the last one is out of Roam Plug');
  perform pg_temp.refused(format('select partners.plug_cancel_hold(%L, %L, %L)', pg_temp.id(5), a, pg_temp.key()), 'not_found');
  perform partners.plug_cancel_hold(pg_temp.id(6), a, pg_temp.key()); perform pg_temp.is(jsonb_array_length(partners.plug_find('hac-place-1', 'Hac pads', null, null, null) -> 'rows'), 1, 'and back');
  perform pg_temp.is(pg_temp.state(6, a), 'cancelled', 'cancelled'); perform pg_temp.is(pg_temp.told(a), 'asked:1 asked:2 cancelled:1 cancelled:2 yes:6', 'the shop is told'); perform pg_temp.refused(format('select partners.plug_cancel_hold(%L, %L, %L)', pg_temp.id(6), a, pg_temp.key()), 'ended');
  -- The shop changes it, then lets it go.
  a := pg_temp.ask(6, 'lamp', '{"qty":2}'); h := (partners.answer_ask_yes(pg_temp.id(1), pg_temp.id(10), a, '{}', pg_temp.key()) ->> 'holdId')::uuid;
  perform partners.save_hold(pg_temp.id(3), pg_temp.id(10), h, jsonb_build_object('day', partners.today(pg_temp.id(10)) + 3), pg_temp.key()); perform partners.save_hold(pg_temp.id(3), pg_temp.id(10), h, '{"name":"Someone Hactest"}', pg_temp.key());
  perform pg_temp.is(pg_temp.told(a), 'asked:1 asked:2 changed:6 yes:6', 'the new day once, a name fix never');
  perform pg_temp.is((select body from explorer.notification where link = '/me/holds/' || a and title = 'Your hold changed'), 'Hac lamp at Hac shop: 2, until ' || to_char(partners.today(pg_temp.id(10)) + 3, 'Dy FMDD Mon') || ', €100 each', 'the change in words');
  perform partners.let_go_hold(pg_temp.id(3), pg_temp.id(10), h, pg_temp.key()); perform pg_temp.is(pg_temp.told(a), 'asked:1 asked:2 changed:6 let_go:6 yes:6', 'let go'); perform pg_temp.is(pg_temp.state(6, a), 'let_go', 'let go');
  -- Counter holds never tell anyone.
  select count(*) into n from partners.ask_notice; h := (partners.save_hold(pg_temp.id(3), pg_temp.id(10), null, jsonb_build_object('itemId', pg_temp.item('lamp'), 'qty', 1, 'name', 'Counter', 'hours', 2), pg_temp.key()) ->> 'holdId')::uuid;
  perform partners.save_hold(pg_temp.id(3), pg_temp.id(10), h, '{"qty":2}', pg_temp.key()); perform partners.let_go_hold(pg_temp.id(3), pg_temp.id(10), h, pg_temp.key()); perform pg_temp.is((select count(*) from partners.ask_notice), n::bigint, 'counter holds as before');
  perform pg_temp.nothing_left();
end $$;

-- 4. What an ask is refused for --------------------------------------------------------------------
do $$
declare a uuid; b uuid; r jsonb; s text := 'select partners.plug_ask_hold(%L, pg_temp.d(%L, %L), pg_temp.key())';
begin
  delete from partners.hold_ask;
  r := pg_temp.refused(format(s, pg_temp.id(5), 'pads', '{"price":1}'), 'price_changed'); perform pg_temp.is((r ->> 'price')::numeric, 6800::numeric, 'the price now');
  perform pg_temp.refused(format(s, pg_temp.id(5), 'pads', '{"price":null}'), 'price_changed'); perform pg_temp.refused(format(s, pg_temp.id(5), 'pads', '{"phone":"12345"}'), 'phone'); perform pg_temp.refused(format(s, pg_temp.id(7), 'pads', '{}'), 'no_account');
  perform pg_temp.refused(format(s, pg_temp.id(5), 'pads', '{"place":"hac-place-2"}'), 'gone'); perform pg_temp.refused(format(s, pg_temp.id(5), 'pads', '{"place":"nowhere"}'), 'gone');
  a := pg_temp.ask(5, 'pads', '{"phone":"+1 (876) 555-0142"}'); perform pg_temp.is((select customer_phone from partners.hold_ask where id = a), '+18765550142', 'a visitor''s number'); perform partners.plug_cancel_hold(pg_temp.id(5), a, pg_temp.key());
  update partners.location set hours = pg_temp.hours('08:00', '12:00') where id = pg_temp.id(11); r := pg_temp.refused(format(s, pg_temp.id(5), 'pads', '{}'), 'not_now'); perform pg_temp.is(r ->> 'from' is not null, true, 'and from when');
  update partners.location set hours = '{}' where id = pg_temp.id(11); perform pg_temp.refused(format(s, pg_temp.id(5), 'pads', '{}'), 'not_now'); perform pg_temp.is(partners.plug_shop('hac-place-1') -> 'asks', 'null', 'no hours, no button');
  update partners.location set hours = pg_temp.hours('08:00', '17:00') || jsonb_build_object(to_char(partners.today(pg_temp.id(10)) + 1, 'dy'), null) where id = pg_temp.id(11); perform pg_temp.refused(format(s, pg_temp.id(5), 'pads', '{"day":"tomorrow"}'), 'closed_tomorrow');
  update partners.location set hours = pg_temp.hours('08:00', '17:00') where id = pg_temp.id(11); perform pg_temp.is((partners.plug_shop('hac-place-1') -> 'asks' ->> 'now')::boolean, true, 'the button is there');
  -- Limits (R51).
  a := pg_temp.ask(5, 'pads'); perform pg_temp.refused(format(s, pg_temp.id(5), 'pads', '{}'), 'already_asked'); perform partners.answer_ask_yes(pg_temp.id(1), pg_temp.id(10), a, '{}', pg_temp.key());
  perform pg_temp.ask(5, 'oil'); b := pg_temp.ask(5, 'belt'); perform pg_temp.refused(format(s, pg_temp.id(5), 'lamp', '{}'), 'too_many_open'); perform partners.plug_cancel_hold(pg_temp.id(5), b, pg_temp.key()); b := pg_temp.ask(5, 'lamp'); perform partners.plug_cancel_hold(pg_temp.id(5), b, pg_temp.key());
  for i in 1..5 loop b := pg_temp.ask(5, 'lamp'); perform partners.plug_cancel_hold(pg_temp.id(5), b, pg_temp.key()); end loop;
  perform pg_temp.is((select count(*) from partners.hold_ask where user_id = pg_temp.id(5)), 10::bigint, 'ten today'); perform pg_temp.refused(format(s, pg_temp.id(5), 'lamp', '{}'), 'too_many_today');
  insert into partners.hold_ask (business_id, location_id, stock_item_id, user_id, qty, customer_name, customer_phone, come_on, answer_by) select pg_temp.id(20), pg_temp.id(21), pg_temp.item('other'), gen_random_uuid(), 1, 'Many', '305550000', current_date, now() + interval '10 minutes' from generate_series(1, 50);
  perform pg_temp.refused(format(s, pg_temp.id(6), 'other', '{}'), 'shop_busy');
  -- The table's own rules.
  begin insert into partners.hold_ask (business_id, location_id, stock_item_id, user_id, qty, come_on, answer_by) values (pg_temp.id(10), pg_temp.id(11), pg_temp.item('lamp'), pg_temp.id(6), 1, current_date, now()); raise exception 'an ask without a name was kept'; exception when check_violation then null; end;
  begin update partners.hold_ask set status = 'yes' where user_id = pg_temp.id(5) and status = 'asked'; raise exception 'a yes without a hold was kept'; exception when check_violation then null; end;
end $$;

-- 5. A price that changed, too few left, archived --------------------------------------------------
do $$
declare a uuid; h uuid; r jsonb; s text := 'select partners.answer_ask_yes(%L, %L, %L, %L, pg_temp.key())';
begin
  delete from partners.ask_notice; delete from partners.hold_ask; delete from partners.hold where business_id = pg_temp.id(10);
  a := pg_temp.ask(6, 'oil', '{"qty":2}'); update partners.stock_item set price_jmd = 1600 where id = pg_temp.item('oil');
  r := pg_temp.refused(format(s, pg_temp.id(3), pg_temp.id(10), a, '{}'), 'price_changed'); perform pg_temp.is((r ->> 'asked')::numeric = 1500.5 and (r ->> 'now')::numeric = 1600, true, 'both prices (R46)'); perform pg_temp.refused(format(s, pg_temp.id(3), pg_temp.id(10), a, '{"price":5}'), 'price_changed');
  h := (partners.answer_ask_yes(pg_temp.id(3), pg_temp.id(10), a, '{"price":1500.5}', pg_temp.key()) ->> 'holdId')::uuid; perform pg_temp.is((select price_jmd from partners.hold where id = h), 1500.5, 'the old price kept'); perform pg_temp.is(pg_temp.told(a), 'asked:1 asked:2 yes:6', 'one alert, not two'); perform pg_temp.is(pg_temp.words(a) like '%€1,500.50', true, 'the held price');
  a := pg_temp.ask(5, 'oil', '{"qty":4}'); r := pg_temp.refused(format(s, pg_temp.id(3), pg_temp.id(10), a, '{}'), 'not_free'); perform pg_temp.is((r ->> 'free')::int, 3, 'the shop sees how many'); perform pg_temp.is(pg_temp.state(5, a), 'waiting', 'still waiting after a refused yes');
  perform partners.answer_ask_no(pg_temp.id(3), pg_temp.id(10), a, 'not_enough', pg_temp.key()); perform pg_temp.is(pg_temp.words(a), 'They can''t hold it / Hac oil at Hac shop: not that many', 'no number for the customer (R53)');
  a := pg_temp.ask(5, 'lamp'); perform partners.record_sale(pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), jsonb_build_array(jsonb_build_object('itemId', pg_temp.item('lamp'), 'qty', 5)), null, pg_temp.key()); perform pg_temp.refused(format(s, pg_temp.id(3), pg_temp.id(10), a, '{}'), 'not_free');
  perform partners.archive_item(pg_temp.id(1), pg_temp.id(10), pg_temp.item('lamp'), true, pg_temp.key()); perform pg_temp.refused(format(s, pg_temp.id(3), pg_temp.id(10), a, '{}'), 'archived'); perform partners.answer_ask_no(pg_temp.id(3), pg_temp.id(10), a, 'cant_hold', pg_temp.key());
  perform partners.archive_item(pg_temp.id(1), pg_temp.id(10), pg_temp.item('lamp'), false, pg_temp.key()); perform partners.record_move(pg_temp.id(1), pg_temp.id(10), pg_temp.item('lamp'), 'received', 5, p_key => pg_temp.key());
end $$;

-- 6. Nobody answers three times --------------------------------------------------------------------
do $$
declare a uuid; b uuid; c uuid; s jsonb;
begin
  delete from partners.ask_notice; delete from partners.hold_ask; delete from partners.hold where business_id = pg_temp.id(10); update partners.location set asks_since = now() - interval '1 day' where id = pg_temp.id(11);
  a := pg_temp.ask(5, 'oil'); b := pg_temp.ask(5, 'belt'); c := pg_temp.ask(5, 'lamp'); perform pg_temp.late(a); perform pg_temp.late(b); perform partners.answer_ask_no(pg_temp.id(3), pg_temp.id(10), c, 'sold', pg_temp.key()); perform partners.run_hold_asks();
  perform pg_temp.is((select asks_on from partners.location where id = pg_temp.id(11)), true, 'an answer starts the count again (R52)');
  delete from partners.hold_ask; a := pg_temp.ask(5, 'oil'); b := pg_temp.ask(5, 'belt'); c := pg_temp.ask(6, 'lamp'); perform pg_temp.late(a); perform pg_temp.late(b); perform partners.run_hold_asks(); perform pg_temp.is((select asks_on from partners.location where id = pg_temp.id(11)), true, 'two is not three');
  perform pg_temp.late(c); perform partners.run_hold_asks(); perform partners.run_hold_asks(); perform pg_temp.is((select asks_on from partners.location where id = pg_temp.id(11)), false, 'the third turns it off');
  perform pg_temp.is((select string_agg(right(user_id::text, 1), '') from partners.ask_notice where kind = 'asking_off'), '1', 'one email, to the owner only'); perform pg_temp.is(partners.plug_shop('hac-place-1') -> 'asks', 'null', 'the button goes');
  perform pg_temp.refused('select partners.plug_ask_hold(pg_temp.id(6), pg_temp.d(''oil''), pg_temp.key())', 'not_asking');
  s := (select x -> 'plug' -> 'asks' from jsonb_array_elements(partners.list_shops(pg_temp.id(1), pg_temp.id(10))) x); perform pg_temp.is(not (s ->> 'on')::boolean and s ->> 'offAt' is not null, true, 'the owner sees why');
  s := partners.plug_results(pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), false) -> 'asks'; perform pg_temp.is(s, '{"asked":3,"yes":0,"missed":3}'::jsonb, 'this week');
  perform pg_temp.refused(format('select partners.set_shop_plug(%L, %L, %L, ''{"asksOn":true}'', pg_temp.key())', pg_temp.id(2), pg_temp.id(10), pg_temp.id(11)), 'not_allowed');
  perform partners.set_shop_plug(pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), '{"asksOn":true}', pg_temp.key()); perform partners.run_hold_asks(); perform pg_temp.is((select asks_on and asks_off_at is null from partners.location where id = pg_temp.id(11)), true, 'on again, and the old three don''t count');
  perform partners.set_shop_plug(pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), '{"asksOn":false}', pg_temp.key()); perform pg_temp.is((select not asks_on and asks_off_at is null and on_plug from partners.location where id = pg_temp.id(11)), true, 'the owner''s own off');
  perform partners.set_shop_plug(pg_temp.id(1), pg_temp.id(10), pg_temp.id(11), '{"asksOn":true}', pg_temp.key());
end $$;

-- 7. The last-day reminder -------------------------------------------------------------------------
do $$
declare a uuid; h uuid; l partners.location; z text := partners.tz(pg_temp.id(10)); t date := partners.today(pg_temp.id(10));
begin
  delete from partners.ask_notice; delete from partners.hold_ask; delete from partners.hold where business_id = pg_temp.id(10); delete from explorer.notification where user_id in (pg_temp.id(5), pg_temp.id(6));
  select * into l from partners.location where id = pg_temp.id(11);
  perform pg_temp.is(partners.remind_at(l, (t + 1)::timestamp at time zone z), (t + time '15:00') at time zone z, '2 hours before it closes, not before midnight'); perform pg_temp.is(partners.remind_at(l, (t + time '14:00') at time zone z), (t + time '12:00') at time zone z, 'or before the hold ends');
  a := pg_temp.ask(5, 'oil'); h := (partners.answer_ask_yes(pg_temp.id(1), pg_temp.id(10), a, '{}', pg_temp.key()) ->> 'holdId')::uuid; perform partners.run_hold_asks(); perform pg_temp.is(pg_temp.told(a), 'asked:1 asked:2 yes:5', 'too early');
  update partners.location set hours = pg_temp.hours('08:00', '13:30') where id = pg_temp.id(11); update partners.hold_ask set done_at = now() - interval '3 hours' where id = a; perform partners.run_hold_asks(); perform partners.run_hold_asks(); perform pg_temp.is(pg_temp.told(a), 'asked:1 asked:2 ending:5 yes:5', 'told once');
  a := pg_temp.ask(6, 'oil'); perform partners.answer_ask_yes(pg_temp.id(1), pg_temp.id(10), a, '{}', pg_temp.key()); perform partners.run_hold_asks(); perform pg_temp.is(pg_temp.told(a), 'asked:1 asked:2 yes:6', 'not right after the yes');
  update partners.location set hours = pg_temp.hours('08:00', '17:00') where id = pg_temp.id(11);
  -- Closed on the last day: the day before counts. Never open: before the hold ends.
  l.hours := pg_temp.hours('08:00', '17:00') || jsonb_build_object(to_char(t + 1, 'dy'), null); perform pg_temp.is(partners.remind_at(l, (t + 2)::timestamp at time zone z), (t + time '15:00') at time zone z, 'the last day it is open');
  l.hours := '{}'; perform pg_temp.is(partners.remind_at(l, (t + 1)::timestamp at time zone z), (t + time '22:00') at time zone z, 'no hours');
  -- Shortened to an end that's close: one alert, not two.
  h := (select hold_id from partners.hold_ask where id = a); perform partners.save_hold(pg_temp.id(1), pg_temp.id(10), h, '{"hours":1}', pg_temp.key()); perform partners.run_hold_asks(); perform pg_temp.is(pg_temp.told(a), 'asked:1 asked:2 changed:6 yes:6', 'the change is the reminder');
  perform partners.save_hold(pg_temp.id(1), pg_temp.id(10), h, jsonb_build_object('day', t + 3), pg_temp.key()); perform pg_temp.is((select reminded_at from partners.hold_ask where id = a), null, 'a later end is reminded again');
end $$;

-- 8. The shop leaves; the account goes; the clean-up -----------------------------------------------
do $$
declare a uuid; b uuid; w uuid; i int; off text[] := array['update partners.location set on_plug = false where id = pg_temp.id(11)', 'update partners.business set status = ''suspended'', status_reason = ''check'' where id = pg_temp.id(10)'];
  back text[] := array['update partners.location set on_plug = true where id = pg_temp.id(11)', 'update partners.business set status = ''approved'', status_reason = null where id = pg_temp.id(10)'];
begin
  for i in 1..2 loop
    delete from partners.hold_ask; delete from partners.hold where business_id = pg_temp.id(10);
    a := pg_temp.ask(5, 'oil'); perform partners.answer_ask_yes(pg_temp.id(1), pg_temp.id(10), a, '{}', pg_temp.key()); w := pg_temp.ask(5, 'belt'); execute off[i];
    perform pg_temp.is(pg_temp.state(5, w), 'shop_left', off[i]); perform pg_temp.is(pg_temp.told(w), 'asked:1 asked:2 shop_left:5', off[i]); perform pg_temp.is(pg_temp.state(5, a), 'held', 'a hold stays (R56)'); execute back[i];
  end loop;
  -- The account goes (R57).
  a := (select id from partners.hold_ask where user_id = pg_temp.id(5) and status = 'yes'); w := pg_temp.ask(5, 'lamp'); delete from explorer.profile where user_id = pg_temp.id(5);
  perform pg_temp.is((select count(*) from partners.hold_ask where user_id = pg_temp.id(5)), 0::bigint, 'no longer says whose'); perform pg_temp.is((select status from partners.hold_ask where id = w), 'cancelled', 'the ask ended'); perform pg_temp.is(partners.held_qty(pg_temp.item('oil')), 0, 'the hold was let go');
  perform pg_temp.is((select count(*) from partners.ask_notice where user_id = pg_temp.id(5)), 0::bigint, 'nothing left to send them'); perform pg_temp.is(pg_temp.told(a), 'asked:1 asked:2 cancelled:1 cancelled:2', 'the shop is told'); perform pg_temp.nothing_left();
  perform pg_temp.is((select count(*) from partners.request_log where scope = 'user:' || pg_temp.id(5)), 0::bigint, 'no requests of theirs');
  -- 90 days, and a store that's deleted.
  update partners.hold_ask set created_at = now() - interval '91 days'; b := pg_temp.ask(6, 'oil'); perform partners.answer_ask_yes(pg_temp.id(1), pg_temp.id(10), b, '{}', pg_temp.key()); update partners.hold_ask set created_at = now() - interval '91 days' where id = b;
  perform partners.clean_up(); perform pg_temp.is((select array_agg(id) from partners.hold_ask where business_id = pg_temp.id(10)), array[b], 'only the one still held stays (R55)');
  update partners.business set status = 'closed', closed_at = now() - interval '13 months', cleanup_started_at = now() where id = pg_temp.id(10);
  while partners.clean_business(pg_temp.id(10), 500) > 0 loop null; end loop; perform pg_temp.is((select count(*) from partners.hold_ask where business_id = pg_temp.id(10)) + (select count(*) from partners.location where business_id = pg_temp.id(10)), 0::bigint, 'a deleted store takes its asks along');
end $$;

-- 9. What gets sent --------------------------------------------------------------------------------
do $$
declare a uuid; v jsonb; n jsonb; i int;
begin
  delete from partners.ask_notice; delete from partners.hold_ask; a := pg_temp.ask(6, 'other', '{"day":"tomorrow","qty":2}');
  v := partners.take_ask_notices(100); perform pg_temp.is(jsonb_array_length(v), 1, 'one email'); n := v -> 0; perform pg_temp.is(n ->> 'email', 'hold-ask-check-4@local.test', 'to the owner'); perform pg_temp.is((n ->> 'tomorrow')::boolean and n ->> 'part' = 'Hac other' and (n ->> 'qty')::int = 2, true, 'about the part');
  perform pg_temp.is(v::text ilike '%hactest%' or v::text like '%5550142%', false, 'never the customer (R50)'); perform pg_temp.is(partners.take_ask_notices(100), '[]', 'nobody else takes it');
  for i in 2..5 loop update partners.ask_notice set next_try_at = now(); perform pg_temp.is(jsonb_array_length(partners.take_ask_notices(100)), 1, 'try ' || i); end loop; update partners.ask_notice set next_try_at = now(); perform pg_temp.is(partners.take_ask_notices(100), '[]', 'five tries, then no more');
  update partners.ask_notice set tries = 0; perform partners.plug_cancel_hold(pg_temp.id(6), a, pg_temp.key()); perform pg_temp.is(partners.take_ask_notices(100), '[]', 'an email about a cancelled ask is dropped'); perform pg_temp.is((select done_at is not null from partners.ask_notice), true, 'for good');
  a := pg_temp.ask(6, 'other'); perform partners.answer_ask_yes(pg_temp.id(4), pg_temp.id(20), a, '{}', pg_temp.key()); v := partners.take_ask_notices(100); perform pg_temp.is(jsonb_array_length(v), 1, 'only the yes is left'); perform pg_temp.is(v -> 0 ->> 'link', '/me/holds/' || a, 'opens the hold'); perform partners.finish_ask_notice((v -> 0 ->> 'id')::uuid); perform pg_temp.is((select count(*) from partners.ask_notice where done_at is null), 0::bigint, 'done');
end $$;

-- 10. Who can call what ----------------------------------------------------------------------------
do $$
declare r record; open text[] := array['take_ask_notices', 'finish_ask_notice', 'plug_ask_hold', 'plug_my_holds', 'plug_cancel_hold', 'answer_ask_yes', 'answer_ask_no', 'list_holds', 'home_tiles', 'set_shop_plug', 'plug_shop', 'plug_results'];
begin
  for r in select p.oid, p.proname from pg_proc p where p.pronamespace = 'partners'::regnamespace and p.proname = any (open || array['local_phone', 'money_text', 'shop_day', 'ask_times', 'open_until', 'ask_state', 'until_text', 'tell_customer', 'tell_shop', 'send_ask_notices', 'forget_customer', 'lock_ask', 'asked_hold_changed', 'end_asks_of_gone_shop', 'end_late_asks', 'remind_at', 'run_hold_asks', 'hold_totals', 'plug_json', 'clean_up', 'clean_business', 'check_shop_country']) loop
    perform pg_temp.is(has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute'), false, r.proname || ' is not for people');
    perform pg_temp.is(has_function_privilege('service_role', r.oid, 'execute'), r.proname = any (open), r.proname || ' for the server');
  end loop;
  perform pg_temp.is(has_table_privilege('service_role', 'partners.hold_ask', 'select') or has_table_privilege('authenticated', 'partners.hold_ask', 'select') or has_table_privilege('service_role', 'partners.ask_notice', 'select'), false, 'the tables are closed');
  perform pg_temp.is((select schedule from cron.job where jobname = 'partners-hold-asks'), '*/5 * * * *', 'the timer');
end $$;
-- Round the clock: midnight isn't closing time. Here it's 11:45 pm in a shop, whenever this runs.
create function pg_temp.clock_is(p time) returns void language sql as $$
  update geo.country set time_zone = (select '<LATE>' || case when m >= 0 then '-' else '+' end || to_char(make_interval(mins => abs(m)), 'HH24:MI')
    from (select case when d > 720 then d - 1440 when d < -720 then d + 1440 else d end as m from (select (extract(epoch from p) / 60)::int - extract(hour from now() at time zone 'UTC')::int * 60 - extract(minute from now() at time zone 'UTC')::int as d) y) x) where code = 'ZY' $$;
select pg_temp.clock_is('23:45');
do $$
declare l partners.location; a uuid; h uuid; z text := partners.tz(pg_temp.id(10)); t date := partners.today(pg_temp.id(10)); next_dow text := to_char(partners.today(pg_temp.id(10)) + 1, 'dy');
begin
  perform pg_temp.is(to_char(now() at time zone z, 'HH24:MI'), '23:45', 'the clock for these');
  select * into l from partners.location where id = pg_temp.id(21);
  l.hours := pg_temp.hours('08:00', '24:00'); perform pg_temp.is((partners.ask_times(l) ->> 'now')::boolean, false, 'shuts at midnight'); perform pg_temp.is((partners.ask_times(l) ->> 'from')::timestamptz, (t + 1 + time '08:00') at time zone z, 'from 8 tomorrow');
  l.hours := pg_temp.hours('00:00', '24:00'); perform pg_temp.is(partners.ask_times(l), '{"now": true, "tomorrow": true, "from": null}', 'never shuts');
  l.hours := pg_temp.hours('00:00', '23:59'); perform pg_temp.is((partners.ask_times(l) ->> 'now')::boolean, true, 'never shuts, as the Partners app writes it');
  perform pg_temp.is(partners.open_until(l, (t + time '23:59:30') at time zone z), (t + 1 + time '23:59') at time zone z, 'the last minute of the day is open too');
  perform pg_temp.is(partners.open_until(l, (t + 1 + time '00:00') at time zone z), (t + 2 + time '23:59') at time zone z, 'and the first');
  l.hours := pg_temp.hours('00:00', '23:58'); perform pg_temp.is((partners.ask_times(l) ->> 'now')::boolean, false, 'a real gap is a gap');
  l.hours := pg_temp.hours('00:00', '23:59') || jsonb_build_object(next_dow, null); perform pg_temp.is((partners.ask_times(l) ->> 'now')::boolean, false, 'closed tomorrow: tonight ends at midnight');
  l.hours := pg_temp.hours('00:00', '23:59') || jsonb_build_object(next_dow, jsonb_build_array('00:00', '00:10')); perform pg_temp.is((partners.ask_times(l) ->> 'now')::boolean, false, 'shuts at ten past: 25 minutes left');
  l.hours := pg_temp.hours('00:00', '23:59') || jsonb_build_object(next_dow, jsonb_build_array('00:00', '00:20')); perform pg_temp.is((partners.ask_times(l) ->> 'now')::boolean, true, 'shuts at twenty past: 35 left');
  l.hours := pg_temp.hours('00:00', '23:59') || jsonb_build_object(next_dow, jsonb_build_array('06:00', '17:00')); perform pg_temp.is((partners.ask_times(l) ->> 'now')::boolean, false, 'tomorrow starts at 6');
  l.hours := pg_temp.hours('00:00', '23:59'); l.closed_days := array[t + 1]; perform pg_temp.is((partners.ask_times(l) ->> 'now')::boolean, false, 'a day off tomorrow');
  -- Asked for today at 11:45 pm. The shop says yes at five past midnight.
  insert into explorer.profile (user_id, email, display_name) values (pg_temp.id(7), 'hold-ask-check-7@local.test', 'Asker 7') on conflict do nothing;
  update partners.location set hours = pg_temp.hours('00:00', '23:59'), closed_days = '{}', asks_on = true where id = pg_temp.id(21);
  a := pg_temp.ask(7, 'other'); perform pg_temp.is((select come_on from partners.hold_ask where id = a), t + 1, 'for the day it can still be answered on');
  perform pg_temp.clock_is('00:05'); perform pg_temp.is(to_char(now() at time zone partners.tz(pg_temp.id(20)), 'HH24:MI'), '00:05', 'twenty minutes on');
  -- The pretend clock may have landed on the day before: the ask moves with it.
  update partners.hold_ask set come_on = come_on + (partners.today(pg_temp.id(20)) - (t + 1)) where id = a;
  h := (partners.answer_ask_yes(pg_temp.id(4), pg_temp.id(20), a, '{}', pg_temp.key()) ->> 'holdId')::uuid;
  perform pg_temp.is(pg_temp.state(7, a), 'held', 'the yes after midnight holds it'); perform pg_temp.is((select until > now() + interval '23 hours' from partners.hold where id = h), true, 'for the whole of that day');
end $$;

rollback;
select 'plug hold asks: all checks passed';
