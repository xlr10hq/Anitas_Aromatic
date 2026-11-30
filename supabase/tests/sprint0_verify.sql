-- ============================================================================
-- supabase/tests/sprint0_verify.sql
-- Sprint 0 acceptance checks — runs entirely inside a transaction and rolls
-- back, so it leaves NO data behind (including the throwaway auth users).
--
-- TARGET: anita-aromatics-testing ONLY.
-- HOW TO RUN: run 0001 and 0002 first, then execute this whole file in the
--             Supabase SQL Editor. Every check prints a PASS notice; any
--             failure raises an exception and aborts the rollback block.
--
-- What is verified:
--   1. on_auth_user_created provisions public.users (as `viewer`).
--   2. opening_balance +100  -> on_hand = 100, available = 100.
--   3. dispatch -30          -> on_hand = 70,  available = 70.
--   4. dispatch -100         -> rejected with "Insufficient stock".
--   5. viewer cannot move stock (permission denied).
--   6. stock_movements cannot be updated, even by the table owner.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Setup: two throwaway auth users (rolled back at the end)
-- ----------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data)
values
  (
    '00000000-0000-4000-8000-0000000000a1',
    'sprint0.admin@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 0 Admin')
  ),
  (
    '00000000-0000-4000-8000-0000000000a2',
    'sprint0.viewer@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 0 Viewer')
  );

-- 1. Trigger provisioned both profiles as viewers.
do $$
begin
  if not exists (
    select 1
    from public.users
    where id = '00000000-0000-4000-8000-0000000000a1'
      and role = 'viewer'
      and is_active
  ) then
    raise exception 'TEST FAILED: on_auth_user_created did not provision public.users';
  end if;

  if not exists (
    select 1
    from public.users
    where id = '00000000-0000-4000-8000-0000000000a2'
      and role = 'viewer'
  ) then
    raise exception 'TEST FAILED: on_auth_user_created did not provision the viewer profile';
  end if;

  raise notice 'PASS 1: on_auth_user_created provisioned public.users as viewer';
end
$$;

-- Promote the first user to admin (as the SQL Editor / service role would).
update public.users
set role = 'admin'
where id = '00000000-0000-4000-8000-0000000000a1';

-- ----------------------------------------------------------------------------
-- Act as the authenticated admin
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000a1',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

-- Older Supabase auth.uid() builds read the singular claim first; set both.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a1', true);

set local role authenticated;

do $$
declare
  v_user     uuid := auth.uid();
  v_item     uuid := '00000000-0000-4000-8000-0000000000f1';
  v_location  uuid;
  v_balance   public.stock_balances;
  v_count     integer;
  v_on_hand   integer;
  v_available integer;
