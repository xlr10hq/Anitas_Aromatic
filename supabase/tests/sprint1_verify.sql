-- ============================================================================
-- supabase/tests/sprint1_verify.sql
-- Sprint 1 acceptance checks — runs inside a transaction and rolls back, so it
-- leaves NO data behind (including the throwaway auth users).
--
-- TARGET: anita-aromatics-testing ONLY.
-- HOW TO RUN: run 0001 → 0004 first, then execute this whole file in the
--             Supabase SQL Editor. Any failure raises an exception.
--
-- Verified:
--   1. packaging_supplier insert leaves linked_location_id NULL.
--   2. manufacturer insert auto-creates a storage_locations row and links it.
--   3. renaming the manufacturer renames the linked storage location.
--   4. packaging_materials insert works; duplicate packaging_code fails 23505.
--   5. caller-supplied linked_location_id on INSERT is rejected.
--   6. clearing/changing linked_location_id on UPDATE is rejected.
--   7. manufacturer -> packaging_supplier is rejected.
--   8. packaging_supplier -> manufacturer still auto-creates a location.
--   9. editor: reads both masters, writes are blocked by RLS.
--  10. viewer: reads packaging_materials only; suppliers hidden (LEFT JOIN null).
--  11. inactive admin: sees 0 rows from both masters.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Setup: throwaway users (rolled back at the end)
-- ----------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data)
values
  (
    '00000000-0000-4000-8000-0000000000b1',
    'sprint1.admin@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 1 Admin')
  ),
  (
    '00000000-0000-4000-8000-0000000000b2',
    'sprint1.editor@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 1 Editor')
  ),
  (
    '00000000-0000-4000-8000-0000000000b3',
    'sprint1.viewer@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 1 Viewer')
  ),
  (
    '00000000-0000-4000-8000-0000000000b4',
    'sprint1.inactive@anita-aromatics.test',
    jsonb_build_object('full_name', 'Sprint 1 Inactive Admin')
  );

update public.users set role = 'admin'  where id = '00000000-0000-4000-8000-0000000000b1';
update public.users set role = 'editor' where id = '00000000-0000-4000-8000-0000000000b2';
update public.users set role = 'viewer' where id = '00000000-0000-4000-8000-0000000000b3';
update public.users
set role = 'admin', is_active = false
where id = '00000000-0000-4000-8000-0000000000b4';

-- ----------------------------------------------------------------------------
-- Phase 1 — admin: functional checks + database-owned link
-- ----------------------------------------------------------------------------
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
  v_main_office_id        uuid;
  v_packaging_supplier_id uuid;
  v_manufacturer_id       uuid;
  v_manufacturer_location uuid;
  v_linked_location_id    uuid;
  v_location_name         text;
  v_location_type         public.location_type;
  v_location_active       boolean;
  v_material_id           uuid;
begin
  if public.get_my_role() is distinct from 'admin' then
    raise exception 'TEST SETUP FAILED: expected an admin session';
  end if;

  select id
  into v_main_office_id
  from public.storage_locations
  where location_type = 'main_office'
    and name = 'Main Office'
  limit 1;

  if v_main_office_id is null then
    raise exception 'TEST SETUP FAILED: Main Office storage location is missing';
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
  into v_manufacturer_id, v_manufacturer_location;

  if v_manufacturer_location is null then
    raise exception 'TEST FAILED: manufacturer did not get a linked storage location';
  end if;

  select name, location_type, is_active
  into v_location_name, v_location_type, v_location_active
  from public.storage_locations
  where id = v_manufacturer_location;

  if not found then
    raise exception 'TEST FAILED: linked storage location % does not exist', v_manufacturer_location;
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
    v_manufacturer_location, v_location_name;

  -- 3. Rename the supplier -> linked location follows ------------------------
  update public.suppliers
  set name = 'Sprint 1 Manufacturer (Renamed)'
  where id = v_manufacturer_id;

  select name
  into v_location_name
  from public.storage_locations
  where id = v_manufacturer_location;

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

  -- 5. Caller-supplied linked_location_id on INSERT is rejected --------------
  begin
    insert into public.suppliers (name, supplier_type, linked_location_id)
    values ('Sprint 1 Illegal Manufacturer', 'manufacturer', v_main_office_id);

    raise exception 'TEST FAILED: caller-supplied linked_location_id was accepted'
      using errcode = '90031';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%linked_location_id is database-managed%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90032';
      end if;

      raise notice 'PASS 5: caller-supplied linked_location_id rejected';
  end;

  -- 6. Clearing the link on UPDATE is rejected -------------------------------
  begin
    update public.suppliers
    set linked_location_id = null
    where id = v_manufacturer_id;

    raise exception 'TEST FAILED: clearing linked_location_id was accepted'
      using errcode = '90033';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%linked_location_id is database-managed%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90034';
      end if;

      raise notice 'PASS 6: clearing linked_location_id rejected';
  end;

  -- 7. Changing the link on UPDATE is rejected -------------------------------
  begin
    update public.suppliers
    set linked_location_id = v_main_office_id
    where id = v_manufacturer_id;

    raise exception 'TEST FAILED: changing linked_location_id was accepted'
      using errcode = '90035';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%linked_location_id is database-managed%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90036';
      end if;

      raise notice 'PASS 7: changing linked_location_id rejected';
  end;

  -- 8. Manufacturer -> packaging_supplier is rejected ------------------------
  begin
    update public.suppliers
    set supplier_type = 'packaging_supplier'
    where id = v_manufacturer_id;

    raise exception 'TEST FAILED: manufacturer was downgraded to packaging_supplier'
      using errcode = '90037';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not ilike '%Cannot change a manufacturer to a packaging_supplier%' then
        raise exception 'TEST FAILED: unexpected error: %', sqlerrm using errcode = '90038';
      end if;

      raise notice 'PASS 8: manufacturer -> packaging_supplier rejected';
  end;

  -- 9. packaging_supplier -> manufacturer still creates a factory ------------
  update public.suppliers
  set supplier_type = 'manufacturer'
  where id = v_packaging_supplier_id;

  select linked_location_id
  into v_linked_location_id
  from public.suppliers
  where id = v_packaging_supplier_id;

  if v_linked_location_id is null then
    raise exception 'TEST FAILED: packaging_supplier -> manufacturer did not create a location';
  end if;

  select name, location_type
  into v_location_name, v_location_type
  from public.storage_locations
  where id = v_linked_location_id;

  if v_location_name is distinct from 'Sprint 1 Packaging Co'
     or v_location_type is distinct from 'manufacturer' then
    raise exception 'TEST FAILED: upgraded location is % / %', v_location_name, v_location_type;
  end if;

  raise notice 'PASS 9: packaging_supplier upgraded to manufacturer with a new location';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 2 — editor: read both masters, blocked from writing
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000b2',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b2', true);

