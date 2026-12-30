-- Roam Plug Admin, Settings > App: the oldest version of the app still allowed, and what the update panel says is new.
-- The store itself says when a newer version is out; these only add to it. Changes no rows but its own one.
-- To undo: put explorer.plug_settings back as in 20261227133147, drop explorer.plug_set_app, then drop the three columns.

alter table explorer.app_setting
  add column oldest_build integer check (oldest_build between 1 and 999999),
  add column news text[] not null default '{}' check (cardinality(news) <= 3),
  add column news_build integer check (news_build between 1 and 999999);
comment on column explorer.app_setting.oldest_build is 'Android version code. Phones below it must update, once the store has something newer for them. Empty: any version.';
comment on column explorer.app_setting.news is 'Up to 3 short lines in the update panel, for phones older than news_build.';

create or replace function explorer.plug_settings(p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_roam(p_actor, false);
  return jsonb_build_object(
    'sections', (select coalesce(jsonb_agg(jsonb_build_object('name', f.name, 'on', f.enabled, 'since', case when not f.enabled then f.updated_at end) order by f.name), '[]') from public.platform_feature_flags f where f.name in ('plug.map_it', 'plug.fuel_log', 'plug.garage', 'plug.documents', 'plug.parts', 'plug.go')),
    'contacts', (select coalesce(jsonb_agg(jsonb_build_object('country', c.code, 'name', c.name, 'example', c.phone_example, 'dialCode', c.dial_code, 'whatsapp', x.whatsapp, 'email', x.email) order by c.name), '[]') from geo.country c left join explorer.contact x on x.country = c.code where c.status = 'live'),
    'scans', explorer.health() -> 'scans',
    'app', (select jsonb_build_object('minBuild', s.oldest_build, 'whatsNew', s.news, 'whatsNewBuild', s.news_build) from explorer.app_setting s));
end $$;

create function explorer.plug_set_app(p_actor uuid, p_oldest integer, p_news text[], p_news_build integer, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; was explorer.app_setting;
begin
  perform explorer.need_owner(p_actor);
  v := partners.claim_request(p_actor, p_key, 'plug_set_app');
  if v is not null then return v; end if;
  select s.* into was from explorer.app_setting s for update;
  update explorer.app_setting set oldest_build = p_oldest, news = p_news, news_build = p_news_build where only_row;
  if (was.oldest_build, was.news, was.news_build) is distinct from (p_oldest, p_news, p_news_build) then
    perform explorer.note_plug(p_actor, 'app_change', 'settings', null, case when was.oldest_build is distinct from p_oldest then format('Oldest version: %s to %s', coalesce(was.oldest_build::text, 'any'), coalesce(p_oldest::text, 'any')) else 'What''s new' end);
  end if;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('minBuild', p_oldest, 'whatsNew', p_news, 'whatsNewBuild', p_news_build));
end $$;

revoke all on function explorer.plug_set_app(uuid, integer, text[], integer, text) from public, anon, authenticated, service_role;
grant execute on function explorer.plug_set_app(uuid, integer, text[], integer, text) to service_role;
notify pgrst, 'reload schema';
