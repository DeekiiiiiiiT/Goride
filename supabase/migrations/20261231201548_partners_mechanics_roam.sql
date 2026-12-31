-- Roam Plug mechanics, slice 5: something went wrong with an order, and Roam's side of orders.
-- Plan: docs/plans/plug-mechanics.md R44, R47, R49, R50 and §9.3.
-- Roam sees who the customer is only when the customer says something's wrong, and every look is in the log.
-- Undo: put the replaced functions back (parts 3 and 5), then drop the new functions, the column, the indexes and the table.

-- 1. What the customer says went wrong --------------------------------------------------------------
create table partners.job_report (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references partners.job_order (id) on delete cascade,
  reason text not null check (reason in ('charged_more', 'not_done', 'damaged', 'not_safe', 'rude', 'other')),
  -- Theirs, and Roam's own note. Both go when the order's details go.
  words text check (length(words) between 1 and 500),
  note text check (length(note) between 1 and 2000),
  created_at timestamptz not null default now(),
  outcome text check (outcome in ('sorted', 'shop_fault', 'not_shop', 'cant_tell', 'withdrawn')),
  closed_at timestamptz,
  -- Empty when they deleted their account.
  closed_by uuid,
  constraint report_closed_whole check ((outcome is null) = (closed_at is null) and (closed_by is null or closed_at is not null))
);
create unique index job_report_one_open_idx on partners.job_report (order_id) where closed_at is null;
create index job_report_order_idx on partners.job_report (order_id);
create index job_report_open_idx on partners.job_report (created_at, id) where closed_at is null;
create index job_report_closed_idx on partners.job_report (closed_at desc, id desc) where closed_at is not null;
create index job_report_new_idx on partners.job_report (created_at);
alter table partners.job_report enable row level security;
-- Not even the server reads it directly: only the functions below.
revoke all on partners.job_report from public, anon, authenticated, service_role;

-- Roam turned this shop's orders off. Only Roam turns them on again.
alter table partners.location add column orders_off_by_roam boolean not null default false,
  add constraint location_orders_off_by_roam check (not orders_off_by_roam or orders_off_at is not null);

-- Roam's list of orders, newest first, and one by its number.
create index job_order_all_idx on partners.job_order (asked_at desc, id desc);
create index job_order_live_idx on partners.job_order (asked_at desc, id desc) where ended_at is null;
create index job_order_number_idx on partners.job_order (code);
-- Health looks at the last day, and the clean-up at the oldest.
create index job_notice_new_idx on partners.job_notice (created_at);

alter table partners.admin_action drop constraint admin_action_action_check, add constraint admin_action_action_check
  check (action in ('approve', 'suspend', 'reopen', 'link', 'shop_ok', 'shop_no', 'photo_ok', 'photo_no', 'asks_on', 'section_ok', 'section_no', 'orders_on', 'orders_off'));

-- 2. The customer --------------------------------------------------------------------------------
-- From when the car reached the shop until 30 days after the end, and while the shop still has their number.
create function partners.can_report(o partners.job_order) returns boolean language sql stable set search_path = '' as $$
  select o.arrived_at is not null and o.details_erased_at is null and (o.ended_at is null or o.ended_at > now() - interval '30 days');
$$;

