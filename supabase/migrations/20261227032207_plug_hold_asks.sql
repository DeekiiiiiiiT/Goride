-- Roam Plug, slice 3: ask a shop to hold a part.
-- Plan: docs/plans/plug-store-stock.md §16, rules R41 to R57.
-- An ask holds nothing. The shop's yes makes a normal hold (partners.save_hold). What each person is told is written down in
-- the same transaction (partners.ask_notice) and sent after it, so a failed email or alert never undoes an answer.
-- Locks, always in this order: business, shop, part, ask, hold.
-- Undo: drop the two triggers on partners.location and partners.business, the one on partners.hold and the one on explorer.profile,
-- unschedule 'partners-hold-asks', put the replaced functions in part 6 back, then drop the new functions, tables and columns.

-- 1. Tables ---------------------------------------------------------------------------------------
alter table partners.location
  add column asks_on boolean not null default true,
  -- Three missed in a row count from here: when asking was last turned on.
  add column asks_since timestamptz not null default now(),
  -- Set only when nobody answered three times and it turned itself off.
  add column asks_off_at timestamptz,
  add constraint location_asks_off_when_off check (asks_off_at is null or not asks_on);

create table partners.hold_ask (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  location_id uuid not null,
  stock_item_id uuid not null,
  -- Empty once that person's account is gone.
  user_id uuid,
  qty integer not null check (qty between 1 and 10),
  -- The price when they asked. Empty: the shop shows no price.
  price_jmd numeric(12, 2) check (price_jmd >= 0),
  customer_name text check (length(btrim(customer_name)) between 1 and 80),
  customer_phone text check (length(customer_phone) between 5 and 20),
  -- The day they come, on the shop's own calendar.
  come_on date not null,
  answer_by timestamptz not null,
  status text not null default 'asked' check (status in ('asked', 'yes', 'no', 'cancelled', 'ended')),
  reason text check (reason in ('sold', 'not_enough', 'cant_hold', 'not_sure')),
  ended_why text check (ended_why in ('no_answer', 'shop_left')),
  hold_id uuid unique references partners.hold (id),
  answered_by uuid,
  done_at timestamptz,
  reminded_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (stock_item_id, location_id, business_id) references partners.stock_item (id, location_id, business_id),
  -- The name and phone are here only while the shop can still answer. After a yes they are on the hold.
  constraint ask_customer_only_while_asked check (case when status = 'asked' then user_id is not null and customer_name is not null and customer_phone is not null and done_at is null
    else customer_name is null and customer_phone is null and done_at is not null end),
  constraint ask_yes_has_hold check ((status = 'yes') = (hold_id is not null)),
  constraint ask_no_has_reason check ((status = 'no') = (reason is not null)),
  constraint ask_ended_has_why check ((status = 'ended') = (ended_why is not null)),
  constraint ask_answered_by_someone check ((status in ('yes', 'no')) = (answered_by is not null))
);
create unique index hold_ask_one_open_idx on partners.hold_ask (user_id, stock_item_id) where status = 'asked';
create index hold_ask_mine_idx on partners.hold_ask (user_id, created_at desc);
create index hold_ask_waiting_idx on partners.hold_ask (business_id, answer_by) where status = 'asked';
create index hold_ask_late_idx on partners.hold_ask (answer_by) where status = 'asked';
create index hold_ask_shop_idx on partners.hold_ask (location_id, done_at desc);
create index hold_ask_item_idx on partners.hold_ask (stock_item_id);
create index hold_ask_old_idx on partners.hold_ask (created_at) where status <> 'asked';
create index hold_ask_remind_idx on partners.hold_ask (hold_id) where status = 'yes' and reminded_at is null;

-- Who still has to be told. A customer's words are ready; an email is put together when it's sent, from what is true then.
create table partners.ask_notice (
  id uuid primary key default gen_random_uuid(),
  ask_id uuid not null references partners.hold_ask (id) on delete cascade,
  user_id uuid not null,
  kind text not null check (kind in ('yes', 'no', 'no_answer', 'shop_left', 'let_go', 'changed', 'ending', 'asked', 'cancelled', 'asking_off')),
  title text,
  words text,
  tries integer not null default 0,
  next_try_at timestamptz not null default now(),
  -- Sent, or no longer worth sending.
  done_at timestamptz,
  created_at timestamptz not null default now(),
  constraint notice_customer_has_words check ((kind in ('asked', 'cancelled', 'asking_off')) = (title is null) and (title is null) = (words is null))
);
create index ask_notice_waiting_idx on partners.ask_notice (next_try_at) where done_at is null and tries < 5;
create index ask_notice_ask_idx on partners.ask_notice (ask_id);
create index ask_notice_user_idx on partners.ask_notice (user_id);

alter table partners.hold_ask enable row level security;
alter table partners.ask_notice enable row level security;
-- Not even the server reads them directly: only the functions below.
revoke all on partners.hold_ask, partners.ask_notice from public, anon, authenticated, service_role;

alter table explorer.notification drop constraint notification_kind_check, add constraint notification_kind_check check (kind in ('service', 'papers', 'reports', 'news', 'holds'));

-- 2. Small helpers --------------------------------------------------------------------------------
-- A phone number the way its country writes it: with the country code, without it, or just the local part. Null: not one.
create function partners.local_phone(p_country text, p_text text) returns text language sql stable set search_path = '' as $$
  select case when x.d ~ c.phone_pattern then x.d
    when x.d like c.dial_code || '%' and substr(x.d, length(c.dial_code) + 1) ~ c.phone_pattern then substr(x.d, length(c.dial_code) + 1)
    when c.local_area_code || x.d ~ c.phone_pattern then c.local_area_code || x.d end
  from geo.country c cross join lateral (select regexp_replace(coalesce(p_text, ''), '\D', '', 'g') as d) x where c.code = p_country;
$$;

-- "J$6,800" or "J$178.40". Null when there is no price.
create function partners.money_text(p_business uuid, p_amount numeric) returns text language sql stable set search_path = '' as $$
  select c.money_sign || regexp_replace(to_char(p_amount, 'FM999,999,999,990.00'), '\.00$', '') from partners.business b join geo.country c on c.code = b.country where b.id = p_business;
$$;

-- When a shop is open on one day, by its own clock. Null: closed, or its hours aren't known.
create function partners.shop_day(l partners.location, p_day date) returns tstzrange language sql stable set search_path = '' as $$
  select tstzrange((p_day + (h.d ->> 0)::interval) at time zone t.z, (p_day + (h.d ->> 1)::interval) at time zone t.z)
  from (select l.hours -> to_char(p_day, 'dy') as d) h cross join (select partners.tz(l.business_id) as z) t
  where jsonb_typeof(h.d) = 'array' and (h.d ->> 0)::interval < (h.d ->> 1)::interval;
