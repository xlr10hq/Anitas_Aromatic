-- ============================================================================
-- supabase/tests/sprint4_verify.sql
-- Sprint 4 acceptance checks — runs inside a transaction and rolls back.
--
-- TARGET: anita-aromatics-testing ONLY.
-- HOW TO RUN: run 0001 → 0010 first, then execute this whole file in the
--             Supabase SQL Editor. No red ERROR = every check passed.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Setup: throwaway users (rolled back at the end)
-- ----------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data)
values
  (
    '00000000-0000-4000-8000-0000000000f1',
    'sprint4.admin@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 4 Admin')
  ),
  (
    '00000000-0000-4000-8000-0000000000f2',
    'sprint4.editor@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 4 Editor')
  ),
  (
    '00000000-0000-4000-8000-0000000000f3',
    'sprint4.viewer@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 4 Viewer')
  ),
  (
    '00000000-0000-4000-8000-0000000000f4',
    'sprint4.inactive@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 4 Inactive')
  );

update public.users set role = 'admin'  where id = '00000000-0000-4000-8000-0000000000f1';
update public.users set role = 'editor' where id = '00000000-0000-4000-8000-0000000000f2';
update public.users set role = 'viewer' where id = '00000000-0000-4000-8000-0000000000f3';
update public.users
set role = 'admin', is_active = false
where id = '00000000-0000-4000-8000-0000000000f4';

-- ----------------------------------------------------------------------------
-- Phase 1 — admin: transfers, PO creation, Gate 1, immutability
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000f1',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000f1', true);

set local role authenticated;

