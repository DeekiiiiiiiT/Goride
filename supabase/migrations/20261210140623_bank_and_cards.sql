-- Bank & Cards (docs/bank-and-cards-plan.md §4).
-- Every line of a bank or business card statement is saved, signed (money in +, money out −),
-- and sorted. A statement line is proof, never a second set of books: nothing here is counted
-- as spending on its own. Always org + date range; the database adds up.

create table if not exists fleet.money_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  kind text not null check (kind in ('bank', 'card')),
  card_type text check (card_type is null or card_type in ('debit', 'credit')),
  bank_name text not null,
  nickname text not null,
  last4 text check (last4 is null or last4 ~ '^[0-9]{4}$'),
  paid_from_account_id uuid references fleet.money_accounts (id) on delete set null,
  is_active boolean not null default true,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists money_accounts_org_idx on fleet.money_accounts (organization_id);

create table if not exists fleet.statement_uploads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  account_id uuid not null references fleet.money_accounts (id) on delete restrict,
  file_key text,
  file_name text not null,
  file_sha256 text not null,
  format text not null,
  period_from date,
  period_to date,
  opening_balance numeric(14, 2),
  closing_balance numeric(14, 2),
  balance_check text not null default 'not_printed' check (balance_check in ('ok', 'off_by', 'not_printed')),
  off_by numeric(14, 2) not null default 0,
  line_count integer not null default 0,
  lines_skipped integer not null default 0,
  money_in numeric(14, 2) not null default 0,
  money_out numeric(14, 2) not null default 0,
  uploaded_by text,
  uploaded_at timestamptz not null default now(),
  unique (organization_id, file_sha256)
);
create index if not exists statement_uploads_org_idx on fleet.statement_uploads (organization_id, uploaded_at desc);

create table if not exists fleet.statement_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  match_words text not null,
  action text not null check (action in ('record', 'transfer', 'ignore')),
  category text,
  vendor_id text,
  vendor_name text,
  vehicle_ids text[] not null default '{}',
  transfer_account_id uuid references fleet.money_accounts (id) on delete set null,
  times_used integer not null default 0,
  created_by text,
  created_at timestamptz not null default now(),
  unique (organization_id, match_words)
);

create table if not exists fleet.statement_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  account_id uuid not null references fleet.money_accounts (id) on delete restrict,
  upload_id uuid not null references fleet.statement_uploads (id) on delete cascade,
  posted_on date not null,
  description text not null,
  display_text text not null,
  amount numeric(14, 2) not null check (amount <> 0),
  running_balance numeric(14, 2),
  fingerprint text not null,
  kind text not null check (kind in ('payout', 'spending', 'bank_fee', 'transfer', 'card_payment', 'refund', 'other_in')),
  status text not null check (status in ('to_review', 'suggested', 'linked', 'recorded', 'transfer', 'not_business', 'income')),
  link_type text check (link_type is null or link_type in ('expense_doc', 'fuel_entry', 'toll_topup', 'deposit_week', 'transfer_line')),
  link_id text,
  rule_id uuid references fleet.statement_rules (id) on delete set null,
  suggestion jsonb,
  ignore_reason text,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organization_id, account_id, fingerprint)
);
create index if not exists statement_lines_org_day_idx on fleet.statement_lines (organization_id, posted_on desc);
create index if not exists statement_lines_org_status_idx on fleet.statement_lines (organization_id, status, posted_on desc);
create index if not exists statement_lines_upload_idx on fleet.statement_lines (upload_id);

alter table fleet.money_accounts enable row level security;
alter table fleet.statement_uploads enable row level security;
alter table fleet.statement_rules enable row level security;
alter table fleet.statement_lines enable row level security;
revoke all on table fleet.money_accounts, fleet.statement_uploads, fleet.statement_rules, fleet.statement_lines
  from public, anon, authenticated;
grant select, insert, update, delete on table
  fleet.money_accounts, fleet.statement_uploads, fleet.statement_rules, fleet.statement_lines
  to service_role;

