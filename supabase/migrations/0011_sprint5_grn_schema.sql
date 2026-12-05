-- ============================================================================
-- 0011_sprint5_grn_schema.sql
-- Sprint 5 (Backend) — Goods Receipt Notes (Manual Safety Gate #2) schema
--
-- TARGET: anita-aromatics-testing ONLY. Never run against production.
-- HOW TO RUN: run 0001 -> 0010 first, then paste this file into the SQL Editor.
--             Wrapped in one transaction.
--
-- Notes:
--   * `grn_number` is generated from a dedicated sequence (never `max() + 1`),
--     padded to at least four digits and never truncated, so concurrent
--     receipts cannot collide on the number.
--   * GRN headers, lines and packaging-deduction audit rows are append-only:
--     a BEFORE UPDATE OR DELETE trigger raises 42501, matching the
--     `stock_movements_append_only` pattern from 0002.
--   * `grn_packaging_deductions` is an immutable snapshot of exactly what the
--     factory consumed for a receipt, so GRN history never drifts when a
--     product's packaging BOM is edited later.
--   * `validate_purchase_order_item()` is replaced here (0009 is NEVER edited)
--     to tighten post-draft `received_qty` writes.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Concurrency-safe GRN numbering
-- ----------------------------------------------------------------------------
create sequence if not exists public.grn_number_seq start 1;

create or replace function public.generate_grn_number()
returns text
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  v_seq_text text;
begin
  v_seq_text := nextval('public.grn_number_seq')::text;

  -- Pad to at least four digits but NEVER truncate: 10000 stays '10000'.
  return 'GRN-' || to_char(current_date, 'YYYY') || '-'
    || lpad(v_seq_text, greatest(4, length(v_seq_text)), '0');
end;
$$;

comment on function public.generate_grn_number() is
  'Produces GRN-YYYY-NNNN from public.grn_number_seq (padded to at least 4 digits, never truncated). Only called from submit_grn(), so API roles get no execute grant.';

revoke all on function public.generate_grn_number() from public;
revoke all on function public.generate_grn_number() from anon;

-- ----------------------------------------------------------------------------
-- 2. public.goods_receipt_notes — GRN header (Gate 2)
-- ----------------------------------------------------------------------------
create table if not exists public.goods_receipt_notes (
  id                      uuid primary key default gen_random_uuid(),
  grn_number              text not null unique default public.generate_grn_number(),
  purchase_order_id       uuid not null references public.purchase_orders (id) on delete restrict,
  supplier_id             uuid not null references public.suppliers (id) on delete restrict,
  delivery_location_id    uuid not null references public.storage_locations (id) on delete restrict,
  received_date           date not null default current_date,
  supplier_invoice_number text,
  notes                   text,
  received_by             uuid not null references public.users (id) on delete restrict,
  created_at              timestamptz not null default now()
);

alter table public.goods_receipt_notes enable row level security;

revoke all on table public.goods_receipt_notes from anon;

comment on table public.goods_receipt_notes is
  'Goods Receipt Note header (Manual Safety Gate #2). Append-only: rows must never be updated or deleted.';
comment on column public.goods_receipt_notes.grn_number is
  'Server-generated from public.grn_number_seq (GRN-YYYY-NNNN); immutable after insert.';
comment on column public.goods_receipt_notes.received_by is
  'The admin/editor who submitted the receipt (auth.uid() at submit_grn() time).';

-- ----------------------------------------------------------------------------
-- 3. public.grn_items — received / damaged / wastage per PO line
-- ----------------------------------------------------------------------------
create table if not exists public.grn_items (
  id                    uuid primary key default gen_random_uuid(),
  grn_id                uuid not null references public.goods_receipt_notes (id) on delete restrict,
  purchase_order_item_id uuid not null references public.purchase_order_items (id) on delete restrict,
  item_type             public.item_type not null,
  item_id               uuid not null,
  batch_id              uuid references public.batches (id) on delete restrict,
  received_qty          integer not null check (received_qty >= 0),
  damaged_qty           integer not null default 0 check (damaged_qty >= 0),
  packaging_wastage_qty integer not null default 0 check (packaging_wastage_qty >= 0),
  unit_cost             numeric(12, 2) not null check (unit_cost >= 0),
  created_at            timestamptz not null default now(),

  constraint grn_items_received_or_damaged_check
    check (received_qty + damaged_qty > 0),
  constraint grn_items_batch_rules_check check (
    (item_type = 'product' and batch_id is not null)
    or (
      item_type = 'packaging'
      and batch_id is null
      and packaging_wastage_qty = 0
    )
  ),
  constraint grn_items_grn_po_item_key unique (grn_id, purchase_order_item_id)
);

alter table public.grn_items enable row level security;

revoke all on table public.grn_items from anon;

comment on table public.grn_items is
  'GRN lines. Append-only. `received_qty` enters stock; `damaged_qty` and `packaging_wastage_qty` only drive factory packaging consumption.';
comment on column public.grn_items.unit_cost is
  'Snapshot of purchase_order_items.unit_price at receipt time (also copied into batches.cost_price for products).';

-- ----------------------------------------------------------------------------
-- 4. public.grn_packaging_deductions — immutable factory consumption snapshot
-- ----------------------------------------------------------------------------
create table if not exists public.grn_packaging_deductions (
  id                     uuid primary key default gen_random_uuid(),
  grn_id                 uuid not null references public.goods_receipt_notes (id) on delete restrict,
  factory_location_id    uuid not null references public.storage_locations (id) on delete restrict,
  packaging_material_id  uuid not null references public.packaging_materials (id) on delete restrict,
  used_qty               integer not null default 0 check (used_qty >= 0),
  wastage_qty            integer not null default 0 check (wastage_qty >= 0),
  total_deducted_qty     integer generated always as (used_qty + wastage_qty) stored,
  used_movement_id       uuid references public.stock_movements (id) on delete restrict,
  wastage_movement_id    uuid references public.stock_movements (id) on delete restrict,
  created_at             timestamptz not null default now(),

  constraint grn_packaging_deductions_any_quantity_check
    check (used_qty + wastage_qty > 0),
  constraint grn_packaging_deductions_grn_material_key
    unique (grn_id, packaging_material_id)
);

alter table public.grn_packaging_deductions enable row level security;

revoke all on table public.grn_packaging_deductions from anon;

comment on table public.grn_packaging_deductions is
  'Immutable audit snapshot of the factory packaging consumed by one GRN so GRN detail/history never drifts when a product BOM changes.';
comment on column public.grn_packaging_deductions.total_deducted_qty is
  'Generated (used_qty + wastage_qty); never write it.';

-- ----------------------------------------------------------------------------
-- 5. Indexes
-- ----------------------------------------------------------------------------
create index if not exists idx_goods_receipt_notes_po_date
  on public.goods_receipt_notes (purchase_order_id, received_date desc);

create index if not exists idx_goods_receipt_notes_supplier_date
  on public.goods_receipt_notes (supplier_id, received_date desc);

create index if not exists idx_goods_receipt_notes_date_created
  on public.goods_receipt_notes (received_date desc, created_at desc);

create index if not exists idx_grn_items_grn
  on public.grn_items (grn_id);

create index if not exists idx_grn_items_po_item
  on public.grn_items (purchase_order_item_id);

create index if not exists idx_grn_items_batch
  on public.grn_items (batch_id)
  where batch_id is not null;

create index if not exists idx_grn_packaging_deductions_grn
  on public.grn_packaging_deductions (grn_id);

-- ----------------------------------------------------------------------------
-- 6. Append-only guard for every GRN table
-- ----------------------------------------------------------------------------
create or replace function public.grn_records_append_only()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'GRN records are append-only and cannot be modified or deleted'
    using errcode = '42501';
end;
$$;

comment on function public.grn_records_append_only() is
  'Blocks UPDATE/DELETE on goods_receipt_notes, grn_items and grn_packaging_deductions (42501).';

drop trigger if exists grn_records_append_only on public.goods_receipt_notes;
create trigger grn_records_append_only
  before update or delete on public.goods_receipt_notes
  for each row
  execute function public.grn_records_append_only();

drop trigger if exists grn_records_append_only on public.grn_items;
create trigger grn_records_append_only
  before update or delete on public.grn_items
  for each row
  execute function public.grn_records_append_only();

drop trigger if exists grn_records_append_only on public.grn_packaging_deductions;
create trigger grn_records_append_only
  before update or delete on public.grn_packaging_deductions
  for each row
  execute function public.grn_records_append_only();

-- ----------------------------------------------------------------------------
-- 7. Tightened PO line validation (CREATE OR REPLACE — 0009 is untouched)
-- ----------------------------------------------------------------------------
create or replace function public.validate_purchase_order_item()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_po                public.purchase_orders;
  v_po_id             uuid;
  v_expected_type     public.item_type;
  v_product_active    boolean;
  v_product_type      public.product_type;
  v_product_kit_mode  public.kit_packing_mode;
begin
  -- A line can never jump between purchase orders (e.g. out of an approved PO
  -- into a draft one, which would silently strip a released order).
  if tg_op = 'UPDATE' and new.purchase_order_id is distinct from old.purchase_order_id then
    raise exception 'purchase_order_id cannot be changed on a purchase order line item'
      using errcode = '22023';
  end if;

  if tg_op = 'DELETE' then
    v_po_id := old.purchase_order_id;
  else
    v_po_id := new.purchase_order_id;
  end if;

  -- Lock the parent first: a concurrent approval therefore cannot interleave
  -- with a draft line edit.
  select *
  into v_po
  from public.purchase_orders
  where id = v_po_id
  for update;

  -- The parent is gone: this is the ON DELETE CASCADE of a draft PO.
  if not found then
    if tg_op = 'DELETE' then
      return old;
    end if;

    raise exception 'Purchase order % does not exist', v_po_id
      using errcode = '23503';
  end if;

  if tg_op = 'DELETE' then
    if v_po.status <> 'draft' then
      raise exception 'Line items can only be removed while the purchase order is a draft'
        using errcode = '22023';
    end if;

    return old;
  end if;

  if tg_op = 'UPDATE' then
    if v_po.status <> 'draft' then
      -- Post-release only GRN receiving may move quantities.
      if new.purchase_order_id is distinct from old.purchase_order_id
         or new.id is distinct from old.id
         or new.created_at is distinct from old.created_at
         or new.item_type is distinct from old.item_type
         or new.item_id is distinct from old.item_id
         or new.ordered_qty is distinct from old.ordered_qty
         or new.unit_price is distinct from old.unit_price
         or new.gst_pct is distinct from old.gst_pct
         or new.hsn_code is distinct from old.hsn_code
      then
        raise exception 'Only received_qty can be changed once a purchase order leaves draft'
          using errcode = '22023';
      end if;

      -- Gate 2: receipts may only be booked against a released PO, may only
      -- move forward, and may never exceed the ordered quantity.
      if new.received_qty is distinct from old.received_qty then
        -- Direct writes are revoked at the table level; this is the second
        -- line of defence. Only submit_grn() marks the transaction context.
        if current_setting('anita.grn_write_context', true) is distinct from 'submit_grn' then
          raise exception 'received_qty can only be updated via submit_grn()'
            using errcode = '42501';
        end if;

        -- Relational invariant: received_qty is derived from the append-only
        -- GRN ledger, so it can never drift from the recorded receipts.
        if new.received_qty <> coalesce(
          (
            select sum(gi.received_qty)
            from public.grn_items as gi
            where gi.purchase_order_item_id = new.id
          ),
          0
        ) then
          raise exception 'received_qty must match recorded GRN receipts'
            using errcode = '22023';
        end if;

        if v_po.status not in ('sent', 'partially_received') then
          raise exception 'Received quantity cannot change while purchase order % is %',
            v_po.po_number, v_po.status
            using errcode = '22023';
        end if;

        if new.received_qty < old.received_qty then
          raise exception 'Received quantity cannot decrease for purchase order line %', old.id
            using errcode = '22023';
        end if;

        if new.received_qty > old.ordered_qty then
          raise exception 'Received quantity cannot exceed the ordered quantity for purchase order line %', old.id
            using errcode = '22023';
        end if;
      end if;

      return new;
    end if;
  else
    -- INSERT
    if v_po.status <> 'draft' then
      raise exception 'Line items can only be added while the purchase order is a draft'
        using errcode = '22023';
    end if;
  end if;

  v_expected_type := case v_po.po_type
    when 'finished_goods' then 'product'::public.item_type
    else 'packaging'::public.item_type
  end;

  if new.item_type <> v_expected_type then
    raise exception 'Item type % does not match purchase order type %',
      new.item_type, v_po.po_type
      using errcode = '22023';
  end if;

  -- Lock the referenced catalog row so a concurrent DELETE cannot race past the
  -- BEFORE DELETE guard that scans purchase_order_items.
  if new.item_type = 'product' then
    select is_active, product_type, kit_packing_mode
    into v_product_active, v_product_type, v_product_kit_mode
    from public.products
    where id = new.item_id
    for key share;

    if not found then
      raise exception 'Item % of type % does not exist', new.item_id, new.item_type
        using errcode = '23503';
    end if;

    if not v_product_active then
      raise exception 'Item % of type % does not exist or is inactive', new.item_id, new.item_type
        using errcode = '23503';
    end if;

    -- Pack-on-order kits are assembled at dispatch time and have no factory
    -- receipt, so ordering them as a purchase line would be unfulfillable.
    if v_product_type = 'combo_kit' and v_product_kit_mode = 'pack_on_order' then
      raise exception 'Pack-on-order combo kits cannot be ordered on a purchase order; order their component products instead'
        using errcode = '22023';
    end if;
  else
    perform 1
    from public.packaging_materials
    where id = new.item_id
      and is_active = true
    for key share;

    if not found then
      raise exception 'Item % of type % does not exist or is inactive', new.item_id, new.item_type
        using errcode = '23503';
    end if;
  end if;

  return new;
end;
$$;

comment on function public.validate_purchase_order_item() is
  'Locks the parent PO, blocks line edits after release, rejects pack-on-order combo kits and validates item type / active master data. Post-draft received_qty may only be written by submit_grn() (matched to the GRN ledger) on sent/partially_received POs and never past ordered_qty.';

drop trigger if exists purchase_order_items_validate on public.purchase_order_items;
create trigger purchase_order_items_validate
  before insert or update or delete on public.purchase_order_items
  for each row
  execute function public.validate_purchase_order_item();

commit;
