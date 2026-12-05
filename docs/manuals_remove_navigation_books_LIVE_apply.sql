-- ============================================================================
-- Owner, 4 Dec: the 3 Hilux navigation books already in the library must go.
--
-- WHAT IT REMOVES (one transaction)
--   Every book with doc_type = 'navigation' AND zero value rows (zero
--   maintenance_manual_spec_row). Today that is exactly the three Hilux
--   navigation (multimedia) books BU-ENG-23 typed, uploaded 29 Nov:
--     c78061ff-033c-4947-949e-4166c2c51952  288 pages  HILUX_NAVI_JP_M0K832_1_2308.pdf
--     37ffe2a8-506f-4a42-b653-17b83cb7996b  300 pages  hilux_navi_202110.pdf
--     2a1ba150-d15e-4f65-bfd5-850fb7b12cfc  292 pages  HILUX_NAVI_JP_M0K786_1_2208.pdf
--   Each book is one `delete` of its maintenance_manual row; every table that
--   holds a row for a manual is listed below, and the delete's own cascade
--   removes the ones that carry ON DELETE CASCADE.
--
-- THE GUARD THAT REFUSES
--   * any navigation book that holds a spec row -> raise, nothing changes (this
--     paste removes only books with zero spec rows);
--   * not exactly the three known books -> raise (a fourth navigation book, or
--     a book missing, means the library changed; look before removing);
--   * any interval rule, any car created from the book, any tyre or bulb that
--     cites it -> raise (the book gave something; a person must look first).
--
-- AUDIT: one dominion_audit_log line per book, before the delete, holding the
-- whole old row and, in `after`, its title, file_key, page count and the pages
-- that had been read. The audit table is append-only, so the log stays.
--
-- TABLES THAT HOLD A ROW FOR A MANUAL (checked against
-- supabase/migrations, every foreign key to public.maintenance_manual):
--   public.maintenance_manual                  the row itself        -> deleted here
--   public.maintenance_manual_page_job         ON DELETE CASCADE     -> cascade
--   public.maintenance_manual_spec_row         ON DELETE CASCADE     -> cascade (guarded zero)
--   public.maintenance_task_templates          ON DELETE RESTRICT    -> guarded zero
--   public.mm_second_read_book                 ON DELETE CASCADE     -> cascade
--   public.mm_decide_book_run                  ON DELETE CASCADE     -> cascade
--   public.mm_decide_book_todo                 ON DELETE CASCADE     -> cascade
--   public.mm_decide_run.manual_id             ON DELETE SET NULL    -> (kept as evidence, book id cleared)
--   public.vehicle_tyre / public.vehicle_bulb  ON DELETE SET NULL    -> guarded zero
--   public.vehicle_catalog.added_from_manual_id ON DELETE SET NULL   -> guarded zero
--   public.dominion_audit_log                  by row_id (evidence)  -> never deleted
-- There is NO page/todo/queue table for a manual beyond the two job tables above.
--
-- THE STORED PDF IS NOT IN THE DATABASE. Since the 3 Dec storage takeover a
-- manual's file is in Cloudflare R2, private bucket `roam-private`:
--   maintenance-manuals/<manual id>.pdf              the book
--   maintenance-manuals/<manual id>/page-<n>.pdf     one cached page per page job
-- There is NO route that deletes a manual (this paste is the first removal
-- path). The objects are deleted outside SQL, after this paste:
--   A. Cloudflare dashboard -> R2 -> roam-private -> select
--      `maintenance-manuals/<id>.pdf` and the folder `maintenance-manuals/<id>/`
--      -> Delete. (The 3 books were never read after BU-ENG-23, so they likely
--      have no page copies; the query below lists every key.)
--   B. or from this repo, with the three R2 secrets in the shell
--      (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY; the defaults of
--      R2_BUCKET_PRIVATE / roam-private are what the server uses):
--        $env:R2_ACCOUNT_ID="..."; $env:R2_ACCESS_KEY_ID="..."; $env:R2_SECRET_ACCESS_KEY="..."
--        deno eval -A "import { R2Client, r2ConfigFromEnv } from './supabase/functions/_shared/objectStorage/r2Client.ts'; const r2 = new R2Client(r2ConfigFromEnv((n) => Deno.env.get(n) ?? undefined)); await r2.remove('private', [<the keys from the query>]); console.log('deleted');"
--   A leftover object is inert (nothing points at it) but still costs storage.
--
-- ============================================================================
-- READ-ONLY QUERY 1 — THE EXACT R2 KEYS TO DELETE (run alone; changes nothing)
-- ============================================================================
-- with books as (
--   select m.id, m.file_key
--   from public.maintenance_manual m
--   where m.doc_type = 'navigation'
--     and not exists (select 1 from public.maintenance_manual_spec_row s where s.manual_id = m.id)
-- )
-- select b.id,
--        array[b.file_key] || coalesce(
--          (select array_agg('maintenance-manuals/' || b.id || '/page-' || j.page_no || '.pdf' order by j.page_no)
--           from public.maintenance_manual_page_job j where j.manual_id = b.id),
--          array[]::text[]) as r2_keys_to_delete
-- from books b
-- order by b.id;
--
-- ============================================================================
-- READ-ONLY QUERY 2 — ANY OTHER LIVE BOOK A NEW "not_a_manual" READER WOULD FLAG
-- ============================================================================
-- with live as (
--   select m.id, m.title, m.doc_type, m.status, m.uploaded_at, m.identified,
--          (select count(*) from public.maintenance_manual_spec_row s where s.manual_id = m.id) as values_in_book,
--          (select count(*) from public.maintenance_manual_page_job j where j.manual_id = m.id) as page_jobs
--   from public.maintenance_manual m
--   where m.status <> 'rejected'
--     and m.doc_type is distinct from 'navigation'
-- )
-- select id, title, doc_type, status, values_in_book, page_jobs,
--        case
--          when nullif(identified -> 'facts' -> 'not_a_manual' -> 'value', 'null'::jsonb) is not null
--            then 'its saved facts already say not a car manual'
--          when (identified -> 'facts' -> 'missing') ?| array['model_codes','engine_codes','specs_pages']
--            then 'no name, no 型式 code, no engine, no specifications page in its saved facts'
--          when title ~* '(brochure|カタログ|アクセサリー|用品|部品|保証書|warranty|parts catalogue)'
--            then 'its title says brochure / catalogue / warranty'
--          when values_in_book = 0 and page_jobs = 0
--            then 'no value and no page was ever read'
--          else null
--        end as why_the_new_reader_may_flag_it
-- from live
-- where nullif(identified -> 'facts' -> 'not_a_manual' -> 'value', 'null'::jsonb) is not null
--    or (identified -> 'facts' -> 'missing') ?| array['model_codes','engine_codes','specs_pages']
--    or title ~* '(brochure|カタログ|アクセサリー|用品|部品|保証書|warranty|parts catalogue)'
--    or (values_in_book = 0 and page_jobs = 0)
-- order by uploaded_at nulls last;
-- ============================================================================
-- Why the query above lists a book: the new reader (owner, 4 Dec) reads the
-- book's own page text, which the database does not hold, so this is a
-- candidate list, not a verdict. A listed book is checked by hand (or with the
-- dry run) before go-live. The four reasons the `case` names are: the saved
-- facts already say not_a_manual; the saved facts say the book gave no 型式 code,
-- no engine code and no specifications page; its title names a brochure,
-- catalogue or warranty booklet; or it gave no value and was never read.

