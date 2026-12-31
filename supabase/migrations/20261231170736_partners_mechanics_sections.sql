-- Roam Plug mechanics, slice 1: garages can join. Plan: docs/plans/plug-mechanics.md, R1 to R5 and 7.3.
-- A business does Auto parts, Mechanics or both. "On" is what its owner wants; a section works once Roam approved it.
-- Every function below that existed before is its newest version with only the lines about sections changed.
-- Undo: put the older functions back and turn mechanics rows off. The new columns can stay: nothing older reads them.
set lock_timeout = '5s';

alter table partners.business_section drop constraint business_section_coming_soon;
alter table partners.business_section
  add constraint business_section_coming_soon check (section in ('auto_parts', 'mechanics') or not is_on),
  add column approved_at timestamptz, add column approved_by uuid, add column refused_at timestamptz,
  add column refused_why text check (length(refused_why) <= 200),
  add constraint business_section_one_answer check (approved_at is null or refused_at is null),
  add constraint business_section_no_has_why check ((refused_at is null) = (nullif(btrim(refused_why), '') is null));

-- What Roam approved so far was each business's Auto parts. Mechanics rows stay not approved.
update partners.business_section s set approved_at = coalesce(b.approved_at, b.updated_at), approved_by = b.approved_by
  from partners.business b where b.id = s.business_id and s.section = 'auto_parts' and s.is_on and (b.approved_at is not null or b.status = 'approved');
create index business_section_asking_idx on partners.business_section (business_id) where is_on and approved_at is null and refused_at is null;

alter table partners.admin_action add column section text check (section in ('auto_parts', 'mechanics'));
alter table partners.admin_action drop constraint admin_action_action_check, drop constraint admin_action_has_reason;
alter table partners.admin_action
  add constraint admin_action_action_check check (action in ('approve', 'suspend', 'reopen', 'link', 'shop_ok', 'shop_no', 'photo_ok', 'photo_no', 'asks_on', 'section_ok', 'section_no')),
  add constraint admin_action_has_reason check (action not in ('suspend', 'reopen', 'shop_no', 'photo_no', 'section_no') or nullif(btrim(reason), '') is not null),
  add constraint admin_action_names_section check ((action in ('section_ok', 'section_no')) = (section is not null));

alter table places.place_facility drop constraint place_facility_source_check;
alter table places.place_facility add constraint place_facility_source_check check (source in ('admin', 'import', 'plug_proposal', 'fleet_evidence', 'plug_partners'));

-- On and approved. Whether the business itself is open is asked separately.
create function partners.section_works(p_business uuid, p_section text) returns boolean language sql stable set search_path = '' as $function$
  select exists (select 1 from partners.business_section s where s.business_id = p_business and s.section = p_section and s.is_on and s.approved_at is not null);
$function$;
create function partners.sells_parts(p_business uuid) returns boolean language sql stable set search_path = '' as $function$
  select exists (select 1 from partners.business_section s where s.business_id = p_business and s.section = 'auto_parts' and s.is_on);
