-- TEST COPY ONLY. Fake stock for the phone screen check: a store, one receipt, two tagged items, one driver report.
-- Run on your own slot: docker exec -i supabase_db_Goride psql -U postgres < e2e/screen-check/fleet-inventory-fill.sql
do $$
declare
  org text := 'a7e50000-0000-4000-8000-000000000001';
  store uuid; item uuid; car uuid; a1 uuid;
begin
  if exists (select 1 from fleet.inv_asset where organization_id = org) then return; end if;
  select id into store from fleet.inv_location where organization_id = org and code = 'ZZ-MAIN';
  if store is null then
    insert into fleet.inv_location (organization_id, code, name, kind, is_default) values (org, 'ZZ-MAIN', 'Main store', 'warehouse', true) returning id into store;
  end if;
  select id into item from fleet.inv_item where organization_id = org and name = 'First aid kit';
  select id into car from fleet.inv_location where organization_id = org and vehicle_id = 'tc_car_01';
  perform fleet.inv_receive(org, jsonb_build_object('location_id', store), jsonb_build_array(jsonb_build_object('item_id', item, 'qty', 6, 'unit_price', 2500)), '[]'::jsonb, 'screen-check-fill');
  insert into fleet.inv_asset (organization_id, asset_tag, item_id, serial_number, status, location_id, purchase_cost, installed_at)
    values (org, 'AST-9001', item, 'ZZ-SN-1001', 'installed', car, 2500, now()) returning id into a1;
  insert into fleet.inv_asset (organization_id, asset_tag, item_id, serial_number, status, location_id, purchase_cost)
    values (org, 'AST-9002', item, 'ZZ-SN-1002', 'in_store', store, 2500);
  insert into fleet.inv_driver_report (organization_id, report_no, vehicle_id, asset_id, item_id, issue, note, status)
    values (org, 'RPT-9001', 'tc_car_01', a1, item, 'damaged', 'The box is cracked.', 'sent');
end $$;