begin;

-- ---------------------------------------------------------------------------
-- 0. The books this paste removes, and everything the guards need about them.
-- ---------------------------------------------------------------------------
-- Every navigation book in the library and how many value rows it holds — the guard's own input. `mm_remove_book` holds
-- only the ones with zero values, which are the only ones this paste may delete.
create temp table mm_navigation_check (
  id uuid primary key,
  spec_rows integer not null
) on commit drop;

insert into mm_navigation_check (id, spec_rows)
select m.id,
       (select count(*) from public.maintenance_manual_spec_row s where s.manual_id = m.id)
from public.maintenance_manual m
where m.doc_type = 'navigation';

create temp table mm_remove_book (
  id uuid primary key,
  title text,
  file_key text,
  page_count integer,
  status text,
  read_pages integer[]
) on commit drop;

insert into mm_remove_book (id, title, file_key, page_count, status, read_pages)
select m.id,
       m.title,
       m.file_key,
       m.page_count,
       m.status,
       (select array_agg(j.page_no order by j.page_no)
        from public.maintenance_manual_page_job j
        where j.manual_id = m.id)
from public.maintenance_manual m
where m.doc_type = 'navigation'
  and not exists (select 1 from public.maintenance_manual_spec_row s where s.manual_id = m.id);

do $$
declare
  v_spec_rows integer;
  v_control integer;
  v_n integer;
  v_ids integer;
  v_rules integer;
  v_cars integer;
  v_tyres integer;
  v_bulbs integer;
  v_audit integer := 0;
  v_deleted integer := 0;
  v_before integer;
  v_after integer;