do $$
declare
  v_admin            uuid := auth.uid();
  v_main_office      uuid;
  v_bad_location     uuid;
  v_manufacturer_loc uuid;
  v_pack_supplier    uuid;
  v_mfg_supplier     uuid;
  v_material         uuid;
  v_material_2       uuid;
  v_product          uuid;
  v_po_id            uuid;
  v_po_number        text;
  v_po               public.purchase_orders;
  v_transfer         record;
  v_main_balance     integer;
  v_factory_balance  integer;
  v_subtotal         numeric;
  v_tax              numeric;
  v_round_off        numeric;
  v_total            numeric;
  v_totals           record;
  v_rows             integer;
  v_empty_po         uuid;
  v_received_po      uuid;
  v_closed_po        uuid;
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

  -- Fixtures ----------------------------------------------------------------
  insert into public.suppliers (name, supplier_type, gstin)
  values ('S4 Manufacturer', 'manufacturer', '27AAECS1234F1Z5')
  returning id, linked_location_id into v_mfg_supplier, v_manufacturer_loc;

  if v_manufacturer_loc is null then
    raise exception 'TEST SETUP FAILED: manufacturer location was not created';
  end if;

  insert into public.suppliers (name, supplier_type, gstin)
  values ('S4 Packaging Supplier', 'packaging_supplier', '27AAECS1234F1Z6')
  returning id into v_pack_supplier;

  insert into public.storage_locations (name, location_type)
  values ('S4 Non Factory', 'distributor')
  returning id into v_bad_location;

  insert into public.packaging_materials (packaging_code, name, category, reorder_point)
  values ('S4-PKG-1', 'S4 Bottle 50ml', 'bottle', 20)
  returning id into v_material;

  insert into public.packaging_materials (packaging_code, name, category, reorder_point)
  values ('S4-PKG-2', 'S4 Cap 50ml', 'cap', 20)
  returning id into v_material_2;

  insert into public.products (sku_code, name, product_type, default_mrp, default_manufacturer_id)
  values ('S4-SINGLE-1', 'S4 Single Product', 'single_product', 399.00, v_mfg_supplier)
  returning id into v_product;

  insert into public.product_packaging_links (product_id, packaging_material_id, qty_per_unit)
  values (v_product, v_material, 1);

  -- 1. Packaging transfer (admin) -------------------------------------------
  perform public.initialize_opening_stock(
    p_location_id => v_main_office,
    p_item_type   => 'packaging',
    p_item_id     => v_material,
    p_quantity    => 100
  );

  select transfer_id, out_movement_id, in_movement_id
  into v_transfer
  from public.transfer_packaging_to_factory(
    p_packaging_material_id => v_material,
    p_from_location_id      => v_main_office,
    p_to_location_id        => v_manufacturer_loc,
    p_quantity              => 40,
    p_notes                 => 'S4 admin transfer'
  );

  if v_transfer.transfer_id is null
     or v_transfer.out_movement_id is null
     or v_transfer.in_movement_id is null
  then
    raise exception 'TEST FAILED: transfer did not return all three ids';
  end if;

  select count(*)
  into v_rows
  from public.stock_movements
  where reference_id = v_transfer.transfer_id
    and movement_type in ('transfer_out', 'transfer_in');

  if v_rows <> 2 then
    raise exception 'TEST FAILED: transfer legs do not share one transfer_id (% rows)', v_rows;
  end if;

  select on_hand into v_main_balance
  from public.stock_balances
  where item_type = 'packaging'
    and item_id = v_material
    and location_id = v_main_office;

  select on_hand into v_factory_balance
  from public.stock_balances
  where item_type = 'packaging'
    and item_id = v_material
    and location_id = v_manufacturer_loc;

  if v_main_balance is distinct from 60 or v_factory_balance is distinct from 40 then
    raise exception 'TEST FAILED: transfer balances wrong (main %, factory %)',
      v_main_balance, v_factory_balance;
  end if;

  raise notice 'PASS 1: admin packaging transfer moved 40 units with one shared transfer_id';

  -- 2. Insufficient stock rejected ------------------------------------------
  begin
    perform public.transfer_packaging_to_factory(
      p_packaging_material_id => v_material,
      p_from_location_id      => v_main_office,
      p_to_location_id        => v_manufacturer_loc,
      p_quantity              => 100000
    );

    raise exception 'TEST FAILED: transfer accepted an impossible quantity'
      using errcode = '90101';
  exception
    when sqlstate 'P0001' then
      raise notice 'PASS 2: insufficient stock rejected (% )', sqlerrm;
  end;

  -- 3. Non-manufacturer destination rejected --------------------------------
  begin
    perform public.transfer_packaging_to_factory(
      p_packaging_material_id => v_material,
      p_from_location_id      => v_main_office,
      p_to_location_id        => v_bad_location,
      p_quantity              => 1
    );

    raise exception 'TEST FAILED: transfer accepted a non-manufacturer destination'
      using errcode = '90102';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 3: non-manufacturer destination rejected';
  end;

  -- 4. Create a draft PO with exact rupee-rounded totals --------------------
  -- A packaging PO cannot carry a product line, so the PO is created for the
  -- packaging supplier with two distinct packaging materials.
  select purchase_order_id, po_number
  into v_po_id, v_po_number
  from public.create_purchase_order_with_items(
    p_po_type                => 'packaging',
    p_supplier_id            => v_pack_supplier,
    p_delivery_location_id   => v_main_office,
    p_order_date             => current_date,
    p_expected_delivery_date => current_date + 7,
    p_notes                  => 'S4 packaging PO',
    p_items                  => jsonb_build_array(
      jsonb_build_object(
        'item_id', v_material,
        'ordered_qty', 100,
        'unit_price', 99.99,
        'gst_pct', 18,
        'hsn_code', '3923'
      ),
      jsonb_build_object(
        'item_id', v_material_2,
        'ordered_qty', 2,
        'unit_price', 4.25,
        'gst_pct', 12
      )
    )
  );

  if v_po_id is null then
    raise exception 'TEST FAILED: create_purchase_order_with_items returned no id';
  end if;

  if v_po_number !~ '^PO-[0-9]{4}-[0-9]{4}$' then
    raise exception 'TEST FAILED: unexpected po_number %', v_po_number;
  end if;

  select subtotal_amount, tax_amount, round_off_amount, total_amount
  into v_subtotal, v_tax, v_round_off, v_total
  from public.purchase_orders
  where id = v_po_id;

  -- 9999.00 + 8.50 = 10007.50 ; tax 1799.82 + 1.02 = 1800.84
  -- gross 11808.34 -> rounded total 11808.00 -> round-off -0.34
  if v_subtotal <> 10007.50 or v_tax <> 1800.84 then
    raise exception 'TEST FAILED: PO subtotal/tax wrong (% / %)', v_subtotal, v_tax;
  end if;

  if v_total <> 11808.00 or v_round_off <> -0.34 then
    raise exception 'TEST FAILED: PO round-off wrong (total % / round-off %)', v_total, v_round_off;
  end if;

  if (select status from public.purchase_orders where id = v_po_id) <> 'draft' then
    raise exception 'TEST FAILED: new purchase order is not a draft';
  end if;

  raise notice 'PASS 4: draft PO created with exact rupee-rounded totals';

  -- 5. Duplicate line items rejected ----------------------------------------
  begin
    perform public.create_purchase_order_with_items(
      p_po_type                => 'packaging',
      p_supplier_id            => v_pack_supplier,
      p_delivery_location_id   => v_main_office,
      p_order_date             => current_date,
      p_expected_delivery_date => null,
      p_notes                  => null,
      p_items                  => jsonb_build_array(
        jsonb_build_object('item_id', v_material, 'ordered_qty', 1, 'unit_price', 10),
        jsonb_build_object('item_id', v_material, 'ordered_qty', 2, 'unit_price', 10)
      )
    );

    raise exception 'TEST FAILED: duplicate line items accepted' using errcode = '90103';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 5: duplicate line items rejected';
  end;

  -- 6. Empty line array rejected --------------------------------------------
  begin
    perform public.create_purchase_order_with_items(
      p_po_type                => 'packaging',
      p_supplier_id            => v_pack_supplier,
      p_delivery_location_id   => v_main_office,
      p_order_date             => current_date,
      p_expected_delivery_date => null,
      p_notes                  => null,
      p_items                  => '[]'::jsonb
    );

    raise exception 'TEST FAILED: empty items array accepted' using errcode = '90104';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 6: empty items array rejected';
  end;

  -- 7. Supplier vs po_type mismatch rejected --------------------------------
  begin
    perform public.create_purchase_order_with_items(
      p_po_type                => 'finished_goods',
      p_supplier_id            => v_pack_supplier,
      p_delivery_location_id   => v_main_office,
      p_order_date             => current_date,
      p_expected_delivery_date => null,
      p_notes                  => null,
      p_items                  => jsonb_build_array(
        jsonb_build_object('item_id', v_product, 'ordered_qty', 1, 'unit_price', 10)
      )
    );

    raise exception 'TEST FAILED: finished-goods PO accepted a packaging supplier'
      using errcode = '90105';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 7: supplier vs po_type mismatch rejected';
  end;

  -- 8. Direct draft -> sent is impossible -----------------------------------
  begin
    update public.purchase_orders
    set status = 'sent', sent_at = now()
    where id = v_po_id;

    raise exception 'TEST FAILED: draft PO jumped straight to sent' using errcode = '90106';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 8: direct draft -> sent rejected';
  end;

  -- 9. Approving an empty PO fails ------------------------------------------
  select purchase_order_id into v_empty_po
  from public.create_purchase_order_with_items(
    p_po_type                => 'packaging',
    p_supplier_id            => v_pack_supplier,
    p_delivery_location_id   => v_main_office,
    p_order_date             => current_date,
    p_expected_delivery_date => null,
    p_notes                  => null,
    p_items                  => jsonb_build_array(
      jsonb_build_object('item_id', v_material, 'ordered_qty', 1, 'unit_price', 10)
    )
  );

  delete from public.purchase_order_items where purchase_order_id = v_empty_po;

  begin
    perform public.approve_purchase_order(v_empty_po);
    raise exception 'TEST FAILED: empty PO was approved' using errcode = '90107';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 9: approving an empty PO rejected';
  end;

  delete from public.purchase_orders where id = v_empty_po;

  -- 10. Admin approval stamps the Gate 1 metadata ---------------------------
  select * into v_po from public.approve_purchase_order(v_po_id);

  if v_po.status <> 'approved' or v_po.approved_by is null or v_po.approved_at is null then
    raise exception 'TEST FAILED: Gate 1 approval did not stamp metadata';
  end if;

  raise notice 'PASS 10: admin approval stamped approved_by and approved_at';

  -- 11. Post-approval immutability ------------------------------------------
  begin
    perform public.replace_purchase_order_items(
      p_po_id => v_po_id,
      p_items => jsonb_build_array(
        jsonb_build_object('item_id', v_material, 'ordered_qty', 3, 'unit_price', 1)
      )
    );

    raise exception 'TEST FAILED: approved PO lines were replaced' using errcode = '90108';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 11: approved PO lines cannot be replaced';
  end;

  begin
    delete from public.purchase_orders where id = v_po_id;
    raise exception 'TEST FAILED: approved PO was deleted' using errcode = '90109';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 12: approved PO cannot be deleted';
  end;

  begin
    update public.purchase_order_items
    set ordered_qty = 999
    where purchase_order_id = v_po_id
      and item_type = 'packaging'
      and item_id = v_material;

    raise exception 'TEST FAILED: approved PO line quantity was edited'
      using errcode = '90110';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 13: approved PO line quantities are frozen';
  end;

  -- 12. sent -> cancellation with zero receipts ------------------------------
  select * into v_po from public.mark_purchase_order_sent(v_po_id);

  if v_po.status <> 'sent' or v_po.sent_at is null then
    raise exception 'TEST FAILED: mark_purchase_order_sent did not stamp sent_at';
  end if;

  raise notice 'PASS 14: approved -> sent stamped sent_at';

  begin
    perform public.cancel_purchase_order(v_po_id, '   ');
    raise exception 'TEST FAILED: cancellation accepted an empty reason'
      using errcode = '90111';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 15: cancellation requires a reason';
  end;

  select * into v_po from public.cancel_purchase_order(v_po_id, '  Supplier missed the window  ');

  if v_po.status <> 'cancelled'
     or v_po.cancelled_by is null
     or v_po.cancelled_at is null
     or v_po.cancellation_reason <> 'Supplier missed the window'
  then
    raise exception 'TEST FAILED: cancellation metadata is wrong';
  end if;

  raise notice 'PASS 16: cancel succeeded with zero receipts and a trimmed reason';

  -- 13. Cancellation blocked once stock was received ------------------------
  select purchase_order_id into v_received_po
  from public.create_purchase_order_with_items(
    p_po_type                => 'packaging',
    p_supplier_id            => v_pack_supplier,
    p_delivery_location_id   => v_main_office,
    p_order_date             => current_date,
    p_expected_delivery_date => null,
    p_notes                  => null,
    p_items                  => jsonb_build_array(
      jsonb_build_object('item_id', v_material, 'ordered_qty', 10, 'unit_price', 2)
    )
  );

  perform public.approve_purchase_order(v_received_po);

  update public.purchase_order_items
  set received_qty = 4
  where purchase_order_id = v_received_po;

  begin
    perform public.cancel_purchase_order(v_received_po, 'Too late');
    raise exception 'TEST FAILED: partially received PO was cancelled'
      using errcode = '90112';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 17: cancellation blocked after a receipt';
  end;

  -- 14. closed is terminal --------------------------------------------------
  select purchase_order_id into v_closed_po
  from public.create_purchase_order_with_items(
    p_po_type                => 'packaging',
    p_supplier_id            => v_pack_supplier,
    p_delivery_location_id   => v_main_office,
    p_order_date             => current_date,
    p_expected_delivery_date => null,
    p_notes                  => null,
    p_items                  => jsonb_build_array(
      jsonb_build_object('item_id', v_material, 'ordered_qty', 2, 'unit_price', 2)
    )
  );

  perform public.approve_purchase_order(v_closed_po);
  perform public.mark_purchase_order_sent(v_closed_po);

  update public.purchase_orders set status = 'closed' where id = v_closed_po;

  begin
    perform public.cancel_purchase_order(v_closed_po, 'Post close');
    raise exception 'TEST FAILED: closed PO was cancelled' using errcode = '90113';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 18: closed PO cannot be cancelled';
  end;

  -- 15. replace_purchase_order_items recomputes totals on drafts ------------
  declare
    v_draft_po uuid;
  begin
    select purchase_order_id into v_draft_po
    from public.create_purchase_order_with_items(
      p_po_type                => 'packaging',
      p_supplier_id            => v_pack_supplier,
      p_delivery_location_id   => v_main_office,
      p_order_date             => current_date,
      p_expected_delivery_date => null,
      p_notes                  => null,
      p_items                  => jsonb_build_array(
        jsonb_build_object('item_id', v_material, 'ordered_qty', 1, 'unit_price', 1)
      )
    );

    select *
    into v_totals
    from public.replace_purchase_order_items(
      p_po_id => v_draft_po,
      p_items => jsonb_build_array(
        jsonb_build_object('item_id', v_material, 'ordered_qty', 3, 'unit_price', 10.25, 'gst_pct', 18)
      )
    );

    -- 30.75 subtotal, 5.54 tax (5.535 rounds to 5.54), gross 36.29 -> 36.00,
    -- round-off -0.29
    if v_totals.subtotal_amount <> 30.75
       or v_totals.tax_amount <> 5.54
       or v_totals.total_amount <> 36.00
       or v_totals.round_off_amount <> -0.29
    then
      raise exception 'TEST FAILED: replaced draft totals wrong (% / % / % / %)',
        v_totals.subtotal_amount, v_totals.tax_amount,
        v_totals.round_off_amount, v_totals.total_amount;
    end if;

    raise notice 'PASS 19: draft item replacement recomputed rupee-rounded totals';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 2 — editor: may transfer, may read POs, may not write them
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000f2',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000f2', true);

