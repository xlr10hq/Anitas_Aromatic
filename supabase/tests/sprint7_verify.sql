-- ============================================================================
-- supabase/tests/sprint7_verify.sql
-- Sprint 7 acceptance checks — channel-agnostic orders, channel SKU mappings,
-- house D2C accounts, FEFO dispatch and pack-on-order expansion.
--
-- TARGET: anita-aromatics-testing ONLY.
-- HOW TO RUN: run 0001 -> 0016 first, then execute this whole file in the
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
    '00000000-0000-4000-8000-0000000007f1',
    'sprint7.admin@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 7 Admin')
  ),
  (
    '00000000-0000-4000-8000-0000000007f2',
    'sprint7.editor@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 7 Editor')
  ),
  (
    '00000000-0000-4000-8000-0000000007f3',
    'sprint7.viewer@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 7 Viewer')
  ),
  (
    '00000000-0000-4000-8000-0000000007f4',
    'sprint7.inactive@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 7 Inactive')
  );

update public.users set role = 'admin'   where id = '00000000-0000-4000-8000-0000000007f1';
update public.users set role = 'editor'  where id = '00000000-0000-4000-8000-0000000007f2';
update public.users set role = 'viewer'  where id = '00000000-0000-4000-8000-0000000007f3';
update public.users
set role = 'admin', is_active = false
where id = '00000000-0000-4000-8000-0000000007f4';

-- ----------------------------------------------------------------------------
-- Phase 1 — admin: fixtures + house D2C buyers
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000007f1',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000007f1', true);

set local role authenticated;

do $$
declare
  v_main      uuid;
  v_dist      uuid;
  v_p1        uuid;
  v_p2        uuid;
  v_kit       uuid;
  v_kit_pkg   uuid;
  v_kit_only  uuid;
  v_mkt       uuid;
  v_box       uuid;
  v_buyers    integer;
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

  -- House D2C accounts provisioned by migration 0015.
  select count(*) into v_buyers
  from public.buyers
  where buyer_type = 'd2c'
    and next_reorder_due_date is null
    and lower(btrim(company_name)) in (
      lower('Shopify Website (D2C)'),
      lower('Amazon India (Marketplace)'),
      lower('Flipkart (Marketplace)')
    );

  if v_buyers <> 3 then
    raise exception 'TEST FAILED: expected 3 house D2C buyers, found %', v_buyers;
  end if;

  raise notice 'PASS 1: 3 house D2C buyers exist with no reorder due date';

  insert into public.buyers (company_name, buyer_type, base_discount_pct)
  values ('S7 Distributor', 'distributor', 20)
  returning linked_location_id into v_dist;

  if v_dist is null then
    raise exception 'TEST SETUP FAILED: distributor consignment location was not created';
  end if;

  insert into public.packaging_materials (packaging_code, name, category, reorder_point)
  values ('S7-BOX', 'S7 Gift Box', 'box', 1)
  returning id into v_box;

  insert into public.products (sku_code, name, product_type, default_mrp)
  values ('S7-P1', 'S7 B2B Product', 'single_product', 300)
  returning id into v_p1;

  insert into public.products (sku_code, name, product_type, default_mrp)
  values ('S7-P2', 'S7 Kit Component', 'single_product', 100)
  returning id into v_p2;

  insert into public.products (sku_code, name, product_type, default_mrp)
  values ('S7-MKT', 'S7 Marketplace Product', 'single_product', 500)
  returning id into v_mkt;

  insert into public.products (sku_code, name, product_type, kit_packing_mode, default_mrp)
  values ('S7-KIT', 'S7 Pack-on-order Kit', 'combo_kit', 'pack_on_order', 950)
  returning id into v_kit;

  insert into public.products (sku_code, name, product_type, kit_packing_mode, default_mrp)
  values ('S7-KIT-PKG', 'S7 Packaging-heavy Kit', 'combo_kit', 'pack_on_order', 500)
  returning id into v_kit_pkg;

  insert into public.products (sku_code, name, product_type, is_sold_separately, default_mrp)
  values ('S7-KIT-ONLY', 'S7 Kit Only Item', 'kit_only_item', false, 50)
  returning id into v_kit_only;

  insert into public.kit_components (kit_product_id, component_product_id, qty_per_kit)
  values (v_kit, v_p2, 2), (v_kit_pkg, v_mkt, 1);

  insert into public.product_packaging_links (product_id, packaging_material_id, qty_per_unit)
  values (v_kit, v_box, 1), (v_kit_pkg, v_box, 100);

  -- Opening stock at the Main Office.
  perform public.initialize_opening_stock(
    p_location_id      => v_main,
    p_item_type        => 'product',
    p_item_id          => v_p1,
    p_quantity         => 6,
    p_batch_number     => 'S7-P1-OLD',
    p_manufacture_date => current_date - 30,
    p_expiry_date      => current_date + 20,
    p_batch_mrp        => 275
  );

  perform public.initialize_opening_stock(
    p_location_id      => v_main,
    p_item_type        => 'product',
    p_item_id          => v_p1,
    p_quantity         => 20,
    p_batch_number     => 'S7-P1-NEW',
    p_manufacture_date => current_date - 5,
    p_expiry_date      => current_date + 100,
    p_batch_mrp        => 280
  );

  perform public.initialize_opening_stock(
    p_location_id      => v_main,
    p_item_type        => 'product',
    p_item_id          => v_p2,
    p_quantity         => 10,
    p_batch_number     => 'S7-P2-A',
    p_manufacture_date => current_date - 10,
    p_expiry_date      => current_date + 60,
    p_batch_mrp        => 100
  );

  perform public.initialize_opening_stock(
    p_location_id      => v_main,
    p_item_type        => 'product',
    p_item_id          => v_mkt,
    p_quantity         => 5,
    p_batch_number     => 'S7-MKT-A',
    p_manufacture_date => current_date - 10,
    p_expiry_date      => current_date + 90,
    p_batch_mrp        => 500
  );

  perform public.initialize_opening_stock(
    p_location_id      => v_main,
    p_item_type        => 'packaging',
    p_item_id          => v_box,
    p_quantity         => 10,
    p_batch_number     => null,
    p_manufacture_date => null,
    p_expiry_date      => null,
    p_batch_mrp        => null
  );

  raise notice 'PASS 2: Sprint 7 fixtures created';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 2 — channel SKU mappings: admin + editor writes, validation, uniqueness
