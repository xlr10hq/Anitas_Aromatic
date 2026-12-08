-- ============================================================================
-- 0017_sprint8_distributor_claims_and_house_channel.sql
-- Sprint 8 (Backend) — Distributor monthly claims, concurrency-safe settlement
-- numbering, and the stable house D2C channel binding on public.buyers.
--
-- TARGET: anita-aromatics-testing ONLY. Never run against production.
-- HOW TO RUN: run 0001 -> 0016 first, then paste this file into the SQL Editor.
--             Wrapped in one transaction.
--
-- Notes:
--   * `buyers.house_channel` is the stable identity of the three house D2C
--     marketplace accounts. It is bound/provisioned idempotently below and can
--     never be deleted, changed or cleared once set (trigger).
--   * Distributor claim settlement numbers come from a dedicated sequence
--     (never `max() + 1`) padded to at least four digits and never truncated.
--   * `distributor_claim_settlements` is append-only. `distributor_claims` rows
--     are written only by `dispatch_order()` and settled only by
--     `settle_distributor_claim()` (0018); financial columns are frozen and a
--     settled claim can never be updated again.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Stable house D2C channel binding on public.buyers
-- ----------------------------------------------------------------------------
alter table public.buyers
  add column if not exists house_channel public.order_channel;

comment on column public.buyers.house_channel is
  'Stable binding of a house D2C marketplace account to its channel (shopify / amazon / flipkart). NULL for every other buyer. Bound by migration 0017 and protected by the buyers_protect_house_channel trigger.';

alter table public.buyers
  drop constraint if exists buyers_house_channel_d2c_check;
alter table public.buyers
  add constraint buyers_house_channel_d2c_check
  check (
    house_channel is null
    or (buyer_type = 'd2c' and house_channel in ('shopify', 'amazon', 'flipkart'))
  );

create unique index if not exists idx_buyers_house_channel_unique
  on public.buyers (house_channel)
  where house_channel is not null;

-- Bind (or provision) the three house D2C accounts idempotently. Unrelated
-- non-D2C buyers sharing a company name can never suppress provisioning, and
-- an ambiguous set of D2C names is reported instead of being guessed by UUID.
do $$
declare
  v_channel       public.order_channel;
  v_company_name  text;
  v_payment_terms text;
  v_d2c_matches   integer;
begin
  for v_channel, v_company_name, v_payment_terms in
    select *
    from (
      values
        ('shopify'::public.order_channel, 'Shopify Website (D2C)'::text, 'Prepaid'::text),
        ('amazon'::public.order_channel, 'Amazon India (Marketplace)'::text, 'Marketplace Settlement'::text),
        ('flipkart'::public.order_channel, 'Flipkart (Marketplace)'::text, 'Marketplace Settlement'::text)
    ) as v(channel, company_name, payment_terms)
  loop
    if exists (
      select 1
      from public.buyers b
      where b.house_channel = v_channel
    ) then
      continue;
    end if;

    select count(*)
    into v_d2c_matches
    from public.buyers b
    where b.buyer_type = 'd2c'
      and lower(btrim(b.company_name)) = lower(btrim(v_company_name))
      and b.house_channel is null;

    if v_d2c_matches = 1 then
      update public.buyers b
      set house_channel = v_channel
      where b.id = (
        select b2.id
        from public.buyers b2
        where b2.buyer_type = 'd2c'
          and lower(btrim(b2.company_name)) = lower(btrim(v_company_name))
          and b2.house_channel is null
      );

    elsif v_d2c_matches = 0 then
      insert into public.buyers (
        company_name,
        buyer_type,
        base_discount_pct,
        payment_terms,
        is_active,
        house_channel
      )
      values (
        v_company_name,
        'd2c'::public.buyer_type,
        0,
        v_payment_terms,
        true,
        v_channel
      );

    else
      raise exception 'Cannot bind the % house D2C channel: % D2C buyers are named "%". Keep exactly one and rename the others, then re-run migration 0017.',
        v_channel, v_d2c_matches, v_company_name
        using errcode = '22023';
    end if;
  end loop;