begin
  -- 1. The refusal the owner asked for: a navigation book that holds a value is never removed by this paste. The guard
  --    reads every navigation book, and a CONTROL proves the guard can fail: one synthetic row that holds a value is
  --    added to the same table, the same query is run, and the row is taken out again. If the control finds nothing, the
  --    guard could never refuse anything either, so the paste stops before touching a real book.
  select count(*) into v_spec_rows from mm_navigation_check c where c.spec_rows > 0;

  insert into mm_navigation_check (id, spec_rows) values ('00000000-0000-4000-8000-000000000001'::uuid, 1);
  select count(*) into v_control from mm_navigation_check c where c.spec_rows > 0;
  delete from mm_navigation_check where id = '00000000-0000-4000-8000-000000000001'::uuid;
  if v_control <> 1 then
    raise exception 'CONTROL FAILED: the spec-row guard cannot see a book that holds a value. Nothing changed.';
  end if;

  if v_spec_rows > 0 then
    raise exception 'A navigation book holds % value row(s). This paste removes only books with ZERO spec rows; look at them first. Nothing changed.', v_spec_rows;
  end if;

  -- 2. Exactly the three known Hilux books, no more and no fewer.
  select count(*) into v_n from mm_remove_book;
  if v_n <> 3 then
    raise exception 'Expected the 3 navigation books, found %. Another navigation book exists (or one is missing); look before removing. Nothing changed.', v_n;
  end if;
  select count(*) into v_ids
  from mm_remove_book b
  where b.id in (
    'c78061ff-033c-4947-949e-4166c2c51952'::uuid,
    '37ffe2a8-506f-4a42-b653-17b83cb7996b'::uuid,
    '2a1ba150-d15e-4f65-bfd5-850fb7b12cfc'::uuid
  );
  if v_ids <> 3 then
    raise exception 'The navigation books are not the three Hilux books this paste was written for (% of them found). Nothing changed.', v_ids;
  end if;

  -- 3. Nothing else may hold a row for them: an interval rule (the one foreign key that would BLOCK the delete), a car
  --    created from the book, or a tyre / bulb that cites it. Each one means the book gave something: a person looks.
  select count(*) into v_rules
  from public.maintenance_task_templates t
  join mm_remove_book b on b.id = t.manual_id;
  if v_rules <> 0 then
    raise exception '% interval rule(s) cite these books. This paste removes only books that hold nothing. Nothing changed.', v_rules;
  end if;
  select count(*) into v_cars
  from public.vehicle_catalog vc
  join mm_remove_book b on b.id = vc.added_from_manual_id;
  if v_cars <> 0 then
    raise exception '% catalogue car(s) were created from these books. Nothing changed.', v_cars;
  end if;
  select count(*) into v_tyres
  from public.vehicle_tyre t
  join mm_remove_book b on b.id = t.manual_id;
  if v_tyres <> 0 then
    raise exception '% tyre row(s) cite these books. Nothing changed.', v_tyres;
  end if;
  select count(*) into v_bulbs
  from public.vehicle_bulb bl
  join mm_remove_book b on b.id = bl.manual_id;
  if v_bulbs <> 0 then
    raise exception '% bulb row(s) cite these books. Nothing changed.', v_bulbs;
  end if;

  -- 4. The library's own count, before and after, so the paste proves it moved only these.
  select count(*) into v_before from public.maintenance_manual;

  -- 5. One audit line per book, before the delete. The whole old row, and in `after` the title, file_key and pages.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null,
         'owner_4dec_navigation_books_removed',
         'maintenance_manual',
         b.id::text,
         to_jsonb(m),
         jsonb_build_object(
           'removed', true,
           'reason', 'Owner, 4 Dec: a navigation (multimedia) book, not a car manual — its chapters are the navigation, audio, phone and ETC ones and it holds no maintenance values',
           'manual_id', b.id::text,
           'title', b.title,
           'file_key', b.file_key,
           'page_count', b.page_count,
           'pages_read', to_jsonb(coalesce(b.read_pages, array[]::integer[])),
           'status_before', b.status,
           'spec_rows', 0
         )
  from mm_remove_book b
  join public.maintenance_manual m on m.id = b.id;
  get diagnostics v_audit = row_count;

  -- 6. The delete. Its own cascade removes the page jobs (and any spec row, mm_second_read_book, mm_decide_book_run
  --    and mm_decide_book_todo row), which the guards above proved are the only rows left.
  delete from public.maintenance_manual m
  using mm_remove_book b
  where m.id = b.id
    and m.doc_type = 'navigation';
  get diagnostics v_deleted = row_count;
  if v_deleted <> v_n then
    raise exception 'Expected to remove % books, removed %. Rolling back.', v_n, v_deleted;
  end if;

  select count(*) into v_after from public.maintenance_manual;
  if v_before - v_after <> v_n then
    raise exception 'The library moved % books, expected %. Rolling back.', v_before - v_after, v_n;
  end if;

  raise notice 'Removed % navigation books; % audit lines written; library % -> %.', v_deleted, v_audit, v_before, v_after;
