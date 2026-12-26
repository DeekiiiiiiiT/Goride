-- Driver bank payments, slice 1 (docs/plans/driver-bank-payments.md §8, §9, F-09, F-10).
-- One bank transfer from a driver is one row in fleet.driver_payments: the weeks it paid
-- (parts), what is kept for the next week, and what was given back. A bank line only ever links
-- to that one row, so the database itself refuses counting or linking the same money twice.
-- Every save below is one transaction: all of it, or none of it.

-- 0. No line may still use the old link kind (none on live, checked 25 Dec 2026).
do $$
begin
  if exists (select 1 from fleet.statement_lines where link_type = 'driver_payment') then
    raise exception 'driver_payment links still exist: move them to driver_transfer first';
  end if;
end $$;

-- 1. Tables (service role only) ------------------------------------------------------------

create table if not exists fleet.driver_bank_accounts (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  driver_id text not null,
  account_name text not null default '',
  bank_name text not null default '',
  branch text not null default '',
  account_number text not null default '',
  account_type text check (account_type is null or account_type in ('savings', 'chequing')),
  details_changed_at timestamptz,
  checked_by text,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, driver_id)
);

create table if not exists fleet.driver_reference_codes (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  driver_id text not null,
  code text not null check (code ~ '^[A-Z]{1,10}[0-9]{2,3}$'),
  created_at timestamptz not null default now(),
  primary key (organization_id, driver_id),
  unique (organization_id, code)
);

create table if not exists fleet.driver_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  driver_id text not null,
  amount_minor bigint not null check (amount_minor > 0),
  kept_minor bigint not null default 0 check (kept_minor >= 0),
  returned_minor bigint not null default 0 check (returned_minor >= 0),
  returned_reason text,
  returned_at timestamptz,
  paid_on date not null,
  source text not null check (source in ('line', 'notice', 'existing')),
  source_id text not null,
  status text not null default 'posted' check (status in ('posted', 'reversed')),
  reversed_reason text,
  reversed_at timestamptz,
  reversed_by text,
  created_by text,
  created_at timestamptz not null default now()
);
create unique index if not exists driver_payments_one_per_source
  on fleet.driver_payments (organization_id, source, source_id) where status = 'posted';
create index if not exists driver_payments_org_driver_idx
  on fleet.driver_payments (organization_id, driver_id, paid_on desc);
create index if not exists driver_payments_kept_idx
  on fleet.driver_payments (organization_id) where status = 'posted' and kept_minor > 0;

create table if not exists fleet.driver_payment_parts (
  payment_id uuid not null references fleet.driver_payments (id) on delete restrict,
  movement_id uuid not null references ledger.settlement_movements (id) on delete restrict,
  week_start date not null,
  amount_minor bigint not null check (amount_minor > 0),
  posted boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (payment_id, movement_id)
);
-- A logged payment sits in one posted transfer only.
create unique index if not exists driver_payment_parts_one_transfer
  on fleet.driver_payment_parts (movement_id) where posted;

alter table fleet.driver_bank_accounts enable row level security;
alter table fleet.driver_reference_codes enable row level security;
alter table fleet.driver_payments enable row level security;
alter table fleet.driver_payment_parts enable row level security;
revoke all on table fleet.driver_bank_accounts, fleet.driver_reference_codes, fleet.driver_payments, fleet.driver_payment_parts
  from public, anon, authenticated, service_role;
-- Payments, parts and codes change only through the functions below.
grant select on table fleet.driver_reference_codes, fleet.driver_payments, fleet.driver_payment_parts to service_role;
grant select, insert, update, delete on table fleet.driver_bank_accounts to service_role;

-- Weeks + kept + given back = the transfer, to the cent, checked when the save commits.
create or replace function fleet.check_driver_payment_balance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_id uuid;
  v_pay fleet.driver_payments%rowtype;
  v_parts bigint;
begin
  if tg_table_name = 'driver_payments' then v_id := new.id; else v_id := new.payment_id; end if;
  select * into v_pay from fleet.driver_payments where id = v_id;
  if not found then return null; end if;
  if exists (
    select 1 from fleet.driver_payment_parts
    where payment_id = v_id and posted is distinct from (v_pay.status = 'posted')
  ) then
    raise exception 'driver payment % and its weeks are not in the same state', v_id;
  end if;
  if v_pay.status <> 'posted' then return null; end if;
  select coalesce(sum(amount_minor), 0) into v_parts from fleet.driver_payment_parts where payment_id = v_id;
  if v_parts + v_pay.kept_minor + v_pay.returned_minor <> v_pay.amount_minor then
    raise exception 'driver payment % does not add up: % + % + % <> %',
      v_id, v_parts, v_pay.kept_minor, v_pay.returned_minor, v_pay.amount_minor;
  end if;
  return null;
end;
$function$;

drop trigger if exists driver_payments_balance on fleet.driver_payments;
create constraint trigger driver_payments_balance
  after insert or update on fleet.driver_payments
  deferrable initially deferred for each row execute function fleet.check_driver_payment_balance();
drop trigger if exists driver_payment_parts_balance on fleet.driver_payment_parts;
create constraint trigger driver_payment_parts_balance
  after insert or update on fleet.driver_payment_parts
  deferrable initially deferred for each row execute function fleet.check_driver_payment_balance();

-- A payment inside a posted transfer can't be voided on its own by any other path.
create or replace function fleet.guard_transfer_movement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if coalesce(current_setting('fleet.reversing_transfer', true), '') <> 'on'
     and exists (select 1 from fleet.driver_payment_parts where movement_id = new.id and posted) then
    raise exception 'This payment is part of one bank transfer. Reverse the whole transfer.'
      using errcode = 'P0001', hint = 'IN_TRANSFER';
  end if;
  return new;
end;
$function$;
drop trigger if exists settlement_movements_transfer_guard on ledger.settlement_movements;
create trigger settlement_movements_transfer_guard
  before update of status on ledger.settlement_movements
  for each row when (new.status = 'void' and old.status is distinct from 'void')
  execute function fleet.guard_transfer_movement();

-- 2. Link kinds, one waiting payout per week, unfinished wallet records -----------------------

alter table fleet.statement_lines drop constraint if exists statement_lines_link_type_check;
alter table fleet.statement_lines add constraint statement_lines_link_type_check check (
  link_type is null or link_type = any (array[
    'expense_doc', 'fuel_entry', 'toll_topup', 'fuel_topup', 'deposit_week', 'transfer_line',
    'cash_lodged', 'driver_transfer', 'driver_payout', 'driver_return'
  ]::text[])
);

-- One record, one bank line (RECON-03), except kept money: it can go back to a driver in several
-- transfers, each checked against what is still kept.
drop index if exists fleet.statement_lines_one_line_per_link;
create unique index statement_lines_one_line_per_link
  on fleet.statement_lines (organization_id, link_type, link_id)
  where link_id is not null and link_id <> 'pending' and link_type is not null and link_type <> 'driver_return';