$$;

-- Can someone ask now? The shop is open, with 30 minutes or more left. Otherwise: from when. Null: never, it has no hours.
create function partners.ask_times(l partners.location) returns jsonb language sql stable set search_path = '' as $$
  select case when x.now or x.next is not null then jsonb_build_object('now', x.now, 'tomorrow', partners.shop_day(l, x.today + 1) is not null, 'from', case when not x.now then x.next end) end
  from (select t.today,
      coalesce((select now() >= lower(d) and now() <= upper(d) - interval '30 minutes' from partners.shop_day(l, t.today) d), false) as now,
      (select min(lower(partners.shop_day(l, t.today + n))) from generate_series(0, 7) n where lower(partners.shop_day(l, t.today + n)) > now()) as next
    from (select partners.today(l.business_id) as today) t) x;
$$;

-- What became of an ask, for the person who asked. A hold that ran out can still be picked up until the shop lets it go.
create function partners.ask_state(a partners.hold_ask, h partners.hold) returns text language sql stable set search_path = '' as $$
  select case
    when a.status = 'asked' then case when a.answer_by > now() then 'waiting' else 'no_answer' end
    when a.status = 'ended' then a.ended_why
    when a.status <> 'yes' then a.status
    when h.status = 'held' then case when h.until > now() then 'held' else 'ran_out' end
    when h.status = 'sold' then 'picked_up'
    when h.status = 'let_go' then case when h.ended_by = a.user_id then 'cancelled' else 'let_go' end
    else h.status end;
$$;

-- "until Mon 28 Dec", or with the time when it doesn't end with the day.
create function partners.until_text(p_until timestamptz, p_tz text) returns text language sql stable set search_path = '' as $$
  select case when x.t::time = '00:00' then to_char(x.t - interval '1 second', 'Dy FMDD Mon') else to_char(x.t, 'FMHH12:MI AM, Dy FMDD Mon') end from (select p_until at time zone p_tz as t) x;
$$;

-- 3. Telling people -------------------------------------------------------------------------------
-- The customer: it's in their Alerts at once, and the phone alert goes out after.
create function partners.tell_customer(p_ask uuid, p_kind text) returns void language plpgsql set search_path = '' as $$
declare r record; v_title text; v_words text;
begin
  select a.user_id, a.reason, a.business_id, i.name as part, coalesce(p.name, l.name) as shop, h.qty, h.price_jmd as price, partners.until_text(h.until, partners.tz(a.business_id)) as until into r
    from partners.hold_ask a join partners.stock_item i on i.id = a.stock_item_id join partners.location l on l.id = a.location_id
    left join places.place p on p.id = l.place_id left join partners.hold h on h.id = a.hold_id where a.id = p_ask;
  -- Their account is gone, or going right now: nobody to tell. Never waits for it, since the deletion may be waiting for this ask.
  perform 1 from explorer.profile x where x.user_id = r.user_id for key share skip locked;
  if not found then return; end if;
  v_title := case p_kind when 'yes' then 'It''s held for you' when 'no' then 'They can''t hold it' when 'no_answer' then 'The shop didn''t answer' when 'shop_left' then 'Your ask has ended'
    when 'let_go' then 'Your hold has ended' when 'changed' then 'Your hold changed' else 'Your hold ends soon' end;
  v_words := r.part || ' at ' || r.shop || case p_kind
    when 'yes' then ', until ' || r.until || coalesce('. ' || partners.money_text(r.business_id, r.price), '')
    when 'no' then ': ' || case r.reason when 'sold' then 'just sold' when 'not_enough' then 'not that many' when 'cant_hold' then 'can''t hold it' else 'not sure it''s the right part' end
    when 'no_answer' then '. Try calling them'
    when 'shop_left' then '. The shop isn''t on Roam Plug right now'
    when 'let_go' then '. The shop let it go'
    when 'changed' then ': ' || r.qty || ', until ' || r.until || coalesce(', ' || partners.money_text(r.business_id, r.price) || case when r.qty > 1 then ' each' else '' end, '')
    else ', until ' || r.until end;
  insert into explorer.notification (user_id, title, body, kind, link) values (r.user_id, v_title, v_words, 'holds', '/me/holds/' || p_ask);
  insert into partners.ask_notice (ask_id, user_id, kind, title, words) values (p_ask, r.user_id, p_kind, v_title, v_words);
end $$;

-- The store, by email: owners and managers, or only owners when asking turned itself off.
create function partners.tell_shop(p_ask uuid, p_kind text) returns void language sql set search_path = '' as $$
  insert into partners.ask_notice (ask_id, user_id, kind)
    select a.id, m.user_id, p_kind from partners.hold_ask a join partners.member m on m.business_id = a.business_id and m.status = 'active'
      and (m.role = 'owner' or (m.role = 'manager' and p_kind <> 'asking_off')) where a.id = p_ask;
$$;

-- Wakes the server when something is waiting to be sent. The call goes out only if the change is kept.
create function private.invoke_partners_hold_asks() returns bigint
language plpgsql security definer set search_path to 'public', 'extensions', 'net', 'private' as $$
declare secret text; req_id bigint;
begin
  if not exists (select 1 from partners.ask_notice n where n.done_at is null and n.tries < 5 and n.next_try_at <= now()) then return null; end if;
  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then raise exception 'fleet_cron_secret missing'; end if;
  select net.http_post(
    url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/partners/jobs/hold-asks',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  ) into req_id;
  return req_id;
end $$;
alter function private.invoke_partners_hold_asks() owner to postgres;
revoke all on function private.invoke_partners_hold_asks() from public, anon, authenticated, service_role;
grant execute on function private.invoke_partners_hold_asks() to postgres;

create function partners.send_ask_notices() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from fresh) then
    -- An answer counts even when nothing can be sent now. The timer tries again.
    begin perform private.invoke_partners_hold_asks();
    exception when others then raise warning 'hold asks: the server was not woken (%)', sqlstate;
    end;
  end if;
  return null;
end $$;
create trigger ask_notice_goes_out after insert on partners.ask_notice referencing new table as fresh for each statement execute function partners.send_ask_notices();