$function$;
-- { "mechanics": { "state": "no", "why": "…" } }: off, checking (Roam hasn't answered), no, on.
create function partners.section_states(p_business uuid) returns jsonb language sql stable set search_path = '' as $function$
  select coalesce(jsonb_object_agg(s.section, jsonb_build_object('state', case when not s.is_on then 'off' when s.approved_at is not null then 'on' when s.refused_at is not null then 'no' else 'checking' end,
    'why', case when s.is_on then s.refused_why end)), '{}') from partners.business_section s where s.business_id = p_business and s.section in ('auto_parts', 'mechanics');
$function$;

-- The section is looked up per shop, not joined: joined, the database guesses far too few shops and a search takes 8 times as long.
create or replace view partners.on_plug_shop as
 select l.id as shop_id, l.place_id, p.name, p.operator as business, p.lat, p.lng, l.address, l.parish, l.phone, l.whatsapp, l.hours,
    partners.stock_days(l.business_id, l.id) as days
   from partners.location l
     join partners.business b on b.id = l.business_id and b.status = 'approved'
     join places.place p on p.id = l.place_id and p.status = 'verified' and p.origin_app = 'plug_partners'
  where l.on_plug and l.status = 'open'
    and (select s.approved_at from partners.business_section s where s.business_id = b.id and s.section = 'auto_parts' and s.is_on) is not null
 offset 0;
create view partners.on_plug_garage as
 select l.id as shop_id, l.place_id, l.business_id, p.name, p.operator as business, p.lat, p.lng, l.address, l.parish, l.phone, l.whatsapp, l.hours
   from partners.location l
     join partners.business b on b.id = l.business_id and b.status = 'approved'
     join places.place p on p.id = l.place_id and p.status = 'verified' and p.origin_app = 'plug_partners'
  where l.on_plug and l.status = 'open'
    and (select s.approved_at from partners.business_section s where s.business_id = b.id and s.section = 'mechanics' and s.is_on) is not null
 offset 0;
revoke all on partners.on_plug_garage from public, anon, authenticated, service_role;

-- What keeps a shop from its first order (R3). Services and Orders on are added with slice 2.
create function partners.garage_checklist(l partners.location) returns jsonb language sql stable set search_path = '' as $function$
  select jsonb_build_array(
    jsonb_build_object('key', 'business', 'state', case b.status when 'approved' then 'done' when 'waiting' then 'waiting' else 'no' end, 'why', b.status_reason),
    jsonb_build_object('key', 'map', 'state', case
      when not l.on_plug or l.lat is null then 'todo' when l.plug_refused_for = partners.plug_print(l) then 'no'
      when l.place_id is not null and l.plug_checked_for = partners.plug_print(l) then 'done' else 'waiting' end,
      'why', case when l.on_plug and l.lat is not null and l.plug_refused_for = partners.plug_print(l) then l.plug_refused_why end),
    jsonb_build_object('key', 'hours', 'state', case when exists (select 1 from jsonb_each(l.hours) h where jsonb_typeof(h.value) = 'array') then 'done' else 'todo' end, 'why', null),
    jsonb_build_object('key', 'phone', 'state', case when nullif(btrim(l.phone), '') is null then 'todo' else 'done' end, 'why', null),
    jsonb_build_object('key', 'photo', 'state', case when f.id is null then 'todo' when f.plug_answer = 'yes' then 'done' when f.plug_answer = 'no' then 'no' else 'waiting' end, 'why', f.plug_why),
    jsonb_build_object('key', 'mechanics', 'state', case s.x ->> 'state' when 'on' then 'done' when 'checking' then 'waiting' when 'no' then 'no' else 'todo' end, 'why', s.x -> 'why'))
  from partners.business b cross join lateral (select partners.section_states(b.id) -> 'mechanics' as x) s
    left join lateral (select p.* from partners.shop_photo o join partners.photo p on p.id = o.photo_id where o.location_id = l.id) f on true
  where b.id = l.business_id;
$function$;


create or replace function partners.join_business(p_actor uuid, p_data jsonb, p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb; b uuid; l uuid; d jsonb := p_data -> 'business';
  -- Older apps don't ask: they join parts stores.
  v_do text[] := case when p_data ? 'sections' then array(select jsonb_array_elements_text(p_data -> 'sections')) else array['auto_parts'] end;
begin
  v := partners.claim_request(p_actor, p_key, 'join');
  if v is not null then return v; end if;
  if cardinality(v_do) = 0 or not v_do <@ array['auto_parts', 'mechanics'] then perform partners.fail_field('sections', 'Pick what you do.'); end if;
  perform partners.need_limit('join:' || p_actor, 3, 3600, 'You''ve added a few businesses just now. Try again in an hour.');
  insert into partners.business (name, phone, email, parish, created_by)
    values (btrim(d ->> 'name'), nullif(btrim(d ->> 'phone'), ''), nullif(btrim(d ->> 'email'), ''), d ->> 'parish', p_actor) returning id into b;
  insert into partners.member (business_id, user_id, role, created_by) values (b, p_actor, 'owner', p_actor);
  l := partners.write_shop(p_actor, b, null, p_data -> 'shop');
  insert into partners.business_section (business_id, section, is_on, created_by)
    select b, s, s = any (v_do), p_actor from unnest(array['auto_parts', 'mechanics', 'facilities', 'online_services']) s;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('businessId', b, 'shopId', l));
end $function$;

create or replace function partners.me(p_actor uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'name', partners.person_name(p_actor),
    'roamRole', partners.roam_role(p_actor),
    'businesses', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'status', b.status, 'statusReason', b.status_reason,
        'role', m.role, 'memberId', m.id,
        'sections', (select coalesce(jsonb_object_agg(s.section, s.is_on), '{}') from partners.business_section s where s.business_id = b.id), 'sectionStates', partners.section_states(b.id),
        'place', (select jsonb_build_object('sign', c.money_sign, 'zone', c.time_zone) from geo.country c where c.code = b.country and c.money_sign is not null and c.time_zone is not null),
        'shops', case when b.status = 'closed' then '[]' else (
          select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'parish', l.parish, 'status', l.status) order by l.created_at, l.id), '[]')
          from partners.location l where l.business_id = b.id) end) order by lower(b.name), b.id)
      from partners.member m join partners.business b on b.id = m.business_id
      where m.user_id = p_actor and m.status = 'active'), '[]'));
$function$;


-- The owner turns a section on, asks again, or turns it off. Nothing they set up is lost.
create function partners.set_section(p_actor uuid, p_business uuid, p_section text, p_on boolean, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v jsonb;
begin
  perform 1 from partners.business b where b.id = p_business for update;
  perform partners.need_member(p_actor, p_business, 'owner');
  v := partners.claim_request(p_actor, p_key, 'set_section');
  if v is not null then return v; end if;
  if p_section not in ('auto_parts', 'mechanics') then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  if p_on then
    -- Approved once stays approved. A no is asked again.
    update partners.business_section s set is_on = true, refused_at = null, refused_why = null where s.business_id = p_business and s.section = p_section and (not s.is_on or s.refused_at is not null);
  else
    if not exists (select 1 from partners.business_section s where s.business_id = p_business and s.section <> p_section and s.is_on) then
      perform partners.fail('409', 'last_section', 'Keep at least one on.');
    end if;
    if p_section = 'auto_parts' and (exists (select 1 from partners.hold h where h.business_id = p_business and h.status = 'held' and h.until > now())
        or exists (select 1 from partners.hold_ask a where a.business_id = p_business and a.status = 'asked' and a.answer_by > now())) then
      perform partners.fail('409', 'parts_held', 'A part is held or asked for. Finish that first.');
    end if;
    update partners.business_section s set is_on = false where s.business_id = p_business and s.section = p_section and s.is_on;
  end if;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('businessId', p_business, 'sectionStates', partners.section_states(p_business)));
end $function$;

