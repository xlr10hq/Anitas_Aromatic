-- ============================================================================
-- 0005_sprint2_products_and_kits.sql
-- Sprint 2 (Backend) — Products, Packaging BOM, Combo Kits
--
-- TARGET: anita-aromatics-testing ONLY. Never run against production.
-- HOW TO RUN: run 0001 → 0004 first, then paste this file into the SQL Editor.
--             Wrapped in one transaction.
--
-- Notes:
--   * `product_type` slugs are single_product | kit_only_item | combo_kit.
--     Display labels ("Single Product", "Kit-Only Item", "Combo / Kit") live
--     in the UI layer.
--   * `kit_packing_mode` is required for combo kits and forbidden for every
--     other type (CHECK constraint).
--   * `kit_only_item` can never be sold separately (CHECK constraint).
--   * Link/component replacement is exposed through two atomic SECURITY
--     DEFINER RPCs so the BOM is never half-written.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Enums
-- ----------------------------------------------------------------------------
do $$
begin
  create type public.product_type as enum ('single_product', 'kit_only_item', 'combo_kit');
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.kit_packing_mode as enum ('pre_packed', 'pack_on_order');
exception
  when duplicate_object then null;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. public.products
-- ----------------------------------------------------------------------------
create table if not exists public.products (
  id                      uuid primary key default gen_random_uuid(),
  sku_code                text not null unique,
  rupyz_product_id        text unique,
  name                    text not null,
  product_type            public.product_type not null default 'single_product',
  is_sold_separately      boolean not null default true,
  kit_packing_mode        public.kit_packing_mode,
  default_mrp             numeric(10, 2) not null,
  reorder_point           integer not null default 0,
  default_manufacturer_id uuid references public.suppliers (id) on delete restrict,
  is_active               boolean not null default true,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),

  constraint products_default_mrp_non_negative
    check (default_mrp >= 0),
  constraint products_reorder_point_non_negative
    check (reorder_point >= 0),
  constraint products_kit_packing_mode_check
    check (
      (product_type = 'combo_kit' and kit_packing_mode is not null)
      or (product_type <> 'combo_kit' and kit_packing_mode is null)
    ),
  constraint products_kit_only_item_check
    check (product_type <> 'kit_only_item' or is_sold_separately = false)
);

comment on table public.products is
  'Sellable products, kit-only children, and combo kits. `default_manufacturer_id` must reference a manufacturer supplier.';
comment on column public.products.rupyz_product_id is
  'Phase 2 Rupyz mapping — kept from day one, not used until Sprint 10.';
comment on column public.products.kit_packing_mode is
  'pre_packed = assembled ahead of time; pack_on_order = children deducted at dispatch. Required for combo_kit only.';

-- ----------------------------------------------------------------------------
-- 3. Deferred batches FK (Sprint 0 created product_id without a reference)
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.batches'::regclass
      and conname = 'batches_product_id_fkey'
  ) then
    alter table public.batches
      add constraint batches_product_id_fkey
      foreign key (product_id) references public.products (id) on delete restrict;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 4. public.product_packaging_links (Packaging BOM)
-- ----------------------------------------------------------------------------
create table if not exists public.product_packaging_links (
  id                    uuid primary key default gen_random_uuid(),
  product_id            uuid not null references public.products (id) on delete cascade,
  packaging_material_id uuid not null references public.packaging_materials (id) on delete restrict,
  qty_per_unit          integer not null,
  created_at            timestamptz not null default now(),

  constraint product_packaging_links_qty_positive
    check (qty_per_unit > 0),
  constraint product_packaging_links_product_material_key
    unique (product_id, packaging_material_id)
);

comment on table public.product_packaging_links is
  'Packaging BOM: how many units of each packaging material one finished unit consumes.';

-- ----------------------------------------------------------------------------
-- 5. public.kit_components
-- ----------------------------------------------------------------------------
create table if not exists public.kit_components (
  id                   uuid primary key default gen_random_uuid(),
  kit_product_id       uuid not null references public.products (id) on delete cascade,
  component_product_id uuid not null references public.products (id) on delete restrict,
  qty_per_kit          integer not null,
  created_at           timestamptz not null default now(),

  constraint kit_components_qty_positive
    check (qty_per_kit > 0),
  constraint kit_components_kit_component_key
    unique (kit_product_id, component_product_id),
  constraint kit_components_no_self_reference
    check (kit_product_id <> component_product_id)
);

