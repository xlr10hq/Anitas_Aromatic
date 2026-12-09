-- ============================================================================
-- supabase/tests/sprint9_verify.sql
-- Sprint 9 acceptance checks — executive dashboard KPIs, unified global search
-- and the FEFO `available_qty` enhancement.
--
-- TARGET: anita-aromatics-testing ONLY.
-- HOW TO RUN: run 0001 -> 0019 first, then execute this whole file in the
--             Supabase SQL Editor. It runs inside one transaction and rolls
--             back. No red ERROR = every check passed. Shared sequences are
--             never reset with setval().
--
-- KPI assertions are **delta based** (value before fixture -> value after
-- fixture), so they hold on a database that already contains real rows.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Setup: throwaway users (rolled back at the end)
-- ----------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data)
values
  (
    '00000000-0000-4000-8000-0000000009f1',
    'sprint9.admin@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 9 Admin')
  ),
  (
    '00000000-0000-4000-8000-0000000009f2',
    'sprint9.editor@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 9 Editor')
  ),
  (
    '00000000-0000-4000-8000-0000000009f3',
    'sprint9.viewer@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 9 Viewer')
  ),
  (
    '00000000-0000-4000-8000-0000000009f4',
    'sprint9.inactive@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 9 Inactive')
  );

update public.users set role = 'admin'   where id = '00000000-0000-4000-8000-0000000009f1';
update public.users set role = 'editor'  where id = '00000000-0000-4000-8000-0000000009f2';
update public.users set role = 'viewer'  where id = '00000000-0000-4000-8000-0000000009f3';
update public.users
set role = 'admin', is_active = false
where id = '00000000-0000-4000-8000-0000000009f4';

-- ----------------------------------------------------------------------------
-- Phase 1 (admin) — inventory KPIs
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000009f1',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000009f1', true);

set local role authenticated;

