-- Roam Plug Partners, slice 1: tables and the rules the database keeps by itself.
-- Plan: docs/plans/plug-partners-auto-parts.md §5 and §8.
-- Only the server (service_role) reaches this schema, and it can't write a table directly:
-- only the functions in the next two migrations change anything.
-- Undo: drop schema partners cascade; drop function public.partners_unlink_unconfirmed_part() cascade.

create schema if not exists partners;
revoke all on schema partners from public, anon, authenticated;
grant usage on schema partners to service_role;
alter default privileges in schema partners revoke execute on functions from public;

create function partners.set_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create function partners.refuse_change() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% rows are never changed or deleted', tg_table_name using errcode = 'PT409';
end $$;

-- 1. Businesses and people -------------------------------------------------------------------
create table partners.business (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  phone text check (length(phone) <= 40),
  email text check (length(email) <= 254),
  parish text not null check (parish in ('Kingston', 'St Andrew', 'St Thomas', 'Portland', 'St Mary', 'St Ann',
    'Trelawny', 'St James', 'Hanover', 'Westmoreland', 'St Elizabeth', 'Manchester', 'Clarendon', 'St Catherine')),
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'suspended', 'closed')),
  status_reason text check (length(status_reason) <= 500),
  approved_at timestamptz,
  approved_by uuid,
  closed_at timestamptz,
  closed_by uuid,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint business_suspended_has_reason check (status <> 'suspended' or nullif(btrim(status_reason), '') is not null),
  constraint business_closed_has_time check (status <> 'closed' or closed_at is not null)
);
create index business_status_idx on partners.business (status, created_at desc);

create table partners.business_section (
  business_id uuid not null references partners.business (id),
  section text not null check (section in ('auto_parts', 'mechanics', 'facilities', 'online_services')),
  is_on boolean not null default false,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (business_id, section),
  -- The other sections are "Coming soon". Their own plans drop this rule.
  constraint business_section_coming_soon check (section = 'auto_parts' or not is_on)
);

create table partners.member (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references partners.business (id),
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'manager', 'staff')),
  status text not null default 'active' check (status in ('active', 'removed')),
  removed_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, user_id),
  constraint member_removed_has_time check ((status = 'removed') = (removed_at is not null))
);
create index member_user_idx on partners.member (user_id) where status = 'active';

-- Every open business keeps at least one active owner, even when two owners remove each other at once.
create function partners.keep_an_owner() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  if old.role <> 'owner' or old.status <> 'active' then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and new.role = 'owner' and new.status = 'active'
     and new.business_id = old.business_id and new.user_id = old.user_id then return new; end if;
  select b.status into v_status from partners.business b where b.id = old.business_id for update;
  if v_status <> 'closed' and not exists (
    select 1 from partners.member m
    where m.business_id = old.business_id and m.id <> old.id and m.role = 'owner' and m.status = 'active'
  ) then
    raise exception 'Make someone else an owner first, or close the business.'
      using errcode = 'PT409', detail = '{"code":"last_owner"}';
  end if;
  return coalesce(new, old);
end $$;
create trigger member_keep_an_owner before update or delete on partners.member
  for each row execute function partners.keep_an_owner();

create table partners.invite (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references partners.business (id),
  email text,
  email_norm text generated always as (lower(btrim(email))) stored,
  role text not null check (role in ('manager', 'staff')),
  token_hash text not null unique,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid,
  revoked_at timestamptz,
  sent_at timestamptz,  -- when the email went out; empty = not sent, use Resend
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint invite_open_has_email check (email is not null or accepted_at is not null or revoked_at is not null),
  constraint invite_one_ending check (accepted_at is null or revoked_at is null),
  constraint invite_accepted_by_someone check ((accepted_at is null) = (accepted_by is null))
);
create unique index invite_one_open_idx on partners.invite (business_id, email_norm)
  where accepted_at is null and revoked_at is null;
create index invite_email_idx on partners.invite (email_norm);