-- d: { reason, words }.
create function partners.plug_report_order(p_user uuid, p_order uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; o partners.job_order; v_id uuid;
begin
  v := partners.claim_request(p_user, p_key, 'plug_order_report');
  if v is not null then return v; end if;
  o := partners.lock_order(p_order, null, p_user);
  if exists (select 1 from partners.job_report r where r.order_id = o.id and r.closed_at is null) then perform partners.fail('409', 'already_open', 'Roam is already looking at this order.'); end if;
  if o.arrived_at is null then perform partners.fail('409', 'not_there', 'You can say this once your car is at the shop.'); end if;
  if not partners.can_report(o) then perform partners.fail('409', 'too_late', 'This order ended more than 30 days ago.'); end if;
  if (select count(*) from partners.job_report r where r.order_id = o.id) >= 5 then perform partners.fail('409', 'too_many', 'Roam has looked at this order 5 times already.'); end if;
  if d ->> 'reason' = 'other' and d ->> 'words' is null then perform partners.fail_field('words', 'Say what went wrong'); end if;
  insert into partners.job_report (order_id, reason, words) values (o.id, d ->> 'reason', d ->> 'words') returning id into v_id;
  return partners.finish_request(p_user, p_key, jsonb_build_object('id', o.id, 'report', v_id));
end $$;

-- 3. What else changes -------------------------------------------------------------------------------
-- Forgetting who an order was for takes the words of the complaint too. One still open was withdrawn: they deleted their account.
create or replace function partners.erased_order_photos() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update partners.job_photo p set gone_at = now() where p.order_id = new.id and p.gone_at is null;
  update partners.job_report r set words = null, note = null, outcome = coalesce(r.outcome, 'withdrawn'), closed_at = coalesce(r.closed_at, now()) where r.order_id = new.id;
  return null;
end $$;

create or replace function partners.tell_orderer(p_order uuid, p_kind text, p_once text default null) returns void language plpgsql set search_path = '' as $$
declare o partners.job_order; v_tz text; v_title text; v_words text;
begin
  select * into o from partners.job_order x where x.id = p_order;
  select c.time_zone into v_tz from geo.country c where c.code = o.country;
  -- Their account is gone, or going right now: nobody to tell. Never waits for it, since the deletion may be waiting for this order.
  perform 1 from explorer.profile x where x.user_id = o.user_id for key share skip locked;
  if not found then return; end if;
  v_title := case p_kind when 'yes' then 'The shop said yes' when 'no' then 'The shop can''t do it' when 'offer' then 'The shop has another time' when 'no_answer' then 'The shop didn''t answer' when 'no_reply' then 'The offered time ran out'
    when 'shop_cancelled' then 'The shop cancelled' when 'soon' then 'Your car is due soon' when 'arrived' then 'Your car is at the shop' when 'prices' then 'Your OK is needed' when 'prices_soon' then 'Your OK is needed' when 'ready' then 'Your car is ready'
    when 'closed' then 'Your order was closed' when 'still_there' then 'Is your car still at the shop?' when 'shop_left' then 'Your order has ended' when 'collect' then 'Call the shop about your car'
    when 'new_time_yes' then 'New time agreed' when 'new_time_no' then 'Your time stays the same' when 'no_show' then 'Your order was closed' when 'roam_closed' then 'Roam closed your order' when 'looked' then 'Roam looked at your order' else 'Your order' end;
  v_words := o.shop_name || case p_kind when 'yes' then ': ' || partners.when_text(o.come_at, v_tz)
    when 'no' then ': ' || case o.reason when 'fully_booked' then 'fully booked' when 'no_part' then 'they don''t have the part' when 'cant_do' then 'they can''t do this job' else 'they don''t work on this car' end || '. Try another shop'
    when 'offer' then ' can do ' || partners.when_text(o.offer_at, v_tz)
    when 'no_answer' then '. Try another shop' when 'no_reply' then '. Try another shop'
    when 'shop_cancelled' then ': ' || case o.reason when 'part_didnt_come' then 'the part didn''t come' when 'mechanic_out' then 'the mechanic is out' when 'closed_that_day' then 'they''re closed that day' else 'they can''t do it now' end || '. Try another shop'
    when 'soon' then ', ' || partners.when_text(o.come_at, v_tz) when 'arrived' then '. We''ll tell you when it''s ready'
    when 'prices' then ' sent you prices to check' when 'prices_soon' then ' is waiting for your answer'
    when 'ready' then coalesce(': ' || (select c.money_sign || regexp_replace(to_char(o.bill_jmd, 'FM999,999,999,990.00'), '\.00$', '') from geo.country c where c.code = o.country), '') || '. Pay at the shop'
    when 'no_show' then '. The time passed, so the order was closed' when 'closed' then '. Nothing happened on it for a long time'
    when 'still_there' then '. Tap to say you have it back' when 'shop_left' then ' isn''t on Roam Plug right now. Try another shop' when 'collect' then ' isn''t on Roam Plug right now. Call them and collect your car'
    when 'new_time_yes' then ': ' || partners.when_text(o.come_at, v_tz) when 'new_time_no' then ': ' || partners.when_text(o.come_at, v_tz) when 'looked' then '. Thanks for telling us' else '' end;
  insert into partners.job_notice (order_id, user_id, channel, kind, for_state, title, words, link, once)
    values (o.id, o.user_id, 'plug', p_kind, o.state, v_title, v_words, '/me/orders/' || o.id || case when p_kind in ('prices', 'prices_soon') then '/prices' else '' end, o.id || ':' || p_kind || ':' || coalesce(p_once, clock_timestamp()::text)) on conflict do nothing;
  if found then
    insert into explorer.notification (user_id, title, body, kind, link) values (o.user_id, v_title, v_words, 'orders', '/me/orders/' || o.id || case when p_kind in ('prices', 'prices_soon') then '/prices' else '' end);
  end if;
end $$;

create or replace function partners.tell_garage(p_order uuid, p_kind text, p_once text default null) returns void language plpgsql set search_path = '' as $$
declare o partners.job_order; v_tz text; v_title text; v_words text; v_link text; v_once text;
begin
  select * into o from partners.job_order x where x.id = p_order;
  if o.business_id is null then return; end if;
  v_tz := partners.tz(o.business_id);
  v_title := case p_kind when 'asked' then 'New order' when 'answer_soon' then 'Answer this order now' when 'time_yes' then 'They took your time' when 'time_no' then 'They said no to your time' when 'no_reply' then 'They didn''t answer'
    when 'new_time' then 'A customer wants another time' when 'cancelled' then 'Order cancelled' when 'taken_back' then 'The customer has their car back' when 'prices_yes' then 'They agreed' when 'prices_no' then 'They said no to the prices'
    when 'still_here' then 'Is this car still here?' when 'orders_off' then 'Orders are off' when 'orders_off_roam' then 'Roam turned orders off' when 'roam_closed' then 'Roam closed an order' else 'An order' end;
  v_words := case p_kind when 'orders_off' then o.shop_name || ' missed 3 orders in a row, so orders are off. Turn them on when someone can answer' when 'orders_off_roam' then o.shop_name || ' gets no new orders for now. Orders you already have go on'
    else partners.order_what(o) || case p_kind when 'asked' then ', ' || partners.when_text(o.come_at, v_tz) || '. Answer by ' || to_char(o.answer_by at time zone v_tz, 'FMHH12:MI AM')
      when 'answer_soon' then ', ' || partners.when_text(o.come_at, v_tz) || '. The time to answer ends at ' || to_char(o.answer_by at time zone v_tz, 'FMHH12:MI AM')
      when 'new_time' then ', ' || partners.when_text(o.offer_at, v_tz) || ' instead of ' || partners.when_text(o.come_at, v_tz) when 'still_here' then '. Nothing has happened on order ' || o.code || ' for days' when 'prices_yes' then '. See what they want done'
      when 'time_no' then '. Order ' || o.code when 'no_reply' then '. Order ' || o.code when 'taken_back' then '. Order ' || o.code when 'roam_closed' then '. Order ' || o.code else ', ' || partners.when_text(o.come_at, v_tz) end end;
  v_link := case when p_kind like 'orders\_off%' then '/services?business=' || o.business_id else '/jobs/' || o.id || '?business=' || o.business_id end;
  v_once := o.id || ':' || p_kind || ':' || coalesce(p_once, clock_timestamp()::text);
  insert into partners.job_notice (order_id, user_id, channel, phone_id, kind, for_state, title, words, link, once)
    select o.id, m.user_id, 'phone', p.id, p_kind, o.state, v_title, v_words, v_link, v_once from partners.member m join partners.phone p on p.user_id = m.user_id and p.app_version >= partners.jobs_app() and partners.signed_in(p.user_id, p.session_id)
      where m.business_id = o.business_id and m.status = 'active' and (p_kind not like 'orders\_off%' or m.role = 'owner')
    union all select o.id, m.user_id, 'email', null, p_kind, o.state, v_title, v_words, v_link, v_once from partners.member m
      where m.business_id = o.business_id and m.status = 'active' and (m.role = 'owner' or (m.role = 'manager' and p_kind not like 'orders\_off%'))
    on conflict do nothing;
end $$;

create or replace function partners.take_job_notices(p_max integer) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  update partners.job_notice n set done_at = now() where n.done_at is null and n.tries < 5 and n.next_try_at <= now() and (
    exists (select 1 from partners.job_order o where o.id = n.order_id and case
      when n.kind = 'looked' then false when n.kind like 'orders\_off%' then not exists (select 1 from partners.location l where l.id = o.location_id and not l.orders_on)
      when n.kind in ('prices', 'prices_soon') then not exists (select 1 from partners.job_quote q where q.order_id = o.id and q.state = 'open')
      when n.kind = 'new_time' or (n.kind = 'offer' and o.state = 'accepted') then o.offer_until is null or o.offer_until <= now()
      when n.kind in ('prices_yes', 'prices_no') then not partners.order_is_open(o) else partners.order_state(o) <> n.for_state end)
    or exists (select 1 from partners.hold_ask a where a.id = n.ask_id and (a.status <> 'asked' or a.answer_by <= now()))
    -- They left the shop, or signed out on that phone.
    or (n.channel <> 'plug' and not exists (select 1 from partners.member m where m.user_id = n.user_id and m.status = 'active'
      and m.business_id = coalesce((select o.business_id from partners.job_order o where o.id = n.order_id), (select a.business_id from partners.hold_ask a where a.id = n.ask_id))))
    or (n.channel = 'phone' and not exists (select 1 from partners.phone p where p.id = n.phone_id and p.user_id = n.user_id and partners.signed_in(p.user_id, p.session_id))));
  with t as (select n.id from partners.job_notice n where n.done_at is null and n.tries < 5 and n.next_try_at <= now()
      order by n.next_try_at, n.id limit least(greatest(coalesce(p_max, 25), 1), 100) for update skip locked),
    u as (update partners.job_notice n set tries = n.tries + 1, next_try_at = now() + make_interval(mins => (2 ^ (n.tries + 1))::integer) from t where n.id = t.id returning n.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'channel', u.channel, 'kind', u.kind, 'title', u.title, 'words', u.words, 'link', u.link)
      || case u.channel when 'plug' then jsonb_build_object('userId', u.user_id) when 'phone' then jsonb_build_object('token', p.token, 'replaces', coalesce(u.order_id, u.ask_id))
        else jsonb_build_object('email', w.email, 'business', b.name) end order by u.created_at, u.id), '[]') into v
    from u left join partners.phone p on p.id = u.phone_id left join auth.users w on w.id = u.user_id and u.channel = 'email' left join partners.job_order o on o.id = u.order_id left join partners.business b on b.id = o.business_id;
  return v;
