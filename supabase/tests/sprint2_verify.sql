-- ============================================================================
-- supabase/tests/sprint2_verify.sql
-- Sprint 2 acceptance checks — runs inside a transaction and rolls back, so it
-- leaves NO data behind (including the throwaway auth users).
--
-- TARGET: anita-aromatics-testing ONLY.
-- HOW TO RUN: run 0001 → 0006 first, then execute this whole file in the
--             Supabase SQL Editor. Any failure raises an exception.
--
-- Verified:
--   1. Products: manufacturer validation, kit_only_item rule, combo_kit mode rule.
--   2. Packaging BOM + kit components, including nested-kit rejection.
--   3. Atomic replace_product_packaging_links / replace_kit_components.
--   4. exec_stock_movement: rejects unknown items, accepts real ones.
--   5. Hardening: direct stock writes blocked, batches UPDATE restricted,
--      editor/viewer read-only on Sprint 2 tables, inactive users see nothing,
--      last active admin protected.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Setup: throwaway users (rolled back at the end)
-- ----------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data)
values
  (
    '00000000-0000-4000-8000-0000000000c1',
    'sprint2.admin@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 2 Admin')
  ),
  (
    '00000000-0000-4000-8000-0000000000c2',
    'sprint2.editor@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 2 Editor')
  ),
  (
    '00000000-0000-4000-8000-0000000000c3',
    'sprint2.viewer@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 2 Viewer')
  ),
  (
    '00000000-0000-4000-8000-0000000000c4',
    'sprint2.inactive@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 2 Inactive Admin')
  );

update public.users set role = 'admin'  where id = '00000000-0000-4000-8000-0000000000c1';
update public.users set role = 'editor' where id = '00000000-0000-4000-8000-0000000000c2';
update public.users set role = 'viewer' where id = '00000000-0000-4000-8000-0000000000c3';
update public.users
set role = 'admin', is_active = false
where id = '00000000-0000-4000-8000-0000000000c4';

-- The trigger protects the LAST active admin. This database already has a real
-- admin, so make the throwaway admin the only active one for this transaction.
-- The final ROLLBACK restores every other account exactly as it was.
update public.users
set is_active = false
where role = 'admin'
  and is_active = true
  and id <> '00000000-0000-4000-8000-0000000000c1';

-- ----------------------------------------------------------------------------
-- Phase 1 — admin: masters, products, BOM, stock, hardening
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000c1',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000c1', true);

set local role authenticated;

do $$
declare
  v_admin              uuid := auth.uid();
  v_main_office        uuid;
  v_manufacturer       uuid;
  v_packaging_supplier uuid;
  v_material1          uuid;
  v_material2          uuid;
  v_single             uuid;
  v_single2            uuid;
  v_kit_only           uuid;
  v_combo              uuid;
  v_combo2             uuid;
  v_batch              uuid;
  v_count              integer;
  v_active_admins      integer;
  v_new_product        public.products;
  v_balance            public.stock_balances;