do $$
declare
  v_main       uuid;
  v_today      date := (now() at time zone 'Asia/Kolkata')::date;
  v_s0         jsonb;
  v_s1         jsonb;
  v_s2         jsonb;
  v_s3         jsonb;
  v_s4         jsonb;
  v_p_low      uuid;
  v_p_out      uuid;
  v_pm_low     uuid;
  v_p_60       uuid;
  v_p_90       uuid;
  v_p_exp      uuid;
  v_prev_days  integer;
  v_entry      record;
  v_days       integer;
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

  if (public.get_dashboard_summary(30) ->> 'role') is distinct from 'admin' then
    raise exception 'TEST FAILED: the dashboard did not report the admin role';
  end if;

  v_s0 := public.get_dashboard_summary(30);

  -- Low-stock finished good: reorder_point 10, only 2 available.
  insert into public.products (sku_code, name, product_type, default_mrp, reorder_point)
  values ('S9-LOW', 'S9 Low Stock Product', 'single_product', 100, 10)
  returning id into v_p_low;

  perform public.initialize_opening_stock(
    p_location_id  => v_main,
    p_item_type    => 'product',
    p_item_id      => v_p_low,
    p_quantity     => 2,
    p_batch_number => 'S9-LOW-B1',
    p_expiry_date  => v_today + 180,
    p_batch_mrp    => 100
  );

  v_s1 := public.get_dashboard_summary(30);

  if (v_s1 -> 'inventory' ->> 'low_stock_products_count')::integer
     - (v_s0 -> 'inventory' ->> 'low_stock_products_count')::integer <> 1 then
    raise exception 'TEST FAILED: low_stock_products_count did not increase by exactly 1';
  end if;

  raise notice 'PASS 1: low_stock_products_count counts a product at/below its reorder point';

  -- Out-of-stock finished good: active, reorder_point 0, no balance at all.
  insert into public.products (sku_code, name, product_type, default_mrp, reorder_point)
  values ('S9-OUT', 'S9 Out Of Stock Product', 'single_product', 100, 0)
  returning id into v_p_out;

  v_s2 := public.get_dashboard_summary(30);

  if (v_s2 -> 'inventory' ->> 'out_of_stock_products_count')::integer
     - (v_s1 -> 'inventory' ->> 'out_of_stock_products_count')::integer <> 1 then
    raise exception 'TEST FAILED: out_of_stock_products_count did not increase by exactly 1';
  end if;

  if (v_s2 -> 'inventory' ->> 'low_stock_products_count')::integer
     <> (v_s1 -> 'inventory' ->> 'low_stock_products_count')::integer then
    raise exception 'TEST FAILED: a reorder_point 0 product changed low_stock_products_count';
  end if;

  raise notice 'PASS 2: out_of_stock_products_count counts an active product with no stock';

  -- Low-stock packaging at the Main Office.
  insert into public.packaging_materials (
    packaging_code, name, category, unit_of_measure, reorder_point
  )
  values ('S9-PKG-LOW', 'S9 Low Stock Bottle', 'bottle', 'pcs', 10)
  returning id into v_pm_low;

  perform public.initialize_opening_stock(
    p_location_id => v_main,
    p_item_type   => 'packaging',
    p_item_id     => v_pm_low,
    p_quantity    => 2
  );

  v_s3 := public.get_dashboard_summary(30);

  if (v_s3 -> 'inventory' ->> 'low_stock_packaging_count')::integer
     - (v_s2 -> 'inventory' ->> 'low_stock_packaging_count')::integer <> 1 then
    raise exception 'TEST FAILED: low_stock_packaging_count did not increase by exactly 1';
  end if;

  raise notice 'PASS 3: low_stock_packaging_count counts a material at/below its reorder point';

  -- Expiry fixtures: 30 days (60d bucket), 75 days (90d bucket), already expired.
  insert into public.products (sku_code, name, product_type, default_mrp)
  values ('S9-EXP-60', 'S9 Expiring In 60 Days', 'single_product', 100)
  returning id into v_p_60;

  perform public.initialize_opening_stock(
    p_location_id  => v_main,
    p_item_type    => 'product',
    p_item_id      => v_p_60,
    p_quantity     => 4,
    p_batch_number => 'S9-EXP-60-B1',
    p_expiry_date  => v_today + 30,
    p_batch_mrp    => 100
  );

  insert into public.products (sku_code, name, product_type, default_mrp)
  values ('S9-EXP-90', 'S9 Expiring In 90 Days', 'single_product', 100)
  returning id into v_p_90;

  perform public.initialize_opening_stock(
    p_location_id  => v_main,
    p_item_type    => 'product',
    p_item_id      => v_p_90,
    p_quantity     => 4,
    p_batch_number => 'S9-EXP-90-B1',
    p_expiry_date  => v_today + 75,
    p_batch_mrp    => 100
  );

  insert into public.products (sku_code, name, product_type, default_mrp)
  values ('S9-EXPIRED', 'S9 Expired In Stock', 'single_product', 100)
  returning id into v_p_exp;

  perform public.initialize_opening_stock(
    p_location_id  => v_main,
    p_item_type    => 'product',
    p_item_id      => v_p_exp,
    p_quantity     => 4,
    p_batch_number => 'S9-EXPIRED-B1',
    p_expiry_date  => v_today - 10,
    p_batch_mrp    => 100
  );

  v_s4 := public.get_dashboard_summary(30);

  if (v_s4 -> 'inventory' ->> 'expiring_60d_count')::integer
     - (v_s3 -> 'inventory' ->> 'expiring_60d_count')::integer <> 1 then
    raise exception 'TEST FAILED: expiring_60d_count did not increase by exactly 1';
  end if;

  if (v_s4 -> 'inventory' ->> 'expiring_90d_count')::integer
     - (v_s3 -> 'inventory' ->> 'expiring_90d_count')::integer <> 1 then
    raise exception 'TEST FAILED: expiring_90d_count did not increase by exactly 1';
  end if;

  if (v_s4 -> 'inventory' ->> 'expired_in_stock_count')::integer
     - (v_s3 -> 'inventory' ->> 'expired_in_stock_count')::integer <> 1 then
    raise exception 'TEST FAILED: expired_in_stock_count did not increase by exactly 1';
  end if;

  raise notice 'PASS 4: expiring_60d / expiring_90d / expired_in_stock counts are exact';

  -- expiring_batches: <= 20 rows, ordered soonest expiry first, buckets consistent.
  if jsonb_typeof(v_s4 -> 'inventory' -> 'expiring_batches') <> 'array' then
    raise exception 'TEST FAILED: expiring_batches is not a JSON array';
  end if;

  if jsonb_array_length(v_s4 -> 'inventory' -> 'expiring_batches') > 20 then
    raise exception 'TEST FAILED: expiring_batches returned more than 20 rows';
  end if;

  v_prev_days := null;

  for v_entry in
    select value
    from jsonb_array_elements(v_s4 -> 'inventory' -> 'expiring_batches')
  loop
    v_days := (v_entry.value ->> 'days_to_expiry')::integer;

    if v_days <> ((v_entry.value ->> 'expiry_date')::date - v_today) then
      raise exception 'TEST FAILED: days_to_expiry does not match expiry_date - as_of_date';
    end if;

    if v_days < 0 and (v_entry.value ->> 'expiry_bucket') <> 'expired' then
      raise exception 'TEST FAILED: a negative days_to_expiry was not bucketed as expired';
    end if;

    if v_days >= 0 and v_days <= 60 and (v_entry.value ->> 'expiry_bucket') <> 'expiring_60d' then
      raise exception 'TEST FAILED: a <=60 day batch was not bucketed as expiring_60d';
    end if;

    if v_days > 60 and (v_entry.value ->> 'expiry_bucket') <> 'expiring_90d' then
      raise exception 'TEST FAILED: a >60 day batch was not bucketed as expiring_90d';
    end if;

    if v_prev_days is not null and v_days < v_prev_days then
      raise exception 'TEST FAILED: expiring_batches is not ordered by expiry_date asc';
    end if;

    v_prev_days := v_days;
  end loop;

  raise notice 'PASS 5: expiring_batches is ordered and internally consistent';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 1b (admin) — procurement, orders, B2B and claims KPIs
