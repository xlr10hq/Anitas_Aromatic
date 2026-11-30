-- ============================================================================
-- 0002_sprint0_rls_and_ledger_rpc.sql
-- Sprint 0 — Row Level Security + atomic stock movement RPC
--
-- TARGET: anita-aromatics-testing ONLY.
-- HOW TO RUN: run 0001 first, then paste this whole file into the SQL Editor.
-- REQUIRES: PostgreSQL 15+ (Supabase default) for the NULLS NOT DISTINCT key
--           created in 0001.
--
-- Role model (public.users.role):
--   admin  : full access to masters/ledger reads; approves POs; manages users
--   editor : inventory / orders / dispatch writes, no user management
--   viewer : read-only, overall inventory only
--
-- Ledger invariants enforced here:
--   1. stock_movements is append-only — UPDATE/DELETE are blocked for ALL
--      roles (RLS, table privileges AND a trigger).
--   2. stock_balances is only mutated through public.exec_stock_movement(),
--      which locks the balance row, validates invariants and writes the
--      ledger row in the same transaction.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Enable RLS on every Sprint 0 table
-- ----------------------------------------------------------------------------
alter table public.users             enable row level security;
alter table public.storage_locations enable row level security;
alter table public.batches           enable row level security;
alter table public.stock_movements   enable row level security;
alter table public.stock_balances    enable row level security;

-- `anon` has no business reading ERP tables. Authenticated access is granted
-- below and narrowed by RLS.
revoke all on public.users             from anon;
revoke all on public.storage_locations from anon;
revoke all on public.batches           from anon;
revoke all on public.stock_movements   from anon;
revoke all on public.stock_balances    from anon;

-- Supabase's default privileges already grant these, but keep the migration
-- self-contained for a clean project. RLS still decides which rows are
-- visible/writable; `stock_movements` never gets UPDATE/DELETE.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.users             to authenticated;
grant select, insert, update         on public.storage_locations to authenticated;
grant select, insert, update, delete on public.batches           to authenticated;
grant select, insert                 on public.stock_movements   to authenticated;
grant select, insert, update         on public.stock_balances    to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Role helper
-- ----------------------------------------------------------------------------
-- SECURITY DEFINER so RLS policies can read public.users without recursing
-- into the users policies themselves. Returns NULL when the caller is not a
-- signed-in, active staff member.
create or replace function public.get_my_role()
returns public.user_role
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select u.role
  from public.users u
  where u.id = auth.uid()
    and u.is_active = true
  limit 1;
$$;

comment on function public.get_my_role() is
  'Role of the current active auth user, or NULL. Used by every RLS policy.';

revoke all on function public.get_my_role() from public;
revoke all on function public.get_my_role() from anon;
grant execute on function public.get_my_role() to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Policies — public.users
-- ----------------------------------------------------------------------------
drop policy if exists users_admin_all on public.users;
create policy users_admin_all
  on public.users
  for all
  to authenticated
  using (public.get_my_role() = 'admin')
  with check (public.get_my_role() = 'admin');

-- Every active staff member can read their own profile (needed for the
-- sidebar/user chip). Editors and viewers get nothing else.
drop policy if exists users_self_read on public.users;
create policy users_self_read
  on public.users
  for select
  to authenticated
  using (id = auth.uid());

-- ----------------------------------------------------------------------------
-- 4. Policies — public.storage_locations
-- ----------------------------------------------------------------------------
drop policy if exists storage_locations_admin_all on public.storage_locations;
create policy storage_locations_admin_all
  on public.storage_locations
  for all
  to authenticated
  using (public.get_my_role() = 'admin')
  with check (public.get_my_role() = 'admin');

drop policy if exists storage_locations_editor_read on public.storage_locations;
create policy storage_locations_editor_read
  on public.storage_locations
  for select
  to authenticated
  using (public.get_my_role() = 'editor');

drop policy if exists storage_locations_viewer_read on public.storage_locations;
create policy storage_locations_viewer_read
  on public.storage_locations
  for select
  to authenticated
  using (public.get_my_role() = 'viewer');

-- ----------------------------------------------------------------------------
-- 5. Policies — public.batches
-- ----------------------------------------------------------------------------
drop policy if exists batches_admin_all on public.batches;
create policy batches_admin_all
  on public.batches
  for all
  to authenticated
  using (public.get_my_role() = 'admin')
  with check (public.get_my_role() = 'admin');

drop policy if exists batches_editor_read on public.batches;
create policy batches_editor_read
  on public.batches
  for select
  to authenticated
  using (public.get_my_role() = 'editor');

