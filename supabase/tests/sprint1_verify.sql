-- ============================================================================
-- supabase/tests/sprint1_verify.sql
-- Sprint 1 acceptance checks — runs inside a transaction and rolls back, so it
-- leaves NO data behind (including the throwaway auth user).
--
-- TARGET: anita-aromatics-testing ONLY.
-- HOW TO RUN: run 0001 → 0004 first, then execute this whole file in the
--             Supabase SQL Editor. Every check prints a PASS notice; any
--             failure raises an exception and aborts the block.
--
-- Verified:
--   1. packaging_supplier insert leaves linked_location_id NULL.
--   2. manufacturer insert auto-creates a storage_locations row
--      (location_type = 'manufacturer') and sets linked_location_id.
--   3. renaming the manufacturer renames the linked storage location.
--   4. packaging_materials insert works; duplicate packaging_code fails 23505.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Setup: throwaway admin (rolled back at the end)
-- ----------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data)
values (
  '00000000-0000-4000-8000-0000000000b1',
  'sprint1.admin@anita-aromatics.test',
  jsonb_build_object('full_name', 'Sprint 1 Admin')
);

update public.users
set role = 'admin'
where id = '00000000-0000-4000-8000-0000000000b1';

select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000b1',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b1', true);

set local role authenticated;

do $$
declare
  v_packaging_supplier_id uuid;
  v_manufacturer_id       uuid;
  v_linked_location_id    uuid;
  v_location_name         text;
  v_location_type         public.location_type;
  v_location_active       boolean;
  v_material_id           uuid;
begin
  if public.get_my_role() is distinct from 'admin' then
    raise exception 'TEST SETUP FAILED: expected an admin session';
  end if;

  -- 1. Packaging supplier must NOT get a storage location --------------------
  insert into public.suppliers (name, supplier_type, gstin, contact_name, is_active)
  values ('Sprint 1 Packaging Co', 'packaging_supplier', '27AAECS1234F1Z5', 'Packaging Contact', true)
  returning id, linked_location_id
  into v_packaging_supplier_id, v_linked_location_id;

  if v_packaging_supplier_id is null then
    raise exception 'TEST FAILED: packaging supplier insert returned no id';
  end if;

  if v_linked_location_id is not null then
    raise exception 'TEST FAILED: packaging supplier got linked_location_id %', v_linked_location_id;
  end if;

  raise notice 'PASS 1: packaging_supplier inserted with linked_location_id = NULL';

  -- 2. Manufacturer auto-creates and links a storage location ----------------
  insert into public.suppliers (name, supplier_type, is_active)
  values ('Sprint 1 Manufacturer', 'manufacturer', true)
  returning id, linked_location_id
  into v_manufacturer_id, v_linked_location_id;

  if v_linked_location_id is null then
    raise exception 'TEST FAILED: manufacturer did not get a linked storage location';
  end if;

  select name, location_type, is_active
  into v_location_name, v_location_type, v_location_active
  from public.storage_locations
  where id = v_linked_location_id;

  if not found then
    raise exception 'TEST FAILED: linked storage location % does not exist', v_linked_location_id;
  end if;

  if v_location_name is distinct from 'Sprint 1 Manufacturer' then
    raise exception 'TEST FAILED: linked location name is %, expected supplier name', v_location_name;
  end if;

  if v_location_type is distinct from 'manufacturer' then
    raise exception 'TEST FAILED: linked location type is %, expected manufacturer', v_location_type;
  end if;

  if v_location_active is distinct from true then
    raise exception 'TEST FAILED: linked location is_active is not true';
  end if;

  raise notice 'PASS 2: manufacturer auto-created location % (%) linked to supplier',
    v_linked_location_id, v_location_name;

  -- 3. Rename the supplier -> linked location follows ------------------------
  update public.suppliers
  set name = 'Sprint 1 Manufacturer (Renamed)'
  where id = v_manufacturer_id;

  select name
  into v_location_name
  from public.storage_locations
  where id = v_linked_location_id;

  if v_location_name is distinct from 'Sprint 1 Manufacturer (Renamed)' then
    raise exception 'TEST FAILED: linked location name after rename is %', v_location_name;
  end if;

  raise notice 'PASS 3: supplier rename propagated to storage_locations';

  -- 4a. Packaging material linked to the packaging supplier ------------------
  insert into public.packaging_materials (
    packaging_code,
    name,
    category,
    unit_of_measure,
    reorder_point,
    default_supplier_id
  )
  values (
    'SP1-BTL-50',
    'Sprint 1 50ml Bottle',
    'bottle',
    'pcs',
    100,
    v_packaging_supplier_id
  )
  returning id into v_material_id;

  if v_material_id is null then
    raise exception 'TEST FAILED: packaging material insert returned no id';
  end if;

  raise notice 'PASS 4a: packaging material inserted and linked to supplier';

  -- 4b. Duplicate packaging_code must fail with a unique violation -----------
  begin
    insert into public.packaging_materials (packaging_code, name, category)
    values ('SP1-BTL-50', 'Duplicate code', 'bottle');

    raise exception 'TEST FAILED: duplicate packaging_code was accepted'
      using errcode = '90021';
  exception
    when sqlstate '23505' then
      raise notice 'PASS 4b: duplicate packaging_code rejected (unique violation)';
  end;

  raise notice 'ALL SPRINT 1 CHECKS PASSED';
end
$$;

reset role;

rollback;