-- ----------------------------------------------------------------------------
do $$
declare
  v_main      uuid;
  v_today     date := (now() at time zone 'Asia/Kolkata')::date;
  v_month     text := to_char(
    date_trunc('month', (now() at time zone 'Asia/Kolkata')::date),
    'YYYY-MM'
  );
  v_supplier  uuid;
  v_p_po      uuid;
  v_po        uuid;
  v_po_item   uuid;
  v_s_a       jsonb;
  v_s_b       jsonb;
  v_s_c       jsonb;
  v_p_ord     uuid;
  v_buyer     uuid;
  v_order_1   uuid;
  v_order_2   uuid;
  v_net       numeric(14, 2);
  v_s_d       jsonb;
  v_s_e       jsonb;
  v_s_f       jsonb;
  v_shopify   uuid;
  v_overdue   uuid;
  v_due_soon  uuid;
  v_s_g       jsonb;
  v_s_h       jsonb;
  v_p_clm     uuid;
  v_dist      uuid;
  v_clm_order uuid;
  v_entry     record;
  v_prev_day  date;
  v_index     integer;
  v_day       date;
  v_found     boolean;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  -- A manufacturer is required for finished-goods purchase orders.
  insert into public.suppliers (name, supplier_type, is_active)
  values ('Sprint 9 Dashboard Manufacturer', 'manufacturer', true)
  returning id into v_supplier;

  -- Reorder point 0 => incoming PO quantity can never move the low-stock KPI.
  insert into public.products (sku_code, name, product_type, default_mrp, reorder_point)
  values ('S9-PO-PROD', 'S9 Purchase Order Product', 'single_product', 100, 0)
  returning id into v_p_po;

  perform public.initialize_opening_stock(
    p_location_id  => v_main,
    p_item_type    => 'product',
    p_item_id      => v_p_po,
    p_quantity     => 5,
    p_batch_number => 'S9-PO-B1',
    p_expiry_date  => v_today + 180,
    p_batch_mrp    => 100
  );

  v_s_a := public.get_dashboard_summary(30);

  -- Draft PO: awaits Gate 1, never counts as open / receivable / incoming.
  select o.purchase_order_id into v_po
  from public.create_purchase_order_with_items(
    p_po_type                => 'finished_goods',
    p_supplier_id            => v_supplier,
    p_delivery_location_id   => v_main,
    p_order_date             => v_today,
    p_expected_delivery_date => v_today + 7,
    p_notes                  => 'Sprint 9 draft fixture',
    p_items                  => jsonb_build_array(
      jsonb_build_object(
        'item_id', v_p_po,
        'ordered_qty', 5,
        'unit_price', 100,
        'gst_pct', 18
      )
    )
  ) o;

  v_s_b := public.get_dashboard_summary(30);

  if (v_s_b -> 'procurement' ->> 'draft_pos_count')::integer
     - (v_s_a -> 'procurement' ->> 'draft_pos_count')::integer <> 1 then
    raise exception 'TEST FAILED: draft_pos_count did not increase by exactly 1';
  end if;

  if (v_s_b -> 'procurement' ->> 'open_pos_count')::integer
     <> (v_s_a -> 'procurement' ->> 'open_pos_count')::integer then
    raise exception 'TEST FAILED: a draft PO counted as open';
  end if;

  -- Approve (Gate 1) + release: open + receivable + value increase, draft resets.
  perform public.approve_purchase_order(p_po_id => v_po);
  perform public.mark_purchase_order_sent(p_po_id => v_po);

  v_s_c := public.get_dashboard_summary(30);

  if (v_s_c -> 'procurement' ->> 'draft_pos_count')::integer
     <> (v_s_a -> 'procurement' ->> 'draft_pos_count')::integer then
    raise exception 'TEST FAILED: draft_pos_count did not return to its baseline';
  end if;

  if (v_s_c -> 'procurement' ->> 'open_pos_count')::integer
     - (v_s_a -> 'procurement' ->> 'open_pos_count')::integer <> 1 then
    raise exception 'TEST FAILED: open_pos_count did not increase by exactly 1';
  end if;

  if (v_s_c -> 'procurement' ->> 'receivable_pos_count')::integer
     - (v_s_a -> 'procurement' ->> 'receivable_pos_count')::integer <> 1 then
    raise exception 'TEST FAILED: receivable_pos_count did not increase by exactly 1';
  end if;

  if (v_s_c -> 'procurement' ->> 'open_po_value')::numeric
     - (v_s_a -> 'procurement' ->> 'open_po_value')::numeric <> 590.00 then
    raise exception 'TEST FAILED: open_po_value did not increase by 590.00 (got %)',
      (v_s_c -> 'procurement' ->> 'open_po_value')::numeric
      - (v_s_a -> 'procurement' ->> 'open_po_value')::numeric;
  end if;

  raise notice 'PASS 6: draft / open / receivable PO counts and open value are exact';

  -- Orders ---------------------------------------------------------------
  insert into public.products (sku_code, name, product_type, default_mrp, reorder_point)
  values ('S9-ORD-PROD', 'S9 Order Product', 'single_product', 100, 0)
  returning id into v_p_ord;

  perform public.initialize_opening_stock(
    p_location_id  => v_main,
    p_item_type    => 'product',
    p_item_id      => v_p_ord,
    p_quantity     => 50,
    p_batch_number => 'S9-ORD-B1',
    p_expiry_date  => v_today + 180,
    p_batch_mrp    => 100
  );

  insert into public.buyers (company_name, buyer_type, base_discount_pct)
  values ('Sprint 9 Order Buyer', 'wholesale_retailer', 0)
  returning id into v_buyer;

  v_s_d := public.get_dashboard_summary(30);

  select o.order_id into v_order_1
  from public.create_order_with_items(
    p_channel                    => 'in_house',
    p_buyer_id                   => v_buyer,
    p_fulfilled_from_location_id => v_main,
    p_items                      => jsonb_build_array(
      jsonb_build_object('product_id', v_p_ord, 'billed_quantity', 3)
    )
  ) o;

  v_s_e := public.get_dashboard_summary(30);

  if (v_s_e -> 'orders' ->> 'pending_dispatch_count')::integer
     - (v_s_d -> 'orders' ->> 'pending_dispatch_count')::integer <> 1 then
    raise exception 'TEST FAILED: pending_dispatch_count did not increase by exactly 1';
  end if;

  select o.order_id into v_order_2
  from public.create_order_with_items(
    p_channel                    => 'in_house',
    p_buyer_id                   => v_buyer,
    p_fulfilled_from_location_id => v_main,
    p_items                      => jsonb_build_array(
      jsonb_build_object('product_id', v_p_ord, 'billed_quantity', 2)
    )
  ) o;

  perform public.dispatch_order(p_order_id => v_order_2);

  select net_amount into v_net from public.orders where id = v_order_2;

  if v_net <> 200.00 then
    raise exception 'TEST FAILED: dispatched fixture net_amount is % (expected 200.00)', v_net;
  end if;

  v_s_f := public.get_dashboard_summary(30);

  if (v_s_f -> 'orders' ->> 'pending_dispatch_count')::integer
     <> (v_s_e -> 'orders' ->> 'pending_dispatch_count')::integer then
    raise exception 'TEST FAILED: dispatching an order changed pending_dispatch_count';
  end if;

  if (v_s_f -> 'orders' ->> 'dispatched_today_count')::integer
     - (v_s_d -> 'orders' ->> 'dispatched_today_count')::integer <> 1 then
    raise exception 'TEST FAILED: dispatched_today_count did not increase by exactly 1';
  end if;

  if (v_s_f -> 'orders' ->> 'dispatched_period_count')::integer
     - (v_s_d -> 'orders' ->> 'dispatched_period_count')::integer <> 1 then
    raise exception 'TEST FAILED: dispatched_period_count did not increase by exactly 1';
  end if;

  if (v_s_f -> 'orders' ->> 'dispatched_period_net_revenue')::numeric
     - (v_s_d -> 'orders' ->> 'dispatched_period_net_revenue')::numeric <> 200.00 then
    raise exception 'TEST FAILED: dispatched_period_net_revenue did not increase by 200.00';
  end if;

  if (v_s_f -> 'orders' ->> 'dispatched_period_units')::integer
     - (v_s_d -> 'orders' ->> 'dispatched_period_units')::integer <> 2 then
    raise exception 'TEST FAILED: dispatched_period_units did not increase by 2';
  end if;

  raise notice 'PASS 7: pending / today / period order counts, revenue and units are exact';

  -- Continuous daily trend: exactly 30 rows, one per calendar day, no gaps.
  if jsonb_array_length(v_s_f -> 'orders' -> 'daily_trend') <> 30 then
    raise exception 'TEST FAILED: daily_trend has % rows (expected 30)',
      jsonb_array_length(v_s_f -> 'orders' -> 'daily_trend');
  end if;

  v_prev_day := null;
  v_index := 0;

  for v_entry in
    select value from jsonb_array_elements(v_s_f -> 'orders' -> 'daily_trend')
  loop
    v_day := (v_entry.value ->> 'date')::date;

    if v_index = 0 then
      if v_day <> v_today - 29 then
        raise exception 'TEST FAILED: daily_trend starts on % (expected %)', v_day, v_today - 29;
      end if;
    elsif v_day <> v_prev_day + 1 then
      raise exception 'TEST FAILED: daily_trend has a gap after %', v_prev_day;
    end if;

    v_prev_day := v_day;
    v_index := v_index + 1;
  end loop;

  if v_prev_day <> v_today then
    raise exception 'TEST FAILED: daily_trend ends on % (expected %)', v_prev_day, v_today;
  end if;

  v_found := false;

  for v_entry in
    select value from jsonb_array_elements(v_s_f -> 'orders' -> 'daily_trend')
  loop
    if (v_entry.value ->> 'date')::date = v_today
       and (v_entry.value ->> 'dispatched_orders')::integer >= 1
       and (v_entry.value ->> 'net_revenue')::numeric >= 200.00 then
      v_found := true;
    end if;
  end loop;

  if not v_found then
    raise exception 'TEST FAILED: today''s daily_trend row does not include the dispatch';
  end if;

  if not exists (
    select 1
    from jsonb_array_elements(v_s_f -> 'orders' -> 'by_channel') e
    where e ->> 'channel' = 'in_house'
      and (e ->> 'net_revenue')::numeric >= 200.00
  ) then
    raise exception 'TEST FAILED: by_channel does not report the in_house revenue';
  end if;

  raise notice 'PASS 8: daily_trend is a continuous 30-day series and by_channel is populated';

  -- B2B reorder buckets (Sprint 8 thresholds, house D2C excluded) ----------
  v_s_g := public.get_dashboard_summary(30);

  insert into public.buyers (
    company_name, buyer_type, base_discount_pct, last_order_date, next_reorder_due_date
  )
  values ('Sprint 9 Overdue B2B', 'wholesale_retailer', 0, v_today - 40, v_today - 10)
  returning id into v_overdue;

  insert into public.buyers (
    company_name, buyer_type, base_discount_pct, last_order_date, next_reorder_due_date
  )
  values ('Sprint 9 Due Soon B2B', 'wholesale_retailer', 0, v_today - 25, v_today + 5)
  returning id into v_due_soon;

  -- A house D2C account that would be overdue if it were (wrongly) included.
  select id into v_shopify from public.buyers where house_channel = 'shopify';
  update public.buyers set last_order_date = v_today - 45 where id = v_shopify;

  v_s_h := public.get_dashboard_summary(30);

  if (v_s_h -> 'b2b_and_claims' ->> 'b2b_overdue_count')::integer
     - (v_s_g -> 'b2b_and_claims' ->> 'b2b_overdue_count')::integer <> 1 then
    raise exception 'TEST FAILED: b2b_overdue_count did not increase by exactly 1 (house D2C leakage?)';
  end if;

  if (v_s_h -> 'b2b_and_claims' ->> 'b2b_due_soon_count')::integer
     - (v_s_g -> 'b2b_and_claims' ->> 'b2b_due_soon_count')::integer <> 1 then
    raise exception 'TEST FAILED: b2b_due_soon_count did not increase by exactly 1';
  end if;

  raise notice 'PASS 9: B2B overdue / due-soon buckets match Sprint 8 and exclude house D2C';

  -- Distributor claims (current month + all open months) -------------------
  v_s_g := public.get_dashboard_summary(30);

  if (v_s_g -> 'b2b_and_claims' ->> 'current_claim_month') <> v_month then
    raise exception 'TEST FAILED: current_claim_month is %, expected %',
      v_s_g -> 'b2b_and_claims' ->> 'current_claim_month', v_month;
  end if;

  insert into public.products (sku_code, name, product_type, default_mrp, reorder_point)
  values ('S9-CLAIM-PROD', 'S9 Claim Product', 'single_product', 100, 0)
  returning id into v_p_clm;

  perform public.initialize_opening_stock(
    p_location_id  => v_main,
    p_item_type    => 'product',
    p_item_id      => v_p_clm,
    p_quantity     => 20,
    p_batch_number => 'S9-CLAIM-B1',
    p_expiry_date  => v_today + 180,
    p_batch_mrp    => 100
  );

  insert into public.buyers (company_name, buyer_type, base_discount_pct)
  values ('Sprint 9 Claims Distributor', 'distributor', 20)
  returning id into v_dist;

  select o.order_id into v_clm_order
  from public.create_order_with_items(
    p_channel                    => 'in_house',
    p_buyer_id                   => v_dist,
    p_fulfilled_from_location_id => v_main,
    p_items                      => jsonb_build_array(
      jsonb_build_object(
        'product_id', v_p_clm,
        'billed_quantity', 10,
        'final_discount_pct', 25
      )
    )
  ) o;

  perform public.dispatch_order(p_order_id => v_clm_order);

  v_s_h := public.get_dashboard_summary(30);

  -- gross 1000: actual 25% = 250, dispatch-time base 20% = 200 -> +50.00.
  if (v_s_h -> 'b2b_and_claims' ->> 'pending_claims_count')::integer
     - (v_s_g -> 'b2b_and_claims' ->> 'pending_claims_count')::integer <> 1 then
    raise exception 'TEST FAILED: pending_claims_count did not increase by exactly 1';
  end if;

  if (v_s_h -> 'b2b_and_claims' ->> 'pending_claims_net_variance')::numeric
     - (v_s_g -> 'b2b_and_claims' ->> 'pending_claims_net_variance')::numeric <> 50.00 then
    raise exception 'TEST FAILED: pending_claims_net_variance did not increase by 50.00';
  end if;

  if (v_s_h -> 'b2b_and_claims' ->> 'all_open_claims_count')::integer
     - (v_s_g -> 'b2b_and_claims' ->> 'all_open_claims_count')::integer <> 1 then
    raise exception 'TEST FAILED: all_open_claims_count did not increase by exactly 1';
  end if;

  if (v_s_h -> 'b2b_and_claims' ->> 'all_open_claims_net_variance')::numeric
     - (v_s_g -> 'b2b_and_claims' ->> 'all_open_claims_net_variance')::numeric <> 50.00 then
    raise exception 'TEST FAILED: all_open_claims_net_variance did not increase by 50.00';
  end if;

  raise notice 'PASS 10: pending and all-open distributor claim totals are exact';

  -- Input validation ------------------------------------------------------
  begin
    perform public.get_dashboard_summary(0);

    raise exception 'TEST FAILED: p_days = 0 was accepted' using errcode = '90901';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 11: get_dashboard_summary(0) raises 22023';
  end;

  begin
    perform public.get_dashboard_summary(500);

    raise exception 'TEST FAILED: p_days = 500 was accepted' using errcode = '90902';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 12: get_dashboard_summary(500) raises 22023';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 2 (admin) — global search across all 8 groups + literal SKU match
