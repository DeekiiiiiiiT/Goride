-- Roam Plug mechanics, slice 1: joining, approving, the map (docs/plans/plug-mechanics.md section 12, tests 1, 3, 4, 5, 43, 44). Rolled back.
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
create function pg_temp.refused(p_sql text, p_state text, p_code text, p_label text) returns text language plpgsql as $$
declare d text; m text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics d = pg_exception_detail, m = message_text;
    if sqlstate <> p_state or (p_code is not null and (d is null or d = '' or d::jsonb ->> 'code' is distinct from p_code)) then
      raise exception '%: wrong refusal % / % / %', p_label, sqlstate, m, d;
    end if;
    return m;
  end;
  raise exception '%: was allowed', p_label;
end $$;
create function pg_temp.is(a anyelement, b anyelement, p_label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception '%: expected %, got %', p_label, b, a; end if; end $$;
create function pg_temp.id(n int) returns uuid language sql immutable as $$ select ('6a7a6e00-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

insert into auth.users (instance_id, id, aud, role, email) select '00000000-0000-0000-0000-000000000000', pg_temp.id(n), 'authenticated', 'authenticated', 'mech-check-' || n || '@local.test' from generate_series(1, 9) n;
insert into platform.roles (name, display_name, level) values ('platform_owner', 'Platform owner', 90), ('platform_analyst', 'Platform analyst', 40) on conflict (name) do nothing;
insert into platform.user_roles (user_id, role_id, scope_type, status) select pg_temp.id(x.n), r.id, 'global', 'active' from (values (9, 'platform_owner'), (8, 'platform_analyst')) x (n, role) join platform.roles r on r.name = x.role;
create temp table made (who text primary key, b uuid, l uuid);
create function pg_temp.b(p text) returns uuid language sql as $$ select b from made where who = p $$;
create function pg_temp.l(p text) returns uuid language sql as $$ select l from made where who = p $$;
create function pg_temp.join_as(p_who text, p_user int, p_sections jsonb) returns void language plpgsql as $$
declare v jsonb;
begin
  v := partners.join_business(pg_temp.id(p_user), jsonb_strip_nulls(jsonb_build_object('business', jsonb_build_object('name', 'Mech ' || p_who, 'phone', '876-555-0100', 'email', 'm@local.test', 'parish', 'Kingston'),
    'shop', jsonb_build_object('name', 'Main ' || p_who, 'parish', 'Kingston', 'lat', 17.9 + p_user * 0.01, 'lng', -76.5, 'address', p_user || ' Check Road', 'phone', '876-555-0101'), 'sections', p_sections)), 'mech-join-' || p_who);
  insert into made values (p_who, (v ->> 'businessId')::uuid, (v ->> 'shopId')::uuid);
end $$;
create function pg_temp.states(p text) returns text language sql as $$ select concat_ws(' ', s -> 'auto_parts' ->> 'state', s -> 'mechanics' ->> 'state') from partners.section_states(pg_temp.b(p)) s $$;
create function pg_temp.place(p text) returns text language sql as $$
  select concat_ws(' ', pl.status, pl.place_type, pl.attributes::text, (select string_agg(f.facility_type || '/' || f.source, ',') from places.place_facility f where f.place_id = pl.id))
  from partners.location l join places.place pl on pl.id = l.place_id where l.id = pg_temp.l(p) $$;
create function pg_temp.check_shop(p text, p_key text) returns void language sql as $$
  select partners.admin_check_shop(pg_temp.id(9), l.id, 'ok', null, partners.plug_print(l), null, p_key) from partners.location l where l.id = pg_temp.l(p) $$;
create function pg_temp.step(p text, p_step text) returns text language sql as $$
  select x ->> 'state' from partners.location l, jsonb_array_elements(partners.garage_checklist(l)) x where l.id = pg_temp.l(p) and x ->> 'key' = p_step $$;

-- Only the server calls these, and the helpers are shut to it too.
do $$
declare r record;
begin
  for r in select p.oid, p.proname from pg_proc p where p.pronamespace = 'partners'::regnamespace and p.proname in ('set_section', 'admin_answer_section', 'admin_businesses', 'section_works', 'sells_parts', 'section_states', 'garage_checklist') loop
    if has_function_privilege('anon', r.oid, 'execute') or has_function_privilege('authenticated', r.oid, 'execute') then raise exception '% is open', r.proname; end if;
    perform pg_temp.is(has_function_privilege('service_role', r.oid, 'execute')::text, (r.proname in ('set_section', 'admin_answer_section', 'admin_businesses'))::text, r.proname || ' for the server');
  end loop;
  perform pg_temp.is(has_table_privilege('service_role', 'partners.on_plug_garage', 'select')::text, 'false', 'the garage view');
end $$;

-- Joining. An older app says nothing: Auto parts.
do $$
begin
  perform pg_temp.join_as('old', 1, null); perform pg_temp.join_as('garage', 2, '["mechanics"]'); perform pg_temp.join_as('both', 3, '["auto_parts","mechanics"]');
  perform pg_temp.is(pg_temp.states('old'), 'checking off', 'an older app joins a parts store');
  perform pg_temp.is(pg_temp.states('garage'), 'off checking', 'a garage only'); perform pg_temp.is(pg_temp.states('both'), 'checking checking', 'both');
  perform pg_temp.refused('select pg_temp.join_as(''x'', 4, ''[]'')', 'PT422', null, 'nothing picked');
  perform pg_temp.refused('select pg_temp.join_as(''x'', 4, ''["facilities"]'')', 'PT422', null, 'facilities');
  perform pg_temp.is(partners.me(pg_temp.id(2)) -> 'businesses' -> 0 -> 'sectionStates' -> 'mechanics' ->> 'state', 'checking', 'me says it');
  perform pg_temp.is(partners.me(pg_temp.id(2)) -> 'businesses' -> 0 -> 'sections' ->> 'auto_parts', 'false', 'and keeps the old words');
end $$;

-- Who may turn a section on or off (43, 3).
do $$
declare v jsonb; n int;
begin
  insert into partners.member (business_id, user_id, role, created_by) values (pg_temp.b('old'), pg_temp.id(5), 'manager', pg_temp.id(1)), (pg_temp.b('old'), pg_temp.id(6), 'staff', pg_temp.id(1));
  perform pg_temp.refused(format('select partners.set_section(%L,%L,''mechanics'',true,''mech-set-01'')', pg_temp.id(5), pg_temp.b('old')), 'PT403', null, 'a manager');
  perform pg_temp.refused(format('select partners.set_section(%L,%L,''mechanics'',true,''mech-set-02'')', pg_temp.id(6), pg_temp.b('old')), 'PT403', null, 'staff');
  perform pg_temp.refused(format('select partners.set_section(%L,%L,''mechanics'',true,''mech-set-03'')', pg_temp.id(2), pg_temp.b('old')), 'PT404', null, 'another business''s owner');
  perform pg_temp.refused(format('select partners.set_section(%L,%L,''facilities'',true,''mech-set-04'')', pg_temp.id(1), pg_temp.b('old')), 'PT404', null, 'facilities');
  perform pg_temp.refused(format('select partners.set_section(%L,%L,''auto_parts'',false,''mech-set-05'')', pg_temp.id(1), pg_temp.b('old')), 'PT409', 'last_section', 'the last one');
  -- One tap approves the business and what it asked for; what it didn't ask for stays off.
  perform partners.admin_set_status(pg_temp.id(9), pg_temp.b('old'), 'approve', null, 'mech-app-01');
  perform pg_temp.is(pg_temp.states('old'), 'on off', 'approved: parts only');
  perform pg_temp.check_shop('old', 'mech-chk-01'); perform pg_temp.is(pg_temp.place('old'), 'verified parts_store {"partnerShop": true}', 'a parts store on the map');
  n := (partners.admin_needs(pg_temp.id(9)) ->> 'sections')::int;
  v := partners.set_section(pg_temp.id(1), pg_temp.b('old'), 'mechanics', true, 'mech-set-06');
  perform pg_temp.is(partners.set_section(pg_temp.id(1), pg_temp.b('old'), 'mechanics', true, 'mech-set-06'), v, 'sent twice: one answer');
  perform pg_temp.is(pg_temp.states('old'), 'on checking', 'asked'); perform pg_temp.is(pg_temp.place('old'), 'verified parts_store {"partnerShop": true}', '3: nothing shows until approved');
  perform pg_temp.is((partners.admin_needs(pg_temp.id(9)) ->> 'sections')::int, n + 1, 'Roam sees one more');
  perform pg_temp.is((select count(*)::int from jsonb_array_elements(partners.admin_businesses(pg_temp.id(9), null, 'Mech old', null, null, 20, null, true) -> 'businesses')), 1, 'and it is in the filter');
  perform pg_temp.is((select count(*)::int from partners.on_plug_garage where shop_id = pg_temp.l('old')), 0, 'not a garage yet');
end $$;

-- Refused, asked again, approved (44).
do $$
declare q text := 'select partners.admin_answer_section(%L,%L,''mechanics'',%s,%L,%L)'; b uuid := pg_temp.b('old');
begin
  perform pg_temp.refused(format(q, pg_temp.id(8), b, 'true', null, 'mech-ans-01'), 'PT403', null, 'an analyst answers');
  perform pg_temp.refused(format(q, pg_temp.id(1), b, 'true', null, 'mech-ans-02'), 'PT403', null, 'the owner answers');
  perform pg_temp.refused(format(q, pg_temp.id(9), b, 'false', '  ', 'mech-ans-03'), 'PT422', null, 'no reason');
  perform partners.admin_answer_section(pg_temp.id(9), b, 'mechanics', false, 'No workshop here', 'mech-ans-04');
  perform pg_temp.is(partners.section_states(b) -> 'mechanics', '{"state": "no", "why": "No workshop here"}'::jsonb, 'refused, and why');
  perform pg_temp.is(pg_temp.place('old'), 'verified parts_store {"partnerShop": true}', 'the parts store still shows');
  perform pg_temp.refused(format(q, pg_temp.id(9), b, 'false', 'Again', 'mech-ans-05'), 'PT409', 'already_checked', 'refused twice');
  perform partners.set_section(pg_temp.id(1), b, 'mechanics', true, 'mech-set-07'); perform pg_temp.is(pg_temp.states('old'), 'on checking', 'asked again');
  perform partners.admin_answer_section(pg_temp.id(9), b, 'mechanics', true, null, 'mech-ans-06');
  perform pg_temp.refused(format(q, pg_temp.id(9), b, 'false', 'Late', 'mech-ans-07'), 'PT409', 'already_checked', 'approved can''t be refused');
  perform pg_temp.is(pg_temp.place('old'), 'verified mechanic_garage {"partnerShop": true, "partnerGarage": true} auto_parts/plug_partners', '5: a mechanic that sells parts');
  perform pg_temp.is((select count(*)::int from partners.on_plug_garage where shop_id = pg_temp.l('old')), 1, 'a garage now'); perform pg_temp.is((select count(*)::int from partners.on_plug_shop where shop_id = pg_temp.l('old')), 1, 'and still a store');
  perform pg_temp.is((select string_agg(a.action || ':' || a.section, ',' order by a.action) from partners.admin_action a where a.business_id = b and a.section is not null), 'section_no:mechanics,section_ok:mechanics', 'both in the log');
  perform pg_temp.is((select count(*)::int from jsonb_array_elements(explorer.plug_log(pg_temp.id(9), null, 'business', null, null, b, null, null, 50) -> 'actions') a where a ->> 'section' = 'mechanics' and a ->> 'businessId' = b::text), 2, 'and in the log page');
end $$;

-- Turning off hides it; on again needs no second answer.
do $$
declare b uuid := pg_temp.b('old');
begin
  perform partners.set_section(pg_temp.id(1), b, 'mechanics', false, 'mech-set-08'); perform pg_temp.is(pg_temp.states('old'), 'on off', 'off'); perform pg_temp.is(pg_temp.place('old'), 'verified parts_store {"partnerShop": true}', 'a parts store again');
  perform partners.set_section(pg_temp.id(1), b, 'mechanics', true, 'mech-set-09'); perform pg_temp.is(pg_temp.states('old'), 'on on', 'on, still approved');
  insert into partners.stock_item (id, business_id, location_id, name, sku, condition, created_by) values (pg_temp.id(50), b, pg_temp.l('old'), 'Pad', 'PAD', 'new', pg_temp.id(1)); perform partners.record_move(pg_temp.id(1), b, pg_temp.id(50), 'received', 2, 'mech-move-1');
  insert into partners.hold_ask (business_id, location_id, stock_item_id, user_id, qty, customer_name, customer_phone, come_on, answer_by, status) values (b, pg_temp.l('old'), pg_temp.id(50), pg_temp.id(7), 1, 'Check Person', '8765550123', current_date, now() + interval '1 hour', 'asked');
  perform pg_temp.refused(format('select partners.set_section(%L,%L,''auto_parts'',false,''mech-set-10'')', pg_temp.id(1), b), 'PT409', 'parts_held', 'a part is asked for');
  update partners.hold_ask set answer_by = now() - interval '1 minute' where stock_item_id = pg_temp.id(50);
  perform partners.set_section(pg_temp.id(1), b, 'auto_parts', false, 'mech-set-11'); perform pg_temp.is(pg_temp.place('old'), 'verified mechanic_garage {"partnerGarage": true}', 'a garage only: nothing older apps read as stock');
  perform pg_temp.is((select count(*)::int from partners.on_plug_shop where shop_id = pg_temp.l('old')), 0, 'no stock on Roam Plug'); perform pg_temp.is((select on_hand from partners.stock_item where id = pg_temp.id(50)), 2, 'its stock is kept');
  perform pg_temp.is(partners.sells_parts(b), false, 'no morning stock email');
end $$;

-- A garage from the start, and its checklist (4).
do $$
declare b uuid := pg_temp.b('garage'); v jsonb;
begin
  perform pg_temp.is(pg_temp.step('garage', 'business') || pg_temp.step('garage', 'map') || pg_temp.step('garage', 'hours') || pg_temp.step('garage', 'phone') || pg_temp.step('garage', 'photo') || pg_temp.step('garage', 'mechanics'), 'waitingwaitingtododonetodowaiting', '4: each thing by name');
  update partners.location set phone = null, hours = '{"mon": null}' where id = pg_temp.l('garage'); perform pg_temp.is(pg_temp.step('garage', 'phone') || pg_temp.step('garage', 'hours'), 'todotodo', 'no phone, closed every day');
  update partners.location set phone = '876-555-0101', hours = '{"mon": ["08:00", "17:00"]}' where id = pg_temp.l('garage'); perform pg_temp.is(pg_temp.step('garage', 'hours'), 'done', 'hours');
  v := partners.home_tiles(pg_temp.id(2), b, pg_temp.l('garage')); perform pg_temp.is(jsonb_array_length(v -> 'garage'), 8, 'on Home'); perform pg_temp.is(partners.home_tiles(pg_temp.id(1), pg_temp.b('old'), pg_temp.l('old')) ? 'garage', true, 'the key is always there');
  perform pg_temp.is(partners.home_tiles(pg_temp.id(6), pg_temp.b('old'), pg_temp.l('old')) -> 'garage', null::jsonb, 'staff don''t set up');
  -- Refused before the business is: approving the business alone can't slip through.
  perform partners.admin_answer_section(pg_temp.id(9), b, 'mechanics', false, 'Send a photo', 'mech-ans-08'); perform pg_temp.is(pg_temp.step('garage', 'mechanics'), 'no', 'refused step');
  perform pg_temp.refused(format('select partners.admin_set_status(%L,%L,''approve'',null,''mech-app-02'')', pg_temp.id(9), b), 'PT409', 'section_refused', 'approve a business with nothing left to do');
  perform partners.set_section(pg_temp.id(2), b, 'mechanics', true, 'mech-set-12'); perform partners.admin_set_status(pg_temp.id(9), b, 'approve', null, 'mech-app-03');
  perform pg_temp.is(pg_temp.states('garage'), 'off on', 'one tap'); perform pg_temp.check_shop('garage', 'mech-chk-02');
  perform pg_temp.is(pg_temp.place('garage'), 'verified mechanic_garage {"partnerGarage": true}', '5: a mechanic'); perform pg_temp.is(pg_temp.step('garage', 'map'), 'done', 'on the map');
  perform partners.set_section(pg_temp.id(2), b, 'auto_parts', true, 'mech-set-13'); perform pg_temp.is(pg_temp.states('garage'), 'checking on', 'parts asked for too'); perform pg_temp.is((select count(*)::int from partners.on_plug_shop where shop_id = pg_temp.l('garage')), 0, 'its stock waits for Roam');
  perform partners.admin_set_status(pg_temp.id(9), b, 'suspend', 'Check', 'mech-app-04'); perform pg_temp.is(split_part(pg_temp.place('garage'), ' ', 1), 'closed', 'suspended: off the map');
  perform partners.admin_set_status(pg_temp.id(9), b, 'reopen', 'Fine', 'mech-app-05'); perform pg_temp.is(split_part(pg_temp.place('garage'), ' ', 1), 'verified', 'back');
end $$;
rollback;
\echo 'partners_mechanics_sections_checks: all passed'
