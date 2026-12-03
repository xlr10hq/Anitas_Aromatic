-- ============================================================================
-- 0008_sprint3_rls_and_opening_stock_rpc.sql
-- Sprint 3 (Backend) — Buyers/Offers RLS + atomic opening stock RPC
--
-- TARGET: anita-aromatics-testing ONLY.
-- HOW TO RUN: run 0007 first, then paste this file into the SQL Editor.
--
-- Access model:
--   admin  : full CRUD on buyers and offers
--   editor : SELECT only (order entry / offer lookup)
--   viewer : no access at all (Overall Inventory only)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0. Shared ledger writer (Sprint 2 helper, moved here for Sprint 3 upgrades)
-- ----------------------------------------------------------------------------
create or replace function public._exec_stock_movement_returning_id(
  p_item_type       public.item_type,
  p_item_id         uuid,
  p_batch_id        uuid,
  p_location_id     uuid,
  p_movement_type   public.movement_type,
  p_quantity_change integer,
  p_reference_id    uuid default null,
  p_notes           text default null,
  p_user_id         uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role        public.user_role := public.get_my_role();
  v_actor_id    uuid;
  v_balance     public.stock_balances;
  v_on_hand     integer;
  v_reserved    integer;
  v_movement_id uuid;
begin
  -- 7.1 Authorisation: active admin/editor only.
  if v_role is null then
    raise exception 'Permission denied: no active staff profile for the current session'
      using errcode = '42501';
  end if;

  if v_role not in ('admin', 'editor') then
    raise exception 'Permission denied: role % may not move stock', v_role
      using errcode = '42501';
  end if;

  -- 7.2 Attribution. p_user_id may only differ from the auth user for admins
  -- (data migrations / corrections); otherwise it must be the caller.
  if p_user_id is not null and p_user_id is distinct from auth.uid() and v_role <> 'admin' then
    raise exception 'p_user_id must match the authenticated user'
      using errcode = '42501';
  end if;

  v_actor_id := coalesce(auth.uid(), p_user_id);

  if v_actor_id is null then
    raise exception 'p_user_id is required when the session has no auth user'
      using errcode = '22023';
  end if;

  if p_quantity_change is null or p_quantity_change = 0 then
    raise exception 'p_quantity_change must be a non-zero integer'
      using errcode = '22023';
  end if;

  -- 7.3 Referential sanity with human-readable errors.
  perform 1
  from public.storage_locations
  where id = p_location_id
    and is_active = true;

  if not found then
    raise exception 'Storage location % does not exist or is inactive', p_location_id
      using errcode = '23503';
  end if;

  -- Packaging is not batch-tracked: a batch reference is always a caller bug.
  if p_item_type = 'packaging' and p_batch_id is not null then
    raise exception 'Packaging stock movements cannot reference a product batch'
      using errcode = '22023';
  end if;

  -- A product batch must exist AND belong to the product being moved.
  if p_item_type = 'product' and p_batch_id is not null then
    perform 1
    from public.batches
    where id = p_batch_id
      and product_id = p_item_id;

    if not found then
      raise exception 'Batch % does not exist or does not belong to product %',
        p_batch_id, p_item_id
        using errcode = '23503';
    end if;
  end if;

  -- The item must exist in the matching master table.
  if p_item_type = 'product' then
    perform 1 from public.products where id = p_item_id;
  else
    perform 1 from public.packaging_materials where id = p_item_id;
  end if;

  if not found then
    raise exception 'Item % of type % does not exist', p_item_id, p_item_type
      using errcode = '23503';
  end if;

  -- 7.4 Ensure a balance row exists, then lock it for the whole transaction.
  select *
  into v_balance
  from public.stock_balances
  where item_type = p_item_type
    and item_id = p_item_id
    and batch_id is not distinct from p_batch_id
    and location_id = p_location_id
  for update;

  if not found then
    insert into public.stock_balances (item_type, item_id, batch_id, location_id)
    values (p_item_type, p_item_id, p_batch_id, p_location_id)
    on conflict do nothing;

    select *
    into v_balance
    from public.stock_balances
    where item_type = p_item_type
      and item_id = p_item_id
      and batch_id is not distinct from p_batch_id
      and location_id = p_location_id
    for update;

    if not found then
      raise exception 'Could not lock stock balance for item % at location %',
        p_item_id, p_location_id;
    end if;
  end if;

  -- 7.5 Apply the delta. `reserve` moves reserved only; everything else
  -- (including dispatch and transfers) moves on_hand.
  if p_movement_type = 'reserve' then
    v_on_hand  := v_balance.on_hand;
    v_reserved := v_balance.reserved + p_quantity_change;
  else
    v_on_hand  := v_balance.on_hand + p_quantity_change;
    v_reserved := v_balance.reserved;
  end if;

  if v_on_hand < 0 then
    raise exception 'Insufficient stock: on_hand would become % for item % (batch %)',
      v_on_hand, p_item_id, coalesce(p_batch_id::text, 'none')
      using errcode = 'P0001';
  end if;

  if v_reserved < 0 then
    raise exception 'Invalid reservation: reserved would become % for item % (batch %)',
      v_reserved, p_item_id, coalesce(p_batch_id::text, 'none')
      using errcode = 'P0001';
  end if;

  if (v_on_hand - v_reserved) < 0 then
    raise exception 'Insufficient available stock: on_hand % / reserved % for item % (batch %)',
      v_on_hand, v_reserved, p_item_id, coalesce(p_batch_id::text, 'none')
      using errcode = 'P0001';
  end if;

  update public.stock_balances
  set on_hand    = v_on_hand,
      reserved   = v_reserved,
      updated_at = now()
  where id = v_balance.id
  returning * into v_balance;

  -- 7.6 Append the immutable audit row in the same transaction.
  insert into public.stock_movements (
    item_type,
    item_id,
    batch_id,
    location_id,
    movement_type,
    quantity_change,
    reference_id,
    notes,
    created_by
  )
  values (
    p_item_type,
    p_item_id,
    p_batch_id,
    p_location_id,
    p_movement_type,
    p_quantity_change,
    p_reference_id,
    p_notes,
    v_actor_id
  )
  returning id into v_movement_id;

  return v_movement_id;
end;
$$;

create or replace function public.exec_stock_movement(
  p_item_type       public.item_type,
  p_item_id         uuid,
  p_batch_id        uuid,
  p_location_id     uuid,
  p_movement_type   public.movement_type,
  p_quantity_change integer,
  p_reference_id    uuid default null,
  p_notes           text default null,
  p_user_id         uuid default null
)
returns public.stock_balances
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_balance public.stock_balances;
begin
  -- Opening balances have their own admin-only, batch-aware entry point.
  if p_movement_type = 'opening_balance' then
    raise exception 'Opening balance movements must be created via initialize_opening_stock()'
      using errcode = '42501';
  end if;

  -- All validation, locking, balance updates and ledger writes live in the
  -- private helper. This wrapper keeps the original public API intact.
  perform public._exec_stock_movement_returning_id(
    p_item_type       => p_item_type,
    p_item_id         => p_item_id,
    p_batch_id        => p_batch_id,
    p_location_id     => p_location_id,
    p_movement_type   => p_movement_type,
    p_quantity_change => p_quantity_change,
    p_reference_id    => p_reference_id,
    p_notes           => p_notes,
    p_user_id         => p_user_id
  );

  select *
  into v_balance
  from public.stock_balances
  where item_type = p_item_type
    and item_id = p_item_id
    and batch_id is not distinct from p_batch_id
    and location_id = p_location_id;

  return v_balance;
end;
$$;

comment on function public._exec_stock_movement_returning_id(
  public.item_type, uuid, uuid, uuid, public.movement_type, integer, uuid, text, uuid
) is
  'Internal ledger writer: locks/updates stock_balances and returns the exact stock_movements id. Not callable by API roles.';

revoke all on function public._exec_stock_movement_returning_id(
  public.item_type, uuid, uuid, uuid, public.movement_type, integer, uuid, text, uuid
) from public;

revoke all on function public._exec_stock_movement_returning_id(
  public.item_type, uuid, uuid, uuid, public.movement_type, integer, uuid, text, uuid
) from anon;

revoke all on function public._exec_stock_movement_returning_id(
  public.item_type, uuid, uuid, uuid, public.movement_type, integer, uuid, text, uuid
) from authenticated;

comment on function public.exec_stock_movement is
  'Single public entry point for stock writes: delegates to the internal ledger writer and returns the updated balance.';

revoke all on function public.exec_stock_movement(
  public.item_type, uuid, uuid, uuid, public.movement_type, integer, uuid, text, uuid
) from public;

revoke all on function public.exec_stock_movement(
  public.item_type, uuid, uuid, uuid, public.movement_type, integer, uuid, text, uuid
) from anon;

grant execute on function public.exec_stock_movement(
  public.item_type, uuid, uuid, uuid, public.movement_type, integer, uuid, text, uuid
) to authenticated;

-- ----------------------------------------------------------------------------
-- 1. RLS for buyers and offers
-- ----------------------------------------------------------------------------
alter table public.buyers enable row level security;
alter table public.offers enable row level security;

revoke all on public.buyers from anon;
revoke all on public.offers from anon;

grant select, insert, update, delete on public.buyers to authenticated;
grant select, insert, update, delete on public.offers to authenticated;

-- buyers ---------------------------------------------------------------------
drop policy if exists buyers_admin_all on public.buyers;
create policy buyers_admin_all
  on public.buyers
  for all
  to authenticated
  using (public.get_my_role() = 'admin')
  with check (public.get_my_role() = 'admin');

drop policy if exists buyers_editor_read on public.buyers;
create policy buyers_editor_read
  on public.buyers
  for select
  to authenticated
  using (public.get_my_role() = 'editor');

-- No viewer policy: viewers see 0 rows.

-- offers ---------------------------------------------------------------------
drop policy if exists offers_admin_all on public.offers;
create policy offers_admin_all
  on public.offers
  for all
  to authenticated
  using (public.get_my_role() = 'admin')
  with check (public.get_my_role() = 'admin');

drop policy if exists offers_editor_read on public.offers;
create policy offers_editor_read
  on public.offers
  for select
  to authenticated
  using (public.get_my_role() = 'editor');

-- No viewer policy: viewers see 0 rows.

-- ----------------------------------------------------------------------------
-- 2. Atomic opening stock initialization
-- ----------------------------------------------------------------------------
create or replace function public.initialize_opening_stock(
  p_location_id      uuid,
  p_item_type        public.item_type,
  p_item_id          uuid,
  p_quantity         integer,
  p_batch_number     text default null,
  p_manufacture_date date default null,
  p_expiry_date      date default null,
  p_batch_mrp        numeric default null,
  p_notes            text default 'Opening stock initialization'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role          public.user_role := public.get_my_role();
  v_product       public.products;
  v_is_active     boolean;
  v_batch_number  text;
  v_batch         public.batches;
  v_effective_mrp numeric(10, 2);
  v_batch_id      uuid;
  v_movement_id   uuid;
begin
  -- 2.1 Authorisation & basic validation.
  if v_role is distinct from 'admin' then
    raise exception 'Only admins can initialize opening stock' using errcode = '42501';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'p_quantity must be greater than zero' using errcode = '22023';
  end if;

  perform 1
  from public.storage_locations
  where id = p_location_id
    and is_active = true;

  if not found then
    raise exception 'Storage location % does not exist or is inactive', p_location_id
      using errcode = '23503';
  end if;

  if p_item_type = 'product' then
    -- 2.2 Product: batch + expiry are mandatory.
    v_batch_number := btrim(coalesce(p_batch_number, ''));

    if v_batch_number = '' then
      raise exception 'Batch number is required for product opening stock'
        using errcode = '22023';
    end if;

    if p_expiry_date is null then
      raise exception 'Expiry date is required for product opening stock'
        using errcode = '22023';
    end if;

    if p_manufacture_date is not null and p_expiry_date <= p_manufacture_date then
      raise exception 'Expiry date must be after the manufacture date'
        using errcode = '22023';
    end if;

    select *
    into v_product
    from public.products
    where id = p_item_id;

    if not found then
      raise exception 'Product % does not exist', p_item_id using errcode = '23503';
    end if;

    if not v_product.is_active then
      raise exception 'Product % is inactive', p_item_id using errcode = '22023';
    end if;

    if v_product.product_type = 'combo_kit'
       and v_product.kit_packing_mode = 'pack_on_order'
    then
      raise exception 'Pack-on-order combo kits cannot hold opening stock'
        using errcode = '22023';
    end if;

    -- Look for the batch BEFORE applying any MRP fallback. An existing batch
    -- may already carry a positive MRP even when the product default_mrp is 0.
    select *
    into v_batch
    from public.batches
    where product_id = p_item_id
      and batch_number = v_batch_number
    for share;

    if found then
      if v_batch.expiry_date is distinct from p_expiry_date then
        raise exception 'Batch % already exists with expiry date % (requested %)',
          v_batch_number, v_batch.expiry_date, p_expiry_date
          using errcode = 'P0001';
      end if;

      if p_batch_mrp is not null
         and v_batch.batch_mrp is distinct from p_batch_mrp::numeric(10, 2)
      then
        raise exception 'Batch % already exists with MRP % (requested %)',
          v_batch_number, v_batch.batch_mrp, p_batch_mrp
          using errcode = 'P0001';
      end if;
    else
      -- Brand-new batch: only here may the product default MRP be used.
      v_effective_mrp := coalesce(p_batch_mrp, v_product.default_mrp)::numeric(10, 2);

      if v_effective_mrp is null or v_effective_mrp <= 0 then
        raise exception 'Batch MRP must be greater than zero' using errcode = '22023';
      end if;

      insert into public.batches (product_id, batch_number, mfg_date, expiry_date, batch_mrp)
      values (p_item_id, v_batch_number, p_manufacture_date, p_expiry_date, v_effective_mrp)
      on conflict (product_id, batch_number) do nothing;

      select *
      into v_batch
      from public.batches
      where product_id = p_item_id
        and batch_number = v_batch_number
      for share;

      if not found then
        raise exception 'Could not create or read batch %', v_batch_number
          using errcode = 'P0001';
      end if;

      -- Re-validate after the race: a concurrent transaction may have created
      -- the batch with different expiry/MRP.
      if v_batch.expiry_date is distinct from p_expiry_date then
        raise exception 'Batch % already exists with expiry date % (requested %)',
          v_batch_number, v_batch.expiry_date, p_expiry_date
          using errcode = 'P0001';
      end if;

      if p_batch_mrp is not null
         and v_batch.batch_mrp is distinct from p_batch_mrp::numeric(10, 2)
      then
        raise exception 'Batch % already exists with MRP % (requested %)',
          v_batch_number, v_batch.batch_mrp, p_batch_mrp
          using errcode = 'P0001';
      end if;
    end if;

    v_batch_id := v_batch.id;

  elsif p_item_type = 'packaging' then
    -- 2.3 Packaging is not batch-tracked.
    if p_batch_number is not null
       or p_manufacture_date is not null
       or p_expiry_date is not null
       or p_batch_mrp is not null
    then
      raise exception 'Packaging stock is not batch-tracked; batch fields must be null'
        using errcode = '22023';
    end if;

    select is_active
    into v_is_active
    from public.packaging_materials
    where id = p_item_id;

    if not found then
      raise exception 'Packaging material % does not exist', p_item_id
        using errcode = '23503';
    end if;

    if not v_is_active then
      raise exception 'Packaging material % is inactive', p_item_id
        using errcode = '22023';
    end if;

    v_batch_id := null;

  else
    raise exception 'Unsupported item type %', p_item_type using errcode = '22023';
  end if;

  -- 2.4 Serialize first-time inserts for this exact stock slot. Locking a
  -- non-existent stock_balances row with FOR UPDATE would not serialize, so
  -- use a transaction-scoped advisory lock keyed on location/item/batch.
  perform pg_advisory_xact_lock(
    hashtext(p_location_id::text || ':' || p_item_id::text),
    hashtext(p_item_type::text || ':' || coalesce(v_batch_id::text, 'none'))
  );

  perform 1
  from public.stock_movements
  where location_id = p_location_id
    and item_type = p_item_type
    and item_id = p_item_id
    and batch_id is not distinct from v_batch_id
    and movement_type = 'opening_balance'
  limit 1;

  if found then
    raise exception 'Opening stock has already been initialized for this item, location, and batch'
      using errcode = '23505';
  end if;

  v_movement_id := public._exec_stock_movement_returning_id(
    p_item_type       => p_item_type,
    p_item_id         => p_item_id,
    p_batch_id        => v_batch_id,
    p_location_id     => p_location_id,
    p_movement_type   => 'opening_balance',
    p_quantity_change => p_quantity,
    p_reference_id    => null,
    p_notes           => p_notes,
    p_user_id         => null
  );

  return jsonb_build_object(
    'stock_movement_id', v_movement_id,
    'batch_id', v_batch_id
  );
end;
$$;

comment on function public.initialize_opening_stock(
  uuid, public.item_type, uuid, integer, text, date, date, numeric, text
) is
  'Atomically creates/validates a batch (products) and posts an opening_balance movement. Admin only.';

revoke all on function public.initialize_opening_stock(
  uuid, public.item_type, uuid, integer, text, date, date, numeric, text
) from public;

revoke all on function public.initialize_opening_stock(
  uuid, public.item_type, uuid, integer, text, date, date, numeric, text
) from anon;

grant execute on function public.initialize_opening_stock(
  uuid, public.item_type, uuid, integer, text, date, date, numeric, text
) to authenticated;

commit;