-- Up to p_max that are due. One that isn't true any more is dropped. Another try after 2, 4, 8 and 16 minutes, then no more.
create function partners.take_ask_notices(p_max integer) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  update partners.ask_notice n set done_at = now() from partners.hold_ask a left join partners.hold h on h.id = a.hold_id
    where a.id = n.ask_id and n.done_at is null and n.tries < 5 and n.next_try_at <= now()
      and case when n.kind = 'asked' then a.status <> 'asked' or a.answer_by <= now()
        when n.kind in ('yes', 'changed', 'ending') then h.id is null or h.status <> 'held' or h.until <= now()
        when n.kind = 'asking_off' then (select l.asks_on from partners.location l where l.id = a.location_id) else false end;
  with t as (select n.id from partners.ask_notice n where n.done_at is null and n.tries < 5 and n.next_try_at <= now()
      order by n.next_try_at, n.id limit least(greatest(coalesce(p_max, 25), 1), 100) for update skip locked),
    u as (update partners.ask_notice n set tries = n.tries + 1, next_try_at = now() + make_interval(mins => (2 ^ (n.tries + 1))::integer) from t where n.id = t.id returning n.*)
  select coalesce(jsonb_agg(case when u.title is not null
      then jsonb_build_object('id', u.id, 'kind', u.kind, 'userId', u.user_id, 'title', u.title, 'words', u.words, 'link', '/me/holds/' || u.ask_id)
      else jsonb_build_object('id', u.id, 'kind', u.kind, 'email', w.email, 'businessId', b.id, 'business', b.name, 'shop', l.name, 'part', i.name, 'brand', i.brand, 'qty', a.qty,
        'tomorrow', a.come_on > partners.today(b.id), 'answerBy', to_char(a.answer_by at time zone partners.tz(b.id), 'FMHH12:MI AM')) end order by u.created_at, u.id), '[]') into v
    from u join partners.hold_ask a on a.id = u.ask_id join partners.business b on b.id = a.business_id join partners.location l on l.id = a.location_id
      join partners.stock_item i on i.id = a.stock_item_id left join auth.users w on w.id = u.user_id;
  return v;
end $$;
create function partners.finish_ask_notice(p_id uuid) returns void language sql security definer set search_path = '' as $$
  update partners.ask_notice set done_at = now() where id = p_id and done_at is null;
$$;

-- 4. The customer ---------------------------------------------------------------------------------
-- d: { place, item, qty, price, name, phone, day: 'today' or 'tomorrow' }. The answer never says how many the shop has.
create function partners.plug_ask_hold(p_user uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; l partners.location; b partners.business; o partners.on_plug_item; v_price numeric := (d ->> 'price')::numeric; v_phone text; v_times jsonb; v_id uuid; v_today date; v_tomorrow boolean := d ->> 'day' = 'tomorrow';
begin
  -- One ask at a time for one person, so the limits hold.
  perform pg_advisory_xact_lock(hashtextextended('hold_ask:' || p_user, 0));
  v := partners.claim_request(p_user, p_key, 'plug_ask_hold');
  if v is not null then return v; end if;
  select x.* into b from partners.business x join partners.location s on s.business_id = x.id where s.place_id = d ->> 'place' for share of x;
  select * into l from partners.location x where x.place_id = d ->> 'place' for share;
  select * into o from partners.on_plug_item x where x.id = (d ->> 'item')::uuid and x.place_id = d ->> 'place';
  if o.id is null then perform partners.fail('409', 'gone', 'This just sold out.'); end if;
  if not l.asks_on then perform partners.fail('409', 'not_asking', 'This shop isn''t taking asks right now. Call them.'); end if;
  v_times := partners.ask_times(l);
  if v_times is null or not (v_times ->> 'now')::boolean then
    perform partners.fail('409', 'not_now', 'The shop can''t answer right now.', jsonb_build_object('from', v_times ->> 'from'));
  end if;
  if v_tomorrow and not (v_times ->> 'tomorrow')::boolean then perform partners.fail('409', 'closed_tomorrow', 'The shop is closed tomorrow.'); end if;
  if v_price is distinct from o.price_jmd then perform partners.fail('409', 'price_changed', 'The price just changed.', jsonb_build_object('price', o.price_jmd)); end if;
  if not exists (select 1 from explorer.profile x where x.user_id = p_user) then perform partners.fail('404', 'no_account', 'Please sign in again.'); end if;
  -- A visitor's own number counts too, when it's typed with its country code.
  v_phone := coalesce(partners.local_phone(b.country, d ->> 'phone'), case when btrim(d ->> 'phone') like '+%' and regexp_replace(d ->> 'phone', '\D', '', 'g') ~ '^[1-9][0-9]{7,14}$' then '+' || regexp_replace(d ->> 'phone', '\D', '', 'g') end);
  if v_phone is null then perform partners.fail_field('phone', format('Enter a number like %s', (select c.phone_example from geo.country c where c.code = b.country))); end if;
  perform partners.end_late_asks(p_user);
  select x.id into v_id from partners.hold_ask x left join partners.hold h on h.id = x.hold_id where x.user_id = p_user and x.stock_item_id = o.id
    and (x.status = 'asked' or (h.status = 'held' and h.until > now())) limit 1;
  if v_id is not null then perform partners.fail('409', 'already_asked', 'You already asked for this one.', jsonb_build_object('id', v_id)); end if;
  if (select count(*) from partners.hold_ask x left join partners.hold h on h.id = x.hold_id where x.user_id = p_user and (x.status = 'asked' or (h.status = 'held' and h.until > now()))) >= 3 then
    perform partners.fail('409', 'too_many_open', 'You can have 3 at a time. Cancel one first.');
  end if;
  if (select count(*) from partners.hold_ask x where x.user_id = p_user and x.created_at > now() - interval '24 hours') >= 10 then
    perform partners.fail('409', 'too_many_today', 'You''ve asked 10 times today. Try again tomorrow, or call the shop.');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hold_ask_shop:' || l.id, 0));
  if (select count(*) from partners.hold_ask x where x.business_id = b.id and x.location_id = l.id and x.status = 'asked' and x.answer_by > now()) >= 50 then
    perform partners.fail('409', 'shop_busy', 'This shop is very busy right now. Call them.');
  end if;
  v_today := partners.today(b.id);
  insert into partners.hold_ask (business_id, location_id, stock_item_id, user_id, qty, price_jmd, customer_name, customer_phone, come_on, answer_by)
    values (b.id, l.id, o.id, p_user, (d ->> 'qty')::integer, o.price_jmd, btrim(d ->> 'name'), v_phone, v_today + v_tomorrow::integer, now() + interval '30 minutes') returning id into v_id;
  perform partners.tell_shop(v_id, 'asked');
  return partners.finish_request(p_user, p_key, jsonb_build_object('id', v_id));
end $$;

-- Their own, the newest first: open ones, and the last 90 days. p_ask: only that one. Never who answered, or how many are left.
create function partners.plug_my_holds(p_user uuid, p_ask uuid default null) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'state', x.state, 'part', x.part, 'brand', x.brand, 'partId', x.part_master_id, 'itemId', x.stock_item_id, 'photo', partners.plug_photo(x.stock_item_id),
      'qty', x.qty, 'price', x.price, 'day', x.come_on, 'answerBy', case when x.state = 'waiting' then x.answer_by end, 'until', x.until, 'reason', x.reason, 'at', x.created_at,
      'name', x.customer, 'phone', x.customer_phone,
      'shop', jsonb_build_object('place', x.place_id, 'name', x.shop, 'address', x.address, 'parish', x.parish, 'lat', x.lat, 'lng', x.lng, 'phone', x.shop_phone, 'whatsapp', x.whatsapp, 'hours', x.hours, 'timeZone', partners.tz(x.business_id), 'country', (select b.country from partners.business b where b.id = x.business_id)))
      order by x.state in ('waiting', 'held') desc, x.created_at desc, x.id), '[]')
  from (select a.id, a.business_id, a.stock_item_id, a.come_on, a.answer_by, a.reason, a.created_at, partners.ask_state(a, h) as state, i.name as part, i.brand, i.part_master_id,
      coalesce(h.qty, a.qty) as qty, case when h.id is not null then h.price_jmd else a.price_jmd end as price, h.until, coalesce(a.customer_name, h.customer_name) as customer, coalesce(a.customer_phone, h.customer_phone) as customer_phone,
      l.place_id, coalesce(p.name, l.name) as shop, l.address, l.parish, l.lat, l.lng, l.phone as shop_phone, l.whatsapp, l.hours
    from partners.hold_ask a join partners.stock_item i on i.id = a.stock_item_id join partners.location l on l.id = a.location_id
      left join places.place p on p.id = l.place_id left join partners.hold h on h.id = a.hold_id
    where a.user_id = p_user and (p_ask is null or a.id = p_ask) and (a.created_at > now() - interval '90 days' or h.status = 'held')
    order by a.created_at desc limit 300) x;
