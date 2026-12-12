-- Renewals (Expense Hub): a bill paid with "My own money" counts as money the owner put in,
-- the same as an expense paid that way. Bills post to the ledger as fixed_expense entries on
-- the day they are paid; this adds those whose bill is marked paymentMethod = 'Own Money'.

create or replace function public.svc_fs_owner_paid_expenses(p_org uuid, p_from date, p_to date)
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
  with docs as (
    select p.amount::numeric as amount
    from fleet.expense_payments p
    join fleet.expense_documents d on d.id = p.document_id and d.organization_id = p.organization_id
    where p.organization_id = p_org::text
      and p.payment_date between p_from and p_to
      and p.payload_json ->> 'paymentMethod' = 'Own Money'
      and coalesce(d.status, '') not in ('voided', 'cancelled', 'rejected', 'draft')
  ),
  own_bills as (
    select f.id::text as bill_id
    from fleet.fixed_expenses f
    where f.organization_id = p_org::text
      and f.payload_json ->> 'paymentMethod' = 'Own Money'
  ),
  bills as (
    select e.reference_id,
      sum(
        case when ledger._entry_is_reversal(e.metadata)
               or ledger.entry_direction(e.metadata, da.account_key, ca.account_key) = 'inflow'
          then -abs(ledger._entry_signed_minor(e.metadata, e.amount_minor))
          else abs(ledger._entry_signed_minor(e.metadata, e.amount_minor)) end
      )::numeric / 100 as amount
    from ledger.entries e
    join ledger.accounts da on da.id = e.debit_account_id
    join ledger.accounts ca on ca.id = e.credit_account_id
    where e.organization_id = p_org
      and e.entry_type = 'fixed_expense'
      and e.effective_at >= p_from::timestamptz
      and e.effective_at < (p_to + 1)::timestamptz
      and e.reference_id in (select bill_id from own_bills)
    group by e.reference_id
    having sum(abs(e.amount_minor)) > 0
  )
  select jsonb_build_object(
    'total', round(coalesce((select sum(amount) from docs), 0) + coalesce((select sum(amount) from bills where amount > 0), 0), 2),
    'count', (select count(*) from docs) + (select count(*) from bills where amount > 0)
  )
$function$;

revoke all on function public.svc_fs_owner_paid_expenses(uuid, date, date) from public, anon, authenticated;
grant execute on function public.svc_fs_owner_paid_expenses(uuid, date, date) to service_role;