drop policy if exists batches_editor_insert on public.batches;
create policy batches_editor_insert
  on public.batches
  for insert
  to authenticated
  with check (public.get_my_role() = 'editor');

drop policy if exists batches_editor_update on public.batches;
create policy batches_editor_update
  on public.batches
  for update
  to authenticated
  using (public.get_my_role() = 'editor')
  with check (public.get_my_role() = 'editor');

drop policy if exists batches_viewer_read on public.batches;
create policy batches_viewer_read
  on public.batches
  for select
  to authenticated
  using (public.get_my_role() = 'viewer');

-- ----------------------------------------------------------------------------
-- 6. Policies — public.stock_balances
-- ----------------------------------------------------------------------------
-- Admin gets read + break-glass write (never DELETE — close a balance by
-- moving stock, do not drop history). Application code must still go through
-- exec_stock_movement() so the ledger stays authoritative.
drop policy if exists stock_balances_admin_read on public.stock_balances;
create policy stock_balances_admin_read
  on public.stock_balances
  for select
  to authenticated
  using (public.get_my_role() = 'admin');

drop policy if exists stock_balances_admin_insert on public.stock_balances;
create policy stock_balances_admin_insert
  on public.stock_balances
  for insert
  to authenticated
  with check (public.get_my_role() = 'admin');

drop policy if exists stock_balances_admin_update on public.stock_balances;
create policy stock_balances_admin_update
  on public.stock_balances
  for update
  to authenticated
  using (public.get_my_role() = 'admin')
  with check (public.get_my_role() = 'admin');

drop policy if exists stock_balances_editor_read on public.stock_balances;
create policy stock_balances_editor_read
  on public.stock_balances
  for select
  to authenticated
  using (public.get_my_role() = 'editor');

drop policy if exists stock_balances_viewer_read on public.stock_balances;
create policy stock_balances_viewer_read
  on public.stock_balances
  for select
  to authenticated
  using (public.get_my_role() = 'viewer');

-- ----------------------------------------------------------------------------
-- 7. Policies — public.stock_movements (append-only)
-- ----------------------------------------------------------------------------
drop policy if exists stock_movements_admin_read on public.stock_movements;
create policy stock_movements_admin_read
  on public.stock_movements
  for select
  to authenticated
  using (public.get_my_role() = 'admin');

drop policy if exists stock_movements_admin_insert on public.stock_movements;
create policy stock_movements_admin_insert
  on public.stock_movements
  for insert
  to authenticated
  with check (public.get_my_role() = 'admin');

drop policy if exists stock_movements_editor_read on public.stock_movements;
create policy stock_movements_editor_read
  on public.stock_movements
  for select
  to authenticated
  using (public.get_my_role() = 'editor');

-- NOTE: there is deliberately NO update/delete policy for any role, so RLS
-- denies them even before the trigger below runs.
revoke update, delete on public.stock_movements from authenticated;
revoke update, delete on public.stock_movements from anon;

-- Belt-and-braces: even the table owner / service role cannot rewrite history.
create or replace function public.prevent_ledger_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'stock_movements is append-only: % is not permitted', tg_op
    using errcode = '42501';
end;
$$;

drop trigger if exists stock_movements_append_only on public.stock_movements;
create trigger stock_movements_append_only
  before update or delete on public.stock_movements
  for each row
  execute function public.prevent_ledger_mutation();

-- ----------------------------------------------------------------------------
-- 8. Atomic stock movement RPC
-- ----------------------------------------------------------------------------
create or replace function public.exec_stock_movement(
  p_item_type       public.item_type,
  p_item_id         uuid,
  p_batch_id        uuid,
  p_location_id     uuid,
  p_movement_type   public.movement_type,
  p_quantity_change integer,
  p_reference_id    uuid default null,
  p_notes           text default null,
  p_user_id         uuid default null
)
returns public.stock_balances
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role      public.user_role := public.get_my_role();
  v_actor_id  uuid;
  v_balance   public.stock_balances;
  v_on_hand   integer;
  v_reserved  integer;