-- ----------------------------------------------------------------------------
do $$
declare
  v_main      uuid;
  v_today     date := (now() at time zone 'Asia/Kolkata')::date;
  v_literal   uuid;
  v_product   uuid;
  v_packaging uuid;
  v_location  uuid;
  v_supplier  uuid;
  v_buyer     uuid;
  v_p_po      uuid;
  v_po        uuid;
  v_p_order   uuid;
  v_p_grn     uuid;
  v_grn_po    uuid;
  v_grn_item  uuid;
  v_order     uuid;
  v_res       jsonb;
  v_entry     record;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  insert into public.products (sku_code, name, product_type, default_mrp, reorder_point)
  values ('S9-8906(1)', 'S9 Literal Parenthesised SKU', 'single_product', 100, 0)
  returning id into v_literal;

  insert into public.products (sku_code, name, product_type, default_mrp, reorder_point)
  values ('S9-PROD-S9X', 'Sprint Nine S9X Product', 'single_product', 100, 0)
  returning id into v_product;

  insert into public.packaging_materials (
    packaging_code, name, category, unit_of_measure, reorder_point
  )
  values ('S9-PKG-S9X', 'S9X Pump Bottle', 'bottle', 'pcs', 0)
  returning id into v_packaging;

  insert into public.storage_locations (name, location_type, city, is_active)
  values ('S9X Warehouse', 'manufacturer', 'Pune', true)
  returning id into v_location;

  insert into public.suppliers (name, supplier_type, is_active)
  values ('S9X Supplies Pvt Ltd', 'manufacturer', true)
  returning id into v_supplier;

  insert into public.buyers (company_name, buyer_type, base_discount_pct)
  values ('S9X Traders', 'wholesale_retailer', 0)
  returning id into v_buyer;

  insert into public.products (sku_code, name, product_type, default_mrp, reorder_point)
  values ('S9-PO-S9X', 'S9X Purchase Product', 'single_product', 100, 0)
  returning id into v_p_po;

  select o.purchase_order_id into v_po
  from public.create_purchase_order_with_items(
    p_po_type                => 'finished_goods',
    p_supplier_id            => v_supplier,
    p_delivery_location_id   => v_main,
    p_order_date             => v_today,
    p_expected_delivery_date => v_today + 7,
    p_notes                  => 'S9X purchase order fixture',
    p_items                  => jsonb_build_array(
      jsonb_build_object(
        'item_id', v_p_po,
        'ordered_qty', 1,
        'unit_price', 100,
        'gst_pct', 18
      )
    )
  ) o;

  -- A live order matching by customer name.
  insert into public.products (sku_code, name, product_type, default_mrp, reorder_point)
  values ('S9-ORD-S9X', 'S9X Order Product', 'single_product', 100, 0)
  returning id into v_p_order;

  perform public.initialize_opening_stock(
    p_location_id  => v_main,
    p_item_type    => 'product',
    p_item_id      => v_p_order,
    p_quantity     => 10,
    p_batch_number => 'S9-ORD-S9X-B1',
    p_expiry_date  => v_today + 180,
    p_batch_mrp    => 100
  );

  select o.order_id into v_order
  from public.create_order_with_items(
    p_channel                    => 'in_house',
    p_buyer_id                   => v_buyer,
    p_fulfilled_from_location_id => v_main,
    p_customer_name              => 'S9X Customer',
    p_items                      => jsonb_build_array(
      jsonb_build_object('product_id', v_p_order, 'billed_quantity', 1)
    )
  ) o;

  -- A GRN matching by supplier name (submitted through the real Gate 2 RPC).
  insert into public.products (sku_code, name, product_type, default_mrp, reorder_point)
  values ('S9-GRN-S9X', 'S9X GRN Product', 'single_product', 100, 0)
  returning id into v_p_grn;

  select o.purchase_order_id into v_grn_po
  from public.create_purchase_order_with_items(
    p_po_type                => 'finished_goods',
    p_supplier_id            => v_supplier,
    p_delivery_location_id   => v_main,
    p_order_date             => v_today,
    p_expected_delivery_date => v_today + 7,
    p_notes                  => 'S9X GRN purchase order',
    p_items                  => jsonb_build_array(
      jsonb_build_object(
        'item_id', v_p_grn,
        'ordered_qty', 5,
        'unit_price', 100,
        'gst_pct', 18
      )
    )
  ) o;

  perform public.approve_purchase_order(p_po_id => v_grn_po);
  perform public.mark_purchase_order_sent(p_po_id => v_grn_po);

  select id into v_grn_item
  from public.purchase_order_items
  where purchase_order_id = v_grn_po
    and item_id = v_p_grn;

  perform public.submit_grn(
    p_purchase_order_id => v_grn_po,
    p_received_date     => v_today,
    p_items             => jsonb_build_array(
      jsonb_build_object(
        'purchase_order_item_id', v_grn_item,
        'received_qty', 5,
        'batch_number', 'S9-GRN-B1',
        'expiry_date', v_today + 200,
        'batch_mrp', '100.00'
      )
    )
  );

  -- Literal parenthesised SKU matches exactly (no wildcard / escaping bugs).
  v_res := public.global_search('S9-8906(1)', 5);

  if jsonb_array_length(v_res -> 'groups' -> 'products') < 1 then
    raise exception 'TEST FAILED: a literal parenthesised SKU did not match';
  end if;

  if not exists (
    select 1
    from jsonb_array_elements(v_res -> 'groups' -> 'products') e
    where (e ->> 'id')::uuid = v_literal
  ) then
    raise exception 'TEST FAILED: the literal SKU matched a different product';
  end if;

  raise notice 'PASS 13: a literal SKU containing parentheses matches exactly';

  -- All eight groups are searchable for admin.
  v_res := public.global_search('S9X', 10);

  -- `->>` (text) not `->` (jsonb): a bare "S9X" is not valid JSON.
  if (v_res ->> 'query') is distinct from 'S9X' then
    raise exception 'TEST FAILED: global_search did not echo the trimmed query';
  end if;

  if (v_res ->> 'role') is distinct from 'admin' then
    raise exception 'TEST FAILED: global_search reported the wrong role';
  end if;

  if (v_res ->> 'total_count')::integer <> (
    jsonb_array_length(v_res -> 'groups' -> 'products')
    + jsonb_array_length(v_res -> 'groups' -> 'packaging')
    + jsonb_array_length(v_res -> 'groups' -> 'locations')
    + jsonb_array_length(v_res -> 'groups' -> 'suppliers')
    + jsonb_array_length(v_res -> 'groups' -> 'buyers')
    + jsonb_array_length(v_res -> 'groups' -> 'purchase_orders')
    + jsonb_array_length(v_res -> 'groups' -> 'orders')
    + jsonb_array_length(v_res -> 'groups' -> 'grns')
  ) then
    raise exception 'TEST FAILED: total_count does not equal the group lengths';
  end if;

  for v_entry in
    select key, value
    from jsonb_each(v_res -> 'groups')
  loop
    if jsonb_typeof(v_entry.value) <> 'array' then
      raise exception 'TEST FAILED: group % is not an array', v_entry.key;
    end if;

    if jsonb_array_length(v_entry.value) < 1 then
      raise exception 'TEST FAILED: admin matched nothing in group %', v_entry.key;
    end if;
  end loop;

  raise notice 'PASS 14: admin matches fixtures in all 8 search groups';

  -- Invalid inputs.
  begin
    perform public.global_search('   ', 5);

    raise exception 'TEST FAILED: a blank query was accepted' using errcode = '90903';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 15: a blank query raises 22023';
  end;

  begin
    perform public.global_search('S9X', 0);

    raise exception 'TEST FAILED: limit_per_group = 0 was accepted' using errcode = '90904';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 16: limit_per_group = 0 raises 22023';
  end;

  begin
    perform public.global_search('S9X', 25);

    raise exception 'TEST FAILED: limit_per_group = 25 was accepted' using errcode = '90905';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 17: limit_per_group = 25 raises 22023';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 2b (admin) — FEFO allocations expose the exact available_qty
