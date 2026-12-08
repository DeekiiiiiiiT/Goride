-- PASTE into Supabase SQL editor (project csfllzzastacofsvcdsc). Safe to run twice.

-- Jobs: "Same job — keep this one" (docs/jobs-section-full-review.md, Compare screen).
-- Merging job B into job A: B's name becomes another name for A (part_term_synonym), every
-- template / schedule / part / May-need / section link of B moves to A (rows that would clash
-- stay on B), then B is retired. Old service logs keep B. Every move is recorded so it can be undone.

create table if not exists public.maintenance_job_merge (
  id uuid primary key default gen_random_uuid(),
  kept_id uuid not null references public.maintenance_service_categories(id) on delete cascade,
  merged_id uuid not null references public.maintenance_service_categories(id) on delete cascade,
  merged_name text not null,
  alias_term text,
  moved jsonb not null default '[]'::jsonb,
  saved jsonb not null default '[]'::jsonb,
  skipped int not null default 0,
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  check (kept_id <> merged_id)
);

create index if not exists maintenance_job_merge_kept_idx on public.maintenance_job_merge (kept_id);
create index if not exists maintenance_job_merge_merged_idx on public.maintenance_job_merge (merged_id);

alter table public.maintenance_job_merge enable row level security;
revoke all on public.maintenance_job_merge from anon, authenticated;
grant select, insert, update on public.maintenance_job_merge to service_role;

