-- One-off data repair, run on production 12 Dec 2026 (org 8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823).
-- Removes fuel_expense ledger rows that are not fuel the fleet paid for:
--   * 17 declined gas-card swipes (jaaRowKind = declined): no fuel was bought.
--   * 3 J$404.80 monthly gas-card fees whose fuel entries were moved to jaa_card_fee on 6 Dec
--     (card fees are Roam's own bill, never fleet fuel); the ledger rows were left behind.
--   * 1 duplicate: the 5 Aug J$4,500 card line ae5b4982 whose typed log e8702f82 is also booked
--     (the typed log keeps the charge because the driver share sits on it).
-- Driver-share offset rows on these fills all net to zero, so they stay.
-- Every removed row is kept in ledger.fix_backup_fuel_20261212.
create table if not exists ledger.fix_backup_fuel_20261212 as select * from ledger.entries where false;

with bad as (
  select e.id
  from ledger.entries e
  left join fleet.fuel_entries f on f.id::text = e.reference_id::text
  where e.organization_id = '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'
    and e.effective_at >= '2026-01-01' and e.effective_at < '2027-01-01'
    and e.entry_type = 'fuel_expense'
    and (
      f.id is null
      or f.payload_json->'metadata'->>'jaaRowKind' in ('declined', 'fee')
      or e.reference_id::text = 'ae5b4982-91b0-40f5-85c3-2e03281daaff'
    )
),
saved as (
  insert into ledger.fix_backup_fuel_20261212 select e.* from ledger.entries e where e.id in (select id from bad) returning id
)
delete from ledger.entries e where e.id in (select id from saved);