-- Roam's answer about one section. A waiting business is approved by its own call, which says yes to what it does too.
create function partners.admin_answer_section(p_actor uuid, p_business uuid, p_section text, p_yes boolean, p_reason text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v jsonb; b partners.business; s partners.business_section; v_why text := nullif(btrim(p_reason), '');
begin
  perform partners.need_roam(p_actor, true);
  v := partners.claim_request(p_actor, p_key, 'admin:section');
  if v is not null then return v; end if;
  select * into b from partners.business x where x.id = p_business for update;
  if b.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that business.'); end if;
  if b.status not in ('waiting', 'approved') then perform partners.fail('409', 'not_open', 'This business isn''t open now.'); end if;
  select * into s from partners.business_section x where x.business_id = b.id and x.section = p_section;
  if s.section is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  if not s.is_on then perform partners.fail('409', 'changed', 'They turned this off.'); end if;
  if s.approved_at is not null or (s.refused_at is not null and not p_yes) then perform partners.fail('409', 'already_checked', 'Someone already answered this.'); end if;
  if not p_yes and v_why is null then perform partners.fail('422', 'reason', 'Say why.'); end if;
  update partners.business_section x set approved_at = case when p_yes then now() end, approved_by = case when p_yes then p_actor end, refused_at = case when not p_yes then now() end, refused_why = case when not p_yes then v_why end
    where x.business_id = b.id and x.section = p_section;
  insert into partners.admin_action (actor_id, action, business_id, section, reason) values (p_actor, case when p_yes then 'section_ok' else 'section_no' end, b.id, p_section, case when not p_yes then v_why end);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('businessId', b.id, 'sectionStates', partners.section_states(b.id)));
end $function$;


create or replace function partners.admin_set_status(p_actor uuid, p_business uuid, p_action text, p_reason text, p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb; b partners.business; v_new text;
begin
  perform partners.need_roam(p_actor, true);
  v := partners.claim_request(p_actor, p_key, 'admin:' || p_action);
  if v is not null then return v; end if;
  select * into b from partners.business x where x.id = p_business for update;
  if b.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that business.'); end if;
  if b.cleanup_started_at is not null then perform partners.fail('409', 'deleted', 'This business was deleted.'); end if;
  if p_action in ('suspend', 'reopen') and nullif(btrim(p_reason), '') is null then perform partners.fail('422', 'reason', 'Say why.'); end if;
  v_new := case
    when p_action = 'approve' and b.status = 'waiting' then 'approved'
    when p_action = 'suspend' and b.status in ('waiting', 'approved') then 'suspended'
    -- Back to what it was: a business Roam never approved goes back to waiting.
    when p_action = 'reopen' and b.status in ('suspended', 'closed') then case when b.approved_at is null then 'waiting' else 'approved' end end;
  if v_new is null then
    perform partners.fail('409', 'wrong_status', format('This business is %s now.', case b.status when 'waiting' then 'waiting for its check' else b.status end),
      jsonb_build_object('status', b.status));
  end if;
  if p_action = 'reopen' and not exists (select 1 from partners.member m where m.business_id = b.id and m.role = 'owner' and m.status = 'active') then
    perform partners.fail('409', 'no_owner', 'This business has no owner any more, so it can''t be reopened.');
  end if;
  -- One tap: the business, and what it asked to do.
  if p_action = 'approve' then
    if not exists (select 1 from partners.business_section s where s.business_id = b.id and s.is_on and s.refused_at is null) then
      perform partners.fail('409', 'section_refused', 'You said no to what they do. Approve that first.');
    end if;
    update partners.business_section s set approved_at = now(), approved_by = p_actor where s.business_id = b.id and s.is_on and s.approved_at is null and s.refused_at is null;
  end if;
  update partners.business set status = v_new, status_reason = case when p_action = 'suspend' then btrim(p_reason) end,
    approved_at = case when p_action = 'approve' then now() else approved_at end, approved_by = case when p_action = 'approve' then p_actor else approved_by end,
    closed_at = null, closed_by = null where id = b.id;
  -- Closing again starts a new year, with a new email.
  delete from partners.cleanup_notice n where n.business_id = b.id;
  insert into partners.admin_action (actor_id, action, business_id, reason) values (p_actor, p_action, b.id, nullif(btrim(p_reason), ''));
  return partners.finish_request(p_actor, p_key, jsonb_build_object('businessId', b.id, 'status', v_new));
end $function$;

create or replace function partners.sync_place(p_shop uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare l partners.location; v_show boolean; v_parts boolean; v_garage boolean; v_type text; v_about jsonb;
begin
  select * into l from partners.location x where x.id = p_shop;
  if l.place_id is null then return; end if;
  v_parts := partners.section_works(l.business_id, 'auto_parts'); v_garage := partners.section_works(l.business_id, 'mechanics');
  -- A tyre shop that was on the map already stays one: Mechanic finds it, and so does Air.
  v_type := case when v_garage then (select case p.place_type when 'tyre_shop' then 'tyre_shop' else 'mechanic_garage' end from places.place p where p.id = l.place_id) when v_parts then 'parts_store' end;
  -- An app from before garages reads partnerShop as "has stock".
  v_about := case when v_parts then '{"partnerShop": true}'::jsonb else '{}' end || case when v_garage then '{"partnerGarage": true}'::jsonb else '{}' end;
  v_show := (v_parts or v_garage) and l.on_plug and l.status = 'open' and exists (select 1 from partners.business b where b.id = l.business_id and b.status = 'approved');
  perform set_config('partners.place_write', 'on', true), set_config('app.reason', 'Roam Plug Partners', true);
  update places.place p set address = l.address, parish = l.parish, phone = l.phone, attributes = v_about, place_type = coalesce(v_type, p.place_type),
    status = case when v_show then 'verified' else 'closed' end, updated_at = now()
  where p.id = l.place_id and (p.address, p.parish, p.phone, p.status, p.attributes, p.place_type) is distinct from (l.address, l.parish, l.phone, case when v_show then 'verified' else 'closed' end, v_about, coalesce(v_type, p.place_type));
  -- The map's filters look at kinds and facilities, so a garage that sells parts carries both.
  if v_garage and v_parts then
    insert into places.place_facility (place_id, facility_type, source) values (l.place_id, 'auto_parts', 'plug_partners') on conflict do nothing;
  else
    delete from places.place_facility f where f.place_id = l.place_id and f.facility_type = 'auto_parts' and f.source = 'plug_partners';
  end if;
  perform set_config('partners.place_write', '', true);
end $function$;

create or replace function partners.shop_changed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if tg_table_name = 'business' then
    perform partners.sync_place(l.id) from partners.location l where l.business_id = new.id and l.place_id is not null;
  elsif tg_table_name = 'business_section' then
    perform partners.sync_place(l.id) from partners.location l where l.business_id = new.business_id and l.place_id is not null;
  elsif tg_op = 'DELETE' then perform partners.drop_place(old.place_id);
  else perform partners.sync_place(new.id);
  end if;
  return null;
end $function$;

create trigger business_section_places_follow after update of is_on, approved_at on partners.business_section
  for each row when (old.is_on is distinct from new.is_on or old.approved_at is distinct from new.approved_at) execute function partners.shop_changed();

create or replace function partners.places_near(l partners.location)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('place', p.id, 'name', p.name, 'address', p.address, 'lat', p.lat, 'lng', p.lng, 'metres', round(x.m)) order by x.m, p.id), '[]')
  from places.place p cross join lateral (select public.st_distance(p.geog, public.st_setsrid(public.st_makepoint(l.lng, l.lat), 4326)::public.geography) as m) x
  where l.place_id is null and l.lat is not null and p.place_type in (select k.kind from partners.business_section s join (values ('auto_parts', 'parts_store'), ('mechanics', 'mechanic_garage'), ('mechanics', 'tyre_shop')) k(section, kind) on k.section = s.section
      where s.business_id = l.business_id and s.is_on) and p.status in ('pending', 'learnt', 'verified', 'anomaly') and p.origin_app <> 'plug_partners'
    and public.st_dwithin(p.geog, public.st_setsrid(public.st_makepoint(l.lng, l.lat), 4326)::public.geography, 60)
    and not exists (select 1 from partners.location o where o.place_id = p.id);