create or replace function public.maintenance_job_merge(p_from uuid, p_into uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_from record;
  v_into record;
  v_moved jsonb := '[]'::jsonb;
  v_saved jsonb := '[]'::jsonb;
  v_skipped int := 0;
  v_alias text;
  v_merge uuid;
  v_n int;
  t record;
  r record;
begin
  if p_from = p_into then raise exception 'Pick two different jobs.'; end if;
  select id, name, status, is_part, kind into v_from from public.maintenance_service_categories where id = p_from;
  select id, name, status, is_part, kind into v_into from public.maintenance_service_categories where id = p_into;
  if v_from.id is null or v_into.id is null or v_from.kind <> 'component' or v_into.kind <> 'component' then
    raise exception 'Job not found';
  end if;
  if v_from.status <> 'active' or v_into.status <> 'active' then
    raise exception 'Both jobs must be active.';
  end if;
  if coalesce(v_from.is_part, false) <> coalesce(v_into.is_part, false) then
    raise exception 'One is a part and one is a service, so they cannot be merged.';
  end if;

  -- (table, column, key, extra filter that keeps a row from linking a job to itself)
  for t in
    select * from (values
      ('maintenance_task_templates', 'component_id', 'id', ''),
      ('catalog_task', 'component_id', 'id', ''),
      ('vehicle_component_schedule', 'category_id', 'id', ''),
      ('maintenance_job_item', 'job_id', 'id', ' and part_type_id is distinct from $3'),
      ('maintenance_job_item', 'part_type_id', 'id', ' and job_id is distinct from $3'),
      ('maintenance_job_relations', 'from_category_id', 'id', ' and to_category_id is distinct from $3'),
      ('maintenance_job_relations', 'to_category_id', 'id', ' and from_category_id is distinct from $3'),
      ('maintenance_job_section_members', 'category_id', 'id', ''),
      ('part_master', 'maintenance_component_id', 'id', ''),
      ('vehicle_oe_number', 'maintenance_component_id', 'id', ''),
      ('platform_component_link', 'maintenance_component_id', 'id', ''),
      ('part_term_synonym', 'maintenance_component_id', 'term', ''),
      ('part_maker_word', 'maintenance_component_id', 'id', ''),
      ('spec_key', 'component_id', 'key', ''),
      ('spec_key', 'maintenance_component_id', 'key', ''),
      ('catalog_component_applicability', 'component_id', 'id', ''),
      ('part_picture', 'component_id', 'id', ''),
      ('part_type_spec_field', 'part_type_id', 'id', ''),
      ('maintenance_package_categories', 'category_id', 'id', ''),
      ('maintenance_inspection_items', 'component_id', 'id', '')
    ) as v(tbl, col, pk, extra)
  loop
    for r in execute format('select %I::text as k from public.%I where %I = $1', t.pk, t.tbl, t.col) using p_from
    loop
      begin
        execute format('update public.%I set %I = $3 where %I::text = $2 and %I = $1' || t.extra, t.tbl, t.col, t.pk, t.col)
          using p_from, r.k, p_into;
        get diagnostics v_n = row_count;
        if v_n > 0 then
          v_moved := v_moved || jsonb_build_object('t', t.tbl, 'c', t.col, 'p', t.pk, 'k', r.k);
        else
          v_skipped := v_skipped + 1;
        end if;
      exception when others then
        -- Already there on the kept job (or a guard refused it): leave this one on the old job.
        v_skipped := v_skipped + 1;
      end;
    end loop;
  end loop;

  -- What retiring removes from the old job is kept, so undo can put it back.
  select v_saved || coalesce(jsonb_agg(jsonb_build_object('t', 'maintenance_job_section_members', 'row', to_jsonb(m))), '[]'::jsonb)
    into v_saved from public.maintenance_job_section_members m where m.category_id = p_from;
  select v_saved || coalesce(jsonb_agg(jsonb_build_object('t', 'maintenance_job_relations', 'row', to_jsonb(x))), '[]'::jsonb)
    into v_saved from public.maintenance_job_relations x where x.from_category_id = p_from or x.to_category_id = p_from;

  -- The old name becomes another name for the kept job.
  v_alias := lower(btrim(regexp_replace(v_from.name, '\s+', ' ', 'g')));
  if v_alias <> '' and v_alias <> lower(btrim(v_into.name)) then
    insert into public.part_term_synonym (term, maintenance_component_id, canonical, added_by, added_at, reason)
    values (v_alias, p_into, v_into.name, 'owner', now(), 'Merged job: ' || v_from.name)
    on conflict (term) do nothing;
    if not found then
      -- The name was already a term; point it at the kept job if it pointed at the old one.
      update public.part_term_synonym set maintenance_component_id = p_into
      where term = v_alias and maintenance_component_id = p_from;
      v_alias := null;
    end if;
  else
    v_alias := null;
  end if;

  perform public.maintenance_job_retire_cascade(p_from);

  insert into public.maintenance_job_merge (kept_id, merged_id, merged_name, alias_term, moved, saved, skipped)
  values (p_into, p_from, v_from.name, v_alias, v_moved, v_saved, v_skipped)
  returning id into v_merge;

  return jsonb_build_object('mergeId', v_merge, 'moved', jsonb_array_length(v_moved), 'skipped', v_skipped);
end;
$function$;

create or replace function public.maintenance_job_merge_undo(p_merge uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  m record;
  e jsonb;
  v_back int := 0;
  v_n int;
begin
  select * into m from public.maintenance_job_merge where id = p_merge;
  if m.id is null then raise exception 'Merge not found'; end if;
  if m.undone_at is not null then raise exception 'This merge was already undone.'; end if;

  update public.maintenance_service_categories
  set status = 'active', retired_at = null, updated_at = now()
  where id = m.merged_id;

  for e in select * from jsonb_array_elements(m.moved)
  loop
    begin
      execute format('update public.%I set %I = $1 where %I::text = $2 and %I = $3', e->>'t', e->>'c', e->>'p', e->>'c')
        using m.merged_id, e->>'k', m.kept_id;
      get diagnostics v_n = row_count;
      v_back := v_back + v_n;
    exception when others then
      null;
    end;
  end loop;

  for e in select * from jsonb_array_elements(m.saved)
  loop
    begin
      execute format('insert into public.%I select * from jsonb_populate_record(null::public.%I, $1) on conflict do nothing', e->>'t', e->>'t')
        using e->'row';
    exception when others then
      null;
    end;
  end loop;

  if m.alias_term is not null then
    delete from public.part_term_synonym
    where term = m.alias_term and maintenance_component_id = m.kept_id and reason = 'Merged job: ' || m.merged_name;
  end if;

  update public.maintenance_job_merge set undone_at = now() where id = p_merge;
  return jsonb_build_object('movedBack', v_back);
end;
$function$;

revoke all on function public.maintenance_job_merge(uuid, uuid) from public, anon, authenticated;
revoke all on function public.maintenance_job_merge_undo(uuid) from public, anon, authenticated;
grant execute on function public.maintenance_job_merge(uuid, uuid) to service_role;
grant execute on function public.maintenance_job_merge_undo(uuid) to service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261208183129', 'job_merge') ON CONFLICT (version) DO NOTHING;
