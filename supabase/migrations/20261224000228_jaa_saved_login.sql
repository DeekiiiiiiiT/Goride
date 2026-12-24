-- JAA prices by themselves: a saved JAA login, a button, a schedule and what to leave out (docs/plans/dominion-jaa.md §17).
-- The database signs in to JAA itself. JAA's web server only speaks an older kind of TLS that edge functions refuse, and
-- this way the password never leaves the vault for anywhere but JAA. Nothing here writes to a Roam station or price.

create extension if not exists http with schema extensions;

-- 1. Settings and runs ----------------------------------------------------------------------------
create table places.jaa_pull (
  id boolean primary key default true check (id),
  username text,
  -- The password itself is only in Supabase Vault.
  secret_id uuid,
  login_state text not null default 'none' check (login_state in ('none', 'unchecked', 'ok', 'refused')),
  login_by text,
  login_at timestamptz,
  schedule_on boolean not null default false,
  -- 0 is Sunday; Jamaica time.
  days smallint[] not null default '{0,1,2,3,4,5,6}' check (cardinality(days) between 1 and 7 and days <@ '{0,1,2,3,4,5,6}'::smallint[]),
  at_time time not null default '07:00',
  -- What to leave out, in JAA's own words, so anything new from JAA is brought in.
  skip_fuels text[] not null default '{}',
  skip_parishes text[] not null default '{}',
  skip_companies text[] not null default '{}',
  tell_failed boolean not null default true,
  updated_by text,
  updated_at timestamptz not null default now(),
  check ((login_state = 'none') = (secret_id is null))
);
insert into places.jaa_pull default values;

create table places.jaa_pull_run (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  -- 'schedule' or the staff member who pressed the button.
  started_by text not null,
  outcome text not null default 'running' check (outcome in ('running', 'saved', 'same', 'held', 'dropped', 'failed')),
  message text,
  result jsonb,
  -- Only while a file is held for someone to look at.
  held_rows jsonb,
  check (held_rows is null or outcome = 'held')
);
create unique index jaa_pull_run_one_running on places.jaa_pull_run ((true)) where outcome = 'running';
create index jaa_pull_run_started on places.jaa_pull_run (started_at desc);

alter table places.jaa_pull enable row level security;
alter table places.jaa_pull_run enable row level security;
revoke all on table places.jaa_pull, places.jaa_pull_run from public, anon, authenticated, service_role;

-- 2. Talking to JAA -------------------------------------------------------------------------------
-- The only address the password is ever sent to. Never a setting. The test copy replaces this function with a pretend JAA.
create function private.jaa_origin()
returns text language sql immutable set search_path to '' as $$ select 'https://www.advancefleetcard.com'::text $$;

-- Cookies JAA has set so far, newest value first; an emptied cookie is dropped.
create function private.jaa_cookies(p_jar jsonb, p_headers extensions.http_header[])
returns jsonb
language plpgsql immutable set search_path to ''
as $$
declare
  h extensions.http_header;
  m text[];
begin
  foreach h in array coalesce(p_headers, '{}') loop
    if lower(h.field) <> 'set-cookie' then continue; end if;
    m := regexp_match(h.value, '^\s*([^=;\s]+)=([^;]*)');
    if m is null then continue; end if;
    if btrim(m[2]) = '' then p_jar := p_jar - m[1]; else p_jar := p_jar || jsonb_build_object(m[1], m[2]); end if;
  end loop;
  return p_jar;
end;
$$;

create function private.jaa_ask(p_method text, p_path text, p_jar jsonb, p_form text default null)
returns extensions.http_response
language plpgsql security definer set search_path to ''
as $$
declare
  v_cookie text := (select string_agg(key || '=' || value, '; ') from jsonb_each_text(p_jar));
begin
  return extensions.http((p_method, private.jaa_origin() || p_path,
    case when v_cookie is null then null else array[extensions.http_header('Cookie', v_cookie)] end,
    case when p_form is null then null else 'application/x-www-form-urlencoded' end, p_form)::extensions.http_request);
end;
$$;

-- One hidden or visible field of JAA's form: "name" gives the field's name, "value" its value.
create function private.jaa_field(p_html text, p_name text, p_attr text)
returns text language sql immutable set search_path to ''
as $$
  select (regexp_match(t.tag[1], '\s' || p_attr || '\s*=\s*"([^"]*)"', 'i'))[1]
  from regexp_matches(p_html, '<input[^>]*>', 'gi') t(tag)
  where (regexp_match(t.tag[1], '\sname\s*=\s*"([^"]*)"', 'i'))[1] ~ (p_name || '$')
  limit 1
