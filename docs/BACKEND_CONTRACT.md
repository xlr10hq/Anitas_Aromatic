# Backend Contract — Anita's Aromatics ERP

**Owner:** Backend track (`backend/*` branches). Read-only for the frontend.
**Source of truth:** `supabase/migrations/**`, `src/types/database.ts`, `src/modules/**` on `main`.
**Target environment:** `anita-aromatics-testing` **only**. Never production.

Update this file before finishing every backend sprint.

---

## 1. Latest Merged Migration

| # | Filename | Scope |
| :--- | :--- | :--- |
| **0006** | **`0006_sprint2_rls_and_security_hardening.sql`** | **Latest merged migration** — RLS for products/BOM/kits, ledger hardening, `create_product_with_links()` |
| 0005 | `0005_sprint2_products_and_kits.sql` | Products, packaging BOM, kits, BOM replacement RPCs |
| 0004 | `0004_sprint1_rls.sql` | RLS for suppliers + packaging materials |
| 0003 | `0003_sprint1_suppliers_and_packaging.sql` | Storage-location columns, suppliers, packaging materials, auto-provisioning trigger |
| 0002 | `0002_sprint0_rls_and_ledger_rpc.sql` | Core RLS, `get_my_role()`, `exec_stock_movement()` |
| 0001 | `0001_sprint0_core_schema.sql` | Enums, users, storage_locations, batches, ledger, balances |

**Next migration number: `0007`** (backend track only; never edit an already-merged migration).

---

## 2. Enums

| Enum | Values |
| :--- | :--- |
| `user_role` | `admin`, `editor`, `viewer` |
| `location_type` | `main_office`, `manufacturer`, `distributor` |
| `item_type` | `product`, `packaging` |
| `movement_type` | `opening_balance`, `stock_in`, `transfer_out`, `transfer_in`, `reserve`, `dispatch`, `packaging_used`, `wastage`, `damage`, `adjustment` |
| `supplier_type` | `manufacturer`, `packaging_supplier` |
| `packaging_category` | `bottle`, `cap`, `dropper`, `label`, `box`, `pouch`, `other` |
| `product_type` | `single_product`, `kit_only_item`, `combo_kit` |
| `kit_packing_mode` | `pre_packed`, `pack_on_order` |

TypeScript aliases and Zod mirrors (`userRoleSchema`, `uuidSchema`, …) live in `src/types/database.ts`.

---

## 3. Tables, Key Columns & DB-Managed Fields

| Table | Key columns | DB-managed / must not be written by callers |
| :--- | :--- | :--- |
| `users` | `id` (auth FK), `email`, `role`, `job_title`, `is_active` | `role` defaults to `viewer`; `handle_new_user()` forces `viewer` on sign-up. Last active admin cannot be demoted/deactivated/deleted. |
| `storage_locations` | `name`, `location_type`, `city`, `address`, `is_active` | `created_at`, `updated_at` (`set_updated_at()` trigger). "Main Office" seeded. |
| `suppliers` | `name`, `supplier_type`, `gstin`, `contact_*`, `phone`, `lead_time_days`, `linked_location_id` | **`linked_location_id` is owned by `sync_manufacturer_location()`** — auto-created for manufacturers, NULL for packaging suppliers; never send, change or clear it. Manufacturer → `packaging_supplier` downgrade is blocked. |
| `packaging_materials` | `packaging_code` (unique), `name`, `category`, `unit_of_measure` (default `pcs`), `reorder_point`, `default_supplier_id` | `created_at`, `updated_at`. Delete blocked once stock history exists — deactivate instead. |
| `products` | `sku_code` (unique), `rupyz_product_id`, `name`, `product_type`, `is_sold_separately`, `kit_packing_mode`, `default_mrp`, `reorder_point`, `default_manufacturer_id` | `kit_packing_mode` required for `combo_kit`, forbidden otherwise; `kit_only_item` always `is_sold_separately = false`; manufacturer FK validated by trigger. `rupyz_product_id` reserved for Phase 2. Delete blocked once stock history exists. |
| `product_packaging_links` | `product_id`, `packaging_material_id`, `qty_per_unit` | Unique per (product, material); `qty_per_unit > 0`. Write via `replace_product_packaging_links()`. |
| `kit_components` | `kit_product_id`, `component_product_id`, `qty_per_kit` | Kit must be `combo_kit`; children must be `single_product` / `kit_only_item` (no nesting); no self-reference. Write via `replace_kit_components()`. |
| `batches` | `product_id`, `batch_number`, `mfg_date`, `expiry_date`, `batch_mrp`, `cost_price` | Unique per (product, batch); `expiry_date >= mfg_date`. |
| `stock_movements` | `item_type`, `item_id`, `batch_id`, `location_id`, `movement_type`, `quantity_change`, `reference_id`, `notes`, `created_by` | **Append-only.** No UPDATE/DELETE/TRUNCATE for any role (policies, grants and trigger). |
| `stock_balances` | `item_type`, `item_id`, `batch_id`, `location_id`, `on_hand`, `reserved`, `available` | **`available` is generated** (`on_hand - reserved`). `on_hand` / `reserved` change **only** through `exec_stock_movement()`; direct writes are revoked. |

