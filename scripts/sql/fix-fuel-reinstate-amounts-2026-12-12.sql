-- One-off data repair, run on production 12 Dec 2026.
-- "Fuel charge reinstated" rows undo an earlier driver-share offset. They were written
-- with the whole fill amount (or a newly worked-out share) instead of the amount of the
-- offset they undo, so every report counted extra fleet fuel (J$368,350 in 2026).
-- Each reinstate row is set to the amount of the offset row it undoes (same fill, same version).
-- The old amount is kept in metadata.correctedFromMinor.
with rein as (
  select e.id, e.organization_id, e.reference_id,
         (regexp_match(e.metadata->>'reinstatesOffsetKey', ':v(\d+)$'))[1] as v,
         e.amount_minor
  from ledger.entries e
  where e.entry_type = 'fuel_charge_offset'
    and e.metadata->>'direction' = 'outflow'
    and e.metadata ? 'reinstatesOffsetKey'
),
inf as (
  select e.organization_id, e.reference_id, e.metadata->>'version' as v, e.amount_minor,
         count(*) over (partition by e.organization_id, e.reference_id, e.metadata->>'version') as n
  from ledger.entries e
  where e.entry_type = 'fuel_charge_offset' and e.metadata->>'direction' = 'inflow'
),
fix as (
  select x.id, i.amount_minor as right_minor, x.amount_minor as old_minor
  from rein x
  join inf i on i.organization_id = x.organization_id and i.reference_id = x.reference_id and i.v = x.v and i.n = 1
  where i.amount_minor <> x.amount_minor
)
update ledger.entries e
set amount_minor = f.right_minor,
    metadata = e.metadata || jsonb_build_object(
      'grossAmount', f.right_minor / 100.0,
      'correctedFromMinor', f.old_minor,
      'correctedAt', now(),
      'correctionReason', 'reinstate amount must equal the offset it undoes'
    )
from fix f
where e.id = f.id;
