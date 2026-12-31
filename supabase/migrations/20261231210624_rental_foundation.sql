-- Fleet rental, part 1: the tables, the "never booked twice" rule, and every place that must know the word rental.
-- Plan: docs/plans/fleet-rental.md (sections 7 and 8).
-- These tables are for the server only: row security on, no rights for anon or authenticated.
set local lock_timeout = '10s';

-- ── What a company and a cost can be ────────────────────────────────────────────────────────────
alter table public.organizations drop constraint if exists organizations_business_type_check;
alter table public.organizations add constraint organizations_business_type_check
  check (business_type is null or business_type = any (array[
    'rideshare', 'delivery', 'taxi', 'trucking', 'shipping', 'freight_forwarding', 'warehouse', 'other', 'rental']::text[]));

alter table fleet.expense_journal drop constraint if exists fleet_expense_journal_service_line_source_chk;
alter table fleet.expense_journal add constraint fleet_expense_journal_service_line_source_chk
  check (service_line_source is null or service_line_source = any (array[
    'program', 'explicit', 'trip', 'rental', 'vehicle', 'driver', 'unattributed']::text[]));
alter table fleet.fuel_entries drop constraint if exists fleet_fuel_entries_service_line_source_chk;
alter table fleet.fuel_entries add constraint fleet_fuel_entries_service_line_source_chk
  check (service_line_source is null or service_line_source = any (array[
    'program', 'explicit', 'trip', 'rental', 'vehicle', 'driver', 'unattributed']::text[]));
alter table fleet.toll_ledger drop constraint if exists fleet_toll_ledger_service_line_source_chk;
alter table fleet.toll_ledger add constraint fleet_toll_ledger_service_line_source_chk
  check (service_line_source is null or service_line_source = any (array[
    'program', 'explicit', 'trip', 'rental', 'vehicle', 'driver', 'unattributed', 'org', 'org_default']::text[]));

alter table fleet.statement_lines drop constraint if exists statement_lines_link_type_check;
alter table fleet.statement_lines add constraint statement_lines_link_type_check
  check (link_type is null or link_type = any (array[
    'expense_doc', 'fuel_entry', 'toll_topup', 'fuel_topup', 'deposit_week', 'transfer_line', 'cash_lodged',
    'driver_transfer', 'driver_payout', 'driver_return', 'driver_sent_back', 'rental_money']::text[]));

-- A company that only rents cars out has no driver weeks: no week runs are made for it.
create or replace function recon.org_main_line(p_org text)
returns text language sql stable security definer set search_path to 'public' as $$
  select case
    when coalesce(array_length(o.service_lines, 1), 0) = 0 then 'rideshare'
    when 'rideshare' = any (o.service_lines) then 'rideshare'
    when 'rush_delivery' = any (o.service_lines) then 'rush_delivery'
    else null
  end
  from public.organizations o
  where o.id::text = p_org
  limit 1;
$$;

insert into platform.roles (name, display_name, description, level, product_key, is_system)
select 'fleet_rental_desk', 'Rental Desk', 'Books, hands over and takes back rental cars', 400, 'fleet', true
where not exists (select 1 from platform.roles where name = 'fleet_rental_desk');

-- Links between tables carry the company, so another company's record can't be linked even by mistake.
create unique index if not exists statement_lines_org_id_key on fleet.statement_lines (organization_id, id);

