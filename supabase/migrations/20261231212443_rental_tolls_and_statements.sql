-- Fleet rental: tolls for the renter, and rental money in the statements.
-- 1. A toll on a car that was out with a renter goes to that rental, never to a driver.
-- 2. The Overview, Profit & Loss and Balance Sheet get their rental lines.
-- Plan: docs/plans/fleet-rental.md sections 7.6 and 7.7.

set local lock_timeout = '5s';

-- ── 1. The toll side ──────────────────────────────────────────────────────────────────────────
-- P26: the renter pays for a toll a driver already bore in a closed week. The driver gets it back in the open week
-- and it becomes the fleet's cost there; the renter's charge is the income beside it.
insert into toll.posting_rules (code, design_ref, debit_suffix, credit_suffix, required_refs, description)
values ('P26_renter_pays', 'P26', 'toll:expense', 'toll:receivable_driver', '{carried_fact_id}',
  'A renter pays a toll that a driver bore in a closed week: the driver gets it back in the open week.')
on conflict (code) do nothing;

do $$
declare v_old text;
begin
  select pg_get_constraintdef(oid) into v_old from pg_constraint where conrelid = 'toll.carried_facts'::regclass and conname = 'carried_facts_kind_check';
  if v_old is null then raise exception 'toll.carried_facts has no kind check'; end if;
  if v_old not like '%renter_pays%' then
    if v_old not like '%''dispute_result''::text]%' then raise exception 'toll.carried_facts kinds are not the ones this file knows: %', v_old; end if;
    execute 'alter table toll.carried_facts drop constraint carried_facts_kind_check, add constraint carried_facts_kind_check '
      || replace(v_old, '''dispute_result''::text]', '''dispute_result''::text, ''renter_pays''::text]');
  end if;
end $$;

-- Changes a few lines inside a long function that other work owns, and stops if those lines aren't exactly there.
create or replace function pg_temp.change_function(p_function regprocedure, variadic p_pairs text[]) returns void
language plpgsql as $$
declare v text := replace(pg_get_functiondef(p_function), E'\r', ''); i integer;
begin
  for i in 1 .. array_length(p_pairs, 1) by 2 loop
    if position(p_pairs[i + 1] in v) > 0 then continue; end if;
    if (length(v) - length(replace(v, p_pairs[i], ''))) / length(p_pairs[i]) <> 1 then
      raise exception '% is not the version this file knows: "%"', p_function, left(p_pairs[i], 80);
    end if;
    v := replace(v, p_pairs[i], p_pairs[i + 1]);
  end loop;
  execute v;
end $$;

-- Which rental a toll belongs to. 'none', 'one' (with the rental), or 'ask' when only a person can tell.
create or replace function fleet.rental_for_toll(p_org uuid, p_vehicle text, p_at timestamptz, p_precision text)
returns table (answer text, rental_id uuid) language sql stable security definer set search_path to '' as $$
  with had as (
    select o.rental_id, o.at as from_at, b.at as to_at
    from fleet.rental_handovers o
    left join fleet.rental_handovers b on b.rental_id = o.rental_id and b.vehicle_id = o.vehicle_id and b.kind = 'in'
      and b.done_at is not null and b.undone_at is null and b.at >= o.at
    where o.organization_id = p_org and o.vehicle_id = p_vehicle and o.kind = 'out' and o.done_at is not null and o.undone_at is null
  ),
  day as (select (fleet.rental_day_of(p_at)::timestamp at time zone 'America/Jamaica') as d0),
  hit as (
    select h.rental_id,
      case when p_precision = 'date_only' then h.from_at <= day.d0 and (h.to_at is null or h.to_at >= day.d0 + interval '1 day') else true end as sure
    from had h, day
    where case when p_precision = 'date_only' then h.from_at < day.d0 + interval '1 day' and (h.to_at is null or h.to_at > day.d0)
      else h.from_at <= p_at and (h.to_at is null or h.to_at > p_at) end
  )
  select case when count(*) = 0 then 'none' when count(*) = 1 and bool_and(sure) then 'one' else 'ask' end,
    case when count(*) = 1 and bool_and(sure) then (array_agg(hit.rental_id))[1] end
  from hit;
$$;

