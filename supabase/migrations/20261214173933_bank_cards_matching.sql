-- acct batch 4: Bank & Cards matching (RECON-01..08)

-- RECON-03: one bank line per record. A record can be linked to one bank line only.
create unique index if not exists statement_lines_one_line_per_link
  on fleet.statement_lines (organization_id, link_type, link_id)
  where link_id is not null and link_id <> 'pending' and link_type is not null;

-- RECON-02 / RECON-06: why a line went back to review, and the difference on a manual link.
alter table fleet.statement_lines
  add column if not exists review_note text,
  add column if not exists difference_label text,
  add column if not exists difference_amount numeric,
  add column if not exists difference_note text;
alter table fleet.statement_lines drop constraint if exists statement_lines_difference_label_check;
alter table fleet.statement_lines add constraint statement_lines_difference_label_check
  check (difference_label is null or difference_label in ('timing', 'correction', 'look_into'));

create or replace view public.fleet_statement_lines with (security_invoker = true) as
  select id, organization_id, account_id, upload_id, posted_on, description, display_text, amount,
    running_balance, fingerprint, kind, status, link_type, link_id, rule_id, suggestion, ignore_reason,
    decided_by, decided_at, created_at, review_note, difference_label, difference_amount, difference_note
  from fleet.statement_lines;

-- RECON-01: candidates in a fixed order, so the same upload always sorts the same way.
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
  ) order by f.date, f.id), '[]'::jsonb)
  into v_fuel
  from fleet.fuel_entries f
  where f.organization_id = p_org::text
    and f.date between p_from and p_to
    and f.payment_source = 'Petty_Cash'
    and coalesce(f.amount, 0) > 0;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'date', t.topped_up_on, 'amount', t.amount_minor::numeric / 100
  ) order by t.topped_up_on, t.id), '[]'::jsonb)
  into v_tolls
  from toll.tag_topups t
  where t.organization_id = p_org
    and t.topped_up_on between p_from and p_to;

  return jsonb_build_object('fuel', v_fuel, 'tolls', v_tolls);
end;
$function$;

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
  v_today date := (now() at time zone 'America/Jamaica')::date;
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

  -- RECON-05: how long open lines have waited, over every open line (not only this range).
  select v_out || jsonb_build_object('openAge', jsonb_build_object(
    'over30', count(*) filter (where posted_on <= v_today - 30),
    'over60', count(*) filter (where posted_on <= v_today - 60),
    'over90', count(*) filter (where posted_on <= v_today - 90),
    'oldest', min(posted_on)
  ))
  into v_out
  from fleet.statement_lines
  where organization_id = p_org
    and status in ('to_review', 'suggested')
    and (p_account is null or account_id = p_account);
  return v_out;
end;
$function$;

revoke all on function fleet.bank_cards_summary(uuid, date, date, uuid) from public, anon, authenticated;
revoke all on function fleet.bank_cards_match_pool(uuid, date, date) from public, anon, authenticated;
grant execute on function fleet.bank_cards_summary(uuid, date, date, uuid) to service_role;
grant execute on function fleet.bank_cards_match_pool(uuid, date, date) to service_role;
