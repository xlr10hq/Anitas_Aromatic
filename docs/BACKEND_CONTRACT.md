# Backend Contract — Anita's Aromatics ERP

**Owner:** Backend track (`backend/*` branches). Read-only for the frontend.
**Source of truth:** `supabase/migrations/**`, `src/types/database.ts`, `src/modules/**` on `main`.
**Target environment:** `anita-aromatics-testing` **only**. Never production.

Update this file before finishing every backend sprint.

---

## 1. Latest Merged Migration

| # | Filename | Scope |
| :--- | :--- | :--- |
| **0008** | **`0008_sprint3_rls_and_opening_stock_rpc.sql`** | **Latest merged migration** — RLS for buyers/offers, `initialize_opening_stock()`, shared ledger helper, direct `opening_balance` guard |
| 0007 | `0007_sprint3_buyers_offers_and_opening_stock.sql` | Buyers, offers, distributor consignment-location sync/cleanup |
| 0006 | `0006_sprint2_rls_and_security_hardening.sql` | RLS for products/BOM/kits, ledger hardening, `create_product_with_links()` |
| 0005 | `0005_sprint2_products_and_kits.sql` | Products, packaging BOM, kits, BOM replacement RPCs |
| 0004 | `0004_sprint1_rls.sql` | RLS for suppliers + packaging materials |
| 0003 | `0003_sprint1_suppliers_and_packaging.sql` | Storage-location columns, suppliers, packaging materials, auto-provisioning trigger |
| 0002 | `0002_sprint0_rls_and_ledger_rpc.sql` | Core RLS, `get_my_role()`, `exec_stock_movement()` |
| 0001 | `0001_sprint0_core_schema.sql` | Enums, users, storage_locations, batches, ledger, balances |

**Next migration number: `0009`** (backend track only; never edit an already-merged migration).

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
| `buyer_type` | `distributor`, `wholesale_retailer`, `salon`, `d2c` |
| `offer_type` | `buy_x_get_y`, `extra_discount` |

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
| `buyers` | `company_name`, `buyer_type`, `gstin`, `base_discount_pct`, `payment_terms`, `area_beat`, `city`, `state`, `contact_person`, `phone`, `email`, `linked_location_id`, `last_order_date`, `next_reorder_due_date`, `is_active` | **`linked_location_id` is owned by `sync_distributor_location()`** — auto-created for distributors, NULL otherwise; never send, change or clear it. Distributor → other type downgrade is blocked. D2C buyers must keep `next_reorder_due_date` NULL. Deleting a distributor is blocked while its consignment location has stock; a stock-free delete also deletes the location via `cleanup_deleted_distributor_location()`. |
| `offers` | `title`, `offer_type`, `applicable_product_id`, `applicable_buyer_type`, `buy_quantity`, `get_free_quantity`, `extra_discount_pct`, `valid_from`, `valid_to`, `is_active` | `buy_x_get_y` and `extra_discount` are mutually exclusive (CHECK): buy-x-get-y needs `buy_quantity > 0`, `get_free_quantity > 0`, `extra_discount_pct = 0`; extra-discount needs `0 < extra_discount_pct <= 100`, `buy_quantity NULL`, `get_free_quantity = 0`. `valid_to >= valid_from` when both are set. |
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
| `buyers` | Full CRUD | SELECT | **No access** |
| `offers` | Full CRUD | SELECT | **No access** |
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
- `BuyerListItem` — `id, rupyz_customer_id, company_name, buyer_type, gstin, base_discount_pct, payment_terms, area_beat, city, state, contact_person, phone, email, linked_location_id, linked_location_name, last_order_date, next_reorder_due_date, is_active, created_at, updated_at`
- `OfferListItem` — `id, title, offer_type, applicable_product_id, applicable_product_name, applicable_product_sku, applicable_buyer_type, buy_quantity, get_free_quantity, extra_discount_pct, valid_from, valid_to, is_active, created_at, updated_at`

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

### `src/modules/masters/buyers.ts`

```ts
listBuyers(filter?: BuyerFilter): Promise<ActionResult<BuyerListItem[]>>
getBuyerDetail(id: string): Promise<ActionResult<BuyerListItem>>
createBuyer(input: BuyerInput): Promise<ActionResult<BuyerListItem>>
updateBuyer(id: string, input: BuyerUpdateInput): Promise<ActionResult<BuyerListItem>>
toggleBuyerActive(id: string, isActive: boolean): Promise<ActionResult<BuyerListItem>>
```

Zod (`createBuyerSchema`, `.strict()`; update = partial):
`{ company_name: string(1–200); rupyz_customer_id?: string|null (≤120); buyer_type: 'distributor'|'wholesale_retailer'|'salon'|'d2c'; gstin?: string|null (15-char GSTIN, uppercased); base_discount_pct?: number 0–100; payment_terms?: string|null (≤100); area_beat?: string|null (≤100); city?: string|null (≤100); state?: string|null (≤100); contact_person?: string|null (≤200); phone?: string|null (≤30); email?: string|null (valid email, ≤255); is_active?: boolean }`.

