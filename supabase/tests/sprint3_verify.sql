-- ============================================================================
-- supabase/tests/sprint3_verify.sql
-- Sprint 3 acceptance checks — runs inside a transaction and rolls back.
--
-- TARGET: anita-aromatics-testing ONLY.
-- HOW TO RUN: run 0001 → 0008 first, then execute this whole file in the
--             Supabase SQL Editor. No red ERROR = every check passed.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Setup: throwaway users (rolled back at the end)
-- ----------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data)
values
  (
    '00000000-0000-4000-8000-0000000000e1',
    'sprint3.admin@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 3 Admin')
  ),
  (
    '00000000-0000-4000-8000-0000000000e2',
    'sprint3.editor@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 3 Editor')
  ),
  (
    '00000000-0000-4000-8000-0000000000e3',
    'sprint3.viewer@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 3 Viewer')
  ),
  (
    '00000000-0000-4000-8000-0000000000e4',
    'sprint3.inactive@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 3 Inactive')
  );

update public.users set role = 'admin'  where id = '00000000-0000-4000-8000-0000000000e1';
update public.users set role = 'editor' where id = '00000000-0000-4000-8000-0000000000e2';
update public.users set role = 'viewer' where id = '00000000-0000-4000-8000-0000000000e3';
update public.users
set role = 'admin', is_active = false
where id = '00000000-0000-4000-8000-0000000000e4';

-- ----------------------------------------------------------------------------
-- Phase 1 — admin
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000e1',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000e1', true);

set local role authenticated;

do $$
declare
  v_admin                 uuid := auth.uid();
  v_main_office           uuid;
  v_manufacturer_location uuid;
  v_distributor           uuid;
  v_distributor_location  uuid;
  v_single                uuid;
  v_pack_on_order         uuid;
  v_material              uuid;
  v_offer_bxgy            uuid;
  v_offer_discount        uuid;
  v_count                 integer;
  v_result                jsonb;
  v_product_movement_id   uuid;
  v_mrp_product           uuid;
  v_batch_mrp             numeric;
  v_deplete_product       uuid;
  v_deplete_batch         uuid;
  v_zero_product          uuid;
  v_zero_batch            uuid;
  v_cleanup_distributor   uuid;
  v_cleanup_location      uuid;
  v_cleanup_location2     uuid;
  v_location_name         text;
  v_location_type         public.location_type;
  v_location_active       boolean;
  v_buyer_location        uuid;
  v_batch_id              uuid;