-- ----------------------------------------------------------------------------
do $$
declare
  v_mkt      uuid;
  v_kit_only uuid;
  v_mapping  uuid;
  v_sku      text;
  v_pack     integer;
  v_rows     integer;
begin
  select id into v_mkt from public.products where sku_code = 'S7-MKT';
  select id into v_kit_only from public.products where sku_code = 'S7-KIT-ONLY';

  insert into public.channel_sku_mappings (
    channel, external_sku, external_listing_id, product_id, pack_multiplier
  )
  values ('shopify', '  EXT-SKU-1  ', ' LIST-1 ', v_mkt, 2)
  returning id into v_mapping;

  select external_sku, pack_multiplier into v_sku, v_pack
  from public.channel_sku_mappings
  where id = v_mapping;

  if v_sku <> 'EXT-SKU-1' or v_pack <> 2 then
    raise exception 'TEST FAILED: external SKU was not trimmed or pack multiplier lost';
  end if;

  begin
    insert into public.channel_sku_mappings (channel, external_sku, product_id)
    values ('shopify', ' ext-sku-1 ', v_mkt);

    raise exception 'TEST FAILED: case-insensitive duplicate mapping was accepted'
      using errcode = '90601';
  exception
    when unique_violation then
      raise notice 'PASS 3: channel SKU mapping is unique per channel case-insensitively (23505)';
  end;

  begin
    insert into public.channel_sku_mappings (channel, external_sku, product_id)
    values ('amazon', 'AMZ-KIT-ONLY', v_kit_only);

    raise exception 'TEST FAILED: kit-only product was mapped' using errcode = '90602';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 4: kit-only products cannot be mapped (22023)';
  end;

  update public.channel_sku_mappings set is_active = false where id = v_mapping;
  update public.channel_sku_mappings set is_active = true where id = v_mapping;

  raise notice 'PASS 5: admin can create, update and reactivate channel SKU mappings';
end
$$;

-- Editor can maintain mappings too.
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000007f2',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000007f2', true);

set local role authenticated;

do $$
declare
  v_mkt uuid;
begin
  if public.get_my_role() is distinct from 'editor' then
    raise exception 'TEST SETUP FAILED: expected an editor session';
  end if;

  select id into v_mkt from public.products where sku_code = 'S7-MKT';

  insert into public.channel_sku_mappings (channel, external_sku, product_id)
  values ('amazon', 'AMZ-1', v_mkt);

  raise notice 'PASS 6: editor can create channel SKU mappings';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 3 — admin: B2B "10 + 1 free" FEFO dispatch
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000007f1',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000007f1', true);

set local role authenticated;

