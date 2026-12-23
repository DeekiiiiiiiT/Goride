-- Roam Plug Partners, P1 slice 9: Ask Roam to add this part (plan §16.18).
-- Dominion gets the part, the maker, the number, the cars and how many shops asked. Never which shop, never who.
-- Undo: drop the functions made here, run partners.get_item again from 20261223030735 and partners.home_tiles from 20261223022544,
-- then drop partners.part_request and public.shop_part_request.

-- 1. Tables ---------------------------------------------------------------------------------------
-- The part itself, once for each maker and number. This is what Dominion works from.
create table public.shop_part_request (
  id uuid primary key default gen_random_uuid(),
  part_name text not null check (length(btrim(part_name)) between 1 and 160),
  maker text not null check (length(btrim(maker)) between 1 and 80),
  part_number text not null check (length(btrim(part_number)) between 1 and 80),
  -- The same two keys public.part_master is unique on.
  maker_norm text generated always as (upper(btrim(maker))) stored,
  number_norm text not null check (length(number_norm) >= 3),
  -- Roam's answer. The part's own page can win over it: once a confirmed part has this maker and number, it's added.
  part_master_id uuid references public.part_master (id) on delete set null,
  reason text check (reason in ('number_not_found', 'not_a_car_part', 'wrong_maker')),
  answered_by uuid,
  answered_at timestamptz,
  constraint shop_part_request_one_answer check (part_master_id is null or reason is null)
);
create unique index shop_part_request_part_idx on public.shop_part_request (maker_norm, number_norm);
create index shop_part_request_answer_idx on public.shop_part_request (part_master_id) where part_master_id is not null;
alter table public.shop_part_request enable row level security;
revoke all on table public.shop_part_request from public, anon, authenticated, service_role;
comment on table public.shop_part_request is 'Parts that shops asked Roam to list. No shop, no person, no time of asking: those stay in partners.part_request.';

-- Which shop asked, for which of its parts. Only the shop's own pages read this.
create table partners.part_request (
  stock_item_id uuid primary key references partners.stock_item (id),
  business_id uuid not null references partners.business (id),
  request_id uuid not null references public.shop_part_request (id),
  -- This shop's own words. Another shop's wording never shows here.
  part_name text not null check (length(btrim(part_name)) between 1 and 160),
  car text check (length(btrim(car)) between 1 and 80),
  created_by uuid not null,
  created_at timestamptz not null default now()
);
create index part_request_business_idx on partners.part_request (business_id, created_at desc);
create index part_request_request_idx on partners.part_request (request_id);
alter table partners.part_request enable row level security;
revoke all on table partners.part_request from public, anon, authenticated, service_role;

-- 2. What the answer is ---------------------------------------------------------------------------
-- added: a confirmed part in Roam's list, picked by Roam or with the same maker and number. Left out of p_ids: all of them.
create function partners.request_answers(p_ids uuid[]) returns table (id uuid, state text, part_id uuid) language sql stable security definer set search_path = '' as $$
  with r as materialized (select x.* from public.shop_part_request x where p_ids is null or x.id = any (p_ids)),
  same as (
    select r.id, p.id as part_id from r join public.part_master p on upper(coalesce(p.manufacturer, '')) = r.maker_norm and p.oem_part_number_norm = r.number_norm and p.oem_part_number_norm <> ''
    where p.catalog_decision = 'confirmed')
  select r.id, case when coalesce(k.id, s.part_id) is not null then 'added' when r.reason is not null then 'no' else 'waiting' end, coalesce(k.id, s.part_id)
  from r left join public.part_master k on k.id = r.part_master_id and k.catalog_decision = 'confirmed' left join same s on s.id = r.id;
$$;

