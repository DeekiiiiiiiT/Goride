-- Roam Plug's own Home for each person, and how many people get started. docs/plans/plug-home-and-signup.md §6.
-- Only the server reads or writes either one.

-- What a kept Home may be: how they started, one to seven buttons, two cards, and when it was changed.
create function explorer.home_ok(p jsonb) returns boolean language sql immutable set search_path to '' as $$
  select case when jsonb_typeof(p) is distinct from 'object' or length(p::text) > 1000 or jsonb_typeof(p -> 'ids') is distinct from 'array' then false else
    coalesce(p ->> 'started' in ('foot', 'drive') and jsonb_typeof(p -> 'trip') = 'boolean' and jsonb_typeof(p -> 'car') = 'boolean' and jsonb_typeof(p -> 'changed') = 'boolean' and jsonb_typeof(p -> 'at') = 'number'
      and jsonb_array_length(p -> 'ids') between 1 and 7
      and (select bool_and(jsonb_typeof(i) = 'string' and (i #>> '{}') ~ '^[A-Za-z0-9_-]{1,40}$') and count(distinct i) = count(*) from jsonb_array_elements(p -> 'ids') i), false) end
$$;
alter table explorer.profile add column home jsonb constraint profile_home_ok check (home is null or explorer.home_ok(home));

-- The newest change wins, by the server's clock. Answers what is kept.
create function explorer.save_home(p_user uuid, p_home jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_now numeric := floor(extract(epoch from clock_timestamp()) * 1000); v_home jsonb; v_kept jsonb;
begin
  if not explorer.home_ok(p_home) then raise exception 'not a home' using errcode = '22023'; end if;
  v_home := jsonb_build_object('started', p_home -> 'started', 'ids', p_home -> 'ids', 'trip', p_home -> 'trip', 'car', p_home -> 'car', 'changed', p_home -> 'changed', 'at', least(greatest((p_home ->> 'at')::numeric, 0), v_now));
  update explorer.profile p set home = v_home where p.user_id = p_user and (p.home is null or (p.home ->> 'at')::numeric < (v_home ->> 'at')::numeric);
  select p.home into v_kept from explorer.profile p where p.user_id = p_user;
  return v_kept;
end $$;

-- A day, a country, how they started and what happened. Never a person, a phone or a place.
create table explorer.use_count (
  day date not null,
  country text not null default '' check (country = '' or country ~ '^[A-Z]{2}$'),
  way text not null check (way in ('foot', 'drive')),
  what text not null check (what in ('first_open', 'open', 'answer_1', 'answer_2', 'answer_3', 'answer_4', 'asked', 'later', 'wall', 'wall_back', 'back_week_2')),
  -- The week of the first open, only for someone who came back.
  first_week date not null default '-infinity',
  count integer not null default 1 check (count > 0),
  primary key (day, country, way, what, first_week),
  check ((what = 'back_week_2') = (first_week <> '-infinity'))
);
alter table explorer.use_count enable row level security;

create function explorer.count_use(p_what text, p_way text, p_country text, p_first date) returns void language plpgsql security definer set search_path to '' as $$
declare v_country text; v_zone text; v_day date;
begin
  select c.code, c.time_zone into v_country, v_zone from geo.country c where c.code = p_country;
  v_day := (now() at time zone coalesce(v_zone, 'UTC'))::date;
  -- They came back the week after their first one. A date that can't be right isn't counted.
  if p_what = 'back_week_2' and (p_first is null or p_first not between v_day - 21 and v_day - 6) then return; end if;
  insert into explorer.use_count as u (day, country, way, what, first_week) values (v_day, coalesce(v_country, ''), p_way, p_what, case when p_what = 'back_week_2' then p_first else '-infinity'::date end)
    on conflict (day, country, way, what, first_week) do update set count = u.count + 1;
end $$;
create function explorer.tidy_use_counts() returns void language sql security definer set search_path to '' as $$ delete from explorer.use_count where day < current_date - 400 $$;

revoke all on table explorer.use_count from public, anon, authenticated;
grant select on table explorer.use_count to service_role;
revoke all on function explorer.home_ok(jsonb), explorer.save_home(uuid, jsonb), explorer.count_use(text, text, text, date), explorer.tidy_use_counts() from public, anon, authenticated;
grant execute on function explorer.home_ok(jsonb), explorer.save_home(uuid, jsonb), explorer.count_use(text, text, text, date) to service_role;

select cron.schedule('plug-use-counts-clean', '50 8 * * *', 'select explorer.tidy_use_counts()');
notify pgrst, 'reload schema';
