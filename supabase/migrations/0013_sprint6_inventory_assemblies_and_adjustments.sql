-- ============================================================================
-- 0013_sprint6_inventory_assemblies_and_adjustments.sql
-- Sprint 6 (Backend) — Multi-location inventory views, distributor batch
-- transfers, pre-packed kit assembly and Manual Safety Gate #3 stock
-- adjustments / marketplace RTO inspection.
--
-- TARGET: anita-aromatics-testing ONLY. Never run against production.
-- HOW TO RUN: run 0001 -> 0012 first, then paste this file into the SQL Editor.
--             Wrapped in one transaction.
--
-- Notes:
--   * `kit_assemblies`, `kit_assembly_consumptions` and `stock_adjustments`
--     are append-only audit records: a BEFORE UPDATE OR DELETE trigger raises
--     42501 for every role (matching `stock_movements_append_only`).
--   * Assembly / adjustment numbers come from dedicated sequences (never
--     `max() + 1`), padded to at least four digits and never truncated, so
--     concurrent writers cannot collide.
--   * `stock_adjustments` is the Gate 3 audit log. It records BOTH the stock
--     movement (for real restocks / write-offs) and the zero-delta inspection
--     outcome (`marketplace_rto_damaged`), so a rejected RTO return is never
--     double-deducted on dispatch while still keeping a permanent paper trail.
--   * Catalog delete guards are added as NEW triggers on the existing
--     `products` / `packaging_materials` tables; no merged migration is edited.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Gate 3 reason enum
-- ----------------------------------------------------------------------------
do $$
begin
  create type public.stock_adjustment_reason as enum (
    'marketplace_rto_restock',
    'marketplace_rto_damaged',
    'damaged_scrap',
    'expired_write_off',
    'physical_count_shortage',
    'physical_count_surplus'
  );
exception
  when duplicate_object then null;
end
$$;

comment on type public.stock_adjustment_reason is
  'Manual Safety Gate #3 reason codes. RTO restock/damaged are finished-goods Main Office inspection outcomes; damaged_scrap/expired_write_off write stock off; physical_count_* reconcile an audit count with the ledger.';

-- ----------------------------------------------------------------------------
-- 2. Concurrency-safe numbering
-- ----------------------------------------------------------------------------
create sequence if not exists public.kit_assembly_number_seq start 1;
create sequence if not exists public.stock_adjustment_number_seq start 1;

revoke all on sequence public.kit_assembly_number_seq from public;
revoke all on sequence public.kit_assembly_number_seq from anon;
revoke all on sequence public.stock_adjustment_number_seq from public;
revoke all on sequence public.stock_adjustment_number_seq from anon;

create or replace function public.generate_kit_assembly_number()
returns text
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  v_seq_text text;
begin
  v_seq_text := nextval('public.kit_assembly_number_seq')::text;

  -- Pad to at least four digits but NEVER truncate: 10000 stays '10000'.
  return 'KIT-' || to_char(current_date, 'YYYY') || '-'
    || lpad(v_seq_text, greatest(4, length(v_seq_text)), '0');
end;
$$;

comment on function public.generate_kit_assembly_number() is
  'Produces KIT-YYYY-NNNN from public.kit_assembly_number_seq (padded to at least 4 digits, never truncated). Only the table default / assemble_prepacked_kits() calls it.';

revoke all on function public.generate_kit_assembly_number() from public;
revoke all on function public.generate_kit_assembly_number() from anon;

create or replace function public.generate_stock_adjustment_number()
returns text
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  v_seq_text text;
begin
  v_seq_text := nextval('public.stock_adjustment_number_seq')::text;

  -- Pad to at least four digits but NEVER truncate: 10000 stays '10000'.
  return 'ADJ-' || to_char(current_date, 'YYYY') || '-'
    || lpad(v_seq_text, greatest(4, length(v_seq_text)), '0');
end;
$$;

comment on function public.generate_stock_adjustment_number() is
  'Produces ADJ-YYYY-NNNN from public.stock_adjustment_number_seq (padded to at least 4 digits, never truncated). Only the table default / adjust_stock_manually() calls it.';

revoke all on function public.generate_stock_adjustment_number() from public;
revoke all on function public.generate_stock_adjustment_number() from anon;

-- ----------------------------------------------------------------------------
-- 3. public.kit_assemblies — pre-packed kit assembly header
-- ----------------------------------------------------------------------------
create table if not exists public.kit_assemblies (
  id                uuid primary key default gen_random_uuid(),
  assembly_number   text not null unique default public.generate_kit_assembly_number(),
  kit_product_id    uuid not null references public.products (id) on delete restrict,
  kit_batch_id      uuid not null references public.batches (id) on delete restrict,
  location_id       uuid not null references public.storage_locations (id) on delete restrict,
  quantity_assembled integer not null,
  kit_in_movement_id uuid not null unique references public.stock_movements (id) on delete restrict,
  notes             text,
  assembled_by      uuid not null references public.users (id) on delete restrict,
  created_at        timestamptz not null default now(),

  constraint kit_assemblies_quantity_positive_check
    check (quantity_assembled > 0)
);