$$;

-- Signs in and reads the Fuel Prices report. One try with the password, never more: a wrong one must not lock the account.
create function places.jaa_fetch_report(p_run uuid)
returns jsonb
language plpgsql security definer
set search_path to ''
set statement_timeout to '110s'
as $$
declare
  v_pull places.jaa_pull;
  v_password text;
  v_jar jsonb := '{}';
  v_page extensions.http_response;
  v_user text;
  v_pass text;
  v_button text;
  v_link text;
  c_sign_in constant text := '<input[^>]*type\s*=\s*["'']?password';
begin
  if not exists (select 1 from places.jaa_pull_run where id = p_run and outcome = 'running') then
    raise exception 'This pull has already ended.';
  end if;
  select * into v_pull from places.jaa_pull;
  select s.decrypted_secret into v_password from vault.decrypted_secrets s where s.id = v_pull.secret_id;
  if v_password is null then raise exception 'Save the JAA login first.'; end if;

  begin
    perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS', '10000');
    perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '45000');
    perform extensions.http_set_curlopt('CURLOPT_USERAGENT', 'RoamDominion');

    v_page := private.jaa_ask('GET', '/login.aspx', v_jar);
    if v_page.status <> 200 then return jsonb_build_object('reason', 'site_down'); end if;
    v_jar := private.jaa_cookies(v_jar, v_page.headers);
    v_user := private.jaa_field(v_page.content, '\$UserName', 'name');
    v_pass := private.jaa_field(v_page.content, '\$Password', 'name');
    v_button := private.jaa_field(v_page.content, '\$LoginButton', 'name');
    if v_user is null or v_pass is null or v_button is null then return jsonb_build_object('reason', 'changed'); end if;

    v_page := private.jaa_ask('POST', '/login.aspx', v_jar, extensions.urlencode(jsonb_strip_nulls(jsonb_build_object(
      '__VIEWSTATE', private.jaa_field(v_page.content, '__VIEWSTATE', 'value'),
      '__VIEWSTATEGENERATOR', private.jaa_field(v_page.content, '__VIEWSTATEGENERATOR', 'value'),
      '__EVENTVALIDATION', private.jaa_field(v_page.content, '__EVENTVALIDATION', 'value'),
      v_user, v_pull.username, v_pass, v_password,
      v_button, coalesce(private.jaa_field(v_page.content, '\$LoginButton', 'value'), 'Log In')))));
    v_password := null;
    if v_page.status >= 500 then return jsonb_build_object('reason', 'site_down'); end if;
    v_jar := private.jaa_cookies(v_jar, v_page.headers);

    v_page := private.jaa_ask('GET', '/reports/myreports.aspx?report=Fuel%20Prices', v_jar);
    if v_page.status <> 200 then return jsonb_build_object('reason', 'site_down'); end if;
    if v_page.content ~* c_sign_in then
      -- Still asked to sign in after the password was sent: stop here, whatever cookies came back, so it's never tried again.
      -- A login saved while this ran hasn't been tried, so it isn't touched.
      update places.jaa_pull set login_state = 'refused' where id and login_at is not distinct from v_pull.login_at;
      if not found then return jsonb_build_object('reason', 'new_login'); end if;
      perform private.jaa_schedule();
      return jsonb_build_object('reason', 'refused');
    end if;
    if v_pull.login_state <> 'ok' then update places.jaa_pull set login_state = 'ok' where id and login_at is not distinct from v_pull.login_at; end if;
    v_jar := private.jaa_cookies(v_jar, v_page.headers);

    -- The report's own CSV link: only Fuel Prices, only on JAA's site.
    v_link := (regexp_match(v_page.content, '"ExportUrlBase"\s*:\s*("(?:[^"\\]|\\.)*")'))[1];
    v_link := (v_link::jsonb) #>> '{}';
    if v_link is null or v_link !~* '^/Reserved\.ReportViewerWebControl\.axd\?' or v_link !~ '[?&]OpType=Export(&|$)'
      or v_link !~ '[?&]FileName=Fuel(\+|%20)Prices(&|$)' or v_link !~ '[?&]Format=$' or v_link ~ '[\s<>"]' then
      return jsonb_build_object('reason', 'changed');
    end if;
    v_page := private.jaa_ask('GET', v_link || 'CSV', v_jar);
    if v_page.status <> 200 then return jsonb_build_object('reason', 'site_down'); end if;
    if v_page.content ~* '^\s*<' or length(v_page.content) > 2000000 then return jsonb_build_object('reason', 'changed'); end if;
    return jsonb_build_object('csv', v_page.content);
  exception
    when query_canceled then raise;
    when others then
      -- Only the kind of problem: the message could hold what was sent.
      raise log 'jaa_fetch_report: %', sqlstate;
      return jsonb_build_object('reason', 'site_down');
  end;
