-- Look first, then prices to tick: photos of a problem, a shop's price lists, and the customer's answer. Plan: docs/plans/plug-mechanics.md §6 R15, R28 to R36, R44, §7.2.
-- The tables job_quote and job_line, and the rules they keep, came with the orders.

-- 1. Photos ---------------------------------------------------------------------------------------
-- Of the problem (the customer's) or on a priced job (the shop's). Private: the server gives a link that lasts 10 minutes.
create table partners.job_photo (
  id uuid primary key default gen_random_uuid(),
  who text not null check (who in ('customer', 'shop')),
  by_user uuid not null,
  -- Emptied when its order goes. The nightly clean-up takes the files, then this row.
  order_id uuid references partners.job_order (id) on delete set null,
  line_id uuid references partners.job_line (id) on delete set null,
  place smallint,
  big_key text not null check (big_key ~ '^jobs/[0-9a-f-]{36}\.(webp|jpg|png)$'),
  small_key text not null check (small_key ~ '^jobs/[0-9a-f-]{36}-s\.(webp|jpg|png)$'),
  width integer not null check (width between 1 and 1600),
  height integer not null check (height between 1 and 1600),
  bytes integer not null check (bytes between 1 and 1572864),
  request_key text not null,
  request_print text not null,
  created_at timestamptz not null default now(),
  stored_at timestamptz,
  -- Nobody can open it from then on.
  gone_at timestamptz,
  clean_tried_at timestamptz,
  unique (by_user, request_key),
  constraint photo_line_is_shops check (line_id is null or who = 'shop')
);
create index job_photo_order_idx on partners.job_photo (order_id) where order_id is not null;
create index job_photo_line_idx on partners.job_photo (line_id) where line_id is not null;
create index job_photo_loose_idx on partners.job_photo (created_at) where order_id is null or line_id is null;
create index job_photo_gone_idx on partners.job_photo (gone_at) where gone_at is not null;
alter table partners.job_photo enable row level security;
revoke all on partners.job_photo from public, anon, authenticated, service_role;

-- When its files can go: it was erased, its order went, it was never sent in an order (a day), or never put on a list (a week: a list can wait on a phone).
create function partners.job_photo_over(p partners.job_photo) returns boolean language sql stable set search_path = '' as $$
  select p.gone_at is not null or (p.order_id is null and p.created_at < now() - interval '24 hours') or (p.who = 'shop' and p.line_id is null and p.created_at < now() - interval '7 days');
$$;
create function partners.job_photos_json(p_order uuid, p_line uuid) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'big', p.big_key, 'small', p.small_key, 'width', p.width, 'height', p.height) order by p.place, p.id), '[]') from partners.job_photo p
    where p.gone_at is null and p.stored_at is not null and case when p_line is null then p.order_id = p_order and p.who = 'customer' else p.line_id = p_line end;
$$;

-- Whatever erases an order's details takes its photos in the same step.
create function partners.erased_order_photos() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update partners.job_photo p set gone_at = now() where p.order_id = new.id and p.gone_at is null;
  return null;
end $$;
create trigger job_order_erases_photos after update of details_erased_at on partners.job_order for each row when (new.details_erased_at is not null and old.details_erased_at is null) execute function partners.erased_order_photos();
-- Ones not sent in an order yet go with the account.
create function partners.forget_order_photos() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update partners.job_photo p set gone_at = now() where p.by_user = old.user_id and p.who = 'customer' and p.gone_at is null;
  return old;
end $$;
create trigger profile_forgets_order_photos before delete on explorer.profile for each row execute function partners.forget_order_photos();