-- ── Tables ──────────────────────────────────────────────────────────────────────────────────────
create table fleet.rental_settings (
  organization_id uuid primary key references public.organizations (id) on delete restrict,
  free_minutes integer not null default 60 check (free_minutes between 0 and 720),
  gap_hours integer not null default 2 check (gap_hours between 0 and 72),
  missed_hours integer not null default 24 check (missed_hours between 1 and 168),
  min_age integer not null default 21 check (min_age between 17 and 99),
  keep_deposit_days integer not null default 7 check (keep_deposit_days between 0 and 60),
  fuel_litre_minor bigint check (fuel_litre_minor > 0),
  cancel_fee_minor bigint not null default 0 check (cancel_fee_minor >= 0),
  no_show_fee_minor bigint not null default 0 check (no_show_fee_minor >= 0),
  agreement_text text not null default '' check (length(agreement_text) <= 40000),
  agreement_version integer not null default 0,
  company_name text check (length(company_name) <= 160),
  company_phone text check (length(company_phone) <= 40),
  gct_registered boolean not null default false,
  next_number integer not null default 1001,
  next_receipt integer not null default 1,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table fleet.rental_car_terms (
  vehicle_id text primary key references fleet.vehicles (id) on delete restrict,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  offered boolean not null default false,
  day_minor bigint check (day_minor > 0),
  week_minor bigint check (week_minor > 0),
  month_minor bigint check (month_minor > 0),
  deposit_minor bigint not null default 0 check (deposit_minor >= 0),
  km_per_day integer check (km_per_day > 0),
  extra_km_minor bigint not null default 0 check (extra_km_minor >= 0),
  tank_litres numeric(5, 1) check (tank_litres > 0),
  insurance_covers_hire boolean not null default false,
  insurance_file text,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  unique (organization_id, vehicle_id),
  check (not offered or day_minor is not null)
);

create table fleet.renters (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 120),
  phone text check (length(phone) <= 40),
  email text check (length(email) <= 160),
  address text check (length(address) <= 300),
  birth_date date,
  licence_country text not null default 'Jamaica' check (length(licence_country) <= 60),
  issued_by text check (length(issued_by) <= 120),
  licence_code text,
  licence_mark text,
  licence_last3 text check (length(licence_last3) <= 3),
  licence_class text check (length(licence_class) <= 40),
  licence_expiry date,
  first_issued date,
  licence_front_file text,
  licence_back_file text,
  passport_code text,
  passport_file text,
  emergency_name text check (length(emergency_name) <= 120),
  emergency_phone text check (length(emergency_phone) <= 40),
  notes text check (length(notes) <= 1000),
  different_from uuid[] not null default '{}',
  blocked_at timestamptz,
  blocked_by uuid,
  blocked_reason text check (length(blocked_reason) <= 300),
  details_removed_at timestamptz,
  purge_on date not null default (((now() at time zone 'America/Jamaica')::date + interval '12 months')::date),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index renters_one_licence on fleet.renters (organization_id, licence_mark) where licence_mark is not null;
create index renters_name on fleet.renters (organization_id, lower(name));

create table fleet.rentals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  number integer not null,
  renter_id uuid not null,
  vehicle_id text not null references fleet.vehicles (id) on delete restrict,
  status text not null default 'booked' check (status in ('booked', 'out', 'returned', 'closed', 'cancelled', 'no_show')),
  start_at timestamptz not null,
  due_at timestamptz not null,
  out_at timestamptz,
  back_at timestamptz,
  closed_at timestamptz,
  -- The price as agreed. Never read again from the car's prices.
  day_minor bigint not null check (day_minor > 0),
  week_minor bigint check (week_minor > 0),
  month_minor bigint check (month_minor > 0),
  days integer not null check (days between 1 and 400),
  mix jsonb not null default '{}'::jsonb,
  hire_minor bigint not null check (hire_minor > 0),
  deposit_due_minor bigint not null default 0 check (deposit_due_minor >= 0),
  cancel_fee_minor bigint not null default 0 check (cancel_fee_minor >= 0),
  no_show_fee_minor bigint not null default 0 check (no_show_fee_minor >= 0),
  free_minutes integer not null,
  km_per_day integer,
  extra_km_minor bigint not null default 0,
  -- false once cancelled or not picked up: no day was used, so only the fee is owed.
  hire_counts boolean not null default true,
  -- Income is counted day by day. After an extension the rest of the price is spread from these.
  days_posted integer not null default 0,
  base_day integer not null default 0,
  base_minor bigint not null default 0,
  pickup_place text check (length(pickup_place) <= 160),
  note text check (length(note) <= 1000),
  past_reason text check (length(past_reason) <= 300),
  override_reason text check (length(override_reason) <= 300),
  end_reason text check (length(end_reason) <= 300),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, number),
  foreign key (organization_id, renter_id) references fleet.renters (organization_id, id) on delete restrict,
  check (due_at > start_at)
);
create unique index rentals_one_out_per_car on fleet.rentals (vehicle_id) where status = 'out';
create index rentals_by_status on fleet.rentals (organization_id, status, due_at);
create index rentals_by_start on fleet.rentals (organization_id, start_at);
create index rentals_by_renter on fleet.rentals (organization_id, renter_id);
create index rentals_by_car on fleet.rentals (vehicle_id, start_at);

