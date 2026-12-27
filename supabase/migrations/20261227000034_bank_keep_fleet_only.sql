-- Bank & Cards keeps only what is for the fleet.
-- 1. A payment marked "Not business" is deleted, not hidden. Only a coded mark stays, so the same
--    payment does not come back when an overlapping statement is uploaded.
-- 2. The statement file and the account's balances are no longer kept: whether it added up is
--    worked out at upload and that answer (balance_check, off_by) is what the Cash Flow reads.

create table if not exists fleet.statement_left_out (
  organization_id uuid not null,
  account_id uuid not null references fleet.money_accounts (id) on delete cascade,
  upload_id uuid references fleet.statement_uploads (id) on delete cascade,
  -- SHA-256 of the line's fingerprint: no day, amount or words can be read from it.
  mark text not null check (mark ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  primary key (organization_id, account_id, mark)
);
create index if not exists statement_left_out_upload_idx on fleet.statement_left_out (upload_id);
create index if not exists statement_left_out_account_idx on fleet.statement_left_out (account_id);
alter table fleet.statement_left_out enable row level security;
revoke all on table fleet.statement_left_out from public, anon, authenticated;
grant select, insert, update, delete on table fleet.statement_left_out to service_role;

create or replace view public.fleet_statement_left_out with (security_invoker = true) as
  select organization_id, account_id, upload_id, mark, created_at from fleet.statement_left_out;
revoke all on table public.fleet_statement_left_out from public, anon, authenticated;
grant select, insert, update, delete on table public.fleet_statement_left_out to service_role;

-- Leave open payments out: the mark is saved and the payment deleted, both or neither.
create or replace function public.svc_bank_leave_out(p_org uuid, p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_n integer;
begin
  if p_org is null then
    raise exception 'svc_bank_leave_out requires organization_id';
  end if;
  with gone as (
    delete from fleet.statement_lines l
    where l.organization_id = p_org
      and l.id = any (p_ids)
      and l.status in ('to_review', 'suggested')
      and l.link_id is null
    returning l.account_id, l.upload_id, l.fingerprint
  ), marked as (
    insert into fleet.statement_left_out (organization_id, account_id, upload_id, mark)
    select p_org, g.account_id, g.upload_id, encode(sha256(convert_to(g.fingerprint, 'UTF8')), 'hex') from gone g
    on conflict do nothing
  )
  select count(*) into v_n from gone;
  return v_n;
end;
$function$;

-- What each statement holds for the fleet, added up here (transfers are not money in or out).
create or replace function public.svc_bank_statement_totals(p_org uuid)
returns table (upload_id uuid, kept integer, money_in numeric, money_out numeric)
language sql
stable
security definer
set search_path = ''
as $function$
  select l.upload_id,
    count(*)::integer,
    coalesce(sum(l.amount) filter (where l.amount > 0 and l.status <> 'transfer'), 0),
    coalesce(-sum(l.amount) filter (where l.amount < 0 and l.status <> 'transfer'), 0)
  from fleet.statement_lines l
  where l.organization_id = p_org and l.status <> 'not_business'
  group by l.upload_id;
$function$;

revoke all on function public.svc_bank_leave_out(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.svc_bank_statement_totals(uuid) from public, anon, authenticated;
grant execute on function public.svc_bank_leave_out(uuid, uuid[]) to service_role;
grant execute on function public.svc_bank_statement_totals(uuid) to service_role;

-- The Cash Flow reads the upload's own "adds up" answer: its saved lines are only the fleet's now,
-- so opening + lines = closing can no longer be worked out later (FS-02).
create or replace function public.svc_fs_bank_summary(p_org uuid, p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ups as (
    select u.id, u.account_id, u.period_from, u.period_to, u.balance_check, u.off_by
    from fleet.statement_uploads u
    where u.organization_id = p_org
      and u.period_from is not null
      and u.period_to is not null
      and u.period_from <= p_to
    order by u.period_from
    limit 500
  ),
  win as (
    select
      least(p_from, coalesce(min(period_from) filter (where period_to >= p_from), p_from)) as lo,
      greatest(p_to, coalesce(max(period_to) filter (where period_to >= p_from), p_to)) as hi
    from ups
  ),
  grp as (
    select
      l.upload_id,
      l.account_id,
      l.status,
      l.kind,
      l.link_type,
      -- The bill's category, so car and loan payments get their own Cash Flow group (FS-08).
      case when l.link_type = 'expense_doc' then (
        select lower(coalesce(d.category, '')) from fleet.expense_documents d
        where d.organization_id = p_org::text and d.id = l.link_id limit 1
      ) end as category,
      case when l.posted_on < p_from then 'b' when l.posted_on > p_to then 'a' else 'i' end as bucket,
      (l.amount >= 0) as pos,
      min(l.posted_on) as posted_on,
      sum(l.amount) as amount,
      count(*) as n
    from fleet.statement_lines l, win
    where l.organization_id = p_org
      and l.status <> 'not_business'
      and l.posted_on between win.lo and win.hi
    group by 1, 2, 3, 4, 5, 6, 7, 8
  )
  select jsonb_build_object(
    'statements', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', u.id, 'account_id', u.account_id, 'period_from', u.period_from, 'period_to', u.period_to,
        'off_by', case when u.balance_check = 'off_by' then u.off_by else 0 end
      ) order by u.period_from) from ups u), '[]'::jsonb),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'upload_id', g.upload_id, 'account_id', g.account_id, 'status', g.status, 'kind', g.kind,
        'link_type', g.link_type, 'category', g.category, 'posted_on', g.posted_on, 'amount', g.amount, 'n', g.n
      )) from grp g), '[]'::jsonb)
  );
