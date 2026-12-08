-- ============================================================================
-- supabase/tests/sprint8_verify.sql
-- Sprint 8 acceptance checks — distributor monthly claims (with opposing
-- variances netting to zero), the stable house D2C channel binding, the Sprint
-- 7 forward fixes and the admin-only settlement gate.
--
-- TARGET: anita-aromatics-testing ONLY.
-- HOW TO RUN: run 0001 -> 0018 first, then execute this whole file in the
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
    '00000000-0000-4000-8000-0000000008f1',
    'sprint8.admin@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 8 Admin')
  ),
  (
    '00000000-0000-4000-8000-0000000008f2',
    'sprint8.editor@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 8 Editor')
  ),
  (
    '00000000-0000-4000-8000-0000000008f3',
    'sprint8.viewer@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 8 Viewer')
  ),
  (
    '00000000-0000-4000-8000-0000000008f4',
    'sprint8.inactive@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 8 Inactive')
  );

update public.users set role = 'admin'   where id = '00000000-0000-4000-8000-0000000008f1';
update public.users set role = 'editor'  where id = '00000000-0000-4000-8000-0000000008f2';
update public.users set role = 'viewer'  where id = '00000000-0000-4000-8000-0000000008f3';
update public.users
set role = 'admin', is_active = false
where id = '00000000-0000-4000-8000-0000000008f4';

-- ----------------------------------------------------------------------------
-- Phase 1 — admin: house D2C binding + fixtures
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000008f1',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000008f1', true);

set local role authenticated;

do $$
declare
  v_main      uuid;
  v_p1        uuid;
  v_p2        uuid;
  v_dist      uuid;
  v_wholesale uuid;
  v_salon     uuid;
  v_shopify   uuid;
  v_amazon    uuid;
  v_flipkart  uuid;
  v_house     integer;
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

  -- House D2C accounts bound by migration 0017.
  select count(distinct house_channel) into v_house
  from public.buyers
  where buyer_type = 'd2c'
    and house_channel is not null;

  if v_house <> 3 then
    raise exception 'TEST FAILED: expected 3 bound house D2C channels, found %', v_house;
  end if;

  select id into v_shopify  from public.buyers where house_channel = 'shopify';
  select id into v_amazon   from public.buyers where house_channel = 'amazon';
  select id into v_flipkart from public.buyers where house_channel = 'flipkart';

  if v_shopify is null or v_amazon is null or v_flipkart is null then
    raise exception 'TEST FAILED: a house D2C channel is not bound to a buyer';
  end if;

  raise notice 'PASS 1: shopify / amazon / flipkart house D2C buyers are uniquely bound';

  begin
    delete from public.buyers where id = v_shopify;

    raise exception 'TEST FAILED: a house D2C buyer was deleted' using errcode = '90801';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 2: deleting a house D2C buyer is blocked (42501)';
  end;

  begin
    update public.buyers set house_channel = 'amazon' where id = v_shopify;

    raise exception 'TEST FAILED: a house channel binding was changed' using errcode = '90802';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 3: changing a house channel binding is blocked (22023)';
  end;

  begin
    update public.buyers set buyer_type = 'wholesale_retailer' where id = v_shopify;

    raise exception 'TEST FAILED: a house D2C buyer changed type' using errcode = '90803';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 4: changing a house D2C buyer type is blocked (22023)';
  end;

  begin
    update public.buyers set house_channel = null where id = v_amazon;

    raise exception 'TEST FAILED: a house channel binding was cleared' using errcode = '90804';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 5: clearing a house channel binding is blocked (22023)';
  end;

  -- Fixtures ----------------------------------------------------------------
  insert into public.products (sku_code, name, product_type, default_mrp)
  values ('S8-P1', 'S8 Distributor Product', 'single_product', 300)
  returning id into v_p1;

  insert into public.products (sku_code, name, product_type, default_mrp)
  values ('S8-P2', 'S8 Isolation Product', 'single_product', 100)
  returning id into v_p2;

  perform public.initialize_opening_stock(
    p_location_id  => v_main,
    p_item_type    => 'product',
    p_item_id      => v_p1,
    p_quantity     => 40,
    p_batch_number => 'S8-P1-B1',
    p_expiry_date  => current_date + 180,
    p_batch_mrp    => 300
  );

  perform public.initialize_opening_stock(
    p_location_id  => v_main,
    p_item_type    => 'product',
    p_item_id      => v_p2,
    p_quantity     => 100,
    p_batch_number => 'S8-P2-B1',
    p_expiry_date  => current_date + 180,
    p_batch_mrp    => 100
  );

  insert into public.buyers (company_name, buyer_type, base_discount_pct)
  values ('S8 Distributor', 'distributor', 20)
  returning id into v_dist;

  insert into public.buyers (company_name, buyer_type, base_discount_pct)
  values ('S8 Wholesale Retailer', 'wholesale_retailer', 10)
  returning id into v_wholesale;

  insert into public.buyers (company_name, buyer_type, base_discount_pct)
  values ('S8 Salon', 'salon', 10)
  returning id into v_salon;

  if v_dist is null then
    raise exception 'TEST SETUP FAILED: distributor fixture was not created';
  end if;

  insert into public.offers (
    title, offer_type, applicable_product_id, applicable_buyer_type,
    buy_quantity, get_free_quantity, extra_discount_pct, is_active
  )
  values (
    'S8 Buy 2 Get 1', 'buy_x_get_y', v_p1, 'distributor', 2, 1, 0, true
  );

  insert into public.offers (
    title, offer_type, applicable_product_id, applicable_buyer_type,
    buy_quantity, get_free_quantity, extra_discount_pct, is_active
  )
  values (
    'S8 Extra 5%', 'extra_discount', v_p1, 'distributor', null, 0, 5, true
  );

  raise notice 'PASS 6: Sprint 8 fixtures created (products, stock, buyers, offers)';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 2 — Sprint 7 regression: omitted offer benefits are derived on booking