end $$;

-- ---------------------------------------------------------------------------
-- Report 1: what it removed (the temp table is still here until the commit).
-- ---------------------------------------------------------------------------
select b.id,
       b.title,
       b.file_key,
       b.page_count,
       coalesce(b.read_pages, array[]::integer[]) as pages_read,
       b.status as status_before_removal
from mm_remove_book b
order by b.title;

-- ---------------------------------------------------------------------------
-- Report 2: the library after the removal, and proof the rest did not move.
-- ---------------------------------------------------------------------------
select
  (select count(*) from public.maintenance_manual) as books_left,
  (select count(*) from public.maintenance_manual where doc_type = 'navigation') as navigation_books_left,
  (select count(*) from public.maintenance_manual where doc_type = 'owners_manual') as owners_manuals_left,
  (select count(*) from public.maintenance_manual where doc_type = 'schedule') as maintenance_notes_left,
  (select count(*) from public.maintenance_manual_spec_row where status = 'active') as approved_values_unchanged,
  (select count(*) from public.maintenance_manual_spec_row where status = 'draft') as waiting_values_unchanged,
  (select count(*) from public.maintenance_manual_page_job j
     join mm_remove_book b on b.id = j.manual_id) as page_jobs_left_for_removed_books,
  (select count(*) from public.dominion_audit_log
     where action = 'owner_4dec_navigation_books_removed'
       and at >= now() - interval '5 minutes') as audit_lines_written;

-- ---------------------------------------------------------------------------
-- The three R2 keys still to delete (outside SQL — see the header). The page
-- job rows are gone with the books, so the list reads the page numbers kept in
-- the temp table above.
-- ---------------------------------------------------------------------------
select b.id,
       array[b.file_key] || coalesce(
         (select array_agg('maintenance-manuals/' || b.id || '/page-' || p || '.pdf' order by p)
          from unnest(coalesce(b.read_pages, array[]::integer[])) p),
         array[]::text[]
       ) as r2_keys_to_delete
from mm_remove_book b
order by b.id;

commit;
