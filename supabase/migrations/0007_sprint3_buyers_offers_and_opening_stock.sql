-- ============================================================================
-- 0007_sprint3_buyers_offers_and_opening_stock.sql
-- Sprint 3 (Backend) — Buyers, Offers, Opening Stock foundations
--
-- TARGET: anita-aromatics-testing ONLY. Never run against production.
-- HOW TO RUN: run 0001 → 0006 first, then paste this file into the SQL Editor.
--
-- Notes:
--   * Distributors own a DB-managed consignment storage location. The link is
--     created/synced by sync_distributor_location(); callers can never set it.
--   * D2C buyers never carry a reorder due date (CHECK).
--   * Offers encode buy-x-get-y or extra-discount exclusively (CHECK).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Enums
-- ----------------------------------------------------------------------------
do $$
begin
  create type public.buyer_type as enum ('distributor', 'wholesale_retailer', 'salon', 'd2c');
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.offer_type as enum ('buy_x_get_y', 'extra_discount');
exception
  when duplicate_object then null;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. public.buyers
-- ----------------------------------------------------------------------------
create table if not exists public.buyers (
  id                     uuid primary key default gen_random_uuid(),
  rupyz_customer_id      text unique,
  company_name           text not null,
  buyer_type             public.buyer_type not null,
  gstin                  text,
  base_discount_pct      numeric(5, 2) not null default 0,
  payment_terms          text,
  area_beat              text,
  city                   text,
  state                  text,
  contact_person         text,
  phone                  text,
  email                  text,
  linked_location_id     uuid unique references public.storage_locations (id) on delete restrict,
  last_order_date        date,
  next_reorder_due_date  date,
  is_active              boolean not null default true,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),

  constraint buyers_base_discount_range
    check (base_discount_pct >= 0 and base_discount_pct <= 100),
  constraint buyers_location_requires_distributor
    check (buyer_type = 'distributor' or linked_location_id is null),
  constraint buyers_d2c_reorder_check
    check (buyer_type <> 'd2c' or next_reorder_due_date is null)
);

alter table public.buyers enable row level security;
revoke all on table public.buyers from anon;

comment on table public.buyers is
  'B2B and D2C buyers. Distributors own a consignment storage location managed by trigger.';
comment on column public.buyers.linked_location_id is
  'Database-managed consignment location; only distributors may have one.';
comment on column public.buyers.next_reorder_due_date is
  'B2B 30-day reorder tracker; always NULL for D2C.';

-- ----------------------------------------------------------------------------
-- 3. Distributor consignment location trigger
-- ----------------------------------------------------------------------------
create or replace function public.sync_distributor_location()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_new_location_id uuid;
begin
  -- ------------------------------------------------------------------------
  -- INSERT
  -- ------------------------------------------------------------------------
  if tg_op = 'INSERT' then
    if new.linked_location_id is not null then
      raise exception 'linked_location_id is database-managed and cannot be supplied by caller'
        using errcode = 'P0001';
    end if;

    if new.buyer_type = 'distributor' then
      insert into public.storage_locations (name, location_type, is_active)
      values (new.company_name, 'distributor', new.is_active)
      returning id into v_new_location_id;

      new.linked_location_id := v_new_location_id;
    end if;

    return new;
  end if;

  -- ------------------------------------------------------------------------
  -- UPDATE
  -- ------------------------------------------------------------------------
  -- A distributor's consignment location cannot be discarded on downgrade.
  if old.buyer_type = 'distributor' and new.buyer_type <> 'distributor' then
    raise exception 'Cannot downgrade a distributor because it has a linked consignment location'
      using errcode = 'P0001';
  end if;

  -- linked_location_id is owned by this trigger.
  if new.linked_location_id is distinct from old.linked_location_id then
    raise exception 'linked_location_id is database-managed and cannot be modified or cleared'
      using errcode = 'P0001';
  end if;

  -- Non-distributor -> distributor: create and assign the consignment location.
  if old.buyer_type <> 'distributor'
     and new.buyer_type = 'distributor'
     and new.linked_location_id is null
  then
    insert into public.storage_locations (name, location_type, is_active)
    values (new.company_name, 'distributor', new.is_active)
    returning id into v_new_location_id;

    new.linked_location_id := v_new_location_id;
  end if;

  -- Keep the consignment location's display name / active flag in sync.
  if new.buyer_type = 'distributor'
     and new.linked_location_id is not null
     and (
       new.company_name is distinct from old.company_name
       or new.is_active is distinct from old.is_active
     )
  then
    update public.storage_locations
    set name      = new.company_name,
        is_active = new.is_active
    where id = new.linked_location_id;
  end if;

  return new;
