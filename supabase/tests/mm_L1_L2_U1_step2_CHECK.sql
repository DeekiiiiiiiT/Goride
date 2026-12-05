-- ============================================================================
-- Step 2 check — L1 (dropped values kept), L2 (allowed grades kept), U1 (an upload can never sit stuck).
-- Run on the GoRide project (csfllzzastacofsvcdsc) AFTER docs/manuals_step2_LIVE_apply.sql is pasted.
-- Everything runs inside one transaction that is ROLLED BACK at the end: nothing is kept and no live value changes.
--
-- What it proves:
--   L1  the page job has rows_dropped; it is NULL for a page nobody counted (never 0), a read page stores its dropped
--       count, and a re-read clears it. The column has no default, so no old page can turn into a 0.
--   L2  approving a value with `also` keeps `value` one grade and writes "Also allowed: 5W-30, 10W-30" into
--       source_note — on the catalog_spec_value branch AND on the vehicle_catalog column branch.
--   U1  one call marks a book uploaded, queues its pages and stamps the cars it added, atomically; a page outside the
--       book is refused; a book left "reading" with no jobs after 15 minutes is found, stopped with a plain reason,
--       and never stopped again once it is no longer reading.
-- An error stops the script; a PASS line is printed at the end.
-- ============================================================================

begin;

do $check$
declare
  v_job record;
  v_book uuid;
  v_page integer;
  v_rows_dropped integer;
  v_status text;
  v_default text;

  v_car uuid;
  v_row uuid;
  v_spec_value text;
  v_note text;
  v_target text;
  v_written integer;
  v_refused integer;
  v_rec record;

  v_test_book uuid;
  v_pages integer[];
  v_first_pages integer[];
  v_jobs integer;
  v_car_added uuid;
  v_stamped text;
  v_reason text;
  v_stopped boolean;
  v_found boolean;
  v_raised boolean;
