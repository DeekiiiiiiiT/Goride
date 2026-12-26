-- Roam Plug, step 2 of "any country" (docs/plans/roam-plug-revamp.md §10): a store is in a country, and its
-- clock, week, phone numbers, areas and pin rule come from there. Every store today is in Jamaica and nothing
-- changes for it. The morning emails and Roam's own admin log stay on Roam's clock (Jamaica).

-- 1. What the country pack still needed ------------------------------------------------------------
alter table geo.country
  -- The areas a store can pick, spelled the way people there spell them. Empty while a country is being built.
  add column areas text[] not null default '{}',
  -- How to spot a phone number inside someone's words, and inside a part number (which has long numbers of its own).
  add column phone_in_text text not null default '\d[\d .()-]{7,}\d',
  add column phone_in_code text not null default '\+\d[\d .()-]{7,}\d';

update geo.country set
  areas = array['Kingston', 'St Andrew', 'St Thomas', 'Portland', 'St Mary', 'St Ann', 'Trelawny', 'St James', 'Hanover', 'Westmoreland', 'St Elizabeth', 'Manchester', 'Clarendon', 'St Catherine'],
  phone_pattern = '^(876|658)[2-9][0-9]{6}$',
  phone_in_text = '(876|658)[ .)-]*\d{3}[ .-]?\d{4}(\D|$)',
  phone_in_code = '(876|658)[ .)-]*\d{3}[ .-]\d{4}(\D|$)'
where code = 'JM';

-- 2. A store's country, and what follows from it ---------------------------------------------------
alter table partners.business add column country text not null default 'JM' references geo.country (code);
comment on column partners.business.country is 'One store, one country. All its shops are in it.';

create function partners.tz(p_business uuid) returns text
language sql stable set search_path = '' as $$
  select c.time_zone from partners.business b join geo.country c on c.code = b.country where b.id = p_business;
$$;
create function partners.today(p_business uuid) returns date
language sql stable set search_path = '' as $$ select (now() at time zone partners.tz(p_business))::date; $$;
create function partners.day_start(p_day date, p_tz text) returns timestamptz
language sql immutable set search_path = '' as $$ select p_day::timestamp at time zone p_tz; $$;
-- The first day of the week that holds this moment, where the store is.
create function partners.week_start(p_at timestamptz, p_business uuid) returns date
language sql stable set search_path = '' as $$
  select d.day - ((extract(isodow from d.day)::integer - c.week_starts_on + 7) % 7)
  from partners.business b join geo.country c on c.code = b.country
  cross join lateral (select (p_at at time zone c.time_zone)::date as day) d
  where b.id = p_business;
$$;

-- 3. The rules that had Jamaica written in ----------------------------------------------------------
alter table partners.business drop constraint business_parish_check, add constraint business_parish_check check (length(btrim(parish)) between 1 and 60);
alter table partners.location drop constraint location_parish_check, add constraint location_parish_check check (length(btrim(parish)) between 1 and 60);
alter table partners.location drop constraint location_whatsapp_check, add constraint location_whatsapp_check check (whatsapp ~ '^[0-9]{4,14}$');
alter table partners.location drop constraint location_in_jamaica, add constraint location_whole_pin check ((lat is null) = (lng is null));

-- Says no, and which box on the form it is about.
create function partners.fail_field(p_field text, p_message text) returns void
language plpgsql set search_path = '' as $$
begin perform partners.fail('422', p_field, p_message, jsonb_build_object('fieldErrors', jsonb_build_object(p_field, p_message))); end $$;

create function partners.check_area(p_country text, p_area text) returns void
language plpgsql stable set search_path = '' as $$
declare c geo.country;
begin
  select * into c from geo.country x where x.code = p_country;
  if cardinality(c.areas) > 0 and not p_area = any (c.areas) then perform partners.fail_field('parish', format('Pick a %s.', lower(c.area_name))); end if;
end $$;

create function partners.check_business_country() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.country <> old.country and exists (select 1 from partners.location l where l.business_id = new.id) then
    perform partners.fail('409', 'has_shops', 'This store already has shops, so its country can''t change.');
  end if;
  perform partners.check_area(new.country, new.parish);
  return new;