-- F-10: while a payout waits for the bank or for approval, no second one for that driver and week.
create unique index if not exists settlement_movements_one_waiting_pay
  on ledger.settlement_movements (organization_id, driver_id, period_anchor)
  where kind = 'pay' and status = 'pending';

-- Money saved here, wallet record and week still to be brought up to date by the server.
create index if not exists settlement_movements_wallet_pending_idx
  on ledger.settlement_movements (organization_id, driver_id)
  where (metadata ->> 'walletPending') = 'true';

-- 3. Views for the server ---------------------------------------------------------------------

create or replace view public.fleet_driver_bank_accounts with (security_invoker = true) as
  select organization_id, driver_id, account_name, bank_name, branch, account_number, account_type,
    details_changed_at, checked_by, checked_at, created_at, updated_at
  from fleet.driver_bank_accounts;
create or replace view public.fleet_driver_reference_codes with (security_invoker = true) as
  select organization_id, driver_id, code, created_at from fleet.driver_reference_codes;
create or replace view public.fleet_driver_payments with (security_invoker = true) as
  select id, organization_id, driver_id, amount_minor, kept_minor, returned_minor, returned_reason, returned_at,
    paid_on, source, source_id, status, reversed_reason, reversed_at, reversed_by, created_by, created_at
  from fleet.driver_payments;
create or replace view public.fleet_driver_payment_parts with (security_invoker = true) as
  select payment_id, movement_id, week_start, amount_minor, posted, created_at
  from fleet.driver_payment_parts;
revoke all on table public.fleet_driver_bank_accounts, public.fleet_driver_reference_codes,
  public.fleet_driver_payments, public.fleet_driver_payment_parts from public, anon, authenticated, service_role;
grant select on table public.fleet_driver_reference_codes, public.fleet_driver_payments, public.fleet_driver_payment_parts to service_role;
grant select, insert, update, delete on table public.fleet_driver_bank_accounts to service_role;

-- F-01: company drivers' bank details move out of the driver record (the old copy goes in slice 3).
insert into fleet.driver_bank_accounts (organization_id, driver_id, account_name, bank_name, branch, account_number, account_type)
select o.id, d.id,
  left(coalesce(d.payload_json -> 'bankInfo' ->> 'accountName', ''), 120),
  left(coalesce(d.payload_json -> 'bankInfo' ->> 'bankName', ''), 120),
  left(coalesce(d.payload_json -> 'bankInfo' ->> 'branch', ''), 120),
  left(coalesce(d.payload_json -> 'bankInfo' ->> 'accountNumber', ''), 40),
  case lower(coalesce(d.payload_json -> 'bankInfo' ->> 'accountType', ''))
    when 'savings' then 'savings'
    when 'chequing' then 'chequing' when 'checking' then 'chequing' when 'current' then 'chequing'
  end
from fleet.drivers d
join public.organizations o on o.id::text = d.organization_id
where jsonb_typeof(d.payload_json -> 'bankInfo') = 'object'
  and (coalesce(d.payload_json -> 'bankInfo' ->> 'accountNumber', '') <> ''
    or coalesce(d.payload_json -> 'bankInfo' ->> 'bankName', '') <> '')
on conflict (organization_id, driver_id) do nothing;

-- 4. Helpers ------------------------------------------------------------------------------------

-- Locks one driver's week and refuses it when it is closed, changed, or not caught up yet.
create or replace function fleet.lock_driver_week(
  p_org uuid, p_driver text, p_week date, p_row_version integer default null
)
returns ledger.driver_financial_periods
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_row ledger.driver_financial_periods%rowtype;
begin
  select * into v_row
  from ledger.driver_financial_periods
  where driver_id = p_driver and period_anchor = p_week
    and (organization_id = p_org or organization_id is null)
  for update;
  if not found then
    raise exception 'That week was not found for this driver.' using errcode = 'P0001', hint = 'PERIOD_NOT_FOUND';
  end if;
  if v_row.closed_at is not null
     or v_row.status = 'closed'
     or v_row.metadata -> 'periodFrozen' = 'true'::jsonb
     or v_row.metadata -> 'signedWeek' = 'true'::jsonb
     or v_row.metadata -> 'financeCore' -> 'periodFrozen' = 'true'::jsonb
     or coalesce(v_row.metadata -> 'financeCore' ->> 'signedAt', '') <> '' then
    raise exception 'The week of % is closed.', to_char(p_week, 'FMDD Mon YYYY') using errcode = 'P0001', hint = 'PERIOD_FROZEN';
  end if;
  if exists (
    select 1 from fleet.finance_period_locks l
    where l.organization_id = p_org::text and l.week_start = p_week
  ) then
    raise exception 'The week of % is closed.', to_char(p_week, 'FMDD Mon YYYY') using errcode = 'P0001', hint = 'PERIOD_LOCKED';
  end if;
  if p_row_version is not null and v_row.row_version <> p_row_version then
    raise exception 'This week was updated by someone else. Refresh and try again.' using errcode = 'P0001', hint = 'STALE_RESIDUAL';
  end if;
  if exists (
    select 1 from ledger.settlement_movements m
    where m.organization_id = p_org and m.driver_id = p_driver and m.period_anchor = p_week
      and (m.metadata ->> 'walletPending') = 'true'
  ) then
    raise exception 'This week is still updating. Try again in a moment.' using errcode = 'P0001', hint = 'WEEK_UPDATING';
  end if;
  return v_row;
end;
$function$;

create or replace function fleet.lock_open_bank_line(p_org uuid, p_line uuid)
returns fleet.statement_lines
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_line fleet.statement_lines%rowtype;
begin
  select * into v_line from fleet.statement_lines where organization_id = p_org and id = p_line for update;
  if not found then
    raise exception 'That bank payment was not found.' using errcode = 'P0001', hint = 'LINE_NOT_FOUND';
  end if;
  if v_line.status not in ('to_review', 'suggested') or v_line.link_id is not null then
    raise exception 'This payment was already handled.' using errcode = 'P0001', hint = 'LINE_HANDLED';
  end if;
  if not exists (select 1 from fleet.money_accounts a where a.id = v_line.account_id and a.kind = 'bank') then
    raise exception 'Driver money goes through a bank account, not a card.' using errcode = 'P0001', hint = 'NOT_A_BANK_LINE';
  end if;
  return v_line;
end;
$function$;

-- The day a settlement payment happened: the day given when it was saved, else its Jamaica day (F-05, F-06).
create or replace function fleet.movement_day(p_metadata jsonb, p_created timestamptz)
returns date
language sql
stable
set search_path = ''
as $function$
  select case when p_metadata ->> 'paidOn' ~ '^\d{4}-\d{2}-\d{2}$'
    then (p_metadata ->> 'paidOn')::date
    else (p_created at time zone 'America/Jamaica')::date end;
