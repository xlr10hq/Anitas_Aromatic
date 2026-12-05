-- ============================================================================
-- supabase/tests/sprint5_verify.sql
-- Sprint 5 acceptance checks — Goods Receipt Notes (Gate 2), batch receiving,
-- factory packaging auto-deduction and the append-only GRN audit trail.
--
-- TARGET: anita-aromatics-testing ONLY.
-- HOW TO RUN: run 0001 -> 0012 first, then execute this whole file in the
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
    '00000000-0000-4000-8000-0000000005f1',
    'sprint5.admin@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 5 Admin')
  ),
  (
    '00000000-0000-4000-8000-0000000005f2',
    'sprint5.editor@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 5 Editor')
  ),
  (
    '00000000-0000-4000-8000-0000000005f3',
    'sprint5.viewer@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 5 Viewer')
  ),
  (
    '00000000-0000-4000-8000-0000000005f4',
    'sprint5.inactive@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 5 Inactive')
  );

update public.users set role = 'admin'   where id = '00000000-0000-4000-8000-0000000005f1';
update public.users set role = 'editor'  where id = '00000000-0000-4000-8000-0000000005f2';
update public.users set role = 'viewer'  where id = '00000000-0000-4000-8000-0000000005f3';
update public.users
set role = 'admin', is_active = false
where id = '00000000-0000-4000-8000-0000000005f4';

-- ----------------------------------------------------------------------------
-- Phase 1 — admin: fixtures, released finished-goods PO, factory packaging
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000005f1',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000005f1', true);

set local role authenticated;

do $$
declare
  v_main      uuid;
  v_mfg       uuid;
  v_factory   uuid;
  v_pack_sup  uuid;
  v_btl       uuid;
  v_cap       uuid;
  v_box       uuid;
  v_p1        uuid;
  v_p2        uuid;
  v_po        uuid;
  v_status    public.po_status;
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

  insert into public.suppliers (name, supplier_type, gstin)
  values ('S5 Manufacturer', 'manufacturer', '27AAECS5678H1Z5')
  returning id, linked_location_id into v_mfg, v_factory;

  if v_factory is null then
    raise exception 'TEST SETUP FAILED: manufacturer factory location was not created';
  end if;

  insert into public.suppliers (name, supplier_type)
  values ('S5 Packaging Supplier', 'packaging_supplier')
  returning id into v_pack_sup;

  insert into public.packaging_materials (packaging_code, name, category, reorder_point)
  values ('S5-PKG-BTL', 'S5 Bottle 50ml', 'bottle', 10)
  returning id into v_btl;

  insert into public.packaging_materials (packaging_code, name, category, reorder_point)
  values ('S5-PKG-CAP', 'S5 Cap 50ml', 'cap', 10)
  returning id into v_cap;

  insert into public.packaging_materials (packaging_code, name, category, reorder_point)
  values ('S5-PKG-BOX', 'S5 Outer Box', 'box', 10)
  returning id into v_box;

  insert into public.products (sku_code, name, product_type, default_mrp, default_manufacturer_id)
  values ('S5-SINGLE-1', 'S5 Serum 30ml', 'single_product', 499, v_mfg)
  returning id into v_p1;

  insert into public.products (sku_code, name, product_type, default_mrp, default_manufacturer_id)
  values ('S5-SINGLE-2', 'S5 Balm 10g', 'single_product', 299, v_mfg)
  returning id into v_p2;

  insert into public.product_packaging_links (product_id, packaging_material_id, qty_per_unit)
  values
    (v_p1, v_btl, 1),
    (v_p1, v_cap, 2),
    (v_p2, v_box, 1);

  -- PO1: finished goods, released -> receivable by GRN.
  select purchase_order_id into v_po
  from public.create_purchase_order_with_items(
    p_po_type                => 'finished_goods',
    p_supplier_id            => v_mfg,
    p_delivery_location_id   => v_main,
    p_order_date             => current_date,
    p_expected_delivery_date => null,
    p_notes                  => 'S5-FG-PARTIAL',
    p_items                  => jsonb_build_array(
      jsonb_build_object('item_id', v_p1, 'ordered_qty', 10, 'unit_price', 200)
    )
  );

  perform public.approve_purchase_order(v_po);
  perform public.mark_purchase_order_sent(v_po);

  -- Packaging stock for the factory: 100 bottles + 200 caps.
  perform public.initialize_opening_stock(
    p_location_id => v_main,
    p_item_type   => 'packaging',
    p_item_id     => v_btl,
    p_quantity    => 100
  );

  perform public.initialize_opening_stock(
    p_location_id => v_main,
    p_item_type   => 'packaging',
    p_item_id     => v_cap,
    p_quantity    => 200
  );

  perform public.transfer_packaging_to_factory(
    p_packaging_material_id => v_btl,
    p_from_location_id      => v_main,
    p_to_location_id        => v_factory,
    p_quantity              => 100
  );

  perform public.transfer_packaging_to_factory(
    p_packaging_material_id => v_cap,
    p_from_location_id      => v_main,
    p_to_location_id        => v_factory,
    p_quantity              => 200
  );

  select status into v_status from public.purchase_orders where id = v_po;

  if v_status <> 'sent' then
    raise exception 'TEST FAILED: PO1 is % (expected sent)', v_status;
  end if;

  raise notice 'PASS 1: fixtures ready, finished-goods PO1 is sent, factory holds 100 bottles / 200 caps';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 2 — editor: partial GRN creates batch, receives stock, deducts factory
