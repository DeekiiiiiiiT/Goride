-- Roam Plug server safety: atomic hourly limits, changed prices checked again, its own AI money, paper reminders told
-- only once they are sent, and photos that still have to be deleted. Server only.

-- 1. The hourly limit: counted and checked in one step, so two calls at once can't both be the last one. False: too many.
create function explorer.hit_limit(p_user uuid, p_action text, p_max integer) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p_max, 0) < 1 then return false; end if;
  insert into explorer.write_window as w (user_id, action, window_start, hits) values (p_user, p_action, date_trunc('hour', now()), 1)
  on conflict (user_id, action, window_start) do update set hits = w.hits + 1 where w.hits < p_max;
  return found;
end $$;

-- 2. Putting a fill right. A price staff approved is checked again when the price itself changes; until then it stops counting,
-- and the engine goes back to the last price that did. Nothing changed: the approval stays.
create or replace function explorer.change_fuel(p_user uuid, p_id uuid, p_litres numeric, p_amount numeric, p_odometer numeric) returns text
language plpgsql security definer set search_path = '' as $$
declare r places.plug_price_report; v_new numeric := round(p_amount / p_litres, 4);
begin
  update explorer.fuel_log f set litres = p_litres, amount = p_amount, price_per_litre = p_amount / p_litres, odometer = p_odometer
  where f.id = p_id and f.user_id = p_user and exists (select 1 from explorer.user_vehicle v where v.id = f.vehicle_id and v.removed_at is null);
  if not found then return 'missing'; end if;
  update explorer.odometer_reading set reading = p_odometer where reference_id = p_id and user_id = p_user and source = 'fuel';
  select * into r from places.plug_price_report where fuel_log_id = p_id for update;
  if r.id is null or (r.litres = p_litres and r.amount = p_amount) then return 'ok'; end if;
  -- The number staff put in instead of the person's was for the old one. The same number typed now is what they approved.
  if v_new is distinct from r.price_per_litre and v_new is distinct from round(places.effective_report_price('plug', r.id, r.price_per_litre), 4) then
    update places.price_report_check set status = 'review', detail = detail - 'corrected', reviewed_by = null, reviewed_at = null, review_note = null, checked_at = now()
    where source = 'plug' and report_id = r.id and status = 'approved';
  end if;
  -- Its trigger checks it and works out the public price again.
  update places.plug_price_report set litres = p_litres, amount = p_amount where id = r.id;
  return 'ok';
end $$;

-- 3. Paper reminders: listed first, sent, then marked. `once` keeps one alert to one row, so a run that starts again never tells twice.
alter table explorer.notification add column once text check (length(once) <= 200), add column pushed_at timestamptz;
create unique index notification_once on explorer.notification (user_id, once) where once is not null;
comment on column explorer.notification.once is 'What this alert is about, when it may be told only once. Empty for the rest.';
comment on column explorer.notification.pushed_at is 'When the phone took it. Only kept for alerts told once.';

-- papers_to_tell (marks as it lists) stays until no server calls it.
create function explorer.papers_due(p_today date) returns table (id uuid, user_id uuid, kind text, label text, due_on date, day integer)
language sql stable security definer set search_path = '' as $$
  select r.id, r.user_id, r.kind, r.label, r.due_on, n.day from explorer.reminder r
  cross join lateral (select min(d) as day from unnest(r.remind_days) d where r.due_on - d <= p_today) n
  where r.kind <> 'service' and r.due_on between p_today - 7 and p_today + 90 and n.day is not null and (r.told_day is null or n.day < r.told_day)
  order by r.due_on, r.id
$$;
-- Not when the date was changed while it was being sent.
create function explorer.mark_paper_told(p_id uuid, p_due_on date, p_day integer) returns void
language sql security definer set search_path = '' as $$
  update explorer.reminder set told_day = p_day, notified_at = now() where id = p_id and due_on = p_due_on and (told_day is null or p_day < told_day)
$$;

-- 4. Roam Plug's own AI money. '<day>:customer' is Roam Fleet and Roam Driver only from now on; Plug has '<day>:plug' and '<month>:plug'.
alter table explorer.app_setting
  add column ai_usd_a_day numeric(10, 2) not null default 2 check (ai_usd_a_day >= 0),
  add column ai_usd_a_month numeric(10, 2) not null default 15 check (ai_usd_a_month >= 0);
comment on column explorer.app_setting.ai_usd_a_day is 'What reading photos for Roam Plug may cost in a day, every AI service together. 0 turns it off.';
comment on column explorer.app_setting.ai_usd_a_month is 'The same for a month.';

create or replace function public.log_api_usage(
  p_provider text, p_service text, p_route text, p_model text, p_status text, p_http_status int, p_latency_ms int,
  p_input_tokens int, p_output_tokens int, p_images int, p_requests int, p_cost_usd numeric,
  p_error_code text, p_error_message text, p_user_id text, p_org_id text, p_occurred_at timestamptz, p_for text default null
) returns void language plpgsql security definer set search_path to '' as $$
declare
  v_at timestamptz := coalesce(p_occurred_at, now());
  v_day text := to_char(v_at at time zone 'UTC', 'YYYY-MM-DD');
  v_month text := to_char(v_at at time zone 'UTC', 'YYYY-MM');
  v_local_month text := to_char(v_at at time zone 'America/Jamaica', 'YYYY-MM');
  v_err int := case when p_status = 'error' then 1 else 0 end;
  v_cost numeric := coalesce(p_cost_usd, 0);
  v_period text;
