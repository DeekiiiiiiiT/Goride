-- Paste into the Supabase SQL editor. One-off (no migration), 28 Nov.
-- The C-HR fuel line still carries the note written when "EN228" was taken for an engine ("this family has no
-- EU AREA: EN228 … version"). The remark is a market (EU or not), not a version, so the note says that instead.
UPDATE public.maintenance_manual_spec_row
SET draft_note = 'The page gives this fuel by market (EU area: EN228; elsewhere: unleaded gasoline only), not by version, so every C-HR is ticked.',
    updated_at = now()
WHERE manual_id = '82eb6ba9-4ad4-4700-8707-ae4a6af3c248' AND status = 'draft' AND applies_to ILIKE '%EN228%';