--           packaging (packaging_used + wastage) and writes the audit snapshot
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000005f2',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000005f2', true);

set local role authenticated;

do $$
declare
  v_main       uuid;
  v_factory    uuid;
  v_btl        uuid;
  v_cap        uuid;
  v_p1         uuid;
  v_po         uuid;
  v_po_item    uuid;
  v_grn        record;
  v_batch      public.batches;
  v_ded        public.grn_packaging_deductions;
  v_on_hand    integer;
  v_rows       integer;
  v_movements  integer;
begin
  if public.get_my_role() is distinct from 'editor' then
    raise exception 'TEST SETUP FAILED: expected an editor session';
  end if;

  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select linked_location_id into v_factory
  from public.suppliers where name = 'S5 Manufacturer';

  select id into v_btl from public.packaging_materials where packaging_code = 'S5-PKG-BTL';
  select id into v_cap from public.packaging_materials where packaging_code = 'S5-PKG-CAP';
  select id into v_p1 from public.products where sku_code = 'S5-SINGLE-1';
  select id into v_po from public.purchase_orders where notes = 'S5-FG-PARTIAL';
  select id into v_po_item from public.purchase_order_items where purchase_order_id = v_po;

  select * into v_grn
  from public.submit_grn(
    p_purchase_order_id       => v_po,
    p_received_date           => current_date,
    p_supplier_invoice_number => 'INV-S5-001',
    p_notes                   => 'S5 partial GRN',
    p_items                   => jsonb_build_array(
      jsonb_build_object(
        'purchase_order_item_id', v_po_item,
        'received_qty', 6,
        'damaged_qty', 2,
        'packaging_wastage_qty', 1,
        'batch_number', 'S5-BATCH-1',
        'mfg_date', current_date - 30,
        'expiry_date', current_date + 300,
        'batch_mrp', 499
      )
    )
  );

  if v_grn.grn_id is null or v_grn.grn_number is null then
    raise exception 'TEST FAILED: submit_grn returned no grn id/number';
  end if;

  if v_grn.grn_number not like 'GRN-%' then
    raise exception 'TEST FAILED: unexpected GRN number %', v_grn.grn_number;
  end if;

  if v_grn.po_status <> 'partially_received' then
    raise exception 'TEST FAILED: PO status after partial GRN is % (expected partially_received)',
      v_grn.po_status;
  end if;

  -- Batch created with the PO cost price and the submitted MRP.
  select * into v_batch
  from public.batches
  where product_id = v_p1 and batch_number = 'S5-BATCH-1';

  if not found then
    raise exception 'TEST FAILED: batch S5-BATCH-1 was not created';
  end if;

  if v_batch.cost_price is distinct from 200.00 then
    raise exception 'TEST FAILED: batch cost_price is % (expected 200.00)', v_batch.cost_price;
  end if;

  if v_batch.batch_mrp is distinct from 499.00 then
    raise exception 'TEST FAILED: batch MRP is % (expected 499.00)', v_batch.batch_mrp;
  end if;

  if v_batch.expiry_date is distinct from (current_date + 300) then
    raise exception 'TEST FAILED: batch expiry is % (expected %)',
      v_batch.expiry_date, current_date + 300;
  end if;

  -- Only received_qty (not damaged_qty) enters Main Office stock.
  select on_hand into v_on_hand
  from public.stock_balances
  where item_type = 'product'
    and item_id = v_p1
    and batch_id = v_batch.id
    and location_id = v_main;

  if v_on_hand is distinct from 6 then
    raise exception 'TEST FAILED: product on_hand is % (expected 6, damaged excluded)', v_on_hand;
  end if;

  -- (received 6 + damaged 2) * 1 bottle + wastage 1 * 1 => 100 - 9 = 91
  select on_hand into v_on_hand
  from public.stock_balances
  where item_type = 'packaging' and item_id = v_btl and location_id = v_factory;

  if v_on_hand is distinct from 91 then
    raise exception 'TEST FAILED: factory bottle on_hand is % (expected 91)', v_on_hand;
  end if;

  -- (received 6 + damaged 2) * 2 caps + wastage 1 * 2 => 200 - 18 = 182
  select on_hand into v_on_hand
  from public.stock_balances
  where item_type = 'packaging' and item_id = v_cap and location_id = v_factory;

  if v_on_hand is distinct from 182 then
    raise exception 'TEST FAILED: factory cap on_hand is % (expected 182)', v_on_hand;
  end if;

  -- Immutable deduction snapshot.
  select count(*) into v_rows
  from public.grn_packaging_deductions
  where grn_id = v_grn.grn_id;

  if v_rows <> 2 then
    raise exception 'TEST FAILED: % packaging deduction rows (expected 2)', v_rows;
  end if;

  select * into v_ded
  from public.grn_packaging_deductions
  where grn_id = v_grn.grn_id and packaging_material_id = v_btl;

  if not found then
    raise exception 'TEST FAILED: bottle deduction snapshot is missing';
  end if;

  if v_ded.used_qty <> 8 or v_ded.wastage_qty <> 1 or v_ded.total_deducted_qty <> 9 then
    raise exception 'TEST FAILED: bottle deduction is used %, wastage %, total % (expected 8/1/9)',
      v_ded.used_qty, v_ded.wastage_qty, v_ded.total_deducted_qty;
  end if;

  if v_ded.used_movement_id is null or v_ded.wastage_movement_id is null then
    raise exception 'TEST FAILED: deduction movement ids were not captured';
  end if;

  if v_ded.factory_location_id is distinct from v_factory then
    raise exception 'TEST FAILED: deduction factory location is % (expected %)',
      v_ded.factory_location_id, v_factory;
  end if;

  select count(*) into v_movements
  from public.stock_movements
  where reference_id = v_grn.grn_id
    and item_type = 'packaging'
    and movement_type in ('packaging_used', 'wastage');

  if v_movements <> 4 then
    raise exception 'TEST FAILED: % packaging ledger rows (expected 4)', v_movements;
  end if;

  select count(*) into v_rows from public.grn_items where grn_id = v_grn.grn_id;

  if v_rows <> 1 then
    raise exception 'TEST FAILED: % grn_items rows (expected 1)', v_rows;
  end if;

  if (select status from public.purchase_orders where id = v_po) <> 'partially_received' then
    raise exception 'TEST FAILED: PO1 was not advanced to partially_received';
  end if;

  if (select received_qty from public.purchase_order_items where id = v_po_item) <> 6 then
    raise exception 'TEST FAILED: PO line received_qty is not 6';
  end if;

  raise notice 'PASS 2: editor partial GRN books 6 units, creates the batch, deducts 9 bottles / 18 caps and snapshots the deduction';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 3 — admin: remaining units close the PO; closed POs reject new GRNs
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000005f1',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000005f1', true);