comment on table public.kit_components is
  'Combo-kit children. Nested kits are forbidden; children must be single_product or kit_only_item.';

-- ----------------------------------------------------------------------------
-- 6. Indexes
-- ----------------------------------------------------------------------------
create index if not exists idx_products_type_active
  on public.products (product_type, is_active);

create index if not exists idx_products_default_manufacturer
  on public.products (default_manufacturer_id);

create index if not exists idx_product_packaging_links_product
  on public.product_packaging_links (product_id);

create index if not exists idx_product_packaging_links_material
  on public.product_packaging_links (packaging_material_id);

create index if not exists idx_kit_components_kit
  on public.kit_components (kit_product_id);

create index if not exists idx_kit_components_component
  on public.kit_components (component_product_id);

-- ----------------------------------------------------------------------------
-- 7. updated_at trigger
-- ----------------------------------------------------------------------------
drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
  before insert or update on public.products
  for each row
  execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. Product validation trigger
-- ----------------------------------------------------------------------------
create or replace function public.validate_product()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  -- The default manufacturer must actually be a manufacturer.
  if new.default_manufacturer_id is not null then
    if not exists (
      select 1
      from public.suppliers
      where id = new.default_manufacturer_id
        and supplier_type = 'manufacturer'
    ) then
      raise exception 'default_manufacturer_id % must reference a manufacturer supplier',
        new.default_manufacturer_id
        using errcode = 'P0001';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    -- Cannot drop combo-kit status while a kit still has components.
    if old.product_type = 'combo_kit' and new.product_type <> 'combo_kit' then
      if exists (
        select 1
        from public.kit_components
        where kit_product_id = new.id
      ) then
        raise exception 'Cannot change product_type away from combo_kit while it has kit components'
          using errcode = 'P0001';
      end if;
    end if;

    -- Cannot promote to combo_kit while it is a component in another kit.
    if old.product_type <> 'combo_kit' and new.product_type = 'combo_kit' then
      if exists (
        select 1
        from public.kit_components
        where component_product_id = new.id
      ) then
        raise exception 'Cannot change product_type to combo_kit while it is used as a component in another kit'
          using errcode = 'P0001';
      end if;
    end if;
  end if;

  return new;
end;
$$;

comment on function public.validate_product() is
  'Guards product_type transitions against kit_component usage and validates the default manufacturer.';

drop trigger if exists products_validate on public.products;
create trigger products_validate
  before insert or update on public.products
  for each row
  execute function public.validate_product();

-- ----------------------------------------------------------------------------
-- 9. Kit component validation trigger
-- ----------------------------------------------------------------------------
create or replace function public.validate_kit_component()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_kit_type       public.product_type;
  v_component_type public.product_type;
begin
  -- Lock both product rows in deterministic id order so a concurrent
  -- `UPDATE products SET product_type = ...` cannot race (and vice versa).
  -- FOR SHARE conflicts with FOR NO KEY UPDATE, which a product_type update
  -- takes, without deadlocking against other kit validations.
  perform 1
  from public.products
  where id in (new.kit_product_id, new.component_product_id)
  order by id
  for share;

  select product_type
  into v_kit_type
  from public.products
  where id = new.kit_product_id;

  if v_kit_type is null then
    raise exception 'Kit product % does not exist', new.kit_product_id
      using errcode = '23503';
  end if;

  if v_kit_type <> 'combo_kit' then
    raise exception 'kit_product_id must reference a combo_kit product (got %)', v_kit_type
      using errcode = 'P0001';
  end if;

  select product_type
  into v_component_type
  from public.products
  where id = new.component_product_id;

  if v_component_type is null then
    raise exception 'Component product % does not exist', new.component_product_id
      using errcode = '23503';
  end if;

  if v_component_type not in ('single_product', 'kit_only_item') then
    raise exception 'component_product_id must be a single_product or kit_only_item (nested kits are not allowed)'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.validate_kit_component() is
  'A kit must be combo_kit; children must be single_product or kit_only_item (no nesting).';

