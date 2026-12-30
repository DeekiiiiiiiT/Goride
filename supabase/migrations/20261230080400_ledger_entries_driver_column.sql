-- The closed-week guard asks which driver a money row belongs to. The driver on the row itself is the truth;
-- the copy in its notes is often another id for the same person, or empty.
create or replace view public.ledger_entries with (security_invoker = true) as
select id, organization_id, idempotency_key, entry_type, product, debit_account_id, credit_account_id, amount_minor, currency,
       request_hash, effective_at, reference_type, reference_id, metadata, created_by_user_id, created_at,
       driver_id
  from ledger.entries;
