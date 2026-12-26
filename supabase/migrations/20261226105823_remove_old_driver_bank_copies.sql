-- Driver bank payments, slice 3: company drivers' bank details leave the driver record for good.
-- Goes live LAST, after the server and Fleet web read fleet.driver_bank_accounts. Independent drivers' records are left alone.

-- Anything typed since the first copy (20261226024347) is kept.
insert into fleet.driver_bank_accounts (organization_id, driver_id, account_name, bank_name, branch, account_number, account_type)
select o.id, d.id,
  left(coalesce(d.payload_json -> 'bankInfo' ->> 'accountName', ''), 120),
  left(coalesce(d.payload_json -> 'bankInfo' ->> 'bankName', ''), 120),
  left(coalesce(d.payload_json -> 'bankInfo' ->> 'branch', ''), 120),
  left(coalesce(d.payload_json -> 'bankInfo' ->> 'accountNumber', ''), 40),
  case lower(coalesce(d.payload_json -> 'bankInfo' ->> 'accountType', ''))
    when 'savings' then 'savings'
    when 'chequing' then 'chequing' when 'checking' then 'chequing' when 'current' then 'chequing'
  end
from fleet.drivers d
join public.organizations o on o.id::text = d.organization_id
where jsonb_typeof(d.payload_json -> 'bankInfo') = 'object'
  and (coalesce(d.payload_json -> 'bankInfo' ->> 'accountNumber', '') <> ''
    or coalesce(d.payload_json -> 'bankInfo' ->> 'bankName', '') <> '')
on conflict (organization_id, driver_id) do nothing;

update fleet.drivers set payload_json = payload_json - 'bankInfo'
where coalesce(organization_id, '') <> '' and payload_json ? 'bankInfo';
update public.kv_store_37f42386 set value = value - 'bankInfo'
where key >= 'driver:' and key < 'driver;' and coalesce(value ->> 'organizationId', '') <> '' and value ? 'bankInfo';