set local role authenticated;

do $$
declare
  v_factory uuid;
  v_btl     uuid;
  v_cap     uuid;
  v_p1      uuid;
  v_po      uuid;
  v_item    uuid;
  v_grn     record;
  v_on_hand integer;
  v_rows    integer;
  v_msg     text;
begin
  if public.get_my_role() is distinct from 'admin' then
    raise exception 'TEST SETUP FAILED: expected an admin session';
  end if;

  select linked_location_id into v_factory
  from public.suppliers where name = 'S5 Manufacturer';

  select id into v_btl from public.packaging_materials where packaging_code = 'S5-PKG-BTL';
  select id into v_cap from public.packaging_materials where packaging_code = 'S5-PKG-CAP';
  select id into v_p1 from public.products where sku_code = 'S5-SINGLE-1';
  select id into v_po from public.purchase_orders where notes = 'S5-FG-PARTIAL';
  select id into v_item from public.purchase_order_items where purchase_order_id = v_po;

  select * into v_grn
  from public.submit_grn(
    p_purchase_order_id => v_po,
    p_received_date     => current_date,
    p_notes             => 'S5 closing GRN',
    p_items             => jsonb_build_array(
      jsonb_build_object(
        'purchase_order_item_id', v_item,
        'received_qty', 4,
        'batch_number', 'S5-BATCH-1',
        'mfg_date', current_date - 30,
        'expiry_date', current_date + 300,
        'batch_mrp', 499
      )
    )
  );

  if v_grn.po_status <> 'closed' then
    raise exception 'TEST FAILED: PO status after full receipt is % (expected closed)', v_grn.po_status;
  end if;

  select on_hand into v_on_hand
  from public.stock_balances
  where item_type = 'packaging' and item_id = v_btl and location_id = v_factory;

  if v_on_hand is distinct from 87 then
    raise exception 'TEST FAILED: factory bottle on_hand is % (expected 87)', v_on_hand;
  end if;

  select on_hand into v_on_hand
  from public.stock_balances
  where item_type = 'packaging' and item_id = v_cap and location_id = v_factory;

  if v_on_hand is distinct from 174 then
    raise exception 'TEST FAILED: factory cap on_hand is % (expected 174)', v_on_hand;
  end if;

  select count(*) into v_rows
  from public.batches
  where product_id = v_p1 and batch_number = 'S5-BATCH-1';

  if v_rows <> 1 then
    raise exception 'TEST FAILED: % batch rows for S5-BATCH-1 (expected 1)', v_rows;
  end if;

  begin
    perform public.submit_grn(
      p_purchase_order_id => v_po,
      p_received_date     => current_date,
      p_items             => jsonb_build_array(
        jsonb_build_object(
          'purchase_order_item_id', v_item,
          'received_qty', 1,
          'batch_number', 'S5-BATCH-1',
          'expiry_date', current_date + 300,
          'batch_mrp', 499
        )
      )
    );

    raise exception 'TEST FAILED: a closed purchase order accepted a GRN'
      using errcode = '90501';
  exception
    when sqlstate '22023' then
      get stacked diagnostics v_msg = message_text;

      if v_msg not like 'Only sent or partially received%' then
        raise exception 'TEST FAILED: unexpected closed-PO error: %', v_msg;
      end if;

      raise notice 'PASS 3: closed PO rejects further receipts (22023)';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 4 — insufficient factory packaging rolls back the ENTIRE GRN