begin
  if public.get_my_role() is distinct from 'admin' then
    raise exception 'TEST SETUP FAILED: expected an admin session';
  end if;

  select id
  into v_main_office
  from public.storage_locations
  where location_type = 'main_office'
    and name = 'Main Office'
  limit 1;

  if v_main_office is null then
    raise exception 'TEST SETUP FAILED: Main Office is missing';
  end if;

  -- Fixtures: manufacturer location, packaging, products --------------------
  insert into public.suppliers (name, supplier_type)
  values ('S3 Manufacturer', 'manufacturer')
  returning linked_location_id into v_manufacturer_location;

  if v_manufacturer_location is null then
    raise exception 'TEST SETUP FAILED: manufacturer location was not created';
  end if;

  insert into public.packaging_materials (packaging_code, name, category, reorder_point)
  values ('S3-PKG-1', 'S3 Packaging Material', 'bottle', 10)
  returning id into v_material;

  insert into public.products (sku_code, name, product_type, default_mrp)
  values ('S3-SINGLE-1', 'S3 Single Product', 'single_product', 199.00)
  returning id into v_single;

  insert into public.products (sku_code, name, product_type, kit_packing_mode, default_mrp)
  values ('S3-COMBO-PO', 'S3 Pack On Order Kit', 'combo_kit', 'pack_on_order', 499.00)
  returning id into v_pack_on_order;

  -- 1. Distributor buyer + location sync ------------------------------------
  insert into public.buyers (company_name, buyer_type, base_discount_pct)
  values ('S3 Distributor', 'distributor', 10)
  returning id, linked_location_id into v_distributor, v_distributor_location;

  if v_distributor_location is null then
    raise exception 'TEST FAILED: distributor did not get a linked location';
  end if;

  select name, location_type, is_active
  into v_location_name, v_location_type, v_location_active
  from public.storage_locations
  where id = v_distributor_location;

  if v_location_name is distinct from 'S3 Distributor'
     or v_location_type is distinct from 'distributor'
     or v_location_active is distinct from true
  then
    raise exception 'TEST FAILED: distributor location is % / % / %',
      v_location_name, v_location_type, v_location_active;
  end if;

  raise notice 'PASS 1: distributor auto-created its consignment location';

  update public.buyers
  set company_name = 'S3 Distributor Renamed'
  where id = v_distributor;

  select name into v_location_name
  from public.storage_locations
  where id = v_distributor_location;

  if v_location_name is distinct from 'S3 Distributor Renamed' then
    raise exception 'TEST FAILED: company rename did not sync to location';
  end if;

  update public.buyers set is_active = false where id = v_distributor;

  select is_active into v_location_active
  from public.storage_locations
  where id = v_distributor_location;

  if v_location_active is distinct from false then
    raise exception 'TEST FAILED: deactivation did not sync to location';
  end if;

  update public.buyers set is_active = true where id = v_distributor;

  select is_active into v_location_active
  from public.storage_locations
  where id = v_distributor_location;

  if v_location_active is distinct from true then
    raise exception 'TEST FAILED: reactivation did not sync to location';
  end if;

  raise notice 'PASS 2: distributor name/active state sync to storage_locations';

  -- 2. Non-distributors never get a location ---------------------------------
  insert into public.buyers (company_name, buyer_type)
  values ('S3 Wholesale', 'wholesale_retailer');

  insert into public.buyers (company_name, buyer_type)
  values ('S3 Salon', 'salon');

  insert into public.buyers (company_name, buyer_type)
  values ('S3 D2C', 'd2c');

  select count(*)
  into v_count
  from public.buyers
  where linked_location_id is not null
    and buyer_type <> 'distributor';

  if v_count <> 0 then
    raise exception 'TEST FAILED: % non-distributors have a linked location', v_count;
  end if;

  raise notice 'PASS 3: non-distributor buyers have no linked location';

  -- Caller-supplied link on INSERT
  begin
    insert into public.buyers (company_name, buyer_type, linked_location_id)
    values ('S3 Bad Buyer', 'wholesale_retailer', v_main_office);

    raise exception 'TEST FAILED: caller-supplied linked_location_id accepted'
      using errcode = '90091';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%database-managed%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90092';
      end if;
      raise notice 'PASS 4: caller-supplied linked_location_id rejected';
  end;

  -- Clearing / changing the link
  begin
    update public.buyers set linked_location_id = null where id = v_distributor;
    raise exception 'TEST FAILED: linked_location_id cleared' using errcode = '90093';
  exception
    when sqlstate 'P0001' then
      raise notice 'PASS 5: clearing linked_location_id rejected';
  end;

  begin
    update public.buyers set linked_location_id = v_main_office where id = v_distributor;
    raise exception 'TEST FAILED: linked_location_id changed' using errcode = '90094';
  exception
    when sqlstate 'P0001' then
      raise notice 'PASS 6: changing linked_location_id rejected';
  end;

  -- Downgrading a distributor
  begin
    update public.buyers
    set buyer_type = 'wholesale_retailer'
    where id = v_distributor;

    raise exception 'TEST FAILED: distributor downgraded' using errcode = '90095';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%Cannot downgrade a distributor%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90096';
      end if;
      raise notice 'PASS 7: distributor downgrade rejected';
  end;

  -- D2C may not carry a reorder due date
  begin
    insert into public.buyers (company_name, buyer_type, next_reorder_due_date)
    values ('S3 Bad D2C', 'd2c', '2027-01-01');

    raise exception 'TEST FAILED: d2c with next_reorder_due_date accepted'
      using errcode = '90097';
  exception
    when sqlstate '23514' then
      raise notice 'PASS 8: d2c with a reorder due date rejected';
  end;

  -- 3. Offers ---------------------------------------------------------------
  insert into public.offers (title, offer_type, buy_quantity, get_free_quantity)
  values ('S3 Buy 10 Get 1', 'buy_x_get_y', 10, 1)
  returning id into v_offer_bxgy;

  insert into public.offers (title, offer_type, extra_discount_pct)
  values ('S3 10 Percent Off', 'extra_discount', 10)
  returning id into v_offer_discount;

  raise notice 'PASS 9: valid buy_x_get_y and extra_discount offers created';

  begin
    insert into public.offers (title, offer_type, get_free_quantity)
    values ('S3 Bad BXGY', 'buy_x_get_y', 1);

    raise exception 'TEST FAILED: buy_x_get_y without buy_quantity accepted'
      using errcode = '90098';
  exception
    when sqlstate '23514' then
      raise notice 'PASS 10: buy_x_get_y without buy_quantity rejected';
  end;

  begin
    insert into public.offers (title, offer_type, extra_discount_pct)
    values ('S3 Bad Discount', 'extra_discount', 0);

    raise exception 'TEST FAILED: extra_discount with 0 pct accepted'
      using errcode = '90099';
  exception
    when sqlstate '23514' then
      raise notice 'PASS 11: extra_discount with 0 pct rejected';
  end;

  begin
    insert into public.offers (title, offer_type, extra_discount_pct, valid_from, valid_to)
    values ('S3 Bad Dates', 'extra_discount', 5, '2027-01-10', '2027-01-01');

    raise exception 'TEST FAILED: valid_to before valid_from accepted'
      using errcode = '90100';
  exception
    when sqlstate '23514' then
      raise notice 'PASS 12: valid_to before valid_from rejected';
  end;

  -- 4. Opening stock --------------------------------------------------------
  v_result := public.initialize_opening_stock(
    p_location_id      => v_main_office,
    p_item_type        => 'product',
    p_item_id          => v_single,
    p_quantity         => 50,
    p_batch_number     => 'S3-BATCH-1',
    p_manufacture_date => null,
    p_expiry_date      => '2028-12-31',
    p_batch_mrp        => 199.00
  );

  v_batch_id := (v_result ->> 'batch_id')::uuid;

  if v_result is null
     or v_result ->> 'stock_movement_id' is null
     or v_batch_id is null
  then
    raise exception 'TEST FAILED: opening stock did not return movement/batch ids';
  end if;

  select on_hand into v_count
  from public.stock_balances
  where item_type = 'product'
    and item_id = v_single
    and location_id = v_main_office
    and batch_id = v_batch_id;

  if v_count is distinct from 50 then
    raise exception 'TEST FAILED: product opening on_hand is % (expected 50)', v_count;
  end if;

  raise notice 'PASS 13: product opening stock + batch created (50)';

  v_product_movement_id := (v_result ->> 'stock_movement_id')::uuid;

  -- Repeating the exact same slot must be rejected and must not double stock.
  begin
    perform public.initialize_opening_stock(
      p_location_id  => v_main_office,
      p_item_type    => 'product',
      p_item_id      => v_single,
      p_quantity     => 10,
      p_batch_number => 'S3-BATCH-1',
      p_expiry_date  => '2028-12-31',
      p_batch_mrp    => 199.00
    );

    raise exception 'TEST FAILED: duplicate opening stock was accepted'
      using errcode = '90117';
  exception
    when sqlstate '23505' then
      raise notice 'PASS 13b: duplicate opening stock rejected (23505)';
  end;

  select on_hand into v_count
  from public.stock_balances
  where item_type = 'product'
    and item_id = v_single
    and location_id = v_main_office
    and batch_id = v_batch_id;

  if v_count is distinct from 50 then
    raise exception 'TEST FAILED: duplicate opening stock changed on_hand to %', v_count;
  end if;

  raise notice 'PASS 13c: on_hand remained 50 after the rejected duplicate';

  -- 6a. Depleting on_hand does not allow re-initializing opening stock -------
  insert into public.products (sku_code, name, product_type, default_mrp)
  values ('S3-DEPLETE-1', 'S3 Deplete Product', 'single_product', 100.00)
  returning id into v_deplete_product;

  v_result := public.initialize_opening_stock(
    p_location_id  => v_main_office,
    p_item_type    => 'product',
    p_item_id      => v_deplete_product,
    p_quantity     => 10,
    p_batch_number => 'S3-DEPLETE-BATCH',
    p_expiry_date  => '2028-09-30',
    p_batch_mrp    => 100.00
  );

  v_deplete_batch := (v_result ->> 'batch_id')::uuid;

  perform public.exec_stock_movement(
    p_item_type       => 'product',
    p_item_id         => v_deplete_product,
    p_batch_id        => v_deplete_batch,
    p_location_id     => v_main_office,
    p_movement_type   => 'adjustment',
    p_quantity_change => -10,
    p_reference_id    => null,
    p_notes           => 'Sprint 3 verify: deplete to zero',
    p_user_id         => v_admin
  );

  select on_hand into v_count
  from public.stock_balances
  where item_type = 'product'
    and item_id = v_deplete_product
    and location_id = v_main_office
    and batch_id = v_deplete_batch;

  if v_count is distinct from 0 then
    raise exception 'TEST SETUP FAILED: depletion left on_hand at %', v_count;
  end if;

  begin
    perform public.initialize_opening_stock(
      p_location_id  => v_main_office,
      p_item_type    => 'product',
      p_item_id      => v_deplete_product,
      p_quantity     => 1,
      p_batch_number => 'S3-DEPLETE-BATCH',
      p_expiry_date  => '2028-09-30',
      p_batch_mrp    => 100.00
    );

    raise exception 'TEST FAILED: depleted slot was re-initialized'
      using errcode = '90121';
  exception
    when sqlstate '23505' then
      raise notice 'PASS 13d: depleted slot still rejected as duplicate opening stock';
  end;

  select on_hand into v_count
  from public.stock_balances
  where item_type = 'product'
    and item_id = v_deplete_product
    and location_id = v_main_office
    and batch_id = v_deplete_batch;

  if v_count is distinct from 0 then
    raise exception 'TEST FAILED: rejected re-init changed on_hand to %', v_count;
  end if;

  -- pack_on_order kits cannot hold pre-assembled stock
  begin
    perform public.initialize_opening_stock(
      p_location_id  => v_main_office,
      p_item_type    => 'product',
      p_item_id      => v_pack_on_order,
      p_quantity     => 1,
      p_batch_number => 'S3-PO-BATCH',
      p_expiry_date  => '2028-12-31'
    );

    raise exception 'TEST FAILED: pack-on-order kit accepted opening stock'
      using errcode = '90101';
  exception
    when sqlstate '22023' then
      if sqlerrm not ilike '%Pack-on-order%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90102';
      end if;
      raise notice 'PASS 14: pack-on-order kit rejected';
  end;

  -- missing batch number
  begin
    perform public.initialize_opening_stock(
      p_location_id => v_main_office,
      p_item_type   => 'product',
      p_item_id     => v_single,
      p_quantity    => 1,
      p_expiry_date => '2028-12-31'
    );

    raise exception 'TEST FAILED: product without batch number accepted'
      using errcode = '90103';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 15: product opening stock without batch number rejected';
  end;

  -- missing expiry
  begin
    perform public.initialize_opening_stock(
      p_location_id  => v_main_office,
      p_item_type    => 'product',
      p_item_id      => v_single,
      p_quantity     => 1,
      p_batch_number => 'S3-NO-EXP'
    );

    raise exception 'TEST FAILED: product without expiry accepted'
      using errcode = '90104';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 16: product opening stock without expiry rejected';
  end;

  -- conflicting expiry for an existing batch
  begin
    perform public.initialize_opening_stock(
      p_location_id  => v_main_office,
      p_item_type    => 'product',
      p_item_id      => v_single,
      p_quantity     => 1,
      p_batch_number => 'S3-BATCH-1',
      p_expiry_date  => '2029-12-31'
    );

    raise exception 'TEST FAILED: conflicting batch expiry accepted'
      using errcode = '90105';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%already exists with expiry date%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90106';
      end if;
      raise notice 'PASS 17: conflicting batch expiry rejected';
  end;

  -- 6b. Omitting batch MRP on a second location inherits the batch price -----
  insert into public.products (sku_code, name, product_type, default_mrp)
  values ('S3-MRP-INHERIT', 'S3 MRP Inherit', 'single_product', 200.00)
  returning id into v_mrp_product;

  v_result := public.initialize_opening_stock(
    p_location_id  => v_main_office,
    p_item_type    => 'product',
    p_item_id      => v_mrp_product,
    p_quantity     => 5,
    p_batch_number => 'S3-MRP-BATCH',
    p_expiry_date  => '2028-06-30',
    p_batch_mrp    => 180.00
  );

  v_result := public.initialize_opening_stock(
    p_location_id  => v_manufacturer_location,
    p_item_type    => 'product',
    p_item_id      => v_mrp_product,
    p_quantity     => 3,
    p_batch_number => 'S3-MRP-BATCH',
    p_expiry_date  => '2028-06-30',
    p_batch_mrp    => null
  );

  select batch_mrp into v_batch_mrp
  from public.batches
  where product_id = v_mrp_product
    and batch_number = 'S3-MRP-BATCH';

  if v_batch_mrp is distinct from 180.00 then
    raise exception 'TEST FAILED: inherited batch MRP is % (expected 180)', v_batch_mrp;
  end if;

  select on_hand into v_count
  from public.stock_balances
  where item_type = 'product'
    and item_id = v_mrp_product
    and location_id = v_manufacturer_location
    and batch_id = (v_result ->> 'batch_id')::uuid;

  if v_count is distinct from 3 then
    raise exception 'TEST FAILED: second-location opening on_hand is % (expected 3)', v_count;
  end if;

  raise notice 'PASS 17b: omitted batch MRP inherited the existing batch price';

  -- 6c. default_mrp = 0 must not block inheriting an existing batch MRP ------
  insert into public.products (sku_code, name, product_type, default_mrp)
  values ('S3-ZERO-MRP', 'S3 Zero MRP Product', 'single_product', 0)
  returning id into v_zero_product;

  v_result := public.initialize_opening_stock(
    p_location_id  => v_main_office,
    p_item_type    => 'product',
    p_item_id      => v_zero_product,
    p_quantity     => 4,
    p_batch_number => 'S3-ZERO-BATCH',
    p_expiry_date  => '2028-07-31',
    p_batch_mrp    => 180.00
  );

  v_zero_batch := (v_result ->> 'batch_id')::uuid;

  v_result := public.initialize_opening_stock(
    p_location_id  => v_manufacturer_location,
    p_item_type    => 'product',
    p_item_id      => v_zero_product,
    p_quantity     => 2,
    p_batch_number => 'S3-ZERO-BATCH',
    p_expiry_date  => '2028-07-31',
    p_batch_mrp    => null
  );

  select batch_mrp into v_batch_mrp
  from public.batches
  where id = v_zero_batch;

  if v_batch_mrp is distinct from 180.00 then
    raise exception 'TEST FAILED: zero-MRP product batch MRP is % (expected 180)', v_batch_mrp;
  end if;

  select on_hand into v_count
  from public.stock_balances
  where item_type = 'product'
    and item_id = v_zero_product
    and location_id = v_manufacturer_location
    and batch_id = v_zero_batch;

  if v_count is distinct from 2 then
    raise exception 'TEST FAILED: zero-MRP second location on_hand is %', v_count;
  end if;

  raise notice 'PASS 17c: default_mrp = 0 inherits the existing batch MRP';

  -- packaging at a manufacturer location, no batch
  v_result := public.initialize_opening_stock(
    p_location_id => v_manufacturer_location,
    p_item_type   => 'packaging',
    p_item_id     => v_material,
    p_quantity    => 100
  );

  if v_result ->> 'stock_movement_id' is null
     or (v_result ->> 'batch_id') is not null
  then
    raise exception 'TEST FAILED: packaging opening stock returned unexpected ids';
  end if;

  select on_hand into v_count
  from public.stock_balances
  where item_type = 'packaging'
    and item_id = v_material
    and location_id = v_manufacturer_location
    and batch_id is null;

  if v_count is distinct from 100 then
    raise exception 'TEST FAILED: packaging opening on_hand is % (expected 100)', v_count;
  end if;

  raise notice 'PASS 18: packaging opening stock created at manufacturer location (100)';

  -- The returned movement id must be the exact row, even with multiple
  -- movements already in this transaction.
  select count(*)
  into v_count
  from public.stock_movements
  where id = v_product_movement_id
    and item_type = 'product'
    and item_id = v_single
    and batch_id = v_batch_id
    and location_id = v_main_office
    and movement_type = 'opening_balance'
    and quantity_change = 50;

  if v_count <> 1 then
    raise exception 'TEST FAILED: initialize_opening_stock returned the wrong movement id';
  end if;

  raise notice 'PASS 18b: returned stock_movement_id matches the exact inserted row';

  -- packaging may not carry batch fields
  begin
    perform public.initialize_opening_stock(
      p_location_id  => v_manufacturer_location,
      p_item_type    => 'packaging',
      p_item_id      => v_material,
      p_quantity     => 1,
      p_batch_number => 'NOT-ALLOWED'
    );

    raise exception 'TEST FAILED: packaging with batch accepted'
      using errcode = '90107';
  exception
    when sqlstate '22023' then
      if sqlerrm not ilike '%not batch-tracked%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90108';
      end if;
      raise notice 'PASS 19: packaging with batch fields rejected';
  end;

  -- 7. Deleting a stock-free distributor also removes its consignment location
  insert into public.buyers (company_name, buyer_type)
  values ('S3 Cleanup Distributor', 'distributor')
  returning id, linked_location_id
  into v_cleanup_distributor, v_cleanup_location;

  if v_cleanup_location is null then
    raise exception 'TEST SETUP FAILED: cleanup distributor has no location';
  end if;

  delete from public.buyers where id = v_cleanup_distributor;

  select count(*) into v_count
  from public.storage_locations
  where id = v_cleanup_location;

  if v_count <> 0 then
    raise exception 'TEST FAILED: consignment location was not deleted with its distributor';
  end if;

  raise notice 'PASS 19a: stock-free distributor deletion removed its location';

  insert into public.buyers (company_name, buyer_type)
  values ('S3 Cleanup Distributor', 'distributor')
  returning linked_location_id into v_cleanup_location2;

  if v_cleanup_location2 is null then
    raise exception 'TEST FAILED: recreated distributor did not get a location';
  end if;

  select count(*) into v_count
  from public.storage_locations
  where name = 'S3 Cleanup Distributor'
    and location_type = 'distributor'
    and is_active = true;

  if v_count <> 1 then
    raise exception 'TEST FAILED: expected 1 active cleanup location, found %', v_count;
  end if;

  raise notice 'PASS 19b: recreating the distributor left exactly 1 active location';

  -- 5. Distributor deletion guard ------------------------------------------
  perform public.initialize_opening_stock(
    p_location_id => v_distributor_location,
    p_item_type   => 'packaging',
    p_item_id     => v_material,
    p_quantity    => 5
  );

  begin
    delete from public.buyers where id = v_distributor;

    raise exception 'TEST FAILED: distributor with consignment stock deleted'
      using errcode = '90109';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%Cannot delete distributor with existing consignment stock%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90110';
      end if;
      raise notice 'PASS 20: distributor with consignment stock cannot be deleted';
  end;

  select linked_location_id
  into v_buyer_location
  from public.buyers
  where id = v_distributor;

  if v_buyer_location is null then
    raise exception 'TEST FAILED: distributor was removed despite the guard';
  end if;

  raise notice 'PASS 21: distributor remains after the blocked delete';

  -- 8. Opening balances cannot bypass initialize_opening_stock() -------------
  begin
    perform public.exec_stock_movement(
      p_item_type       => 'product',
      p_item_id         => v_single,
      p_batch_id        => v_batch_id,
      p_location_id     => v_main_office,
      p_movement_type   => 'opening_balance',
      p_quantity_change => 1,
      p_reference_id    => null,
      p_notes           => 'Sprint 3 verify: direct opening balance',
      p_user_id         => v_admin
    );

    raise exception 'TEST FAILED: admin posted opening_balance directly'
      using errcode = '90118';
  exception
    when sqlstate '42501' then
      if sqlerrm not ilike '%initialize_opening_stock%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90119';
      end if;
      raise notice 'PASS 22: direct opening_balance rejected for admin';
  end;

  -- Non-opening movements still work through the public RPC.
  perform public.exec_stock_movement(
    p_item_type       => 'product',
    p_item_id         => v_single,
    p_batch_id        => v_batch_id,
    p_location_id     => v_main_office,
    p_movement_type   => 'stock_in',
    p_quantity_change => 1,
    p_reference_id    => null,
    p_notes           => 'Sprint 3 verify: stock_in',
    p_user_id         => v_admin
  );

  select on_hand into v_count
  from public.stock_balances
  where item_type = 'product'
    and item_id = v_single
    and location_id = v_main_office
    and batch_id = v_batch_id;

  if v_count is distinct from 51 then
    raise exception 'TEST FAILED: stock_in left on_hand at %', v_count;
  end if;

  raise notice 'PASS 23: stock_in still works through exec_stock_movement';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 2 — editor: read-only on buyers/offers, no opening stock
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000e2',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000e2', true);