$$;
revoke all on function public.svc_fs_bank_summary(uuid, date, date) from public, anon, authenticated;
grant execute on function public.svc_fs_bank_summary(uuid, date, date) to service_role;

-- The accountant's pack no longer lists payments that are not the fleet's.
create or replace function public.svc_fs_accountant_pack(p_org uuid, p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  with guard as (
    select case
      when p_org is null or p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400
        then (select null::int from (select 1 / 0) x)
      else 1 end as ok
  ),
  weights as (
    select w.week_key, w.driver_id, w.weight from ledger.week_day_weights(p_org, p_from, p_to) w
  ),
  driver_pay as (
    select dfp.driver_id::text as driver_id,
      round(sum(coalesce(dfp.driver_share, 0) * coalesce(
        (select w.weight from weights w where w.week_key = dfp.period_anchor and w.driver_id = dfp.driver_id::text),
        (select w.weight from weights w where w.week_key = dfp.period_anchor and w.driver_id = '*'),
        0)), 2) as pay,
      count(*) as weeks
    from public.driver_financial_periods dfp, guard
    where dfp.organization_id = p_org
      and dfp.period_anchor between date_trunc('week', p_from)::date and p_to
    group by 1
  ),
  bills as (
    select coalesce(nullif(d.category, ''), nullif(d.payload_json ->> 'category', ''), 'Other') as category,
      count(*) as n,
      -- A bill made from a bank payment (stmt-…) is proven by the bank, whose file is not kept.
      count(*) filter (where d.id not like 'stmt-%' and coalesce(jsonb_array_length(case when jsonb_typeof(d.payload_json -> 'receipts') = 'array' then d.payload_json -> 'receipts' end), 0) = 0
        and coalesce(jsonb_array_length(case when jsonb_typeof(d.payload_json -> 'evidenceUrls') = 'array' then d.payload_json -> 'evidenceUrls' end), 0) = 0) as missing,
      round(sum(coalesce(d.gross_amount, (d.payload_json ->> 'grossAmount')::numeric, 0)), 2) as amount
    from fleet.expense_documents d, guard
    where d.organization_id = p_org::text
      and d.incurred_date between p_from and p_to
      and coalesce(d.status, '') not in ('voided', 'rejected', 'draft')
    group by 1
  ),
  fuel as (
    select 'Fuel' as category, count(*) as n,
      -- Gas card fills are proven by the gas card statement; cash fills need their receipt.
      count(*) filter (where coalesce(f.payload_json ->> 'receiptUrl', '') = '' and coalesce(f.payment_source, '') <> 'Gas_Card') as missing,
      round(sum(coalesce(f.amount, 0)), 2) as amount
    from fleet.fuel_entries f, guard
    where f.organization_id = p_org::text
      and f.date between p_from and p_to
      and coalesce(f.payment_source, '') <> 'Personal'
      and coalesce(f.amount, 0) > 0
  )
  select jsonb_build_object(
    'driverPay', coalesce((select jsonb_agg(jsonb_build_object('driverId', dp.driver_id, 'name', coalesce(nullif(dr.name, ''), 'Driver'), 'pay', dp.pay, 'weeks', dp.weeks) order by dp.pay desc) from driver_pay dp left join fleet.drivers dr on dr.id = dp.driver_id and dr.organization_id = p_org::text where dp.pay <> 0), '[]'::jsonb),
    'costs', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'count', n, 'missingReceipt', missing, 'amount', amount) order by amount desc)
      from (select * from bills union all select * from fuel where n > 0) c), '[]'::jsonb),
    'cars', coalesce((select jsonb_agg(jsonb_build_object(
        'plate', v.license_plate, 'make', v.make, 'model', v.model, 'year', v.year, 'vin', v.vin, 'status', v.status,
        'addedOn', to_char(v.created_at at time zone 'America/Jamaica', 'YYYY-MM-DD'),
        'purchasePrice', nullif(v.payload_json ->> 'purchasePrice', ''),
        'purchaseDate', nullif(v.payload_json ->> 'purchaseDate', ''),
        'purchasePapers', exists (
          select 1 from jsonb_array_elements(case when jsonb_typeof(v.payload_json -> 'documents') = 'array' then v.payload_json -> 'documents' else '[]'::jsonb end) doc
          where doc ->> 'type' = 'Purchase papers' and coalesce(doc ->> 'url', '') <> '')
      ) order by v.license_plate) from fleet.vehicles v, guard where v.organization_id = p_org::text), '[]'::jsonb)
  );
$function$;

revoke all on function public.svc_fs_accountant_pack(uuid, date, date) from public, anon, authenticated;
grant execute on function public.svc_fs_accountant_pack(uuid, date, date) to service_role;
