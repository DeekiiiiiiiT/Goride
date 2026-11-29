-- PASTE INTO THE SUPABASE SQL EDITOR (project csfllzzastacofsvcdsc), all at once. 29 Nov 2026. No deploy needed.
-- Locks two helper functions away from app users (the repo's security check found them).

-- Lock two small helper functions away from signed-out and signed-in callers (repo check R4-01, 29 Nov 2026).
--
-- Both are only ever called from inside other database functions that run with full rights (the schedule-rule
-- overlap guard and the "verified" report), never by an app. mm_needed_spec_keys still had the default PUBLIC
-- execute; maintenance_rules_share_a_car had execute for authenticated. The service role keeps execute.

REVOKE ALL ON FUNCTION public.mm_needed_spec_keys() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_needed_spec_keys() TO service_role;

REVOKE ALL ON FUNCTION public.maintenance_rules_share_a_car(text, uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maintenance_rules_share_a_car(text, uuid, text, uuid, uuid) TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261129030923', 'mm_lock_two_helper_functions') ON CONFLICT (version) DO NOTHING;