set local role authenticated;

do $$
declare
  v_editor           uuid := auth.uid();
  v_main_office      uuid;
  v_manufacturer_loc uuid;
  v_material         uuid;
  v_pack_supplier    uuid;
  v_product          uuid;
  v_po_id            uuid;
  v_rows             integer;
  v_on_hand          integer;
  v_transfer         record;
begin
  if public.get_my_role() is distinct from 'editor' then
    raise exception 'TEST SETUP FAILED: expected an editor session';
  end if;

  select id into v_main_office
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select linked_location_id into v_manufacturer_loc
  from public.suppliers
  where name = 'S4 Manufacturer';

  select id into v_material
  from public.packaging_materials
  where packaging_code = 'S4-PKG-1';

  select id into v_pack_supplier
  from public.suppliers
  where name = 'S4 Packaging Supplier';

  select id into v_product
  from public.products
  where sku_code = 'S4-SINGLE-1';

  if v_main_office is null or v_manufacturer_loc is null or v_material is null then
    raise exception 'TEST SETUP FAILED: editor fixtures are missing';
  end if;

  -- 1. Editor transfer succeeds ---------------------------------------------
  select transfer_id, out_movement_id, in_movement_id
  into v_transfer
  from public.transfer_packaging_to_factory(
    p_packaging_material_id => v_material,
    p_from_location_id      => v_main_office,
    p_to_location_id        => v_manufacturer_loc,
    p_quantity              => 5,
    p_notes                 => 'S4 editor transfer'
  );

  if v_transfer.transfer_id is null then
    raise exception 'TEST FAILED: editor transfer returned no id';
  end if;

  select on_hand into v_on_hand
  from public.stock_balances
  where item_type = 'packaging'
    and item_id = v_material
    and location_id = v_manufacturer_loc;

  if v_on_hand is distinct from 45 then
    raise exception 'TEST FAILED: editor transfer left factory on_hand at %', v_on_hand;
  end if;

  raise notice 'PASS 20: editor packaging transfer succeeded';

  -- 2. Editor cannot create a PO --------------------------------------------
  begin
    perform public.create_purchase_order_with_items(
      p_po_type                => 'packaging',
      p_supplier_id            => v_pack_supplier,
      p_delivery_location_id   => v_main_office,
      p_order_date             => current_date,
      p_expected_delivery_date => null,
      p_notes                  => null,
      p_items                  => jsonb_build_array(
        jsonb_build_object('item_id', v_material, 'ordered_qty', 1, 'unit_price', 1)
      )
    );

    raise exception 'TEST FAILED: editor created a purchase order' using errcode = '90120';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 21: editor cannot create a purchase order';
  end;

  -- 3. Editor cannot approve ------------------------------------------------
  select id into v_po_id
  from public.purchase_orders
  where status = 'draft'
  order by created_at desc
  limit 1;

  if v_po_id is null then
    raise exception 'TEST SETUP FAILED: no draft PO for the approval check';
  end if;

  begin
    perform public.approve_purchase_order(v_po_id);
    raise exception 'TEST FAILED: editor approved a purchase order' using errcode = '90121';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 22: editor cannot approve a purchase order (Gate 1)';
  end;

  -- 4. Editor can SELECT POs -------------------------------------------------
  select count(*) into v_rows from public.purchase_orders;

  if v_rows = 0 then
    raise exception 'TEST FAILED: editor sees no purchase orders';
  end if;

  select count(*) into v_rows from public.purchase_order_items;

  if v_rows = 0 then
    raise exception 'TEST FAILED: editor sees no purchase order items';
  end if;

  raise notice 'PASS 23: editor can read purchase orders and items';

  -- 5. Editor cannot INSERT a PO directly ------------------------------------
  begin
    insert into public.purchase_orders (
      po_type, supplier_id, delivery_location_id, created_by
    )
    values ('packaging', v_pack_supplier, v_main_office, v_editor);

    raise exception 'TEST FAILED: editor inserted a purchase order' using errcode = '90122';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 24: editor cannot insert purchase orders';
  end;

  -- 6. Editor UPDATE/DELETE silently affect zero rows (RLS filters them) ----
  update public.purchase_orders set notes = 'editor edit' where id = v_po_id;
  get diagnostics v_rows = row_count;

  if v_rows <> 0 then
    raise exception 'TEST FAILED: editor updated % purchase orders', v_rows;
  end if;

  delete from public.purchase_orders where id = v_po_id;
  get diagnostics v_rows = row_count;

  if v_rows <> 0 then
    raise exception 'TEST FAILED: editor deleted % purchase orders', v_rows;
  end if;

  update public.purchase_order_items set received_qty = 1 where purchase_order_id = v_po_id;
  get diagnostics v_rows = row_count;

  if v_rows <> 0 then
    raise exception 'TEST FAILED: editor updated % purchase order items', v_rows;
  end if;

  raise notice 'PASS 25: editor cannot update or delete purchase orders';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 3 — viewer: no PO access at all, cannot transfer
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000f3',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000f3', true);

