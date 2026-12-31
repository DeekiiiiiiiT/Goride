-- Roam Plug's cars use the same picture library as Roam Fleet: one picture per car and colour, made once.
-- A car asks for its picture whenever its catalogue match or its colour changes, whoever changed it.

alter table explorer.user_vehicle
  add column picture_id uuid references public.vehicle_picture(id) on delete set null,
  add column picture_look_at timestamptz;
comment on column explorer.user_vehicle.picture_id is 'The shared studio picture of this car in its colour.';
comment on column explorer.user_vehicle.picture_look_at is 'When to look for its picture. Empty: it has one, or there is nothing to look for yet.';

create index user_vehicle_picture_look on explorer.user_vehicle (picture_look_at) where picture_look_at is not null;
create index user_vehicle_picture on explorer.user_vehicle (picture_id) where picture_id is not null;

create function private.ask_for_car_picture() returns trigger language plpgsql set search_path to '' as $$
begin
  if tg_op = 'UPDATE' and new.catalog_variant_id is not distinct from old.catalog_variant_id
    and new.color is not distinct from old.color and new.removed_at is not distinct from old.removed_at then return new; end if;
  -- Also when it is removed: its picture can be deleted meanwhile, so a car put back looks again.
  new.picture_id := null;
  new.picture_look_at := case when new.removed_at is null and new.catalog_variant_id is not null and btrim(coalesce(new.color, '')) <> '' then now() end;
  return new;
end $$;
revoke all on function private.ask_for_car_picture() from public, anon, authenticated;
create trigger user_vehicle_ask_for_picture before insert or update of catalog_variant_id, color, removed_at on explorer.user_vehicle
  for each row execute function private.ask_for_car_picture();

update explorer.user_vehicle set picture_look_at = now() where removed_at is null and catalog_variant_id is not null and btrim(coalesce(color, '')) <> '';

-- For Dominion: the kinds of car on Roam Plug still without a picture. Only the car and how many, never whose.
create function explorer.cars_without_picture() returns table (make text, model text, color text, catalog_id uuid, status text, cars bigint)
language sql stable security definer set search_path to '' as $$
  select min(coalesce(c.make, v.make)), min(coalesce(c.model, v.model)), lower(btrim(coalesce(v.color, ''))), v.catalog_variant_id, p.status, count(*)
  from explorer.user_vehicle v
  left join public.vehicle_catalog c on c.id = v.catalog_variant_id
  left join public.vehicle_picture p on p.id = v.picture_id
  where v.removed_at is null and p.r2_key is null
  group by v.catalog_variant_id, case when v.catalog_variant_id is null then upper(btrim(coalesce(v.make, ''))) end, case when v.catalog_variant_id is null then upper(btrim(coalesce(v.model, ''))) end, lower(btrim(coalesce(v.color, ''))), p.status
  order by count(*) desc, 1, 2, 3 limit 200
$$;
revoke all on function explorer.cars_without_picture() from public, anon, authenticated;
grant execute on function explorer.cars_without_picture() to service_role;

-- The picture worker's minute: also when a Roam Plug car is waiting to be looked up.
create or replace function private.vehicle_picture_minute_tick() returns void language plpgsql security definer
set search_path to 'public', 'extensions', 'net', 'private' as $$
declare
  v_worker bigint;
  v_fill bigint;
  v_after text;
begin
  perform private.vehicle_picture_sweep_stuck();

  if exists (
    select 1 from public.vehicle_picture vp
    where vp.deleted_at is null and vp.status = 'queued' and vp.next_attempt_at is not null and vp.next_attempt_at <= now()
  )
  or exists (select 1 from explorer.user_vehicle uv where uv.picture_look_at <= now() and uv.removed_at is null)
  or private.vehicle_picture_cleanup_due() then
    v_worker := private.invoke_vehicle_picture_worker();
  end if;

  if private.vehicle_picture_fill_cursor_set() then
    if not private.vehicle_picture_fill_cursor_fresh() then
      perform private.vehicle_picture_fill_cursor_clear();
    elsif private.vehicle_picture_worker_lease_free() then
      select kv.value->'vehicle_picture_fill_cursor'->>'afterId' into v_after
      from public.kv_store_37f42386 kv
      where kv.key = 'vehicle_pictures:settings';
      v_fill := private.invoke_vehicle_picture_fill(v_after);
    end if;
  end if;
end;
$$;