-- ----------------------------------------------------------------------------
do $$
declare
  v_main    uuid;
  v_mfg     uuid;
  v_p2      uuid;
  v_box     uuid;
  v_po      uuid;
  v_item    uuid;
  v_rows    integer;
  v_msg     text;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office' limit 1;

  select id into v_mfg from public.suppliers where name = 'S5 Manufacturer';
  select id into v_p2 from public.products where sku_code = 'S5-SINGLE-2';
  select id into v_box from public.packaging_materials where packaging_code = 'S5-PKG-BOX';

  select purchase_order_id into v_po
  from public.create_purchase_order_with_items(
    p_po_type                => 'finished_goods',
    p_supplier_id            => v_mfg,
    p_delivery_location_id   => v_main,
    p_order_date             => current_date,
    p_expected_delivery_date => null,
    p_notes                  => 'S5-FG-SHORTAGE',
    p_items                  => jsonb_build_array(
      jsonb_build_object('item_id', v_p2, 'ordered_qty', 5, 'unit_price', 50)
    )
  );

  perform public.approve_purchase_order(v_po);
  perform public.mark_purchase_order_sent(v_po);

  select id into v_item from public.purchase_order_items where purchase_order_id = v_po;

  begin
    perform public.submit_grn(
      p_purchase_order_id => v_po,
      p_received_date     => current_date,
      p_items             => jsonb_build_array(
        jsonb_build_object(
          'purchase_order_item_id', v_item,
          'received_qty', 5,
          'batch_number', 'S5-BATCH-2',
          'mfg_date', current_date - 10,
          'expiry_date', current_date + 200,
          'batch_mrp', 299
        )
      )
    );

    raise exception 'TEST FAILED: GRN succeeded with no factory packaging'
      using errcode = '90511';
  exception
    when sqlstate 'P0001' then
      get stacked diagnostics v_msg = message_text;

      if v_msg not like 'Insufficient factory packaging:%' then
        raise exception 'TEST FAILED: unexpected shortage error: %', v_msg;
      end if;

      if position('S5-PKG-BOX' in v_msg) = 0 then
        raise exception 'TEST FAILED: shortage error does not name the packaging code: %', v_msg;
      end if;

      raise notice 'PASS 4: insufficient factory packaging aborts the GRN (P0001)';
  end;

  -- Everything the failed GRN wrote must be gone.
  select count(*) into v_rows
  from public.goods_receipt_notes where purchase_order_id = v_po;

  if v_rows <> 0 then
    raise exception 'TEST FAILED: % GRN headers survived the rollback', v_rows;
  end if;

  select count(*) into v_rows
  from public.grn_items
  where purchase_order_item_id = v_item;

  if v_rows <> 0 then
    raise exception 'TEST FAILED: % GRN lines survived the rollback', v_rows;
  end if;

  select count(*) into v_rows
  from public.batches
  where product_id = v_p2 and batch_number = 'S5-BATCH-2';

  if v_rows <> 0 then
    raise exception 'TEST FAILED: the batch survived the rollback';
  end if;

  select count(*) into v_rows
  from public.stock_balances
  where item_type = 'product' and item_id = v_p2 and location_id = v_main;

  if v_rows <> 0 then
    raise exception 'TEST FAILED: product balances survived the rollback';
  end if;

  select count(*) into v_rows
  from public.stock_movements
  where item_type = 'product' and item_id = v_p2;

  if v_rows <> 0 then
    raise exception 'TEST FAILED: % ledger rows survived the rollback', v_rows;
  end if;

  if (select status from public.purchase_orders where id = v_po) <> 'sent' then
    raise exception 'TEST FAILED: PO2 status changed despite the rollback';
  end if;

  if (select received_qty from public.purchase_order_items where id = v_item) <> 0 then
    raise exception 'TEST FAILED: PO2 received_qty changed despite the rollback';
  end if;

  raise notice 'PASS 5: the failed GRN left zero GRN/batch/stock/PO changes behind';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 5 — packaging PO: stock in, no batch, no BOM deduction
