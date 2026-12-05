-- ============================================================================
-- supabase/tests/sprint6_verify.sql
-- Sprint 6 acceptance checks — multi-location inventory, distributor batch
-- transfers, pre-packed kit assembly and Manual Safety Gate #3 stock
-- adjustments / marketplace RTO inspection.
--
-- TARGET: anita-aromatics-testing ONLY.
-- HOW TO RUN: run 0001 -> 0014 first, then execute this whole file in the
--             Supabase SQL Editor. It runs inside one transaction and rolls
--             back. No red ERROR = every check passed. Shared sequences are
--             never reset with setval().
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Setup: throwaway users (rolled back at the end)
-- ----------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data)
values
  (
    '00000000-0000-4000-8000-0000000006f1',
    'sprint6.admin@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 6 Admin')
  ),
  (
    '00000000-0000-4000-8000-0000000006f2',
    'sprint6.editor@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 6 Editor')
  ),
  (
    '00000000-0000-4000-8000-0000000006f3',
    'sprint6.viewer@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 6 Viewer')
  ),
  (
    '00000000-0000-4000-8000-0000000006f4',
    'sprint6.inactive@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 6 Inactive')
  );

update public.users set role = 'admin'   where id = '00000000-0000-4000-8000-0000000006f1';
update public.users set role = 'editor'  where id = '00000000-0000-4000-8000-0000000006f2';
update public.users set role = 'viewer'  where id = '00000000-0000-4000-8000-0000000006f3';
update public.users
set role = 'admin', is_active = false
where id = '00000000-0000-4000-8000-0000000006f4';

-- ----------------------------------------------------------------------------
-- Phase 1 — admin: fixtures (locations, products, kit BOM, opening stock)
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000006f1',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000006f1', true);

set local role authenticated;

do $$
declare
  v_main      uuid;
  v_mfg       uuid;
  v_factory   uuid;
  v_dist      uuid;
  v_box       uuid;
  v_comp1     uuid;
  v_comp2     uuid;
  v_kit       uuid;
  v_kit2      uuid;
  v_kitpo     uuid;
  v_rto       uuid;
begin
  if public.get_my_role() is distinct from 'admin' then
    raise exception 'TEST SETUP FAILED: expected an admin session';
  end if;

  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  if v_main is null then
    raise exception 'TEST SETUP FAILED: Main Office is missing';
  end if;

  insert into public.suppliers (name, supplier_type)
  values ('S6 Manufacturer', 'manufacturer')
  returning id, linked_location_id into v_mfg, v_factory;

  if v_factory is null then
    raise exception 'TEST SETUP FAILED: manufacturer factory location was not created';
  end if;

  insert into public.buyers (company_name, buyer_type)
  values ('S6 Distributor', 'distributor')
  returning linked_location_id into v_dist;

  if v_dist is null then
    raise exception 'TEST SETUP FAILED: distributor consignment location was not created';
  end if;

  insert into public.packaging_materials (packaging_code, name, category, reorder_point)
  values ('S6-BOX', 'S6 Gift Box', 'box', 5)
  returning id into v_box;

  insert into public.products (sku_code, name, product_type, default_mrp, default_manufacturer_id)
  values ('S6-COMP-1', 'S6 Component One', 'single_product', 100, v_mfg)
  returning id into v_comp1;

  insert into public.products (sku_code, name, product_type, default_mrp, default_manufacturer_id)
  values ('S6-COMP-2', 'S6 Component Two', 'single_product', 200, v_mfg)
  returning id into v_comp2;

  insert into public.products (sku_code, name, product_type, kit_packing_mode, default_mrp)
  values ('S6-KIT-1', 'S6 Pre-packed Kit', 'combo_kit', 'pre_packed', 999)
  returning id into v_kit;

  insert into public.products (sku_code, name, product_type, kit_packing_mode, default_mrp)
  values ('S6-KIT-2', 'S6 Packaging-heavy Kit', 'combo_kit', 'pre_packed', 500)
  returning id into v_kit2;

  insert into public.products (sku_code, name, product_type, kit_packing_mode, default_mrp)
  values ('S6-KIT-PO', 'S6 Pack-on-order Kit', 'combo_kit', 'pack_on_order', 950)
  returning id into v_kitpo;

  insert into public.products (sku_code, name, product_type, default_mrp, default_manufacturer_id)
  values ('S6-RTO-ONLY', 'S6 RTO Only Product', 'single_product', 300, v_mfg)
  returning id into v_rto;

  insert into public.kit_components (kit_product_id, component_product_id, qty_per_kit)
  values (v_kit, v_comp1, 2), (v_kit, v_comp2, 1);

  insert into public.kit_components (kit_product_id, component_product_id, qty_per_kit)
  values (v_kit2, v_comp1, 1), (v_kitpo, v_comp1, 2);

  insert into public.product_packaging_links (product_id, packaging_material_id, qty_per_unit)
  values (v_kit, v_box, 1), (v_kit2, v_box, 2);

  -- Opening stock at the Main Office. Batch A is the earliest expiry of the
  -- component batches used by the assembly below.
  perform public.initialize_opening_stock(
    p_location_id      => v_main,
    p_item_type        => 'product',
    p_item_id          => v_comp1,
    p_quantity         => 40,
    p_batch_number     => 'S6-C1-A',
    p_manufacture_date => current_date - 10,
    p_expiry_date      => current_date + 30,
    p_batch_mrp        => 100
  );

  perform public.initialize_opening_stock(
    p_location_id      => v_main,
    p_item_type        => 'product',
    p_item_id          => v_comp1,
    p_quantity         => 10,
    p_batch_number     => 'S6-C1-B',
    p_manufacture_date => current_date - 5,
    p_expiry_date      => current_date + 90,
    p_batch_mrp        => 100
  );

  perform public.initialize_opening_stock(
    p_location_id      => v_main,
    p_item_type        => 'product',
    p_item_id          => v_comp1,
    p_quantity         => 5,
    p_batch_number     => 'S6-C1-EXP',
    p_manufacture_date => current_date - 200,
    p_expiry_date      => current_date - 10,
    p_batch_mrp        => 100
  );

  perform public.initialize_opening_stock(
    p_location_id      => v_main,
    p_item_type        => 'product',
    p_item_id          => v_comp2,
    p_quantity         => 30,
    p_batch_number     => 'S6-C2-A',
    p_manufacture_date => current_date - 20,
    p_expiry_date      => current_date + 60,
    p_batch_mrp        => 200
  );

  perform public.initialize_opening_stock(
    p_location_id      => v_main,
    p_item_type        => 'product',
    p_item_id          => v_comp2,
    p_quantity         => 10,
    p_batch_number     => 'S6-C2-B',
    p_manufacture_date => current_date - 5,
    p_expiry_date      => current_date + 120,
    p_batch_mrp        => 200
  );

  perform public.initialize_opening_stock(
    p_location_id      => v_main,
    p_item_type        => 'packaging',
    p_item_id          => v_box,
    p_quantity         => 50,
    p_notes            => 'S6 opening box stock'
  );

  -- A batch for the pack-on-order kit (never stocked) and for the RTO-only
  -- product (no ledger history at all, so the Sprint 6 delete guard is the only
  -- thing that can stop a catalog delete).
  insert into public.batches (product_id, batch_number, mfg_date, expiry_date, batch_mrp)
  values (v_kitpo, 'S6-PO-B1', current_date - 5, current_date + 60, 950);

  insert into public.batches (product_id, batch_number, mfg_date, expiry_date, batch_mrp)
  values (v_rto, 'S6-RTO-B1', current_date - 5, current_date + 60, 300);

  raise notice 'PASS 1: Sprint 6 fixtures ready (Main Office, distributor, factory, kit BOMs, opening stock)';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 2 — admin: distributor batch transfers