do $$
declare
  v_main        uuid;
  v_dist        uuid;
  v_buyer       uuid;
  v_p1          uuid;
  v_order       uuid;
  v_number      text;
  v_fefo        jsonb;
  v_alloc       jsonb;
  v_old_qty     integer := 0;
  v_new_qty     integer := 0;
  v_batch_old   uuid;
  v_batch_new   uuid;
  v_qty         integer;
  v_gross       numeric(14, 2);
  v_net         numeric(14, 2);
  v_discount    numeric(14, 2);
  v_alloc_rows  integer;
  v_last_date   date;
  v_next_date   date;
  v_today       date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select id, linked_location_id into v_buyer, v_dist
  from public.buyers where company_name = 'S7 Distributor';

  select id into v_p1 from public.products where sku_code = 'S7-P1';
  select id into v_batch_old from public.batches where batch_number = 'S7-P1-OLD';
  select id into v_batch_new from public.batches where batch_number = 'S7-P1-NEW';

  select order_id, order_number into v_order, v_number
  from public.create_order_with_items(
    p_channel                     => 'in_house',
    p_buyer_id                    => v_buyer,
    p_fulfilled_from_location_id  => v_main,
    p_order_date                  => current_date,
    p_items                       => jsonb_build_array(
      jsonb_build_object(
        'product_id', v_p1,
        'billed_quantity', 10,
        'free_quantity', 1
      )
    )
  );

  if v_order is null or v_number is null then
    raise exception 'TEST FAILED: create_order_with_items returned nothing';
  end if;

  if v_number !~ '^ORD-[0-9]{4}-[0-9]{4,}$' then
    raise exception 'TEST FAILED: unexpected order number %', v_number;
  end if;

  -- Buyer base discount must flow onto the header and the line.
  if not exists (
    select 1 from public.orders
    where id = v_order and status = 'pending' and buyer_discount_pct = 20
  ) then
    raise exception 'TEST FAILED: buyer discount was not stored on the order';
  end if;

  select public.get_fefo_suggested_batches(v_order) into v_fefo;

  if (v_fefo ->> 'can_dispatch')::boolean is not true then
    raise exception 'TEST FAILED: FEFO preview says the order cannot be dispatched';
  end if;

  for v_alloc in
    select * from jsonb_array_elements(v_fefo -> 'lines' -> 0 -> 'product_allocations')
  loop
    if (v_alloc ->> 'batch_id')::uuid = v_batch_old then
      v_old_qty := (v_alloc ->> 'quantity')::integer;
    elsif (v_alloc ->> 'batch_id')::uuid = v_batch_new then
      v_new_qty := (v_alloc ->> 'quantity')::integer;
    end if;
  end loop;

  if v_old_qty <> 6 or v_new_qty <> 5 then
    raise exception 'TEST FAILED: FEFO preview expected 6 old + 5 new, got % + %',
      v_old_qty, v_new_qty;
  end if;

  raise notice 'PASS 7: FEFO preview picks 6 from the older batch and 5 from the newer batch';

  perform public.dispatch_order(v_order);

  select on_hand into v_qty
  from public.stock_balances
  where item_type = 'product' and item_id = v_p1 and batch_id = v_batch_old
    and location_id = v_main;

  if coalesce(v_qty, 0) <> 0 then
    raise exception 'TEST FAILED: older batch was not fully deducted (on_hand %)', v_qty;
  end if;

  select on_hand into v_qty
  from public.stock_balances
  where item_type = 'product' and item_id = v_p1 and batch_id = v_batch_new
    and location_id = v_main;

  if coalesce(v_qty, 0) <> 15 then
    raise exception 'TEST FAILED: newer batch expected 15 on hand, found %', v_qty;
  end if;

  select count(*), coalesce(sum(quantity_dispatched), 0)::integer
  into v_alloc_rows, v_qty
  from public.order_dispatch_allocations
  where order_id = v_order;

  if v_alloc_rows <> 2 or v_qty <> 11 then
    raise exception 'TEST FAILED: expected 2 allocations totalling 11, got % / %',
      v_alloc_rows, v_qty;
  end if;

  select line_gross, line_discount, line_net
  into v_gross, v_discount, v_net
  from public.order_items
  where order_id = v_order;

  -- Weighted MRP = (6*275 + 5*280) / 11 = 277.27; gross bills only 10 units.
  if v_gross <> 2772.70 then
    raise exception 'TEST FAILED: expected line_gross 2772.70, got %', v_gross;
  end if;

  if v_discount <> 554.54 or v_net <> 2218.16 then
    raise exception 'TEST FAILED: expected discount 554.54 / net 2218.16, got % / %',
      v_discount, v_net;
  end if;

  if not exists (
    select 1 from public.orders
    where id = v_order
      and status = 'dispatched'
      and gross_amount = 2772.70
      and discount_amount = 554.54
      and net_amount = 2218.16
      and dispatched_by is not null
      and dispatched_at is not null
  ) then
    raise exception 'TEST FAILED: dispatched order header totals / metadata are wrong';
  end if;

  raise notice 'PASS 8: dispatch deducts 11 units but bills only 10 (weighted MRP 277.27)';

  select last_order_date, next_reorder_due_date
  into v_last_date, v_next_date
  from public.buyers where id = v_buyer;

  if v_last_date is distinct from v_today or v_next_date is distinct from v_today + 30 then
    raise exception 'TEST FAILED: B2B reorder tracking expected % / %, got % / %',
      v_today, v_today + 30, v_last_date, v_next_date;
  end if;

  raise notice 'PASS 9: B2B buyer last_order_date / next_reorder_due_date advanced by 30 days';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 4 — admin: pack-on-order kit expansion + atomic rollback
