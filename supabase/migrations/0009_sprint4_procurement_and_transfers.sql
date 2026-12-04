-- ============================================================================
-- 0009_sprint4_procurement_and_transfers.sql
-- Sprint 4 (Backend) — Purchase orders (Gate 1) + packaging transfer ledger
--
-- TARGET: anita-aromatics-testing ONLY. Never run against production.
-- HOW TO RUN: run 0001 → 0008 first, then paste this file into the SQL Editor.
--             Wrapped in one transaction.
--
-- Notes:
--   * Purchase Orders follow the Sprint 0 domain model: `po_type` decides which
--     supplier / destination combination is legal, and every PO must pass
--     Manual Safety Gate #1 (draft -> approved by an admin) before release.
--   * `po_number` is generated from a dedicated sequence, never from
--     `max(po_number) + 1`, so concurrent inserts cannot collide.
--   * Item rows lock their parent PO `for update` before validating, which
--     makes a concurrent draft edit / approval race impossible.
--   * Totals are recomputed on the server from generated line columns so the
--     client can never post its own arithmetic.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Enums
-- ----------------------------------------------------------------------------
do $$
begin
  create type public.po_type as enum ('finished_goods', 'packaging');
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.po_status as enum (
    'draft',
    'approved',
    'sent',
    'partially_received',
    'closed',
    'cancelled'
  );
exception
  when duplicate_object then null;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Concurrency-safe PO numbering
-- ----------------------------------------------------------------------------
create sequence if not exists public.po_number_seq start 1;

create or replace function public.generate_po_number()
returns text
language plpgsql
volatile
set search_path = public, pg_temp
as $$
begin
  return 'PO-' || to_char(current_date, 'YYYY') || '-'
    || lpad(nextval('public.po_number_seq')::text, 4, '0');
end;
$$;

comment on function public.generate_po_number() is
  'Produces PO-YYYY-NNNN from public.po_number_seq. Never uses max() + 1, so concurrent inserts cannot collide.';

revoke all on function public.generate_po_number() from public;
revoke all on function public.generate_po_number() from anon;

-- Direct admin inserts evaluate the column DEFAULT as the caller, so the
-- sequence and the generator both need explicit grants.
grant usage on sequence public.po_number_seq to authenticated;
grant execute on function public.generate_po_number() to authenticated;