$function$;

create or replace function partners.admin_check_shop(p_actor uuid, p_shop uuid, p_answer text, p_place text, p_seen text, p_reason text, p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb; b partners.business; l partners.location; v_place text; v_why text := nullif(btrim(p_reason), '');
begin
  perform partners.need_roam(p_actor, true);
  v := partners.claim_request(p_actor, p_key, 'admin:check_shop');
  if v is not null then return v; end if;
  -- The business first, then the shop: the same order as every other change.
  select x.* into b from partners.business x where x.id = (select o.business_id from partners.location o where o.id = p_shop) for share;
  select * into l from partners.location x where x.id = p_shop for update;
  if l.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that shop.'); end if;
  if b.status <> 'approved' or l.status <> 'open' then perform partners.fail('409', 'not_open', 'This shop isn''t open for business now.'); end if;
  if not partners.section_works(b.id, 'auto_parts') and not partners.section_works(b.id, 'mechanics') then perform partners.fail('409', 'not_open', 'Approve what this business does first.'); end if;
  if l.lat is null or partners.plug_print(l) is distinct from p_seen then perform partners.fail('409', 'changed', 'The shop changed while you looked. Check it again.'); end if;
  if l.plug_checked_for = p_seen or l.plug_refused_for = p_seen then perform partners.fail('409', 'already_checked', 'Someone already checked this shop.'); end if;
  if p_answer = 'no' then
    if v_why is null then perform partners.fail('422', 'reason', 'Say why.'); end if;
    update partners.location set plug_refused_for = p_seen, plug_refused_why = v_why where id = l.id;
  else
    perform set_config('partners.place_write', 'on', true), set_config('app.reason', 'Roam Plug Partners', true);
    v_place := l.place_id;
    if p_answer = 'same' then
      if l.place_id is not null then perform partners.fail('409', 'has_place', 'This shop is on the map already.'); end if;
      select p.id into v_place from places.place p where p.id = p_place for update;
      if v_place is null or not exists (select 1 from jsonb_array_elements(partners.places_near(l)) n where n ->> 'place' = v_place) then
        perform partners.fail('409', 'place_taken', 'That place can''t be used now. Check the shop again.');
      end if;
    end if;
    if v_place is null then
      insert into places.place (place_type, name, operator, lat, lng, status, pin_state, origin_app)
        values (case when partners.section_works(b.id, 'mechanics') then 'mechanic_garage' else 'parts_store' end, l.name, b.name, l.lat, l.lng, 'closed', 'confirmed', 'plug_partners') returning id into v_place;
    end if;
    -- pcode empties so the map works out the parish of the new pin.
    update places.place p set name = l.name, operator = b.name, brand_id = null, lat = l.lat, lng = l.lng, pcode = null, plus_code = null, pin_state = 'confirmed',
      origin_app = 'plug_partners', duplicate_of = null, verified_at = now(), verified_by = p_actor, updated_at = now() where p.id = v_place;
    update partners.location set place_id = v_place, plug_checked_for = p_seen, plug_checked_at = now(), plug_checked_by = p_actor, plug_refused_for = null, plug_refused_why = null where id = l.id;
    perform partners.sync_place(l.id);
  end if;
  insert into partners.admin_action (actor_id, action, business_id, reason) values (p_actor, case when p_answer = 'no' then 'shop_no' else 'shop_ok' end, b.id, case when p_answer = 'no' then v_why end);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('shopId', l.id));
end $function$;