create function partners.asks_json(p_business uuid, p_item uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  with a as materialized (
    select q.stock_item_id, q.car, q.created_at, q.part_name, r.id, r.maker, r.part_number, r.reason, i.part_master_id, i.location_id
    from partners.part_request q join public.shop_part_request r on r.id = q.request_id join partners.stock_item i on i.id = q.stock_item_id
    where q.business_id = p_business and (p_item is null or q.stock_item_id = p_item) and i.archived_at is null)
  select coalesce(jsonb_agg(jsonb_build_object('itemId', a.stock_item_id, 'shopId', a.location_id, 'name', a.part_name, 'maker', a.maker, 'partNumber', a.part_number, 'car', a.car,
      'at', a.created_at, 'state', s.state, 'reason', case when s.state = 'no' then a.reason end,
      'part', case when p.id is not null then jsonb_build_object('id', p.id, 'name', p.name, 'manufacturer', p.manufacturer, 'partNumber', p.oem_part_number) end) order by a.created_at desc, a.stock_item_id), '[]')
  from a join partners.request_answers(coalesce((select array_agg(a.id) from a), '{}')) s on s.id = a.id left join public.part_master p on p.id = s.part_id
  where a.part_master_id is null; -- linked by now: nothing left to do
$$;

-- 3. The shop asks --------------------------------------------------------------------------------
-- The words go to Roam, so the shop's own name and phone numbers stay out of them. A name that is also a car or part maker's, like Toyota, is fine.
create function partners.says_who(p_business uuid, p_text text, p_number boolean) returns boolean language sql stable security definer set search_path = '' as $$
  -- 150-2009 is an oil filter, so only a full phone number counts; as a part number it also needs its dashes.
  select coalesce(p_text ~* '@|https?:|www\.' or p_text ~ case when p_number then '(876|658)[ .)-]*\d{3}[ .-]\d{4}(\D|$)' else '(876|658)[ .)-]*\d{3}[ .-]?\d{4}(\D|$)' end, false) or exists (
    select 1 from (select b.name, true as one_word from partners.business b where b.id = p_business
      union all select l.name, false from partners.location l where l.business_id = p_business and lower(btrim(l.name)) <> 'main shop') n
    where length(btrim(n.name)) >= 4 and (n.one_word or btrim(n.name) ~ '\s') and strpos(lower(p_text), lower(btrim(n.name))) > 0
      and not exists (select 1 from public.part_master p where lower(btrim(p.manufacturer)) = lower(btrim(n.name)))
      and not exists (select 1 from public.vehicle_catalog v where lower(btrim(v.make)) = lower(btrim(n.name))));
$$;

create function partners.ask_roam(p_actor uuid, p_business uuid, p_item uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; i partners.stock_item; v_name text := btrim(d ->> 'name'); v_maker text := btrim(d ->> 'maker'); v_number text := btrim(d ->> 'partNumber'); v_car text := nullif(btrim(d ->> 'car'), '');
  v_norm text := partners.number_norm(v_number); v_old uuid; v_id uuid; f text;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'ask_roam');
  if v is not null then return v; end if;
  i := partners.lock_item(p_business, p_item);
  if i.part_master_id is not null then perform partners.fail('409', 'already_linked', 'This part is already linked.', jsonb_build_object('itemId', i.id)); end if;
  if length(coalesce(v_norm, '')) < 3 or v_number !~ '\d' then perform partners.fail('422', 'partNumber', 'Enter the number on the part or its box.'); end if;
  foreach f in array array['name', 'maker', 'partNumber', 'car'] loop
    if partners.says_who(p_business, d ->> f, f = 'partNumber') then perform partners.fail('422', f, 'Leave out your shop''s name and phone.'); end if;
  end loop;
  select q.request_id into v_old from partners.part_request q where q.stock_item_id = i.id;
  if v_old is null then
    perform partners.need_limit('ask:' || p_business, 60, 86400, 'That''s 60 parts today. Ask for more tomorrow.');
  end if;
  insert into public.shop_part_request (part_name, maker, part_number, number_norm) values (v_name, v_maker, v_number, v_norm)
    on conflict (maker_norm, number_norm) do update set part_name = public.shop_part_request.part_name returning id into v_id;
  insert into partners.part_request (stock_item_id, business_id, request_id, part_name, car, created_by) values (i.id, p_business, v_id, v_name, v_car, p_actor)
    on conflict (stock_item_id) do update set request_id = excluded.request_id, part_name = excluded.part_name, car = excluded.car, created_by = excluded.created_by, created_at = now();
  -- The only shop asking can correct its wording. With others asking, the first wording stays.
  update public.shop_part_request r set part_name = v_name, maker = v_maker, part_number = v_number where r.id = v_id
    and not exists (select 1 from partners.part_request q where q.request_id = v_id and q.business_id <> p_business);
  if v_old <> v_id then perform partners.drop_lonely_request(v_old); end if;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('ask', partners.asks_json(p_business, i.id) -> 0));