end $$;
create trigger business_fits_country before insert or update of country, parish on partners.business
  for each row execute function partners.check_business_country();

create function partners.check_shop_country() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c geo.country; d text;
begin
  select x.* into c from geo.country x join partners.business b on b.country = x.code where b.id = new.business_id;
  if tg_op = 'INSERT' or new.parish is distinct from old.parish then perform partners.check_area(c.code, new.parish); end if;
  if new.lat is not null and new.lng is not null and (tg_op = 'INSERT' or (new.lat, new.lng) is distinct from (old.lat, old.lng))
    and geo.country_at(new.lat, new.lng) is distinct from c.code then
    perform partners.fail_field('lat', format('Put the pin in %s', c.name));
  end if;
  -- Kept without the country code, however it was typed: with it, without it, or just the local part.
  if new.whatsapp is not null and (tg_op = 'INSERT' or new.whatsapp is distinct from old.whatsapp) then
    d := regexp_replace(new.whatsapp, '\D', '', 'g');
    new.whatsapp := case when d ~ c.phone_pattern then d
      when d like c.dial_code || '%' and substr(d, length(c.dial_code) + 1) ~ c.phone_pattern then substr(d, length(c.dial_code) + 1)
      when c.local_area_code || d ~ c.phone_pattern then c.local_area_code || d end;
    if new.whatsapp is null then perform partners.fail_field('whatsapp', format('Enter a number like %s', c.phone_example)); end if;
  end if;
  return new;
end $$;
create trigger location_fits_country before insert or update of parish, lat, lng, whatsapp on partners.location
  for each row execute function partners.check_shop_country();

revoke all on function partners.tz(uuid), partners.today(uuid), partners.day_start(date, text), partners.week_start(timestamptz, uuid),
  partners.fail_field(text, text), partners.check_area(text, text), partners.check_business_country(), partners.check_shop_country() from public, anon, authenticated, service_role;

-- 4. The same functions as before, on the store's own clock and with its own phone numbers -----------
CREATE OR REPLACE FUNCTION partners.list_moves(p_actor uuid, p_business uuid, f jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text; v_rows jsonb; v_next jsonb; v_q text := nullif(btrim(f ->> 'q'), '');
  v_limit int := least(greatest(coalesce((f ->> 'limit')::int, 50), 1), 100);
  v_from timestamptz := (f ->> 'from')::date::timestamp at time zone (select partners.tz(p_business));
  v_to timestamptz := ((f ->> 'to')::date + 1)::timestamp at time zone (select partners.tz(p_business));
begin
  v_role := partners.read_role(p_actor, p_business);
  with r as (
    select m as move, m.created_at, m.seq, row_number() over (order by m.created_at desc, m.seq desc) as n
    from partners.stock_move m
    where m.business_id = p_business
      and (f -> 'kinds' is null or (f -> 'kinds') ? m.kind)
      and (v_from is null or m.created_at >= v_from) and (v_to is null or m.created_at < v_to)
      and (f ->> 'who' is null or m.created_by = (f ->> 'who')::uuid)
      and (f ->> 'shop' is null or m.location_id = (f ->> 'shop')::uuid)
      and (f ->> 'item' is null or m.stock_item_id = (f ->> 'item')::uuid)
      and (v_q is null or exists (select 1 from partners.stock_item i where i.id = m.stock_item_id
        and (i.name ilike partners.like_words(v_q) or i.sku ilike partners.like_words(v_q) or i.barcode = v_q
             or i.part_number_norm like partners.number_norm(v_q) || '%')))
      and (f ->> 'afterAt' is null or (m.created_at, m.seq) < ((f ->> 'afterAt')::timestamptz, (f ->> 'afterSeq')::bigint))
    order by m.created_at desc, m.seq desc limit v_limit + 1)
  select coalesce(jsonb_agg(partners.move_json(r.move, v_role <> 'staff') order by r.n) filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('afterAt', r.created_at::text, 'afterSeq', r.seq)) filter (where r.n = v_limit)) -> 0 end
    into v_rows, v_next from r;
  return jsonb_build_object('moves', v_rows, 'next', v_next);
end $function$;