end;
$$;

-- 3. A pull from start to end ---------------------------------------------------------------------
create function places.jaa_pull_start(p_actor text)
returns uuid
language plpgsql security definer set search_path to 'places', 'public'
as $$
declare
  v_state text;
  v_run uuid;
begin
  perform pg_advisory_xact_lock(hashtext('places.jaa_pull_start'));
  select login_state into v_state from places.jaa_pull;
  if v_state = 'none' then raise exception 'Save the JAA login first.'; end if;
  if v_state = 'refused' then raise exception 'JAA didn''t accept the saved login. Save it again in JAA settings.'; end if;
  update places.jaa_pull_run set outcome = 'failed', finished_at = clock_timestamp(), message = 'The pull stopped before it finished.'
    where outcome = 'running' and started_at < now() - interval '5 minutes';
  if exists (select 1 from places.jaa_pull_run where outcome = 'running') then
    raise exception 'Roam is already getting the prices. Try again in a minute.' using errcode = 'P0409';
  end if;
  insert into places.jaa_pull_run (started_by) values (p_actor) returning id into v_run;
  -- A year of runs is plenty.
  delete from places.jaa_pull_run where started_at < now() - interval '1 year';
  return v_run;
end;
$$;

create function places.jaa_pull_fail(p_run uuid, p_message text)
returns void
language sql security definer set search_path to 'places', 'public'
as $$
  update places.jaa_pull_run set outcome = 'failed', finished_at = clock_timestamp(), message = left(p_message, 300) where id = p_run and outcome = 'running'
$$;

-- What looks odd in a file next to the last one, in words for staff; empty when it looks normal.
create function private.jaa_odd(p_rows jsonb, p_found jsonb)
returns text[]
language plpgsql stable security definer set search_path to 'places', 'public'
as $$
declare
  v_today date := (now() at time zone 'America/Jamaica')::date;
  v_last places.jaa_batch;
  v_n int;
  v_odd text[] := '{}';
  r record;
begin
  select * into v_last from places.jaa_batch order by read_at desc limit 1;
  if v_last.batch_id is null then return array['This is the first file, so there is nothing to compare it with']; end if;
  v_n := jsonb_array_length(p_found->'gone_stations');
  if v_n > v_last.site_count * 0.1 then v_odd := v_odd || format('%s stations are missing', v_n); end if;
  v_n := jsonb_array_length(p_found->'new_stations');
  if v_n > v_last.site_count * 0.1 then v_odd := v_odd || format('%s stations are new', v_n); end if;
  select count(*) into v_n from jsonb_array_elements(p_rows) x
    where (x->>'price')::numeric not between 100 and 600 or (x->>'price_date')::date > v_today;
  if v_n > jsonb_array_length(p_rows) * 0.02 then v_odd := v_odd || format('%s prices look wrong', v_n); end if;
  for r in
    select i.grade, i.p as now_p, o.p as old_p
    from (select places.jaa_grade(x->>'fuel') as grade, avg((x->>'price')::numeric) as p from jsonb_array_elements(p_rows) x group by 1) i
    join (select z.grade, avg(z.price_per_litre) as p from places.jaa_price z where z.batch_id = v_last.batch_id group by 1) o on o.grade = i.grade
    where abs(i.p - o.p) > o.p * 0.1
    order by 1
  loop
    v_odd := v_odd || format('%s went from about J$%s to J$%s', case r.grade when 'e10_87' then '87' when 'e10_90' then '90' when 'diesel' then 'Diesel' else 'ULSD' end, round(r.old_p), round(r.now_p));
  end loop;
  return v_odd;
end;
$$;