-- ----------------------------------------------------------------------------
do $$
declare
  v_main      uuid;
  v_dist      uuid;
  v_factory   uuid;
  v_comp1     uuid;
  v_kitpo     uuid;
  v_b1        uuid;
  v_exp       uuid;
  v_transfer  record;
  v_out       public.stock_movements;
  v_in        public.stock_movements;
  v_balance   integer;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select linked_location_id into v_dist
  from public.buyers
  where company_name = 'S6 Distributor';

  select linked_location_id into v_factory
  from public.suppliers
  where name = 'S6 Manufacturer';

  select id into v_comp1 from public.products where sku_code = 'S6-COMP-1';
  select id into v_kitpo from public.products where sku_code = 'S6-KIT-PO';

  select id into v_b1 from public.batches where product_id = v_comp1 and batch_number = 'S6-C1-A';
  select id into v_exp from public.batches where product_id = v_comp1 and batch_number = 'S6-C1-EXP';

  select * into v_transfer
  from public.transfer_distributor_stock(
    p_product_id       => v_comp1,
    p_batch_id         => v_b1,
    p_from_location_id => v_main,
    p_to_location_id   => v_dist,
    p_quantity         => 5,
    p_notes            => 'S6 transfer to distributor'
  );

  select * into v_out from public.stock_movements where id = v_transfer.out_movement_id;
  select * into v_in from public.stock_movements where id = v_transfer.in_movement_id;

  if v_out.reference_id is distinct from v_transfer.transfer_id
     or v_in.reference_id is distinct from v_transfer.transfer_id
  then
    raise exception 'TEST FAILED: transfer legs do not share the transfer_id';
  end if;

  if v_out.movement_type <> 'transfer_out' or v_out.quantity_change <> -5 then
    raise exception 'TEST FAILED: outbound leg is % / %', v_out.movement_type, v_out.quantity_change;
  end if;

  if v_in.movement_type <> 'transfer_in' or v_in.quantity_change <> 5 then
    raise exception 'TEST FAILED: inbound leg is % / %', v_in.movement_type, v_in.quantity_change;
  end if;

  select on_hand into v_balance from public.stock_balances
  where item_type = 'product' and item_id = v_comp1 and batch_id = v_b1 and location_id = v_main;

  if v_balance <> 35 then
    raise exception 'TEST FAILED: Main Office balance is % (expected 35)', v_balance;
  end if;

  select on_hand into v_balance from public.stock_balances
  where item_type = 'product' and item_id = v_comp1 and batch_id = v_b1 and location_id = v_dist;

  if v_balance <> 5 then
    raise exception 'TEST FAILED: distributor balance is % (expected 5)', v_balance;
  end if;

  -- Insufficient stock.
  begin
    perform public.transfer_distributor_stock(v_comp1, v_b1, v_main, v_dist, 9999, null);
    raise exception 'TEST FAILED: over-transfer succeeded' using errcode = '90601';
  exception
    when sqlstate 'P0001' then
      raise notice 'PASS 3: distributor transfer rejects insufficient stock (P0001)';
  end;

  -- Expired batch.
  begin
    perform public.transfer_distributor_stock(v_comp1, v_exp, v_main, v_dist, 1, null);
    raise exception 'TEST FAILED: expired batch was transferred' using errcode = '90602';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 4: distributor transfer rejects an expired batch (22023)';
  end;

  -- Non-distributor destination.
  begin
    perform public.transfer_distributor_stock(v_comp1, v_b1, v_main, v_factory, 1, null);
    raise exception 'TEST FAILED: transfer to a factory succeeded' using errcode = '90603';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 5: distributor transfer rejects a non-distributor destination (22023)';
  end;

  -- Non-main-office source.
  begin
    perform public.transfer_distributor_stock(v_comp1, v_b1, v_dist, v_main, 1, null);
    raise exception 'TEST FAILED: transfer out of a distributor succeeded' using errcode = '90604';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 6: distributor transfer rejects a non-main-office source (22023)';
  end;

  -- Identical locations.
  begin
    perform public.transfer_distributor_stock(v_comp1, v_b1, v_main, v_main, 1, null);
    raise exception 'TEST FAILED: same-location transfer succeeded' using errcode = '90605';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 7: distributor transfer rejects identical locations (22023)';
  end;

  -- Pack-on-order kit.
  begin
    perform public.transfer_distributor_stock(
      v_kitpo,
      (select id from public.batches where batch_number = 'S6-PO-B1'),
      v_main,
      v_dist,
      1,
      null
    );
    raise exception 'TEST FAILED: pack-on-order kit was transferred' using errcode = '90606';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 8: distributor transfer rejects a pack-on-order kit (22023)';
  end;

  raise notice 'PASS 2: admin distributor transfer moves both legs atomically with one transfer_id';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 3 — editor: pre-packed kit assembly
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000006f2',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000006f2', true);

