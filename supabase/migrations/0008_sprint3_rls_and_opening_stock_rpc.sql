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

    v_effective_mrp := coalesce(p_batch_mrp, v_product.default_mrp)::numeric(10, 2);

    if v_effective_mrp is null or v_effective_mrp <= 0 then
      raise exception 'Batch MRP must be greater than zero' using errcode = '22023';
    end if;

    -- Concurrency-safe: create the batch if missing, then lock the existing row.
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

    v_batch_id := v_batch.id;

    perform public.exec_stock_movement(
      p_item_type       => 'product',
      p_item_id         => p_item_id,
      p_batch_id        => v_batch_id,
      p_location_id     => p_location_id,
      p_movement_type   => 'opening_balance',
      p_quantity_change => p_quantity,
      p_reference_id    => null,
      p_notes           => p_notes,
      p_user_id         => null
    );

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

    perform public.exec_stock_movement(
      p_item_type       => 'packaging',
      p_item_id         => p_item_id,
      p_batch_id        => null,
      p_location_id     => p_location_id,
      p_movement_type   => 'opening_balance',
      p_quantity_change => p_quantity,
      p_reference_id    => null,
      p_notes           => p_notes,
      p_user_id         => null
    );

    v_batch_id := null;

  else
    raise exception 'Unsupported item type %', p_item_type using errcode = '22023';
  end if;

  -- 2.4 exec_stock_movement() locked the balance row, so the newest movement
  -- for this exact key is the one just written.
  select id
  into v_movement_id
  from public.stock_movements
  where item_type = p_item_type
    and item_id = p_item_id
    and location_id = p_location_id
    and batch_id is not distinct from v_batch_id
  order by created_at desc
  limit 1;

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
