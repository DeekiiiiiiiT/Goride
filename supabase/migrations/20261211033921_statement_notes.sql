-- Financial statements, build step 1 (docs/financial-statements-plan.md §3.3):
-- "Your own notes" on the Notes tab, one note per company and statement period.
-- Only the fleet-ops server reads or writes it (service role, through the two functions).

create table if not exists fleet.statement_notes (
  organization_id uuid not null,
  period_from date not null,
  period_to date not null,
  body text not null default '',
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (organization_id, period_from, period_to),
  constraint statement_notes_dates check (period_to >= period_from),
  constraint statement_notes_body_len check (char_length(body) <= 4000)
);

alter table fleet.statement_notes enable row level security;
revoke all on fleet.statement_notes from public, anon, authenticated;
grant select, insert, update, delete on fleet.statement_notes to service_role;

create or replace function public.svc_fs_note_get(p_org uuid, p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path to 'fleet', 'public'
as $$
  select coalesce(
    (select jsonb_build_object('body', n.body, 'updatedAt', n.updated_at)
       from fleet.statement_notes n
      where n.organization_id = p_org and n.period_from = p_from and n.period_to = p_to),
    jsonb_build_object('body', '', 'updatedAt', null)
  )
$$;

create or replace function public.svc_fs_note_save(p_org uuid, p_from date, p_to date, p_body text, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'fleet', 'public'
as $$
declare
  v_body text := left(coalesce(p_body, ''), 4000);
  v_at timestamptz;
begin
  if p_org is null or p_from is null or p_to is null or p_to < p_from then
    raise exception 'statement note needs a company and a period';
  end if;
  if btrim(v_body) = '' then
    delete from fleet.statement_notes
     where organization_id = p_org and period_from = p_from and period_to = p_to;
    return jsonb_build_object('body', '', 'updatedAt', null);
  end if;
  insert into fleet.statement_notes as n (organization_id, period_from, period_to, body, updated_by, updated_at)
  values (p_org, p_from, p_to, v_body, p_user, now())
  on conflict (organization_id, period_from, period_to)
  do update set body = excluded.body, updated_by = excluded.updated_by, updated_at = now()
  returning n.updated_at into v_at;
  return jsonb_build_object('body', v_body, 'updatedAt', v_at);
end
$$;

revoke all on function public.svc_fs_note_get(uuid, date, date) from public, anon, authenticated;
revoke all on function public.svc_fs_note_save(uuid, date, date, text, uuid) from public, anon, authenticated;
grant execute on function public.svc_fs_note_get(uuid, date, date) to service_role;
grant execute on function public.svc_fs_note_save(uuid, date, date, text, uuid) to service_role;
