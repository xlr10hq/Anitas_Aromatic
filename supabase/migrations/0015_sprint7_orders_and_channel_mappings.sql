-- ============================================================================
-- 0015_sprint7_orders_and_channel_mappings.sql
-- Sprint 7 (Backend) — Channel-agnostic orders, channel SKU mappings, house D2C
-- buyer accounts and the immutable FEFO dispatch allocation snapshot.
--
-- TARGET: anita-aromatics-testing ONLY. Never run against production.
-- HOW TO RUN: run 0001 -> 0014 first, then paste this file into the SQL Editor.
--             Wrapped in one transaction.
--
-- Notes:
--   * `orders`, `order_items` and `order_dispatch_allocations` accept NO direct
--     writes from the API (RLS + grants are added in 0016): every write goes
--     through create_order_with_items() / cancel_order() / dispatch_order().
--   * `order_dispatch_allocations` is an append-only snapshot used for FEFO and
--     pack-on-order audit; a BEFORE UPDATE OR DELETE trigger raises 42501 for
--     every role.
--   * Order numbers come from a dedicated sequence (never `max() + 1`) padded
--     to at least four digits and never truncated, so concurrent writers cannot
--     collide.
--   * The three house D2C marketplace buyers are provisioned idempotently so a
--     re-run of this migration is safe.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Enums
-- ----------------------------------------------------------------------------
do $$
begin
  create type public.order_channel as enum (
    'in_house',
    'rupyz',
    'distributor_direct',
    'shopify',
    'amazon',
    'flipkart'
  );
exception
  when duplicate_object then null;
end
$$;

comment on type public.order_channel is
  'Where an order was booked: in_house / distributor_direct / rupyz are B2B channels; shopify / amazon / flipkart are marketplace channels routed through a house D2C buyer.';

do $$
begin
  create type public.order_status as enum ('pending', 'dispatched', 'cancelled');
exception
  when duplicate_object then null;
end
$$;

comment on type public.order_status is
  'Order lifecycle: pending -> dispatched | cancelled. Dispatched and cancelled are terminal.';

-- ----------------------------------------------------------------------------
-- 2. Concurrency-safe order numbering
-- ----------------------------------------------------------------------------
create sequence if not exists public.order_number_seq start 1;

revoke all on sequence public.order_number_seq from public;
revoke all on sequence public.order_number_seq from anon;

create or replace function public.generate_order_number()
returns text
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  v_seq_text text;
begin
  v_seq_text := nextval('public.order_number_seq')::text;

  -- Pad to at least four digits but NEVER truncate: 10000 stays '10000'.
  return 'ORD-' || to_char(current_date, 'YYYY') || '-'
    || lpad(v_seq_text, greatest(4, length(v_seq_text)), '0');
end;
$$;

comment on function public.generate_order_number() is
  'Produces ORD-YYYY-NNNN from public.order_number_seq (padded to at least 4 digits, never truncated). Only the orders.order_number default calls it.';

revoke all on function public.generate_order_number() from public;
revoke all on function public.generate_order_number() from anon;

-- ----------------------------------------------------------------------------
-- 3. public.channel_sku_mappings
--    Marketplace / Rupyz external SKU -> internal product mapping.
-- ----------------------------------------------------------------------------
create table if not exists public.channel_sku_mappings (
  id                  uuid primary key default gen_random_uuid(),
  channel             public.order_channel not null,
  external_sku        text not null,
  external_listing_id text,
  product_id          uuid not null references public.products (id) on delete restrict,
  pack_multiplier     integer not null default 1,
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint channel_sku_mappings_channel_check
    check (channel in ('rupyz', 'shopify', 'amazon', 'flipkart')),
  constraint channel_sku_mappings_external_sku_length_check
    check (length(btrim(external_sku)) > 0 and length(btrim(external_sku)) <= 120),
  constraint channel_sku_mappings_external_listing_id_length_check
    check (
      external_listing_id is null
      or (length(btrim(external_listing_id)) > 0 and length(btrim(external_listing_id)) <= 120)
    ),
  constraint channel_sku_mappings_pack_multiplier_positive_check
    check (pack_multiplier > 0)
);

