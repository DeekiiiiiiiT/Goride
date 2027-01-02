-- A shop open round the clock can be asked to hold a part right through midnight (docs/plans/plug-store-stock.md §16).
-- Before, midnight counted as closing time, so nobody could ask from 11:30 pm. The Partners app writes such a day as 00:00 to 23:59.
-- Undo: put partners.ask_times and partners.plug_ask_hold back as in 20261227032207, then drop partners.open_until.

-- When the shop next closes, if p_at falls in a day's opening hours. A day that runs to midnight joins one that starts at midnight.
create function partners.open_until(l partners.location, p_at timestamptz) returns timestamptz language sql stable set search_path = '' as $$
  select case when upper(t.d) >= m.midnight - interval '1 minute' and lower(n.d) = m.midnight then upper(n.d) else upper(t.d) end
  from (select z, (p_at at time zone z)::date as day from partners.tz(l.business_id) z) x
    cross join lateral (select (x.day + 1)::timestamp at time zone x.z as midnight) m
    cross join lateral (select partners.shop_day(l, x.day) as d) t
    cross join lateral (select partners.shop_day(l, x.day + 1) as d) n
  where lower(t.d) <= p_at;
$$;

-- Can someone ask now? The shop is open, with 30 minutes or more left. Otherwise: from when. Null: never, it has no hours.
create or replace function partners.ask_times(l partners.location) returns jsonb language sql stable set search_path = '' as $$
  select case when x.now or x.next is not null then jsonb_build_object('now', x.now, 'tomorrow', partners.shop_day(l, x.today + 1) is not null, 'from', case when not x.now then x.next end) end
  from (select t.today,
      coalesce(now() <= partners.open_until(l, now()) - interval '30 minutes', false) as now,
      (select min(lower(partners.shop_day(l, t.today + n))) from generate_series(0, 7) n where lower(partners.shop_day(l, t.today + n)) > now()) as next
    from (select partners.today(l.business_id) as today) t) x;
$$;

-- As before, but an ask for today that can be answered after midnight is for the day that starts then, so a late yes still works.
create or replace function partners.plug_ask_hold(p_user uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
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
    values (b.id, l.id, o.id, p_user, (d ->> 'qty')::integer, o.price_jmd, btrim(d ->> 'name'), v_phone, greatest(v_today + v_tomorrow::integer, ((now() + interval '30 minutes') at time zone partners.tz(b.id))::date), now() + interval '30 minutes') returning id into v_id;
  perform partners.tell_shop(v_id, 'asked');
  return partners.finish_request(p_user, p_key, jsonb_build_object('id', v_id));
end $$;

revoke all on function partners.open_until(partners.location, timestamptz) from public, anon, authenticated, service_role;