-- ----------------------------------------------------------------------------
do $$
declare
  v_main    uuid;
  v_today   date := (now() at time zone 'Asia/Kolkata')::date;
  v_product uuid;
  v_buyer   uuid;
  v_order   uuid;
  v_fefo    jsonb;
  v_line    record;
  v_alloc   record;
  v_batch   uuid;
  v_product_id uuid;
  v_actual  integer;
  v_seen    integer := 0;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  insert into public.products (sku_code, name, product_type, default_mrp, reorder_point)
  values ('S9-FEFO-PROD', 'S9 FEFO Product', 'single_product', 100, 0)
  returning id into v_product;

  perform public.initialize_opening_stock(
    p_location_id  => v_main,
    p_item_type    => 'product',
    p_item_id      => v_product,
    p_quantity     => 7,
    p_batch_number => 'S9-FEFO-B1',
    p_expiry_date  => v_today + 120,
    p_batch_mrp    => 100
  );

  insert into public.buyers (company_name, buyer_type, base_discount_pct)
  values ('Sprint 9 FEFO Buyer', 'wholesale_retailer', 0)
  returning id into v_buyer;

  select o.order_id into v_order
  from public.create_order_with_items(
    p_channel                    => 'in_house',
    p_buyer_id                   => v_buyer,
    p_fulfilled_from_location_id => v_main,
    p_items                      => jsonb_build_array(
      jsonb_build_object('product_id', v_product, 'billed_quantity', 3)
    )
  ) o;

  v_fefo := public.get_fefo_suggested_batches(p_order_id => v_order);

  if v_fefo is null then
    raise exception 'TEST FAILED: get_fefo_suggested_batches returned null';
  end if;

  for v_line in
    select value from jsonb_array_elements(v_fefo -> 'lines')
  loop
    for v_alloc in
      select value from jsonb_array_elements(v_line.value -> 'product_allocations')
    loop
      if (v_alloc.value ->> 'available_qty') is null then
        raise exception 'TEST FAILED: an allocation is missing available_qty';
      end if;

      if (v_alloc.value ->> 'available_qty')::integer < (v_alloc.value ->> 'quantity')::integer then
        raise exception 'TEST FAILED: available_qty is smaller than the picked quantity';
      end if;

      v_batch := (v_alloc.value ->> 'batch_id')::uuid;
      v_product_id := (v_alloc.value ->> 'product_id')::uuid;

      select coalesce(sum(sb.available), 0)::integer
      into v_actual
      from public.stock_balances sb
      where sb.item_type = 'product'
        and sb.item_id = v_product_id
        and sb.batch_id = v_batch
        and sb.location_id = v_main;

      if (v_alloc.value ->> 'available_qty')::integer <> v_actual then
        raise exception 'TEST FAILED: available_qty % does not match stock_balances.available %',
          (v_alloc.value ->> 'available_qty')::integer, v_actual;
      end if;

      v_seen := v_seen + 1;
    end loop;
  end loop;

  if v_seen = 0 then
    raise exception 'TEST FAILED: no FEFO allocations were returned';
  end if;

  raise notice 'PASS 18: every FEFO allocation carries the exact pre-deduction available_qty';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 3 (editor) — full read access to both RPCs
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000009f2',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000009f2', true);