alter table public.channel_sku_mappings enable row level security;
revoke all on table public.channel_sku_mappings from anon;

comment on table public.channel_sku_mappings is
  'Maps an external marketplace / Rupyz SKU (and optional listing id) to an internal sellable product. pack_multiplier converts a marketplace bundle (e.g. pack of 3) into base units.';
comment on column public.channel_sku_mappings.external_sku is
  'Trimmed external SKU; unique per channel case-insensitively.';
comment on column public.channel_sku_mappings.pack_multiplier is
  'How many base units one marketplace line represents. Billed quantity is multiplied at import time.';

-- Validation trigger: trim, lock the product and enforce sellability.
create or replace function public.validate_channel_sku_mapping()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sku_code          text;
  v_is_active         boolean;
  v_is_sold_separately boolean;
begin
  new.external_sku := btrim(new.external_sku);
  new.external_listing_id := nullif(btrim(coalesce(new.external_listing_id, '')), '');

  select sku_code, is_active, is_sold_separately
  into v_sku_code, v_is_active, v_is_sold_separately
  from public.products
  where id = new.product_id
  for key share;

  if not found then
    raise exception 'Product % does not exist', new.product_id
      using errcode = '23503';
  end if;

  if v_is_sold_separately is not true then
    raise exception 'Kit-only or non-sellable items cannot be mapped to marketplace SKUs'
      using errcode = '22023';
  end if;

  if tg_op = 'INSERT' then
    if v_is_active is not true then
      raise exception 'Product % is inactive and cannot be mapped', v_sku_code
        using errcode = '22023';
    end if;
  elsif new.product_id is distinct from old.product_id
     or (new.is_active is true and old.is_active is not true)
  then
    if v_is_active is not true then
      raise exception 'Product % is inactive and cannot be mapped', v_sku_code
        using errcode = '22023';
    end if;
  end if;

  return new;
end;
$$;

comment on function public.validate_channel_sku_mapping() is
  'Trims external keys, locks the product FOR KEY SHARE and rejects kit-only/inactive products (22023) on insert, product change or reactivation.';

drop trigger if exists channel_sku_mappings_validate on public.channel_sku_mappings;
create trigger channel_sku_mappings_validate
  before insert or update on public.channel_sku_mappings
  for each row
  execute function public.validate_channel_sku_mapping();

drop trigger if exists channel_sku_mappings_set_updated_at on public.channel_sku_mappings;
create trigger channel_sku_mappings_set_updated_at
  before insert or update on public.channel_sku_mappings
  for each row
  execute function public.set_updated_at();

-- Unique keys (case-insensitive, trimmed).
create unique index if not exists idx_channel_sku_mappings_channel_sku
  on public.channel_sku_mappings (channel, lower(btrim(external_sku)));

create unique index if not exists idx_channel_sku_mappings_channel_listing
  on public.channel_sku_mappings (channel, lower(btrim(external_listing_id)))
  where external_listing_id is not null;

create index if not exists idx_channel_sku_mappings_product
  on public.channel_sku_mappings (product_id);

create index if not exists idx_channel_sku_mappings_channel_active
  on public.channel_sku_mappings (channel, is_active);