set local role authenticated;

do $$
declare
  v_main        uuid;
  v_comp1       uuid;
  v_comp2       uuid;
  v_kit         uuid;
  v_kit2        uuid;
  v_b1          uuid;
  v_b2          uuid;
  v_exp         uuid;
  v_c1          uuid;
  v_assembly    record;
  v_kit_batch   public.batches;
  v_balance     integer;
  v_rows        integer;
  v_expiry      date;
begin
  if public.get_my_role() is distinct from 'editor' then
    raise exception 'TEST SETUP FAILED: expected an editor session';
  end if;

  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select id into v_comp1 from public.products where sku_code = 'S6-COMP-1';
  select id into v_comp2 from public.products where sku_code = 'S6-COMP-2';
  select id into v_kit from public.products where sku_code = 'S6-KIT-1';
  select id into v_kit2 from public.products where sku_code = 'S6-KIT-2';

  select id into v_b1 from public.batches where product_id = v_comp1 and batch_number = 'S6-C1-A';
  select id into v_b2 from public.batches where product_id = v_comp1 and batch_number = 'S6-C1-B';
  select id into v_exp from public.batches where product_id = v_comp1 and batch_number = 'S6-C1-EXP';
  select id into v_c1 from public.batches where product_id = v_comp2 and batch_number = 'S6-C2-A';

  select expiry_date into v_expiry from public.batches where id = v_b1;

  select * into v_assembly
  from public.assemble_prepacked_kits(
    p_kit_product_id    => v_kit,
    p_location_id       => v_main,
    p_quantity          => 3,
    p_kit_batch_number  => 'S6-KIT-B1',
    p_mfg_date          => current_date,
    p_component_batches => jsonb_build_array(
      jsonb_build_object('component_product_id', v_comp1, 'batch_id', v_b1, 'quantity', 4),
      jsonb_build_object('component_product_id', v_comp1, 'batch_id', v_b2, 'quantity', 2),
      jsonb_build_object('component_product_id', v_comp2, 'batch_id', v_c1, 'quantity', 3)
    ),
    p_notes             => 'S6 pre-packed assembly'
  );

  if v_assembly.assembly_number not like 'KIT-%' then
    raise exception 'TEST FAILED: unexpected assembly number %', v_assembly.assembly_number;
  end if;

  if v_assembly.expiry_date is distinct from v_expiry then
    raise exception 'TEST FAILED: kit expiry % is not the earliest component expiry %',
      v_assembly.expiry_date, v_expiry;
  end if;

  select * into v_kit_batch from public.batches where id = v_assembly.kit_batch_id;

  if v_kit_batch.product_id is distinct from v_kit
     or v_kit_batch.expiry_date is distinct from v_expiry
     or v_kit_batch.batch_mrp is distinct from 999::numeric
  then
    raise exception 'TEST FAILED: kit batch is not product/expiry/MRP as expected';
  end if;

  select on_hand into v_balance from public.stock_balances
  where item_type = 'product' and item_id = v_comp1 and batch_id = v_b1 and location_id = v_main;
  if v_balance <> 31 then
    raise exception 'TEST FAILED: comp1 batch A on_hand is % (expected 31)', v_balance;
  end if;

  select on_hand into v_balance from public.stock_balances
  where item_type = 'product' and item_id = v_comp1 and batch_id = v_b2 and location_id = v_main;
  if v_balance <> 8 then
    raise exception 'TEST FAILED: comp1 batch B on_hand is % (expected 8)', v_balance;
  end if;

  select on_hand into v_balance from public.stock_balances
  where item_type = 'product' and item_id = v_comp2 and batch_id = v_c1 and location_id = v_main;
  if v_balance <> 27 then
    raise exception 'TEST FAILED: comp2 on_hand is % (expected 27)', v_balance;
  end if;

  select on_hand into v_balance from public.stock_balances
  where item_type = 'packaging' and batch_id is null and location_id = v_main
    and item_id = (select id from public.packaging_materials where packaging_code = 'S6-BOX');
  if v_balance <> 47 then
    raise exception 'TEST FAILED: kit box on_hand is % (expected 47)', v_balance;
  end if;

  select on_hand into v_balance from public.stock_balances
  where item_type = 'product' and item_id = v_kit and batch_id = v_assembly.kit_batch_id and location_id = v_main;
  if v_balance <> 3 then
    raise exception 'TEST FAILED: assembled kit on_hand is % (expected 3)', v_balance;
  end if;

  select count(*) into v_rows from public.kit_assemblies where id = v_assembly.kit_assembly_id;
  if v_rows <> 1 then
    raise exception 'TEST FAILED: kit_assemblies header missing';
  end if;

  select count(*) into v_rows
  from public.kit_assembly_consumptions
  where kit_assembly_id = v_assembly.kit_assembly_id;
  if v_rows <> 4 then
    raise exception 'TEST FAILED: % consumption rows (expected 4)', v_rows;
  end if;

  select count(*) into v_rows
  from public.stock_movements
  where reference_id = v_assembly.kit_assembly_id;
  if v_rows <> 5 then
    raise exception 'TEST FAILED: % assembly ledger rows (expected 5)', v_rows;
  end if;

  raise notice 'PASS 9: editor assembles a pre-packed kit, inheriting the earliest component expiry';

  -- Editor can also transfer distributor stock.
  perform public.transfer_distributor_stock(
    p_product_id       => v_comp1,
    p_batch_id         => v_b2,
    p_from_location_id => v_main,
    p_to_location_id   => (select linked_location_id from public.buyers where company_name = 'S6 Distributor'),
    p_quantity         => 1,
    p_notes            => 'S6 editor transfer'
  );

  raise notice 'PASS 10: editor can transfer distributor stock';

  -- Under-allocated component.
  begin
    perform public.assemble_prepacked_kits(
      p_kit_product_id    => v_kit,
      p_location_id       => v_main,
      p_quantity          => 1,
      p_kit_batch_number  => 'S6-KIT-BAD-1',
      p_mfg_date          => current_date,
      p_component_batches => jsonb_build_array(
        jsonb_build_object('component_product_id', v_comp1, 'batch_id', v_b1, 'quantity', 2),
        jsonb_build_object('component_product_id', v_comp2, 'batch_id', v_c1, 'quantity', 0)
      )
    );
    raise exception 'TEST FAILED: under-allocated assembly succeeded' using errcode = '90611';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 11: kit assembly rejects under/zero allocations (22023)';
  end;

  -- Missing component.
  begin
    perform public.assemble_prepacked_kits(
      p_kit_product_id    => v_kit,
      p_location_id       => v_main,
      p_quantity          => 1,
      p_kit_batch_number  => 'S6-KIT-BAD-2',
      p_mfg_date          => current_date,
      p_component_batches => jsonb_build_array(
        jsonb_build_object('component_product_id', v_comp1, 'batch_id', v_b1, 'quantity', 2)
      )
    );
    raise exception 'TEST FAILED: assembly without every component succeeded' using errcode = '90612';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 12: kit assembly rejects a missing component allocation (22023)';
  end;

  -- Unknown component.
  begin
    perform public.assemble_prepacked_kits(
      p_kit_product_id    => v_kit,
      p_location_id       => v_main,
      p_quantity          => 1,
      p_kit_batch_number  => 'S6-KIT-BAD-3',
      p_mfg_date          => current_date,
      p_component_batches => jsonb_build_array(
        jsonb_build_object('component_product_id', v_comp1, 'batch_id', v_b1, 'quantity', 2),
        jsonb_build_object('component_product_id', v_comp2, 'batch_id', v_c1, 'quantity', 1),
        jsonb_build_object('component_product_id', v_kit2, 'batch_id', v_c1, 'quantity', 1)
      )
    );
    raise exception 'TEST FAILED: non-component allocation succeeded' using errcode = '90613';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 13: kit assembly rejects a component that is not in the kit (22023)';
  end;

  -- Expired component.
  begin
    perform public.assemble_prepacked_kits(
      p_kit_product_id    => v_kit,
      p_location_id       => v_main,
      p_quantity          => 1,
      p_kit_batch_number  => 'S6-KIT-BAD-4',
      p_mfg_date          => current_date,
      p_component_batches => jsonb_build_array(
        jsonb_build_object('component_product_id', v_comp1, 'batch_id', v_exp, 'quantity', 2),
        jsonb_build_object('component_product_id', v_comp2, 'batch_id', v_c1, 'quantity', 1)
      )
    );
    raise exception 'TEST FAILED: expired component was assembled' using errcode = '90614';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 14: kit assembly rejects an expired component batch (22023)';
  end;

  -- NaN / Infinity MRP.
  begin
    perform public.assemble_prepacked_kits(
      p_kit_product_id    => v_kit,
      p_location_id       => v_main,
      p_quantity          => 1,
      p_kit_batch_number  => 'S6-KIT-NAN',
      p_mfg_date          => current_date,
      p_batch_mrp         => 'NaN',
      p_component_batches => jsonb_build_array(
        jsonb_build_object('component_product_id', v_comp1, 'batch_id', v_b1, 'quantity', 2),
        jsonb_build_object('component_product_id', v_comp2, 'batch_id', v_c1, 'quantity', 1)
      )
    );
    raise exception 'TEST FAILED: NaN MRP was accepted' using errcode = '90615';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 15: kit assembly rejects NaN MRP (22023)';
  end;

  begin
    perform public.assemble_prepacked_kits(
      p_kit_product_id    => v_kit,
      p_location_id       => v_main,
      p_quantity          => 1,
      p_kit_batch_number  => 'S6-KIT-INF',
      p_mfg_date          => current_date,
      p_batch_mrp         => 'Infinity',
      p_component_batches => jsonb_build_array(
        jsonb_build_object('component_product_id', v_comp1, 'batch_id', v_b1, 'quantity', 2),
        jsonb_build_object('component_product_id', v_comp2, 'batch_id', v_c1, 'quantity', 1)
      )
    );
    raise exception 'TEST FAILED: Infinity MRP was accepted' using errcode = '90616';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 16: kit assembly rejects Infinity MRP (22023)';
  end;

  -- Insufficient component stock: full rollback. The allocation sums exactly to
  -- the requirement (so it passes the allocation check) but exceeds on-hand.
  select count(*) into v_rows from public.kit_assemblies;

  begin
    perform public.assemble_prepacked_kits(
      p_kit_product_id    => v_kit,
      p_location_id       => v_main,
      p_quantity          => 100,
      p_kit_batch_number  => 'S6-KIT-SHORT',
      p_mfg_date          => current_date,
      p_component_batches => jsonb_build_array(
        jsonb_build_object('component_product_id', v_comp1, 'batch_id', v_b2, 'quantity', 200),
        jsonb_build_object('component_product_id', v_comp2, 'batch_id', v_c1, 'quantity', 100)
      )
    );
    raise exception 'TEST FAILED: assembly with insufficient components succeeded' using errcode = '90617';
  exception
    when sqlstate 'P0001' then
      if (select count(*) from public.kit_assemblies) <> v_rows then
        raise exception 'TEST FAILED: failed component assembly left an audit row';
      end if;

      raise notice 'PASS 17: insufficient component stock rolls the whole assembly back (P0001)';
  end;

  -- Insufficient kit outer packaging: components are fine, packaging is not.
  select count(*) into v_rows from public.kit_assemblies;

  begin
    perform public.assemble_prepacked_kits(
      p_kit_product_id    => v_kit2,
      p_location_id       => v_main,
      p_quantity          => 38,
      p_kit_batch_number  => 'S6-KIT2-SHORT',
      p_mfg_date          => current_date,
      p_component_batches => jsonb_build_array(
        jsonb_build_object('component_product_id', v_comp1, 'batch_id', v_b1, 'quantity', 31),
        jsonb_build_object('component_product_id', v_comp1, 'batch_id', v_b2, 'quantity', 7)
      )
    );
    raise exception 'TEST FAILED: assembly with insufficient packaging succeeded' using errcode = '90618';
  exception
    when sqlstate 'P0001' then
      if (select count(*) from public.kit_assemblies) <> v_rows then
        raise exception 'TEST FAILED: failed packaging assembly left an audit row';
      end if;

      raise notice 'PASS 18: insufficient kit outer packaging rolls the whole assembly back (P0001)';
  end;

  begin
    perform public.assemble_prepacked_kits(
      p_kit_product_id    => v_kit,
      p_location_id       => v_main,
      p_quantity          => 1,
      p_kit_batch_number  => 'S6-KIT-NOBATCH',
      p_mfg_date          => current_date,
      p_component_batches => '[]'::jsonb
    );
    raise exception 'TEST FAILED: assembly with no allocations succeeded' using errcode = '90619';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 19: kit assembly rejects an empty allocation list (22023)';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 4 — admin: Manual Safety Gate #3 stock adjustments
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000006f1',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000006f1', true);