end $$;

-- Nobody asks for it any more and Roam didn't answer: it goes. A number Roam refused stays, so the next shop hears at once.
create function partners.drop_lonely_request(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.shop_part_request r where r.id = p_id for update;
  delete from public.shop_part_request r where r.id = p_id and r.reason is null and r.part_master_id is null and not exists (select 1 from partners.part_request q where q.request_id = r.id);
end $$;

create function partners.stop_asking(p_actor uuid, p_business uuid, p_item uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_id uuid;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'stop_asking');
  if v is not null then return v; end if;
  delete from partners.part_request q where q.stock_item_id = p_item and q.business_id = p_business returning q.request_id into v_id;
  if v_id is not null then perform partners.drop_lonely_request(v_id); end if;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('itemId', p_item));
end $$;

create function partners.list_asks(p_actor uuid, p_business uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if partners.read_role(p_actor, p_business) = 'staff' then perform partners.fail('403', 'not_allowed', 'Only owners and managers can see this.'); end if;
  return jsonb_build_object('asks', partners.asks_json(p_business, null));
end $$;

-- 4. Shown on the part and on Home. The rest of both is the same as before.
create or replace function partners.get_item(p_actor uuid, p_business uuid, p_item uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text; i partners.stock_item;
begin
  v_role := partners.read_role(p_actor, p_business);
  select * into i from partners.stock_item x where x.id = p_item and x.business_id = p_business;
  if i.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  return partners.item_json(i, v_role <> 'staff') || jsonb_build_object('photos', partners.photos_json(i.id), 'part', (
    select jsonb_build_object('id', p.id, 'name', p.name, 'manufacturer', p.manufacturer, 'partNumber', p.oem_part_number)
    from public.part_master p where p.id = i.part_master_id))
    || case when v_role <> 'staff' and i.part_master_id is null then jsonb_build_object('ask', partners.asks_json(p_business, i.id) -> 0) else '{}' end;
end $$;
create or replace function partners.home_tiles(p_actor uuid, p_business uuid, p_shop uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text;
begin
  v_role := partners.read_role(p_actor, p_business);
  return partners.stock_summary(p_business, p_shop) || jsonb_build_object('count', partners.running_count(p_business, p_shop), 'holds', partners.hold_totals(p_business, p_shop))
    || case when v_role = 'staff' then '{}' else jsonb_build_object('added', (select count(*) from jsonb_array_elements(partners.asks_json(p_business, null)) a where a ->> 'state' = 'added')) end;
end $$;

-- 5. Dominion: the list and the answer ------------------------------------------------------------
create function public.shop_part_requests(p_state text, p_limit integer default 100) returns jsonb language sql stable security definer set search_path = '' as $$
  with asked as materialized (
    select q.request_id, count(distinct q.business_id) as shops, count(distinct q.business_id) filter (where i.part_master_id is null) as open_shops,
      (array_agg(distinct btrim(q.car)) filter (where q.car is not null))[1:6] as cars
    from partners.part_request q join partners.business b on b.id = q.business_id and b.status <> 'closed' join partners.stock_item i on i.id = q.stock_item_id and i.archived_at is null group by q.request_id),
  r as materialized (select x.*, case when s.state = 'added' then a.shops else a.open_shops end as shops, a.cars, s.state, s.part_id from public.shop_part_request x join asked a on a.request_id = x.id
    join partners.request_answers(null) s on s.id = x.id where s.state = 'added' or a.open_shops > 0),
  shown as (select r.*, row_number() over (order by case when p_state = 'waiting' then r.shops end desc nulls last, r.answered_at desc nulls last, lower(r.part_name), r.id) as n from r where r.state = p_state)
  select jsonb_build_object(
    'totals', jsonb_build_object('waiting', (select count(*) from r where r.state = 'waiting'), 'added', (select count(*) from r where r.state = 'added'), 'no', (select count(*) from r where r.state = 'no')),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.part_name, 'maker', x.maker, 'partNumber', x.part_number, 'cars', coalesce(to_jsonb(x.cars), '[]'), 'shops', x.shops, 'reason', case when x.state = 'no' then x.reason end, 'picked', x.part_master_id is not null,
      'part', (select jsonb_build_object('id', p.id, 'name', p.name, 'maker', p.manufacturer, 'partNumber', p.oem_part_number) from public.part_master p where p.id = x.part_id),
      -- The same number under another maker's name, or one that still needs checking.
      'onFile', case when x.state <> 'added' then (select jsonb_build_object('id', p.id, 'name', p.name, 'maker', p.manufacturer, 'partNumber', p.oem_part_number, 'confirmed', p.catalog_decision = 'confirmed')
        from public.part_master p where p.oem_part_number_norm = x.number_norm and p.catalog_decision <> 'rejected' order by (p.catalog_decision = 'confirmed') desc, p.created_at, p.id limit 1) end) order by x.n)
      from shown x where x.n <= least(greatest(coalesce(p_limit, 100), 1), 200)), '[]'));
