-- Roam Plug mechanics, slice 3: orders, from sent to paid.
-- Plan: docs/plans/plug-mechanics.md §5 to §8, rules R13 to R53.
-- Every step locks in the same order: business, shop, order, price list, line. Never a stock row.
-- What each person is told is written down in the same transaction (partners.job_notice) and sent after it, so a failed alert never undoes a step.
-- Undo: unschedule 'partners-orders', drop the triggers this file adds on partners.business, partners.location, partners.hold_ask and explorer.profile,
-- put the replaced functions back (part 9), then drop the new functions and tables.

-- 1. Tables ---------------------------------------------------------------------------------------
create table partners.job_order (
  id uuid primary key default gen_random_uuid(),
  -- Both empty once the business was deleted and only the customer's own record is left.
  business_id uuid,
  location_id uuid,
  code text not null check (code ~ '^[1-9][0-9]{5}$'),
  shop_name text not null check (length(shop_name) between 1 and 120),
  country text not null references geo.country (code),
  -- Empty once that person's account is gone.
  user_id uuid,
  state text not null default 'asked' check (state in ('asked', 'offered', 'accepted', 'at_shop', 'working', 'ready',
    'done', 'refused', 'cancelled', 'shop_cancelled', 'no_answer', 'no_reply', 'no_show', 'shop_left', 'taken_back', 'closed_quietly')),
  -- The car, in words: a car taken off the list later changes nothing here.
  vehicle_id uuid,
  car_make text not null check (length(car_make) between 1 and 60),
  car_model text not null check (length(car_model) between 1 and 60),
  car_year integer check (car_year between 1950 and 2100),
  car_size text not null check (car_size in ('car', 'suv', 'pickup')),
  plate text check (length(plate) <= 20),
  car_key text not null check (car_key <> ''),
  -- Services picked with no price: the price comes after a look.
  wants text[] not null default '{}' check (cardinality(wants) <= 5),
  problem_area text check (length(problem_area) <= 30),
  problem_words text check (length(problem_words) between 5 and 500),
  can_drive boolean,
  come_at timestamptz not null,
  answer_by timestamptz not null,
  -- Another time, offered by one side. While accepted, the old time stands until it's answered.
  offer_at timestamptz,
  offer_by text check (offer_by in ('shop', 'customer')),
  offer_until timestamptz,
  customer_name text check (length(btrim(customer_name)) between 1 and 80),
  customer_phone text check (length(customer_phone) between 5 and 20),
  -- Only with a problem.
  fee_jmd numeric(12, 2) check (fee_jmd between 0 and 9999999.99),
  fee_off_if_fixed boolean not null default false,
  agreed_jmd numeric(12, 2) not null default 0 check (agreed_jmd >= 0),
  bill_jmd numeric(12, 2) check (bill_jmd >= 0),
  paid_how text check (paid_how in ('cash', 'card', 'transfer', 'not_paid', 'not_said')),
  odometer_km integer check (odometer_km between 0 and 5000000),
  reason text check (reason in ('fully_booked', 'no_part', 'cant_do', 'not_this_car', 'part_didnt_come', 'mechanic_out', 'closed_that_day', 'something_else', 'time_no')),
  asked_at timestamptz not null default now(),
  -- The shop's first answer: yes, no or another time.
  answered_at timestamptz,
  accepted_at timestamptz,
  arrived_at timestamptz,
  ready_at timestamptz,
  ended_at timestamptz,
  -- The last time anything happened, for a car left at a shop.
  moved_at timestamptz not null default now(),
  shop_nudges smallint not null default 0,
  customer_nudges smallint not null default 0,
  soon_told_at timestamptz,
  reminded_at timestamptz,
  details_erased_at timestamptz,
  foreign key (location_id, business_id) references partners.location (id, business_id),
  constraint order_shop_whole check ((business_id is null) = (location_id is null)),
  constraint order_ended check ((ended_at is not null) = (state not in ('asked', 'offered', 'accepted', 'at_shop', 'working', 'ready'))),
  constraint order_open_is_whole check (ended_at is not null or (business_id is not null and user_id is not null and details_erased_at is null)),
  constraint order_details check (case when details_erased_at is null then customer_name is not null and customer_phone is not null and user_id is not null
    else customer_name is null and customer_phone is null and plate is null and problem_words is null end),
  -- A car that never reached the shop leaves nothing behind.
  constraint order_never_came check (arrived_at is not null or ended_at is null or details_erased_at is not null),
  constraint order_offer_whole check ((offer_at is null) = (offer_by is null) and (offer_at is null) = (offer_until is null)),
  constraint order_offer_when check (offer_at is null or state in ('offered', 'accepted')),
  constraint order_offered check (state <> 'offered' or offer_by = 'shop'),
  constraint order_accepted check (state not in ('accepted', 'at_shop', 'working', 'ready', 'done', 'taken_back', 'closed_quietly', 'no_show', 'shop_cancelled') or accepted_at is not null),
  constraint order_arrived check ((arrived_at is not null) = (state in ('at_shop', 'working', 'ready', 'done', 'taken_back', 'closed_quietly'))),
  constraint order_problem check ((problem_area is null) = (fee_jmd is null) and (problem_area is null) = (can_drive is null)),
  constraint order_bill check ((bill_jmd is not null) = (ready_at is not null) and (state not in ('ready', 'done') or bill_jmd is not null) and bill_jmd <= agreed_jmd),
  constraint order_paid check ((paid_how is not null) = (state = 'done')),
  constraint order_reason check (case when state = 'refused' then reason in ('fully_booked', 'no_part', 'cant_do', 'not_this_car')
    when state = 'shop_cancelled' then reason in ('part_didnt_come', 'mechanic_out', 'closed_that_day', 'something_else') when state = 'cancelled' then reason is null or reason = 'time_no' else reason is null end)
);
create unique index job_order_code_idx on partners.job_order (business_id, code);
create unique index job_order_one_open_idx on partners.job_order (user_id, location_id, car_key) where state in ('asked', 'offered', 'accepted', 'at_shop', 'working', 'ready');
create index job_order_mine_idx on partners.job_order (user_id, asked_at desc);
create index job_order_board_idx on partners.job_order (business_id, come_at) where state in ('asked', 'offered', 'accepted', 'at_shop', 'working', 'ready');
create index job_order_hour_idx on partners.job_order (location_id, come_at) where state in ('asked', 'accepted');
create index job_order_offer_idx on partners.job_order (location_id, offer_at) where offer_at is not null;
create index job_order_waiting_idx on partners.job_order (answer_by) where state = 'asked';
create index job_order_reply_idx on partners.job_order (offer_until) where offer_at is not null;
create index job_order_coming_idx on partners.job_order (come_at) where state = 'accepted';
create index job_order_there_idx on partners.job_order (moved_at) where state in ('at_shop', 'working', 'ready');
create index job_order_erase_idx on partners.job_order (ended_at) where ended_at is not null and details_erased_at is null;
create index job_order_done_idx on partners.job_order (business_id, ended_at desc, id) where ended_at is not null;
create index job_order_shop_idx on partners.job_order (location_id, asked_at desc);

create table partners.job_quote (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references partners.job_order (id) on delete cascade,
  no smallint not null check (no >= 1),
  state text not null default 'open' check (state in ('open', 'answered', 'taken_back', 'ended')),
  sent_at timestamptz not null default now(),
  sent_by uuid,
  answered_at timestamptz,
  -- Always the customer. Emptied with their account.
  answered_by uuid,
  ended_at timestamptz,
  -- Reminders sent: after an hour, then at 9 the next morning.
  reminders smallint not null default 0,
  unique (order_id, no),
  unique (id, order_id),
  constraint quote_answered check ((answered_at is not null) = (state = 'answered')),
  constraint quote_ended check ((ended_at is not null) = (state in ('taken_back', 'ended')))
);
create unique index job_quote_one_open_idx on partners.job_quote (order_id) where state = 'open';

create table partners.job_line (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references partners.job_order (id) on delete cascade,
  -- Empty: agreed when they ordered, at the shop's set price.
  quote_id uuid,
  sort smallint not null default 0,
  kind text not null references partners.service_kind (code),
  words text not null check (length(btrim(words)) between 3 and 120),
  -- What a set price came with: parts included, bring them, or none. And the shop's own line about it.
  parts text check (parts in ('included', 'bring', 'none')),
  note text check (length(note) <= 80),
  total_jmd numeric(12, 2) not null check (total_jmd between 0 and 9999999.99),
  parts_jmd numeric(12, 2) check (parts_jmd >= 0),
  labour_jmd numeric(12, 2) check (labour_jmd >= 0),
  part_condition text check (part_condition in ('new', 'used', 'rebuilt', 'bring')),
  urgency text check (urgency in ('unsafe', 'soon', 'wait')),
  replaces_line_id uuid references partners.job_line (id) on delete cascade,
  answer text not null default 'waiting' check (answer in ('waiting', 'yes', 'no')),
  done text check (done in ('yes', 'no')),
  not_done_why text check (not_done_why in ('not_needed', 'customer_said', 'no_part', 'no_time')),
  billed_jmd numeric(12, 2) check (billed_jmd >= 0),
  foreign key (quote_id, order_id) references partners.job_quote (id, order_id) on delete cascade,
  constraint line_split check ((parts_jmd is null) = (labour_jmd is null) and (parts_jmd is null or parts_jmd + labour_jmd = total_jmd)),
  constraint line_from_quote check (case when quote_id is null then answer = 'yes' and urgency is null and part_condition is null and replaces_line_id is null and parts_jmd is null else urgency is not null and parts is null end),
  constraint line_done_was_agreed check (done is null or answer = 'yes'),
  constraint line_billed check (case when done = 'yes' then billed_jmd is not null and billed_jmd <= total_jmd else billed_jmd is null end),
  constraint line_not_done_why check ((not_done_why is not null) = (done is not distinct from 'no'))
);
create index job_line_order_idx on partners.job_line (order_id, sort);
create index job_line_quote_idx on partners.job_line (quote_id) where quote_id is not null;
create index job_line_replaces_idx on partners.job_line (replaces_line_id) where replaces_line_id is not null;

-- What happened, in order. Only added to. No personal details.
create table partners.job_event (
  id bigint generated always as identity primary key,
  order_id uuid not null references partners.job_order (id) on delete cascade,
  what text not null check (length(what) <= 40),
  who text not null check (who in ('customer', 'shop', 'roam', 'clock')),
  -- Which member of the shop.
  by_user uuid,
  -- The time offered or taken, when that's what it is about.
  time_at timestamptz,
  at timestamptz not null default clock_timestamp()
);
create index job_event_order_idx on partners.job_event (order_id, id);

