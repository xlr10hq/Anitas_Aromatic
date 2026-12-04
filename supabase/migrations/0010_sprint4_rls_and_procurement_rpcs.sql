-- ============================================================================
-- 0010_sprint4_rls_and_procurement_rpcs.sql
-- Sprint 4 (Backend) — RLS + atomic procurement / packaging-transfer RPCs
--
-- TARGET: anita-aromatics-testing ONLY. Never run against production.
-- HOW TO RUN: run 0009 first, then paste this file into the SQL Editor.
--
-- Access model:
--   admin  : full CRUD on purchase_orders / purchase_order_items, may approve
--   editor : SELECT only (Sprint 5 GRN receiving must see open POs)
--   viewer : no access at all (Overall Inventory only)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. RLS for purchase orders
-- ----------------------------------------------------------------------------
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;

revoke all on public.purchase_orders from anon;
revoke all on public.purchase_order_items from anon;

grant select, insert, update, delete on public.purchase_orders to authenticated;
grant select, insert, update, delete on public.purchase_order_items to authenticated;

-- purchase_orders ------------------------------------------------------------
drop policy if exists purchase_orders_admin_all on public.purchase_orders;
create policy purchase_orders_admin_all
  on public.purchase_orders
  for all
  to authenticated
  using (public.get_my_role() = 'admin')
  with check (public.get_my_role() = 'admin');

drop policy if exists purchase_orders_editor_read on public.purchase_orders;
create policy purchase_orders_editor_read
  on public.purchase_orders
  for select
  to authenticated
  using (public.get_my_role() = 'editor');

-- No viewer policy: viewers see 0 rows.

-- purchase_order_items -------------------------------------------------------
drop policy if exists purchase_order_items_admin_all on public.purchase_order_items;
create policy purchase_order_items_admin_all
  on public.purchase_order_items
  for all
  to authenticated
  using (public.get_my_role() = 'admin')
  with check (public.get_my_role() = 'admin');

drop policy if exists purchase_order_items_editor_read on public.purchase_order_items;
create policy purchase_order_items_editor_read
  on public.purchase_order_items
  for select
  to authenticated
  using (public.get_my_role() = 'editor');

-- No viewer policy: viewers see 0 rows.

