-- ============================================================================
-- 0016_sprint7_rls_and_orders_rpcs.sql
-- Sprint 7 (Backend) — Orders RLS + the atomic order / FEFO dispatch RPCs.
--
-- TARGET: anita-aromatics-testing ONLY. Never run against production.
-- HOW TO RUN: run 0015 first, then paste this file into the SQL Editor.
--
-- Access model:
--   admin  : SELECT on orders / order_items / order_dispatch_allocations,
--            read/write on channel_sku_mappings and EXECUTE on every Sprint 7 RPC
--   editor : identical to admin for this module
--   viewer : no access at all (Overall Inventory only)
--
-- There is NO direct INSERT/UPDATE/DELETE grant on orders, order_items or
-- order_dispatch_allocations for any API role: every write goes through the
-- SECURITY DEFINER RPCs below.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. RLS for the Sprint 7 tables
-- ----------------------------------------------------------------------------
alter table public.channel_sku_mappings enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_dispatch_allocations enable row level security;

revoke all on public.channel_sku_mappings from anon;
revoke all on public.orders from anon;
revoke all on public.order_items from anon;
revoke all on public.order_dispatch_allocations from anon;

-- TRUNCATE is never part of the API surface.
revoke truncate on public.channel_sku_mappings from public, anon, authenticated;
revoke truncate on public.orders from public, anon, authenticated;
revoke truncate on public.order_items from public, anon, authenticated;
revoke truncate on public.order_dispatch_allocations from public, anon, authenticated;

-- channel_sku_mappings is a normal masters-style table.
grant select, insert, update, delete on public.channel_sku_mappings to authenticated;

-- Orders are read-only at the table level: writes are RPC-only.
revoke insert, update, delete on public.orders from authenticated;
revoke insert, update, delete on public.order_items from authenticated;
revoke insert, update, delete on public.order_dispatch_allocations from authenticated;

grant select on public.orders to authenticated;
grant select on public.order_items to authenticated;
grant select on public.order_dispatch_allocations to authenticated;

-- channel_sku_mappings -------------------------------------------------------
drop policy if exists channel_sku_mappings_staff_all on public.channel_sku_mappings;
create policy channel_sku_mappings_staff_all
  on public.channel_sku_mappings
  for all
  to authenticated
  using (public.get_my_role() in ('admin', 'editor'))
  with check (public.get_my_role() in ('admin', 'editor'));

-- orders ---------------------------------------------------------------------
drop policy if exists orders_staff_read on public.orders;
create policy orders_staff_read
  on public.orders
  for select
  to authenticated
  using (public.get_my_role() in ('admin', 'editor'));

-- order_items ----------------------------------------------------------------
drop policy if exists order_items_staff_read on public.order_items;
create policy order_items_staff_read
  on public.order_items
  for select
  to authenticated
  using (public.get_my_role() in ('admin', 'editor'));

-- order_dispatch_allocations -------------------------------------------------
drop policy if exists order_dispatch_allocations_staff_read
  on public.order_dispatch_allocations;
create policy order_dispatch_allocations_staff_read
  on public.order_dispatch_allocations
  for select
  to authenticated
  using (public.get_my_role() in ('admin', 'editor'));

-- No viewer policy: viewers see 0 rows in all four tables.