$$;

-- A part (it must have this number), a reason, or neither: back to waiting.
create function public.answer_shop_part_request(p_id uuid, p_part uuid, p_reason text, p_actor uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.shop_part_request;
begin
  select * into r from public.shop_part_request x where x.id = p_id for update;
  if r.id is null then raise exception 'That request is gone. Look again.' using errcode = 'P0002'; end if;
  if p_part is not null and p_reason is not null then raise exception 'Pick a part or a reason, not both.' using errcode = '22023'; end if;
  if p_reason is not null and p_reason not in ('number_not_found', 'not_a_car_part', 'wrong_maker') then raise exception 'Pick a reason from the list.' using errcode = '22023'; end if;
  if p_part is not null and not exists (select 1 from public.part_master p where p.id = p_part and p.catalog_decision = 'confirmed' and p.oem_part_number_norm = r.number_norm) then
    raise exception 'Only a confirmed part with this number can be the answer.' using errcode = '22023';
  end if;
  update public.shop_part_request x set part_master_id = p_part, reason = p_reason, answered_by = case when num_nonnulls(p_part, p_reason) > 0 then p_actor end, answered_at = case when num_nonnulls(p_part, p_reason) > 0 then now() end where x.id = p_id;
  return (select jsonb_build_object('id', a.id, 'state', a.state) from partners.request_answers(array[p_id]) a);
end $$;

-- 6. Only the server can call these ---------------------------------------------------------------
revoke all on function partners.request_answers(uuid[]), partners.asks_json(uuid, uuid), partners.says_who(uuid, text, boolean), partners.drop_lonely_request(uuid), partners.ask_roam(uuid, uuid, uuid, jsonb, text),
  partners.stop_asking(uuid, uuid, uuid, text), partners.list_asks(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.shop_part_requests(text, integer) from public, anon, authenticated, service_role;
revoke all on function public.answer_shop_part_request(uuid, uuid, text, uuid) from public, anon, authenticated, service_role;
grant execute on function partners.ask_roam(uuid, uuid, uuid, jsonb, text), partners.stop_asking(uuid, uuid, uuid, text), partners.list_asks(uuid, uuid),
  public.shop_part_requests(text, integer), public.answer_shop_part_request(uuid, uuid, text, uuid) to service_role;
notify pgrst, 'reload schema';