create or replace function partners.admin_shops_to_check(p_actor uuid, p_business uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform partners.need_roam(p_actor, false);
  return (select coalesce(jsonb_agg(x.r order by x.at, x.id), '[]') from (
    select l.id, l.updated_at as at, jsonb_build_object('shopId', l.id, 'name', l.name, 'address', l.address, 'parish', l.parish, 'phone', l.phone, 'lat', l.lat, 'lng', l.lng,
      'businessId', b.id, 'business', b.name, 'garage', exists (select 1 from partners.business_section s where s.business_id = b.id and s.section = 'mechanics' and s.is_on), 'seen', partners.plug_print(l), 'near', partners.places_near(l),
      'showing', (select jsonb_build_object('name', p.name, 'business', p.operator, 'lat', p.lat, 'lng', p.lng) from places.place p where p.id = l.place_id)) as r
    from partners.location l join partners.business b on b.id = l.business_id
    where l.status = 'open' and l.on_plug and l.lat is not null and (b.status = 'approved' or (b.id = p_business and b.status = 'waiting')) and (p_business is null or b.id = p_business)
      and exists (select 1 from partners.business_section s where s.business_id = b.id and s.is_on and s.refused_at is null and (b.status = 'waiting' or s.approved_at is not null))
      and l.plug_checked_for is distinct from partners.plug_print(l) and l.plug_refused_for is distinct from partners.plug_print(l)
    order by l.updated_at, l.id limit 100) x);
end $function$;

create or replace function partners.admin_needs(p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform partners.need_roam(p_actor, false);
  return jsonb_build_object(
    'businesses', (select count(*) from partners.business b where b.status = 'waiting' and exists (select 1 from partners.business_section s where s.business_id = b.id and s.is_on and s.refused_at is null)),
    'sections', (select count(*) from partners.business_section s join partners.business b on b.id = s.business_id and b.status = 'approved' where s.is_on and s.approved_at is null and s.refused_at is null),
    'shops', (select count(*) from (select 1 from partners.location l join partners.business b on b.id = l.business_id where l.status = 'open' and l.on_plug and l.lat is not null and b.status = 'approved' and exists (select 1 from partners.business_section s where s.business_id = b.id and s.is_on and s.refused_at is null and (b.status = 'waiting' or s.approved_at is not null))
      and l.plug_checked_for is distinct from partners.plug_print(l) and l.plug_refused_for is distinct from partners.plug_print(l) limit 1000) x),
    'photos', partners.admin_photos_to_check(p_actor, null, null, null) -> 'waiting',
    'unlinked', (select count(*) from (select 1 from partners.stock_item i join partners.business b on b.id = i.business_id and b.status <> 'closed' where i.part_master_id is null and i.archived_at is null limit 1000) x),
    'health', (explorer.health() ->> 'problems')::integer);
end $function$;

create or replace function partners.plug_json(l partners.location)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('on', l.on_plug, 'asks', jsonb_build_object('on', l.asks_on, 'offAt', l.asks_off_at, 'hours', partners.ask_times(l) is not null), 'whatsapp', l.whatsapp, 'state', x.state, 'why', case when x.state = 'no' then l.plug_refused_why end,
    'shownAs', case when x.state in ('no', 'waiting', 'no_pin') then (select p.name from places.place p where p.id = l.place_id and p.status = 'verified') end)
  from (select case
      when not l.on_plug then 'off'
      when (select b.status from partners.business b where b.id = l.business_id) in ('suspended', 'closed') then 'paused'
      when not exists (select 1 from partners.business_section s where s.business_id = l.business_id and s.is_on and s.refused_at is null) then 'paused'
      when l.lat is null then 'no_pin'
      when l.plug_refused_for = partners.plug_print(l) then 'no'
      when l.place_id is not null and l.plug_checked_for = partners.plug_print(l)
        and (select b.status from partners.business b where b.id = l.business_id) = 'approved'
        and (partners.section_works(l.business_id, 'auto_parts') or partners.section_works(l.business_id, 'mechanics')) then 'showing'
      else 'waiting' end as state) x;
$function$;

create or replace function partners.home_tiles(p_actor uuid, p_business uuid, p_shop uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text; v_garage jsonb;
begin
  v_role := partners.read_role(p_actor, p_business);
  if v_role <> 'staff' and exists (select 1 from partners.business_section s where s.business_id = p_business and s.section = 'mechanics' and s.is_on) then
    select partners.garage_checklist(l) into v_garage from partners.location l where l.id = p_shop and l.business_id = p_business and l.status = 'open';
  end if;
  return partners.stock_summary(p_business, p_shop) || jsonb_build_object('count', partners.running_count(p_business, p_shop), 'holds', partners.hold_totals(p_business, p_shop),
      'late', (select count(*) from partners.late_sale s where s.business_id = p_business and (p_shop is null or s.location_id = p_shop) and s.status = 'waiting'))
    || case when v_role = 'staff' then '{}' else jsonb_build_object('added', (select count(*) from jsonb_array_elements(partners.asks_json(p_business, null)) a where a ->> 'state' = 'added'), 'notice', partners.my_notice(p_actor), 'garage', v_garage) end;
end $function$;

create or replace function partners.prepare_morning_emails()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_day date := partners.today(); b record; v_new integer; v_n integer; v_all integer := 0;
begin
  insert into partners.rate_count (key, window_start, count) values ('morning-emails:prepared', partners.day_start(v_day), 1) on conflict do nothing;
  if not found then return 0; end if;
  delete from partners.phone where seen_at < now() - interval '90 days';
  delete from partners.morning_push where created_at < now() - interval '30 days';
  for b in select x.id from partners.business x where x.status in ('waiting', 'approved') and partners.sells_parts(x.id) order by x.id loop
    begin
      create temp table if not exists morning_list (item_id uuid primary key, state text not null) on commit drop;
      truncate pg_temp.morning_list;
      insert into pg_temp.morning_list select r.item_id, r.state from partners.reorder_rows(b.id, 30, null) r;
      delete from partners.reorder_seen s using partners.stock_item i where i.id = s.stock_item_id and i.business_id = b.id
        and not exists (select 1 from pg_temp.morning_list t where t.item_id = s.stock_item_id);
      select count(*) into v_new from pg_temp.morning_list t left join partners.reorder_seen s on s.stock_item_id = t.item_id
        where s.stock_item_id is null or (t.state = 'out' and s.state <> 'out');
      insert into partners.reorder_seen as s (stock_item_id, state) select t.item_id, t.state from pg_temp.morning_list t
        on conflict (stock_item_id) do update set state = excluded.state, since = case when excluded.state = 'out' then now() else s.since end
        where s.state <> excluded.state;
      if v_new > 0 then
        insert into partners.morning_email (business_id, member_id, day, new_items)
          select b.id, m.id, v_day, v_new from partners.member m where m.business_id = b.id and partners.wants_morning_email(m)
            and not exists (select 1 from partners.morning_email e where e.member_id = m.id and e.status = 'waiting')
          on conflict do nothing;
        get diagnostics v_n = row_count; v_all := v_all + v_n;
        insert into partners.morning_push (member_id, phone_id, day, ends_at)
          select m.id, p.id, v_day, partners.day_start(v_day) + interval '10 hours' from partners.member m join partners.phone p on p.user_id = m.user_id and partners.signed_in(p.user_id, p.session_id)
          where m.business_id = b.id and partners.wants_morning_push(m)
          on conflict do nothing;
      end if;
    exception when others then
      raise warning 'morning email: business % left out (%)', b.id, sqlstate; -- the others still get theirs
    end;
  end loop;
  return v_all;
end $function$;

create or replace function partners.take_morning_emails(p_max integer DEFAULT 25)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_day timestamptz := partners.day_start(partners.today()); e record; v_out jsonb := '[]'; v_used integer; v_held integer := 0; v jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('partners.morning_emails', 0));
  select coalesce((select c.count from partners.rate_count c where c.key = 'morning-emails:sent' and c.window_start = v_day), 0) into v_used;
  for e in select x.* from partners.morning_email x where x.status = 'waiting' and x.next_try_at <= now()
      order by x.next_try_at, x.id limit least(greatest(coalesce(p_max, 25), 1), 100) loop
    if v_used >= 500 then
      update partners.morning_email set next_try_at = v_day + interval '1 day 7 hours' where status = 'waiting' and next_try_at <= now();
      get diagnostics v_held = row_count;
      exit;
    end if;
    select jsonb_build_object('id', e.id, 'businessId', b.id, 'email', u.email, 'role', m.role, 'business', b.name, 'total', q.total, 'new', q.n, 'items', q.items) into v
      from partners.member m join partners.business b on b.id = m.business_id and b.status in ('waiting', 'approved') and partners.sells_parts(b.id)
      join auth.users u on u.id = m.user_id and u.deleted_at is null and nullif(btrim(u.email), '') is not null
      cross join lateral (
        select count(*) as total, count(*) filter (where t.is_new) as n, jsonb_agg(jsonb_build_object('name', t.name, 'brand', t.brand, 'state', t.state,
            'left', t.on_hand, 'shop', case when t.shops > 1 then t.shop end) order by t.n) filter (where t.is_new and t.n <= 10) as items
        from (select r.name, r.brand, r.state, r.on_hand, l.name as shop, s.is_new,
            (select count(*) from partners.location o where o.business_id = b.id and o.status = 'open') as shops,
            row_number() over (order by s.is_new desc, (r.state = 'out') desc, r.days_left nulls last, lower(r.name), r.item_id) as n
          from partners.reorder_rows(b.id, 30, null) r join partners.location l on l.id = r.location_id
          cross join lateral (select exists (select 1 from partners.reorder_seen x where x.stock_item_id = r.item_id and x.since >= partners.day_start(e.day)) as is_new) s) t
      ) q
      where m.id = e.member_id and partners.wants_morning_email(m) and q.n > 0;
    if v is null then
      delete from partners.morning_email where id = e.id; -- left, turned it off, or nothing new is left to buy
    else
      update partners.morning_email set status = 'sending', attempts = attempts + 1 where id = e.id;
      v_used := v_used + 1; v_out := v_out || v;
    end if;
  end loop;
  insert into partners.rate_count as c (key, window_start, count) values ('morning-emails:sent', v_day, v_used)
    on conflict (key, window_start) do update set count = excluded.count;
  return jsonb_build_object('emails', v_out, 'held', v_held);
end $function$;

create or replace function partners.take_morning_pushes()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_day date := partners.today(); g record; v_new integer; v_out jsonb := '[]'; v jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('partners.morning_pushes', 0));
  update partners.morning_push set status = case when attempts >= 3 or ends_at <= now() then 'failed' else 'waiting' end
    where status = 'sending' and taken_at < now() - interval '10 minutes';
  update partners.morning_push set status = 'failed' where status = 'waiting' and ends_at <= now();
  for g in select m.business_id, array_agg(x.id) as ids
      from (select w.id, w.member_id from partners.morning_push w where w.status = 'waiting' and w.next_try_at <= now() order by w.next_try_at, w.id limit 100) x
      join partners.member m on m.id = x.member_id group by m.business_id loop
    select count(*) into v_new from partners.reorder_rows(g.business_id, 30, null) r
      where exists (select 1 from partners.reorder_seen s where s.stock_item_id = r.item_id and s.since >= partners.day_start(v_day));
    with going as (
      update partners.morning_push x set status = 'sending', attempts = x.attempts + 1, taken_at = now()
        from partners.member m join partners.business b on b.id = m.business_id and b.status in ('waiting', 'approved') and partners.sells_parts(b.id)
          join partners.phone p on p.user_id = m.user_id
        where v_new > 0 and x.id = any (g.ids) and m.id = x.member_id and p.id = x.phone_id
          and partners.wants_morning_push(m) and partners.signed_in(p.user_id, p.session_id)
        returning x.id, p.token, b.id as business_id, b.name, m.user_id
    )
    select jsonb_agg(jsonb_build_object('id', go.id, 'token', go.token, 'businessId', go.business_id, 'new', v_new,
        'business', case when (select count(*) from partners.member o join partners.business c on c.id = o.business_id and c.status <> 'closed'
          where o.user_id = go.user_id and o.status = 'active') > 1 then go.name end)) into v from going go;
    v_out := v_out || coalesce(v, '[]');
    -- Left, turned it off, signed out, or nothing new is left to buy.
    delete from partners.morning_push where id = any (g.ids) and status = 'waiting';
  end loop;
  return v_out;
end $function$;

create or replace function partners.admin_business(p_actor uuid, p_business uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb;
begin
  perform partners.need_roam(p_actor, false);
  select jsonb_build_object('id', b.id, 'name', b.name, 'phone', b.phone, 'email', b.email, 'parish', b.parish, 'status', b.status, 'statusReason', b.status_reason,
    'signedUpAt', b.created_at, 'approvedAt', b.approved_at, 'closedAt', b.closed_at, 'cleanup', partners.cleanup_json(b),
    'staff', (select count(*) from partners.member m where m.business_id = b.id and m.status = 'active'),
    'sections', (select coalesce(jsonb_object_agg(s.section, s.is_on), '{}') from partners.business_section s where s.business_id = b.id), 'sectionStates', partners.section_states(b.id),
    'shops', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'address', l.address, 'parish', l.parish, 'phone', l.phone,
      'hours', l.hours, 'lat', l.lat, 'lng', l.lng, 'status', l.status, 'plug', partners.plug_json(l),
      'garage', case when l.status = 'open' and exists (select 1 from partners.business_section s where s.business_id = b.id and s.section = 'mechanics' and s.is_on) then partners.garage_checklist(l) end) order by l.created_at, l.id), '[]') from partners.location l where l.business_id = b.id),
    'stock', partners.stock_summary(b.id)) into v from partners.business b where b.id = p_business;
  if v is null then perform partners.fail('404', 'not_found', 'We couldn''t find that business.'); end if;
  return v;