set local role authenticated;

do $$
declare
  v_rows integer;
begin
  if public.get_my_role() is distinct from 'viewer' then
    raise exception 'TEST SETUP FAILED: expected a viewer session';
  end if;

  select count(*) into v_rows from public.purchase_orders;

  if v_rows <> 0 then
    raise exception 'TEST FAILED: viewer sees % purchase orders', v_rows;
  end if;

  select count(*) into v_rows from public.purchase_order_items;

  if v_rows <> 0 then
    raise exception 'TEST FAILED: viewer sees % purchase order items', v_rows;
  end if;

  raise notice 'PASS 26: viewer cannot read purchase orders or items';

  begin
    perform public.transfer_packaging_to_factory(
      p_packaging_material_id => gen_random_uuid(),
      p_from_location_id      => gen_random_uuid(),
      p_to_location_id        => gen_random_uuid(),
      p_quantity              => 1
    );

    raise exception 'TEST FAILED: viewer transferred packaging' using errcode = '90130';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 27: viewer cannot transfer packaging';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 4 — inactive user: no role, no procurement access
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000f4',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000f4', true);

set local role authenticated;

do $$
declare
  v_rows integer;
begin
  if public.get_my_role() is not null then
    raise exception 'TEST FAILED: inactive user resolved a role';
  end if;

  select count(*) into v_rows from public.purchase_orders;
  if v_rows <> 0 then
    raise exception 'TEST FAILED: inactive user sees % purchase orders', v_rows;
  end if;

  begin
    perform public.transfer_packaging_to_factory(
      p_packaging_material_id => gen_random_uuid(),
      p_from_location_id      => gen_random_uuid(),
      p_to_location_id        => gen_random_uuid(),
      p_quantity              => 1
    );

    raise exception 'TEST FAILED: inactive user transferred packaging'
      using errcode = '90140';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 28: inactive user denied procurement access';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 5 — anon: denied tables and RPCs