do $$
declare
  v_supplier_count  integer;
  v_packaging_count integer;
begin
  if public.get_my_role() is distinct from 'editor' then
    raise exception 'TEST SETUP FAILED: expected editor role';
  end if;

  select count(*) into v_supplier_count from public.suppliers;
  if v_supplier_count = 0 then
    raise exception 'TEST FAILED: editor cannot read suppliers';
  end if;

  select count(*) into v_packaging_count from public.packaging_materials;
  if v_packaging_count = 0 then
    raise exception 'TEST FAILED: editor cannot read packaging materials';
  end if;

  raise notice 'PASS 10: editor can read suppliers (%) and packaging materials (%)',
    v_supplier_count, v_packaging_count;

  begin
    insert into public.suppliers (name, supplier_type)
    values ('Editor denied supplier', 'packaging_supplier');

    raise exception 'TEST FAILED: editor inserted a supplier' using errcode = '90041';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 10a: editor supplier INSERT blocked by RLS';
  end;

  begin
    insert into public.packaging_materials (packaging_code, name, category)
    values ('EDITOR-DENIED', 'Editor denied packaging', 'other');

    raise exception 'TEST FAILED: editor inserted a packaging material' using errcode = '90042';
  exception
    when sqlstate '42501' then
      raise notice 'PASS 10b: editor packaging INSERT blocked by RLS';
  end;
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 3 — viewer: packaging only, supplier join must be NULL (left join)
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000b3',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b3', true);

do $$
declare
  v_packaging_count integer;
  v_supplier_count  integer;
  v_left_join_rows  integer;
begin
  if public.get_my_role() is distinct from 'viewer' then
    raise exception 'TEST SETUP FAILED: expected viewer role';
  end if;

  select count(*) into v_packaging_count from public.packaging_materials;
  if v_packaging_count = 0 then
    raise exception 'TEST FAILED: viewer sees no packaging materials';
  end if;

  select count(*) into v_supplier_count from public.suppliers;
  if v_supplier_count <> 0 then
    raise exception 'TEST FAILED: viewer sees % suppliers', v_supplier_count;
  end if;

  select count(*)
  into v_left_join_rows
  from public.packaging_materials pm
  left join public.suppliers s on s.id = pm.default_supplier_id
  where pm.packaging_code = 'SP1-BTL-50'
    and s.id is null
    and s.name is null;

  if v_left_join_rows <> 1 then
    raise exception 'TEST FAILED: viewer LEFT JOIN returned % rows for the packaging material',
      v_left_join_rows;
  end if;

  raise notice 'PASS 11: viewer reads packaging materials with supplier fields NULL';
end
$$;

-- ----------------------------------------------------------------------------
-- Phase 4 — inactive admin: no rows at all
-- ----------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-4000-8000-0000000000b4',
    'role', 'authenticated',
    'aud', 'authenticated'
  )::text,
  true
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b4', true);

do $$
declare
  v_supplier_count  integer;
  v_packaging_count integer;
begin
  if public.get_my_role() is not null then
    raise exception 'TEST SETUP FAILED: inactive user resolved to role %', public.get_my_role();
  end if;

  select count(*) into v_supplier_count from public.suppliers;
  select count(*) into v_packaging_count from public.packaging_materials;

  if v_supplier_count <> 0 or v_packaging_count <> 0 then
    raise exception 'TEST FAILED: inactive admin sees suppliers=% packaging=%',
      v_supplier_count, v_packaging_count;
  end if;

  raise notice 'PASS 12: inactive admin sees 0 rows in both masters';
end
$$;

reset role;

rollback;