set local role authenticated;

do $$
declare
  v_summary jsonb;
  v_res     jsonb;
  v_entry   record;
begin
  if public.get_my_role() is distinct from 'editor' then
    raise exception 'TEST SETUP FAILED: expected an editor session';
  end if;

  v_summary := public.get_dashboard_summary(30);

  if (v_summary ->> 'role') is distinct from 'editor' then
    raise exception 'TEST FAILED: the dashboard did not report the editor role';
  end if;

  if jsonb_typeof(v_summary -> 'inventory') <> 'object' then
    raise exception 'TEST FAILED: editor did not receive the inventory block';
  end if;

  if (v_summary -> 'procurement') = 'null'::jsonb
     or (v_summary -> 'orders') = 'null'::jsonb
     or (v_summary -> 'b2b_and_claims') = 'null'::jsonb
  then
    raise exception 'TEST FAILED: editor did not receive the staff-only blocks';
  end if;

  if jsonb_array_length(v_summary -> 'orders' -> 'daily_trend') <> 30 then
    raise exception 'TEST FAILED: editor daily_trend is not 30 rows';
  end if;

  v_res := public.global_search('S9X', 10);

  for v_entry in select key, value from jsonb_each(v_res -> 'groups') loop
    if jsonb_array_length(v_entry.value) < 1 then
      raise exception 'TEST FAILED: editor matched nothing in group %', v_entry.key;
    end if;
  end loop;

  raise notice 'PASS 19: editor receives every dashboard block and all 8 search groups';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 4 (viewer) — inventory only; staff-only blocks are JSON null
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000009f3',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000009f3', true);