alter table public.kit_assemblies enable row level security;

revoke all on table public.kit_assemblies from anon;

comment on table public.kit_assemblies is
  'Append-only pre-packed kit assembly header. One row per assemble_prepacked_kits() call; the kit batch inherits the earliest expiry of its consumed components.';
comment on column public.kit_assemblies.assembly_number is
  'Server-generated from public.kit_assembly_number_seq (KIT-YYYY-NNNN); immutable after insert.';
comment on column public.kit_assemblies.kit_in_movement_id is
  'The single stock_in ledger row that credited the assembled kit batch.';

-- ----------------------------------------------------------------------------
-- 4. public.kit_assembly_consumptions — component / packaging consumption
-- ----------------------------------------------------------------------------
create table if not exists public.kit_assembly_consumptions (
  id                uuid primary key default gen_random_uuid(),
  kit_assembly_id   uuid not null references public.kit_assemblies (id) on delete restrict,
  item_type         public.item_type not null,
  item_id           uuid not null,
  batch_id          uuid references public.batches (id) on delete restrict,
  quantity_consumed integer not null,
  stock_movement_id uuid not null unique references public.stock_movements (id) on delete restrict,
  created_at        timestamptz not null default now(),

  constraint kit_assembly_consumptions_quantity_positive_check
    check (quantity_consumed > 0),
  constraint kit_assembly_consumptions_batch_rules_check check (
    (item_type = 'product' and batch_id is not null)
    or (item_type = 'packaging' and batch_id is null)
  ),
  constraint kit_assembly_consumptions_line_key
    unique nulls not distinct (kit_assembly_id, item_type, item_id, batch_id)
);

alter table public.kit_assembly_consumptions enable row level security;

revoke all on table public.kit_assembly_consumptions from anon;

comment on table public.kit_assembly_consumptions is
  'Append-only snapshot of every component batch and kit outer-packaging line consumed by one kit assembly. The unique key forbids duplicate lines inside a single assembly.';

-- ----------------------------------------------------------------------------
-- 5. public.stock_adjustments — Manual Safety Gate #3 audit log
-- ----------------------------------------------------------------------------
create table if not exists public.stock_adjustments (
  id                 uuid primary key default gen_random_uuid(),
  adjustment_number  text not null unique default public.generate_stock_adjustment_number(),
  location_id        uuid not null references public.storage_locations (id) on delete restrict,
  item_type          public.item_type not null,
  item_id            uuid not null,
  batch_id           uuid references public.batches (id) on delete restrict,
  reason_code        public.stock_adjustment_reason not null,
  quantity           integer not null,
  quantity_change    integer not null,
  stock_movement_id  uuid unique references public.stock_movements (id) on delete restrict,
  external_reference text,
  notes              text not null,
  adjusted_by        uuid not null references public.users (id) on delete restrict,
  created_at         timestamptz not null default now(),

  constraint stock_adjustments_quantity_positive_check
    check (quantity > 0),
  constraint stock_adjustments_notes_required_check
    check (length(btrim(notes)) > 0),
  constraint stock_adjustments_batch_rules_check check (
    (item_type = 'product' and batch_id is not null)
    or (item_type = 'packaging' and batch_id is null)
  ),
  -- Reason / sign consistency. The zero-delta RTO rejection is audit-only:
  -- dispatch already deducted the goods, so restocking/deducting here would
  -- double-count them.
  constraint stock_adjustments_reason_sign_check check (
    (
      reason_code in ('marketplace_rto_restock', 'physical_count_surplus')
      and quantity_change = quantity
      and stock_movement_id is not null
    )
    or (
      reason_code in ('damaged_scrap', 'expired_write_off', 'physical_count_shortage')
      and quantity_change = -quantity
      and stock_movement_id is not null
    )
    or (
      reason_code = 'marketplace_rto_damaged'
      and quantity_change = 0
      and stock_movement_id is null
    )
  ),
  -- Marketplace returns are finished goods only.
  constraint stock_adjustments_marketplace_product_only_check check (
    reason_code not in ('marketplace_rto_restock', 'marketplace_rto_damaged')
    or item_type = 'product'
  )
);

alter table public.stock_adjustments enable row level security;

revoke all on table public.stock_adjustments from anon;

comment on table public.stock_adjustments is
  'Manual Safety Gate #3 audit log: RTO/customer-return inspection, damaged scrap, expired write-off and physical count corrections. Append-only.';
comment on column public.stock_adjustments.adjustment_number is
  'Server-generated from public.stock_adjustment_number_seq (ADJ-YYYY-NNNN); immutable after insert.';