end $$;

-- 30 days after a job, unless Roam is looking at it or did so less than 30 days ago.
create or replace function partners.run_orders() returns void language plpgsql security definer set search_path = '' as $$
declare r record; v_order uuid; v_due integer;
begin
  -- 1. Three in a row without an answer since orders were turned on: they turn themselves off. A yes, a no or another time starts again.
  for r in select distinct o.location_id as id from partners.job_order o join partners.location l on l.id = o.location_id and l.orders_on where o.state = 'asked' and o.answer_by <= now()
      union select o.location_id from partners.job_order o join partners.location l on l.id = o.location_id and l.orders_on where o.state = 'no_answer' and o.ended_at > now() - interval '1 hour' order by 1 loop
    perform 1 from partners.location l where l.id = r.id and l.orders_on for update skip locked;
    continue when not found;
    select (array_agg(x.id order by x.at desc))[1] into v_order from (
      select o.id, coalesce(o.answered_at, o.answer_by) as at, o.answered_at is null as missed from partners.job_order o join partners.location l on l.id = o.location_id
        where o.location_id = r.id and (o.answered_at is not null or o.state = 'no_answer' or (o.state = 'asked' and o.answer_by <= now())) and coalesce(o.answered_at, o.answer_by) > l.orders_since
        order by 2 desc, o.id limit 3) x having count(*) = 3 and bool_and(x.missed);
    if v_order is not null then
      update partners.location set orders_on = false, orders_off_at = now() where id = r.id;
      perform partners.tell_garage(v_order, 'orders_off', '1');
    end if;
  end loop;
  -- 2. No answer, no reply, and new times nobody answered: the old time stands.
  perform partners.end_late_orders();
  for r in select o.id, o.offer_by from partners.job_order o where o.state = 'accepted' and o.offer_until <= now() order by o.id limit 500 for update skip locked loop
    update partners.job_order set offer_at = null, offer_by = null, offer_until = null where id = r.id;
    perform partners.note_order(r.id, 'time_late', 'clock');
    if r.offer_by = 'customer' then perform partners.tell_orderer(r.id, 'new_time_no'); end if;
  end loop;
  -- 3. 10 minutes left to answer.
  for r in select o.id from partners.job_order o where o.state = 'asked' and o.soon_told_at is null and o.answer_by > now() and o.answer_by <= now() + interval '10 minutes' order by o.id limit 500 for update skip locked loop
    update partners.job_order set soon_told_at = now() where id = r.id;
    perform partners.tell_garage(r.id, 'answer_soon', '1');
  end loop;
  -- 4. 2 hours before. And a car that never came, once the shop's next open day is over.
  for r in select o.id from partners.job_order o where o.state = 'accepted' and o.reminded_at is null and o.come_at > now() and o.come_at <= now() + interval '2 hours' order by o.id limit 500 for update skip locked loop
    update partners.job_order set reminded_at = now() where id = r.id;
    perform partners.tell_orderer(r.id, 'soon', '1');
  end loop;
  for r in select o.id from partners.job_order o join partners.location l on l.id = o.location_id where o.state = 'accepted' and o.come_at < now() - interval '6 hours' and partners.no_show_at(l, o.come_at) <= now()
      order by o.id limit 500 for update of o skip locked loop
    perform partners.end_order(r.id, 'no_show', 'clock'); perform partners.tell_orderer(r.id, 'no_show', '1');
  end loop;
  -- 5. Prices nobody answered: after an hour, then at 9 the next morning.
  for r in select q.id, q.order_id, q.reminders from partners.job_quote q join partners.job_order o on o.id = q.order_id where q.state = 'open' and ((q.reminders = 0 and q.sent_at <= now() - interval '1 hour')
      or (q.reminders = 1 and now() >= (((q.sent_at at time zone partners.tz(o.business_id))::date + 1) + interval '9 hours') at time zone partners.tz(o.business_id))) order by q.id limit 500 for update of q skip locked loop
    update partners.job_quote set reminders = r.reminders + 1 where id = r.id;
    perform partners.tell_orderer(r.order_id, 'prices_soon', r.id || ':' || r.reminders);
  end loop;
  -- 6. A car left at a shop: both sides are asked, and after a long silence it closes.
  for r in select o.id, o.state, o.shop_nudges, o.customer_nudges, extract(epoch from now() - o.moved_at) / 86400 as days from partners.job_order o
      where o.state in ('at_shop', 'working', 'ready') and o.moved_at <= now() - interval '2 days' order by o.id limit 1000 for update skip locked loop
    if r.days >= (case r.state when 'ready' then 30 else 60 end) then
      perform partners.end_order(r.id, 'closed_quietly', 'clock'); perform partners.tell_orderer(r.id, 'closed', '1');
      continue;
    end if;
    v_due := case when r.state = 'ready' then (r.days >= 2)::integer + (r.days >= 7)::integer + (r.days >= 21)::integer when r.days >= 3 then 1 + floor((r.days - 3) / 7)::integer else 0 end;
    if v_due > r.shop_nudges then update partners.job_order set shop_nudges = v_due where id = r.id; perform partners.tell_garage(r.id, 'still_here'); end if;
    v_due := case when r.days >= 7 then 1 + floor((r.days - 7) / 14)::integer else 0 end;
    if v_due > r.customer_nudges then update partners.job_order set customer_nudges = v_due where id = r.id; perform partners.tell_orderer(r.id, 'still_there'); end if;
  end loop;
  -- 7. 30 days after a job, who it was for is forgotten. What was done and what it cost stays.
  for r in select o.id from partners.job_order o where o.details_erased_at is null and o.ended_at <= now() - interval '30 days'
      and not exists (select 1 from partners.job_report w where w.order_id = o.id and (w.closed_at is null or w.closed_at > now() - interval '30 days')) order by o.ended_at limit 500 for update skip locked loop
    perform partners.erase_order(r.id);
  end loop;
  delete from partners.job_notice n where n.id in (select x.id from partners.job_notice x where x.created_at < now() - interval '30 days' limit 1000);
end $$;