-- ----------------------------------------------------------------------------
reset role;
set local role anon;

do $$
begin
  begin
    perform 1 from public.purchase_orders limit 1;
    raise exception 'TEST FAILED: anon read purchase_orders' using errcode = '90150';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 29: anon denied purchase_orders';
  end;

  begin
    perform 1 from public.purchase_order_items limit 1;
    raise exception 'TEST FAILED: anon read purchase_order_items' using errcode = '90151';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 30: anon denied purchase_order_items';
  end;

  begin
    perform public.transfer_packaging_to_factory(
      p_packaging_material_id => gen_random_uuid(),
      p_from_location_id      => gen_random_uuid(),
      p_to_location_id        => gen_random_uuid(),
      p_quantity              => 1
    );

    raise exception 'TEST FAILED: anon executed transfer_packaging_to_factory'
      using errcode = '90152';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 31: anon denied transfer_packaging_to_factory';
  end;

  begin
    perform public.approve_purchase_order(gen_random_uuid());
    raise exception 'TEST FAILED: anon approved a purchase order' using errcode = '90153';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 32: anon denied approve_purchase_order';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 6 — admin regressions: PO line ownership, system-owned totals, catalog
-- delete guards
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000f1',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000f1', true);

set local role authenticated;

do $$
declare
  v_main_office   uuid;
  v_mfg_supplier  uuid;
  v_pack_supplier uuid;
  v_material      uuid;
  v_material_2    uuid;
  v_approved_po   uuid;
  v_target_po     uuid;
  v_draft_po      uuid;
  v_product       uuid;
  v_pack_material uuid;
  v_product_po    uuid;
  v_packaging_po  uuid;
  v_totals        record;