comment on column public.stock_adjustments.quantity_change is
  'Signed delta actually posted to the ledger; 0 (with a NULL stock_movement_id) for a rejected marketplace RTO inspection.';
comment on column public.stock_adjustments.external_reference is
  'Optional marketplace order id / AWB / claim reference for the RTO inspection trail.';

-- ----------------------------------------------------------------------------
-- 6. Indexes
-- ----------------------------------------------------------------------------
create index if not exists idx_kit_assemblies_product_created
  on public.kit_assemblies (kit_product_id, created_at desc);

create index if not exists idx_kit_assemblies_created
  on public.kit_assemblies (created_at desc, id desc);

create index if not exists idx_kit_assembly_consumptions_assembly
  on public.kit_assembly_consumptions (kit_assembly_id);

create index if not exists idx_kit_assembly_consumptions_item
  on public.kit_assembly_consumptions (item_type, item_id);

create index if not exists idx_stock_adjustments_location_created
  on public.stock_adjustments (location_id, created_at desc);

create index if not exists idx_stock_adjustments_reason_created
  on public.stock_adjustments (reason_code, created_at desc);

create index if not exists idx_stock_adjustments_item
  on public.stock_adjustments (item_type, item_id);

create index if not exists idx_stock_adjustments_created
  on public.stock_adjustments (created_at desc, id desc);

-- ----------------------------------------------------------------------------
-- 7. Append-only guard for every Sprint 6 audit table
-- ----------------------------------------------------------------------------
create or replace function public.inventory_audit_records_append_only()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'Inventory audit records are append-only and cannot be modified or deleted'
    using errcode = '42501';
end;
$$;

comment on function public.inventory_audit_records_append_only() is
  'Blocks UPDATE/DELETE on kit_assemblies, kit_assembly_consumptions and stock_adjustments (42501).';

drop trigger if exists inventory_audit_records_append_only on public.kit_assemblies;
create trigger inventory_audit_records_append_only
  before update or delete on public.kit_assemblies
  for each row
  execute function public.inventory_audit_records_append_only();

drop trigger if exists inventory_audit_records_append_only on public.kit_assembly_consumptions;
create trigger inventory_audit_records_append_only
  before update or delete on public.kit_assembly_consumptions
  for each row
  execute function public.inventory_audit_records_append_only();

drop trigger if exists inventory_audit_records_append_only on public.stock_adjustments;
create trigger inventory_audit_records_append_only
  before update or delete on public.stock_adjustments
  for each row
  execute function public.inventory_audit_records_append_only();

-- ----------------------------------------------------------------------------
-- 8. Catalog delete protection (Gate 3 / kit audit references)
-- ----------------------------------------------------------------------------
-- 0003/0005 already block deleting items with stock history and 0009 blocks
-- purchase-order references. A zero-movement `marketplace_rto_damaged` row is
-- the only audit record with no ledger row at all, so the catalog guard must
-- also scan the Sprint 6 audit tables or such a product could be orphaned.
create or replace function public.prevent_delete_item_referenced_by_inventory_audit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_table_name = 'products' then
    if exists (
      select 1
      from public.stock_adjustments
      where item_type = 'product'
        and item_id = old.id
    )
    or exists (
      select 1
      from public.kit_assembly_consumptions
      where item_type = 'product'
        and item_id = old.id
    )
    then
      raise exception 'Cannot delete product because it is referenced by a stock adjustment or kit assembly. Deactivate it instead.'
        using errcode = '23503';
    end if;
  elsif tg_table_name = 'packaging_materials' then
    if exists (
      select 1
      from public.stock_adjustments
      where item_type = 'packaging'
        and item_id = old.id
    )
    or exists (
      select 1
      from public.kit_assembly_consumptions
      where item_type = 'packaging'
        and item_id = old.id
    )
    then
      raise exception 'Cannot delete packaging material because it is referenced by a stock adjustment or kit assembly. Deactivate it instead.'
        using errcode = '23503';
    end if;
  end if;

  return old;
end;
$$;

comment on function public.prevent_delete_item_referenced_by_inventory_audit() is
  'Blocks deleting a product or packaging material that is still referenced by stock_adjustments or kit_assembly_consumptions (23503).';

drop trigger if exists products_prevent_delete_referenced_by_inventory_audit on public.products;
create trigger products_prevent_delete_referenced_by_inventory_audit
  before delete on public.products
  for each row
  execute function public.prevent_delete_item_referenced_by_inventory_audit();

drop trigger if exists packaging_materials_prevent_delete_referenced_by_inventory_audit on public.packaging_materials;
create trigger packaging_materials_prevent_delete_referenced_by_inventory_audit
  before delete on public.packaging_materials
  for each row
  execute function public.prevent_delete_item_referenced_by_inventory_audit();

commit;