-- ----------------------------------------------------------------------------
-- 4. public.orders
-- ----------------------------------------------------------------------------
create table if not exists public.orders (
  id                         uuid primary key default gen_random_uuid(),
  order_number               text not null unique default public.generate_order_number(),
  channel                    public.order_channel not null default 'in_house',
  external_order_id          text,
  external_shipment_id       text,
  buyer_id                   uuid not null references public.buyers (id) on delete restrict,
  fulfilled_from_location_id uuid not null references public.storage_locations (id) on delete restrict,
  order_date                 date not null default current_date,
  status                     public.order_status not null default 'pending',
  buyer_discount_pct         numeric(5, 2) not null default 0,
  customer_name              text,
  shipping_city              text,
  awb_number                 text,
  notes                      text,
  gross_amount               numeric(14, 2) not null default 0,
  discount_amount            numeric(14, 2) not null default 0,
  net_amount                 numeric(14, 2) not null default 0,
  created_by                 uuid not null references public.users (id) on delete restrict,
  dispatched_by              uuid references public.users (id) on delete restrict,
  dispatched_at              timestamptz,
  cancelled_by               uuid references public.users (id) on delete restrict,
  cancelled_at               timestamptz,
  cancellation_reason        text,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),

  constraint orders_external_order_id_check
    check (external_order_id is null or length(btrim(external_order_id)) > 0),
  constraint orders_external_shipment_id_check
    check (external_shipment_id is null or length(btrim(external_shipment_id)) > 0),
  constraint orders_buyer_discount_range_check
    check (buyer_discount_pct >= 0 and buyer_discount_pct <= 100),
  constraint orders_gross_amount_non_negative_check
    check (gross_amount >= 0),
  constraint orders_discount_amount_non_negative_check
    check (discount_amount >= 0),
  constraint orders_net_amount_non_negative_check
    check (net_amount >= 0),
  constraint orders_dispatch_metadata_check check (
    (status = 'dispatched' and dispatched_by is not null and dispatched_at is not null)
    or (status <> 'dispatched' and dispatched_by is null and dispatched_at is null)
  ),
  constraint orders_cancellation_metadata_check check (
    (
      status = 'cancelled'
      and cancelled_by is not null
      and cancelled_at is not null
      and length(btrim(coalesce(cancellation_reason, ''))) > 0
    )
    or (
      status <> 'cancelled'
      and cancelled_by is null
      and cancelled_at is null
      and cancellation_reason is null
    )
  )
);

alter table public.orders enable row level security;
revoke all on table public.orders from anon;

comment on table public.orders is
  'Channel-agnostic sales order header. Written only by create_order_with_items(), cancel_order() and dispatch_order(); hard deletes are blocked.';
comment on column public.orders.order_number is
  'Server-generated from public.order_number_seq (ORD-YYYY-NNNN); immutable after insert.';
comment on column public.orders.external_order_id is
  'Marketplace / Rupyz order id; unique per channel case-insensitively so re-imports are idempotent.';
comment on column public.orders.gross_amount is
  'Recomputed from order_items by the RPCs; bills billed_quantity only (free units never add to gross).';

-- Idempotent multi-channel imports & Alpha v2 webhooks.
create unique index if not exists idx_orders_channel_external_order_id
  on public.orders (channel, lower(btrim(external_order_id)))
  where external_order_id is not null;

create index if not exists idx_orders_status_order_date
  on public.orders (status, order_date desc, created_at desc);

create index if not exists idx_orders_channel_status_order_date
  on public.orders (channel, status, order_date desc);

create index if not exists idx_orders_buyer_order_date
  on public.orders (buyer_id, order_date desc);

create index if not exists idx_orders_fulfilled_from_location
  on public.orders (fulfilled_from_location_id);

create index if not exists idx_orders_created
  on public.orders (created_at desc, id desc);

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at
  before insert or update on public.orders
  for each row
  execute function public.set_updated_at();

-- Orders are never hard-deleted; cancel a pending order instead.
create or replace function public.prevent_order_delete()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'Orders cannot be deleted; cancel pending orders instead'
    using errcode = '42501';
end;
$$;

comment on function public.prevent_order_delete() is
  'Blocks hard deletes of orders (42501); cancel a pending order instead.';

drop trigger if exists orders_prevent_delete on public.orders;
create trigger orders_prevent_delete
  before delete on public.orders
  for each row
  execute function public.prevent_order_delete();