-- Saves a normal file; holds an odd one for a person; saves nothing when it's the same file or a bad one.
create function places.jaa_pull_finish(p_run uuid, p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path to 'places', 'public'
as $$
declare
  v_run places.jaa_pull_run;
  v_file text := 'From JAA ' || to_char(now() at time zone 'America/Jamaica', 'Dy FMDD Mon');
  v_found jsonb;
  v_odd text[];
  v_outcome text;
  v_message text;
begin
  select * into v_run from places.jaa_pull_run where id = p_run and outcome = 'running' for update;
  if v_run.id is null then raise exception 'This pull has already ended.'; end if;
  begin
    v_found := places.jaa_import_report(p_rows, v_file, v_run.started_by, false);
    if v_found->>'outcome' = 'same' then
      v_outcome := 'same';
    elsif v_found->>'outcome' = 'used_before' then
      v_outcome := 'failed';
      v_message := 'JAA sent an older list than the one you have. Nothing was changed.';
    else
      v_odd := private.jaa_odd(p_rows, v_found);
      if cardinality(v_odd) > 0 then
        v_outcome := 'held';
        v_message := array_to_string(v_odd, '. ') || '.';
      else
        v_found := places.jaa_import_report(p_rows, v_file, v_run.started_by, true);
        v_outcome := 'saved';
      end if;
    end if;
  exception when raise_exception then
    -- The file's own checks refused it (a fuel missing, too few stations, older prices).
    v_outcome := 'failed';
    v_found := null;
    v_message := sqlerrm;
  end;
  -- A newer look at JAA replaces a file nobody answered.
  if v_outcome in ('saved', 'same', 'held') then
    update places.jaa_pull_run set outcome = 'dropped', held_rows = null where outcome = 'held';
  end if;
  update places.jaa_pull_run set outcome = v_outcome, finished_at = clock_timestamp(), message = v_message, result = v_found,
    held_rows = case when v_outcome = 'held' then p_rows end where id = p_run;
  return jsonb_build_object('run', p_run, 'outcome', v_outcome, 'message', v_message, 'result', v_found);
end;
$$;

-- A failed or held pull stops mattering once a newer file is saved, by hand or by another pull.
create function private.jaa_run_over(p_outcome text, p_finished timestamptz)
returns boolean language sql stable security definer set search_path to 'places', 'public'
as $$ select p_outcome in ('failed', 'held') and exists (select 1 from places.jaa_batch b where b.read_at > p_finished) $$;

-- A person looked at this held file: save it, or throw it away.
create function places.jaa_pull_held(p_run uuid, p_save boolean, p_actor text)
returns jsonb
language plpgsql security definer set search_path to 'places', 'public'
as $$
declare
  v_run places.jaa_pull_run;
  v_found jsonb;
begin
  select * into v_run from places.jaa_pull_run where id = p_run and outcome = 'held' for update;
  if v_run.id is null or private.jaa_run_over('held', v_run.finished_at) then raise exception 'These prices were already answered, or newer ones came in. Refresh the page.' using errcode = 'P0409'; end if;
  if not p_save then
    update places.jaa_pull_run set outcome = 'dropped', held_rows = null where id = v_run.id;
    return jsonb_build_object('outcome', 'dropped');
  end if;
  v_found := places.jaa_import_report(v_run.held_rows, 'From JAA ' || to_char(v_run.started_at at time zone 'America/Jamaica', 'Dy FMDD Mon'), p_actor, true);
  update places.jaa_pull_run set outcome = case when v_found->>'outcome' = 'saved' then 'saved' else 'dropped' end, held_rows = null, message = null, result = v_found where id = v_run.id;
  return v_found;
end;
$$;

-- 4. The schedule ---------------------------------------------------------------------------------
create function private.invoke_jaa_pull()
returns bigint
language plpgsql security definer
set search_path to 'public', 'extensions', 'net', 'private'
as $$
declare
  secret text;
  req_id bigint;
begin
  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then raise exception 'fleet_cron_secret missing'; end if;
  select net.http_post(
    url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/explorer/jobs/jaa-pull',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 140000
  ) into req_id;
  return req_id;
end;
$$;

-- "7:00 in Jamaica on Monday" as a cron line in UTC. Jamaica is always five hours behind.
create function private.jaa_cron_line(p_days smallint[], p_at time)
returns text language sql immutable set search_path to ''
as $$
  select format('%s %s * * %s', m % 60, (m / 60) % 24,
    (select string_agg(((d + m / 1440) % 7)::text, ',' order by (d + m / 1440) % 7) from unnest(p_days) d))
  from (select (extract(hour from p_at) * 60 + extract(minute from p_at))::int + 300 as m) t
$$;

-- Makes the job match the settings: there only while the schedule is on and there is a login JAA hasn't refused.
create function private.jaa_schedule()
returns void
language plpgsql security definer set search_path to ''
as $$
declare
  p places.jaa_pull;
begin
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then return; end if;
  select * into p from places.jaa_pull;
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'jaa-pull';
  if p.schedule_on and p.login_state in ('unchecked', 'ok') then
    perform cron.schedule('jaa-pull', private.jaa_cron_line(p.days, p.at_time), 'select private.invoke_jaa_pull()');
  end if;
end;
$$;

-- 5. Settings -------------------------------------------------------------------------------------
create function places.jaa_login_save(p_username text, p_password text, p_actor text)
returns void
language plpgsql security definer set search_path to ''
as $$
declare
  p places.jaa_pull;
begin
  if coalesce(btrim(p_username), '') = '' or coalesce(p_password, '') = '' then raise exception 'Type the JAA username and password.'; end if;
  select * into p from places.jaa_pull for update;
  if p.secret_id is null then
    p.secret_id := vault.create_secret(p_password, 'jaa_login_password', 'JAA sign-in for the fuel price pull');
  else
    perform vault.update_secret(p.secret_id, p_password);
  end if;
  update places.jaa_pull set username = btrim(p_username), secret_id = p.secret_id, login_state = 'unchecked', login_by = p_actor, login_at = now(), updated_by = p_actor, updated_at = now() where id;
  perform private.jaa_schedule();
end;
$$;

create function places.jaa_login_forget(p_actor text)
returns void
language plpgsql security definer set search_path to ''
as $$
begin
  delete from vault.secrets s using places.jaa_pull p where s.id = p.secret_id;
  update places.jaa_pull set username = null, secret_id = null, login_state = 'none', login_by = null, login_at = null, updated_by = p_actor, updated_at = now() where id;
  perform private.jaa_schedule();
end;
$$;

create function places.jaa_settings_get()
returns jsonb
language sql stable security definer set search_path to 'places', 'public'
as $$
  with latest as (select b.batch_id from places.jaa_batch b order by b.read_at desc limit 1),
  s as (select x.company, x.parish from places.jaa_site x join latest l on l.batch_id = x.last_batch_id)
  select jsonb_build_object(
    'username', p.username, 'login_state', p.login_state, 'login_at', p.login_at,
    'schedule_on', p.schedule_on, 'days', p.days, 'at_time', to_char(p.at_time, 'HH24:MI'),
    'skip_fuels', p.skip_fuels, 'skip_parishes', p.skip_parishes, 'skip_companies', p.skip_companies, 'tell_failed', p.tell_failed,
    -- Everything in the newest file, plus anything already left out, so it can always be brought back.
    'fuels', coalesce((select jsonb_agg(f order by f) from (select x.fuel_label f from places.jaa_price x join latest l on l.batch_id = x.batch_id union select unnest(p.skip_fuels)) q), '[]'::jsonb),
    'parishes', coalesce((select jsonb_agg(f order by f) from (select parish f from s where parish is not null union select unnest(p.skip_parishes)) q), '[]'::jsonb),
    'companies', coalesce((select jsonb_agg(f order by f) from (select company f from s union select unnest(p.skip_companies)) q), '[]'::jsonb))
  from places.jaa_pull p
$$;

create function places.jaa_settings_save(p jsonb, p_actor text)
returns void
language plpgsql security definer set search_path to 'places', 'public'
as $$
declare
  v_all jsonb := places.jaa_settings_get();
  v_pair text[];
  v_days smallint[] := array(select distinct d::smallint from jsonb_array_elements_text(p->'days') d order by 1);
begin
  if cardinality(v_days) = 0 then raise exception 'Pick at least one day.'; end if;
  foreach v_pair slice 1 in array array[['skip_fuels', 'fuels', 'fuel'], ['skip_parishes', 'parishes', 'parish'], ['skip_companies', 'companies', 'brand']] loop
    if jsonb_array_length(v_all->v_pair[2]) > 0 and (v_all->v_pair[2]) <@ (p->v_pair[1]) then raise exception 'Keep at least one %.', v_pair[3]; end if;
  end loop;
  update places.jaa_pull set schedule_on = (p->>'schedule_on')::boolean, days = v_days, at_time = (p->>'at_time')::time,
    skip_fuels = array(select jsonb_array_elements_text(p->'skip_fuels')),
    skip_parishes = array(select jsonb_array_elements_text(p->'skip_parishes')),
    skip_companies = array(select jsonb_array_elements_text(p->'skip_companies')),
    tell_failed = (p->>'tell_failed')::boolean, updated_by = p_actor, updated_at = now() where id;
  perform private.jaa_schedule();
end;
$$;

-- For Fuel home: 'failed', 'held' or nothing.
create function places.jaa_pull_alert()
returns text
language sql stable security definer set search_path to 'places', 'public'
as $$
  select r.outcome from places.jaa_pull p cross join lateral (
    select x.outcome from places.jaa_pull_run x where x.outcome not in ('running', 'dropped') and not private.jaa_run_over(x.outcome, x.finished_at) order by x.started_at desc limit 1) r
  where r.outcome = 'held' or (r.outcome = 'failed' and p.tell_failed and p.login_state <> 'none')
$$;

-- 6. Leaving out fuels, parishes and brands -------------------------------------------------------
-- The whole file is always saved, so its checks stay honest and a change here works at once, both ways.
create function places.jaa_left_out(p_company text, p_parish text)
returns boolean language sql stable security definer set search_path to 'places', 'public'
as $$ select coalesce((select p_company = any (p.skip_companies) or coalesce(p_parish, '') = any (p.skip_parishes) from places.jaa_pull p), false) $$;

create function places.jaa_fuel_left_out(p_fuel text)
returns boolean language sql stable security definer set search_path to 'places', 'public'
as $$ select coalesce((select p_fuel = any (p.skip_fuels) from places.jaa_pull p), false) $$;

create or replace function places.jaa_site_rows()
returns table (id uuid, status text, badge text, listed boolean)
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  with latest as (select b.batch_id from places.jaa_batch b order by b.read_at desc limit 1),
  m as (
    select x.site_id, count(*) as n, count(*) filter (where x.strong and x.taken_by is null) as strong
    from places.jaa_matches() x group by x.site_id
  ),
  shared as (
    select s.parish_key, s.street_no, s.street from places.jaa_site s
    where s.street_no is not null and s.street is not null and s.last_batch_id = (select batch_id from latest)
      and s.skipped_reason is distinct from 'duplicate_listing'
    group by 1, 2, 3 having count(*) > 1
  )
  select s.id,
    case when s.place_id is not null then case when s.place_was_added then 'added' else 'have' end
         when s.skipped_reason is not null then 'skipped' else 'todo' end,
    case when s.last_batch_id is distinct from l.batch_id then 'gone'
         when s.place_id is not null or s.skipped_reason is not null then null
         when sh.street is not null then 'shared'
         when m.strong = 1 then 'yours'
         when m.n > 0 then 'maybe'
         else 'new' end,
    s.last_batch_id is not distinct from l.batch_id
  from places.jaa_site s
  cross join latest l
  left join m on m.site_id = s.id
  left join shared sh on sh.parish_key is not distinct from s.parish_key and sh.street_no = s.street_no and sh.street = s.street
  -- Gone and never answered: nothing left to answer.
  where (s.last_batch_id is not distinct from l.batch_id or s.place_id is not null or s.skipped_reason is not null)
    and not places.jaa_left_out(s.company, s.parish)
$$;

create or replace function places.jaa_site_list(
  p_status text default 'todo', p_badge text default null, p_q text default null, p_parish text default null,
  p_company text default null, p_sort text default 'match', p_limit int default 50, p_offset int default 0
)
returns jsonb
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  with rows as materialized (select * from places.jaa_site_rows()),
  hit as materialized (
    select s.id, s.station_name, s.company, s.address, s.parish, r.status, r.badge, r.listed,
      row_number() over (order by
        case when p_sort = 'match' then case r.badge when 'yours' then 0 when 'maybe' then 1 when 'shared' then 2 when 'new' then 3 else 4 end end,
        case when p_sort = 'parish' then s.parish end,
        case when p_sort = 'name' then null else s.parish end nulls last,
        s.station_name, s.id) as n
    from places.jaa_site s join rows r on r.id = s.id
    where (coalesce(p_status, '') = '' or r.status = p_status)
      and (coalesce(p_badge, '') = '' or r.badge = p_badge)
      and (coalesce(p_parish, '') = '' or s.parish = p_parish)
      and (coalesce(p_company, '') = '' or s.company = p_company)
      and (coalesce(btrim(p_q), '') = '' or position(places.jaa_tidy(p_q) in places.jaa_tidy(s.station_name || ' ' || s.company || ' ' || coalesce(s.address, ''))) > 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from hit),
    'ids', coalesce((select jsonb_agg(h.id order by h.n) from hit h), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(to_jsonb(h) - 'n' || jsonb_build_object('fuels', (
        select coalesce(jsonb_agg(distinct f.label), '[]'::jsonb) from (
          select coalesce(x.grade, x.fuel_label) as label from places.jaa_price x join places.jaa_site z on z.id = x.site_id and z.last_batch_id = x.batch_id where x.site_id = h.id and not places.jaa_fuel_left_out(x.fuel_label)) f)) order by h.n)
      from hit h where h.n > greatest(p_offset, 0) and h.n <= greatest(p_offset, 0) + least(greatest(p_limit, 1), 200)), '[]'::jsonb),
    'parishes', coalesce((select jsonb_agg(distinct s.parish) from places.jaa_site s join rows r on r.id = s.id where s.parish is not null), '[]'::jsonb),
    'companies', coalesce((select jsonb_agg(distinct s.company) from places.jaa_site s join rows r on r.id = s.id), '[]'::jsonb)
  )
