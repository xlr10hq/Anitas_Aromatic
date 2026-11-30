-- ============================================================================
-- 0004_sprint1_rls.sql
-- Sprint 1 (Backend) — RLS for suppliers and packaging materials
--
-- TARGET: anita-aromatics-testing ONLY.
-- HOW TO RUN: run 0003 first, then paste this file into the SQL Editor.
--
-- Access model:
--   admin  : full CRUD on suppliers + packaging_materials
--   editor : SELECT only on both (receiving/dispatch use the masters, they do
--            not maintain them)
--   viewer : SELECT on packaging_materials only (Overall Inventory visibility);
--            no access to suppliers
--   storage_locations keeps the Sprint 0 policies (admin CRUD, editor/viewer
--   read).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Enable RLS
-- ----------------------------------------------------------------------------
alter table public.suppliers           enable row level security;
alter table public.packaging_materials enable row level security;

-- ----------------------------------------------------------------------------
-- 2. Privileges (row visibility is still decided by the policies below)
-- ----------------------------------------------------------------------------
revoke all on public.suppliers           from anon;
revoke all on public.packaging_materials from anon;

grant select, insert, update, delete on public.suppliers           to authenticated;
grant select, insert, update, delete on public.packaging_materials to authenticated;

-- ----------------------------------------------------------------------------
-- 3. public.suppliers
-- ----------------------------------------------------------------------------
drop policy if exists suppliers_admin_all on public.suppliers;
create policy suppliers_admin_all
  on public.suppliers
  for all
  to authenticated
  using (public.get_my_role() = 'admin')
  with check (public.get_my_role() = 'admin');

drop policy if exists suppliers_editor_read on public.suppliers;
create policy suppliers_editor_read
  on public.suppliers
  for select
  to authenticated
  using (public.get_my_role() = 'editor');

-- No viewer policy on suppliers: viewers are denied by default.

-- ----------------------------------------------------------------------------
-- 4. public.packaging_materials
-- ----------------------------------------------------------------------------
drop policy if exists packaging_materials_admin_all on public.packaging_materials;
create policy packaging_materials_admin_all
  on public.packaging_materials
  for all
  to authenticated
  using (public.get_my_role() = 'admin')
  with check (public.get_my_role() = 'admin');

drop policy if exists packaging_materials_editor_read on public.packaging_materials;
create policy packaging_materials_editor_read
  on public.packaging_materials
  for select
  to authenticated
  using (public.get_my_role() = 'editor');

drop policy if exists packaging_materials_viewer_read on public.packaging_materials;
create policy packaging_materials_viewer_read
  on public.packaging_materials
  for select
  to authenticated
  using (public.get_my_role() = 'viewer');

commit;
