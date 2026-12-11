-- Financial statements: Balance Sheet "Payouts on the way" counts every platform week that has
-- ended and whose money had not reached the bank on the day (docs/financial-statements-plan.md §9).
-- Expected = the company's weekly statement payout in the ledger (payout_bank, recipient org).
-- Received = a confirmed bank receipt for that week dated on or before the day, or a bank
-- statement line linked to that week (deposit_week) posted on or before the day.
-- Reads one company and about 10 weeks of the ledger.

create or replace function public.svc_fs_balance_extras(p_org uuid, p_as_at date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with expected as (
    select distinct
      (e.metadata ->> 'weekKey')::date as week_start,
      lower(coalesce(nullif(e.platform, ''), 'uber')) as platform,
      abs(e.amount_minor) as amount_minor
    from ledger.entries e
    where e.organization_id = p_org
      and e.entry_type = 'payout_bank'
      and e.effective_at >= (p_as_at - 70)::timestamptz
      and e.effective_at < (p_as_at + 1)::timestamptz
      and (e.metadata ->> 'recipient' = 'org' or e.metadata ->> 'source' = 'payments_organization')
      and coalesce(e.metadata ->> 'weekKey', '') ~ '^\d{4}-\d{2}-\d{2}$'
  )
  select jsonb_build_object(
    'owedToDrivers', coalesce((
      select sum(p.settlement_amount)
      from public.driver_financial_periods p
      where p.organization_id = p_org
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
      select sum(x.amount_minor) / 100.0
      from expected x
      where x.week_start + 6 < p_as_at
        and x.week_start >= p_as_at - 63
        and not exists (
          select 1
          from fleet.bank_confirmations b
          where b.organization_id = p_org::text
            and b.status = 'confirmed'
            and b.week_start_ymd = x.week_start
            and lower(coalesce(nullif(b.payload_json ->> 'platform', ''), 'uber')) = x.platform
            and (
              coalesce(b.payload_json ->> 'bankDateYmd', '') !~ '^\d{4}-\d{2}-\d{2}$'
              or (b.payload_json ->> 'bankDateYmd')::date <= p_as_at
            )
        )
        and not exists (
          select 1
          from fleet.statement_lines l
          where l.organization_id = p_org
            and l.link_type = 'deposit_week'
            and l.link_id like x.week_start::text || '%'
            and l.posted_on between x.week_start and p_as_at
        )
    ), 0),
    'parts', (
      select v.in_store_value from fleet.v_inv_asset_value v where v.organization_id = p_org::text limit 1
    )
  );
$$;

revoke all on function public.svc_fs_balance_extras(uuid, date) from public, anon, authenticated;
grant execute on function public.svc_fs_balance_extras(uuid, date) to service_role;