-- 2. Shops -----------------------------------------------------------------------------------
create table partners.location (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references partners.business (id),
  name text not null check (length(btrim(name)) between 1 and 80),
  address text check (length(address) <= 300),
  parish text not null check (parish in ('Kingston', 'St Andrew', 'St Thomas', 'Portland', 'St Mary', 'St Ann',
    'Trelawny', 'St James', 'Hanover', 'Westmoreland', 'St Elizabeth', 'Manchester', 'Clarendon', 'St Catherine')),
  phone text check (length(phone) <= 40),
  hours jsonb not null default '{}'::jsonb check (jsonb_typeof(hours) = 'object'),
  lat double precision,
  lng double precision,
  status text not null default 'open' check (status in ('open', 'closed')),
  place_id text references places.place (id) on delete set null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, business_id),
  constraint location_in_jamaica check (
    (lat is null and lng is null)
    or (lat is not null and lng is not null and lat between 17.6 and 18.6 and lng between -78.5 and -76.0))
);
create index location_business_idx on partners.location (business_id);
create index location_place_idx on partners.location (place_id) where place_id is not null;

-- 3. Stock ----------------------------------------------------------------------------------
create table partners.stock_item (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  location_id uuid not null,
  part_master_id uuid references public.part_master (id) on delete set null,
  name text not null check (length(btrim(name)) between 1 and 160),
  brand text check (length(brand) <= 80),
  part_number text check (length(part_number) <= 80),
  part_number_norm text generated always as (nullif(upper(regexp_replace(coalesce(part_number, ''), '[^A-Za-z0-9]', '', 'g')), '')) stored,
  condition text not null default 'new' check (condition in ('new', 'used', 'rebuilt')),
  part_type text check (part_type in ('genuine', 'aftermarket')),
  price_jmd numeric(12, 2) check (price_jmd >= 0),
  cost_jmd numeric(12, 2) check (cost_jmd >= 0),
  shelf_spot text check (length(shelf_spot) <= 40),
  sku text not null check (length(btrim(sku)) between 1 and 60),
  barcode text check (length(btrim(barcode)) between 1 and 80),
  low_stock_at integer check (low_stock_at between 0 and 1000000),
  on_hand integer not null default 0 check (on_hand between 0 and 10000000),
  faulty_on_hand integer not null default 0 check (faulty_on_hand between 0 and 10000000),
  archived_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (location_id, business_id) references partners.location (id, business_id),
  unique (id, location_id, business_id),
  constraint stock_item_archived_is_empty check (archived_at is null or (on_hand = 0 and faulty_on_hand = 0))
);
create unique index stock_item_sku_idx on partners.stock_item (location_id, upper(sku));
create unique index stock_item_barcode_idx on partners.stock_item (location_id, barcode) where barcode is not null;
create index stock_item_list_idx on partners.stock_item (business_id, location_id, archived_at);
create index stock_item_part_idx on partners.stock_item (part_master_id) where part_master_id is not null;
create index stock_item_number_idx on partners.stock_item (part_number_norm text_pattern_ops) where part_number_norm is not null;
create index stock_item_shop_number_idx on partners.stock_item (location_id, part_number_norm) where part_number_norm is not null;
create index stock_item_shop_name_idx on partners.stock_item (location_id, lower(name));
create index stock_item_barcode_search_idx on partners.stock_item (barcode) where barcode is not null;

-- An item only links to a confirmed catalogue part.
create function partners.link_confirmed_only() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.part_master_id is not null and (tg_op = 'INSERT' or new.part_master_id is distinct from old.part_master_id) then
    perform 1 from public.part_master p
      where p.id = new.part_master_id and p.catalog_decision = 'confirmed' for share;
    if not found then
      raise exception 'Pick a part from the list.' using errcode = 'PT422', detail = '{"code":"part_not_confirmed"}';
    end if;
  end if;
  return new;
end $$;
create trigger stock_item_link_confirmed_only before insert or update of part_master_id on partners.stock_item
  for each row execute function partners.link_confirmed_only();

-- When a catalogue part stops being confirmed, store items stay and lose the link.
create function public.partners_unlink_unconfirmed_part() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update partners.stock_item set part_master_id = null where part_master_id = new.id;
  return null;
end $$;
revoke all on function public.partners_unlink_unconfirmed_part() from public, anon, authenticated;
create trigger partners_unlink_unconfirmed_part after update of catalog_decision on public.part_master
  for each row when (old.catalog_decision = 'confirmed' and new.catalog_decision is distinct from 'confirmed')
  execute function public.partners_unlink_unconfirmed_part();

