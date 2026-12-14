-- acct batch 5 (CLOSE-02 / CLOSE-03): reopening a week is one all-or-nothing step.
-- Every driver's week, any custody carried into the next week, the week lock and the
-- Week Reconciliation run reopen together, or nothing changes.
create or replace function public.reopen_settlement_week_batch(
  p_org text,
  p_week date,
  p_service_line text,
  p_rows jsonb,
  p_successors jsonb default '[]'::jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  r jsonb;
  n int := 0;
begin
  if p_org is null or p_week is null then
    raise exception 'REOPEN_BATCH_INVALID';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'REOPEN_BATCH_INVALID';
  end if;

  -- Custody carried into the next week goes back first. The row must still be the version
  -- the server read (projection_version), or another change would be overwritten.
  for r in select * from jsonb_array_elements(coalesce(p_successors, '[]'::jsonb))
  loop
    update ledger.driver_financial_periods p
    set metadata = r -> 'metadata',
        projection_version = coalesce(p.projection_version, 0) + 1,
        updated_at = now()
    where p.id = (r ->> 'id')::uuid
      and p.organization_id::text = p_org
      and coalesce(p.projection_version, 0) = coalesce((r ->> 'version')::int, 0);
    if not found then
      raise exception 'REOPEN_SUCCESSOR_CHANGED %: the next week changed while reopening. Try again.', r ->> 'id';
    end if;
  end loop;

  for r in select * from jsonb_array_elements(p_rows)
  loop
    update ledger.driver_financial_periods p
    set status = 'reopened',
        closed_at = null,
        reopened_at = now(),
        source_event_hash = null,
        close_hash = null,
        metadata = coalesce(r -> 'metadata', p.metadata)
    where p.id = (r ->> 'id')::uuid
      and p.organization_id::text = p_org
      and p.period_anchor = p_week;
    if not found then
      raise exception 'REOPEN_PERIOD_NOT_FOUND %', r ->> 'id';
    end if;
    n := n + 1;
  end loop;

  -- The expense-week lock goes too, or settlement money for the week stays refused.
  delete from fleet.finance_period_locks
  where organization_id = p_org
    and week_start = p_week;

  update recon.week_runs
  set state = 'reopened'
  where organization_id = p_org
    and week_key = p_week
    and service_line = coalesce(nullif(p_service_line, ''), 'rideshare')
    and state = 'closed';

  return n;
end;
$function$;

revoke all on function public.reopen_settlement_week_batch(text, date, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.reopen_settlement_week_batch(text, date, text, jsonb, jsonb) to service_role;
