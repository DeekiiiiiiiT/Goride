-- The server reads each company's "due soon" distance and days through this view, which never carried them,
-- so every company silently got the defaults (1,000 km, 14 days).
create or replace view public.fleet_organization_settings with (security_invoker = true) as
select id, organization_id, legacy_kv_id, payload_json, created_at, updated_at, maintenance_discount_enabled,
       due_soon_km, due_soon_days
  from fleet.organization_settings;