end;
$$;

comment on function public.sync_distributor_location() is
  'Creates and maintains the consignment storage location for distributor buyers.';

drop trigger if exists buyers_sync_distributor_location on public.buyers;
create trigger buyers_sync_distributor_location
  before insert or update on public.buyers
  for each row
  execute function public.sync_distributor_location();

-- ----------------------------------------------------------------------------
-- 4. Distributor deletion guard
-- ----------------------------------------------------------------------------
create or replace function public.prevent_delete_distributor_with_stock()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.linked_location_id is not null then
    if exists (
         select 1
         from public.stock_balances
         where location_id = old.linked_location_id
       )
       or exists (
         select 1
         from public.stock_movements
         where location_id = old.linked_location_id
       )
    then
      raise exception 'Cannot delete distributor with existing consignment stock or movement history; deactivate it with is_active = false instead'
        using errcode = 'P0001';
    end if;
  end if;

  return old;
end;
$$;

comment on function public.prevent_delete_distributor_with_stock() is
  'Blocks deleting a distributor whose consignment location has stock or movement history.';

drop trigger if exists buyers_prevent_delete_with_stock on public.buyers;
create trigger buyers_prevent_delete_with_stock
  before delete on public.buyers
  for each row
  execute function public.prevent_delete_distributor_with_stock();

-- Once the buyer row is gone, remove its consignment location. If any other
-- table still references the location with ON DELETE RESTRICT, PostgreSQL
-- rolls the whole distributor deletion back.
create or replace function public.cleanup_deleted_distributor_location()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.linked_location_id is not null then
    delete from public.storage_locations
    where id = old.linked_location_id;
  end if;

  return old;
end;
$$;

comment on function public.cleanup_deleted_distributor_location() is
  'Deletes the consignment storage location after its distributor buyer row is removed.';

drop trigger if exists buyers_cleanup_deleted_location on public.buyers;
create trigger buyers_cleanup_deleted_location
  after delete on public.buyers
  for each row
  execute function public.cleanup_deleted_distributor_location();

-- ----------------------------------------------------------------------------
-- 5. public.offers
-- ----------------------------------------------------------------------------
create table if not exists public.offers (
  id                     uuid primary key default gen_random_uuid(),
  title                  text not null,
  offer_type             public.offer_type not null,
  applicable_product_id  uuid references public.products (id) on delete cascade,
  applicable_buyer_type  public.buyer_type,
  buy_quantity           integer,
  get_free_quantity      integer not null default 0,
  extra_discount_pct     numeric(5, 2) not null default 0,
  valid_from             date,
  valid_to               date,
  is_active              boolean not null default true,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),

  constraint offers_offer_type_check
    check (
      (
        offer_type = 'buy_x_get_y'
        and buy_quantity is not null
        and buy_quantity > 0
        and get_free_quantity > 0
        and extra_discount_pct = 0
      )
      or (
        offer_type = 'extra_discount'
        and extra_discount_pct > 0
        and extra_discount_pct <= 100
        and buy_quantity is null
        and get_free_quantity = 0
      )
    ),
  constraint offers_valid_date_check
    check (valid_to is null or valid_from is null or valid_to >= valid_from)
);

alter table public.offers enable row level security;
revoke all on table public.offers from anon;

comment on table public.offers is
  'Promotional offers: buy-x-get-y or extra percentage discount, never both.';

-- ----------------------------------------------------------------------------
-- 6. updated_at triggers
-- ----------------------------------------------------------------------------
drop trigger if exists buyers_set_updated_at on public.buyers;
create trigger buyers_set_updated_at
  before insert or update on public.buyers
  for each row
  execute function public.set_updated_at();

drop trigger if exists offers_set_updated_at on public.offers;
create trigger offers_set_updated_at
  before insert or update on public.offers
  for each row
  execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. Indexes
-- ----------------------------------------------------------------------------
create index if not exists idx_buyers_type_active
  on public.buyers (buyer_type, is_active);

create index if not exists idx_buyers_next_reorder_due_date
  on public.buyers (next_reorder_due_date);

create index if not exists idx_buyers_area_beat
  on public.buyers (area_beat);

create index if not exists idx_offers_active_window
  on public.offers (is_active, valid_from, valid_to);

create index if not exists idx_offers_applicable_product
  on public.offers (applicable_product_id);

commit;