do $$
declare
  v_buyer     uuid;
  v_offer     uuid;
  v_material  uuid;
  v_location  uuid;
  v_count     integer;
begin
  if public.get_my_role() is distinct from 'editor' then
    raise exception 'TEST SETUP FAILED: expected editor role';
  end if;

  select count(*) into v_count from public.buyers;
  if v_count = 0 then raise exception 'TEST FAILED: editor cannot read buyers'; end if;

  select count(*) into v_count from public.offers;
  if v_count = 0 then raise exception 'TEST FAILED: editor cannot read offers'; end if;

  raise notice 'PASS 22: editor can read buyers and offers';

  select id into v_buyer from public.buyers where company_name = 'S3 Wholesale';
  select id into v_offer from public.offers where title = 'S3 10 Percent Off';
  select id into v_material from public.packaging_materials where packaging_code = 'S3-PKG-1';
  select id into v_location from public.storage_locations where name = 'Main Office' and location_type = 'main_office';

  begin
    insert into public.buyers (company_name, buyer_type)
    values ('Editor denied buyer', 'wholesale_retailer');

    raise exception 'TEST FAILED: editor inserted a buyer' using errcode = '90111';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 23: editor buyer INSERT blocked';
  end;

  begin
    insert into public.offers (title, offer_type, extra_discount_pct)
    values ('Editor denied offer', 'extra_discount', 5);

    raise exception 'TEST FAILED: editor inserted an offer' using errcode = '90112';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 24: editor offer INSERT blocked';
  end;

  update public.buyers set company_name = 'HACKED' where id = v_buyer;

  if found then
    raise exception 'TEST FAILED: editor updated a buyer';
  end if;

  delete from public.offers where id = v_offer;

  if found then
    raise exception 'TEST FAILED: editor deleted an offer';
  end if;

  raise notice 'PASS 25: editor UPDATE/DELETE blocked (0 rows)';

  begin
    perform public.initialize_opening_stock(
      p_location_id => v_location,
      p_item_type   => 'packaging',
      p_item_id     => v_material,
      p_quantity    => 1
    );

    raise exception 'TEST FAILED: editor initialized opening stock'
      using errcode = '90113';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 26: editor blocked from initialize_opening_stock';
  end;

  begin
    perform public.exec_stock_movement(
      p_item_type       => 'packaging',
      p_item_id         => v_material,
      p_batch_id        => null,
      p_location_id     => v_location,
      p_movement_type   => 'opening_balance',
      p_quantity_change => 1,
      p_reference_id    => null,
      p_notes           => 'Sprint 3 verify: editor direct opening balance',
      p_user_id         => null
    );

    raise exception 'TEST FAILED: editor posted opening_balance directly'
      using errcode = '90120';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 26b: editor direct opening_balance rejected';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 3 — viewer: no buyers/offers access
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000e3',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000e3', true);

