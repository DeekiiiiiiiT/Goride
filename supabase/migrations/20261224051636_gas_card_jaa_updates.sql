-- Gas cards kept up to date from JAA with a saved login (docs/plans/fleet-gas-card-daily.md §5).
-- The database signs in and reads four reports, as Dominion's price pull does: JAA's web server only speaks a TLS that
-- edge functions refuse, and this way the password never leaves the vault for anywhere but JAA.
-- Its own login, settings, runs, lock and jobs: nothing here touches Dominion's.

-- 1. Settings ---------------------------------------------------------------------------------------
create table fleet.jaa_auto (
  id boolean primary key default true check (id),
  username text,
  -- The password itself is only in Supabase Vault.
  secret_id uuid,
  login_state text not null default 'none' check (login_state in ('none', 'unchecked', 'ok', 'refused')),
  login_at timestamptz,
  schedule_on boolean not null default false,
  -- Jamaica time, one to three a day.
  times time[] not null default '{06:00}' check (cardinality(times) between 1 and 3),
  tell_failed boolean not null default true,
  updated_by text,
  updated_at timestamptz not null default now(),
  check ((login_state = 'none') = (secret_id is null))
);
insert into fleet.jaa_auto default values;
alter table fleet.jaa_auto enable row level security;
revoke all on fleet.jaa_auto from public, anon, authenticated, service_role;