-- ----------------------------------------------------------------------------
-- 2. Private FEFO allocation helpers
--
-- Both helpers receive a running `remaining` JSONB map so multiple order lines
-- that need the same product batch, shared pack-on-order component or shared
-- packaging material never double-count the same stock. They are internal only
-- (REVOKE below); the public RPCs call them.
-- ----------------------------------------------------------------------------
create or replace function public._allocate_fefo_product(
  p_product_id  uuid,
  p_location_id uuid,
  p_required    integer,
  p_remaining   jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_remaining   jsonb := coalesce(p_remaining, '{}'::jsonb);
  v_left        integer := greatest(coalesce(p_required, 0), 0);
  v_batch       record;
  v_key         text;
  v_avail       integer;
  v_take        integer;
  v_allocations jsonb := '[]'::jsonb;
begin
  if v_left <= 0 then
    return jsonb_build_object('remaining', v_remaining, 'allocations', v_allocations, 'shortage', 0);
  end if;

  for v_batch in
    select
      b.id,
      b.batch_number,
      b.expiry_date,
      b.batch_mrp,
      coalesce(sb.available, 0) as available
    from public.batches b
    left join public.stock_balances sb
      on sb.item_type = 'product'
     and sb.item_id = b.product_id
     and sb.batch_id = b.id
     and sb.location_id = p_location_id
    where b.product_id = p_product_id
      and b.expiry_date >= current_date
    order by b.expiry_date asc, b.id asc
  loop
    exit when v_left <= 0;

    v_key := 'product:' || p_product_id::text || ':' || v_batch.id::text;

    if jsonb_exists(v_remaining, v_key) then
      v_avail := coalesce((v_remaining ->> v_key)::integer, 0);
    else
      v_avail := greatest(coalesce(v_batch.available, 0), 0);
    end if;

    if v_avail <= 0 then
      continue;
    end if;

    v_take := least(v_avail, v_left);
    v_remaining := jsonb_set(v_remaining, array[v_key], to_jsonb(v_avail - v_take), true);
    v_left := v_left - v_take;

    v_allocations := v_allocations || jsonb_build_array(
      jsonb_build_object(
        'batch_id', v_batch.id,
        'batch_number', v_batch.batch_number,
        'expiry_date', v_batch.expiry_date,
        'batch_mrp', v_batch.batch_mrp,
        'quantity', v_take
      )
    );
  end loop;

  return jsonb_build_object(
    'remaining', v_remaining,
    'allocations', v_allocations,
    'shortage', greatest(v_left, 0)
  );
end;
$$;

comment on function public._allocate_fefo_product(uuid, uuid, integer, jsonb) is
  'Internal FEFO picker: walks non-expired product batches ordered expiry_date asc, batch_id asc, respects the running remaining map and returns allocations + shortage. Not callable by API roles.';

revoke all on function public._allocate_fefo_product(uuid, uuid, integer, jsonb) from public;
revoke all on function public._allocate_fefo_product(uuid, uuid, integer, jsonb) from anon;
revoke all on function public._allocate_fefo_product(uuid, uuid, integer, jsonb) from authenticated;

create or replace function public._allocate_fefo_packaging(
  p_packaging_material_id uuid,
  p_location_id           uuid,
  p_required              integer,
  p_remaining             jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_remaining jsonb := coalesce(p_remaining, '{}'::jsonb);
  v_required  integer := greatest(coalesce(p_required, 0), 0);
  v_key       text;
  v_avail     integer;
  v_take      integer;
begin
  v_key := 'packaging:' || p_packaging_material_id::text;

  if jsonb_exists(v_remaining, v_key) then
    v_avail := coalesce((v_remaining ->> v_key)::integer, 0);
  else
    select coalesce(sum(sb.available), 0)::integer
    into v_avail
    from public.stock_balances sb
    where sb.item_type = 'packaging'
      and sb.item_id = p_packaging_material_id
      and sb.location_id = p_location_id;

    v_avail := greatest(coalesce(v_avail, 0), 0);
  end if;

  v_take := least(v_avail, v_required);

  if v_take > 0 then
    v_remaining := jsonb_set(v_remaining, array[v_key], to_jsonb(v_avail - v_take), true);
  end if;

  return jsonb_build_object(
    'remaining', v_remaining,
    'quantity', v_take,
    'shortage', greatest(v_required - v_take, 0),
    'available', v_avail
  );
end;
$$;

comment on function public._allocate_fefo_packaging(uuid, uuid, integer, jsonb) is
  'Internal pack-on-order packaging picker: reads packaging availability at the dispatch location, respects the shared running remaining map and returns quantity + shortage. Not callable by API roles.';

revoke all on function public._allocate_fefo_packaging(uuid, uuid, integer, jsonb) from public;
revoke all on function public._allocate_fefo_packaging(uuid, uuid, integer, jsonb) from anon;
revoke all on function public._allocate_fefo_packaging(uuid, uuid, integer, jsonb) from authenticated;

-- ----------------------------------------------------------------------------
-- 3. create_order_with_items()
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
  v_offer           public.offers;
  v_order_id        uuid;
  v_order_number    text;
  v_product_id      uuid;
  v_offer_id        uuid;
  v_billed          integer;
  v_free            integer;
  v_unit_mrp        numeric(12, 2);
  v_extra           numeric(5, 2);
  v_final           numeric(5, 2);
  v_money_text      text;
  v_amount          numeric;
  v_seen_product    text[] := '{}';
  v_offer_product   uuid;
  v_offer_buyer     public.buyer_type;
  v_offer_active    boolean;
  v_offer_from      date;
  v_offer_to        date;
begin
  -- 3.1 Authorisation ---------------------------------------------------------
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

  -- 3.2 Header validation -----------------------------------------------------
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

  -- 3.3 Channel vs buyer / location compatibility ----------------------------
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

  -- 3.4 Items -----------------------------------------------------------------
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

    if (v_item ->> 'free_quantity') is null then
      v_free := 0;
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

    -- applied offer -----------------------------------------------------------
    v_offer_id := null;

    if (v_item ->> 'applied_offer_id') is not null
       and btrim(v_item ->> 'applied_offer_id') <> ''
    then
      begin
        v_offer_id := (v_item ->> 'applied_offer_id')::uuid;
      exception
        when others then
          raise exception 'applied_offer_id must be a valid UUID' using errcode = '22023';
      end;

      select applicable_product_id, applicable_buyer_type, is_active, valid_from, valid_to
      into v_offer_product, v_offer_buyer, v_offer_active, v_offer_from, v_offer_to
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

    -- discounts ---------------------------------------------------------------
    v_extra := 0;

    if (v_item ->> 'extra_discount_pct') is not null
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

  -- 3.5 Totals are owned by the database --------------------------------------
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
  'Creates a pending order and its lines atomically. Validates channel/buyer/location compatibility, sellable products, finite money, offers and discounts, then persists the generated line totals and header totals. Admin/editor only.';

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
-- 4. cancel_order()
-- ----------------------------------------------------------------------------
create or replace function public.cancel_order(
  p_order_id uuid,
  p_reason   text
)
returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role     public.user_role := public.get_my_role();
  v_actor_id uuid := auth.uid();
  v_order    public.orders;
begin
  -- 4.1 Authorisation ---------------------------------------------------------
  if v_role is null then
    raise exception 'Permission denied: no active staff profile for the current session'
      using errcode = '42501';
  end if;

  if v_role not in ('admin', 'editor') then
    raise exception 'Permission denied: role % may not cancel orders', v_role
      using errcode = '42501';
  end if;

  if v_actor_id is null then
    raise exception 'Permission denied: no authenticated user for the current session'
      using errcode = '42501';
  end if;

  -- 4.2 Lock and validate -----------------------------------------------------
  select *
  into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order % does not exist', p_order_id using errcode = '23503';
  end if;

  if v_order.status <> 'pending' then
    raise exception 'Only pending orders can be cancelled (current status: %)',
      v_order.status
      using errcode = '22023';
  end if;

  if btrim(coalesce(p_reason, '')) = '' then
    raise exception 'A cancellation reason is required' using errcode = '22023';
  end if;

  update public.orders
  set status = 'cancelled',
      cancelled_by = v_actor_id,
      cancelled_at = now(),
      cancellation_reason = btrim(p_reason)
  where id = p_order_id
  returning * into v_order;

  return v_order;
end;
$$;

comment on function public.cancel_order(uuid, text) is
  'Cancels a pending order with a mandatory trimmed reason. Dispatched/cancelled orders cannot be cancelled again. Admin/editor only.';

revoke all on function public.cancel_order(uuid, text) from public;
revoke all on function public.cancel_order(uuid, text) from anon;
grant execute on function public.cancel_order(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. get_fefo_suggested_batches()
--    Read-only FEFO / pack-on-order preview for a pending order.
-- ----------------------------------------------------------------------------
create or replace function public.get_fefo_suggested_batches(
  p_order_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role                public.user_role := public.get_my_role();
  v_order               public.orders;
  v_item                public.order_items;
  v_product             public.products;
  v_component           record;
  v_link                record;
  v_alloc               jsonb;
  v_alloc_result        jsonb;
  v_remaining           jsonb := '{}'::jsonb;
  v_lines               jsonb := '[]'::jsonb;
  v_packaging           jsonb := '[]'::jsonb;
  v_line_allocations    jsonb;
  v_line_shortage       integer;
  v_required            integer;
  v_shortage            integer;
  v_pack_shortage       integer;
  v_component_count     integer;
  v_can_dispatch        boolean := true;
begin
  -- 5.1 Authorisation ---------------------------------------------------------
  if v_role is null then
    raise exception 'Permission denied: no active staff profile for the current session'
      using errcode = '42501';
  end if;

  if v_role not in ('admin', 'editor') then
    raise exception 'Permission denied: role % may not preview order dispatch', v_role
      using errcode = '42501';
  end if;

  -- 5.2 Read the pending order ------------------------------------------------
  select *
  into v_order
  from public.orders
  where id = p_order_id;

  if not found then
    raise exception 'Order % does not exist', p_order_id using errcode = '23503';
  end if;

  if v_order.status <> 'pending' then
    raise exception 'Only pending orders can be prepared for dispatch (current status: %)',
      v_order.status
      using errcode = '22023';
  end if;

  for v_item in
    select *
    from public.order_items
    where order_id = p_order_id
    order by created_at asc, id asc
  loop
    select *
    into v_product
    from public.products
    where id = v_item.product_id;

    if not found then
      raise exception 'Product % does not exist', v_item.product_id using errcode = '23503';
    end if;

    v_line_allocations := '[]'::jsonb;
    v_line_shortage := 0;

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
        v_component_count := v_component_count + 1;

        if v_component.qty_per_kit::bigint * v_item.total_quantity > 100000000 then
          raise exception 'Required quantity for component % is too large', v_component.sku_code
            using errcode = '22023';
        end if;

        v_required := v_component.qty_per_kit * v_item.total_quantity;

        v_alloc_result := public._allocate_fefo_product(
          v_component.component_product_id,
          v_order.fulfilled_from_location_id,
          v_required,
          v_remaining
        );
        v_remaining := v_alloc_result -> 'remaining';
        v_shortage := coalesce((v_alloc_result ->> 'shortage')::integer, 0);
        v_line_shortage := v_line_shortage + v_shortage;

        if v_shortage > 0 then
          v_can_dispatch := false;
        end if;

        for v_alloc in
          select * from jsonb_array_elements(coalesce(v_alloc_result -> 'allocations', '[]'::jsonb))
        loop
          v_line_allocations := v_line_allocations || jsonb_build_array(
            jsonb_build_object(
              'product_id', v_component.component_product_id,
              'sku_code', v_component.sku_code,
              'product_name', v_component.name,
              'batch_id', v_alloc ->> 'batch_id',
              'batch_number', v_alloc ->> 'batch_number',
              'expiry_date', v_alloc ->> 'expiry_date',
              'batch_mrp', v_alloc -> 'batch_mrp',
              'quantity', (v_alloc ->> 'quantity')::integer
            )
          );
        end loop;
      end loop;

      if v_component_count = 0 then
        v_line_shortage := v_line_shortage + v_item.total_quantity;
        v_can_dispatch := false;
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
        if v_link.qty_per_unit::bigint * v_item.total_quantity > 100000000 then
          raise exception 'Required packaging quantity for % is too large', v_link.packaging_code
            using errcode = '22023';
        end if;

        v_required := v_link.qty_per_unit * v_item.total_quantity;

        v_alloc_result := public._allocate_fefo_packaging(
          v_link.packaging_material_id,
          v_order.fulfilled_from_location_id,
          v_required,
          v_remaining
        );
        v_remaining := v_alloc_result -> 'remaining';
        v_pack_shortage := coalesce((v_alloc_result ->> 'shortage')::integer, 0);
        v_line_shortage := v_line_shortage + v_pack_shortage;

        if v_pack_shortage > 0 then
          v_can_dispatch := false;
        end if;

        v_packaging := v_packaging || jsonb_build_array(
          jsonb_build_object(
            'order_item_id', v_item.id,
            'product_id', v_product.id,
            'packaging_material_id', v_link.packaging_material_id,
            'packaging_code', v_link.packaging_code,
            'name', v_link.name,
            'required_qty', v_required,
            'available_qty', (v_alloc_result ->> 'available')::integer,
            'shortage_qty', v_pack_shortage,
            'sufficient', v_pack_shortage = 0
          )
        );
      end loop;

    else
      v_required := v_item.total_quantity;

      v_alloc_result := public._allocate_fefo_product(
        v_product.id,
        v_order.fulfilled_from_location_id,
        v_required,
        v_remaining
      );
      v_remaining := v_alloc_result -> 'remaining';
      v_line_shortage := coalesce((v_alloc_result ->> 'shortage')::integer, 0);

      if v_line_shortage > 0 then
        v_can_dispatch := false;
      end if;

      for v_alloc in
        select * from jsonb_array_elements(coalesce(v_alloc_result -> 'allocations', '[]'::jsonb))
      loop
        v_line_allocations := v_line_allocations || jsonb_build_array(
          jsonb_build_object(
            'product_id', v_product.id,
            'sku_code', v_product.sku_code,
            'product_name', v_product.name,
            'batch_id', v_alloc ->> 'batch_id',
            'batch_number', v_alloc ->> 'batch_number',
            'expiry_date', v_alloc ->> 'expiry_date',
            'batch_mrp', v_alloc -> 'batch_mrp',
            'quantity', (v_alloc ->> 'quantity')::integer
          )
        );
      end loop;
    end if;

    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object(
        'order_item_id', v_item.id,
        'product_id', v_product.id,
        'sku_code', v_product.sku_code,
        'product_name', v_product.name,
        'product_type', v_product.product_type,
        'kit_packing_mode', v_product.kit_packing_mode,
        'billed_quantity', v_item.billed_quantity,
        'free_quantity', v_item.free_quantity,
        'total_quantity', v_item.total_quantity,
        'unit_mrp', v_item.unit_mrp,
        'product_allocations', v_line_allocations,
        'shortage_qty', v_line_shortage,
        'can_fulfil', v_line_shortage = 0
      )
    );
  end loop;

  return jsonb_build_object(
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'fulfilled_from_location_id', v_order.fulfilled_from_location_id,
    'can_dispatch', v_can_dispatch,
    'lines', v_lines,
    'packaging_requirements', v_packaging
  );
end;
$$;

comment on function public.get_fefo_suggested_batches(uuid) is
  'Read-only FEFO preview for a pending order. Tracks remaining availability across every line so shared SKUs, pack-on-order components and packaging are never double-counted. Admin/editor only.';

revoke all on function public.get_fefo_suggested_batches(uuid) from public;
revoke all on function public.get_fefo_suggested_batches(uuid) from anon;
grant execute on function public.get_fefo_suggested_batches(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. dispatch_order()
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
  v_slot              record;
  v_alloc_result      jsonb;
  v_remaining         jsonb := '{}'::jsonb;
  v_product_alloc     jsonb := '[]'::jsonb;
  v_packaging_alloc   jsonb := '[]'::jsonb;
  v_components_by_line jsonb := '[]'::jsonb;
  v_packaging_by_line  jsonb := '[]'::jsonb;
  v_slots             jsonb := '[]'::jsonb;
  v_required          integer;
  v_shortage          integer;
  v_quantity          integer;
  v_sum               integer;
  v_component_count   integer;
  v_mov_id            uuid;
  v_now               timestamptz := now();
  v_dispatch_date     date;
  v_latest_date       date;
  v_weighted          numeric(12, 2);
  v_order_item_id     uuid;
  v_product_id        uuid;
  v_batch_id          uuid;
  v_seen              text[] := '{}';
  v_key               text;
  v_note              text;
begin
  -- 6.1 Authorisation ---------------------------------------------------------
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

  -- 6.2 Lock the order and verify the dispatch location -----------------------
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

  -- 6.3 Lock the buyer and snapshot every touched stock slot ------------------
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
    select *
    into v_product
    from public.products
    where id = v_item.product_id
    for key share;

    if not found then
      raise exception 'Product % does not exist', v_item.product_id using errcode = '23503';
    end if;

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
        for key share;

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

  -- 6.4 Advisory-lock every distinct stock slot in deterministic order ---------
  for v_slot in
    select distinct item_type, item_id
    from jsonb_to_recordset(v_slots) as s(item_type text, item_id uuid)
    order by item_type asc, item_id asc
  loop
    perform pg_advisory_xact_lock(
      hashtext('stock:' || v_slot.item_id::text || ':' || v_order.fulfilled_from_location_id::text)
    );
  end loop;

  -- 6.5 Resolve allocations ---------------------------------------------------
  if p_allocations is null then
    -- Auto-FEFO across the whole order: the running v_remaining map guarantees
    -- shared SKUs/components/packaging are never double-counted.
    for v_item in
      select id, product_id, total_quantity
      from public.order_items
      where order_id = p_order_id
      order by id asc
    loop
      select *
      into v_product
      from public.products
      where id = v_item.product_id;

      if v_product.product_type = 'combo_kit'
         and v_product.kit_packing_mode = 'pack_on_order'
      then
        for v_component in
          select *
          from jsonb_to_recordset(v_components_by_line) as c(
            order_item_id uuid,
            component_product_id uuid,
            qty_per_kit integer,
            sku_code text,
            product_name text
          )
          where c.order_item_id = v_item.id
          order by c.component_product_id
        loop
          v_required := v_component.qty_per_kit * v_item.total_quantity;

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
                'order_item_id', v_item.id,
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
          where p.order_item_id = v_item.id
          order by p.packaging_material_id
        loop
          v_required := v_link.qty_per_unit * v_item.total_quantity;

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
              'order_item_id', v_item.id,
              'packaging_material_id', v_link.packaging_material_id,
              'quantity', (v_alloc_result ->> 'quantity')::integer
            )
          );
        end loop;

      else
        v_required := v_item.total_quantity;

        v_alloc_result := public._allocate_fefo_product(
          v_product.id,
          v_order.fulfilled_from_location_id,
          v_required,
          v_remaining
        );
        v_remaining := v_alloc_result -> 'remaining';
        v_shortage := coalesce((v_alloc_result ->> 'shortage')::integer, 0);

        if v_shortage > 0 then
          raise exception 'Insufficient stock: % (%) requires % but only % available at the dispatch location',
            v_product.sku_code,
            v_product.name,
            v_required,
            v_required - v_shortage
            using errcode = 'P0001';
        end if;

        for v_alloc in
          select * from jsonb_array_elements(coalesce(v_alloc_result -> 'allocations', '[]'::jsonb))
        loop
          v_product_alloc := v_product_alloc || jsonb_build_array(
            jsonb_build_object(
              'order_item_id', v_item.id,
              'product_id', v_product.id,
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
    for v_item in
      select id, product_id, total_quantity
      from public.order_items
      where order_id = p_order_id
      order by id asc
    loop
      select *
      into v_product
      from public.products
      where id = v_item.product_id;

      if v_product.product_type = 'combo_kit'
         and v_product.kit_packing_mode = 'pack_on_order'
      then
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
          where a.order_item_id = v_item.id
            and not exists (
              select 1
              from jsonb_to_recordset(v_components_by_line) as c(
                order_item_id uuid,
                component_product_id uuid,
                qty_per_kit integer,
                sku_code text,
                product_name text
              )
              where c.order_item_id = v_item.id
                and c.component_product_id = a.product_id
            )
        ) then
          raise exception 'Order item % may only allocate its pack-on-order components', v_item.id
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
          where c.order_item_id = v_item.id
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
          where a.order_item_id = v_item.id
            and a.product_id = v_component.component_product_id;

          v_required := v_component.qty_per_kit * v_item.total_quantity;

          if v_sum <> v_required then
            raise exception 'Component % requires % units for order item % but % were allocated',
              v_component.sku_code, v_required, v_item.id, v_sum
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
          where p.order_item_id = v_item.id
          order by p.packaging_material_id
        loop
          v_required := v_link.qty_per_unit * v_item.total_quantity;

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
              'order_item_id', v_item.id,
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
          where a.order_item_id = v_item.id
            and a.product_id <> v_product.id
        ) then
          raise exception 'Order item % may only allocate product %', v_item.id, v_product.sku_code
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
        where a.order_item_id = v_item.id;

        if v_sum <> v_item.total_quantity then
          raise exception 'Order item % requires % units but % were allocated',
            v_item.id, v_item.total_quantity, v_sum
            using errcode = '22023';
        end if;
      end if;
    end loop;
  end if;

  -- 6.6 Post product dispatch movements + immutable allocations --------------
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

  -- 6.7 Post pack-on-order packaging deductions ------------------------------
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

  -- 6.8 B2B batch-MRP pricing alignment ---------------------------------------
  -- B2B channels re-price every non-pack-on-order line from the actual batches
  -- dispatched (weighted average MRP). Marketplace channels and pack-on-order
  -- kits keep the price booked on the order.
  if v_order.channel in ('in_house', 'rupyz', 'distributor_direct') then
    for v_item in
      select
        oi.id,
        p.product_type,
        p.kit_packing_mode
      from public.order_items oi
      join public.products p on p.id = oi.product_id
      where oi.order_id = p_order_id
      order by oi.id asc
    loop
      if v_item.product_type = 'combo_kit'
         and v_item.kit_packing_mode = 'pack_on_order'
      then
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
      where a.order_item_id = v_item.id;

      if v_weighted is not null then
        update public.order_items
        set unit_mrp = v_weighted
        where id = v_item.id;
      end if;
    end loop;
  end if;

  -- 6.9 Persist the header totals from the (possibly re-priced) lines ---------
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

  -- 6.10 Transition the order ------------------------------------------------
  update public.orders
  set status = 'dispatched',
      dispatched_by = v_actor_id,
      dispatched_at = v_now,
      awb_number = coalesce(nullif(btrim(coalesce(p_awb_number, '')), ''), awb_number),
      notes = coalesce(nullif(btrim(coalesce(p_notes, '')), ''), notes)
  where id = p_order_id
  returning * into v_order;

  -- 6.11 B2B / D2C reorder tracking ------------------------------------------
  v_dispatch_date := (v_now at time zone 'Asia/Kolkata')::date;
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
  'Dispatches a pending order atomically: advisory-locks every touched stock slot, resolves auto-FEFO or validated manual batch allocations, posts dispatch / packaging_used ledger rows, snapshots order_dispatch_allocations, re-prices B2B lines from actual batch MRP, recomputes totals, advances the order and updates buyer reorder tracking. Admin/editor only.';

revoke all on function public.dispatch_order(uuid, jsonb, text, text) from public;
revoke all on function public.dispatch_order(uuid, jsonb, text, text) from anon;
grant execute on function public.dispatch_order(uuid, jsonb, text, text) to authenticated;

commit;