-- ----------------------------------------------------------------------------
do $$
declare
  v_main       uuid;
  v_buyer      uuid;
  v_kit        uuid;
  v_kit_pkg    uuid;
  v_p2         uuid;
  v_mkt        uuid;
  v_box        uuid;
  v_order      uuid;
  v_order_bad  uuid;
  v_order_pkg  uuid;
  v_fefo       jsonb;
  v_qty        integer;
  v_pkg_qty    integer;
  v_alloc_rows integer;
  v_mov_rows   integer;
  v_msg        text;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select id into v_buyer from public.buyers where company_name = 'S7 Distributor';
  select id into v_kit from public.products where sku_code = 'S7-KIT';
  select id into v_kit_pkg from public.products where sku_code = 'S7-KIT-PKG';
  select id into v_p2 from public.products where sku_code = 'S7-P2';
  select id into v_mkt from public.products where sku_code = 'S7-MKT';
  select id into v_box from public.packaging_materials where packaging_code = 'S7-BOX';

  select order_id into v_order
  from public.create_order_with_items(
    p_channel                     => 'in_house',
    p_buyer_id                    => v_buyer,
    p_fulfilled_from_location_id  => v_main,
    p_order_date                  => current_date,
    p_items                       => jsonb_build_array(
      jsonb_build_object('product_id', v_kit, 'billed_quantity', 2)
    )
  );

  select public.get_fefo_suggested_batches(v_order) into v_fefo;

  if jsonb_array_length(v_fefo -> 'lines' -> 0 -> 'product_allocations') < 1 then
    raise exception 'TEST FAILED: pack-on-order preview did not expand components';
  end if;

  if jsonb_array_length(v_fefo -> 'packaging_requirements') <> 1 then
    raise exception 'TEST FAILED: pack-on-order preview did not report kit packaging';
  end if;

  perform public.dispatch_order(v_order);

  select on_hand into v_qty
  from public.stock_balances
  where item_type = 'product' and item_id = v_p2 and location_id = v_main;

  if coalesce(v_qty, 0) <> 6 then
    raise exception 'TEST FAILED: kit component expected 6 left, found %', v_qty;
  end if;

  select on_hand into v_pkg_qty
  from public.stock_balances
  where item_type = 'packaging' and item_id = v_box and location_id = v_main;

  if coalesce(v_pkg_qty, 0) <> 8 then
    raise exception 'TEST FAILED: kit packaging expected 8 left, found %', v_pkg_qty;
  end if;

  select count(*) into v_mov_rows
  from public.stock_movements
  where reference_id = v_order and movement_type = 'dispatch' and item_id = v_p2
    and quantity_change = -4;

  if v_mov_rows <> 1 then
    raise exception 'TEST FAILED: component dispatch movement (-4) missing';
  end if;

  select count(*) into v_mov_rows
  from public.stock_movements
  where reference_id = v_order and movement_type = 'packaging_used' and item_id = v_box
    and quantity_change = -2;

  if v_mov_rows <> 1 then
    raise exception 'TEST FAILED: kit packaging_used movement (-2) missing';
  end if;

  select count(*) into v_alloc_rows
  from public.order_dispatch_allocations
  where order_id = v_order;

  if v_alloc_rows <> 2 then
    raise exception 'TEST FAILED: expected 2 kit allocations, found %', v_alloc_rows;
  end if;

  raise notice 'PASS 10: pack-on-order kit deducts components and kit packaging via the stable RPC';

  -- Insufficient component stock: 100 kits need 200 components but only 6 remain.
  select order_id into v_order_bad
  from public.create_order_with_items(
    p_channel                     => 'in_house',
    p_buyer_id                    => v_buyer,
    p_fulfilled_from_location_id  => v_main,
    p_order_date                  => current_date,
    p_items                       => jsonb_build_array(
      jsonb_build_object('product_id', v_kit, 'billed_quantity', 100)
    )
  );

  begin
    perform public.dispatch_order(v_order_bad);
    raise exception 'TEST FAILED: dispatch succeeded without enough components'
      using errcode = '90610';
  exception
    when sqlstate 'P0001' then
      get stacked diagnostics v_msg = message_text;

      if position('component' in lower(v_msg)) = 0 then
        raise exception 'TEST FAILED: expected a component shortage, got %', v_msg
          using errcode = '90612';
      end if;
  end;

  if not exists (
    select 1 from public.orders where id = v_order_bad and status = 'pending'
  ) then
    raise exception 'TEST FAILED: failed dispatch did not leave the order pending';
  end if;

  select count(*) into v_alloc_rows
  from public.order_dispatch_allocations
  where order_id = v_order_bad;

  if v_alloc_rows <> 0 then
    raise exception 'TEST FAILED: failed component dispatch left allocations behind';
  end if;

  raise notice 'PASS 11: insufficient kit components roll the whole dispatch back';

  -- Insufficient packaging: the component is available (5 units) but 100 boxes are required.
  select order_id into v_order_pkg
  from public.create_order_with_items(
    p_channel                     => 'in_house',
    p_buyer_id                    => v_buyer,
    p_fulfilled_from_location_id  => v_main,
    p_order_date                  => current_date,
    p_items                       => jsonb_build_array(
      jsonb_build_object('product_id', v_kit_pkg, 'billed_quantity', 1)
    )
  );

  begin
    perform public.dispatch_order(v_order_pkg);
    raise exception 'TEST FAILED: dispatch succeeded without enough packaging'
      using errcode = '90611';
  exception
    when sqlstate 'P0001' then
      get stacked diagnostics v_msg = message_text;

      if position('packaging' in lower(v_msg)) = 0 then
        raise exception 'TEST FAILED: expected a packaging shortage, got %', v_msg
          using errcode = '90613';
      end if;
  end;

  select on_hand into v_qty
  from public.stock_balances
  where item_type = 'product' and item_id = v_mkt and location_id = v_main;

  if coalesce(v_qty, 0) <> 5 then
    raise exception 'TEST FAILED: failed packaging dispatch deducted component stock';
  end if;

  raise notice 'PASS 12: insufficient kit packaging rolls the whole dispatch back';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 5 — admin: marketplace orders (house D2C buyer, idempotency, pricing)