-- True when a toll belongs to rental: a renter had the car, and nobody has said it isn't theirs.
create or replace function fleet.rental_owns_toll(p_org uuid, p_charge uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (
    select 1 from toll.charges t
    where t.organization_id = p_org and t.id = p_charge and t.paid_by = 'tag' and t.vehicle_id is not null
      and exists (select 1 from fleet.rental_handovers h where h.organization_id = p_org and h.vehicle_id = t.vehicle_id)
      and (select f.answer from fleet.rental_for_toll(p_org, t.vehicle_id, t.occurred_at, t.time_precision) f) <> 'none'
      and not exists (select 1 from fleet.rental_toll_answers a where a.organization_id = p_org and a.toll_charge_id = t.id and a.answer = 'not_renter'));
$$;

-- The renter pays this toll. Afterwards it is a fleet cost and no driver has it.
create or replace function toll_write.intent_renter_pays(p_company uuid, p_decision uuid, p_cmd text, p_body jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  c toll.charges; v_id uuid := (p_body ->> 'charge_id')::uuid; v_cw date; v_pw date := toll_system.posting_week(p_company);
  v_state text; v_line integer := 0; r record; v_open bigint; v_driver bigint; v_fact uuid; v_was text; v_at timestamptz; v_how text;
begin
  select toll_system.charge_counted_week(p_company, x.id, x.week_key) into v_cw from toll.charges x where x.organization_id = p_company and x.id = v_id;
  if v_cw is null then perform toll_write.refuse('NOT_FOUND', jsonb_build_object('charge_id', v_id)); end if;
  perform toll_write.lock_weeks(p_company, array[v_cw, v_pw]);
  select * into c from toll.charges x where x.organization_id = p_company and x.id = v_id for update;
  if c.is_legacy then perform toll_write.refuse('NOT_FOUND', jsonb_build_object('charge_id', v_id)); end if;
  v_was := c.driver_id;
  v_state := toll_system.charge_state(p_company, c.id);
  if v_state not in ('pending', 'decided') then perform toll_write.refuse('WRONG_STATE', jsonb_build_object('charge_id', c.id, 'state', v_state)); end if;
  if exists (select 1 from toll.disputes d where d.organization_id = p_company and d.charge_id = c.id and d.state in ('to_send', 'sent', 'expired') and d.close_reason is distinct from 'undo') then
    perform toll_write.refuse('WRONG_STATE', jsonb_build_object('charge_id', c.id, 'state', 'claim_open'));
  end if;
  if exists (select 1 from toll.allocations a where a.organization_id = p_company and a.charge_id = c.id and a.reversed_by is null and a.bearer = 'platform') then
    perform toll_write.refuse('WRONG_STATE', jsonb_build_object('charge_id', c.id, 'state', 'paid_back'));
  end if;

  -- It came in after its week was closed, so it was never counted. It is counted in the open week.
  if c.after_seal then
    if not toll_system.week_is_sealed(p_company, v_cw) then perform toll_write.refuse('WRONG_STATE', jsonb_build_object('charge_id', c.id, 'state', 'after_seal')); end if;
    insert into toll.carried_facts (organization_id, kind, original_id, from_week, to_week, amount_minor, decision_id)
    values (p_company, 'charge', c.id, v_cw, v_pw, c.amount_minor, p_decision);
    update toll.charges set after_seal = false, driver_id = null, version = version + 1, updated_at = now() where organization_id = p_company and id = c.id returning * into c;
    if c.evidence_status = 'verified' then
      v_line := v_line + 1;
      perform toll_system.post(p_company, case when c.paid_by = 'tag' then 'P2_tag_crossing' else 'P3_cash_verified' end, c.amount_minor,
        toll_system.charge_post_at(p_company, c.id), p_cmd, v_line, jsonb_build_object('charge_id', c.id));
    end if;
    v_cw := v_pw;
  end if;

  if not toll_system.week_is_sealed(p_company, v_cw) then
    -- The week is open: an earlier decision is undone and made again.
    v_how := 'open_week';
    for r in select a.id from toll.allocations a where a.organization_id = p_company and a.charge_id = c.id and a.reversed_by is null order by a.created_at, a.id loop
      v_line := v_line + 1;
      perform toll_system.reverse_allocation(p_company, r.id, p_decision, p_cmd, v_line);
    end loop;
    for r in select s.id from toll.suggestions s where s.organization_id = p_company and s.charge_id = c.id and s.superseded_by is null and not ('withdrawn' = any (s.rules_fired)) loop
      perform toll_write.withdraw_suggestion(p_company, r.id, p_decision);
    end loop;
    -- A toll the driver paid in cash is still owed to them. A tag toll was never theirs.
    update toll.charges set driver_id = case when paid_by = 'tag' then null else driver_id end, version = version + 1, updated_at = now()
    where organization_id = p_company and id = c.id returning * into c;
    v_open := toll_system.charge_open_minor(p_company, c.id);
    v_line := v_line + 1;
    perform toll_system.allocate(p_company, c.id, 'fleet', v_open, null, 'renter_charge', p_decision, p_cmd, v_line);
    v_at := toll_system.charge_post_at(p_company, c.id);
  else
    -- The week is closed and stays as it is.
    select coalesce(sum(a.amount_minor), 0) into v_driver from toll.allocations a
    where a.organization_id = p_company and a.charge_id = c.id and a.reversed_by is null and a.bearer = 'driver';
    v_at := toll_system.charge_post_at(p_company, c.id);
    v_how := 'closed_week_fleet';
    if v_driver > 0 and c.driver_id is not null then
      v_how := 'closed_week_driver';
      insert into toll.carried_facts (organization_id, kind, original_id, from_week, to_week, amount_minor, bearer, decision_id)
      values (p_company, 'renter_pays', c.id, v_cw, v_pw, v_driver, 'fleet', p_decision) returning id into v_fact;
      v_at := (v_pw + time '12:00') at time zone 'America/Jamaica';
      v_line := v_line + 1;
      perform toll_system.post(p_company, 'P26_renter_pays', v_driver, v_at, p_cmd, v_line, jsonb_build_object('carried_fact_id', v_fact, 'driver_id', c.driver_id));
      insert into ledger.financial_outbox (topic, payload) values ('period_projection_refresh', jsonb_build_object('driver_id', c.driver_id,
        'period_anchor', v_pw, 'domain', 'toll_v2', 'event_type', 'toll_v2_renter_pays', 'organization_id', p_company));
    end if;
  end if;
  return jsonb_build_object('decision_id', p_decision, 'charge_id', c.id, 'how', v_how, 'at', v_at, 'driver_was', v_was, 'fact_id', v_fact);
end $$;

-- The renter doesn't pay it after all: everything goes back as it was before, in the open week.
create or replace function toll_write.intent_renter_pays_undo(p_company uuid, p_decision uuid, p_cmd text, p_body jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare c toll.charges; v_id uuid := (p_body ->> 'charge_id')::uuid; d toll.decisions; f toll.carried_facts; v_cw date; v_pw date := toll_system.posting_week(p_company);
  v_line integer := 0; r record; v_how text := 'closed_week_fleet'; v_at timestamptz; v_was text;
begin
  select toll_system.charge_counted_week(p_company, x.id, x.week_key) into v_cw from toll.charges x where x.organization_id = p_company and x.id = v_id;
  if v_cw is null then perform toll_write.refuse('NOT_FOUND', jsonb_build_object('charge_id', v_id)); end if;
  perform toll_write.lock_weeks(p_company, array[v_cw, v_pw]);
  select * into c from toll.charges x where x.organization_id = p_company and x.id = v_id for update;
  select * into d from toll.decisions x where x.organization_id = p_company and x.intent = 'renter_pays' and x.targets ->> 'charge_id' = v_id::text order by x.created_at desc limit 1;
  if d.id is null then perform toll_write.refuse('NOT_FOUND', jsonb_build_object('charge_id', v_id)); end if;
  v_was := d.response ->> 'driver_was';
  if v_was is not null and not exists (select 1 from fleet.drivers x where x.organization_id = p_company::text and x.id = v_was) then v_was := null; end if;
  v_at := toll_system.charge_post_at(p_company, c.id);
  select * into f from toll.carried_facts x where x.organization_id = p_company and x.kind = 'renter_pays' and x.decision_id = d.id;
  if f.id is not null then
    v_how := 'closed_week_driver';
    v_at := (v_pw + time '12:00') at time zone 'America/Jamaica';
    perform toll_system.post(p_company, 'P26_renter_pays', f.amount_minor, v_at, p_cmd, 1, jsonb_build_object('carried_fact_id', f.id, 'driver_id', c.driver_id), true);
    insert into ledger.financial_outbox (topic, payload) values ('period_projection_refresh', jsonb_build_object('driver_id', c.driver_id,
      'period_anchor', v_pw, 'domain', 'toll_v2', 'event_type', 'toll_v2_renter_pays_undo', 'organization_id', p_company));
  elsif not toll_system.week_is_sealed(p_company, v_cw) then
    v_how := 'open_week';
    for r in select a.id from toll.allocations a where a.organization_id = p_company and a.charge_id = c.id and a.decision_id = d.id and a.reversed_by is null loop
      v_line := v_line + 1;
      perform toll_system.reverse_allocation(p_company, r.id, p_decision, p_cmd, v_line);
    end loop;
    update toll.charges set driver_id = coalesce(driver_id, v_was), version = version + 1, updated_at = now() where organization_id = p_company and id = c.id;
  end if;
  return jsonb_build_object('decision_id', p_decision, 'charge_id', c.id, 'how', v_how, 'at', v_at);
end $$;

select pg_temp.change_function('toll_system.run_system_command(uuid,text,text,jsonb,text)',
$o$    WHEN 'dispute_auto_close' THEN toll_write.intent_system_dispute_auto_close(p_company, v_decision, p_command_id, p_body)
$o$, $n$    WHEN 'dispute_auto_close' THEN toll_write.intent_system_dispute_auto_close(p_company, v_decision, p_command_id, p_body)
    WHEN 'renter_pays'      THEN toll_write.intent_renter_pays(p_company, v_decision, p_command_id, p_body)
    WHEN 'renter_pays_undo' THEN toll_write.intent_renter_pays_undo(p_company, v_decision, p_command_id, p_body)
$n$);

-- A driver gets a renter's toll back: less owed in the open week.
select pg_temp.change_function('toll_system.week_result_live(uuid,date)',
$o$sum(CASE WHEN e.metadata ->> 'toll_rule' LIKE 'P24%' THEN -1 ELSE 1 END$o$,
$n$sum(CASE WHEN e.metadata ->> 'toll_rule' LIKE 'P24%' OR e.metadata ->> 'toll_rule' = 'P26_renter_pays' THEN -1 ELSE 1 END$n$,
$o$           OR e.metadata ->> 'toll_rule' LIKE 'P24\_expired\_refund\_driver%')$o$,
$n$           OR e.metadata ->> 'toll_rule' LIKE 'P24\_expired\_refund\_driver%' OR e.metadata ->> 'toll_rule' = 'P26_renter_pays')$n$);

do $$
declare v regprocedure;
begin
  select p.oid::regprocedure into strict v from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'toll_system' and p.proname = 'nightly_checks';
  perform pg_temp.change_function(v,
$o$              - toll_system.rule_net(p_company, 'P24\_expired\_refund\_fleet%')  -- P24 fleet credits expense
$o$, $n$              - toll_system.rule_net(p_company, 'P24\_expired\_refund\_fleet%')  -- P24 fleet credits expense
              + toll_system.rule_net(p_company, 'P26\_renter\_pays')
$n$,
$o$              - toll_system.rule_net(p_company, 'P24\_expired\_refund\_driver%')
$o$, $n$              - toll_system.rule_net(p_company, 'P24\_expired\_refund\_driver%')
              - toll_system.rule_net(p_company, 'P26\_renter\_pays')
$n$);
end $$;

-- A tag toll on a car a renter had never gets a driver, whoever has the car today.
select pg_temp.change_function('toll_system.import_charge_row(uuid,text,text,jsonb,uuid,text,integer)',
$o$  v_week := ledger.jamaica_week_start(v_at);

  -- Already imported?$o$, $n$  v_week := ledger.jamaica_week_start(v_at);
  IF p_paid_by = 'tag' AND v_vehicle IS NOT NULL AND (SELECT f.answer FROM fleet.rental_for_toll(p_company, v_vehicle, v_at,
       coalesce(nullif(p_row ->> 'time_precision', ''), 'minute')) f) <> 'none' THEN
    p_row := p_row || '{"driver_id": null}'::jsonb;
  END IF;

  -- Already imported?$n$);

select pg_temp.change_function('toll_system.import_batch(uuid,text,jsonb,uuid,text)',
$o$  END LOOP;

  RETURN jsonb_build_object($o$, $n$  END LOOP;

  -- Tolls from a rental go to the renter straight away.
  IF p_kind IN ('tag_statement', 'ttag_portal') THEN PERFORM fleet.rental_attach_tolls(p_company); END IF;

  RETURN jsonb_build_object($n$);

-- Matching to trips never takes a toll that belongs to a rental.
select pg_temp.change_function('toll_system.match_scope(uuid,uuid)',
$o$                      WHERE x.organization_id = p_company AND x.id = ANY (payback_ids) AND x.driver_id IS NOT NULL))));
  END IF;
$o$, $n$                      WHERE x.organization_id = p_company AND x.id = ANY (payback_ids) AND x.driver_id IS NOT NULL))));
  END IF;
  IF EXISTS (SELECT 1 FROM fleet.rental_settings rs WHERE rs.organization_id = p_company) THEN
    charge_ids := array(SELECT x FROM unnest(charge_ids) x WHERE NOT fleet.rental_owns_toll(p_company, x));
  END IF;