-- A shop only closes when it is empty (for sale and faulty).
create function partners.close_empty_location_only() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from partners.stock_item i where i.location_id = new.id and (i.on_hand > 0 or i.faulty_on_hand > 0)) then
    raise exception 'This shop still has stock. Sell, move or correct it first.'
      using errcode = 'PT409', detail = '{"code":"location_has_stock"}';
  end if;
  return new;
end $$;
create trigger location_close_when_empty before update of status on partners.location
  for each row when (old.status = 'open' and new.status = 'closed')
  execute function partners.close_empty_location_only();

create table partners.sale (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  location_id uuid not null,
  note text check (length(note) <= 500),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (location_id, business_id) references partners.location (id, business_id),
  unique (id, location_id, business_id)
);
create index sale_business_idx on partners.sale (business_id, created_at desc);
create index sale_location_idx on partners.sale (location_id);

create table partners.upload_batch (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  location_id uuid not null,
  file_name text not null check (length(file_name) between 1 and 255),
  file_fingerprint text not null check (length(file_fingerprint) between 16 and 128),
  status text not null default 'receiving' check (status in ('receiving', 'checked', 'loaded', 'failed')),
  rows_total integer not null default 0 check (rows_total between 0 and 5000),
  rows_loaded integer not null default 0 check (rows_loaded >= 0),
  rows_skipped integer not null default 0 check (rows_skipped >= 0),
  loaded_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (location_id, business_id) references partners.location (id, business_id)
);
create unique index upload_batch_loaded_once_idx on partners.upload_batch (location_id, file_fingerprint) where status = 'loaded';
create index upload_batch_business_idx on partners.upload_batch (business_id, created_at desc);

create table partners.stock_move (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  business_id uuid not null,
  location_id uuid not null,
  stock_item_id uuid not null,
  kind text not null check (kind in ('received', 'sold', 'returned', 'transfer_out', 'transfer_in', 'correction', 'faulty_out', 'faulty_fixed', 'undo')),
  bucket text not null default 'for_sale' check (bucket in ('for_sale', 'faulty')),
  qty_change integer not null check (qty_change <> 0),
  unit_price_jmd numeric(12, 2) check (unit_price_jmd >= 0),
  unit_cost_jmd numeric(12, 2) check (unit_cost_jmd >= 0),
  reason text check (length(reason) <= 200),
  note text check (length(note) <= 500),
  sale_id uuid,
  pair_id uuid,
  returns_move_id uuid references partners.stock_move (id),
  undoes_move_id uuid unique references partners.stock_move (id),
  upload_batch_id uuid references partners.upload_batch (id),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (stock_item_id, location_id, business_id) references partners.stock_item (id, location_id, business_id),
  foreign key (sale_id, location_id, business_id) references partners.sale (id, location_id, business_id),
  unique (sale_id, stock_item_id),
  constraint stock_move_direction check (case kind
    when 'received' then qty_change > 0 and bucket = 'for_sale'
    when 'returned' then qty_change > 0
    when 'sold' then qty_change < 0 and bucket = 'for_sale'
    when 'transfer_out' then qty_change < 0 and bucket = 'for_sale'
    when 'transfer_in' then qty_change > 0 and bucket = 'for_sale'
    when 'correction' then bucket = 'for_sale'
    when 'faulty_out' then qty_change < 0 and bucket = 'faulty'
    when 'faulty_fixed' then (qty_change < 0) = (bucket = 'faulty')
    else true end),
  constraint stock_move_sold_is_a_sale check ((kind = 'sold') = (sale_id is not null) and (kind <> 'sold' or unit_price_jmd is not null)),
  constraint stock_move_pairs check (kind = 'undo' or (kind in ('transfer_out', 'transfer_in', 'faulty_fixed')) = (pair_id is not null)),
  constraint stock_move_undo_points_back check ((kind = 'undo') = (undoes_move_id is not null)),
  constraint stock_move_return_points_back check (kind = 'returned' or returns_move_id is null)
);
create index stock_move_business_idx on partners.stock_move (business_id, created_at desc, seq desc);
create index stock_move_item_idx on partners.stock_move (stock_item_id, created_at desc, seq desc);
create index stock_move_pair_idx on partners.stock_move (pair_id) where pair_id is not null;
create index stock_move_returns_idx on partners.stock_move (returns_move_id) where returns_move_id is not null;
create index stock_move_upload_idx on partners.stock_move (upload_batch_id) where upload_batch_id is not null;