begin
  if public.get_my_role() is distinct from 'admin' then
    raise exception 'TEST SETUP FAILED: expected an admin session';
  end if;

  select count(*)
  into v_active_admins
  from public.users
  where role = 'admin'
    and is_active = true;

  if v_active_admins <> 1 then
    raise exception 'TEST SETUP FAILED: expected exactly 1 active admin, found %', v_active_admins;
  end if;

  select id
  into v_main_office
  from public.storage_locations
  where location_type = 'main_office'
    and name = 'Main Office'
  limit 1;

  if v_main_office is null then
    raise exception 'TEST SETUP FAILED: Main Office location is missing';
  end if;

  -- 0. Last active admin is protected --------------------------------------
  begin
    update public.users set role = 'viewer' where id = v_admin;

    if not found then
      raise exception 'TEST SETUP FAILED: admin row was not updatable for the demote check'
        using errcode = '90048';
    end if;

    raise exception 'TEST FAILED: last active admin was demoted' using errcode = '90051';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%last active admin%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90052';
      end if;
      raise notice 'PASS 0a: last active admin cannot be demoted';
  end;

  begin
    update public.users set is_active = false where id = v_admin;

    if not found then
      raise exception 'TEST SETUP FAILED: admin row was not updatable for the deactivate check'
        using errcode = '90049';
    end if;

    raise exception 'TEST FAILED: last active admin was deactivated' using errcode = '90053';
  exception
    when sqlstate 'P0001' then
      raise notice 'PASS 0b: last active admin cannot be deactivated';
  end;

  begin
    delete from public.users where id = v_admin;

    if not found then
      raise exception 'TEST SETUP FAILED: admin row was not deletable for the delete check'
        using errcode = '90050';
    end if;

    raise exception 'TEST FAILED: last active admin was deleted' using errcode = '90054';
  exception
    when sqlstate 'P0001' then
      raise notice 'PASS 0c: last active admin cannot be deleted';
  end;

  -- 1. Suppliers + packaging materials -------------------------------------
  insert into public.suppliers (name, supplier_type)
  values ('S2 Manufacturer', 'manufacturer')
  returning id into v_manufacturer;

  insert into public.suppliers (name, supplier_type)
  values ('S2 Packaging Supplier', 'packaging_supplier')
  returning id into v_packaging_supplier;

  insert into public.packaging_materials (packaging_code, name, category, reorder_point)
  values ('S2-BTL-100', 'S2 100ml Bottle', 'bottle', 50)
  returning id into v_material1;

  insert into public.packaging_materials (packaging_code, name, category, reorder_point)
  values ('S2-CAP-100', 'S2 100ml Cap', 'cap', 50)
  returning id into v_material2;

  -- 2. Products -------------------------------------------------------------
  insert into public.products (sku_code, name, product_type, default_mrp, default_manufacturer_id)
  values ('S2-SINGLE-1', 'S2 Single Product', 'single_product', 199.00, v_manufacturer)
  returning id into v_single;

  if v_single is null then
    raise exception 'TEST FAILED: single_product insert returned no id';
  end if;

  raise notice 'PASS 1: single_product with a manufacturer created';

  -- default manufacturer must be a manufacturer
  begin
    insert into public.products (sku_code, name, default_mrp, default_manufacturer_id)
    values ('S2-BAD-MFG', 'S2 Bad Manufacturer', 100, v_packaging_supplier);

    raise exception 'TEST FAILED: packaging supplier accepted as default manufacturer'
      using errcode = '90055';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%must reference a manufacturer supplier%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90056';
      end if;
      raise notice 'PASS 2: packaging supplier rejected as default manufacturer';
  end;

  -- kit_only_item cannot be sold separately
  begin
    insert into public.products (sku_code, name, product_type, is_sold_separately, default_mrp)
    values ('S2-KIT-ONLY-BAD', 'S2 Kit Only Bad', 'kit_only_item', true, 50);

    raise exception 'TEST FAILED: kit_only_item sold separately was accepted'
      using errcode = '90057';
  exception
    when sqlstate '23514' then
      raise notice 'PASS 3a: kit_only_item with is_sold_separately=true rejected';
  end;

  insert into public.products (sku_code, name, product_type, is_sold_separately, default_mrp)
  values ('S2-KIT-ONLY-1', 'S2 Kit Only', 'kit_only_item', false, 50)
  returning id into v_kit_only;

  raise notice 'PASS 3b: kit_only_item with is_sold_separately=false created';

  -- combo_kit requires a packing mode
  begin
    insert into public.products (sku_code, name, product_type, default_mrp)
    values ('S2-COMBO-NOMODE', 'S2 Combo No Mode', 'combo_kit', 500);

    raise exception 'TEST FAILED: combo_kit without kit_packing_mode was accepted'
      using errcode = '90058';
  exception
    when sqlstate '23514' then
      raise notice 'PASS 4a: combo_kit without kit_packing_mode rejected';
  end;

  insert into public.products (sku_code, name, product_type, kit_packing_mode, default_mrp)
  values ('S2-COMBO-1', 'S2 Combo Prepacked', 'combo_kit', 'pre_packed', 500)
  returning id into v_combo;

  insert into public.products (sku_code, name, product_type, kit_packing_mode, default_mrp)
  values ('S2-COMBO-2', 'S2 Combo PackOnOrder', 'combo_kit', 'pack_on_order', 500)
  returning id into v_combo2;

  raise notice 'PASS 4b: combo_kits created with both packing modes';

  -- non-combo products may not carry a mode
  begin
    insert into public.products (sku_code, name, product_type, kit_packing_mode, default_mrp)
    values ('S2-SINGLE-MODE', 'S2 Single With Mode', 'single_product', 'pre_packed', 100);

    raise exception 'TEST FAILED: single_product with kit_packing_mode was accepted'
      using errcode = '90059';
  exception
    when sqlstate '23514' then
      raise notice 'PASS 4c: single_product with kit_packing_mode rejected';
  end;

  insert into public.products (sku_code, name, default_mrp)
  values ('S2-SINGLE-2', 'S2 Single Two', 99)
  returning id into v_single2;

  -- 5. Packaging links + kit components ------------------------------------
  insert into public.product_packaging_links (product_id, packaging_material_id, qty_per_unit)
  values (v_single, v_material1, 2);

  insert into public.kit_components (kit_product_id, component_product_id, qty_per_kit)
  values (v_combo, v_single2, 1);

  raise notice 'PASS 5: packaging link and kit component inserted directly';

  begin
    insert into public.kit_components (kit_product_id, component_product_id, qty_per_kit)
    values (v_combo, v_combo2, 1);

    raise exception 'TEST FAILED: nested combo kit was accepted' using errcode = '90060';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%nested kits are not allowed%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90061';
      end if;
      raise notice 'PASS 6: nested combo kit rejected';
  end;

  begin
    insert into public.kit_components (kit_product_id, component_product_id, qty_per_kit)
    values (v_single, v_single2, 1);

    raise exception 'TEST FAILED: single_product accepted as kit_product_id'
      using errcode = '90062';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%must reference a combo_kit%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90063';
      end if;
      raise notice 'PASS 7: single_product as kit_product_id rejected';
  end;

  -- 6. Atomic replace RPCs -------------------------------------------------
  perform public.replace_product_packaging_links(
    v_single,
    jsonb_build_array(
      jsonb_build_object('packaging_material_id', v_material1, 'qty_per_unit', 2),
      jsonb_build_object('packaging_material_id', v_material2, 'qty_per_unit', 1)
    )
  );

  select count(*) into v_count
  from public.product_packaging_links
  where product_id = v_single;

  if v_count <> 2 then
    raise exception 'TEST FAILED: expected 2 packaging links, found %', v_count;
  end if;

  raise notice 'PASS 8: replace_product_packaging_links wrote 2 links';

  -- A failed replace must leave the previous 2 links untouched.
  begin
    perform public.replace_product_packaging_links(
      v_single,
      jsonb_build_array(
        jsonb_build_object('packaging_material_id', v_material1, 'qty_per_unit', 9),
        jsonb_build_object('packaging_material_id', gen_random_uuid(), 'qty_per_unit', 1)
      )
    );

    raise exception 'TEST FAILED: unknown packaging material was accepted'
      using errcode = '90064';
  exception
    when sqlstate '23503' then
      select count(*) into v_count
      from public.product_packaging_links
      where product_id = v_single;

      if v_count <> 2 then
        raise exception 'TEST FAILED: failed packaging replace left % links', v_count;
      end if;

      raise notice 'PASS 9: failed packaging replace rolled back atomically';
  end;

  perform public.replace_product_packaging_links(
    v_single,
    jsonb_build_array(
      jsonb_build_object('packaging_material_id', v_material2, 'qty_per_unit', 3)
    )
  );

  select count(*) into v_count
  from public.product_packaging_links
  where product_id = v_single;

  if v_count <> 1 then
    raise exception 'TEST FAILED: expected 1 packaging link after replace, found %', v_count;
  end if;

  raise notice 'PASS 10: packaging links replaced (old rows removed)';

  perform public.replace_kit_components(
    v_combo,
    jsonb_build_array(
      jsonb_build_object('component_product_id', v_single2, 'qty_per_kit', 1),
      jsonb_build_object('component_product_id', v_kit_only, 'qty_per_kit', 2)
    )
  );

  select count(*) into v_count
  from public.kit_components
  where kit_product_id = v_combo;

  if v_count <> 2 then
    raise exception 'TEST FAILED: expected 2 kit components, found %', v_count;
  end if;

  raise notice 'PASS 11: replace_kit_components wrote 2 components';

  -- A failed replace must leave the previous 2 components untouched.
  begin
    perform public.replace_kit_components(
      v_combo,
      jsonb_build_array(
        jsonb_build_object('component_product_id', v_single2, 'qty_per_kit', 1),
        jsonb_build_object('component_product_id', v_combo2, 'qty_per_kit', 1)
      )
    );

    raise exception 'TEST FAILED: nested kit component was accepted'
      using errcode = '90065';
  exception
    when sqlstate 'P0001' then
      select count(*) into v_count
      from public.kit_components
      where kit_product_id = v_combo;

      if v_count <> 2 then
        raise exception 'TEST FAILED: failed kit replace left % components', v_count;
      end if;

      raise notice 'PASS 12: failed kit replace rolled back atomically';
  end;

  -- 7. Batch for the editor test -------------------------------------------
  insert into public.batches (product_id, batch_number, expiry_date, batch_mrp)
  values (v_single, 'S2-BATCH-1', '2027-12-31', 150.00)
  returning id into v_batch;

  -- 8. Stock movement hardening --------------------------------------------
  v_balance := public.exec_stock_movement(
    p_item_type       => 'product',
    p_item_id         => v_single,
    p_batch_id        => null,
    p_location_id     => v_main_office,
    p_movement_type   => 'opening_balance',
    p_quantity_change => 10,
    p_reference_id    => null,
    p_notes           => 'Sprint 2 verify: product stock',
    p_user_id         => v_admin
  );

  if v_balance.on_hand is distinct from 10 then
    raise exception 'TEST FAILED: product on_hand is % after +10', v_balance.on_hand;
  end if;

  v_balance := public.exec_stock_movement(
    p_item_type       => 'packaging',
    p_item_id         => v_material1,
    p_batch_id        => null,
    p_location_id     => v_main_office,
    p_movement_type   => 'opening_balance',
    p_quantity_change => 20,
    p_reference_id    => null,
    p_notes           => 'Sprint 2 verify: packaging stock',
    p_user_id         => v_admin
  );

  if v_balance.on_hand is distinct from 20 then
    raise exception 'TEST FAILED: packaging on_hand is % after +20', v_balance.on_hand;
  end if;

  raise notice 'PASS 13: exec_stock_movement accepts a real product and packaging material';

  begin
    perform public.exec_stock_movement(
      p_item_type       => 'product',
      p_item_id         => gen_random_uuid(),
      p_batch_id        => null,
      p_location_id     => v_main_office,
      p_movement_type   => 'opening_balance',
      p_quantity_change => 1,
      p_reference_id    => null,
      p_notes           => 'Sprint 2 verify: unknown item',
      p_user_id         => v_admin
    );

    raise exception 'TEST FAILED: unknown product accepted by exec_stock_movement'
      using errcode = '90066';
  exception
    when sqlstate '23503' then
      if sqlerrm not ilike '%does not exist%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90067';
      end if;
      raise notice 'PASS 14: exec_stock_movement rejects an unknown item';
  end;

  -- A product batch must belong to the product being moved.
  begin
    perform public.exec_stock_movement(
      p_item_type       => 'product',
      p_item_id         => v_single2,
      p_batch_id        => v_batch,
      p_location_id     => v_main_office,
      p_movement_type   => 'opening_balance',
      p_quantity_change => 1,
      p_reference_id    => null,
      p_notes           => 'Sprint 2 verify: mismatched batch',
      p_user_id         => v_admin
    );

    raise exception 'TEST FAILED: mismatched product/batch was accepted'
      using errcode = '90077';
  exception
    when sqlstate '23503' then
      if sqlerrm not ilike '%does not belong to product%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90078';
      end if;
      raise notice 'PASS 14a: product movement rejects another product''s batch';
  end;

  -- Packaging is never batch-tracked.
  begin
    perform public.exec_stock_movement(
      p_item_type       => 'packaging',
      p_item_id         => v_material1,
      p_batch_id        => v_batch,
      p_location_id     => v_main_office,
      p_movement_type   => 'opening_balance',
      p_quantity_change => 1,
      p_reference_id    => null,
      p_notes           => 'Sprint 2 verify: packaging with batch',
      p_user_id         => v_admin
    );

    raise exception 'TEST FAILED: packaging movement with a batch was accepted'
      using errcode = '90079';
  exception
    when sqlstate '22023' then
      if sqlerrm not ilike '%cannot reference a product batch%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90080';
      end if;
      raise notice 'PASS 14b: packaging movement with a batch rejected';
  end;

  -- Direct stock_balances mutation is no longer allowed for admins.
  update public.stock_balances
  set on_hand = 999
  where item_type = 'product'
    and item_id = v_single;

  if found then
    raise exception 'TEST FAILED: admin directly updated stock_balances';
  end if;

  select on_hand into v_count
  from public.stock_balances
  where item_type = 'product'
    and item_id = v_single;

  if v_count is distinct from 10 then
    raise exception 'TEST FAILED: direct update changed on_hand to %', v_count;
  end if;

  raise notice 'PASS 15: direct stock_balances UPDATE blocked (still 10)';

  -- 9. Deletion is blocked once stock history exists; deactivate instead -----
  begin
    delete from public.products where id = v_single;

    raise exception 'TEST FAILED: product with stock was deleted'
      using errcode = '90068';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%Cannot delete product with existing stock%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90069';
      end if;
      raise notice 'PASS 15a: product with stock cannot be deleted';
  end;

  update public.products set is_active = false where id = v_single;

  if not found then
    raise exception 'TEST FAILED: product with stock could not be deactivated';
  end if;

  update public.products set is_active = true where id = v_single;

  raise notice 'PASS 15b: product with stock can be deactivated instead';

  begin
    delete from public.packaging_materials where id = v_material1;

    raise exception 'TEST FAILED: packaging material with stock was deleted'
      using errcode = '90070';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%Cannot delete packaging material with existing stock%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90071';
      end if;
      raise notice 'PASS 15c: packaging material with stock cannot be deleted';
  end;

  -- 10. Atomic create_product_with_links -------------------------------------
  begin
    perform public.create_product_with_links(
      p_sku_code        => 'S2-ATOMIC-BAD-MAT',
      p_name            => 'S2 Atomic Bad Material',
      p_default_mrp     => 100,
      p_packaging_links => jsonb_build_array(
        jsonb_build_object('packaging_material_id', gen_random_uuid(), 'qty_per_unit', 1)
      )
    );

    raise exception 'TEST FAILED: invalid packaging material was accepted'
      using errcode = '90072';
  exception
    when sqlstate '23503' then
      if exists (select 1 from public.products where sku_code = 'S2-ATOMIC-BAD-MAT') then
        raise exception 'TEST FAILED: failed create left an orphan product'
          using errcode = '90073';
      end if;
      raise notice 'PASS 15d: invalid packaging link rolled back the whole create';
  end;

  begin
    perform public.create_product_with_links(
      p_sku_code         => 'S2-ATOMIC-BAD-KIT',
      p_name             => 'S2 Atomic Bad Kit',
      p_default_mrp      => 100,
      p_product_type     => 'combo_kit',
      p_kit_packing_mode => 'pre_packed',
      p_kit_components   => jsonb_build_array(
        jsonb_build_object('component_product_id', v_combo2, 'qty_per_kit', 1)
      )
    );

    raise exception 'TEST FAILED: nested kit component was accepted'
      using errcode = '90074';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%nested kits are not allowed%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90075';
      end if;

      if exists (select 1 from public.products where sku_code = 'S2-ATOMIC-BAD-KIT') then
        raise exception 'TEST FAILED: failed create left an orphan product'
          using errcode = '90076';
      end if;

      raise notice 'PASS 15e: nested kit component rolled back the whole create';
  end;

  v_new_product := public.create_product_with_links(
    p_sku_code         => 'S2-ATOMIC-OK',
    p_name             => 'S2 Atomic OK',
    p_default_mrp      => 250,
    p_product_type     => 'combo_kit',
    p_kit_packing_mode => 'pre_packed',
    p_packaging_links  => jsonb_build_array(
      jsonb_build_object('packaging_material_id', v_material2, 'qty_per_unit', 2)
    ),
    p_kit_components   => jsonb_build_array(
      jsonb_build_object('component_product_id', v_single2, 'qty_per_kit', 1)
    )
  );

  if v_new_product.id is null then
    raise exception 'TEST FAILED: create_product_with_links returned no product';
  end if;

  select count(*) into v_count
  from public.product_packaging_links
  where product_id = v_new_product.id;

  if v_count <> 1 then
    raise exception 'TEST FAILED: atomic create wrote % packaging links', v_count;
  end if;

  select count(*) into v_count
  from public.kit_components
  where kit_product_id = v_new_product.id;

  if v_count <> 1 then
    raise exception 'TEST FAILED: atomic create wrote % kit components', v_count;
  end if;

  raise notice 'PASS 15f: create_product_with_links created product + BOM + kit atomically';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 2 — editor: read everything, write nothing, no batch UPDATE
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000c2',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000c2', true);