$$;

create function partners.plug_cancel_hold(p_user uuid, p_ask uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; a partners.hold_ask; n integer := 0;
begin
  v := partners.claim_request(p_user, p_key, 'plug_cancel_hold');
  if v is not null then return v; end if;
  select * into a from partners.hold_ask x where x.id = p_ask and x.user_id = p_user;
  if a.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  perform 1 from partners.stock_item i where i.id = a.stock_item_id for update;
  select * into a from partners.hold_ask x where x.id = p_ask for update;
  if a.status = 'asked' and a.answer_by > clock_timestamp() then
    update partners.hold_ask set status = 'cancelled', customer_name = null, customer_phone = null, done_at = clock_timestamp() where id = a.id;
    n := 1;
  elsif a.status = 'yes' then
    -- Who let it go decides who is told (partners.asked_hold_changed).
    update partners.hold set status = 'let_go', customer_name = null, customer_phone = null, ended_by = p_user, ended_at = clock_timestamp() where id = a.hold_id and status = 'held' and until > clock_timestamp();
    get diagnostics n = row_count;
  end if;
  if n = 0 then perform partners.fail('409', 'ended', 'This has already ended.'); end if;
  return partners.finish_request(p_user, p_key, jsonb_build_object('id', a.id));
end $$;

-- Their Roam Plug account is going: open asks end, holds are let go, and what stays no longer says whose it was.
create function partners.forget_customer() returns trigger language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  -- A new ask from another phone waits here, then finds no account.
  perform pg_advisory_xact_lock(hashtextextended('hold_ask:' || old.user_id, 0));
  for r in select a.id, a.stock_item_id from partners.hold_ask a left join partners.hold h on h.id = a.hold_id where a.user_id = old.user_id and (a.status = 'asked' or h.status = 'held') order by a.stock_item_id, a.id loop
    perform 1 from partners.stock_item i where i.id = r.stock_item_id for update;
    update partners.hold_ask set status = 'cancelled', customer_name = null, customer_phone = null, done_at = clock_timestamp() where id = r.id and status = 'asked';
    update partners.hold h set status = 'let_go', customer_name = null, customer_phone = null, ended_by = old.user_id, ended_at = clock_timestamp()
      from partners.hold_ask a where a.id = r.id and h.id = a.hold_id and h.status = 'held';
  end loop;
  delete from partners.ask_notice n using partners.hold_ask a where a.id = n.ask_id and a.user_id = old.user_id and n.user_id = old.user_id and n.title is not null;
  update partners.hold h set ended_by = null from partners.hold_ask a where a.user_id = old.user_id and h.id = a.hold_id and h.ended_by = old.user_id;
  update partners.hold_ask set user_id = null where user_id = old.user_id;
  delete from partners.request_log where scope = 'user:' || old.user_id and (action like 'plug\_ask\_hold|%' or action like 'plug\_cancel\_hold|%');
  return old;
end $$;
create trigger profile_forgets_holds before delete on explorer.profile for each row execute function partners.forget_customer();

-- 5. The shop -------------------------------------------------------------------------------------
-- The ask, still waiting, with its part locked first.
create function partners.lock_ask(p_business uuid, p_ask uuid) returns partners.hold_ask language plpgsql set search_path = '' as $$
declare a partners.hold_ask;
begin
  select * into a from partners.hold_ask x where x.id = p_ask and x.business_id = p_business;
  if a.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  perform 1 from partners.stock_item i where i.id = a.stock_item_id for update;
  select * into a from partners.hold_ask x where x.id = p_ask for update;
  if a.status in ('yes', 'no') then
    perform partners.fail('409', 'answered', format('%s already said %s.', coalesce(partners.person_name(a.answered_by), 'Someone'), a.status), jsonb_build_object('answer', a.status));
  elsif a.status = 'cancelled' then perform partners.fail('409', 'cancelled', 'The customer cancelled.');
  elsif a.status = 'ended' or a.answer_by <= clock_timestamp() then perform partners.fail('409', 'ask_ended', 'The 30 minutes are up. The customer was told to call.');
  end if;
  return a;
end $$;

-- Yes makes a normal hold, to the end of the day the customer picked. p_price: which one, when it changed since they asked.
create function partners.answer_ask_yes(p_actor uuid, p_business uuid, p_ask uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; a partners.hold_ask; i partners.stock_item; v_price numeric := (d ->> 'price')::numeric; v_hold uuid;
begin
  perform partners.need_member(p_actor, p_business, 'staff');
  v := partners.claim_request(p_actor, p_key, 'answer_ask_yes');
  if v is not null then return v; end if;
  perform partners.need_open_location(p_business, x.location_id) from partners.hold_ask x where x.id = p_ask and x.business_id = p_business;
  a := partners.lock_ask(p_business, p_ask);
  i := partners.lock_item(p_business, a.stock_item_id);
  if a.price_jmd is distinct from i.price_jmd and (not d ? 'price' or (v_price is distinct from a.price_jmd and v_price is distinct from i.price_jmd)) then
    perform partners.fail('409', 'price_changed', 'The price changed since they asked. Pick one.', jsonb_build_object('asked', a.price_jmd, 'now', i.price_jmd));
  end if;
  v := partners.save_hold(p_actor, p_business, null, jsonb_build_object('itemId', i.id, 'qty', a.qty, 'name', a.customer_name, 'phone', a.customer_phone, 'day', a.come_on), 'ask-' || a.id || '|' || split_part(p_key, '|', 2));
  v_hold := (v ->> 'holdId')::uuid;
  if a.price_jmd is distinct from i.price_jmd then update partners.hold set price_jmd = v_price where id = v_hold; end if;
  update partners.hold_ask set status = 'yes', hold_id = v_hold, answered_by = p_actor, done_at = clock_timestamp(), customer_name = null, customer_phone = null where id = a.id;
  perform partners.tell_customer(a.id, 'yes');
  return partners.finish_request(p_actor, p_key, v || jsonb_build_object('askId', a.id));
end $$;

create function partners.answer_ask_no(p_actor uuid, p_business uuid, p_ask uuid, p_reason text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; a partners.hold_ask;
begin
  perform partners.need_member(p_actor, p_business, 'staff');
  v := partners.claim_request(p_actor, p_key, 'answer_ask_no');
  if v is not null then return v; end if;
  a := partners.lock_ask(p_business, p_ask);
  update partners.hold_ask set status = 'no', reason = p_reason, answered_by = p_actor, done_at = clock_timestamp(), customer_name = null, customer_phone = null where id = a.id;
  perform partners.tell_customer(a.id, 'no');
  return partners.finish_request(p_actor, p_key, jsonb_build_object('askId', a.id));
end $$;

-- The hold a yes made: whoever changes or ends it, wherever, the other side is told once. A sale tells nobody.
create function partners.asked_hold_changed() returns trigger language plpgsql security definer set search_path = '' as $$
declare a partners.hold_ask;
begin
  select * into a from partners.hold_ask x where x.hold_id = new.id;
  if a.id is null then return null; end if;
  if new.status = 'held' then
    -- A new end that's already close: this alert is the reminder too.
    if (old.until, old.qty, old.price_jmd) is distinct from (new.until, new.qty, new.price_jmd) then
      if old.until is distinct from new.until then update partners.hold_ask set reminded_at = case when partners.remind_at((select l from partners.location l where l.id = a.location_id), new.until) <= now() then now() end where id = a.id; end if;
      perform partners.tell_customer(a.id, 'changed');
    end if;
  elsif old.status = 'held' then
    if new.status = 'let_go' and new.ended_by = a.user_id then perform partners.tell_shop(a.id, 'cancelled');
    elsif old.until > now() and new.status <> 'sold' then perform partners.tell_customer(a.id, 'let_go');
    end if;
  end if;
  return null;
end $$;
create trigger hold_tells_who_asked after update on partners.hold for each row
  when ((old.status, old.until, old.qty, old.price_jmd) is distinct from (new.status, new.until, new.qty, new.price_jmd)) execute function partners.asked_hold_changed();

-- The shop left Roam Plug: nobody can answer. Holds already given stay.
create function partners.end_asks_of_gone_shop() returns trigger language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in update partners.hold_ask a set status = 'ended', ended_why = 'shop_left', customer_name = null, customer_phone = null, done_at = clock_timestamp()
      where a.status = 'asked' and a.answer_by > now() and case when tg_table_name = 'business' then a.business_id = new.id else a.location_id = new.id end returning a.id loop
    perform partners.tell_customer(r.id, 'shop_left');
  end loop;
  return null;
end $$;
create trigger location_ends_asks after update of on_plug, status on partners.location for each row
  when ((not new.on_plug and old.on_plug) or (new.status = 'closed' and old.status <> 'closed')) execute function partners.end_asks_of_gone_shop();
create trigger business_ends_asks after update of status on partners.business for each row
  when (new.status <> 'approved' and old.status = 'approved') execute function partners.end_asks_of_gone_shop();

-- Asks nobody answered in 30 minutes. The clock already ended them for everyone; this erases the details and tells the customer.
create function partners.end_late_asks(p_user uuid default null) returns integer language plpgsql set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in with t as (select a.id from partners.hold_ask a where a.status = 'asked' and a.answer_by <= now() and (p_user is null or a.user_id = p_user) order by a.answer_by, a.id limit 500 for update skip locked)
      update partners.hold_ask a set status = 'ended', ended_why = 'no_answer', customer_name = null, customer_phone = null, done_at = a.answer_by from t where a.id = t.id returning a.id loop
    perform partners.tell_customer(r.id, 'no_answer');
    n := n + 1;
  end loop;
  return n;
end $$;

-- When to remind: 2 hours before the shop closes for the last time while it's held, or before the hold ends if that's sooner.
create function partners.remind_at(l partners.location, p_until timestamptz) returns timestamptz language sql stable set search_path = '' as $$
  select least(p_until, (select max(upper(d)) from (select partners.shop_day(l, ((p_until - interval '1 second') at time zone partners.tz(l.business_id))::date - n) as d from generate_series(0, 7) n) x where lower(d) < p_until)) - interval '2 hours';
$$;

-- The timer, every 5 minutes.
create function partners.run_hold_asks() returns void language plpgsql security definer set search_path = '' as $$
declare r record; v_ask uuid;
begin
  -- 1. Three in a row without an answer since asking was turned on: it turns itself off. The shop is locked before its asks.
  for r in select distinct a.location_id as id from partners.hold_ask a join partners.location l on l.id = a.location_id and l.asks_on where a.status = 'asked' and a.answer_by <= now()
      union select a.location_id from partners.hold_ask a join partners.location l on l.id = a.location_id and l.asks_on where a.ended_why = 'no_answer' and a.done_at > now() - interval '1 hour' order by 1 loop
    perform 1 from partners.location l where l.id = r.id and l.asks_on for update skip locked;
    continue when not found;
    select (array_agg(x.id order by x.at desc))[1] into v_ask from (
      select a.id, coalesce(a.done_at, a.answer_by) as at, a.status in ('asked', 'ended') as missed from partners.hold_ask a join partners.location l on l.id = a.location_id
        where a.location_id = r.id and (a.status in ('yes', 'no') or a.ended_why = 'no_answer' or (a.status = 'asked' and a.answer_by <= now())) and coalesce(a.done_at, a.answer_by) > l.asks_since
        order by 2 desc, a.id limit 3) x having count(*) = 3 and bool_and(x.missed);
    if v_ask is not null then
      update partners.location set asks_on = false, asks_off_at = now() where id = r.id;
      perform partners.tell_shop(v_ask, 'asking_off');
    end if;
  end loop;
  -- 2. The late ones.
  perform partners.end_late_asks();
  -- 3. Holds that end soon. Someone who only just got their yes isn't told again.
  for r in select a.id, a.done_at, partners.remind_at(l, h.until) as at from partners.hold_ask a join partners.hold h on h.id = a.hold_id and h.status = 'held' and h.until > now() and h.until < now() + interval '9 days'
      join partners.location l on l.id = a.location_id where a.status = 'yes' and a.reminded_at is null and partners.remind_at(l, h.until) <= now() order by a.id limit 500 loop
    update partners.hold_ask set reminded_at = now() where id = r.id and reminded_at is null;
    if found and r.done_at < r.at then perform partners.tell_customer(r.id, 'ending'); end if;
  end loop;
end $$;

-- 6. Functions that now know about asks -----------------------------------------------------------
CREATE OR REPLACE FUNCTION partners.check_shop_country()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c geo.country;
begin
  select x.* into c from geo.country x join partners.business b on b.country = x.code where b.id = new.business_id;
  if tg_op = 'INSERT' or new.parish is distinct from old.parish then perform partners.check_area(c.code, new.parish); end if;
  if new.lat is not null and new.lng is not null and (tg_op = 'INSERT' or (new.lat, new.lng) is distinct from (old.lat, old.lng))
    and geo.country_at(new.lat, new.lng) is distinct from c.code then
    perform partners.fail_field('lat', format('Put the pin in %s', c.name));
  end if;
  -- Kept without the country code, however it was typed: with it, without it, or just the local part.
  if new.whatsapp is not null and (tg_op = 'INSERT' or new.whatsapp is distinct from old.whatsapp) then
    new.whatsapp := partners.local_phone(c.code, new.whatsapp);
    if new.whatsapp is null then perform partners.fail_field('whatsapp', format('Enter a number like %s', c.phone_example)); end if;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION partners.hold_totals(p_business uuid, p_shop uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('asking', (select count(*) from partners.hold_ask a where a.business_id = p_business and (p_shop is null or a.location_id = p_shop) and a.status = 'asked' and a.answer_by > now()), 'held', count(*) filter (where h.until > now()), 'ranOut', count(*) filter (where h.until <= now()),
    'missing', count(*) filter (where h.until > now() and partners.held_qty(h.stock_item_id) > i.on_hand))
  from partners.hold h join partners.stock_item i on i.id = h.stock_item_id
  where h.business_id = p_business and (p_shop is null or h.location_id = p_shop) and h.status = 'held' and h.until > now() - interval '24 hours';
$function$;

CREATE OR REPLACE FUNCTION partners.list_holds(p_actor uuid, p_business uuid, p_shop uuid, p_item uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform partners.read_role(p_actor, p_business);
  -- askable: a customer could ask right now, so an open app looks often.
  return jsonb_build_object('now', now(), 'askable', exists (select 1 from partners.location l join partners.business b on b.id = l.business_id where l.business_id = p_business and b.status = 'approved' and l.status = 'open' and l.on_plug and l.place_id is not null and l.asks_on and (partners.ask_times(l) ->> 'now')::boolean),
    'asks', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'itemId', i.id, 'name', i.name, 'brand', i.brand, 'partNumber', i.part_number, 'photo', partners.item_picture(i.id, i.part_master_id),
      'shopId', a.location_id, 'qty', a.qty, 'price', a.price_jmd, 'priceNow', i.price_jmd, 'customer', a.customer_name, 'phone', a.customer_phone, 'day', a.come_on, 'tomorrow', a.come_on > partners.today(p_business),
      'answerBy', a.answer_by, 'at', a.created_at, 'free', greatest(0, i.on_hand - partners.held_qty(i.id))) order by a.answer_by, a.id), '[]')
    from partners.hold_ask a join partners.stock_item i on i.id = a.stock_item_id
    where a.business_id = p_business and (p_shop is null or a.location_id = p_shop) and (p_item is null or a.stock_item_id = p_item) and a.status = 'asked' and a.answer_by > now()), 'holds', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'itemId', i.id, 'name', i.name, 'brand', i.brand, 'partNumber', i.part_number, 'photo', partners.item_picture(i.id, i.part_master_id),
      'shopId', h.location_id, 'qty', h.qty, 'price', h.price_jmd, 'customer', h.customer_name, 'phone', h.customer_phone, 'until', h.until, 'ranOut', h.until <= now(),
      'at', h.created_at, 'asked', exists (select 1 from partners.hold_ask a where a.hold_id = h.id), 'who', partners.person_name(h.created_by), 'onHand', i.on_hand, 'held', partners.held_qty(i.id)) order by h.until, h.created_at, h.id), '[]')
    from partners.hold h join partners.stock_item i on i.id = h.stock_item_id
    where h.business_id = p_business and (p_shop is null or h.location_id = p_shop) and (p_item is null or h.stock_item_id = p_item)
      and h.status = 'held' and h.until > now() - interval '24 hours'));
