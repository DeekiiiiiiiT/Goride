-- Step 4b speed (R4b-04), Claude, 3 Dec 2026.
-- mm_decide_newer_edition finds the other books' values for one car and key. A bulb's key is its lamp code, worked
-- out from the printed name by private.mm_bulb_position_for (0.12 ms a call), and nothing could narrow the search
-- before working it out: a Land Cruiser car has 100-150 bulb values in 4-10 books, so each call cost ~23 ms and
-- classifying the Land Cruiser 2015 book took 3.6 s (budget 2 s). This index keeps each value's resolved key, so the
-- search goes straight to the values of that lamp/key. private.mm_spec_key_of is inlined (R4b-02), and Postgres
-- inlines index expressions the same way, so the index matches the functions' own text without changing them.
-- KEEP IN MIND: the index stores the mapping's answers. Any change to mm_bulb_position_for or mm_spec_key_for must
-- be followed by REINDEX INDEX public.mm_spec_row_resolved_key (and a public.mm_decide_rule_change row, R3-12).

CREATE INDEX IF NOT EXISTS mm_spec_row_resolved_key
  ON public.maintenance_manual_spec_row (kind, (private.mm_spec_key_of(kind, key, applies_to)))
  WHERE status IN ('draft', 'active');

ANALYZE public.maintenance_manual_spec_row;