---

## 4. RLS Matrix

`anon` has **no** access to any table. Every policy targets `authenticated` and resolves the role through `get_my_role()` (NULL for signed-out/inactive staff).

| Table | `admin` | `editor` | `viewer` |
| :--- | :--- | :--- | :--- |
| `users` | Full CRUD | Own row only (`id = auth.uid() AND is_active`) | Own row only |
| `storage_locations` | Full CRUD | SELECT | SELECT |
| `suppliers` | Full CRUD | SELECT | **No access** |
| `packaging_materials` | Full CRUD | SELECT | SELECT |
| `products` | Full CRUD | SELECT | SELECT |
| `product_packaging_links` | Full CRUD | SELECT | SELECT |
| `kit_components` | Full CRUD | SELECT | SELECT |
| `batches` | Full CRUD | SELECT + INSERT (no UPDATE) | SELECT |
| `stock_movements` | SELECT only | SELECT only | No access |
| `stock_balances` | SELECT only | SELECT only | SELECT only |

RLS is the source of truth. Server actions add friendly pre-checks but never widen these rules.

---

## 5. Exported Server Actions

All modules use `"use server"`. Every action returns:

```ts
type ActionResult<T> = { data: T | null; error: string | null };
```

List items (`src/modules/masters/types.ts`):

- `SupplierListItem` — `id, name, supplier_type, gstin, contact_name, contact_email, phone, lead_time_days, linked_location_id, linked_location_name, is_active, created_at, updated_at`
- `PackagingMaterialListItem` — `id, packaging_code, name, category, unit_of_measure, reorder_point, default_supplier_id, default_supplier_name, is_active, created_at, updated_at`
- `ProductListItem` — `id, sku_code, rupyz_product_id, name, product_type, is_sold_separately, kit_packing_mode, default_mrp, reorder_point, default_manufacturer_id, default_manufacturer_name, is_active, created_at, updated_at`
- `ProductDetail` — `ProductListItem & { packaging_links: ProductPackagingLinkItem[]; kit_components: ProductKitComponentItem[] }`

### `src/modules/masters/locations.ts`

```ts
listStorageLocations(filter?: StorageLocationFilter): Promise<ActionResult<StorageLocationRow[]>>
createStorageLocation(input: StorageLocationInput): Promise<ActionResult<StorageLocationRow>>
updateStorageLocation(id: string, input: StorageLocationUpdateInput): Promise<ActionResult<StorageLocationRow>>
toggleStorageLocationActive(id: string, isActive: boolean): Promise<ActionResult<StorageLocationRow>>
```

Zod (`createStorageLocationSchema`, `.strict()`):
`{ name: string(1–200); location_type: LocationType; city?: string|null (≤120); address?: string|null (≤500); is_active?: boolean }`
`updateStorageLocationSchema = createStorageLocationSchema.partial()`.
`StorageLocationFilter = { location_type?: LocationType; is_active?: boolean; search?: string (≤200) }`.

