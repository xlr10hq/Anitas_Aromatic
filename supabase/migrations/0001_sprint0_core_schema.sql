-- ============================================================================
-- 0001_sprint0_core_schema.sql
-- Sprint 0 — Core schema for Anita's Aromatics ERP
--
-- TARGET: anita-aromatics-testing ONLY. Never run against production.
-- HOW TO RUN: paste the whole file into the Supabase SQL Editor and execute.
--             The script is wrapped in a single transaction: it either applies
--             completely or not at all.
--
-- Notes:
--   * `batches.product_id` intentionally has NO foreign key yet. The FK to
--     `products(id)` is added by the Sprint 2 masters migration.
--   * Inventory is never written directly: all movements go through
--     `public.exec_stock_movement()` (see 0002).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0. Extensions
-- ----------------------------------------------------------------------------
create extension if not exists pgcrypto;  -- gen_random_uuid()

-- ----------------------------------------------------------------------------
-- 1. Enums
-- ----------------------------------------------------------------------------
do $$
begin
  create type public.user_role as enum ('admin', 'editor', 'viewer');
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.location_type as enum ('main_office', 'manufacturer', 'distributor');
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.item_type as enum ('product', 'packaging');
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.movement_type as enum (
    'opening_balance',
    'stock_in',
    'transfer_out',
    'transfer_in',
    'reserve',
    'dispatch',
    'packaging_used',
    'wastage',
    'damage',
    'adjustment'
  );
exception
  when duplicate_object then null;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. public.users — staff profiles mapped 1:1 to Supabase Auth users
-- ----------------------------------------------------------------------------
create table if not exists public.users (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text,
  job_title   text,
  mobile      text,
  email       text not null unique,
  role        public.user_role not null default 'viewer',
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

comment on table public.users is
  'Staff profiles. `role` drives all RLS decisions; `job_title` keeps the HR title (Founder, HOD, ...).';
comment on column public.users.role is
  'Coarse permission level only. New sign-ups are always created as `viewer` and promoted by an admin.';

-- Auto-provision a public.users row for every new Supabase Auth user.
-- Role is forced to `viewer` regardless of sign-up metadata: privilege
-- escalation must never be possible through user-controlled metadata.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.users (id, email, full_name, mobile, role)
  values (
    new.id,
    coalesce(new.email, new.id::text || '@no-email.local'),
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(new.raw_user_meta_data ->> 'mobile', ''),
    'viewer'
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 3. public.storage_locations — physical / logical stock locations
-- ----------------------------------------------------------------------------
create table if not exists public.storage_locations (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  location_type public.location_type not null,
  city          text,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now()
);

comment on table public.storage_locations is
  'Stock-holding locations. Manufacturer Factory Warehouses and Distributor Consignments are auto-created by the masters module.';

-- Seed the single default location required by Sprint 0.
insert into public.storage_locations (name, location_type)
select 'Main Office', 'main_office'::public.location_type
where not exists (
  select 1
  from public.storage_locations
  where location_type = 'main_office'
    and name = 'Main Office'
);

-- ----------------------------------------------------------------------------
-- 4. public.batches — batch / expiry / MRP records
-- ----------------------------------------------------------------------------
-- product_id FK to public.products(id) is added in Sprint 2.
create table if not exists public.batches (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null,
  batch_number text not null,
  mfg_date     date,
  expiry_date  date not null,
  batch_mrp    numeric(10, 2) not null,
  cost_price   numeric(10, 2),
  created_at   timestamptz not null default now(),

  constraint batches_product_batch_number_key unique (product_id, batch_number),
  constraint batches_batch_mrp_non_negative check (batch_mrp >= 0),
  constraint batches_cost_price_non_negative check (cost_price is null or cost_price >= 0),
  constraint batches_expiry_after_mfg check (mfg_date is null or expiry_date >= mfg_date)
);

comment on table public.batches is
  'Batch master. FEFO picking orders by expiry_date ASC; kit batches inherit the earliest child expiry (Sprint 2+).';

-- ----------------------------------------------------------------------------
-- 5. public.stock_movements — append-only ledger
-- ----------------------------------------------------------------------------
create table if not exists public.stock_movements (
  id              uuid primary key default gen_random_uuid(),
  item_type       public.item_type not null,
  item_id         uuid not null,
  batch_id        uuid references public.batches (id),
  location_id     uuid not null references public.storage_locations (id),
  movement_type   public.movement_type not null,
  quantity_change integer not null,
  reference_id    uuid,
  notes           text,
  created_by      uuid references public.users (id),
  created_at      timestamptz not null default now(),

  constraint stock_movements_quantity_change_non_zero check (quantity_change <> 0)
);

comment on table public.stock_movements is
  'Append-only stock ledger. Rows must never be updated or deleted (guarded by trigger + RLS in 0002).';

-- ----------------------------------------------------------------------------
-- 6. public.stock_balances — live summary derived from the ledger
-- ----------------------------------------------------------------------------
create table if not exists public.stock_balances (
  id          uuid primary key default gen_random_uuid(),
  item_type   public.item_type not null,
  item_id     uuid not null,
  batch_id    uuid references public.batches (id),
  location_id uuid not null references public.storage_locations (id),
  on_hand     integer not null default 0,
  reserved    integer not null default 0,
  available   integer generated always as (on_hand - reserved) stored,
  updated_at  timestamptz not null default now(),

  constraint stock_balances_on_hand_non_negative check (on_hand >= 0),
  constraint stock_balances_reserved_non_negative check (reserved >= 0),
  constraint stock_balances_item_batch_location_key
    unique nulls not distinct (item_type, item_id, batch_id, location_id)
);

comment on table public.stock_balances is
  'Live on-hand/reserved summary. Mutated ONLY by public.exec_stock_movement() so the ledger and balances stay in sync.';

-- ----------------------------------------------------------------------------
-- 7. Indexes
-- ----------------------------------------------------------------------------
create index if not exists idx_stock_movements_item_location_created
  on public.stock_movements (item_id, location_id, created_at desc);

create index if not exists idx_stock_balances_location_item
  on public.stock_balances (location_id, item_type, item_id);

-- Support lookups by batch (FEFO dispatch reads balances per batch).
create index if not exists idx_stock_balances_batch
  on public.stock_balances (batch_id);

create index if not exists idx_batches_expiry
  on public.batches (expiry_date);

commit;