create table fleet.rental_drivers (
  organization_id uuid not null,
  rental_id uuid not null,
  renter_id uuid not null,
  main boolean not null default false,
  primary key (rental_id, renter_id),
  foreign key (organization_id, rental_id) references fleet.rentals (organization_id, id) on delete restrict,
  foreign key (organization_id, renter_id) references fleet.renters (organization_id, id) on delete restrict
);
create unique index rental_drivers_one_main on fleet.rental_drivers (rental_id) where main;
create index rental_drivers_by_renter on fleet.rental_drivers (organization_id, renter_id);

-- One row for every reason a car isn't free. The database itself refuses two that overlap.
create table fleet.rental_holds (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  vehicle_id text not null references fleet.vehicles (id) on delete restrict,
  kind text not null check (kind in ('rental', 'shop', 'off_road')),
  rental_id uuid,
  work_order_id uuid references fleet.service_work_orders (id) on delete cascade,
  during tstzrange not null check (not isempty(during)),
  clash boolean not null default false,
  reason text check (length(reason) <= 300),
  released_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  unique (organization_id, id),
  foreign key (organization_id, rental_id) references fleet.rentals (organization_id, id) on delete restrict,
  check ((kind = 'rental') = (rental_id is not null)),
  check ((kind = 'shop') = (work_order_id is not null)),
  check (kind <> 'rental' or not clash),
  constraint rental_holds_no_overlap exclude using gist (vehicle_id with =, during with &&)
    where (released_at is null and not clash)
);
create unique index rental_holds_one_per_rental on fleet.rental_holds (rental_id) where released_at is null and rental_id is not null;
create unique index rental_holds_one_per_job on fleet.rental_holds (work_order_id) where released_at is null and work_order_id is not null;
create index rental_holds_live on fleet.rental_holds (organization_id, vehicle_id) where released_at is null;

create table fleet.rental_handovers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  rental_id uuid not null,
  vehicle_id text not null references fleet.vehicles (id) on delete restrict,
  kind text not null check (kind in ('out', 'in')),
  step integer not null default 1,
  -- What was typed so far, so a hand-over left halfway opens where it stopped.
  draft jsonb not null default '{}'::jsonb,
  at timestamptz,
  km integer check (km between 0 and 2000000),
  fuel_eighths integer check (fuel_eighths between 0 and 8),
  marks jsonb not null default '[]'::jsonb,
  next_use text check (next_use in ('ready', 'clean', 'shop')),
  time_reason text check (length(time_reason) <= 300),
  override_reason text check (length(override_reason) <= 300),
  agreement_text text,
  agreement_version integer,
  agreement_mark text,
  signatures jsonb not null default '[]'::jsonb,
  done_at timestamptz,
  done_by uuid,
  undone_at timestamptz,
  undone_by uuid,
  undone_reason text check (length(undone_reason) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid,
  unique (organization_id, id),
  foreign key (organization_id, rental_id) references fleet.rentals (organization_id, id) on delete restrict
);
create unique index rental_handovers_one on fleet.rental_handovers (rental_id, vehicle_id, kind) where undone_at is null;
create index rental_handovers_by_rental on fleet.rental_handovers (rental_id);

create table fleet.rental_charges (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  rental_id uuid not null,
  kind text not null check (kind in ('late', 'km', 'fuel', 'damage', 'toll', 'ticket', 'cancel_fee', 'no_show_fee', 'other', 'discount')),
  amount_minor bigint not null check (amount_minor >= 0),
  -- "Cost to come": no amount yet, and the rental can't close.
  pending boolean not null default false,
  settles_id uuid,
  sum_shown text check (length(sum_shown) <= 300),
  note text check (length(note) <= 300),
  reason text check (length(reason) <= 300),
  place text check (length(place) <= 80),
  ticket_number text check (length(ticket_number) <= 60),
  happened_at timestamptz,
  source_key text,
  toll_charge_id uuid,
  undoes uuid,
  posted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid,
  unique (organization_id, id),
  unique (organization_id, source_key),
  foreign key (organization_id, rental_id) references fleet.rentals (organization_id, id) on delete restrict,
  foreign key (organization_id, undoes) references fleet.rental_charges (organization_id, id),
  foreign key (organization_id, settles_id) references fleet.rental_charges (organization_id, id),
  foreign key (organization_id, toll_charge_id) references toll.charges (organization_id, id),
  check (pending = (amount_minor = 0)),
  check ((kind = 'toll') = (toll_charge_id is not null))
);
create unique index rental_charges_undone_once on fleet.rental_charges (undoes) where undoes is not null;
create index rental_charges_by_rental on fleet.rental_charges (rental_id);
create index rental_charges_by_toll on fleet.rental_charges (toll_charge_id) where toll_charge_id is not null;