set local role authenticated;

do $$
declare
  v_main      uuid;
  v_dist      uuid;
  v_comp1     uuid;
  v_comp2     uuid;
  v_kit       uuid;
  v_kitpo     uuid;
  v_rto       uuid;
  v_box       uuid;
  v_b1        uuid;
  v_b2        uuid;
  v_c1        uuid;
  v_c2        uuid;
  v_exp       uuid;
  v_kit_batch uuid;
  v_rto_batch uuid;
  v_po_batch  uuid;
  v_result    record;
  v_movement  public.stock_movements;
  v_balance   integer;
  v_before    integer;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select linked_location_id into v_dist
  from public.buyers
  where company_name = 'S6 Distributor';

  select id into v_comp1 from public.products where sku_code = 'S6-COMP-1';
  select id into v_comp2 from public.products where sku_code = 'S6-COMP-2';
  select id into v_kit from public.products where sku_code = 'S6-KIT-1';
  select id into v_kitpo from public.products where sku_code = 'S6-KIT-PO';
  select id into v_rto from public.products where sku_code = 'S6-RTO-ONLY';
  select id into v_box from public.packaging_materials where packaging_code = 'S6-BOX';

  select id into v_b1 from public.batches where product_id = v_comp1 and batch_number = 'S6-C1-A';
  select id into v_b2 from public.batches where product_id = v_comp1 and batch_number = 'S6-C1-B';
  select id into v_c1 from public.batches where product_id = v_comp2 and batch_number = 'S6-C2-A';
  select id into v_c2 from public.batches where product_id = v_comp2 and batch_number = 'S6-C2-B';
  select id into v_exp from public.batches where product_id = v_comp1 and batch_number = 'S6-C1-EXP';
  select id into v_kit_batch from public.batches where product_id = v_kit and batch_number = 'S6-KIT-B1';
  select id into v_rto_batch from public.batches where product_id = v_rto and batch_number = 'S6-RTO-B1';
  select id into v_po_batch from public.batches where product_id = v_kitpo and batch_number = 'S6-PO-B1';

  -- Missing / whitespace notes.
  begin
    perform public.adjust_stock_manually(
      v_main, 'product', v_comp1, v_b1, 'damaged_scrap', 1, '   '
    );
    raise exception 'TEST FAILED: whitespace notes were accepted' using errcode = '90621';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 20: Gate 3 rejects empty/whitespace inspection notes (22023)';
  end;

  -- damaged_scrap -> damage.
  select * into v_result
  from public.adjust_stock_manually(
    p_location_id => v_main,
    p_item_type   => 'product',
    p_item_id     => v_comp1,
    p_batch_id    => v_b1,
    p_reason_code => 'damaged_scrap',
    p_quantity    => 2,
    p_notes       => 'S6 warehouse leak inspection'
  );

  if v_result.quantity_change <> -2 or v_result.adjustment_number not like 'ADJ-%' then
    raise exception 'TEST FAILED: damaged_scrap result is % / %',
      v_result.quantity_change, v_result.adjustment_number;
  end if;

  select * into v_movement from public.stock_movements where id = v_result.stock_movement_id;

  if v_movement.movement_type <> 'damage' or v_movement.quantity_change <> -2 then
    raise exception 'TEST FAILED: damaged_scrap ledger row is % / %',
      v_movement.movement_type, v_movement.quantity_change;
  end if;

  select on_hand into v_balance from public.stock_balances
  where item_type = 'product' and item_id = v_comp1 and batch_id = v_b1 and location_id = v_main;

  if v_balance <> 29 then
    raise exception 'TEST FAILED: damaged_scrap balance is % (expected 29)', v_balance;
  end if;

  -- expired_write_off -> wastage.
  select * into v_result
  from public.adjust_stock_manually(
    p_location_id => v_main,
    p_item_type   => 'product',
    p_item_id     => v_comp2,
    p_batch_id    => v_c1,
    p_reason_code => 'expired_write_off',
    p_quantity    => 1,
    p_notes       => 'S6 expiry audit'
  );

  select * into v_movement from public.stock_movements where id = v_result.stock_movement_id;

  if v_movement.movement_type <> 'wastage' or v_movement.quantity_change <> -1 then
    raise exception 'TEST FAILED: expired_write_off ledger row is % / %',
      v_movement.movement_type, v_movement.quantity_change;
  end if;

  -- physical_count_surplus -> adjustment (positive).
  select * into v_result
  from public.adjust_stock_manually(
    p_location_id => v_main,
    p_item_type   => 'product',
    p_item_id     => v_comp1,
    p_batch_id    => v_b2,
    p_reason_code => 'physical_count_surplus',
    p_quantity    => 3,
    p_notes       => 'S6 physical count surplus'
  );

  if v_result.quantity_change <> 3 then
    raise exception 'TEST FAILED: physical_count_surplus delta is %', v_result.quantity_change;
  end if;

  select * into v_movement from public.stock_movements where id = v_result.stock_movement_id;
  if v_movement.movement_type <> 'adjustment' then
    raise exception 'TEST FAILED: physical_count_surplus movement is %', v_movement.movement_type;
  end if;

  select on_hand into v_balance from public.stock_balances
  where item_type = 'product' and item_id = v_comp1 and batch_id = v_b2 and location_id = v_main;
  if v_balance <> 10 then
    raise exception 'TEST FAILED: physical_count_surplus balance is % (expected 10)', v_balance;
  end if;

  -- physical_count_shortage -> adjustment (negative).
  select * into v_result
  from public.adjust_stock_manually(
    p_location_id => v_main,
    p_item_type   => 'product',
    p_item_id     => v_comp2,
    p_batch_id    => v_c2,
    p_reason_code => 'physical_count_shortage',
    p_quantity    => 1,
    p_notes       => 'S6 physical count shortage'
  );

  if v_result.quantity_change <> -1 then
    raise exception 'TEST FAILED: physical_count_shortage delta is %', v_result.quantity_change;
  end if;

  -- marketplace_rto_restock -> Main Office positive adjustment.
  select * into v_result
  from public.adjust_stock_manually(
    p_location_id        => v_main,
    p_item_type          => 'product',
    p_item_id            => v_kit,
    p_batch_id           => v_kit_batch,
    p_reason_code        => 'marketplace_rto_restock',
    p_quantity           => 2,
    p_notes              => 'RTO inspection passed, resealed',
    p_external_reference => 'AMZ-RTO-1001'
  );

  if v_result.quantity_change <> 2 then
    raise exception 'TEST FAILED: RTO restock delta is %', v_result.quantity_change;
  end if;

  select on_hand into v_balance from public.stock_balances
  where item_type = 'product' and item_id = v_kit and batch_id = v_kit_batch and location_id = v_main;
  if v_balance <> 5 then
    raise exception 'TEST FAILED: RTO restock kit balance is % (expected 5)', v_balance;
  end if;

  -- Expired RTO return cannot be restocked.
  begin
    perform public.adjust_stock_manually(
      v_main, 'product', v_comp1, v_exp, 'marketplace_rto_restock', 1,
      'RTO inspection on an expired batch'
    );
    raise exception 'TEST FAILED: expired RTO return was restocked' using errcode = '90622';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 21: marketplace_rto_restock rejects an expired batch (22023)';
  end;

  -- marketplace_rto_damaged -> zero-delta audit row, no ledger movement.
  select on_hand into v_before from public.stock_balances
  where item_type = 'product' and item_id = v_kit and batch_id = v_kit_batch and location_id = v_main;

  select * into v_result
  from public.adjust_stock_manually(
    p_location_id        => v_main,
    p_item_type          => 'product',
    p_item_id            => v_kit,
    p_batch_id           => v_kit_batch,
    p_reason_code        => 'marketplace_rto_damaged',
    p_quantity           => 1,
    p_notes              => 'RTO inspection rejected: leaked in transit',
    p_external_reference => 'AMZ-RTO-1002'
  );

  if v_result.quantity_change <> 0 or v_result.stock_movement_id is not null then
    raise exception 'TEST FAILED: marketplace_rto_damaged posted stock (% / %)',
      v_result.quantity_change, v_result.stock_movement_id;
  end if;

  select on_hand into v_balance from public.stock_balances
  where item_type = 'product' and item_id = v_kit and batch_id = v_kit_batch and location_id = v_main;
  if v_balance <> v_before then
    raise exception 'TEST FAILED: zero-delta RTO inspection changed balance % -> %',
      v_before, v_balance;
  end if;

  select count(*) into v_balance
  from public.stock_adjustments
  where adjustment_number = v_result.adjustment_number
    and stock_movement_id is null
    and quantity_change = 0;

  if v_balance <> 1 then
    raise exception 'TEST FAILED: zero-delta RTO audit row is missing or malformed';
  end if;

  raise notice 'PASS 22: marketplace_rto_damaged records a zero-delta Gate 3 audit row without touching stock';

  -- Packaging adjustment (no batch).
  select * into v_result
  from public.adjust_stock_manually(
    p_location_id => v_main,
    p_item_type   => 'packaging',
    p_item_id     => v_box,
    p_batch_id    => null,
    p_reason_code => 'damaged_scrap',
    p_quantity    => 1,
    p_notes       => 'S6 crushed gift boxes'
  );

  select * into v_movement from public.stock_movements where id = v_result.stock_movement_id;
  if v_movement.movement_type <> 'damage' or v_movement.batch_id is not null then
    raise exception 'TEST FAILED: packaging scrap movement is malformed';
  end if;

  raise notice 'PASS 23: packaging adjustments post damage movements with a null batch';

  -- Packaging with a batch is rejected.
  begin
    perform public.adjust_stock_manually(
      v_main, 'packaging', v_box, v_b1, 'damaged_scrap', 1, 'S6 invalid packaging batch'
    );
    raise exception 'TEST FAILED: packaging adjustment accepted a batch' using errcode = '90623';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 24: packaging adjustments reject a product batch (22023)';
  end;

  -- RTO inspection of packaging is rejected.
  begin
    perform public.adjust_stock_manually(
      v_main, 'packaging', v_box, null, 'marketplace_rto_restock', 1, 'S6 invalid RTO packaging'
    );
    raise exception 'TEST FAILED: packaging RTO restock succeeded' using errcode = '90624';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 25: marketplace RTO reasons reject packaging (22023)';
  end;

  -- RTO inspection outside the Main Office is rejected.
  begin
    perform public.adjust_stock_manually(
      v_dist, 'product', v_kit, v_kit_batch, 'marketplace_rto_restock', 1,
      'S6 invalid RTO location'
    );
    raise exception 'TEST FAILED: distributor RTO restock succeeded' using errcode = '90625';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 26: marketplace RTO reasons require the main office (22023)';
  end;

  -- Pack-on-order kit adjustment is rejected.
  begin
    perform public.adjust_stock_manually(
      v_main, 'product', v_kitpo, v_po_batch, 'physical_count_surplus', 1,
      'S6 invalid pack-on-order adjustment'
    );
    raise exception 'TEST FAILED: pack-on-order kit was adjusted' using errcode = '90626';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 27: pack-on-order kits reject manual adjustments (22023)';
  end;

  -- Zero-history audit-only product: the Sprint 6 delete guard blocks a delete.
  perform public.adjust_stock_manually(
    p_location_id => v_main,
    p_item_type   => 'product',
    p_item_id     => v_rto,
    p_batch_id    => v_rto_batch,
    p_reason_code => 'marketplace_rto_damaged',
    p_quantity    => 1,
    p_notes       => 'RTO rejected without any ledger history'
  );

  begin
    delete from public.products where id = v_rto;
    raise exception 'TEST FAILED: product with a zero-delta RTO audit row was deleted'
      using errcode = '90627';
  exception
    when sqlstate '23503' then
      raise notice 'PASS 28: zero-delta RTO audit rows protect their product from deletion (23503)';
  end;

  raise notice 'PASS 29: Gate 3 posts damage / wastage / adjustment movements and the immutable audit rows';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 5 — immutability (admin) + table-owner trigger