begin
  -- 8.1 Authorisation: active admin/editor only.
  if v_role is null then
    raise exception 'Permission denied: no active staff profile for the current session'
      using errcode = '42501';
  end if;

  if v_role not in ('admin', 'editor') then
    raise exception 'Permission denied: role % may not move stock', v_role
      using errcode = '42501';
  end if;

  -- 8.2 Attribution. p_user_id may only differ from the auth user for admins
  -- (data migrations / corrections); otherwise it must be the caller.
  if p_user_id is not null and p_user_id is distinct from auth.uid() and v_role <> 'admin' then
    raise exception 'p_user_id must match the authenticated user'
      using errcode = '42501';
  end if;

  v_actor_id := coalesce(auth.uid(), p_user_id);

  if v_actor_id is null then
    raise exception 'p_user_id is required when the session has no auth user'
      using errcode = '22023';
  end if;

  if p_quantity_change is null or p_quantity_change = 0 then
    raise exception 'p_quantity_change must be a non-zero integer'
      using errcode = '22023';
  end if;

  -- 8.3 Referential sanity with human-readable errors.
  perform 1
  from public.storage_locations
  where id = p_location_id
    and is_active = true;

  if not found then
    raise exception 'Storage location % does not exist or is inactive', p_location_id
      using errcode = '23503';
  end if;

  if p_batch_id is not null then
    perform 1 from public.batches where id = p_batch_id;

    if not found then
      raise exception 'Batch % does not exist', p_batch_id
        using errcode = '23503';
    end if;
  end if;

  -- 8.4 Ensure a balance row exists, then lock it for the whole transaction.
  -- The first SELECT..FOR UPDATE takes the row lock when the row exists.
  -- When it does not, a zero row is inserted; the untargeted ON CONFLICT
  -- DO NOTHING makes concurrent first-movements safe (the unique key treats
  -- NULL batch_id values as equal).
  select *
  into v_balance
  from public.stock_balances
  where item_type = p_item_type
    and item_id = p_item_id
    and batch_id is not distinct from p_batch_id
    and location_id = p_location_id
  for update;

  if not found then
    insert into public.stock_balances (item_type, item_id, batch_id, location_id)
    values (p_item_type, p_item_id, p_batch_id, p_location_id)
    on conflict do nothing;

    select *
    into v_balance
    from public.stock_balances
    where item_type = p_item_type
      and item_id = p_item_id
      and batch_id is not distinct from p_batch_id
      and location_id = p_location_id
    for update;

    if not found then
      raise exception 'Could not lock stock balance for item % at location %',
        p_item_id, p_location_id;
    end if;
  end if;

  -- 8.5 Apply the delta. `reserve` moves reserved only; everything else
  -- (including dispatch and transfers) moves on_hand.
  if p_movement_type = 'reserve' then
    v_on_hand  := v_balance.on_hand;
    v_reserved := v_balance.reserved + p_quantity_change;
  else
    v_on_hand  := v_balance.on_hand + p_quantity_change;
    v_reserved := v_balance.reserved;
  end if;

  if v_on_hand < 0 then
    raise exception 'Insufficient stock: on_hand would become % for item % (batch %)',
      v_on_hand, p_item_id, coalesce(p_batch_id::text, 'none')
      using errcode = 'P0001';
  end if;

  if v_reserved < 0 then
    raise exception 'Invalid reservation: reserved would become % for item % (batch %)',
      v_reserved, p_item_id, coalesce(p_batch_id::text, 'none')
      using errcode = 'P0001';
  end if;

  if (v_on_hand - v_reserved) < 0 then
    raise exception 'Insufficient available stock: on_hand % / reserved % for item % (batch %)',
      v_on_hand, v_reserved, p_item_id, coalesce(p_batch_id::text, 'none')
      using errcode = 'P0001';
  end if;

  update public.stock_balances
  set on_hand    = v_on_hand,
      reserved   = v_reserved,
      updated_at = now()
  where id = v_balance.id
  returning * into v_balance;

  -- 8.6 Append the immutable audit row in the same transaction.
  insert into public.stock_movements (
    item_type,
    item_id,
    batch_id,
    location_id,
    movement_type,
    quantity_change,
    reference_id,
    notes,
    created_by
  )
  values (
    p_item_type,
    p_item_id,
    p_batch_id,
    p_location_id,
    p_movement_type,
    p_quantity_change,
    p_reference_id,
    p_notes,
    v_actor_id
  );

  return v_balance;
end;
$$;

comment on function public.exec_stock_movement is
  'Single entry point for stock writes: locks the balance row, enforces non-negative on_hand/reserved/available and appends to stock_movements.';

revoke all on function public.exec_stock_movement(
  public.item_type, uuid, uuid, uuid, public.movement_type, integer, uuid, text, uuid
) from public;

revoke all on function public.exec_stock_movement(
  public.item_type, uuid, uuid, uuid, public.movement_type, integer, uuid, text, uuid
) from anon;

grant execute on function public.exec_stock_movement(
  public.item_type, uuid, uuid, uuid, public.movement_type, integer, uuid, text, uuid
) to authenticated;

commit;