end $function$;

drop function partners.admin_businesses(uuid, text, text, text, uuid, integer, text);
create or replace function partners.admin_businesses(p_actor uuid, p_status text, p_query text, p_after_name text, p_after_id uuid, p_limit integer, p_parish text DEFAULT NULL::text, p_asking boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_rows jsonb; v_next jsonb; v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100); v_q text := nullif(btrim(p_query), '');
begin
  perform partners.need_roam(p_actor, false);
  with r as (
    select b.*, partners.cleanup_json(b) as cleanup, row_number() over (order by lower(b.name), b.id) as n from partners.business b
    where (p_status is null or b.status = p_status) and (not p_asking or (b.status = 'approved' and exists (select 1 from partners.business_section s where s.business_id = b.id and s.is_on and s.approved_at is null and s.refused_at is null))) and (v_q is null or b.name ilike partners.like_words(v_q) or b.parish ilike partners.like_words(v_q)) and (p_parish is null or b.parish = p_parish)
      and (p_after_id is null or (lower(b.name), b.id) > (lower(p_after_name), p_after_id))
    order by lower(b.name), b.id limit v_limit + 1)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'parish', r.parish, 'status', r.status, 'signedUpAt', r.created_at, 'cleanup', r.cleanup,
      'sections', (select coalesce(jsonb_object_agg(s.section, s.is_on), '{}') from partners.business_section s where s.business_id = r.id), 'sectionStates', partners.section_states(r.id),
      'shops', (select count(*) from partners.location l where l.business_id = r.id and l.status = 'open'),
      'items', (select count(*) from partners.stock_item i where i.business_id = r.id and i.archived_at is null)) order by r.n) filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('afterName', r.name, 'afterId', r.id)) filter (where r.n = v_limit)) -> 0 end
    into v_rows, v_next from r;
  return jsonb_build_object('businesses', v_rows, 'next', v_next, 'counts', (
    select jsonb_build_object('waiting', count(*) filter (where status = 'waiting'), 'approved', count(*) filter (where status = 'approved'),
      'suspended', count(*) filter (where status = 'suspended'), 'closed', count(*) filter (where status = 'closed')) from partners.business));
