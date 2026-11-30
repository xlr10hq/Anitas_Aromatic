-- ============================================================================
-- 0003_sprint1_suppliers_and_packaging.sql
-- Sprint 1 (Backend) — Locations enhancement, Suppliers, Packaging Materials
--
-- TARGET: anita-aromatics-testing ONLY. Never run against production.
-- HOW TO RUN: run 0001, 0002, then paste this file into the Supabase SQL
--             Editor. Wrapped in one transaction.
--
-- Notes:
--   * Manufacturer suppliers own a linked storage_locations row. The link is
--     created and kept in sync by `public.sync_manufacturer_location()`.
--   * The linked location name is the supplier name (not the literal
--     "Factory Warehouse") so the warehouse is recognisable in inventory.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. storage_locations enhancements
-- ----------------------------------------------------------------------------
alter table public.storage_locations
  add column if not exists address text;

alter table public.storage_locations
  add column if not exists updated_at timestamptz default now();

-- ----------------------------------------------------------------------------
-- 2. Enums
-- ----------------------------------------------------------------------------
do $$
begin
  create type public.supplier_type as enum ('manufacturer', 'packaging_supplier');
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.packaging_category as enum (
    'bottle',
    'cap',
    'dropper',
    'label',
    'box',
    'pouch',
    'other'
  );
exception
  when duplicate_object then null;
end
$$;

-- ----------------------------------------------------------------------------
-- 3. public.suppliers
-- ----------------------------------------------------------------------------
create table if not exists public.suppliers (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  supplier_type      public.supplier_type not null,
  gstin              text,
  contact_name       text,
  contact_email      text,
  phone              text,
  lead_time_days     integer default 7,
  linked_location_id uuid unique references public.storage_locations (id),
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  constraint suppliers_lead_time_days_non_negative check (lead_time_days >= 0)
);

comment on table public.suppliers is
  'Contract manufacturers and packaging suppliers. A manufacturer always owns one linked storage location.';
comment on column public.suppliers.linked_location_id is
  'Auto-populated for manufacturers by sync_manufacturer_location(); NULL for packaging suppliers.';

-- ----------------------------------------------------------------------------
-- 4. public.packaging_materials
-- ----------------------------------------------------------------------------
create table if not exists public.packaging_materials (
  id                  uuid primary key default gen_random_uuid(),
  packaging_code      text not null unique,
  name                text not null,
  category            public.packaging_category not null,
  unit_of_measure     text not null default 'pcs',
  reorder_point       integer not null default 0,
  default_supplier_id uuid references public.suppliers (id),
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint packaging_materials_reorder_point_non_negative check (reorder_point >= 0)
);

comment on table public.packaging_materials is
  'Bottles, caps, droppers, labels, boxes, pouches. Stocked as item_type = packaging in the Sprint 0 ledger.';

-- ----------------------------------------------------------------------------
-- 5. Indexes
-- ----------------------------------------------------------------------------
create index if not exists idx_suppliers_type_active
  on public.suppliers (supplier_type, is_active);

create index if not exists idx_packaging_materials_category_active
  on public.packaging_materials (category, is_active);

create index if not exists idx_packaging_materials_default_supplier
  on public.packaging_materials (default_supplier_id);

-- ----------------------------------------------------------------------------
-- 6. updated_at trigger
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists storage_locations_set_updated_at on public.storage_locations;
create trigger storage_locations_set_updated_at
  before insert or update on public.storage_locations
  for each row
  execute function public.set_updated_at();

drop trigger if exists suppliers_set_updated_at on public.suppliers;
create trigger suppliers_set_updated_at
  before insert or update on public.suppliers
  for each row
  execute function public.set_updated_at();

drop trigger if exists packaging_materials_set_updated_at on public.packaging_materials;
create trigger packaging_materials_set_updated_at
  before insert or update on public.packaging_materials
  for each row
  execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. Auto-provision / sync the manufacturer's storage location
-- ----------------------------------------------------------------------------
-- SECURITY DEFINER: the insert/update into storage_locations must succeed for
-- any admin session regardless of the storage_locations RLS policies.
create or replace function public.sync_manufacturer_location()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_new_location_id uuid;
begin
  -- INSERT and UPDATE: a manufacturer without a warehouse gets one.
  if new.supplier_type = 'manufacturer' and new.linked_location_id is null then
    insert into public.storage_locations (name, location_type, is_active)
    values (new.name, 'manufacturer', new.is_active)
    returning id into v_new_location_id;

    new.linked_location_id := v_new_location_id;
  end if;

  -- UPDATE only: mirror renames / deactivations onto the linked warehouse.
  if tg_op = 'UPDATE' then
    if new.linked_location_id is not null
       and (
         new.name is distinct from old.name
         or new.is_active is distinct from old.is_active
       )
    then
      update public.storage_locations
      set name      = new.name,
          is_active = new.is_active
      where id = new.linked_location_id;
    end if;
  end if;

  return new;
end;
$$;

comment on function public.sync_manufacturer_location() is
  'Creates a manufacturer storage location on insert, and mirrors supplier name/is_active onto it on update.';

drop trigger if exists suppliers_sync_manufacturer_location on public.suppliers;
create trigger suppliers_sync_manufacturer_location
  before insert or update on public.suppliers
  for each row
  execute function public.sync_manufacturer_location();

commit;