-- ----------------------------------------------------------------------------
do $$
declare
  v_main   uuid;
  v_pack   uuid;
  v_cap    uuid;
  v_po     uuid;
  v_item   uuid;
  v_grn    record;
  v_line   public.grn_items;
  v_on_hand integer;
  v_rows   integer;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office' limit 1;

  select id into v_pack from public.suppliers where name = 'S5 Packaging Supplier';
  select id into v_cap from public.packaging_materials where packaging_code = 'S5-PKG-CAP';

  select purchase_order_id into v_po
  from public.create_purchase_order_with_items(
    p_po_type                => 'packaging',
    p_supplier_id            => v_pack,
    p_delivery_location_id   => v_main,
    p_order_date             => current_date,
    p_expected_delivery_date => null,
    p_notes                  => 'S5-PACKAGING',
    p_items                  => jsonb_build_array(
      jsonb_build_object('item_id', v_cap, 'ordered_qty', 10, 'unit_price', 2)
    )
  );

  perform public.approve_purchase_order(v_po);
  perform public.mark_purchase_order_sent(v_po);

  select id into v_item from public.purchase_order_items where purchase_order_id = v_po;

  select * into v_grn
  from public.submit_grn(
    p_purchase_order_id => v_po,
    p_received_date     => current_date,
    p_notes             => 'S5 packaging GRN',
    p_items             => jsonb_build_array(
      jsonb_build_object('purchase_order_item_id', v_item, 'received_qty', 10)
    )
  );

  if v_grn.po_status <> 'closed' then
    raise exception 'TEST FAILED: packaging PO status is % (expected closed)', v_grn.po_status;
  end if;

  select * into v_line from public.grn_items where grn_id = v_grn.grn_id;

  if not found then
    raise exception 'TEST FAILED: packaging GRN line is missing';
  end if;

  if v_line.batch_id is not null then
    raise exception 'TEST FAILED: packaging GRN line carries a batch_id';
  end if;

  if v_line.packaging_wastage_qty <> 0 then
    raise exception 'TEST FAILED: packaging GRN line records wastage';
  end if;

  select on_hand into v_on_hand
  from public.stock_balances
  where item_type = 'packaging' and item_id = v_cap and location_id = v_main;

  if v_on_hand is distinct from 10 then
    raise exception 'TEST FAILED: Main Office cap on_hand is % (expected 10)', v_on_hand;
  end if;

  select count(*) into v_rows
  from public.grn_packaging_deductions
  where grn_id = v_grn.grn_id;

  if v_rows <> 0 then
    raise exception 'TEST FAILED: packaging PO created % BOM deductions', v_rows;
  end if;

  raise notice 'PASS 6: packaging GRN adds 10 caps with batch_id null and zero BOM deductions';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 6 — guardrails: PO status, over-receive, batch consistency