CREATE OR REPLACE FUNCTION partners.sold_lines(p_business uuid, p_from date, p_to date, p_shop uuid)
 RETURNS TABLE(stock_item_id uuid, sale_id uuid, day date, parts integer, sales numeric, profit numeric, no_cost boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select m.stock_item_id, m.sale_id, (m.created_at at time zone (select partners.tz(p_business)))::date, -m.qty_change, -m.qty_change * m.unit_price_jmd,
    -m.qty_change * (m.unit_price_jmd - m.unit_cost_jmd), m.unit_cost_jmd is null
  from partners.stock_move m
  where m.business_id = p_business and m.kind in ('sold', 'returned')
    and m.created_at >= partners.day_start(p_from, (select partners.tz(p_business))) and m.created_at < partners.day_start(p_to + 1, (select partners.tz(p_business)))
    and (p_shop is null or m.location_id = p_shop)
    and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id);
$function$;

CREATE OR REPLACE FUNCTION partners.not_selling(p_actor uuid, p_business uuid, p_days integer, p_shop uuid, p_after_key numeric, p_after_id uuid, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_start timestamptz := partners.day_start(partners.today(p_business) - coalesce(p_days, 60) + 1, (select partners.tz(p_business)));
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100); v_rows jsonb; v_next jsonb; v_totals jsonb;
begin
  perform partners.need_reports(p_actor, p_business);
  with since as materialized (
    -- A move and its undo cancel out, so neither counts.
    select m.stock_item_id, sum(m.qty_change) filter (where m.bucket = 'for_sale') as change, bool_or(m.kind = 'sold') as sold
    from partners.stock_move m
    where m.business_id = p_business and m.created_at >= v_start and m.kind <> 'undo'
      and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id)
    group by m.stock_item_id),
  still as materialized (
    select i.id, i.name, i.brand, i.location_id, i.on_hand, i.on_hand * i.cost_jmd as tied_up
    from partners.stock_item i left join since s on s.stock_item_id = i.id
    where i.business_id = p_business and (p_shop is null or i.location_id = p_shop) and i.archived_at is null and i.on_hand > 0
      and i.on_hand - coalesce(s.change, 0) > 0 and not coalesce(s.sold, false)),
  page as (
    select s.*, coalesce(s.tied_up, -1) as k, row_number() over (order by coalesce(s.tied_up, -1) desc, s.id desc) as n
    from still s where p_after_id is null or (coalesce(s.tied_up, -1), s.id) < (p_after_key, p_after_id)
    order by coalesce(s.tied_up, -1) desc, s.id desc limit v_limit + 1)
  select
    (select coalesce(jsonb_agg(jsonb_build_object('itemId', p.id, 'name', p.name, 'brand', p.brand, 'shopId', p.location_id, 'onHand', p.on_hand, 'tiedUp', p.tied_up,
      'lastSoldAt', (select m.created_at from partners.stock_move m where m.stock_item_id = p.id and m.kind = 'sold'
        and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id) order by m.created_at desc, m.seq desc limit 1)) order by p.n), '[]')
      from page p where p.n <= v_limit),
    (select jsonb_build_object('afterKey', p.k::text, 'afterId', p.id) from page p where p.n = v_limit and exists (select 1 from page q where q.n > v_limit)),
    (select jsonb_build_object('items', count(*), 'tiedUp', sum(s.tied_up), 'noCostItems', count(*) filter (where s.tied_up is null)) from still s)
  into v_rows, v_next, v_totals;
  return jsonb_build_object('items', v_rows, 'next', v_next, 'totals', v_totals,
    'inStock', exists (select 1 from partners.stock_item i where i.business_id = p_business and (p_shop is null or i.location_id = p_shop) and i.archived_at is null and i.on_hand > 0));
end $function$;