-- ----------------------------------------------------------------------------
do $$
declare
  v_main      uuid;
  v_p1        uuid;
  v_dist      uuid;
  v_bxgy      uuid;
  v_extra     uuid;
  v_order     uuid;
  v_free      integer;
  v_extra_pct numeric(5, 2);
  v_final     numeric(5, 2);
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select id into v_p1 from public.products where sku_code = 'S8-P1';
  select id into v_dist from public.buyers where company_name = 'S8 Distributor';
  select id into v_bxgy from public.offers where title = 'S8 Buy 2 Get 1';
  select id into v_extra from public.offers where title = 'S8 Extra 5%';

  -- Omitted free_quantity + buy-x-get-y offer -> floor(6 / 2) * 1 = 3 free.
  select o.order_id into v_order
  from public.create_order_with_items(
    p_channel                     => 'in_house',
    p_buyer_id                    => v_dist,
    p_fulfilled_from_location_id  => v_main,
    p_items                       => jsonb_build_array(
      jsonb_build_object(
        'product_id', v_p1,
        'billed_quantity', 6,
        'applied_offer_id', v_bxgy
      )
    )
  ) o;

  select free_quantity, extra_discount_pct, final_discount_pct
  into v_free, v_extra_pct, v_final
  from public.order_items
  where order_id = v_order;

  if v_free <> 3 then
    raise exception 'TEST FAILED: an omitted free_quantity booked % free units, expected 3', v_free;
  end if;

  -- Explicit 0 stays an intentional override.
  select o.order_id into v_order
  from public.create_order_with_items(
    p_channel                     => 'in_house',
    p_buyer_id                    => v_dist,
    p_fulfilled_from_location_id  => v_main,
    p_items                       => jsonb_build_array(
      jsonb_build_object(
        'product_id', v_p1,
        'billed_quantity', 6,
        'free_quantity', 0,
        'applied_offer_id', v_bxgy
      )
    )
  ) o;

  select free_quantity into v_free
  from public.order_items
  where order_id = v_order;

  if v_free <> 0 then
    raise exception 'TEST FAILED: explicit free_quantity 0 was overridden to %', v_free;
  end if;

  raise notice 'PASS 7: omitted free_quantity is derived, explicit 0 is preserved';

  -- Omitted extra_discount_pct + extra-discount offer -> base 20 + 5 = 25.
  select o.order_id into v_order
  from public.create_order_with_items(
    p_channel                     => 'in_house',
    p_buyer_id                    => v_dist,
    p_fulfilled_from_location_id  => v_main,
    p_items                       => jsonb_build_array(
      jsonb_build_object(
        'product_id', v_p1,
        'billed_quantity', 4,
        'applied_offer_id', v_extra
      )
    )
  ) o;

  select extra_discount_pct, final_discount_pct
  into v_extra_pct, v_final
  from public.order_items
  where order_id = v_order;

  if v_extra_pct <> 5 or v_final <> 25 then
    raise exception 'TEST FAILED: an omitted extra_discount_pct booked % / %, expected 5 / 25',
      v_extra_pct, v_final;
  end if;

  -- Explicit 0 stays an intentional override -> base 20 only.
  select o.order_id into v_order
  from public.create_order_with_items(
    p_channel                     => 'in_house',
    p_buyer_id                    => v_dist,
    p_fulfilled_from_location_id  => v_main,
    p_items                       => jsonb_build_array(
      jsonb_build_object(
        'product_id', v_p1,
        'billed_quantity', 4,
        'extra_discount_pct', 0,
        'applied_offer_id', v_extra
      )
    )
  ) o;

  select extra_discount_pct, final_discount_pct
  into v_extra_pct, v_final
  from public.order_items
  where order_id = v_order;

  if v_extra_pct <> 0 or v_final <> 20 then
    raise exception 'TEST FAILED: explicit extra_discount_pct 0 booked % / %, expected 0 / 20',
      v_extra_pct, v_final;
  end if;

  raise notice 'PASS 8: omitted extra_discount_pct is derived, explicit 0 is preserved';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 2b — oversized derived free quantity fails cleanly (no int overflow)
