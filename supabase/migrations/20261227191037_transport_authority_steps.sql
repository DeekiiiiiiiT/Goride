-- The Transport Authority check, in small steps: a run reads (the pages, or one notice) or compares, never both.
-- The live server gives one call 2 seconds of work, and the big notice plus the comparing took more.
-- Undo: put ta_home and invoke_plug_ta_check back from 20261227175652 and drop places.ta_uncompared.

-- Something was read, or a run was cut off, after the last comparing. Only a comparing run writes counts.new.
create function places.ta_uncompared() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from places.ta_run where ended_at is null and until <= now())
    or coalesce((select not counts ? 'new' from places.ta_run where ended_at is not null order by started_at desc limit 1), false);
$$;
revoke all on function places.ta_uncompared() from public, anon, authenticated;
grant execute on function places.ta_uncompared() to service_role;
create or replace function places.ta_home() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', (select ta_check_on from explorer.app_setting), 'running', exists (select 1 from places.ta_run where ended_at is null and until > now()),
    'good_at', (select min(s.seen_at) from places.ta_source s where s.what <> 'notice'), 'never', exists (select 1 from places.ta_source where what <> 'notice' and seen_at is null), 'failing', (select min(failing_since) from places.ta_source where listed),
    'error', (select last_error from places.ta_source where listed and last_error is not null order by what = 'notice', next_at limit 1), 'more', exists (select 1 from places.ta_source where listed and next_at <= now()) or places.ta_uncompared(),
    'prices', (select count(*) from places.ta_part('prices', null, null)), 'routes', (select count(*) from places.ta_part('routes', null, null)), 'later', (select count(*) from places.ta_part('later', null, null)),
    'look', (select count(*) from places.ta_part('look', null, null) where kind <> 'place'), 'places', (select count(*) from places.ta_part('look', null, null) where kind = 'place'),
    'areas', (select coalesce(jsonb_agg(distinct area order by area), '[]'::jsonb) from places.ta_item where state = 'waiting' and area is not null),
    'notices', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'day', day, 'state', state, 'rows', rows, 'read_at', read_at) order by day desc nulls last, title), '[]'::jsonb) from places.ta_source where what = 'notice' and listed));
$$;
create or replace function private.invoke_plug_ta_check() returns void language plpgsql security definer set search_path = '' as $$
declare secret text;
begin
  perform places.ta_begin();
  if not (select ta_check_on from explorer.app_setting) or not (places.ta_uncompared() or exists (select 1 from places.ta_source where listed and next_at <= now())) or exists (select 1 from places.ta_run where ended_at is null and until > now()) then return; end if;
  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then raise exception 'fleet_cron_secret missing'; end if;
  perform net.http_post(url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/explorer/jobs/ta-check', headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', secret), body := '{}'::jsonb, timeout_milliseconds := 140000);
end $$;
notify pgrst, 'reload schema';