CREATE OR REPLACE FUNCTION partners.download_rows(p_actor uuid, p_business uuid, f jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_rows jsonb; v_next jsonb; v_total bigint; v_upto bigint := (f ->> 'upTo')::bigint; v_first boolean := f ->> 'afterId' is null and f ->> 'afterSeq' is null;
  v_limit integer := least(greatest(coalesce((f ->> 'limit')::integer, 1000), 1), 1000); v_shop uuid := (f ->> 'shop')::uuid;
  v_q text := nullif(btrim(f ->> 'q'), ''); v_from timestamptz := partners.day_start((f ->> 'from')::date, (select partners.tz(p_business))); v_to timestamptz := partners.day_start((f ->> 'to')::date + 1, (select partners.tz(p_business)));
begin
  perform partners.need_reports(p_actor, p_business);
  if f ->> 'what' = 'stock' then
    if v_first then
      select count(*) into v_total from partners.stock_item i where i.business_id = p_business and (v_shop is null or i.location_id = v_shop) and i.archived_at is null;
    end if;
    with r as (
      select i as item, lower(i.name) as k, i.id, row_number() over (order by lower(i.name), i.id) as n from partners.stock_item i
      where i.business_id = p_business and (v_shop is null or i.location_id = v_shop) and i.archived_at is null
        and (f ->> 'afterId' is null or (lower(i.name), i.id) > (f ->> 'afterKey', (f ->> 'afterId')::uuid))
      order by lower(i.name), i.id limit v_limit + 1)
    select coalesce(jsonb_agg(partners.item_json(r.item, true) order by r.n) filter (where r.n <= v_limit), '[]'),
      case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('afterKey', r.k, 'afterId', r.id)) filter (where r.n = v_limit)) -> 0 end
      into v_rows, v_next from r;
  else
    if v_upto is null then
      select coalesce(max(m.seq), 0) into v_upto from partners.stock_move m where m.business_id = p_business;
    end if;
    if v_first then
      select count(*) into v_total from (
        select 1 from partners.stock_move m
        where m.business_id = p_business and m.seq <= v_upto and (f -> 'kinds' is null or (f -> 'kinds') ? m.kind)
          and (v_from is null or m.created_at >= v_from) and (v_to is null or m.created_at < v_to)
          and (f ->> 'who' is null or m.created_by = (f ->> 'who')::uuid) and (v_shop is null or m.location_id = v_shop)
          and (f ->> 'item' is null or m.stock_item_id = (f ->> 'item')::uuid)
          and (v_q is null or exists (select 1 from partners.stock_item i where i.id = m.stock_item_id
            and (i.name ilike partners.like_words(v_q) or i.sku ilike partners.like_words(v_q) or i.barcode = v_q
                 or i.part_number_norm like partners.number_norm(v_q) || '%')))
        limit 50001) x;
      if v_total > 50000 then perform partners.fail('422', 'too_many_rows', 'Too many moves for one file. Pick fewer dates.'); end if;
    end if;
    -- The same filters as partners.list_moves: the file holds what the page shows.
    with r as (
      select m as move, m.created_at, m.seq, row_number() over (order by m.created_at desc, m.seq desc) as n from partners.stock_move m
      where m.business_id = p_business and m.seq <= v_upto and (f -> 'kinds' is null or (f -> 'kinds') ? m.kind)
        and (v_from is null or m.created_at >= v_from) and (v_to is null or m.created_at < v_to)
        and (f ->> 'who' is null or m.created_by = (f ->> 'who')::uuid) and (v_shop is null or m.location_id = v_shop)
        and (f ->> 'item' is null or m.stock_item_id = (f ->> 'item')::uuid)
        and (v_q is null or exists (select 1 from partners.stock_item i where i.id = m.stock_item_id
          and (i.name ilike partners.like_words(v_q) or i.sku ilike partners.like_words(v_q) or i.barcode = v_q
               or i.part_number_norm like partners.number_norm(v_q) || '%')))
        and (f ->> 'afterSeq' is null or (m.created_at, m.seq) < ((f ->> 'afterAt')::timestamptz, (f ->> 'afterSeq')::bigint))
      order by m.created_at desc, m.seq desc limit v_limit + 1)
    select coalesce(jsonb_agg(partners.move_json(r.move, true) order by r.n) filter (where r.n <= v_limit), '[]'),
      case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('afterAt', r.created_at::text, 'afterSeq', r.seq)) filter (where r.n = v_limit)) -> 0 end
      into v_rows, v_next from r;
  end if;
  return jsonb_build_object('rows', v_rows, 'next', v_next, 'upTo', v_upto, 'total', v_total);
end $function$;

