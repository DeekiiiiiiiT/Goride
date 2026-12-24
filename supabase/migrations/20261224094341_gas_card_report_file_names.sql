-- Fleet Admin gas cards: JAA calls the Vehicle Balance file "Company Vehicles V2", so every update stopped with "JAA changed its website".
-- The file name is no longer compared with the report name.
create or replace function public.jaa_auto_fetch(p_run uuid)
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

      -- The report's own CSV link, only on JAA's site. JAA names the file its own way (Vehicle Balance is "Company Vehicles V2");
      -- the columns are checked when the file is read.
      v_link := (regexp_match(v_page.content, '"ExportUrlBase"\s*:\s*("(?:[^"\\]|\\.)*")'))[1];
      v_link := (v_link::jsonb) #>> '{}';
      if v_link is null or v_link !~* '^/Reserved\.ReportViewerWebControl\.axd\?' or v_link !~ '[?&]OpType=Export(&|$)'
        or v_link !~ '[?&]FileName=[A-Za-z0-9+%._-]+(&|$)' or v_link !~ '[?&]Format=$' or v_link ~ '[\s<>"]' then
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
revoke all on function public.jaa_auto_fetch(uuid) from public, anon, authenticated;
