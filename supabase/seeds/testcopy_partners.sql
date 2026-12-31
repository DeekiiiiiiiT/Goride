-- Test copy only: two fake parts stores for Roam Plug Partners. Every name and number is made up.
-- Half Way Tree Auto Supplies (approved, 2 shops, 40 items) and Mobay Spares Centre (waiting for its check).
-- Stock is written through the real functions, so the counts and moves always agree. Skips if already loaded.
-- No passwords here: `pnpm testcopy:reset` sets them from the private logins file.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
DECLARE
  v_owner uuid := 'a7e50001-0000-4000-8000-000000000021';
  v_manager uuid := 'a7e50001-0000-4000-8000-000000000022';
  v_staff uuid := 'a7e50001-0000-4000-8000-000000000023';
  v_other uuid := 'a7e50001-0000-4000-8000-000000000024';
  v_analyst uuid := 'a7e50001-0000-4000-8000-000000000025';
  b1 uuid := '9a27e000-0000-4000-8000-000000000001';
  b2 uuid := '9a27e000-0000-4000-8000-000000000002';
  l1 uuid := '9a27e000-0000-4000-8000-000000000011';
  l2 uuid := '9a27e000-0000-4000-8000-000000000012';
  l3 uuid := '9a27e000-0000-4000-8000-000000000013';
  hrs jsonb := '{"mon":["08:00","17:30"],"tue":["08:00","17:30"],"wed":["08:00","17:30"],"thu":["08:00","17:30"],"fri":["08:00","17:30"],"sat":["08:00","14:00"],"sun":null}';
  r record; v jsonb; v_role uuid; v_pads uuid; v_oil uuid; v_air uuid; v_disc uuid;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    (v_owner, 'testpartner-owner@local.test', 'Paulette Grant', NULL),
    (v_manager, 'testpartner-manager@local.test', 'Andre Wright', NULL),
    (v_staff, 'testpartner-staff@local.test', 'Kerry-Ann Lewis', NULL),
    (v_other, 'testpartner-other@local.test', 'Devon Clarke', NULL),
    (v_analyst, 'testdominion-analyst@local.test', 'Test Platform Analyst', 'platform_analyst')
  ) AS t(id, email, full_name, role) LOOP
    INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      confirmation_token, recovery_token, email_change_token_new, email_change_token_current, email_change,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    VALUES ('00000000-0000-0000-0000-000000000000', r.id, 'authenticated', 'authenticated', r.email,
      crypt(gen_random_uuid()::text, gen_salt('bf')), now(), '', '', '', '', '',
      jsonb_strip_nulls(jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'),
        'role', r.role, 'roles', CASE WHEN r.role IS NOT NULL THEN jsonb_build_array(r.role) END)),
      jsonb_build_object('full_name', r.full_name), now(), now())
    ON CONFLICT (id) DO UPDATE SET raw_app_meta_data = EXCLUDED.raw_app_meta_data, raw_user_meta_data = EXCLUDED.raw_user_meta_data;
    INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    SELECT gen_random_uuid(), r.id, jsonb_build_object('sub', r.id::text, 'email', r.email), 'email', r.email, now(), now(), now()
    WHERE NOT EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = r.id AND i.provider = 'email');
  END LOOP;

  SELECT id INTO v_role FROM platform.roles WHERE name = 'platform_analyst';
  INSERT INTO platform.user_roles (user_id, role_id, scope_type, status)
  SELECT v_analyst, v_role, 'global', 'active'
  WHERE v_role IS NOT NULL AND NOT EXISTS (SELECT 1 FROM platform.user_roles WHERE user_id = v_analyst AND role_id = v_role);

  IF EXISTS (SELECT 1 FROM partners.business WHERE id = b1) THEN RETURN; END IF;

  INSERT INTO partners.business (id, name, phone, email, parish, status, approved_at, approved_by, created_by) VALUES
    (b1, 'Half Way Tree Auto Supplies', '876-555-0142', 'testpartner-owner@local.test', 'St Andrew', 'approved', now(), 'a7e50001-0000-4000-8000-000000000005', v_owner),
    (b2, 'Mobay Spares Centre', '876-555-0177', 'testpartner-other@local.test', 'St James', 'waiting', NULL, NULL, v_other);
  INSERT INTO partners.business_section (business_id, section, is_on, created_by, approved_at, approved_by)
    SELECT b.id, s, s = 'auto_parts', b.created_by, CASE WHEN s = 'auto_parts' THEN b.approved_at END, CASE WHEN s = 'auto_parts' THEN b.approved_by END FROM partners.business b
    CROSS JOIN unnest(ARRAY['auto_parts', 'mechanics', 'facilities', 'online_services']) s WHERE b.id IN (b1, b2);
  INSERT INTO partners.member (business_id, user_id, role, created_by) VALUES
    (b1, v_owner, 'owner', v_owner), (b1, v_manager, 'manager', v_owner), (b1, v_staff, 'staff', v_owner), (b2, v_other, 'owner', v_other);
  INSERT INTO partners.location (id, business_id, name, address, parish, phone, hours, lat, lng, created_by) VALUES
    (l1, b1, 'Half Way Tree shop', '34 Constant Spring Road, Half Way Tree', 'St Andrew', '876-555-0142', hrs, 18.0125, -76.7970, v_owner),
    (l2, b1, 'Spanish Town shop', '12 Burke Road, Spanish Town', 'St Catherine', '876-555-0143', hrs, 17.9960, -76.9550, v_owner),
    (l3, b2, 'Main shop', '8 Barnett Street, Montego Bay', 'St James', '876-555-0177', hrs, 18.4700, -77.9200, v_other);

  -- Linked to the confirmed fake Roomy parts (testcopy_parts.sql); unlinked when those are missing.
  SELECT id INTO v_pads FROM public.part_master WHERE id = '7e57a000-0000-4000-8000-000000000101' AND catalog_decision = 'confirmed';
  SELECT id INTO v_oil FROM public.part_master WHERE id = '7e57a000-0000-4000-8000-000000000107' AND catalog_decision = 'confirmed';
  SELECT id INTO v_air FROM public.part_master WHERE id = '7e57a000-0000-4000-8000-000000000109' AND catalog_decision = 'confirmed';
  SELECT id INTO v_disc FROM public.part_master WHERE id = '7e57a000-0000-4000-8000-000000000104' AND catalog_decision = 'confirmed';

  FOR r IN SELECT * FROM (VALUES
    (1, b1, l1, v_pads, 'Front brake pad set', 'Toyota', 'TC-04465-B1010', 'new', 'genuine', 9500, 6200, 'Aisle 1, Bin 4', 'BP-1010', '4900000001010', 3, 8),
    (2, b1, l1, v_oil, 'Oil filter', 'Toyota', 'TC-15601-B2030', 'new', 'genuine', 1800, 1100, 'Aisle 2, Bin 1', 'OF-2030', '4900000002030', 5, 24),
    (3, b1, l1, v_air, 'Air filter', 'Toyota', 'TC-17801-B2050', 'new', 'genuine', 3200, 2100, 'Aisle 2, Bin 3', 'AF-2050', '4900000002050', 4, 3),
    (4, b1, l1, v_disc, 'Front brake disc', 'Toyota', 'TC-43512-B1070', 'new', 'genuine', 14500, 9900, 'Aisle 1, Bin 9', 'BD-1070', NULL, 2, 4),
    (5, b1, l1, NULL, 'Headlight bulb H4', 'Philips', 'TC-H4-12342', 'new', 'aftermarket', 1500, 800, 'Counter, Drawer 2', 'HB-H4', '4900000003001', 6, 12),
    (6, b1, l1, NULL, 'Spark plug', 'NGK', 'TC-BKR5E', 'new', 'aftermarket', 950, 520, 'Counter, Drawer 4', 'SP-BKR5E', NULL, 12, 40),
    (7, b1, l1, NULL, 'Engine oil 5W-30, 4 L', 'Castrol', 'TC-GTX-530', 'new', NULL, 7800, 5600, 'Front shelf', 'EO-530', '4900000003003', 6, 15),
    (8, b1, l1, NULL, 'Wiper blade 16 in', 'Bosch', 'TC-WB16', 'new', 'aftermarket', 1700, NULL, NULL, 'WB-16', NULL, 4, 0),
    (9, b1, l1, NULL, 'Alternator', 'Denso', 'TC-ALT-90', 'rebuilt', NULL, 28500, 17000, 'Back room, Shelf 2', 'AL-90', NULL, 1, 2),
    (10, b1, l1, NULL, 'Side mirror, left', NULL, NULL, 'used', NULL, 6500, NULL, NULL, 'SM-L1', NULL, NULL, 1),
    (11, b1, l2, v_pads, 'Front brake pad set', 'Toyota', 'TC-04465-B1010', 'new', 'genuine', 9500, 6200, 'Shelf B', 'BP-1010', '4900000001010', 3, 2),
    (12, b1, l2, v_oil, 'Oil filter', 'Toyota', 'TC-15601-B2030', 'new', 'genuine', 1800, 1100, NULL, 'OF-2030', NULL, 5, 10),
    (13, b1, l2, NULL, 'Battery NS40', 'Exide', 'TC-NS40', 'new', 'aftermarket', 18500, 13200, 'By the door', 'BT-NS40', NULL, 2, 5),
    (14, b2, l3, v_pads, 'Front brake pad set', 'Toyota', 'TC-04465-B1010', 'new', NULL, 9900, 6500, NULL, 'MB-001', NULL, 2, 6),
    (15, b2, l3, NULL, 'Radiator hose, upper', 'Gates', 'TC-RH-22', 'new', 'aftermarket', 3400, NULL, NULL, 'MB-002', NULL, 2, 3)
  ) AS t(n, b, l, part, name, brand, num, cond, typ, price, cost, spot, sku, bar, low, qty) ORDER BY n LOOP
    PERFORM partners.create_item(CASE WHEN r.b = b1 THEN v_owner ELSE v_other END, r.b, r.l, jsonb_build_object(
      'partMasterId', r.part, 'name', r.name, 'brand', r.brand, 'partNumber', r.num, 'condition', r.cond, 'partType', r.typ,
      'price', r.price, 'cost', r.cost, 'shelfSpot', r.spot, 'sku', r.sku, 'barcode', r.bar, 'lowStockAt', r.low), r.qty, 'seed-item-' || r.n);
  END LOOP;
  -- Plain extra items so lists have a second page's worth to scroll.
  FOR r IN SELECT n FROM generate_series(1, 27) n LOOP
    PERFORM partners.create_item(v_owner, b1, l1, jsonb_build_object('name', 'Fan belt ' || (3 + r.n) || 'PK', 'brand', 'Mitsuboshi',
      'partNumber', 'TC-FB-' || (100 + r.n), 'partType', 'aftermarket', 'price', 1200 + r.n * 50, 'sku', 'FB-' || (100 + r.n), 'lowStockAt', 2), r.n % 7, 'seed-belt-' || r.n);
  END LOOP;

  -- One sale of 3 parts, then a bulb back as faulty and one more faulty bulb without its sale: 2 faulty.
  v := partners.record_sale(v_staff, b1, l1, (SELECT jsonb_agg(jsonb_build_object('itemId', i.id, 'qty', CASE i.sku WHEN 'HB-H4' THEN 2 ELSE 1 END) ORDER BY i.sku)
    FROM partners.stock_item i WHERE i.location_id = l1 AND i.sku IN ('BP-1010', 'OF-2030', 'HB-H4')), NULL, 'seed-sale-1');
  PERFORM partners.record_move(v_staff, b1, i.id, 'returned', 1, 'seed-return-1', p_reason => 'Faulty', p_sellable => false,
    p_returns_move => (SELECT m.id FROM partners.stock_move m WHERE m.sale_id = (v ->> 'saleId')::uuid AND m.stock_item_id = i.id))
    FROM partners.stock_item i WHERE i.location_id = l1 AND i.sku = 'HB-H4';
  PERFORM partners.record_move(v_staff, b1, i.id, 'returned', 1, 'seed-return-2', p_reason => 'Faulty', p_sellable => false)
    FROM partners.stock_item i WHERE i.location_id = l1 AND i.sku = 'HB-H4';
END $$;
COMMIT;