-- ----------------------------------------------------------------------------
-- 5. public.order_items
-- ----------------------------------------------------------------------------
create table if not exists public.order_items (
  id                 uuid primary key default gen_random_uuid(),
  order_id           uuid not null references public.orders (id) on delete restrict,
  product_id         uuid not null references public.products (id) on delete restrict,
  applied_offer_id   uuid references public.offers (id) on delete restrict,
  billed_quantity    integer not null,
  free_quantity      integer not null default 0,
  total_quantity     integer generated always as (billed_quantity + free_quantity) stored,
  unit_mrp           numeric(12, 2) not null,
  base_discount_pct  numeric(5, 2) not null default 0,
  extra_discount_pct numeric(5, 2) not null default 0,
  final_discount_pct numeric(5, 2) not null default 0,
  line_gross         numeric(14, 2) generated always as (round(billed_quantity * unit_mrp, 2)) stored,
  line_discount      numeric(14, 2) generated always as (
    round(billed_quantity * unit_mrp * final_discount_pct / 100.0, 2)
  ) stored,
  line_net           numeric(14, 2) generated always as (
    round(billed_quantity * unit_mrp, 2)
    - round(billed_quantity * unit_mrp * final_discount_pct / 100.0, 2)
  ) stored,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  constraint order_items_billed_quantity_positive_check
    check (billed_quantity > 0),
  constraint order_items_free_quantity_non_negative_check
    check (free_quantity >= 0),
  constraint order_items_unit_mrp_non_negative_check
    check (unit_mrp >= 0),
  constraint order_items_base_discount_range_check
    check (base_discount_pct >= 0 and base_discount_pct <= 100),
  constraint order_items_extra_discount_range_check
    check (extra_discount_pct >= 0 and extra_discount_pct <= 100),
  constraint order_items_final_discount_range_check
    check (final_discount_pct >= 0 and final_discount_pct <= 100)
);

alter table public.order_items enable row level security;
revoke all on table public.order_items from anon;

comment on table public.order_items is
  'Order lines. Gross pricing bills billed_quantity only; dispatch always deducts billed_quantity + free_quantity. Duplicate product lines are intentional (marketplace single + multi-pack lines at different prices).';
comment on column public.order_items.total_quantity is
  'Generated billed_quantity + free_quantity; this is what FEFO dispatch deducts.';
comment on column public.order_items.line_gross is
  'Generated billed_quantity * unit_mrp (free units never add to gross).';
comment on column public.order_items.line_discount is
  'Generated billed_quantity * unit_mrp * final_discount_pct / 100.';
comment on column public.order_items.line_net is
  'Generated line_gross - line_discount.';

create index if not exists idx_order_items_order
  on public.order_items (order_id);

create index if not exists idx_order_items_product
  on public.order_items (product_id);

drop trigger if exists order_items_set_updated_at on public.order_items;
create trigger order_items_set_updated_at
  before insert or update on public.order_items
  for each row
  execute function public.set_updated_at();

create or replace function public.prevent_order_item_delete()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'Order items cannot be deleted'
    using errcode = '42501';
end;
$$;

comment on function public.prevent_order_item_delete() is
  'Blocks hard deletes of order_items (42501).';

drop trigger if exists order_items_prevent_delete on public.order_items;
create trigger order_items_prevent_delete
  before delete on public.order_items
  for each row
  execute function public.prevent_order_item_delete();

-- ----------------------------------------------------------------------------
-- 6. public.order_dispatch_allocations
--    Immutable FEFO / pack-on-order deduction snapshot.
-- ----------------------------------------------------------------------------
create table if not exists public.order_dispatch_allocations (
  id                  uuid primary key default gen_random_uuid(),
  order_id            uuid not null references public.orders (id) on delete restrict,
  order_item_id       uuid not null references public.order_items (id) on delete restrict,
  item_type           public.item_type not null,
  item_id             uuid not null,
  batch_id            uuid references public.batches (id) on delete restrict,
  batch_mrp           numeric(10, 2),
  quantity_dispatched integer not null,
  stock_movement_id   uuid not null unique references public.stock_movements (id) on delete restrict,
  created_at          timestamptz not null default now(),

  constraint order_dispatch_allocations_quantity_positive_check
    check (quantity_dispatched > 0),
  constraint order_dispatch_allocations_batch_mrp_non_negative_check
    check (batch_mrp is null or batch_mrp >= 0),
  constraint order_dispatch_allocations_batch_rules_check check (
    (item_type = 'product' and batch_id is not null and batch_mrp is not null)
    or (item_type = 'packaging' and batch_id is null and batch_mrp is null)
  ),
  constraint order_dispatch_allocations_line_key
    unique nulls not distinct (order_item_id, item_type, item_id, batch_id)
);