-- ----------------------------------------------------------------------------
do $$
declare
  v_main       uuid;
  v_shopify    uuid;
  v_amazon     uuid;
  v_flipkart   uuid;
  v_dist_buyer uuid;
  v_mkt        uuid;
  v_order      uuid;
  v_number     text;
  v_qty        integer;
  v_gross      numeric(14, 2);
  v_unit_mrp   numeric(12, 2);
  v_d2c_due    date;
  v_pending    uuid;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select id into v_shopify from public.buyers where company_name = 'Shopify Website (D2C)';
  select id into v_amazon from public.buyers where company_name = 'Amazon India (Marketplace)';
  select id into v_flipkart from public.buyers where company_name = 'Flipkart (Marketplace)';
  select id into v_dist_buyer from public.buyers where company_name = 'S7 Distributor';
  select id into v_mkt from public.products where sku_code = 'S7-MKT';

  -- Marketplace orders require a D2C buyer.
  begin
    perform public.create_order_with_items(
      p_channel                     => 'shopify',
      p_buyer_id                    => v_dist_buyer,
      p_fulfilled_from_location_id  => v_main,
      p_external_order_id           => 'SHOP-BAD',
      p_items                       => jsonb_build_array(
        jsonb_build_object('product_id', v_mkt, 'billed_quantity', 1)
      )
    );

    raise exception 'TEST FAILED: marketplace order used a non-D2C buyer'
      using errcode = '90620';
  exception
    when sqlstate '22023' then
      null;
  end;

  select order_id, order_number into v_order, v_number
  from public.create_order_with_items(
    p_channel                     => 'shopify',
    p_buyer_id                    => v_shopify,
    p_fulfilled_from_location_id  => v_main,
    p_order_date                  => current_date,
    p_external_order_id           => 'SHOP-1',
    p_items                       => jsonb_build_array(
      jsonb_build_object(
        'product_id', v_mkt,
        'billed_quantity', 2,
        'unit_mrp', 450
      )
    )
  );

  begin
    perform public.create_order_with_items(
      p_channel                     => 'shopify',
      p_buyer_id                    => v_shopify,
      p_fulfilled_from_location_id  => v_main,
      p_order_date                  => current_date,
      p_external_order_id           => ' shop-1 ',
      p_items                       => jsonb_build_array(
        jsonb_build_object('product_id', v_mkt, 'billed_quantity', 1)
      )
    );

    raise exception 'TEST FAILED: duplicate marketplace order id was accepted'
      using errcode = '90621';
  exception
    when unique_violation then
      raise notice 'PASS 13: duplicate (channel, external_order_id) is rejected (23505)';
  end;

  perform public.dispatch_order(v_order);

  select on_hand into v_qty
  from public.stock_balances
  where item_type = 'product' and item_id = v_mkt and location_id = v_main;

  if coalesce(v_qty, 0) <> 3 then
    raise exception 'TEST FAILED: marketplace dispatch expected 3 left, found %', v_qty;
  end if;

  select line_gross, unit_mrp into v_gross, v_unit_mrp
  from public.order_items where order_id = v_order;

  if v_gross <> 900 or v_unit_mrp <> 450 then
    raise exception 'TEST FAILED: marketplace pricing changed (gross %, mrp %)', v_gross, v_unit_mrp;
  end if;

  select next_reorder_due_date into v_d2c_due
  from public.buyers where id = v_shopify;

  if v_d2c_due is not null then
    raise exception 'TEST FAILED: house D2C buyer received a reorder due date';
  end if;

  raise notice 'PASS 14: marketplace dispatch keeps imported MRP and D2C reorder due date NULL';

  -- Amazon and Flipkart house accounts can book and dispatch orders too.
  select order_id into v_pending
  from public.create_order_with_items(
    p_channel                     => 'amazon',
    p_buyer_id                    => v_amazon,
    p_fulfilled_from_location_id  => v_main,
    p_external_order_id           => 'AMZ-ORDER-1',
    p_items                       => jsonb_build_array(
      jsonb_build_object('product_id', v_mkt, 'billed_quantity', 1, 'unit_mrp', 500)
    )
  );

  perform public.dispatch_order(v_pending);

  select order_id into v_pending
  from public.create_order_with_items(
    p_channel                     => 'flipkart',
    p_buyer_id                    => v_flipkart,
    p_fulfilled_from_location_id  => v_main,
    p_external_order_id           => 'FK-ORDER-1',
    p_items                       => jsonb_build_array(
      jsonb_build_object('product_id', v_mkt, 'billed_quantity', 1, 'unit_mrp', 500)
    )
  );

  perform public.dispatch_order(v_pending);

  select on_hand into v_qty
  from public.stock_balances
  where item_type = 'product' and item_id = v_mkt and location_id = v_main;

  if coalesce(v_qty, 0) <> 1 then
    raise exception 'TEST FAILED: expected 1 marketplace unit left, found %', v_qty;
  end if;

  raise notice 'PASS 15: Shopify, Amazon and Flipkart house buyers can book and dispatch orders';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 6 — admin: guardrails, cancellation and direct-write denial
