-- Jobs merge, review fixes (docs/jobs-section-full-review.md §7 Rev 8).
-- 1. A service rule (maintenance_task_templates) or catalogue task (catalog_task) only moves to the
--    kept job when the kept job has none for the same car scope; otherwise it stays on the old job.
-- 2. A car that tracked both jobs: the kept job's schedule row takes the old row's "last done" when
--    that is newer, and its due point is worked out again. Undo puts the kept row back.
-- 3. The result says whether the old name was saved as another name (aliasAdded).
-- 4. Undo is refused once the kept job is no longer active.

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
  v_alias_added boolean := false;
  v_merge uuid;
  v_n int;
  t record;
  r record;
  o record;
  k record;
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

  -- Car schedules: move a row when the car doesn't track the kept job yet; otherwise the kept row
  -- takes the newer "last done" and the old row stays on the retired job.
  for o in select * from public.vehicle_component_schedule s where s.category_id = p_from
  loop
    select * into k from public.vehicle_component_schedule s
    where s.organization_id = o.organization_id and s.vehicle_id = o.vehicle_id
      and s.category_id = p_into and s.position is not distinct from o.position
    limit 1;
    if k.id is null then
      begin
        update public.vehicle_component_schedule set category_id = p_into where id = o.id and category_id = p_from;
        get diagnostics v_n = row_count;
        if v_n > 0 then
          v_moved := v_moved || jsonb_build_object('t', 'vehicle_component_schedule', 'c', 'category_id', 'p', 'id', 'k', o.id::text);
        else
          v_skipped := v_skipped + 1;
        end if;
      exception when others then
        v_skipped := v_skipped + 1;
      end;
    else
      v_skipped := v_skipped + 1;
      if (o.last_performed_date is not null or o.last_performed_km is not null)
        and (
          (k.last_performed_date is null and k.last_performed_km is null)
          or coalesce(o.last_performed_date, date '0001-01-01') > coalesce(k.last_performed_date, date '0001-01-01')
          or (o.last_performed_date is not distinct from k.last_performed_date
              and coalesce(o.last_performed_km, -1) > coalesce(k.last_performed_km, -1))
        )
      then
        v_saved := v_saved || jsonb_build_object('t', 'sched_restore', 'id', k.id,
          'km', k.last_performed_km, 'date', k.last_performed_date, 'source', k.last_performed_source);
        update public.vehicle_component_schedule
        set last_performed_km = o.last_performed_km,
            last_performed_date = o.last_performed_date,
            last_performed_source = o.last_performed_source,
            updated_at = now()
        where id = k.id;
        begin
          perform public.mm_recompute_schedule_row(k.organization_id, k.vehicle_id, p_into, k.position, k.id);
        exception when others then
          null;
        end;
      end if;
    end if;
  end loop;

  -- (table, column, key, extra filter on the row being moved, aliased x)
  for t in
    select * from (values
      ('maintenance_task_templates', 'component_id', 'id',
        ' and not exists (select 1 from public.maintenance_task_templates y where y.component_id = $3 and y.archived_at is null'
        || ' and y.template_scope is not distinct from x.template_scope and y.vehicle_catalog_id is not distinct from x.vehicle_catalog_id'
        || ' and y.engine_family_id is not distinct from x.engine_family_id and y.platform_id is not distinct from x.platform_id)'),
      ('catalog_task', 'component_id', 'id',
        ' and not exists (select 1 from public.catalog_task y where y.component_id = $3'
        || ' and y.vehicle_catalog_id is not distinct from x.vehicle_catalog_id and y.kind is not distinct from x.kind)'),
      ('maintenance_job_item', 'job_id', 'id', ' and x.part_type_id is distinct from $3'),
      ('maintenance_job_item', 'part_type_id', 'id', ' and x.job_id is distinct from $3'),
      ('maintenance_job_relations', 'from_category_id', 'id', ' and x.to_category_id is distinct from $3'),
      ('maintenance_job_relations', 'to_category_id', 'id', ' and x.from_category_id is distinct from $3'),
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
        execute format('update public.%I as x set %I = $3 where x.%I::text = $2 and x.%I = $1' || t.extra, t.tbl, t.col, t.pk, t.col)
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

  -- The old name becomes another name for the kept job (unless that word already belongs to a job).
  v_alias := lower(btrim(regexp_replace(v_from.name, '\s+', ' ', 'g')));
  if v_alias <> '' and v_alias <> lower(btrim(regexp_replace(v_into.name, '\s+', ' ', 'g'))) then
    insert into public.part_term_synonym (term, maintenance_component_id, canonical, added_by, added_at, reason)
    values (v_alias, p_into, v_into.name, 'owner', now(), 'Merged job: ' || v_from.name)
    on conflict (term) do nothing;
    if found then
      v_alias_added := true;
    else
      -- Already a word: it counts as saved only if it now points at the kept job.
      v_alias_added := exists (select 1 from public.part_term_synonym s where s.term = v_alias and s.maintenance_component_id = p_into);
      v_alias := null;
    end if;
  else
    v_alias := null;
  end if;

  perform public.maintenance_job_retire_cascade(p_from);

  insert into public.maintenance_job_merge (kept_id, merged_id, merged_name, alias_term, moved, saved, skipped)
  values (p_into, p_from, v_from.name, v_alias, v_moved, v_saved, v_skipped)
  returning id into v_merge;

  return jsonb_build_object('mergeId', v_merge, 'moved', jsonb_array_length(v_moved), 'skipped', v_skipped, 'aliasAdded', v_alias_added);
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
  s record;
  v_back int := 0;
  v_n int;
begin
  select * into m from public.maintenance_job_merge where id = p_merge;
  if m.id is null then raise exception 'Merge not found'; end if;
  if m.undone_at is not null then raise exception 'This merge was already undone.'; end if;
  if not exists (select 1 from public.maintenance_service_categories c where c.id = m.kept_id and c.status = 'active') then
    raise exception 'Undo is not possible: the kept job was retired or merged since.';
  end if;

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
      if e->>'t' = 'sched_restore' then
        update public.vehicle_component_schedule
        set last_performed_km = (e->>'km')::numeric,
            last_performed_date = (e->>'date')::date,
            last_performed_source = e->>'source',
            updated_at = now()
        where id = (e->>'id')::uuid
        returning organization_id, vehicle_id, category_id, position, id into s;
        if s.id is not null then
          perform public.mm_recompute_schedule_row(s.organization_id, s.vehicle_id, s.category_id, s.position, s.id);
        end if;
      else
        execute format('insert into public.%I select * from jsonb_populate_record(null::public.%I, $1) on conflict do nothing', e->>'t', e->>'t')
          using e->'row';
      end if;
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

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261208205405', 'job_merge_clashes') ON CONFLICT (version) DO NOTHING;