-- Who still has to be told, and how. One of each kind for a person, an event and a channel.
create table partners.job_notice (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references partners.job_order (id) on delete cascade,
  ask_id uuid references partners.hold_ask (id) on delete cascade,
  user_id uuid not null,
  channel text not null check (channel in ('plug', 'phone', 'email')),
  phone_id uuid references partners.phone (id) on delete cascade,
  kind text not null check (length(kind) <= 40),
  -- The order's state it is about. Once the order moved on, it isn't sent any more.
  for_state text,
  title text not null,
  words text not null,
  link text not null,
  once text not null,
  tries integer not null default 0,
  next_try_at timestamptz not null default now(),
  -- Sent, or no longer worth sending.
  done_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  constraint notice_about_one check ((order_id is null) <> (ask_id is null)),
  constraint notice_phone check ((channel = 'phone') = (phone_id is not null))
);
create unique index job_notice_once_idx on partners.job_notice (user_id, channel, coalesce(phone_id, '00000000-0000-0000-0000-000000000000'::uuid), once);
create index job_notice_waiting_idx on partners.job_notice (next_try_at) where done_at is null and tries < 5;
create index job_notice_failed_idx on partners.job_notice (created_at) where done_at is null and tries >= 5;
create index job_notice_order_idx on partners.job_notice (order_id);
create index job_notice_ask_idx on partners.job_notice (ask_id) where ask_id is not null;
create index job_notice_phone_idx on partners.job_notice (phone_id) where phone_id is not null;

alter table partners.job_order enable row level security; alter table partners.job_quote enable row level security; alter table partners.job_line enable row level security;
alter table partners.job_event enable row level security; alter table partners.job_notice enable row level security;
-- Not even the server reads them directly: only the functions below.
revoke all on partners.job_order, partners.job_quote, partners.job_line, partners.job_event, partners.job_notice from public, anon, authenticated, service_role;

-- The car's history: every code an order can have, and which money it was paid in when that isn't the person's own.
alter table explorer.service_log drop constraint service_log_jobs_check, add constraint service_log_jobs_check check (cardinality(jobs) <= 40), add column money text check (length(money) between 1 and 6),
  -- Set when it came from an order. Kept as words only: the order has no key back.
  add column order_id uuid;
alter table explorer.notification drop constraint notification_kind_check, add constraint notification_kind_check check (kind in ('service', 'papers', 'reports', 'news', 'holds', 'fuel', 'orders'));
insert into public.platform_feature_flags (name, enabled) values ('plug.mechanics', true) on conflict (name) do nothing;

-- 2. Rules the tables keep ------------------------------------------------------------------------
-- A job's words and price are what they were when it was answered. Only the customer's own answer makes one agreed.
create function partners.keep_line() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.answer <> 'waiting' and (old.order_id, old.quote_id, old.kind, old.words, old.parts, old.note, old.total_jmd, old.parts_jmd, old.labour_jmd, old.part_condition, old.urgency, old.replaces_line_id, old.answer)
      is distinct from (new.order_id, new.quote_id, new.kind, new.words, new.parts, new.note, new.total_jmd, new.parts_jmd, new.labour_jmd, new.part_condition, new.urgency, new.replaces_line_id, new.answer) then
    raise exception 'An answered job never changes' using errcode = '23514';
  end if;
  if old.answer = 'waiting' and new.answer <> 'waiting' and not exists (select 1 from partners.job_quote q join partners.job_order o on o.id = q.order_id where q.id = new.quote_id and q.state = 'answered' and q.answered_by = o.user_id) then
    raise exception 'Only the customer answers a price' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger job_line_stays before update on partners.job_line for each row execute function partners.keep_line();

-- Every job agreed, except one a later yes took the place of, and the checking fee.
create function partners.order_agreed(p_order uuid) returns numeric language sql stable set search_path = '' as $$
  select coalesce((select sum(x.total_jmd) from partners.job_line x where x.order_id = o.id and x.answer = 'yes' and not exists (select 1 from partners.job_line n where n.replaces_line_id = x.id and n.answer = 'yes')), 0) + coalesce(o.fee_jmd, 0)
  from partners.job_order o where o.id = p_order;
$$;
-- Is the checking fee off? Only when a job from a price list was done.
create function partners.order_fee_off(o partners.job_order) returns boolean language sql stable set search_path = '' as $$
  select o.fee_off_if_fixed and exists (select 1 from partners.job_line x where x.order_id = o.id and x.quote_id is not null and x.done = 'yes');
$$;
create function partners.order_bill(o partners.job_order) returns numeric language sql stable set search_path = '' as $$
  select coalesce((select sum(x.billed_jmd) from partners.job_line x where x.order_id = o.id and x.done = 'yes'), 0) + case when partners.order_fee_off(o) then 0 else coalesce(o.fee_jmd, 0) end;
$$;
-- Looked at when the change is kept: what's saved is exactly this sum, whoever saved it.
create function partners.check_order_sum() returns trigger language plpgsql security definer set search_path = '' as $$
declare o partners.job_order;
begin
  select * into o from partners.job_order x where x.id = case when tg_table_name = 'job_order' then (to_jsonb(new) ->> 'id')::uuid else (to_jsonb(coalesce(new, old)) ->> 'order_id')::uuid end;
  if o.id is null then return null; end if;
  if o.agreed_jmd <> partners.order_agreed(o.id) then raise exception 'Order %: agreed is not the sum of its jobs', o.id using errcode = '23514'; end if;
  if o.bill_jmd is not null and (o.bill_jmd <> partners.order_bill(o) or exists (select 1 from partners.job_line x where x.order_id = o.id and x.answer = 'yes' and x.done is null and not exists (select 1 from partners.job_line n where n.replaces_line_id = x.id and n.answer = 'yes'))
      or exists (select 1 from partners.job_line x join partners.job_line n on n.replaces_line_id = x.id and n.answer = 'yes' where x.order_id = o.id and x.done is not null)) then
    raise exception 'Order %: the bill is not the sum of its jobs', o.id using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger job_order_adds_up after insert or update of agreed_jmd, bill_jmd, fee_jmd, fee_off_if_fixed on partners.job_order deferrable initially deferred for each row execute function partners.check_order_sum();
create constraint trigger job_line_adds_up after insert or update or delete on partners.job_line deferrable initially deferred for each row execute function partners.check_order_sum();

-- 3. Small helpers --------------------------------------------------------------------------------
-- "Tue 5 Jan, 9:00 AM", by the shop's own clock.
create function partners.when_text(p_at timestamptz, p_tz text) returns text language sql stable set search_path = '' as $$ select to_char(p_at at time zone p_tz, 'Dy FMDD Mon, FMHH12:MI AM'); $$;

-- How many orders have that hour: asked, offered or accepted, and not over by the clock.
create or replace function partners.hour_taken(p_shop uuid, p_at timestamptz) returns integer language sql stable set search_path = '' as $$
  select (select count(*) from partners.job_order o where o.location_id = p_shop and o.come_at = p_at and (o.state = 'accepted' or (o.state = 'asked' and o.answer_by > now())))::integer
    + (select count(*) from partners.job_order o where o.location_id = p_shop and o.offer_at = p_at and o.offer_until > now())::integer;
$$;

-- True to the second, whether or not the timer has been.
create function partners.order_state(o partners.job_order) returns text language sql stable set search_path = '' as $$
  select case when o.state = 'asked' and o.answer_by <= now() then 'no_answer' when o.state = 'offered' and o.offer_until <= now() then 'no_reply' else o.state end;
$$;
create function partners.order_is_open(o partners.job_order) returns boolean language sql stable set search_path = '' as $$ select partners.order_state(o) in ('asked', 'offered', 'accepted', 'at_shop', 'working', 'ready'); $$;

-- "Oil and filter change and 1 more". Never the customer's own words.
create function partners.order_what(o partners.job_order) returns text language sql stable set search_path = '' as $$
  with n as (select case when o.problem_area is not null then 'Something''s wrong' end as name, 0 as s union all
    select k.name, 1 + x.sort from partners.job_line x join partners.service_kind k on k.code = x.kind where x.order_id = o.id and x.quote_id is null union all
    select k.name, 100 + k.sort from partners.service_kind k where k.code = any (o.wants)),
  l as (select array_agg(n.name order by n.s, n.name) as a from n where n.name is not null)
  select l.a[1] || case when cardinality(l.a) > 1 then ' and ' || cardinality(l.a) - 1 || ' more' else '' end from l;
$$;

-- Until when the other side can answer a new time: 2 hours before it or 24 hours, whichever is first, and never less than 30 minutes.
create function partners.offer_ends(p_first timestamptz) returns timestamptz language sql stable set search_path = '' as $$
  select greatest(least(p_first - interval '2 hours', now() + interval '24 hours'), now() + interval '30 minutes');
$$;

-- When a car that never came is given up on: when the shop closes on its next open day.
create function partners.no_show_at(l partners.location, p_come timestamptz) returns timestamptz language sql stable set search_path = '' as $$
  select coalesce((select min(upper(partners.shop_day(l, (p_come at time zone partners.tz(l.business_id))::date + n))) from generate_series(1, 30) n), p_come + interval '7 days');
$$;

create function partners.note_order(p_order uuid, p_what text, p_who text, p_by uuid default null, p_time timestamptz default null) returns void language sql set search_path = '' as $$
  insert into partners.job_event (order_id, what, who, by_user, time_at) values (p_order, p_what, p_who, p_by, p_time);
$$;

-- 4. Telling people -------------------------------------------------------------------------------
-- The first Partners app that has Jobs. An older one would open a page that isn't there.
create function partners.jobs_app() returns integer language sql immutable set search_path = '' as $$ select 2; $$;

-- The customer: in their Alerts at once, and the phone alert goes out after.
create function partners.tell_orderer(p_order uuid, p_kind text, p_once text default null) returns void language plpgsql set search_path = '' as $$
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
    when 'new_time_yes' then 'New time agreed' when 'new_time_no' then 'Your time stays the same' when 'no_show' then 'Your order was closed' else 'Your order' end;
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
    when 'new_time_yes' then ': ' || partners.when_text(o.come_at, v_tz) when 'new_time_no' then ': ' || partners.when_text(o.come_at, v_tz) else '' end;
  insert into partners.job_notice (order_id, user_id, channel, kind, for_state, title, words, link, once)
    values (o.id, o.user_id, 'plug', p_kind, o.state, v_title, v_words, '/me/orders/' || o.id || case when p_kind in ('prices', 'prices_soon') then '/prices' else '' end, o.id || ':' || p_kind || ':' || coalesce(p_once, clock_timestamp()::text)) on conflict do nothing;
  if found then
    insert into explorer.notification (user_id, title, body, kind, link) values (o.user_id, v_title, v_words, 'orders', '/me/orders/' || o.id || case when p_kind in ('prices', 'prices_soon') then '/prices' else '' end);
  end if;