-- ----------------------------------------------------------------------------
do $$
declare
  v_main      uuid;
  v_buyer     uuid;
  v_p1        uuid;
  v_p2        uuid;
  v_kit_only  uuid;
  v_order     uuid;
  v_alloc     uuid;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select id into v_buyer from public.buyers where company_name = 'S7 Distributor';
  select id into v_p1 from public.products where sku_code = 'S7-P1';
  select id into v_p2 from public.products where sku_code = 'S7-P2';
  select id into v_kit_only from public.products where sku_code = 'S7-KIT-ONLY';

  -- Kit-only item cannot be ordered.
  begin
    perform public.create_order_with_items(
      p_channel                     => 'in_house',
      p_buyer_id                    => v_buyer,
      p_fulfilled_from_location_id  => v_main,
      p_items                       => jsonb_build_array(
        jsonb_build_object('product_id', v_kit_only, 'billed_quantity', 1)
      )
    );

    raise exception 'TEST FAILED: kit-only item was added to an order'
      using errcode = '90630';
  exception
    when sqlstate '22023' then
      null;
  end;

  -- NaN / Infinity MRP is rejected before numeric coercion.
  begin
    perform public.create_order_with_items(
      p_channel                     => 'in_house',
      p_buyer_id                    => v_buyer,
      p_fulfilled_from_location_id  => v_main,
      p_items                       => jsonb_build_array(
        jsonb_build_object('product_id', v_p2, 'billed_quantity', 1, 'unit_mrp', 'NaN')
      )
    );

    raise exception 'TEST FAILED: NaN unit_mrp was accepted' using errcode = '90631';
  exception
    when sqlstate '22023' then
      null;
  end;

  begin
    perform public.create_order_with_items(
      p_channel                     => 'in_house',
      p_buyer_id                    => v_buyer,
      p_fulfilled_from_location_id  => v_main,
      p_items                       => jsonb_build_array(
        jsonb_build_object('product_id', v_p2, 'billed_quantity', 1, 'unit_mrp', 'Infinity')
      )
    );

    raise exception 'TEST FAILED: Infinity unit_mrp was accepted' using errcode = '90632';
  exception
    when sqlstate '22023' then
      null;
  end;

  begin
    perform public.create_order_with_items(
      p_channel                     => 'in_house',
      p_buyer_id                    => v_buyer,
      p_fulfilled_from_location_id  => v_main,
      p_items                       => jsonb_build_array(
        jsonb_build_object('product_id', v_p2, 'billed_quantity', 1, 'unit_mrp', '-Infinity')
      )
    );

    raise exception 'TEST FAILED: -Infinity unit_mrp was accepted' using errcode = '90633';
  exception
    when sqlstate '22023' then
      null;
  end;

  raise notice 'PASS 16: kit-only items and non-finite MRP values are rejected (22023)';

  -- Cancel a pending order, then refuse to cancel a dispatched one.
  select order_id into v_order
  from public.create_order_with_items(
    p_channel                     => 'in_house',
    p_buyer_id                    => v_buyer,
    p_fulfilled_from_location_id  => v_main,
    p_items                       => jsonb_build_array(
      jsonb_build_object('product_id', v_p2, 'billed_quantity', 1)
    )
  );

  perform public.cancel_order(v_order, 'customer changed mind');

  if not exists (
    select 1 from public.orders
    where id = v_order and status = 'cancelled' and cancellation_reason = 'customer changed mind'
  ) then
    raise exception 'TEST FAILED: cancel_order did not persist the reason';
  end if;

  select id into v_order
  from public.orders
  where status = 'dispatched'
  order by created_at asc, id asc
  limit 1;

  begin
    perform public.cancel_order(v_order, 'too late');
    raise exception 'TEST FAILED: dispatched order was cancelled' using errcode = '90634';
  exception
    when sqlstate '22023' then
      null;
  end;

  raise notice 'PASS 17: cancel_order works on pending orders only (22023 on dispatched)';

  -- No direct writes on orders / order_items / allocations.
  begin
    insert into public.orders (
      buyer_id, fulfilled_from_location_id, created_by
    )
    values (v_buyer, v_main, auth.uid());

    raise exception 'TEST FAILED: direct orders insert succeeded' using errcode = '90635';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    update public.orders set notes = 'tampered';
    raise exception 'TEST FAILED: direct orders update succeeded' using errcode = '90636';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    delete from public.orders where id = v_order;
    raise exception 'TEST FAILED: direct orders delete succeeded' using errcode = '90637';
  exception
    when sqlstate '42501' then
      null;
  end;

  select id into v_order from public.orders where status = 'dispatched' order by created_at, id limit 1;
  select id into v_alloc from public.order_dispatch_allocations where order_id = v_order limit 1;

  begin
    insert into public.order_items (order_id, product_id, billed_quantity, unit_mrp)
    values (v_order, v_p1, 1, 100);

    raise exception 'TEST FAILED: direct order_items insert succeeded' using errcode = '90638';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    update public.order_items set unit_mrp = 1 where order_id = v_order;
    raise exception 'TEST FAILED: direct order_items update succeeded' using errcode = '90639';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    delete from public.order_items where order_id = v_order;
    raise exception 'TEST FAILED: direct order_items delete succeeded' using errcode = '90640';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    insert into public.order_dispatch_allocations (
      order_id, order_item_id, item_type, item_id, batch_id, batch_mrp,
      quantity_dispatched, stock_movement_id
    )
    values (
      v_order, gen_random_uuid(), 'product', v_p1, null, null, 1, gen_random_uuid()
    );

    raise exception 'TEST FAILED: direct allocation insert succeeded' using errcode = '90641';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    update public.order_dispatch_allocations set quantity_dispatched = 1 where id = v_alloc;
    raise exception 'TEST FAILED: direct allocation update succeeded' using errcode = '90642';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    delete from public.order_dispatch_allocations where id = v_alloc;
    raise exception 'TEST FAILED: direct allocation delete succeeded' using errcode = '90643';
  exception
    when sqlstate '42501' then
      null;
  end;

  raise notice 'PASS 18: orders, order_items and dispatch allocations reject direct writes (42501)';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 7 — editor: order RPCs work, direct writes still denied
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000007f2',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000007f2', true);