begin
  if public.get_my_role() is distinct from 'admin' then
    raise exception 'TEST SETUP FAILED: expected an admin session';
  end if;

  select id into v_main_office
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select id into v_mfg_supplier from public.suppliers where name = 'S4 Manufacturer';
  select id into v_pack_supplier from public.suppliers where name = 'S4 Packaging Supplier';
  select id into v_material from public.packaging_materials where packaging_code = 'S4-PKG-1';
  select id into v_material_2 from public.packaging_materials where packaging_code = 'S4-PKG-2';

  if v_main_office is null
     or v_mfg_supplier is null
     or v_pack_supplier is null
     or v_material is null
     or v_material_2 is null
  then
    raise exception 'TEST SETUP FAILED: Sprint 4 fixtures are missing';
  end if;

  -- (a) A PO line can never jump to another purchase order ------------------
  select purchase_order_id into v_approved_po
  from public.create_purchase_order_with_items(
    p_po_type                => 'packaging',
    p_supplier_id            => v_pack_supplier,
    p_delivery_location_id   => v_main_office,
    p_order_date             => current_date,
    p_expected_delivery_date => null,
    p_notes                  => null,
    p_items                  => jsonb_build_array(
      jsonb_build_object('item_id', v_material, 'ordered_qty', 1, 'unit_price', 5)
    )
  );

  if v_approved_po is null then
    raise exception 'TEST SETUP FAILED: could not create the approved PO';
  end if;

  perform public.approve_purchase_order(v_approved_po);

  select purchase_order_id into v_target_po
  from public.create_purchase_order_with_items(
    p_po_type                => 'packaging',
    p_supplier_id            => v_pack_supplier,
    p_delivery_location_id   => v_main_office,
    p_order_date             => current_date,
    p_expected_delivery_date => null,
    p_notes                  => null,
    p_items                  => jsonb_build_array(
      jsonb_build_object('item_id', v_material_2, 'ordered_qty', 1, 'unit_price', 5)
    )
  );

  if v_target_po is null then
    raise exception 'TEST SETUP FAILED: could not create the target PO';
  end if;

  begin
    update public.purchase_order_items
    set purchase_order_id = v_target_po
    where purchase_order_id = v_approved_po;

    raise exception 'TEST FAILED: a PO line was moved to another purchase order'
      using errcode = '90160';
  exception
    when sqlstate '22023' then
      if sqlerrm not like '%purchase_order_id%' then
        raise exception 'TEST FAILED: unexpected purchase_order_id guard error: %', sqlerrm;
      end if;

      raise notice 'PASS 33: purchase_order_id is immutable on PO lines';
  end;

  -- (b) Totals are system-owned; notes freeze once released -----------------
  select purchase_order_id into v_draft_po
  from public.create_purchase_order_with_items(
    p_po_type                => 'packaging',
    p_supplier_id            => v_pack_supplier,
    p_delivery_location_id   => v_main_office,
    p_order_date             => current_date,
    p_expected_delivery_date => null,
    p_notes                  => 'Draft for totals checks',
    p_items                  => jsonb_build_array(
      jsonb_build_object('item_id', v_material, 'ordered_qty', 2, 'unit_price', 10)
    )
  );

  if v_draft_po is null then
    raise exception 'TEST SETUP FAILED: could not create the draft PO';
  end if;

  begin
    update public.purchase_orders set total_amount = 12345 where id = v_draft_po;
    raise exception 'TEST FAILED: draft PO total_amount was written directly'
      using errcode = '90161';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 34: draft PO totals cannot be written directly';
  end;

  begin
    update public.purchase_orders set subtotal_amount = 1 where id = v_approved_po;
    raise exception 'TEST FAILED: approved PO subtotal_amount was changed'
      using errcode = '90162';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 35: approved PO totals are frozen';
  end;

  begin
    update public.purchase_orders set notes = 'forged note' where id = v_approved_po;
    raise exception 'TEST FAILED: approved PO notes were changed' using errcode = '90163';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 36: approved PO notes are frozen';
  end;

  select * into v_totals
  from public.replace_purchase_order_items(
    p_po_id => v_draft_po,
    p_items => jsonb_build_array(
      jsonb_build_object('item_id', v_material, 'ordered_qty', 4, 'unit_price', 10.25, 'gst_pct', 18)
    )
  );

  -- 41.00 subtotal, 7.38 tax, gross 48.38 -> total 48.00, round-off -0.38
  if v_totals.subtotal_amount <> 41.00
     or v_totals.tax_amount <> 7.38
     or v_totals.total_amount <> 48.00
     or v_totals.round_off_amount <> -0.38
  then
    raise exception 'TEST FAILED: replaced draft totals wrong (% / % / % / %)',
      v_totals.subtotal_amount, v_totals.tax_amount,
      v_totals.round_off_amount, v_totals.total_amount;
  end if;

  raise notice 'PASS 37: replace_purchase_order_items still recalculates draft totals';

  -- (c) PO-referenced catalog items cannot be deleted -----------------------
  insert into public.products (sku_code, name, product_type, default_mrp)
  values ('S4-PO-DEL-PRODUCT', 'S4 PO Delete Guard Product', 'single_product', 10)
  returning id into v_product;

  insert into public.packaging_materials (packaging_code, name, category, reorder_point)
  values ('S4-PO-DEL-PKG', 'S4 PO Delete Guard Material', 'box', 0)
  returning id into v_pack_material;

  select purchase_order_id into v_product_po
  from public.create_purchase_order_with_items(
    p_po_type                => 'finished_goods',
    p_supplier_id            => v_mfg_supplier,
    p_delivery_location_id   => v_main_office,
    p_order_date             => current_date,
    p_expected_delivery_date => null,
    p_notes                  => null,
    p_items                  => jsonb_build_array(
      jsonb_build_object('item_id', v_product, 'ordered_qty', 1, 'unit_price', 1)
    )
  );

  select purchase_order_id into v_packaging_po
  from public.create_purchase_order_with_items(
    p_po_type                => 'packaging',
    p_supplier_id            => v_pack_supplier,
    p_delivery_location_id   => v_main_office,
    p_order_date             => current_date,
    p_expected_delivery_date => null,
    p_notes                  => null,
    p_items                  => jsonb_build_array(
      jsonb_build_object('item_id', v_pack_material, 'ordered_qty', 1, 'unit_price', 1)
    )
  );

  if v_product_po is null or v_packaging_po is null then
    raise exception 'TEST SETUP FAILED: could not create the delete-guard POs';
  end if;

  begin
    delete from public.products where id = v_product;
    raise exception 'TEST FAILED: PO-referenced product was deleted' using errcode = '90164';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not like '%purchase order%' then
        raise exception 'TEST FAILED: unexpected product delete guard: %', sqlerrm;
      end if;

      raise notice 'PASS 38: PO-referenced products cannot be deleted';
  end;

  begin
    delete from public.packaging_materials where id = v_pack_material;
    raise exception 'TEST FAILED: PO-referenced packaging material was deleted'
      using errcode = '90165';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not like '%purchase order%' then
        raise exception 'TEST FAILED: unexpected packaging delete guard: %', sqlerrm;
      end if;

      raise notice 'PASS 39: PO-referenced packaging materials cannot be deleted';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 7 — PO numbering past 9999 (sequence rewound inside the transaction)
-- ----------------------------------------------------------------------------
reset role;

do $$
declare
  v_expected text := 'PO-' || to_char(current_date, 'YYYY') || '-10000';
  v_actual   text;
begin
  perform setval('public.po_number_seq', 10000, false);
  v_actual := public.generate_po_number();

  if v_actual is distinct from v_expected then
    raise exception 'TEST FAILED: generate_po_number truncated the sequence (% vs %)',
      v_actual, v_expected;
  end if;

  raise notice 'PASS 40: generate_po_number keeps 5-digit sequence values intact';
end
$$;

rollback;