-- 2. Reading JAA's pages ------------------------------------------------------------------------------
-- What a browser would send for JAA's report form when Run Report is pressed. p_set replaces boxes by the end of their name.
create function private.jaa_report_form(p_html text, p_set jsonb)
returns text language sql immutable set search_path = '' as $$
  with tags as (
    select t.tag[1] as tag from regexp_matches(p_html, '<input[^>]*>', 'gi') t(tag)
  ), inputs as (
    select (regexp_match(tag, '\sname\s*=\s*"([^"]*)"', 'i'))[1] as name, coalesce((regexp_match(tag, '\svalue\s*=\s*"([^"]*)"', 'i'))[1], '') as value,
      lower(coalesce((regexp_match(tag, '\stype\s*=\s*"([^"]*)"', 'i'))[1], 'text')) as type
    from tags where tag !~* 'type\s*=\s*"(checkbox|radio)"' or tag ~* '\schecked'
  ), selects as (
    select (regexp_match(split_part(x, '>', 1), '\sname\s*=\s*"([^"]*)"', 'i'))[1] as name, split_part(x, '</select>', 1) as body
    from (select unnest((string_to_array(p_html, '<select'))[2:]) as x) s
  ), chosen as (
    select s.name, coalesce(
      (select (regexp_match(o, '\svalue\s*=\s*"([^"]*)"', 'i'))[1] from unnest((string_to_array(s.body, '<option'))[2:]) with ordinality u(o, n) order by (split_part(o, '>', 1) ~* '\sselected') desc, n limit 1), '') as value
    from selects s
  ), fields as (
    select name, value from inputs where name <> '' and (type not in ('submit', 'button', 'image', 'reset', 'file') or (type = 'submit' and value ~* 'run report'))
    union all select name, value from chosen where name <> ''
  )
  select string_agg(extensions.urlencode(f.name) || '=' || extensions.urlencode(coalesce(
      (select e.value from jsonb_each_text(p_set) e where right(f.name, length(e.key)) = e.key limit 1),
      replace(replace(replace(replace(replace(f.value, '&quot;', '"'), '&#39;', ''''), '&lt;', '<'), '&gt;', '>'), '&amp;', '&'))), '&')
  from fields f
$$;

create function private.jaa_asks_sign_in(p_html text)
returns boolean language sql immutable set search_path = '' as $$ select p_html ~* '<input[^>]*type\s*=\s*["'']?password' $$;

-- Asks JAA for a page. A connection that never opened is tried again, up to three times: nothing was sent.
-- One that dropped later is tried again only for reports, never for the password.
create function private.jaa_read(p_method text, p_url text, p_jar jsonb, p_body text, p_until timestamptz, p_once boolean default false)
returns extensions.http_response language plpgsql set search_path = '' as $$
declare v_try int := 0; v_opened boolean;
begin
  loop
    v_try := v_try + 1;
    begin
      return private.jaa_ask(p_method, p_url, p_jar, p_body);
    exception when query_canceled then raise;
      when others then
        v_opened := sqlerrm !~* '^(failed to connect|could not resolve|couldn''t (connect|resolve)|could not connect|resolving timed out|connection (timed out|timeout))';
        -- The kind of problem only: never what was sent.
        raise log 'jaa_read: try % %', v_try, case when not v_opened then 'no connection' when sqlerrm ~* 'timed out' then 'timed out' else 'dropped ' || sqlstate end;
        if clock_timestamp() > p_until or v_try >= 3 or (v_opened and (p_once or v_try >= 2)) then raise; end if;
    end;
  end loop;
end $$;

-- Signs in once and reads the four reports, Company Balance last so it is the newest. One try with the password, never
-- more: a wrong one must not lock the account. It can only open the sign-in page and these four reports.
create function public.jaa_auto_fetch(p_run uuid)
returns jsonb language plpgsql security definer set search_path = '' set statement_timeout = '100s' as $$
declare
  a fleet.jaa_auto;
  r fleet.jaa_auto_run;
  v_password text;
  v_jar jsonb := '{}';
  v_page extensions.http_response;
  v_user text; v_pass text; v_button text; v_link text; v_name text;
  v_out jsonb := '{}';
  v_end timestamptz := clock_timestamp() + interval '60 seconds';
begin
  select * into r from fleet.jaa_auto_run where id = p_run and outcome = 'running';
  if not found then raise exception 'This update has already ended.' using errcode = 'P0409'; end if;
  select * into a from fleet.jaa_auto;
  select s.decrypted_secret into v_password from vault.decrypted_secrets s where s.id = a.secret_id;
  if v_password is null then raise exception 'Save the JAA login first.' using errcode = 'P0422'; end if;

  begin
    perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS', '5000');
    perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '15000');
    perform extensions.http_set_curlopt('CURLOPT_USERAGENT', 'RoamFleet');

    v_page := private.jaa_read('GET', '/login.aspx', v_jar, null, v_end);
    if v_page.status <> 200 then return jsonb_build_object('reason', 'site_down'); end if;
    v_jar := private.jaa_cookies(v_jar, v_page.headers);
    v_user := private.jaa_field(v_page.content, '\$UserName', 'name');
    v_pass := private.jaa_field(v_page.content, '\$Password', 'name');
    v_button := private.jaa_field(v_page.content, '\$LoginButton', 'name');
    if v_user is null or v_pass is null or v_button is null then return jsonb_build_object('reason', 'changed'); end if;
    v_page := private.jaa_read('POST', '/login.aspx', v_jar, extensions.urlencode(jsonb_strip_nulls(jsonb_build_object(
      '__VIEWSTATE', private.jaa_field(v_page.content, '__VIEWSTATE', 'value'),
      '__VIEWSTATEGENERATOR', private.jaa_field(v_page.content, '__VIEWSTATEGENERATOR', 'value'),
      '__EVENTVALIDATION', private.jaa_field(v_page.content, '__EVENTVALIDATION', 'value'),
      v_user, a.username, v_pass, v_password,
      v_button, coalesce(private.jaa_field(v_page.content, '\$LoginButton', 'value'), 'Log In')))), v_end, true);
    v_password := null;
    if v_page.status >= 500 then return jsonb_build_object('reason', 'site_down'); end if;
    v_jar := private.jaa_cookies(v_jar, v_page.headers);

    foreach v_name in array array['Company Transactions', 'Company Payments', 'Vehicle Balance', 'Company Balance'] loop
      if clock_timestamp() > v_end then return jsonb_build_object('reason', 'slow'); end if;
      v_link := '/reports/myreports.aspx?report=' || replace(v_name, ' ', '%20');
      v_page := private.jaa_read('GET', v_link, v_jar, null, v_end);
      if v_page.status <> 200 then return jsonb_build_object('reason', 'site_down'); end if;
      if private.jaa_asks_sign_in(v_page.content) then
        if v_out <> '{}' then return jsonb_build_object('reason', 'site_down'); end if;
        -- Still asked to sign in after the password was sent. A login saved while this ran hasn't been tried, so it isn't touched.
        update fleet.jaa_auto set login_state = 'refused' where id and login_at is not distinct from a.login_at;
        if not found then return jsonb_build_object('reason', 'new_login'); end if;
        perform private.jaa_gas_schedule();
        return jsonb_build_object('reason', 'refused');
      end if;
      if a.login_state <> 'ok' then
        update fleet.jaa_auto set login_state = 'ok' where id and login_at is not distinct from a.login_at;
        a.login_state := 'ok';
      end if;
      v_jar := private.jaa_cookies(v_jar, v_page.headers);
      if length(v_page.content) > 6000000 or v_page.content !~* 'value\s*=\s*"run report"' then return jsonb_build_object('reason', 'changed'); end if;

      v_page := private.jaa_read('POST', v_link, v_jar, private.jaa_report_form(v_page.content,
        case when v_name in ('Company Transactions', 'Company Payments')
          then jsonb_build_object('$fromDate', to_char(r.from_date, 'MM/DD/YYYY'), '$toDate', to_char(r.to_date, 'MM/DD/YYYY')) else '{}'::jsonb end), v_end);
      if v_page.status <> 200 then return jsonb_build_object('reason', 'site_down'); end if;
      v_jar := private.jaa_cookies(v_jar, v_page.headers);

      -- The report's own CSV link: only this report, only on JAA's site.
      v_link := (regexp_match(v_page.content, '"ExportUrlBase"\s*:\s*("(?:[^"\\]|\\.)*")'))[1];
      v_link := (v_link::jsonb) #>> '{}';
      if v_link is null or v_link !~* '^/Reserved\.ReportViewerWebControl\.axd\?' or v_link !~ '[?&]OpType=Export(&|$)'
        or v_link !~ ('[?&]FileName=' || replace(v_name, ' ', '(\+|%20)') || '(&|$)') or v_link !~ '[?&]Format=$' or v_link ~ '[\s<>"]' then
        return jsonb_build_object('reason', 'changed');
      end if;
      v_page := private.jaa_read('GET', v_link || 'CSV', v_jar, null, v_end);
      if v_page.status <> 200 then return jsonb_build_object('reason', 'site_down'); end if;
      if v_page.content ~* '^\s*<' or length(v_page.content) > 4000000 then return jsonb_build_object('reason', 'changed'); end if;
      v_out := v_out || jsonb_build_object(v_name, v_page.content);
    end loop;
    return jsonb_build_object('reports', v_out);
  exception
    when query_canceled then raise;
    when others then
      -- Only the kind of problem: the message could hold what was sent.
      raise log 'jaa_auto_fetch: %', sqlstate;
      return jsonb_build_object('reason', 'site_down');
  end;
end;
$$;

-- 3. A run from start to end --------------------------------------------------------------------------
create function fleet.jaa_auto_close_stale()
returns void language sql security definer set search_path = '' as $$
  update fleet.jaa_auto_run set outcome = 'failed', finished_at = clock_timestamp(), reason = 'broke_off'
  where outcome = 'running' and started_at < now() - interval '5 minutes'
$$;

-- Earliest time Update now works again (null = now): 30 minutes apart, 6 a day. The schedule isn't counted.
create function fleet.jaa_auto_next_at()
returns timestamptz language sql stable security definer set search_path = '' as $$
  select nullif(greatest(
    (select max(started_at) + interval '30 minutes' from fleet.jaa_auto_run having max(started_at) > now() - interval '30 minutes'),
    case when (select count(*) from fleet.jaa_auto_run where started_by <> 'schedule'
        and started_at >= (fleet.jaa_today()::timestamp at time zone 'America/Jamaica')) >= 6
      then ((fleet.jaa_today() + 1)::timestamp at time zone 'America/Jamaica') end), null)
$$;

create function public.jaa_auto_start(p_actor text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_state text; v_next timestamptz; r fleet.jaa_auto_run;
begin
  -- The staff reader starts under the same lock.
  perform pg_advisory_xact_lock(hashtext('jaa_pull_start'));
  perform fleet.jaa_auto_close_stale();
  select login_state into v_state from fleet.jaa_auto;
  if v_state = 'none' then raise exception 'Save the JAA login first.' using errcode = 'P0422'; end if;
  if v_state = 'refused' then raise exception 'JAA didn''t accept the saved login. Save it again.' using errcode = 'P0422'; end if;
  if not exists (select 1 from places.gas_card_program where mode = 'roam_managed' and status = 'active') then
    raise exception 'Roam''s JAA account isn''t set up or is paused.' using errcode = 'P0422';
  end if;
  if exists (select 1 from fleet.jaa_auto_run where outcome = 'running')
    or exists (select 1 from fleet.jaa_pull_runs where status in ('waiting_sign_in', 'reading', 'read', 'importing') and last_activity_at > now() - interval '15 minutes') then
    raise exception 'Roam is already updating the gas cards. Try again in a minute.' using errcode = 'P0409';
  end if;
  v_next := fleet.jaa_auto_next_at();
  if p_actor <> 'schedule' and v_next is not null then
    raise exception 'Update now works again at %.', to_char(v_next at time zone 'America/Jamaica', 'FMHH12:MI AM') using errcode = 'P0429';
  end if;
  -- From the 1st of last month, every time: late lines and card fees are caught and there are no gaps.
  insert into fleet.jaa_auto_run (started_by, from_date, to_date)
  values (p_actor, (date_trunc('month', fleet.jaa_today()) - interval '1 month')::date, fleet.jaa_today()) returning * into r;
  delete from fleet.jaa_auto_run where started_at < now() - interval '1 year';
  return jsonb_build_object('id', r.id, 'from', r.from_date, 'to', r.to_date);
end $$;

create function public.jaa_auto_fail(p_run uuid, p_reason text)
returns void language sql security definer set search_path = '' as $$
  update fleet.jaa_auto_run set outcome = 'failed', finished_at = clock_timestamp(), reason = left(p_reason, 40) where id = p_run and outcome = 'running'
$$;

-- Everything but the fills, in one go: payments, limits, JAA's balance, and the run itself is done.
create function public.jaa_auto_finish(p_run uuid, p_code text, p_payments jsonb, p_limits jsonb, p_balance numeric, p_warn numeric, p_result jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_pay jsonb;
begin
  perform 1 from fleet.jaa_auto_run where id = p_run and outcome = 'running' for update;
  if not found then raise exception 'This update has already ended.' using errcode = 'P0409'; end if;
  -- An import that broke off moments ago may hold a line this run took for already saved.
  if exists (select 1 from fleet.jaa_txn_keys where company_code = p_code and saved_at is null and created_at > now() - interval '1 hour') then
    raise exception 'Another import is still saving.' using errcode = 'P0409';
  end if;
  v_pay := public.gas_card_payments_save(p_code, p_payments, 'JAA update');
  delete from fleet.gas_card_limit where starts_with(card_code, p_code);
  insert into fleet.gas_card_limit (card_code, active, total_limit, total_left, total_every, fuel_limit, fuel_left, fuel_every)
  select x."cardCode", x.active, x."totalLimit", x."totalLeft", coalesce(x."totalEvery", ''), x."fuelLimit", x."fuelLeft", coalesce(x."fuelEvery", '')
  from jsonb_to_recordset(p_limits) as x("cardCode" text, active boolean, "totalLimit" numeric, "totalLeft" numeric, "totalEvery" text, "fuelLimit" numeric, "fuelLeft" numeric, "fuelEvery" text)
  where starts_with(x."cardCode", p_code);
  -- A fee planned for this month has started: Dominion's program sheet shows it too.
  update places.gas_card_program p set card_fee_to_fleet = f.amount from (
    select amount from fleet.gas_card_fee where company_code = p_code and from_month <= fleet.jaa_today() order by from_month desc limit 1) f
  where p.code = p_code and p.card_fee_to_fleet is distinct from f.amount;
  update fleet.jaa_auto_run set outcome = 'done', finished_at = clock_timestamp(), company_code = p_code, jaa_balance = p_balance, jaa_warn_at = p_warn,
    result = p_result || jsonb_build_object('payments', v_pay) where id = p_run;
  return v_pay;
end $$;

-- 4. Login, settings and the schedule -------------------------------------------------------------------
create function private.invoke_jaa_gas_update()
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_secret text;
begin
  select value into v_secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if v_secret is null or length(v_secret) < 8 then raise exception 'fleet_cron_secret missing'; end if;
  return net.http_post(
    url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/fleet-fuel/jobs/jaa-update',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', v_secret),
    body := '{}'::jsonb, timeout_milliseconds := 145000);
end $$;

-- Makes the jobs match the settings: there only while the schedule is on and there is a login JAA hasn't refused.
create function private.jaa_gas_schedule()
returns void language plpgsql security definer set search_path = '' as $$
declare a fleet.jaa_auto; i int;
begin
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then return; end if;
  select * into a from fleet.jaa_auto;
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname like 'jaa-gas-update-%';
  if a.schedule_on and a.login_state in ('unchecked', 'ok') then
    for i in 1 .. cardinality(a.times) loop
      perform cron.schedule('jaa-gas-update-' || i, private.jaa_cron_line('{0,1,2,3,4,5,6}', a.times[i]), 'select private.invoke_jaa_gas_update()');
    end loop;
  end if;
end $$;

create function public.jaa_auto_login_save(p_username text, p_password text, p_actor text)
returns void language plpgsql security definer set search_path = '' as $$
declare a fleet.jaa_auto;
begin
  if coalesce(btrim(p_username), '') = '' or coalesce(p_password, '') = '' then raise exception 'Type the JAA username and password.' using errcode = 'P0422'; end if;
  select * into a from fleet.jaa_auto for update;
  if a.secret_id is null then
    a.secret_id := vault.create_secret(p_password, 'jaa_gas_card_login_password', 'JAA sign-in for the gas card updates');
  else
    perform vault.update_secret(a.secret_id, p_password);
  end if;
  update fleet.jaa_auto set username = btrim(p_username), secret_id = a.secret_id, login_state = 'unchecked', login_at = clock_timestamp(), updated_by = p_actor, updated_at = now() where id;
  perform private.jaa_gas_schedule();
end $$;

create function public.jaa_auto_login_forget(p_actor text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets s using fleet.jaa_auto a where s.id = a.secret_id;
  update fleet.jaa_auto set username = null, secret_id = null, login_state = 'none', login_at = null, schedule_on = false, updated_by = p_actor, updated_at = now() where id;
  perform private.jaa_gas_schedule();
end $$;

create function public.jaa_auto_settings_save(p_on boolean, p_times text[], p_tell boolean, p_actor text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_times time[];
begin
  if exists (select 1 from unnest(p_times) t where t !~ '^([01]\d|2[0-3]):[0-5]\d$') then raise exception 'Pick a time.' using errcode = 'P0422'; end if;
  v_times := array(select distinct t::time from unnest(p_times) t order by 1);
  if cardinality(v_times) not between 1 and 3 then raise exception 'Pick one to three times a day.' using errcode = 'P0422'; end if;
  if p_on and (select login_state from fleet.jaa_auto) in ('none', 'refused') then raise exception 'Save a JAA login first.' using errcode = 'P0422'; end if;
  update fleet.jaa_auto set schedule_on = p_on, times = v_times, tell_failed = p_tell, updated_by = p_actor, updated_at = now() where id;
  perform private.jaa_gas_schedule();
end $$;

-- The whole JAA side of the Gas cards page in one read.
create function public.jaa_auto_overview()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a fleet.jaa_auto; v_code text;
begin
  perform fleet.jaa_auto_close_stale();
  select * into a from fleet.jaa_auto;
  select code into v_code from places.gas_card_program where mode = 'roam_managed'
  order by (status = 'active') desc, (code = (select company_code from fleet.jaa_auto_run where outcome = 'done' order by started_at desc limit 1)) desc nulls last, code limit 1;
  return jsonb_build_object(
    'username', a.username, 'loginState', a.login_state, 'loginAt', a.login_at,
    'scheduleOn', a.schedule_on, 'times', (select jsonb_agg(to_char(t, 'HH24:MI') order by t) from unnest(a.times) t), 'tellFailed', a.tell_failed,
    'running', exists (select 1 from fleet.jaa_auto_run where outcome = 'running'),
    'nextAllowedAt', fleet.jaa_auto_next_at(),
    'companyCode', v_code,
    'check', case when v_code is null then null else public.gas_card_check(v_code) end,
    'fleets', case when v_code is null then '[]'::jsonb else public.gas_card_fleet_balances(v_code) end,
    'fees', coalesce((select jsonb_agg(jsonb_build_object('fromMonth', to_char(from_month, 'YYYY-MM'), 'amount', amount) order by from_month desc)
      from fleet.gas_card_fee where company_code = v_code), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('receipt', p.receipt, 'paidOn', p.paid_on, 'amount', p.amount, 'cancelled', p.cancelled_at is not null,
        'shares', (select coalesce(jsonb_agg(jsonb_build_object('organizationId', s.organization_id, 'amount', s.amount) order by s.organization_id), '[]'::jsonb)
          from fleet.gas_card_payment_share s where s.company_code = p.company_code and s.receipt = p.receipt)) order by p.paid_on desc, p.receipt desc)
      from (select * from fleet.gas_card_payment where company_code = v_code order by paid_on desc, receipt desc limit 50) p), '[]'::jsonb),
    'runs', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'startedAt', r.started_at, 'finishedAt', r.finished_at,
        'by', case when r.started_by = 'schedule' then 'Schedule' else coalesce(fleet.jaa_staff_name(nullif(r.started_by, '')::uuid), 'Roam staff') end,
        'outcome', r.outcome, 'reason', r.reason, 'result', r.result) order by r.started_at desc)
      from (select * from fleet.jaa_auto_run order by started_at desc limit 20) r), '[]'::jsonb));
end $$;

-- The upload and the staff reader wait while an update runs.
create function public.jaa_auto_busy()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from fleet.jaa_auto_run where outcome = 'running' and started_at > now() - interval '5 minutes')
$$;

-- 5. A line whose run died is never lost -----------------------------------------------------------------
-- saved_at: the line is really in Roam. A claim older than 10 minutes without it belongs to a run that died:
-- if its line was saved it is marked so, else the key is free again.
alter table fleet.jaa_txn_keys add column saved_at timestamptz;
update fleet.jaa_txn_keys set saved_at = created_at;

create or replace function public.jaa_claim_keys(p_import text, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  with stale as (
    select k.company_code, k.txn_key, k.organization_id, k.kind,
      case k.kind
        when 'fee' then exists (select 1 from public.kv_store_37f42386 s where s.key = 'jaa_card_fee:' || k.txn_key)
        when 'unmatched' then exists (select 1 from public.kv_store_37f42386 s where s.key like 'jaa\_unmatched:%' and upper(s.value ->> 'receiptNumber') = k.txn_key)
        else exists (select 1 from fleet.fuel_entries e where e.organization_id = k.organization_id and upper(e.payload_json -> 'metadata' ->> 'jaaReceiptNumber') = k.txn_key)
      end as there
    from fleet.jaa_txn_keys k join jsonb_array_elements(p_rows) x on k.company_code = x ->> 'companyCode' and k.txn_key = upper(x ->> 'key')
    where k.saved_at is null and k.created_at < now() - interval '10 minutes'
  ), kept as (
    update fleet.jaa_txn_keys k set saved_at = now() from stale s where s.there and k.company_code = s.company_code and k.txn_key = s.txn_key
  )
  delete from fleet.jaa_txn_keys k using stale s where not s.there and k.company_code = s.company_code and k.txn_key = s.txn_key and k.saved_at is null;

  with ins as (
    insert into fleet.jaa_txn_keys (company_code, txn_key, kind, import_id, organization_id)
    select x ->> 'companyCode', upper(x ->> 'key'), x ->> 'kind', p_import, nullif(x ->> 'organizationId', '')
    from jsonb_array_elements(p_rows) x
    on conflict (company_code, txn_key) do nothing
    returning company_code, txn_key
  ) select coalesce(jsonb_agg(company_code || '|' || txn_key), '[]'::jsonb) into v from ins;
  return v;
end $$;

create function public.jaa_keys_saved(p_import text)
returns void language sql security definer set search_path = '' as $$
  update fleet.jaa_txn_keys set saved_at = now() where import_id = p_import and saved_at is null
$$;

-- Roam's own JAA accounts. This still read the old key-value rows, which were emptied when the programs moved to
-- places.gas_card_program (22 Dec), so every pulled or uploaded line was refused as another company's.
create or replace function public.jaa_roam_company_codes()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(code order by code), '[]'::jsonb) from places.gas_card_program where mode = 'roam_managed' and status = 'active'
$$;

-- The staff reader's start read those emptied rows too, so no pull could start.
CREATE OR REPLACE FUNCTION public.jaa_pull_start(p_user uuid, p_extension_version text, p_from date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  s fleet.jaa_pull_settings%ROWTYPE; v_next timestamptz; v_ticket text; v_from date; v_to date;
  v_up date; v_codes text[]; v_run uuid; v_running fleet.jaa_pull_runs%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('jaa_pull_start'));
  PERFORM fleet.jaa_expire_runs();
  SELECT * INTO s FROM fleet.jaa_pull_settings WHERE id = 1;
  IF NOT s.enabled THEN RETURN jsonb_build_object('error', 'JAA_PULL_PAUSED', 'status', 423); END IF;
  IF NOT fleet.jaa_version_at_least(p_extension_version, s.min_extension_version) THEN
    RETURN jsonb_build_object('error', 'JAA_EXTENSION_TOO_OLD', 'status', 426, 'minVersion', s.min_extension_version);
  END IF;
  SELECT * INTO v_running FROM fleet.jaa_pull_runs
  WHERE status IN ('waiting_sign_in', 'reading', 'read', 'importing') LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('error', 'JAA_PULL_RUNNING', 'status', 409, 'runId', v_running.id,
      'startedAt', v_running.started_at, 'startedBy', v_running.started_by);
  END IF;
  -- Under the same lock as an update with the saved login: never both at once.
  IF public.jaa_auto_busy() THEN RETURN jsonb_build_object('error', 'JAA_PULL_RUNNING', 'status', 409); END IF;
  v_next := fleet.jaa_next_allowed_at();
  IF v_next IS NOT NULL THEN
    RETURN jsonb_build_object('error', 'JAA_PULL_LIMIT', 'status', 429, 'nextAllowedAt', v_next);
  END IF;

  -- Roam's JAA company codes: active Roam-managed programs only.
  v_codes := ARRAY(SELECT jsonb_array_elements_text(public.jaa_roam_company_codes()));
  IF cardinality(v_codes) = 0 THEN RETURN jsonb_build_object('error', 'JAA_NO_PROGRAM', 'status', 409); END IF;

  v_to := fleet.jaa_today() - 1;
  v_up := fleet.jaa_pulled_up_to();
  IF p_from IS NOT NULL THEN
    v_from := p_from;
  ELSIF v_up IS NULL THEN
    v_from := s.first_pull_from;
  ELSE
    v_from := v_up - 3;
  END IF;
  IF v_from > v_to THEN RETURN jsonb_build_object('error', 'JAA_NOTHING_TO_PULL', 'status', 409); END IF;
  IF v_to - v_from + 1 > s.max_days_per_pull THEN
    IF p_from IS NOT NULL THEN
      RETURN jsonb_build_object('error', 'JAA_RANGE_TOO_LONG', 'status', 400, 'maxDays', s.max_days_per_pull);
    END IF;
    v_from := v_to - s.max_days_per_pull + 1;
  END IF;

  v_ticket := encode(extensions.gen_random_bytes(32), 'hex');
  INSERT INTO fleet.jaa_pull_runs (started_by, from_date, to_date, company_codes, extension_version, ticket_hash,
                                   ticket_expires_at)
  VALUES (p_user, v_from, v_to, v_codes, p_extension_version,
          encode(extensions.digest(v_ticket, 'sha256'), 'hex'), now() + interval '45 minutes')
  RETURNING id INTO v_run;
  RETURN jsonb_build_object('runId', v_run, 'ticket', v_ticket, 'companyCodes', to_jsonb(v_codes),
                            'fromDate', v_from, 'toDate', v_to, 'rowCap', 200);
END; $$;

-- 6. Only the server may call any of this ----------------------------------------------------------------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, n.nspname from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where (n.nspname, p.proname) in (
      ('private', 'jaa_report_form'), ('private', 'jaa_asks_sign_in'), ('private', 'jaa_read'), ('private', 'invoke_jaa_gas_update'), ('private', 'jaa_gas_schedule'),
      ('fleet', 'jaa_auto_close_stale'), ('fleet', 'jaa_auto_next_at'),
      ('public', 'jaa_auto_fetch'), ('public', 'jaa_auto_start'), ('public', 'jaa_auto_fail'), ('public', 'jaa_auto_finish'),
      ('public', 'jaa_auto_login_save'), ('public', 'jaa_auto_login_forget'), ('public', 'jaa_auto_settings_save'),
      ('public', 'jaa_auto_overview'), ('public', 'jaa_auto_busy'), ('public', 'jaa_claim_keys'), ('public', 'jaa_keys_saved'), ('public', 'jaa_roam_company_codes'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;
-- Spelled out too, for the CI check that reads this file.
revoke all on function public.jaa_auto_login_save(text,text,text) from public, anon, authenticated;
revoke all on function public.jaa_auto_login_forget(text) from public, anon, authenticated;
revoke all on function public.jaa_auto_settings_save(boolean,text[],boolean,text) from public, anon, authenticated;
revoke all on function public.jaa_auto_overview() from public, anon, authenticated;
revoke all on function public.jaa_auto_busy() from public, anon, authenticated;
revoke all on function public.jaa_keys_saved(text) from public, anon, authenticated;
revoke all on function public.jaa_auto_fetch(uuid) from public, anon, authenticated;
revoke all on function public.jaa_auto_start(text) from public, anon, authenticated;
revoke all on function public.jaa_auto_fail(uuid,text) from public, anon, authenticated;
revoke all on function public.jaa_auto_finish(uuid,text,jsonb,jsonb,numeric,numeric,jsonb) from public, anon, authenticated;

notify pgrst, 'reload schema';