end $$;

-- The shop: a phone alert to everyone who has the app, and an email to owners and managers. Only the owners when orders turned themselves off.
create function partners.tell_garage(p_order uuid, p_kind text, p_once text default null) returns void language plpgsql set search_path = '' as $$
declare o partners.job_order; v_tz text; v_title text; v_words text; v_link text; v_once text;
begin
  select * into o from partners.job_order x where x.id = p_order;
  if o.business_id is null then return; end if;
  v_tz := partners.tz(o.business_id);
  v_title := case p_kind when 'asked' then 'New order' when 'answer_soon' then 'Answer this order now' when 'time_yes' then 'They took your time' when 'time_no' then 'They said no to your time' when 'no_reply' then 'They didn''t answer'
    when 'new_time' then 'A customer wants another time' when 'cancelled' then 'Order cancelled' when 'taken_back' then 'The customer has their car back' when 'prices_yes' then 'They agreed' when 'prices_no' then 'They said no to the prices'
    when 'still_here' then 'Is this car still here?' when 'orders_off' then 'Orders are off' else 'An order' end;
  v_words := case p_kind when 'orders_off' then o.shop_name || ' missed 3 orders in a row, so orders are off. Turn them on when someone can answer'
    else partners.order_what(o) || case p_kind when 'asked' then ', ' || partners.when_text(o.come_at, v_tz) || '. Answer by ' || to_char(o.answer_by at time zone v_tz, 'FMHH12:MI AM')
      when 'answer_soon' then ', ' || partners.when_text(o.come_at, v_tz) || '. The time to answer ends at ' || to_char(o.answer_by at time zone v_tz, 'FMHH12:MI AM')
      when 'new_time' then ', ' || partners.when_text(o.offer_at, v_tz) || ' instead of ' || partners.when_text(o.come_at, v_tz) when 'still_here' then '. Nothing has happened on order ' || o.code || ' for days' when 'prices_yes' then '. See what they want done'
      when 'time_no' then '. Order ' || o.code when 'no_reply' then '. Order ' || o.code when 'taken_back' then '. Order ' || o.code else ', ' || partners.when_text(o.come_at, v_tz) end end;
  v_link := case p_kind when 'orders_off' then '/services?business=' || o.business_id else '/jobs/' || o.id || '?business=' || o.business_id end;
  v_once := o.id || ':' || p_kind || ':' || coalesce(p_once, clock_timestamp()::text);
  insert into partners.job_notice (order_id, user_id, channel, phone_id, kind, for_state, title, words, link, once)
    select o.id, m.user_id, 'phone', p.id, p_kind, o.state, v_title, v_words, v_link, v_once from partners.member m join partners.phone p on p.user_id = m.user_id and p.app_version >= partners.jobs_app() and partners.signed_in(p.user_id, p.session_id)
      where m.business_id = o.business_id and m.status = 'active' and (p_kind <> 'orders_off' or m.role = 'owner')
    union all select o.id, m.user_id, 'email', null, p_kind, o.state, v_title, v_words, v_link, v_once from partners.member m
      where m.business_id = o.business_id and m.status = 'active' and (m.role = 'owner' or (m.role = 'manager' and p_kind <> 'orders_off'))
    on conflict do nothing;
end $$;

-- Someone asked a shop to hold a part: the phones hear it too, not only the email.
create function partners.ask_reaches_phones() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into partners.job_notice (ask_id, user_id, channel, phone_id, kind, title, words, link, once)
    select new.id, m.user_id, 'phone', p.id, 'hold_asked', 'Can you hold this?', case when new.qty > 1 then new.qty || ' × ' else '' end || (select i.name from partners.stock_item i where i.id = new.stock_item_id)
        || '. Answer by ' || to_char(new.answer_by at time zone partners.tz(new.business_id), 'FMHH12:MI AM'), '/holds?business=' || new.business_id, 'hold:' || new.id
      from partners.member m join partners.phone p on p.user_id = m.user_id and p.app_version >= partners.jobs_app() and partners.signed_in(p.user_id, p.session_id) where m.business_id = new.business_id and m.status = 'active'
    on conflict do nothing;
  return null;
end $$;
create trigger hold_ask_reaches_phones after insert on partners.hold_ask for each row execute function partners.ask_reaches_phones();

-- Wakes the server when something is waiting to be sent. The call goes out only if the change is kept.
create function private.invoke_partners_orders() returns bigint language plpgsql security definer set search_path to 'public', 'extensions', 'net', 'private' as $$
declare secret text; req_id bigint;
begin
  if not exists (select 1 from partners.job_notice n where n.done_at is null and n.tries < 5 and n.next_try_at <= now()) then return null; end if;
  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then raise exception 'fleet_cron_secret missing'; end if;
  select net.http_post(
    url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/partners/jobs/orders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  ) into req_id;
  return req_id;
end $$;
alter function private.invoke_partners_orders() owner to postgres;
revoke all on function private.invoke_partners_orders() from public, anon, authenticated, service_role;
grant execute on function private.invoke_partners_orders() to postgres;

create function partners.send_job_notices() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from fresh) then
    -- A step counts even when nothing can be sent now. The timer tries again.
    begin perform private.invoke_partners_orders();
    exception when others then raise warning 'orders: the server was not woken (%)', sqlstate;
    end;
  end if;
  return null;
end $$;
create trigger job_notice_goes_out after insert on partners.job_notice referencing new table as fresh for each statement execute function partners.send_job_notices();

