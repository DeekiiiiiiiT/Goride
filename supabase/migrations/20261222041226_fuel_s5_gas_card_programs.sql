-- Dominion Fuel revamp S5: Gas-card programs (docs/plans/dominion-fuel-revamp.md §5.8).
-- Programs stay where Roam Fleet reads them (KV rows `jaa_program:<id>` in public.kv_store_37f42386).
-- Dominion lists, saves, pauses and deletes them through these functions. Nothing here returns a
-- company id, a card number, a driver or an amount other than the program's own card fee.
-- Functions live in `places` (the schema Dominion's server already calls; `fuel` is not on the data API).

-- 1. Every change: who, what, why, before and after.
create table if not exists places.gas_card_program_change (
  id uuid primary key default gen_random_uuid(),
  program_id text not null,
  action text not null check (action in ('create', 'edit', 'pause', 'resume', 'delete')),
  reason text,
  actor uuid,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index if not exists gas_card_program_change_program_idx on places.gas_card_program_change (program_id, created_at desc);
alter table places.gas_card_program_change enable row level security;
revoke all on places.gas_card_program_change from public, anon, authenticated;
grant select, insert on places.gas_card_program_change to service_role;

-- 2. Digits only (a JAA company code may be typed with spaces or dashes).
create or replace function places.gas_card_digits(p text)
returns text
language sql
immutable
as $$
  select regexp_replace(coalesce(p, ''), '\D', '', 'g');
$$;
revoke all on function places.gas_card_digits(text) from public, anon, authenticated;
grant execute on function places.gas_card_digits(text) to service_role;

-- 3. How many companies hold a card (not retired) on a code. A count only, never which.
create or replace function places.gas_card_program_companies(p_code text)
returns int
language sql
stable
security definer
set search_path = places, public
as $$
  with cards as (
    select coalesce(nullif(c.organization_id, ''), c.payload_json->>'organizationId') as org,
           c.payload_json->>'jaaCompanyCode' as code,
           c.payload_json->>'status' as status
    from fleet.fuel_cards c
    union all
    select k.value->>'organizationId', k.value->>'jaaCompanyCode', k.value->>'status'
    from public.kv_store_37f42386 k
    where k.key like 'fuel_card:%'
  )
  select count(distinct org)::int
  from cards
  where org is not null and org <> ''
    and places.gas_card_digits(p_code) <> ''
    and places.gas_card_digits(code) = places.gas_card_digits(p_code)
    and lower(coalesce(status, '')) <> 'retired';
$$;
revoke all on function places.gas_card_program_companies(text) from public, anon, authenticated;
grant execute on function places.gas_card_program_companies(text) to service_role;

-- 4. One program as Dominion may see it.
create or replace function places.gas_card_program_view(p_value jsonb)
returns jsonb
language sql
stable
security definer
set search_path = places, public
as $$
  select jsonb_build_object(
    'id', p_value->>'id',
    'code', places.gas_card_digits(p_value->>'companyCode'),
    'name', coalesce(nullif(btrim(p_value->>'displayName'), ''), places.gas_card_digits(p_value->>'companyCode')),
    'mode', case when p_value->>'mode' = 'self_serve' then 'self_serve' else 'roam_managed' end,
    'status', case when p_value->>'status' = 'paused' then 'paused' else 'active' end,
    'card_fee', case when jsonb_typeof(p_value->'cardFeeToFleet') = 'number' then (p_value->>'cardFeeToFleet')::numeric else null end,
    'companies', places.gas_card_program_companies(p_value->>'companyCode'),
    'updated_at', p_value->>'updatedAt'
  );
$$;
revoke all on function places.gas_card_program_view(jsonb) from public, anon, authenticated;
grant execute on function places.gas_card_program_view(jsonb) to service_role;

-- 5. The list, by name.
create or replace function places.gas_card_program_list()
returns jsonb
language sql
stable
security definer
set search_path = places, public
as $$
  select coalesce(jsonb_agg(v order by lower(v->>'name'), v->>'id'), '[]'::jsonb)
  from (
    select places.gas_card_program_view(k.value || jsonb_build_object('id', coalesce(k.value->>'id', substr(k.key, 13)))) as v
    from public.kv_store_37f42386 k
    where k.key like 'jaa_program:%'
  ) s;
$$;
revoke all on function places.gas_card_program_list() from public, anon, authenticated;
grant execute on function places.gas_card_program_list() to service_role;

-- 6. Add or edit. A reason is needed for an edit. A new self-serve program is the company's to add in Roam Fleet.
create or replace function places.gas_card_program_save(
  p_id text,
  p_code text,
  p_name text,
  p_mode text,
  p_card_fee numeric,
  p_status text,
  p_actor uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = places, public
as $$
declare
  v_code text := places.gas_card_digits(p_code);
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_mode text := p_mode;
  v_status text := coalesce(nullif(p_status, ''), 'active');
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_id text := nullif(btrim(coalesce(p_id, '')), '');
  v_before jsonb;
  v_after jsonb;
  v_now text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_dup text;
begin
  if v_code = '' then raise exception 'Enter the JAA company code (digits).'; end if;
  if length(v_code) > 20 then raise exception 'The code is too long.'; end if;
  if v_name is not null and length(v_name) > 80 then raise exception 'The name is too long (80 letters at most).'; end if;
  if v_mode not in ('roam_managed', 'self_serve') then raise exception 'Pick a mode.'; end if;
  if v_status not in ('active', 'paused') then raise exception 'Pick Active or Paused.'; end if;
  if p_card_fee is not null and p_card_fee < 0 then raise exception 'The card fee can''t be below zero.'; end if;
  if v_reason is not null and length(v_reason) > 500 then raise exception 'The reason is too long (500 letters at most).'; end if;

  if v_id is not null then
    select value into v_before from public.kv_store_37f42386 where key = 'jaa_program:' || v_id for update;
    if v_before is null then raise exception 'This program is gone. Refresh the list.'; end if;
    if v_reason is null then raise exception 'Say why you are changing this program.'; end if;
  end if;

  select k.key into v_dup
  from public.kv_store_37f42386 k
  where k.key like 'jaa_program:%'
    and places.gas_card_digits(k.value->>'companyCode') = v_code
    and k.key <> 'jaa_program:' || coalesce(v_id, '')
  limit 1;
  if v_dup is not null then raise exception 'Code % is already used by another program.', v_code; end if;

  if v_before is null then
    if v_mode = 'self_serve' then raise exception 'Self-serve programs are added by the company in Roam Fleet.'; end if;
    v_id := gen_random_uuid()::text;
    v_after := jsonb_build_object(
      'id', v_id,
      'companyCode', v_code,
      'displayName', coalesce(v_name, v_code),
      'mode', v_mode,
      'organizationId', null,
      'cardFeeToFleet', case when p_card_fee is null then null else round(p_card_fee, 2) end,
      'status', v_status,
      'createdAt', v_now,
      'updatedAt', v_now
    );
  else
    -- Cards link to a program by its code: changing the code while companies use it would cut them off.
    if places.gas_card_digits(v_before->>'companyCode') <> v_code
       and places.gas_card_program_companies(v_before->>'companyCode') > 0 then
      raise exception 'Companies use this code, so it can''t change. Add a new program instead.';
    end if;
    if v_mode = 'self_serve' and nullif(v_before->>'organizationId', '') is null then
      raise exception 'Self-serve programs are added by the company in Roam Fleet.';
    end if;
    v_after := v_before || jsonb_build_object(
      'id', v_id,
      'companyCode', v_code,
      'displayName', coalesce(v_name, v_code),
      'mode', v_mode,
      'cardFeeToFleet', case when p_card_fee is null then null else round(p_card_fee, 2) end,
      'status', v_status,
      'updatedAt', v_now
    );
  end if;

  insert into public.kv_store_37f42386 (key, value) values ('jaa_program:' || v_id, v_after)
  on conflict (key) do update set value = excluded.value;

  insert into places.gas_card_program_change (program_id, action, reason, actor, before, after)
  values (v_id, case when v_before is null then 'create' else 'edit' end, v_reason, p_actor, v_before, v_after);

  return places.gas_card_program_view(v_after);
end;
$$;
revoke all on function places.gas_card_program_save(text, text, text, text, numeric, text, uuid, text) from public, anon, authenticated;
grant execute on function places.gas_card_program_save(text, text, text, text, numeric, text, uuid, text) to service_role;

-- 7. Pause or resume. Paused: Roam Fleet refuses new cards on it; cards already on it keep working.
create or replace function places.gas_card_program_set_status(p_id text, p_status text, p_actor uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = places, public
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_before jsonb;
  v_after jsonb;
begin
  if p_status not in ('active', 'paused') then raise exception 'Pick Active or Paused.'; end if;
  if v_reason is null then raise exception 'Say why.'; end if;
  if length(v_reason) > 500 then raise exception 'The reason is too long (500 letters at most).'; end if;
  select value into v_before from public.kv_store_37f42386 where key = 'jaa_program:' || p_id for update;
  if v_before is null then raise exception 'This program is gone. Refresh the list.'; end if;
  v_after := v_before || jsonb_build_object('status', p_status, 'updatedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  update public.kv_store_37f42386 set value = v_after where key = 'jaa_program:' || p_id;
  insert into places.gas_card_program_change (program_id, action, reason, actor, before, after)
  values (p_id, case when p_status = 'paused' then 'pause' else 'resume' end, v_reason, p_actor, v_before, v_after);
  return places.gas_card_program_view(v_after);
end;
$$;
revoke all on function places.gas_card_program_set_status(text, text, uuid, text) from public, anon, authenticated;
grant execute on function places.gas_card_program_set_status(text, text, uuid, text) to service_role;

-- 8. Delete, only when no company holds a card on it.
create or replace function places.gas_card_program_delete(p_id text, p_actor uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = places, public
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_before jsonb;
  v_n int;
begin
  if v_reason is null then raise exception 'Say why.'; end if;
  if length(v_reason) > 500 then raise exception 'The reason is too long (500 letters at most).'; end if;
  select value into v_before from public.kv_store_37f42386 where key = 'jaa_program:' || p_id for update;
  if v_before is null then raise exception 'This program is gone. Refresh the list.'; end if;
  v_n := places.gas_card_program_companies(v_before->>'companyCode');
  if v_n > 0 then
    raise exception '% use this program, so it can''t be deleted. Pause it instead.',
      case when v_n = 1 then '1 company' else v_n || ' companies' end;
  end if;
  delete from public.kv_store_37f42386 where key = 'jaa_program:' || p_id;
  insert into places.gas_card_program_change (program_id, action, reason, actor, before, after)
  values (p_id, 'delete', v_reason, p_actor, v_before, null);
  return jsonb_build_object('deleted', true);
end;
$$;
revoke all on function places.gas_card_program_delete(text, uuid, text) from public, anon, authenticated;
grant execute on function places.gas_card_program_delete(text, uuid, text) to service_role;
