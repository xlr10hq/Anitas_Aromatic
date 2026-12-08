-- ============================================================================
-- 0018_sprint8_rls_and_claims_rpcs.sql
-- Sprint 8 (Backend) — Distributor claims RLS, Sprint 7 forward fixes for
-- create_order_with_items() / dispatch_order(), the distributor claim hook and
-- settle_distributor_claim().
--
-- TARGET: anita-aromatics-testing ONLY. Never run against production.
-- HOW TO RUN: run 0017 first, then paste this file into the SQL Editor.
--
-- Access model:
--   admin  : SELECT on distributor_claims / distributor_claim_settlements and
--            EXECUTE on settle_distributor_claim()
--   editor : SELECT only (cannot settle)
--   viewer : no access at all (Overall Inventory only)
--
-- There is NO direct INSERT/UPDATE/DELETE grant on either Sprint 8 table for
-- any API role: claims are written by dispatch_order() and settled by
-- settle_distributor_claim().
--
-- Forward fixes (Sprint 7 CodeRabbit majors):
--   * create_order_with_items() now derives an omitted / null free_quantity and
--     extra_discount_pct from the applied offer, so booking matches
--     previewOrderPricing(); explicit 0 overrides are still honoured.
--   * dispatch_order() snapshots each line's locked packing mode and locks the
--     products FOR SHARE, so a kit_packing_mode change cannot race dispatch.
--   * dispatch_order() locks every auto-FEFO batch FOR SHARE in id order and
--     revalidates product + expiry before any stock is posted.
--   * dispatch_order() writes pending distributor_claims for distributor
--     buyers only (never wholesale_retailer / salon / d2c).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. RLS & privileges for the Sprint 8 tables
-- ----------------------------------------------------------------------------
alter table public.distributor_claims enable row level security;
alter table public.distributor_claim_settlements enable row level security;

revoke all on table public.distributor_claims from anon;
revoke all on table public.distributor_claim_settlements from anon;

-- TRUNCATE is never part of the API surface, and every write is RPC-only.
revoke truncate, insert, update, delete
  on public.distributor_claims, public.distributor_claim_settlements
  from public, anon, authenticated;

grant select on public.distributor_claims, public.distributor_claim_settlements
  to authenticated;

drop policy if exists distributor_claims_staff_read on public.distributor_claims;
create policy distributor_claims_staff_read
  on public.distributor_claims
  for select
  to authenticated
  using (public.get_my_role() in ('admin', 'editor'));

drop policy if exists distributor_claim_settlements_staff_read
  on public.distributor_claim_settlements;
create policy distributor_claim_settlements_staff_read
  on public.distributor_claim_settlements
  for select
  to authenticated
  using (public.get_my_role() in ('admin', 'editor'));

-- No viewer policy: viewers see 0 rows in both tables.

