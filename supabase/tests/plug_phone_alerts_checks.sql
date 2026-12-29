-- Roam Plug's phone alerts (docs/plans/plug-website.md §17). Test copy or CI only; leaves nothing behind.
begin;
create function pg_temp.id(n int) returns uuid language sql immutable as $$ select ('51200000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.is(p_got anyelement, p_want anyelement, p_what text) returns void language plpgsql as $$
begin if p_got is distinct from p_want then raise exception '%: got %, wanted %', p_what, p_got, p_want; end if; end $$;
create function pg_temp.tok(n int) returns text language sql immutable as $$ select 'plug-phone-check-token-' || lpad(n::text, 4, '0') $$;
create function pg_temp.told(n int) returns text language sql as $$ select coalesce(string_agg(right(token, 4), ' ' order by token), '') from explorer.phones_to_tell(pg_temp.id(n)) $$;

insert into auth.users (instance_id, id, aud, role, email) select '00000000-0000-0000-0000-000000000000', pg_temp.id(n), 'authenticated', 'authenticated', 'plug-phone-check-' || n || '@local.test' from generate_series(1, 2) n;
insert into explorer.profile (user_id, email) select pg_temp.id(n), 'plug-phone-check-' || n || '@local.test' from generate_series(1, 2) n;
-- Sign-ins 101 to 112 are person 1's; 201 is person 2's.
insert into auth.sessions (id, user_id, created_at, updated_at) select pg_temp.id(100 + n), pg_temp.id(1), now(), now() from generate_series(1, 12) n union all select pg_temp.id(201), pg_temp.id(2), now(), now();

-- Saved, and sent to.
select pg_temp.is(explorer.can_alert(pg_temp.id(1)), false, 'no phone yet');
select pg_temp.is(explorer.save_phone(pg_temp.id(1), pg_temp.id(101), pg_temp.tok(1), 5), true, 'saved');
select pg_temp.is(explorer.save_phone(pg_temp.id(1), pg_temp.id(101), pg_temp.tok(1), 6), true, 'saved twice');
select pg_temp.is((select count(*) || '/' || max(app_version) from explorer.phone where user_id = pg_temp.id(1)), '1/6', 'one row, the newer version');
select pg_temp.is(pg_temp.told(1), '0001', 'told');
select pg_temp.is(explorer.can_alert(pg_temp.id(1)), true, 'can alert');
-- A new address for the same sign-in takes the old one's place.
select explorer.save_phone(pg_temp.id(1), pg_temp.id(101), pg_temp.tok(2), 6);
select pg_temp.is(pg_temp.told(1), '0002', 'new address');
-- Someone else signs in on that phone: it's theirs, and only theirs.
select explorer.save_phone(pg_temp.id(2), pg_temp.id(201), pg_temp.tok(2), 6);
select pg_temp.is(pg_temp.told(1) || '|' || pg_temp.told(2), '|0002', 'moved');
-- Someone else's sign-in, or one that ended, saves nothing.
select pg_temp.is(explorer.save_phone(pg_temp.id(1), pg_temp.id(201), pg_temp.tok(3), 1), false, 'not their sign-in');
select pg_temp.is(explorer.save_phone(pg_temp.id(1), pg_temp.id(999), pg_temp.tok(3), 1), false, 'no such sign-in');
-- The sign-in ends anywhere: the phone gets nothing more.
select explorer.save_phone(pg_temp.id(1), pg_temp.id(102), pg_temp.tok(4), 1);
delete from auth.sessions where id = pg_temp.id(102);
select pg_temp.is(pg_temp.told(1), '', 'sign-in ended');
select pg_temp.is(explorer.can_alert(pg_temp.id(1)), false, 'sign-in ended, no phone');
-- Forgotten; forgetting it again is fine.
select explorer.save_phone(pg_temp.id(1), pg_temp.id(103), pg_temp.tok(5), 1);
select explorer.forget_phone(pg_temp.tok(5)); select explorer.forget_phone(pg_temp.tok(5));
select pg_temp.is(pg_temp.told(1), '', 'forgotten');
-- Not opened for 90 days: nothing is sent, and the next phone to say hello clears it.
select explorer.save_phone(pg_temp.id(1), pg_temp.id(103), pg_temp.tok(6), 1);
update explorer.phone set seen_at = now() - interval '91 days' where token = pg_temp.tok(6);
select pg_temp.is(pg_temp.told(1), '', 'not seen for 90 days');
select explorer.save_phone(pg_temp.id(2), pg_temp.id(201), pg_temp.tok(2), 6);
select pg_temp.is((select count(*) from explorer.phone where token = pg_temp.tok(6)), 0::bigint, 'cleared');
-- Ten phones at most: the one not seen for longest goes.
do $$ begin
  for n in 1..12 loop
    continue when n = 2;
    perform explorer.save_phone(pg_temp.id(1), pg_temp.id(100 + n), pg_temp.tok(20 + n), 1);
    update explorer.phone set seen_at = now() - make_interval(hours => 20 - n) where token = pg_temp.tok(20 + n);
  end loop;
end $$;
select pg_temp.is((select count(*) || ' ' || min(right(token, 4)) from explorer.phone where user_id = pg_temp.id(1)), '10 0023', 'ten phones');
-- What "Download my data" gives never holds the address.
select pg_temp.is((select count(*) from explorer.my_phones(pg_temp.id(1)) p where row_to_json(p)::text like '%plug-phone-check%'), 0::bigint, 'no address in the download');
select pg_temp.is((select count(*) from explorer.my_phones(pg_temp.id(1))), 10::bigint, 'phones in the download');
-- The account goes: its phones go.
delete from explorer.profile where user_id = pg_temp.id(1);
select pg_temp.is((select count(*) from explorer.phone where user_id = pg_temp.id(1)), 0::bigint, 'gone with the account');
-- Only the server gets in.
do $$
declare r text; f text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if has_table_privilege(r, 'explorer.phone', 'select, insert, update, delete') then raise exception '% reaches explorer.phone', r; end if;
  end loop;
  foreach f in array array['save_phone(uuid,uuid,text,integer)', 'forget_phone(text)', 'phones_to_tell(uuid)', 'my_phones(uuid)', 'can_alert(uuid)'] loop
    if has_function_privilege('anon', 'explorer.' || f, 'execute') or has_function_privilege('authenticated', 'explorer.' || f, 'execute') or not has_function_privilege('service_role', 'explorer.' || f, 'execute') then raise exception 'wrong rights on %', f; end if;
  end loop;
end $$;
rollback;