create or replace function partners.plug_my_orders(p_user uuid, p_order uuid default null, p_after timestamptz default null, p_all boolean default false) returns jsonb language sql stable security definer set search_path = '' as $$
  with mine as (select o as r, o.id, o.asked_at, o.ended_at is null and partners.order_is_open(o) as open from partners.job_order o where o.user_id = p_user and (p_order is null or o.id = p_order) and (p_after is null or o.asked_at < p_after)
      order by (o.ended_at is null and partners.order_is_open(o)) and p_after is null and not p_all desc, o.asked_at desc limit case when p_all then 5000 else 20 end)
  select coalesce(jsonb_agg(partners.order_json(m.r) || jsonb_build_object('open', m.open, 'plate', (m.r).plate, 'savedCar', (m.r).vehicle_id is not null, 'asking', (m.r).customer_nudges > 0 and (m.r).state in ('at_shop', 'working', 'ready'),
      'name', (m.r).customer_name, 'phone', (m.r).customer_phone, 'canReport', partners.can_report(m.r),
      'report', (select jsonb_build_object('reason', r.reason, 'words', r.words, 'at', r.created_at, 'outcome', r.outcome, 'closedAt', r.closed_at) from partners.job_report r where r.order_id = m.id order by r.created_at desc limit 1),
      'shop', jsonb_build_object('name', (m.r).shop_name) || coalesce((select jsonb_build_object('place', l.place_id, 'address', l.address, 'parish', l.parish, 'lat', l.lat, 'lng', l.lng, 'phone', l.phone, 'whatsapp', l.whatsapp, 'photo', partners.front_photo(l.id),
          'onPlug', exists (select 1 from partners.on_plug_garage g where g.shop_id = l.id)) from partners.location l where l.id = (m.r).location_id), '{}'),
      'events', case when p_order is not null then (select coalesce(jsonb_agg(jsonb_build_object('what', e.what, 'who', e.who, 'time', e.time_at, 'at', e.at) order by e.id), '[]') from partners.job_event e where e.order_id = m.id) end)
      || case when p_order is not null then partners.order_lists(m.id, false) else '{}' end
      order by m.open and p_after is null and not p_all desc, m.asked_at desc), '[]') from mine m;
$$;

create or replace function partners.garage_checklist(l partners.location) returns jsonb language sql stable set search_path = '' as $function$
  select jsonb_build_array(
    jsonb_build_object('key', 'business', 'state', case b.status when 'approved' then 'done' when 'waiting' then 'waiting' else 'no' end, 'why', b.status_reason),
    jsonb_build_object('key', 'map', 'state', case
      when not l.on_plug or l.lat is null then 'todo' when l.plug_refused_for = partners.plug_print(l) then 'no'
      when l.place_id is not null and l.plug_checked_for = partners.plug_print(l) then 'done' else 'waiting' end,
      'why', case when l.on_plug and l.lat is not null and l.plug_refused_for = partners.plug_print(l) then l.plug_refused_why end),
    jsonb_build_object('key', 'hours', 'state', case when exists (select 1 from jsonb_each(l.hours) h where jsonb_typeof(h.value) = 'array') then 'done' else 'todo' end, 'why', null),
    jsonb_build_object('key', 'phone', 'state', case when nullif(btrim(l.phone), '') is null then 'todo' else 'done' end, 'why', null),
    jsonb_build_object('key', 'photo', 'state', case when f.id is null then 'todo' when f.plug_answer = 'yes' then 'done' when f.plug_answer = 'no' then 'no' else 'waiting' end, 'why', f.plug_why),
    jsonb_build_object('key', 'mechanics', 'state', case s.x ->> 'state' when 'on' then 'done' when 'checking' then 'waiting' when 'no' then 'no' else 'todo' end, 'why', s.x -> 'why'),
    jsonb_build_object('key', 'services', 'state', case when exists (select 1 from partners.shop_service v join partners.service_kind k on k.code = v.service and k.is_on where v.location_id = l.id and v.is_on) then 'done' else 'todo' end, 'why', null),
    jsonb_build_object('key', 'orders', 'state', case when l.orders_on then 'done' when l.orders_off_at is not null then 'no' else 'todo' end, 'why', case when l.orders_off_at is not null then case when l.orders_off_by_roam then 'Roam turned orders off' else 'Nobody answered 3 orders in a row' end end))
  from partners.business b cross join lateral (select partners.section_states(b.id) -> 'mechanics' as x) s
    left join lateral (select p.* from partners.shop_photo o join partners.photo p on p.id = o.photo_id where o.location_id = l.id) f on true
  where b.id = l.business_id;
$function$;

create or replace function partners.shop_services(p_actor uuid, p_business uuid, p_shop uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l partners.location; v_list jsonb;
begin
  perform partners.read_role(p_actor, p_business);
  select * into l from partners.location x where x.id = p_shop and x.business_id = p_business;
  if l.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  v_list := partners.garage_checklist(l);
  return jsonb_build_object('shopId', l.id,
    'orders', jsonb_build_object('on', l.orders_on, 'offAt', l.orders_off_at, 'byRoam', l.orders_off_by_roam, 'problems', l.takes_problems, 'fee', l.check_fee_jmd, 'feeOff', l.fee_off_if_fixed, 'carsAnHour', l.cars_an_hour,
      'closedDays', (select coalesce(jsonb_agg(d order by d), '[]') from unnest(l.closed_days) d where d >= partners.today(p_business)),
      'today', partners.today(p_business), 'taking', exists (select 1 from partners.on_plug_orders o where o.shop_id = l.id)),
    'checklist', v_list,
    'services', (select coalesce(jsonb_agg(partners.service_json(k, s) order by k.sort), '[]') from partners.service_kind k left join partners.shop_service s on s.location_id = l.id and s.service = k.code where k.is_on and k.can_set_price));
end $$;

create or replace function partners.set_orders(p_actor uuid, p_business uuid, p_shop uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; l partners.location; v_today date := partners.today(p_business); v_days date[]; v_on boolean := (d ->> 'on')::boolean;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'set_orders');
  if v is not null then return v; end if;
  l := partners.need_garage_shop(p_business, p_shop);
  if v_on and l.orders_off_by_roam then perform partners.fail('409', 'held', 'Roam turned orders off for this shop.'); end if;
  if d ? 'closedDays' then
    v_days := array(select distinct x::date from jsonb_array_elements_text(d -> 'closedDays') x where x::date >= v_today order by 1);
    if v_days[cardinality(v_days)] > v_today + 366 then perform partners.fail_field('closedDays', 'Pick days within a year'); end if;
  end if;
  if coalesce((d ->> 'problems')::boolean, l.takes_problems) and coalesce((d ->> 'fee')::numeric, l.check_fee_jmd) is null then perform partners.fail_field('fee', 'Enter the checking fee, or 0'); end if;
  update partners.location x set
    orders_on = coalesce(v_on, x.orders_on), orders_since = case when v_on and not x.orders_on then now() else x.orders_since end, orders_off_at = case when v_on is not null and not x.orders_off_by_roam then null else x.orders_off_at end,
    takes_problems = coalesce((d ->> 'problems')::boolean, x.takes_problems), check_fee_jmd = coalesce((d ->> 'fee')::numeric, x.check_fee_jmd), fee_off_if_fixed = coalesce((d ->> 'feeOff')::boolean, x.fee_off_if_fixed),
    cars_an_hour = coalesce((d ->> 'carsAnHour')::smallint, x.cars_an_hour), closed_days = coalesce(v_days, x.closed_days)
    where x.id = p_shop;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('shopId', p_shop, 'jobsThatDay', (select count(*) from partners.job_order o where o.location_id = p_shop and o.state in ('asked', 'offered', 'accepted') and partners.order_is_open(o)
    and (o.come_at at time zone partners.tz(p_business))::date = any (v_days) and (o.come_at at time zone partners.tz(p_business))::date <> all (l.closed_days))));
end $$;