CREATE OR REPLACE FUNCTION partners.reorder_rows(p_business uuid, p_cover integer, p_shop uuid)
 RETURNS TABLE(item_id uuid, name text, brand text, part_number text, location_id uuid, supplier_id uuid, on_hand integer, low_stock_at integer, cost numeric, state text, days_left integer, sold integer, suggest integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
 SET enable_seqscan TO 'off'
AS $function$
  with i as (
    select x.*,
      coalesce((select m.created_at from partners.stock_move m where m.stock_item_id = x.id and m.bucket = 'for_sale' and m.kind <> 'undo'
        and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id) order by m.created_at, m.seq limit 1), x.created_at) as first_at,
      case when x.on_hand = 0 then (select m.created_at from partners.stock_move m where m.stock_item_id = x.id and m.bucket = 'for_sale' and m.kind <> 'undo'
        and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id) order by m.created_at desc, m.seq desc limit 1) end as ran_out_at
    from partners.stock_item x join partners.location l on l.id = x.location_id and l.status = 'open'
    where x.business_id = p_business and (p_shop is null or x.location_id = p_shop)
      and x.archived_at is null and not x.reorder_off and x.ordered_qty is null
  ), d as (
    select i.*, (coalesce(i.ran_out_at, now()) at time zone (select partners.tz(p_business)))::date as last_day from i
  ), s as (
    select d.*, greatest(14, least(90, d.last_day - (d.first_at at time zone (select partners.tz(p_business)))::date + 1))::bigint as days,
      greatest(0, coalesce((select sum(-m.qty_change) from partners.stock_move m where m.stock_item_id = d.id and m.kind in ('sold', 'returned')
        and m.created_at >= partners.day_start(d.last_day - 89, (select partners.tz(p_business))) and m.created_at < partners.day_start(d.last_day + 1, (select partners.tz(p_business)))
        and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id)), 0))::bigint as gone
    from d
  ), r as (
    select s.*, case
      when s.on_hand = 0 then case when s.low_stock_at > 0 or exists (select 1 from partners.stock_move m where m.stock_item_id = s.id and m.kind = 'sold'
        and m.created_at >= partners.day_start(partners.today(p_business) - 179, (select partners.tz(p_business)))
        and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id)) then 'out' end
      when s.on_hand <= s.low_stock_at then 'low'
      when s.gone >= 2 and s.on_hand * s.days <= 14 * s.gone then 'running_out' end as why
    from s
  )
  select r.id, r.name, r.brand, r.part_number, r.location_id, r.supplier_id, r.on_hand, r.low_stock_at, r.cost_jmd, r.why,
    case when r.gone > 0 then least(r.on_hand * r.days / r.gone, 100000)::integer end, r.gone::integer,
    least(100000, greatest(1, (r.gone * p_cover + r.days - 1) / r.days + coalesce(r.low_stock_at, 0) - r.on_hand))::integer
  from r where r.why is not null;
$function$;

