-- Financial statements, build step 2 (docs/financial-statements-plan.md FS-01..FS-04):
-- what only the owner knows — books start + opening balances, car prices, car loans,
-- and money the owner put in or took out. Only the fleet-ops server reads or writes
-- these (service role, through svc_fs_setup_get / svc_fs_setup_write).

create table if not exists fleet.fs_books (
  organization_id uuid primary key,
  books_start date not null default date '2026-01-01',
  cash_at_bank numeric(14, 2) not null default 0,
  cash_with_drivers numeric(14, 2) not null default 0,
  gas_card numeric(14, 2) not null default 0,
  toll_tags numeric(14, 2) not null default 0,
  bills_owed numeric(14, 2) not null default 0,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

create table if not exists fleet.fixed_assets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  vehicle_id text,
  label text not null,
  price numeric(14, 2) not null check (price > 0),
  bought_on date not null,
  life_years integer not null default 5 check (life_years between 1 and 20),
  salvage_percent numeric(5, 2) not null default 20 check (salvage_percent between 0 and 90),
  paid_with text not null default 'cash' check (paid_with in ('cash', 'loan')),
  disposed_on date,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fixed_assets_disposed check (disposed_on is null or disposed_on >= bought_on)
);
create unique index if not exists fixed_assets_org_vehicle_uq
  on fleet.fixed_assets (organization_id, vehicle_id) where vehicle_id is not null;
create index if not exists fixed_assets_org_idx on fleet.fixed_assets (organization_id);

create table if not exists fleet.loans (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  lender text not null,
  vehicle_id text,
  amount numeric(14, 2) not null check (amount > 0),
  start_on date not null,
  annual_rate numeric(6, 3) not null check (annual_rate between 0 and 100),
  monthly_payment numeric(14, 2) not null check (monthly_payment > 0),
  paid_from_account_id uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists loans_org_idx on fleet.loans (organization_id);

create table if not exists fleet.owner_money (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  direction text not null check (direction in ('in', 'out')),
  amount numeric(14, 2) not null check (amount > 0),
  on_date date not null,
  how text not null default 'bank' check (how in ('bank', 'cash')),
  account_id uuid,
  note text check (note is null or char_length(note) <= 500),
  updated_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists owner_money_org_date_idx on fleet.owner_money (organization_id, on_date);

alter table fleet.fs_books enable row level security;
alter table fleet.fixed_assets enable row level security;
alter table fleet.loans enable row level security;
alter table fleet.owner_money enable row level security;
revoke all on fleet.fs_books, fleet.fixed_assets, fleet.loans, fleet.owner_money from public, anon, authenticated;
grant select, insert, update, delete on fleet.fs_books, fleet.fixed_assets, fleet.loans, fleet.owner_money to service_role;

-- Everything Set up shows, for one company (small tables; no ledger rows).
create or replace function public.svc_fs_setup_get(p_org uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'fleet', 'public'
as $$
  select jsonb_build_object(
    'books', (
      select jsonb_build_object(
        'booksStart', b.books_start, 'cashAtBank', b.cash_at_bank, 'cashWithDrivers', b.cash_with_drivers,
        'gasCard', b.gas_card, 'tollTags', b.toll_tags, 'billsOwed', b.bills_owed, 'updatedAt', b.updated_at)
      from fleet.fs_books b where b.organization_id = p_org
    ),
    'assets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'vehicleId', a.vehicle_id, 'label', a.label, 'price', a.price, 'boughtOn', a.bought_on,
        'lifeYears', a.life_years, 'salvagePercent', a.salvage_percent, 'paidWith', a.paid_with,
        'disposedOn', a.disposed_on) order by a.bought_on, a.label)
      from fleet.fixed_assets a where a.organization_id = p_org
    ), '[]'::jsonb),
    'loans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'lender', l.lender, 'vehicleId', l.vehicle_id, 'amount', l.amount, 'startOn', l.start_on,
        'annualRate', l.annual_rate, 'monthlyPayment', l.monthly_payment, 'paidFromAccountId', l.paid_from_account_id)
        order by l.start_on)
      from fleet.loans l where l.organization_id = p_org
    ), '[]'::jsonb),
    'ownerMoney', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'direction', o.direction, 'amount', o.amount, 'onDate', o.on_date, 'how', o.how,
        'accountId', o.account_id, 'note', o.note) order by o.on_date desc, o.created_at desc)
      from fleet.owner_money o where o.organization_id = p_org
    ), '[]'::jsonb),
    'vehicles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'plate', v.license_plate, 'make', v.make, 'model', v.model, 'year', v.year, 'status', v.status)
        order by v.license_plate)
      from fleet.vehicles v where v.organization_id = p_org::text
    ), '[]'::jsonb),
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'bankName', m.bank_name, 'nickname', m.nickname, 'last4', m.last4) order by m.created_at)
      from fleet.money_accounts m where m.organization_id = p_org and m.kind = 'bank' and coalesce(m.is_active, true)
    ), '[]'::jsonb)
  )
$$;

