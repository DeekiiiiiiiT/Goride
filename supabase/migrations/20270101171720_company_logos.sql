-- Dominion → Logos: one list of every company that needs a logo (docs/plans/dominion-logos.md).
-- Car makers keep theirs in public.catalog_maker and banks, gas stations and other places in places.brand, where the apps
-- already read them. Ride apps and parts brands had nowhere to keep one: that is this table.

create table if not exists public.company_logo (
  kind text not null check (kind in ('ride_app', 'part_brand')),
  name text not null check (btrim(name) <> ''),
  aliases text[] not null default '{}',
  logo_storage_path text,
  updated_at timestamptz not null default now(),
  primary key (kind, name)
);
create unique index if not exists company_logo_kind_name_lower on public.company_logo (kind, lower(name));
alter table public.company_logo enable row level security;
revoke all on table public.company_logo from public, anon, authenticated;
grant select, insert, update, delete on table public.company_logo to service_role;

insert into public.company_logo (kind, name) values ('ride_app', 'Uber'), ('ride_app', 'inDrive') on conflict do nothing;

-- Every company, with or without a logo. logo = a storage key or a full web address (places.brand keeps addresses).
create or replace function public.company_logo_list()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with makers as (
    select btrim(v.make) as make, count(*) as uses
    from public.vehicle_catalog v
    where coalesce(v.status, 'active') = 'active' and btrim(coalesce(v.make, '')) <> ''
    group by btrim(v.make)
  ), part_makers as (
    select btrim(p.manufacturer) as name, count(*) as uses
    from public.part_master p
    where btrim(coalesce(p.manufacturer, '')) <> ''
      and not exists (select 1 from makers m where lower(m.make) = lower(btrim(p.manufacturer)))
    group by btrim(p.manufacturer)
  ), part_names as (
    -- One line per brand, however its capitals were typed.
    select min(name) as name, sum(uses)::bigint as uses from part_makers group by lower(name)
  ), everyone as (
    select 'car_maker' as grp, m.make as id, m.make as name, '{}'::text[] as aliases, c.logo_storage_path as logo, m.uses
    from makers m left join lateral (
      select k.logo_storage_path from public.catalog_maker k where lower(k.make) = lower(m.make)
      order by (k.logo_storage_path is null), k.make limit 1
    ) c on true
    union all
    select case when 'gas_station' = any (b.place_types) then 'gas_station' when 'atm' = any (b.place_types) then 'bank' else 'place' end,
      b.id::text, b.name, coalesce(b.aliases, '{}'), nullif(btrim(b.logo_url), ''),
      (select count(*) from places.place p where p.brand_id = b.id)
    from places.brand b
    where b.active and b.slug <> 'independent'
    union all
    select 'part_brand', coalesce(l.name, n.name), coalesce(l.name, n.name), coalesce(l.aliases, '{}'), l.logo_storage_path, coalesce(n.uses, 0)
    from part_names n full join (select * from public.company_logo where kind = 'part_brand') l on lower(l.name) = lower(n.name)
    union all
    select 'ride_app', l.name, l.name, l.aliases, l.logo_storage_path, 0 from public.company_logo l where l.kind = 'ride_app'
  )
  select coalesce(jsonb_agg(jsonb_build_object('group', grp, 'id', id, 'name', name, 'aliases', to_jsonb(aliases), 'logo', logo, 'uses', uses)
    order by grp, lower(name)), '[]'::jsonb)
  from everyone;
$$;

-- Keeps (or, with no key, takes away) one company's logo. Gives back the one it had, so its file can be deleted.
create or replace function public.company_logo_save(p_group text, p_id text, p_key text, p_url text, p_actor uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  was text;
  wanted text := btrim(coalesce(p_id, ''));
  found_name text;
begin
  if p_group = 'car_maker' then
    select btrim(v.make) into found_name from public.vehicle_catalog v where lower(btrim(v.make)) = lower(wanted) limit 1;
    if found_name is null then raise exception 'That company was not found' using errcode = 'P0002'; end if;
    perform pg_advisory_xact_lock(hashtext('company_logo:' || lower(found_name)));
    select k.logo_storage_path into was from public.catalog_maker k where lower(k.make) = lower(found_name)
      order by (k.logo_storage_path is null), k.make limit 1;
    update public.catalog_maker k set logo_storage_path = p_key, updated_at = now() where lower(k.make) = lower(found_name);
    if not found then insert into public.catalog_maker (make, logo_storage_path) values (found_name, p_key); end if;
  elsif p_group in ('bank', 'gas_station', 'place') then
    select b.logo_url, b.name into was, found_name from places.brand b
      where b.id::text = wanted and b.active and b.slug <> 'independent' for update;
    if found_name is null then raise exception 'That company was not found' using errcode = 'P0002'; end if;
    -- The same way the Categories page saves it, so it shows in that page's History.
    perform places.save_taxonomy('brand', wanted, jsonb_build_object('logo_url', coalesce(p_url, '')),
      case when p_key is null then 'Logo removed on the Logos page' else 'Logo changed on the Logos page' end, p_actor);
  elsif p_group in ('ride_app', 'part_brand') then
    perform pg_advisory_xact_lock(hashtext('company_logo:' || p_group || lower(wanted)));
    select l.name, l.logo_storage_path into found_name, was from public.company_logo l where l.kind = p_group and lower(l.name) = lower(wanted);
    if found_name is not null then
      update public.company_logo l set logo_storage_path = p_key, updated_at = now() where l.kind = p_group and l.name = found_name;
    elsif p_group = 'part_brand' and exists (select 1 from public.part_master p where lower(btrim(p.manufacturer)) = lower(wanted)) then
      insert into public.company_logo (kind, name, logo_storage_path) values (p_group, wanted, p_key);
    else
      raise exception 'That company was not found' using errcode = 'P0002';
    end if;
  else
    raise exception 'That group was not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object('was', was);
end;
$$;

revoke all on function public.company_logo_list() from public, anon, authenticated;
revoke all on function public.company_logo_save(text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.company_logo_list() to service_role;
grant execute on function public.company_logo_save(text, text, text, text, uuid) to service_role;