-- ----------------------------------------------------------------------------
-- 3. public.purchase_orders
-- ----------------------------------------------------------------------------
create table if not exists public.purchase_orders (
  id                     uuid primary key default gen_random_uuid(),
  po_number              text not null unique default public.generate_po_number(),
  po_type                public.po_type not null,
  supplier_id            uuid not null references public.suppliers (id) on delete restrict,
  delivery_location_id   uuid not null references public.storage_locations (id) on delete restrict,
  status                 public.po_status not null default 'draft',
  order_date             date not null default current_date,
  expected_delivery_date date,
  notes                  text,
  subtotal_amount        numeric(14, 2) not null default 0,
  tax_amount             numeric(14, 2) not null default 0,
  round_off_amount       numeric(10, 2) not null default 0,
  total_amount           numeric(14, 2) not null default 0,
  created_by             uuid not null references public.users (id) on delete restrict,
  approved_by            uuid references public.users (id) on delete restrict,
  approved_at            timestamptz,
  sent_at                timestamptz,
  cancelled_by           uuid references public.users (id) on delete restrict,
  cancelled_at           timestamptz,
  cancellation_reason    text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),

  constraint purchase_orders_subtotal_non_negative
    check (subtotal_amount >= 0),
  constraint purchase_orders_tax_non_negative
    check (tax_amount >= 0),
  constraint purchase_orders_total_non_negative
    check (total_amount >= 0),
  constraint purchase_orders_delivery_after_order
    check (expected_delivery_date is null or expected_delivery_date >= order_date),
  constraint purchase_orders_approval_metadata_check check (
    (status = 'draft' and approved_by is null and approved_at is null)
    or (
      status in ('approved', 'sent', 'partially_received', 'closed')
      and approved_by is not null
      and approved_at is not null
    )
    or (
      status = 'cancelled'
      and ((approved_by is null and approved_at is null)
        or (approved_by is not null and approved_at is not null))
    )
  ),
  constraint purchase_orders_sent_metadata_check check (
    (status in ('draft', 'approved') and sent_at is null)
    or (status in ('sent', 'partially_received', 'closed') and sent_at is not null)
    or status = 'cancelled'
  ),
  constraint purchase_orders_cancellation_metadata_check check (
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

alter table public.purchase_orders enable row level security;

revoke all on table public.purchase_orders from anon;

comment on table public.purchase_orders is
  'Purchase order header. Manual Safety Gate #1: only an admin may move draft -> approved.';
comment on column public.purchase_orders.po_number is
  'Server-generated from public.po_number_seq (PO-YYYY-NNNN); immutable after insert.';
comment on column public.purchase_orders.status is
  'draft -> approved -> sent -> partially_received -> closed. closed/cancelled are terminal.';

-- ----------------------------------------------------------------------------
-- 4. public.purchase_order_items
-- ----------------------------------------------------------------------------
create table if not exists public.purchase_order_items (
  id                uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.purchase_orders (id) on delete cascade,
  item_type         public.item_type not null,
  item_id           uuid not null,
  ordered_qty       integer not null,
  received_qty      integer not null default 0,
  unit_price        numeric(12, 2) not null,
  gst_pct           numeric(5, 2) not null default 18.00,
  hsn_code          text,
  line_subtotal     numeric(14, 2)
    generated always as (round(ordered_qty * unit_price, 2)) stored,
  line_tax          numeric(14, 2)
    generated always as (round(ordered_qty * unit_price * gst_pct / 100.0, 2)) stored,
  line_total        numeric(14, 2)
    generated always as (
      round(ordered_qty * unit_price, 2)
      + round(ordered_qty * unit_price * gst_pct / 100.0, 2)
    ) stored,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint purchase_order_items_ordered_qty_positive
    check (ordered_qty > 0),
  constraint purchase_order_items_received_qty_non_negative
    check (received_qty >= 0),
  constraint purchase_order_items_unit_price_non_negative
    check (unit_price >= 0),
  constraint purchase_order_items_gst_range
    check (gst_pct >= 0 and gst_pct <= 100),
  constraint purchase_order_items_po_item_key
    unique (purchase_order_id, item_type, item_id)
);

alter table public.purchase_order_items enable row level security;

revoke all on table public.purchase_order_items from anon;

comment on table public.purchase_order_items is
  'PO lines. Line arithmetic is generated server-side; received_qty is written by GRN receiving (Sprint 5).';
comment on column public.purchase_order_items.received_qty is
  'The only column callers may change after the PO leaves draft (GRN receiving).';

-- ----------------------------------------------------------------------------
-- 5. Indexes
-- ----------------------------------------------------------------------------
create index if not exists idx_purchase_orders_status_order_date
  on public.purchase_orders (status, order_date desc);

create index if not exists idx_purchase_orders_supplier_status
  on public.purchase_orders (supplier_id, status);

create index if not exists idx_purchase_orders_delivery_location
  on public.purchase_orders (delivery_location_id);

create index if not exists idx_purchase_order_items_po
  on public.purchase_order_items (purchase_order_id);

create index if not exists idx_purchase_order_items_item
  on public.purchase_order_items (item_type, item_id);

-- ----------------------------------------------------------------------------
-- 6. updated_at triggers
-- ----------------------------------------------------------------------------
drop trigger if exists purchase_orders_set_updated_at on public.purchase_orders;
create trigger purchase_orders_set_updated_at
  before insert or update on public.purchase_orders
  for each row
  execute function public.set_updated_at();

drop trigger if exists purchase_order_items_set_updated_at on public.purchase_order_items;
create trigger purchase_order_items_set_updated_at
  before insert or update on public.purchase_order_items
  for each row
  execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. Header validation + state machine
-- ----------------------------------------------------------------------------
create or replace function public.validate_purchase_order()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_supplier_type  public.supplier_type;
  v_supplier_active boolean;
  v_location_type  public.location_type;
  v_location_active boolean;
  v_expected_item_type public.item_type;
  v_received       integer;
  v_recheck        boolean;
begin
  -- 7.1 Supplier / destination compatibility is checked on every insert and
  -- whenever a draft PO re-points one of those columns.
  if tg_op = 'INSERT' then
    v_recheck := true;
  else
    v_recheck := (
      new.supplier_id is distinct from old.supplier_id
      or new.delivery_location_id is distinct from old.delivery_location_id
      or new.po_type is distinct from old.po_type
    );
  end if;

  if v_recheck then
    select supplier_type, is_active
    into v_supplier_type, v_supplier_active
    from public.suppliers
    where id = new.supplier_id;

    if not found then
      raise exception 'Supplier % does not exist', new.supplier_id
        using errcode = '23503';
    end if;

    if not v_supplier_active then
      raise exception 'Supplier % is inactive', new.supplier_id
        using errcode = '22023';
    end if;

    if new.po_type = 'finished_goods' and v_supplier_type <> 'manufacturer' then
      raise exception 'Finished-goods purchase orders require a manufacturer supplier'
        using errcode = '22023';
    end if;

    if new.po_type = 'packaging' and v_supplier_type <> 'packaging_supplier' then
      raise exception 'Packaging purchase orders require a packaging supplier'
        using errcode = '22023';
    end if;

    select location_type, is_active
    into v_location_type, v_location_active
    from public.storage_locations
    where id = new.delivery_location_id;

    if not found then
      raise exception 'Storage location % does not exist', new.delivery_location_id
        using errcode = '23503';
    end if;

    if not v_location_active then
      raise exception 'Storage location % is inactive', new.delivery_location_id
        using errcode = '22023';
    end if;

    if new.po_type = 'finished_goods' and v_location_type <> 'main_office' then
      raise exception 'Finished-goods purchase orders must be delivered to the main office'
        using errcode = '22023';
    end if;

    if new.po_type = 'packaging'
       and v_location_type not in ('main_office', 'manufacturer')
    then
      raise exception 'Packaging purchase orders must be delivered to the main office or a factory'
        using errcode = '22023';
    end if;
  end if;

  -- 7.2 Immutable columns.
  if tg_op = 'UPDATE' then
    if new.po_number is distinct from old.po_number then
      raise exception 'po_number is generated by the system and cannot be changed'
        using errcode = '22023';
    end if;

    if new.created_by is distinct from old.created_by then
      raise exception 'created_by cannot be changed'
        using errcode = '22023';
    end if;

    -- 7.3 Header fields freeze as soon as the PO leaves draft.
    if old.status <> 'draft' then
      if new.po_type is distinct from old.po_type
         or new.supplier_id is distinct from old.supplier_id
         or new.delivery_location_id is distinct from old.delivery_location_id
         or new.order_date is distinct from old.order_date
         or new.expected_delivery_date is distinct from old.expected_delivery_date
      then
        raise exception 'A purchase order can only be edited while it is a draft'
          using errcode = '22023';
      end if;
    end if;

    -- 7.4 A draft cannot switch item family while lines of the other family exist.
    if new.po_type is distinct from old.po_type then
      v_expected_item_type := case new.po_type
        when 'finished_goods' then 'product'::public.item_type
        else 'packaging'::public.item_type
      end;

      if exists (
        select 1
        from public.purchase_order_items
        where purchase_order_id = new.id
          and item_type <> v_expected_item_type
      ) then
        raise exception 'Cannot change po_type while line items of the other item type exist'
          using errcode = '22023';
      end if;
    end if;

    -- 7.5 Strict state machine.
    if new.status is distinct from old.status then
      if old.status in ('closed', 'cancelled') then
        raise exception 'Purchase order % is % and can no longer change status',
          old.po_number, old.status
          using errcode = '22023';
      end if;

      if not (
           (old.status = 'draft' and new.status in ('approved', 'cancelled'))
        or (old.status = 'approved' and new.status in ('sent', 'cancelled'))
        or (old.status = 'sent' and new.status in ('partially_received', 'closed', 'cancelled'))
        or (old.status = 'partially_received' and new.status = 'closed')
      ) then
        raise exception 'Invalid purchase order status transition: % -> %',
          old.status, new.status
          using errcode = '22023';
      end if;

      -- Gate 1: draft -> approved is admin-only and needs at least one line.
      if old.status = 'draft' and new.status = 'approved' then
        if public.get_my_role() is distinct from 'admin' then
          raise exception 'Permission denied: admin role required to approve a purchase order'
            using errcode = '42501';
        end if;

        if not exists (
          select 1
          from public.purchase_order_items
          where purchase_order_id = new.id
        ) then
          raise exception 'Cannot approve a purchase order with no line items'
            using errcode = '22023';
        end if;

        if new.approved_by is null or new.approved_at is null then
          raise exception 'Approval requires approved_by and approved_at'
            using errcode = '22023';
        end if;
      end if;

      if old.status = 'approved' and new.status = 'sent' and new.sent_at is null then
        raise exception 'Releasing a purchase order requires sent_at'
          using errcode = '22023';
      end if;

      -- Cancelling after release is only possible before any receipt exists.
      if new.status = 'cancelled' and old.status in ('approved', 'sent') then
        select coalesce(sum(received_qty), 0)
        into v_received
        from public.purchase_order_items
        where purchase_order_id = new.id;

        if v_received > 0 then
          raise exception 'Cannot cancel purchase order % because stock has already been received',
            old.po_number
            using errcode = '22023';
        end if;
      end if;

      if new.status = 'cancelled' then
        if new.cancelled_by is null
           or new.cancelled_at is null
           or length(btrim(coalesce(new.cancellation_reason, ''))) = 0
        then
          raise exception 'Cancelling a purchase order requires cancelled_by, cancelled_at and a reason'
            using errcode = '22023';
        end if;
      end if;
    end if;
  end if;

  -- 7.6 New purchase orders always start as drafts.
  if tg_op = 'INSERT' and new.status <> 'draft' then
    raise exception 'Purchase orders must be created as drafts' using errcode = '22023';
  end if;

  return new;
end;
$$;

comment on function public.validate_purchase_order() is
  'Validates supplier/location compatibility, enforces the PO state machine (Gate 1 admin approval) and freezes released headers.';

drop trigger if exists purchase_orders_validate on public.purchase_orders;
create trigger purchase_orders_validate
  before insert or update on public.purchase_orders
  for each row
  execute function public.validate_purchase_order();

-- ----------------------------------------------------------------------------
-- 8. Line item validation
-- ----------------------------------------------------------------------------
create or replace function public.validate_purchase_order_item()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_po            public.purchase_orders;
  v_po_id         uuid;
  v_expected_type public.item_type;
  v_exists        boolean;
begin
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

  if new.item_type = 'product' then
    select exists (
      select 1
      from public.products
      where id = new.item_id
        and is_active = true
    )
    into v_exists;
  else
    select exists (
      select 1
      from public.packaging_materials
      where id = new.item_id
        and is_active = true
    )
    into v_exists;
  end if;

  if not v_exists then
    raise exception 'Item % of type % does not exist or is inactive', new.item_id, new.item_type
      using errcode = '23503';
  end if;

  return new;
end;
$$;

comment on function public.validate_purchase_order_item() is
  'Locks the parent PO, blocks line edits after release and validates item type / active master data.';

drop trigger if exists purchase_order_items_validate on public.purchase_order_items;
create trigger purchase_order_items_validate
  before insert or update or delete on public.purchase_order_items
  for each row
  execute function public.validate_purchase_order_item();

-- ----------------------------------------------------------------------------
-- 9. Server-side totals (rupee round-off like the PO PDF)
-- ----------------------------------------------------------------------------
create or replace function public.recalculate_purchase_order_totals()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_po_id    uuid;
  v_subtotal numeric(14, 2);
  v_tax      numeric(14, 2);
  v_gross    numeric(16, 2);
  v_total    numeric(14, 2);
begin
  if tg_op = 'DELETE' then
    v_po_id := old.purchase_order_id;
  else
    v_po_id := new.purchase_order_id;
  end if;

  -- Guard against the ON DELETE CASCADE of a draft PO.
  if not exists (select 1 from public.purchase_orders where id = v_po_id) then
    return null;
  end if;

  select coalesce(sum(line_subtotal), 0), coalesce(sum(line_tax), 0)
  into v_subtotal, v_tax
  from public.purchase_order_items
  where purchase_order_id = v_po_id;

  v_gross := v_subtotal + v_tax;
  v_total := round(v_gross, 0)::numeric(14, 2);

  update public.purchase_orders
  set subtotal_amount  = v_subtotal,
      tax_amount       = v_tax,
      total_amount     = v_total,
      round_off_amount = (v_total - v_gross)::numeric(10, 2),
      updated_at       = now()
  where id = v_po_id;

  return null;
end;
$$;

comment on function public.recalculate_purchase_order_totals() is
  'Recomputes PO subtotal/tax/round-off/grand total from the generated line columns whenever lines change.';

drop trigger if exists purchase_order_items_recalculate_totals on public.purchase_order_items;
create trigger purchase_order_items_recalculate_totals
  after insert or update or delete on public.purchase_order_items
  for each row
  execute function public.recalculate_purchase_order_totals();

-- ----------------------------------------------------------------------------
-- 10. Draft-only deletion
-- ----------------------------------------------------------------------------
create or replace function public.validate_purchase_order_delete()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if old.status <> 'draft' then
    raise exception 'Purchase order % is % and cannot be deleted (cancel it instead)',
      old.po_number, old.status
      using errcode = '22023';
  end if;

  return old;
end;
$$;

comment on function public.validate_purchase_order_delete() is
  'Only drafts may be hard-deleted; released / cancelled POs are kept for the audit trail.';

drop trigger if exists purchase_orders_validate_delete on public.purchase_orders;
create trigger purchase_orders_validate_delete
  before delete on public.purchase_orders
  for each row
  execute function public.validate_purchase_order_delete();

commit;
