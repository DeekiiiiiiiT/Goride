-- Dominion Fuel revamp S5: Gas-card programs (migration 20261222041226_fuel_s5_gas_card_programs.sql).
-- Run on a test copy: docker exec -i supabase_db_Goride_b psql -U postgres -v ON_ERROR_STOP=1 -q < this file
-- Everything is rolled back.
begin;

-- 1. Grants: only the server (service_role) reaches the functions and the change log.
do $$
declare
  f text;
begin
  foreach f in array array[
    'places.gas_card_program_list()',
    'places.gas_card_program_save(text, text, text, text, numeric, text, uuid, text)',
    'places.gas_card_program_set_status(text, text, uuid, text)',
    'places.gas_card_program_delete(text, uuid, text)',
    'places.gas_card_program_companies(text)'
  ] loop
    if has_function_privilege('anon', f, 'execute') then raise exception 'anon can run %', f; end if;
    if has_function_privilege('authenticated', f, 'execute') then raise exception 'authenticated can run %', f; end if;
    if not has_function_privilege('service_role', f, 'execute') then raise exception 'service_role cannot run %', f; end if;
  end loop;
  if has_table_privilege('authenticated', 'places.gas_card_program_change', 'select') then raise exception 'authenticated reads the change log'; end if;
  if has_table_privilege('anon', 'places.gas_card_program_change', 'select') then raise exception 'anon reads the change log'; end if;
  if not (select relrowsecurity from pg_class where oid = 'places.gas_card_program_change'::regclass) then raise exception 'RLS is off on the change log'; end if;
end $$;

-- 2. Setup: a program on code 777-001 and two companies' cards on it (one retired card at a third company).
delete from public.kv_store_37f42386 where key like 'jaa_program:%' and value->>'companyCode' in ('777001', '777002', '777003');
insert into public.kv_store_37f42386 (key, value) values
  ('jaa_program:chk-used', '{"id":"chk-used","companyCode":"777001","displayName":"Check used","mode":"roam_managed","organizationId":null,"cardFeeToFleet":1500,"createdAt":"2026-12-01T00:00:00.000Z","updatedAt":"2026-12-01T00:00:00.000Z"}'),
  ('jaa_program:chk-self', '{"id":"chk-self","companyCode":"777003","displayName":"Check self","mode":"self_serve","organizationId":"org-chk-self","cardFeeToFleet":null,"createdAt":"2026-12-01T00:00:00.000Z","updatedAt":"2026-12-01T00:00:00.000Z"}');
insert into fleet.fuel_cards (id, organization_id, legacy_kv_id, payload_json) values
  ('chk-card-1', 'org-chk-a', 'chk-card-1', '{"jaaCompanyCode":"777-001","status":"Active"}'),
  ('chk-card-2', 'org-chk-a', 'chk-card-2', '{"jaaCompanyCode":"777001","status":"Active"}'),
  ('chk-card-3', 'org-chk-b', 'chk-card-3', '{"jaaCompanyCode":"777001","status":"Lost"}'),
  ('chk-card-4', 'org-chk-c', 'chk-card-4', '{"jaaCompanyCode":"777001","status":"Retired"}');

-- 3. The list: count of companies only, status defaults to active, never an organization id.
do $$
declare
  v jsonb;
begin
  select e into v from jsonb_array_elements(places.gas_card_program_list()) e where e->>'id' = 'chk-used';
  if v is null then raise exception 'program missing from the list'; end if;
  if (v->>'companies')::int <> 2 then raise exception 'expected 2 companies, got %', v->>'companies'; end if;
  if v->>'status' <> 'active' then raise exception 'expected active, got %', v->>'status'; end if;
  if (v->>'card_fee')::numeric <> 1500 then raise exception 'card fee wrong: %', v->>'card_fee'; end if;
  if places.gas_card_program_list()::text ~* 'organi[sz]ation|org-chk' then raise exception 'the list carries an organization id'; end if;
end $$;

-- 4. Save: add, duplicate code refused, new self-serve refused, reason needed for an edit, code locked while used.
do $$
declare
  v jsonb;
  v_id text;
  ok boolean;