end
$$;

create or replace function public.protect_house_channel()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if old.house_channel is not null then
      raise exception 'House D2C marketplace accounts cannot be deleted; deactivate them instead'
        using errcode = '42501';
    end if;

    return old;
  end if;

  if old.house_channel is not null then
    if new.house_channel is distinct from old.house_channel then
      raise exception 'A house D2C channel binding cannot be changed or cleared once set'
        using errcode = '22023';
    end if;

    if new.buyer_type <> 'd2c' then
      raise exception 'A house D2C account cannot change to another buyer type'
        using errcode = '22023';
    end if;
  end if;

  return new;
end;
$$;

comment on function public.protect_house_channel() is
  'Blocks deleting a house D2C buyer (42501) and changing/clearing its house_channel or buyer_type (22023).';

drop trigger if exists buyers_protect_house_channel on public.buyers;
create trigger buyers_protect_house_channel
  before update or delete on public.buyers
  for each row
  execute function public.protect_house_channel();

-- ----------------------------------------------------------------------------
-- 2. Distributor claim enums + concurrency-safe settlement numbering
-- ----------------------------------------------------------------------------
do $$
begin
  create type public.claim_status as enum ('pending', 'settled');
exception
  when duplicate_object then null;
end
$$;

comment on type public.claim_status is
  'Distributor claim lifecycle: pending -> settled (settled is terminal).';

create sequence if not exists public.claim_settlement_number_seq start 1;

revoke all on sequence public.claim_settlement_number_seq from public;
revoke all on sequence public.claim_settlement_number_seq from anon;
revoke all on sequence public.claim_settlement_number_seq from authenticated;

create or replace function public.generate_claim_settlement_number()
returns text
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  v_seq_text text;
begin
  v_seq_text := nextval('public.claim_settlement_number_seq')::text;

  -- Pad to at least four digits but NEVER truncate: 10000 stays '10000'.
  return 'CLM-' || to_char(current_date, 'YYYY') || '-'
    || lpad(v_seq_text, greatest(4, length(v_seq_text)), '0');
end;
$$;

comment on function public.generate_claim_settlement_number() is
  'Produces CLM-YYYY-NNNN from public.claim_settlement_number_seq (padded to at least 4 digits, never truncated). Only the distributor_claim_settlements.settlement_number default calls it.';

revoke all on function public.generate_claim_settlement_number() from public;
revoke all on function public.generate_claim_settlement_number() from anon;
-- API roles may never mint settlement numbers directly: only the SECURITY
-- DEFINER settle_distributor_claim() (which runs as the function owner)
-- evaluates the settlement_number default.
revoke all on function public.generate_claim_settlement_number() from authenticated;

-- ----------------------------------------------------------------------------
-- 3. public.distributor_claim_settlements (append-only)
-- ----------------------------------------------------------------------------
create table if not exists public.distributor_claim_settlements (
  id                    uuid primary key default gen_random_uuid(),
  settlement_number     text not null unique default public.generate_claim_settlement_number(),
  buyer_id              uuid not null references public.buyers (id) on delete restrict,
  claim_month           date not null,
  claim_count           integer not null,
  net_variance_amount   numeric(14, 2) not null,
  payment_reference     text not null,
  notes                 text,
  settled_by            uuid not null references public.users (id) on delete restrict,
  settled_at            timestamptz not null default now(),
  created_at            timestamptz not null default now(),

  constraint distributor_claim_settlements_claim_month_first_day_check
    check (extract(day from claim_month) = 1),
  constraint distributor_claim_settlements_claim_count_positive_check
    check (claim_count > 0),
  constraint distributor_claim_settlements_payment_reference_check
    check (
      length(btrim(payment_reference)) > 0
      and length(btrim(payment_reference)) <= 160
    )
);

alter table public.distributor_claim_settlements enable row level security;
revoke all on table public.distributor_claim_settlements from anon;