-- They're told before they delete: their complaint closes with the account.
create or replace function platform.account_deletion_check(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_block record;
  v_order record;
  v_open jsonb;
begin
  if p_user is null then
    raise exception 'user required';
  end if;
  select * into v_block
  from platform.account_deletion_blockers(p_user)
  order by other_people desc
  limit 1;
  if found then
    return jsonb_build_object(
      'canDelete', false,
      'blocker', 'owns_company',
      'company', jsonb_build_object(
        'id', v_block.organization_id,
        'name', v_block.organization_name,
        'otherPeople', v_block.other_people
      )
    );
  end if;
  -- The last owner of an open Roam Plug Partners business hands it over or closes it first.
  select b.id, b.name, (
    select count(*) from partners.member o where o.business_id = b.id and o.status = 'active' and o.user_id <> p_user
  )::integer as other_people into v_block
  from partners.member m
  join partners.business b on b.id = m.business_id and b.status <> 'closed'
  where m.user_id = p_user and m.role = 'owner' and m.status = 'active'
    and not exists (
      select 1 from partners.member o
      where o.business_id = b.id and o.role = 'owner' and o.status = 'active' and o.user_id <> p_user
    )
  order by b.created_at
  limit 1;
  if found then
    return jsonb_build_object(
      'canDelete', false,
      'blocker', 'last_partner_owner',
      'company', jsonb_build_object('id', v_block.id, 'name', v_block.name, 'otherPeople', v_block.other_people)
    );
  end if;
  -- Their car is at a mechanic. They say they have it back first.
  select o.id, o.shop_name into v_order from partners.job_order o where o.user_id = p_user and o.state in ('at_shop', 'working', 'ready') order by o.asked_at limit 1;
  if found then
    return jsonb_build_object('canDelete', false, 'blocker', 'car_at_shop', 'company', null, 'order', jsonb_build_object('id', v_order.id, 'shop', v_order.shop_name));
  end if;
  -- The last Owner of Roam Plug Admin adds another one first.
  if explorer.staff_access(p_user) = 'platform_owner' and not explorer.another_owner(p_user) then
    return jsonb_build_object('canDelete', false, 'blocker', 'last_plug_owner', 'company', null);
  end if;
  select jsonb_build_object('shop', min(o.shop_name), 'count', count(*)) into v_open from partners.job_order o join partners.job_report r on r.order_id = o.id and r.closed_at is null where o.user_id = p_user having count(*) > 0;
  return jsonb_build_object('canDelete', true, 'blocker', null, 'company', null, 'complaint', v_open);
end;
$$
;

-- 4. Roam's side of orders ------------------------------------------------------------------------
-- One order as Roam sees it. Who the customer is, their words and every photo only with a complaint, and until those are erased.
create function partners.roam_order(o partners.job_order, p_full boolean) returns jsonb language sql stable set search_path = '' as $$
  select partners.order_json(o) || jsonb_build_object('acceptedAt', o.accepted_at, 'shop', jsonb_build_object('name', o.shop_name, 'id', o.location_id, 'businessId', o.business_id, 'area', l.parish),
      'events', (select coalesce(jsonb_agg(jsonb_build_object('what', e.what, 'who', e.who, 'time', e.time_at, 'at', e.at) order by e.id), '[]') from partners.job_event e where e.order_id = o.id))
    || case when p_full then partners.order_lists(o.id, false) || jsonb_build_object('customer', jsonb_build_object('name', o.customer_name, 'phone', o.customer_phone, 'plate', o.plate))
      else jsonb_build_object('customer', null, 'problem', case when o.problem_area is not null then jsonb_build_object('area', o.problem_area, 'canDrive', o.can_drive) end,
        'lists', (select coalesce(jsonb_agg(x.q || jsonb_build_object('jobs', (select coalesce(jsonb_agg(j - 'photos'), '[]') from jsonb_array_elements(x.q -> 'jobs') j))), '[]') from jsonb_array_elements(partners.order_lists(o.id, false) -> 'lists') x(q))) end
  from (select 1) one left join partners.location l on l.id = o.location_id;
$$;
create function partners.roam_number(p_code text) returns text language sql immutable set search_path = '' as $$ select 'Order ' || left(p_code, 3) || ' ' || substr(p_code, 4); $$;

-- Someone at Roam opened something with a person's details in it. The same one again within 5 minutes is one look.
create function explorer.note_order_look(p_actor uuid, p_action text, p_target uuid, p_details text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from platform.admin_audit_log x where x.at > now() - interval '5 minutes' and x.product = 'plug' and x.actor_id = p_actor and x.action = p_action and x.target_id = p_target::text) then
    perform explorer.note_plug(p_actor, p_action, 'order', p_target::text, p_details);
  end if;
end $$;

-- How ordering goes. Only numbers by shop: never a customer.
create function explorer.plug_orders(p_actor uuid, p_days integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_roam(p_actor, false);
  return (with a as (select x.location_id, count(*) as sent, count(*) filter (where x.accepted_at is not null) as yes, count(*) filter (where x.state = 'refused') as no, count(*) filter (where partners.order_state(x) = 'no_answer') as missed,
        count(*) filter (where x.state = 'done') as done, count(*) filter (where x.state in ('cancelled', 'shop_cancelled')) as cancelled from partners.job_order x where x.asked_at > now() - make_interval(days => p_days) group by 1)
    select jsonb_build_object('sent', coalesce(sum(a.sent), 0), 'yes', coalesce(sum(a.yes), 0), 'no', coalesce(sum(a.no), 0), 'missed', coalesce(sum(a.missed), 0), 'done', coalesce(sum(a.done), 0), 'cancelled', coalesce(sum(a.cancelled), 0),
      'complaints', (select count(*) from partners.job_report r where r.created_at > now() - make_interval(days => p_days)),
      'shops', (select coalesce(jsonb_agg(jsonb_build_object('id', t.location_id, 'shop', l.name, 'business', b.name, 'businessId', b.id, 'sent', t.sent, 'missed', t.missed) order by t.missed desc, t.sent, t.location_id), '[]')
        from (select * from a where a.missed > 0 and a.location_id is not null order by a.missed desc, a.sent, a.location_id limit 5) t join partners.location l on l.id = t.location_id join partners.business b on b.id = l.business_id),
      'off', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'shop', l.name, 'business', b.name, 'businessId', b.id, 'parish', l.parish, 'offAt', l.orders_off_at, 'byRoam', l.orders_off_by_roam) order by l.orders_off_at, l.id), '[]')
        from partners.location l join partners.business b on b.id = l.business_id and b.status = 'approved' where l.orders_off_at is not null and l.status = 'open')) from a);
end $$;