`linked_location_id`, `last_order_date`, and `next_reorder_due_date` are **not** accepted by the action schemas (DB/system managed). Filter: `{ buyer_type?, is_active?, area_beat?: string (≤100), search?: string (≤200) }` (search matches `company_name`).

### `src/modules/masters/offers.ts`

```ts
listOffers(filter?: OfferFilter): Promise<ActionResult<OfferListItem[]>>
createOffer(input: OfferInput): Promise<ActionResult<OfferListItem>>
updateOffer(id: string, input: OfferUpdateInput): Promise<ActionResult<OfferListItem>>
toggleOfferActive(id: string, isActive: boolean): Promise<ActionResult<OfferListItem>>
```

Zod (`createOfferSchema`, `.strict()` + superRefine):
`{ title: string(1–200); offer_type: 'buy_x_get_y'|'extra_discount'; applicable_product_id?: uuid|null; applicable_buyer_type?: BuyerType|null; buy_quantity?: int > 0|null; get_free_quantity?: int ≥0; extra_discount_pct?: number 0–100; valid_from?: 'YYYY-MM-DD'|null; valid_to?: 'YYYY-MM-DD'|null; is_active?: boolean }`.

Refinements: `buy_x_get_y` requires `buy_quantity > 0`, `get_free_quantity > 0`, `extra_discount_pct = 0`; `extra_discount` requires `0 < extra_discount_pct <= 100`, `buy_quantity` null/omitted, `get_free_quantity = 0`; `valid_to >= valid_from` when both are set.

`updateOfferSchema = partial()` allows partial edits such as `{ title, offer_type: 'buy_x_get_y' }` without re-sending quantities. Omitted fields are never written. When `offer_type` is provided, the action clears the mutually exclusive fields (`extra_discount_pct = 0`, or `buy_quantity = null` + `get_free_quantity = 0`) and lets the DB CHECK enforce the final state. Filter: `{ offer_type?, is_active?, applicable_product_id?: uuid, applicable_buyer_type?, search?: string (≤200) }` (search matches `title`).

### `src/modules/masters/auth.ts` (internal guard, not a Server Action)

```ts
requireAdmin(client: MastersClient): Promise<string | null>  // null = allowed
```

Called at the start of every masters write; RPC `get_my_role()` must return `admin`.

### `src/modules/onboarding/bulk-import.ts`

```ts
initializeOpeningStock(input: InitializeOpeningStockInput): Promise<ActionResult<InitializeOpeningStockResult>>
importSuppliersBatch(input: BulkImportInput<SupplierImportRow>): Promise<ActionResult<BulkImportResult>>
importPackagingBatch(input: BulkImportInput<PackagingImportRow>): Promise<ActionResult<BulkImportResult>>
importProductsBatch(input: BulkImportInput<ProductImportRow>): Promise<ActionResult<BulkImportResult>>
importBuyersBatch(input: BulkImportInput<BuyerImportRow>): Promise<ActionResult<BulkImportResult>>
importOpeningStockBatch(input: BulkImportInput<OpeningStockImportRow>): Promise<ActionResult<BulkImportResult>>
```

`InitializeOpeningStockInput` = `{ p_location_id: uuid; p_item_type: 'product'|'packaging'; p_item_id: uuid; p_quantity: int > 0; p_batch_number?: string|null; p_manufacture_date?: 'YYYY-MM-DD'|null; p_expiry_date?: 'YYYY-MM-DD'|null; p_batch_mrp?: number > 0|null; p_notes?: string|null (≤2000) }`.
`InitializeOpeningStockResult` = `{ stock_movement_id: string; batch_id: string | null }`.

`BulkImportInput<T>` = `{ rows: T[]; dryRun?: boolean }`.
`BulkImportResult` = `{ rows: Array<{ rowNumber: number; status: 'valid'|'duplicate'|'error'|'imported'; message: string }>; summary: { total: number; valid: number; duplicate: number; error: number; imported: number } }`.

Row shapes:
- `SupplierImportRow` = `{ name; supplier_type; gstin?; contact_name?; contact_email?; phone?; lead_time_days?; is_active? }`
- `PackagingImportRow` = `{ packaging_code; name; category; unit_of_measure?; reorder_point?; default_supplier_name?; is_active? }`
- `ProductImportRow` = `{ sku_code; name; product_type?; is_sold_separately?; kit_packing_mode?; default_mrp; reorder_point?; default_manufacturer_name?; rupyz_product_id?; is_active? }`
- `BuyerImportRow` = `{ rupyz_customer_id?; company_name; buyer_type; gstin?; base_discount_pct?; payment_terms?; area_beat?; city?; state?; contact_person?; phone?; email?; is_active? }`
- `OpeningStockImportRow` = `{ location_name; item_type; sku_code?; packaging_code?; quantity; batch_number?; manufacture_date?; expiry_date?; batch_mrp?; notes? }`