-- ----------------------------------------------------------------------------
do $$
declare
  v_main     uuid;
  v_mfg      uuid;
  v_p1       uuid;
  v_kit      uuid;
  v_po       uuid;
  v_item     uuid;
  v_grn      record;
  v_rows     integer;
  v_received integer;
  v_msg      text;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office' limit 1;

  select id into v_mfg from public.suppliers where name = 'S5 Manufacturer';
  select id into v_p1 from public.products where sku_code = 'S5-SINGLE-1';

  -- 6a. draft --------------------------------------------------------------
  select purchase_order_id into v_po
  from public.create_purchase_order_with_items(
    p_po_type => 'finished_goods', p_supplier_id => v_mfg,
    p_delivery_location_id => v_main, p_order_date => current_date,
    p_expected_delivery_date => null, p_notes => 'S5-DRAFT',
    p_items => jsonb_build_array(
      jsonb_build_object('item_id', v_p1, 'ordered_qty', 1, 'unit_price', 200)
    )
  );

  select id into v_item from public.purchase_order_items where purchase_order_id = v_po;

  begin
    perform public.submit_grn(
      p_purchase_order_id => v_po, p_received_date => current_date,
      p_items => jsonb_build_array(
        jsonb_build_object(
          'purchase_order_item_id', v_item, 'received_qty', 1,
          'batch_number', 'S5-DRAFT-B', 'expiry_date', current_date + 100, 'batch_mrp', 499
        )
      )
    );

    raise exception 'TEST FAILED: a draft purchase order accepted a GRN'
      using errcode = '90521';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 7: draft PO rejects GRN (22023)';
  end;

  -- 6b. approved (not yet sent) -------------------------------------------
  select purchase_order_id into v_po
  from public.create_purchase_order_with_items(
    p_po_type => 'finished_goods', p_supplier_id => v_mfg,
    p_delivery_location_id => v_main, p_order_date => current_date,
    p_expected_delivery_date => null, p_notes => 'S5-APPROVED',
    p_items => jsonb_build_array(
      jsonb_build_object('item_id', v_p1, 'ordered_qty', 2, 'unit_price', 200)
    )
  );

  perform public.approve_purchase_order(v_po);

  select id into v_item from public.purchase_order_items where purchase_order_id = v_po;

  begin
    perform public.submit_grn(
      p_purchase_order_id => v_po, p_received_date => current_date,
      p_items => jsonb_build_array(
        jsonb_build_object(
          'purchase_order_item_id', v_item, 'received_qty', 2,
          'batch_number', 'S5-APPROVED-B', 'expiry_date', current_date + 100, 'batch_mrp', 499
        )
      )
    );

    raise exception 'TEST FAILED: an approved-but-unsent PO accepted a GRN'
      using errcode = '90522';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 8: approved (unsent) PO rejects GRN (22023)';
  end;

  -- 6c. cancelled ----------------------------------------------------------
  select purchase_order_id into v_po
  from public.create_purchase_order_with_items(
    p_po_type => 'finished_goods', p_supplier_id => v_mfg,
    p_delivery_location_id => v_main, p_order_date => current_date,
    p_expected_delivery_date => null, p_notes => 'S5-CANCELLED',
    p_items => jsonb_build_array(
      jsonb_build_object('item_id', v_p1, 'ordered_qty', 1, 'unit_price', 200)
    )
  );

  perform public.cancel_purchase_order(v_po, 'S5 test cancellation');

  select id into v_item from public.purchase_order_items where purchase_order_id = v_po;

  begin
    perform public.submit_grn(
      p_purchase_order_id => v_po, p_received_date => current_date,
      p_items => jsonb_build_array(
        jsonb_build_object(
          'purchase_order_item_id', v_item, 'received_qty', 1,
          'batch_number', 'S5-CANCEL-B', 'expiry_date', current_date + 100, 'batch_mrp', 499
        )
      )
    );

    raise exception 'TEST FAILED: a cancelled purchase order accepted a GRN'
      using errcode = '90523';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 9: cancelled PO rejects GRN (22023)';
  end;

  -- 6d. over-receive -------------------------------------------------------
  select purchase_order_id into v_po
  from public.create_purchase_order_with_items(
    p_po_type => 'finished_goods', p_supplier_id => v_mfg,
    p_delivery_location_id => v_main, p_order_date => current_date,
    p_expected_delivery_date => null, p_notes => 'S5-OVERRECEIVE',
    p_items => jsonb_build_array(
      jsonb_build_object('item_id', v_p1, 'ordered_qty', 5, 'unit_price', 200)
    )
  );

  perform public.approve_purchase_order(v_po);
  perform public.mark_purchase_order_sent(v_po);

  select id into v_item from public.purchase_order_items where purchase_order_id = v_po;

  begin
    perform public.submit_grn(
      p_purchase_order_id => v_po, p_received_date => current_date,
      p_items => jsonb_build_array(
        jsonb_build_object(
          'purchase_order_item_id', v_item, 'received_qty', 6,
          'batch_number', 'S5-OVER-B', 'expiry_date', current_date + 100, 'batch_mrp', 499
        )
      )
    );

    raise exception 'TEST FAILED: over-receiving was accepted'
      using errcode = '90524';
  exception
    when sqlstate '22023' then
      get stacked diagnostics v_msg = message_text;

      if v_msg not like 'Received quantity exceeds remaining ordered quantity for line%' then
        raise exception 'TEST FAILED: unexpected over-receive error: %', v_msg;
      end if;

      raise notice 'PASS 10: over-receiving rejected (22023)';
  end;

  select count(*) into v_rows from public.goods_receipt_notes where purchase_order_id = v_po;

  if v_rows <> 0 then
    raise exception 'TEST FAILED: over-receive attempt left % GRN rows', v_rows;
  end if;

  select received_qty into v_received
  from public.purchase_order_items where id = v_item;

  if v_received <> 0 then
    raise exception 'TEST FAILED: over-receive attempt changed received_qty to %', v_received;
  end if;

  -- 6e. batch expiry / MRP conflicts ---------------------------------------
  select purchase_order_id into v_po
  from public.create_purchase_order_with_items(
    p_po_type => 'finished_goods', p_supplier_id => v_mfg,
    p_delivery_location_id => v_main, p_order_date => current_date,
    p_expected_delivery_date => null, p_notes => 'S5-BATCH-MISMATCH',
    p_items => jsonb_build_array(
      jsonb_build_object('item_id', v_p1, 'ordered_qty', 10, 'unit_price', 200)
    )
  );

  perform public.approve_purchase_order(v_po);
  perform public.mark_purchase_order_sent(v_po);

  select id into v_item from public.purchase_order_items where purchase_order_id = v_po;

  select * into v_grn
  from public.submit_grn(
    p_purchase_order_id => v_po, p_received_date => current_date,
    p_items => jsonb_build_array(
      jsonb_build_object(
        'purchase_order_item_id', v_item, 'received_qty', 3,
        'batch_number', 'S5-BATCH-X',
        'mfg_date', current_date - 20,
        'expiry_date', current_date + 400,
        'batch_mrp', 499
      )
    )
  );

  if v_grn.po_status <> 'partially_received' then
    raise exception 'TEST FAILED: PO7 status is % (expected partially_received)', v_grn.po_status;
  end if;

  -- Same batch, different expiry.
  begin
    perform public.submit_grn(
      p_purchase_order_id => v_po, p_received_date => current_date,
      p_items => jsonb_build_array(
        jsonb_build_object(
          'purchase_order_item_id', v_item, 'received_qty', 2,
          'batch_number', 'S5-BATCH-X',
          'mfg_date', current_date - 20,
          'expiry_date', current_date + 500,
          'batch_mrp', 499
        )
      )
    );

    raise exception 'TEST FAILED: conflicting batch expiry was accepted'
      using errcode = '90525';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 11: existing batch rejects a different expiry (22023)';
  end;

  -- Same batch, different MRP.
  begin
    perform public.submit_grn(
      p_purchase_order_id => v_po, p_received_date => current_date,
      p_items => jsonb_build_array(
        jsonb_build_object(
          'purchase_order_item_id', v_item, 'received_qty', 2,
          'batch_number', 'S5-BATCH-X',
          'mfg_date', current_date - 20,
          'expiry_date', current_date + 400,
          'batch_mrp', 550
        )
      )
    );

    raise exception 'TEST FAILED: conflicting batch MRP was accepted'
      using errcode = '90526';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 12: existing batch rejects a different MRP (22023)';
  end;

  select count(*) into v_rows from public.goods_receipt_notes where purchase_order_id = v_po;

  if v_rows <> 1 then
    raise exception 'TEST FAILED: % GRNs on PO7 (expected only the first)', v_rows;
  end if;

  select received_qty into v_received
  from public.purchase_order_items where id = v_item;

  if v_received <> 3 then
    raise exception 'TEST FAILED: PO7 received_qty is % (expected 3)', v_received;
  end if;

  raise notice 'PASS 13: failed batch-conflict receipts changed nothing';

  -- 6f. Non-finite batch MRP ------------------------------------------------
  begin
    perform public.submit_grn(
      p_purchase_order_id => v_po, p_received_date => current_date,
      p_items => jsonb_build_array(
        jsonb_build_object(
          'purchase_order_item_id', v_item, 'received_qty', 1,
          'batch_number', 'S5-NAN-BATCH',
          'expiry_date', current_date + 100,
          'batch_mrp', 'NaN'
        )
      )
    );

    raise exception 'TEST FAILED: NaN batch MRP was accepted' using errcode = '90527';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 14: NaN batch MRP rejected (22023)';
  end;

  begin
    perform public.submit_grn(
      p_purchase_order_id => v_po, p_received_date => current_date,
      p_items => jsonb_build_array(
        jsonb_build_object(
          'purchase_order_item_id', v_item, 'received_qty', 1,
          'batch_number', 'S5-INF-BATCH',
          'expiry_date', current_date + 100,
          'batch_mrp', 'Infinity'
        )
      )
    );

    raise exception 'TEST FAILED: Infinite batch MRP was accepted' using errcode = '90528';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 15: Infinity batch MRP rejected (22023)';
  end;

  select count(*) into v_rows
  from public.batches
  where batch_number in ('S5-NAN-BATCH', 'S5-INF-BATCH');

  if v_rows <> 0 then
    raise exception 'TEST FAILED: a non-finite MRP created % batches', v_rows;
  end if;

  -- 6g. Pack-on-order kits cannot be ordered on a purchase order -------------
  insert into public.products (
    sku_code, name, product_type, kit_packing_mode, default_mrp, default_manufacturer_id
  )
  values (
    'S5-KIT-PO', 'S5 Pack On Order Kit', 'combo_kit', 'pack_on_order', 999, v_mfg
  )
  returning id into v_kit;

  begin
    perform public.create_purchase_order_with_items(
      p_po_type => 'finished_goods',
      p_supplier_id => v_mfg,
      p_delivery_location_id => v_main,
      p_order_date => current_date,
      p_expected_delivery_date => null,
      p_notes => 'S5-PACKONORDER',
      p_items => jsonb_build_array(
        jsonb_build_object('item_id', v_kit, 'ordered_qty', 1, 'unit_price', 100)
      )
    );

    raise exception 'TEST FAILED: a pack-on-order kit was ordered on a PO'
      using errcode = '90529';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 16: pack-on-order kit rejected on a PO line (22023)';
  end;

  select count(*) into v_rows from public.purchase_orders where notes = 'S5-PACKONORDER';

  if v_rows <> 0 then
    raise exception 'TEST FAILED: pack-on-order PO header survived the rollback';
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 7 — admin: no direct INSERT / UPDATE / DELETE on GRN tables
-- ----------------------------------------------------------------------------
do $$
declare
  v_grn  uuid;
  v_item uuid;
  v_po   uuid;