-- ----------------------------------------------------------------------------
-- 2. create_order_with_items() — Sprint 7 forward fix (preview vs booking drift)
--    Signature, defaults, return type and grants are unchanged from 0016.
-- ----------------------------------------------------------------------------
create or replace function public.create_order_with_items(
  p_channel                   public.order_channel,
  p_buyer_id                  uuid,
  p_fulfilled_from_location_id uuid,
  p_order_date                date default current_date,
  p_external_order_id         text default null,
  p_external_shipment_id      text default null,
  p_customer_name             text default null,
  p_shipping_city             text default null,
  p_awb_number                text default null,
  p_notes                     text default null,
  p_items                     jsonb default '[]'::jsonb
)
returns table (
  order_id     uuid,
  order_number text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_role            public.user_role := public.get_my_role();
  v_actor_id        uuid := auth.uid();
  v_buyer           public.buyers;
  v_location_type   public.location_type;
  v_location_active boolean;
  v_item            jsonb;
  v_product         public.products;
  v_order_id        uuid;
  v_order_number    text;
  v_product_id      uuid;
  v_offer_id        uuid;
  v_billed          integer;
  v_free            integer;
  v_free_bigint     bigint;
  v_unit_mrp        numeric(12, 2);
  v_extra           numeric(5, 2);
  v_final           numeric(5, 2);
  v_money_text      text;
  v_amount          numeric;
  v_offer_product   uuid;
  v_offer_buyer     public.buyer_type;
  v_offer_active    boolean;
  v_offer_from      date;
  v_offer_to        date;
  v_offer_type      public.offer_type;
  v_offer_buy_qty   integer;
  v_offer_free_qty  integer;
  v_offer_extra     numeric(5, 2);
begin
  -- 2.1 Authorisation ---------------------------------------------------------
  if v_role is null then
    raise exception 'Permission denied: no active staff profile for the current session'
      using errcode = '42501';
  end if;

  if v_role not in ('admin', 'editor') then
    raise exception 'Permission denied: role % may not create orders', v_role
      using errcode = '42501';
  end if;

  if v_actor_id is null then
    raise exception 'Permission denied: no authenticated user for the current session'
      using errcode = '42501';
  end if;

  -- 2.2 Header validation -----------------------------------------------------
  if p_channel is null then
    raise exception 'p_channel is required' using errcode = '22023';
  end if;

  if p_order_date is null then
    raise exception 'p_order_date is required' using errcode = '22023';
  end if;

  if p_buyer_id is null then
    raise exception 'p_buyer_id is required' using errcode = '22023';
  end if;

  if p_fulfilled_from_location_id is null then
    raise exception 'p_fulfilled_from_location_id is required' using errcode = '22023';
  end if;

  select *
  into v_buyer
  from public.buyers
  where id = p_buyer_id
  for share;

  if not found then
    raise exception 'Buyer % does not exist', p_buyer_id using errcode = '23503';
  end if;

  if v_buyer.is_active is not true then
    raise exception 'Buyer % is inactive', p_buyer_id using errcode = '22023';
  end if;

  select location_type, is_active
  into v_location_type, v_location_active
  from public.storage_locations
  where id = p_fulfilled_from_location_id;

  if not found then
    raise exception 'Storage location % does not exist', p_fulfilled_from_location_id
      using errcode = '23503';
  end if;

  if v_location_active is not true then
    raise exception 'Storage location % is inactive', p_fulfilled_from_location_id
      using errcode = '22023';
  end if;

  -- 2.3 Channel vs buyer / location compatibility ----------------------------
  if p_channel = 'distributor_direct' then
    if v_buyer.buyer_type <> 'distributor' then
      raise exception 'Distributor-direct orders require a distributor buyer'
        using errcode = '22023';
    end if;

    if v_buyer.linked_location_id is null
       or v_buyer.linked_location_id <> p_fulfilled_from_location_id
    then
      raise exception 'Distributor-direct orders must be fulfilled from the buyer''s consignment location'
        using errcode = '22023';
    end if;

    if v_location_type <> 'distributor' then
      raise exception 'Distributor-direct orders must be fulfilled from a distributor consignment location'
        using errcode = '22023';
    end if;

  elsif p_channel in ('shopify', 'amazon', 'flipkart') then
    if v_buyer.buyer_type <> 'd2c' then
      raise exception 'Marketplace orders require a D2C buyer'
        using errcode = '22023';
    end if;

    if v_location_type <> 'main_office' then
      raise exception 'Marketplace orders must be fulfilled from the main office'
        using errcode = '22023';
    end if;

    if nullif(btrim(coalesce(p_external_order_id, '')), '') is null then
      raise exception 'A marketplace order requires an external order id'
        using errcode = '22023';
    end if;

  else
    if v_location_type <> 'main_office' then
      raise exception 'Orders must be fulfilled from the main office'
        using errcode = '22023';
    end if;
  end if;

  -- 2.4 Items -----------------------------------------------------------------
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items must be a JSON array' using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) = 0 then
    raise exception 'An order needs at least one line item' using errcode = '22023';
  end if;

  insert into public.orders (
    channel,
    external_order_id,
    external_shipment_id,
    buyer_id,
    fulfilled_from_location_id,
    order_date,
    buyer_discount_pct,
    customer_name,
    shipping_city,
    awb_number,
    notes,
    created_by
  )
  values (
    p_channel,
    nullif(btrim(coalesce(p_external_order_id, '')), ''),
    nullif(btrim(coalesce(p_external_shipment_id, '')), ''),
    p_buyer_id,
    p_fulfilled_from_location_id,
    p_order_date,
    v_buyer.base_discount_pct,
    nullif(btrim(coalesce(p_customer_name, '')), ''),
    nullif(btrim(coalesce(p_shipping_city, '')), ''),
    nullif(btrim(coalesce(p_awb_number, '')), ''),
    nullif(btrim(coalesce(p_notes, '')), ''),
    v_actor_id
  )
  returning id, order_number into v_order_id, v_order_number;

  for v_item in select * from jsonb_array_elements(p_items) loop
    if v_item is null or jsonb_typeof(v_item) <> 'object' then
      raise exception 'Each order line must be a JSON object' using errcode = '22023';
    end if;

    if (v_item ->> 'product_id') is null then
      raise exception 'Each order line requires product_id' using errcode = '22023';
    end if;

    begin
      v_product_id := (v_item ->> 'product_id')::uuid;
    exception
      when others then
        raise exception 'Each order line requires a valid product_id'
          using errcode = '22023';
    end;

    select *
    into v_product
    from public.products
    where id = v_product_id
    for key share;

    if not found then
      raise exception 'Product % does not exist', v_product_id using errcode = '23503';
    end if;

    if v_product.is_active is not true then
      raise exception 'Product % is inactive', v_product.sku_code using errcode = '22023';
    end if;

    if v_product.is_sold_separately is not true then
      raise exception 'Kit-only or non-sellable items cannot be added to sales orders'
        using errcode = '22023';
    end if;

    if (v_item ->> 'billed_quantity') is null
       or (v_item ->> 'billed_quantity') !~ '^[0-9]+$'
    then
      raise exception 'billed_quantity must be a positive whole number for product %',
        v_product.sku_code
        using errcode = '22023';
    end if;

    v_billed := (v_item ->> 'billed_quantity')::integer;

    if v_billed <= 0 then
      raise exception 'billed_quantity must be greater than zero for product %',
        v_product.sku_code
        using errcode = '22023';
    end if;

    if v_billed > 1000000 then
      raise exception 'billed_quantity is too large for product %', v_product.sku_code
        using errcode = '22023';
    end if;

    -- applied offer -----------------------------------------------------------
    v_offer_id := null;
    v_offer_type := null;
    v_offer_buy_qty := null;
    v_offer_free_qty := null;
    v_offer_extra := null;

    if (v_item ->> 'applied_offer_id') is not null
       and btrim(v_item ->> 'applied_offer_id') <> ''
    then
      begin
        v_offer_id := (v_item ->> 'applied_offer_id')::uuid;
      exception
        when others then
          raise exception 'applied_offer_id must be a valid UUID' using errcode = '22023';
      end;

      select
        offer_type,
        applicable_product_id,
        applicable_buyer_type,
        is_active,
        valid_from,
        valid_to,
        buy_quantity,
        get_free_quantity,
        extra_discount_pct
      into
        v_offer_type,
        v_offer_product,
        v_offer_buyer,
        v_offer_active,
        v_offer_from,
        v_offer_to,
        v_offer_buy_qty,
        v_offer_free_qty,
        v_offer_extra
      from public.offers
      where id = v_offer_id
      for key share;

      if not found then
        raise exception 'Offer % does not exist', v_offer_id using errcode = '22023';
      end if;

      if v_offer_active is not true then
        raise exception 'Offer % is inactive', v_offer_id using errcode = '22023';
      end if;

      if v_offer_from is not null and v_offer_from > p_order_date then
        raise exception 'Offer % is not valid on %', v_offer_id, p_order_date
          using errcode = '22023';
      end if;

      if v_offer_to is not null and v_offer_to < p_order_date then
        raise exception 'Offer % is not valid on %', v_offer_id, p_order_date
          using errcode = '22023';
      end if;

      if v_offer_product is not null and v_offer_product <> v_product_id then
        raise exception 'Offer % does not apply to product %', v_offer_id, v_product.sku_code
          using errcode = '22023';
      end if;

      if v_offer_buyer is not null and v_offer_buyer <> v_buyer.buyer_type then
        raise exception 'Offer % does not apply to buyer type %', v_offer_id, v_buyer.buyer_type
          using errcode = '22023';
      end if;
    end if;

    -- free_quantity -----------------------------------------------------------
    -- Omitted or explicit null: derive the offer benefit exactly like
    -- previewOrderPricing(). An explicit 0 is an intentional override and stays.
    if not (v_item ? 'free_quantity')
       or v_item -> 'free_quantity' = 'null'::jsonb
    then
      if v_offer_type = 'buy_x_get_y'
         and coalesce(v_offer_buy_qty, 0) > 0
         and coalesce(v_offer_free_qty, 0) > 0
      then
        -- Integer division matches Math.floor(billed / buy) * free. Compute in
        -- bigint so a large billed quantity can never overflow integer before
        -- the 1,000,000 cap is enforced.
        v_free_bigint := (v_billed::bigint / v_offer_buy_qty::bigint)
          * v_offer_free_qty::bigint;

        if v_free_bigint > 1000000 then
          raise exception 'free_quantity is too large for product %', v_product.sku_code
            using errcode = '22023';
        end if;

        v_free := v_free_bigint::integer;
      else
        v_free := 0;
      end if;
    elsif (v_item ->> 'free_quantity') !~ '^[0-9]+$' then
      raise exception 'free_quantity must be a non-negative whole number for product %',
        v_product.sku_code
        using errcode = '22023';
    else
      v_free := (v_item ->> 'free_quantity')::integer;
    end if;

    if v_free > 1000000 then
      raise exception 'free_quantity is too large for product %', v_product.sku_code
        using errcode = '22023';
    end if;

    -- unit_mrp ----------------------------------------------------------------
    v_unit_mrp := null;

    if (v_item ->> 'unit_mrp') is not null
       and btrim(v_item ->> 'unit_mrp') <> ''
    then
      v_money_text := btrim(v_item ->> 'unit_mrp');

      if v_money_text in ('NaN', 'Infinity', '-Infinity')
         or v_money_text !~ '^[0-9]+(\.[0-9]{1,2})?$'
      then
        raise exception 'unit_mrp must be a non-negative finite amount with at most 2 decimals'
          using errcode = '22023';
      end if;

      begin
        v_amount := v_money_text::numeric;
      exception
        when others then
          raise exception 'unit_mrp must be a valid amount' using errcode = '22023';
      end;

      if v_amount < 0 then
        raise exception 'unit_mrp cannot be negative' using errcode = '22023';
      end if;

      if v_amount > 9999999999.99 then
        raise exception 'unit_mrp is too large' using errcode = '22023';
      end if;

      v_unit_mrp := v_amount::numeric(12, 2);
    end if;

    if v_unit_mrp is null then
      v_unit_mrp := v_product.default_mrp::numeric(12, 2);
    end if;

    if v_unit_mrp = 'NaN'::numeric
       or v_unit_mrp in ('Infinity'::numeric, '-Infinity'::numeric)
    then
      raise exception 'unit_mrp must be a finite amount' using errcode = '22023';
    end if;

    if v_unit_mrp < 0 then
      raise exception 'unit_mrp cannot be negative' using errcode = '22023';
    end if;

    -- discounts ---------------------------------------------------------------
    -- Omitted or explicit null: derive the offer benefit exactly like
    -- previewOrderPricing(). An explicit 0 is an intentional override and stays.
    v_extra := 0;

    if not (v_item ? 'extra_discount_pct')
       or v_item -> 'extra_discount_pct' = 'null'::jsonb
    then
      if v_offer_type = 'extra_discount' then
        v_extra := coalesce(v_offer_extra, 0);
      else
        v_extra := 0;
      end if;
    elsif (v_item ->> 'extra_discount_pct') is not null
       and btrim(v_item ->> 'extra_discount_pct') <> ''
    then
      v_money_text := btrim(v_item ->> 'extra_discount_pct');

      if v_money_text in ('NaN', 'Infinity', '-Infinity')
         or v_money_text !~ '^[0-9]+(\.[0-9]{1,2})?$'
      then
        raise exception 'extra_discount_pct must be a finite percentage with at most 2 decimals'
          using errcode = '22023';
      end if;

      v_amount := v_money_text::numeric;

      if v_amount < 0 or v_amount > 100 then
        raise exception 'extra_discount_pct must be between 0 and 100'
          using errcode = '22023';
      end if;

      v_extra := v_amount::numeric(5, 2);
    end if;

    v_final := null;

    if (v_item ->> 'final_discount_pct') is not null
       and btrim(v_item ->> 'final_discount_pct') <> ''
    then
      v_money_text := btrim(v_item ->> 'final_discount_pct');

      if v_money_text in ('NaN', 'Infinity', '-Infinity')
         or v_money_text !~ '^[0-9]+(\.[0-9]{1,2})?$'
      then
        raise exception 'final_discount_pct must be a finite percentage with at most 2 decimals'
          using errcode = '22023';
      end if;

      v_amount := v_money_text::numeric;

      if v_amount < 0 or v_amount > 100 then
        raise exception 'final_discount_pct must be between 0 and 100'
          using errcode = '22023';
      end if;

      v_final := v_amount::numeric(5, 2);
    end if;

    if v_final is null then
      v_final := least(100.00, v_buyer.base_discount_pct + v_extra);
    end if;

    insert into public.order_items (
      order_id,
      product_id,
      applied_offer_id,
      billed_quantity,
      free_quantity,
      unit_mrp,
      base_discount_pct,
      extra_discount_pct,
      final_discount_pct
    )
    values (
      v_order_id,
      v_product_id,
      v_offer_id,
      v_billed,
      v_free,
      v_unit_mrp,
      v_buyer.base_discount_pct,
      v_extra,
      v_final
    );
  end loop;

  -- 2.5 Totals are owned by the database --------------------------------------
  update public.orders o
  set gross_amount = t.gross_amount,
      discount_amount = t.discount_amount,
      net_amount = t.net_amount
  from (
    select
      coalesce(sum(line_gross), 0)::numeric(14, 2) as gross_amount,
      coalesce(sum(line_discount), 0)::numeric(14, 2) as discount_amount,
      coalesce(sum(line_net), 0)::numeric(14, 2) as net_amount
    from public.order_items
    where order_id = v_order_id
  ) t
  where o.id = v_order_id;

  return query select v_order_id, v_order_number;
end;
$$;

comment on function public.create_order_with_items(
  public.order_channel, uuid, uuid, date, text, text, text, text, text, text, jsonb
) is
  'Creates a pending order and its lines atomically. Validates channel/buyer/location compatibility, sellable products, finite money, offers and discounts, then persists the generated line totals and header totals. An omitted/null free_quantity or extra_discount_pct is derived from the applied offer (matching previewOrderPricing()); an explicit 0 override is preserved. Admin/editor only.';

revoke all on function public.create_order_with_items(
  public.order_channel, uuid, uuid, date, text, text, text, text, text, text, jsonb
) from public;
revoke all on function public.create_order_with_items(
  public.order_channel, uuid, uuid, date, text, text, text, text, text, text, jsonb
) from anon;
grant execute on function public.create_order_with_items(
  public.order_channel, uuid, uuid, date, text, text, text, text, text, text, jsonb
) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. dispatch_order() — Sprint 7 forward fixes + Sprint 8 distributor claims
--    Signature, defaults, return type and grants are unchanged from 0016.
-- ----------------------------------------------------------------------------
create or replace function public.dispatch_order(
  p_order_id    uuid,
  p_allocations jsonb default null,
  p_awb_number  text default null,
  p_notes       text default null
)
returns table (
  order_id      uuid,
  order_number  text,
  dispatched_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_role              public.user_role := public.get_my_role();
  v_actor_id          uuid := auth.uid();
  v_order             public.orders;
  v_buyer             public.buyers;
  v_product           public.products;
  v_batch             public.batches;
  v_location_active   boolean;
  v_component         record;
  v_link              record;
  v_alloc             jsonb;
  v_alloc_row         record;
  v_item              record;
  v_line              record;
  v_slot              record;
  v_batch_row         record;
  v_oi                record;
  v_alloc_result      jsonb;
  v_remaining         jsonb := '{}'::jsonb;
  v_line_snapshot     jsonb := '[]'::jsonb;
  v_product_alloc     jsonb := '[]'::jsonb;
  v_packaging_alloc   jsonb := '[]'::jsonb;
  v_components_by_line jsonb := '[]'::jsonb;
  v_packaging_by_line  jsonb := '[]'::jsonb;
  v_slots             jsonb := '[]'::jsonb;
  v_batch_mrp_map     jsonb := '{}'::jsonb;
  v_required          integer;
  v_shortage          integer;
  v_quantity          integer;
  v_sum               integer;
  v_component_count   integer;
  v_mov_id            uuid;
  v_now               timestamptz := now();
  v_dispatch_date     date;
  v_claim_month       date;
  v_latest_date       date;
  v_weighted          numeric(12, 2);
  v_base_disc_amt     numeric(14, 2);
  v_actual_disc_amt   numeric(14, 2);
  v_rupee_variance    numeric(14, 2);
  v_order_item_id     uuid;
  v_product_id        uuid;
  v_batch_id          uuid;
  v_seen              text[] := '{}';
  v_key               text;
  v_note              text;
begin
  -- 3.1 Authorisation ---------------------------------------------------------
  if v_role is null then
    raise exception 'Permission denied: no active staff profile for the current session'
      using errcode = '42501';
  end if;

  if v_role not in ('admin', 'editor') then
    raise exception 'Permission denied: role % may not dispatch orders', v_role
      using errcode = '42501';
  end if;

  if v_actor_id is null then
    raise exception 'Permission denied: no authenticated user for the current session'
      using errcode = '42501';
  end if;

  -- 3.2 Lock the order and verify the dispatch location -----------------------
  select *
  into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order % does not exist', p_order_id using errcode = '23503';
  end if;

  if v_order.status <> 'pending' then
    raise exception 'Only pending orders can be dispatched (current status: %)',
      v_order.status
      using errcode = '22023';
  end if;

  select is_active
  into v_location_active
  from public.storage_locations
  where id = v_order.fulfilled_from_location_id
  for share;

  if not found then
    raise exception 'Storage location % does not exist', v_order.fulfilled_from_location_id
      using errcode = '23503';
  end if;

  if v_location_active is not true then
    raise exception 'Storage location % is inactive', v_order.fulfilled_from_location_id
      using errcode = '22023';
  end if;

  -- 3.3 Lock the buyer and snapshot every touched stock slot ------------------
  select *
  into v_buyer
  from public.buyers
  where id = v_order.buyer_id
  for update;

  if not found then
    raise exception 'Buyer % does not exist', v_order.buyer_id using errcode = '23503';
  end if;

  for v_item in
    select id, product_id, total_quantity
    from public.order_items
    where order_id = p_order_id
    order by id asc
  loop
    -- FOR SHARE (not FOR KEY SHARE) keeps product_type / kit_packing_mode
    -- stable for the whole dispatch transaction.
    select *
    into v_product
    from public.products
    where id = v_item.product_id
    for share;

    if not found then
      raise exception 'Product % does not exist', v_item.product_id using errcode = '23503';
    end if;

    v_line_snapshot := v_line_snapshot || jsonb_build_array(
      jsonb_build_object(
        'order_item_id', v_item.id,
        'product_id', v_product.id,
        'sku_code', v_product.sku_code,
        'product_name', v_product.name,
        'product_type', v_product.product_type,
        'kit_packing_mode', v_product.kit_packing_mode,
        'is_pack_on_order',
          (v_product.product_type = 'combo_kit' and v_product.kit_packing_mode = 'pack_on_order'),
        'total_quantity', v_item.total_quantity
      )
    );

    if v_product.product_type = 'combo_kit'
       and v_product.kit_packing_mode = 'pack_on_order'
    then
      v_component_count := 0;

      for v_component in
        select
          kc.component_product_id,
          kc.qty_per_kit,
          p.sku_code,
          p.name
        from public.kit_components kc
        join public.products p on p.id = kc.component_product_id
        where kc.kit_product_id = v_product.id
        order by kc.component_product_id
      loop
        perform 1
        from public.products
        where id = v_component.component_product_id
        for share;

        if not found then
          raise exception 'Component product % does not exist', v_component.component_product_id
            using errcode = '23503';
        end if;

        if v_component.qty_per_kit::bigint * v_item.total_quantity > 100000000 then
          raise exception 'Required quantity for component % is too large', v_component.sku_code
            using errcode = '22023';
        end if;

        v_component_count := v_component_count + 1;

        v_components_by_line := v_components_by_line || jsonb_build_array(
          jsonb_build_object(
            'order_item_id', v_item.id,
            'component_product_id', v_component.component_product_id,
            'qty_per_kit', v_component.qty_per_kit,
            'sku_code', v_component.sku_code,
            'product_name', v_component.name
          )
        );

        v_slots := v_slots || jsonb_build_array(
          jsonb_build_object('item_type', 'product', 'item_id', v_component.component_product_id)
        );
      end loop;

      if v_component_count = 0 then
        raise exception 'Combo kit % has no components to dispatch', v_product.sku_code
          using errcode = '22023';
      end if;

      for v_link in
        select
          ppl.packaging_material_id,
          ppl.qty_per_unit,
          pm.packaging_code,
          pm.name
        from public.product_packaging_links ppl
        join public.packaging_materials pm on pm.id = ppl.packaging_material_id
        where ppl.product_id = v_product.id
        order by ppl.packaging_material_id
      loop
        perform 1
        from public.packaging_materials
        where id = v_link.packaging_material_id
        for key share;

        if not found then
          raise exception 'Packaging material % does not exist', v_link.packaging_material_id
            using errcode = '23503';
        end if;

        if v_link.qty_per_unit::bigint * v_item.total_quantity > 100000000 then
          raise exception 'Required packaging quantity for % is too large', v_link.packaging_code
            using errcode = '22023';
        end if;

        v_packaging_by_line := v_packaging_by_line || jsonb_build_array(
          jsonb_build_object(
            'order_item_id', v_item.id,
            'packaging_material_id', v_link.packaging_material_id,
            'qty_per_unit', v_link.qty_per_unit,
            'packaging_code', v_link.packaging_code,
            'name', v_link.name
          )
        );

        v_slots := v_slots || jsonb_build_array(
          jsonb_build_object('item_type', 'packaging', 'item_id', v_link.packaging_material_id)
        );
      end loop;
    else
      v_slots := v_slots || jsonb_build_array(
        jsonb_build_object('item_type', 'product', 'item_id', v_product.id)
      );
    end if;
  end loop;

  -- 3.4 Advisory-lock every distinct stock slot in deterministic order ---------
  for v_slot in
    select distinct item_type, item_id
    from jsonb_to_recordset(v_slots) as s(item_type text, item_id uuid)
    order by item_type asc, item_id asc
  loop
    perform pg_advisory_xact_lock(
      hashtext('stock:' || v_slot.item_id::text || ':' || v_order.fulfilled_from_location_id::text)
    );
  end loop;

  -- 3.5 Resolve allocations ---------------------------------------------------
  if p_allocations is null then
    -- Auto-FEFO across the whole order: the running v_remaining map guarantees
    -- shared SKUs/components/packaging are never double-counted, and the locked
    -- line snapshot guarantees the packing mode cannot change mid-flight.
    for v_line in
      select *
      from jsonb_to_recordset(v_line_snapshot) as s(
        order_item_id uuid,
        product_id uuid,
        sku_code text,
        product_name text,
        product_type public.product_type,
        kit_packing_mode public.kit_packing_mode,
        is_pack_on_order boolean,
        total_quantity integer
      )
      order by s.order_item_id asc
    loop
      if v_line.is_pack_on_order then
        for v_component in
          select *
          from jsonb_to_recordset(v_components_by_line) as c(
            order_item_id uuid,
            component_product_id uuid,
            qty_per_kit integer,
            sku_code text,
            product_name text
          )
          where c.order_item_id = v_line.order_item_id
          order by c.component_product_id
        loop
          v_required := v_component.qty_per_kit * v_line.total_quantity;

          v_alloc_result := public._allocate_fefo_product(
            v_component.component_product_id,
            v_order.fulfilled_from_location_id,
            v_required,
            v_remaining
          );
          v_remaining := v_alloc_result -> 'remaining';
          v_shortage := coalesce((v_alloc_result ->> 'shortage')::integer, 0);

          if v_shortage > 0 then
            raise exception 'Insufficient stock: component % (%) requires % but only % available at the dispatch location',
              v_component.sku_code,
              v_component.product_name,
              v_required,
              v_required - v_shortage
              using errcode = 'P0001';
          end if;

          for v_alloc in
            select * from jsonb_array_elements(coalesce(v_alloc_result -> 'allocations', '[]'::jsonb))
          loop
            v_product_alloc := v_product_alloc || jsonb_build_array(
              jsonb_build_object(
                'order_item_id', v_line.order_item_id,
                'product_id', v_component.component_product_id,
                'batch_id', (v_alloc ->> 'batch_id')::uuid,
                'batch_mrp', (v_alloc ->> 'batch_mrp')::numeric,
                'quantity', (v_alloc ->> 'quantity')::integer
              )
            );
          end loop;
        end loop;

        for v_link in
          select *
          from jsonb_to_recordset(v_packaging_by_line) as p(
            order_item_id uuid,
            packaging_material_id uuid,
            qty_per_unit integer,
            packaging_code text,
            name text
          )
          where p.order_item_id = v_line.order_item_id
          order by p.packaging_material_id
        loop
          v_required := v_link.qty_per_unit * v_line.total_quantity;

          v_alloc_result := public._allocate_fefo_packaging(
            v_link.packaging_material_id,
            v_order.fulfilled_from_location_id,
            v_required,
            v_remaining
          );
          v_remaining := v_alloc_result -> 'remaining';
          v_shortage := coalesce((v_alloc_result ->> 'shortage')::integer, 0);

          if v_shortage > 0 then
            raise exception 'Insufficient stock: packaging % (%) requires % but only % available at the dispatch location',
              v_link.packaging_code,
              v_link.name,
              v_required,
              v_required - v_shortage
              using errcode = 'P0001';
          end if;

          v_packaging_alloc := v_packaging_alloc || jsonb_build_array(
            jsonb_build_object(
              'order_item_id', v_line.order_item_id,
              'packaging_material_id', v_link.packaging_material_id,
              'quantity', (v_alloc_result ->> 'quantity')::integer
            )
          );
        end loop;

      else
        v_required := v_line.total_quantity;

        v_alloc_result := public._allocate_fefo_product(
          v_line.product_id,
          v_order.fulfilled_from_location_id,
          v_required,
          v_remaining
        );
        v_remaining := v_alloc_result -> 'remaining';
        v_shortage := coalesce((v_alloc_result ->> 'shortage')::integer, 0);

        if v_shortage > 0 then
          raise exception 'Insufficient stock: % (%) requires % but only % available at the dispatch location',
            v_line.sku_code,
            v_line.product_name,
            v_required,
            v_required - v_shortage
            using errcode = 'P0001';
        end if;

        for v_alloc in
          select * from jsonb_array_elements(coalesce(v_alloc_result -> 'allocations', '[]'::jsonb))
        loop
          v_product_alloc := v_product_alloc || jsonb_build_array(
            jsonb_build_object(
              'order_item_id', v_line.order_item_id,
              'product_id', v_line.product_id,
              'batch_id', (v_alloc ->> 'batch_id')::uuid,
              'batch_mrp', (v_alloc ->> 'batch_mrp')::numeric,
              'quantity', (v_alloc ->> 'quantity')::integer
            )
          );
        end loop;
      end if;
    end loop;

  else
    -- Manual allocations ------------------------------------------------------
    if jsonb_typeof(p_allocations) <> 'array' then
      raise exception 'p_allocations must be a JSON array' using errcode = '22023';
    end if;

    if jsonb_array_length(p_allocations) = 0 then
      raise exception 'At least one allocation is required' using errcode = '22023';
    end if;

    for v_alloc in select * from jsonb_array_elements(p_allocations) loop
      if v_alloc is null or jsonb_typeof(v_alloc) <> 'object' then
        raise exception 'Each allocation must be a JSON object' using errcode = '22023';
      end if;

      if (v_alloc ->> 'order_item_id') is null
         or (v_alloc ->> 'product_id') is null
         or (v_alloc ->> 'batch_id') is null
         or (v_alloc ->> 'quantity') is null
      then
        raise exception 'Each allocation requires order_item_id, product_id, batch_id and quantity'
          using errcode = '22023';
      end if;

      begin
        v_order_item_id := (v_alloc ->> 'order_item_id')::uuid;
        v_product_id := (v_alloc ->> 'product_id')::uuid;
        v_batch_id := (v_alloc ->> 'batch_id')::uuid;
      exception
        when others then
          raise exception 'Each allocation requires valid order_item_id, product_id and batch_id values'
            using errcode = '22023';
      end;

      if (v_alloc ->> 'quantity') !~ '^[0-9]+$' then
        raise exception 'Allocation quantity must be a positive whole number'
          using errcode = '22023';
      end if;

      v_quantity := (v_alloc ->> 'quantity')::integer;

      if v_quantity <= 0 then
        raise exception 'Allocation quantity must be greater than zero'
          using errcode = '22023';
      end if;

      v_key := v_order_item_id::text || ':' || v_product_id::text || ':' || v_batch_id::text;

      if v_key = any(v_seen) then
        raise exception 'Duplicate allocation for order item %, product % and batch %',
          v_order_item_id, v_product_id, v_batch_id
          using errcode = '22023';
      end if;

      v_seen := array_append(v_seen, v_key);

      perform 1
      from public.order_items
      where id = v_order_item_id
        and order_id = p_order_id;

      if not found then
        raise exception 'Order item % does not belong to order %', v_order_item_id, p_order_id
          using errcode = '22023';
      end if;

      select *
      into v_batch
      from public.batches
      where id = v_batch_id
      for share;

      if not found then
        raise exception 'Batch % does not exist', v_batch_id using errcode = '23503';
      end if;

      if v_batch.product_id is distinct from v_product_id then
        raise exception 'Batch % does not belong to product %', v_batch_id, v_product_id
          using errcode = '23503';
      end if;

      if v_batch.expiry_date < current_date then
        raise exception 'Expired batch % cannot be dispatched', v_batch.batch_number
          using errcode = '22023';
      end if;

      v_product_alloc := v_product_alloc || jsonb_build_array(
        jsonb_build_object(
          'order_item_id', v_order_item_id,
          'product_id', v_product_id,
          'batch_id', v_batch.id,
          'batch_mrp', v_batch.batch_mrp,
          'quantity', v_quantity
        )
      );
    end loop;

    -- Validate every line's allocation sum and derive pack-on-order packaging.
    for v_line in
      select *
      from jsonb_to_recordset(v_line_snapshot) as s(
        order_item_id uuid,
        product_id uuid,
        sku_code text,
        product_name text,
        product_type public.product_type,
        kit_packing_mode public.kit_packing_mode,
        is_pack_on_order boolean,
        total_quantity integer
      )
      order by s.order_item_id asc
    loop
      if v_line.is_pack_on_order then
        -- No stray products on a pack-on-order line.
        if exists (
          select 1
          from jsonb_to_recordset(v_product_alloc) as a(
            order_item_id uuid,
            product_id uuid,
            batch_id uuid,
            quantity integer,
            batch_mrp numeric
          )
          where a.order_item_id = v_line.order_item_id
            and not exists (
              select 1
              from jsonb_to_recordset(v_components_by_line) as c(
                order_item_id uuid,
                component_product_id uuid,
                qty_per_kit integer,
                sku_code text,
                product_name text
              )
              where c.order_item_id = v_line.order_item_id
                and c.component_product_id = a.product_id
            )
        ) then
          raise exception 'Order item % may only allocate its pack-on-order components', v_line.order_item_id
            using errcode = '22023';
        end if;

        for v_component in
          select *
          from jsonb_to_recordset(v_components_by_line) as c(
            order_item_id uuid,
            component_product_id uuid,
            qty_per_kit integer,
            sku_code text,
            product_name text
          )
          where c.order_item_id = v_line.order_item_id
          order by c.component_product_id
        loop
          select coalesce(sum(a.quantity), 0)::integer
          into v_sum
          from jsonb_to_recordset(v_product_alloc) as a(
            order_item_id uuid,
            product_id uuid,
            batch_id uuid,
            quantity integer,
            batch_mrp numeric
          )
          where a.order_item_id = v_line.order_item_id
            and a.product_id = v_component.component_product_id;

          v_required := v_component.qty_per_kit * v_line.total_quantity;

          if v_sum <> v_required then
            raise exception 'Component % requires % units for order item % but % were allocated',
              v_component.sku_code, v_required, v_line.order_item_id, v_sum
              using errcode = '22023';
          end if;
        end loop;

        for v_link in
          select *
          from jsonb_to_recordset(v_packaging_by_line) as p(
            order_item_id uuid,
            packaging_material_id uuid,
            qty_per_unit integer,
            packaging_code text,
            name text
          )
          where p.order_item_id = v_line.order_item_id
          order by p.packaging_material_id
        loop
          v_required := v_link.qty_per_unit * v_line.total_quantity;

          v_alloc_result := public._allocate_fefo_packaging(
            v_link.packaging_material_id,
            v_order.fulfilled_from_location_id,
            v_required,
            v_remaining
          );
          v_remaining := v_alloc_result -> 'remaining';
          v_shortage := coalesce((v_alloc_result ->> 'shortage')::integer, 0);

          if v_shortage > 0 then
            raise exception 'Insufficient stock: packaging % (%) requires % but only % available at the dispatch location',
              v_link.packaging_code,
              v_link.name,
              v_required,
              v_required - v_shortage
              using errcode = 'P0001';
          end if;

          v_packaging_alloc := v_packaging_alloc || jsonb_build_array(
            jsonb_build_object(
              'order_item_id', v_line.order_item_id,
              'packaging_material_id', v_link.packaging_material_id,
              'quantity', (v_alloc_result ->> 'quantity')::integer
            )
          );
        end loop;

      else
        if exists (
          select 1
          from jsonb_to_recordset(v_product_alloc) as a(
            order_item_id uuid,
            product_id uuid,
            batch_id uuid,
            quantity integer,
            batch_mrp numeric
          )
          where a.order_item_id = v_line.order_item_id
            and a.product_id <> v_line.product_id
        ) then
          raise exception 'Order item % may only allocate product %', v_line.order_item_id, v_line.sku_code
            using errcode = '22023';
        end if;

        select coalesce(sum(a.quantity), 0)::integer
        into v_sum
        from jsonb_to_recordset(v_product_alloc) as a(
          order_item_id uuid,
          product_id uuid,
          batch_id uuid,
          quantity integer,
          batch_mrp numeric
        )
        where a.order_item_id = v_line.order_item_id;

        if v_sum <> v_line.total_quantity then
          raise exception 'Order item % requires % units but % were allocated',
            v_line.order_item_id, v_line.total_quantity, v_sum
            using errcode = '22023';
        end if;
      end if;
    end loop;
  end if;

  -- 3.6 Lock every auto-FEFO batch and revalidate expiry before posting stock --
  if p_allocations is null then
    v_batch_mrp_map := '{}'::jsonb;

    for v_batch_row in
      select distinct a.batch_id
      from jsonb_to_recordset(v_product_alloc) as a(
        order_item_id uuid,
        product_id uuid,
        batch_id uuid,
        quantity integer,
        batch_mrp numeric
      )
      order by a.batch_id asc
    loop
      select *
      into v_batch
      from public.batches
      where id = v_batch_row.batch_id
      for share;

      if not found then
        raise exception 'Batch % does not exist', v_batch_row.batch_id
          using errcode = '23503';
      end if;

      if v_batch.expiry_date < current_date then
        raise exception 'Selected batch % expired before dispatch; retry dispatch', v_batch.batch_number
          using errcode = '22023';
      end if;

      if exists (
        select 1
        from jsonb_to_recordset(v_product_alloc) as a(
          order_item_id uuid,
          product_id uuid,
          batch_id uuid,
          quantity integer,
          batch_mrp numeric
        )
        where a.batch_id = v_batch_row.batch_id
          and a.product_id <> v_batch.product_id
      ) then
        raise exception 'Batch % does not belong to the allocated product', v_batch.batch_number
          using errcode = '22023';
      end if;

      v_batch_mrp_map := jsonb_set(
        v_batch_mrp_map,
        array[v_batch_row.batch_id::text],
        to_jsonb(v_batch.batch_mrp),
        true
      );
    end loop;

    -- Rebuild every allocation from the locked batch rows so the snapshot and
    -- the weighted-MRP re-pricing both use the exact locked batch MRP.
    v_product_alloc := (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'order_item_id', a.order_item_id,
            'product_id', a.product_id,
            'batch_id', a.batch_id,
            'batch_mrp', (v_batch_mrp_map ->> a.batch_id::text)::numeric,
            'quantity', a.quantity
          )
          order by a.order_item_id asc, a.product_id asc, a.batch_id asc
        ),
        '[]'::jsonb
      )
      from jsonb_to_recordset(v_product_alloc) as a(
        order_item_id uuid,
        product_id uuid,
        batch_id uuid,
        quantity integer,
        batch_mrp numeric
      )
    );
  end if;

  -- 3.7 Post product dispatch movements + immutable allocations ---------------
  v_note := coalesce(
    nullif(btrim(coalesce(p_notes, '')), ''),
    'Order ' || v_order.order_number || ' dispatch'
  );

  for v_alloc_row in
    select *
    from jsonb_to_recordset(v_product_alloc) as a(
      order_item_id uuid,
      product_id uuid,
      batch_id uuid,
      quantity integer,
      batch_mrp numeric
    )
    order by a.order_item_id asc, a.product_id asc, a.batch_id asc
  loop
    v_mov_id := public._exec_stock_movement_returning_id(
      p_item_type       => 'product',
      p_item_id         => v_alloc_row.product_id,
      p_batch_id        => v_alloc_row.batch_id,
      p_location_id     => v_order.fulfilled_from_location_id,
      p_movement_type   => 'dispatch',
      p_quantity_change => -v_alloc_row.quantity,
      p_reference_id    => p_order_id,
      p_notes           => v_note,
      p_user_id         => v_actor_id
    );

    insert into public.order_dispatch_allocations (
      order_id,
      order_item_id,
      item_type,
      item_id,
      batch_id,
      batch_mrp,
      quantity_dispatched,
      stock_movement_id
    )
    values (
      p_order_id,
      v_alloc_row.order_item_id,
      'product',
      v_alloc_row.product_id,
      v_alloc_row.batch_id,
      v_alloc_row.batch_mrp,
      v_alloc_row.quantity,
      v_mov_id
    );
  end loop;

  -- 3.8 Post pack-on-order packaging deductions ------------------------------
  for v_alloc_row in
    select *
    from jsonb_to_recordset(v_packaging_alloc) as p(
      order_item_id uuid,
      packaging_material_id uuid,
      quantity integer
    )
    order by p.order_item_id asc, p.packaging_material_id asc
  loop
    v_mov_id := public._exec_stock_movement_returning_id(
      p_item_type       => 'packaging',
      p_item_id         => v_alloc_row.packaging_material_id,
      p_batch_id        => null,
      p_location_id     => v_order.fulfilled_from_location_id,
      p_movement_type   => 'packaging_used',
      p_quantity_change => -v_alloc_row.quantity,
      p_reference_id    => p_order_id,
      p_notes           => v_note,
      p_user_id         => v_actor_id
    );

    insert into public.order_dispatch_allocations (
      order_id,
      order_item_id,
      item_type,
      item_id,
      batch_id,
      batch_mrp,
      quantity_dispatched,
      stock_movement_id
    )
    values (
      p_order_id,
      v_alloc_row.order_item_id,
      'packaging',
      v_alloc_row.packaging_material_id,
      null,
      null,
      v_alloc_row.quantity,
      v_mov_id
    );
  end loop;

  -- 3.9 B2B batch-MRP pricing alignment ---------------------------------------
  -- B2B channels re-price every non-pack-on-order line from the actual batches
  -- dispatched (weighted average MRP). Marketplace channels and pack-on-order
  -- kits keep the price booked on the order.
  if v_order.channel in ('in_house', 'rupyz', 'distributor_direct') then
    for v_line in
      select *
      from jsonb_to_recordset(v_line_snapshot) as s(
        order_item_id uuid,
        product_id uuid,
        sku_code text,
        product_name text,
        product_type public.product_type,
        kit_packing_mode public.kit_packing_mode,
        is_pack_on_order boolean,
        total_quantity integer
      )
      order by s.order_item_id asc
    loop
      if v_line.is_pack_on_order then
        continue;
      end if;

      select round(sum(a.quantity * a.batch_mrp) / nullif(sum(a.quantity), 0), 2)
      into v_weighted
      from jsonb_to_recordset(v_product_alloc) as a(
        order_item_id uuid,
        product_id uuid,
        batch_id uuid,
        quantity integer,
        batch_mrp numeric
      )
      where a.order_item_id = v_line.order_item_id;

      if v_weighted is not null then
        update public.order_items
        set unit_mrp = v_weighted
        where id = v_line.order_item_id;
      end if;
    end loop;
  end if;

  -- 3.10 Persist the header totals from the (possibly re-priced) lines --------
  update public.orders o
  set gross_amount = t.gross_amount,
      discount_amount = t.discount_amount,
      net_amount = t.net_amount
  from (
    select
      coalesce(sum(line_gross), 0)::numeric(14, 2) as gross_amount,
      coalesce(sum(line_discount), 0)::numeric(14, 2) as discount_amount,
      coalesce(sum(line_net), 0)::numeric(14, 2) as net_amount
    from public.order_items
    where order_id = p_order_id
  ) t
  where o.id = p_order_id;

  -- 3.11 Sprint 8 distributor monthly claim hook ------------------------------
  -- Same IST dispatch date used for buyers.last_order_date below. Distributor
  -- buyers only: wholesale_retailer, salon and every D2C / house account is
  -- strictly excluded.
  v_dispatch_date := (v_now at time zone 'Asia/Kolkata')::date;

  if v_buyer.buyer_type = 'distributor' then
    v_claim_month := date_trunc('month', v_dispatch_date)::date;

    for v_oi in
      select
        oi.id,
        oi.billed_quantity,
        oi.unit_mrp,
        oi.line_gross,
        oi.final_discount_pct,
        oi.line_discount
      from public.order_items oi
      where oi.order_id = p_order_id
      order by oi.id asc
    loop
      -- The distributor's current base discount at dispatch is authoritative:
      -- the booked order_items.base_discount_pct may be stale if the buyer's
      -- terms changed between booking and dispatch.
      v_base_disc_amt := round(
        v_oi.billed_quantity * v_oi.unit_mrp * v_buyer.base_discount_pct / 100.0,
        2
      );
      v_actual_disc_amt := v_oi.line_discount;
      v_rupee_variance := v_actual_disc_amt - v_base_disc_amt;

      if v_rupee_variance <> 0 then
        insert into public.distributor_claims (
          buyer_id,
          order_id,
          order_item_id,
          claim_month,
          order_date,
          dispatched_at,
          billed_quantity,
          unit_mrp,
          line_gross,
          base_discount_pct,
          final_discount_pct,
          variance_pct,
          base_discount_amount,
          actual_discount_amount,
          rupee_variance,
          status
        )
        values (
          v_buyer.id,
          p_order_id,
          v_oi.id,
          v_claim_month,
          v_order.order_date,
          v_now,
          v_oi.billed_quantity,
          v_oi.unit_mrp,
          v_oi.line_gross,
          v_buyer.base_discount_pct,
          v_oi.final_discount_pct,
          v_oi.final_discount_pct - v_buyer.base_discount_pct,
          v_base_disc_amt,
          v_actual_disc_amt,
          v_rupee_variance,
          'pending'
        );
      end if;
    end loop;
  end if;

  -- 3.12 Transition the order ------------------------------------------------
  update public.orders
  set status = 'dispatched',
      dispatched_by = v_actor_id,
      dispatched_at = v_now,
      awb_number = coalesce(nullif(btrim(coalesce(p_awb_number, '')), ''), awb_number),
      notes = coalesce(nullif(btrim(coalesce(p_notes, '')), ''), notes)
  where id = p_order_id
  returning * into v_order;

  -- 3.13 B2B / D2C reorder tracking ------------------------------------------
  v_latest_date := greatest(coalesce(v_buyer.last_order_date, v_dispatch_date), v_dispatch_date);

  if v_buyer.buyer_type = 'd2c' then
    update public.buyers
    set last_order_date = v_latest_date,
        next_reorder_due_date = null
    where id = v_buyer.id;
  elsif v_buyer.buyer_type in ('distributor', 'wholesale_retailer', 'salon') then
    update public.buyers
    set last_order_date = v_latest_date,
        next_reorder_due_date = v_latest_date + 30
    where id = v_buyer.id;
  end if;

  return query select p_order_id, v_order.order_number, v_now;