-- ----------------------------------------------------------------------------
do $$
declare
  v_main  uuid;
  v_p1    uuid;
  v_dist  uuid;
  v_offer uuid;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select id into v_p1 from public.products where sku_code = 'S8-P1';
  select id into v_dist from public.buyers where company_name = 'S8 Distributor';

  -- billed 1,000,000 * 10,000 free units per unit would overflow int4 if the
  -- derivation were not computed in bigint and capped before narrowing.
  insert into public.offers (
    title, offer_type, applicable_product_id, applicable_buyer_type,
    buy_quantity, get_free_quantity, extra_discount_pct, is_active
  )
  values (
    'S8 Huge Free', 'buy_x_get_y', v_p1, 'distributor', 1, 10000, 0, true
  )
  returning id into v_offer;

  begin
    perform public.create_order_with_items(
      p_channel                     => 'in_house',
      p_buyer_id                    => v_dist,
      p_fulfilled_from_location_id  => v_main,
      p_items                       => jsonb_build_array(
        jsonb_build_object(
          'product_id', v_p1,
          'billed_quantity', 1000000,
          'applied_offer_id', v_offer
        )
      )
    );

    raise exception 'TEST FAILED: an oversized derived free_quantity was accepted'
      using errcode = '90860';
  exception
    when sqlstate '22023' then
      if position('free_quantity is too large' in sqlerrm) = 0 then
        raise exception 'TEST FAILED: unexpected 22023 message: %', sqlerrm;
      end if;

      raise notice 'PASS 8b: oversized derived free_quantity is rejected with 22023, not an integer overflow';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 3 — opposing variances net to zero on dispatch
