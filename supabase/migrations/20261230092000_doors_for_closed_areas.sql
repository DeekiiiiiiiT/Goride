-- Server-only ways in to areas the API is closed to on live (fleet, private, storage). Code that named those areas
-- got an error there: the master-data change log was never written (and saving a part symptom or nickname said it
-- failed after it had saved), and toll plaza figures always read "no traffic yet".

CREATE OR REPLACE VIEW public.fleet_master_change_log WITH (security_invoker = true) AS
  SELECT id, dataset, record_id, action, before_json, after_json, created_at, actor, reason
  FROM fleet.master_change_log;
COMMENT ON VIEW public.fleet_master_change_log IS 'Server only: what changed in the master data, who changed it and why.';
REVOKE ALL ON public.fleet_master_change_log FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.fleet_master_change_log TO service_role;

CREATE OR REPLACE VIEW public.fleet_toll_plaza_stats WITH (security_invoker = true) AS
  SELECT organization_id, plaza_id, total_transactions, total_spend, avg_amount, last_transaction_date, last_updated
  FROM fleet.v_toll_plaza_stats;
COMMENT ON VIEW public.fleet_toll_plaza_stats IS 'Server only: what each company paid at each toll plaza.';
REVOKE ALL ON public.fleet_toll_plaza_stats FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.fleet_toll_plaza_stats TO service_role;

-- The heaviest statements at the last hourly look (Week Calculator screen, "what is using the disk").
CREATE OR REPLACE FUNCTION public.io_last_top_statements() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$ SELECT s.top_statements FROM private.io_snapshots s ORDER BY s.captured_at DESC LIMIT 1 $$;
REVOKE ALL ON FUNCTION public.io_last_top_statements() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.io_last_top_statements() TO service_role;

-- How much file storage is in use (Supabase usage screen). Added up here: the app only needs the total.
CREATE OR REPLACE FUNCTION public.storage_bytes_used() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$ SELECT coalesce(sum((o.metadata->>'size')::bigint), 0)::bigint FROM storage.objects o WHERE o.metadata->>'size' ~ '^[0-9]+$' $$;
REVOKE ALL ON FUNCTION public.storage_bytes_used() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storage_bytes_used() TO service_role;