do $$
declare
  v_single    uuid;
  v_single2   uuid;
  v_combo     uuid;
  v_material1 uuid;
  v_batch     uuid;
  v_before    text;
  v_after     text;
  v_count     integer;
begin
  if public.get_my_role() is distinct from 'editor' then
    raise exception 'TEST SETUP FAILED: expected editor role';
  end if;

  select id into v_single    from public.products where sku_code = 'S2-SINGLE-1';
  select id into v_single2   from public.products where sku_code = 'S2-SINGLE-2';
  select id into v_combo     from public.products where sku_code = 'S2-COMBO-1';
  select id into v_material1 from public.packaging_materials where packaging_code = 'S2-BTL-100';

  if v_single is null or v_single2 is null or v_combo is null or v_material1 is null then
    raise exception 'TEST SETUP FAILED: Sprint 2 fixtures are missing for the editor phase';
  end if;

  select count(*) into v_count from public.products;
  if v_count = 0 then raise exception 'TEST FAILED: editor cannot read products'; end if;

  select count(*) into v_count from public.product_packaging_links;
  if v_count = 0 then raise exception 'TEST FAILED: editor cannot read packaging links'; end if;

  select count(*) into v_count from public.kit_components;
  if v_count = 0 then raise exception 'TEST FAILED: editor cannot read kit components'; end if;

  raise notice 'PASS 16: editor can read products, packaging links and kit components';

  begin
    insert into public.products (sku_code, name, default_mrp)
    values ('EDITOR-DENIED', 'Editor denied', 100);

    raise exception 'TEST FAILED: editor inserted a product' using errcode = '90071';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 16a: editor product INSERT blocked by RLS';
  end;

  begin
    insert into public.product_packaging_links (product_id, packaging_material_id, qty_per_unit)
    values (v_single, v_material1, 2);

    raise exception 'TEST FAILED: editor inserted a packaging link' using errcode = '90072';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 16b: editor packaging link INSERT blocked by RLS';
  end;

  begin
    insert into public.kit_components (kit_product_id, component_product_id, qty_per_kit)
    values (v_combo, v_single2, 1);

    raise exception 'TEST FAILED: editor inserted a kit component' using errcode = '90073';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 16c: editor kit component INSERT blocked by RLS';
  end;

  select id, batch_number
  into v_batch, v_before
  from public.batches
  where batch_number = 'S2-BATCH-1';

  if v_batch is null then
    raise exception 'TEST SETUP FAILED: S2-BATCH-1 is missing';
  end if;

  update public.batches
  set batch_number = 'S2-BATCH-HACKED'
  where id = v_batch;

  if found then
    raise exception 'TEST FAILED: editor updated an existing batch';
  end if;

  select batch_number into v_after
  from public.batches
  where id = v_batch;

  if v_after is distinct from v_before then
    raise exception 'TEST FAILED: batch number changed from % to %', v_before, v_after;
  end if;

  raise notice 'PASS 17: editor cannot UPDATE an existing batch';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 3 — viewer: read Sprint 2 tables, supplier join stays NULL
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000c3',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000c3', true);