begin
  if public.get_my_role() is distinct from 'admin' then
    raise exception 'TEST FAILED: get_my_role() returned % instead of admin', public.get_my_role();
  end if;

  select id
  into v_location
  from public.storage_locations
  where location_type = 'main_office'
    and name = 'Main Office'
  limit 1;

  if v_location is null then
    raise exception 'TEST SETUP FAILED: Main Office storage location is missing';
  end if;

  -- 2. Opening balance +100 -------------------------------------------------
  v_balance := public.exec_stock_movement(
    p_item_type       => 'product',
    p_item_id         => v_item,
    p_batch_id        => null,
    p_location_id     => v_location,
    p_movement_type   => 'opening_balance',
    p_quantity_change => 100,
    p_reference_id    => null,
    p_notes           => 'Sprint 0 verify: opening balance',
    p_user_id         => v_user
  );

  if v_balance.on_hand is distinct from 100
     or v_balance.available is distinct from 100
     or v_balance.reserved is distinct from 0 then
    raise exception 'TEST FAILED: after opening_balance expected on_hand=100 available=100 reserved=0, got on_hand=% available=% reserved=%',
      v_balance.on_hand, v_balance.available, v_balance.reserved;
  end if;

  raise notice 'PASS 2: opening_balance +100 -> on_hand=100, available=100';

  -- 3. Dispatch -30 ---------------------------------------------------------
  v_balance := public.exec_stock_movement(
    p_item_type       => 'product',
    p_item_id         => v_item,
    p_batch_id        => null,
    p_location_id     => v_location,
    p_movement_type   => 'dispatch',
    p_quantity_change => -30,
    p_reference_id    => null,
    p_notes           => 'Sprint 0 verify: dispatch 30',
    p_user_id         => v_user
  );

  if v_balance.on_hand is distinct from 70 or v_balance.available is distinct from 70 then
    raise exception 'TEST FAILED: after dispatch -30 expected on_hand=70 available=70, got on_hand=% available=%',
      v_balance.on_hand, v_balance.available;
  end if;

  raise notice 'PASS 3: dispatch -30 -> on_hand=70, available=70';

  -- 4. Dispatch -100 must fail and leave the balance untouched --------------
  begin
    perform public.exec_stock_movement(
      p_item_type       => 'product',
      p_item_id         => v_item,
      p_batch_id        => null,
      p_location_id     => v_location,
      p_movement_type   => 'dispatch',
      p_quantity_change => -100,
      p_reference_id    => null,
      p_notes           => 'Sprint 0 verify: over-dispatch (must fail)',
      p_user_id         => v_user
    );

    -- Not reached on success; SQLSTATE 90001 is not caught below.
    raise exception 'TEST FAILED: dispatch of -100 was accepted'
      using errcode = '90001';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%insufficient stock%' then
        raise exception 'TEST FAILED: expected an insufficient-stock error, got: %', sqlerrm
          using errcode = '90002';
      end if;

      raise notice 'PASS 4: dispatch -100 rejected (%)', sqlerrm;
  end;

  select on_hand, available
  into v_on_hand, v_available
  from public.stock_balances
  where item_id = v_item
    and location_id = v_location
    and batch_id is null;

  if v_on_hand is distinct from 70 or v_available is distinct from 70 then
    raise exception 'TEST FAILED: rejected dispatch mutated the balance (on_hand=%, available=%)',
      v_on_hand, v_available;
  end if;

  select count(*)
  into v_count
  from public.stock_movements
  where item_id = v_item;

  if v_count <> 2 then
    raise exception 'TEST FAILED: expected 2 ledger rows, found %', v_count;
  end if;

  raise notice 'PASS 4b: failed dispatch wrote no ledger row and did not change the balance';
end
$$;

-- ----------------------------------------------------------------------------
-- 5. Viewer must not be able to move stock
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000a2',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a2', true);

do $$
declare
  v_location uuid;
begin
  select id
  into v_location
  from public.storage_locations
  where location_type = 'main_office'
  limit 1;

  if v_location is null then
    raise exception 'TEST SETUP FAILED: Main Office storage location is missing';
  end if;

  begin
    perform public.exec_stock_movement(
      p_item_type       => 'product',
      p_item_id         => '00000000-0000-4000-8000-0000000000f1',
      p_batch_id        => null,
      p_location_id     => v_location,
      p_movement_type   => 'adjustment',
      p_quantity_change => 5,
      p_reference_id    => null,
      p_notes           => 'Sprint 0 verify: viewer must be blocked',
      p_user_id         => null
    );

    raise exception 'TEST FAILED: a viewer was allowed to move stock'
      using errcode = '90003';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 5: viewer blocked from exec_stock_movement (%)', sqlerrm;
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- 6. Append-only ledger — even the table owner cannot rewrite history
-- ----------------------------------------------------------------------------
reset role;

do $$
declare
  v_movement uuid;
begin
  select id
  into v_movement
  from public.stock_movements
  order by created_at
  limit 1;

  if v_movement is null then
    raise exception 'TEST SETUP FAILED: no ledger rows to tamper with';
  end if;

  begin
    update public.stock_movements
    set notes = 'tampered'
    where id = v_movement;

    raise exception 'TEST FAILED: UPDATE on stock_movements was permitted'
      using errcode = '90004';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 6: stock_movements UPDATE blocked (%)', sqlerrm;
  end;

  begin
    delete from public.stock_movements
    where id = v_movement;

    raise exception 'TEST FAILED: DELETE on stock_movements was permitted'
      using errcode = '90005';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 6b: stock_movements DELETE blocked (%)', sqlerrm;
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Nothing above is persisted.
-- ----------------------------------------------------------------------------
rollback;
