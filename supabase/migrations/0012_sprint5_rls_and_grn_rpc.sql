-- ============================================================================
-- 0012_sprint5_rls_and_grn_rpc.sql
-- Sprint 5 (Backend) — GRN RLS + atomic submit_grn() (Manual Safety Gate #2)
--
-- TARGET: anita-aromatics-testing ONLY. Never run against production.
-- HOW TO RUN: run 0011 first, then paste this file into the SQL Editor.
--
-- Access model:
--   admin  : SELECT on goods_receipt_notes / grn_items / grn_packaging_deductions
--            and EXECUTE on submit_grn()
--   editor : SELECT on the three GRN tables and EXECUTE on submit_grn()
--   viewer : no access at all (Overall Inventory only)
--
-- There is NO direct INSERT/UPDATE/DELETE grant on the GRN tables for any API
-- role: every write must go through submit_grn(), which books the receipt,
-- moves the stock and deducts factory packaging in one transaction.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. RLS for the GRN tables
-- ----------------------------------------------------------------------------
alter table public.goods_receipt_notes enable row level security;
alter table public.grn_items enable row level security;
alter table public.grn_packaging_deductions enable row level security;

revoke all on public.goods_receipt_notes from anon;
revoke all on public.grn_items from anon;
revoke all on public.grn_packaging_deductions from anon;

-- Read-only grants: writes are RPC-only.
grant select on public.goods_receipt_notes to authenticated;
grant select on public.grn_items to authenticated;
grant select on public.grn_packaging_deductions to authenticated;

-- goods_receipt_notes --------------------------------------------------------
drop policy if exists goods_receipt_notes_staff_read on public.goods_receipt_notes;
create policy goods_receipt_notes_staff_read
  on public.goods_receipt_notes
  for select
  to authenticated
  using (public.get_my_role() in ('admin', 'editor'));

-- grn_items ------------------------------------------------------------------
drop policy if exists grn_items_staff_read on public.grn_items;
create policy grn_items_staff_read
  on public.grn_items
  for select
  to authenticated
  using (public.get_my_role() in ('admin', 'editor'));

-- grn_packaging_deductions ---------------------------------------------------
drop policy if exists grn_packaging_deductions_staff_read
  on public.grn_packaging_deductions;
create policy grn_packaging_deductions_staff_read
  on public.grn_packaging_deductions
  for select
  to authenticated
  using (public.get_my_role() in ('admin', 'editor'));

-- No viewer policy: viewers see 0 rows.

-- ----------------------------------------------------------------------------
-- 1b. Gate 2 integrity: received_qty is RPC-only
-- ----------------------------------------------------------------------------
-- purchase_order_items keeps its SELECT/INSERT/DELETE grants from 0010, but
-- UPDATE is narrowed to the non-receipt columns. Only submit_grn() (SECURITY
-- DEFINER) may write received_qty; validate_purchase_order_item() additionally
-- requires the transaction context flag and a matching GRN ledger sum.
revoke update on public.purchase_order_items from authenticated;

grant update (
  purchase_order_id,
  item_type,
  item_id,
  ordered_qty,
  unit_price,
  gst_pct,
  hsn_code,
  updated_at
) on public.purchase_order_items to authenticated;

-- ----------------------------------------------------------------------------
-- 2. submit_grn() — Manual Safety Gate #2
-- ----------------------------------------------------------------------------
create or replace function public.submit_grn(
  p_purchase_order_id       uuid,
  p_received_date           date,
  p_supplier_invoice_number text default null,
  p_notes                   text default null,
  p_items                   jsonb default '[]'::jsonb
)
returns table (
  grn_id     uuid,
  grn_number text,
  po_status  public.po_status
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_role                public.user_role := public.get_my_role();
  v_actor_id            uuid := auth.uid();
  v_po                  public.purchase_orders;
  v_po_item             public.purchase_order_items;
  v_product             public.products;
  v_material            public.packaging_materials;
  v_existing_batch      public.batches;
  v_line                record;
  v_ded                 record;
  v_item                jsonb;
  v_lines               jsonb := '[]'::jsonb;
  v_deductions          jsonb := '[]'::jsonb;
  v_seen                uuid[] := '{}';
  v_po_item_id          uuid;
  v_item_id             uuid;
  v_received            integer;
  v_damaged             integer;
  v_wastage             integer;
  v_batch_number        text;
  v_mfg_date            date;
  v_expiry_date         date;
  v_batch_mrp           numeric(10, 2);
  v_batch_mrp_text      text;
  v_batch_id            uuid;
  v_grn_id              uuid;
  v_grn_number          text;
  v_expected_item_type  public.item_type;
  v_factory_location_id uuid;
  v_factory_active      boolean;
  v_location_active     boolean;
  v_supplier_active     boolean;
  v_supplier_location   uuid;
  v_available           integer;
  v_used_mov_id         uuid;
  v_wastage_mov_id      uuid;
  v_next_status         public.po_status;
  v_total_lines         integer;
  v_fully_received      integer;
  v_any_received        integer;
begin
  -- 2.1 Authorisation ---------------------------------------------------------
  if v_role is null then
    raise exception 'Permission denied: no active staff profile for the current session'
      using errcode = '42501';
  end if;

  if v_role not in ('admin', 'editor') then
    raise exception 'Permission denied: role % may not submit a goods receipt note', v_role
      using errcode = '42501';
  end if;

  if v_actor_id is null then
    raise exception 'Permission denied: no authenticated user for the current session'
      using errcode = '42501';
  end if;

  -- 2.2 Lock and validate the purchase order ---------------------------------
  select *
  into v_po
  from public.purchase_orders
  where id = p_purchase_order_id
  for update;

  if not found then
    raise exception 'Purchase order % does not exist', p_purchase_order_id
      using errcode = '23503';
  end if;

  if v_po.status not in ('sent', 'partially_received') then
    raise exception 'Only sent or partially received purchase orders can be received via GRN (current status: %)',
      v_po.status
      using errcode = '22023';
  end if;

  -- 2.3 Header dates and counterparty ---------------------------------------
  if p_received_date is null then
    raise exception 'A received date is required for a goods receipt note'
      using errcode = '22023';
  end if;

  if p_received_date < v_po.order_date then
    raise exception 'Received date % cannot be before the purchase order date %',
      p_received_date, v_po.order_date
      using errcode = '22023';
  end if;

  select is_active
  into v_location_active
  from public.storage_locations
  where id = v_po.delivery_location_id;

  if not found then
    raise exception 'Storage location % does not exist', v_po.delivery_location_id
      using errcode = '23503';
  end if;

  if not v_location_active then
    raise exception 'Delivery location % is inactive; update the purchase order first',
      v_po.delivery_location_id
      using errcode = '22023';
  end if;

  v_expected_item_type := case v_po.po_type
    when 'finished_goods' then 'product'::public.item_type
    else 'packaging'::public.item_type
  end;

  v_factory_location_id := null;

  if v_po.po_type = 'finished_goods' then
    select linked_location_id, is_active
    into v_supplier_location, v_supplier_active
    from public.suppliers
    where id = v_po.supplier_id;

    if not found then
      raise exception 'Supplier % does not exist', v_po.supplier_id
        using errcode = '23503';
    end if;

    if not v_supplier_active then
      raise exception 'Supplier % is inactive; update the purchase order first', v_po.supplier_id
        using errcode = '22023';
    end if;

    if v_supplier_location is null then
      raise exception 'Supplier % does not have a linked factory location', v_po.supplier_id
        using errcode = '22023';
    end if;

    select is_active
    into v_factory_active
    from public.storage_locations
    where id = v_supplier_location;

    if not found then
      raise exception 'Factory location % does not exist', v_supplier_location
        using errcode = '23503';
    end if;

    if not v_factory_active then
      raise exception 'Factory location % is inactive; update the supplier first',
        v_supplier_location
        using errcode = '22023';
    end if;

    v_factory_location_id := v_supplier_location;
  end if;

  -- 2.4 Validate the submitted lines ----------------------------------------
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items must be a JSON array' using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) = 0 then
    raise exception 'A goods receipt note needs at least one line item'
      using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    if (v_item ->> 'purchase_order_item_id') is null then
      raise exception 'Each GRN line requires purchase_order_item_id'
        using errcode = '22023';
    end if;

    begin
      v_po_item_id := (v_item ->> 'purchase_order_item_id')::uuid;
    exception
      when others then
        raise exception 'Each GRN line requires a valid purchase_order_item_id'
          using errcode = '22023';
    end;

    if v_po_item_id = any(v_seen) then
      raise exception 'Duplicate purchase order line % in the goods receipt note', v_po_item_id
        using errcode = '22023';
    end if;

    v_seen := array_append(v_seen, v_po_item_id);

    select *
    into v_po_item
    from public.purchase_order_items
    where id = v_po_item_id
      and purchase_order_id = p_purchase_order_id;

    if not found then
      raise exception 'Purchase order line % does not belong to purchase order %',
        v_po_item_id, p_purchase_order_id
        using errcode = '22023';
    end if;

    if v_po_item.item_type is distinct from v_expected_item_type then
      raise exception 'Purchase order line % does not match the purchase order type',
        v_po_item_id
        using errcode = '22023';
    end if;

    -- received_qty is mandatory; damaged/wastage default to zero.
    if (v_item ->> 'received_qty') is null
       or (v_item ->> 'received_qty') !~ '^[0-9]+$'
    then
      raise exception 'received_qty must be a non-negative whole number for line %',
        v_po_item_id
        using errcode = '22023';
    end if;

    v_received := (v_item ->> 'received_qty')::integer;

    if (v_item ->> 'damaged_qty') is null then
      v_damaged := 0;
    elsif (v_item ->> 'damaged_qty') !~ '^[0-9]+$' then
      raise exception 'damaged_qty must be a non-negative whole number for line %',
        v_po_item_id
        using errcode = '22023';
    else
      v_damaged := (v_item ->> 'damaged_qty')::integer;
    end if;

    if (v_item ->> 'packaging_wastage_qty') is null then
      v_wastage := 0;
    elsif (v_item ->> 'packaging_wastage_qty') !~ '^[0-9]+$' then
      raise exception 'packaging_wastage_qty must be a non-negative whole number for line %',
        v_po_item_id
        using errcode = '22023';
    else
      v_wastage := (v_item ->> 'packaging_wastage_qty')::integer;
    end if;

    if v_received + v_damaged <= 0 then
      raise exception 'Each GRN line must record at least one received or damaged unit (line %)',
        v_po_item_id
        using errcode = '22023';
    end if;

    if v_po_item.received_qty + v_received > v_po_item.ordered_qty then
      raise exception 'Received quantity exceeds remaining ordered quantity for line % (ordered %, already received %, submitting %)',
        v_po_item_id, v_po_item.ordered_qty, v_po_item.received_qty, v_received
        using errcode = '22023';
    end if;

    v_item_id := v_po_item.item_id;
    v_batch_number := null;
    v_mfg_date := null;
    v_expiry_date := null;
    v_batch_mrp := null;

    if v_po.po_type = 'finished_goods' then
      select *
      into v_product
      from public.products
      where id = v_item_id;

      if not found then
        raise exception 'Product % does not exist', v_item_id
          using errcode = '23503';
      end if;

      if v_product.product_type = 'combo_kit'
         and v_product.kit_packing_mode = 'pack_on_order'
      then
        raise exception 'Pack-on-order combo kits cannot be received via GRN; receive their components instead'
          using errcode = '22023';
      end if;

      v_batch_number := btrim(coalesce(v_item ->> 'batch_number', ''));

      if v_batch_number = '' then
        raise exception 'Batch number is required for product line %', v_po_item_id
          using errcode = '22023';
      end if;

      if coalesce(btrim(v_item ->> 'mfg_date'), '') <> '' then
        begin
          v_mfg_date := (v_item ->> 'mfg_date')::date;
        exception
          when others then
            raise exception 'mfg_date must be a valid YYYY-MM-DD date for line %',
              v_po_item_id
              using errcode = '22023';
        end;
      end if;

      if coalesce(btrim(v_item ->> 'expiry_date'), '') = '' then
        raise exception 'Expiry date is required for product line %', v_po_item_id
          using errcode = '22023';
      end if;

      begin
        v_expiry_date := (v_item ->> 'expiry_date')::date;
      exception
        when others then
          raise exception 'expiry_date must be a valid YYYY-MM-DD date for line %',
            v_po_item_id
            using errcode = '22023';
      end;

      if v_mfg_date is not null and v_expiry_date < v_mfg_date then
        raise exception 'Expiry date must be on or after the manufacture date for line %',
          v_po_item_id
          using errcode = '22023';
      end if;

      if coalesce(btrim(v_item ->> 'batch_mrp'), '') <> '' then
        v_batch_mrp_text := btrim(v_item ->> 'batch_mrp');

        -- Reject NaN / Infinity / -Infinity, negatives, scientific notation
        -- and more than two decimals before touching numeric at all.
        if v_batch_mrp_text !~ '^[0-9]+(\.[0-9]{1,2})?$' then
          raise exception 'batch_mrp must be a non-negative finite amount with at most 2 decimals for line %',
            v_po_item_id
            using errcode = '22023';
        end if;

        begin
          v_batch_mrp := v_batch_mrp_text::numeric(10, 2);
        exception
          when others then
            raise exception 'batch_mrp must be a valid amount for line %', v_po_item_id
              using errcode = '22023';
        end;
      end if;

      v_batch_mrp := coalesce(v_batch_mrp, v_product.default_mrp::numeric(10, 2));

      -- Belt and braces: numeric columns can legally hold NaN/Infinity, and a
      -- product default_mrp is not guaranteed to be finite.
      if v_batch_mrp = 'NaN'::numeric
         or v_batch_mrp in ('Infinity'::numeric, '-Infinity'::numeric)
      then
        raise exception 'Batch MRP must be a finite amount for line %', v_po_item_id
          using errcode = '22023';
      end if;

      if v_batch_mrp is null then
        raise exception 'Batch MRP is required for product line %', v_po_item_id
          using errcode = '22023';
      end if;

      if v_product.product_type = 'kit_only_item' then
        if v_batch_mrp < 0 then
          raise exception 'Batch MRP cannot be negative for line %', v_po_item_id
            using errcode = '22023';
        end if;
      elsif v_batch_mrp <= 0 then
        raise exception 'Batch MRP must be greater than zero for line %', v_po_item_id
          using errcode = '22023';
      end if;

    else
      -- Packaging is not batch-tracked and cannot record packaging wastage.
      if coalesce(btrim(v_item ->> 'batch_number'), '') <> ''
         or coalesce(btrim(v_item ->> 'mfg_date'), '') <> ''
         or coalesce(btrim(v_item ->> 'expiry_date'), '') <> ''
         or coalesce(btrim(v_item ->> 'batch_mrp'), '') <> ''
      then
        raise exception 'Packaging is not batch-tracked; batch fields must be empty for line %',
          v_po_item_id
          using errcode = '22023';
      end if;

      if v_wastage <> 0 then
        raise exception 'Packaging lines cannot record packaging wastage for line %',
          v_po_item_id
          using errcode = '22023';
      end if;
    end if;

    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object(
        'purchase_order_item_id', v_po_item_id,
        'item_id', v_item_id,
        'received_qty', v_received,
        'damaged_qty', v_damaged,
        'packaging_wastage_qty', v_wastage,
        'batch_number', v_batch_number,
        'mfg_date', v_mfg_date,
        'expiry_date', v_expiry_date,
        'batch_mrp', v_batch_mrp,
        'unit_price', v_po_item.unit_price
      )
    );
  end loop;

  -- 2.5 Pre-compute and lock every factory packaging slot ------------------
  -- Aggregating and advisory-locking BEFORE any write keeps concurrent GRNs
  -- and `transfer_packaging_to_factory` (0010) deadlock-free: the same
  -- `hashtext('stock:' || material || ':' || location)` key is used in the same
  -- deterministic (packaging_material_id) order.
  if v_po.po_type = 'finished_goods' then
    for v_ded in
      select
        l.packaging_material_id,
        sum((t.received_qty + t.damaged_qty) * l.qty_per_unit)::integer as used_qty,
        sum(t.packaging_wastage_qty * l.qty_per_unit)::integer as wastage_qty
      from jsonb_to_recordset(v_lines) as t(
        purchase_order_item_id uuid,
        item_id uuid,
        received_qty integer,
        damaged_qty integer,
        packaging_wastage_qty integer,
        batch_number text,
        mfg_date date,
        expiry_date date,
        batch_mrp numeric,
        unit_price numeric
      )
      join public.product_packaging_links as l
        on l.product_id = t.item_id
      group by l.packaging_material_id
      having sum((t.received_qty + t.damaged_qty) * l.qty_per_unit)
           + sum(t.packaging_wastage_qty * l.qty_per_unit) > 0
      order by l.packaging_material_id
    loop
      if v_factory_location_id is not null then
        perform pg_advisory_xact_lock(
          hashtext('stock:' || v_ded.packaging_material_id::text || ':' || v_factory_location_id::text)
        );
      end if;

      -- Snapshot the BOM arithmetic now so a concurrent BOM edit cannot make
      -- the deduction diverge from what was locked and previewed.
      v_deductions := v_deductions || jsonb_build_array(
        jsonb_build_object(
          'packaging_material_id', v_ded.packaging_material_id,
          'used_qty', v_ded.used_qty,
          'wastage_qty', v_ded.wastage_qty
        )
      );
    end loop;
  end if;

  -- 2.6 Insert the GRN header ------------------------------------------------
  insert into public.goods_receipt_notes as grn (
    purchase_order_id,
    supplier_id,
    delivery_location_id,
    received_date,
    supplier_invoice_number,
    notes,
    received_by
  )
  values (
    v_po.id,
    v_po.supplier_id,
    v_po.delivery_location_id,
    p_received_date,
    nullif(btrim(coalesce(p_supplier_invoice_number, '')), ''),
    nullif(btrim(coalesce(p_notes, '')), ''),
    v_actor_id
  )
  returning grn.id, grn.grn_number
  into v_grn_id, v_grn_number;

  -- 2.7 Book every line -----------------------------------------------------
  for v_line in
    select *
    from jsonb_to_recordset(v_lines) as t(
      purchase_order_item_id uuid,
      item_id uuid,
      received_qty integer,
      damaged_qty integer,
      packaging_wastage_qty integer,
      batch_number text,
      mfg_date date,
      expiry_date date,
      batch_mrp numeric,
      unit_price numeric
    )
    order by purchase_order_item_id
  loop
    v_batch_id := null;

    if v_po.po_type = 'finished_goods' then
      -- Concurrency-safe batch upsert: ON CONFLICT DO NOTHING then re-read
      -- under FOR SHARE so a racing receipt cannot fork the same batch.
      insert into public.batches (
        product_id,
        batch_number,
        mfg_date,
        expiry_date,
        batch_mrp,
        cost_price
      )
      values (
        v_line.item_id,
        v_line.batch_number,
        v_line.mfg_date,
        v_line.expiry_date,
        v_line.batch_mrp::numeric(10, 2),
        v_line.unit_price::numeric(12, 2)
      )
      on conflict (product_id, batch_number) do nothing;

      select *
      into v_existing_batch
      from public.batches
      where product_id = v_line.item_id
        and batch_number = v_line.batch_number
      for share;

      if not found then
        raise exception 'Could not create or read batch % for product %',
          v_line.batch_number, v_line.item_id
          using errcode = 'P0001';
      end if;

      if v_existing_batch.mfg_date is distinct from v_line.mfg_date
         or v_existing_batch.expiry_date is distinct from v_line.expiry_date
         or v_existing_batch.batch_mrp is distinct from v_line.batch_mrp::numeric(10, 2)
      then
        raise exception 'Batch % already exists with different manufacture date, expiry date or MRP',
          v_line.batch_number
          using errcode = '22023';
      end if;

      v_batch_id := v_existing_batch.id;
    end if;

    insert into public.grn_items (
      grn_id,
      purchase_order_item_id,
      item_type,
      item_id,
      batch_id,
      received_qty,
      damaged_qty,
      packaging_wastage_qty,
      unit_cost
    )
    values (
      v_grn_id,
      v_line.purchase_order_item_id,
      v_expected_item_type,
      v_line.item_id,
      v_batch_id,
      v_line.received_qty,
      v_line.damaged_qty,
      v_line.packaging_wastage_qty,
      v_line.unit_price::numeric(12, 2)
    );

    if v_line.received_qty > 0 then
      perform public._exec_stock_movement_returning_id(
        p_item_type       => v_expected_item_type,
        p_item_id         => v_line.item_id,
        p_batch_id        => v_batch_id,
        p_location_id     => v_po.delivery_location_id,
        p_movement_type   => 'stock_in',
        p_quantity_change => v_line.received_qty,
        p_reference_id    => v_grn_id,
        p_notes           => 'GRN ' || v_grn_number || ' receipt',
        p_user_id         => v_actor_id
      );

      perform set_config('anita.grn_write_context', 'submit_grn', true);

      update public.purchase_order_items
      set received_qty = received_qty + v_line.received_qty
      where id = v_line.purchase_order_item_id;
    end if;
  end loop;

  -- Clear the receipt context so nothing else in this transaction can move
  -- received_qty through the trigger's write-context check.
  perform set_config('anita.grn_write_context', '', true);

  -- 2.8 Factory packaging auto-deduction ------------------------------------
  if v_po.po_type = 'finished_goods' and v_factory_location_id is not null then
    for v_ded in
      select *
      from jsonb_to_recordset(v_deductions) as d(
        packaging_material_id uuid,
        used_qty integer,
        wastage_qty integer
      )
      order by packaging_material_id
    loop
      select *
      into v_material
      from public.packaging_materials
      where id = v_ded.packaging_material_id;

      if not found then
        raise exception 'Packaging material % does not exist', v_ded.packaging_material_id
          using errcode = '23503';
      end if;

      select coalesce(sum(b.on_hand - b.reserved), 0)::integer
      into v_available
      from public.stock_balances as b
      where b.item_type = 'packaging'
        and b.item_id = v_ded.packaging_material_id
        and b.location_id = v_factory_location_id;

      if v_available < v_ded.used_qty + v_ded.wastage_qty then
        raise exception 'Insufficient factory packaging: % (%) requires % but only % available at the factory',
          v_material.packaging_code,
          v_material.name,
          v_ded.used_qty + v_ded.wastage_qty,
          v_available
          using errcode = 'P0001';
      end if;

      v_used_mov_id := null;
      v_wastage_mov_id := null;

      if v_ded.used_qty > 0 then
        v_used_mov_id := public._exec_stock_movement_returning_id(
          p_item_type       => 'packaging',
          p_item_id         => v_ded.packaging_material_id,
          p_batch_id        => null,
          p_location_id     => v_factory_location_id,
          p_movement_type   => 'packaging_used',
          p_quantity_change => -v_ded.used_qty,
          p_reference_id    => v_grn_id,
          p_notes           => 'GRN ' || v_grn_number || ' factory packaging consumption',
          p_user_id         => v_actor_id
        );
      end if;

      if v_ded.wastage_qty > 0 then
        v_wastage_mov_id := public._exec_stock_movement_returning_id(
          p_item_type       => 'packaging',
          p_item_id         => v_ded.packaging_material_id,
          p_batch_id        => null,
          p_location_id     => v_factory_location_id,
          p_movement_type   => 'wastage',
          p_quantity_change => -v_ded.wastage_qty,
          p_reference_id    => v_grn_id,
          p_notes           => 'GRN ' || v_grn_number || ' packaging wastage',
          p_user_id         => v_actor_id
        );
      end if;

      insert into public.grn_packaging_deductions (
        grn_id,
        factory_location_id,
        packaging_material_id,
        used_qty,
        wastage_qty,
        used_movement_id,
        wastage_movement_id
      )
      values (
        v_grn_id,
        v_factory_location_id,
        v_ded.packaging_material_id,
        v_ded.used_qty,
        v_ded.wastage_qty,
        v_used_mov_id,
        v_wastage_mov_id
      );
    end loop;
  end if;

  -- 2.9 Purchase order status transition -----------------------------------
  select
    count(*),
    count(*) filter (where received_qty >= ordered_qty),
    count(*) filter (where received_qty > 0)
  into v_total_lines, v_fully_received, v_any_received
  from public.purchase_order_items
  where purchase_order_id = p_purchase_order_id;

  if v_total_lines > 0 and v_fully_received = v_total_lines then
    v_next_status := 'closed';
  elsif v_any_received > 0 then
    v_next_status := 'partially_received';
  else
    -- A 100% damaged delivery leaves the order open for a replacement.
    v_next_status := v_po.status;
  end if;

  if v_next_status is distinct from v_po.status then
    update public.purchase_orders
    set status = v_next_status
    where id = p_purchase_order_id;
  end if;

  -- 2.10 Return the new receipt --------------------------------------------
  return query select v_grn_id, v_grn_number, v_next_status;
end;
$$;

comment on function public.submit_grn(uuid, date, text, text, jsonb) is
  'Manual Safety Gate #2: atomically books a GRN, creates/looks up product batches, posts stock_in to the delivery location, deducts (received + damaged) and wastage packaging from the manufacturer factory, snapshots the deduction and advances the PO status. Admin/editor only.';

revoke all on function public.submit_grn(uuid, date, text, text, jsonb) from public;
revoke all on function public.submit_grn(uuid, date, text, text, jsonb) from anon;
grant execute on function public.submit_grn(uuid, date, text, text, jsonb) to authenticated;

commit;