end $function$;

create or replace function partners.admin_log(p_actor uuid, p_who uuid, p_from date, p_to date, p_after_at timestamp with time zone, p_after_id uuid, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_rows jsonb; v_next jsonb; v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  perform partners.need_roam(p_actor, false);
  with r as (
    select a.*, row_number() over (order by a.created_at desc, a.id desc) as n from partners.admin_action a
    where (p_who is null or a.actor_id = p_who)
      and (p_from is null or a.created_at >= p_from::timestamp at time zone 'America/Jamaica')
      and (p_to is null or a.created_at < (p_to + 1)::timestamp at time zone 'America/Jamaica')
      and (p_after_id is null or (a.created_at, a.id) < (p_after_at, p_after_id))
    order by a.created_at desc, a.id desc limit v_limit + 1)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'at', r.created_at, 'who', partners.person_name(r.actor_id), 'action', r.action, 'reason', r.reason, 'section', r.section,
      'businessId', r.business_id, 'business', (select b.name from partners.business b where b.id = r.business_id),
      'item', (select i.name from partners.stock_item i where i.id = r.stock_item_id),
      'part', (select concat_ws(' ', p.manufacturer, p.name, p.oem_part_number) from public.part_master p where p.id = r.part_master_id)) order by r.n)
      filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('afterAt', r.created_at::text, 'afterId', r.id)) filter (where r.n = v_limit)) -> 0 end
    into v_rows, v_next from r;
  return jsonb_build_object('actions', v_rows, 'next', v_next, 'people', (
    select coalesce(jsonb_agg(jsonb_build_object('userId', q.actor_id, 'name', partners.person_name(q.actor_id))), '[]')
    from (select distinct actor_id from partners.admin_action) q));
end $function$;