### `src/modules/masters/suppliers.ts`

```ts
listSuppliers(filter?: SupplierFilter): Promise<ActionResult<SupplierListItem[]>>
createSupplier(input: SupplierInput): Promise<ActionResult<SupplierListItem>>
updateSupplier(id: string, input: SupplierUpdateInput): Promise<ActionResult<SupplierListItem>>
toggleSupplierActive(id: string, isActive: boolean): Promise<ActionResult<SupplierListItem>>
```

Zod (`createSupplierSchema`, `.strict()`; update = partial):
`{ name: string(1–200); supplier_type: 'manufacturer'|'packaging_supplier'; gstin?: string|null (15-char GSTIN, uppercased); contact_name?: string|null (≤200); contact_email?: string|null (valid email, ≤255); phone?: string|null (≤30); lead_time_days?: int ≥0; is_active?: boolean }`

### `src/modules/masters/packaging.ts`

```ts
listPackagingMaterials(filter?: PackagingMaterialFilter): Promise<ActionResult<PackagingMaterialListItem[]>>
createPackagingMaterial(input: PackagingMaterialInput): Promise<ActionResult<PackagingMaterialListItem>>
updatePackagingMaterial(id: string, input: PackagingMaterialUpdateInput): Promise<ActionResult<PackagingMaterialListItem>>
togglePackagingMaterialActive(id: string, isActive: boolean): Promise<ActionResult<PackagingMaterialListItem>>
```

Zod (`createPackagingMaterialSchema`, `.strict()`; update = partial):
`{ packaging_code: string(1–60); name: string(1–200); category: PackagingCategory; unit_of_measure?: string(1–20); reorder_point?: int ≥0; default_supplier_id?: uuid|null; is_active?: boolean }`
Filter: `{ category?, is_active?, default_supplier_id?: uuid, search? }` (search matches `name` or `packaging_code`).

### `src/modules/masters/products.ts`

```ts
listProducts(filter?: ProductFilter): Promise<ActionResult<ProductListItem[]>>
getProductDetail(id: string): Promise<ActionResult<ProductDetail>>
createProduct(input: CreateProductInput): Promise<ActionResult<ProductDetail>>
updateProduct(id: string, input: ProductUpdateInput): Promise<ActionResult<ProductDetail>>
toggleProductActive(id: string, isActive: boolean): Promise<ActionResult<ProductDetail>>
replaceProductPackagingLinks(productId: string, links: PackagingLinkInput[]): Promise<ActionResult<ProductDetail>>
replaceKitComponents(kitProductId: string, components: KitComponentInput[]): Promise<ActionResult<ProductDetail>>
```

Zod:
`createProductSchema` (`.strict()` + superRefine) = `{ sku_code: string(1–60); rupyz_product_id?: string|null (≤120); name: string(1–200); product_type?: 'single_product'|'kit_only_item'|'combo_kit'; is_sold_separately?: boolean; kit_packing_mode?: 'pre_packed'|'pack_on_order'|null; default_mrp: number (0–99,999,999.99); reorder_point?: int ≥0; default_manufacturer_id?: uuid|null; is_active?: boolean }`.
Refinements: `combo_kit` requires `kit_packing_mode`; other types forbid it; `kit_only_item` cannot be sold separately.
`createProduct` also accepts `{ packaging_links?: Array<{ packaging_material_id: uuid; qty_per_unit: int > 0 }>; kit_components?: Array<{ component_product_id: uuid; qty_per_kit: int > 0 }> }` and writes everything atomically via RPC.
`updateProductSchema = productFieldsSchema.partial()` — omitting `kit_packing_mode` keeps the stored value.
Filter: `{ product_type?, is_active?, is_sold_separately?, search? }` (search matches `name` or `sku_code`).

### `src/modules/masters/auth.ts` (internal guard, not a Server Action)

```ts
requireAdmin(client: MastersClient): Promise<string | null>  // null = allowed
```