begin
  v := places.gas_card_program_save(null, '777-002', 'Check new', 'roam_managed', 99.999, 'active', null, null);
  v_id := v->>'id';
  if v->>'code' <> '777002' or (v->>'card_fee')::numeric <> 100.00 or (v->>'companies')::int <> 0 then raise exception 'add wrong: %', v; end if;
  if not exists (select 1 from places.gas_card_program_change where program_id = v_id and action = 'create') then raise exception 'add not logged'; end if;

  ok := false;
  begin perform places.gas_card_program_save(null, '777001', 'Dup', 'roam_managed', null, 'active', null, null);
  exception when others then ok := sqlerrm like 'Code 777001 is already used%'; end;
  if not ok then raise exception 'duplicate code was not refused'; end if;

  ok := false;
  begin perform places.gas_card_program_save(null, '777999', 'Self', 'self_serve', null, 'active', null, null);
  exception when others then ok := sqlerrm = 'Self-serve programs are added by the company in Roam Fleet.'; end;
  if not ok then raise exception 'a new self-serve program was not refused'; end if;

  ok := false;
  begin perform places.gas_card_program_save(v_id, '777002', 'Renamed', 'roam_managed', null, 'active', null, '  ');
  exception when others then ok := sqlerrm like 'Say why%'; end;
  if not ok then raise exception 'an edit without a reason was not refused'; end if;

  ok := false;
  begin perform places.gas_card_program_save('chk-used', '777555', 'Check used', 'roam_managed', null, 'active', null, 'new code');
  exception when others then ok := sqlerrm like 'Companies use this code%'; end;
  if not ok then raise exception 'changing a used code was not refused'; end if;

  v := places.gas_card_program_save('chk-self', '777003', 'Check self 2', 'self_serve', 10, 'active', null, 'rename');
  if v->>'name' <> 'Check self 2' then raise exception 'self-serve edit failed: %', v; end if;
  if (select value->>'organizationId' from public.kv_store_37f42386 where key = 'jaa_program:chk-self') <> 'org-chk-self' then
    raise exception 'an edit lost the self-serve company';
  end if;
end $$;

-- 5. Pause / resume: reason needed, logged, the stored status is what Fleet reads.
do $$
declare
  ok boolean := false;
begin
  begin perform places.gas_card_program_set_status('chk-used', 'paused', null, '');
  exception when others then ok := sqlerrm = 'Say why.'; end;
  if not ok then raise exception 'pause without a reason was not refused'; end if;
  perform places.gas_card_program_set_status('chk-used', 'paused', null, 'Contract ended');
  if (select value->>'status' from public.kv_store_37f42386 where key = 'jaa_program:chk-used') <> 'paused' then raise exception 'not paused'; end if;
  if not exists (select 1 from places.gas_card_program_change where program_id = 'chk-used' and action = 'pause' and reason = 'Contract ended') then
    raise exception 'pause not logged';
  end if;
end $$;

-- 6. Delete: refused while companies use it; allowed once none do.
do $$
declare
  ok boolean := false;
begin
  begin perform places.gas_card_program_delete('chk-used', null, 'tidy');
  exception when others then ok := sqlerrm = '2 companies use this program, so it can''t be deleted. Pause it instead.'; end;
  if not ok then raise exception 'delete of a used program was not refused'; end if;
  if not exists (select 1 from public.kv_store_37f42386 where key = 'jaa_program:chk-used') then raise exception 'a used program was deleted'; end if;

  delete from fleet.fuel_cards where id in ('chk-card-1', 'chk-card-2', 'chk-card-3');
  perform places.gas_card_program_delete('chk-used', null, 'tidy');
  if exists (select 1 from public.kv_store_37f42386 where key = 'jaa_program:chk-used') then raise exception 'delete did nothing'; end if;
  if not exists (select 1 from places.gas_card_program_change where program_id = 'chk-used' and action = 'delete' and after is null) then
    raise exception 'delete not logged';
  end if;
end $$;

select 'fuel_gas_card_programs_checks: all passed' as result;
rollback;