comment on table public.distributor_claim_settlements is
  'Append-only audit header for one distributor monthly settlement. Created only by settle_distributor_claim(); the net variance is signed (positive = net credit owed TO the distributor, negative = net adjustment/recovery owed BY the distributor, 0.00 = opposing variances netted to zero).';
comment on column public.distributor_claim_settlements.settlement_number is
  'Server-generated from public.claim_settlement_number_seq (CLM-YYYY-NNNN); immutable.';
comment on column public.distributor_claim_settlements.net_variance_amount is
  'Signed sum of the settled distributor_claims.rupee_variance rows: positive = credit owed to the distributor, negative = adjustment owed by them, 0.00 = fully netted.';

create index if not exists idx_distributor_claim_settlements_buyer_month
  on public.distributor_claim_settlements (buyer_id, claim_month desc, settled_at desc);

create index if not exists idx_distributor_claim_settlements_month
  on public.distributor_claim_settlements (claim_month desc, settled_at desc);

create or replace function public.prevent_distributor_settlement_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'Distributor claim settlements are append-only and cannot be modified or deleted'
    using errcode = '42501';
end;
$$;

comment on function public.prevent_distributor_settlement_mutation() is
  'Blocks UPDATE/DELETE on distributor_claim_settlements (42501), including for the table owner.';

drop trigger if exists distributor_claim_settlements_append_only
  on public.distributor_claim_settlements;
create trigger distributor_claim_settlements_append_only
  before update or delete on public.distributor_claim_settlements
  for each row
  execute function public.prevent_distributor_settlement_mutation();

-- ----------------------------------------------------------------------------
-- 4. public.distributor_claims
-- ----------------------------------------------------------------------------
create table if not exists public.distributor_claims (
  id                      uuid primary key default gen_random_uuid(),
  buyer_id                uuid not null references public.buyers (id) on delete restrict,
  order_id                uuid not null references public.orders (id) on delete restrict,
  order_item_id           uuid not null unique references public.order_items (id) on delete restrict,
  claim_month             date not null,
  order_date              date not null,
  dispatched_at           timestamptz not null,
  billed_quantity         integer not null,
  unit_mrp                numeric(12, 2) not null,
  line_gross              numeric(14, 2) not null,
  base_discount_pct       numeric(5, 2) not null,
  final_discount_pct      numeric(5, 2) not null,
  variance_pct            numeric(6, 2) not null,
  base_discount_amount    numeric(14, 2) not null,
  actual_discount_amount  numeric(14, 2) not null,
  rupee_variance          numeric(14, 2) not null,
  status                  public.claim_status not null default 'pending',
  settlement_id           uuid references public.distributor_claim_settlements (id) on delete restrict,
  settled_by              uuid references public.users (id) on delete restrict,
  settled_at              timestamptz,
  payment_reference       text,
  settlement_notes        text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),

  constraint distributor_claims_claim_month_first_day_check
    check (extract(day from claim_month) = 1),
  constraint distributor_claims_billed_quantity_positive_check
    check (billed_quantity > 0),
  constraint distributor_claims_unit_mrp_non_negative_check
    check (unit_mrp >= 0),
  constraint distributor_claims_line_gross_non_negative_check
    check (line_gross >= 0),
  constraint distributor_claims_base_discount_range_check
    check (base_discount_pct >= 0 and base_discount_pct <= 100),
  constraint distributor_claims_final_discount_range_check
    check (final_discount_pct >= 0 and final_discount_pct <= 100),
  constraint distributor_claims_base_discount_amount_non_negative_check
    check (base_discount_amount >= 0),
  constraint distributor_claims_actual_discount_amount_non_negative_check
    check (actual_discount_amount >= 0),
  constraint distributor_claims_rupee_variance_non_zero_check
    check (rupee_variance <> 0),
  constraint distributor_claims_settlement_metadata_check check (
    (
      status = 'pending'
      and settlement_id is null
      and settled_by is null
      and settled_at is null
      and payment_reference is null
      and settlement_notes is null
    )
    or (
      status = 'settled'
      and settlement_id is not null
      and settled_by is not null
      and settled_at is not null
      and length(btrim(coalesce(payment_reference, ''))) > 0
    )
  )
);