-- ----------------------------------------------------------------------------
-- 2. transfer_packaging_to_factory()
-- ----------------------------------------------------------------------------
create or replace function public.transfer_packaging_to_factory(
  p_packaging_material_id uuid,
  p_from_location_id      uuid,
  p_to_location_id        uuid,
  p_quantity              integer,
  p_notes                 text default null
)
returns table (
  transfer_id     uuid,
  out_movement_id uuid,
  in_movement_id  uuid
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role             public.user_role := public.get_my_role();
  v_actor_id         uuid := auth.uid();
  v_material_active  boolean;
  v_from_type        public.location_type;
  v_from_active      boolean;
  v_to_type          public.location_type;
  v_to_active        boolean;
  v_transfer_id      uuid := gen_random_uuid();
  v_out_id           uuid;
  v_in_id            uuid;
  v_slot_a           uuid;
  v_slot_b           uuid;
begin
  -- 2.1 Authorisation.
  if v_role is null then
    raise exception 'Permission denied: no active staff profile for the current session'
      using errcode = '42501';
  end if;

  if v_role not in ('admin', 'editor') then
    raise exception 'Permission denied: role % may not transfer packaging stock', v_role
      using errcode = '42501';
  end if;

  if v_actor_id is null then
    raise exception 'Permission denied: no authenticated user for the current session'
      using errcode = '42501';
  end if;

  -- 2.2 Input validation.
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'p_quantity must be greater than zero' using errcode = '22023';
  end if;

  if p_from_location_id is null or p_to_location_id is null then
    raise exception 'Source and destination locations are required' using errcode = '22023';
  end if;

  if p_from_location_id = p_to_location_id then
    raise exception 'Source and destination locations must differ' using errcode = '22023';
  end if;

  select is_active
  into v_material_active
  from public.packaging_materials
  where id = p_packaging_material_id;

  if not found then
    raise exception 'Packaging material % does not exist', p_packaging_material_id
      using errcode = '23503';
  end if;

  if not v_material_active then
    raise exception 'Packaging material % is inactive', p_packaging_material_id
      using errcode = '22023';
  end if;

  select location_type, is_active
  into v_from_type, v_from_active
  from public.storage_locations
  where id = p_from_location_id;

  if not found then
    raise exception 'Storage location % does not exist', p_from_location_id
      using errcode = '23503';
  end if;

  if not v_from_active then
    raise exception 'Storage location % is inactive', p_from_location_id
      using errcode = '22023';
  end if;

  if v_from_type <> 'main_office' then
    raise exception 'Packaging transfers must start at the main office'
      using errcode = '22023';
  end if;

  select location_type, is_active
  into v_to_type, v_to_active
  from public.storage_locations
  where id = p_to_location_id;

  if not found then
    raise exception 'Storage location % does not exist', p_to_location_id
      using errcode = '23503';
  end if;

  if not v_to_active then
    raise exception 'Storage location % is inactive', p_to_location_id
      using errcode = '22023';
  end if;

  if v_to_type <> 'manufacturer' then
    raise exception 'Packaging transfers must end at a manufacturer factory location'
      using errcode = '22023';
  end if;

  -- 2.3 Serialise the two stock slots in a deterministic UUID order so two
  -- opposite transfers can never deadlock.
  v_slot_a := least(p_from_location_id, p_to_location_id);
  v_slot_b := greatest(p_from_location_id, p_to_location_id);

  perform pg_advisory_xact_lock(
    hashtext('stock:' || p_packaging_material_id::text || ':' || v_slot_a::text)
  );
  perform pg_advisory_xact_lock(
    hashtext('stock:' || p_packaging_material_id::text || ':' || v_slot_b::text)
  );

  -- 2.4 Both legs share one reference_id so the UI can pair them back up.
  v_out_id := public._exec_stock_movement_returning_id(
    p_item_type       => 'packaging',
    p_item_id         => p_packaging_material_id,
    p_batch_id        => null,
    p_location_id     => p_from_location_id,
    p_movement_type   => 'transfer_out',
    p_quantity_change => -p_quantity,
    p_reference_id    => v_transfer_id,
    p_notes           => p_notes,
    p_user_id         => v_actor_id
  );

  v_in_id := public._exec_stock_movement_returning_id(
    p_item_type       => 'packaging',
    p_item_id         => p_packaging_material_id,
    p_batch_id        => null,
    p_location_id     => p_to_location_id,
    p_movement_type   => 'transfer_in',
    p_quantity_change => p_quantity,
    p_reference_id    => v_transfer_id,
    p_notes           => p_notes,
    p_user_id         => v_actor_id
  );

  return query select v_transfer_id, v_out_id, v_in_id;
end;
$$;

comment on function public.transfer_packaging_to_factory(uuid, uuid, uuid, integer, text) is
  'Atomically moves packaging stock Main Office -> manufacturer factory. Both ledger legs share one transfer_id. Admin/editor only.';

revoke all on function public.transfer_packaging_to_factory(uuid, uuid, uuid, integer, text) from public;
revoke all on function public.transfer_packaging_to_factory(uuid, uuid, uuid, integer, text) from anon;
grant execute on function public.transfer_packaging_to_factory(uuid, uuid, uuid, integer, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. create_purchase_order_with_items()
-- ----------------------------------------------------------------------------
create or replace function public.create_purchase_order_with_items(
  p_po_type                public.po_type,
  p_supplier_id            uuid,
  p_delivery_location_id   uuid,
  p_order_date             date,
  p_expected_delivery_date date,
  p_notes                  text,
  p_items                  jsonb
)
returns table (
  purchase_order_id uuid,
  po_number         text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_role      public.user_role := public.get_my_role();
  v_actor_id  uuid := auth.uid();
  v_item      jsonb;
  v_item_id   uuid;
  v_ordered   integer;
  v_price     numeric(12, 2);
  v_gst       numeric(5, 2);
  v_item_type public.item_type;
  v_seen      uuid[] := '{}';
  v_po_id     uuid;
  v_po_number text;
begin
  if v_role is distinct from 'admin' then
    raise exception 'Permission denied: admin role required to create a purchase order'
      using errcode = '42501';
  end if;

  if v_actor_id is null then
    raise exception 'Permission denied: no authenticated user for the current session'
      using errcode = '42501';
  end if;

  if p_po_type is null then
    raise exception 'p_po_type is required' using errcode = '22023';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items must be a JSON array' using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) = 0 then
    raise exception 'A purchase order needs at least one line item'
      using errcode = '22023';
  end if;

  v_item_type := case p_po_type
    when 'finished_goods' then 'product'::public.item_type
    else 'packaging'::public.item_type
  end;

  -- 3.1 Validate every line before touching the database.
  for v_item in select * from jsonb_array_elements(p_items) loop
    if v_item ->> 'item_id' is null then
      raise exception 'Each line requires item_id' using errcode = '22023';
    end if;

    begin
      v_item_id := (v_item ->> 'item_id')::uuid;
    exception
      when others then
        raise exception 'Each line requires a valid item_id' using errcode = '22023';
    end;

    if v_item_id = any(v_seen) then
      raise exception 'Duplicate line item % in the purchase order', v_item_id
        using errcode = '22023';
    end if;

    v_seen := array_append(v_seen, v_item_id);

    if (v_item ->> 'ordered_qty') is null
       or (v_item ->> 'ordered_qty') !~ '^[0-9]+$'
    then
      raise exception 'ordered_qty must be a positive whole number'
        using errcode = '22023';
    end if;

    v_ordered := (v_item ->> 'ordered_qty')::integer;

    if v_ordered <= 0 then
      raise exception 'ordered_qty must be greater than zero' using errcode = '22023';
    end if;

    if (v_item ->> 'unit_price') is null
       or (v_item ->> 'unit_price') !~ '^[0-9]+(\.[0-9]{1,2})?$'
    then
      raise exception 'unit_price must be a non-negative amount with at most 2 decimals'
        using errcode = '22023';
    end if;

    v_price := (v_item ->> 'unit_price')::numeric(12, 2);

    if coalesce(v_item ->> 'gst_pct', '18') !~ '^[0-9]+(\.[0-9]{1,2})?$' then
      raise exception 'gst_pct must be a number between 0 and 100'
        using errcode = '22023';
    end if;

    v_gst := coalesce((v_item ->> 'gst_pct'), '18')::numeric(5, 2);

    if v_gst < 0 or v_gst > 100 then
      raise exception 'gst_pct must be between 0 and 100' using errcode = '22023';
    end if;
  end loop;

  -- 3.2 Insert the header; the 0009 triggers re-validate supplier/location.
  insert into public.purchase_orders (
    po_type,
    supplier_id,
    delivery_location_id,
    status,
    order_date,
    expected_delivery_date,
    notes,
    created_by
  )
  values (
    p_po_type,
    p_supplier_id,
    p_delivery_location_id,
    'draft',
    coalesce(p_order_date, current_date),
    p_expected_delivery_date,
    nullif(btrim(coalesce(p_notes, '')), ''),
    v_actor_id
  )
  returning id, po_number
  into v_po_id, v_po_number;

  -- 3.3 Insert every line in the same transaction.
  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.purchase_order_items (
      purchase_order_id,
      item_type,
      item_id,
      ordered_qty,
      unit_price,
      gst_pct,
      hsn_code
    )
    values (
      v_po_id,
      v_item_type,
      (v_item ->> 'item_id')::uuid,
      (v_item ->> 'ordered_qty')::integer,
      (v_item ->> 'unit_price')::numeric(12, 2),
      coalesce((v_item ->> 'gst_pct'), '18')::numeric(5, 2),
      nullif(btrim(coalesce(v_item ->> 'hsn_code', '')), '')
    );
  end loop;

  return query select v_po_id, v_po_number;
end;
$$;

comment on function public.create_purchase_order_with_items(
  public.po_type, uuid, uuid, date, date, text, jsonb
) is
  'Creates a draft purchase order plus its lines atomically. Admin only.';

revoke all on function public.create_purchase_order_with_items(
  public.po_type, uuid, uuid, date, date, text, jsonb
) from public;
revoke all on function public.create_purchase_order_with_items(
  public.po_type, uuid, uuid, date, date, text, jsonb
) from anon;
grant execute on function public.create_purchase_order_with_items(
  public.po_type, uuid, uuid, date, date, text, jsonb
) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. replace_purchase_order_items()
-- ----------------------------------------------------------------------------
create or replace function public.replace_purchase_order_items(
  p_po_id uuid,
  p_items jsonb
)
returns table (
  subtotal_amount  numeric,
  tax_amount       numeric,
  round_off_amount numeric,
  total_amount     numeric
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role      public.user_role := public.get_my_role();
  v_po        public.purchase_orders;
  v_item      jsonb;
  v_item_id   uuid;
  v_ordered   integer;
  v_gst       numeric(5, 2);
  v_item_type public.item_type;
  v_seen      uuid[] := '{}';
begin
  if v_role is distinct from 'admin' then
    raise exception 'Permission denied: admin role required to edit purchase order items'
      using errcode = '42501';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items must be a JSON array' using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) = 0 then
    raise exception 'A purchase order needs at least one line item'
      using errcode = '22023';
  end if;

  select *
  into v_po
  from public.purchase_orders
  where id = p_po_id
  for update;

  if not found then
    raise exception 'Purchase order % does not exist', p_po_id
      using errcode = '23503';
  end if;

  if v_po.status <> 'draft' then
    raise exception 'Only draft purchase orders can be edited'
      using errcode = '22023';
  end if;

  v_item_type := case v_po.po_type
    when 'finished_goods' then 'product'::public.item_type
    else 'packaging'::public.item_type
  end;

  for v_item in select * from jsonb_array_elements(p_items) loop
    if v_item ->> 'item_id' is null then
      raise exception 'Each line requires item_id' using errcode = '22023';
    end if;

    begin
      v_item_id := (v_item ->> 'item_id')::uuid;
    exception
      when others then
        raise exception 'Each line requires a valid item_id' using errcode = '22023';
    end;

    if v_item_id = any(v_seen) then
      raise exception 'Duplicate line item % in the purchase order', v_item_id
        using errcode = '22023';
    end if;

    v_seen := array_append(v_seen, v_item_id);

    if (v_item ->> 'ordered_qty') is null
       or (v_item ->> 'ordered_qty') !~ '^[0-9]+$'
    then
      raise exception 'ordered_qty must be a positive whole number'
        using errcode = '22023';
    end if;

    v_ordered := (v_item ->> 'ordered_qty')::integer;

    if v_ordered <= 0 then
      raise exception 'ordered_qty must be greater than zero' using errcode = '22023';
    end if;

    if (v_item ->> 'unit_price') is null
       or (v_item ->> 'unit_price') !~ '^[0-9]+(\.[0-9]{1,2})?$'
    then
      raise exception 'unit_price must be a non-negative amount with at most 2 decimals'
        using errcode = '22023';
    end if;

    if coalesce(v_item ->> 'gst_pct', '18') !~ '^[0-9]+(\.[0-9]{1,2})?$' then
      raise exception 'gst_pct must be a number between 0 and 100'
        using errcode = '22023';
    end if;

    v_gst := coalesce((v_item ->> 'gst_pct'), '18')::numeric(5, 2);

    if v_gst < 0 or v_gst > 100 then
      raise exception 'gst_pct must be between 0 and 100' using errcode = '22023';
    end if;
  end loop;

  delete from public.purchase_order_items where purchase_order_id = p_po_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.purchase_order_items (
      purchase_order_id,
      item_type,
      item_id,
      ordered_qty,
      unit_price,
      gst_pct,
      hsn_code
    )
    values (
      p_po_id,
      v_item_type,
      (v_item ->> 'item_id')::uuid,
      (v_item ->> 'ordered_qty')::integer,
      (v_item ->> 'unit_price')::numeric(12, 2),
      coalesce((v_item ->> 'gst_pct'), '18')::numeric(5, 2),
      nullif(btrim(coalesce(v_item ->> 'hsn_code', '')), '')
    );
  end loop;

  return query
  select po.subtotal_amount, po.tax_amount, po.round_off_amount, po.total_amount
  from public.purchase_orders as po
  where po.id = p_po_id;
end;
$$;

comment on function public.replace_purchase_order_items(uuid, jsonb) is
  'Atomically replaces every line on a draft purchase order and returns the recomputed totals. Admin only.';

revoke all on function public.replace_purchase_order_items(uuid, jsonb) from public;
revoke all on function public.replace_purchase_order_items(uuid, jsonb) from anon;
grant execute on function public.replace_purchase_order_items(uuid, jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. approve_purchase_order() — Manual Safety Gate #1
-- ----------------------------------------------------------------------------
create or replace function public.approve_purchase_order(p_po_id uuid)
returns public.purchase_orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role     public.user_role := public.get_my_role();
  v_actor_id uuid := auth.uid();
  v_po       public.purchase_orders;
begin
  if v_role is distinct from 'admin' then
    raise exception 'Permission denied: admin role required to approve a purchase order'
      using errcode = '42501';
  end if;

  if v_actor_id is null then
    raise exception 'Permission denied: no authenticated user for the current session'
      using errcode = '42501';
  end if;

  select *
  into v_po
  from public.purchase_orders
  where id = p_po_id
  for update;

  if not found then
    raise exception 'Purchase order % does not exist', p_po_id
      using errcode = '23503';
  end if;

  if v_po.status <> 'draft' then
    raise exception 'Only draft purchase orders can be approved (current status: %)', v_po.status
      using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.purchase_order_items
    where purchase_order_id = p_po_id
  ) then
    raise exception 'Cannot approve a purchase order with no line items'
      using errcode = '22023';
  end if;

  -- Re-verify the counterparty has not been deactivated since the draft.
  if not exists (
    select 1 from public.suppliers where id = v_po.supplier_id and is_active = true
  ) then
    raise exception 'Supplier % is inactive; update the purchase order first', v_po.supplier_id
      using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.storage_locations
    where id = v_po.delivery_location_id
      and is_active = true
  ) then
    raise exception 'Delivery location % is inactive; update the purchase order first',
      v_po.delivery_location_id
      using errcode = '22023';
  end if;

  update public.purchase_orders
  set status      = 'approved',
      approved_by = v_actor_id,
      approved_at = now()
  where id = p_po_id
  returning * into v_po;

  return v_po;
end;
$$;

comment on function public.approve_purchase_order(uuid) is
  'Gate 1: admin-only draft -> approved transition with at least one line and active counterparties.';

revoke all on function public.approve_purchase_order(uuid) from public;
revoke all on function public.approve_purchase_order(uuid) from anon;
grant execute on function public.approve_purchase_order(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. mark_purchase_order_sent()
-- ----------------------------------------------------------------------------
create or replace function public.mark_purchase_order_sent(p_po_id uuid)
returns public.purchase_orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role public.user_role := public.get_my_role();
  v_po   public.purchase_orders;
begin
  if v_role is distinct from 'admin' then
    raise exception 'Permission denied: admin role required to release a purchase order'
      using errcode = '42501';
  end if;

  select *
  into v_po
  from public.purchase_orders
  where id = p_po_id
  for update;

  if not found then
    raise exception 'Purchase order % does not exist', p_po_id
      using errcode = '23503';
  end if;

  if v_po.status <> 'approved' then
    raise exception 'Only approved purchase orders can be sent (current status: %)', v_po.status
      using errcode = '22023';
  end if;

  update public.purchase_orders
  set status  = 'sent',
      sent_at = now()
  where id = p_po_id
  returning * into v_po;

  return v_po;
end;
$$;

comment on function public.mark_purchase_order_sent(uuid) is
  'Admin-only approved -> sent transition; stamps sent_at.';

revoke all on function public.mark_purchase_order_sent(uuid) from public;
revoke all on function public.mark_purchase_order_sent(uuid) from anon;
grant execute on function public.mark_purchase_order_sent(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. cancel_purchase_order()
-- ----------------------------------------------------------------------------
create or replace function public.cancel_purchase_order(
  p_po_id  uuid,
  p_reason text
)
returns public.purchase_orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role     public.user_role := public.get_my_role();
  v_actor_id uuid := auth.uid();
  v_po       public.purchase_orders;
  v_reason   text := btrim(coalesce(p_reason, ''));
  v_received integer;
begin
  if v_role is distinct from 'admin' then
    raise exception 'Permission denied: admin role required to cancel a purchase order'
      using errcode = '42501';
  end if;

  if v_actor_id is null then
    raise exception 'Permission denied: no authenticated user for the current session'
      using errcode = '42501';
  end if;

  if v_reason = '' then
    raise exception 'A cancellation reason is required' using errcode = '22023';
  end if;

  select *
  into v_po
  from public.purchase_orders
  where id = p_po_id
  for update;

  if not found then
    raise exception 'Purchase order % does not exist', p_po_id
      using errcode = '23503';
  end if;

  if v_po.status not in ('draft', 'approved', 'sent') then
    raise exception 'A purchase order in status % cannot be cancelled', v_po.status
      using errcode = '22023';
  end if;

  select coalesce(sum(received_qty), 0)
  into v_received
  from public.purchase_order_items
  where purchase_order_id = p_po_id;

  if v_received > 0 then
    raise exception 'Cannot cancel purchase order % because stock has already been received',
      v_po.po_number
      using errcode = '22023';
  end if;

  update public.purchase_orders
  set status              = 'cancelled',
      cancelled_by        = v_actor_id,
      cancelled_at        = now(),
      cancellation_reason = v_reason
  where id = p_po_id
  returning * into v_po;

  return v_po;
end;
$$;

comment on function public.cancel_purchase_order(uuid, text) is
  'Admin-only cancellation with a mandatory reason, blocked once any quantity has been received.';

revoke all on function public.cancel_purchase_order(uuid, text) from public;
revoke all on function public.cancel_purchase_order(uuid, text) from anon;
grant execute on function public.cancel_purchase_order(uuid, text) to authenticated;

commit;