-- p_business and p_order: a shop's, for a price list. Neither: a customer's, for an order not sent yet.
create function partners.start_job_photo(p_actor uuid, p_business uuid, p_order uuid, p jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare x partners.job_photo; o partners.job_order; v_id uuid := gen_random_uuid(); v_key text := split_part(p_key, '|', 1); v_print text := split_part(p_key, '|', 2);
begin
  if p_key is null or length(v_key) not between 8 and 100 then perform partners.fail('422', 'request_key', 'Something went wrong. Close this and try again.'); end if;
  if p_business is not null then
    perform partners.need_member(p_actor, p_business, 'staff');
    o := partners.lock_order(p_order, p_business, null);
    if partners.order_state(o) not in ('at_shop', 'working') then perform partners.order_moved(o); end if;
  else perform pg_advisory_xact_lock(hashtextextended('job_order:' || p_actor, 0));
  end if;
  select * into x from partners.job_photo y where y.by_user = p_actor and y.request_key = v_key;
  if x.id is not null then
    if x.request_print <> v_print or x.gone_at is not null or (p_business is not null and x.order_id is distinct from p_order) then perform partners.fail('409', 'request_key_reused', 'Something went wrong. Close this and try again.'); end if;
    if x.stored_at is null then update partners.job_photo y set created_at = now() where y.id = x.id; end if;
    return jsonb_build_object('done', x.stored_at is not null, 'photoId', x.id, 'big', x.big_key, 'small', x.small_key);
  end if;
  if p_business is null and (select count(*) from partners.job_photo y where y.by_user = p_actor and y.who = 'customer' and y.order_id is null and y.gone_at is null and y.created_at > now() - interval '24 hours') >= 12 then
    perform partners.fail('409', 'too_many_photos', 'That''s a lot of photos. Try again tomorrow, or send it without.');
  end if;
  if p_business is not null and (select count(*) from partners.job_photo y where y.order_id = p_order and y.who = 'shop' and y.gone_at is null) >= 100 then perform partners.fail('409', 'too_many_photos', 'This job has all the photos it can hold.'); end if;
  insert into partners.job_photo (id, who, by_user, order_id, big_key, small_key, width, height, bytes, request_key, request_print)
    values (v_id, case when p_business is null then 'customer' else 'shop' end, p_actor, p_order, 'jobs/' || v_id || '.' || (p ->> 'big'), 'jobs/' || v_id || '-s.' || (p ->> 'small'), (p ->> 'width')::integer, (p ->> 'height')::integer, (p ->> 'bytes')::integer, v_key, v_print) returning * into x;
  return jsonb_build_object('done', false, 'photoId', x.id, 'big', x.big_key, 'small', x.small_key);
end $$;
create function partners.finish_job_photo(p_actor uuid, p_photo uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare x partners.job_photo;
begin
  update partners.job_photo y set stored_at = coalesce(y.stored_at, now()) where y.id = p_photo and y.by_user = p_actor and y.gone_at is null returning * into x;
  if x.id is null then perform partners.fail('409', 'photo_gone', 'Add the photo again.'); end if;
  return jsonb_build_object('id', x.id, 'big', x.big_key, 'small', x.small_key, 'width', x.width, 'height', x.height);
end $$;
create function partners.take_unused_job_photos(p_max integer) returns jsonb language sql security definer set search_path = '' as $$
  with t as (select p.id from partners.job_photo p where partners.job_photo_over(p) and (p.clean_tried_at is null or p.clean_tried_at < now() - interval '12 hours') order by p.clean_tried_at nulls first, p.created_at limit p_max for update skip locked),
    u as (update partners.job_photo p set clean_tried_at = now(), gone_at = coalesce(p.gone_at, now()) from t where p.id = t.id returning p.id, p.big_key, p.small_key)
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'keys', jsonb_build_array(u.big_key, u.small_key))), '[]') from u;
$$;
create function partners.drop_job_photos(p_ids uuid[]) returns integer language sql security definer set search_path = '' as $$
  with d as (delete from partners.job_photo p where p.id = any (p_ids) and p.gone_at is not null returning 1) select count(*)::integer from d;
$$;
-- Copied from its newest version, with the photos of orders.
create or replace function private.invoke_partners_photo_clean_up() returns bigint
language plpgsql security definer set search_path to 'public', 'extensions', 'net', 'private' as $$
declare secret text; req_id bigint;
begin
  if not exists (select 1 from partners.photo p where p.created_at < now() - interval '24 hours' and not partners.photo_used(p.id)) and not exists (select 1 from partners.job_photo p where partners.job_photo_over(p)) then return null; end if;
  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then raise exception 'fleet_cron_secret missing'; end if;
  select net.http_post(
    url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/partners/jobs/photo-clean-up',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) into req_id;
  return req_id;
end $$;

-- 2. Price lists ----------------------------------------------------------------------------------
-- What they pay if every job agreed is done, with these too. The checking fee is off when it comes off for a fix, and there's a fix.
create function partners.order_if_done(p_order uuid, p_more uuid[] default '{}') returns numeric language sql stable set search_path = '' as $$
  with a as (select x.id, x.total_jmd, x.quote_id from partners.job_line x where x.order_id = p_order and (x.answer = 'yes' or x.id = any (p_more))
      and not exists (select 1 from partners.job_line n where n.replaces_line_id = x.id and (n.answer = 'yes' or n.id = any (p_more))))
  select coalesce((select sum(a.total_jmd) from a), 0) + case when o.fee_off_if_fixed and exists (select 1 from a where a.quote_id is not null) then 0 else coalesce(o.fee_jmd, 0) end from partners.job_order o where o.id = p_order;
$$;

-- The lists still waiting or answered, with the photos, for one order. The customer's photos of the problem too.
create function partners.order_lists(p_order uuid, p_shop boolean) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('photos', partners.job_photos_json(p_order, null), 'ifDone', partners.order_if_done(p_order), 'lists', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'no', q.no, 'state', q.state, 'sentAt', q.sent_at, 'answeredAt', q.answered_at,
      'jobs', (select coalesce(jsonb_agg(partners.line_json(x) || jsonb_build_object('photos', partners.job_photos_json(p_order, x.id)) order by array_position(array['unsafe', 'soon', 'wait'], x.urgency), x.sort, x.id), '[]') from partners.job_line x where x.quote_id = q.id))
      || case when p_shop then jsonb_build_object('by', partners.person_name(q.sent_by)) else '{}' end order by q.no desc), '[]') from partners.job_quote q where q.order_id = p_order and q.state in ('open', 'answered')));
