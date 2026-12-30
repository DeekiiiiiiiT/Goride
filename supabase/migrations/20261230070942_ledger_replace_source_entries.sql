-- Rewrites the money rows of a trip (or another source) in one step: the old rows go and the new
-- ones come together, or nothing changes. Before, a failure in between left a saved trip with no money.
create or replace function public.ledger_replace_source_entries(
  p_reference_type text,
  p_reference_ids text[],
  p_entries jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'ledger', 'public', 'pg_catalog'
as $function$
declare
  v_ref text;
  v_entry jsonb;
  v_result jsonb;
  v_deleted integer := 0;
  v_inserted integer := 0;
  v_skipped integer := 0;
begin
  if coalesce(btrim(p_reference_type), '') = '' or coalesce(cardinality(p_reference_ids), 0) = 0 then
    raise exception 'ledger_replace_source_entries requires a source';
  end if;
  if cardinality(p_reference_ids) > 500 then
    raise exception 'ledger_replace_source_entries takes at most 500 sources';
  end if;
  if jsonb_typeof(coalesce(p_entries, '[]'::jsonb)) <> 'array' then
    raise exception 'ledger_replace_source_entries requires a list of entries';
  end if;

  -- Two saves of the same trip at once wait for each other, always in the same order.
  for v_ref in select distinct r from unnest(p_reference_ids) r where r is not null order by r loop
    perform pg_advisory_xact_lock(hashtextextended(p_reference_type || ':' || v_ref, 0));
  end loop;

  v_result := public.ledger_delete_entries(
    p_reference_type => p_reference_type,
    p_reference_ids => p_reference_ids,
    p_source_system => 'kv_ledger_event'
  );
  v_deleted := coalesce((v_result ->> 'deleted')::integer, 0);

  for v_entry in select value from jsonb_array_elements(coalesce(p_entries, '[]'::jsonb)) loop
    if v_entry ->> 'p_reference_type' is distinct from p_reference_type
      or not coalesce((v_entry ->> 'p_reference_id') = any (p_reference_ids), false) then
      raise exception 'ledger_replace_source_entries: an entry belongs to another source';
    end if;
    v_result := ledger.post_entry(
      p_idempotency_key => v_entry ->> 'p_idempotency_key',
      p_entry_type => v_entry ->> 'p_entry_type',
      p_debit_account_key => v_entry ->> 'p_debit_account_key',
      p_credit_account_key => v_entry ->> 'p_credit_account_key',
      p_amount_minor => (v_entry ->> 'p_amount_minor')::bigint,
      p_currency => coalesce(v_entry ->> 'p_currency', 'JMD'),
      p_organization_id => (v_entry ->> 'p_organization_id')::uuid,
      p_product => coalesce(v_entry ->> 'p_product', 'roam_fleet'),
      p_effective_at => (v_entry ->> 'p_effective_at')::timestamptz,
      p_reference_type => p_reference_type,
      p_reference_id => v_entry ->> 'p_reference_id',
      p_metadata => coalesce(v_entry -> 'p_metadata', '{}'::jsonb),
      p_source_system => v_entry ->> 'p_source_system',
      p_source_id => v_entry ->> 'p_source_id',
      p_source_idempotency_key => v_entry ->> 'p_source_idempotency_key'
    );
    if coalesce((v_result ->> 'conflict')::boolean, false) then
      raise exception 'ledger_replace_source_entries: % is already booked differently', v_entry ->> 'p_idempotency_key';
    elsif coalesce((v_result ->> 'inserted')::boolean, false) then
      v_inserted := v_inserted + 1;
    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;

  return jsonb_build_object('deleted', v_deleted, 'inserted', v_inserted, 'skipped', v_skipped);
end;
$function$;

revoke all on function public.ledger_replace_source_entries(text, text[], jsonb) from public, anon, authenticated;
grant execute on function public.ledger_replace_source_entries(text, text[], jsonb) to service_role;

notify pgrst, 'reload schema';