begin
  select id into v_grn from public.goods_receipt_notes order by created_at limit 1;
  select id into v_item from public.grn_items where grn_id = v_grn limit 1;

  begin
    insert into public.goods_receipt_notes (
      purchase_order_id, supplier_id, delivery_location_id, received_by
    )
    values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), auth.uid());

    raise exception 'TEST FAILED: direct GRN insert succeeded' using errcode = '90531';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 17: direct goods_receipt_notes insert denied (42501)';
  end;

  begin
    update public.goods_receipt_notes set notes = 'tampered' where id = v_grn;

    raise exception 'TEST FAILED: direct GRN update succeeded' using errcode = '90532';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 18: direct goods_receipt_notes update denied (42501)';
  end;

  begin
    delete from public.grn_items where id = v_item;

    raise exception 'TEST FAILED: direct GRN line delete succeeded' using errcode = '90533';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 19: direct grn_items delete denied (42501)';
  end;

  begin
    delete from public.grn_packaging_deductions where grn_id = v_grn;

    raise exception 'TEST FAILED: direct deduction delete succeeded' using errcode = '90534';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 20: direct grn_packaging_deductions delete denied (42501)';
  end;

  -- Gate 2 integrity: `received_qty` has no column-level UPDATE grant, so even
  -- an admin cannot bypass submit_grn() on a receivable (sent) PO.
  select id into v_po from public.purchase_orders where notes = 'S5-OVERRECEIVE';
  select id into v_item from public.purchase_order_items where purchase_order_id = v_po;

  begin
    update public.purchase_order_items set received_qty = 1 where id = v_item;

    raise exception 'TEST FAILED: direct received_qty update on a sent PO succeeded'
      using errcode = '90535';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 21: direct received_qty update on a sent PO denied (42501)';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 8 — table owner: the append-only trigger still blocks mutations
