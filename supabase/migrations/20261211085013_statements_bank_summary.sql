-- Financial statements round 2 (docs/financial-statements-plan.md §9).
-- 1. svc_fs_bank_summary: the database adds up bank statement lines for the Cash Flow and
--    Balance Sheet (one company, one date window), so the edge function never sums raw lines.
-- 2. svc_fs_balance_extras: Balance Sheet amounts on one day — owed to drivers, bills not paid,
--    payouts on the way, parts and equipment.
-- Reached only by fleet-ops with the service role.

create or replace function public.svc_fs_bank_summary(p_org uuid, p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ups as (
    select u.id, u.account_id, u.period_from, u.period_to, u.opening_balance, u.closing_balance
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
      case when l.posted_on < p_from then 'b' when l.posted_on > p_to then 'a' else 'i' end as bucket,
      (l.amount >= 0) as pos,
      min(l.posted_on) as posted_on,
      sum(l.amount) as amount,
      count(*) as n
    from fleet.statement_lines l, win
    where l.organization_id = p_org
      and l.posted_on between win.lo and win.hi
    group by 1, 2, 3, 4, 5, 6, 7
  )
  select jsonb_build_object(
    'statements', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', u.id, 'account_id', u.account_id, 'period_from', u.period_from, 'period_to', u.period_to,
        'opening_balance', u.opening_balance, 'closing_balance', u.closing_balance
      ) order by u.period_from) from ups u), '[]'::jsonb),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'upload_id', g.upload_id, 'account_id', g.account_id, 'status', g.status, 'kind', g.kind,
        'link_type', g.link_type, 'posted_on', g.posted_on, 'amount', g.amount, 'n', g.n
      )) from grp g), '[]'::jsonb),
    -- Lines marked Not business one by one (a few a month), so owner money entered in Set up
    -- can be matched to its bank line and counted once.
    'notBusiness', coalesce((
      select jsonb_agg(jsonb_build_object('posted_on', x.posted_on, 'amount', x.amount) order by x.posted_on)
      from (
        select l.posted_on, l.amount
        from fleet.statement_lines l
        where l.organization_id = p_org
          and l.status = 'not_business'
          and l.posted_on between p_from and p_to
        order by l.posted_on
        limit 2000
      ) x), '[]'::jsonb)
  );
$$;

create or replace function public.svc_fs_balance_extras(p_org uuid, p_as_at date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'owedToDrivers', coalesce((
      select sum(p.settlement_amount)
      from public.driver_financial_periods p
      where p.organization_id = p_org::text
        and p.period_end <= p_as_at
        and p.period_end >= p_as_at - 400
        and p.settlement_amount > 0
        and coalesce(p.settlement_status, '') not in ('settled', 'paid')
    ), 0),
    'unpaidBills', coalesce((
      select sum(d.gross_amount)
      from fleet.expense_documents d
      where d.organization_id = p_org::text
        and d.incurred_date <= p_as_at
        and d.incurred_date >= p_as_at - 400
        and coalesce(d.status, '') not in ('paid', 'partially_paid', 'draft', 'rejected', 'voided', 'cancelled')
    ), 0),
    'payoutsOnTheWay', coalesce((
      select sum(b.amount_received)
      from fleet.bank_confirmations b
      where b.organization_id = p_org::text
        and b.status = 'confirmed'
        and b.week_start_ymd + 6 <= p_as_at
        and b.week_start_ymd >= p_as_at - 60
        and (b.payload_json ->> 'bankDateYmd') ~ '^\d{4}-\d{2}-\d{2}$'
        and (b.payload_json ->> 'bankDateYmd')::date > p_as_at
    ), 0),
    'parts', (
      select v.total_value from fleet.v_inv_asset_value v where v.organization_id = p_org::text limit 1
    )
  );
$$;

revoke all on function public.svc_fs_bank_summary(uuid, date, date) from public, anon, authenticated;
revoke all on function public.svc_fs_balance_extras(uuid, date) from public, anon, authenticated;
grant execute on function public.svc_fs_bank_summary(uuid, date, date) to service_role;
grant execute on function public.svc_fs_balance_extras(uuid, date) to service_role;
