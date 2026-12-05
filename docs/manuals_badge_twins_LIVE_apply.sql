-- ============================================================================
-- BU-ENG-32 — a book written for badge twins fills every badge it prints
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- A SCHEMA + FUNCTION change (one new column, one helper, six functions pointed at it). It is recorded with
-- migration version 20261130032205 so CI's "migration list matches production" check stays green.
--
-- Live: the owner's "Toyota Lite Ace / Town Ace 2010" (244 pages) and "… 2012" (256 pages) books print both badges
-- (`ライ トエース／タウンエース` on the back page, 型式 S402M 3SZ-VE) and the catalogue keeps both cars in one family
-- (b707cc77: Toyota Liteace S402M and Toyota Townace S402M). The upload route now accepts such a book and saves the
-- badges it printed that the family has; this is the database half, so the book's values can actually reach both cars.
--
-- What it does:
--   1. maintenance_manual.models text[]: the badges a twin book is for (NULL for a one-badge book — unchanged).
--   2. private.mm_same_book_model(model, models, car_model): "is this car the book's model?" — any listed badge,
--      else its one model. Spaces and hyphens are ignored, so "Lite Ace" is the catalogue's "Liteace".
--   3. The six functions that compared a book's model with a car's now ask that helper: the coverage gate
--      (mm_manual_covers_car), the car's books (mm_books_for_car), the new-car match (private.mm_queue_car_match),
--      the engine read from the book (mm_engine_from_book), the verification count (catalog_verification_summary)
--      and the shared schedule rules (maintenance_manual_share_rules).
--
-- Nothing else changes. A one-badge book has models NULL and keeps its exact old rule, so a Voxy book is never put on
-- the Noah or the Esquire, and a Probox book stays on Probox, never on Succeed. No book, car, value or rule is written
-- or moved by this file.
--
-- Order: paste this BEFORE the fleet-ops deploy. The new server reads and writes models; against a database without
-- the column a two-badge upload fails, and every manual read that lists the column errors.
-- ============================================================================

begin;

-- 1. The badges a twin book is for. ---------------------------------------------------------------

alter table public.maintenance_manual
  add column if not exists models text[];

comment on column public.maintenance_manual.models is
  'Every badge a twin book prints that the catalogue has in its family (Liteace, Townace). NULL = one model: only `model` is filled. A badge the book does not name is never here.';

-- 2. One answer to "is this car the book's model?" ------------------------------------------------

create or replace function private.mm_same_book_model(p_model text, p_models text[], p_car_model text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  -- The car's model is one of the badges the book lists, else (no list) the book's one model. A name is the same
  -- whichever way its words are spaced or hyphenated: "Lite Ace" is the catalogue's "Liteace" (BU-ENG-30/32).
  select coalesce(
    case
      when p_models is not null and cardinality(p_models) > 0
        then exists (
          select 1 from unnest(p_models) as x
          where nullif(btrim(x), '') is not null
            and regexp_replace(lower(btrim(x)), '[[:space:]-]', '', 'g')
              = regexp_replace(lower(btrim(p_car_model)), '[[:space:]-]', '', 'g'))
      else regexp_replace(lower(btrim(p_car_model)), '[[:space:]-]', '', 'g')
        = regexp_replace(lower(btrim(p_model)), '[[:space:]-]', '', 'g')
    end,
    false);
$$;

revoke all on function private.mm_same_book_model(text, text[], text) from public, anon, authenticated;
grant execute on function private.mm_same_book_model(text, text[], text) to service_role;

-- 3. Every function that asked "is this the book's model?" asks the helper instead. ----------------

do $do$
declare
  v_def text;
  v_fn text;
  v_old text;
  v_new text;
begin
  -- The function (by its exact signature) and the one comparison its body carries. If a function's line is not the
  -- one this file knows, the paste stops here instead of half-changing the gate.
  for v_fn, v_old, v_new in
    select * from (values
      ('private.mm_queue_car_match()',
       'lower(btrim(m.model)) = lower(btrim(NEW.model))',
       'private.mm_same_book_model(m.model, m.models, NEW.model)'),
      ('public.catalog_verification_summary()',
       'lower(btrim(vc.model)) = lower(btrim(m.model))',
       'private.mm_same_book_model(m.model, m.models, vc.model)'),
      ('public.maintenance_manual_share_rules(uuid)',
       'lower(btrim(vc.model)) = lower(btrim(v_manual.model))',
       'private.mm_same_book_model(v_manual.model, v_manual.models, vc.model)'),
      ('public.mm_books_for_car(uuid)',
       'lower(btrim(m.model)) = lower(btrim(vc.model))',
       'private.mm_same_book_model(m.model, m.models, vc.model)'),
      ('public.mm_engine_from_book(uuid)',
       'lower(btrim(vc.model)) = lower(btrim(m.model))',
       'private.mm_same_book_model(m.model, m.models, vc.model)'),
      ('public.mm_manual_covers_car(uuid, uuid)',
       'lower(btrim(vc.model)) = lower(btrim(m.model))',
       'private.mm_same_book_model(m.model, m.models, vc.model)')
    ) as t(fn, old_part, new_part)
  loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    if position(v_new in v_def) = 0 then
      if position(v_old in v_def) = 0 then
        raise exception '%: the model comparison is not in the live body', v_fn
          using hint = 'The function changed since this file was written; check it before applying.';
      end if;
      execute replace(v_def, v_old, v_new);
    end if;
  end loop;
end;
$do$;

-- Reports ---------------------------------------------------------------------------------------------

-- Report 1: the six functions now ask the helper, and none still compares the book's model word for word.
select p.proname as function_name,
       pg_get_function_identity_arguments(p.oid) as args,
       (p.prosrc like '%mm_same_book_model%') as asks_the_helper,
       (p.prosrc like '%btrim(m.model))%' or p.prosrc like '%btrim(v_manual.model))%') as still_word_for_word
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'private')
  and p.prokind <> 'a'
  and p.proname in ('mm_queue_car_match', 'catalog_verification_summary', 'maintenance_manual_share_rules',
                    'mm_books_for_car', 'mm_engine_from_book', 'mm_manual_covers_car')
order by 1;

-- Report 2: the two cars these books are for (one family, both badges). Read-only.
select vc.platform_id, vc.make, vc.model, vc.chassis_code, vc.engine_code, vc.production_start_year, vc.market
from public.vehicle_catalog vc
where vc.platform_id = 'b707cc77-2a20-4b60-b973-1a14f1a49c06'
order by vc.model;

-- Report 3: the books that carry a badge list now (before the re-upload: none).
select count(*) as books_with_a_badge_list from public.maintenance_manual where models is not null;

-- The logbook line: the paste never records itself, so it is written here.
insert into supabase_migrations.schema_migrations (version, name)
values ('20261130032205', 'mm_manual_badge_twins')
on conflict (version) do nothing;

commit;