--           (RLS is disabled for this check so the trigger is reached; the
--            whole transaction rolls back, re-enabling is belt and braces)
-- ----------------------------------------------------------------------------
reset role;

do $$
declare
  v_grn  uuid;
  v_item uuid;
begin
  alter table public.goods_receipt_notes disable row level security;
  alter table public.grn_items disable row level security;
  alter table public.grn_packaging_deductions disable row level security;

  select id into v_grn from public.goods_receipt_notes order by created_at limit 1;
  select id into v_item from public.grn_items where grn_id = v_grn limit 1;

  begin
    update public.goods_receipt_notes set notes = 'tampered' where id = v_grn;

    raise exception 'TEST FAILED: the append-only trigger allowed an update'
      using errcode = '90541';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 22: grn_records_append_only blocks UPDATE (42501)';
  end;

  begin
    delete from public.grn_items where id = v_item;

    raise exception 'TEST FAILED: the append-only trigger allowed a delete'
      using errcode = '90542';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 23: grn_records_append_only blocks DELETE (42501)';
  end;

  alter table public.goods_receipt_notes enable row level security;
  alter table public.grn_items enable row level security;
  alter table public.grn_packaging_deductions enable row level security;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 9 — viewer: no GRN reads, no submit_grn()
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000005f3',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000005f3', true);

set local role authenticated;

do $$
declare
  v_rows integer;
begin
  if public.get_my_role() is distinct from 'viewer' then
    raise exception 'TEST SETUP FAILED: expected a viewer session';
  end if;

  select count(*) into v_rows from public.goods_receipt_notes;

  if v_rows <> 0 then
    raise exception 'TEST FAILED: viewer sees % GRN headers', v_rows;
  end if;

  select count(*) into v_rows from public.grn_items;

  if v_rows <> 0 then
    raise exception 'TEST FAILED: viewer sees % GRN lines', v_rows;
  end if;

  select count(*) into v_rows from public.grn_packaging_deductions;

  if v_rows <> 0 then
    raise exception 'TEST FAILED: viewer sees % packaging deductions', v_rows;
  end if;

  raise notice 'PASS 24: viewer cannot read any GRN table';

  begin
    perform public.submit_grn(
      p_purchase_order_id => gen_random_uuid(),
      p_received_date     => current_date,
      p_items             => '[]'::jsonb
    );

    raise exception 'TEST FAILED: viewer submitted a GRN' using errcode = '90551';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 25: viewer cannot call submit_grn() (42501)';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 10 — inactive user: no role, no submit_grn()
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000005f4',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000005f4', true);

set local role authenticated;

do $$
declare
  v_rows integer;
begin
  if public.get_my_role() is not null then
    raise exception 'TEST FAILED: inactive user resolved a role';
  end if;

  select count(*) into v_rows from public.goods_receipt_notes;

  if v_rows <> 0 then
    raise exception 'TEST FAILED: inactive user sees % GRN headers', v_rows;
  end if;

  begin
    perform public.submit_grn(
      p_purchase_order_id => gen_random_uuid(),
      p_received_date     => current_date,
      p_items             => '[]'::jsonb
    );

    raise exception 'TEST FAILED: inactive user submitted a GRN' using errcode = '90561';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 26: inactive user cannot call submit_grn() (42501)';
  end;
end
$$;

reset role;

rollback;