set local role authenticated;

do $$
declare
  v_main  uuid;
  v_buyer uuid;
  v_p2    uuid;
  v_order uuid;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select id into v_buyer from public.buyers where company_name = 'S7 Distributor';
  select id into v_p2 from public.products where sku_code = 'S7-P2';

  select order_id into v_order
  from public.create_order_with_items(
    p_channel                     => 'in_house',
    p_buyer_id                    => v_buyer,
    p_fulfilled_from_location_id  => v_main,
    p_items                       => jsonb_build_array(
      jsonb_build_object('product_id', v_p2, 'billed_quantity', 1)
    )
  );

  perform public.cancel_order(v_order, 'editor cancellation');

  raise notice 'PASS 19: editor can create and cancel orders through the RPCs';

  begin
    update public.orders set notes = 'editor tamper';
    raise exception 'TEST FAILED: editor direct update succeeded' using errcode = '90650';
  exception
    when sqlstate '42501' then
      null;
  end;

  raise notice 'PASS 20: editor still has no direct orders write grant (42501)';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 8 — viewer: no orders access at all
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000007f3',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000007f3', true);

set local role authenticated;

do $$
declare
  v_main  uuid;
  v_buyer uuid;
  v_mkt   uuid;
  v_order uuid;
  v_rows  integer;