-- Up to p_max that are due. One that isn't true any more is dropped. Another try after 2, 4, 8 and 16 minutes, then no more.
create function partners.take_job_notices(p_max integer) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  update partners.job_notice n set done_at = now() where n.done_at is null and n.tries < 5 and n.next_try_at <= now() and (
    exists (select 1 from partners.job_order o where o.id = n.order_id and case
      when n.kind = 'orders_off' then not exists (select 1 from partners.location l where l.id = o.location_id and not l.orders_on)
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
-- gone: Google no longer knows this phone.
create function partners.finish_job_notice(p_id uuid, p_gone boolean default false) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_gone then delete from partners.phone p using partners.job_notice n where n.id = p_id and p.id = n.phone_id; return; end if;
  update partners.job_notice set done_at = now() where id = p_id and done_at is null;
end $$;

-- 5. An order's steps -----------------------------------------------------------------------------
-- What the customer paid for, in the car's own history. Once: the order's id is its key.
create function partners.order_to_history(p_order uuid) returns void language plpgsql set search_path = '' as $$
declare o partners.job_order; v_codes text[]; v_name text; v_last numeric; v_km numeric; v_id uuid; v_money text;
begin
  select * into o from partners.job_order x where x.id = p_order;
  if o.vehicle_id is null or o.user_id is null then return; end if;
  -- Waits for a car being taken off right now, then sees that it's gone.
  perform 1 from explorer.user_vehicle v where v.id = o.vehicle_id and v.user_id = o.user_id and v.removed_at is null for key share;
  if not found then return; end if;
  select array_agg(distinct c.code order by c.code) into v_codes from partners.job_line x join partners.service_kind k on k.code = x.kind cross join lateral unnest(k.log_codes) c(code) where x.order_id = o.id and x.done = 'yes';
  select left(string_agg(distinct x.words, ', '), 60) into v_name from partners.job_line x join partners.service_kind k on k.code = x.kind where x.order_id = o.id and x.done = 'yes' and 'other' = any (k.log_codes);
  -- Only looked at, and paid for: that's a check.
  if v_codes is null then
    if o.fee_jmd is null then return; end if;
    v_codes := '{inspection_diagnostic_fee}';
  end if;
  select r.reading into v_last from explorer.odometer_reading r where r.vehicle_id = o.vehicle_id order by r.recorded_at desc, r.id limit 1;
  v_km := case when o.odometer_km >= coalesce(v_last, 0) and o.odometer_km <= coalesce(v_last, o.odometer_km) + 100000 then o.odometer_km end;
  select c.money_sign into v_money from geo.country c where c.code = o.country and c.currency is distinct from (select h.currency from explorer.profile p join geo.country h on h.code = coalesce(p.country, o.country) where p.user_id = o.user_id);
  insert into explorer.service_log (user_id, vehicle_id, op_code, jobs, name, odometer, done_on, done_by, shop, cost, money, sent_key, order_id)
    values (o.user_id, o.vehicle_id, v_codes[1], v_codes, v_name, v_km, (o.ended_at at time zone (select c.time_zone from geo.country c where c.code = o.country))::date, 'shop', left(o.shop_name, 80), o.bill_jmd, v_money, o.id, o.id)
    on conflict (user_id, sent_key) where sent_key is not null do nothing returning id into v_id;
  if v_id is not null and v_km is not null then
    insert into explorer.odometer_reading (user_id, vehicle_id, reading, source, reference_id, recorded_at) values (o.user_id, o.vehicle_id, v_km, 'service', v_id, now());
  end if;
end $$;

-- Every ending goes through here: the list still open ends with it, and a car that never came leaves no name, phone, plate or words.
create function partners.end_order(p_order uuid, p_state text, p_who text, p_by uuid default null, p_reason text default null, p_paid text default null, p_at timestamptz default null) returns void language plpgsql set search_path = '' as $$
declare v_at timestamptz := coalesce(p_at, clock_timestamp());
begin
  update partners.job_quote q set state = 'ended', ended_at = v_at where q.order_id = p_order and q.state = 'open';
  update partners.job_order o set state = p_state, ended_at = v_at, moved_at = v_at, reason = p_reason, paid_how = p_paid, offer_at = null, offer_by = null, offer_until = null,
    answered_at = case when p_state = 'refused' then v_at else o.answered_at end,
    details_erased_at = case when o.arrived_at is null then v_at end, customer_name = case when o.arrived_at is not null then o.customer_name end, customer_phone = case when o.arrived_at is not null then o.customer_phone end,
    plate = case when o.arrived_at is not null then o.plate end, problem_words = case when o.arrived_at is not null then o.problem_words end, car_key = case when o.arrived_at is not null then o.car_key else 'gone:' || o.id end
    where o.id = p_order;
  perform partners.note_order(p_order, p_state, p_who, p_by);
  if p_state = 'done' then perform partners.order_to_history(p_order); end if;
end $$;

create function partners.erase_order(p_order uuid) returns void language sql set search_path = '' as $$
  update partners.job_order o set details_erased_at = now(), customer_name = null, customer_phone = null, plate = null, problem_words = null, car_key = 'gone:' || o.id where o.id = p_order and o.ended_at is not null and o.details_erased_at is null;
$$;

-- Orders the clock already ended. This writes it down and tells people.
create function partners.end_late_orders(p_user uuid default null, p_shop uuid default null) returns integer language plpgsql set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in select o.id, o.state, o.answer_by, o.offer_until from partners.job_order o where ((o.state = 'asked' and o.answer_by <= now()) or (o.state = 'offered' and o.offer_until <= now()))
      and (p_user is null or o.user_id = p_user) and (p_shop is null or o.location_id = p_shop) order by o.id limit 500 for update skip locked loop
    perform partners.end_order(r.id, case r.state when 'asked' then 'no_answer' else 'no_reply' end, 'clock', null, null, null, case r.state when 'asked' then r.answer_by else r.offer_until end);
    if r.state = 'asked' then perform partners.tell_orderer(r.id, 'no_answer', '1'); else perform partners.tell_orderer(r.id, 'no_reply', '1'); perform partners.tell_garage(r.id, 'no_reply', '1'); end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Someone was first. Says who, and what it is now.
create function partners.order_moved(o partners.job_order) returns void language plpgsql set search_path = '' as $$
declare v_state text := partners.order_state(o); e partners.job_event; v_who text;
begin
  select * into e from partners.job_event x where x.order_id = o.id order by x.id desc limit 1;
  v_who := case when e.who = 'shop' then partners.person_name(e.by_user) when e.who = 'customer' then 'The customer' when e.who = 'roam' then 'Roam' end;
  perform partners.fail('409', 'moved', case v_state when 'no_answer' then 'The time to answer is up. The customer was told.' when 'no_reply' then 'The customer didn''t answer in time.' when 'cancelled' then 'The customer cancelled.' when 'shop_left' then 'This order has ended.'
    when 'taken_back' then 'The customer has their car back.' else coalesce(v_who, 'Someone') || case e.what when 'yes' then ' already said yes.' when 'refused' then ' already said no.' when 'offer' then ' already offered another time.' when 'at_shop' then ' already checked the car in.'
    when 'working' then ' already started.' when 'ready' then ' already marked it ready.' when 'done' then ' already finished it.' when 'shop_cancelled' then ' already cancelled it.' when 'no_show' then ' already marked that they didn''t come.' else ' changed this order just now.' end end, jsonb_build_object('state', v_state));
end $$;

-- The order, with its business and shop locked before it.
create function partners.lock_order(p_order uuid, p_business uuid, p_user uuid) returns partners.job_order language plpgsql set search_path = '' as $$
declare o partners.job_order;
begin
  select * into o from partners.job_order x where x.id = p_order and case when p_business is not null then x.business_id = p_business else x.user_id = p_user end;
  if o.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  if o.location_id is not null then
    perform 1 from partners.business b where b.id = o.business_id for share;
    perform 1 from partners.location l where l.id = o.location_id for update;
  end if;
  select * into o from partners.job_order x where x.id = p_order for update;
  return o;
end $$;

-- A new time, offered by either side. The other side's yes is still needed.
create function partners.offer_time(o partners.job_order, p_at timestamptz, p_by text, p_over boolean) returns void language plpgsql set search_path = '' as $$
declare l partners.location; h record;
begin
  select * into l from partners.location x where x.id = o.location_id;
  if o.state = 'accepted' and o.come_at <= now() + interval '1 hour' then perform partners.fail('409', 'too_late', 'It''s less than an hour away. Call them.'); end if;
  if o.offer_at is not null and o.offer_until > now() then perform partners.fail('409', 'offer_open', 'There''s already a new time waiting for an answer.'); end if;
  if p_at = o.come_at then perform partners.fail_field('at', 'Pick another time'); end if;
  select * into h from partners.order_hours(l, (p_at at time zone partners.tz(l.business_id))::date, now() + interval '1 hour') x where x.at = p_at;
  if h.at is null then perform partners.fail('409', 'time_gone', 'That time can''t be used. Pick another.'); end if;
  if not h.free and not (p_by = 'shop' and p_over) then perform partners.fail('409', case p_by when 'shop' then 'hour_full' else 'time_gone' end, case p_by when 'shop' then 'That hour is full.' else 'That time was just taken. Pick another.' end); end if;
  update partners.job_order x set state = case x.state when 'asked' then 'offered' else x.state end, offer_at = p_at, offer_by = p_by, answered_at = coalesce(x.answered_at, clock_timestamp()), moved_at = clock_timestamp(),
    offer_until = partners.offer_ends(case when x.state = 'accepted' then least(x.come_at, p_at) else p_at end) where x.id = o.id;
end $$;
-- The answer to it.
create function partners.answer_time(o partners.job_order, p_yes boolean) returns void language sql set search_path = '' as $$
  update partners.job_order x set state = case when p_yes then 'accepted' else x.state end, come_at = case when p_yes then x.offer_at else x.come_at end, accepted_at = case when p_yes then coalesce(x.accepted_at, clock_timestamp()) else x.accepted_at end,
    -- Only just agreed: this is the reminder too.
    reminded_at = case when p_yes then case when x.offer_at <= now() + interval '2 hours' then now() end else x.reminded_at end,
    offer_at = null, offer_by = null, offer_until = null, moved_at = clock_timestamp() where x.id = o.id;
$$;

-- 6. The customer ---------------------------------------------------------------------------------
-- d: { place, services: [{ service, price }], size, car: { vehicleId } or { make, model, year, plate }, at, name, phone, problem: { area, words, canDrive }, fee }.
create function partners.plug_place_order(p_user uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; l partners.location; b partners.business; s record; x partners.shop_service; v_size text := d ->> 'size'; v_new jsonb := '{}'; v_changed boolean := false; v_gone jsonb := '[]'; v_phone text; v_by timestamptz; v_at timestamptz := (d ->> 'at')::timestamptz; h record;
  v_id uuid; v_code text; v_problem jsonb := nullif(d -> 'problem', 'null'); v_vehicle uuid := (d -> 'car' ->> 'vehicleId')::uuid; v_make text; v_model text; v_year integer; v_plate text; v_key text; v_n integer := 0; v_agreed numeric := 0; v_wants text[] := '{}';
begin
  -- One order at a time for one person, so the limits hold.
  perform pg_advisory_xact_lock(hashtextextended('job_order:' || p_user, 0));
  v := partners.claim_request(p_user, p_key, 'plug_place_order');
  if v is not null then return v; end if;
  select y.* into b from partners.business y join partners.location z on z.business_id = y.id where z.place_id = d ->> 'place' for share of y;
  -- The shop is locked, so two people can't take the last place in an hour.
  select * into l from partners.location y where y.place_id = d ->> 'place' for update;
  if l.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that shop.'); end if;
  if exists (select 1 from partners.member m where m.business_id = b.id and m.user_id = p_user and m.status = 'active') then perform partners.fail('409', 'own_business', 'This is your own business.'); end if;
  if not exists (select 1 from partners.on_plug_orders o where o.shop_id = l.id) or (v_problem is not null and not l.takes_problems) then perform partners.fail('409', 'not_taking', 'This shop isn''t taking orders now. Call them.'); end if;
  -- What it costs now, for a car this big.
  for s in select y ->> 'service' as code, (y ->> 'price')::numeric as price from jsonb_array_elements(coalesce(d -> 'services', '[]')) y loop
    select z.* into x from partners.shop_service z join partners.service_kind k on k.code = z.service and k.is_on where z.location_id = l.id and z.service = s.code and z.is_on;
    if x.service is null or (x.mode = 'set' and partners.size_price(x, v_size) is null) then v_gone := v_gone || to_jsonb(s.code); continue; end if;
    v_new := v_new || jsonb_build_object(s.code, case when x.mode = 'set' then partners.size_price(x, v_size) end);
    v_changed := v_changed or s.price is distinct from case when x.mode = 'set' then partners.size_price(x, v_size) end;
  end loop;
  if v_gone <> '[]' then perform partners.fail('409', 'service_gone', 'The shop no longer does this for a car this big.', jsonb_build_object('services', v_gone)); end if;
  v_changed := v_changed or (v_problem is not null and (d ->> 'fee')::numeric is distinct from l.check_fee_jmd);
  if v_changed then perform partners.fail('409', 'price_changed', 'The price just changed.', jsonb_build_object('prices', v_new, 'fee', case when v_problem is not null then l.check_fee_jmd end)); end if;
  if not exists (select 1 from explorer.profile y where y.user_id = p_user) then perform partners.fail('404', 'no_account', 'Please sign in again.'); end if;
  -- A visitor's own number counts too, when it's typed with its country code.
  v_phone := coalesce(partners.local_phone(b.country, d ->> 'phone'), case when btrim(d ->> 'phone') like '+%' and regexp_replace(d ->> 'phone', '\D', '', 'g') ~ '^[1-9][0-9]{7,14}$' then '+' || regexp_replace(d ->> 'phone', '\D', '', 'g') end);
  if v_phone is null then perform partners.fail_field('phone', format('Enter a number like %s', (select c.phone_example from geo.country c where c.code = b.country))); end if;
  -- The car: their own as its papers say, or as they typed it.
  if v_vehicle is not null then
    select coalesce(u.make, c.make), coalesce(u.model, c.model), u.year, u.plate into v_make, v_model, v_year, v_plate from explorer.user_vehicle u left join public.vehicle_catalog c on c.id = u.catalog_variant_id where u.id = v_vehicle and u.user_id = p_user and u.removed_at is null;
    if v_make is null or v_model is null then perform partners.fail('409', 'car_gone', 'Pick the car again.'); end if;
  else
    v_make := btrim(d -> 'car' ->> 'make'); v_model := btrim(d -> 'car' ->> 'model'); v_year := (d -> 'car' ->> 'year')::integer; v_plate := nullif(upper(regexp_replace(btrim(coalesce(d -> 'car' ->> 'plate', '')), '\s+', ' ', 'g')), '');
  end if;
  v_key := coalesce('p:' || nullif(regexp_replace(upper(coalesce(v_plate, '')), '[^A-Z0-9]', '', 'g'), ''), 'v:' || v_vehicle, 'm:' || lower(concat_ws('|', v_make, v_model, v_year)));
  perform partners.end_late_orders(p_user);
  select o.id into v_id from partners.job_order o where o.user_id = p_user and o.location_id = l.id and o.car_key = v_key and o.ended_at is null limit 1;
  if v_id is not null then perform partners.fail('409', 'already_open', 'You already have an order here for this car.', jsonb_build_object('id', v_id)); end if;
  if (select count(*) from partners.job_order o where o.user_id = p_user and o.ended_at is null) >= 3 then perform partners.fail('409', 'too_many_open', 'You can have 3 orders at a time.'); end if;
  if (select count(*) from partners.job_order o where o.user_id = p_user and o.asked_at > now() - interval '24 hours') >= 5 then perform partners.fail('409', 'too_many_today', 'You''ve sent 5 orders today. Try again tomorrow, or call the shop.'); end if;
  if (select count(*) from partners.job_order o where o.location_id = l.id and o.state = 'asked' and o.answer_by > now()) >= 50 then perform partners.fail('409', 'shop_busy', 'This shop is very busy right now. Call them.'); end if;
  v_by := partners.open_after(l, now(), 30);
  select * into h from partners.order_hours(l, (v_at at time zone partners.tz(b.id))::date, v_by) y where y.at = v_at;
  if h.at is null or not h.free then perform partners.fail('409', 'time_gone', 'That time was just taken. Pick another.', jsonb_build_object('next', partners.first_hour(l))); end if;
  loop
    v_code := (100000 + floor(random() * 900000))::integer::text;
    exit when not exists (select 1 from partners.job_order o where o.business_id = b.id and o.code = v_code);
  end loop;
  v_wants := array(select k from jsonb_each(v_new) y(k, p) where p = 'null');
  insert into partners.job_order (business_id, location_id, code, shop_name, country, user_id, vehicle_id, car_make, car_model, car_year, car_size, plate, car_key, wants, problem_area, problem_words, can_drive, come_at, answer_by, customer_name, customer_phone, fee_jmd, fee_off_if_fixed)
    values (b.id, l.id, v_code, coalesce((select p.name from places.place p where p.id = l.place_id), l.name), b.country, p_user, v_vehicle, v_make, v_model, v_year, v_size, v_plate, v_key, v_wants,
      v_problem ->> 'area', v_problem ->> 'words', (v_problem ->> 'canDrive')::boolean, v_at, v_by, btrim(d ->> 'name'), v_phone, case when v_problem is not null then l.check_fee_jmd end, v_problem is not null and l.fee_off_if_fixed) returning id into v_id;
  insert into partners.job_line (order_id, sort, kind, words, parts, note, total_jmd, answer)
    select v_id, row_number() over (order by k.sort), k.code, k.name, z.parts, z.note, partners.size_price(z, v_size), 'yes' from partners.shop_service z join partners.service_kind k on k.code = z.service
      where z.location_id = l.id and z.mode = 'set' and v_new ? z.service;
  update partners.job_order o set agreed_jmd = partners.order_agreed(o.id) where o.id = v_id;
  perform partners.note_order(v_id, 'asked', 'customer', null, v_at);
  perform partners.tell_garage(v_id, 'asked', '1');
  return partners.finish_request(p_user, p_key, jsonb_build_object('id', v_id, 'code', v_code));
end $$;

-- cancel · have_car · time { at } or { yes }.
create function partners.plug_order_step(p_user uuid, p_order uuid, p_step text, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; o partners.job_order; v_state text;
begin
  v := partners.claim_request(p_user, p_key, 'plug_order_' || p_step);
  if v is not null then return v; end if;
  o := partners.lock_order(p_order, null, p_user);
  v_state := partners.order_state(o);
  if p_step = 'cancel' then
    if v_state in ('at_shop', 'working', 'ready') then perform partners.fail('409', 'too_late', 'Your car is at the shop. Call them.', jsonb_build_object('state', v_state)); end if;
    if v_state not in ('asked', 'offered', 'accepted') then perform partners.fail('409', 'moved', 'This order has already ended.', jsonb_build_object('state', v_state)); end if;
    perform partners.end_order(o.id, 'cancelled', 'customer');
    perform partners.tell_garage(o.id, 'cancelled', '1');
  elsif p_step = 'have_car' then
    if v_state not in ('at_shop', 'working', 'ready') then perform partners.fail('409', 'not_there', 'Your car isn''t at this shop.', jsonb_build_object('state', v_state)); end if;
    if v_state = 'ready' then perform partners.end_order(o.id, 'done', 'customer', null, null, 'not_said');
    else perform partners.end_order(o.id, 'taken_back', 'customer'); end if;
    perform partners.tell_garage(o.id, 'taken_back', '1');
  elsif p_step = 'time' and d ? 'at' then
    if v_state <> 'accepted' then perform partners.fail('409', 'moved', 'You can''t change the time now.', jsonb_build_object('state', v_state)); end if;
    perform partners.offer_time(o, (d ->> 'at')::timestamptz, 'customer', false);
    perform partners.note_order(o.id, 'new_time', 'customer', null, (d ->> 'at')::timestamptz);
    perform partners.tell_garage(o.id, 'new_time');
  elsif p_step = 'time' then
    -- The time on their screen, so a yes never lands on another one.
    if v_state not in ('offered', 'accepted') or o.offer_by is distinct from 'shop' or o.offer_until <= now() or o.offer_at is distinct from (d ->> 'offer')::timestamptz then perform partners.fail('409', 'offer_gone', 'That time is no longer offered.', jsonb_build_object('state', v_state)); end if;
    if (d ->> 'yes')::boolean then
      perform partners.answer_time(o, true); perform partners.note_order(o.id, 'time_yes', 'customer', null, o.offer_at); perform partners.tell_garage(o.id, 'time_yes');
    elsif v_state = 'offered' then
      perform partners.end_order(o.id, 'cancelled', 'customer', null, 'time_no'); perform partners.tell_garage(o.id, 'time_no');
    else
      perform partners.answer_time(o, false); perform partners.note_order(o.id, 'time_no', 'customer', null, o.offer_at); perform partners.tell_garage(o.id, 'time_no');
    end if;
  else perform partners.fail('404', 'not_found', 'We couldn''t find that.');
  end if;
  return partners.finish_request(p_user, p_key, jsonb_build_object('id', o.id));
end $$;

-- 7. The shop -------------------------------------------------------------------------------------
-- yes · no { reason } · time { at, over } or { yes } · arrived { odometer } · start · ready { jobs: [{ id, done, why, price }] } · not_ready · paid { how } · didnt_come · cancel { reason }.
create function partners.shop_order_step(p_actor uuid, p_business uuid, p_order uuid, p_step text, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; o partners.job_order; v_state text; v_now timestamptz := clock_timestamp(); v_bad integer;
begin
  -- A suspended business still sends home the cars it has.
  perform partners.need_member(p_actor, p_business, case p_step when 'cancel' then 'manager' else 'staff' end, p_step in ('ready', 'paid'));
  v := partners.claim_request(p_actor, p_key, 'shop_order_' || p_step);
  if v is not null then return v; end if;
  o := partners.lock_order(p_order, p_business, null);
  v_state := partners.order_state(o);
  if p_step = 'yes' then
    if v_state <> 'asked' then perform partners.order_moved(o); end if;
    update partners.job_order x set state = 'accepted', answered_at = v_now, accepted_at = v_now, moved_at = v_now, reminded_at = case when x.come_at <= now() + interval '2 hours' then now() end where x.id = o.id;
    perform partners.note_order(o.id, 'yes', 'shop', p_actor, o.come_at); perform partners.tell_orderer(o.id, 'yes', '1');
  elsif p_step = 'no' then
    if v_state <> 'asked' then perform partners.order_moved(o); end if;
    perform partners.end_order(o.id, 'refused', 'shop', p_actor, d ->> 'reason'); perform partners.tell_orderer(o.id, 'no', '1');
  elsif p_step = 'time' and d ? 'at' then
    if v_state not in ('asked', 'accepted') then perform partners.order_moved(o); end if;
    perform partners.offer_time(o, (d ->> 'at')::timestamptz, 'shop', coalesce((d ->> 'over')::boolean, false));
    perform partners.note_order(o.id, 'offer', 'shop', p_actor, (d ->> 'at')::timestamptz); perform partners.tell_orderer(o.id, 'offer');
  elsif p_step = 'time' then
    if v_state <> 'accepted' or o.offer_by is distinct from 'customer' or o.offer_until <= now() or o.offer_at is distinct from (d ->> 'offer')::timestamptz then perform partners.order_moved(o); end if;
    perform partners.answer_time(o, (d ->> 'yes')::boolean); perform partners.note_order(o.id, case when (d ->> 'yes')::boolean then 'time_yes' else 'time_no' end, 'shop', p_actor, o.offer_at);
    perform partners.tell_orderer(o.id, case when (d ->> 'yes')::boolean then 'new_time_yes' else 'new_time_no' end);
  elsif p_step = 'arrived' then
    if v_state <> 'accepted' then perform partners.order_moved(o); end if;
    update partners.job_order x set state = 'at_shop', arrived_at = v_now, moved_at = v_now, odometer_km = (d ->> 'odometer')::integer, offer_at = null, offer_by = null, offer_until = null where x.id = o.id;
    perform partners.note_order(o.id, 'at_shop', 'shop', p_actor); perform partners.tell_orderer(o.id, 'arrived', '1');
  elsif p_step = 'start' then
    if v_state <> 'at_shop' then perform partners.order_moved(o); end if;
    if not exists (select 1 from partners.job_line x where x.order_id = o.id and x.answer = 'yes') then perform partners.fail('409', 'nothing_agreed', 'They haven''t agreed to any work yet.'); end if;
    update partners.job_order x set state = 'working', moved_at = v_now, shop_nudges = 0, customer_nudges = 0 where x.id = o.id; perform partners.note_order(o.id, 'working', 'shop', p_actor);
  elsif p_step = 'ready' then
    if v_state not in ('at_shop', 'working') then perform partners.order_moved(o); end if;
    -- Every job agreed is said: done, at its price or less, or not done and why. What isn't in the list was agreed meanwhile.
    select count(*) into v_bad from (select x.id from partners.job_line x where x.order_id = o.id and x.answer = 'yes' and not exists (select 1 from partners.job_line n where n.replaces_line_id = x.id and n.answer = 'yes')) a
      full join (select y.id, count(*) as n from jsonb_to_recordset(coalesce(d -> 'jobs', '[]')) as y(id uuid) group by y.id) s on s.id = a.id where a.id is null or s.id is null or s.n > 1;
    if v_bad > 0 then perform partners.fail('409', 'jobs_changed', 'The agreed jobs just changed. Look again.'); end if;
    if exists (select 1 from jsonb_to_recordset(coalesce(d -> 'jobs', '[]')) as s(id uuid, done boolean, price numeric) join partners.job_line x on x.id = s.id where s.done and s.price > x.total_jmd) then perform partners.fail_field('price', 'Send a price list to charge more'); end if;
    update partners.job_line x set done = case when s.done then 'yes' else 'no' end, not_done_why = case when not s.done then s.why end, billed_jmd = case when s.done then coalesce(s.price, x.total_jmd) end
      from jsonb_to_recordset(coalesce(d -> 'jobs', '[]')) as s(id uuid, done boolean, why text, price numeric) where x.id = s.id and x.order_id = o.id;
    update partners.job_quote q set state = 'ended', ended_at = v_now where q.order_id = o.id and q.state = 'open';
    update partners.job_order x set state = 'ready', ready_at = v_now, moved_at = v_now, bill_jmd = partners.order_bill(x), shop_nudges = 0, customer_nudges = 0 where x.id = o.id;
    perform partners.note_order(o.id, 'ready', 'shop', p_actor); perform partners.tell_orderer(o.id, 'ready');
  elsif p_step = 'not_ready' then
    if v_state <> 'ready' then perform partners.order_moved(o); end if;
    update partners.job_order x set state = 'working', ready_at = null, bill_jmd = null, moved_at = v_now, shop_nudges = 0, customer_nudges = 0 where x.id = o.id;
    update partners.job_line x set done = null, not_done_why = null, billed_jmd = null where x.order_id = o.id and x.done is not null;
    perform partners.note_order(o.id, 'not_ready', 'shop', p_actor);
  elsif p_step = 'paid' then
    if v_state <> 'ready' then perform partners.order_moved(o); end if;
    perform partners.end_order(o.id, 'done', 'shop', p_actor, null, d ->> 'how');
  elsif p_step = 'didnt_come' then
    if v_state <> 'accepted' then perform partners.order_moved(o); end if;
    if o.come_at > now() - interval '1 hour' then perform partners.fail('409', 'too_soon', 'Wait an hour after the time first.'); end if;
    perform partners.end_order(o.id, 'no_show', 'shop', p_actor); perform partners.tell_orderer(o.id, 'no_show', '1');
  elsif p_step = 'cancel' then
    if v_state <> 'accepted' then perform partners.order_moved(o); end if;
    perform partners.end_order(o.id, 'shop_cancelled', 'shop', p_actor, d ->> 'reason'); perform partners.tell_orderer(o.id, 'shop_cancelled', '1');
  else perform partners.fail('404', 'not_found', 'We couldn''t find that.');
  end if;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('orderId', o.id));
end $$;

-- 8. Looking --------------------------------------------------------------------------------------
create function partners.line_json(x partners.job_line) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', x.id, 'kind', x.kind, 'name', k.name, 'words', x.words, 'price', x.total_jmd, 'partsPrice', x.parts_jmd, 'workPrice', x.labour_jmd, 'parts', x.parts, 'note', x.note, 'condition', x.part_condition, 'urgency', x.urgency,
    'answer', x.answer, 'replaces', x.replaces_line_id, 'replaced', exists (select 1 from partners.job_line n where n.replaces_line_id = x.id and n.answer = 'yes'), 'done', x.done, 'why', x.not_done_why, 'billed', x.billed_jmd, 'list', x.quote_id)
  from partners.service_kind k where k.code = x.kind;
$$;
-- What both sides see. The rest is added by who asks.
create function partners.order_json(o partners.job_order) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'code', o.code, 'state', partners.order_state(o), 'what', partners.order_what(o), 'comeAt', o.come_at, 'answerBy', case when partners.order_state(o) = 'asked' then o.answer_by end,
    'offer', case when o.offer_until > now() then jsonb_build_object('at', o.offer_at, 'by', o.offer_by, 'until', o.offer_until) end,
    'car', jsonb_build_object('make', o.car_make, 'model', o.car_model, 'year', o.car_year, 'size', o.car_size),
    'jobs', (select coalesce(jsonb_agg(partners.line_json(x) order by x.quote_id is not null, q.no, x.sort, x.id), '[]') from partners.job_line x left join partners.job_quote q on q.id = x.quote_id where x.order_id = o.id and x.answer = 'yes'),
    'wants', (select coalesce(jsonb_agg(jsonb_build_object('kind', k.code, 'name', k.name) order by k.sort), '[]') from partners.service_kind k where k.code = any (o.wants)),
    'problem', case when o.problem_area is not null then jsonb_build_object('area', o.problem_area, 'words', o.problem_words, 'canDrive', o.can_drive) end,
    'fee', o.fee_jmd, 'feeOff', o.fee_off_if_fixed, 'feeTaken', case when o.bill_jmd is not null then not partners.order_fee_off(o) end, 'agreed', o.agreed_jmd, 'bill', o.bill_jmd, 'paid', o.paid_how, 'odometer', o.odometer_km, 'reason', o.reason,
    'pricesOpen', exists (select 1 from partners.job_quote q where q.order_id = o.id and q.state = 'open'), 'askedAt', o.asked_at, 'arrivedAt', o.arrived_at, 'readyAt', o.ready_at, 'endedAt', case when o.ended_at is null and not partners.order_is_open(o) then coalesce(case o.state when 'asked' then o.answer_by end, o.offer_until) else o.ended_at end,
    'movedAt', o.moved_at, 'timeZone', c.time_zone, 'country', o.country, 'money', c.money_sign) from geo.country c where c.code = o.country;
$$;

-- Their own: open ones first, then the past, 20 at a time. p_order: only that one, with its history.
create function partners.plug_my_orders(p_user uuid, p_order uuid default null, p_after timestamptz default null, p_all boolean default false) returns jsonb language sql stable security definer set search_path = '' as $$
  with mine as (select o as r, o.id, o.asked_at, o.ended_at is null and partners.order_is_open(o) as open from partners.job_order o where o.user_id = p_user and (p_order is null or o.id = p_order) and (p_after is null or o.asked_at < p_after)
      order by (o.ended_at is null and partners.order_is_open(o)) and p_after is null and not p_all desc, o.asked_at desc limit case when p_all then 5000 else 20 end)
  select coalesce(jsonb_agg(partners.order_json(m.r) || jsonb_build_object('open', m.open, 'plate', (m.r).plate, 'savedCar', (m.r).vehicle_id is not null, 'asking', (m.r).customer_nudges > 0 and (m.r).state in ('at_shop', 'working', 'ready'),
      'name', (m.r).customer_name, 'phone', (m.r).customer_phone,
      'shop', jsonb_build_object('name', (m.r).shop_name) || coalesce((select jsonb_build_object('place', l.place_id, 'address', l.address, 'parish', l.parish, 'lat', l.lat, 'lng', l.lng, 'phone', l.phone, 'whatsapp', l.whatsapp, 'photo', partners.front_photo(l.id),
          'onPlug', exists (select 1 from partners.on_plug_garage g where g.shop_id = l.id)) from partners.location l where l.id = (m.r).location_id), '{}'),
      'events', case when p_order is not null then (select coalesce(jsonb_agg(jsonb_build_object('what', e.what, 'who', e.who, 'time', e.time_at, 'at', e.at) order by e.id), '[]') from partners.job_event e where e.order_id = m.id) end)
      order by m.open and p_after is null and not p_all desc, m.asked_at desc), '[]') from mine m;
$$;

-- The shop never sees a last name, a phone or a plate before its yes.
create function partners.shop_order_json(o partners.job_order, p_full boolean) returns jsonb language sql stable set search_path = '' as $$
  select partners.order_json(o) || jsonb_build_object('shopId', o.location_id, 'customer', case when o.accepted_at is not null then o.customer_name else split_part(btrim(o.customer_name), ' ', 1) end, 'phone', case when o.accepted_at is not null then o.customer_phone end,
    'plate', case when o.accepted_at is not null then o.plate end, 'late', o.state = 'accepted' and o.come_at <= now() - interval '1 hour')
    || case when p_full then jsonb_build_object('events', (select coalesce(jsonb_agg(jsonb_build_object('what', e.what, 'who', e.who, 'name', case when e.who = 'shop' then partners.person_name(e.by_user) end, 'time', e.time_at, 'at', e.at) order by e.id), '[]') from partners.job_event e where e.order_id = o.id)) else '{}' end;
$$;
create function partners.shop_order(p_actor uuid, p_business uuid, p_order uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare o partners.job_order;
begin
  perform partners.read_role(p_actor, p_business);
  select * into o from partners.job_order x where x.id = p_order and x.business_id = p_business;
  if o.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  return jsonb_build_object('now', now(), 'order', partners.shop_order_json(o, true));
end $$;

-- The board (open), or finished ones, 20 at a time. p_find: an order number, or a plate once they said yes.
create function partners.shop_orders(p_actor uuid, p_business uuid, p_shop uuid, p_show text, p_find text, p_after timestamptz, p_after_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_find text := nullif(regexp_replace(upper(coalesce(p_find, '')), '[^A-Z0-9]', '', 'g'), ''); v_rows jsonb; v_n integer;
begin
  perform partners.read_role(p_actor, p_business);
  if p_show = 'done' then
    select coalesce(jsonb_agg(partners.shop_order_json(x.r, false) order by x.ended desc, x.id desc) filter (where x.n <= 20), '[]'), count(*) into v_rows, v_n from (
      select o as r, o.id, o.ended_at as ended, row_number() over (order by o.ended_at desc, o.id desc) as n from partners.job_order o where o.business_id = p_business and (p_shop is null or o.location_id = p_shop) and o.ended_at is not null
        and (p_after is null or (o.ended_at, o.id) < (p_after, p_after_id)) and (v_find is null or o.code = v_find or (o.accepted_at is not null and regexp_replace(upper(o.plate), '[^A-Z0-9]', '', 'g') = v_find))
        order by o.ended_at desc, o.id desc limit 21) x;
    return jsonb_build_object('now', now(), 'orders', v_rows, 'more', v_n > 20);
  end if;
  select coalesce(jsonb_agg(partners.shop_order_json(o, false) order by o.come_at, o.id), '[]') into v_rows from partners.job_order o where o.business_id = p_business and (p_shop is null or o.location_id = p_shop) and o.ended_at is null and partners.order_is_open(o)
    and (v_find is null or o.code = v_find or (o.accepted_at is not null and regexp_replace(upper(o.plate), '[^A-Z0-9]', '', 'g') = v_find));
  return jsonb_build_object('now', now(), 'orders', v_rows, 'more', false,
    -- Someone could order right now, so an open page looks often.
    'taking', exists (select 1 from partners.on_plug_orders g where g.business_id = p_business and (p_shop is null or g.shop_id = p_shop)),
    'phones', exists (select 1 from partners.member m join partners.phone p on p.user_id = m.user_id and p.app_version >= partners.jobs_app() and partners.signed_in(p.user_id, p.session_id) where m.business_id = p_business and m.status = 'active'));
end $$;

-- The hours a shop can offer, with how full each one is.
create function partners.shop_order_times(p_actor uuid, p_business uuid, p_shop uuid, p_day date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l partners.location; v_today date := partners.today(p_business); v_day date; v_days jsonb;
begin
  perform partners.read_role(p_actor, p_business);
  select * into l from partners.location x where x.id = p_shop and x.business_id = p_business;
  if l.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  select jsonb_agg(jsonb_build_object('day', v_today + n, 'open', partners.shop_day(l, v_today + n) is not null, 'free', exists (select 1 from partners.order_hours(l, v_today + n, now() + interval '1 hour'))) order by n) into v_days from generate_series(0, 14) n;
  v_day := coalesce(p_day, (select (x ->> 'day')::date from jsonb_array_elements(v_days) x where (x ->> 'free')::boolean order by 1 limit 1), v_today);
  return jsonb_build_object('timeZone', partners.tz(p_business), 'days', v_days, 'day', v_day, 'times', (select coalesce(jsonb_agg(jsonb_build_object('at', h.at, 'free', h.free) order by h.at), '[]') from partners.order_hours(l, v_day, now() + interval '1 hour') h));
end $$;

-- Finished jobs and their bills, by the shop's own days.
create function partners.shop_order_totals(p_actor uuid, p_business uuid, p_shop uuid, p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if partners.read_role(p_actor, p_business) = 'staff' then perform partners.fail('403', 'not_allowed', 'Only owners and managers can see this.'); end if;
  if p_from > p_to or p_to - p_from > 366 then perform partners.fail_field('from', 'Pick a year or less'); end if;
  return (select jsonb_build_object('from', p_from, 'to', p_to, 'jobs', count(*), 'bills', coalesce(sum(o.bill_jmd), 0), 'notPaid', coalesce(sum(o.bill_jmd) filter (where o.paid_how = 'not_paid'), 0)) from partners.job_order o where o.business_id = p_business and (p_shop is null or o.location_id = p_shop) and o.state = 'done'
    and o.ended_at >= partners.day_start(p_from, partners.tz(p_business)) and o.ended_at < partners.day_start(p_to + 1, partners.tz(p_business)));
end $$;

-- 9. What else knows about orders -----------------------------------------------------------------
-- A shop or business that goes: orders whose car isn't there yet end, and people are told.
create function partners.end_orders_of_gone_shop() returns trigger language plpgsql security definer set search_path = '' as $$
declare r record; v_business boolean := tg_table_name = 'business'; v_all boolean := v_business or (to_jsonb(new) ->> 'status') = 'closed';
begin
  if v_business then perform 1 from partners.location l where l.business_id = new.id order by l.id for update; end if;
  for r in select o.id, o.state, o.arrived_at from partners.job_order o where o.ended_at is null and case when v_business then o.business_id = new.id else o.location_id = new.id end and partners.order_is_open(o) order by o.id for update loop
    if r.arrived_at is not null then
      -- The car has to go home. Closing with one inside is refused before this.
      if v_business then perform partners.tell_orderer(r.id, 'collect'); end if;
    elsif v_all or r.state <> 'accepted' then
      perform partners.end_order(r.id, 'shop_left', 'clock'); perform partners.tell_orderer(r.id, 'shop_left', '1');
    end if;
  end loop;
  return null;
end $$;
create trigger location_ends_orders after update of on_plug, status on partners.location for each row
  when ((not new.on_plug and old.on_plug) or (new.status = 'closed' and old.status <> 'closed')) execute function partners.end_orders_of_gone_shop();
create trigger business_ends_orders after update of status on partners.business for each row
  when (new.status <> 'approved' and old.status = 'approved') execute function partners.end_orders_of_gone_shop();

create function partners.need_no_cars(p_business uuid, p_shop uuid) returns void language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from partners.job_order o where o.business_id = p_business and (p_shop is null or o.location_id = p_shop) and o.state in ('at_shop', 'working', 'ready')) then
    perform partners.fail('409', 'cars_here', 'A customer''s car is still here. Finish that job first.');
  end if;
end $$;

-- Their Roam Plug account is going. A car at a shop is refused before this (platform.account_deletion_check).
create function partners.forget_orderer() returns trigger language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  -- A new order from another phone waits here, then finds no account.
  perform pg_advisory_xact_lock(hashtextextended('job_order:' || old.user_id, 0));
  perform 1 from partners.location l where l.id in (select o.location_id from partners.job_order o where o.user_id = old.user_id and o.ended_at is null) order by l.id for update;
  for r in select o.id, o.arrived_at from partners.job_order o where o.user_id = old.user_id and o.ended_at is null order by o.id for update loop
    if r.arrived_at is null then perform partners.end_order(r.id, 'cancelled', 'customer'); perform partners.tell_garage(r.id, 'cancelled', '1');
    else perform partners.end_order(r.id, 'closed_quietly', 'customer'); end if;
  end loop;
  perform partners.erase_order(o.id) from partners.job_order o where o.user_id = old.user_id and o.details_erased_at is null;
  delete from partners.job_notice n where n.user_id = old.user_id and n.channel = 'plug';
  update partners.job_quote q set answered_by = null from partners.job_order o where o.id = q.order_id and o.user_id = old.user_id and q.answered_by is not null;
  update partners.job_order set user_id = null, vehicle_id = null where user_id = old.user_id;
  delete from partners.request_log where scope = 'user:' || old.user_id and (action like 'plug\_place\_order|%' or action like 'plug\_order\_%');
  return old;
end $$;
create trigger profile_forgets_orders before delete on explorer.profile for each row execute function partners.forget_orderer();

-- Mechanics off, a shop closing, a business closing: never with someone's car inside. Each copied from its newest version.
create or replace function partners.set_section(p_actor uuid, p_business uuid, p_section text, p_on boolean, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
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
    if p_section = 'mechanics' and exists (select 1 from partners.job_order o where o.business_id = p_business and o.ended_at is null and partners.order_is_open(o)) then
      perform partners.fail('409', 'jobs_open', 'You have open jobs. Finish or cancel them first.');
    end if;
    update partners.business_section s set is_on = false where s.business_id = p_business and s.section = p_section and s.is_on;
  end if;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('businessId', p_business, 'sectionStates', partners.section_states(p_business)));
end $$;

create or replace function partners.close_business(p_actor uuid, p_business uuid, p_name text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_name text;
begin
  select b.name into v_name from partners.business b where b.id = p_business for update;
  v := partners.first_answer(p_actor, p_key, 'close_business');
  if v is not null then return v; end if;
  perform partners.need_member(p_actor, p_business, 'owner');
  v := partners.claim_request(p_actor, p_key, 'close_business');
  if v is not null then return v; end if;
  if lower(btrim(coalesce(p_name, ''))) <> lower(btrim(v_name)) then
    perform partners.fail('422', 'name_mismatch', 'Type the business name to confirm.');
  end if;
  -- A check-in holds the business and its shop, so none can slip in now.
  perform partners.need_no_cars(p_business, null);
  update partners.business set status = 'closed', status_reason = null, closed_at = now(), closed_by = p_actor where id = p_business;
  update partners.invite set revoked_at = now() where business_id = p_business and accepted_at is null and revoked_at is null;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('businessId', p_business));
end $$;

create or replace function partners.close_shop(p_actor uuid, p_business uuid, p_shop uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_member(p_actor, p_business, 'owner');
  v := partners.claim_request(p_actor, p_key, 'close_shop');
  if v is not null then return v; end if;
  -- Waits for any stock change in this shop, then the table's own rule refuses if stock is left.
  perform 1 from partners.location l where l.id = p_shop and l.business_id = p_business for update;
  perform partners.need_open_location(p_business, p_shop);
  perform partners.need_no_cars(p_business, p_shop);
  if exists (select 1 from partners.late_sale s where s.location_id = p_shop and s.status = 'waiting') then perform partners.fail('409', 'late_sales', 'Offline sales in this shop need attention first.'); end if;
  update partners.location set status = 'closed' where id = p_shop;
  update partners.stock_count set status = 'thrown_away', ended_by = p_actor, ended_at = clock_timestamp() where location_id = p_shop and status = 'counting';
  update partners.hold set status = 'let_go', customer_name = null, customer_phone = null, ended_by = p_actor, ended_at = clock_timestamp() where location_id = p_shop and status = 'held';
  return partners.finish_request(p_actor, p_key, jsonb_build_object('shopId', p_shop));
end $$;

-- As it was. New: how many jobs there already are on days just closed.
create or replace function partners.set_orders(p_actor uuid, p_business uuid, p_shop uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; l partners.location; v_today date := partners.today(p_business); v_days date[]; v_on boolean := (d ->> 'on')::boolean;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'set_orders');
  if v is not null then return v; end if;
  l := partners.need_garage_shop(p_business, p_shop);
  if d ? 'closedDays' then
    v_days := array(select distinct x::date from jsonb_array_elements_text(d -> 'closedDays') x where x::date >= v_today order by 1);
    if v_days[cardinality(v_days)] > v_today + 366 then perform partners.fail_field('closedDays', 'Pick days within a year'); end if;
  end if;
  if coalesce((d ->> 'problems')::boolean, l.takes_problems) and coalesce((d ->> 'fee')::numeric, l.check_fee_jmd) is null then perform partners.fail_field('fee', 'Enter the checking fee, or 0'); end if;
  update partners.location x set
    orders_on = coalesce(v_on, x.orders_on), orders_since = case when v_on and not x.orders_on then now() else x.orders_since end, orders_off_at = case when v_on is not null then null else x.orders_off_at end,
    takes_problems = coalesce((d ->> 'problems')::boolean, x.takes_problems), check_fee_jmd = coalesce((d ->> 'fee')::numeric, x.check_fee_jmd), fee_off_if_fixed = coalesce((d ->> 'feeOff')::boolean, x.fee_off_if_fixed),
    cars_an_hour = coalesce((d ->> 'carsAnHour')::smallint, x.cars_an_hour), closed_days = coalesce(v_days, x.closed_days)
    where x.id = p_shop;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('shopId', p_shop, 'jobsThatDay', (select count(*) from partners.job_order o where o.location_id = p_shop and o.state in ('asked', 'offered', 'accepted') and partners.order_is_open(o)
    and (o.come_at at time zone partners.tz(p_business))::date = any (v_days) and (o.come_at at time zone partners.tz(p_business))::date <> all (l.closed_days))));
end $$;

-- What a garage has to do now. Nothing at all for a business without Mechanics.
create function partners.job_counts(p_business uuid, p_shop uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('new', count(*) filter (where o.state = 'asked'), 'answerBy', min(o.answer_by) filter (where o.state = 'asked'), 'newest', max(o.asked_at) filter (where o.state = 'asked'), 'coming', count(*) filter (where o.state in ('offered', 'accepted')),
      'today', count(*) filter (where o.state = 'accepted' and (o.come_at at time zone t.z)::date <= (now() at time zone t.z)::date), 'here', count(*) filter (where o.state in ('at_shop', 'working')),
      'waiting', count(*) filter (where exists (select 1 from partners.job_quote q where q.order_id = o.id and q.state = 'open')), 'ready', count(*) filter (where o.state = 'ready'),
      'newTime', count(*) filter (where o.offer_by = 'customer' and o.offer_until > now()))
    from (select partners.tz(p_business) as z) t left join partners.job_order o on o.business_id = p_business and (p_shop is null or o.location_id = p_shop) and o.ended_at is null and partners.order_is_open(o)
    where exists (select 1 from partners.business_section s where s.business_id = p_business and s.section = 'mechanics' and s.is_on) group by t.z;
$$;
create or replace function partners.home_tiles(p_actor uuid, p_business uuid, p_shop uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v_garage jsonb;
begin
  v_role := partners.read_role(p_actor, p_business);
  if v_role <> 'staff' and exists (select 1 from partners.business_section s where s.business_id = p_business and s.section = 'mechanics' and s.is_on) then
    select partners.garage_checklist(l) into v_garage from partners.location l where l.id = p_shop and l.business_id = p_business and l.status = 'open';
  end if;
  return partners.stock_summary(p_business, p_shop) || jsonb_build_object('count', partners.running_count(p_business, p_shop), 'holds', partners.hold_totals(p_business, p_shop), 'jobs', partners.job_counts(p_business, p_shop),
      'late', (select count(*) from partners.late_sale s where s.business_id = p_business and (p_shop is null or s.location_id = p_shop) and s.status = 'waiting'))
    || case when v_role = 'staff' then '{}' else jsonb_build_object('added', (select count(*) from jsonb_array_elements(partners.asks_json(p_business, null)) a where a ->> 'state' = 'added'), 'notice', partners.my_notice(p_actor), 'garage', v_garage) end;
end $$;
-- The bar over every page asks only for this.
create function partners.new_orders(p_actor uuid, p_business uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.read_role(p_actor, p_business);
  return coalesce(partners.job_counts(p_business, null), '{}');
end $$;

-- 10. A closed business a year later --------------------------------------------------------------
-- An order nobody can look at any more goes. One a customer still has stays theirs, with the shop's name and nothing else about it.
create function partners.let_go_of_orders(p_business uuid, p_max integer) returns integer language plpgsql set search_path = '' as $$
declare n integer; v_ids uuid[];
begin
  delete from partners.job_order o where o.id in (select x.id from partners.job_order x where x.business_id = p_business and x.user_id is null order by x.id limit p_max);
  get diagnostics n = row_count;
  if n >= p_max then return n; end if;
  v_ids := array(select x.id from partners.job_order x where x.business_id = p_business order by x.id limit p_max - n);
  delete from partners.job_notice w where w.order_id = any (v_ids);
  update partners.job_event e set by_user = null where e.order_id = any (v_ids) and e.by_user is not null;
  update partners.job_quote q set sent_by = null where q.order_id = any (v_ids) and q.sent_by is not null;
  perform partners.erase_order(x) from unnest(v_ids) x;
  update partners.job_order o set business_id = null, location_id = null where o.id = any (v_ids);
  return n + cardinality(v_ids);
end $$;
create or replace function partners.clean_business(p_business uuid, p_max integer) returns integer language plpgsql security definer set search_path = '' as $$
declare v_left integer := p_max; n integer; r record; v_requests uuid[];
begin
  -- What it asked Roam for. A number nobody else asks for goes too.
  with q as (delete from partners.part_request q where q.stock_item_id in (select x.stock_item_id from partners.part_request x where x.business_id = p_business order by x.stock_item_id limit v_left) returning q.request_id)
  select array_agg(distinct q.request_id), count(*) into v_requests, n from q;
  v_left := v_left - n;
  perform partners.drop_lonely_request(x) from unnest(v_requests) x;
  if v_left > 0 then v_left := v_left - partners.let_go_of_orders(p_business, v_left); end if;
  -- Table, its own key, what goes first. Moves point back at older moves, and price changes at older ones: newest first.
  for r in select * from (values
      (1, 'cleanup_notice', 'id', 'id'), (2, 'morning_email', 'id', 'id'), (3, 'hold_ask', 'id', 'id'), (4, 'hold', 'id', 'id'),
      (5, 'item_photo', '(stock_item_id, photo_id)', 'stock_item_id'), -- the photos' files and rows go with the photo clean-up
      (6, 'stock_count_line', '(count_id, stock_item_id)', 'count_id'), (7, 'price_log', 'id', 'id'), (8, 'stock_move', 'id', 'seq desc'),
      (9, 'late_sale', 'id', 'id'), (10, 'sale', 'id', 'id'), (11, 'price_change', 'id', 'created_at desc, id desc'), (12, 'stock_count', 'id', 'id'),
      (13, 'upload_row', '', ''), (14, 'upload_batch', 'id', 'id'), (15, 'stock_item', 'id', 'id'), (16, 'supplier', 'id', 'id'),
      (17, 'invite', 'id', 'id'), (18, 'member', 'id', 'id'), (19, 'business_section', '(business_id, section)', 'section'),
      (20, 'shop_service', '(location_id, service)', 'location_id'), (21, 'shop_photo', 'location_id', 'location_id'), (22, 'plug_week', '(location_id, week, kind)', 'week'), (23, 'location', 'id', 'id')
    ) t(step, tbl, k, o) order by step loop
    exit when v_left <= 0;
    if r.tbl = 'upload_row' then
      delete from partners.upload_row d where (d.batch_id, d.row_no) in (select x.batch_id, x.row_no from partners.upload_row x join partners.upload_batch b on b.id = x.batch_id where b.business_id = p_business limit v_left);
    else
      -- Roam's actions keep their dates; the part they were about goes.
      if r.tbl = 'stock_item' then
        update partners.admin_action a set stock_item_id = null, reason = case when a.reason is not null then 'Removed' end
          where a.business_id = p_business and (a.stock_item_id is not null or a.reason <> 'Removed');
      end if;
      execute format('delete from partners.%I where %s in (select %s from partners.%I where business_id = $1 order by %s limit $2)', r.tbl, r.k, trim(both '()' from r.k), r.tbl, r.o) using p_business, v_left;
    end if;
    get diagnostics n = row_count;
    v_left := v_left - n;
  end loop;
  return p_max - v_left;
end
$$;

-- A car at a shop is said first. As it was otherwise.
CREATE OR REPLACE FUNCTION platform.account_deletion_check(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_block record;
  v_order record;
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
  return jsonb_build_object('canDelete', true, 'blocker', null, 'company', null);
end;
$$
;

-- 11. The timer -----------------------------------------------------------------------------------
-- Every 5 minutes. States already come from the clock, so running late or twice says nothing wrong and nothing twice.
create function partners.run_orders() returns void language plpgsql security definer set search_path = '' as $$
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
  for r in select o.id from partners.job_order o where o.details_erased_at is null and o.ended_at <= now() - interval '30 days' order by o.ended_at limit 500 for update skip locked loop
    perform partners.erase_order(r.id);
  end loop;
  delete from partners.job_notice n where n.id in (select x.id from partners.job_notice x where x.created_at < now() - interval '30 days' limit 1000);
end $$;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron missing; late orders are not ended';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'partners-orders';
  perform cron.schedule('partners-orders', '*/5 * * * *', 'select partners.run_orders(); select private.invoke_partners_orders()'); -- only calls the server when something is waiting to be sent
end $$;
create or replace function explorer.plug_jobs() returns table (job text, quiet interval) language sql immutable set search_path = '' as $$
  values ('partners-morning-list', interval '26 hours'), ('partners-morning-email', '30 minutes'), ('partners-morning-push', '30 minutes'), ('partners-hold-asks', '30 minutes'), ('partners-orders', '30 minutes'), ('plug-daily-alerts', '26 hours'), ('plug-messages', '10 minutes'), ('plug-ta-check', '40 minutes'), ('plug-bus-check', '40 minutes'),
    ('partners-closing-notice', '3 hours'), ('partners-photo-clean-up', '26 hours'), ('partners-clean-up', '26 hours'), ('partners-old-businesses', '26 hours'), ('plug-paper-reads-clean', '3 hours'), ('plug-messages-clean', '26 hours'), ('plug-ta-clean', '26 hours');
$$;

-- 12. Only the server can call these --------------------------------------------------------------
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'partners' and p.proname in (
      'keep_line', 'order_agreed', 'order_fee_off', 'order_bill', 'check_order_sum', 'when_text', 'hour_taken', 'order_state', 'order_is_open', 'order_what', 'offer_ends', 'no_show_at', 'note_order', 'jobs_app', 'tell_orderer', 'tell_garage',
      'ask_reaches_phones', 'send_job_notices', 'take_job_notices', 'finish_job_notice', 'order_to_history', 'end_order', 'erase_order', 'end_late_orders', 'order_moved', 'lock_order', 'offer_time', 'answer_time', 'plug_place_order', 'plug_order_step',
      'shop_order_step', 'line_json', 'order_json', 'plug_my_orders', 'shop_order_json', 'shop_order', 'shop_orders', 'shop_order_times', 'shop_order_totals', 'end_orders_of_gone_shop', 'need_no_cars', 'forget_orderer', 'job_counts', 'new_orders', 'let_go_of_orders', 'run_orders') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;
grant execute on function partners.take_job_notices(integer), partners.finish_job_notice(uuid, boolean), partners.plug_place_order(uuid, jsonb, text), partners.plug_order_step(uuid, uuid, text, jsonb, text), partners.shop_order_step(uuid, uuid, uuid, text, jsonb, text),
  partners.plug_my_orders(uuid, uuid, timestamptz, boolean), partners.shop_order(uuid, uuid, uuid), partners.shop_orders(uuid, uuid, uuid, text, text, timestamptz, uuid), partners.shop_order_times(uuid, uuid, uuid, date), partners.shop_order_totals(uuid, uuid, uuid, date, date),
  partners.new_orders(uuid, uuid) to service_role;
notify pgrst, 'reload schema';