-- One write: p_kind = books | asset | loan | owner_money. p_data null with an id deletes the row.
create or replace function public.svc_fs_setup_write(p_org uuid, p_kind text, p_id uuid, p_data jsonb, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'fleet', 'public'
as $$
declare
  v_id uuid;
begin
  if p_org is null then
    raise exception 'statement setup needs a company';
  end if;

  if p_kind = 'books' then
    insert into fleet.fs_books as b (organization_id, books_start, cash_at_bank, cash_with_drivers, gas_card, toll_tags, bills_owed, updated_by, updated_at)
    values (
      p_org,
      coalesce((p_data ->> 'booksStart')::date, date '2026-01-01'),
      coalesce((p_data ->> 'cashAtBank')::numeric, 0),
      coalesce((p_data ->> 'cashWithDrivers')::numeric, 0),
      coalesce((p_data ->> 'gasCard')::numeric, 0),
      coalesce((p_data ->> 'tollTags')::numeric, 0),
      coalesce((p_data ->> 'billsOwed')::numeric, 0),
      p_user, now())
    on conflict (organization_id) do update set
      books_start = excluded.books_start, cash_at_bank = excluded.cash_at_bank,
      cash_with_drivers = excluded.cash_with_drivers, gas_card = excluded.gas_card,
      toll_tags = excluded.toll_tags, bills_owed = excluded.bills_owed,
      updated_by = excluded.updated_by, updated_at = now();
    return jsonb_build_object('ok', true);
  end if;

  if p_kind not in ('asset', 'loan', 'owner_money') then
    raise exception 'unknown setup kind %', p_kind;
  end if;

  if p_data is null then
    if p_id is null then
      raise exception 'delete needs an id';
    end if;
    if p_kind = 'asset' then
      delete from fleet.fixed_assets where id = p_id and organization_id = p_org;
    elsif p_kind = 'loan' then
      delete from fleet.loans where id = p_id and organization_id = p_org;
    else
      delete from fleet.owner_money where id = p_id and organization_id = p_org;
    end if;
    return jsonb_build_object('ok', true, 'deleted', p_id);
  end if;

  if p_kind = 'asset' then
    if p_id is null then
      insert into fleet.fixed_assets (organization_id, vehicle_id, label, price, bought_on, life_years, salvage_percent, paid_with, disposed_on, updated_by)
      values (p_org, nullif(p_data ->> 'vehicleId', ''), p_data ->> 'label', (p_data ->> 'price')::numeric,
        (p_data ->> 'boughtOn')::date, coalesce((p_data ->> 'lifeYears')::int, 5),
        coalesce((p_data ->> 'salvagePercent')::numeric, 20), coalesce(p_data ->> 'paidWith', 'cash'),
        nullif(p_data ->> 'disposedOn', '')::date, p_user)
      returning id into v_id;
    else
      update fleet.fixed_assets set
        vehicle_id = nullif(p_data ->> 'vehicleId', ''), label = p_data ->> 'label', price = (p_data ->> 'price')::numeric,
        bought_on = (p_data ->> 'boughtOn')::date, life_years = coalesce((p_data ->> 'lifeYears')::int, 5),
        salvage_percent = coalesce((p_data ->> 'salvagePercent')::numeric, 20),
        paid_with = coalesce(p_data ->> 'paidWith', 'cash'), disposed_on = nullif(p_data ->> 'disposedOn', '')::date,
        updated_by = p_user, updated_at = now()
      where id = p_id and organization_id = p_org
      returning id into v_id;
    end if;
  elsif p_kind = 'loan' then
    if p_id is null then
      insert into fleet.loans (organization_id, lender, vehicle_id, amount, start_on, annual_rate, monthly_payment, paid_from_account_id, updated_by)
      values (p_org, p_data ->> 'lender', nullif(p_data ->> 'vehicleId', ''), (p_data ->> 'amount')::numeric,
        (p_data ->> 'startOn')::date, (p_data ->> 'annualRate')::numeric, (p_data ->> 'monthlyPayment')::numeric,
        nullif(p_data ->> 'paidFromAccountId', '')::uuid, p_user)
      returning id into v_id;
    else
      update fleet.loans set
        lender = p_data ->> 'lender', vehicle_id = nullif(p_data ->> 'vehicleId', ''), amount = (p_data ->> 'amount')::numeric,
        start_on = (p_data ->> 'startOn')::date, annual_rate = (p_data ->> 'annualRate')::numeric,
        monthly_payment = (p_data ->> 'monthlyPayment')::numeric,
        paid_from_account_id = nullif(p_data ->> 'paidFromAccountId', '')::uuid,
        updated_by = p_user, updated_at = now()
      where id = p_id and organization_id = p_org
      returning id into v_id;
    end if;
  else
    if p_id is null then
      insert into fleet.owner_money (organization_id, direction, amount, on_date, how, account_id, note, updated_by)
      values (p_org, p_data ->> 'direction', (p_data ->> 'amount')::numeric, (p_data ->> 'onDate')::date,
        coalesce(p_data ->> 'how', 'bank'), nullif(p_data ->> 'accountId', '')::uuid, nullif(p_data ->> 'note', ''), p_user)
      returning id into v_id;
    else
      update fleet.owner_money set
        direction = p_data ->> 'direction', amount = (p_data ->> 'amount')::numeric, on_date = (p_data ->> 'onDate')::date,
        how = coalesce(p_data ->> 'how', 'bank'), account_id = nullif(p_data ->> 'accountId', '')::uuid,
        note = nullif(p_data ->> 'note', ''), updated_by = p_user
      where id = p_id and organization_id = p_org
      returning id into v_id;
    end if;
  end if;

  if v_id is null then
    raise exception 'setup item not found';
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end
$$;

revoke all on function public.svc_fs_setup_get(uuid) from public, anon, authenticated;
revoke all on function public.svc_fs_setup_write(uuid, text, uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.svc_fs_setup_get(uuid) to service_role;
grant execute on function public.svc_fs_setup_write(uuid, text, uuid, jsonb, uuid) to service_role;
