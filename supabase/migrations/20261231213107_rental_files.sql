-- Fleet rental, part 5: files. Every photo sent is noted the moment it arrives. Two days later the file job deletes it if nothing
-- uses it (a form that was never saved), and it deletes files whose keeping time is over.
-- Plan: docs/plans/fleet-rental.md (section 8.5).

alter table fleet.rental_file_purges add column not_before timestamptz not null default now();
create index rental_file_purges_due on fleet.rental_file_purges (not_before);

create or replace function fleet.rental_file_used(p_org uuid, p_file text) returns boolean
language sql stable set search_path to '' as $$
  select exists (select 1 from fleet.renters n where n.organization_id = p_org and p_file in (n.licence_front_file, n.licence_back_file, n.passport_file))
    or exists (select 1 from fleet.rental_photos p where p.organization_id = p_org and p.file = p_file)
    or exists (select 1 from fleet.rental_payments p where p.organization_id = p_org and p.file = p_file)
    or exists (select 1 from fleet.rental_car_terms t where t.organization_id = p_org and t.insurance_file = p_file)
    or exists (select 1 from fleet.rental_handovers h where h.organization_id = p_org and (h.signatures @> jsonb_build_array(jsonb_build_object('file', p_file)) or h.marks @> jsonb_build_array(jsonb_build_object('file', p_file)) or position(p_file in h.draft::text) > 0))
$$;

create or replace function public.svc_rental_file_sent(p_org uuid, p_file text) returns void
language sql security definer set search_path to '' as $$
  insert into fleet.rental_file_purges (file, organization_id, not_before) values (p_file, p_org, now() + interval '2 days') on conflict (file) do nothing
$$;

-- The next files to delete. A file that is in use comes off the list; it goes back on when its keeping time is over.
create or replace function public.svc_rental_files_due(p_most integer) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v jsonb;
begin
  with due as (select q.file, fleet.rental_file_used(q.organization_id, q.file) as used from fleet.rental_file_purges q where q.not_before <= now() order by q.not_before limit least(500, greatest(1, p_most))),
  kept as (delete from fleet.rental_file_purges q using due where q.file = due.file and due.used)
  select coalesce(jsonb_agg(due.file) filter (where not due.used), '[]'::jsonb) into v from due;
  return v;
end $$;

create or replace function public.svc_rental_files_gone(p_files text[]) returns integer
language sql security definer set search_path to '' as $$
  with gone as (delete from fleet.rental_file_purges where file = any (p_files) returning 1) select count(*)::integer from gone
$$;

revoke all on function fleet.rental_file_used(uuid, text) from public, anon, authenticated;
revoke all on function public.svc_rental_file_sent(uuid, text) from public, anon, authenticated;
revoke all on function public.svc_rental_files_due(integer) from public, anon, authenticated;
revoke all on function public.svc_rental_files_gone(text[]) from public, anon, authenticated;
grant execute on function public.svc_rental_file_sent(uuid, text), public.svc_rental_files_due(integer), public.svc_rental_files_gone(text[]) to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'rental-files';
    perform cron.schedule('rental-files', '45 5 * * *', $job$select private.call_edge_job('rental-files', 'fleet-ops/rentals/file-job', 120000)$job$);
  end if;
end $$;