set local role authenticated;

do $$
declare
  v_summary jsonb;
  v_res     jsonb;
  v_group   text;
begin
  if public.get_my_role() is distinct from 'viewer' then
    raise exception 'TEST SETUP FAILED: expected a viewer session';
  end if;

  v_summary := public.get_dashboard_summary(30);

  if (v_summary ->> 'role') is distinct from 'viewer' then
    raise exception 'TEST FAILED: the dashboard did not report the viewer role';
  end if;

  if jsonb_typeof(v_summary -> 'inventory') <> 'object' then
    raise exception 'TEST FAILED: viewer did not receive the inventory block';
  end if;

  if (v_summary -> 'inventory' ->> 'low_stock_products_count') is null then
    raise exception 'TEST FAILED: viewer inventory block is missing its KPI keys';
  end if;

  if (v_summary -> 'inventory' -> 'expiring_batches') is null then
    raise exception 'TEST FAILED: viewer inventory block is missing expiring_batches';
  end if;

  if (v_summary -> 'procurement') is distinct from 'null'::jsonb then
    raise exception 'TEST FAILED: viewer received the procurement block';
  end if;

  if (v_summary -> 'orders') is distinct from 'null'::jsonb then
    raise exception 'TEST FAILED: viewer received the orders block';
  end if;

  if (v_summary -> 'b2b_and_claims') is distinct from 'null'::jsonb then
    raise exception 'TEST FAILED: viewer received the b2b_and_claims block';
  end if;

  raise notice 'PASS 20: viewer receives inventory only (staff blocks are JSON null)';

  v_res := public.global_search('S9X', 10);

  foreach v_group in array array['products', 'packaging', 'locations'] loop
    if jsonb_array_length(v_res -> 'groups' -> v_group) < 1 then
      raise exception 'TEST FAILED: viewer matched nothing in %', v_group;
    end if;
  end loop;

  foreach v_group in array array[
    'suppliers', 'buyers', 'purchase_orders', 'orders', 'grns'
  ] loop
    if jsonb_array_length(v_res -> 'groups' -> v_group) <> 0 then
      raise exception 'TEST FAILED: viewer received % search hits in %',
        jsonb_array_length(v_res -> 'groups' -> v_group), v_group;
    end if;
  end loop;

  raise notice 'PASS 21: viewer searches products/packaging/locations only';

  -- Viewer cannot preview dispatch (defence in depth on the enhanced FEFO RPC).
  begin
    perform public.get_fefo_suggested_batches(
      p_order_id => (
        select id from public.orders order by id limit 1
      )
    );

    raise exception 'TEST FAILED: viewer called get_fefo_suggested_batches' using errcode = '90906';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 22: viewer cannot call get_fefo_suggested_batches (42501)';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 5 (inactive user) — no role, both RPCs reject with 42501
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000009f4',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000009f4', true);

set local role authenticated;

do $$
begin
  if public.get_my_role() is not null then
    raise exception 'TEST FAILED: an inactive user resolved a role';
  end if;

  begin
    perform public.get_dashboard_summary(30);

    raise exception 'TEST FAILED: an inactive user read the dashboard' using errcode = '90907';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 23: inactive user is rejected by get_dashboard_summary (42501)';
  end;

  begin
    perform public.global_search('S9X', 5);

    raise exception 'TEST FAILED: an inactive user ran global_search' using errcode = '90908';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 24: inactive user is rejected by global_search (42501)';
  end;
end
$$;

reset role;

rollback;
