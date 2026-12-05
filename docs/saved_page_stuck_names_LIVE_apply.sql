-- Saved pages: put the 20 names stuck since 26 Nov back in the sort queue (data only, no schema change).
--
-- On 26 Nov 20:06 UTC Roam's first saves failed on research_page_read_owner_has_checker (fixed the same evening by
-- 20261126201702_part_read_roam_saved_page). The failed names were left "waiting" with that database message, their
-- rows "held", so the sorter never looked at them again. This hands them back to the sorter as unsorted names: it
-- then decides each one again (Roam's own answer, a type already on file, or the AI) and saves the rows.
--
-- Touches only suggestions whose reason is that database message, and only their own rows.

begin;

with stuck as (
  select p.id, array_agg(e->>'key') as keys
  from public.research_saved_page p,
       jsonb_array_elements(p.result->'suggestions') e
  where p.status = 'done'
    and jsonb_typeof(p.result->'suggestions') = 'array'
    and e->>'status' = 'waiting'
    and e->>'reason' like '%research_page_read_owner_has_checker%'
  group by p.id
)
update public.research_saved_page p
set result = jsonb_set(
  jsonb_set(
    p.result,
    '{suggestions}',
    (select jsonb_agg(
              case when e->>'key' = any (s.keys)
                   then e || '{"reason": "Roam will sort this shortly", "typeId": null, "typeName": null}'::jsonb
                   else e end
              order by ord)
       from jsonb_array_elements(p.result->'suggestions') with ordinality x(e, ord))
  ),
  '{rows}',
  (select jsonb_agg(
            case when r->>'group' = 'held' and r->>'suggestion' = any (s.keys)
                 then r || '{"group": "not_roam_type", "reason": null}'::jsonb
                 else r end
            order by ord)
     from jsonb_array_elements(p.result->'rows') with ordinality y(r, ord))
)
from stuck s
where p.id = s.id;

-- Expect 0: no suggestion still carries the old database message.
do $$
declare n int;
begin
  select count(*) into n
  from public.research_saved_page p, jsonb_array_elements(p.result->'suggestions') e
  where jsonb_typeof(p.result->'suggestions') = 'array'
    and e->>'reason' like '%research_page_read_owner_has_checker%';
  if n > 0 then raise exception 'still % stuck names', n; end if;
end $$;

commit;
