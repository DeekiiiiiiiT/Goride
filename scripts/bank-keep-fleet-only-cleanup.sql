-- ONE-OFF, at go-live of 20261227000034_bank_keep_fleet_only, AFTER fleet-ops is live.
-- Needs the owner's clear yes: this permanently deletes. Take the file list (step 1) first,
-- because the stored PDFs are deleted from file storage by that list.

-- Step 1 (reads only): the stored statement files, and what will go.
select organization_id, file_name, file_key from fleet.statement_uploads where file_key is not null order by period_from;
select organization_id, count(*) as not_business_payments from fleet.statement_lines where status = 'not_business' group by 1;

-- Step 2 (deletes): run as one piece.
begin;
-- Bills made from a bank payment pointed at the statement file as their receipt.
update fleet.expense_documents d
set payload_json = jsonb_set(d.payload_json, '{receipts}', coalesce((
  select jsonb_agg(r) from jsonb_array_elements(d.payload_json -> 'receipts') r
  where not exists (select 1 from fleet.statement_uploads u where u.file_key = r ->> 'url')), '[]'::jsonb))
where jsonb_typeof(d.payload_json -> 'receipts') = 'array'
  and exists (
    select 1 from jsonb_array_elements(d.payload_json -> 'receipts') r
    join fleet.statement_uploads u on u.file_key = r ->> 'url');
insert into fleet.statement_left_out (organization_id, account_id, upload_id, mark)
  select organization_id, account_id, upload_id, encode(sha256(convert_to(fingerprint, 'UTF8')), 'hex')
  from fleet.statement_lines where status = 'not_business' and link_id is null
on conflict do nothing;
delete from fleet.statement_lines where status = 'not_business' and link_id is null;
update fleet.statement_lines set running_balance = null where running_balance is not null;
update fleet.statement_uploads u
set file_key = null, opening_balance = null, closing_balance = null, money_in = 0, money_out = 0,
  line_count = (select count(*) from fleet.statement_lines l where l.upload_id = u.id);
commit;