-- p_show: waiting (sent, offered or coming), at_shop, done, ended (every other ending). Nothing about who ordered.
create function explorer.plug_order_list(p_actor uuid, p_show text, p_code text, p_before_at timestamptz, p_before_id uuid, p_limit integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_next jsonb; v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  perform partners.need_roam(p_actor, false);
  with r as (select o.id, o.asked_at, o as r, row_number() over (order by o.asked_at desc, o.id desc) as n from partners.job_order o
      where (p_code is null or o.code = p_code) and (p_before_id is null or (o.asked_at, o.id) < (p_before_at, p_before_id)) and case p_show
        when 'waiting' then o.ended_at is null and o.arrived_at is null and partners.order_is_open(o) when 'at_shop' then o.ended_at is null and o.arrived_at is not null when 'done' then o.state = 'done'
        when 'ended' then o.state <> 'done' and not partners.order_is_open(o) else true end
      and (p_show not in ('waiting', 'at_shop') or o.ended_at is null)
      order by o.asked_at desc, o.id desc limit v_limit + 1)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'code', (r.r).code, 'state', partners.order_state(r.r), 'shop', (r.r).shop_name, 'car', jsonb_build_object('make', (r.r).car_make, 'model', (r.r).car_model, 'year', (r.r).car_year), 'what', partners.order_what(r.r),
      'kind', case when (r.r).problem_area is null then coalesce((select x.kind from partners.job_line x where x.order_id = r.id and x.quote_id is null order by x.sort limit 1), (r.r).wants[1]) end,
      'bill', (r.r).bill_jmd, 'money', c.money_sign, 'at', r.asked_at) order by r.n) filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('beforeAt', r.asked_at::text, 'beforeId', r.id)) filter (where r.n = v_limit)) -> 0 end into v_rows, v_next from r join geo.country c on c.code = (r.r).country;
  return jsonb_build_object('orders', v_rows, 'next', v_next);
end $$;

create function explorer.plug_order(p_actor uuid, p_order uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare o partners.job_order; v_report uuid; v_full boolean;
begin
  perform partners.need_roam(p_actor, false);
  select * into o from partners.job_order x where x.id = p_order;
  if o.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that order.'); end if;
  select r.id into v_report from partners.job_report r where r.order_id = o.id order by r.created_at desc limit 1;
  v_full := v_report is not null and o.details_erased_at is null;
  if v_full then perform explorer.note_order_look(p_actor, 'order_open', o.id, partners.roam_number(o.code)); end if;
  return partners.roam_order(o, v_full) || jsonb_build_object('complaintId', v_report, 'erased', o.details_erased_at is not null);
end $$;

create function explorer.plug_complaints(p_actor uuid, p_open boolean, p_before_at timestamptz, p_before_id uuid, p_limit integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_next jsonb; v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  perform partners.need_roam(p_actor, false);
  -- Open: the one waiting longest first. Closed: the newest first.
  with r as (select x.*, t.at as sort_at, row_number() over (order by case when p_open then t.at end, case when p_open then x.id end, t.at desc, x.id desc) as n from partners.job_report x cross join lateral (select case when p_open then x.created_at else x.closed_at end as at) t
      where (x.closed_at is null) = p_open and (p_before_id is null or case when p_open then (t.at, x.id) > (p_before_at, p_before_id) else (t.at, x.id) < (p_before_at, p_before_id) end) order by n limit v_limit + 1)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'orderId', o.id, 'code', o.code, 'shop', o.shop_name, 'reason', r.reason, 'at', r.created_at, 'outcome', r.outcome, 'closedAt', r.closed_at) order by r.n) filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('beforeAt', r.sort_at::text, 'beforeId', r.id)) filter (where r.n = v_limit)) -> 0 end into v_rows, v_next from r join partners.job_order o on o.id = r.order_id;
  return jsonb_build_object('complaints', v_rows, 'next', v_next, 'open', (select count(*) from partners.job_report x where x.closed_at is null), 'closed', (select count(*) from partners.job_report x where x.closed_at is not null));
end $$;