begin
  insert into private.api_usage_events (
    occurred_at, provider, service, route, model, status, http_status, latency_ms,
    input_tokens, output_tokens, images, requests, cost_usd, error_code, error_message, user_id, org_id
  ) values (
    v_at, p_provider, p_service, p_route, p_model, coalesce(p_status, 'success'), p_http_status, p_latency_ms,
    p_input_tokens, p_output_tokens, p_images, p_requests, v_cost, p_error_code, left(p_error_message, 500),
    p_user_id, p_org_id
  );
  foreach v_period in array array[v_day, v_month] || case p_for
    when 'fleet' then array[v_day || ':customer']
    when 'plug' then array[v_day || ':plug', v_month || ':plug']
    when 'roam' then array[v_day || ':roam']
    else array[]::text[] end
  loop
    insert into private.api_usage_totals as t (provider, period, calls, errors, cost_usd, input_tokens, output_tokens, images, requests, updated_at)
    values (p_provider, v_period, 1, v_err, v_cost, coalesce(p_input_tokens, 0), coalesce(p_output_tokens, 0), coalesce(p_images, 0), coalesce(p_requests, 0), now())
    on conflict (provider, period) do update set
      calls = t.calls + 1, errors = t.errors + excluded.errors, cost_usd = t.cost_usd + excluded.cost_usd,
      input_tokens = t.input_tokens + excluded.input_tokens, output_tokens = t.output_tokens + excluded.output_tokens,
      images = t.images + excluded.images, requests = t.requests + excluded.requests, updated_at = now();
  end loop;
  if v_cost > 0 and p_for in ('fleet', 'plug') then
    -- Company first, then person: the same order take_ai_read locks them in.
    if p_for = 'fleet' and nullif(btrim(p_org_id), '') is not null then
      insert into private.ai_allowance_use as u (kind, subject_id, period, cost_usd) values ('company', btrim(p_org_id), v_local_month, v_cost)
      on conflict (kind, subject_id, period) do update set cost_usd = u.cost_usd + excluded.cost_usd;
    end if;
    if nullif(btrim(p_user_id), '') is not null then
      insert into private.ai_allowance_use as u (kind, subject_id, period, cost_usd)
      values (case p_for when 'plug' then 'plug' else 'person' end, btrim(p_user_id), v_local_month, v_cost)
      on conflict (kind, subject_id, period) do update set cost_usd = u.cost_usd + excluded.cost_usd;
    end if;
  end if;
end $$;

-- True: Roam Plug may still pay for a photo to be read today.
create function explorer.photo_reading_open() returns boolean
language sql stable security definer set search_path = '' as $$
  select s.ai_usd_a_day > coalesce((select sum(t.cost_usd) from private.api_usage_totals t where t.period = to_char(now() at time zone 'UTC', 'YYYY-MM-DD') || ':plug'), 0)
     and s.ai_usd_a_month > coalesce((select sum(t.cost_usd) from private.api_usage_totals t where t.period = to_char(now() at time zone 'UTC', 'YYYY-MM') || ':plug'), 0)
  from explorer.app_setting s
$$;

-- 5. Photos of deleted accounts that are not gone from storage yet. Only where the file is: never whose it was in words.
create table explorer.file_to_delete (
  path text primary key check (length(path) between 1 and 500),
  tries integer not null default 0,
  last_error text check (length(last_error) <= 200),
  created_at timestamptz not null default now(),
  tried_at timestamptz
);
create index file_to_delete_next on explorer.file_to_delete (tried_at nulls first, created_at);
comment on table explorer.file_to_delete is 'Private files (roam-private) that must go. evidence-cleanup tries them again each night and removes the row when the file is gone.';

-- Which of these stored photos belong to nobody any more: the account is gone, and no row points to them.
create function explorer.photos_of_nobody(p_paths text[]) returns table (path text)
language sql stable security definer set search_path = '' as $$
  select p from unnest(p_paths) p
  where p ~ '^explorer/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
    and not exists (select 1 from explorer.profile f where f.user_id = split_part(p, '/', 2)::uuid)
    and not exists (select 1 from auth.users u where u.id = split_part(p, '/', 2)::uuid and u.deleted_at is null)
    and not exists (select 1 from explorer.service_log s where s.receipt_path = p)
    and not exists (select 1 from places.place_evidence e where e.photo_path = p)
$$;

-- 6. Closed to everyone but the server.
do $$
declare f regprocedure;
begin
  alter table explorer.file_to_delete enable row level security;
  revoke all on explorer.file_to_delete from public, anon, authenticated;
  grant select, insert, update, delete on explorer.file_to_delete to service_role;
  foreach f in array array['explorer.hit_limit(uuid, text, integer)', 'explorer.change_fuel(uuid, uuid, numeric, numeric, numeric)', 'explorer.papers_due(date)', 'explorer.mark_paper_told(uuid, date, integer)',
    'explorer.photo_reading_open()', 'explorer.photos_of_nobody(text[])',
    'public.log_api_usage(text, text, text, text, text, integer, integer, integer, integer, integer, integer, numeric, text, text, text, text, timestamptz, text)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