$$;

create or replace function places.jaa_site_get(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  select jsonb_build_object(
    'id', s.id, 'station_name', s.station_name, 'company', s.company, 'address', s.address, 'parish', s.parish, 'has_number', s.street_no is not null,
    'brand', (select jsonb_build_object('id', b.id, 'name', b.name) from places.brand b where b.slug = places.jaa_brand_slug(s.company)),
    'street', s.street,
    'status', r.status, 'badge', r.badge, 'listed', r.listed,
    'uploaded_at', (select b.uploaded_at from places.jaa_batch b where b.batch_id = s.last_batch_id),
    'prices', coalesce((select jsonb_agg(jsonb_build_object('fuel', x.fuel_label, 'grade', x.grade, 'price', x.price_per_litre, 'date', x.price_date)
        order by array_position(array['e10_87','e10_90','diesel','ulsd'], x.grade) nulls last)
      from places.jaa_price x where x.site_id = s.id and x.batch_id = s.last_batch_id and not places.jaa_fuel_left_out(x.fuel_label)), '[]'::jsonb),
    'matches', case when r.status = 'todo' then coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'address', p.address, 'parish', p.parish, 'brand', b.name,
        'strong', m.strong, 'reason', m.reason, 'taken_by', m.taken_by) order by m.taken_by is not null, m.strong desc, p.name)
      from (select * from places.jaa_matches(s.id) q order by q.taken_by is not null, q.strong desc limit 3) m
      join places.place p on p.id = m.place_id left join places.brand b on b.id = p.brand_id), '[]'::jsonb) else '[]'::jsonb end,
    'shared_with', case when r.badge = 'shared' then coalesce((
      select jsonb_agg(o.station_name order by o.station_name) from places.jaa_site o
      where o.id <> s.id and o.last_batch_id = s.last_batch_id and o.parish_key is not distinct from s.parish_key
        and o.street_no = s.street_no and o.street = s.street), '[]'::jsonb) else '[]'::jsonb end,
    -- JAA renamed it or fixed its address: exactly one answered station that has left the list still fits.
    'was', case when r.status = 'todo' then (
      select case when count(*) = 1 then jsonb_build_object('id', min(o.id::text), 'station_name', min(o.station_name), 'address', min(o.address)) end
      from places.jaa_site o
      where o.last_batch_id <> s.last_batch_id and (o.place_id is not null or o.skipped_reason is not null)
        and o.company = s.company and o.parish_key is not distinct from s.parish_key
        and (places.jaa_tidy(o.station_name) = places.jaa_tidy(s.station_name)
          or (o.address is not null and places.jaa_tidy(o.address) = places.jaa_tidy(s.address)))) end,
    'place', (select jsonb_build_object('id', p.id, 'name', p.name, 'status', p.status) from places.place p where p.id = s.place_id),
    'skipped_reason', s.skipped_reason, 'skipped_note', s.skipped_note, 'decided_by', s.decided_by, 'decided_at', s.decided_at
  )
  from places.jaa_site s join places.jaa_site_rows() r on r.id = s.id
  where s.id = p_id