-- ----------------------------------------------------------------------------
do $$
declare
  v_assembly uuid;
  v_consumption uuid;
  v_adjustment uuid;
begin
  select id into v_assembly from public.kit_assemblies order by created_at limit 1;
  select id into v_consumption from public.kit_assembly_consumptions where kit_assembly_id = v_assembly limit 1;
  select id into v_adjustment from public.stock_adjustments order by created_at limit 1;

  begin
    insert into public.kit_assemblies (
      kit_product_id, kit_batch_id, location_id, quantity_assembled, kit_in_movement_id, assembled_by
    )
    values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 1, gen_random_uuid(), auth.uid());

    raise exception 'TEST FAILED: direct kit_assemblies insert succeeded' using errcode = '90631';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 30: direct kit_assemblies insert denied (42501)';
  end;

  begin
    insert into public.stock_adjustments (
      location_id, item_type, item_id, batch_id, reason_code, quantity, quantity_change, notes, adjusted_by
    )
    values (gen_random_uuid(), 'product', gen_random_uuid(), gen_random_uuid(), 'damaged_scrap', 1, -1, 'x', auth.uid());

    raise exception 'TEST FAILED: direct stock_adjustments insert succeeded' using errcode = '90632';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 31: direct stock_adjustments insert denied (42501)';
  end;

  begin
    update public.kit_assemblies set notes = 'tampered' where id = v_assembly;
    raise exception 'TEST FAILED: direct kit_assemblies update succeeded' using errcode = '90633';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 32: direct kit_assemblies update denied (42501)';
  end;

  begin
    delete from public.kit_assembly_consumptions where id = v_consumption;
    raise exception 'TEST FAILED: direct consumption delete succeeded' using errcode = '90634';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 33: direct kit_assembly_consumptions delete denied (42501)';
  end;

  begin
    delete from public.stock_adjustments where id = v_adjustment;
    raise exception 'TEST FAILED: direct stock_adjustments delete succeeded' using errcode = '90635';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 34: direct stock_adjustments delete denied (42501)';
  end;