Called at the start of every masters write; RPC `get_my_role()` must return `admin`.

### `src/modules/onboarding/*`

Not merged on `main` yet. The contract will be documented here when the backend sprint lands.

---

## 6. Postgres RPCs

| Function | Signature → Returns | Access | Notes |
| :--- | :--- | :--- | :--- |
| `exec_stock_movement` | `(p_item_type item_type, p_item_id uuid, p_batch_id uuid, p_location_id uuid, p_movement_type movement_type, p_quantity_change int, p_reference_id uuid?, p_notes text?, p_user_id uuid?)` → `stock_balances` | `admin`, `editor` | Only way to move stock. Locks the balance row, appends the ledger, rejects negative on-hand/available, inactive locations, missing items, packaging-with-batch, and cross-product batches. |
| `get_my_role` | `()` → `user_role \| null` | `authenticated` | `SECURITY DEFINER`; NULL unless active staff. |
| `create_product_with_links` | `(p_sku_code, p_name, p_default_mrp, p_product_type?, p_is_sold_separately?, p_kit_packing_mode?, p_reorder_point?, p_default_manufacturer_id?, p_rupyz_product_id?, p_is_active?, p_packaging_links jsonb?, p_kit_components jsonb?)` → `products` | `admin` | Atomic product + BOM + kit children. |
| `replace_product_packaging_links` | `(p_product_id uuid, p_links jsonb)` → `integer` | `admin` | Atomic BOM replace; admin-only error otherwise. |
| `replace_kit_components` | `(p_kit_product_id uuid, p_components jsonb)` → `integer` | `admin` | Atomic kit replace; rejects nested kits. |

Triggers enforcing invariants: `on_auth_user_created`, `suppliers_sync_manufacturer_location`, `stock_movements_append_only`, `products_validate`, `kit_components_validate`, `users_protect_last_admin`, `products_prevent_delete_with_stock`, `packaging_materials_prevent_delete_with_stock`, `set_updated_at`.

---

## 7. Frontend Integration Notes

**Auth & role guards**
- `src/app/(app)/layout.tsx` calls `supabase.auth.getUser()` and redirects unauthenticated visitors to `/login`.
- The same layout reads the caller's own `users` row (`id`, `full_name`, `job_title`, `role`) and defaults a missing profile to `viewer`.
- `/login` uses the browser client (`signInWithPassword`) and `src/lib/safe-next-path.ts` for post-login redirects.
- RLS decides access. Hiding admin-only buttons is UX only — the database still rejects the call.

**Common error messages surfaced by actions**
- `"Admin access required."` — non-admin called a masters write.
- `"Could not verify your role: <message>"` — `get_my_role()` RPC failed.
- Zod: `"<field>: <message>; <field>: <message>"` via `formatZodError`.
- `"Invalid supplier id."` / `"Invalid product id."` / `"Invalid packaging material id."` / `"Invalid storage location id."`
- `"Supplier not found."` / `"Product not found."` / `"Packaging material not found."` / `"Storage location not found."`
- `"The linked factory location is managed automatically and cannot be set or changed."`
- `"This supplier owns a factory location and cannot be changed to a packaging supplier."`
- `"Default manufacturer must be a manufacturer supplier."`
- `"Combo kits require a kit packing mode; other product types cannot have one."`
- `"Kit-only items cannot be sold separately."`
- `"isActive must be a boolean."`
- Stock RPC errors pass through verbatim: `"Insufficient stock: …"`, `"Permission denied: role viewer may not move stock"`, `"Packaging stock movements cannot reference a product batch"`.

**Behaviour the UI must respect**
- Never send `linked_location_id`; re-read the created supplier to display the auto-created warehouse (`linked_location_name`).
- Viewers cannot read `suppliers`, so supplier names may legitimately be `null` in packaging/product lists.
- Deactivate (`is_active = false`) instead of deleting masters that already have stock history.
- Treat `{ data, error }` as mutually exclusive: render `error` as-is, otherwise use `data`.