-- ----------------------------------------------------------------------------
do $$
declare
  v_main      uuid;
  v_p1        uuid;
  v_dist      uuid;
  v_month     date := date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date;
  v_order_up  uuid;
  v_order_dn  uuid;
  v_gross_up  numeric(14, 2);
  v_gross_dn  numeric(14, 2);
  v_claims    integer;
  v_pending   integer;
  v_sum       numeric(14, 2);
  v_pos       numeric(14, 2);
  v_neg       numeric(14, 2);
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select id into v_p1 from public.products where sku_code = 'S8-P1';
  select id into v_dist from public.buyers where company_name = 'S8 Distributor';

  -- Order 1: +5% promotional discount on top of the 20% base.
  select o.order_id into v_order_up
  from public.create_order_with_items(
    p_channel                     => 'in_house',
    p_buyer_id                    => v_dist,
    p_fulfilled_from_location_id  => v_main,
    p_items                       => jsonb_build_array(
      jsonb_build_object(
        'product_id', v_p1,
        'billed_quantity', 10,
        'final_discount_pct', 25
      )
    )
  ) o;

  -- Order 2: -5% adjustment below the 20% base.
  select o.order_id into v_order_dn
  from public.create_order_with_items(
    p_channel                     => 'in_house',
    p_buyer_id                    => v_dist,
    p_fulfilled_from_location_id  => v_main,
    p_items                       => jsonb_build_array(
      jsonb_build_object(
        'product_id', v_p1,
        'billed_quantity', 10,
        'final_discount_pct', 15
      )
    )
  ) o;

  perform public.dispatch_order(p_order_id => v_order_up);
  perform public.dispatch_order(p_order_id => v_order_dn);

  select gross_amount into v_gross_up from public.orders where id = v_order_up;
  select gross_amount into v_gross_dn from public.orders where id = v_order_dn;

  if v_gross_up <> v_gross_dn or v_gross_up <> 3000.00 then
    raise exception 'TEST FAILED: expected identical 3000.00 gross amounts, got % and %',
      v_gross_up, v_gross_dn;
  end if;

  select count(*), count(*) filter (where status = 'pending')
  into v_claims, v_pending
  from public.distributor_claims
  where buyer_id = v_dist
    and claim_month = v_month;

  if v_claims <> 2 or v_pending <> 2 then
    raise exception 'TEST FAILED: expected 2 pending distributor claims, found % / % pending',
      v_claims, v_pending;
  end if;

  select sum(rupee_variance), max(rupee_variance), min(rupee_variance)
  into v_sum, v_pos, v_neg
  from public.distributor_claims
  where buyer_id = v_dist
    and claim_month = v_month;

  if v_pos <> 150.00 or v_neg <> -150.00 then
    raise exception 'TEST FAILED: expected +150.00 / -150.00 variances, got % / %', v_pos, v_neg;
  end if;

  if v_sum <> 0.00 then
    raise exception 'TEST FAILED: opposing variances did not net to 0.00 (sum %)', v_sum;
  end if;

  raise notice 'PASS 9: opposing distributor variances net to exactly 0.00 in one month';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 4 — B2B / D2C isolation: only distributors create claims
-- ----------------------------------------------------------------------------
do $$
declare
  v_main      uuid;
  v_p2        uuid;
  v_wholesale uuid;
  v_salon     uuid;
  v_shopify   uuid;
  v_amazon    uuid;
  v_flipkart  uuid;
  v_order     uuid;
  v_claims    integer;
  v_d2c_due   integer;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select id into v_p2 from public.products where sku_code = 'S8-P2';
  select id into v_wholesale from public.buyers where company_name = 'S8 Wholesale Retailer';
  select id into v_salon from public.buyers where company_name = 'S8 Salon';
  select id into v_shopify from public.buyers where house_channel = 'shopify';
  select id into v_amazon from public.buyers where house_channel = 'amazon';
  select id into v_flipkart from public.buyers where house_channel = 'flipkart';

  -- Wholesale retailer: base 10, booked at 20%.
  select o.order_id into v_order
  from public.create_order_with_items(
    p_channel                     => 'in_house',
    p_buyer_id                    => v_wholesale,
    p_fulfilled_from_location_id  => v_main,
    p_items                       => jsonb_build_array(
      jsonb_build_object(
        'product_id', v_p2,
        'billed_quantity', 1,
        'final_discount_pct', 20
      )
    )
  ) o;
  perform public.dispatch_order(p_order_id => v_order);

  -- Salon: base 10, booked at 20%.
  select o.order_id into v_order
  from public.create_order_with_items(
    p_channel                     => 'in_house',
    p_buyer_id                    => v_salon,
    p_fulfilled_from_location_id  => v_main,
    p_items                       => jsonb_build_array(
      jsonb_build_object(
        'product_id', v_p2,
        'billed_quantity', 1,
        'final_discount_pct', 20
      )
    )
  ) o;
  perform public.dispatch_order(p_order_id => v_order);

  -- The three house D2C marketplace accounts (base 0, booked at 10%).
  select o.order_id into v_order
  from public.create_order_with_items(
    p_channel                     => 'shopify',
    p_buyer_id                    => v_shopify,
    p_fulfilled_from_location_id  => v_main,
    p_external_order_id           => 'S8-SHOP-1',
    p_items                       => jsonb_build_array(
      jsonb_build_object('product_id', v_p2, 'billed_quantity', 1, 'final_discount_pct', 10)
    )
  ) o;
  perform public.dispatch_order(p_order_id => v_order);

  select o.order_id into v_order
  from public.create_order_with_items(
    p_channel                     => 'amazon',
    p_buyer_id                    => v_amazon,
    p_fulfilled_from_location_id  => v_main,
    p_external_order_id           => 'S8-AMZ-1',
    p_items                       => jsonb_build_array(
      jsonb_build_object('product_id', v_p2, 'billed_quantity', 1, 'final_discount_pct', 10)
    )
  ) o;
  perform public.dispatch_order(p_order_id => v_order);

  select o.order_id into v_order
  from public.create_order_with_items(
    p_channel                     => 'flipkart',
    p_buyer_id                    => v_flipkart,
    p_fulfilled_from_location_id  => v_main,
    p_external_order_id           => 'S8-FLP-1',
    p_items                       => jsonb_build_array(
      jsonb_build_object('product_id', v_p2, 'billed_quantity', 1, 'final_discount_pct', 10)
    )
  ) o;
  perform public.dispatch_order(p_order_id => v_order);

  select count(*) into v_claims
  from public.distributor_claims
  where buyer_id in (v_wholesale, v_salon, v_shopify, v_amazon, v_flipkart);

  if v_claims <> 0 then
    raise exception 'TEST FAILED: % claims were created for non-distributor buyers', v_claims;
  end if;

  select count(*) into v_d2c_due
  from public.buyers
  where house_channel in ('shopify', 'amazon', 'flipkart')
    and next_reorder_due_date is not null;

  if v_d2c_due <> 0 then
    raise exception 'TEST FAILED: % house D2C accounts received a reorder due date', v_d2c_due;
  end if;

  raise notice 'PASS 10: wholesale / salon / d2c dispatches create zero claims and no D2C reorder due date';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 4b — claims use the distributor's base discount at dispatch time