create function explorer.plug_complaint(p_actor uuid, p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r partners.job_report; o partners.job_order; v_full boolean;
begin
  perform partners.need_roam(p_actor, false);
  select * into r from partners.job_report x where x.id = p_id;
  if r.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that complaint.'); end if;
  select * into o from partners.job_order x where x.id = r.order_id;
  v_full := o.details_erased_at is null;
  if v_full then perform explorer.note_order_look(p_actor, 'complaint_open', o.id, partners.roam_number(o.code)); end if;
  return jsonb_build_object('id', r.id, 'reason', r.reason, 'words', r.words, 'note', r.note, 'at', r.created_at, 'outcome', r.outcome, 'closedAt', r.closed_at, 'closedBy', case when r.closed_by is not null then partners.person_name(r.closed_by) end, 'erased', not v_full,
    'order', partners.roam_order(o, v_full), 'shop', (select jsonb_build_object('phone', coalesce(l.phone, b.phone), 'ordersOn', l.orders_on, 'byRoam', l.orders_off_by_roam, 'open', l.status = 'open', 'business', b.name, 'businessId', b.id, 'status', b.status)
      from partners.location l join partners.business b on b.id = l.business_id where l.id = o.location_id));
end $$;

-- p_step: note { note }, orders_off, close_order, close { outcome, note }. Only while it's open.
create function explorer.plug_complaint_step(p_actor uuid, p_id uuid, p_step text, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; r partners.job_report; o partners.job_order; l partners.location; v_no text;
begin
  perform partners.need_roam(p_actor, true);
  v := partners.claim_request(p_actor, p_key, 'plug_complaint_' || p_step);
  if v is not null then return v; end if;
  select x.* into o from partners.job_order x join partners.job_report y on y.order_id = x.id where y.id = p_id;
  if o.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that complaint.'); end if;
  o := partners.lock_order(o.id, o.business_id, o.user_id);
  select * into r from partners.job_report x where x.id = p_id for update;
  if r.closed_at is not null then perform partners.fail('409', 'already_closed', case when r.closed_by is null then 'They withdrew it.' else partners.person_name(r.closed_by) || ' closed it already.' end); end if;
  v_no := partners.roam_number(o.code);
  if p_step = 'note' then
    update partners.job_report set note = nullif(btrim(d ->> 'note'), '') where id = r.id;
    perform explorer.note_plug(p_actor, 'complaint_note', 'order', o.id::text, v_no);
  elsif p_step = 'orders_off' then
    select * into l from partners.location x where x.id = o.location_id;
    if l.id is null or l.status <> 'open' then perform partners.fail('409', 'shop_gone', 'This shop is closed.'); end if;
    if l.orders_off_by_roam then perform partners.fail('409', 'already_checked', 'Orders are already off for this shop.'); end if;
    update partners.location set orders_on = false, orders_off_at = now(), orders_off_by_roam = true where id = l.id;
    insert into partners.admin_action (actor_id, action, business_id, reason) values (p_actor, 'orders_off', l.business_id, l.name);
    perform partners.tell_garage(o.id, 'orders_off_roam');
  elsif p_step = 'close_order' then
    if o.state not in ('at_shop', 'working', 'ready') then perform partners.fail('409', 'moved', 'This order has already ended.'); end if;
    perform partners.end_order(o.id, 'closed_quietly', 'roam');
    perform partners.tell_orderer(o.id, 'roam_closed', '1'); perform partners.tell_garage(o.id, 'roam_closed', '1');
    perform explorer.note_plug(p_actor, 'order_closed', 'order', o.id::text, v_no);
  elsif p_step = 'close' then
    update partners.job_report set outcome = d ->> 'outcome', note = case when d ? 'note' then nullif(btrim(d ->> 'note'), '') else note end, closed_at = now(), closed_by = p_actor where id = r.id;
    perform partners.tell_orderer(o.id, 'looked', r.id::text);
    perform explorer.note_plug(p_actor, 'complaint_closed', 'order', o.id::text, v_no || ': ' || case d ->> 'outcome' when 'sorted' then 'Sorted between them' when 'shop_fault' then 'Shop at fault' when 'not_shop' then 'Not the shop''s fault' when 'cant_tell' then 'Can''t tell' else 'Withdrawn' end);
  else perform partners.fail('404', 'not_found', 'We couldn''t find that.');
  end if;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('id', r.id));
end $$;

-- Orders went off after 3 without an answer, or Roam turned them off: Roam turns them on again.
create function explorer.plug_orders_on(p_actor uuid, p_shop uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; l partners.location;
begin
  perform partners.need_roam(p_actor, true);
  v := partners.claim_request(p_actor, p_key, 'plug_orders_on');
  if v is not null then return v; end if;
  select * into l from partners.location x where x.id = p_shop and x.status = 'open' for update;
  if l.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that shop.'); end if;
  if l.orders_on then perform partners.fail('409', 'already_checked', 'Orders are already on for this shop.'); end if;
  if l.orders_off_at is null then perform partners.fail('409', 'already_checked', 'This shop turned orders off itself.'); end if;
  update partners.location set orders_on = true, orders_since = now(), orders_off_at = null, orders_off_by_roam = false where id = p_shop;
  insert into partners.admin_action (actor_id, action, business_id, reason) values (p_actor, 'orders_on', l.business_id, l.name);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('id', p_shop));
end $$;

-- 5. What Roam Plug Admin already had --------------------------------------------------------------

create or replace function explorer.plug_set_section(p_actor uuid, p_name text, p_on boolean, p_reason text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_was boolean;
begin
  perform explorer.need_owner(p_actor);
  v := partners.claim_request(p_actor, p_key, 'plug_set_section');
  if v is not null then return v; end if;
  if p_name not in ('plug.map_it', 'plug.fuel_log', 'plug.garage', 'plug.documents', 'plug.parts', 'plug.go', 'plug.mechanics') then perform partners.fail('404', 'not_found', 'We couldn''t find that section.'); end if;
  if not p_on and nullif(btrim(p_reason), '') is null then perform partners.fail('422', 'reason', 'Say why.'); end if;
  select f.enabled into v_was from public.platform_feature_flags f where f.name = p_name for update;
  if v_was = p_on then perform partners.fail('409', 'already_checked', case when p_on then 'It''s already on.' else 'It''s already off.' end); end if;
  insert into public.platform_feature_flags (name, enabled) values (p_name, p_on) on conflict (name) do update set enabled = excluded.enabled, updated_at = now();
  perform explorer.note_plug(p_actor, case when p_on then 'section_on' else 'section_off' end, 'settings', p_name,
    (select x.label from (values ('plug.map_it', 'Add a place'), ('plug.fuel_log', 'Fuel'), ('plug.garage', 'Vehicle'), ('plug.documents', 'Papers'), ('plug.parts', 'Parts'), ('plug.go', 'Go'), ('plug.mechanics', 'Mechanics')) x (name, label) where x.name = p_name) || case when p_on then '' else ': ' || btrim(p_reason) end);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('name', p_name, 'on', p_on));
end $$;

create or replace function explorer.plug_settings(p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_roam(p_actor, false);
  return jsonb_build_object(
    'sections', (select coalesce(jsonb_agg(jsonb_build_object('name', f.name, 'on', f.enabled, 'since', case when not f.enabled then f.updated_at end) order by f.name), '[]') from public.platform_feature_flags f where f.name in ('plug.map_it', 'plug.fuel_log', 'plug.garage', 'plug.documents', 'plug.parts', 'plug.go', 'plug.mechanics')),
    'contacts', (select coalesce(jsonb_agg(jsonb_build_object('country', c.code, 'name', c.name, 'example', c.phone_example, 'dialCode', c.dial_code, 'whatsapp', x.whatsapp, 'email', x.email) order by c.name), '[]') from geo.country c left join explorer.contact x on x.country = c.code where c.status = 'live'),
    'scans', explorer.health() -> 'scans',
    'app', (select jsonb_build_object('minBuild', s.oldest_build, 'whatsNew', s.news, 'whatsNewBuild', s.news_build) from explorer.app_setting s));
end $$;

create or replace function explorer.plug_log(p_actor uuid, p_who uuid, p_kind text, p_from date, p_to date, p_business uuid, p_before_at timestamp with time zone, p_before_id text, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_rows jsonb; v_next jsonb; v_limit int := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_from timestamptz := p_from::timestamp at time zone 'America/Jamaica'; v_to timestamptz := (p_to + 1)::timestamp at time zone 'America/Jamaica';
  v_acts text[] := case p_kind when 'business' then array['approve', 'suspend', 'reopen', 'section_ok', 'section_no'] when 'shop' then array['shop_ok', 'shop_no', 'asks_on', 'orders_on', 'orders_off'] when 'photo' then array['photo_ok', 'photo_no'] when 'part' then array['link'] end;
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
    'mechanics', (select count(*) from partners.business_section s join partners.business b on b.id = s.business_id and b.status in ('waiting', 'approved') where s.section = 'mechanics' and s.is_on and s.approved_at is null and s.refused_at is null),
    'complaints', (select count(*) from partners.job_report r where r.closed_at is null),
    'shops', (select count(*) from (select 1 from partners.location l join partners.business b on b.id = l.business_id where l.status = 'open' and l.on_plug and l.lat is not null and b.status = 'approved' and exists (select 1 from partners.business_section s where s.business_id = b.id and s.is_on and s.refused_at is null and (b.status = 'waiting' or s.approved_at is not null))
      and l.plug_checked_for is distinct from partners.plug_print(l) and l.plug_refused_for is distinct from partners.plug_print(l) limit 1000) x),
    'photos', partners.admin_photos_to_check(p_actor, null, null, null) -> 'waiting',
    'unlinked', (select count(*) from (select 1 from partners.stock_item i join partners.business b on b.id = i.business_id and b.status <> 'closed' where i.part_master_id is null and i.archived_at is null limit 1000) x),
    'health', (explorer.health() ->> 'problems')::integer);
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
      'garage', case when l.status = 'open' and exists (select 1 from partners.business_section s where s.business_id = b.id and s.section = 'mechanics' and s.is_on) then partners.garage_checklist(l) end,
      'work', case when exists (select 1 from partners.business_section s where s.business_id = b.id and s.section = 'mechanics' and s.is_on) then jsonb_build_object('problems', l.takes_problems, 'fee', l.check_fee_jmd, 'feeOff', l.fee_off_if_fixed, 'carsAnHour', l.cars_an_hour,
        'services', (select coalesce(jsonb_agg(partners.service_json(k, w) order by k.sort), '[]') from partners.shop_service w join partners.service_kind k on k.code = w.service and k.is_on where w.location_id = l.id and w.is_on)) end) order by l.created_at, l.id), '[]') from partners.location l where l.business_id = b.id),
    'stock', partners.stock_summary(b.id)) into v from partners.business b where b.id = p_business;
  if v is null then perform partners.fail('404', 'not_found', 'We couldn''t find that business.'); end if;
  return v;
end $function$;

