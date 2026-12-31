-- Roam Plug's cars ask for their studio picture (migration plug_car_pictures).
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Makes its own people and cars. Everything is rolled back.
begin;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.u(k int) returns uuid language sql as $$ select ('00000000-0000-4000-9500-00000000000' || k)::uuid $$;

select pg_temp.is(has_function_privilege('anon', 'explorer.cars_without_picture()', 'execute') or has_function_privilege('authenticated', 'explorer.cars_without_picture()', 'execute'), false, 'only the server reads the list');
insert into auth.users (id, email) select pg_temp.u(k), 'zpic' || k || '@local.test' from generate_series(1, 4) k;
insert into explorer.profile (user_id) select pg_temp.u(k) from generate_series(1, 4) k on conflict do nothing;
insert into public.vehicle_catalog (id, make, model, generation, body_type, production_start_year) values (pg_temp.u(6), 'Zqmake', 'Zqpic', '1st Gen', 'SUV', 2016), (pg_temp.u(7), 'Zqmake', 'Zqpic', '2nd Gen', 'SUV', 2020);
insert into public.vehicle_picture (id, look_key, make, model, generation, body_type, facelift_stage, color, status, r2_key) values
  (pg_temp.u(8), 'zq|ready', 'zqmake', 'zqpic', '1st gen', 'suv', 'standard', 'red', 'ready', 'catalogue/images/zq/v1.png'), (pg_temp.u(9), 'zq|failed', 'zqmake', 'zqpic', '1st gen', 'suv', 'standard', 'blue', 'failed', null);
insert into explorer.user_vehicle (id, user_id, make, model, color, catalog_variant_id) values
  (pg_temp.u(1), pg_temp.u(1), 'ZQMAKE', 'ZQPIC', 'RED', pg_temp.u(6)), (pg_temp.u(2), pg_temp.u(2), 'ZQMAKE', 'ZQPIC', 'Red ', pg_temp.u(6)),
  (pg_temp.u(3), pg_temp.u(3), 'Zqother', 'Zqpic', 'White', null), (pg_temp.u(4), pg_temp.u(4), 'ZQMAKE', 'ZQPIC', ' ', pg_temp.u(6));
create function pg_temp.asks(k int) returns boolean language sql as $$ select picture_look_at is not null from explorer.user_vehicle where id = pg_temp.u(k) $$;
create function pg_temp.pic(k int) returns uuid language sql as $$ select picture_id from explorer.user_vehicle where id = pg_temp.u(k) $$;

select pg_temp.is(array[pg_temp.asks(1), pg_temp.asks(3), pg_temp.asks(4)], array[true, false, false], 'a known car in a known colour asks; the others have nothing to ask for');
select pg_temp.is((select cars from explorer.cars_without_picture() where make = 'Zqmake' and color = 'red'), 2::bigint, 'the same car counts together');
select pg_temp.is((select count(*) from explorer.cars_without_picture() where make = 'Zqother' and catalog_id is null), 1::bigint, 'a car we do not know is on the list');

-- It got its picture. Anything else about the car changing leaves it.
update explorer.user_vehicle set picture_id = pg_temp.u(8), picture_look_at = null where id in (pg_temp.u(1), pg_temp.u(2));
update explorer.user_vehicle set nickname = 'Red', label_state = 'confirmed', catalog_variant_id = catalog_variant_id where id = pg_temp.u(1);
select pg_temp.is(pg_temp.pic(1)::text || pg_temp.asks(1), pg_temp.u(8)::text || 'false', 'it keeps its picture');
select pg_temp.is((select count(*) from explorer.cars_without_picture() where make = 'Zqmake' and color = 'red'), 0::bigint, 'and leaves the list');

-- The label names another version; Dominion answers; the colour is put right: each asks again.
update explorer.user_vehicle set catalog_variant_id = pg_temp.u(7) where id = pg_temp.u(1);
select pg_temp.is(coalesce(pg_temp.pic(1)::text, 'none') || pg_temp.asks(1), 'nonetrue', 'another version');
update explorer.user_vehicle set catalog_variant_id = pg_temp.u(6) where id = pg_temp.u(3);
select pg_temp.is(pg_temp.asks(3), true, 'Dominion answered');
update explorer.user_vehicle set color = 'blue' where id = pg_temp.u(4);
select pg_temp.is(pg_temp.asks(4), true, 'a colour it did not have');
update explorer.user_vehicle set picture_id = pg_temp.u(9), picture_look_at = null where id = pg_temp.u(4);
select pg_temp.is((select status from explorer.cars_without_picture() where make = 'Zqmake' and color = 'blue'), 'failed', 'a failed picture is still no picture');
update explorer.user_vehicle set removed_at = now() where id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(3), pg_temp.u(4));
select pg_temp.is(pg_temp.asks(1) or pg_temp.asks(3), false, 'a removed car asks for nothing');
select pg_temp.is((select count(*) from explorer.cars_without_picture() where make ilike 'zq%'), 0::bigint, 'and is on no list');
update explorer.user_vehicle set removed_at = null where id = pg_temp.u(2);
select pg_temp.is(coalesce(pg_temp.pic(2)::text, 'none') || pg_temp.asks(2), 'nonetrue', 'a car put back looks again');

select 'plug car pictures checks passed' as result;
rollback;
