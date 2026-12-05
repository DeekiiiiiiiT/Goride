-- BU-ENG-23: a book can be the car maker's navigation / multimedia manual, not only a service schedule or an
-- owner's manual. It holds no maintenance values: the server never reads it and never puts it on a car.
-- Only ADDS an allowed word to maintenance_manual.doc_type (was: schedule, owners_manual — 20261127191501).
ALTER TABLE public.maintenance_manual DROP CONSTRAINT IF EXISTS maintenance_manual_doc_type_check;
ALTER TABLE public.maintenance_manual
  ADD CONSTRAINT maintenance_manual_doc_type_check
  CHECK (doc_type IN ('schedule', 'owners_manual', 'navigation'));