begin
  -- ==========================================================================
  -- L1 (CR-03): the dropped count is kept on the page job
  -- ==========================================================================
  select c.column_default, c.is_nullable into v_default, v_status
  from information_schema.columns c
  where c.table_schema = 'public'
    and c.table_name = 'maintenance_manual_page_job'
    and c.column_name = 'rows_dropped';
  if not found then
    raise exception 'CHECK FAILED (L1): maintenance_manual_page_job.rows_dropped does not exist.';
  end if;
  -- No default and nullable: an old page stays NULL ("not counted"), it never becomes 0.
  if v_default is not null then
    raise exception 'CHECK FAILED (L1): rows_dropped has a default (%), so old pages would read as 0.', v_default;
  end if;
  if v_status <> 'YES' then
    raise exception 'CHECK FAILED (L1): rows_dropped must be nullable (got is_nullable=%).', v_status;
  end if;

  -- A real page of a real book, put back to "reading" so this check can finish it. Rolled back at the end.
  select j.id, j.manual_id, j.page_no into v_job
  from public.maintenance_manual_page_job j
  where j.status = 'done'
  order by j.id
  limit 1;
  if v_job.id is null then
    raise exception 'CHECK FAILED (L1): no finished page job exists to test with.';
  end if;

  update public.maintenance_manual_page_job set status = 'reading', rows_dropped = null where id = v_job.id;

  -- The reader found no storable row and threw five values away: done, 0 rows, 5 dropped.
  perform public.maintenance_manual_finish_page(v_job.id, 'done', 0, null, null, 5);
  select rows_found, rows_dropped into v_jobs, v_rows_dropped
  from public.maintenance_manual_page_job where id = v_job.id;
  if v_jobs is distinct from 0 then
    raise exception 'CHECK FAILED (L1): rows_found is %, not 0.', coalesce(v_jobs::text, 'null');
  end if;
  if v_rows_dropped is distinct from 5 then
    raise exception 'CHECK FAILED (L1): rows_dropped is %, not 5.', coalesce(v_rows_dropped::text, 'null');
  end if;

  -- Reading the page again clears the old count: it has not been read in this round yet.
  perform public.maintenance_manual_queue_pages(v_job.manual_id, array[v_job.page_no]);
  select rows_dropped, status into v_rows_dropped, v_status
  from public.maintenance_manual_page_job where id = v_job.id;
  if v_rows_dropped is not null then
    raise exception 'CHECK FAILED (L1): a re-queued page still carries rows_dropped=%.', v_rows_dropped;
  end if;
  if v_status <> 'queued' then
    raise exception 'CHECK FAILED (L1): the re-queued page is %, not queued.', v_status;
  end if;

  -- ==========================================================================
  -- L2 (CR-04): the maker's other allowed grades reach source_note
  -- ==========================================================================

  -- (a) the catalog_spec_value branch: a grade with two alternatives.
  v_book := null;
  for v_rec in
    select distinct r.manual_id as book, v.car
    from public.maintenance_manual_spec_row r
    cross join lateral unnest(r.version_ids) as v(car)
    where r.status = 'draft'
      and public.mm_manual_covers_car(r.manual_id, v.car) is null
      and not exists (
        select 1 from public.maintenance_manual_spec_row a
        where a.manual_id = r.manual_id
          and a.status = 'active'
          and a.kind = 'fluid'
          and public.mm_spec_key_for(a.key, a.applies_to) = 'engine_oil_grade'
          and v.car = any (a.version_ids)
          and private.mm_spec_value_core(coalesce(a.value ->> 'value', ''))
              <> private.mm_spec_value_core('0W-20')
      )
    order by r.manual_id
    limit 80
  loop
    insert into public.maintenance_manual_spec_row (manual_id, evidence_page, kind, key, value, applies_to, version_ids)
    values (v_rec.book, 1, 'fluid', 'engine_oil_grade',
            '{"value":"0W-20","also":["5W-30","10W-30"]}', null, array[v_rec.car])
    returning id into v_row;

    if public.mm_newer_edition_value(v_row, v_rec.car) is null then
      v_book := v_rec.book;
      v_car := v_rec.car;
      exit;
    end if;
    delete from public.maintenance_manual_spec_row where id = v_row;
  end loop;
  if v_book is null then
    raise exception 'CHECK FAILED (L2): no live book + car pair was found to approve a grade on.';
  end if;

  v_written := 0;
  v_refused := 0;
  for v_rec in select * from public.maintenance_manual_spec_approve(v_row, null::uuid[], null::uuid) loop
    if v_rec.refused_reason is null then
      v_written := v_written + 1;
    else
      v_refused := v_refused + 1;
      v_reason := v_rec.refused_reason;
    end if;
  end loop;
  if v_written <> 1 then
    raise exception 'CHECK FAILED (L2): the grade was written to % cars, not 1 (refused: %).', v_written, coalesce(v_reason, 'none');
  end if;

  select s.value, s.source_note into v_spec_value, v_note
  from public.catalog_spec_value s
  where s.scope = 'variant' and s.spec_key = 'engine_oil_grade' and s.vehicle_catalog_id = v_car;
  if v_spec_value is distinct from '0W-20' then
    raise exception 'CHECK FAILED (L2): the approved value is %, not the one grade 0W-20.', coalesce(v_spec_value, 'null');
  end if;
  if position('Also allowed: 5W-30, 10W-30' in coalesce(v_note, '')) = 0 then
    raise exception 'CHECK FAILED (L2): source_note does not keep the allowed grades: %', coalesce(v_note, 'null');
  end if;

  -- (b) the vehicle_catalog column branch: oil capacity, with one alternative.
  v_book := null;
  v_row := null;
  for v_rec in
    select distinct r.manual_id as book, v.car
    from public.maintenance_manual_spec_row r
    cross join lateral unnest(r.version_ids) as v(car)
    where r.status = 'draft'
      and public.mm_manual_covers_car(r.manual_id, v.car) is null
      and not exists (
        select 1 from public.maintenance_manual_spec_row a
        where a.manual_id = r.manual_id
          and a.status = 'active'
          and a.kind = 'fluid'
          and public.mm_spec_key_for(a.key, a.applies_to) = 'engine_oil_capacity_l'
          and v.car = any (a.version_ids)
          and private.mm_spec_value_core(coalesce(a.value ->> 'value', ''))
              <> private.mm_spec_value_core('4.6')
      )
    order by r.manual_id
    limit 80
  loop
    insert into public.maintenance_manual_spec_row (manual_id, evidence_page, kind, key, value, applies_to, version_ids)
    values (v_rec.book, 2, 'fluid', 'engine_oil_capacity_l',
            '{"value":"4.6","also":["5W-30"]}', null, array[v_rec.car])
    returning id into v_row;

    if public.mm_newer_edition_value(v_row, v_rec.car) is null then
      v_book := v_rec.book;
      v_car := v_rec.car;
      exit;
    end if;
    delete from public.maintenance_manual_spec_row where id = v_row;
    v_row := null;
  end loop;
  if v_book is null or v_row is null then
    raise exception 'CHECK FAILED (L2): no live book + car pair was found to approve a capacity on.';
  end if;

  -- The column branch only adds the note to a named spec the version already keeps; make sure there is one.
  if not exists (
    select 1 from public.catalog_spec_value s
    where s.scope = 'variant' and s.spec_key = 'engine_oil_capacity_l' and s.vehicle_catalog_id = v_car
  ) then
    -- A confirmed value needs a source link (catalog_spec_value_evidence_needed). Test-only; rolled back.
    insert into public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, trust, trust_route, evidence_url)
    values ('engine_oil_capacity_l', 'variant', v_car, '4.4', 'confirmed', 'maker_document', 'r2:private/check-only.pdf');
  end if;

  v_written := 0;
  v_refused := 0;
  v_reason := null;
  for v_rec in select * from public.maintenance_manual_spec_approve(v_row, null::uuid[], null::uuid) loop
    if v_rec.refused_reason is null then
      v_written := v_written + 1;
      v_target := v_rec.target_table;
    else
      v_refused := v_refused + 1;
      v_reason := v_rec.refused_reason;
    end if;
  end loop;
  if v_written <> 1 or coalesce(v_target, '') <> 'vehicle_catalog' then
    raise exception 'CHECK FAILED (L2): the capacity went to % (target %) instead of the catalogue column (refused: %).',
      v_written, coalesce(v_target, 'none'), coalesce(v_reason, 'none');
  end if;

  select s.value, s.source_note into v_spec_value, v_note
  from public.catalog_spec_value s
  where s.scope = 'variant' and s.spec_key = 'engine_oil_capacity_l' and s.vehicle_catalog_id = v_car;
  if position('Also allowed: 5W-30' in coalesce(v_note, '')) = 0 then
    raise exception 'CHECK FAILED (L2, column branch): source_note does not keep the allowed grade: %', coalesce(v_note, 'null');
  end if;

  -- ==========================================================================
  -- U1 (CR-07): one call marks the book uploaded, queues its pages and stamps its cars
  -- ==========================================================================
  select m.platform_id, m.market, m.page_count, m.page_from, m.page_to, m.pages
    into v_rec
  from public.maintenance_manual m
  order by m.created_at
  limit 1;
  v_pages := v_rec.pages;
  v_page := least(3, cardinality(v_pages));
  v_first_pages := v_pages[1:v_page];

  insert into public.maintenance_manual (
    id, platform_id, market, title, file_key, file_sha256, page_count, page_from, page_to, pages,
    doc_type, status, uploaded_at
  ) values (
    gen_random_uuid(), v_rec.platform_id, v_rec.market, 'CHECK step 2 stuck upload',
    'check/step2.pdf', md5(random()::text) || md5(random()::text), v_rec.page_count,
    v_rec.page_from, v_rec.page_to, v_pages,
    'owners_manual', 'reading', now() - interval '20 minutes'
  )
  returning id into v_test_book;

  -- A car no book added yet, for the BU-ENG-36 stamp.
  select vc.id into v_car_added
  from public.vehicle_catalog vc
  where vc.added_from_manual_id is null
  order by vc.id
  limit 1;
  if v_car_added is null then
    raise exception 'CHECK FAILED (U1): no unstamped catalogue car was found to test BU-ENG-36 with.';
  end if;

  -- Before the call: reading, no page job, 20 minutes old — the exact stuck state.
  if exists (select 1 from public.maintenance_manual_page_job j where j.manual_id = v_test_book) then
    raise exception 'CHECK FAILED (U1): the test book already had a page job.';
  end if;

  -- The ONE call: pages + "uploaded" + the car stamp.
  v_jobs := public.maintenance_manual_mark_uploaded(v_test_book, v_first_pages, array[v_car_added]);
  if v_jobs <> cardinality(v_first_pages) then
    raise exception 'CHECK FAILED (U1): the call queued % pages, not %.', v_jobs, cardinality(v_first_pages);
  end if;
  select count(*) into v_jobs from public.maintenance_manual_page_job where manual_id = v_test_book;
  if v_jobs <> cardinality(v_first_pages) then
    raise exception 'CHECK FAILED (U1): % page jobs exist, not %.', v_jobs, cardinality(v_first_pages);
  end if;
  select status into v_status from public.maintenance_manual where id = v_test_book;
  if v_status <> 'reading' then
    raise exception 'CHECK FAILED (U1): the book is %, not reading.', v_status;
  end if;
  select coalesce(added_from_manual_id::text, '') into v_stamped from public.vehicle_catalog where id = v_car_added;
  if v_stamped <> v_test_book::text then
    raise exception 'CHECK FAILED (U1, BU-ENG-36): the car was not stamped by the same call (%).', v_stamped;
  end if;

  -- Calling it again is safe: the same pages, still one job per page.
  perform public.maintenance_manual_mark_uploaded(v_test_book, v_first_pages, array[v_car_added]);
  select count(*) into v_jobs from public.maintenance_manual_page_job where manual_id = v_test_book;
  if v_jobs <> cardinality(v_first_pages) then
    raise exception 'CHECK FAILED (U1): a second call made % page jobs, not %.', v_jobs, cardinality(v_first_pages);
  end if;

  -- A page that is not one of the book's listed pages is refused, and nothing is queued for it.
  v_raised := false;
  begin
    perform public.maintenance_manual_mark_uploaded(v_test_book, array[v_rec.page_count + 1], null::uuid[]);
  exception when others then
    v_raised := true;
  end;
  if not v_raised then
    raise exception 'CHECK FAILED (U1): a page outside the book was accepted.';
  end if;

  -- ==========================================================================
  -- U1 (CR-07): the 15-minute sweep finds it, and stops or re-queues it — never leaves it busy
  -- ==========================================================================
  -- (The book now has page jobs, so it is NOT a candidate any more: that is the "given its jobs" outcome.)
  select exists (
    select 1 from public.maintenance_manual_stuck_uploads(15, 50) s where s.manual_id = v_test_book
  ) into v_found;
  if v_found then
    raise exception 'CHECK FAILED (U1): a book that has page jobs was reported as a stuck upload.';
  end if;

  -- A second book, same state, still with no page job: it must be found and then stopped with the plain reason.
  insert into public.maintenance_manual (
    id, platform_id, market, title, file_key, file_sha256, page_count, page_from, page_to, pages,
    doc_type, status, uploaded_at
  ) values (
    gen_random_uuid(), v_rec.platform_id, v_rec.market, 'CHECK step 2 stuck upload (no file)',
    'check/step2b.pdf', md5(random()::text) || md5(random()::text), v_rec.page_count,
    v_rec.page_from, v_rec.page_to, v_pages,
    'owners_manual', 'reading', now() - interval '20 minutes'
  )
  returning id into v_test_book;

  select exists (
    select 1 from public.maintenance_manual_stuck_uploads(15, 50) s where s.manual_id = v_test_book
  ) into v_found;
  if not v_found then
    raise exception 'CHECK FAILED (U1): a book 20 minutes at reading with no page job was not found.';
  end if;

  -- Fresh uploads are not touched: a book one minute old is never a candidate.
  update public.maintenance_manual set uploaded_at = now() - interval '1 minute' where id = v_test_book;
  select exists (
    select 1 from public.maintenance_manual_stuck_uploads(15, 50) s where s.manual_id = v_test_book
  ) into v_found;
  if v_found then
    raise exception 'CHECK FAILED (U1): a one-minute-old upload was reported as stuck.';
  end if;
  update public.maintenance_manual set uploaded_at = now() - interval '20 minutes' where id = v_test_book;

  v_reason := 'The upload did not finish: the book''s file never arrived. Upload the book again.';
  v_stopped := public.maintenance_manual_stop_upload(v_test_book, v_reason);
  if not v_stopped then
    raise exception 'CHECK FAILED (U1): the stuck book was not stopped.';
  end if;
  select status, stop_reason into v_status, v_note from public.maintenance_manual where id = v_test_book;
  if v_status <> 'stopped' then
    raise exception 'CHECK FAILED (U1): the stuck book is %, not stopped.', v_status;
  end if;
  if coalesce(v_note, '') <> v_reason then
    raise exception 'CHECK FAILED (U1): the plain reason was not kept (%).', coalesce(v_note, 'null');
  end if;
  -- A stopped book is not stopped twice.
  if public.maintenance_manual_stop_upload(v_test_book, v_reason) then
    raise exception 'CHECK FAILED (U1): a book that is no longer reading was stopped again.';
  end if;

  -- U1, wake-up: nothing else is queued for a stuck book, so the minute cron itself must see it or the sweep never
  -- runs (the Prado 2018 book would sit untouched).
  select position('maintenance_manual_page_job j2' in p.prosrc) > 0 into v_found
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private' and p.proname = 'invoke_maintenance_manual_worker';
  if v_found is not true then
    raise exception 'CHECK FAILED (U1): the minute cron does not wake the worker for a stuck upload.';
  end if;

  raise notice 'PASS: L1 keeps the dropped count on the page (NULL for old pages, cleared on a re-read); L2 writes "Also allowed: ..." in both approve branches and keeps one grade; U1 queues + marks uploaded + stamps BU-ENG-36 in one call, refuses a page outside the book, and finds/stops a 15-minute stuck upload with a plain reason.';
end
$check$;

rollback;