$$;

create or replace function places.jaa_price_state(p_place_ids text[] default null)
returns table (
  site_id uuid, station_name text, jaa_parish text, place_id text, place_name text, place_parish text,
  fuel_label text, grade text, price numeric, price_date date, state text, why text,
  our_price numeric, our_live boolean, our_date timestamptz
)
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  with today as (select (now() at time zone 'America/Jamaica')::date as d, places.latest_petrojam_date() as week),
  sites as (
    select s.id, s.station_name, s.parish, s.last_batch_id, k.id as place_id, k.name as place_name, k.parish as place_parish,
      case when k.id is null then 0 else count(*) over (partition by k.id) end as same_place
    from places.jaa_site s
    left join places.place p on p.id = s.place_id
    -- A merged station's link follows it to the kept station.
    left join places.place k on k.id = coalesce(p.duplicate_of, p.id) and k.status = 'verified' and k.duplicate_of is null
    where s.skipped_reason is null and not places.jaa_left_out(s.company, s.parish)
      and s.last_batch_id = (select b.batch_id from places.jaa_batch b order by b.read_at desc limit 1)
  ),
  latest as (
    select distinct on (s.id, x.fuel_label) s.*, x.fuel_label, x.grade, x.price_per_litre, x.price_date,
      (select max(y.price_per_litre) from places.jaa_price y where y.site_id = s.id and y.batch_id = s.last_batch_id and y.grade = 'e10_90') as price_90
    from sites s join places.jaa_price x on x.site_id = s.id and x.batch_id = s.last_batch_id
    where (p_place_ids is null or s.place_id = any (p_place_ids)) and not places.jaa_fuel_left_out(x.fuel_label)
    order by s.id, x.fuel_label, x.price_date desc, x.jaa_row_id
  ),
  mine as (
    select l.*, c.price_per_litre as our_price, coalesce(places.price_is_live(c.valid_until, c.outdated), false) as our_live,
      coalesce(c.last_report_at, c.observed_at) as our_date,
      case
        when l.price_per_litre < 100 or l.price_per_litre > 600 then 'The price looks wrong'
        when l.price_date > t.d then 'The price date is in the future'
        when l.grade = 'e10_87' and l.price_90 is not null and l.price_per_litre > l.price_90 then '87 costs more than 90 here'
        when l.same_place > 1 then 'Two JAA stations are linked to this one'
      end as odd,
      t.d as today, t.week
    from latest l cross join today t
    left join lateral (
      select pc.* from places.price_current pc
      where l.place_id is not null and l.grade is not null and pc.grade = l.grade and coalesce(pc.place_id, pc.station_id) = l.place_id
      order by pc.observed_at desc nulls last limit 1
    ) c on true
  )
  select m.id, m.station_name, m.parish, m.place_id, m.place_name, m.place_parish, m.fuel_label, m.grade, m.price_per_litre, m.price_date,
    case
      when m.place_id is null then 'not_linked'
      when m.our_live then 'real'
      when m.odd is not null then 'check'
      when m.week is null or m.price_date < m.week or m.today - m.price_date > 7 then 'old'
      when m.our_date is not null and m.price_date < (m.our_date at time zone 'America/Jamaica')::date then 'old'
      when m.grade is null then 'unused'
      else 'filling'
    end,
    m.odd, m.our_price, m.our_live, m.our_date
  from mine m