create or replace function explorer.plug_log(p_actor uuid, p_who uuid, p_kind text, p_from date, p_to date, p_business uuid, p_before_at timestamp with time zone, p_before_id text, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_rows jsonb; v_next jsonb; v_limit int := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_from timestamptz := p_from::timestamp at time zone 'America/Jamaica'; v_to timestamptz := (p_to + 1)::timestamp at time zone 'America/Jamaica';
  v_acts text[] := case p_kind when 'business' then array['approve', 'suspend', 'reopen', 'section_ok', 'section_no'] when 'shop' then array['shop_ok', 'shop_no', 'asks_on'] when 'photo' then array['photo_ok', 'photo_no'] when 'part' then array['link'] end;
begin
  perform partners.need_roam(p_actor, false);
  with a as (
    select x.created_at as at, 'a' || x.id as id, x.actor_id, x.action, x.reason, x.business_id, x.stock_item_id, x.part_master_id, null::text as target, null::text as kind, x.section from partners.admin_action x
    where (p_kind is null or x.action = any (v_acts)) and (p_who is null or x.actor_id = p_who) and (p_business is null or x.business_id = p_business)
      and (v_from is null or x.created_at >= v_from) and (v_to is null or x.created_at < v_to)
      and (p_before_at is null or x.created_at < p_before_at or (x.created_at = p_before_at and ('a' || x.id) collate "C" < p_before_id collate "C"))
    order by x.created_at desc, ('a' || x.id) collate "C" desc limit v_limit + 1),
  p as (
    select x.at, 'p' || lpad(x.id::text, 19, '0') as id, x.actor_id, x.action, x.details as reason, null::uuid, null::uuid, null::uuid, x.target_id as target, x.kind, null::text from platform.admin_audit_log x
    where x.product = 'plug' and p_business is null and (p_kind is null or x.kind = p_kind) and (p_who is null or x.actor_id = p_who)
      and (v_from is null or x.at >= v_from) and (v_to is null or x.at < v_to)
      and (p_before_at is null or x.at < p_before_at or (x.at = p_before_at and ('p' || lpad(x.id::text, 19, '0')) collate "C" < p_before_id collate "C"))
    order by x.at desc, x.id desc limit v_limit + 1),
  r as (select b.*, row_number() over (order by b.at desc, b.id collate "C" desc) as n from (select * from a union all select * from p) b order by b.at desc, b.id collate "C" desc limit v_limit + 1)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'at', r.at, 'who', partners.person_name(r.actor_id), 'action', r.action, 'reason', r.reason, 'section', r.section,
      'businessId', r.business_id, 'business', (select b.name from partners.business b where b.id = r.business_id),
      'item', (select i.name from partners.stock_item i where i.id = r.stock_item_id),
      'part', (select concat_ws(' ', m.manufacturer, m.name, m.oem_part_number) from public.part_master m where m.id = r.part_master_id),
      'target', case when r.action in ('staff_invite', 'staff_cancel_invite') then (select i.email from explorer.staff_invite i where i.id::text = r.target)
        when r.kind = 'staff' then partners.person_name(r.target::uuid) when r.kind = 'person' and r.target is not null then explorer.plug_name(r.target::uuid) end) order by r.n) filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('beforeAt', r.at::text, 'beforeId', r.id)) filter (where r.n = v_limit)) -> 0 end
    into v_rows, v_next from r;
  return jsonb_build_object('actions', v_rows, 'next', v_next, 'people', (
    select coalesce(jsonb_agg(jsonb_build_object('userId', q.id, 'name', partners.person_name(q.id)) order by lower(partners.person_name(q.id)), q.id), '[]')
    from (select x.actor_id as id from partners.admin_action x where x.actor_id is not null union select x.actor_id from platform.admin_audit_log x where x.product = 'plug' and x.actor_id is not null) q));
end $function$;

create or replace function places.plug_row(v places.public_place)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id', v.id, 'name', v.name, 'type', v.place_type, 'lat', v.lat, 'lng', v.lng, 'address', v.address,
    'area', p.parish, 'country', p.country, 'phone', coalesce(p.phone, v.details ->> 'phone'),
    'shop', coalesce((v.details ->> 'partnerShop')::boolean, false),
    'garage', coalesce((v.details ->> 'partnerGarage')::boolean, false),
    'hours', coalesce((select s.hours from partners.on_plug_shop s where s.place_id = v.id), (select g.hours from partners.on_plug_garage g where g.place_id = v.id), case when jsonb_typeof(v.details -> 'opening') = 'object' then v.details -> 'opening' end),
    'has', to_jsonb(v.facility_types), 'prices', coalesce(v.prices, '{}'::jsonb), 'price_updated_at', v.price_updated_at,
    'plus_code', v.plus_code, 'brand', b.name, 'logo', b.logo_url,
    'at', (select jsonb_build_object('id', h.id, 'name', h.name, 'type', h.place_type) from places.place_link l join places.public_place h on h.id = l.host_id where l.child_id = v.id and l.state = 'confirmed'),
    'here', coalesce((select jsonb_agg(distinct c.place_type) from places.place_link l join places.public_place c on c.id = l.child_id where l.host_id = v.id and l.state = 'confirmed'), '[]'))
  from places.place p left join places.brand b on b.id = p.brand_id and b.slug <> 'independent' where p.id = v.id;
$function$;


do $$
declare f regprocedure;
begin
  foreach f in array array['partners.section_works(uuid, text)', 'partners.sells_parts(uuid)', 'partners.section_states(uuid)', 'partners.garage_checklist(partners.location)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  foreach f in array array['partners.set_section(uuid, uuid, text, boolean, text)', 'partners.admin_answer_section(uuid, uuid, text, boolean, text, text)',
      'partners.admin_businesses(uuid, text, text, text, uuid, integer, text, boolean)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