CREATE OR REPLACE FUNCTION partners.save_hold(p_actor uuid, p_business uuid, p_hold uuid, d jsonb, p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb; i partners.stock_item; h partners.hold; v_item uuid; v_until timestamptz; v_qty integer; v_own integer; v_free integer; v_today date := partners.today(p_business); v_day date := (d ->> 'day')::date;
begin
  perform partners.need_member(p_actor, p_business, 'staff');
  v := partners.claim_request(p_actor, p_key, 'save_hold');
  if v is not null then return v; end if;
  if p_hold is null then v_item := (d ->> 'itemId')::uuid;
  else select x.stock_item_id into v_item from partners.hold x where x.id = p_hold and x.business_id = p_business; end if;
  if p_hold is not null and v_item is null then perform partners.fail('404', 'not_found', 'We couldn''t find that hold.'); end if;
  perform partners.need_open_location(p_business, x.location_id) from partners.stock_item x where x.id = v_item and x.business_id = p_business;
  i := partners.lock_item(p_business, v_item);
  if p_hold is not null then
    select * into h from partners.hold x where x.id = p_hold for update;
    if h.status <> 'held' or h.until <= clock_timestamp() - interval '24 hours' then perform partners.fail('409', 'hold_ended', 'This hold has ended.', jsonb_build_object('holdId', h.id)); end if;
  elsif (select count(*) from partners.hold x where x.business_id = p_business and x.status = 'held' and x.until > now()) >= 500 then
    perform partners.fail('409', 'too_many_holds', '500 holds at a time. Let some go first.');
  end if;
  v_qty := coalesce((d ->> 'qty')::integer, h.qty);
  perform partners.need_qty(v_qty);
  if v_day is not null and v_day not between v_today and v_today + 30 then perform partners.fail('422', 'until', 'Pick a day from today to 30 days away.'); end if;
  v_until := case when v_day is not null then (v_day + 1)::timestamp at time zone (select partners.tz(p_business))
    when d ? 'hours' then clock_timestamp() + make_interval(hours => (d ->> 'hours')::integer) else h.until end;
  if v_until is null then perform partners.fail('422', 'until', 'Pick until when.'); end if;
  if p_hold is null and nullif(btrim(d ->> 'name'), '') is null then perform partners.fail('422', 'name', 'Enter the customer''s name.'); end if;
  -- Only free parts can be held. One that isn't growing stays as it is, even when a count came up short.
  v_own := case when h.until > clock_timestamp() then h.qty else 0 end;
  v_free := greatest(0, i.on_hand - (partners.held_qty(i.id) - v_own));
  if v_until > clock_timestamp() and v_qty > v_own and v_qty > v_free then
    perform partners.fail('409', 'not_free', case when v_free = 0 then 'None are free to hold.' else format('Only %s free to hold.', v_free) end,
      jsonb_build_object('itemId', i.id, 'onHand', i.on_hand, 'free', v_free));
  end if;
  if p_hold is null then
    insert into partners.hold (business_id, location_id, stock_item_id, qty, price_jmd, customer_name, customer_phone, until, created_by)
      values (p_business, i.location_id, i.id, v_qty, i.price_jmd, btrim(d ->> 'name'), nullif(btrim(d ->> 'phone'), ''), v_until, p_actor) returning * into h;
  else
    update partners.hold x set qty = v_qty, until = v_until, customer_name = coalesce(nullif(btrim(d ->> 'name'), ''), x.customer_name),
      customer_phone = case when d ? 'phone' then nullif(btrim(d ->> 'phone'), '') else x.customer_phone end, changed_at = clock_timestamp() where x.id = h.id;
  end if;
  return partners.finish_request(p_actor, p_key, partners.counts_json(i.id) || jsonb_build_object('holdId', h.id));
end $function$;

CREATE OR REPLACE FUNCTION partners.says_who(p_business uuid, p_text text, p_number boolean)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- 150-2009 is an oil filter, so only a full phone number counts; as a part number it also needs its dashes.
  select coalesce(p_text ~* '@|https?:|www\.' or p_text ~ (select case when p_number then c.phone_in_code else c.phone_in_text end from partners.business b join geo.country c on c.code = b.country where b.id = p_business), false) or exists (
    select 1 from (select b.name, true as one_word from partners.business b where b.id = p_business
      union all select l.name, false from partners.location l where l.business_id = p_business and lower(btrim(l.name)) <> 'main shop') n
    where length(btrim(n.name)) >= 4 and (n.one_word or btrim(n.name) ~ '\s') and strpos(lower(p_text), lower(btrim(n.name))) > 0
      and not exists (select 1 from public.part_master p where lower(btrim(p.manufacturer)) = lower(btrim(n.name)))
      and not exists (select 1 from public.vehicle_catalog v where lower(btrim(v.make)) = lower(btrim(n.name))));
$function$;

CREATE OR REPLACE FUNCTION partners.take_closing_notices(p_max integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb;
begin
  update partners.cleanup_notice n set gave_up_at = now() where n.sent_at is null and n.gave_up_at is null and n.tries >= 5 and n.next_try_at <= now();
  with t as (
    select n.id from partners.cleanup_notice n join partners.business b on b.id = n.business_id join partners.member m on m.id = n.member_id
    where n.sent_at is null and n.gave_up_at is null and n.next_try_at <= now() and b.status = 'closed' and b.cleanup_started_at is null and m.role = 'owner' and m.status = 'active'
    order by n.next_try_at, n.id limit least(greatest(coalesce(p_max, 25), 1), 100) for update of n skip locked),
  u as (update partners.cleanup_notice n set tries = n.tries + 1, next_try_at = now() + interval '22 hours 30 minutes' from t where n.id = t.id returning n.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'email', w.email, 'business', b.name, 'closedOn', (b.closed_at at time zone partners.tz(b.id))::date,
      'deletesOn', (greatest(b.closed_at + interval '12 months', u.created_at + interval '30 days') at time zone partners.tz(b.id))::date)), '[]') into v
  from u join partners.business b on b.id = u.business_id join partners.member m on m.id = u.member_id join auth.users w on w.id = m.user_id;
  return v;