$$;

-- Everything a shop can put a price on.
create function partners.job_kinds(p_actor uuid, p_business uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.read_role(p_actor, p_business);
  return (select coalesce(jsonb_agg(jsonb_build_object('kind', k.code, 'name', k.name) order by k.sort), '[]') from partners.service_kind k where k.is_on);
end $$;

-- d: { jobs: [{ kind, words, price, partsPrice, workPrice, condition, urgency, instead, photos: [id] }] }, 1 to 12.
create function partners.shop_send_prices(p_actor uuid, p_business uuid, p_order uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; o partners.job_order; v_quote uuid; v_line uuid; j jsonb; n integer := 0; v_photos uuid[]; v_instead uuid; v_old uuid[] := '{}'; v_all uuid[] := '{}';
begin
  perform partners.need_member(p_actor, p_business, 'staff');
  v := partners.claim_request(p_actor, p_key, 'shop_order_prices');
  if v is not null then return v; end if;
  o := partners.lock_order(p_order, p_business, null);
  if partners.order_state(o) not in ('at_shop', 'working') then perform partners.order_moved(o); end if;
  if exists (select 1 from partners.job_quote q where q.order_id = o.id and q.state = 'open') then perform partners.fail('409', 'list_open', 'They''re still looking at the last prices. Take those back first.'); end if;
  if jsonb_array_length(d -> 'jobs') not between 1 and 12 then perform partners.fail_field('jobs', 'Add 1 to 12 jobs'); end if;
  insert into partners.job_quote (order_id, no, sent_by) values (o.id, coalesce((select max(q.no) from partners.job_quote q where q.order_id = o.id), 0) + 1, p_actor) returning id into v_quote;
  for j in select x from jsonb_array_elements(d -> 'jobs') x loop
    n := n + 1; v_instead := (j ->> 'instead')::uuid;
    if not exists (select 1 from partners.service_kind k where k.code = j ->> 'kind' and k.is_on) then perform partners.fail_field('kind', 'Pick what kind of job it is'); end if;
    if v_instead is not null then
      -- Only a job they agreed to, that nothing took the place of, and once.
      if v_instead = any (v_old) or not exists (select 1 from partners.job_line x where x.id = v_instead and x.order_id = o.id and x.answer = 'yes' and not exists (select 1 from partners.job_line w where w.replaces_line_id = x.id and w.answer = 'yes')) then
        perform partners.fail('409', 'jobs_changed', 'The agreed jobs just changed. Look again.');
      end if;
      v_old := v_old || v_instead;
    end if;
    insert into partners.job_line (order_id, quote_id, sort, kind, words, total_jmd, parts_jmd, labour_jmd, part_condition, urgency, replaces_line_id)
      values (o.id, v_quote, n, j ->> 'kind', j ->> 'words', (j ->> 'price')::numeric, (j ->> 'partsPrice')::numeric, (j ->> 'workPrice')::numeric, j ->> 'condition', coalesce(j ->> 'urgency', 'soon'), v_instead) returning id into v_line;
    v_photos := array(select x::uuid from jsonb_array_elements_text(coalesce(j -> 'photos', '[]')) x);
    if cardinality(v_photos) > 0 then
      -- This shop's, for this order, and not on a list that still counts.
      if cardinality(v_photos) > 3 or v_photos && v_all or (select count(*) from partners.job_photo p where p.id = any (v_photos) and p.who = 'shop' and p.order_id = o.id and p.stored_at is not null and p.gone_at is null
          and (p.line_id is null or exists (select 1 from partners.job_line x join partners.job_quote q on q.id = x.quote_id where x.id = p.line_id and q.state in ('taken_back', 'ended')))) <> cardinality(v_photos) then
        perform partners.fail('409', 'photo_gone', 'A photo is gone. Add it again.', jsonb_build_object('job', n));
      end if;
      v_all := v_all || v_photos;
      update partners.job_photo p set line_id = v_line, place = array_position(v_photos, p.id) where p.id = any (v_photos);
    end if;
  end loop;
  update partners.job_order x set moved_at = clock_timestamp(), shop_nudges = 0, customer_nudges = 0 where x.id = o.id;
  perform partners.note_order(o.id, 'prices', 'shop', p_actor); perform partners.tell_orderer(o.id, 'prices', v_quote::text);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('orderId', o.id, 'listId', v_quote));
end $$;

-- A shop Roam paused can still take a list back.
create function partners.shop_take_back(p_actor uuid, p_business uuid, p_order uuid, p_quote uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; o partners.job_order; q partners.job_quote;
begin
  perform partners.need_member(p_actor, p_business, 'staff', true);
  v := partners.claim_request(p_actor, p_key, 'shop_order_take_back');
  if v is not null then return v; end if;
  o := partners.lock_order(p_order, p_business, null);
  select * into q from partners.job_quote x where x.id = p_quote and x.order_id = o.id for update;
  if q.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  if q.state = 'answered' then perform partners.fail('409', 'answered', 'They just answered these prices.'); end if;
  if q.state <> 'open' then perform partners.order_moved(o); end if;
  update partners.job_quote x set state = 'taken_back', ended_at = clock_timestamp() where x.id = q.id;
  update partners.job_order x set moved_at = clock_timestamp() where x.id = o.id;
  perform partners.note_order(o.id, 'prices_back', 'shop', p_actor);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('orderId', o.id));
end $$;

-- d: { yes: [line ids], total }. The total on their screen must be ours, or nothing is saved. Whole jobs only.
create function partners.plug_answer_prices(p_user uuid, p_order uuid, p_quote uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; o partners.job_order; q partners.job_quote; v_yes uuid[] := array(select distinct x::uuid from jsonb_array_elements_text(d -> 'yes') x); v_total numeric;
begin
  v := partners.claim_request(p_user, p_key, 'plug_order_prices');
  if v is not null then return v; end if;
  o := partners.lock_order(p_order, null, p_user);
  select * into q from partners.job_quote x where x.id = p_quote and x.order_id = o.id for update;
  if q.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  if q.state = 'answered' then perform partners.fail('409', 'answered', 'You already answered these prices.'); end if;
  if q.state = 'taken_back' then perform partners.fail('409', 'list_changed', 'The shop is changing its prices.'); end if;
  if q.state = 'ended' or partners.order_state(o) not in ('at_shop', 'working') then
    perform partners.fail('409', 'list_ended', case when o.ready_at is not null then 'This price list ended when the car was marked ready.' else 'This price list has ended.' end);
  end if;
  if (select count(*) from partners.job_line x where x.quote_id = q.id and x.id = any (v_yes)) <> cardinality(v_yes) then perform partners.fail('409', 'list_changed', 'The prices just changed. Look again.'); end if;
  v_total := partners.order_if_done(o.id, v_yes);
  if (d ->> 'total')::numeric is distinct from v_total then perform partners.fail('409', 'total_wrong', 'The total just changed. Look again.', jsonb_build_object('total', v_total)); end if;
  update partners.job_quote x set state = 'answered', answered_at = clock_timestamp(), answered_by = p_user where x.id = q.id;
  update partners.job_line x set answer = case when x.id = any (v_yes) then 'yes' else 'no' end where x.quote_id = q.id;
  update partners.job_order x set agreed_jmd = partners.order_agreed(x.id), moved_at = clock_timestamp(), shop_nudges = 0, customer_nudges = 0 where x.id = o.id;
  perform partners.note_order(o.id, case when cardinality(v_yes) > 0 then 'prices_yes' else 'prices_no' end, 'customer');
  perform partners.tell_garage(o.id, case when cardinality(v_yes) > 0 then 'prices_yes' else 'prices_no' end, q.id::text);
  return partners.finish_request(p_user, p_key, jsonb_build_object('id', o.id));
end $$;

-- 3. The same as before, with photos and lists ----------------------------------------------------
create or replace function partners.plug_place_order(p_user uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; l partners.location; b partners.business; s record; x partners.shop_service; v_size text := d ->> 'size'; v_new jsonb := '{}'; v_changed boolean := false; v_gone jsonb := '[]'; v_phone text; v_by timestamptz; v_at timestamptz := (d ->> 'at')::timestamptz; h record;
  v_id uuid; v_photos uuid[] := '{}'; v_code text; v_problem jsonb := nullif(d -> 'problem', 'null'); v_vehicle uuid := (d -> 'car' ->> 'vehicleId')::uuid; v_make text; v_model text; v_year integer; v_plate text; v_key text; v_n integer := 0; v_agreed numeric := 0; v_wants text[] := '{}';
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
  -- Photos of the problem: their own, sent just before, and in no order yet.
  if v_problem is not null then v_photos := array(select y.id::uuid from jsonb_array_elements_text(coalesce(v_problem -> 'photos', '[]')) y(id)); end if;
  if (select count(*) from partners.job_photo p where p.id = any (v_photos) and p.who = 'customer' and p.by_user = p_user and p.order_id is null and p.stored_at is not null and p.gone_at is null) <> cardinality(v_photos) then
    perform partners.fail('409', 'photo_gone', 'Add your photos again.');
  end if;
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
  update partners.job_photo p set order_id = v_id, place = array_position(v_photos, p.id) where p.id = any (v_photos);
  update partners.job_order o set agreed_jmd = partners.order_agreed(o.id) where o.id = v_id;
  perform partners.note_order(v_id, 'asked', 'customer', null, v_at);
  perform partners.tell_garage(v_id, 'asked', '1');
  return partners.finish_request(p_user, p_key, jsonb_build_object('id', v_id, 'code', v_code));
end $$;
create or replace function partners.plug_my_orders(p_user uuid, p_order uuid default null, p_after timestamptz default null, p_all boolean default false) returns jsonb language sql stable security definer set search_path = '' as $$
  with mine as (select o as r, o.id, o.asked_at, o.ended_at is null and partners.order_is_open(o) as open from partners.job_order o where o.user_id = p_user and (p_order is null or o.id = p_order) and (p_after is null or o.asked_at < p_after)
      order by (o.ended_at is null and partners.order_is_open(o)) and p_after is null and not p_all desc, o.asked_at desc limit case when p_all then 5000 else 20 end)
  select coalesce(jsonb_agg(partners.order_json(m.r) || jsonb_build_object('open', m.open, 'plate', (m.r).plate, 'savedCar', (m.r).vehicle_id is not null, 'asking', (m.r).customer_nudges > 0 and (m.r).state in ('at_shop', 'working', 'ready'),
      'name', (m.r).customer_name, 'phone', (m.r).customer_phone,
      'shop', jsonb_build_object('name', (m.r).shop_name) || coalesce((select jsonb_build_object('place', l.place_id, 'address', l.address, 'parish', l.parish, 'lat', l.lat, 'lng', l.lng, 'phone', l.phone, 'whatsapp', l.whatsapp, 'photo', partners.front_photo(l.id),
          'onPlug', exists (select 1 from partners.on_plug_garage g where g.shop_id = l.id)) from partners.location l where l.id = (m.r).location_id), '{}'),
      'events', case when p_order is not null then (select coalesce(jsonb_agg(jsonb_build_object('what', e.what, 'who', e.who, 'time', e.time_at, 'at', e.at) order by e.id), '[]') from partners.job_event e where e.order_id = m.id) end)
      || case when p_order is not null then partners.order_lists(m.id, false) else '{}' end
      order by m.open and p_after is null and not p_all desc, m.asked_at desc), '[]') from mine m;
$$;
create or replace function partners.shop_order(p_actor uuid, p_business uuid, p_order uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare o partners.job_order;
begin
  perform partners.read_role(p_actor, p_business);
  select * into o from partners.job_order x where x.id = p_order and x.business_id = p_business;
  if o.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  return jsonb_build_object('now', now(), 'order', partners.shop_order_json(o, true) || partners.order_lists(o.id, true));
end $$;

-- 4. Only the server can call these ---------------------------------------------------------------
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'partners' and p.proname in ('job_photo_over', 'job_photos_json', 'erased_order_photos', 'forget_order_photos', 'start_job_photo', 'finish_job_photo', 'take_unused_job_photos', 'drop_job_photos',
      'order_if_done', 'order_lists', 'job_kinds', 'shop_send_prices', 'shop_take_back', 'plug_answer_prices') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;
grant execute on function partners.start_job_photo(uuid, uuid, uuid, jsonb, text), partners.finish_job_photo(uuid, uuid), partners.take_unused_job_photos(integer), partners.drop_job_photos(uuid[]), partners.job_kinds(uuid, uuid),
  partners.shop_send_prices(uuid, uuid, uuid, jsonb, text), partners.shop_take_back(uuid, uuid, uuid, uuid, text), partners.plug_answer_prices(uuid, uuid, uuid, jsonb, text) to service_role;
notify pgrst, 'reload schema';