begin
  if public.get_my_role() is distinct from 'viewer' then
    raise exception 'TEST SETUP FAILED: expected a viewer session';
  end if;

  select count(*) into v_rows from public.orders;
  if v_rows <> 0 then
    raise exception 'TEST FAILED: viewer sees % orders', v_rows;
  end if;

  select count(*) into v_rows from public.order_items;
  if v_rows <> 0 then
    raise exception 'TEST FAILED: viewer sees % order items', v_rows;
  end if;

  select count(*) into v_rows from public.order_dispatch_allocations;
  if v_rows <> 0 then
    raise exception 'TEST FAILED: viewer sees % dispatch allocations', v_rows;
  end if;

  select count(*) into v_rows from public.channel_sku_mappings;
  if v_rows <> 0 then
    raise exception 'TEST FAILED: viewer sees % channel SKU mappings', v_rows;
  end if;

  raise notice 'PASS 21: viewer sees 0 rows in every Sprint 7 table';

  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select id into v_buyer from public.buyers where company_name = 'S7 Distributor';
  select id into v_mkt from public.products where sku_code = 'S7-MKT';
  select id into v_order from public.orders limit 1;

  begin
    insert into public.channel_sku_mappings (channel, external_sku, product_id)
    values ('shopify', 'VIEWER-1', v_mkt);

    raise exception 'TEST FAILED: viewer inserted a channel mapping' using errcode = '90660';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    perform public.create_order_with_items(
      p_channel                     => 'in_house',
      p_buyer_id                    => v_buyer,
      p_fulfilled_from_location_id  => v_main,
      p_items                       => jsonb_build_array(
        jsonb_build_object('product_id', v_mkt, 'billed_quantity', 1)
      )
    );

    raise exception 'TEST FAILED: viewer created an order' using errcode = '90661';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    perform public.get_fefo_suggested_batches(gen_random_uuid());
    raise exception 'TEST FAILED: viewer called get_fefo_suggested_batches'
      using errcode = '90662';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    perform public.cancel_order(gen_random_uuid(), 'viewer');
    raise exception 'TEST FAILED: viewer called cancel_order' using errcode = '90663';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    perform public.dispatch_order(gen_random_uuid());
    raise exception 'TEST FAILED: viewer called dispatch_order' using errcode = '90664';
  exception
    when sqlstate '42501' then
      null;
  end;

  raise notice 'PASS 22: viewer cannot call any Sprint 7 RPC (42501)';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 9 — inactive user: no role, no Sprint 7 access
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000007f4',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000007f4', true);

set local role authenticated;

do $$
declare
  v_main  uuid;
  v_buyer uuid;
  v_mkt   uuid;
begin
  if public.get_my_role() is not null then
    raise exception 'TEST FAILED: inactive user resolved a role';
  end if;

  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select id into v_buyer from public.buyers where company_name = 'S7 Distributor';
  select id into v_mkt from public.products where sku_code = 'S7-MKT';

  begin
    perform public.create_order_with_items(
      p_channel                     => 'in_house',
      p_buyer_id                    => v_buyer,
      p_fulfilled_from_location_id  => v_main,
      p_items                       => jsonb_build_array(
        jsonb_build_object('product_id', v_mkt, 'billed_quantity', 1)
      )
    );

    raise exception 'TEST FAILED: inactive user created an order' using errcode = '90670';
  exception
    when sqlstate '42501' then
      null;
  end;

  raise notice 'PASS 23: inactive user cannot call Sprint 7 RPCs (42501)';
end
$$;

reset role;

rollback;
