-- Places step 4 (docs/plans/places-architecture.md): a list from outside is somewhere to go and look, never a place.
-- Nothing here is ever on Roam Plug. A place is made only by somebody who is there, and copies nothing from the list but its kind.
-- Undo: drop the two tables, the column and the functions. No place is lost.
set local lock_timeout = '5s';

create table if not exists places.source (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 120),
  owner text,
  licence text,
  credit_line text,
  permission text not null check (length(btrim(permission)) >= 5),
  permission_on date,
  created_at timestamptz not null default now(),
  created_by text
);
comment on table places.source is 'Where a list came from, and why Roam may use it.';
create unique index if not exists source_name on places.source (lower(btrim(name)));

create table if not exists places.lead (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references places.source (id),
  source_ref text not null,
  place_type text not null references places.place_type (slug),
  brand_id uuid references places.brand (id) on delete set null,
  name text,
  address text,
  lat double precision,
  lng double precision,
  country text references geo.country (code),
  state text not null default 'to_visit' check (state in ('to_visit', 'done', 'not_here', 'dropped')),
  place_id text references places.place (id) on delete set null,
  actor text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check ((lat is null) = (lng is null)),
  unique (source_id, source_ref)
);
comment on table places.lead is 'Somewhere to go and look. place_id is the place made there; read it through places.live_id.';
create index if not exists lead_waiting on places.lead (place_type, name) where state = 'to_visit';
create index if not exists lead_place on places.lead (place_id) where place_id is not null;
alter table places.source enable row level security;
alter table places.lead enable row level security;
revoke all on places.source, places.lead from public, anon, authenticated;
grant select on places.source, places.lead to service_role;
alter table places.place add column if not exists source_id uuid references places.source (id);
comment on column places.place.source_id is 'Empty = collected by Roam.';

/* Adds a list. The same row twice adds nothing, and one that was answered stays answered. */
create or replace function places.add_leads(p_source jsonb, p_rows jsonb, p_actor text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare src uuid; added integer;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception using errcode = 'PT409', message = 'There are no rows in that file'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception using errcode = 'PT409', message = 'Up to 2,000 rows at a time'; end if;
  if nullif(p_source ->> 'id', '') is not null then
    select id into src from places.source where id = (p_source ->> 'id')::uuid;
    if src is null then raise exception using errcode = 'PT409', message = 'Pick where this list came from'; end if;
  else
    if length(btrim(coalesce(p_source ->> 'name', ''))) < 2 then raise exception using errcode = 'PT409', message = 'Say where this list came from'; end if;
    if length(btrim(coalesce(p_source ->> 'permission', ''))) < 5 then raise exception using errcode = 'PT409', message = 'Say why Roam may use this list'; end if;
    insert into places.source (name, owner, licence, credit_line, permission, permission_on, created_by)
      values (btrim(p_source ->> 'name'), nullif(btrim(p_source ->> 'owner'), ''), nullif(btrim(p_source ->> 'licence'), ''), nullif(btrim(p_source ->> 'credit_line'), ''), btrim(p_source ->> 'permission'), current_date, p_actor)
      on conflict (lower(btrim(name))) do update set name = places.source.name returning id into src;
  end if;
  insert into places.lead (source_id, source_ref, place_type, brand_id, name, address, lat, lng, country)
    select distinct on (ref) src, ref, r ->> 'place_type', nullif(r ->> 'brand_id', '')::uuid, nullif(btrim(r ->> 'name'), ''), nullif(btrim(r ->> 'address'), ''), (r ->> 'lat')::double precision, (r ->> 'lng')::double precision,
      case when r ->> 'lat' is not null then geo.country_at((r ->> 'lat')::double precision, (r ->> 'lng')::double precision) end
    from jsonb_array_elements(p_rows) r cross join lateral (select coalesce(nullif(btrim(r ->> 'ref'), ''), md5(lower(concat_ws('|', r ->> 'place_type', r ->> 'brand_id', btrim(r ->> 'name'), btrim(r ->> 'address'), round((r ->> 'lat')::numeric, 4), round((r ->> 'lng')::numeric, 4))))) as ref) k
    order by ref
    on conflict (source_id, source_ref) do nothing;
  get diagnostics added = row_count;
  return jsonb_build_object('source_id', src, 'saved', added, 'had', jsonb_array_length(p_rows) - added);
end $$;

/* Not here, not needed, or back on the list. A place that was made stays made. */
create or replace function places.set_lead(p_id uuid, p_state text, p_actor text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_state not in ('to_visit', 'not_here', 'dropped') then raise exception using errcode = 'PT409', message = 'Pick what you found'; end if;
  update places.lead set state = p_state, actor = p_actor, decided_at = case when p_state <> 'to_visit' then now() end where id = p_id and state <> 'done';
  if not found then raise exception using errcode = 'PT409', message = 'Someone already added a place for this one'; end if;
end $$;

/* As before, plus: lead (this place is the answer to it). */
create or replace function places.save_links(p_id text, p_links jsonb, p_actor text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare other text; made jsonb;
begin
  if coalesce(p_links, '{}') = '{}' then return; end if;
  for other in select jsonb_array_elements_text(coalesce(p_links -> 'another', '[]')) loop
    insert into places.place_not_duplicate (place_a, place_b, reason, actor)
      select least(p.id collate "C", p_id collate "C"), greatest(p.id collate "C", p_id collate "C"), 'Added as another one', p_actor from places.place p where p.id = other and p.id <> p_id on conflict do nothing;
  end loop;
  -- Taken off first, so "not there" can be kept for the place it was at.
  if p_links ? 'at' then perform places.save_link(p_id, p_links ->> 'at', p_actor, coalesce(nullif(btrim(p_reason), ''), 'On its own')); end if;
  for other in select jsonb_array_elements_text(coalesce(p_links -> 'not_at', '[]')) loop perform places.not_at(p_id, other, p_actor); end loop;
  for other in select jsonb_array_elements_text(coalesce(p_links -> 'not_here', '[]')) loop perform places.not_at(other, p_id, p_actor); end loop;
  for other in select jsonb_array_elements_text(coalesce(p_links -> 'here', '[]')) loop perform places.save_link(other, p_id, p_actor, p_reason); end loop;
  for made in select jsonb_array_elements(coalesce(p_links -> 'new', '[]')) loop perform places.add_here(p_id, made, p_actor); end loop;
  delete from places.place_facility f using places.facility_type k where f.place_id = p_id and k.slug = f.facility_type and k.own_type is not null
    and f.facility_type in (select jsonb_array_elements_text(coalesce(p_links -> 'no', '[]')));
  if nullif(p_links ->> 'lead', '') is not null then
    update places.lead set state = 'done', place_id = p_id, decided_at = now(), actor = p_actor where id = (p_links ->> 'lead')::uuid and state = 'to_visit';
    if not found then raise exception using errcode = 'PT409', message = 'Someone already answered this one. Close it and look again'; end if;
  end if;
end $$;

-- The three that came from a file before sources were kept. No licence is made up for them.
with s as (
  insert into places.source (name, permission, created_by) select 'Source not known', 'Not known: added before sources were kept', 'migration'
    where exists (select 1 from places.place where legacy_payload ->> 'dataSource' = 'import')
  on conflict (lower(btrim(name))) do update set name = excluded.name returning id)
update places.place p set source_id = s.id from s where p.legacy_payload ->> 'dataSource' = 'import' and p.source_id is null;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'places' and p.proname in ('add_leads', 'set_lead', 'save_links') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