-- Totals for the four cards and the pill counts (org + date range, max 400 days).
create or replace function fleet.bank_cards_summary(
  p_org uuid,
  p_from date,
  p_to date,
  p_account uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'fleet', 'public', 'pg_catalog'
as $function$
declare
  v_out jsonb;
begin
  if p_org is null then
    raise exception 'bank_cards_summary requires organization_id';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'bank_cards_summary requires a date range';
  end if;
  if p_to - p_from > 400 then
    raise exception 'bank_cards_summary range too large';
  end if;

  select jsonb_build_object(
    'moneyIn', coalesce(sum(amount) filter (where amount > 0 and status not in ('transfer', 'not_business')), 0),
    'moneyOut', coalesce(-sum(amount) filter (where amount < 0 and status not in ('transfer', 'not_business')), 0),
    'payoutCount', count(*) filter (where kind = 'payout'),
    'accountsWithSpending', count(distinct account_id) filter (where amount < 0 and status not in ('transfer', 'not_business')),
    'toReviewAmount', coalesce(-sum(amount) filter (where status = 'to_review' and amount < 0), 0),
    'total', count(*),
    'counts', jsonb_build_object(
      'to_review', count(*) filter (where status = 'to_review'),
      'suggested', count(*) filter (where status = 'suggested'),
      'linked', count(*) filter (where status = 'linked'),
      'recorded', count(*) filter (where status = 'recorded'),
      'transfer', count(*) filter (where status = 'transfer'),
      'not_business', count(*) filter (where status = 'not_business'),
      'income', count(*) filter (where status = 'income')
    )
  )
  into v_out
  from fleet.statement_lines
  where organization_id = p_org
    and posted_on between p_from and p_to
    and (p_account is null or account_id = p_account);
  return v_out;
end;
$function$;

-- Things a card payment can be linked to: company-paid fuel fills and toll tag top-ups.
create or replace function fleet.bank_cards_match_pool(p_org uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'fleet', 'toll', 'public', 'pg_catalog'
as $function$
declare
  v_fuel jsonb;
  v_tolls jsonb;
begin
  if p_org is null then
    raise exception 'bank_cards_match_pool requires organization_id';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 120 then
    raise exception 'bank_cards_match_pool requires a date range of 120 days or fewer';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', f.id, 'date', f.date, 'amount', f.amount, 'vehicleId', f.vehicle_id
  )), '[]'::jsonb)
  into v_fuel
  from fleet.fuel_entries f
  where f.organization_id = p_org::text
    and f.date between p_from and p_to
    and f.payment_source = 'Petty_Cash'
    and coalesce(f.amount, 0) > 0;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'date', t.topped_up_on, 'amount', t.amount_minor::numeric / 100
  )), '[]'::jsonb)
  into v_tolls
  from toll.tag_topups t
  where t.organization_id = p_org
    and t.topped_up_on between p_from and p_to;

  return jsonb_build_object('fuel', v_fuel, 'tolls', v_tolls);
end;
$function$;

create or replace function public.svc_bank_cards_summary(p_org uuid, p_from date, p_to date, p_account uuid default null)
returns jsonb
language sql
stable
security definer
set search_path to 'fleet', 'public', 'pg_catalog'
as $function$
  select fleet.bank_cards_summary(p_org, p_from, p_to, p_account);
$function$;

create or replace function public.svc_bank_cards_match_pool(p_org uuid, p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path to 'fleet', 'public', 'pg_catalog'
as $function$
  select fleet.bank_cards_match_pool(p_org, p_from, p_to);
$function$;

revoke all on function fleet.bank_cards_summary(uuid, date, date, uuid) from public, anon, authenticated;
revoke all on function fleet.bank_cards_match_pool(uuid, date, date) from public, anon, authenticated;
revoke all on function public.svc_bank_cards_summary(uuid, date, date, uuid) from public, anon, authenticated;
revoke all on function public.svc_bank_cards_match_pool(uuid, date, date) from public, anon, authenticated;
grant execute on function fleet.bank_cards_summary(uuid, date, date, uuid) to service_role;
grant execute on function fleet.bank_cards_match_pool(uuid, date, date) to service_role;
grant execute on function public.svc_bank_cards_summary(uuid, date, date, uuid) to service_role;
grant execute on function public.svc_bank_cards_match_pool(uuid, date, date) to service_role;