drop trigger if exists kit_components_validate on public.kit_components;
create trigger kit_components_validate
  before insert or update on public.kit_components
  for each row
  execute function public.validate_kit_component();

-- ----------------------------------------------------------------------------
-- 10. Atomic BOM replacement RPCs
-- ----------------------------------------------------------------------------
create or replace function public.replace_product_packaging_links(
  p_product_id uuid,
  p_links jsonb
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role  public.user_role := public.get_my_role();
  v_count integer := 0;
begin
  if v_role is distinct from 'admin' then
    raise exception 'Permission denied: admin role required to replace packaging links'
      using errcode = '42501';
  end if;

  if p_links is null or jsonb_typeof(p_links) <> 'array' then
    raise exception 'p_links must be a JSON array' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_links) as element
    where element ->> 'packaging_material_id' is null
       or element ->> 'qty_per_unit' is null
  ) then
    raise exception 'Each packaging link requires packaging_material_id and qty_per_unit'
      using errcode = '22023';
  end if;

  -- Lock the product so concurrent BOM edits cannot interleave.
  perform 1 from public.products where id = p_product_id for update;

  if not found then
    raise exception 'Product % does not exist', p_product_id
      using errcode = '23503';
  end if;

  delete from public.product_packaging_links where product_id = p_product_id;

  insert into public.product_packaging_links (product_id, packaging_material_id, qty_per_unit)
  select p_product_id,
         (element ->> 'packaging_material_id')::uuid,
         (element ->> 'qty_per_unit')::integer
  from jsonb_array_elements(p_links) as element;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

comment on function public.replace_product_packaging_links(uuid, jsonb) is
  'Atomically replaces the packaging BOM for a product. Admin only.';

revoke all on function public.replace_product_packaging_links(uuid, jsonb) from public;
revoke all on function public.replace_product_packaging_links(uuid, jsonb) from anon;
grant execute on function public.replace_product_packaging_links(uuid, jsonb) to authenticated;

create or replace function public.replace_kit_components(
  p_kit_product_id uuid,
  p_components jsonb
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role     public.user_role := public.get_my_role();
  v_count    integer := 0;
  v_lock_ids uuid[];
begin
  if v_role is distinct from 'admin' then
    raise exception 'Permission denied: admin role required to replace kit components'
      using errcode = '42501';
  end if;

  if p_components is null or jsonb_typeof(p_components) <> 'array' then
    raise exception 'p_components must be a JSON array' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_components) as element
    where element ->> 'component_product_id' is null
       or element ->> 'qty_per_kit' is null
  ) then
    raise exception 'Each kit component requires component_product_id and qty_per_kit'
      using errcode = '22023';
  end if;

  -- Existence check first (no lock needed to report a missing kit).
  perform 1 from public.products where id = p_kit_product_id;

  if not found then
    raise exception 'Kit product % does not exist', p_kit_product_id
      using errcode = '23503';
  end if;

  -- Build a deduplicated id set (kit + incoming components) and lock it
  -- exclusively in ascending id order. FOR UPDATE serializes BOM replacement
  -- against every other writer, including validate_kit_component's FOR SHARE.
  select array_agg(ids.id order by ids.id)
  into v_lock_ids
  from (
    select p_kit_product_id as id
    union
    select (element ->> 'component_product_id')::uuid
    from jsonb_array_elements(p_components) as element
  ) as ids;

  perform 1
  from public.products
  where id = any(v_lock_ids)
  order by id
  for update;

  delete from public.kit_components where kit_product_id = p_kit_product_id;

  insert into public.kit_components (kit_product_id, component_product_id, qty_per_kit)
  select p_kit_product_id,
         (element ->> 'component_product_id')::uuid,
         (element ->> 'qty_per_kit')::integer
  from jsonb_array_elements(p_components) as element;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

comment on function public.replace_kit_components(uuid, jsonb) is
  'Atomically replaces a combo kit''s children. Admin only; no nested kits.';

revoke all on function public.replace_kit_components(uuid, jsonb) from public;
revoke all on function public.replace_kit_components(uuid, jsonb) from anon;
grant execute on function public.replace_kit_components(uuid, jsonb) to authenticated;

commit;