end
$$;

-- Table owner: the append-only trigger still blocks mutations.
reset role;

do $$
declare
  v_assembly uuid;
  v_adjustment uuid;
begin
  select id into v_assembly from public.kit_assemblies order by created_at limit 1;
  select id into v_adjustment from public.stock_adjustments order by created_at limit 1;

  begin
    update public.kit_assemblies set notes = 'tampered' where id = v_assembly;
    raise exception 'TEST FAILED: the append-only trigger allowed a kit update'
      using errcode = '90641';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 35: inventory_audit_records_append_only blocks UPDATE (42501)';
  end;

  begin
    delete from public.stock_adjustments where id = v_adjustment;
    raise exception 'TEST FAILED: the append-only trigger allowed an adjustment delete'
      using errcode = '90642';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 36: inventory_audit_records_append_only blocks DELETE (42501)';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 6 — viewer: overall inventory read-only, no Sprint 6 access
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000006f3',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000006f3', true);

set local role authenticated;

do $$
declare
  v_rows      integer;
  v_balances  integer;
  v_batches   integer;
  v_main      uuid;
  v_dist      uuid;
  v_comp1     uuid;
  v_kit       uuid;
  v_b1        uuid;
begin
  if public.get_my_role() is distinct from 'viewer' then
    raise exception 'TEST SETUP FAILED: expected a viewer session';
  end if;

  select count(*) into v_rows from public.kit_assemblies;
  if v_rows <> 0 then
    raise exception 'TEST FAILED: viewer sees % kit assemblies', v_rows;
  end if;

  select count(*) into v_rows from public.kit_assembly_consumptions;
  if v_rows <> 0 then
    raise exception 'TEST FAILED: viewer sees % kit consumptions', v_rows;
  end if;

  select count(*) into v_rows from public.stock_adjustments;
  if v_rows <> 0 then
    raise exception 'TEST FAILED: viewer sees % stock adjustments', v_rows;
  end if;

  select count(*) into v_rows from public.stock_movements;
  if v_rows <> 0 then
    raise exception 'TEST FAILED: viewer sees % stock movements', v_rows;
  end if;

  select count(*) into v_balances from public.stock_balances;
  select count(*) into v_batches from public.batches;

  if v_balances = 0 or v_batches = 0 then
    raise exception 'TEST FAILED: viewer lost overall inventory visibility (balances %, batches %)',
      v_balances, v_batches;
  end if;

  raise notice 'PASS 37: viewer reads stock_balances + batches but no Sprint 6 / ledger tables';

  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select linked_location_id into v_dist from public.buyers where company_name = 'S6 Distributor';
  select id into v_comp1 from public.products where sku_code = 'S6-COMP-1';
  select id into v_kit from public.products where sku_code = 'S6-KIT-1';
  select id into v_b1 from public.batches where batch_number = 'S6-C1-A';

  begin
    perform public.transfer_distributor_stock(v_comp1, v_b1, v_main, v_dist, 1, null);
    raise exception 'TEST FAILED: viewer transferred stock' using errcode = '90651';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 38: viewer cannot transfer distributor stock (42501)';
  end;

  begin
    perform public.assemble_prepacked_kits(
      p_kit_product_id    => v_kit,
      p_location_id       => v_main,
      p_quantity          => 1,
      p_kit_batch_number  => 'S6-VIEWER',
      p_mfg_date          => current_date,
      p_component_batches => '[]'::jsonb
    );
    raise exception 'TEST FAILED: viewer assembled a kit' using errcode = '90652';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 39: viewer cannot assemble kits (42501)';
  end;

  begin
    perform public.adjust_stock_manually(
      v_main, 'product', v_comp1, v_b1, 'damaged_scrap', 1, 'viewer adjustment'
    );
    raise exception 'TEST FAILED: viewer adjusted stock' using errcode = '90653';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 40: viewer cannot adjust stock (42501)';
  end;

  begin
    update public.stock_adjustments set notes = 'tampered';
    raise exception 'TEST FAILED: viewer updated stock_adjustments' using errcode = '90654';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 41: viewer has no UPDATE grant on stock_adjustments (42501)';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 7 — inactive user: no role, no Sprint 6 RPCs
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000006f4',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000006f4', true);

set local role authenticated;

do $$
declare
  v_main  uuid;
  v_dist  uuid;
  v_comp1 uuid;
  v_b1    uuid;
begin
  if public.get_my_role() is not null then
    raise exception 'TEST FAILED: inactive user resolved a role';
  end if;

  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select linked_location_id into v_dist from public.buyers where company_name = 'S6 Distributor';
  select id into v_comp1 from public.products where sku_code = 'S6-COMP-1';
  select id into v_b1 from public.batches where batch_number = 'S6-C1-A';

  begin
    perform public.transfer_distributor_stock(v_comp1, v_b1, v_main, v_dist, 1, null);
    raise exception 'TEST FAILED: inactive user transferred stock' using errcode = '90661';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 42: inactive user cannot transfer distributor stock (42501)';
  end;

  begin
    perform public.adjust_stock_manually(
      v_main, 'product', v_comp1, v_b1, 'damaged_scrap', 1, 'inactive adjustment'
    );
    raise exception 'TEST FAILED: inactive user adjusted stock' using errcode = '90662';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 43: inactive user cannot adjust stock (42501)';
  end;
end
$$;

reset role;

rollback;
