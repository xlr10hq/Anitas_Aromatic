-- ============================================================================
-- 0014_sprint6_rls_and_inventory_rpcs.sql
-- Sprint 6 (Backend) — Inventory RLS + atomic distributor transfers, pre-packed
-- kit assembly and Manual Safety Gate #3 stock adjustments.
--
-- TARGET: anita-aromatics-testing ONLY. Never run against production.
-- HOW TO RUN: run 0013 first, then paste this file into the SQL Editor.
--
-- Access model:
--   admin  : SELECT on kit_assemblies / kit_assembly_consumptions /
--            stock_adjustments and EXECUTE on every Sprint 6 RPC
--   editor : identical to admin for this module
--   viewer : no access at all (Overall Inventory only)
--
-- There is NO direct INSERT/UPDATE/DELETE grant on the Sprint 6 audit tables
-- for any API role: every write must go through one of the RPCs below, which
-- post the ledger movement and the immutable audit row in one transaction.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. RLS for the Sprint 6 audit tables
-- ----------------------------------------------------------------------------
alter table public.kit_assemblies enable row level security;
alter table public.kit_assembly_consumptions enable row level security;
alter table public.stock_adjustments enable row level security;

revoke all on public.kit_assemblies from anon;
revoke all on public.kit_assembly_consumptions from anon;
revoke all on public.stock_adjustments from anon;

-- Read-only grants: writes are RPC-only.
revoke insert, update, delete on public.kit_assemblies from authenticated;
revoke insert, update, delete on public.kit_assembly_consumptions from authenticated;
revoke insert, update, delete on public.stock_adjustments from authenticated;

grant select on public.kit_assemblies to authenticated;
grant select on public.kit_assembly_consumptions to authenticated;
grant select on public.stock_adjustments to authenticated;

-- kit_assemblies -------------------------------------------------------------
drop policy if exists kit_assemblies_staff_read on public.kit_assemblies;
create policy kit_assemblies_staff_read
  on public.kit_assemblies
  for select
  to authenticated
  using (public.get_my_role() in ('admin', 'editor'));

-- kit_assembly_consumptions --------------------------------------------------
drop policy if exists kit_assembly_consumptions_staff_read
  on public.kit_assembly_consumptions;
create policy kit_assembly_consumptions_staff_read
  on public.kit_assembly_consumptions
  for select
  to authenticated
  using (public.get_my_role() in ('admin', 'editor'));

-- stock_adjustments ----------------------------------------------------------
drop policy if exists stock_adjustments_staff_read on public.stock_adjustments;
create policy stock_adjustments_staff_read
  on public.stock_adjustments
  for select
  to authenticated
  using (public.get_my_role() in ('admin', 'editor'));

-- No viewer policy: viewers see 0 rows in all three tables.

