-- ============================================================================
-- 0006_sprint2_rls_and_security_hardening.sql
-- Sprint 2 (Backend) — RLS for products/BOM/kits + Sprint 0 security fixes
--
-- TARGET: anita-aromatics-testing ONLY.
-- HOW TO RUN: run 0005 first, then paste this file into the SQL Editor.
--
-- Hardening changes:
--   1. exec_stock_movement() now validates the item exists in products or
--      packaging_materials before touching stock.
--   2. editors can no longer UPDATE batches (SELECT + INSERT only).
--   3. no direct INSERT/UPDATE policies remain on stock_balances or
--      stock_movements: every stock change goes through exec_stock_movement().
--   4. users_self_read requires is_active = true.
--   5. TRUNCATE on the ledger is revoked.
--   6. the last active admin cannot be demoted, deactivated or deleted.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. RLS for the Sprint 2 tables
-- ----------------------------------------------------------------------------
alter table public.products                enable row level security;
alter table public.product_packaging_links enable row level security;
alter table public.kit_components          enable row level security;

revoke all on public.products                from anon;
revoke all on public.product_packaging_links from anon;
revoke all on public.kit_components          from anon;

grant select, insert, update, delete on public.products                to authenticated;
grant select, insert, update, delete on public.product_packaging_links to authenticated;
grant select, insert, update, delete on public.kit_components          to authenticated;

-- products -------------------------------------------------------------------
drop policy if exists products_admin_all on public.products;
create policy products_admin_all
  on public.products
  for all
  to authenticated
  using (public.get_my_role() = 'admin')
  with check (public.get_my_role() = 'admin');

drop policy if exists products_editor_read on public.products;
create policy products_editor_read
  on public.products
  for select
  to authenticated
  using (public.get_my_role() = 'editor');

drop policy if exists products_viewer_read on public.products;
create policy products_viewer_read
  on public.products
  for select
  to authenticated
  using (public.get_my_role() = 'viewer');

-- product_packaging_links ----------------------------------------------------
drop policy if exists product_packaging_links_admin_all on public.product_packaging_links;
create policy product_packaging_links_admin_all
  on public.product_packaging_links
  for all
  to authenticated
  using (public.get_my_role() = 'admin')
  with check (public.get_my_role() = 'admin');

drop policy if exists product_packaging_links_editor_read on public.product_packaging_links;
create policy product_packaging_links_editor_read
  on public.product_packaging_links
  for select
  to authenticated
  using (public.get_my_role() = 'editor');

drop policy if exists product_packaging_links_viewer_read on public.product_packaging_links;
create policy product_packaging_links_viewer_read
  on public.product_packaging_links
  for select
  to authenticated
  using (public.get_my_role() = 'viewer');

-- kit_components -------------------------------------------------------------
drop policy if exists kit_components_admin_all on public.kit_components;
create policy kit_components_admin_all
  on public.kit_components
  for all
  to authenticated
  using (public.get_my_role() = 'admin')
  with check (public.get_my_role() = 'admin');

drop policy if exists kit_components_editor_read on public.kit_components;
create policy kit_components_editor_read
  on public.kit_components
  for select
  to authenticated
  using (public.get_my_role() = 'editor');

drop policy if exists kit_components_viewer_read on public.kit_components;
create policy kit_components_viewer_read
  on public.kit_components
  for select
  to authenticated
  using (public.get_my_role() = 'viewer');

-- ----------------------------------------------------------------------------
-- 2. Hardening — editors may not UPDATE batches
-- ----------------------------------------------------------------------------
drop policy if exists batches_editor_update on public.batches;

-- ----------------------------------------------------------------------------
-- 3. Hardening — no direct stock writes, even for admins
-- ----------------------------------------------------------------------------
drop policy if exists stock_balances_admin_insert on public.stock_balances;
drop policy if exists stock_balances_admin_update on public.stock_balances;
drop policy if exists stock_movements_admin_insert on public.stock_movements;

-- ----------------------------------------------------------------------------
-- 4. Hardening — inactive users cannot read their own profile
-- ----------------------------------------------------------------------------
drop policy if exists users_self_read on public.users;
create policy users_self_read
  on public.users
  for select
  to authenticated
  using (id = auth.uid() and is_active = true);

-- ----------------------------------------------------------------------------
-- 5. Hardening — TRUNCATE bypasses the append-only trigger
-- ----------------------------------------------------------------------------
revoke truncate on public.stock_movements from authenticated, anon;

-- ----------------------------------------------------------------------------
-- 6. Hardening — protect the last active admin
-- ----------------------------------------------------------------------------
create or replace function public.protect_last_active_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_other_admins integer;
begin
  if old.role = 'admin' and old.is_active = true then
    -- Still an active admin after the update? Nothing to protect.
    if tg_op = 'UPDATE' then
      if new.role = 'admin' and new.is_active = true then
        return new;
      end if;
    end if;

    perform pg_advisory_xact_lock(hashtext('public.users:active_admin_guard'));

    select count(*)
    into v_other_admins
    from public.users
    where role = 'admin'
      and is_active = true
      and id <> old.id;

    if v_other_admins = 0 then
      raise exception 'Cannot demote, deactivate, or delete the last active admin user'
        using errcode = 'P0001';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;

comment on function public.protect_last_active_admin() is
  'Blocks demoting, deactivating or deleting the final active admin account.';

drop trigger if exists users_protect_last_admin on public.users;
create trigger users_protect_last_admin
  before update or delete on public.users
  for each row
  execute function public.protect_last_active_admin();