create table fleet.rental_photos (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  rental_id uuid not null,
  handover_id uuid,
  charge_id uuid,
  side text not null check (side in ('front', 'back', 'left', 'right', 'inside', 'dashboard', 'mark', 'damage', 'ticket')),
  file text not null check (length(file) <= 400),
  created_at timestamptz not null default now(),
  created_by uuid,
  foreign key (organization_id, rental_id) references fleet.rentals (organization_id, id) on delete restrict,
  foreign key (organization_id, handover_id) references fleet.rental_handovers (organization_id, id),
  foreign key (organization_id, charge_id) references fleet.rental_charges (organization_id, id)
);
create unique index rental_photos_one_per_side on fleet.rental_photos (handover_id, side)
  where side in ('front', 'back', 'left', 'right', 'inside', 'dashboard');
create index rental_photos_by_rental on fleet.rental_photos (rental_id);

create table fleet.rental_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  rental_id uuid not null,
  receipt integer,
  kind text not null check (kind in ('payment', 'refund', 'deposit_in', 'deposit_out', 'deposit_used', 'write_off')),
  amount_minor bigint not null check (amount_minor > 0),
  method text check (method in ('cash', 'card', 'transfer')),
  paid_on date not null,
  reference text check (length(reference) <= 80),
  card_last4 text check (card_last4 ~ '^[0-9]{4}$'),
  approval_code text check (length(approval_code) <= 20),
  file text check (length(file) <= 400),
  reason text check (length(reason) <= 300),
  undoes uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  unique (organization_id, id),
  unique (organization_id, receipt),
  foreign key (organization_id, rental_id) references fleet.rentals (organization_id, id) on delete restrict,
  foreign key (organization_id, undoes) references fleet.rental_payments (organization_id, id),
  check ((method is null) = (kind in ('deposit_used', 'write_off')))
);
create unique index rental_payments_undone_once on fleet.rental_payments (undoes) where undoes is not null;
create index rental_payments_by_rental on fleet.rental_payments (rental_id);
create index rental_payments_by_day on fleet.rental_payments (organization_id, paid_on);

-- A day of rental that was counted as income. One row per day, ever.
create table fleet.rental_days (
  organization_id uuid not null,
  rental_id uuid not null,
  n integer not null check (n > 0),
  -- The car that was out that day: after a swap, days before it stay with the first car.
  vehicle_id text not null,
  day date not null,
  amount_minor bigint not null check (amount_minor >= 0),
  created_at timestamptz not null default now(),
  primary key (rental_id, n),
  foreign key (organization_id, rental_id) references fleet.rentals (organization_id, id) on delete restrict
);
create index rental_days_by_day on fleet.rental_days (organization_id, day);
create index rental_days_by_car on fleet.rental_days (organization_id, vehicle_id);

-- Cash and card money that reached the bank together: one bank line, many payments.
create table fleet.rental_bankings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  statement_line_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  undone_at timestamptz,
  undone_by uuid,
  unique (organization_id, id),
  foreign key (organization_id, statement_line_id) references fleet.statement_lines (organization_id, id) on delete cascade
);
create unique index rental_bankings_one_per_line on fleet.rental_bankings (statement_line_id) where undone_at is null;
create table fleet.rental_banking_payments (
  organization_id uuid not null,
  banking_id uuid not null,
  payment_id uuid not null,
  undone_at timestamptz,
  primary key (banking_id, payment_id),
  foreign key (organization_id, banking_id) references fleet.rental_bankings (organization_id, id) on delete cascade,
  foreign key (organization_id, payment_id) references fleet.rental_payments (organization_id, id) on delete restrict
);
create unique index rental_banking_payments_once on fleet.rental_banking_payments (payment_id) where undone_at is null;

-- Tolls staff said are not a renter's, so they don't come up again.
create table fleet.rental_toll_answers (
  organization_id uuid not null,
  toll_charge_id uuid not null,
  answer text not null check (answer in ('not_renter', 'waiting')),
  why text check (length(why) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (organization_id, toll_charge_id),
  foreign key (organization_id, toll_charge_id) references toll.charges (organization_id, id) on delete cascade
);

create table fleet.rental_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null,
  rental_id uuid,
  renter_id uuid,
  what text not null check (length(what) <= 60),
  detail text check (length(detail) <= 400),
  before jsonb,
  after jsonb,
  at timestamptz not null default now(),
  by uuid,
  foreign key (organization_id, rental_id) references fleet.rentals (organization_id, id) on delete restrict,
  foreign key (organization_id, renter_id) references fleet.renters (organization_id, id) on delete restrict
);
create index rental_events_by_rental on fleet.rental_events (rental_id, id desc);
create index rental_events_by_renter on fleet.rental_events (renter_id, id desc) where renter_id is not null;