end $function$;

CREATE OR REPLACE FUNCTION partners.plug_shop(p_place text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('place', s.place_id, 'name', s.name, 'business', s.business, 'address', s.address, 'parish', s.parish, 'lat', s.lat, 'lng', s.lng,
    'phone', s.phone, 'whatsapp', s.whatsapp, 'hours', s.hours, 'days', s.days, 'asks', (select partners.ask_times(l) from partners.location l where l.id = s.shop_id and l.asks_on),
    'photo', (select jsonb_build_object('big', p.big_key, 'small', p.small_key, 'width', p.width, 'height', p.height)
      from partners.shop_photo f join partners.photo p on p.id = f.photo_id where f.location_id = s.shop_id and p.plug_answer = 'yes')) from partners.on_plug_shop s where s.place_id = p_place;
$function$;

CREATE OR REPLACE FUNCTION partners.plug_json(l partners.location)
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
      when l.lat is null then 'no_pin'
      when l.plug_refused_for = partners.plug_print(l) then 'no'
      when l.place_id is not null and l.plug_checked_for = partners.plug_print(l)
        and (select b.status from partners.business b where b.id = l.business_id) = 'approved' then 'showing'
      else 'waiting' end as state) x;
$function$;

CREATE OR REPLACE FUNCTION partners.plug_results(p_actor uuid, p_business uuid, p_shop uuid, p_last boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
-- "have": is it on this store's own shelves now. The longest word goes first, so the index on names is used.
declare l partners.location; v_week date := partners.week_start(now(), p_business) - case when p_last then 7 else 0 end; v_wanted jsonb;
begin
  perform partners.need_reports(p_actor, p_business);
  select * into l from partners.location x where x.id = p_shop and x.business_id = p_business;
  if l.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that shop.'); end if;
  with d as materialized (
    select s.query, s.part_id, v.make, v.model, count(*) as c from places.demand_search s left join public.vehicle_catalog v on v.id = s.variant_id
      where s.created_at > now() - interval '30 days' group by 1, 2, 3, 4),
  w as materialized (select * from partners.known_words(array(select d.query from d where d.part_id is null group by d.query order by sum(d.c) desc, d.query limit 5000))),
  want as (
    select 'part:' || d.part_id as k, d.part_id, m.name as shown, m.oem_part_number as number, m.manufacturer as maker, null::text[] as words, d.make, d.model, d.c
      from d join public.part_master m on m.id = d.part_id and m.catalog_decision = 'confirmed'
    union all
    select w.key, null, w.shown, null, null, w.words, d.make, d.model, d.c from d join w on w.query = d.query where d.part_id is null),
  top as (
    select want.k, want.part_id, (array_agg(want.shown order by want.c desc, length(want.shown) desc, want.shown collate "C" desc))[1] as shown, max(want.number) as number, max(want.maker) as maker, max(want.words) as words, want.make, want.model, sum(want.c) as c
      from want group by want.k, want.part_id, want.make, want.model order by sum(want.c) desc, 3, want.k, want.make, want.model limit 50)
  select coalesce(jsonb_agg(jsonb_build_object('key', concat_ws('|', t.k, t.make, t.model), 'name', upper(left(t.shown, 1)) || substr(t.shown, 2), 'number', t.number, 'maker', t.maker, 'make', t.make, 'model', t.model, 'count', t.c,
      'have', exists (select 1 from partners.stock_item i where i.business_id = p_business and i.archived_at is null and i.on_hand > 0
        and i.part_master_id = t.part_id)
      or exists (select 1 from partners.stock_item i where i.business_id = p_business and i.archived_at is null and i.on_hand > 0 and i.part_number_norm = upper(t.k))
      or exists (select 1 from partners.stock_item i where i.business_id = p_business and i.archived_at is null and i.on_hand > 0 and i.part_number_norm = any (t.numbers)
        and concat_ws(' ', i.name, i.brand, i.part_number_norm) ilike all (t.likes))
      or exists (select 1 from partners.stock_item i where i.business_id = p_business and i.archived_at is null and i.on_hand > 0
        and (i.name || ' ' || coalesce(i.brand, '')) ilike t.longest and (i.name || ' ' || coalesce(i.brand, '')) ilike all (t.likes))) order by t.c desc, t.shown, t.k, t.make, t.model), '[]')
    into v_wanted from (select top.*, (select '%' || x || '%' from unnest(top.words) x order by length(x) desc limit 1) as longest, array(select '%' || x || '%' from unnest(top.words) x) as likes,
      array(select upper(x) from unnest(top.words) x where x ~ '\d') as numbers from top) t;
  return jsonb_build_object('shopId', l.id, 'plug', partners.plug_json(l), 'place', case when partners.plug_json(l) ->> 'state' = 'showing' and l.status = 'open' then l.place_id end, 'open', l.status = 'open', 'from', v_week, 'to', v_week + 6,
    'counts', (select jsonb_build_object('look', coalesce(max(w.count) filter (where w.kind = 'look'), 0), 'call', coalesce(max(w.count) filter (where w.kind = 'call'), 0),
      'whatsapp', coalesce(max(w.count) filter (where w.kind = 'whatsapp'), 0), 'directions', coalesce(max(w.count) filter (where w.kind = 'directions'), 0)) from partners.plug_week w where w.location_id = l.id and w.week = v_week),
    'asks', (select jsonb_build_object('asked', count(*), 'yes', count(*) filter (where a.status = 'yes'), 'missed', count(*) filter (where a.ended_why = 'no_answer' or (a.status = 'asked' and a.answer_by <= now()))) from partners.hold_ask a
      where a.location_id = l.id and a.created_at >= partners.day_start(v_week, partners.tz(p_business)) and a.created_at < partners.day_start(v_week + 7, partners.tz(p_business))),
    'waiting', (select count(*) from (select ip.photo_id from partners.item_photo ip join partners.stock_item i on i.id = ip.stock_item_id and i.location_id = l.id and i.archived_at is null
      union select s.photo_id from partners.shop_photo s where s.location_id = l.id) x join partners.photo p on p.id = x.photo_id and p.plug_answer is null and p.stored_at is not null),
    'refused', (select coalesce(jsonb_agg(jsonb_build_object('photoId', x.id, 'small', x.small_key, 'why', x.plug_why, 'itemId', x.item, 'name', x.name) order by x.plug_answered_at desc, x.id), '[]') from (
      select p.*, r.item, r.name from (select ip.photo_id, i.id as item, i.name from partners.item_photo ip join partners.stock_item i on i.id = ip.stock_item_id and i.location_id = l.id and i.archived_at is null
        union all select s.photo_id, null, null from partners.shop_photo s where s.location_id = l.id) r join partners.photo p on p.id = r.photo_id and p.plug_answer = 'no'
      order by p.plug_answered_at desc, p.id limit 100) x),
    'wanted', v_wanted);
end $function$;

CREATE OR REPLACE FUNCTION partners.set_shop_plug(p_actor uuid, p_business uuid, p_shop uuid, d jsonb, p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb;
begin
  perform partners.need_member(p_actor, p_business, 'owner');
  v := partners.claim_request(p_actor, p_key, 'set_shop_plug');
  if v is not null then return v; end if;
  perform 1 from partners.location l where l.id = p_shop and l.business_id = p_business for update;
  perform partners.need_open_location(p_business, p_shop);
  update partners.location l set on_plug = case when d ? 'on' then (d ->> 'on')::boolean else l.on_plug end,
    asks_on = case when d ? 'asksOn' then (d ->> 'asksOn')::boolean else l.asks_on end,
    asks_since = case when (d ->> 'asksOn')::boolean and not l.asks_on then now() else l.asks_since end, asks_off_at = case when d ? 'asksOn' then null else l.asks_off_at end,
    whatsapp = case when d ? 'whatsapp' then d ->> 'whatsapp' else l.whatsapp end where l.id = p_shop;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('shopId', p_shop));
end $function$;

CREATE OR REPLACE FUNCTION partners.clean_up()
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  delete from partners.request_log where created_at < now() - interval '7 days';
  -- "10 a week from one connection" (partners.plug_count) needs its week. Everything else goes after 2 days.
  delete from partners.rate_count where window_start < now() - interval '2 days' and (key not like 'plug-week:%' or window_start < now() - interval '8 days');
  delete from partners.morning_email where created_at < now() - interval '30 days';
  -- Files that were checked but never loaded.
  delete from partners.upload_row r using partners.upload_batch b
    where b.id = r.batch_id and b.status in ('receiving', 'checked') and b.updated_at < now() - interval '7 days';
  update partners.upload_batch set status = 'failed' where status in ('receiving', 'checked') and updated_at < now() - interval '7 days';
  -- The numbers of a count that was thrown away.
  delete from partners.stock_count_line l using partners.stock_count c where c.id = l.count_id and c.status = 'thrown_away' and c.ended_at < now() - interval '30 days';
  -- A customer's name and phone go once their hold is over; what was held stays 90 days.
  update partners.hold h set status = 'ran_out', customer_name = null, customer_phone = null, ended_at = now()
    where h.status = 'held' and (h.until < now() - interval '24 hours' or exists (select 1 from partners.business b where b.id = h.business_id and b.status = 'closed'));
  delete from partners.hold_ask a where a.status <> 'asked' and a.created_at < now() - interval '90 days' and not exists (select 1 from partners.hold h where h.id = a.hold_id and h.status = 'held');
  delete from partners.hold where not exists (select 1 from partners.hold_ask a where a.hold_id = hold.id) and status <> 'held' and ended_at < now() - interval '90 days';
  -- What Roam Plug brought, and what nobody had: 12 months.
  delete from partners.plug_week where week < (now() - interval '12 months')::date;
  delete from places.demand_search where created_at < now() - interval '12 months';
$function$;

CREATE OR REPLACE FUNCTION partners.clean_business(p_business uuid, p_max integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_left integer := p_max; n integer; r record; v_requests uuid[];
begin
  -- What it asked Roam for. A number nobody else asks for goes too.
  with q as (delete from partners.part_request q where q.stock_item_id in (select x.stock_item_id from partners.part_request x where x.business_id = p_business order by x.stock_item_id limit v_left) returning q.request_id)
  select array_agg(distinct q.request_id), count(*) into v_requests, n from q;
  v_left := v_left - n;
  perform partners.drop_lonely_request(x) from unnest(v_requests) x;
  -- Table, its own key, what goes first. Moves point back at older moves, and price changes at older ones: newest first.
  for r in select * from (values
      (1, 'cleanup_notice', 'id', 'id'), (2, 'morning_email', 'id', 'id'), (3, 'hold_ask', 'id', 'id'), (4, 'hold', 'id', 'id'),
      (5, 'item_photo', '(stock_item_id, photo_id)', 'stock_item_id'), -- the photos' files and rows go with the photo clean-up
      (6, 'stock_count_line', '(count_id, stock_item_id)', 'count_id'), (7, 'price_log', 'id', 'id'), (8, 'stock_move', 'id', 'seq desc'),
      (9, 'late_sale', 'id', 'id'), (10, 'sale', 'id', 'id'), (11, 'price_change', 'id', 'created_at desc, id desc'), (12, 'stock_count', 'id', 'id'),
      (13, 'upload_row', '', ''), (14, 'upload_batch', 'id', 'id'), (15, 'stock_item', 'id', 'id'), (16, 'supplier', 'id', 'id'),
      (17, 'invite', 'id', 'id'), (18, 'member', 'id', 'id'), (19, 'business_section', '(business_id, section)', 'section'),
      (20, 'shop_photo', 'location_id', 'location_id'), (21, 'plug_week', '(location_id, week, kind)', 'week'), (22, 'location', 'id', 'id')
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
end $function$;

-- 7. The timer ------------------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron missing; late asks are not ended';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'partners-hold-asks';
  perform cron.schedule('partners-hold-asks', '*/5 * * * *', 'select partners.run_hold_asks(); select private.invoke_partners_hold_asks()'); -- only calls the server when something is waiting to be sent
end $$;

-- 8. Only the server can call these ---------------------------------------------------------------
revoke all on function partners.local_phone(text, text), partners.money_text(uuid, numeric), partners.shop_day(partners.location, date), partners.ask_times(partners.location),
  partners.ask_state(partners.hold_ask, partners.hold), partners.until_text(timestamptz, text), partners.tell_customer(uuid, text), partners.tell_shop(uuid, text), partners.send_ask_notices(),
  partners.take_ask_notices(integer), partners.finish_ask_notice(uuid), partners.plug_ask_hold(uuid, jsonb, text), partners.plug_my_holds(uuid, uuid), partners.plug_cancel_hold(uuid, uuid, text),
  partners.forget_customer(), partners.lock_ask(uuid, uuid), partners.answer_ask_yes(uuid, uuid, uuid, jsonb, text), partners.answer_ask_no(uuid, uuid, uuid, text, text),
  partners.asked_hold_changed(), partners.end_asks_of_gone_shop(), partners.end_late_asks(uuid), partners.remind_at(partners.location, timestamptz), partners.run_hold_asks()
  from public, anon, authenticated, service_role;
grant execute on function partners.take_ask_notices(integer), partners.finish_ask_notice(uuid), partners.plug_ask_hold(uuid, jsonb, text), partners.plug_my_holds(uuid, uuid), partners.plug_cancel_hold(uuid, uuid, text),
  partners.answer_ask_yes(uuid, uuid, uuid, jsonb, text), partners.answer_ask_no(uuid, uuid, uuid, text, text) to service_role;
notify pgrst, 'reload schema';