-- ----------------------------------------------------------------------------
do $$
declare
  v_main   uuid;
  v_p1     uuid;
  v_dist   uuid;
  v_order  uuid;
  v_month  date := date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date;
  v_claim  public.distributor_claims;
begin
  select id into v_main
  from public.storage_locations
  where location_type = 'main_office' and name = 'Main Office'
  limit 1;

  select id into v_p1 from public.products where sku_code = 'S8-P1';

  insert into public.buyers (company_name, buyer_type, base_discount_pct)
  values ('S8 Terms Distributor', 'distributor', 20)
  returning id into v_dist;

  -- Booked while the distributor's base discount is 20%.
  select o.order_id into v_order
  from public.create_order_with_items(
    p_channel                     => 'in_house',
    p_buyer_id                    => v_dist,
    p_fulfilled_from_location_id  => v_main,
    p_items                       => jsonb_build_array(
      jsonb_build_object(
        'product_id', v_p1,
        'billed_quantity', 10,
        'final_discount_pct', 25
      )
    )
  ) o;

  -- Terms change between booking and dispatch: 20% -> 10%.
  update public.buyers set base_discount_pct = 10 where id = v_dist;

  perform public.dispatch_order(p_order_id => v_order);

  select * into v_claim
  from public.distributor_claims
  where buyer_id = v_dist
    and claim_month = v_month
  order by id
  limit 1;

  if v_claim.id is null then
    raise exception 'TEST FAILED: no claim was created for the terms-change order';
  end if;

  if v_claim.base_discount_pct <> 10 then
    raise exception 'TEST FAILED: claim snapshotted base % instead of the dispatch-time 10',
      v_claim.base_discount_pct;
  end if;

  -- gross 3000, actual 25% = 750, dispatch-time base 10% = 300 -> +450.
  if v_claim.base_discount_amount <> 300.00
     or v_claim.rupee_variance <> 450.00
     or v_claim.variance_pct <> 15.00
  then
    raise exception 'TEST FAILED: dispatch-time base discount not applied (base %, variance %, pct %)',
      v_claim.base_discount_amount, v_claim.rupee_variance, v_claim.variance_pct;
  end if;

  raise notice 'PASS 10b: claims use the distributor base discount at dispatch, not at booking';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 5a — editor: read-only on claims, cannot settle
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000008f2',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000008f2', true);

set local role authenticated;

do $$
declare
  v_dist  uuid;
  v_month date := date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date;
  v_rows  integer;