-- p_section: only businesses asking to do that, new ones too.
drop function partners.admin_businesses(uuid, text, text, text, uuid, integer, text, boolean);
create function partners.admin_businesses(p_actor uuid, p_status text, p_query text, p_after_name text, p_after_id uuid, p_limit integer, p_parish text DEFAULT NULL::text, p_asking boolean DEFAULT false, p_section text DEFAULT NULL::text)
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
    where (p_status is null or b.status = p_status)
      and (p_section is null or (b.status in ('waiting', 'approved') and exists (select 1 from partners.business_section s where s.business_id = b.id and s.section = p_section and s.is_on and s.approved_at is null and s.refused_at is null))) and (not p_asking or (b.status = 'approved' and exists (select 1 from partners.business_section s where s.business_id = b.id and s.is_on and s.approved_at is null and s.refused_at is null))) and (v_q is null or b.name ilike partners.like_words(v_q) or b.parish ilike partners.like_words(v_q)) and (p_parish is null or b.parish = p_parish)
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

-- Orders' emails and phone alerts count too.
create or replace function explorer.health() returns jsonb language sql stable security definer set search_path = '' as $$
  with e as (select min(m.created_at) filter (where m.bad) as since, count(*) filter (where m.bad) as bad, count(*) filter (where m.stuck) as stuck, max(m.created_at) filter (where m.bad) as last_bad, max(m.sent_at) as last_ok
      from (select x.created_at, x.sent_at, x.status = 'failed' or s.stuck as bad, s.stuck from partners.morning_email x cross join lateral (select x.status in ('waiting', 'sending') and x.created_at < now() - interval '30 minutes' as stuck) s where x.created_at > now() - interval '24 hours'
        union all select coalesce(n.gave_up_at, n.sent_at), n.sent_at, n.gave_up_at is not null, false from partners.cleanup_notice n where coalesce(n.gave_up_at, n.sent_at) > now() - interval '24 hours'
        union all select n.created_at, case when n.tries > 0 then n.done_at end, n.done_at is null and n.tries >= 5, false from partners.job_notice n where n.channel = 'email' and n.created_at > now() - interval '24 hours'
        union all select s.done_at, null, true, false from explorer.message_send s join explorer.message x on x.id = s.message_id and x.audience = 'businesses' where s.state = 'failed' and s.done_at > now() - interval '24 hours'
        union all select x.last_ok_at, x.last_ok_at, false, false from explorer.message x where x.audience = 'businesses' and x.last_ok_at > now() - interval '24 hours') m),
  a as (select min(m.at) filter (where m.bad) as since, count(*) filter (where m.bad) as bad, 0::bigint as stuck, max(m.at) filter (where m.bad) as last_bad, max(m.at) filter (where m.ok) as last_ok from (
      select n.created_at as at, n.done_at is null and n.tries >= 5 as bad, n.done_at is not null as ok from partners.ask_notice n where n.created_at > now() - interval '24 hours'
      -- One dropped before it was ever tried says nothing.
      union all select n.created_at, n.done_at is null and n.tries >= 5, n.done_at is not null and n.tries > 0 from partners.job_notice n where n.channel <> 'email' and n.created_at > now() - interval '24 hours'
      union all select p.created_at, p.status = 'failed', p.status = 'sent' from partners.morning_push p where p.created_at > now() - interval '24 hours'
        union all select s.done_at, true, false from explorer.message_send s join explorer.message x on x.id = s.message_id and x.audience = 'people' where s.state = 'failed' and s.done_at > now() - interval '24 hours'
        union all select x.last_ok_at, false, true from explorer.message x where x.audience = 'people' and x.last_ok_at > now() - interval '24 hours') m),
  g as (select 'emails' as what, e.* from e union all select 'alerts', a.* from a),
  s as (select (select count(*) from explorer.paper_read r where r.created_at > now() - interval '24 hours') as used, coalesce((select x.paper_reads_a_day from explorer.app_setting x), 0) as most),
  j as (select p.job, d.last_at, least(d.failing_since, d.call_failing_since) as failing_since, w.at as watched, case when c.jobid is null then 'missing' when w.at < now() - interval '30 minutes' then 'stopped' when d.job is null then 'new' when coalesce(d.failing_since, d.call_failing_since) is not null then 'broken' when d.last_at < now() - p.quiet then 'late' else 'fine' end as state, row_number() over () as n
    from explorer.plug_jobs() p cross join explorer.job_watch w left join explorer.job_seen d on d.job = p.job left join cron.job c on c.jobname = p.job and c.active)
  select x.v || jsonb_build_object('problems', (select count(*) from jsonb_each(x.v - 'jobs') t where t.value ->> 'state' in ('broken', 'full')) + case when (select bool_or(j.state = 'stopped') from j) then 1 else (select count(*) from j where j.state in ('missing', 'broken', 'late')) end)
  from (select (select jsonb_object_agg(g.what, jsonb_build_object('state', case when g.bad = 0 then 'fine' when g.stuck > 0 or g.last_ok is null or g.last_ok < g.last_bad then 'broken' else 'some' end, 'since', case when g.bad > 0 then g.since end, 'count', g.bad)) from g)
    || jsonb_build_object('scans', (select jsonb_build_object('state', case when s.used >= s.most then 'full' when s.used >= s.most * 0.7 then 'near' else 'fine' end, 'used', s.used, 'most', s.most) from s),
      'jobs', (select jsonb_agg(jsonb_build_object('job', j.job, 'state', j.state, 'lastAt', j.last_at, 'since', case j.state when 'broken' then j.failing_since when 'late' then j.last_at when 'stopped' then j.watched end) order by j.n) from j)) as v) x;
$$;

-- 6. Only the server can call these --------------------------------------------------------------
do $$
declare f regprocedure;
begin
  foreach f in array array['partners.can_report(partners.job_order)', 'partners.plug_report_order(uuid, uuid, jsonb, text)', 'partners.roam_order(partners.job_order, boolean)', 'partners.roam_number(text)', 'explorer.note_order_look(uuid, text, uuid, text)',
    'explorer.plug_orders(uuid, integer)', 'explorer.plug_order_list(uuid, text, text, timestamptz, uuid, integer)', 'explorer.plug_order(uuid, uuid)', 'explorer.plug_complaints(uuid, boolean, timestamptz, uuid, integer)', 'explorer.plug_complaint(uuid, uuid)',
    'explorer.plug_complaint_step(uuid, uuid, text, jsonb, text)', 'explorer.plug_orders_on(uuid, uuid, text)', 'partners.admin_businesses(uuid, text, text, text, uuid, integer, text, boolean, text)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  foreach f in array array['partners.plug_report_order(uuid, uuid, jsonb, text)', 'explorer.plug_orders(uuid, integer)', 'explorer.plug_order_list(uuid, text, text, timestamptz, uuid, integer)', 'explorer.plug_order(uuid, uuid)', 'explorer.plug_complaints(uuid, boolean, timestamptz, uuid, integer)',
    'explorer.plug_complaint(uuid, uuid)', 'explorer.plug_complaint_step(uuid, uuid, text, jsonb, text)', 'explorer.plug_orders_on(uuid, uuid, text)', 'partners.admin_businesses(uuid, text, text, text, uuid, integer, text, boolean, text)']::regprocedure[] loop
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';

-- Lists this small are never measured by themselves, and a wrong guess about them made the list of shops 14 times slower.
analyze geo.country; analyze partners.service_kind; analyze partners.business; analyze partners.business_section; analyze partners.location;