$$;

create or replace function places.jaa_overview()
returns jsonb
language sql
stable
security definer
set search_path to 'places', 'public'
as $$
  select jsonb_build_object(
    'counts', (select jsonb_build_object(
      'todo', count(*) filter (where status = 'todo'), 'have', count(*) filter (where status = 'have'),
      'added', count(*) filter (where status = 'added'), 'skipped', count(*) filter (where status = 'skipped')) from places.jaa_site_rows()),
    'batch', (select jsonb_build_object('uploaded_at', b.uploaded_at, 'newest_price_date', b.newest_price_date, 'row_count', b.row_count, 'site_count', b.site_count)
      from places.jaa_batch b order by b.read_at desc limit 1),
    'due', places.jaa_file_due(),
    'pull', (select jsonb_build_object('login', p.login_state, 'schedule_on', p.schedule_on, 'days', p.days, 'at_time', to_char(p.at_time, 'HH24:MI'), 'skip_fuels', p.skip_fuels,
        'last', (select jsonb_build_object('run', r.id, 'outcome', r.outcome, 'message', r.message, 'at', coalesce(r.finished_at, r.started_at), 'by_schedule', r.started_by = 'schedule', 'result', r.result)
          from places.jaa_pull_run r where r.outcome <> 'dropped' and not private.jaa_run_over(r.outcome, r.finished_at) order by r.started_at desc limit 1))
      from places.jaa_pull p)
  )
$$;

-- 7. Only the server reaches any of this ----------------------------------------------------------
do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure as sig, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'places' and p.proname like 'jaa\_%') or (n.nspname = 'private' and (p.proname like 'jaa\_%' or p.proname = 'invoke_jaa_pull')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
    if f.nspname = 'places' then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end;
$$;

notify pgrst, 'reload schema';