-- ----------------------------------------------------------------------------
-- 2. transfer_distributor_stock()
--    Atomic Main Office -> distributor consignment batch transfer.
-- ----------------------------------------------------------------------------
create or replace function public.transfer_distributor_stock(
  p_product_id       uuid,
  p_batch_id         uuid,
  p_from_location_id uuid,
  p_to_location_id   uuid,
  p_quantity         integer,
  p_notes            text default null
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
#variable_conflict use_column
declare
  v_role          public.user_role := public.get_my_role();
  v_actor_id      uuid := auth.uid();
  v_product_type  public.product_type;
  v_product_kit   public.kit_packing_mode;
  v_product_active boolean;
  v_batch         public.batches;
  v_from_type     public.location_type;
  v_from_active   boolean;
  v_to_type       public.location_type;
  v_to_active     boolean;
  v_transfer_id   uuid := gen_random_uuid();
  v_out_id        uuid;
  v_in_id         uuid;
  v_slot_a        uuid;
  v_slot_b        uuid;
begin
  -- 2.1 Authorisation.
  if v_role is null then
    raise exception 'Permission denied: no active staff profile for the current session'
      using errcode = '42501';
  end if;

  if v_role not in ('admin', 'editor') then
    raise exception 'Permission denied: role % may not transfer distributor stock', v_role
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

  if p_batch_id is null then
    raise exception 'A product batch is required for a distributor transfer'
      using errcode = '22023';
  end if;

  -- 2.3 Product: active, batch-tracked (never a pack-on-order kit). The row is
  -- locked FOR KEY SHARE so a concurrent catalog delete cannot race past the
  -- products delete guard.
  select product_type, kit_packing_mode, is_active
  into v_product_type, v_product_kit, v_product_active
  from public.products
  where id = p_product_id
  for key share;

  if not found then
    raise exception 'Product % does not exist', p_product_id using errcode = '23503';
  end if;

  if not v_product_active then
    raise exception 'Product % is inactive', p_product_id using errcode = '22023';
  end if;

  if v_product_type = 'combo_kit' and v_product_kit = 'pack_on_order' then
    raise exception 'Pack-on-order combo kits cannot be transferred; transfer their component products instead'
      using errcode = '22023';
  end if;

  -- 2.4 Batch must exist, belong to the product and still be sellable.
  select *
  into v_batch
  from public.batches
  where id = p_batch_id
  for share;

  if not found then
    raise exception 'Batch % does not exist', p_batch_id using errcode = '23503';
  end if;

  if v_batch.product_id is distinct from p_product_id then
    raise exception 'Batch % does not belong to product %', p_batch_id, p_product_id
      using errcode = '23503';
  end if;

  if v_batch.expiry_date < current_date then
    raise exception 'Expired batch % cannot be transferred to a distributor', v_batch.batch_number
      using errcode = '22023';
  end if;

  -- 2.5 Source must be an active main office, destination an active
  -- distributor consignment location.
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
    raise exception 'Distributor transfers must start at the main office'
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

  if v_to_type <> 'distributor' then
    raise exception 'Distributor transfers must end at a distributor consignment location'
      using errcode = '22023';
  end if;

  -- 2.6 Serialise the two stock slots in deterministic UUID order so two
  -- opposite transfers can never deadlock.
  v_slot_a := least(p_from_location_id, p_to_location_id);
  v_slot_b := greatest(p_from_location_id, p_to_location_id);

  perform pg_advisory_xact_lock(
    hashtext('stock:' || p_product_id::text || ':' || p_batch_id::text || ':' || v_slot_a::text)
  );
  perform pg_advisory_xact_lock(
    hashtext('stock:' || p_product_id::text || ':' || p_batch_id::text || ':' || v_slot_b::text)
  );

  -- 2.7 Both legs share one reference_id so the UI can pair them back up.
  v_out_id := public._exec_stock_movement_returning_id(
    p_item_type       => 'product',
    p_item_id         => p_product_id,
    p_batch_id        => p_batch_id,
    p_location_id     => p_from_location_id,
    p_movement_type   => 'transfer_out',
    p_quantity_change => -p_quantity,
    p_reference_id    => v_transfer_id,
    p_notes           => p_notes,
    p_user_id         => v_actor_id
  );

  v_in_id := public._exec_stock_movement_returning_id(
    p_item_type       => 'product',
    p_item_id         => p_product_id,
    p_batch_id        => p_batch_id,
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

comment on function public.transfer_distributor_stock(uuid, uuid, uuid, uuid, integer, text) is
  'Atomically moves one product batch Main Office -> distributor consignment location. Both ledger legs share one transfer_id. Admin/editor only.';

revoke all on function public.transfer_distributor_stock(uuid, uuid, uuid, uuid, integer, text) from public;
revoke all on function public.transfer_distributor_stock(uuid, uuid, uuid, uuid, integer, text) from anon;
grant execute on function public.transfer_distributor_stock(uuid, uuid, uuid, uuid, integer, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. assemble_prepacked_kits()
--    Atomic pre-packed kit assembly (components + outer packaging -> kit).
-- ----------------------------------------------------------------------------
create or replace function public.assemble_prepacked_kits(
  p_kit_product_id      uuid,
  p_location_id         uuid,
  p_quantity            integer,
  p_kit_batch_number    text,
  p_mfg_date            date default current_date,
  p_batch_mrp           text default null,
  p_component_batches   jsonb default '[]'::jsonb,
  p_notes               text default null
)
returns table (
  kit_assembly_id    uuid,
  assembly_number    text,
  kit_batch_id       uuid,
  expiry_date        date,
  kit_in_movement_id uuid
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_role              public.user_role := public.get_my_role();
  v_actor_id          uuid := auth.uid();
  v_kit               public.products;
  v_batch_number      text;
  v_batch_mrp_text    text;
  v_batch_mrp         numeric(10, 2);
  v_location_type     public.location_type;
  v_location_active   boolean;
  v_components        jsonb := '[]'::jsonb;
  v_component         record;
  v_component_sku     text;
  v_component_active  boolean;
  v_component_count   integer := 0;
  v_allocations       jsonb := '[]'::jsonb;
  v_allocation        record;
  v_consumed          jsonb := '[]'::jsonb;
  v_consumed_row      record;
  v_item              jsonb;
  v_component_id      uuid;
  v_batch_id          uuid;
  v_quantity          integer;
  v_seen              text[] := '{}';
  v_allocation_key    text;
  v_allocated         integer;
  v_batch             public.batches;
  v_earliest_expiry   date;
  v_packaging         jsonb := '[]'::jsonb;
  v_link              record;
  v_material          record;
  v_pkg_required      integer;
  v_kit_batch         public.batches;
  v_kit_batch_id      uuid;
  v_assembly_id       uuid := gen_random_uuid();
  v_assembly_number   text;
  v_kit_in_mov_id     uuid;
  v_mov_id            uuid;
  v_movement_notes    text;
  v_lock_keys         text[] := '{}';
  v_key               text;
begin
  -- 3.1 Authorisation.
  if v_role is null then
    raise exception 'Permission denied: no active staff profile for the current session'
      using errcode = '42501';
  end if;

  if v_role not in ('admin', 'editor') then
    raise exception 'Permission denied: role % may not assemble kits', v_role
      using errcode = '42501';
  end if;

  if v_actor_id is null then
    raise exception 'Permission denied: no authenticated user for the current session'
      using errcode = '42501';
  end if;

  -- 3.2 Basic input validation.
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'p_quantity must be greater than zero' using errcode = '22023';
  end if;

  if p_quantity > 1000000 then
    raise exception 'p_quantity is too large' using errcode = '22023';
  end if;

  v_batch_number := btrim(coalesce(p_kit_batch_number, ''));

  if v_batch_number = '' then
    raise exception 'A kit batch number is required' using errcode = '22023';
  end if;

  if length(v_batch_number) > 120 then
    raise exception 'Kit batch number must be 120 characters or fewer'
      using errcode = '22023';
  end if;

  if p_mfg_date is null then
    raise exception 'A manufacture date is required for a kit assembly'
      using errcode = '22023';
  end if;

  -- 3.3 Location must be an active main office.
  select location_type, is_active
  into v_location_type, v_location_active
  from public.storage_locations
  where id = p_location_id;

  if not found then
    raise exception 'Storage location % does not exist', p_location_id
      using errcode = '23503';
  end if;

  if not v_location_active then
    raise exception 'Storage location % is inactive', p_location_id
      using errcode = '22023';
  end if;

  if v_location_type <> 'main_office' then
    raise exception 'Kit assembly must happen at the main office'
      using errcode = '22023';
  end if;

  -- 3.4 The kit must be an active, pre-packed combo kit.
  select *
  into v_kit
  from public.products
  where id = p_kit_product_id
  for key share;

  if not found then
    raise exception 'Product % does not exist', p_kit_product_id using errcode = '23503';
  end if;

  if not v_kit.is_active then
    raise exception 'Product % is inactive', p_kit_product_id using errcode = '22023';
  end if;

  if v_kit.product_type <> 'combo_kit' then
    raise exception 'Only combo kits can be assembled' using errcode = '22023';
  end if;

  if v_kit.kit_packing_mode is distinct from 'pre_packed' then
    raise exception 'Only pre-packed combo kits can be assembled; pack-on-order kits are assembled at dispatch'
      using errcode = '22023';
  end if;

  -- 3.5 Batch MRP: explicit value wins, otherwise the kit default. Both are
  -- validated as finite, positive, at most 2 decimals.
  v_batch_mrp := null;

  if p_batch_mrp is not null and btrim(p_batch_mrp) <> '' then
    v_batch_mrp_text := btrim(p_batch_mrp);

    if v_batch_mrp_text in ('NaN', 'Infinity', '-Infinity')
       or v_batch_mrp_text !~ '^[0-9]+(\.[0-9]{1,2})?$'
    then
      raise exception 'batch_mrp must be a positive finite amount with at most 2 decimals'
        using errcode = '22023';
    end if;

    begin
      v_batch_mrp := v_batch_mrp_text::numeric(10, 2);
    exception
      when others then
        raise exception 'batch_mrp must be a valid amount' using errcode = '22023';
    end;
  end if;

  if v_batch_mrp is null then
    v_batch_mrp := v_kit.default_mrp::numeric(10, 2);
  end if;

  -- Belt and braces: numeric columns can legally hold NaN/Infinity.
  if v_batch_mrp = 'NaN'::numeric
     or v_batch_mrp in ('Infinity'::numeric, '-Infinity'::numeric)
  then
    raise exception 'Batch MRP must be a finite amount' using errcode = '22023';
  end if;

  if v_batch_mrp is null or v_batch_mrp <= 0 then
    raise exception 'Batch MRP must be greater than zero' using errcode = '22023';
  end if;

  -- 3.6 Required components (locked FOR KEY SHARE against catalog deletes).
  for v_component in
    select component_product_id, qty_per_kit
    from public.kit_components
    where kit_product_id = p_kit_product_id
    order by component_product_id
  loop
    select sku_code, is_active
    into v_component_sku, v_component_active
    from public.products
    where id = v_component.component_product_id
    for key share;

    if not found then
      raise exception 'Component product % does not exist', v_component.component_product_id
        using errcode = '23503';
    end if;

    if not v_component_active then
      raise exception 'Component product % is inactive', v_component_sku
        using errcode = '22023';
    end if;

    v_component_count := v_component_count + 1;

    if v_component.qty_per_kit::bigint * p_quantity > 100000000 then
      raise exception 'Required quantity for component % is too large', v_component_sku
        using errcode = '22023';
    end if;

    v_components := v_components || jsonb_build_array(
      jsonb_build_object(
        'component_product_id', v_component.component_product_id,
        'sku_code', v_component_sku,
        'qty_per_kit', v_component.qty_per_kit,
        'required_qty', v_component.qty_per_kit * p_quantity
      )
    );
  end loop;

  if v_component_count = 0 then
    raise exception 'Combo kit % has no components to assemble', v_kit.sku_code
      using errcode = '22023';
  end if;

  -- 3.7 Parse and validate the component batch allocations.
  if p_component_batches is null or jsonb_typeof(p_component_batches) <> 'array' then
    raise exception 'p_component_batches must be a JSON array' using errcode = '22023';
  end if;

  if jsonb_array_length(p_component_batches) = 0 then
    raise exception 'At least one component batch allocation is required'
      using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(p_component_batches) loop
    if v_item is null or jsonb_typeof(v_item) <> 'object' then
      raise exception 'Each component batch allocation must be a JSON object'
        using errcode = '22023';
    end if;

    if v_item ->> 'component_product_id' is null
       or v_item ->> 'batch_id' is null
       or v_item ->> 'quantity' is null
    then
      raise exception 'Each component batch allocation requires component_product_id, batch_id and quantity'
        using errcode = '22023';
    end if;

    begin
      v_component_id := (v_item ->> 'component_product_id')::uuid;
      v_batch_id := (v_item ->> 'batch_id')::uuid;
    exception
      when others then
        raise exception 'Each component batch allocation requires valid component_product_id and batch_id values'
          using errcode = '22023';
    end;

    if (v_item ->> 'quantity') !~ '^[0-9]+$' then
      raise exception 'Component batch quantity must be a positive whole number'
        using errcode = '22023';
    end if;

    v_quantity := (v_item ->> 'quantity')::integer;

    if v_quantity <= 0 then
      raise exception 'Component batch quantity must be greater than zero'
        using errcode = '22023';
    end if;

    v_allocation_key := v_component_id::text || ':' || v_batch_id::text;

    if v_allocation_key = any(v_seen) then
      raise exception 'Duplicate allocation for component % and batch %', v_component_id, v_batch_id
        using errcode = '22023';
    end if;

    v_seen := array_append(v_seen, v_allocation_key);

    perform 1
    from jsonb_to_recordset(v_components) as c(
      component_product_id uuid,
      sku_code text,
      qty_per_kit integer,
      required_qty integer
    )
    where c.component_product_id = v_component_id;

    if not found then
      raise exception 'Component % is not part of kit %', v_component_id, v_kit.sku_code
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

    if v_batch.product_id is distinct from v_component_id then
      raise exception 'Batch % does not belong to component product %', v_batch_id, v_component_id
        using errcode = '22023';
    end if;

    if v_batch.expiry_date < current_date or v_batch.expiry_date < p_mfg_date then
      raise exception 'Component batch % is expired or expires before the kit manufacture date',
        v_batch.batch_number
        using errcode = '22023';
    end if;

    -- Kit batches inherit the EARLIEST expiry across every consumed batch.
    v_earliest_expiry := least(v_earliest_expiry, v_batch.expiry_date);

    v_allocations := v_allocations || jsonb_build_array(
      jsonb_build_object(
        'component_product_id', v_component_id,
        'batch_id', v_batch_id,
        'quantity', v_quantity
      )
    );
  end loop;

  -- 3.8 Every required component must be allocated exactly qty_per_kit * qty.
  for v_component in
    select *
    from jsonb_to_recordset(v_components) as c(
      component_product_id uuid,
      sku_code text,
      qty_per_kit integer,
      required_qty integer
    )
    order by c.component_product_id
  loop
    select coalesce(sum(a.quantity), 0)::integer
    into v_allocated
    from jsonb_to_recordset(v_allocations) as a(
      component_product_id uuid,
      batch_id uuid,
      quantity integer
    )
    where a.component_product_id = v_component.component_product_id;

    if v_allocated = 0 then
      raise exception 'Component % has no batch allocation for this assembly', v_component.sku_code
        using errcode = '22023';
    end if;

    if v_allocated < v_component.required_qty then
      raise exception 'Component % is under-allocated (required %, allocated %)',
        v_component.sku_code, v_component.required_qty, v_allocated
        using errcode = '22023';
    end if;

    if v_allocated > v_component.required_qty then
      raise exception 'Component % is over-allocated (required %, allocated %)',
        v_component.sku_code, v_component.required_qty, v_allocated
        using errcode = '22023';
    end if;
  end loop;

  -- 3.9 Kit outer / gift packaging required per assembled kit.
  for v_link in
    select packaging_material_id, qty_per_unit
    from public.product_packaging_links
    where product_id = p_kit_product_id
    order by packaging_material_id
  loop
    select id, packaging_code, name, is_active
    into v_material
    from public.packaging_materials
    where id = v_link.packaging_material_id
    for key share;

    if not found then
      raise exception 'Packaging material % does not exist', v_link.packaging_material_id
        using errcode = '23503';
    end if;

    if v_material.is_active is not true then
      raise exception 'Packaging material % is inactive', v_material.packaging_code
        using errcode = '22023';
    end if;

    if v_link.qty_per_unit::bigint * p_quantity > 100000000 then
      raise exception 'Required packaging quantity for % is too large', v_material.packaging_code
        using errcode = '22023';
    end if;

    v_pkg_required := v_link.qty_per_unit * p_quantity;

    if v_pkg_required > 0 then
      v_packaging := v_packaging || jsonb_build_array(
        jsonb_build_object(
          'packaging_material_id', v_link.packaging_material_id,
          'packaging_code', v_material.packaging_code,
          'quantity', v_pkg_required
        )
      );
    end if;
  end loop;

  -- 3.10 Concurrency-safe kit batch upsert/lookup. The batch expiry is the
  -- earliest consumed component expiry computed above.
  insert into public.batches (product_id, batch_number, mfg_date, expiry_date, batch_mrp)
  values (p_kit_product_id, v_batch_number, p_mfg_date, v_earliest_expiry, v_batch_mrp)
  on conflict (product_id, batch_number) do nothing;

  select *
  into v_kit_batch
  from public.batches
  where product_id = p_kit_product_id
    and batch_number = v_batch_number
  for share;

  if not found then
    raise exception 'Could not create or read kit batch % for product %',
      v_batch_number, p_kit_product_id
      using errcode = 'P0001';
  end if;

  if v_kit_batch.mfg_date is distinct from p_mfg_date
     or v_kit_batch.expiry_date is distinct from v_earliest_expiry
     or v_kit_batch.batch_mrp is distinct from v_batch_mrp
  then
    raise exception 'Kit batch % already exists with different manufacture date, expiry date or MRP',
      v_batch_number
      using errcode = '22023';
  end if;

  v_kit_batch_id := v_kit_batch.id;

  -- 3.11 Advisory-lock every stock slot touched, in deterministic sorted key
  -- order, so concurrent assemblies / adjustments cannot deadlock.
  for v_allocation in
    select *
    from jsonb_to_recordset(v_allocations) as a(
      component_product_id uuid,
      batch_id uuid,
      quantity integer
    )
  loop
    v_lock_keys := array_append(
      v_lock_keys,
      'stock:' || v_allocation.component_product_id::text || ':' || v_allocation.batch_id::text || ':' || p_location_id::text
    );
  end loop;

  for v_link in
    select *
    from jsonb_to_recordset(v_packaging) as p(
      packaging_material_id uuid,
      packaging_code text,
      quantity integer
    )
  loop
    v_lock_keys := array_append(
      v_lock_keys,
      'stock:' || v_link.packaging_material_id::text || ':' || p_location_id::text
    );
  end loop;

  v_lock_keys := array_append(
    v_lock_keys,
    'stock:' || p_kit_product_id::text || ':' || v_kit_batch_id::text || ':' || p_location_id::text
  );

  for v_key in
    select distinct lock_key
    from unnest(v_lock_keys) as lock_keys(lock_key)
    order by lock_key
  loop
    perform pg_advisory_xact_lock(hashtext(v_key));
  end loop;

  v_movement_notes := coalesce(
    nullif(btrim(coalesce(p_notes, '')), ''),
    'Pre-packed kit assembly ' || v_kit.sku_code
  );

  -- 3.12 Deduct every component batch.
  for v_allocation in
    select *
    from jsonb_to_recordset(v_allocations) as a(
      component_product_id uuid,
      batch_id uuid,
      quantity integer
    )
    order by a.component_product_id, a.batch_id
  loop
    v_mov_id := public._exec_stock_movement_returning_id(
      p_item_type       => 'product',
      p_item_id         => v_allocation.component_product_id,
      p_batch_id        => v_allocation.batch_id,
      p_location_id     => p_location_id,
      p_movement_type   => 'adjustment',
      p_quantity_change => -v_allocation.quantity,
      p_reference_id    => v_assembly_id,
      p_notes           => v_movement_notes,
      p_user_id         => v_actor_id
    );

    v_consumed := v_consumed || jsonb_build_array(
      jsonb_build_object(
        'item_type', 'product',
        'item_id', v_allocation.component_product_id,
        'batch_id', v_allocation.batch_id,
        'quantity', v_allocation.quantity,
        'movement_id', v_mov_id
      )
    );
  end loop;

  -- 3.13 Deduct the kit outer packaging.
  for v_link in
    select *
    from jsonb_to_recordset(v_packaging) as p(
      packaging_material_id uuid,
      packaging_code text,
      quantity integer
    )
    order by p.packaging_material_id
  loop
    v_mov_id := public._exec_stock_movement_returning_id(
      p_item_type       => 'packaging',
      p_item_id         => v_link.packaging_material_id,
      p_batch_id        => null,
      p_location_id     => p_location_id,
      p_movement_type   => 'packaging_used',
      p_quantity_change => -v_link.quantity,
      p_reference_id    => v_assembly_id,
      p_notes           => v_movement_notes,
      p_user_id         => v_actor_id
    );

    v_consumed := v_consumed || jsonb_build_array(
      jsonb_build_object(
        'item_type', 'packaging',
        'item_id', v_link.packaging_material_id,
        'batch_id', null,
        'quantity', v_link.quantity,
        'movement_id', v_mov_id
      )
    );
  end loop;

  -- 3.14 Credit the assembled kit batch.
  v_kit_in_mov_id := public._exec_stock_movement_returning_id(
    p_item_type       => 'product',
    p_item_id         => p_kit_product_id,
    p_batch_id        => v_kit_batch_id,
    p_location_id     => p_location_id,
    p_movement_type   => 'stock_in',
    p_quantity_change => p_quantity,
    p_reference_id    => v_assembly_id,
    p_notes           => v_movement_notes,
    p_user_id         => v_actor_id
  );

  -- 3.15 Immutable audit rows.
  insert into public.kit_assemblies (
    id,
    kit_product_id,
    kit_batch_id,
    location_id,
    quantity_assembled,
    kit_in_movement_id,
    notes,
    assembled_by
  )
  values (
    v_assembly_id,
    p_kit_product_id,
    v_kit_batch_id,
    p_location_id,
    p_quantity,
    v_kit_in_mov_id,
    nullif(btrim(coalesce(p_notes, '')), ''),
    v_actor_id
  )
  returning assembly_number into v_assembly_number;

  for v_consumed_row in
    select *
    from jsonb_to_recordset(v_consumed) as c(
      item_type text,
      item_id uuid,
      batch_id uuid,
      quantity integer,
      movement_id uuid
    )
    order by c.item_type, c.item_id, c.batch_id
  loop
    insert into public.kit_assembly_consumptions (
      kit_assembly_id,
      item_type,
      item_id,
      batch_id,
      quantity_consumed,
      stock_movement_id
    )
    values (
      v_assembly_id,
      v_consumed_row.item_type::public.item_type,
      v_consumed_row.item_id,
      v_consumed_row.batch_id,
      v_consumed_row.quantity,
      v_consumed_row.movement_id
    );
  end loop;

  return query
    select v_assembly_id, v_assembly_number, v_kit_batch_id, v_earliest_expiry, v_kit_in_mov_id;
end;
$$;

comment on function public.assemble_prepacked_kits(uuid, uuid, integer, text, date, text, jsonb, text) is
  'Manual kit assembly: validates FEFO-allocated component batches, deducts components and kit outer packaging, credits a kit batch inheriting the EARLIEST component expiry, and writes the immutable kit_assemblies / kit_assembly_consumptions audit. Admin/editor only.';

revoke all on function public.assemble_prepacked_kits(uuid, uuid, integer, text, date, text, jsonb, text) from public;
revoke all on function public.assemble_prepacked_kits(uuid, uuid, integer, text, date, text, jsonb, text) from anon;
grant execute on function public.assemble_prepacked_kits(uuid, uuid, integer, text, date, text, jsonb, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. adjust_stock_manually() — Manual Safety Gate #3
-- ----------------------------------------------------------------------------
create or replace function public.adjust_stock_manually(
  p_location_id        uuid,
  p_item_type          public.item_type,
  p_item_id            uuid,
  p_batch_id           uuid,
  p_reason_code        public.stock_adjustment_reason,
  p_quantity           integer,
  p_notes              text,
  p_external_reference text default null
)
returns table (
  adjustment_id     uuid,
  adjustment_number text,
  quantity_change   integer,
  stock_movement_id uuid
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_role              public.user_role := public.get_my_role();
  v_actor_id          uuid := auth.uid();
  v_clean_notes       text;
  v_location_type     public.location_type;
  v_location_active   boolean;
  v_product_type      public.product_type;
  v_product_kit       public.kit_packing_mode;
  v_batch             public.batches;
  v_qty_change        integer;
  v_mov_type          public.movement_type;
  v_adjustment_id     uuid := gen_random_uuid();
  v_adjustment_number text;
  v_mov_id            uuid;
begin
  -- 4.1 Authorisation.
  if v_role is null then
    raise exception 'Permission denied: no active staff profile for the current session'
      using errcode = '42501';
  end if;

  if v_role not in ('admin', 'editor') then
    raise exception 'Permission denied: role % may not adjust stock', v_role
      using errcode = '42501';
  end if;

  if v_actor_id is null then
    raise exception 'Permission denied: no authenticated user for the current session'
      using errcode = '42501';
  end if;

  -- 4.2 Input validation.
  if p_item_type is null then
    raise exception 'p_item_type is required' using errcode = '22023';
  end if;

  if p_reason_code is null then
    raise exception 'A reason code is required for manual stock adjustments'
      using errcode = '22023';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'p_quantity must be greater than zero' using errcode = '22023';
  end if;

  -- Gate 3: a whitespace-only inspection note is never acceptable. Reject it
  -- before any lock is taken or any movement can be posted.
  if btrim(coalesce(p_notes, '')) = '' then
    raise exception 'An inspection note is required for manual stock adjustments'
      using errcode = '22023';
  end if;

  v_clean_notes := btrim(p_notes);

  -- 4.3 Location: active, and RTO inspections are Main Office / finished goods.
  select location_type, is_active
  into v_location_type, v_location_active
  from public.storage_locations
  where id = p_location_id;

  if not found then
    raise exception 'Storage location % does not exist', p_location_id
      using errcode = '23503';
  end if;

  if not v_location_active then
    raise exception 'Storage location % is inactive', p_location_id
      using errcode = '22023';
  end if;

  if p_reason_code in ('marketplace_rto_restock', 'marketplace_rto_damaged') then
    if p_item_type <> 'product' then
      raise exception 'Marketplace RTO inspections apply to finished products only'
        using errcode = '22023';
    end if;

    if v_location_type <> 'main_office' then
      raise exception 'Marketplace RTO inspections must be recorded at the main office'
        using errcode = '22023';
    end if;
  end if;

  -- 4.4 Item: exists, locked FOR KEY SHARE; pack-on-order kits never hold stock.
  if p_item_type = 'product' then
    select product_type, kit_packing_mode
    into v_product_type, v_product_kit
    from public.products
    where id = p_item_id
    for key share;

    if not found then
      raise exception 'Product % does not exist', p_item_id using errcode = '23503';
    end if;

    if v_product_type = 'combo_kit' and v_product_kit = 'pack_on_order' then
      raise exception 'Pack-on-order combo kits cannot be adjusted; adjust their component products instead'
        using errcode = '22023';
    end if;

    if p_batch_id is null then
      raise exception 'A product batch is required for stock adjustments'
        using errcode = '22023';
    end if;

    select *
    into v_batch
    from public.batches
    where id = p_batch_id
    for share;

    if not found then
      raise exception 'Batch % does not exist', p_batch_id using errcode = '23503';
    end if;

    if v_batch.product_id is distinct from p_item_id then
      raise exception 'Batch % does not belong to product %', p_batch_id, p_item_id
        using errcode = '23503';
    end if;

    if p_reason_code = 'marketplace_rto_restock' and v_batch.expiry_date < current_date then
      raise exception 'Expired returns cannot be restocked; record as marketplace_rto_damaged instead'
        using errcode = '22023';
    end if;
  else
    if p_batch_id is not null then
      raise exception 'Packaging adjustments cannot reference a product batch'
        using errcode = '22023';
    end if;

    perform 1
    from public.packaging_materials
    where id = p_item_id
    for key share;

    if not found then
      raise exception 'Packaging material % does not exist', p_item_id
        using errcode = '23503';
    end if;
  end if;

  -- 4.5 Movement type + signed delta.
  if p_reason_code in ('marketplace_rto_restock', 'physical_count_surplus') then
    v_qty_change := p_quantity;
    v_mov_type := 'adjustment';
  elsif p_reason_code = 'damaged_scrap' then
    v_qty_change := -p_quantity;
    v_mov_type := 'damage';
  elsif p_reason_code = 'expired_write_off' then
    v_qty_change := -p_quantity;
    v_mov_type := 'wastage';
  elsif p_reason_code = 'physical_count_shortage' then
    v_qty_change := -p_quantity;
    v_mov_type := 'adjustment';
  else
    -- marketplace_rto_damaged: audit-only. Dispatch already deducted the
    -- goods, so booking another deduction would double-count the loss.
    v_qty_change := 0;
    v_mov_type := null;
  end if;

  -- 4.6 Post the movement (if any) and the immutable audit row together.
  if v_qty_change <> 0 then
    if p_item_type = 'product' then
      perform pg_advisory_xact_lock(
        hashtext('stock:' || p_item_id::text || ':' || p_batch_id::text || ':' || p_location_id::text)
      );
    else
      perform pg_advisory_xact_lock(
        hashtext('stock:' || p_item_id::text || ':' || p_location_id::text)
      );
    end if;

    v_mov_id := public._exec_stock_movement_returning_id(
      p_item_type       => p_item_type,
      p_item_id         => p_item_id,
      p_batch_id        => p_batch_id,
      p_location_id     => p_location_id,
      p_movement_type   => v_mov_type,
      p_quantity_change => v_qty_change,
      p_reference_id    => v_adjustment_id,
      p_notes           => v_clean_notes,
      p_user_id         => v_actor_id
    );
  end if;

  insert into public.stock_adjustments (
    id,
    location_id,
    item_type,
    item_id,
    batch_id,
    reason_code,
    quantity,
    quantity_change,
    stock_movement_id,
    external_reference,
    notes,
    adjusted_by
  )
  values (
    v_adjustment_id,
    p_location_id,
    p_item_type,
    p_item_id,
    p_batch_id,
    p_reason_code,
    p_quantity,
    v_qty_change,
    v_mov_id,
    nullif(btrim(coalesce(p_external_reference, '')), ''),
    v_clean_notes,
    v_actor_id
  )
  returning adjustment_number into v_adjustment_number;

  return query select v_adjustment_id, v_adjustment_number, v_qty_change, v_mov_id;
end;
$$;

comment on function public.adjust_stock_manually(uuid, public.item_type, uuid, uuid, public.stock_adjustment_reason, integer, text, text) is
  'Manual Safety Gate #3: records an inspected RTO restock / damage, damaged scrap, expired write-off or physical count correction. Posts the matching signed ledger movement (marketplace_rto_damaged is a zero-delta audit row) and the immutable stock_adjustments record in one transaction. Admin/editor only.';

revoke all on function public.adjust_stock_manually(uuid, public.item_type, uuid, uuid, public.stock_adjustment_reason, integer, text, text) from public;
revoke all on function public.adjust_stock_manually(uuid, public.item_type, uuid, uuid, public.stock_adjustment_reason, integer, text, text) from anon;
grant execute on function public.adjust_stock_manually(uuid, public.item_type, uuid, uuid, public.stock_adjustment_reason, integer, text, text) to authenticated;

commit;