-- ----------------------------------------------------------------------------
-- 7. Hardening — never strand stock history by deleting a master row
-- ----------------------------------------------------------------------------
create or replace function public.prevent_delete_product_with_stock()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (
       select 1
       from public.stock_balances
       where item_type = 'product'
         and item_id = old.id
     )
     or exists (
       select 1
       from public.stock_movements
       where item_type = 'product'
         and item_id = old.id
     )
  then
    raise exception 'Cannot delete product with existing stock balances or movement history; deactivate it with is_active = false instead'
      using errcode = 'P0001';
  end if;

  return old;
end;
$$;

comment on function public.prevent_delete_product_with_stock() is
  'Blocks deleting a product that appears in stock_balances or stock_movements.';

drop trigger if exists products_prevent_delete_with_stock on public.products;
create trigger products_prevent_delete_with_stock
  before delete on public.products
  for each row
  execute function public.prevent_delete_product_with_stock();

create or replace function public.prevent_delete_packaging_with_stock()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (
       select 1
       from public.stock_balances
       where item_type = 'packaging'
         and item_id = old.id
     )
     or exists (
       select 1
       from public.stock_movements
       where item_type = 'packaging'
         and item_id = old.id
     )
  then
    raise exception 'Cannot delete packaging material with existing stock balances or movement history; deactivate it with is_active = false instead'
      using errcode = 'P0001';
  end if;

  return old;
end;
$$;

comment on function public.prevent_delete_packaging_with_stock() is
  'Blocks deleting a packaging material that appears in stock_balances or stock_movements.';

drop trigger if exists packaging_materials_prevent_delete_with_stock on public.packaging_materials;
create trigger packaging_materials_prevent_delete_with_stock
  before delete on public.packaging_materials
  for each row
  execute function public.prevent_delete_packaging_with_stock();

-- ----------------------------------------------------------------------------
-- 8. Atomic product creation with initial BOM / kit components
-- ----------------------------------------------------------------------------
create or replace function public.create_product_with_links(
  p_sku_code                text,
  p_name                    text,
  p_default_mrp             numeric,
  p_product_type            public.product_type default 'single_product',
  p_is_sold_separately      boolean default true,
  p_kit_packing_mode        public.kit_packing_mode default null,
  p_reorder_point           integer default 0,
  p_default_manufacturer_id uuid default null,
  p_rupyz_product_id        text default null,
  p_is_active               boolean default true,
  p_packaging_links         jsonb default '[]'::jsonb,
  p_kit_components          jsonb default '[]'::jsonb
)
returns public.products
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role    public.user_role := public.get_my_role();
  v_product public.products;
begin
  if v_role is distinct from 'admin' then
    raise exception 'Only admins can create products' using errcode = '42501';
  end if;

  if p_packaging_links is null or jsonb_typeof(p_packaging_links) <> 'array' then
    raise exception 'p_packaging_links must be a JSON array' using errcode = '22023';
  end if;

  if p_kit_components is null or jsonb_typeof(p_kit_components) <> 'array' then
    raise exception 'p_kit_components must be a JSON array' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_packaging_links) as element
    where element ->> 'packaging_material_id' is null
       or element ->> 'qty_per_unit' is null
  ) then
    raise exception 'Each packaging link requires packaging_material_id and qty_per_unit'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_kit_components) as element
    where element ->> 'component_product_id' is null
       or element ->> 'qty_per_kit' is null
  ) then
    raise exception 'Each kit component requires component_product_id and qty_per_kit'
      using errcode = '22023';
  end if;

  -- One statement: the product row, its packaging links and its kit components
  -- are inserted in a single transaction. Any failure rolls everything back.
  insert into public.products (
    sku_code,
    rupyz_product_id,
    name,
    product_type,
    is_sold_separately,
    kit_packing_mode,
    default_mrp,
    reorder_point,
    default_manufacturer_id,
    is_active
  )
  values (
    p_sku_code,
    p_rupyz_product_id,
    p_name,
    p_product_type,
    p_is_sold_separately,
    p_kit_packing_mode,
    p_default_mrp,
    p_reorder_point,
    p_default_manufacturer_id,
    p_is_active
  )
  returning * into v_product;

  insert into public.product_packaging_links (product_id, packaging_material_id, qty_per_unit)
  select v_product.id,
         (element ->> 'packaging_material_id')::uuid,
         (element ->> 'qty_per_unit')::integer
  from jsonb_array_elements(p_packaging_links) as element;

  insert into public.kit_components (kit_product_id, component_product_id, qty_per_kit)
  select v_product.id,
         (element ->> 'component_product_id')::uuid,
         (element ->> 'qty_per_kit')::integer
  from jsonb_array_elements(p_kit_components) as element;

  return v_product;
end;
$$;

comment on function public.create_product_with_links(
  text, text, numeric, public.product_type, boolean, public.kit_packing_mode,
  integer, uuid, text, boolean, jsonb, jsonb
) is
  'Atomically creates a product with its initial packaging BOM and kit components. Admin only.';

revoke all on function public.create_product_with_links(
  text, text, numeric, public.product_type, boolean, public.kit_packing_mode,
  integer, uuid, text, boolean, jsonb, jsonb
) from public;

revoke all on function public.create_product_with_links(
  text, text, numeric, public.product_type, boolean, public.kit_packing_mode,
  integer, uuid, text, boolean, jsonb, jsonb
) from anon;

grant execute on function public.create_product_with_links(
  text, text, numeric, public.product_type, boolean, public.kit_packing_mode,
  integer, uuid, text, boolean, jsonb, jsonb
) to authenticated;

-- ----------------------------------------------------------------------------
-- 9. Hardening — validate the item before moving stock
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

  -- New in Sprint 2: the item must exist in the matching master table.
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

commit;