end $function$;

CREATE OR REPLACE FUNCTION partners.stock_days(p_business uuid, p_shop uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select partners.today(p_business) - (greatest(
    (select m.created_at from partners.stock_move m where m.location_id = p_shop order by m.created_at desc limit 1),
    (select max(c.ended_at) from partners.stock_count c where c.business_id = p_business and c.location_id = p_shop and c.status = 'finished')) at time zone (select partners.tz(p_business)))::date;
$function$;

CREATE OR REPLACE FUNCTION partners.plug_nobody_had(p_query text, p_car uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v text := left(regexp_replace(btrim(coalesce(p_query, '')), '\s+', ' ', 'g'), 120); d text := regexp_replace(v, '\D', '', 'g');
begin
  if v = '' or v ~ '@' or v ~ '\+\s*\d' or exists (
    -- A whole phone number of a country that is on: everything typed, or one run of digits in it. A longer number is a part number.
    select 1 from geo.country c cross join lateral (select d as n union all select regexp_replace(m[1], '\D', '', 'g') from regexp_matches(v, '(\d[\d .()-]*\d)', 'g') m) x
    where c.status = 'live' and c.phone_pattern <> '' and x.n ~ ('^(' || c.dial_code || ')?(' || btrim(c.phone_pattern, '^$') || ')$')) or v ~ '(^|\D)\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(\D|$)' or v ~ '^\s*\d{3}[\s.-]?\d{4}\s*$' then return; end if;
  insert into places.demand_search (query, variant_id) values (v, p_car);
end $function$;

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
    'waiting', (select count(*) from (select ip.photo_id from partners.item_photo ip join partners.stock_item i on i.id = ip.stock_item_id and i.location_id = l.id and i.archived_at is null
      union select s.photo_id from partners.shop_photo s where s.location_id = l.id) x join partners.photo p on p.id = x.photo_id and p.plug_answer is null and p.stored_at is not null),
    'refused', (select coalesce(jsonb_agg(jsonb_build_object('photoId', x.id, 'small', x.small_key, 'why', x.plug_why, 'itemId', x.item, 'name', x.name) order by x.plug_answered_at desc, x.id), '[]') from (
      select p.*, r.item, r.name from (select ip.photo_id, i.id as item, i.name from partners.item_photo ip join partners.stock_item i on i.id = ip.stock_item_id and i.location_id = l.id and i.archived_at is null
        union all select s.photo_id, null, null from partners.shop_photo s where s.location_id = l.id) r join partners.photo p on p.id = r.photo_id and p.plug_answer = 'no'
      order by p.plug_answered_at desc, p.id limit 100) x),
    'wanted', v_wanted);
end $function$;

CREATE OR REPLACE FUNCTION partners.plug_count(p_place text, p_kind text, p_who text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l partners.location; v_week date; v_n integer;
begin
  if p_kind not in ('look', 'call', 'whatsapp', 'directions') then return; end if;
  select x.* into l from partners.location x join partners.business b on b.id = x.business_id and b.status = 'approved' join places.place p on p.id = x.place_id and p.status = 'verified'
    where x.place_id = p_place and x.on_plug and x.status = 'open';
  if l.id is null then return; end if;
  v_week := partners.week_start(now(), l.business_id);
  insert into partners.rate_count as c (key, window_start, count) values ('plug-week:' || p_who, partners.day_start(v_week, partners.tz(l.business_id)), 1)
    on conflict (key, window_start) do update set count = c.count + 1 returning count into v_n;
  if v_n > 10 then return; end if;
  insert into partners.plug_week as w (location_id, business_id, week, kind, count) values (l.id, l.business_id, v_week, p_kind, 1)
    on conflict (location_id, week, kind) do update set count = w.count + 1;
end $function$;

drop function partners.plug_monday(timestamptz);

notify pgrst, 'reload schema';
