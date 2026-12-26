-- The week reconciliation functions are for the server only.
--
-- 22 functions in schema recon still had PostgreSQL's default permission (everyone may run them),
-- among them the ones that queue a week calculation (enqueue_unit, touch_driver_week,
-- touch_vehicle_week). No app calls any recon function as a signed-in user: the server uses the
-- service role, and triggers and the public.recon_* wrappers run as the owner. So none stays open.
--
-- Covers every function in the schema, so it gives the same result in any order with other
-- migrations that replace one (CREATE OR REPLACE keeps permissions). A NEW function still starts
-- open: revoke it in its own migration. supabase/tests/recon_functions_server_only_checks.sql fails if one is missed.
-- Signed-in users keep reading their own company's recon tables; only functions change here.

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA recon FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA recon TO service_role;

-- The public wrappers around the same queue. Already locked on live (no change there); a database
-- built from these files had them open, because Supabase's local default opens every public function.
REVOKE EXECUTE ON FUNCTION
  public.recon_enqueue_unit(text, text, date, text, text, text),
  public.recon_mark_week_pending(text, date, text),
  public.recon_enqueue_week_desk(text, text, date),
  public.recon_enqueue_week_desk(text, text, date, integer),
  public.recon_read_recompute_batch(integer, integer),
  public.recon_archive_recompute(bigint),
  public.recon_queue_health(),
  public.recon_worker_status()
FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