alter table public.distributor_claims enable row level security;
revoke all on table public.distributor_claims from anon;

comment on table public.distributor_claims is
  'One margin-variance claim per dispatched distributor order line, written only by dispatch_order(). rupee_variance = actual_discount_amount - base_discount_amount: positive = promotional credit owed TO the distributor, negative = debit/adjustment owed BY the distributor. Opposing variances net to 0.00 at settlement. Append-oriented: hard deletes are blocked and only settle_distributor_claim() may transition pending -> settled.';
comment on column public.distributor_claims.order_item_id is
  'Unique: one claim per order line, so a line can never be double-booked.';
comment on column public.distributor_claims.variance_pct is
  'Signed final_discount_pct - base_discount_pct.';
comment on column public.distributor_claims.rupee_variance is
  'Signed actual_discount_amount - base_discount_amount; never zero (zero-variance lines are not claimed).';

create index if not exists idx_distributor_claims_month_buyer_status
  on public.distributor_claims (claim_month, buyer_id, status);

create index if not exists idx_distributor_claims_buyer_status_month
  on public.distributor_claims (buyer_id, status, claim_month desc);

create index if not exists idx_distributor_claims_order
  on public.distributor_claims (order_id);

create index if not exists idx_distributor_claims_settlement
  on public.distributor_claims (settlement_id)
  where settlement_id is not null;

drop trigger if exists distributor_claims_set_updated_at on public.distributor_claims;
create trigger distributor_claims_set_updated_at
  before insert or update on public.distributor_claims
  for each row
  execute function public.set_updated_at();

create or replace function public.prevent_distributor_claim_delete()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'Distributor claims cannot be deleted'
    using errcode = '42501';
end;
$$;

comment on function public.prevent_distributor_claim_delete() is
  'Blocks hard deletes of distributor_claims (42501).';

drop trigger if exists distributor_claims_prevent_delete on public.distributor_claims;
create trigger distributor_claims_prevent_delete
  before delete on public.distributor_claims
  for each row
  execute function public.prevent_distributor_claim_delete();

create or replace function public.guard_distributor_claim_update()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if old.status = 'settled' then
    raise exception 'A settled distributor claim cannot be modified'
      using errcode = '42501';
  end if;

  -- Financial / order identity is frozen for pending rows too: only the
  -- settlement metadata (status, settlement_id, settled_by, settled_at,
  -- payment_reference, settlement_notes) may change.
  if new.buyer_id is distinct from old.buyer_id
     or new.order_id is distinct from old.order_id
     or new.order_item_id is distinct from old.order_item_id
     or new.claim_month is distinct from old.claim_month
     or new.order_date is distinct from old.order_date
     or new.dispatched_at is distinct from old.dispatched_at
     or new.billed_quantity is distinct from old.billed_quantity
     or new.unit_mrp is distinct from old.unit_mrp
     or new.line_gross is distinct from old.line_gross
     or new.base_discount_pct is distinct from old.base_discount_pct
     or new.final_discount_pct is distinct from old.final_discount_pct
     or new.variance_pct is distinct from old.variance_pct
     or new.base_discount_amount is distinct from old.base_discount_amount
     or new.actual_discount_amount is distinct from old.actual_discount_amount
     or new.rupee_variance is distinct from old.rupee_variance
     or new.created_at is distinct from old.created_at
  then
    raise exception 'Distributor claim financial and order fields are immutable'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

comment on function public.guard_distributor_claim_update() is
  'Freezes every financial/order column of a distributor claim and blocks any update of a settled claim (42501); only settle_distributor_claim() may stamp the settlement metadata.';

drop trigger if exists distributor_claims_guard_update on public.distributor_claims;
create trigger distributor_claims_guard_update
  before update on public.distributor_claims
  for each row
  execute function public.guard_distributor_claim_update();

commit;