alter table public.order_dispatch_allocations enable row level security;
revoke all on table public.order_dispatch_allocations from anon;

comment on table public.order_dispatch_allocations is
  'Append-only FEFO dispatch snapshot: every product batch and pack-on-order packaging deduction, linked to the exact stock_movements row. Missing (expired) batches stay in the audit trail because batch_id FKs are RESTRICT.';
comment on column public.order_dispatch_allocations.batch_mrp is
  'Batch MRP snapshotted at dispatch (product rows only) so B2B weighted-MRP pricing stays reproducible.';
comment on column public.order_dispatch_allocations.stock_movement_id is
  'The exact ledger row posted for this allocation; unique so an allocation can never be double-booked.';

create index if not exists idx_order_dispatch_allocations_order
  on public.order_dispatch_allocations (order_id);

create index if not exists idx_order_dispatch_allocations_order_item
  on public.order_dispatch_allocations (order_item_id);

create index if not exists idx_order_dispatch_allocations_item
  on public.order_dispatch_allocations (item_type, item_id);

create index if not exists idx_order_dispatch_allocations_batch
  on public.order_dispatch_allocations (batch_id)
  where batch_id is not null;

create or replace function public.order_dispatch_allocations_append_only()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'Order dispatch allocations are append-only and cannot be modified or deleted'
    using errcode = '42501';
end;
$$;

comment on function public.order_dispatch_allocations_append_only() is
  'Blocks UPDATE/DELETE on order_dispatch_allocations (42501), including for the table owner.';

drop trigger if exists order_dispatch_allocations_append_only on public.order_dispatch_allocations;
create trigger order_dispatch_allocations_append_only
  before update or delete on public.order_dispatch_allocations
  for each row
  execute function public.order_dispatch_allocations_append_only();

-- ----------------------------------------------------------------------------
-- 7. Catalog delete protection (packaging referenced by a dispatch)
--    products are already protected by the order_items / channel mapping FKs.
-- ----------------------------------------------------------------------------
create or replace function public.prevent_delete_packaging_referenced_by_dispatch()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1
    from public.order_dispatch_allocations
    where item_type = 'packaging'
      and item_id = old.id
  ) then
    raise exception 'Cannot delete packaging material because it is referenced by an order dispatch. Deactivate it instead.'
      using errcode = '23503';
  end if;

  return old;
end;
$$;

comment on function public.prevent_delete_packaging_referenced_by_dispatch() is
  'Blocks deleting a packaging material referenced by order_dispatch_allocations (23503).';

drop trigger if exists packaging_materials_prevent_delete_referenced_by_dispatch
  on public.packaging_materials;
create trigger packaging_materials_prevent_delete_referenced_by_dispatch
  before delete on public.packaging_materials
  for each row
  execute function public.prevent_delete_packaging_referenced_by_dispatch();

-- ----------------------------------------------------------------------------
-- 8. House D2C marketplace buyer accounts (idempotent)
-- ----------------------------------------------------------------------------
insert into public.buyers (company_name, buyer_type, base_discount_pct, payment_terms, is_active)
select
  v.company_name,
  'd2c'::public.buyer_type,
  0,
  v.payment_terms,
  true
from (
  values
    ('Shopify Website (D2C)', 'Prepaid'),
    ('Amazon India (Marketplace)', 'Marketplace Settlement'),
    ('Flipkart (Marketplace)', 'Marketplace Settlement')
) as v(company_name, payment_terms)
where not exists (
  select 1
  from public.buyers b
  where lower(btrim(b.company_name)) = lower(btrim(v.company_name))
);

commit;
