-- InDrive Wallet "View transactions": the ledger list (ledger.page) also returns the bonus part of each
-- InDrive trip fee (bonusFee, feePaidFrom), so each trip shows what came off the bonus balance.
-- Same narrow meta as before plus two keys; no new reads.
create or replace function ledger._entry_page_meta(p_metadata jsonb)
 returns jsonb
 language sql
 immutable
as $function$
  select jsonb_build_object(
    'reversal', case when ledger._entry_is_reversal(p_metadata) then true else null end,
    'grossAmount', nullif(p_metadata->>'grossAmount', ''),
    'periodStart', nullif(p_metadata->>'periodStart', ''),
    'periodEnd', nullif(p_metadata->>'periodEnd', ''),
    'paymentMethod', nullif(p_metadata->>'paymentMethod', ''),
    'category', nullif(p_metadata->>'category', ''),
    'bankRole', nullif(p_metadata->>'bankRole', ''),
    'recipient', nullif(p_metadata->>'recipient', ''),
    'source', nullif(p_metadata->>'source', ''),
    'organizationUuid', nullif(p_metadata->>'organizationUuid', ''),
    'weekKey', nullif(p_metadata->>'weekKey', ''),
    'bonusFee', nullif(p_metadata->>'bonusFee', ''),
    'feePaidFrom', nullif(p_metadata->>'feePaidFrom', '')
  );
$function$;