create function partners.undo_target_ok() returns trigger language plpgsql security definer set search_path = '' as $$
declare t partners.stock_move;
begin
  select * into t from partners.stock_move where id = new.undoes_move_id;
  if t.kind = 'undo' then
    raise exception 'An undo can''t be undone. Record the right move instead.' using errcode = 'PT409', detail = '{"code":"is_an_undo"}';
  end if;
  if t.stock_item_id <> new.stock_item_id or t.bucket <> new.bucket or t.qty_change <> -new.qty_change then
    raise exception 'An undo must reverse its move exactly' using errcode = 'PT409';
  end if;
  return new;
end $$;
create trigger stock_move_undo_target before insert on partners.stock_move
  for each row when (new.kind = 'undo') execute function partners.undo_target_ok();

create table partners.upload_row (
  batch_id uuid not null references partners.upload_batch (id) on delete cascade,
  row_no integer not null check (row_no between 1 and 5000),
  raw jsonb not null,
  data jsonb not null default '{}'::jsonb,  -- the cleaned values the server worked out from raw
  result text not null default 'new' check (result in ('new', 'updated', 'skipped')),
  problem text,
  part_master_id uuid references public.part_master (id) on delete set null,
  stock_item_id uuid references partners.stock_item (id),
  primary key (batch_id, row_no),
  constraint upload_row_skipped_says_why check ((result = 'skipped') = (problem is not null))
);
create index upload_row_part_idx on partners.upload_row (part_master_id) where part_master_id is not null;
create index upload_row_item_idx on partners.upload_row (stock_item_id) where stock_item_id is not null;

-- 4. Server bookkeeping ----------------------------------------------------------------------
create table partners.request_log (
  scope text not null,
  request_key text not null check (length(request_key) between 8 and 100),
  action text not null,
  result jsonb,
  created_at timestamptz not null default now(),
  primary key (scope, request_key)
);
create index request_log_age_idx on partners.request_log (created_at);

create table partners.rate_count (
  key text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (key, window_start)
);
create index rate_count_age_idx on partners.rate_count (window_start);

create table partners.admin_action (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null,
  action text not null check (action in ('approve', 'suspend', 'reopen', 'link')),
  business_id uuid not null references partners.business (id),
  stock_item_id uuid references partners.stock_item (id),
  part_master_id uuid,  -- no foreign key: the log keeps the id even if the part is deleted
  reason text check (length(reason) <= 500),
  created_at timestamptz not null default now(),
  constraint admin_action_has_reason check (action not in ('suspend', 'reopen') or nullif(btrim(reason), '') is not null)
);
create index admin_action_time_idx on partners.admin_action (created_at desc);
create index admin_action_business_idx on partners.admin_action (business_id, created_at desc);

-- 5. Triggers and access ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['business', 'business_section', 'member', 'invite', 'location', 'stock_item', 'upload_batch'] loop
    execute format('create trigger %I before update on partners.%I for each row execute function partners.set_updated_at()', t || '_updated_at', t);
  end loop;
  foreach t in array array['stock_move', 'sale', 'admin_action'] loop
    execute format('create trigger %I before update or delete on partners.%I for each row execute function partners.refuse_change()', t || '_append_only', t);
    execute format('create trigger %I before truncate on partners.%I for each statement execute function partners.refuse_change()', t || '_no_truncate', t);
  end loop;
  for t in select c.relname from pg_class c where c.relnamespace = 'partners'::regnamespace and c.relkind = 'r' loop
    execute format('alter table partners.%I enable row level security', t);
    execute format('revoke all on partners.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on partners.%I to service_role', t);
  end loop;
end $$;

-- The server only reads tables. Every change goes through a function that checks who is asking.
revoke all on all functions in schema partners from public, anon, authenticated;

-- 6. Let the server functions reach this schema through the data API (the list lives on the authenticator
--    role, on live too). anon and authenticated still have no access to anything in it.
do $$
declare v text;
begin
  select substr(c, length('pgrst.db_schemas=') + 1) into v
  from pg_roles r, unnest(r.rolconfig) c where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%';
  if v is not null and not ('partners' = any (regexp_split_to_array(v, '\s*,\s*'))) then
    execute format('alter role authenticator set pgrst.db_schemas = %L', v || ', partners');
  end if;
end $$;
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