do $$
declare
  v_count integer;
begin
  if public.get_my_role() is distinct from 'viewer' then
    raise exception 'TEST SETUP FAILED: expected viewer role';
  end if;

  select count(*) into v_count from public.buyers;
  if v_count <> 0 then raise exception 'TEST FAILED: viewer sees % buyers', v_count; end if;

  select count(*) into v_count from public.offers;
  if v_count <> 0 then raise exception 'TEST FAILED: viewer sees % offers', v_count; end if;

  raise notice 'PASS 27: viewer sees 0 buyers and 0 offers';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 4 — inactive user: no access
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000e4',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000e4', true);

do $$
declare
  v_count integer;
begin
  if public.get_my_role() is not null then
    raise exception 'TEST SETUP FAILED: inactive user resolved to a role';
  end if;

  select count(*) into v_count from public.buyers;
  if v_count <> 0 then raise exception 'TEST FAILED: inactive user sees % buyers', v_count; end if;

  select count(*) into v_count from public.offers;
  if v_count <> 0 then raise exception 'TEST FAILED: inactive user sees % offers', v_count; end if;

  raise notice 'PASS 28: inactive user sees 0 buyers and 0 offers';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 5 — anon: denied tables and RPC
-- ----------------------------------------------------------------------------
reset role;
set local role anon;

do $$
begin
  begin
    perform 1 from public.buyers limit 1;
    raise exception 'TEST FAILED: anon read buyers' using errcode = '90114';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 29: anon denied buyers';
  end;

  begin
    perform 1 from public.offers limit 1;
    raise exception 'TEST FAILED: anon read offers' using errcode = '90115';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 30: anon denied offers';
  end;

  begin
    perform public.initialize_opening_stock(
      p_location_id => gen_random_uuid(),
      p_item_type   => 'product',
      p_item_id     => gen_random_uuid(),
      p_quantity    => 1
    );

    raise exception 'TEST FAILED: anon executed initialize_opening_stock'
      using errcode = '90116';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 31: anon denied initialize_opening_stock';
  end;
end
$$;

reset role;

rollback;