begin
  if public.get_my_role() is distinct from 'editor' then
    raise exception 'TEST SETUP FAILED: expected an editor session';
  end if;

  select id into v_dist from public.buyers where company_name = 'S8 Distributor';

  select count(*) into v_rows from public.distributor_claims;
  if v_rows < 2 then
    raise exception 'TEST FAILED: editor sees % distributor claims', v_rows;
  end if;

  begin
    perform public.settle_distributor_claim(v_dist, v_month, 'UPI-EDITOR');

    raise exception 'TEST FAILED: editor settled distributor claims' using errcode = '90810';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 11: editor can read claims but cannot settle them (42501)';
  end;

  begin
    update public.distributor_claims set payment_reference = 'HACK' where buyer_id = v_dist;

    raise exception 'TEST FAILED: editor updated a distributor claim' using errcode = '90811';
  exception
    when sqlstate '42501' then
      null;
  end;

  raise notice 'PASS 12: editor cannot update distributor_claims directly (42501)';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 5b — viewer: no access to either table and no settlement
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000008f3',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000008f3', true);

set local role authenticated;

do $$
declare
  v_dist   uuid;
  v_month  date := date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date;
  v_claims integer;
  v_settle integer;
begin
  if public.get_my_role() is distinct from 'viewer' then
    raise exception 'TEST SETUP FAILED: expected a viewer session';
  end if;

  select id into v_dist from public.buyers where company_name = 'S8 Distributor';

  select count(*) into v_claims from public.distributor_claims;
  select count(*) into v_settle from public.distributor_claim_settlements;

  if v_claims <> 0 then
    raise exception 'TEST FAILED: viewer sees % distributor claims', v_claims;
  end if;

  if v_settle <> 0 then
    raise exception 'TEST FAILED: viewer sees % distributor settlements', v_settle;
  end if;

  begin
    perform public.settle_distributor_claim(v_dist, v_month, 'UPI-VIEWER');

    raise exception 'TEST FAILED: viewer settled distributor claims' using errcode = '90820';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 13: viewer sees 0 claims / 0 settlements and cannot settle (42501)';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 5c — inactive user: no role, no settlement
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000008f4',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000008f4', true);

set local role authenticated;

do $$
declare
  v_dist  uuid;
  v_month date := date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date;
begin
  if public.get_my_role() is not null then
    raise exception 'TEST FAILED: inactive user resolved a role';
  end if;

  select id into v_dist from public.buyers where company_name = 'S8 Distributor';

  begin
    perform public.settle_distributor_claim(v_dist, v_month, 'UPI-INACTIVE');

    raise exception 'TEST FAILED: inactive user settled distributor claims' using errcode = '90830';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 14: inactive user cannot settle distributor claims (42501)';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 5d — admin: validation, settlement, append-only guards
-- ----------------------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000008f1',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000008f1', true);

set local role authenticated;

do $$
declare
  v_dist            uuid;
  v_month           date := date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date;
  v_result          record;
  v_claim           public.distributor_claims;
  v_settle_row      public.distributor_claim_settlements;
  v_settled         integer;
  v_pending         integer;
  v_settlement_cnt  integer;