$function$;

create or replace function fleet.link_bank_line(
  p_org uuid, p_line uuid, p_type text, p_link text, p_actor text,
  p_diff_label text default null, p_diff_amount numeric default null, p_diff_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update fleet.statement_lines
  set status = 'linked', link_type = p_type, link_id = p_link, suggestion = null, review_note = null,
      ignore_reason = null, rule_id = null, difference_label = p_diff_label,
      difference_amount = p_diff_amount, difference_note = p_diff_note,
      decided_by = p_actor, decided_at = now()
  where organization_id = p_org and id = p_line;
exception when unique_violation then
  raise exception 'That is already linked to another bank line.' using errcode = 'P0001', hint = 'ALREADY_LINKED';
end;
$function$;

-- 5. Money in -----------------------------------------------------------------------------------

-- Logs one transfer from a driver over its weeks and links the bank line, all in one save.
-- p: org, driverId, amountMinor, keptMinor, paidOn, source (line|notice), sourceId, lineId, method,
--    reference, reason, actor, weeks[{week, amountMinor, owedMinor, rowVersion}]
create or replace function fleet.post_driver_transfer(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org uuid := (p ->> 'org')::uuid;
  v_driver text := btrim(coalesce(p ->> 'driverId', ''));
  v_amount bigint := (p ->> 'amountMinor')::bigint;
  v_kept bigint := coalesce((p ->> 'keptMinor')::bigint, 0);
  v_paid date := (p ->> 'paidOn')::date;
  v_line_id uuid := nullif(p ->> 'lineId', '')::uuid;
  v_actor text := nullif(p ->> 'actor', '');
  v_actor_id uuid := case when p ->> 'actor' ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then (p ->> 'actor')::uuid end;
  v_today date := (now() at time zone 'America/Jamaica')::date;
  v_payment uuid := gen_random_uuid();
  v_line fleet.statement_lines%rowtype;
  v_period ledger.driver_financial_periods%rowtype;
  v_owed bigint;
  v_part bigint;
  v_sum bigint := 0;
  v_move uuid;
  v_moves jsonb := '[]'::jsonb;
  w jsonb;
begin
  if v_org is null or v_driver = '' or v_amount is null or v_amount <= 0 or v_kept < 0 or v_paid is null
     or coalesce(p ->> 'source', '') not in ('line', 'notice') or coalesce(p ->> 'sourceId', '') = ''
     or jsonb_typeof(coalesce(p -> 'weeks', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p -> 'weeks', '[]'::jsonb)) > 60 then
    raise exception 'The payment details are not complete.' using errcode = 'P0001', hint = 'INVALID_TRANSFER';
  end if;
  if v_paid > v_today or v_paid < v_today - 800 then
    raise exception 'Check the payment day.' using errcode = 'P0001', hint = 'INVALID_DAY';
  end if;
  if not exists (
    select 1 from fleet.drivers d
    where d.organization_id = v_org::text and (d.id = v_driver or d.payload_json ->> 'driverId' = v_driver)
  ) then
    raise exception 'That driver is not in this company.' using errcode = 'P0001', hint = 'DRIVER_NOT_FOUND';
  end if;

  insert into fleet.driver_payments (id, organization_id, driver_id, amount_minor, kept_minor, paid_on, source, source_id, created_by)
  values (v_payment, v_org, v_driver, v_amount, v_kept, v_paid, p ->> 'source', p ->> 'sourceId', v_actor);

  for w in select value from jsonb_array_elements(coalesce(p -> 'weeks', '[]'::jsonb)) order by (value ->> 'week')::date
  loop
    v_part := (w ->> 'amountMinor')::bigint;
    if v_part is null or v_part <= 0 then
      raise exception 'Every week needs an amount above zero.' using errcode = 'P0001', hint = 'INVALID_TRANSFER';
    end if;
    v_period := fleet.lock_driver_week(v_org, v_driver, (w ->> 'week')::date, (w ->> 'rowVersion')::integer);
    v_owed := greatest(0, round(-v_period.settlement_amount * 100))::bigint;
    if w ->> 'owedMinor' is not null and v_owed <> (w ->> 'owedMinor')::bigint then
      raise exception 'What the driver owes just changed. Check the weeks again.' using errcode = 'P0001', hint = 'STALE_RESIDUAL';
    end if;
    if v_part > v_owed then
      raise exception 'That is more than the week of % owes.', to_char((w ->> 'week')::date, 'FMDD Mon YYYY')
        using errcode = 'P0001', hint = 'OVER_OWED';
    end if;
    v_sum := v_sum + v_part;
    v_move := gen_random_uuid();
    insert into ledger.settlement_movements (
      id, organization_id, driver_id, period_anchor, kind, amount_minor, method, reference, reason, actor_id,
      idempotency_key, approval_state, status, source_transaction_id, metadata
    ) values (
      v_move, v_org, v_driver, (w ->> 'week')::date, 'collect', v_part,
      coalesce(nullif(p ->> 'method', ''), 'Bank Transfer'), nullif(p ->> 'reference', ''), nullif(p ->> 'reason', ''), v_actor_id,
      'driver-transfer:' || v_payment || ':' || (w ->> 'week'), 'none', 'posted', v_move::text,
      jsonb_build_object('paidOn', v_paid, 'driverPaymentId', v_payment, 'dualWriteTxId', v_move, 'walletPending', true)
    );
    insert into fleet.driver_payment_parts (payment_id, movement_id, week_start, amount_minor)
    values (v_payment, v_move, (w ->> 'week')::date, v_part);
    update ledger.driver_financial_periods set row_version = row_version + 1 where id = v_period.id;
    v_moves := v_moves || jsonb_build_object('id', v_move, 'week', w ->> 'week', 'amountMinor', v_part);
  end loop;

  if v_sum + v_kept <> v_amount then
    raise exception 'The weeks and the kept money must add up to the payment.' using errcode = 'P0001', hint = 'DOES_NOT_ADD_UP';
  end if;

  if v_line_id is not null then
    v_line := fleet.lock_open_bank_line(v_org, v_line_id);
    if round(v_line.amount * 100) <> v_amount then
      raise exception 'The payment is not the same amount as the bank line.' using errcode = 'P0001', hint = 'AMOUNT_MISMATCH';
    end if;
    perform fleet.link_bank_line(v_org, v_line_id, 'driver_transfer', v_payment::text, v_actor);
  elsif p ->> 'source' = 'line' then
    raise exception 'Pick the bank payment.' using errcode = 'P0001', hint = 'INVALID_TRANSFER';
  end if;

  return jsonb_build_object('paymentId', v_payment, 'driverId', v_driver, 'keptMinor', v_kept, 'movements', v_moves);
exception when unique_violation then
  raise exception 'A driver payment was already logged from this. Link that one, or reverse it first.'
    using errcode = 'P0001', hint = 'ALREADY_LOGGED';
end;
$function$;

-- Links a bank line to money already logged: a saved transfer, or one driver's logged payments
-- that together make the line. No balance changes, so closed weeks are fine.
-- p: org, lineId, actor, and paymentId or movementIds[]
create or replace function fleet.link_driver_transfer(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org uuid := (p ->> 'org')::uuid;
  v_line_id uuid := (p ->> 'lineId')::uuid;
  v_payment uuid := nullif(p ->> 'paymentId', '')::uuid;
  v_actor text := nullif(p ->> 'actor', '');
  v_pay fleet.driver_payments%rowtype;
  v_line fleet.statement_lines%rowtype;
  v_ids uuid[];
  v_n integer := 0;
  v_sum bigint := 0;
  v_day date;
  v_driver text;
  m ledger.settlement_movements%rowtype;
begin
  if v_payment is not null then
    select * into v_pay from fleet.driver_payments where organization_id = v_org and id = v_payment for update;
    if not found or v_pay.status <> 'posted' then
      raise exception 'That driver payment was not found, or it was reversed.' using errcode = 'P0001', hint = 'PAYMENT_NOT_FOUND';
    end if;
    v_sum := v_pay.amount_minor;
    v_driver := v_pay.driver_id;
  else
    select array_agg(distinct x.id::uuid) into v_ids
    from jsonb_array_elements_text(coalesce(p -> 'movementIds', '[]'::jsonb)) as x (id);
    if v_ids is null or cardinality(v_ids) > 20 then
      raise exception 'Pick the driver payment.' using errcode = 'P0001', hint = 'INVALID_TRANSFER';
    end if;
    for m in
      select * from ledger.settlement_movements
      where organization_id = v_org and id = any (v_ids) order by period_anchor, id for update
    loop
      if m.kind <> 'collect' or m.status <> 'posted'
         or exists (select 1 from ledger.settlement_movements r where r.reverses_movement_id = m.id) then
        raise exception 'That driver payment was not found, or it was reversed.' using errcode = 'P0001', hint = 'PAYMENT_NOT_FOUND';
      end if;
      if exists (select 1 from fleet.driver_payment_parts where movement_id = m.id and posted) then
        raise exception 'That driver payment is already part of another bank transfer.' using errcode = 'P0001', hint = 'ALREADY_LINKED';
      end if;
      if v_driver is not null and v_driver <> m.driver_id then
        raise exception 'One bank payment comes from one driver.' using errcode = 'P0001', hint = 'INVALID_TRANSFER';
      end if;
      v_driver := m.driver_id;
      v_n := v_n + 1;
      v_sum := v_sum + m.amount_minor;
      v_day := greatest(v_day, fleet.movement_day(m.metadata, m.created_at));
    end loop;
    if v_n <> cardinality(v_ids) then
      raise exception 'That driver payment was not found, or it was reversed.' using errcode = 'P0001', hint = 'PAYMENT_NOT_FOUND';
    end if;
  end if;

  v_line := fleet.lock_open_bank_line(v_org, v_line_id);
  if round(v_line.amount * 100) <> v_sum then
    raise exception 'The driver payment is %, but this deposit is %.',
      to_char(v_sum / 100.0, 'FM999,999,990.00'), to_char(v_line.amount, 'FM999,999,990.00')
      using errcode = 'P0001', hint = 'AMOUNT_MISMATCH';
  end if;

  if v_payment is null then
    v_payment := gen_random_uuid();
    insert into fleet.driver_payments (id, organization_id, driver_id, amount_minor, paid_on, source, source_id, created_by)
    values (v_payment, v_org, v_driver, v_sum, v_day, 'existing', v_line_id::text, v_actor);
    insert into fleet.driver_payment_parts (payment_id, movement_id, week_start, amount_minor)
    select v_payment, id, period_anchor, amount_minor from ledger.settlement_movements where id = any (v_ids);
  elsif v_pay.source = 'line' then
    -- The money belongs to this line now, so the line it was first logged from is free again.
    update fleet.driver_payments set source_id = v_line_id::text where id = v_payment;
  end if;
  perform fleet.link_bank_line(v_org, v_line_id, 'driver_transfer', v_payment::text, v_actor);
  return jsonb_build_object('paymentId', v_payment, 'driverId', v_driver);
exception when unique_violation then
  raise exception 'A driver payment logged from this line is still saved. Link that one, or reverse it first.'
    using errcode = 'P0001', hint = 'ALREADY_LOGGED';
end;
$function$;

-- Takes a bank line off driver money. The logged payment stays; a group made only for this link ends.
create or replace function fleet.unlink_driver_line(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org uuid := (p ->> 'org')::uuid;
  v_actor text := nullif(p ->> 'actor', '');
  v_line fleet.statement_lines%rowtype;
  v_pay fleet.driver_payments%rowtype;
  v_back bigint;
begin
  select * into v_line from fleet.statement_lines where organization_id = v_org and id = (p ->> 'lineId')::uuid;
  if not found or v_line.link_type is null or v_line.link_type not in ('driver_transfer', 'driver_payout', 'driver_return') then
    raise exception 'This payment is not linked to a driver.' using errcode = 'P0001', hint = 'NOT_LINKED';
  end if;
  if v_line.link_type in ('driver_transfer', 'driver_return') then
    -- The payment is locked before the line, the same order as every other save here.
    select * into v_pay from fleet.driver_payments where organization_id = v_org and id = v_line.link_id::uuid for update;
  end if;
  perform 1 from fleet.statement_lines
  where id = v_line.id and link_type = v_line.link_type and link_id = v_line.link_id for update;
  if not found then
    raise exception 'This payment was changed by someone else. Refresh and try again.' using errcode = 'P0001', hint = 'LINE_HANDLED';
  end if;
  if v_line.link_type = 'driver_transfer' and v_pay.source = 'existing' and v_pay.status = 'posted' then
    update fleet.driver_payment_parts set posted = false where payment_id = v_pay.id;
    update fleet.driver_payments
    set status = 'reversed', reversed_reason = 'Unlinked from the bank payment', reversed_at = now(), reversed_by = v_actor
    where id = v_pay.id;
  elsif v_line.link_type = 'driver_return' and v_pay.status = 'posted' then
    v_back := least(v_pay.returned_minor, round(abs(v_line.amount) * 100)::bigint);
    update fleet.driver_payments
    set returned_minor = returned_minor - v_back, kept_minor = kept_minor + v_back
    where id = v_pay.id;
  end if;
  update fleet.statement_lines
  set status = 'to_review', link_type = null, link_id = null, suggestion = null, review_note = null,
      difference_label = null, difference_amount = null, difference_note = null,
      decided_by = v_actor, decided_at = now()
  where id = v_line.id;
  return jsonb_build_object('ok', true, 'linkType', v_line.link_type, 'linkId', v_line.link_id);
end;
$function$;

-- Takes a whole transfer back: every week, the kept money and its bank lines, or nothing.
create or replace function fleet.reverse_driver_transfer(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org uuid := (p ->> 'org')::uuid;
  v_id uuid := (p ->> 'paymentId')::uuid;
  v_reason text := btrim(coalesce(p ->> 'reason', ''));
  v_actor text := nullif(p ->> 'actor', '');
  v_actor_id uuid := case when p ->> 'actor' ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then (p ->> 'actor')::uuid end;
  v_pay fleet.driver_payments%rowtype;
  v_period ledger.driver_financial_periods%rowtype;
  v_moves jsonb := '[]'::jsonb;
  v_parts integer;
  r record;
begin
  if length(v_reason) < 3 then
    raise exception 'Say why (a few words).' using errcode = 'P0001', hint = 'REASON_REQUIRED';
  end if;
  select * into v_pay from fleet.driver_payments where organization_id = v_org and id = v_id;
  if not found then
    raise exception 'That driver payment was not found.' using errcode = 'P0001', hint = 'PAYMENT_NOT_FOUND';
  end if;
  if v_pay.status = 'reversed' then
    return jsonb_build_object('paymentId', v_id, 'driverId', v_pay.driver_id, 'already', true, 'movements', v_moves);
  end if;
  select count(*) into v_parts from fleet.driver_payment_parts where payment_id = v_id;
  perform set_config('fleet.reversing_transfer', 'on', true);

  -- Weeks first, oldest first, then the payment, then its lines.
  for r in
    select distinct pt.week_start, m.driver_id from fleet.driver_payment_parts pt
    join ledger.settlement_movements m on m.id = pt.movement_id
    where pt.payment_id = v_id order by pt.week_start, m.driver_id
  loop
    v_period := fleet.lock_driver_week(v_org, r.driver_id, r.week_start);
    update ledger.driver_financial_periods set row_version = row_version + 1 where id = v_period.id;
  end loop;
  select * into v_pay from fleet.driver_payments where id = v_id for update;
  if v_pay.status = 'reversed' then
    return jsonb_build_object('paymentId', v_id, 'driverId', v_pay.driver_id, 'already', true, 'movements', v_moves);
  end if;
  if v_parts <> (select count(*) from fleet.driver_payment_parts where payment_id = v_id) then
    raise exception 'This payment was just changed by someone else. Try again.' using errcode = 'P0001', hint = 'STALE_RESIDUAL';
  end if;

  for r in
    select m.* from fleet.driver_payment_parts pt
    join ledger.settlement_movements m on m.id = pt.movement_id
    where pt.payment_id = v_id order by pt.week_start
  loop
    update ledger.settlement_movements
    set status = 'void',
        metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
          'voidedAt', now(), 'voidReason', v_reason, 'voidedBy', v_actor, 'walletPending', true)
    where id = r.id;
    insert into ledger.settlement_movements (
      organization_id, driver_id, period_anchor, kind, amount_minor, method, reference, reason, actor_id,
      idempotency_key, reverses_movement_id, status, source_transaction_id, metadata
    ) values (
      v_org, r.driver_id, r.period_anchor, 'reverse', r.amount_minor, r.method, r.reference, v_reason, v_actor_id,
      'driver-transfer-reverse:' || r.id, r.id, 'posted', r.source_transaction_id,
      jsonb_build_object('reversedKind', 'collect', 'driverPaymentId', v_id)
    );
    v_moves := v_moves || jsonb_build_object('id', r.id, 'week', r.period_anchor, 'amountMinor', r.amount_minor);
  end loop;

  update fleet.driver_payment_parts set posted = false where payment_id = v_id;
  update fleet.driver_payments
  set status = 'reversed', reversed_reason = left(v_reason, 300), reversed_at = now(), reversed_by = v_actor
  where id = v_id;
  update fleet.statement_lines
  set status = 'to_review', link_type = null, link_id = null, suggestion = null,
      difference_label = null, difference_amount = null, difference_note = null,
      review_note = left('The driver payment was reversed: ' || v_reason, 300), decided_by = null, decided_at = null
  where organization_id = v_org and link_type in ('driver_transfer', 'driver_return') and link_id = v_id::text;
  perform set_config('fleet.reversing_transfer', '', true);
  return jsonb_build_object('paymentId', v_id, 'driverId', v_pay.driver_id, 'paidOn', v_pay.paid_on, 'movements', v_moves);
end;
$function$;

-- 6. Kept money ---------------------------------------------------------------------------------

-- Puts kept money on an open week that owes. p: org, paymentId, week, amountMinor, seenKeptMinor, owedMinor, actor,
-- weekDriverId (when the week is saved under the driver's second id)
create or replace function fleet.use_kept_driver_money(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org uuid := (p ->> 'org')::uuid;
  v_id uuid := (p ->> 'paymentId')::uuid;
  v_week date := (p ->> 'week')::date;
  v_amount bigint := (p ->> 'amountMinor')::bigint;
  v_actor_id uuid := case when p ->> 'actor' ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then (p ->> 'actor')::uuid end;
  v_pay fleet.driver_payments%rowtype;
  v_period ledger.driver_financial_periods%rowtype;
  v_owed bigint;
  v_driver text;
  v_move uuid := gen_random_uuid();
begin
  if v_amount is null or v_amount <= 0 then
    raise exception 'Enter an amount above zero.' using errcode = 'P0001', hint = 'INVALID_AMOUNT';
  end if;
  select * into v_pay from fleet.driver_payments where organization_id = v_org and id = v_id;
  if not found then
    raise exception 'That kept money was not found.' using errcode = 'P0001', hint = 'PAYMENT_NOT_FOUND';
  end if;
  v_driver := coalesce(nullif(p ->> 'weekDriverId', ''), v_pay.driver_id);
  if v_driver <> v_pay.driver_id and not exists (
    select 1 from fleet.drivers d
    where d.organization_id = v_org::text
      and v_driver in (d.id, d.payload_json ->> 'driverId') and v_pay.driver_id in (d.id, d.payload_json ->> 'driverId')
  ) then
    raise exception 'That week is another driver''s.' using errcode = 'P0001', hint = 'DRIVER_NOT_FOUND';
  end if;
  v_period := fleet.lock_driver_week(v_org, v_driver, v_week);
  select * into v_pay from fleet.driver_payments where id = v_id for update;
  if v_pay.status <> 'posted' then
    raise exception 'That payment was reversed.' using errcode = 'P0001', hint = 'PAYMENT_NOT_FOUND';
  end if;
  if v_pay.kept_minor <> (p ->> 'seenKeptMinor')::bigint then
    raise exception 'The kept money was just changed. Refresh and try again.' using errcode = 'P0001', hint = 'KEPT_CHANGED';
  end if;
  v_owed := greatest(0, round(-v_period.settlement_amount * 100))::bigint;
  if p ->> 'owedMinor' is not null and v_owed <> (p ->> 'owedMinor')::bigint then
    raise exception 'What the driver owes just changed. Refresh and try again.' using errcode = 'P0001', hint = 'STALE_RESIDUAL';
  end if;
  if v_amount > v_pay.kept_minor then
    raise exception 'That is more than is kept.' using errcode = 'P0001', hint = 'OVER_KEPT';
  end if;
  if v_amount > v_owed then
    raise exception 'That is more than this week owes.' using errcode = 'P0001', hint = 'OVER_OWED';
  end if;
  insert into ledger.settlement_movements (
    id, organization_id, driver_id, period_anchor, kind, amount_minor, method, reason, actor_id,
    idempotency_key, approval_state, status, source_transaction_id, metadata
  ) values (
    v_move, v_org, v_driver, v_week, 'collect', v_amount, 'Bank Transfer', 'Money already received, kept for this week', v_actor_id,
    'driver-transfer-kept:' || v_move, 'none', 'posted', v_move::text,
    jsonb_build_object('paidOn', v_pay.paid_on, 'driverPaymentId', v_id, 'dualWriteTxId', v_move, 'walletPending', true, 'fromKept', true)
  );
  insert into fleet.driver_payment_parts (payment_id, movement_id, week_start, amount_minor) values (v_id, v_move, v_week, v_amount);
  update fleet.driver_payments set kept_minor = kept_minor - v_amount where id = v_id;
  update ledger.driver_financial_periods set row_version = row_version + 1 where id = v_period.id;
  return jsonb_build_object('paymentId', v_id, 'driverId', v_pay.driver_id, 'keptMinor', v_pay.kept_minor - v_amount,
    'movements', jsonb_build_array(jsonb_build_object('id', v_move, 'week', v_week, 'amountMinor', v_amount)));
end;
$function$;

-- Kept money handed back: in cash with a reason, or by a money-out bank line.
-- p: org, paymentId, amountMinor (cash), seenKeptMinor, reason, lineId, actor
create or replace function fleet.give_back_kept_driver_money(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org uuid := (p ->> 'org')::uuid;
  v_id uuid := (p ->> 'paymentId')::uuid;
  v_line_id uuid := nullif(p ->> 'lineId', '')::uuid;
  v_reason text := btrim(coalesce(p ->> 'reason', ''));
  v_amount bigint := (p ->> 'amountMinor')::bigint;
  v_pay fleet.driver_payments%rowtype;
  v_line fleet.statement_lines%rowtype;
begin
  select * into v_pay from fleet.driver_payments where organization_id = v_org and id = v_id for update;
  if not found or v_pay.status <> 'posted' then
    raise exception 'That kept money was not found.' using errcode = 'P0001', hint = 'PAYMENT_NOT_FOUND';
  end if;
  if v_line_id is not null then
    v_line := fleet.lock_open_bank_line(v_org, v_line_id);
    if v_line.amount >= 0 then
      raise exception 'Only money going out can be money given back.' using errcode = 'P0001', hint = 'WRONG_WAY';
    end if;
    v_amount := round(abs(v_line.amount) * 100)::bigint;
    v_reason := 'Bank transfer';
  elsif length(v_reason) < 3 then
    raise exception 'Say why (a few words).' using errcode = 'P0001', hint = 'REASON_REQUIRED';
  end if;
  if v_amount is null or v_amount <= 0 then
    raise exception 'Enter an amount above zero.' using errcode = 'P0001', hint = 'INVALID_AMOUNT';
  end if;
  if v_pay.kept_minor <> coalesce((p ->> 'seenKeptMinor')::bigint, -1) then
    raise exception 'The kept money was just changed. Refresh and try again.' using errcode = 'P0001', hint = 'KEPT_CHANGED';
  end if;
  if v_amount > v_pay.kept_minor then
    raise exception 'That is more than is kept.' using errcode = 'P0001', hint = 'OVER_KEPT';
  end if;
  update fleet.driver_payments
  set kept_minor = kept_minor - v_amount, returned_minor = returned_minor + v_amount,
      returned_reason = left(v_reason, 300), returned_at = now()
  where id = v_id;
  if v_line_id is not null then
    perform fleet.link_bank_line(v_org, v_line_id, 'driver_return', v_id::text, nullif(p ->> 'actor', ''));
  end if;
  return jsonb_build_object('paymentId', v_id, 'driverId', v_pay.driver_id, 'keptMinor', v_pay.kept_minor - v_amount);
end;
$function$;

-- 7. Money out ----------------------------------------------------------------------------------

-- Marks a waiting payout as paid by the bank (F-02, F-03), and/or links the bank line that proves it.
-- Checks first, then one save. p: org, movementId, actor, note, key, lineId, differenceLabel, differenceNote
create or replace function fleet.clear_driver_payout(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org uuid := (p ->> 'org')::uuid;
  v_id uuid := (p ->> 'movementId')::uuid;
  v_line_id uuid := nullif(p ->> 'lineId', '')::uuid;
  v_actor text := nullif(p ->> 'actor', '');
  v_actor_id uuid := case when p ->> 'actor' ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then (p ->> 'actor')::uuid end;
  v_label text := nullif(p ->> 'differenceLabel', '');
  v_note text := left(btrim(coalesce(p ->> 'differenceNote', '')), 300);
  m ledger.settlement_movements%rowtype;
  v_period ledger.driver_financial_periods%rowtype;
  v_line fleet.statement_lines%rowtype;
  v_gap bigint := 0;
  v_cleared boolean := false;
begin
  select * into m from ledger.settlement_movements where organization_id = v_org and id = v_id;
  if not found then
    raise exception 'That payout was not found.' using errcode = 'P0001', hint = 'MOVEMENT_NOT_FOUND';
  end if;
  if m.kind <> 'pay' then
    raise exception 'Only a payout to a driver can be marked cleared.' using errcode = 'P0001', hint = 'NOT_A_PAYOUT';
  end if;
  if m.status = 'pending' then
    v_period := fleet.lock_driver_week(v_org, m.driver_id, m.period_anchor);
  end if;
  select * into m from ledger.settlement_movements where id = v_id for update;
  if m.status = 'void' or exists (select 1 from ledger.settlement_movements r where r.reverses_movement_id = v_id) then
    raise exception 'That payout was reversed.' using errcode = 'P0001', hint = 'ALREADY_REVERSED';
  end if;
  if m.approval_state in ('pending', 'rejected') then
    raise exception 'That payout is waiting for approval.' using errcode = 'P0001', hint = 'NOT_APPROVED';
  end if;

  if v_line_id is not null then
    v_line := fleet.lock_open_bank_line(v_org, v_line_id);
    if v_line.amount >= 0 then
      raise exception 'Only money going out can be a payout.' using errcode = 'P0001', hint = 'WRONG_WAY';
    end if;
    v_gap := round(abs(v_line.amount) * 100)::bigint - m.amount_minor;
    if v_gap <> 0 then
      if abs(v_gap) > least(100000, m.amount_minor * 0.05) then
        raise exception 'The amounts are too far apart to be the same payout.' using errcode = 'P0001', hint = 'AMOUNT_MISMATCH';
      end if;
      if v_label is null or v_label not in ('timing', 'correction', 'look_into') or length(v_note) < 3 then
        raise exception 'The amounts are % apart. Pick why and say a few words.', to_char(abs(v_gap) / 100.0, 'FM999,990.00')
          using errcode = 'P0001', hint = 'DIFFERENCE_REASON_REQUIRED';
      end if;
    end if;
  end if;

  if m.status = 'pending' then
    update ledger.settlement_movements
    set status = 'posted',
        metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
          'verifiedAt', now(), 'verifiedBy', v_actor, 'verifyNote', nullif(p ->> 'note', ''), 'walletPending', true)
          || case when v_line_id is null then '{}'::jsonb else jsonb_build_object('clearedByBankLine', v_line_id, 'bankDay', v_line.posted_on) end
    where id = v_id;
    insert into ledger.settlement_movements (
      organization_id, driver_id, period_anchor, kind, amount_minor, method, reason, actor_id,
      idempotency_key, status, source_transaction_id, metadata
    ) values (
      v_org, m.driver_id, m.period_anchor, 'verify', m.amount_minor, m.method, nullif(p ->> 'note', ''), v_actor_id,
      coalesce(nullif(p ->> 'key', ''), 'bank-clear:' || v_id), 'posted', m.source_transaction_id,
      jsonb_build_object('verifiedMovementId', v_id)
    );
    update ledger.driver_financial_periods set row_version = row_version + 1 where id = v_period.id;
    v_cleared := true;
  end if;

  if v_line_id is not null then
    perform fleet.link_bank_line(v_org, v_line_id, 'driver_payout', v_id::text, v_actor,
      case when v_gap <> 0 then v_label end, case when v_gap <> 0 then v_gap / 100.0 end, case when v_gap <> 0 then v_note end);
  end if;
  return jsonb_build_object('movementId', v_id, 'driverId', m.driver_id, 'week', m.period_anchor, 'cleared', v_cleared,
    'movements', case when v_cleared then jsonb_build_array(jsonb_build_object('id', v_id, 'week', m.period_anchor)) else '[]'::jsonb end);
end;
$function$;

-- The wallet record and the week are up to date for these payments.
create or replace function fleet.finish_wallet_records(p_org uuid, p_ids uuid[])
returns integer
language sql
security definer
set search_path = ''
as $function$
  with done as (
    update ledger.settlement_movements set metadata = metadata - 'walletPending'
    where organization_id = p_org and id = any (p_ids) and (metadata ->> 'walletPending') = 'true'
    returning 1
  )
  select count(*)::integer from done;
$function$;

-- 8. Reference codes and what a bank line can be ----------------------------------------------------

create or replace function fleet.ensure_driver_codes(p_org uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  d record;
  v_base text;
  v_code text;
  v_made integer := 0;
  v_try integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('driver_codes:' || p_org::text, 0));
  for d in
    select dr.id, dr.name from fleet.drivers dr
    where dr.organization_id = p_org::text
      and not exists (select 1 from fleet.driver_reference_codes c where c.organization_id = p_org and c.driver_id = dr.id)
    order by dr.created_at, dr.id
    limit 500
  loop
    v_base := left(regexp_replace(upper(split_part(btrim(coalesce(d.name, '')), ' ', 1)), '[^A-Z]', '', 'g'), 10);
    if v_base = '' then v_base := 'DRIVER'; end if;
    for v_try in 1..2000 loop
      v_code := v_base || case when v_try <= 200
        then (10 + floor(random() * 90))::integer::text
        else (100 + floor(random() * 900))::integer::text end;
      exit when not exists (select 1 from fleet.driver_reference_codes c where c.organization_id = p_org and c.code = v_code);
      v_code := null;
    end loop;
    continue when v_code is null;
    insert into fleet.driver_reference_codes (organization_id, driver_id, code) values (p_org, d.id, v_code)
    on conflict do nothing;
    v_made := v_made + 1;
  end loop;
  return v_made;
end;
$function$;

-- Driver money a bank line between two days could be. Fixed order, so the same data sorts the same way.
create or replace function fleet.bank_driver_match_pool(p_org uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_out jsonb;
  v_today date := (now() at time zone 'America/Jamaica')::date;
begin
  if p_org is null or p_from is null or p_to is null or p_to < p_from or p_to - p_from > 200 then
    raise exception 'bank_driver_match_pool requires a company and a date range of 200 days or fewer';
  end if;
  with moves as (
    select m.id, m.driver_id, m.period_anchor, m.kind, m.amount_minor, m.method, m.reference, m.status, m.approval_state,
      fleet.movement_day(m.metadata, m.created_at) as paid_on,
      coalesce(btrim(m.method), '') <> '' and lower(btrim(m.method)) <> 'cash' as by_bank
    from ledger.settlement_movements m
    where m.organization_id = p_org
      and m.kind in ('collect', 'pay')
      and m.status in ('posted', 'pending')
      and not exists (select 1 from ledger.settlement_movements r where r.reverses_movement_id = m.id)
  )
  select jsonb_build_object(
    'collects', (
      select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'driverId', m.driver_id, 'week', m.period_anchor,
        'amountMinor', m.amount_minor, 'paidOn', m.paid_on, 'method', m.method, 'reference', m.reference, 'byBank', m.by_bank)
        order by m.paid_on, m.id), '[]'::jsonb)
      from moves m
      where m.kind = 'collect' and m.status = 'posted' and m.paid_on between p_from and p_to
        and not exists (select 1 from fleet.driver_payment_parts pt where pt.movement_id = m.id and pt.posted)
    ),
    'payouts', (
      select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'driverId', m.driver_id, 'week', m.period_anchor,
        'amountMinor', m.amount_minor, 'paidOn', m.paid_on, 'method', m.method, 'reference', m.reference,
        'waiting', m.status = 'pending', 'byBank', m.by_bank) order by m.paid_on, m.id), '[]'::jsonb)
      from moves m
      where m.kind = 'pay' and m.approval_state in ('none', 'approved') and m.paid_on between p_from and p_to
        and lower(coalesce(m.method, '')) <> 'cash'
        and not exists (
          select 1 from fleet.statement_lines l
          where l.organization_id = p_org and l.link_type = 'driver_payout' and l.link_id = m.id::text
        )
    ),
    'transfers', (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'driverId', t.driver_id, 'amountMinor', t.amount_minor,
        'keptMinor', t.kept_minor, 'paidOn', t.paid_on,
        'weeks', (select coalesce(jsonb_agg(jsonb_build_object('week', pt.week_start, 'amountMinor', pt.amount_minor) order by pt.week_start), '[]'::jsonb)
          from fleet.driver_payment_parts pt where pt.payment_id = t.id)) order by t.paid_on, t.id), '[]'::jsonb)
      from fleet.driver_payments t
      where t.organization_id = p_org and t.status = 'posted' and t.paid_on between p_from and p_to
        and not exists (
          select 1 from fleet.statement_lines l
          where l.organization_id = p_org and l.link_type = 'driver_transfer' and l.link_id = t.id::text
        )
    ),
    'kept', (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'driverId', t.driver_id, 'keptMinor', t.kept_minor, 'paidOn', t.paid_on)
        order by t.paid_on, t.id), '[]'::jsonb)
      from fleet.driver_payments t
      where t.organization_id = p_org and t.status = 'posted' and t.kept_minor > 0
    ),
    -- Ended, open weeks where the driver owes. A running week can still change, so it is left out.
    'owes', (
      select coalesce(jsonb_agg(jsonb_build_object('driverId', w.driver_id, 'week', w.period_anchor,
        'owedMinor', round(-w.settlement_amount * 100)::bigint, 'rowVersion', w.row_version) order by w.driver_id, w.period_anchor), '[]'::jsonb)
      from ledger.driver_financial_periods w
      where w.organization_id = p_org
        and w.settlement_amount <= -0.01
        and w.period_end < v_today
        and w.closed_at is null and w.status <> 'closed'
        and coalesce(w.metadata -> 'periodFrozen', 'false'::jsonb) <> 'true'::jsonb
        and coalesce(w.metadata -> 'signedWeek', 'false'::jsonb) <> 'true'::jsonb
        and coalesce(w.metadata -> 'financeCore' ->> 'signedAt', '') = ''
        and coalesce(w.metadata -> 'financeCore' ->> 'balanceMovedTo', '') = ''
        and coalesce(w.metadata -> 'financeCore' ->> 'legacyCleanup', '') = ''
        and not exists (
          select 1 from fleet.finance_period_locks k where k.organization_id = p_org::text and k.week_start = w.period_anchor
        )
    ),
    'drivers', (
      select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'otherId', d.payload_json ->> 'driverId',
        'name', coalesce(nullif(btrim(d.name), ''), d.payload_json ->> 'name', ''), 'code', c.code) order by d.id), '[]'::jsonb)
      from fleet.drivers d
      left join fleet.driver_reference_codes c on c.organization_id = p_org and c.driver_id = d.id
      where d.organization_id = p_org::text
    )
  ) into v_out;
  return v_out;