end;
$$;

comment on function public.dispatch_order(uuid, jsonb, text, text) is
  'Dispatches a pending order atomically: advisory-locks every touched stock slot, snapshots each line under a FOR SHARE product lock, resolves auto-FEFO or validated manual batch allocations, locks and revalidates every auto-FEFO batch before posting, writes dispatch / packaging_used ledger rows, snapshots order_dispatch_allocations, re-prices B2B lines from the locked batch MRP, recomputes totals, records pending distributor claims for distributor buyers only, advances the order and updates buyer reorder tracking. Admin/editor only.';

revoke all on function public.dispatch_order(uuid, jsonb, text, text) from public;
revoke all on function public.dispatch_order(uuid, jsonb, text, text) from anon;
grant execute on function public.dispatch_order(uuid, jsonb, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. settle_distributor_claim() — admin-only monthly settlement
-- ----------------------------------------------------------------------------
create or replace function public.settle_distributor_claim(
  p_buyer_id          uuid,
  p_claim_month       date,
  p_payment_reference text,
  p_notes             text default null
)
returns table (
  settlement_id       uuid,
  settlement_number   text,
  settled_claim_count integer,
  net_variance_amount numeric(14, 2),
  settled_at          timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_role              public.user_role := public.get_my_role();
  v_actor_id          uuid := auth.uid();
  v_buyer             public.buyers;
  v_claim_month       date;
  v_payment_reference text;
  v_notes             text;
  v_count             integer;
  v_net_variance      numeric(14, 2);
  v_settlement_id     uuid;
  v_settlement_number text;
  v_settled_at        timestamptz;
begin
  -- 4.1 Authorisation ---------------------------------------------------------
  if v_role is null then
    raise exception 'Permission denied: no active staff profile for the current session'
      using errcode = '42501';
  end if;

  if v_role <> 'admin' then
    raise exception 'Permission denied: role % may not settle distributor claims', v_role
      using errcode = '42501';
  end if;

  if v_actor_id is null then
    raise exception 'Permission denied: no authenticated user for the current session'
      using errcode = '42501';
  end if;

  -- 4.2 Validation ------------------------------------------------------------
  if p_buyer_id is null then
    raise exception 'p_buyer_id is required' using errcode = '22023';
  end if;

  if p_claim_month is null then
    raise exception 'A claim month is required' using errcode = '22023';
  end if;

  v_payment_reference := btrim(coalesce(p_payment_reference, ''));

  if v_payment_reference = '' then
    raise exception 'A payment reference is required to settle distributor claims'
      using errcode = '22023';
  end if;

  if length(v_payment_reference) > 160 then
    raise exception 'Payment reference must be 160 characters or fewer'
      using errcode = '22023';
  end if;

  v_notes := nullif(btrim(coalesce(p_notes, '')), '');

  select *
  into v_buyer
  from public.buyers
  where id = p_buyer_id
  for share;

  if not found then
    raise exception 'Buyer % does not exist', p_buyer_id using errcode = '23503';
  end if;

  if v_buyer.buyer_type <> 'distributor' then
    raise exception 'Distributor claims can only be settled for a distributor buyer'
      using errcode = '22023';
  end if;

  v_claim_month := date_trunc('month', p_claim_month)::date;

  -- 4.3 Lock every pending claim for this distributor / month -----------------
  perform 1
  from public.distributor_claims dc
  where dc.buyer_id = p_buyer_id
    and dc.claim_month = v_claim_month
    and dc.status = 'pending'
  order by dc.id asc
  for update;

  select
    count(*)::integer,
    coalesce(sum(dc.rupee_variance), 0)::numeric(14, 2)
  into v_count, v_net_variance
  from public.distributor_claims dc
  where dc.buyer_id = p_buyer_id
    and dc.claim_month = v_claim_month
    and dc.status = 'pending';

  if v_count = 0 then
    raise exception 'No pending distributor claims found for this distributor and month'
      using errcode = '22023';
  end if;

  -- 4.4 Record the append-only settlement header ------------------------------
  insert into public.distributor_claim_settlements as s (
    buyer_id,
    claim_month,
    claim_count,
    net_variance_amount,
    payment_reference,
    notes,
    settled_by
  )
  values (
    p_buyer_id,
    v_claim_month,
    v_count,
    v_net_variance,
    v_payment_reference,
    v_notes,
    v_actor_id
  )
  returning s.id, s.settlement_number, s.settled_at
  into v_settlement_id, v_settlement_number, v_settled_at;

  -- 4.5 Stamp every locked claim ---------------------------------------------
  update public.distributor_claims dc
  set status = 'settled',
      settlement_id = v_settlement_id,
      settled_by = v_actor_id,
      settled_at = v_settled_at,
      payment_reference = v_payment_reference,
      settlement_notes = v_notes
  where dc.buyer_id = p_buyer_id
    and dc.claim_month = v_claim_month
    and dc.status = 'pending';

  return query
  select
    v_settlement_id,
    v_settlement_number,
    v_count,
    v_net_variance,
    v_settled_at;
end;
$$;

comment on function public.settle_distributor_claim(uuid, date, text, text) is
  'Admin-only atomic monthly settlement: locks the distributor, locks every pending claim for the normalized claim month in id order, records an append-only distributor_claim_settlements header (CLM-YYYY-NNNN) with the signed net variance and stamps every claim as settled. Raises 22023 when no pending claims exist, for a non-distributor buyer or for a blank payment reference.';

revoke all on function public.settle_distributor_claim(uuid, date, text, text) from public;
revoke all on function public.settle_distributor_claim(uuid, date, text, text) from anon;
grant execute on function public.settle_distributor_claim(uuid, date, text, text) to authenticated;

commit;