do $$
declare
  v_single    uuid;
  v_single2   uuid;
  v_combo     uuid;
  v_material1 uuid;
  v_count     integer;
begin
  if public.get_my_role() is distinct from 'viewer' then
    raise exception 'TEST SETUP FAILED: expected viewer role';
  end if;

  select id into v_single    from public.products where sku_code = 'S2-SINGLE-1';
  select id into v_single2   from public.products where sku_code = 'S2-SINGLE-2';
  select id into v_combo     from public.products where sku_code = 'S2-COMBO-1';
  select id into v_material1 from public.packaging_materials where packaging_code = 'S2-BTL-100';

  if v_single is null or v_single2 is null or v_combo is null or v_material1 is null then
    raise exception 'TEST SETUP FAILED: Sprint 2 fixtures are missing for the viewer phase';
  end if;

  select count(*) into v_count from public.products;
  if v_count = 0 then raise exception 'TEST FAILED: viewer cannot read products'; end if;

  select count(*) into v_count from public.product_packaging_links;
  if v_count = 0 then raise exception 'TEST FAILED: viewer cannot read packaging links'; end if;

  select count(*) into v_count from public.kit_components;
  if v_count = 0 then raise exception 'TEST FAILED: viewer cannot read kit components'; end if;

  raise notice 'PASS 18: viewer can read products, packaging links and kit components';

  begin
    insert into public.products (sku_code, name, default_mrp)
    values ('VIEWER-DENIED', 'Viewer denied', 100);

    raise exception 'TEST FAILED: viewer inserted a product' using errcode = '90081';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 18a: viewer product INSERT blocked by RLS';
  end;

  begin
    insert into public.product_packaging_links (product_id, packaging_material_id, qty_per_unit)
    values (v_single, v_material1, 2);

    raise exception 'TEST FAILED: viewer inserted a packaging link' using errcode = '90082';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 18b: viewer packaging link INSERT blocked by RLS';
  end;

  begin
    insert into public.kit_components (kit_product_id, component_product_id, qty_per_kit)
    values (v_combo, v_single2, 1);

    raise exception 'TEST FAILED: viewer inserted a kit component' using errcode = '90083';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 18c: viewer kit component INSERT blocked by RLS';
  end;

  -- Viewer cannot see suppliers, so the product's manufacturer must be NULL.
  select count(*)
  into v_count
  from public.products p
  left join public.suppliers s on s.id = p.default_manufacturer_id
  where p.sku_code = 'S2-SINGLE-1'
    and s.id is null
    and s.name is null;

  if v_count <> 1 then
    raise exception 'TEST FAILED: viewer product/supplier LEFT JOIN returned % rows', v_count;
  end if;

  raise notice 'PASS 19: viewer sees products with the manufacturer hidden (LEFT JOIN null)';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 4 — inactive user: no rows from users or products
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000c4',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000c4', true);

do $$
declare
  v_users    integer;
  v_products integer;
begin
  if public.get_my_role() is not null then
    raise exception 'TEST SETUP FAILED: inactive user resolved to role %', public.get_my_role();
  end if;

  select count(*) into v_users from public.users;
  select count(*) into v_products from public.products;

  if v_users <> 0 or v_products <> 0 then
    raise exception 'TEST FAILED: inactive user sees users=% products=%', v_users, v_products;
  end if;

  raise notice 'PASS 20: inactive user sees 0 users and 0 products';
end
$$;

reset role;

rollback;