$n$);

-- ── The rental side ──
create or replace function fleet.rental_toll_live(p_org uuid, p_toll uuid) returns fleet.rental_charges
language sql stable set search_path to '' as $$
  select c from fleet.rental_charges c where c.organization_id = p_org and c.toll_charge_id = p_toll and c.undoes is null
    and not exists (select 1 from fleet.rental_charges u where u.undoes = c.id) limit 1
$$;

-- Puts one toll on one rental: the toll becomes the fleet's cost and the renter's charge, in the same step.
-- The command id counts earlier tries, so the same toll attached again after an undo is a new command.
create or replace function fleet.rental_attach_toll(p_r fleet.rentals, p_toll uuid, p_user uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare t toll.charges; v jsonb; v_code text; v_n integer; r fleet.rentals := p_r;
begin
  select * into t from toll.charges where organization_id = r.organization_id and id = p_toll for update;
  if not found then perform fleet.rental_stop('not_found', 'That toll wasn''t found.'); end if;
  if (fleet.rental_toll_live(r.organization_id, p_toll)).id is not null then perform fleet.rental_stop('changed', 'That toll is already on a rental.'); end if;
  select count(*) into v_n from fleet.rental_charges c where c.organization_id = r.organization_id and c.toll_charge_id = p_toll;
  begin
    v := toll_system.run_system_command(r.organization_id, 'renter_pays', 'rental:' || p_toll || ':' || v_n, jsonb_build_object('charge_id', p_toll, 'rental', 'R-' || r.number), coalesce('rental:user:' || p_user, 'rental:system'));
  exception when raise_exception then
    get stacked diagnostics v_code = pg_exception_detail;
    v_code := sqlerrm || ' ' || coalesce(v_code, '');
    perform fleet.rental_stop('toll_busy', case
      when v_code like '%claim_open%' then 'This toll has a claim open with the platform. Finish the claim first.'
      when v_code like '%paid_back%' then 'A platform already paid this toll back. Undo that on the Tolls screen first.'
      else 'This toll can''t be charged to a renter yet. Check it on the Tolls screen.' end, jsonb_build_object('tollCode', left(v_code, 200)));
  end;
  if r.status in ('closed', 'cancelled', 'no_show') then
    if r.status <> 'closed' then perform fleet.rental_stop('status', 'The car was never handed over on that rental.'); end if;
    update fleet.rentals set status = 'returned', closed_at = null where id = r.id returning * into r;
    perform fleet.rental_event(r.organization_id, r.id, 'opened_again', p_user, 'A late toll came in');
  end if;
  perform fleet.rental_add_charge(r, 'toll', t.amount_minor, p_user, jsonb_build_object('tollChargeId', p_toll, 'happenedAt', t.occurred_at,
    'place', left(fleet.rental_toll_place(t), 80), 'sourceKey', 'toll:' || p_toll || ':' || v_n), (v ->> 'at')::timestamptz);
  delete from fleet.rental_toll_answers where organization_id = r.organization_id and toll_charge_id = p_toll;
  perform fleet.rental_touch(r.id);
end $$;

-- Takes a toll off its rental again, on both sides and on the same date.
create or replace function fleet.rental_detach_toll(p_org uuid, p_toll uuid, p_reason text, p_user uuid) returns uuid
language plpgsql security definer set search_path to '' as $$
declare c fleet.rental_charges := fleet.rental_toll_live(p_org, p_toll); r fleet.rentals; v jsonb;
begin
  if c.id is null then return null; end if;
  r := fleet.rental_open(p_org, jsonb_build_object('id', c.rental_id));
  if r.status = 'closed' then update fleet.rentals set status = 'returned', closed_at = null where id = r.id returning * into r; end if;
  v := toll_system.run_system_command(p_org, 'renter_pays_undo', 'rental-undo:' || c.id, jsonb_build_object('charge_id', p_toll), coalesce('rental:user:' || p_user, 'rental:system'));
  perform fleet.rental_undo_charge(r, c.id, p_reason, p_user, (v ->> 'at')::timestamptz);
  perform fleet.rental_touch(r.id);
  return r.id;
end $$;

-- Looks at every tag toll on this company's rented cars that nobody has dealt with. Runs after each import and every night.
create or replace function fleet.rental_attach_tolls(p_org uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare t record; f record; r fleet.rentals; v_done integer := 0; v_ask integer := 0; v_why text;
begin
  if not exists (select 1 from fleet.rental_handovers h where h.organization_id = p_org and h.done_at is not null) then return '{"attached": 0, "ask": 0}'::jsonb; end if;
  for t in
    select c.id, c.vehicle_id, c.occurred_at, c.time_precision
    from (select distinct h.vehicle_id, min(h.at) as first_at from fleet.rental_handovers h where h.organization_id = p_org and h.done_at is not null group by 1) cars
    join toll.charges c on c.organization_id = p_org and c.vehicle_id = cars.vehicle_id and c.occurred_at >= cars.first_at - interval '1 day'
    where c.paid_by = 'tag' and not c.is_legacy and c.duplicate_of is null and c.evidence_status = 'verified'
      and not exists (select 1 from fleet.rental_charges x where x.organization_id = p_org and x.toll_charge_id = c.id and x.undoes is null
        and not exists (select 1 from fleet.rental_charges u where u.undoes = x.id))
      and not exists (select 1 from fleet.rental_toll_answers a where a.organization_id = p_org and a.toll_charge_id = c.id)
      -- Only days a renter had the car, or tolls of the company's own drivers would fill the 2,000 for ever.
      and exists (select 1 from fleet.rental_handovers o where o.organization_id = p_org and o.vehicle_id = c.vehicle_id and o.kind = 'out' and o.done_at is not null and o.undone_at is null
        and fleet.rental_day_of(o.at) <= fleet.rental_day_of(c.occurred_at)
        and not exists (select 1 from fleet.rental_handovers b where b.rental_id = o.rental_id and b.vehicle_id = o.vehicle_id and b.kind = 'in' and b.done_at is not null and b.undone_at is null
          and fleet.rental_day_of(b.at) < fleet.rental_day_of(c.occurred_at)))
    order by c.occurred_at, c.id limit 2000
  loop
    select * into f from fleet.rental_for_toll(p_org, t.vehicle_id, t.occurred_at, t.time_precision);
    continue when f.answer = 'none';
    v_why := null;
    if f.answer = 'one' then
      begin
        -- Never waits: a person working on this car right now goes first, and tonight's run picks the toll up.
        perform 1 from fleet.vehicles v where v.id = t.vehicle_id for update nowait;
        select * into strict r from fleet.rentals where id = f.rental_id for update nowait;
        perform fleet.rental_attach_toll(r, t.id, null);
        v_done := v_done + 1;
      exception
        when lock_not_available or deadlock_detected then continue;
        when raise_exception then
          if sqlerrm not like 'RENTAL:%' then raise; end if;
          get stacked diagnostics v_why = pg_exception_detail;
      end;
    else
      v_why := 'The toll has a date but no time, and the car changed hands that day.';
    end if;
    if v_why is not null then
      insert into fleet.rental_toll_answers (organization_id, toll_charge_id, answer, why) values (p_org, t.id, 'waiting', left(v_why, 300)) on conflict do nothing;
      v_ask := v_ask + 1;
    end if;
  end loop;
  return jsonb_build_object('attached', v_done, 'ask', v_ask);
end $$;

create or replace function fleet.rental_toll_of(p_org uuid, p_data jsonb) returns toll.charges
language plpgsql set search_path to '' as $$
declare t toll.charges;
begin
  begin select * into t from toll.charges where organization_id = p_org and id = (p_data ->> 'tollId')::uuid; exception when invalid_text_representation then null; end;
  if t.id is null then perform fleet.rental_stop('not_found', 'That toll wasn''t found.'); end if;
  return t;
end $$;

-- A person picks the renter.
create or replace function fleet.rental_do_toll_pick(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare t toll.charges := fleet.rental_toll_of(p_org, p_data); r fleet.rentals; c fleet.rental_charges;
begin
  r := fleet.rental_open(p_org, jsonb_build_object('id', p_data ->> 'id'));
  if not exists (select 1 from fleet.rental_handovers h where h.rental_id = r.id and h.kind = 'out' and h.done_at is not null and h.undone_at is null) then
    perform fleet.rental_stop('status', 'The car was never handed over on that rental.');
  end if;
  c := fleet.rental_toll_live(p_org, t.id);
  if c.rental_id = r.id then perform fleet.rental_stop('done_already', 'That toll is already on this rental.'); end if;
  if c.id is not null then
    perform fleet.rental_detach_toll(p_org, t.id, 'Moved to R-' || r.number, p_user);
    select * into r from fleet.rentals where id = r.id;
  end if;
  perform fleet.rental_attach_toll(r, t.id, p_user);
  return jsonb_build_object('id', r.id, 'version', (select version from fleet.rentals where id = r.id));
end $$;

-- "Not a renter": it goes back to the Tolls screen, for a driver or the fleet.
create or replace function fleet.rental_do_toll_not_renter(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare t toll.charges := fleet.rental_toll_of(p_org, p_data); v_reason text := fleet.rental_text(p_data, 'reason', 'Reason', 300, false); v uuid;
begin
  v := fleet.rental_detach_toll(p_org, t.id, coalesce(v_reason, 'Not a renter''s toll'), p_user);
  insert into fleet.rental_toll_answers (organization_id, toll_charge_id, answer, why, created_by) values (p_org, t.id, 'not_renter', v_reason, p_user)
  on conflict (organization_id, toll_charge_id) do update set answer = 'not_renter', why = excluded.why, created_by = excluded.created_by, created_at = now();
  -- Trip matching left it alone until now.
  if t.source <> 'roam_ride' then perform toll_system.match_enqueue(p_org, 'charge', t.id); end if;
  return jsonb_build_object('tollId', t.id, 'rentalId', v);
end $$;

-- The tag was on another car that day.
create or replace function fleet.rental_do_toll_move(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare t toll.charges := fleet.rental_toll_of(p_org, p_data); v_car text := p_data ->> 'vehicleId'; v_reason text := fleet.rental_text(p_data, 'reason', 'Reason', 300, false); f record; r fleet.rentals;
begin
  if not exists (select 1 from fleet.vehicles v where v.id = v_car and v.organization_id = p_org::text) then perform fleet.rental_stop('not_found', 'That car wasn''t found.'); end if;
  if v_car = t.vehicle_id then perform fleet.rental_stop('wrong', 'The toll is already on that car.', '{"field":"vehicleId"}'); end if;
  perform fleet.rental_detach_toll(p_org, t.id, coalesce(v_reason, 'The tag was on another car'), p_user);
  update toll.charges set vehicle_id = v_car, version = version + 1, updated_at = now(), evidence = evidence || jsonb_build_object('moved_from_vehicle', t.vehicle_id, 'moved_by', p_user, 'moved_at', now())
  where organization_id = p_org and id = t.id;
  delete from fleet.rental_toll_answers where organization_id = p_org and toll_charge_id = t.id;
  select * into f from fleet.rental_for_toll(p_org, v_car, t.occurred_at, t.time_precision);
  if f.answer = 'one' then
    r := fleet.rental_open(p_org, jsonb_build_object('id', f.rental_id));
    perform fleet.rental_attach_toll(r, t.id, p_user);
    return jsonb_build_object('tollId', t.id, 'went', 'renter', 'id', r.id, 'number', r.number);
  elsif f.answer = 'ask' then
    insert into fleet.rental_toll_answers (organization_id, toll_charge_id, answer, why, created_by) values (p_org, t.id, 'waiting', 'The toll has a date but no time, and the car changed hands that day.', p_user);
    return jsonb_build_object('tollId', t.id, 'went', 'ask');
  end if;
  return jsonb_build_object('tollId', t.id, 'went', 'tolls');
end $$;

select pg_temp.change_function('fleet.rental_action_right(text)',
  $o$'toll_pick', 'toll_not_renter')$o$, $n$'toll_pick', 'toll_not_renter', 'toll_move')$n$);
-- The nightly job also catches a toll the import missed, and a rental that was entered late.
select pg_temp.change_function('fleet.rental_night_one(uuid)',
  $o$  delete from fleet.rental_commands where organization_id = p_org and created_at < now() - interval '60 days';$o$,
  $n$  perform fleet.rental_attach_tolls(p_org);
  delete from fleet.rental_commands where organization_id = p_org and created_at < now() - interval '60 days';$n$);

-- A tag's list says which rental a toll was charged to.
select pg_temp.change_function('toll_system.tag_activity(uuid,text,date,date)',
  $o$           'platform', w.platform
$o$, $n$           'platform', w.platform,
           'rental', (select jsonb_build_object('id', r.id, 'number', r.number) from fleet.rental_charges rc join fleet.rentals r on r.id = rc.rental_id
             where rc.organization_id = p_company and rc.toll_charge_id = l.id and rc.undoes is null and not exists (select 1 from fleet.rental_charges u where u.undoes = rc.id) limit 1)
$n$);

-- ── 2. The statements ─────────────────────────────────────────────────────────────────────────
-- What renters' tolls cost: a part of ledger.toll_fleet_cost_by_day, so the Rental view carries it and Rideshare doesn't.
create or replace function ledger.toll_rental_cost(p_org uuid, p_from date, p_to date) returns bigint
language sql stable security definer set search_path to '' as $$
  with acct as (select a.id from ledger.accounts a where a.organization_id = p_org and a.account_key = 'org:' || p_org || ':toll:expense')
  select coalesce(sum(case when e.debit_account_id = acct.id then e.amount_minor else -e.amount_minor end), 0)::bigint
  from acct join ledger.entries e on e.organization_id = p_org and (e.debit_account_id = acct.id or e.credit_account_id = acct.id)
  where e.effective_at >= (p_from::timestamp at time zone 'America/Jamaica') and e.effective_at < ((p_to + 1)::timestamp at time zone 'America/Jamaica')
    and exists (
      select 1 from fleet.rental_charges c
      where c.organization_id = p_org and c.undoes is null and not exists (select 1 from fleet.rental_charges u where u.undoes = c.id)
        and c.toll_charge_id = coalesce(nullif(e.metadata ->> 'charge_id', '')::uuid,
          (select f.original_id from toll.carried_facts f where f.organization_id = p_org and f.id = nullif(e.metadata ->> 'carried_fact_id', '')::uuid)));
$$;
create or replace function public.ledger_toll_rental_cost(p_org uuid, p_from date, p_to date) returns bigint
language sql stable security definer set search_path to '' as $$ select ledger.toll_rental_cost(p_org, p_from, p_to) $$;
revoke all on function ledger.toll_rental_cost(uuid, date, date) from public, anon, authenticated;
revoke all on function public.ledger_toll_rental_cost(uuid, date, date) from public, anon, authenticated;
grant execute on function public.ledger_toll_rental_cost(uuid, date, date) to service_role;

select pg_temp.change_function('ledger.business_finance_totals(uuid,date,date,text,text[])',
  $o$when coalesce(b.meta ->> 'serviceLine', b.meta ->> 'service_line') in ('rush_delivery', 'rideshare')$o$,
  $n$when coalesce(b.meta ->> 'serviceLine', b.meta ->> 'service_line') in ('rush_delivery', 'rideshare', 'rental')$n$,
  $o$      'rowCount', count(*)
$o$, $n$      -- Each entry carries its own sign: a discount or a charge taken off is money out of income.
      'rentalIncome', round(coalesce(sum(case when dir = 'outflow' then -amt else amt end) filter (where t = 'rental_income'), 0), 2),
      -- Fuel for a rented car has no driver week to be counted in.
      'rentalFuel', round(coalesce(sum(amt) filter (where t = 'fuel_expense' and meta ->> 'serviceLine' = 'rental'), 0), 2),
      'rowCount', count(*)
$n$,
  $o$        and p_service_line is distinct from 'rush_delivery'
$o$, $n$        and coalesce(p_service_line, 'rideshare') = 'rideshare'
$n$);

-- Driver weeks are rideshare money: any other view carries none of it.
do $$
declare v text := replace(pg_get_functiondef('ledger.business_finance_week_sums(uuid,date,date,text)'::regprocedure), E'\r', '');
  o text := 'p_service_line is distinct from ''rush_delivery'''; w text := 'coalesce(p_service_line, ''rideshare'') = ''rideshare''';
begin
  if position(w in v) > 0 then return; end if;
  if (length(v) - length(replace(v, o, ''))) / length(o) <> 3 then raise exception 'business_finance_week_sums is not the version this file knows'; end if;
  -- The sealed earnings and tolls are left out as well, not only the fuel.
  v := replace(v, 'and (l.kind <> ''fuel'' or ' || o || ')', 'and (l.kind <> ''fuel'' or ' || w || ') and p_service_line is distinct from ''rental''');
  execute replace(v, o, w);
end $$;

-- Reports by car: what renters were charged for the car is its money in too.
select pg_temp.change_function('public.svc_fleet_report_ops(text,date,date,text)',
$o$  vehicles as (
    select coalesce(jsonb_agg(jsonb_build_object($o$, $n$  rent as (
    select e.metadata ->> 'vehicleId' as vehicle_id, sum(case when e.metadata ->> 'direction' = 'outflow' then -e.amount_minor else e.amount_minor end) / 100.0 as amt
    from ledger.entries e
    where e.organization_id = p_org::uuid and e.entry_type = 'rental_income'
      and e.effective_at >= (p_from::timestamp at time zone 'America/Jamaica') and e.effective_at < ((p_to + 1)::timestamp at time zone 'America/Jamaica')
      and (p_service_line is null or p_service_line = 'rental')
    group by 1
  ),
  vehicles as (
    select coalesce(jsonb_agg(jsonb_build_object($n$,
$o$      'moneyIn', round(coalesce(tr.amt, 0), 2),
      'km'$o$, $n$      'moneyIn', round(coalesce(tr.amt, 0) + coalesce(rn.amt, 0), 2),
      'km'$n$,
$o$    ) order by coalesce(tr.amt, 0) desc, v.id), '[]'::jsonb) as j
    from veh v$o$, $n$    ) order by coalesce(tr.amt, 0) + coalesce(rn.amt, 0) desc, v.id), '[]'::jsonb) as j
    from veh v
    left join rent rn on rn.vehicle_id = v.id$n$);

-- Rental lines on the Balance Sheet, from the day the books start: what renters paid that isn't in the bank yet, what they
-- owe, their deposits, and what they paid ahead.
create or replace function public.svc_fs_rental_extras(p_org uuid, p_from date, p_as_at date) returns jsonb
language sql stable security definer set search_path to '' as $$
  with a as (
    select x.id, split_part(x.account_key, ':', 3) as k from ledger.accounts x
    where x.organization_id = p_org and x.account_key in ('org:' || p_org || ':rental_owed', 'org:' || p_org || ':rental_clearing', 'org:' || p_org || ':rental_deposits')
  ),
  m as (
    select a.k, e.reference_id as rental, sum(case when e.debit_account_id = a.id then e.amount_minor else -e.amount_minor end) as minor
    from a join ledger.entries e on e.organization_id = p_org and (e.debit_account_id = a.id or e.credit_account_id = a.id)
    where e.effective_at >= (p_from::timestamp at time zone 'America/Jamaica') and e.effective_at < ((p_as_at + 1)::timestamp at time zone 'America/Jamaica')
    group by 1, 2
  ),
  banked as (
    select coalesce(sum(l.amount), 0) as amount from fleet.statement_lines l
    where l.organization_id = p_org and l.link_type = 'rental_money' and l.posted_on between p_from and p_as_at
  )
  select jsonb_build_object(
    'notBanked', round(coalesce((select sum(minor) from m where k = 'rental_clearing'), 0) / 100.0 - (select amount from banked), 2),
    'owedByRenters', round(coalesce((select sum(minor) from m where k = 'rental_owed' and minor > 0), 0) / 100.0, 2),
    'paidAhead', round(coalesce((select -sum(minor) from m where k = 'rental_owed' and minor < 0), 0) / 100.0, 2),
    'deposits', round(coalesce((select -sum(minor) from m where k = 'rental_deposits'), 0) / 100.0, 2));
$$;
revoke all on function public.svc_fs_rental_extras(uuid, date, date) from public, anon, authenticated;
grant execute on function public.svc_fs_rental_extras(uuid, date, date) to service_role;

-- ── Nobody but the server ──
revoke all on function toll_write.intent_renter_pays(uuid, uuid, text, jsonb), toll_write.intent_renter_pays_undo(uuid, uuid, text, jsonb) from public, anon, authenticated;
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as f, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.prokind = 'f' and ((n.nspname = 'fleet' and p.proname like 'rental\_%') or (n.nspname = 'public' and p.proname like 'svc\_rental\_%')) loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f);
    if r.nspname = 'public' then execute format('grant execute on function %s to service_role', r.f); end if;
  end loop;
end $$;