begin
  if public.get_my_role() is distinct from 'admin' then
    raise exception 'TEST SETUP FAILED: expected an admin session';
  end if;

  select id into v_dist from public.buyers where company_name = 'S8 Distributor';

  -- Blank payment reference is rejected before anything is written.
  begin
    perform public.settle_distributor_claim(v_dist, v_month, '   ');

    raise exception 'TEST FAILED: a blank payment reference settled claims' using errcode = '90840';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 15: a blank payment reference is rejected (22023)';
  end;

  -- Settlement numbering is owner-only: API roles can neither mint a number nor
  -- advance the shared sequence directly.
  begin
    perform public.generate_claim_settlement_number();

    raise exception 'TEST FAILED: authenticated minted a settlement number'
      using errcode = '90842';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 15b: authenticated cannot call generate_claim_settlement_number() (42501)';
  end;

  -- Real settlement of the month.
  select * into v_result
  from public.settle_distributor_claim(
    p_buyer_id          => v_dist,
    p_claim_month       => v_month,
    p_payment_reference => 'UPI-S8-SETTLE-1',
    p_notes             => 'Sprint 8 net-to-zero settlement'
  );

  if v_result.settlement_id is null then
    raise exception 'TEST FAILED: settlement returned no row';
  end if;

  if v_result.settled_claim_count <> 2 then
    raise exception 'TEST FAILED: settlement covered % claims, expected 2',
      v_result.settled_claim_count;
  end if;

  if v_result.net_variance_amount <> 0.00 then
    raise exception 'TEST FAILED: settlement net variance was %, expected 0.00',
      v_result.net_variance_amount;
  end if;

  if v_result.settlement_number !~ ('^CLM-[0-9]{4}-[0-9]{4,}$') then
    raise exception 'TEST FAILED: unexpected settlement number %', v_result.settlement_number;
  end if;

  select count(*) filter (where status = 'settled'), count(*) filter (where status = 'pending')
  into v_settled, v_pending
  from public.distributor_claims
  where buyer_id = v_dist
    and claim_month = v_month;

  if v_settled <> 2 or v_pending <> 0 then
    raise exception 'TEST FAILED: expected 2 settled / 0 pending claims, found % / %',
      v_settled, v_pending;
  end if;

  select count(*) into v_settlement_cnt
  from public.distributor_claim_settlements
  where buyer_id = v_dist
    and claim_month = v_month
    and settlement_number = v_result.settlement_number;

  if v_settlement_cnt <> 1 then
    raise exception 'TEST FAILED: the settlement header was not recorded exactly once';
  end if;

  raise notice 'PASS 16: admin settlement nets 2 claims to 0.00 and issues %',
    v_result.settlement_number;

  -- A second settlement for the same month finds no pending claims.
  begin
    perform public.settle_distributor_claim(v_dist, v_month, 'UPI-S8-SETTLE-2');

    raise exception 'TEST FAILED: the same month was settled twice' using errcode = '90841';
  exception
    when sqlstate '22023' then
      raise notice 'PASS 17: a second settlement for the same month is rejected (22023)';
  end;

  select * into v_claim
  from public.distributor_claims
  where buyer_id = v_dist
    and claim_month = v_month
  order by id
  limit 1;

  select * into v_settle_row
  from public.distributor_claim_settlements
  where id = v_result.settlement_id;

  -- Direct writes are impossible for every API role.
  begin
    insert into public.distributor_claims (
      buyer_id, order_id, order_item_id, claim_month, order_date, dispatched_at,
      billed_quantity, unit_mrp, line_gross, base_discount_pct, final_discount_pct,
      variance_pct, base_discount_amount, actual_discount_amount, rupee_variance
    )
    values (
      v_claim.buyer_id, v_claim.order_id, gen_random_uuid(), v_claim.claim_month,
      v_claim.order_date, v_claim.dispatched_at, 1, 100, 100, 0, 10, 10, 0, 10, 10
    );

    raise exception 'TEST FAILED: direct claim insert succeeded' using errcode = '90850';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    update public.distributor_claims set status = 'pending' where id = v_claim.id;

    raise exception 'TEST FAILED: direct claim update succeeded' using errcode = '90851';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    delete from public.distributor_claims where id = v_claim.id;

    raise exception 'TEST FAILED: direct claim delete succeeded' using errcode = '90852';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    insert into public.distributor_claim_settlements (
      buyer_id, claim_month, claim_count, net_variance_amount,
      payment_reference, settled_by
    )
    values (
      v_settle_row.buyer_id, v_settle_row.claim_month, 1, 0,
      'DIRECT-INSERT', v_settle_row.settled_by
    );

    raise exception 'TEST FAILED: direct settlement insert succeeded' using errcode = '90853';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    update public.distributor_claim_settlements
    set notes = 'changed'
    where id = v_settle_row.id;

    raise exception 'TEST FAILED: direct settlement update succeeded' using errcode = '90854';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    delete from public.distributor_claim_settlements where id = v_settle_row.id;

    raise exception 'TEST FAILED: direct settlement delete succeeded' using errcode = '90855';
  exception
    when sqlstate '42501' then
      null;
  end;

  begin
    update public.distributor_claims
    set rupee_variance = 1
    where id = v_claim.id;

    raise exception 'TEST FAILED: a settled claim was modified' using errcode = '90856';
  exception
    when sqlstate '42501' then
      null;
  end;

  raise notice 'PASS 18: direct INSERT / UPDATE / DELETE on both Sprint 8 tables fails (42501)';
end
$$;

reset role;

rollback;