All importers are admin-only, write nothing in dry-run mode, trim strings/BOM while preserving EAN variant suffixes such as `8906127050060(1)`, resolve foreign keys by `default_supplier_name`, `default_manufacturer_name`, `location_name`, `sku_code` and `packaging_code`, skip duplicates per row (including duplicates earlier in the same uploaded array), and mark opening-stock RPC `23505` errors as `status: 'duplicate'`. Opening-stock validation also checks active products/materials, pack-on-order kits, expiry/MRP conflicts against existing and earlier-in-sheet batches, uses the `stock_movements` ledger (`movement_type = 'opening_balance'`) for duplicate detection instead of `on_hand > 0`, and inherits a known batch MRP when `batch_mrp` is omitted (including when `default_mrp = 0`).

---

## 6. Postgres RPCs

| Function | Signature → Returns | Access | Notes |
| :--- | :--- | :--- | :--- |
| `exec_stock_movement` | `(p_item_type item_type, p_item_id uuid, p_batch_id uuid, p_location_id uuid, p_movement_type movement_type, p_quantity_change int, p_reference_id uuid?, p_notes text?, p_user_id uuid?)` → `stock_balances` | `admin`, `editor` | Only public way to move stock. Locks the balance row, appends the ledger, rejects negative on-hand/available, inactive locations, missing items, packaging-with-batch, and cross-product batches. **Direct `opening_balance` is rejected with `42501`** — use `initialize_opening_stock()`. |
| `_exec_stock_movement_returning_id` | same arguments as `exec_stock_movement` → `uuid` | internal only (`REVOKE ALL` from `public`, `anon`, `authenticated`) | Shared ledger writer used by the public wrapper and `initialize_opening_stock()`; returns the exact `stock_movements.id` it inserted. |
| `initialize_opening_stock` | `(p_location_id uuid, p_item_type item_type, p_item_id uuid, p_quantity int, p_batch_number text?, p_manufacture_date date?, p_expiry_date date?, p_batch_mrp numeric?, p_notes text?)` → `jsonb` (`{ stock_movement_id, batch_id }`) | `admin` | Creates/validates the product batch (or rejects packaging batch fields), advisory-locks the exact stock slot, rejects duplicate opening stock with `23505` by checking the `stock_movements` ledger (`movement_type = 'opening_balance'`) rather than `on_hand > 0`, validates expiry/MRP (omitted `p_batch_mrp` inherits an existing batch's MRP even when `default_mrp = 0`), and posts `opening_balance` through the private helper. |
| `get_my_role` | `()` → `user_role \| null` | `authenticated` | `SECURITY DEFINER`; NULL unless active staff. |
| `create_product_with_links` | `(p_sku_code, p_name, p_default_mrp, p_product_type?, p_is_sold_separately?, p_kit_packing_mode?, p_reorder_point?, p_default_manufacturer_id?, p_rupyz_product_id?, p_is_active?, p_packaging_links jsonb?, p_kit_components jsonb?)` → `products` | `admin` | Atomic product + BOM + kit children. |
| `replace_product_packaging_links` | `(p_product_id uuid, p_links jsonb)` → `integer` | `admin` | Atomic BOM replace; admin-only error otherwise. |
| `replace_kit_components` | `(p_kit_product_id uuid, p_components jsonb)` → `integer` | `admin` | Atomic kit replace; rejects nested kits. |

Triggers enforcing invariants: `on_auth_user_created`, `suppliers_sync_manufacturer_location`, `stock_movements_append_only`, `products_validate`, `kit_components_validate`, `users_protect_last_admin`, `products_prevent_delete_with_stock`, `packaging_materials_prevent_delete_with_stock`, `buyers_sync_distributor_location`, `buyers_prevent_delete_with_stock`, `buyers_cleanup_deleted_location`, `buyers_set_updated_at`, `offers_set_updated_at`, `set_updated_at`.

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
- `"The linked consignment location is managed automatically and cannot be set or changed."`
- `"This distributor owns a consignment location and cannot be changed to another buyer type."`
- `"D2C buyers cannot have a reorder due date."`
- `"Only distributors can have a linked consignment location."`
- `"Base discount must be between 0 and 100."`
- `"Invalid offer configuration for the selected offer type."`
- `"valid_to must be on or after valid_from."`
- `"Opening balance movements must be created via initialize_opening_stock()"`.

**Behaviour the UI must respect**
- Never send `linked_location_id`; re-read the created supplier to display the auto-created warehouse (`linked_location_name`).
- Viewers cannot read `suppliers`, so supplier names may legitimately be `null` in packaging/product lists.
- Deactivate (`is_active = false`) instead of deleting masters that already have stock history.
- Never send `linked_location_id` for buyers; distributors auto-create a consignment location. Deactivating a distributor deactivates that location, and deleting a stock-free distributor removes it. D2C buyers never have a reorder due date.
- Opening stock must go through `initialize_opening_stock()`; direct `exec_stock_movement(..., 'opening_balance', ...)` is rejected for every role.
- Bulk imports: parse `.xlsx`/`.csv` client-side, send validated JSON rows, run with `dryRun: true` first, and render the per-row `{ rowNumber, status, message }` results. Do not attempt to parse files on the Worker.
- Treat `{ data, error }` as mutually exclusive: render `error` as-is, otherwise use `data`.
