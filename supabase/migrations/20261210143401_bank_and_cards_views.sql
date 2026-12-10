-- Bank & Cards: the fleet schema is not exposed to the database API, so the server reaches
-- these tables through public.fleet_* views, like every other fleet table
-- (security_invoker, explicit columns, service_role only).

create or replace view public.fleet_money_accounts with (security_invoker = true) as
select
  id,
  organization_id,
  kind,
  card_type,
  bank_name,
  nickname,
  last4,
  paid_from_account_id,
  is_active,
  created_by,
  created_at,
  updated_at
from fleet.money_accounts;

create or replace view public.fleet_statement_uploads with (security_invoker = true) as
select
  id,
  organization_id,
  account_id,
  file_key,
  file_name,
  file_sha256,
  format,
  period_from,
  period_to,
  opening_balance,
  closing_balance,
  balance_check,
  off_by,
  line_count,
  lines_skipped,
  money_in,
  money_out,
  uploaded_by,
  uploaded_at
from fleet.statement_uploads;

create or replace view public.fleet_statement_rules with (security_invoker = true) as
select
  id,
  organization_id,
  match_words,
  action,
  category,
  vendor_id,
  vendor_name,
  vehicle_ids,
  transfer_account_id,
  times_used,
  created_by,
  created_at
from fleet.statement_rules;

create or replace view public.fleet_statement_lines with (security_invoker = true) as
select
  id,
  organization_id,
  account_id,
  upload_id,
  posted_on,
  description,
  display_text,
  amount,
  running_balance,
  fingerprint,
  kind,
  status,
  link_type,
  link_id,
  rule_id,
  suggestion,
  ignore_reason,
  decided_by,
  decided_at,
  created_at
from fleet.statement_lines;

revoke all on table
  public.fleet_money_accounts,
  public.fleet_statement_uploads,
  public.fleet_statement_rules,
  public.fleet_statement_lines
  from public, anon, authenticated;
grant select, insert, update, delete on table
  public.fleet_money_accounts,
  public.fleet_statement_uploads,
  public.fleet_statement_rules,
  public.fleet_statement_lines
  to service_role;