end;
$function$;

-- 9. The server's doors (service role only) ------------------------------------------------------------

create or replace function public.svc_driver_money(p_action text, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
begin
  return case p_action
    when 'post_transfer' then fleet.post_driver_transfer(p)
    when 'link_transfer' then fleet.link_driver_transfer(p)
    when 'unlink_line' then fleet.unlink_driver_line(p)
    when 'reverse_transfer' then fleet.reverse_driver_transfer(p)
    when 'use_kept' then fleet.use_kept_driver_money(p)
    when 'give_back' then fleet.give_back_kept_driver_money(p)
    when 'clear_payout' then fleet.clear_driver_payout(p)
  end;
end;
$function$;

create or replace function public.svc_bank_driver_match_pool(p_org uuid, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = ''
as $function$ select fleet.bank_driver_match_pool(p_org, p_from, p_to); $function$;

create or replace function public.svc_ensure_driver_codes(p_org uuid)
returns integer language sql security definer set search_path = ''
as $function$ select fleet.ensure_driver_codes(p_org); $function$;

create or replace function public.svc_finish_wallet_records(p_org uuid, p_ids uuid[])
returns integer language sql security definer set search_path = ''
as $function$ select fleet.finish_wallet_records(p_org, p_ids); $function$;

do $$
declare
  f regprocedure;
begin
  foreach f in array array[
    'fleet.check_driver_payment_balance()', 'fleet.guard_transfer_movement()',
    'fleet.lock_driver_week(uuid, text, date, integer)', 'fleet.lock_open_bank_line(uuid, uuid)',
    'fleet.movement_day(jsonb, timestamptz)',
    'fleet.link_bank_line(uuid, uuid, text, text, text, text, numeric, text)',
    'fleet.post_driver_transfer(jsonb)', 'fleet.link_driver_transfer(jsonb)', 'fleet.unlink_driver_line(jsonb)',
    'fleet.reverse_driver_transfer(jsonb)', 'fleet.use_kept_driver_money(jsonb)', 'fleet.give_back_kept_driver_money(jsonb)',
    'fleet.clear_driver_payout(jsonb)', 'fleet.finish_wallet_records(uuid, uuid[])', 'fleet.ensure_driver_codes(uuid)',
    'fleet.bank_driver_match_pool(uuid, date, date)'
  ]::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  foreach f in array array[
    'public.svc_driver_money(text, jsonb)', 'public.svc_bank_driver_match_pool(uuid, date, date)',
    'public.svc_ensure_driver_codes(uuid)', 'public.svc_finish_wallet_records(uuid, uuid[])'
  ]::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- 10. F-09: a company id in a sign-in no longer opens money rows, and unused rights go -----------------

drop policy if exists settlement_movements_org_select on ledger.settlement_movements;
create policy settlement_movements_org_select on ledger.settlement_movements for select to authenticated using (
  public.rbac_is_platform_user(auth.uid())
  or exists (select 1 from public.organizations o where o.id = settlement_movements.organization_id and o.owner_id = auth.uid())
);
drop policy if exists settlement_runs_org_select on ledger.settlement_runs;
create policy settlement_runs_org_select on ledger.settlement_runs for select to authenticated using (
  public.rbac_is_platform_user(auth.uid())
  or exists (select 1 from public.organizations o where o.id = settlement_runs.organization_id and o.owner_id = auth.uid())
);
drop policy if exists settlement_run_rows_org_select on ledger.settlement_run_rows;
create policy settlement_run_rows_org_select on ledger.settlement_run_rows for select to authenticated using (
  exists (
    select 1 from ledger.settlement_runs r
    where r.id = settlement_run_rows.run_id
      and (public.rbac_is_platform_user(auth.uid())
        or exists (select 1 from public.organizations o where o.id = r.organization_id and o.owner_id = auth.uid()))
  )
);
-- dfp_select already covers the owner, platform staff and the driver's own weeks.
drop policy if exists dfp_org_select on ledger.driver_financial_periods;

revoke all on table public.settlement_movements, public.settlement_runs, public.settlement_run_rows, public.driver_financial_periods
  from public, anon, authenticated;
