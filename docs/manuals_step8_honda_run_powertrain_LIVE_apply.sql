-- R8-05h (docs/manuals-self-running-audit.md §4): the Honda books already saved get the build months and the
-- petrol / hybrid answer of their own matched cars.
--
-- A Honda book prints no model code and no date, so its run was saved by years alone (2013 – 2020) and its powertrain
-- empty. Placement then counted the Feb 2020 GR cars as inside a GK book's run, and let the GP5 hybrid take a petrol
-- book's figures. New uploads now save both (identify + Dominion); this fills the books saved before.
--
-- Only books that print no 型式 code (a Honda book's engine code comes from the catalogue, not its pages), whose run
-- has no months yet. The months are the min start / max end of the cars of the book's own families (platform_id +
-- extra_platform_ids), and the powertrain is set only
-- when every one of those cars has the same one. A book whose cars carry no years (the Fit added from a book) keeps
-- its empty run.

with books as (
  select m.id, array[m.platform_id] || coalesce(m.extra_platform_ids, '{}'::uuid[]) as fams
  from public.maintenance_manual m
  where m.make ilike 'honda'
    and m.status <> 'stopped'
    and coalesce(array_length(m.model_codes, 1), 0) = 0
),
cars as (
  select b.id,
         min(v.production_start_year * 12 + coalesce(v.production_start_month, 1) - 1) as start_at,
         max(case when v.production_end_year is null then null
                  else v.production_end_year * 12 + coalesce(v.production_end_month, 12) - 1 end) as end_at,
         bool_or(v.production_end_year is null) as open_ended,
         bool_and(v.production_start_year is not null) as all_dated,
         count(distinct v.powertrain) as kinds,
         min(v.powertrain) as kind
  from books b
  join public.vehicle_catalog v on v.platform_id = any(b.fams)
  group by b.id
)
update public.maintenance_manual m
set year_from  = case when c.all_dated and m.month_from is null then c.start_at / 12 else m.year_from end,
    month_from = case when c.all_dated and m.month_from is null then c.start_at % 12 + 1 else m.month_from end,
    year_to    = case when c.all_dated and m.month_to is null then
                   case when c.open_ended then null else c.end_at / 12 end else m.year_to end,
    month_to   = case when c.all_dated and m.month_to is null then
                   case when c.open_ended then null else c.end_at % 12 + 1 end else m.month_to end,
    powertrain = coalesce(m.powertrain, case when c.kinds = 1 then c.kind end),
    updated_at = now()
from cars c
where c.id = m.id;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204224922', 'mm_step8_honda_run_powertrain') ON CONFLICT (version) DO NOTHING;