-- The answer to each action sent, so the same one sent twice is done once.
create table fleet.rental_commands (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  command_id uuid not null,
  action text not null,
  result jsonb,
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (organization_id, command_id)
);
create index rental_commands_old on fleet.rental_commands (created_at);

-- Files whose keeping time is over. The file job deletes them and then the row.
create table fleet.rental_file_purges (
  file text primary key,
  organization_id uuid not null,
  added_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['rental_settings', 'rental_car_terms', 'renters', 'rentals', 'rental_drivers', 'rental_holds',
    'rental_handovers', 'rental_photos', 'rental_charges', 'rental_payments', 'rental_days', 'rental_bankings',
    'rental_banking_payments', 'rental_toll_answers', 'rental_events', 'rental_commands', 'rental_file_purges'] loop
    execute format('alter table fleet.%I enable row level security', t);
    execute format('revoke all on fleet.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on fleet.%I to service_role', t);
  end loop;
end $$;

-- ── Records that are only ever added ────────────────────────────────────────────────────────────
create or replace function fleet.rental_add_only() returns trigger language plpgsql set search_path to '' as $$
begin
  raise exception 'RENTAL:add_only' using detail = tg_table_name || ' rows are never changed or deleted. Add an opposite record.';
end $$;
create trigger rental_charges_add_only before update or delete on fleet.rental_charges for each row execute function fleet.rental_add_only();
create trigger rental_payments_add_only before update or delete on fleet.rental_payments for each row execute function fleet.rental_add_only();
create trigger rental_days_add_only before update or delete on fleet.rental_days for each row execute function fleet.rental_add_only();
create trigger rental_events_add_only before update or delete on fleet.rental_events for each row execute function fleet.rental_add_only();

-- A signed agreement can't be changed, and a finished hand-over is never deleted.
create or replace function fleet.rental_handover_guard() returns trigger language plpgsql set search_path to '' as $$
begin
  if tg_op = 'DELETE' then
    if old.done_at is not null then raise exception 'RENTAL:add_only' using detail = 'A finished hand-over is never deleted.'; end if;
    return old;
  end if;
  if old.done_at is not null and (
    new.agreement_text is distinct from old.agreement_text or new.agreement_mark is distinct from old.agreement_mark
    or new.signatures is distinct from old.signatures or new.km is distinct from old.km
    or new.fuel_eighths is distinct from old.fuel_eighths or new.marks is distinct from old.marks
    or new.at is distinct from old.at or new.done_at is distinct from old.done_at or new.vehicle_id is distinct from old.vehicle_id) then
    raise exception 'RENTAL:signed' using detail = 'A finished hand-over can''t be changed.';
  end if;
  return new;
end $$;
create trigger rental_handover_guard before update or delete on fleet.rental_handovers for each row execute function fleet.rental_handover_guard();

-- Only the steps in the plan (7.1) are possible, whoever asks.
create or replace function fleet.rental_status_guard() returns trigger language plpgsql set search_path to '' as $$
begin
  if new.status is distinct from old.status and (old.status || '>' || new.status) not in (
    'booked>out', 'booked>cancelled', 'booked>no_show', 'out>returned', 'out>booked',
    'returned>closed', 'cancelled>closed', 'no_show>closed', 'closed>returned') then
    raise exception 'RENTAL:status' using detail = 'A rental can''t go from ' || old.status || ' to ' || new.status || '.';
  end if;
  return new;
end $$;
create trigger rental_status_guard before update on fleet.rentals for each row execute function fleet.rental_status_guard();

-- ── A car can't be with a renter and with a driver ──────────────────────────────────────────────
create or replace function fleet.rental_driver_block() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if new.current_driver_id is not null and btrim(new.current_driver_id) <> ''
    and new.current_driver_id is distinct from (case when tg_op = 'UPDATE' then old.current_driver_id end)
    and exists (select 1 from fleet.rentals r where r.vehicle_id = new.id and r.status = 'out') then
    raise exception 'RENTAL:car_out' using detail = 'This car is out with a renter. Take it back first.';
  end if;
  return new;
end $$;
create trigger rental_driver_block before insert or update of current_driver_id on fleet.vehicles
  for each row execute function fleet.rental_driver_block();

-- Rental can't be switched off while there are rentals still open.
create or replace function fleet.rental_line_off_block() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if 'rental' = any (coalesce(old.service_lines, '{}')) and not ('rental' = any (coalesce(new.service_lines, '{}')))
    and exists (select 1 from fleet.rentals r where r.organization_id = new.id and r.status in ('booked', 'out', 'returned')) then
    raise exception 'RENTAL:still_open' using detail = 'Close every rental first, then Rental can be switched off.';
  end if;
  return new;
end $$;
create trigger rental_line_off_block before update of service_lines on public.organizations
  for each row execute function fleet.rental_line_off_block();

-- ── Shop jobs hold the car ──────────────────────────────────────────────────────────────────────
-- A shop job has no end date, so it holds the car from its start to three days from now, and the nightly job
-- moves that along while the job is open. If it runs into a booking, both are kept and it is marked as a clash.
create or replace function fleet.rental_sync_shop_hold(p_job uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare
  w fleet.service_work_orders;
  v_open boolean;
  v_during tstzrange;
  v_hold fleet.rental_holds;
  v_clash boolean;
begin
  select * into w from fleet.service_work_orders where id = p_job;
  if not found then return; end if;
  -- Only cars that are rented out have holds.
  if not exists (select 1 from fleet.rental_car_terms t where t.vehicle_id = w.vehicle_id and t.organization_id::text = w.organization_id) then
    return;
  end if;
  perform 1 from fleet.vehicles v where v.id = w.vehicle_id for update;
  select * into v_hold from fleet.rental_holds h where h.work_order_id = p_job and h.released_at is null;
  v_open := w.status not in ('done', 'cancelled');
  if not v_open then
    if v_hold.id is not null then
      update fleet.rental_holds set released_at = now() where id = v_hold.id;
    end if;
    return;
  end if;
  v_during := tstzrange(
    coalesce(lower(v_hold.during), least(coalesce(w.at_shop_at, w.sent_at, w.created_at), now())),
    now() + interval '3 days');
  v_clash := exists (select 1 from fleet.rental_holds h where h.vehicle_id = w.vehicle_id and h.released_at is null
    and not h.clash and h.id is distinct from v_hold.id and h.during && v_during);
  if v_hold.id is null then
    insert into fleet.rental_holds (organization_id, vehicle_id, kind, work_order_id, during, clash, reason)
    values (w.organization_id::uuid, w.vehicle_id, 'shop', w.id, v_during, v_clash, nullif(btrim(coalesce(w.shop_name, '')), ''));
  else
    update fleet.rental_holds set during = v_during, clash = v_clash where id = v_hold.id;
  end if;
end $$;

create or replace function fleet.rental_shop_job_changed() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  perform fleet.rental_sync_shop_hold(new.id);
  return null;
end $$;
create trigger rental_shop_job_changed after insert or update of status, vehicle_id on fleet.service_work_orders
  for each row execute function fleet.rental_shop_job_changed();

-- ── The car with a renter at one moment (used to say what kind of work a cost belongs to) ───────
create or replace function public.svc_rental_at(p_org uuid, p_vehicle text, p_at timestamptz) returns uuid
language sql stable security definer set search_path to '' as $$
  select h.rental_id
  from fleet.rental_handovers h
  where h.organization_id = p_org and h.vehicle_id = p_vehicle and h.kind = 'out'
    and h.done_at is not null and h.undone_at is null and h.at <= p_at
    and not exists (select 1 from fleet.rental_handovers b where b.rental_id = h.rental_id and b.vehicle_id = h.vehicle_id
      and b.kind = 'in' and b.done_at is not null and b.undone_at is null and b.at <= p_at)
  order by h.at desc
  limit 1;
$$;
revoke all on function public.svc_rental_at(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.svc_rental_at(uuid, text, timestamptz) to service_role;
revoke all on function fleet.rental_sync_shop_hold(uuid) from public, anon, authenticated;
revoke all on function fleet.rental_driver_block() from public, anon, authenticated;
revoke all on function fleet.rental_line_off_block() from public, anon, authenticated;
revoke all on function fleet.rental_shop_job_changed() from public, anon, authenticated;
