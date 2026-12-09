# Backend Contract — Anita's Aromatics ERP

**Owner:** Backend track (`backend/*` branches). Read-only for the frontend.
**Source of truth:** `supabase/migrations/**`, `src/types/database.ts`, `src/modules/**` on `main`.
**Target environment:** `anita-aromatics-testing` **only**. Never production.

Update this file before finishing every backend sprint.

---

## 1. Latest Merged Migration

| # | Filename | Scope |
| :--- | :--- | :--- |
| **0019** | **`0019_sprint9_dashboard_and_global_search_rpcs.sql`** | **Latest merged migration** — read-only `get_dashboard_summary()` + `global_search()` (both `SECURITY DEFINER`, single round trip), and the backward-compatible `available_qty` enhancement on `_allocate_fefo_product()` / `get_fefo_suggested_batches()` |
| 0018 | `0018_sprint8_rls_and_claims_rpcs.sql` | Distributor claims RLS (admin/editor read, viewer none, RPC-only writes), Sprint 7 forward fixes in `create_order_with_items()` / `dispatch_order()`, the distributor claim hook and admin-only `settle_distributor_claim()` |
| 0017 | `0017_sprint8_distributor_claims_and_house_channel.sql` | `buyers.house_channel` (stable house D2C binding + protection trigger), `claim_status` enum, `claim_settlement_number_seq` / `generate_claim_settlement_number()`, `distributor_claim_settlements` (append-only), `distributor_claims` (guarded) |
| 0016 | `0016_sprint7_rls_and_orders_rpcs.sql` | Orders RLS (read-only to admin/editor) + atomic `create_order_with_items()`, `cancel_order()`, `get_fefo_suggested_batches()` and `dispatch_order()` |
| 0015 | `0015_sprint7_orders_and_channel_mappings.sql` | `order_channel` / `order_status` enums, `order_number_seq`, `channel_sku_mappings`, `orders`, `order_items`, immutable `order_dispatch_allocations`, dispatch delete guards, house D2C buyers |
| 0014 | `0014_sprint6_rls_and_inventory_rpcs.sql` | Inventory RLS (read-only to admin/editor) + atomic `transfer_distributor_stock()`, `assemble_prepacked_kits()` and `adjust_stock_manually()` (Manual Safety Gate #3) |
| 0013 | `0013_sprint6_inventory_assemblies_and_adjustments.sql` | `stock_adjustment_reason` enum, kit assembly / stock adjustment number sequences, `kit_assemblies`, `kit_assembly_consumptions`, `stock_adjustments`, append-only triggers, catalog delete guards |
| 0012 | `0012_sprint5_rls_and_grn_rpc.sql` | GRN RLS (read-only to admin/editor) + atomic `submit_grn()` (Manual Safety Gate #2) |
| 0011 | `0011_sprint5_grn_schema.sql` | `grn_number_seq` + `generate_grn_number()`, `goods_receipt_notes`, `grn_items`, `grn_packaging_deductions`, append-only triggers, tightened post-draft `purchase_order_items.received_qty` guard |
| 0010 | `0010_sprint4_rls_and_procurement_rpcs.sql` | RLS for purchase orders, packaging transfer RPC, PO create/replace/approve/send/cancel RPCs |
| 0009 | `0009_sprint4_procurement_and_transfers.sql` | `po_type`/`po_status` enums, `po_number_seq`, `purchase_orders`, `purchase_order_items`, PO state machine + totals triggers |
| 0008 | `0008_sprint3_rls_and_opening_stock_rpc.sql` | RLS for buyers/offers, `initialize_opening_stock()`, shared ledger helper, direct `opening_balance` guard |
| 0007 | `0007_sprint3_buyers_offers_and_opening_stock.sql` | Buyers, offers, distributor consignment-location sync/cleanup |
| 0006 | `0006_sprint2_rls_and_security_hardening.sql` | RLS for products/BOM/kits, ledger hardening, `create_product_with_links()` |
| 0005 | `0005_sprint2_products_and_kits.sql` | Products, packaging BOM, kits, BOM replacement RPCs |
| 0004 | `0004_sprint1_rls.sql` | RLS for suppliers + packaging materials |
| 0003 | `0003_sprint1_suppliers_and_packaging.sql` | Storage-location columns, suppliers, packaging materials, auto-provisioning trigger |
| 0002 | `0002_sprint0_rls_and_ledger_rpc.sql` | Core RLS, `get_my_role()`, `exec_stock_movement()` |
| 0001 | `0001_sprint0_core_schema.sql` | Enums, users, storage_locations, batches, ledger, balances |

**Next migration number: `0020`** (Alpha v2; backend track only — never edit an already-merged migration).

---

## 1a. Alpha v1 Production Rollout Order (`0001` → `0019`)

Apply the migrations **sequentially, exactly once, in this order** against
`anita-aromatics-production` — and only after Anita signs off on
`anita-aromatics-testing`. Never re-run a migration that is already recorded,
never edit an already-merged file, and never use `db push --include-all` style
shortcuts that reorder them.

1. `0001_sprint0_core_schema.sql`
2. `0002_sprint0_rls_and_ledger_rpc.sql`
3. `0003_sprint1_suppliers_and_packaging.sql`
4. `0004_sprint1_rls.sql`
5. `0005_sprint2_products_and_kits.sql`
6. `0006_sprint2_rls_and_security_hardening.sql`
7. `0007_sprint3_buyers_offers_and_opening_stock.sql`
8. `0008_sprint3_rls_and_opening_stock_rpc.sql`
9. `0009_sprint4_procurement_and_transfers.sql`
10. `0010_sprint4_rls_and_procurement_rpcs.sql`
11. `0011_sprint5_grn_schema.sql`
12. `0012_sprint5_rls_and_grn_rpc.sql`
13. `0013_sprint6_inventory_assemblies_and_adjustments.sql`
14. `0014_sprint6_rls_and_inventory_rpcs.sql`
15. `0015_sprint7_orders_and_channel_mappings.sql`
16. `0016_sprint7_rls_and_orders_rpcs.sql`
17. `0017_sprint8_distributor_claims_and_house_channel.sql`
18. `0018_sprint8_rls_and_claims_rpcs.sql`
19. `0019_sprint9_dashboard_and_global_search_rpcs.sql`

Every file is wrapped in `begin; … commit;`. Stop immediately on the first
error — nothing after it should run.

**Post-migration smoke check (production, after sign-off):**

```sql
-- 1. Every RPC exists with the expected signature.
select proname, pg_get_function_identity_arguments(oid) as args
from pg_proc
where proname in ('get_dashboard_summary', 'global_search', 'get_fefo_suggested_batches')
order by proname;

-- 2. Grants: anon must have nothing, authenticated must be able to execute.
select has_function_privilege('anon', 'public.get_dashboard_summary(integer)', 'execute') as anon_dashboard,
       has_function_privilege('anon', 'public.global_search(text, integer)', 'execute') as anon_search,
       has_function_privilege('authenticated', 'public.get_dashboard_summary(integer)', 'execute') as staff_dashboard,
       has_function_privilege('authenticated', 'public.global_search(text, integer)', 'execute') as staff_search;

-- 3. Signed in as a real admin, the dashboard and a literal SKU search answer.
select public.get_dashboard_summary(30) -> 'inventory' ->> 'low_stock_products_count';
select public.global_search('8906127050060(1)', 5) ->> 'total_count';

-- 4. Signed in as a real viewer: staff blocks must be JSON null and the
--    staff-only search groups must be empty arrays.
select public.get_dashboard_summary(30) -> 'orders';
select public.global_search('S9', 5) -> 'groups' -> 'suppliers';

-- 5. FEFO previews now carry available_qty (admin/editor, pending order).
select jsonb_path_query_first(
  public.get_fefo_suggested_batches('<pending-order-uuid>'::uuid),
  '$.lines[0].product_allocations[0].available_qty'
);
```

Expected: four `true`/`false` privilege flags (`anon` false, `authenticated`
true), a numeric low-stock count, a search `total_count`, JSON `null` for the
viewer `orders` block, `[]` for the viewer suppliers group, and a numeric
`available_qty`.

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
| `po_type` | `finished_goods`, `packaging` |
| `po_status` | `draft`, `approved`, `sent`, `partially_received`, `closed`, `cancelled` |
| `stock_adjustment_reason` | `marketplace_rto_restock`, `marketplace_rto_damaged`, `damaged_scrap`, `expired_write_off`, `physical_count_shortage`, `physical_count_surplus` |
| `order_channel` | `in_house`, `rupyz`, `distributor_direct`, `shopify`, `amazon`, `flipkart` |
| `order_status` | `pending`, `dispatched`, `cancelled` |
| `claim_status` | `pending`, `settled` |

TypeScript aliases and Zod mirrors (`userRoleSchema`, `uuidSchema`, …) live in `src/types/database.ts`.

---

## 3. Tables, Key Columns & DB-Managed Fields

| Table | Key columns | DB-managed / must not be written by callers |
| :--- | :--- | :--- |
| `users` | `id` (auth FK), `email`, `role`, `job_title`, `is_active` | `role` defaults to `viewer`; `handle_new_user()` forces `viewer` on sign-up. Last active admin cannot be demoted/deactivated/deleted. |
| `storage_locations` | `name`, `location_type`, `city`, `address`, `is_active` | `created_at`, `updated_at` (`set_updated_at()` trigger). "Main Office" seeded. |
| `suppliers` | `name`, `supplier_type`, `gstin`, `contact_*`, `phone`, `lead_time_days`, `linked_location_id` | **`linked_location_id` is owned by `sync_manufacturer_location()`** — auto-created for manufacturers, NULL for packaging suppliers; never send, change or clear it. Manufacturer → `packaging_supplier` downgrade is blocked. |
| `packaging_materials` | `packaging_code` (unique), `name`, `category`, `unit_of_measure` (default `pcs`), `reorder_point`, `default_supplier_id` | `created_at`, `updated_at`. Delete blocked once stock history exists **or while referenced by any `purchase_order_items` row** — deactivate instead. |
| `products` | `sku_code` (unique), `rupyz_product_id`, `name`, `product_type`, `is_sold_separately`, `kit_packing_mode`, `default_mrp`, `reorder_point`, `default_manufacturer_id` | `kit_packing_mode` required for `combo_kit`, forbidden otherwise; `kit_only_item` always `is_sold_separately = false`; manufacturer FK validated by trigger. `rupyz_product_id` reserved for Phase 2. Delete blocked once stock history exists **or while referenced by any `purchase_order_items` row** — deactivate instead. |
| `product_packaging_links` | `product_id`, `packaging_material_id`, `qty_per_unit` | Unique per (product, material); `qty_per_unit > 0`. Write via `replace_product_packaging_links()`. |
| `kit_components` | `kit_product_id`, `component_product_id`, `qty_per_kit` | Kit must be `combo_kit`; children must be `single_product` / `kit_only_item` (no nesting); no self-reference. Write via `replace_kit_components()`. |
| `buyers` | `company_name`, `buyer_type`, `house_channel`, `gstin`, `base_discount_pct`, `payment_terms`, `area_beat`, `city`, `state`, `contact_person`, `phone`, `email`, `linked_location_id`, `last_order_date`, `next_reorder_due_date`, `is_active` | **`linked_location_id` is owned by `sync_distributor_location()`** — auto-created for distributors, NULL otherwise; never send, change or clear it. Distributor → other type downgrade is blocked. D2C buyers must keep `next_reorder_due_date` NULL. Deleting a distributor is blocked while its consignment location has stock; a stock-free delete also deletes the location via `cleanup_deleted_distributor_location()`. **`house_channel` (0017)** is the stable identity of the three house D2C marketplace accounts, bound/provisioned idempotently by 0017, unique when set and limited to `shopify` / `amazon` / `flipkart`. `buyers_protect_house_channel` blocks deleting a house buyer (`42501`) and changing/clearing its `house_channel` or `buyer_type` (`22023`). |
| `offers` | `title`, `offer_type`, `applicable_product_id`, `applicable_buyer_type`, `buy_quantity`, `get_free_quantity`, `extra_discount_pct`, `valid_from`, `valid_to`, `is_active` | `buy_x_get_y` and `extra_discount` are mutually exclusive (CHECK): buy-x-get-y needs `buy_quantity > 0`, `get_free_quantity > 0`, `extra_discount_pct = 0`; extra-discount needs `0 < extra_discount_pct <= 100`, `buy_quantity NULL`, `get_free_quantity = 0`. `valid_to >= valid_from` when both are set. |
| `batches` | `product_id`, `batch_number`, `mfg_date`, `expiry_date`, `batch_mrp`, `cost_price` | Unique per (product, batch); `expiry_date >= mfg_date`. |
| `stock_movements` | `item_type`, `item_id`, `batch_id`, `location_id`, `movement_type`, `quantity_change`, `reference_id`, `notes`, `created_by` | **Append-only.** No UPDATE/DELETE/TRUNCATE for any role (policies, grants and trigger). |
| `stock_balances` | `item_type`, `item_id`, `batch_id`, `location_id`, `on_hand`, `reserved`, `available` | **`available` is generated** (`on_hand - reserved`). `on_hand` / `reserved` change **only** through `exec_stock_movement()`; direct writes are revoked. |
| `purchase_orders` | `po_number` (unique), `po_type`, `supplier_id`, `delivery_location_id`, `status`, `order_date`, `expected_delivery_date`, `notes`, `subtotal_amount`, `tax_amount`, `round_off_amount`, `total_amount`, `created_by`, `approved_by`, `approved_at`, `sent_at`, `cancelled_by`, `cancelled_at`, `cancellation_reason` | `po_number` defaults to `generate_po_number()` (`PO-YYYY-NNNN` from `po_number_seq`, never `max()+1`) and is **immutable**. `created_by` is immutable. Totals must be `0` on insert and are **only** written by `recalculate_purchase_order_totals()` while the PO is a draft. `draft -> approved` is admin-only and needs ≥1 line (Gate 1). Header fields (including `notes`) freeze once the PO leaves `draft`. `closed` / `cancelled` are terminal; only drafts may be hard-deleted. Supplier/location compatibility: `finished_goods` → `manufacturer` supplier + `main_office` destination; `packaging` → `packaging_supplier` + `main_office` or `manufacturer` destination. |
| `purchase_order_items` | `purchase_order_id`, `item_type`, `item_id`, `ordered_qty`, `received_qty`, `unit_price`, `gst_pct` (default 18), `hsn_code` | `line_subtotal` / `line_tax` / `line_total` are **generated** stored columns — never write them. Unique per (PO, item_type, item_id). Lines lock their parent `for update`; insert/delete is draft-only. **Post-draft `received_qty` is RPC-only:** `authenticated` has table `UPDATE` revoked and column-level `UPDATE` re-granted on every non-receipt column only (`received_qty` excluded), and `validate_purchase_order_item()` additionally requires `anita.grn_write_context = 'submit_grn'` and `received_qty = sum(grn_items.received_qty)` (42501 / 22023). It may never decrease, never exceed `ordered_qty`, and can never move on `approved` / `closed` / `cancelled` POs (0011). `id` / `created_at` are frozen post-draft. Products with `product_type = 'combo_kit'` and `kit_packing_mode = 'pack_on_order'` are rejected on insert/draft update (`22023`) — order their components instead. `item_type` must match the parent `po_type` (`finished_goods` → `product`, `packaging` → `packaging`). |
| `goods_receipt_notes` | `grn_number` (unique), `purchase_order_id`, `supplier_id`, `delivery_location_id`, `received_date`, `supplier_invoice_number`, `notes`, `received_by` | **Append-only** (no UPDATE/DELETE for any role). `grn_number` defaults to `generate_grn_number()` (`GRN-YYYY-NNNN` from `grn_number_seq`, never `max()+1`) and is immutable. `received_by` is `auth.uid()` at `submit_grn()` time. Only `submit_grn()` writes this table. |
| `grn_items` | `grn_id`, `purchase_order_item_id`, `item_type`, `item_id`, `batch_id`, `received_qty`, `damaged_qty`, `packaging_wastage_qty`, `unit_cost` | **Append-only.** `received_qty + damaged_qty > 0`; product lines require `batch_id`, packaging lines require `batch_id is null` **and** `packaging_wastage_qty = 0`; unique per (GRN, PO line). `unit_cost` snapshots `purchase_order_items.unit_price`. Only `submit_grn()` writes this table. |
| `grn_packaging_deductions` | `grn_id`, `factory_location_id`, `packaging_material_id`, `used_qty`, `wastage_qty`, `total_deducted_qty` (generated), `used_movement_id`, `wastage_movement_id` | **Append-only** immutable snapshot of the factory packaging a GRN consumed, so GRN detail/history never drifts when a BOM changes. `total_deducted_qty = used_qty + wastage_qty` is **generated**; `used_qty + wastage_qty > 0`; unique per (GRN, material). Only `submit_grn()` writes this table. |
| `kit_assemblies` | `assembly_number` (unique), `kit_product_id`, `kit_batch_id`, `location_id`, `quantity_assembled`, `kit_in_movement_id` (unique), `notes`, `assembled_by` | **Append-only** pre-packed kit assembly header. `assembly_number` defaults to `generate_kit_assembly_number()` (`KIT-YYYY-NNNN` from `kit_assembly_number_seq`, never `max()+1`) and is immutable. `quantity_assembled > 0`; `kit_in_movement_id` is the single `stock_in` ledger row that credited the kit batch. Only `assemble_prepacked_kits()` writes this table. |
| `kit_assembly_consumptions` | `kit_assembly_id`, `item_type`, `item_id`, `batch_id`, `quantity_consumed`, `stock_movement_id` (unique) | **Append-only** snapshot of every component batch (`item_type = product`, `batch_id` required) and kit outer packaging (`item_type = packaging`, `batch_id` null) consumed by one assembly. `quantity_consumed > 0`; unique `(kit_assembly_id, item_type, item_id, batch_id)` with `NULLS NOT DISTINCT`, so duplicate lines inside one assembly are impossible. Only `assemble_prepacked_kits()` writes this table. |
| `stock_adjustments` | `adjustment_number` (unique), `location_id`, `item_type`, `item_id`, `batch_id`, `reason_code`, `quantity`, `quantity_change`, `stock_movement_id` (unique), `external_reference`, `notes`, `adjusted_by` | **Append-only Manual Safety Gate #3 audit log.** `adjustment_number` defaults to `generate_stock_adjustment_number()` (`ADJ-YYYY-NNNN` from `stock_adjustment_number_seq`, never `max()+1`). `quantity > 0`; trimmed `notes` mandatory. Reason/sign consistency: RTO restock + physical surplus → `quantity_change = quantity`; damaged scrap / expired write-off / physical shortage → `quantity_change = -quantity`; `marketplace_rto_damaged` → `quantity_change = 0` with `stock_movement_id is null` (audit-only: dispatch already deducted the goods). All non-zero deltas require `stock_movement_id`. Marketplace RTO reasons are finished goods (`item_type = product`) only. `external_reference` carries the marketplace order id / AWB. Only `adjust_stock_manually()` writes this table. |
| `channel_sku_mappings` | `channel`, `external_sku`, `external_listing_id`, `product_id`, `pack_multiplier`, `is_active` | Unique per `(channel, lower(btrim(external_sku)))` and per `(channel, lower(btrim(external_listing_id)))` when a listing id is present. `channel` is limited to `rupyz` / `shopify` / `amazon` / `flipkart`. The validation trigger trims both keys, locks the product `FOR KEY SHARE` and rejects `kit_only_item` / non-sellable products (`22023`); an inactive product is rejected on insert, product change or reactivation. `pack_multiplier > 0` converts a marketplace bundle into base units. |
| `orders` | `order_number` (unique), `channel`, `external_order_id`, `external_shipment_id`, `buyer_id`, `fulfilled_from_location_id`, `order_date`, `status`, `buyer_discount_pct`, `customer_name`, `shipping_city`, `awb_number`, `notes`, `gross_amount`, `discount_amount`, `net_amount`, `created_by`, `dispatched_by`, `dispatched_at`, `cancelled_by`, `cancelled_at`, `cancellation_reason` | **RPC-written only.** `order_number` defaults to `generate_order_number()` (`ORD-YYYY-NNNN` from `order_number_seq`, never `max()+1`) and is immutable. `(channel, lower(btrim(external_order_id)))` is unique when present, so multi-channel imports and webhooks are idempotent. Dispatch metadata is mandatory exactly when `status = 'dispatched'`; cancellation metadata + a trimmed reason are mandatory exactly when `status = 'cancelled'`. Hard deletes raise `42501`; cancel a pending order instead. Header totals are recomputed by the RPCs from `order_items` (never set by callers). |
| `order_items` | `order_id`, `product_id`, `applied_offer_id`, `billed_quantity`, `free_quantity`, `unit_mrp`, `base_discount_pct`, `extra_discount_pct`, `final_discount_pct` | **RPC-written only.** `total_quantity = billed_quantity + free_quantity`, `line_gross`, `line_discount` and `line_net` are **generated** stored columns. Gross pricing bills `billed_quantity` only; dispatch deducts `billed_quantity + free_quantity`. Multiple lines for the same product on one order are intentional (e.g. marketplace single + multi-pack at different unit prices). Hard deletes raise `42501`. |
| `order_dispatch_allocations` | `order_id`, `order_item_id`, `item_type`, `item_id`, `batch_id`, `batch_mrp`, `quantity_dispatched`, `stock_movement_id` (unique) | **Append-only immutable FEFO / pack-on-order snapshot**, written only by `dispatch_order()`. Product rows require a batch + `batch_mrp`; packaging rows forbid both. Unique per `(order_item_id, item_type, item_id, batch_id)` with `NULLS NOT DISTINCT`. `stock_movement_id` is the exact ledger row posted for the allocation. Any UPDATE/DELETE raises `42501` for every role. |
| `distributor_claim_settlements` | `settlement_number` (unique), `buyer_id`, `claim_month`, `claim_count`, `net_variance_amount`, `payment_reference`, `notes`, `settled_by`, `settled_at` | **Append-only monthly settlement header**, written only by `settle_distributor_claim()`. `settlement_number` defaults to `generate_claim_settlement_number()` (`CLM-YYYY-NNNN` from `claim_settlement_number_seq`, never `max()+1`) and is immutable. `claim_month` must be the first day of a month, `claim_count > 0`, and `payment_reference` is trimmed, non-empty and ≤160 chars. `net_variance_amount` is **signed**: positive = net credit owed **to** the distributor, negative = net adjustment/recovery owed **by** them, `0.00` = opposing variances fully netted. Any UPDATE/DELETE raises `42501` for every role. |
| `distributor_claims` | `buyer_id`, `order_id`, `order_item_id` (unique), `claim_month`, `order_date`, `dispatched_at`, `billed_quantity`, `unit_mrp`, `line_gross`, `base_discount_pct`, `final_discount_pct`, `variance_pct`, `base_discount_amount`, `actual_discount_amount`, `rupee_variance` (non-zero), `status`, `settlement_id`, `settled_by`, `settled_at`, `payment_reference`, `settlement_notes` | **RPC-written only**, one row per dispatched distributor order line (the unique `order_item_id` prevents double-booking). `claim_month` is the first day of the IST dispatch month. `variance_pct = final_discount_pct - base_discount_pct`; `rupee_variance = actual_discount_amount - base_discount_amount` is **signed and never zero** (positive = promotional credit owed to the distributor, negative = debit/adjustment owed by them, so opposing lines net to `0.00`). `distributor_claims_settlement_metadata_check` forces all settlement columns to be NULL while `pending` and `settlement_id` / `settled_by` / `settled_at` / a non-empty `payment_reference` while `settled`. Hard deletes raise `42501`; `guard_distributor_claim_update` freezes every financial/order column and blocks any update of a `settled` row. |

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
| `purchase_orders` | Full CRUD | SELECT only | **No access** |
| `purchase_order_items` | Full CRUD (**`UPDATE` column-level only: `received_qty` excluded**) | SELECT only | **No access** |
| `goods_receipt_notes` | SELECT only | SELECT only | **No access** |
| `grn_items` | SELECT only | SELECT only | **No access** |
| `grn_packaging_deductions` | SELECT only | SELECT only | **No access** |
| `kit_assemblies` | SELECT only | SELECT only | **No access** |
| `kit_assembly_consumptions` | SELECT only | SELECT only | **No access** |
| `stock_adjustments` | SELECT only | SELECT only | **No access** |
| `channel_sku_mappings` | Full CRUD | Full CRUD | **No access** |
| `orders` | SELECT only (writes RPC-only) | SELECT only (writes RPC-only) | **No access** |
| `order_items` | SELECT only (writes RPC-only) | SELECT only (writes RPC-only) | **No access** |
| `order_dispatch_allocations` | SELECT only (writes RPC-only) | SELECT only (writes RPC-only) | **No access** |
| `distributor_claims` | SELECT only (writes RPC-only) | SELECT only (writes RPC-only) | **No access** |
| `distributor_claim_settlements` | SELECT only (writes RPC-only) | SELECT only (writes RPC-only) | **No access** |

RLS is the source of truth. Server actions add friendly pre-checks but never widen these rules.

**Sprint 9 adds no tables and no policies.** `get_dashboard_summary()` and `global_search()` are read-only `SECURITY DEFINER` functions that enforce their own role split (see sections 5–6): viewers can read inventory KPIs and the products/packaging/locations search groups only, and every staff-only block/group is returned as JSON `null` / `[]` rather than being filtered client-side.

---

## 5. Exported Server Actions

All modules use `"use server"`. Every action returns:

```ts
type ActionResult<T> = { data: T | null; error: string | null };
```

List items (`src/modules/masters/types.ts`):

- `SupplierListItem` — `id, name, supplier_type, gstin, contact_name, contact_email, phone, lead_time_days, linked_location_id, linked_location_name, is_active, created_at, updated_at`
- `PackagingMaterialListItem` — `id, packaging_code, name, category, unit_of_measure, reorder_point, default_supplier_id, default_supplier_name, on_hand, is_active, created_at, updated_at` (`on_hand` is the live `stock_balances.on_hand` summed across every location, `0` when no balance row exists; readable by admin, editor and viewer)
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

### `src/modules/shared/errors.ts` (internal helper, not a Server Action)

```ts
type SafeErrorLike = { message?: string | null; code?: string | null; details?: string | null; hint?: string | null }

toSafeActionError(error: unknown, fallback: string): string
```

Every masters + procurement action now funnels PostgREST / Postgres failures through this helper. It maps SQLSTATE `23505` (duplicate), `23503` (still referenced), `42501` (permission denied), `22023` / `22P02` / `23514` / `23502` (invalid input), `P0001` (domain exception) and the common PostgREST codes to short user-facing copy, passes genuinely domain-authored `P0001` / `22023` messages through (trimmed, ≤300 chars, unless they look like a raw Postgres diagnostic), and otherwise returns the caller's `fallback`. Raw table names, constraint names, `public.*` identifiers and RLS policy text are never returned. The intentional messages listed in §7 are preserved because the actions map them first or because they are raised with `P0001` / `22023`.

### `src/modules/shared/pagination.ts` (internal helper, not a Server Action)

```ts
POSTGREST_PAGE_SIZE = 1000
ID_FILTER_CHUNK_SIZE = 100
fetchAllPages<T>(queryFactory: () => PageableQuery<T>, pageSize?: number): Promise<{ data: T[]; error: PostgrestError | null }>
chunkArray<T>(items: readonly T[], chunkSize?: number): T[][]   // throws unless chunkSize >= 1
```

PostgREST silently truncates a single response at 1,000 rows, so every aggregation read (packaging `on_hand`, PO line loading, factory/Main Office balances, open incoming POs, transfer history legs) pages with `.range(offset, offset + 999)` and a deterministic `.order()` tie-breaker until a short page is returned. Errors are propagated, never converted into fake zero stock.

Supabase also rejects request URLs longer than 16 KB, so every id list used in an `.in(...)` filter is split with `chunkArray(ids, 100)` (and any free-text id resolution is capped) before building the query. `grns.ts` wraps the pattern in `fetchAllPagesChunked()` and `fetchUpTo()` so a chunked filter still yields a correct, fully paged result.


### `src/modules/onboarding/bulk-import.ts`

```ts
initializeOpeningStock(input: InitializeOpeningStockInput): Promise<ActionResult<InitializeOpeningStockResult>>
importSuppliersBatch(input: BulkImportInput<SupplierImportRow>): Promise<ActionResult<BulkImportResult>>
importPackagingBatch(input: BulkImportInput<PackagingImportRow>): Promise<ActionResult<BulkImportResult>>
importProductsBatch(input: BulkImportInput<ProductImportRow>): Promise<ActionResult<BulkImportResult>>
importBuyersBatch(input: BulkImportInput<BuyerImportRow>): Promise<ActionResult<BulkImportResult>>
importOpeningStockBatch(input: BulkImportInput<OpeningStockImportRow>): Promise<ActionResult<BulkImportResult>>
listRecentBatches(filter?: RecentBatchesFilter): Promise<ActionResult<RecentBatchItem[]>>   // admin, editor
```

`InitializeOpeningStockInput` = `{ p_location_id: uuid; p_item_type: 'product'|'packaging'; p_item_id: uuid; p_quantity: int > 0; p_batch_number?: string|null; p_manufacture_date?: 'YYYY-MM-DD'|null; p_expiry_date?: 'YYYY-MM-DD'|null; p_batch_mrp?: number > 0|null; p_notes?: string|null (≤2000) }`.
`InitializeOpeningStockResult` = `{ stock_movement_id: string; batch_id: string | null }`.

`BulkImportInput<T>` = `{ rows: T[]; dryRun?: boolean }`.
`BulkImportResult` = `{ rows: Array<{ rowNumber: number; status: 'valid'|'duplicate'|'error'|'imported'; message: string }>; summary: { total: number; valid: number; duplicate: number; error: number; imported: number } }`.

`RecentBatchItem` = `{ stock_movement_id, location_id, location_name, item_type, item_id, item_code, item_name, unit_of_measure, batch_id, batch_number, mfg_date, expiry_date, batch_mrp, quantity, created_by, created_by_name, created_at }`.

`listRecentBatches()` reads the newest `stock_movements` rows with `movement_type = 'opening_balance'` (optional `location_id`, `limit` 1–200 default 20, newest first), then joins location, product `sku_code` / packaging `packaging_code`, item name, `unit_of_measure` and batch number/mfg/expiry/MRP. It returns `[]` when nothing has been initialized and is available to `admin` + `editor` (unlike the importers themselves, which stay admin-only).

Row shapes:
- `SupplierImportRow` = `{ name; supplier_type; gstin?; contact_name?; contact_email?; phone?; lead_time_days?; is_active? }`
- `PackagingImportRow` = `{ packaging_code; name; category; unit_of_measure?; reorder_point?; default_supplier_name?; is_active? }`
- `ProductImportRow` = `{ sku_code; name; product_type?; is_sold_separately?; kit_packing_mode?; default_mrp; reorder_point?; default_manufacturer_name?; rupyz_product_id?; is_active? }`
- `BuyerImportRow` = `{ rupyz_customer_id?; company_name; buyer_type; gstin?; base_discount_pct?; payment_terms?; area_beat?; city?; state?; contact_person?; phone?; email?; is_active? }`
- `OpeningStockImportRow` = `{ location_name; item_type; sku_code?; packaging_code?; quantity; batch_number?; manufacture_date?; expiry_date?; batch_mrp?; notes? }`

All importers are admin-only, write nothing in dry-run mode, trim strings/BOM while preserving EAN variant suffixes such as `8906127050060(1)`, resolve foreign keys by `default_supplier_name`, `default_manufacturer_name`, `location_name`, `sku_code` and `packaging_code`, skip duplicates per row (including duplicates earlier in the same uploaded array), and mark opening-stock RPC `23505` errors as `status: 'duplicate'`. Opening-stock validation also checks active products/materials, pack-on-order kits, expiry/MRP conflicts against existing and earlier-in-sheet batches, uses the `stock_movements` ledger (`movement_type = 'opening_balance'`) for duplicate detection instead of `on_hand > 0`, and inherits a known batch MRP when `batch_mrp` is omitted (including when `default_mrp = 0`).

Every PostgREST/RPC failure inside the importers (and `initializeOpeningStock`) is now funnelled through `toSafeActionError()`, so raw table/constraint/RLS strings never reach the UI while the intentional per-row validation and duplicate messages are preserved.

### `src/modules/procurement/` (Sprint 4)

Payload types live in `src/modules/procurement/types.ts` (import them from the frontend without pulling server code):

- `ActionResult<T>` — `{ data: T | null; error: string | null }`
- `PurchaseOrderListItem` — `id, po_number, po_type, status, supplier_id, supplier_name, delivery_location_id, delivery_location_name, order_date, expected_delivery_date, notes, subtotal_amount, tax_amount, round_off_amount, total_amount, item_count, ordered_qty_total, received_qty_total, approved_at, sent_at, created_at, updated_at`
- `PurchaseOrderLineItem` — `id, item_type, item_id, item_code, item_name, unit_of_measure, hsn_code, ordered_qty, received_qty, unit_price, gst_pct, line_subtotal, line_tax, line_total`
- `PurchaseOrderDetail` — `PurchaseOrderListItem & { created_by, created_by_name, approved_by, approved_by_name, cancelled_by, cancelled_at, cancellation_reason, items: PurchaseOrderLineItem[] }`
- `PurchaseOrderPrintData` — `{ id, po_number, po_type, status, order_date, expected_delivery_date, notes, supplier: { id, name, gstin, contact_name, contact_email, phone, lead_time_days }, delivery_location: { id, name, city, address }, items: PurchaseOrderPrintLine[], subtotal_amount, tax_amount, round_off_amount, total_amount, approved_by_name, approved_at, sent_at, generated_at }`
- `PurchaseOrderPrintLine` — `line_number, item_type, item_id, item_code, item_name, hsn_code, unit_of_measure, ordered_qty, unit_price, gst_pct, line_subtotal, line_tax, line_total`
- `PackagingTransferResult` — `{ transfer_id, out_movement_id, in_movement_id }`
- `FactoryPackagingBalanceGroup` — `{ location_id, location_name, supplier_id, supplier_name, items: FactoryPackagingBalanceItem[] }` (`supplier_*` are `null` for viewers)
- `FactoryPackagingBalanceItem` — `packaging_material_id, packaging_code, name, category, unit_of_measure, reorder_point, on_hand, reserved, available`
- `PackagingTransferHistoryItem` — `transfer_id, packaging_material_id, packaging_code, item_name, quantity, from_location_id, from_location_name, to_location_id, to_location_name, notes, transferred_by, transferred_by_name, created_at`
- `PackagingBalanceAtLocationItem` — `packaging_material_id, packaging_code, name, category, unit_of_measure, on_hand, reserved, available` (one location only; the transfer drawer's Main Office source hint)
- `FactoryPackagingSufficiency` — `{ supplier_id, supplier_name, factory_location_id, factory_location_name, lines: FactoryPackagingSufficiencyLine[], has_shortage }`
- `FactoryPackagingSufficiencyLine` — `packaging_material_id, packaging_code, name, required_qty, factory_available_qty, main_office_available_qty, shortage_qty, sufficient`
- `ReorderQueueItem` — `item_type, item_id, code, name, unit_of_measure, location_id, location_name, on_hand, reserved, available_qty, incoming_po_qty, reorder_point, suggested_order_qty, default_supplier_id, default_supplier_name, last_purchase_rate`
- `ReceivablePurchaseOrder` — `{ id, po_number, po_type, status, supplier_id, supplier_name, delivery_location_id, delivery_location_name, order_date, expected_delivery_date, notes, item_count, remaining_qty_total, items: ReceivablePurchaseOrderLine[] }`
- `ReceivablePurchaseOrderLine` — `purchase_order_item_id, item_type, item_id, item_code, item_name, unit_of_measure, ordered_qty, received_qty, remaining_qty, unit_price, requires_batch`
- `GrnPreviewResult` — `{ purchase_order_id, po_number, po_type, po_status, supplier_id, supplier_name, delivery_location_id, delivery_location_name, factory_location_id, factory_location_name, next_status, items: GrnProjectedStockDelta[], packaging_deductions: GrnPackagingDeductionPreview[], has_shortage }`
- `GrnProjectedStockDelta` — `purchase_order_item_id, item_type, item_id, item_code, item_name, destination_location_id, destination_location_name, current_on_hand, received_qty, projected_on_hand`
- `GrnPackagingDeductionPreview` — `packaging_material_id, packaging_code, name, unit_of_measure, current_available, used_qty, wastage_qty, total_deduction, projected_remaining, shortage_qty, sufficient`
- `GrnListItem` — `id, grn_number, purchase_order_id, po_number, po_type, supplier_id, supplier_name, delivery_location_id, delivery_location_name, received_date, supplier_invoice_number, notes, received_by, received_by_name, item_count, received_qty_total, damaged_qty_total, packaging_wastage_qty_total, batch_summary, created_at` — **0019:** `batch_summary` is `Array<{ batch_id, batch_number, expiry_date }>`, deduplicated per GRN and ordered `expiry_date asc, batch_number asc`, loaded from a single chunked `grn_items` + `batches` read (zero N+1)
- `GrnDetailLine` — `id, purchase_order_item_id, item_type, item_id, item_code, item_name, unit_of_measure, batch_id, batch_number, mfg_date, expiry_date, batch_mrp, ordered_qty, po_received_qty, received_qty, damaged_qty, packaging_wastage_qty, unit_cost, created_at`
- `GrnPackagingDeductionDetail` — `id, grn_id, factory_location_id, factory_location_name, packaging_material_id, packaging_code, name, unit_of_measure, used_qty, wastage_qty, total_deducted_qty, used_movement_id, wastage_movement_id, created_at`
- `GrnDetail` — `GrnListItem & { items: GrnDetailLine[]; packaging_deductions: GrnPackagingDeductionDetail[] }`
- `SubmitGrnResult` — `{ grn_id, grn_number, po_status, detail: GrnDetail | null, detail_error: string | null }` (the GRN is committed once the RPC returns; a failed detail read is reported in `detail_error`, never as a failed submission)

`src/modules/procurement/transfers.ts`

```ts
transferPackagingToFactory(input: PackagingTransferInput): Promise<ActionResult<PackagingTransferResult>>            // admin, editor
listFactoryPackagingBalances(filter?: FactoryPackagingBalancesFilter): Promise<ActionResult<FactoryPackagingBalanceGroup[]>> // admin, editor, viewer
listPackagingBalancesAtLocation(locationId: string): Promise<ActionResult<PackagingBalanceAtLocationItem[]>>           // admin, editor
listPackagingTransferHistory(filter?: PackagingTransferHistoryFilter): Promise<ActionResult<PackagingTransferHistoryItem[]>> // admin, editor
```

`listPackagingBalancesAtLocation()` validates the UUID (`"location_id: Must be a valid UUID"`), verifies the location exists (`"Storage location not found."`), returns every active packaging material (plus inactive ones that still hold a balance) with `on_hand / reserved / available` at **that** location, sums any balance rows defensively and pages the read through `fetchAllPages`. Errors propagate through `toSafeActionError()`.

`src/modules/procurement/purchase-orders.ts`

```ts
listPurchaseOrders(filter?: PurchaseOrderFilter): Promise<ActionResult<PurchaseOrderListItem[]>>       // admin, editor
getPurchaseOrderDetail(poId: string): Promise<ActionResult<PurchaseOrderDetail>>                       // admin, editor
getPurchaseOrderPrintData(poId: string): Promise<ActionResult<PurchaseOrderPrintData>>                 // admin, editor
createPurchaseOrder(input: CreatePurchaseOrderInput): Promise<ActionResult<PurchaseOrderDetail>>       // admin
updateDraftPurchaseOrder(poId: string, input: UpdateDraftPurchaseOrderInput): Promise<ActionResult<PurchaseOrderDetail>> // admin
replaceDraftPurchaseOrderItems(poId: string, items: PurchaseOrderItemInput[]): Promise<ActionResult<PurchaseOrderDetail>> // admin
approvePurchaseOrder(poId: string): Promise<ActionResult<PurchaseOrderDetail>>                         // admin — Gate 1
markPurchaseOrderSent(poId: string): Promise<ActionResult<PurchaseOrderDetail>>                        // admin
cancelPurchaseOrder(poId: string, reason: string): Promise<ActionResult<PurchaseOrderDetail>>          // admin
deleteDraftPurchaseOrder(poId: string): Promise<ActionResult<{ id: string }>>                          // admin
checkFactoryPackagingSufficiency(input: FactoryPackagingSufficiencyInput): Promise<ActionResult<FactoryPackagingSufficiency>> // admin, editor
```

`listPurchaseOrders()` now accepts `offset` (int ≥ 0, applied as `.range(offset, offset + limit - 1)`, default `limit = 100`) and `search` matches **supplier name** in addition to `po_number` and `notes` (supplier names are resolved with an `ilike` lookup, capped at 200 matches, then OR-ed into the PO filter).

`src/modules/procurement/reorder-queue.ts`

```ts
getReorderQueue(filter?: ReorderQueueFilter): Promise<ActionResult<ReorderQueueItem[]>>                // admin, editor
```

`last_purchase_rate` is the `unit_price` of the newest **non-cancelled** `purchase_order_items` row for that `(item_type, item_id)`, ordered by PO `order_date desc, created_at desc, id desc`; `null` when the item has never been ordered. It is display metadata only: `getReorderQueue()` applies the search filter, sort and display `limit` **first**, then resolves rates for just the returned rows (item ids chunked by 100, all chunks merged before the newest-PO comparison), and both reads page with `fetchAllPages`.

`src/modules/procurement/grns.ts` (Sprint 5)

```ts
listReceivablePurchaseOrders(filter?: PurchaseOrderFilter): Promise<ActionResult<ReceivablePurchaseOrder[]>>   // admin, editor
previewGrnImpact(input: GrnPreviewInput): Promise<ActionResult<GrnPreviewResult>>                               // admin, editor
submitGrn(input: SubmitGrnInput): Promise<ActionResult<SubmitGrnResult>>                                        // admin, editor — Gate 2
listGrns(filter?: GrnFilter): Promise<ActionResult<GrnListItem[]>>                                              // admin, editor
getGrnDetail(grnId: string): Promise<ActionResult<GrnDetail>>                                                   // admin, editor
```

- `listReceivablePurchaseOrders()` returns only `status in ('sent','partially_received')` POs, ordered newest first, with `remaining_qty = ordered_qty - received_qty` per line. Lines with `remaining_qty = 0` are dropped, and a PO with no remaining lines is omitted. `filter.status` is ignored. Lines whose product is a `combo_kit` in `pack_on_order` mode are excluded (they are assembled at dispatch, never purchased), so a PO with only such lines drops out of the list.
- `previewGrnImpact()` is a **read-only** preview: it never writes. It returns the destination stock delta per PO line (`current_on_hand` summed across every batch at the delivery location → `projected_on_hand`), the projected PO `next_status` (`closed` when every line reaches `ordered_qty`, else `partially_received` when any line has receipts, else the current status), and — for `finished_goods` POs — the per-material factory packaging preview (`used_qty = (received + damaged) * qty_per_unit`, `wastage_qty = packaging_wastage_qty * qty_per_unit`, `current_available`, `projected_remaining`, `shortage_qty`, `sufficient`). A structurally invalid line (not on the PO / duplicate / over-receive) returns an `error` string.
- `submitGrn()` validates with Zod, calls the `submit_grn` RPC and then reads the detail. Because the RPC commits the GRN, the action always returns `error: null` once the RPC succeeds: `{ grn_id, grn_number, po_status, detail, detail_error }`. A failed `getGrnDetail()` only populates `detail_error` — callers must **not** retry the submission (that would double-book stock).
- `listGrns()` supports `purchase_order_id`, `supplier_id`, `po_type`, `search` (matches `grn_number`, `supplier_invoice_number`, supplier name and PO `po_number`), `limit` (1–500, default 50) and `offset`. Ordering is `received_date desc, created_at desc, id asc`. `po_type` expands to PO ids that are chunked (100 per request) and merged, so deep pages stay correct without exceeding the request-URL cap; the supplier/PO id sets used by `search` are capped at 50 matches each. Every row also carries `batch_summary` (0019) resolved from one chunked `batches` read over the page's GRN lines.
- `getGrnDetail()` returns the header plus line items (SKU/code, name, batch number, mfg/expiry, MRP, `ordered_qty`, cumulative `po_received_qty`, this GRN's `received_qty / damaged_qty / packaging_wastage_qty`, `unit_cost`) and the immutable `packaging_deductions` snapshot.

`src/modules/procurement/schemas.ts` (Zod, all `.strict()` where applicable):

```ts
isValidCalendarDate(value: string): boolean                 // rejects 2025-02-30
isoDateSchema                                               // real calendar date, YYYY-MM-DD
optionalIsoDateSchema                                       // same, nullable + optional
hasAtMostTwoDecimals(value: number): boolean
moneySchema                                                 // 0 – 99,999,999.99, max 2 decimals
gstPctSchema                                                // 0 – 100, max 2 decimals
sanitizeSearch(value: string): string
purchaseOrderItemInputSchema                                // { item_id: uuid; ordered_qty: int > 0; unit_price: money; gst_pct?: 0–100 (default 18); hsn_code?: string|null (≤20) }
createPurchaseOrderSchema                                   // { po_type; supplier_id; delivery_location_id; order_date; expected_delivery_date?: date|null; notes?: string|null (≤2000); items: ≥1, unique item_id, expected_delivery_date >= order_date }
updateDraftPurchaseOrderSchema                              // partial: { order_date?; expected_delivery_date?; delivery_location_id?; notes? }
purchaseOrderFilterSchema                                   // { status?; po_type?; supplier_id?; delivery_location_id?; search? (≤200); limit?: 1–500; offset?: int ≥ 0 }
packagingTransferSchema                                     // { packaging_material_id; from_location_id; to_location_id; quantity: int > 0; notes? } — from ≠ to
packagingTransferHistoryFilterSchema                        // { packaging_material_id?; location_id?; limit? }
factoryPackagingBalancesFilterSchema                        // { supplier_id?; category?; search?; only_in_stock?; limit? }
factoryPackagingSufficiencyInputSchema                      // { supplier_id, items: [{ product_id, ordered_qty }] } | { purchase_order_id }
reorderQueueFilterSchema                                    // { item_type?; search?; limit? }
grnLineInputSchema                                          // { purchase_order_item_id: uuid; received_qty: int 0–1,000,000; damaged_qty?: int ≥0 (default 0); packaging_wastage_qty?: int ≥0 (default 0); batch_number?: string|null (≤120, "" → null); mfg_date?: date|null; expiry_date?: date|null; batch_mrp?: number 0–99,999,999.99|null (≤2dp) } — received + damaged > 0, expiry_date ≥ mfg_date
submitGrnInputSchema                                        // { purchase_order_id: uuid; received_date: date; supplier_invoice_number?: string|null (≤120); notes?: string|null (≤2000); items: ≥1 unique purchase_order_item_id }
grnPreviewInputSchema                                       // { purchase_order_id: uuid; items?: [{ purchase_order_item_id: uuid; received_qty: int ≥0; damaged_qty?: int ≥0 (default 0); packaging_wastage_qty?: int ≥0 (default 0) }] } — items default to []
grnFilterSchema                                             // { purchase_order_id?; supplier_id?; po_type?; search? (≤200); limit?; offset? }
packagingBalancesAtLocationFilterSchema                     // { location_id: uuid }
recentBatchesFilterSchema                                   // { location_id?: uuid; limit?: int 1–200 }
formatZodError(error: ZodError): string
```

Types exported by the schemas file: `PurchaseOrderItemInput`, `PurchaseOrderItemsInput`, `CreatePurchaseOrderInput`, `UpdateDraftPurchaseOrderInput`, `PurchaseOrderFilter`, `PackagingTransferInput`, `PackagingTransferHistoryFilter`, `FactoryPackagingBalancesFilter`, `FactoryPackagingSufficiencyInput`, `ReorderQueueFilter`, `GrnLineInput`, `SubmitGrnInput`, `GrnPreviewInput`, `GrnFilter`, `PackagingBalancesAtLocationFilter`, `RecentBatchesFilter`.

Behaviour notes:

- `purchase_orders` / `purchase_order_items` are **admin-write, editor-read, viewer-none**. Every write action also pre-checks the role and returns `"Admin access required."` or `"Admin or editor access required."`.
- `getPurchaseOrderPrintData()` returns pure data — PO PDF rendering happens **client-side only** (no PDF library on the Worker).
- `getReorderQueue()` starts from active products / packaging materials with `reorder_point > 0`, counts only **Main Office-delivered** POs in `approved`, `sent` or `partially_received` towards `incoming_po_qty = sum(max(0, ordered_qty - received_qty))` (factory-delivered packaging POs never relieve a Main Office shortage), ignores drafts/cancelled, and returns `suggested_order_qty = max(0, reorder_point - (available_qty + incoming_po_qty))`. All aggregation reads page past the PostgREST 1,000-row cap.
- `checkFactoryPackagingSufficiency()` expands each product through `product_packaging_links`, sums shared materials across the whole PO, compares against the manufacturer's factory `available` (`on_hand - reserved`), also reports Main Office availability, and sets `shortage_qty = max(0, required_qty - factory_available_qty)`.

### `src/modules/inventory/` (Sprint 6)

Payload types live in `src/modules/inventory/types.ts` (import them from the frontend without pulling server code):

- `ActionResult<T>` — `{ data: T | null; error: string | null }`
- `ExpiryStatus` — `'expired' | 'expiring_soon' | 'healthy'`; `ExpiryWindow` — `'all' | 'expiring_60d' | 'expired'`
- `InventoryLocationScope` — `'main_office' | 'distributor' | 'all'`; `PackagingLocationScope` — `'all' | 'main_office' | 'manufacturer'`
- `FinishedGoodsInventoryItem` — `product_id, sku_code, name, product_type, is_active, batch_id, batch_number, mfg_date, expiry_date, batch_mrp, location_id, location_name, location_type, days_to_expiry, expiry_status, on_hand, reserved, available, reorder_point, sku_total_available, low_stock`
- `PackagingInventoryItem` — `packaging_material_id, packaging_code, name, category, unit_of_measure, location_id, location_name, location_type, supplier_id, supplier_name, reorder_point, on_hand, reserved, available, low_stock` (`supplier_*` are `null` for viewers)
- `DistributorInventoryItem` — `location_id, location_name, buyer_id, buyer_name, product_id, sku_code, name, batch_id, batch_number, mfg_date, expiry_date, batch_mrp, days_to_expiry, expiry_status, on_hand, reserved, available, sku_total_available` (`buyer_*` are `null` for viewers)
- `StockMovementListItem` — `id, item_type, item_id, item_code, item_name, unit_of_measure, batch_id, batch_number, expiry_date, location_id, location_name, movement_type, quantity_change, reference_id, notes, created_by, created_by_name, created_at`
- `DistributorTransferResult` — `{ transfer_id, out_movement_id, in_movement_id }`
- `DistributorTransferHistoryItem` — `transfer_id, product_id, sku_code, item_name, batch_id, batch_number, expiry_date, quantity, from_location_id, from_location_name, to_location_id, to_location_name, notes, transferred_by, transferred_by_name, created_at`
- `KitBatchAllocationPreview` — `batch_id, batch_number, mfg_date, expiry_date, available, suggested_qty`
- `KitComponentPreview` — `component_product_id, sku_code, name, qty_per_kit, required_qty, available_qty, batches: KitBatchAllocationPreview[], can_allocate`
- `KitPackagingPreview` — `packaging_material_id, packaging_code, name, unit_of_measure, qty_per_unit, required_qty, available_qty, sufficient`
- `KitAssemblyPreview` — `kit_product_id, sku_code, kit_name, product_type, kit_packing_mode, quantity, location_id, location_name, components, packaging, projected_earliest_expiry, can_assemble`
- `KitAssemblyConsumptionItem` — `id, item_type, item_id, item_code, item_name, unit_of_measure, batch_id, batch_number, expiry_date, quantity_consumed, stock_movement_id`
- `KitAssemblyListItem` — `id, assembly_number, kit_product_id, sku_code, kit_name, kit_batch_id, batch_number, mfg_date, expiry_date, location_id, location_name, quantity_assembled, notes, assembled_by, assembled_by_name, created_at, consumptions`
- `AssemblePrepackedKitsResult` — `{ kit_assembly_id, assembly_number, kit_batch_id, expiry_date, kit_in_movement_id, detail: KitAssemblyListItem | null, detail_error: string | null }` (the kit is committed once the RPC returns; a failed detail read is reported in `detail_error`, never as a failed assembly)
- `StockAdjustmentListItem` — `id, adjustment_number, location_id, location_name, item_type, item_id, item_code, item_name, unit_of_measure, batch_id, batch_number, expiry_date, reason_code, quantity, quantity_change, stock_movement_id, external_reference, notes, adjusted_by, adjusted_by_name, created_at`
- `AdjustStockManuallyResult` — `{ adjustment_id, adjustment_number, quantity_change, stock_movement_id, detail: StockAdjustmentListItem | null, detail_error: string | null }`

`src/modules/inventory/balances.ts` (powers every `/inventory` segmented tab)

```ts
listFinishedGoodsInventory(filter?: FinishedGoodsInventoryFilter): Promise<ActionResult<FinishedGoodsInventoryItem[]>> // admin, editor, viewer
listPackagingInventory(filter?: PackagingInventoryFilter): Promise<ActionResult<PackagingInventoryItem[]>>             // admin, editor, viewer
listDistributorInventory(filter?: DistributorInventoryFilter): Promise<ActionResult<DistributorInventoryItem[]>>     // admin, editor, viewer
listStockMovements(filter?: StockMovementFilter): Promise<ActionResult<StockMovementListItem[]>>                        // admin, editor
```

- `listFinishedGoodsInventory()` returns batch-wise product balances across Main Office (`main_office`) and distributor consignments (`distributor`) — never manufacturer factories. Filters: `location_id`, `location_type` (`'main_office' | 'distributor' | 'all'`), `product_type`, `expiry_window` (`'all' | 'expiring_60d' | 'expired'`), **`product_id`, `batch_id`, `positive_only`** (0019), `only_in_stock` (default `true`), `low_stock_only`, `search` (SKU / name / batch number), `limit` (1–500, default 100) and `offset`. `product_id` / `batch_id` are applied as `.eq(...)` filters on `stock_balances` **before** any row window is built, so a FEFO drawer can never miss a row behind a cap; `positive_only: true` is treated exactly like `only_in_stock: true`. `sku_total_available` sums every batch of that product at that location **before** batch-level filters, and `low_stock = reorder_point > 0 && sku_total_available <= reorder_point`. Rows are sorted by location → product name → expiry → batch.
- `listPackagingInventory()` returns packaging balances at Main Office and manufacturer factories (`location_type`: `'all' | 'main_office' | 'manufacturer'`) with the same live-balance maths. `supplier_id` / `supplier_name` come from `packaging_materials.default_supplier_id` and are `null` for viewers (suppliers are admin/editor-readable only). Filters: `location_type`, `location_id`, `category`, `only_in_stock`, `low_stock_only`, `search`, `limit`, `offset`.
- `listDistributorInventory()` groups finished goods by distributor consignment location and resolves `buyer_id` / `buyer_name` from `buyers.linked_location_id` for admin/editor only. Viewers receive `null` buyer fields, and a `buyer_id` filter returns `[]` for viewers. Filters: `location_id`, `buyer_id`, `expiry_window`, `only_in_stock` (default `true`), `search`, `limit`, `offset`.
- `listStockMovements()` is the paginated Stock Movement Ledger (admin/editor only; viewers are rejected with `"Admin or editor access required."`). Filters: `location_id`, `item_type`, `item_id`, `movement_type`, `date_from` / `date_to` (inclusive calendar days, UTC), `search` (item code/name, batch number, notes), `limit` (1–500, default 100), `offset`. Ordering is `created_at desc, id desc`; the rows are joined with location, item code/name, batch and actor name.
- Every aggregation read pages with `fetchAllPages`, and every `.in(...)` id list is chunked with `chunkArray(ids, 100)`.
- `days_to_expiry` is whole UTC days from today; `expiry_status` is `'expired'` (`< 0`), `'expiring_soon'` (`0–60`) or `'healthy'`.

`src/modules/inventory/transfers.ts`

```ts
transferDistributorStock(input: DistributorTransferInput): Promise<ActionResult<DistributorTransferResult>>                  // admin, editor
listDistributorTransferHistory(filter?: DistributorTransferHistoryFilter): Promise<ActionResult<DistributorTransferHistoryItem[]>> // admin, editor
```

`transferDistributorStock()` calls `transfer_distributor_stock()` and returns the shared `transfer_id` plus both movement ids. `listDistributorTransferHistory()` selects the matching `reference_id`s **before** applying `.limit()` (so a location filter can never split a pair), then fetches both `transfer_out` / `transfer_in` legs for exactly those references (chunked, paged) and joins the product, batch, locations and actor. Filters: `product_id`, `location_id`, `limit` (1–500, default 50).

`src/modules/inventory/kit-assembly.ts`

```ts
getKitAssemblyPreview(kitProductId: string, quantity: number): Promise<ActionResult<KitAssemblyPreview>>   // admin, editor
assemblePrepackedKits(input: AssemblePrepackedKitsInput): Promise<ActionResult<AssemblePrepackedKitsResult>> // admin, editor
listKitAssemblies(filter?: KitAssemblyFilter): Promise<ActionResult<KitAssemblyListItem[]>>                // admin, editor
```

- `getKitAssemblyPreview()` is **read-only**. It resolves the active Main Office, the kit's `kit_components`, every non-expired component batch held there ordered FEFO (`expiry_date asc`), a greedy suggested allocation per component, `projected_earliest_expiry` (earliest expiry among suggested batches), and the kit's outer packaging (`product_packaging_links`) vs Main Office availability. `can_assemble` is `true` only when every component is fully allocatable and every packaging line is sufficient.
- `assemblePrepackedKits()` validates with Zod, calls `assemble_prepacked_kits()` and then reads the detail. Because the RPC commits the assembly, the action always returns `error: null` once the RPC succeeds: `{ kit_assembly_id, assembly_number, kit_batch_id, expiry_date, kit_in_movement_id, detail, detail_error }`. A failed detail read only populates `detail_error` — callers must **not** retry (that would assemble a second kit).
- `listKitAssemblies()` is the paginated assembly history (`kit_product_id`, `location_id`, `search` matching assembly number / kit SKU / kit name, `limit` 1–500 default 50, `offset`) with every consumed component batch and packaging line. Ordering is `created_at desc, id desc`.

`src/modules/inventory/adjustments.ts` (Manual Safety Gate #3)

```ts
adjustStockManually(input: AdjustStockManuallyInput): Promise<ActionResult<AdjustStockManuallyResult>> // admin, editor
listStockAdjustments(filter?: StockAdjustmentFilter): Promise<ActionResult<StockAdjustmentListItem[]>> // admin, editor
```

`adjustStockManually()` calls `adjust_stock_manually()` and then reads the detail; like kit assembly it returns `error: null` once the RPC commits and reports a failed detail read through `detail_error`. `listStockAdjustments()` is the paginated Gate 3 adjustment / RTO inspection log (`location_id`, `reason_code`, `item_type`, **`product_id`, `batch_id`** (0019), `search` matching adjustment number / external reference / notes / item code or name, `limit` 1–500 default 50, `offset`), ordered `created_at desc, id desc`. `product_id` narrows with `.eq("item_type", "product").eq("item_id", product_id)` and `batch_id` with `.eq("batch_id", batch_id)`, both **before** `.range(start, end)`.

`src/modules/inventory/schemas.ts` (Zod, all `.strict()` where applicable):

```ts
isValidCalendarDate(value: string): boolean                 // rejects 2025-02-30
isoDateSchema                                               // real calendar date, YYYY-MM-DD
optionalIsoDateSchema                                       // same, nullable + optional
hasAtMostTwoDecimals(value: number): boolean
moneySchema                                                 // finite, 0 – 99,999,999.99, max 2 decimals
positiveMoneySchema                                         // finite, 0.01 – 99,999,999.99, max 2 decimals
sanitizeSearch(value: string): string
inventoryLocationScopeSchema                                // 'main_office' | 'distributor' | 'all'
packagingLocationScopeSchema                                // 'all' | 'main_office' | 'manufacturer'
expiryWindowSchema                                          // 'all' | 'expiring_60d' | 'expired'
finishedGoodsInventoryFilterSchema                          // { location_id?; location_type?; product_type?; expiry_window?; product_id?; batch_id?; only_in_stock?; positive_only?; low_stock_only?; search? (≤200); limit?; offset? }
packagingInventoryFilterSchema                              // { location_type?; location_id?; category?; only_in_stock?; low_stock_only?; search?; limit?; offset? }
distributorInventoryFilterSchema                            // { location_id?; buyer_id?; expiry_window?; only_in_stock?; search?; limit?; offset? }
stockMovementFilterSchema                                   // { location_id?; item_type?; item_id?; movement_type?; date_from?; date_to?; search?; limit?; offset? }
distributorTransferSchema                                   // { product_id; batch_id; from_location_id; to_location_id; quantity: int > 0; notes? } — from ≠ to
distributorTransferHistoryFilterSchema                      // { product_id?; location_id?; limit? }
kitAssemblyPreviewInputSchema                               // { kit_product_id; quantity: int > 0 }
kitComponentBatchInputSchema                                // { component_product_id; batch_id; quantity: int > 0 }
assemblePrepackedKitsSchema                                 // { kit_product_id; location_id; quantity: int > 0; kit_batch_number: 1–120; mfg_date: date; batch_mrp?: finite 2-dp > 0 | null; component_batches: ≥1 unique (component, batch); notes? }
kitAssemblyFilterSchema                                     // { kit_product_id?; location_id?; search?; limit?; offset? }
adjustStockManuallySchema                                   // { location_id; item_type; item_id; batch_id?: uuid|null; reason_code: StockAdjustmentReason; quantity: int > 0; notes: 1–2000 (trimmed); external_reference?: string ≤120 | null } — product needs a batch, packaging forbids one, RTO reasons are product-only
stockAdjustmentFilterSchema                                 // { location_id?; reason_code?; item_type?; product_id?; batch_id?; search?; limit?; offset? }
formatZodError(error: ZodError): string
```

Types exported by the schemas file: `FinishedGoodsInventoryFilter`, `PackagingInventoryFilter`, `DistributorInventoryFilter`, `StockMovementFilter`, `DistributorTransferInput`, `DistributorTransferHistoryFilter`, `KitAssemblyPreviewInput`, `KitComponentBatchInput`, `AssemblePrepackedKitsInput`, `KitAssemblyFilter`, `AdjustStockManuallyInput`, `StockAdjustmentFilter`.

`src/modules/inventory/auth.ts` (internal guard, not a Server Action)

```ts
InventoryClient = SupabaseClient<Database>
INVENTORY_READ_ROLES  = ['admin', 'editor', 'viewer']
INVENTORY_WRITE_ROLES = ['admin', 'editor']
requireInventoryRole(client: InventoryClient, allowed: readonly UserRole[]): Promise<{ role: UserRole; error: null } | { role: null; error: string }>
```

### Behaviour notes (Sprint 6)

- `kit_assemblies` / `kit_assembly_consumptions` / `stock_adjustments` are **admin/editor read, viewer none**, and there is no direct `INSERT` / `UPDATE` / `DELETE` grant for any API role: every write goes through the RPCs. `viewer` still reads `stock_balances`, `batches`, `storage_locations`, `products` and `packaging_materials`.
- `transfer_distributor_stock()` is the only way to move a product batch to a distributor consignment. It rejects a pack-on-order kit, an expired batch, insufficient stock, a non-`main_office` source and a non-`distributor` destination.
- `assemble_prepacked_kits()` deducts every allocated component batch (`adjustment`) and the kit's outer packaging (`packaging_used`) from the Main Office, credits the assembled kit batch (`stock_in`), and creates the kit batch with the **earliest** consumed component expiry. The allocation must sum to exactly `qty_per_kit * quantity` for every component; shortages roll the whole assembly back.
- `adjust_stock_manually()` posts `damage` / `wastage` / `adjustment` movements for real stock changes. `marketplace_rto_damaged` is a **zero-delta** audit row (`quantity_change = 0`, `stock_movement_id = NULL`) because dispatch already deducted the goods — never restock or deduct it a second time.
- Catalog deletes are blocked (`23503`) once a product or packaging material is referenced by `stock_adjustments` or `kit_assembly_consumptions`, so a zero-movement RTO audit row can never be orphaned.

### `src/modules/orders/` (Sprint 7)

Payload types live in `src/modules/orders/types.ts` (import them from the frontend without pulling server code):

- `ActionResult<T>` — `{ data: T | null; error: string | null }`
- `ImportableOrderChannel` — `'rupyz' | 'shopify' | 'amazon' | 'flipkart'`
- `OrderListItem` — `id, order_number, channel, external_order_id, external_shipment_id, buyer_id, buyer_name, buyer_type, fulfilled_from_location_id, location_name, order_date, status, buyer_discount_pct, customer_name, shipping_city, awb_number, notes, gross_amount, discount_amount, net_amount, item_count, billed_quantity_total, free_quantity_total, total_quantity, created_by, created_by_name, dispatched_at, cancelled_at, created_at, updated_at` (**0019:** `billed_quantity_total` / `free_quantity_total` expose the billed-vs-free split alongside `total_quantity`)
- `OrderBuyerSummary` — `id, company_name, buyer_type, base_discount_pct, payment_terms, gstin, city, state, contact_person, phone, email, linked_location_id`
- `OrderLocationSummary` — `id, name, location_type`
- `OrderDetailLine` — `id, product_id, sku_code, product_name, product_type, kit_packing_mode, applied_offer_id, applied_offer_title, billed_quantity, free_quantity, total_quantity, unit_mrp, base_discount_pct, extra_discount_pct, final_discount_pct, line_gross, line_discount, line_net, created_at`
- `OrderDispatchAllocationItem` — `id, order_item_id, item_type, item_id, item_code, item_name, batch_id, batch_number, expiry_date, batch_mrp, quantity_dispatched, stock_movement_id, created_at`
- `OrderDetail` — `OrderListItem & { buyer, location, dispatched_by, dispatched_by_name, cancelled_by, cancelled_by_name, cancellation_reason, lines, dispatch_allocations }`
- `OrderFilter` — `{ channel?, status?, buyer_id?, fulfilled_from_location_id?, date_from?, date_to?, search?, limit?, offset? }`
- `OrderPricingLineInput` — `{ product_id, billed_quantity, free_quantity?, unit_mrp?, applied_offer_id?, extra_discount_pct?, final_discount_pct? }`
- `PreviewOrderPricingInput` — `{ buyer_id, order_date?, items: OrderPricingLineInput[] }`
- `OrderEligibleOffer` — `id, title, offer_type, applicable_product_id, applicable_buyer_type, buy_quantity, get_free_quantity, extra_discount_pct, valid_from, valid_to`
- `OrderPricingLinePreview` — `product_id, sku_code, product_name, product_type, is_sold_separately, billed_quantity, free_quantity, total_quantity, unit_mrp, applied_offer_id, applied_offer_title, base_discount_pct, extra_discount_pct, final_discount_pct, line_gross, line_discount, line_net, eligible_offers`
- `OrderPricingPreview` — `{ buyer_id, buyer_name, buyer_type, base_discount_pct, order_date, lines, totals: { billed_quantity, free_quantity, gross_amount, discount_amount, net_amount } }`
- `CreateOrderInput` — `{ channel, buyer_id, fulfilled_from_location_id, order_date?, external_order_id?, external_shipment_id?, customer_name?, shipping_city?, awb_number?, notes?, items }`
- `CreateOrderResult` — `{ order_id, order_number, detail, detail_error }` (the order is committed once the RPC returns; a failed detail read only populates `detail_error`)
- `OrderFefoBatchAllocation` — `product_id, sku_code, product_name, batch_id, batch_number, expiry_date, batch_mrp, available_qty, quantity` (**0019:** `available_qty` is the stock on that batch *before* the FEFO pick)
- `OrderFefoSuggestionLine` — `order_item_id, product_id, sku_code, product_name, product_type, kit_packing_mode, billed_quantity, free_quantity, total_quantity, unit_mrp, product_allocations, shortage_qty, can_fulfil`
- `OrderFefoPackagingRequirement` — `order_item_id, product_id, packaging_material_id, packaging_code, name, required_qty, available_qty, shortage_qty, sufficient`
- `OrderFefoSuggestion` — `{ order_id, order_number, fulfilled_from_location_id, can_dispatch, lines, packaging_requirements }`
- `DispatchOrderBatchInput` — `{ order_item_id, product_id, batch_id, quantity }`
- `DispatchOrderInput` — `{ order_id, allocations?, awb_number?, notes? }`
- `DispatchOrderResult` — `{ order_id, order_number, dispatched_at, detail, detail_error }`
- `ChannelSkuMappingListItem` — `id, channel, external_sku, external_listing_id, product_id, sku_code, product_name, product_type, is_sold_separately, pack_multiplier, is_active, created_at, updated_at`
- `ChannelSkuMappingFilter` — `{ channel?, product_id?, is_active?, search?, limit?, offset? }`
- `CreateChannelSkuMappingInput` / `UpdateChannelSkuMappingInput`
- `HouseD2cBuyer` — `{ channel, buyer_id, company_name, buyer_type, payment_terms, is_active }`
- `ChannelOrderImportRow` — `{ external_order_id, external_shipment_id?, external_sku?, external_listing_id?, rupyz_customer_id?, buyer_name?, quantity, unit_mrp?, customer_name?, shipping_city?, awb_number?, order_date?, notes? }`
- `ChannelOrderImportStatus` — `'valid' | 'duplicate' | 'unmapped_sku' | 'unmapped_buyer' | 'error' | 'imported'`
- `ChannelOrderImportOrderResult` — `{ external_order_id, status, message, order_id, order_number, line_count }`
- `ChannelOrderImportUnmappedSku` — `{ channel, external_sku, external_listing_id }`
- `ChannelOrderImportResult` — `{ orders, summary: { total_orders, valid, duplicate, unmapped_sku, unmapped_buyer, error, imported }, unmapped_skus }`
- `ImportChannelOrdersInput` — `{ channel, rows, dryRun? }`

`src/modules/orders/orders.ts`

```ts
listOrders(filter?: OrderFilter): Promise<ActionResult<OrderListItem[]>>                 // admin, editor
getOrderDetail(orderId: string): Promise<ActionResult<OrderDetail>>                     // admin, editor
previewOrderPricing(input: PreviewOrderPricingInput): Promise<ActionResult<OrderPricingPreview>> // admin, editor
createOrder(input: CreateOrderInput): Promise<ActionResult<CreateOrderResult>>          // admin, editor
cancelOrder(orderId: string, reason: string): Promise<ActionResult<OrderDetail>>       // admin, editor
```

- `listOrders()` filters by `channel`, `status`, `buyer_id`, `fulfilled_from_location_id`, `date_from`, `date_to` (exclusive next-UTC-day upper bound), `search` (matches `order_number`, `external_order_id`, `external_shipment_id`, `customer_name`, `awb_number` and buyer `company_name`), `limit` (1–500, default 50) and `offset`. Ordering is `order_date desc, created_at desc, id desc`. Buyer/name searches resolve **all** matching buyer ids with `fetchAllPages` (never a 50-id `SEARCH_ID_LIMIT` truncation), chunk id filters with `chunkArray(ids, 100)` and merge bounded branches before paging. `item_count`, `billed_quantity_total`, `free_quantity_total` and `total_quantity` are aggregated from `order_items` with paged reads (0019).
- `getOrderDetail()` returns the header, buyer & location metadata, lines (with SKU, name, product type, kit packing mode and applied offer title) and the immutable dispatch allocation snapshot joined with product/packaging codes and batch details. Its `OrderListItem` fields carry the same billed/free/`total_quantity` split, computed from the lines.
- `previewOrderPricing()` is **read-only**. It returns the buyer's `base_discount_pct`, every active eligible offer per line on `order_date`, auto-calculated `free_quantity` from the best applicable `buy_x_get_y` offer, `extra_discount_pct` from the best applicable `extra_discount` offer, `final_discount_pct`, per-line gross/discount/net and header totals. An explicit `applied_offer_id` must be active, in-window and compatible with the product + buyer type. **0019:** every line and header total is computed with exact scaled `BigInt` decimal arithmetic (half away from zero, 2dp) instead of JS floats, so the preview matches the PostgreSQL `order_items` generated columns to the exact paisa (`₹0.00` drift) for values such as `4.26 × 3`. Totals are accumulated in integer hundredths and only converted back at the end.
- `createOrder()` calls `create_order_with_items()` and then reads the detail. Because the order is committed once the RPC returns, it always returns `error: null` with `{ order_id, order_number, detail, detail_error }`; callers must **not** retry when `detail` is `null`. Omitted `free_quantity` / `extra_discount_pct` are sent as `null` so the RPC derives the applied offer's benefit exactly like `previewOrderPricing()`; an explicit `0` is still an intentional override.
- `cancelOrder()` calls `cancel_order()` and returns the updated `OrderDetail`.

`src/modules/orders/dispatch.ts`

```ts
getOrderFefoSuggestions(orderId: string): Promise<ActionResult<OrderFefoSuggestion>>  // admin, editor
dispatchOrder(input: DispatchOrderInput): Promise<ActionResult<DispatchOrderResult>>  // admin, editor
```

- `getOrderFefoSuggestions()` calls `get_fefo_suggested_batches()` and returns the typed preview. `can_dispatch: false` means the RPC would raise an `Insufficient stock` error.
- `dispatchOrder()` calls `dispatch_order()` (auto-FEFO when `allocations` is omitted; validated manual batch allocations otherwise) and returns `{ order_id, order_number, dispatched_at, detail, detail_error }` with `error: null` once committed. A failed detail read is reported through `detail_error` only — never retry.

`src/modules/orders/channel-mappings.ts`

```ts
listChannelSkuMappings(filter?: ChannelSkuMappingFilter): Promise<ActionResult<ChannelSkuMappingListItem[]>> // admin, editor
createChannelSkuMapping(input: CreateChannelSkuMappingInput): Promise<ActionResult<ChannelSkuMappingListItem>> // admin, editor
updateChannelSkuMapping(id: string, input: UpdateChannelSkuMappingInput): Promise<ActionResult<ChannelSkuMappingListItem>> // admin, editor
toggleChannelSkuMappingActive(id: string, isActive: boolean): Promise<ActionResult<ChannelSkuMappingListItem>> // admin, editor
```

`search` matches `external_sku`, `external_listing_id` and the mapped product's `sku_code` / `name` (case-insensitive; `(`, `)`, `_`, `,`, `%` are preserved as literal characters by `buildPostgrestIlikeOr()`). Product name search resolves all product ids and merges bounded branches, then pages.

`src/modules/orders/channel-import.ts`

```ts
listHouseD2cBuyers(): Promise<ActionResult<HouseD2cBuyer[]>>                                  // admin, editor
importChannelOrdersBatch(input: ImportChannelOrdersInput): Promise<ActionResult<ChannelOrderImportResult>> // admin, editor
```

- `listHouseD2cBuyers()` returns the three house accounts keyed by their **stable `house_channel` binding** (0017): `shopify` → `Shopify Website (D2C)`, `amazon` → `Amazon India (Marketplace)`, `flipkart` → `Flipkart (Marketplace)` (`buyer_id: null` when missing/inactive). Never indexed by the non-unique `company_name`.
- `importChannelOrdersBatch()` accepts browser-parsed CSV/TSV/XLSX rows (max 1,000 per call) and groups them by trimmed/lower-cased `external_order_id`. Marketplace channels auto-bind their house D2C buyer via `house_channel`; `rupyz` resolves `rupyz_customer_id` first, then a case-insensitive `buyer_name` match among **active** buyers. A name that matches more than one active buyer is flagged `unmapped_buyer` with `Multiple active buyers match "<name>"; supply a Rupyz customer ID` instead of guessing.
- Product resolution checks active `channel_sku_mappings` by `(channel, external_sku)` then `(channel, external_listing_id)`, then falls back to **exact-case** `products.sku_code` (case-sensitive: `Tea-1` and `TEA-1` are distinct), then **exact-case** `products.rupyz_product_id` for `rupyz`, where `is_active = true` and `is_sold_separately = true`. `billed_quantity = quantity * pack_multiplier`; when `pack_multiplier > 1`, a supplied `unit_mrp` is the **pack** price and is divided by the multiplier before it is stored as the per-base-unit MRP. Unresolved items flag the order as `unmapped_sku` and are returned deduplicated in `unmapped_skus`.
- Existing orders on `(channel, external_order_id)` are checked in dynamically sized `or=(...)` groups whose **URL-encoded** clause body stays ≤6,000 characters (so a 200-character external order id can never overflow Supabase's 16 KB GET limit) and reported as `duplicate` without writing in `dryRun: true`. On `dryRun: false`, each valid order goes through `create_order_with_items()`; a `23505` race is caught and reported as `duplicate`. Also available to editors.

`src/modules/orders/schemas.ts` (Zod, `.strict()` where applicable):

```ts
isValidCalendarDate(value: string): boolean                 // rejects 2025-02-30
isoDateSchema                                               // real calendar date, YYYY-MM-DD
optionalIsoDateSchema                                       // same, nullable + optional
hasAtMostTwoDecimals(value: number): boolean
moneySchema                                                 // finite, 0 – 99,999,999.99, max 2 decimals
discountPctSchema                                           // finite 0 – 100, max 2 decimals
buildPostgrestIlikeOr(columns, rawTerm): string             // literal ILIKE, preserves ( ) _ , %
sanitizeSearch(value: string): string
orderFilterSchema                                           // { channel?; status?; buyer_id?; fulfilled_from_location_id?; date_from?; date_to?; search?; limit?; offset? }
orderPricingLineSchema                                      // { product_id; billed_quantity int > 0; free_quantity? int ≥0|null; unit_mrp? money|null; applied_offer_id? uuid|null; extra_discount_pct?; final_discount_pct? }
previewOrderPricingSchema                                   // { buyer_id; order_date?; items ≥1 }
createOrderSchema                                           // { channel; buyer_id; fulfilled_from_location_id; order_date?; external_*?; customer_name?; shipping_city?; awb_number?; notes?; items ≥1 } — marketplace requires external_order_id
cancelOrderSchema                                           // { order_id; reason 1–2000 (trimmed) }
orderIdSchema                                               // { order_id: uuid }
dispatchOrderBatchSchema                                    // { order_item_id; product_id; batch_id; quantity int > 0 }
dispatchOrderSchema                                         // { order_id; allocations? ≥1 unique (item, product, batch); awb_number?; notes? }
importableOrderChannelSchema                                // 'rupyz' | 'shopify' | 'amazon' | 'flipkart'
channelSkuMappingFilterSchema                               // { channel?; product_id?; is_active?; search?; limit?; offset? }
createChannelSkuMappingSchema                               // { channel (rupyz/shopify/amazon/flipkart); external_sku 1–120; external_listing_id?; product_id; pack_multiplier? int > 0; is_active? }
updateChannelSkuMappingSchema                               // partial
channelOrderImportRowSchema                                 // { external_order_id 1–200; external_sku?/external_listing_id? (one required); quantity int > 0; unit_mrp?; ... }
importChannelOrdersSchema                                   // { channel; rows 1–1000; dryRun? }
formatZodError(error: ZodError): string
```

Types exported by the schemas file: `OrderFilter`, `ChannelSkuMappingFilter`, `OrderPricingLine`, `PreviewOrderPricingInput`, `CreateOrderInput`, `CancelOrderInput`, `DispatchOrderBatch`, `DispatchOrderInput`, `CreateChannelSkuMappingInput`, `UpdateChannelSkuMappingInput`, `ChannelOrderImportRow`, `ImportChannelOrdersInput`.

`src/modules/orders/auth.ts` (internal guard, not a Server Action)

```ts
OrdersClient = SupabaseClient<Database>
ORDER_STAFF_ROLES = ['admin', 'editor']
requireOrdersRole(client: OrdersClient): Promise<{ role: UserRole; error: null } | { role: null; error: string }>
```

### Behaviour notes (Sprint 7)

- `orders`, `order_items` and `order_dispatch_allocations` are **admin/editor read**, **viewer none**, and reject direct `INSERT` / `UPDATE` / `DELETE` for every API role (`42501`). Every write goes through the RPCs.
- `channel_sku_mappings` is admin/editor CRUD; viewers see 0 rows and cannot write.
- The three house D2C buyers are provisioned idempotently by migration 0015 and bound to their stable `house_channel` by 0017. They always have `base_discount_pct = 0` and `next_reorder_due_date = null`, and their channel binding can never be deleted, changed or cleared.
- B2B channels (`in_house`, `rupyz`, `distributor_direct`) re-price every non-pack-on-order line at dispatch from the **actual batches** consumed: `unit_mrp = round(sum(qty * batch_mrp) / sum(qty), 2)`. Marketplace channels and `pack_on_order` kits keep the booked `unit_mrp`.
- `distributor_direct` orders must be fulfilled from the buyer's own consignment location; `in_house` / `rupyz` / marketplace orders must be fulfilled from an active Main Office. Marketplace orders require a D2C buyer and a non-empty `external_order_id`.
- `get_fefo_suggested_batches()` tracks remaining availability across **all** lines, so a shared SKU, a shared pack-on-order component or shared packaging never double-counts the same batch. `dispatch_order()` advisory-locks every touched `(item_id, location)` slot in deterministic `(item_type, item_id)` order before reading balances.

### `src/modules/distributors/` (Sprint 8)

Payload types live in `src/modules/distributors/types.ts` (import them from the frontend without pulling server code):

- `ActionResult<T>` — `{ data: T | null; error: string | null }`
- `DistributorClaimStatusFilter` — `'all' | 'pending' | 'settled'`
- `DistributorClaimLineItem` — `id, order_id, order_number, order_date, dispatched_at, sku_code, product_name, billed_quantity, unit_mrp, line_gross, base_discount_pct, final_discount_pct, variance_pct, base_discount_amount, actual_discount_amount, rupee_variance, status, settlement_id, settlement_number, payment_reference, settled_at`
- `DistributorSettlementSummary` — `settlement_id, settlement_number, claim_count, net_variance_amount, payment_reference, settled_at`
- `DistributorMonthlyStatus` — `'pending' | 'settled' | 'partial'`
- `DistributorMonthlyClaimGroup` — `buyer_id, company_name, gstin, city, base_discount_pct, pending_count, settled_count, pending_variance, settled_variance, net_variance, status, settlements, items`
- `MonthlyDistributorClaimsSummary` — `distributor_count, total_pending_claims, total_settled_claims, pending_net_variance, settled_net_variance, overall_net_variance`
- `MonthlyDistributorClaimsResult` — `{ claim_month (YYYY-MM), summary, distributors }`
- `DistributorSettlementListItem` — `id, settlement_number, buyer_id, company_name, gstin, claim_month, claim_count, net_variance_amount, payment_reference, notes, settled_by, settled_by_name, settled_at, created_at`
- `DistributorSettlementResult` — `{ settlement_id, settlement_number, settled_claim_count, net_variance_amount, settled_at }`
- `B2bReorderBuyerType` — `'distributor' | 'wholesale_retailer' | 'salon'`
- `B2bReorderBucket` — `'overdue' | 'due_soon' | 'on_track' | 'never_ordered'`
- `B2bReorderTrackerBuyer` — `buyer_id, company_name, buyer_type, area_beat, city, state, contact_person, phone, base_discount_pct, last_order_date, next_reorder_due_date, days_since_last_order, days_until_due, bucket, last_order_id, last_order_number, last_order_net_amount`
- `B2bReorderTrackerCounts` — `{ overdue, due_soon, on_track, never_ordered, total }`
- `B2bReorderTrackerResult` — `{ as_of_date, counts, buyers }`

`src/modules/distributors/claims.ts`

```ts
getMonthlyDistributorClaims(filter?: MonthlyClaimsFilter): Promise<ActionResult<MonthlyDistributorClaimsResult>> // admin, editor
listDistributorSettlements(filter?: SettlementsFilter): Promise<ActionResult<DistributorSettlementListItem[]>>  // admin, editor
settleDistributorClaim(input: SettleDistributorClaimInput): Promise<ActionResult<DistributorSettlementResult>> // admin only
```

- `getMonthlyDistributorClaims()` normalizes `claim_month` (`YYYY-MM` or `YYYY-MM-01` → `YYYY-MM-01`, defaulting to the **current IST** month), reads every claim row for the month with `fetchAllPages` (joined with buyer, order, order line + product and settlement) and filters by `buyer_id`, `status` and `search` (buyer company name / GSTIN / city, order number, SKU, product name). Rows are grouped per distributor with `pending_count`, `settled_count`, pending/settled/net variance, a `pending | settled | partial` status, the distinct settlement headers and the line items. Each `settlements[]` entry carries the **stored** `distributor_claim_settlements.claim_count` / `net_variance_amount` (never recomputed from the filtered claim rows), while the per-distributor and global pending/settled totals stay scoped to the filtered claims. The global summary aggregates counts and signed variances for the whole month. Because `search` / `status` narrow the response, a filtered read is **display-only** — fetch an unfiltered `{ claim_month, buyer_id }` read to confirm the exact pending count and net variance before settling. `viewer` is rejected.
- `listDistributorSettlements()` is the paginated audit log (`buyer_id`, `claim_month`, `limit` default 50, `offset`), newest month first, joined with the buyer name/GSTIN and the settling user's `full_name`.
- `settleDistributorClaim()` calls `settle_distributor_claim()` and returns `{ settlement_id, settlement_number, settled_claim_count, net_variance_amount, settled_at }` with `error: null` once committed. It is **admin-only** (editors/viewers get `Admin access required.`); never retry after a transport error — reload the month first.

`src/modules/distributors/reorder-tracker.ts`

```ts
getB2bReorderTracker(filter?: B2bReorderTrackerFilter): Promise<ActionResult<B2bReorderTrackerResult>> // admin, editor
```

- `getB2bReorderTracker()` queries **only** active B2B buyers (`buyer_type in ('distributor','wholesale_retailer','salon')` **and** `house_channel is null`), so no D2C / marketplace house account can ever leak into the tracker. It computes `as_of_date` from the current **IST** calendar date and, per buyer: `days_since_last_order` (`null` when never ordered), `days_until_due` (`next_reorder_due_date`, falling back to `last_order_date + 30`; negative when overdue) and the bucket — `never_ordered`, `overdue` (`days_since_last_order > 30` or `days_until_due < 0`), `due_soon` (`23–30` days or `0–7` days until due) or `on_track`. Each buyer is enriched with their latest dispatched order (`last_order_id`, `last_order_number`, `last_order_net_amount`) via chunked `orders` reads. Buyers are sorted by urgency (most overdue first → soonest due → on track → never ordered) and then paged by `limit` (default 100) / `offset`. `counts` covers every buyer matching the buyer-type / area / search filters before the bucket filter is applied.

`src/modules/distributors/schemas.ts` (Zod):

```ts
currentIstDate(): string                                    // YYYY-MM-DD in Asia/Kolkata
currentIstMonthStart(): string                              // YYYY-MM-01 in Asia/Kolkata
monthKey(date: string): string                              // YYYY-MM-DD -> YYYY-MM
addCalendarDays(date: string, days: number): string
diffCalendarDays(from: string, to: string): number
claimMonthSchema                                            // YYYY-MM | YYYY-MM-01 -> YYYY-MM-01
claimStatusFilterSchema                                     // 'all' | 'pending' | 'settled'
monthlyClaimsFilterSchema                                   // { claim_month?; buyer_id?; status?; search? }
settlementsFilterSchema                                     // { buyer_id?; claim_month?; limit?; offset? }
settleDistributorClaimSchema                                // { buyer_id; claim_month; payment_reference 1–160; notes? } (.strict())
b2bReorderBuyerTypeSchema                                   // 'distributor' | 'wholesale_retailer' | 'salon'
b2bReorderBucketSchema                                      // 'overdue' | 'due_soon' | 'on_track' | 'never_ordered'
b2bReorderTrackerFilterSchema                               // { buyer_type?; bucket?; area_beat?; search?; limit?; offset? }
formatZodError(error: ZodError): string
```

Types exported by the schemas file: `ClaimMonthInput`, `MonthlyClaimsFilter`, `SettlementsFilter`, `SettleDistributorClaimInput`, `B2bReorderTrackerFilter`.

`src/modules/distributors/auth.ts` (internal guard, not a Server Action)

```ts
DistributorsClient = SupabaseClient<Database>
DISTRIBUTOR_READ_ROLES = ['admin', 'editor']
DISTRIBUTOR_SETTLEMENT_ROLES = ['admin']
requireDistributorsRole(client: DistributorsClient, allowedRoles: readonly UserRole[]): Promise<{ role: UserRole; error: null } | { role: null; error: string }>
```

### Behaviour notes (Sprint 8)

- `distributor_claims` and `distributor_claim_settlements` are **admin/editor read**, **viewer none**, with `TRUNCATE` / `INSERT` / `UPDATE` / `DELETE` revoked from `public`, `anon` and `authenticated`: every write is RPC-only (claims from `dispatch_order()`, settlements from `settle_distributor_claim()`).
- The claim hook runs inside `dispatch_order()` **only when the buyer is a `distributor`**. `wholesale_retailer`, `salon` and every `d2c` account (including all three marketplace house accounts) create **zero** claims.
- `claim_month` is `date_trunc('month', <IST dispatch date>)`, i.e. the same date used for `buyers.last_order_date`. Claims are computed **after** the B2B weighted-MRP re-pricing and the header totals update, so the stored `unit_mrp` / `line_gross` always match `order_items`.
- Claim variance is priced against the distributor's **current `buyers.base_discount_pct` at dispatch**, not the `order_items.base_discount_pct` captured at booking: `base_discount_amount = round(billed_quantity * unit_mrp * buyers.base_discount_pct / 100, 2)`, `variance_pct = final_discount_pct - buyers.base_discount_pct`, and `base_discount_pct` snapshots the dispatch-time value.
- Opposing variances are intentionally preserved as two separate claim rows; the settlement nets them (`net_variance_amount = 0.00` is a valid outcome).
- `settle_distributor_claim()` normalizes the month, locks the distributor `FOR SHARE` and every pending claim in `id` order `FOR UPDATE`, records the append-only settlement header and stamps the claims in one transaction. A second call for the same month raises `No pending distributor claims found for this distributor and month` (`22023`).

### `src/modules/dashboard/` (Sprint 9)

Payload types live in `src/modules/dashboard/types.ts` (import them from the frontend without pulling server code):

- `ActionResult<T>` — `{ data: T | null; error: string | null }`
- `DashboardExpiryBucket` — `'expired' | 'expiring_60d' | 'expiring_90d'`
- `DashboardExpiringBatch` — `batch_id, batch_number, product_id, sku_code, product_name, location_id, location_name, location_type, expiry_date, days_to_expiry, expiry_bucket, available`
- `DashboardInventoryKpis` — `low_stock_products_count, low_stock_packaging_count, out_of_stock_products_count, expiring_60d_count, expiring_90d_count, expired_in_stock_count, expiring_batches[]`
- `DashboardProcurementKpis` — `draft_pos_count, open_pos_count, receivable_pos_count, open_po_value`
- `DashboardChannelBreakdown` — `channel, order_count, net_revenue`
- `DashboardDailyTrendPoint` — `date, dispatched_orders, net_revenue, b2b_revenue, marketplace_revenue`
- `DashboardOrderKpis` — `pending_dispatch_count, dispatched_today_count, dispatched_period_count, dispatched_period_net_revenue, dispatched_period_units, by_channel[], daily_trend[]`
- `DashboardB2bAndClaimsKpis` — `b2b_overdue_count, b2b_due_soon_count, current_claim_month (YYYY-MM), pending_claims_count, pending_claims_net_variance, all_open_claims_count, all_open_claims_net_variance`
- `DashboardSummary` — `{ as_of_date, trend_days, role, inventory, procurement: …|null, orders: …|null, b2b_and_claims: …|null }`

`src/modules/dashboard/summary.ts`

```ts
getDashboardSummary(filter?: DashboardSummaryFilter): Promise<ActionResult<DashboardSummary>> // admin, editor, viewer
```

- One RPC call (`get_dashboard_summary({ p_days })`) returns the whole payload snapshot-consistently. `as_of_date`, `trend_days` and `role` echo what the database used.
- `inventory` is returned to **admin, editor and viewer** and never contains a supplier or buyer name — it is safe to render for a viewer.
- `procurement`, `orders` and `b2b_and_claims` are JSON **`null`** for `viewer` (never an empty object). Treat `null` as "not permitted", not as "no data".
- The RPC authorises the session itself: an inactive/missing staff profile raises `42501` (`"You do not have permission to perform this action."` after `toSafeActionError()`); `p_days` outside `1–365` raises `22023`.
- `low_stock_products_count` / `low_stock_packaging_count` use the same Main Office + released-PO incoming rule as `getReorderQueue()` and exclude pack-on-order kits. `out_of_stock_products_count` uses `available <= 0` (a missing balance counts as 0). Expiry counts are product batches with `available > 0` at active locations.
- `dispatched_today_count` / the trend series use the **IST** dispatch date; `daily_trend` is a continuous `generate_series` of exactly `p_days` rows (`date` ascending) so quiet days emit `0` rather than disappearing. `b2b_revenue` = `in_house + rupyz + distributor_direct`; `marketplace_revenue` = `shopify + amazon + flipkart`.
- B2B counts use the Sprint 8 buckets over **active** `distributor` / `wholesale_retailer` / `salon` buyers with `house_channel is null` and a non-null `last_order_date`, so house D2C accounts can never leak in. `pending_claims_*` is the current IST month; `all_open_claims_*` spans every month so earlier unsettled months stay visible.

`src/modules/dashboard/schemas.ts` (Zod):

```ts
dashboardSummaryFilterSchema   // { trend_days?: int 1–365, default 30 }
formatZodError(error: ZodError): string
```

Types exported by the schemas file: `DashboardSummaryFilter` (input, `trend_days` optional), `DashboardSummaryFilterParsed`.

### `src/modules/search/` (Sprint 9)

Payload types live in `src/modules/search/types.ts`:

- `ActionResult<T>` — `{ data: T | null; error: string | null }`
- `GlobalSearchGroupKey` — `'products' | 'packaging' | 'locations' | 'suppliers' | 'buyers' | 'purchase_orders' | 'orders' | 'grns'`
- `GlobalSearchResultItem` — `id, title, subtitle, badge, is_active, href` (`badge` is the enum value to render as a pill; `href` is a ready-to-navigate path)
- `GlobalSearchGroups` — one `GlobalSearchResultItem[]` per group key
- `GlobalSearchResult` — `{ query, role: UserRole | null, groups, total_count }`
- `emptyGlobalSearchGroups()` / `emptyGlobalSearchResult(query?)` — fresh zero-hit shapes

`src/modules/search/global-search.ts`

```ts
globalSearch(input: GlobalSearchInput): Promise<ActionResult<GlobalSearchResult>> // admin, editor, viewer
```

- Matching is a **literal case-insensitive substring** (`strpos(lower(col), lower(term)) > 0`) inside `global_search()`. There are no `LIKE`/`ILIKE` wildcards anywhere, so `(`, `)`, `*`, `%`, `_` and `,` match themselves — `8906127050060(1)` always finds the exact SKU.
- **Empty / whitespace-only query:** returns `error: null` with `{ query: "", role: null, groups: {} (all empty), total_count: 0 }` and performs **no** database round trip. Any other invalid input (blank after trim is handled above; `>120` chars or `limit_per_group` outside `1–20`) returns a Zod message via `formatZodError()`.
- `limit_per_group` defaults to 5 and caps each group independently; `total_count` is the sum of the eight group lengths.
- **Viewer:** `products`, `packaging` and `locations` are searched; `suppliers`, `buyers`, `purchase_orders`, `orders` and `grns` are always `[]`, even when matching rows exist.
- Each group is ordered deterministically: exact code/number match first, then active rows, then alphabetical (PO/order/GRN groups use newest first) with `id asc` as the final tie-breaker.
- Suppliers match `name`, `gstin` and **`contact_name`** (the real `suppliers` column — there is no `contact_person` on that table). Buyers match `company_name`, `gstin`, `contact_person`, `phone` and `city`. PO/order/GRN links already carry the term (`/buying?view=orders&q=…`, `/orders?q=…`, `/buying?view=grns&gq=…`).

`src/modules/search/schemas.ts` (Zod):

```ts
globalSearchInputSchema   // { query: trimmed string 1–120; limit_per_group?: int 1–20, default 5 }
formatZodError(error: ZodError): string
```

Types exported by the schemas file: `GlobalSearchInput` (input, `limit_per_group` optional), `GlobalSearchParsedInput`.

### Behaviour notes (Sprint 9 — Alpha v1 frontend requests resolved)

Four outstanding frontend requests plus the FEFO preview are resolved without breaking any existing shape:

1. **`OrderListItem` billed/free split** — `billed_quantity_total` and `free_quantity_total` are new sibling fields of `item_count` and `total_quantity` (which is still `billed + free`). No existing consumer changes.
2. **Exact decimal preview rounding** — `previewOrderPricing()` now uses scaled `BigInt` hundredths with half-away-from-zero rounding, matching PostgreSQL `round(numeric, 2)`. `line_gross`, `line_discount`, `line_net` and the header totals match the stored `order_items` generated columns to the exact paisa.
3. **Pre-cap inventory & adjustment filters** — `listFinishedGoodsInventory({ product_id, batch_id, positive_only })` and `listStockAdjustments({ product_id, batch_id })` filter in SQL before any page window, so a drawer can load "this product / this batch" history completely.
4. **`GrnListItem.batch_summary`** — deduplicated, expiry-ordered `{ batch_id, batch_number, expiry_date }` per GRN for the GRN History table, resolved in one chunked read (no N+1).
5. **`OrderFefoBatchAllocation.available_qty`** — the FEFO preview now returns each allocated batch's pre-deduction availability, so `FefoDispatchDrawer` no longer needs a capped 500-row `stock_balances` lookup.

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
| `transfer_packaging_to_factory` | `(p_packaging_material_id uuid, p_from_location_id uuid, p_to_location_id uuid, p_quantity int, p_notes text?)` → table `(transfer_id, out_movement_id, in_movement_id)` | `admin`, `editor` | Atomic Main Office → factory packaging transfer. Advisory-locks both `(item, location)` slots in deterministic UUID order, then posts `transfer_out` (`-quantity`) and `transfer_in` (`+quantity`) through `_exec_stock_movement_returning_id` — both legs share one `transfer_id`. Rejects `viewer` with `42501`, zero/negative quantity, identical locations, inactive material/locations, a non-`main_office` source and a non-`manufacturer` destination (`22023`), and insufficient stock (`P0001`). |
| `create_purchase_order_with_items` | `(p_po_type po_type, p_supplier_id uuid, p_delivery_location_id uuid, p_order_date date, p_expected_delivery_date date, p_notes text, p_items jsonb)` → table `(purchase_order_id, po_number)` | `admin` | Validates a non-empty JSON array with unique `item_id`s, positive integer `ordered_qty`, `unit_price` ≥ 0 with ≤2 decimals and `gst_pct` 0–100 (default 18), then inserts the draft header plus every line atomically. `item_type` is derived from `po_type`. |
| `replace_purchase_order_items` | `(p_po_id uuid, p_items jsonb)` → table `(subtotal_amount, tax_amount, round_off_amount, total_amount)` | `admin` | Locks the PO `for update`, requires `status = 'draft'`, replaces every line atomically and returns the recomputed totals. |
| `approve_purchase_order` | `(p_po_id uuid)` → `purchase_orders` | `admin` | **Manual Safety Gate #1.** Locks the PO, requires `draft` + ≥1 line, re-verifies supplier and delivery location are active, then sets `status = 'approved'`, `approved_by = auth.uid()`, `approved_at = now()`. |
| `mark_purchase_order_sent` | `(p_po_id uuid)` → `purchase_orders` | `admin` | Locks the PO, requires `approved`, sets `status = 'sent'` and `sent_at = now()`. |
| `cancel_purchase_order` | `(p_po_id uuid, p_reason text)` → `purchase_orders` | `admin` | Locks the PO, requires a non-empty trimmed reason and `status in ('draft','approved','sent')` with **zero** received quantity across all lines, then stamps `cancelled_by` / `cancelled_at` / `cancellation_reason`. |
| `generate_grn_number` | `()` → `text` | internal only (`REVOKE ALL` from `public`, `anon`) | Produces `GRN-YYYY-NNNN` from `public.grn_number_seq`, padded to at least 4 digits and never truncated. Only `submit_grn()` (and the `goods_receipt_notes.grn_number` default) calls it. |
| `submit_grn` | `(p_purchase_order_id uuid, p_received_date date, p_supplier_invoice_number text?, p_notes text?, p_items jsonb?)` → table `(grn_id, grn_number, po_status)` | `admin`, `editor` | **Manual Safety Gate #2.** One atomic transaction: authorise → lock the PO `for update` → require `sent` / `partially_received` → validate the receipt date, delivery location and (for finished goods) the manufacturer's active factory → validate every JSON line (belongs to the PO, non-negative integers, `received + damaged > 0`, no over-receive, product batch number/mfg/expiry/MRP — the MRP must match `^[0-9]+(\.[0-9]{1,2})?$` so `NaN` / `Infinity` / negatives / scientific notation are rejected — and no batch fields or wastage on packaging) → aggregate the packaging BOM and `pg_advisory_xact_lock` every `hashtext('stock:' <material> ':' <factory>)` slot in material-id order → insert the GRN header → upsert/lock each `(product, batch)` and insert `grn_items` → post `stock_in` for `received_qty` to the delivery location and bump `purchase_order_items.received_qty` inside the transaction-local `anita.grn_write_context = 'submit_grn'` window (the trigger re-checks that it equals the GRN ledger sum, then the flag is cleared) → deduct `(received + damaged) * qty_per_unit` as `packaging_used` and `packaging_wastage_qty * qty_per_unit` as `wastage` from the factory, snapshotting `grn_packaging_deductions` → advance the PO to `partially_received` / `closed`. A shortage of any factory material raises `'Insufficient factory packaging: <code> (<name>) requires <n> but only <available> available at the factory'` (`P0001`) and rolls the whole GRN back. |
| `transfer_distributor_stock` | `(p_product_id uuid, p_batch_id uuid, p_from_location_id uuid, p_to_location_id uuid, p_quantity int, p_notes text?)` → table `(transfer_id, out_movement_id, in_movement_id)` | `admin`, `editor` | Atomic Main Office → distributor consignment **batch** transfer. Validates a positive quantity, different locations, an active non-pack-on-order product, a batch that belongs to that product and is not expired, an active `main_office` source and an active `distributor` destination (`22023`). Advisory-locks both `(product, batch, location)` slots in deterministic UUID order, then posts `transfer_out` (`-quantity`) and `transfer_in` (`+quantity`) through `_exec_stock_movement_returning_id` — both legs share one `transfer_id`. Rejects `viewer` with `42501` and insufficient stock with `P0001`. |
| `assemble_prepacked_kits` | `(p_kit_product_id uuid, p_location_id uuid, p_quantity int, p_kit_batch_number text, p_mfg_date date?, p_batch_mrp text?, p_component_batches jsonb?, p_notes text?)` → table `(kit_assembly_id, assembly_number, kit_batch_id, expiry_date, kit_in_movement_id)` | `admin`, `editor` | One atomic transaction: authorise → require a positive quantity, a non-empty ≤120-char batch number, a manufacture date and an active `main_office` location → require an active `combo_kit` in `pre_packed` mode → resolve the MRP (`^[0-9]+(\.[0-9]{1,2})?$`, positive, finite; omitted → `default_mrp`) → load/lock every `kit_components` product → validate the JSON allocations (unique `(component, batch)` pairs, positive integers, component belongs to the kit, batch belongs to the component and is not expired / not before `p_mfg_date`, and per-component `sum(allocated) = qty_per_kit * p_quantity`) → compute the **earliest** consumed expiry → load/lock the kit's `product_packaging_links` materials and compute `qty_per_unit * p_quantity` → `ON CONFLICT DO NOTHING` + `FOR SHARE` upsert/lookup of the kit batch (rejecting a conflicting mfg/expiry/MRP) → `pg_advisory_xact_lock` every touched slot in sorted key order → post `adjustment` (`-alloc`) for components, `packaging_used` (`-required`) for kit packaging and `stock_in` (`+quantity`) for the kit batch, all referenced by one `kit_assembly_id` → insert the immutable `kit_assemblies` header and `kit_assembly_consumptions` lines. Any shortage rolls the whole assembly back. Rejects `viewer` with `42501`. |
| `adjust_stock_manually` | `(p_location_id uuid, p_item_type item_type, p_item_id uuid, p_batch_id uuid, p_reason_code stock_adjustment_reason, p_quantity int, p_notes text, p_external_reference text?)` → table `(adjustment_id, adjustment_number, quantity_change, stock_movement_id)` | `admin`, `editor` | **Manual Safety Gate #3.** Requires a positive quantity and a trimmed inspection note (`22023`), an active location and an existing item (`FOR KEY SHARE`); rejects pack-on-order kits. Products need a batch that belongs to them; packaging forbids a batch. Marketplace RTO reasons require `main_office` + finished goods, and an expired return cannot be restocked (`'Expired returns cannot be restocked; record as marketplace_rto_damaged instead'`). Maps `marketplace_rto_restock` / `physical_count_surplus` → `adjustment` (`+quantity`), `damaged_scrap` → `damage` (`-quantity`), `expired_write_off` → `wastage` (`-quantity`), `physical_count_shortage` → `adjustment` (`-quantity`), and `marketplace_rto_damaged` → **zero delta, no movement** (audit only). Advisory-locks the stock slot for real deltas, posts the ledger row and inserts the immutable `stock_adjustments` record in one transaction. Rejects `viewer` with `42501`. |
| `generate_kit_assembly_number` | `()` → `text` | internal only (`REVOKE ALL` from `public`, `anon`) | Produces `KIT-YYYY-NNNN` from `public.kit_assembly_number_seq`, padded to at least 4 digits and never truncated. |
| `generate_stock_adjustment_number` | `()` → `text` | internal only (`REVOKE ALL` from `public`, `anon`) | Produces `ADJ-YYYY-NNNN` from `public.stock_adjustment_number_seq`, padded to at least 4 digits and never truncated. |
| `generate_order_number` | `()` → `text` | internal only (`REVOKE ALL` from `public`, `anon`) | Produces `ORD-YYYY-NNNN` from `public.order_number_seq`, padded to at least 4 digits and never truncated. Only the `orders.order_number` default calls it. |
| `_allocate_fefo_product` | `(p_product_id uuid, p_location_id uuid, p_required int, p_remaining jsonb)` → `jsonb` | internal only (`REVOKE ALL` from `public`, `anon`, `authenticated`) | Private FEFO picker used by the preview + dispatch RPCs. Walks non-expired batches (`expiry_date asc, batch_id asc`), honours a shared running `remaining` map and returns `{ remaining, allocations, shortage }`; every allocation object includes `batch_id`, `batch_number`, `expiry_date`, `batch_mrp`, `available_qty` (pre-deduction availability, added in 0019) and `quantity`. |
| `_allocate_fefo_packaging` | `(p_packaging_material_id uuid, p_location_id uuid, p_required int, p_remaining jsonb)` → `jsonb` | internal only (`REVOKE ALL` from `public`, `anon`, `authenticated`) | Private pack-on-order packaging picker. Returns `{ remaining, quantity, shortage, available }` against the shared running map. |
| `create_order_with_items` | `(p_channel order_channel, p_buyer_id uuid, p_fulfilled_from_location_id uuid, p_order_date date default current_date, p_external_order_id text?, p_external_shipment_id text?, p_customer_name text?, p_shipping_city text?, p_awb_number text?, p_notes text?, p_items jsonb default '[]')` → table `(order_id, order_number)` | `admin`, `editor` | Validates channel ↔ buyer/location compatibility, a non-empty item array, active/sellable products, positive integer quantities, finite 2-dp `unit_mrp` (rejecting `NaN` / `Infinity` / `-Infinity`), optional active/in-window offers and finite 0–100 discounts (`final_discount_pct` defaults to `least(100, buyer.base_discount_pct + extra_discount_pct)`), then inserts the header + lines atomically and persists header totals from the generated line columns. **0018:** when a line carries `applied_offer_id` and omits / nulls `free_quantity`, a `buy_x_get_y` offer books `(billed / buy_quantity) * get_free_quantity` (integer division, matching `Math.floor(billed / buy) * free`), otherwise `0`; when it omits / nulls `extra_discount_pct`, an `extra_discount` offer books the offer percentage, otherwise `0`. An explicitly supplied `0` is always preserved as an override. |
| `cancel_order` | `(p_order_id uuid, p_reason text)` → `orders` | `admin`, `editor` | Locks the order `FOR UPDATE`, requires `status = 'pending'` and a non-empty trimmed reason, then stamps `cancelled_by` / `cancelled_at` / `cancellation_reason`. Dispatched and cancelled orders cannot be cancelled. |
| `get_fefo_suggested_batches` | `(p_order_id uuid)` → `jsonb` | `admin`, `editor` (viewer `42501`) | Read-only FEFO preview for a pending order. Returns `{ order_id, order_number, fulfilled_from_location_id, can_dispatch, lines, packaging_requirements }`. For `pack_on_order` kits it expands `kit_components` (`qty_per_kit * total_quantity`) and `product_packaging_links` (`qty_per_unit * total_quantity`); every line shares one running availability map so nothing is double-counted. Every `product_allocations[]` entry carries `available_qty` — the stock on that batch **before** the pick (0019). Missing order → `23503`, non-pending → `22023`. |
| `dispatch_order` | `(p_order_id uuid, p_allocations jsonb default null, p_awb_number text?, p_notes text?)` → table `(order_id, order_number, dispatched_at)` | `admin`, `editor` | One atomic transaction: lock the order `FOR UPDATE` and require `pending`; verify an active dispatch location; lock the buyer `FOR UPDATE`; snapshot every order line (locking products **`FOR SHARE`** and storing each line's `product_type` / `is_pack_on_order` in a local JSONB snapshot), pack-on-order component and packaging slot; `pg_advisory_xact_lock(hashtext('stock:<item_id>:<location_id>'))` every distinct slot in deterministic `(item_type, item_id)` order; resolve auto-FEFO or validated manual allocations (unique item/product/batch, positive integers, batch belongs to product and is not expired, standard line sums equal `total_quantity`, every pack-on-order component sums to `qty_per_kit * total_quantity` and no stray products); **auto-FEFO only:** lock every distinct selected batch `FOR SHARE` in `id asc` order, revalidate `batch.product_id` and `expiry_date >= current_date` (`'Selected batch % expired before dispatch; retry dispatch'`, `22023`) and rebuild the allocations with the **locked** `batch_mrp`; post `dispatch` / `packaging_used` movements and insert the immutable `order_dispatch_allocations` snapshot; re-price B2B non-pack-on-order lines from the locked batch MRP using the same line snapshot; recompute header totals; **distributor buyers only:** insert a `pending` `distributor_claims` row per non-zero-variance line for the IST dispatch month, priced against the distributor's **current `buyers.base_discount_pct` at dispatch** (not the booked `order_items.base_discount_pct`); set `dispatched_by/at` (+ optional AWB/notes); update buyer reorder tracking (`d2c` → `next_reorder_due_date = null`, B2B → `+30` days). A shortage raises `P0001` and rolls everything back. |
| `generate_claim_settlement_number` | `()` → `text` | internal only (`REVOKE ALL` from `public`, `anon`, `authenticated`) | Produces `CLM-YYYY-NNNN` from `public.claim_settlement_number_seq`, padded to at least 4 digits and never truncated. Only the `distributor_claim_settlements.settlement_number` default calls it; API roles cannot mint a number directly, and `settle_distributor_claim()` still evaluates the default because it is `SECURITY DEFINER`. |
| `settle_distributor_claim` | `(p_buyer_id uuid, p_claim_month date, p_payment_reference text, p_notes text default null)` → table `(settlement_id, settlement_number, settled_claim_count, net_variance_amount, settled_at)` | `admin` only (`editor` / `viewer` / inactive → `42501`) | Locks the buyer `FOR SHARE` and requires `buyer_type = 'distributor'` (`22023`); requires a non-null month and a trimmed, non-empty `payment_reference` ≤160 characters (`22023`); normalizes the month with `date_trunc('month', …)`; locks every `(buyer_id, claim_month, status = 'pending')` claim in `id` order `FOR UPDATE`; raises `No pending distributor claims found for this distributor and month` (`22023`) when none match; inserts the append-only settlement header (`CLM-YYYY-NNNN`, `claim_count`, signed `net_variance_amount`) and stamps every locked claim `settled` with the settlement id, actor, `settled_at`, trimmed payment reference and optional notes. |
| `get_dashboard_summary` | `(p_days integer default 30)` → `jsonb` | `admin`, `editor`, `viewer` (inventory only); inactive/anon → `42501` | **0019.** One read-only `SECURITY DEFINER` document, `SET search_path = public, pg_temp`, `REVOKE ALL` from `public`/`anon`, `GRANT EXECUTE` to `authenticated`. Anchors on the **IST** calendar date, then returns `{ as_of_date, trend_days, role, inventory, procurement, orders, b2b_and_claims }`. `inventory` (all three roles) contains low-stock product/packaging counts (Main Office availability + released-PO incoming, reorder point > 0, pack-on-order kits excluded), out-of-stock products, 60d/90d/expired in-stock batch counts and up to 20 soonest-expiring batches with `days_to_expiry` + `expiry_bucket`. `procurement`, `orders` and `b2b_and_claims` are JSON **`null`** for viewers; for staff they cover draft/open/receivable POs + open PO value, pending/today/period dispatches + period revenue/units + channel split + a continuous `daily_trend` of exactly `p_days` rows, the Sprint 8 B2B overdue/due-soon buckets (house D2C excluded) and the current-month plus all-open distributor claim totals. `p_days` outside `1–365` → `22023`. |
| `global_search` | `(p_query text, p_limit_per_group integer default 5)` → `jsonb` | `admin`, `editor`, `viewer` (products/packaging/locations only); inactive/anon → `42501` | **0019.** Read-only `SECURITY DEFINER`, `REVOKE ALL` from `public`/`anon`, `GRANT EXECUTE` to `authenticated`. Trims and strips ASCII control characters (POSIX `[[:cntrl:]]`), requires `1–120` characters and `p_limit_per_group` `1–20` (both `22023`). Matches with a literal case-insensitive `strpos(lower(col), lower(term)) > 0` — no wildcard or escaping, so real SKUs such as `8906127050060(1)` match exactly. Returns `{ query, role, groups: { products, packaging, locations, suppliers, buyers, purchase_orders, orders, grns }, total_count }`, each group capped at `p_limit_per_group` and ordered exact-match → active → alphabetical/newest → `id asc`. Viewers always receive `[]` for the five staff-only groups. |

Triggers enforcing invariants: `on_auth_user_created`, `suppliers_sync_manufacturer_location`, `stock_movements_append_only`, `grn_records_append_only` (`goods_receipt_notes`, `grn_items`, `grn_packaging_deductions`), `inventory_audit_records_append_only` (`kit_assemblies`, `kit_assembly_consumptions`, `stock_adjustments`), `order_dispatch_allocations_append_only`, `distributor_claim_settlements_append_only`, `distributor_claims_prevent_delete`, `distributor_claims_guard_update`, `buyers_protect_house_channel`, `products_validate`, `kit_components_validate`, `users_protect_last_admin`, `products_prevent_delete_with_stock`, `packaging_materials_prevent_delete_with_stock`, `products_prevent_delete_referenced_by_po`, `packaging_materials_prevent_delete_referenced_by_po`, `products_prevent_delete_referenced_by_inventory_audit`, `packaging_materials_prevent_delete_referenced_by_inventory_audit`, `packaging_materials_prevent_delete_referenced_by_dispatch`, `channel_sku_mappings_validate`, `orders_prevent_delete`, `order_items_prevent_delete`, `buyers_sync_distributor_location`, `buyers_prevent_delete_with_stock`, `buyers_cleanup_deleted_location`, `buyers_set_updated_at`, `offers_set_updated_at`, `purchase_orders_validate`, `purchase_orders_validate_delete`, `purchase_order_items_validate`, `purchase_order_items_recalculate_totals`, `orders_set_updated_at`, `order_items_set_updated_at`, `distributor_claims_set_updated_at`, `set_updated_at`.

PO state machine: `draft → approved | cancelled`, `approved → sent | cancelled`, `sent → partially_received | closed | cancelled`, `partially_received → closed`; `closed` and `cancelled` are terminal. Cancelling after release requires every line to have `received_qty = 0`. `po_number` and `created_by` are immutable, and `po_type` / `supplier_id` / `delivery_location_id` / `order_date` / `expected_delivery_date` / `notes` freeze once the PO leaves `draft`.

Post-draft `received_qty` (0011 + 0012): `authenticated` has **no** column-level `UPDATE` on `purchase_order_items.received_qty` (`42501` on a direct write), and `validate_purchase_order_item()` requires `current_setting('anita.grn_write_context', true) = 'submit_grn'` (`42501` otherwise) plus `new.received_qty = coalesce(sum(grn_items.received_qty), 0)` (`22023` otherwise). It may not decrease, may not exceed the line's `ordered_qty`, and is rejected with `22023` on `approved`, `closed` or `cancelled` POs. `id` and `created_at` are frozen. GRN tables are append-only: any UPDATE/DELETE raises `'GRN records are append-only and cannot be modified or deleted'` (`42501`).

Totals (`subtotal_amount`, `tax_amount`, `round_off_amount`, `total_amount`) are **system-owned**: they must be `0` on insert and may only change while the PO is a draft, written by `recalculate_purchase_order_totals()` (which fires on `purchase_order_items` insert/delete or an update of `ordered_qty` / `unit_price` / `gst_pct`). Direct PostgREST/SQL writes are rejected with `22023`, and `purchase_order_items.purchase_order_id` can never be changed after insert. A PO line also takes a `FOR KEY SHARE` lock on its product/packaging master row, so a catalog delete cannot race past the PO-reference guard.

---

## 7. Frontend Integration Notes

**Auth & role guards**
- `src/app/(app)/layout.tsx` calls `supabase.auth.getUser()` and redirects unauthenticated visitors to `/login`.
- The same layout reads the caller's own `users` row (`id`, `full_name`, `job_title`, `role`) and defaults a missing profile to `viewer`.
- `/login` uses the browser client (`signInWithPassword`) and `src/lib/safe-next-path.ts` for post-login redirects.
- RLS decides access. Hiding admin-only buttons is UX only — the database still rejects the call.

**Common error messages surfaced by actions**
- `"Admin access required."` — non-admin called a masters write or an admin-only procurement action.
- `"Admin or editor access required."` — viewer (or inactive staff) called a read/transfer action.
- `"Could not verify your role."` — `get_my_role()` RPC failed (the raw message is never surfaced).
- Zod: `"<field>: <message>; <field>: <message>"` via `formatZodError`.
- `"Invalid supplier id."` / `"Invalid product id."` / `"Invalid packaging material id."` / `"Invalid storage location id."` / `"Invalid purchase order id."`
- `"Supplier not found."` / `"Product not found."` / `"Packaging material not found."` / `"Storage location not found."` / `"Purchase order not found."`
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
- Procurement domain errors pass through verbatim: `"Only draft purchase orders can be edited"`, `"Only draft purchase orders can be approved (current status: …)"`, `"Cannot approve a purchase order with no line items"`, `"A cancellation reason is required"`, `"Cannot cancel purchase order … because stock has already been received"`, `"Finished-goods purchase orders require a manufacturer supplier"`, `"Packaging purchase orders require a packaging supplier"`, `"Packaging transfers must start at the main office"`, `"Packaging transfers must end at a manufacturer factory location"`, `"Cannot change po_type while line items of the other item type exist"`, `"purchase_order_id cannot be changed on a purchase order line item"`, `"Purchase order totals are calculated by the system and cannot be set directly"`, `"Purchase order totals can only change while the order is a draft"`, `"Cannot delete product because it is referenced by a purchase order. Deactivate it instead."`, `"Cannot delete packaging material because it is referenced by a purchase order. Deactivate it instead."`.
- GRN (Gate 2) domain errors pass through verbatim: `"Only sent or partially received purchase orders can be received via GRN (current status: …)"`, `"A received date is required for a goods receipt note"`, `"Received date … cannot be before the purchase order date …"`, `"Delivery location … is inactive; update the purchase order first"`, `"Supplier … does not have a linked factory location"`, `"Factory location … is inactive; update the supplier first"`, `"A goods receipt note needs at least one line item"`, `"Duplicate purchase order line … in the goods receipt note"`, `"Purchase order line … does not belong to purchase order …"`, `"received_qty must be a non-negative whole number for line …"`, `"damaged_qty must be a non-negative whole number for line …"`, `"packaging_wastage_qty must be a non-negative whole number for line …"`, `"Each GRN line must record at least one received or damaged unit (line …)"`, `"Received quantity exceeds remaining ordered quantity for line … (ordered …, already received …, submitting …)"`, `"Pack-on-order combo kits cannot be received via GRN; receive their components instead"`, `"Batch number is required for product line …"`, `"Expiry date is required for product line …"`, `"Expiry date must be on or after the manufacture date for line …"`, `"batch_mrp must be a non-negative finite amount with at most 2 decimals for line …"`, `"Batch MRP must be a finite amount for line …"`, `"Batch MRP must be greater than zero for line …"`, `"Packaging is not batch-tracked; batch fields must be empty for line …"`, `"Packaging lines cannot record packaging wastage for line …"`, `"Batch … already exists with different manufacture date, expiry date or MRP"`, `"Insufficient factory packaging: <code> (<name>) requires <n> but only <available> available at the factory"`.
- Gate 2 integrity errors: `"received_qty can only be updated via submit_grn()"` (`42501`, direct received-qty write) and `"received_qty must match recorded GRN receipts"` (`22023`). Purchase lines also reject `"Pack-on-order combo kits cannot be ordered on a purchase order; order their component products instead"` (`22023`).
- GRN naming/validation messages: `"Invalid goods receipt note id."`, `"Goods receipt note not found."`, `"Purchase order line does not belong to this purchase order."`, `"Each purchase order line may only appear once on a GRN."`, `"Supplier does not have a linked factory location."`, `"Only sent or partially received purchase orders can be received via GRN."`
- Sprint 6 (transfer / kit assembly / Gate 3) domain errors pass through verbatim: `"Distributor transfers must start at the main office"`, `"Distributor transfers must end at a distributor consignment location"`, `"Expired batch … cannot be transferred to a distributor"`, `"Pack-on-order combo kits cannot be transferred; transfer their component products instead"`, `"A kit batch number is required"`, `"Kit assembly must happen at the main office"`, `"Only combo kits can be assembled"`, `"Only pre-packed combo kits can be assembled; pack-on-order kits are assembled at dispatch"`, `"batch_mrp must be a positive finite amount with at most 2 decimals"`, `"Batch MRP must be greater than zero"`, `"Component … is under-allocated (required …, allocated …)"`, `"Component … is over-allocated (required …, allocated …)"`, `"Component … has no batch allocation for this assembly"`, `"Component … is not part of kit …"`, `"Component batch … is expired or expires before the kit manufacture date"`, `"Duplicate allocation for component … and batch …"`, `"Kit batch … already exists with different manufacture date, expiry date or MRP"`, `"An inspection note is required for manual stock adjustments"`, `"Marketplace RTO inspections apply to finished products only"`, `"Marketplace RTO inspections must be recorded at the main office"`, `"Expired returns cannot be restocked; record as marketplace_rto_damaged instead"`, `"A product batch is required for stock adjustments"`, `"Packaging adjustments cannot reference a product batch"`, `"Pack-on-order combo kits cannot be adjusted; adjust their component products instead"`, `"Cannot delete product because it is referenced by a stock adjustment or kit assembly. Deactivate it instead."`, `"Cannot delete packaging material because it is referenced by a stock adjustment or kit assembly. Deactivate it instead."`
- Sprint 7 (orders / FEFO dispatch) domain errors pass through verbatim: `"Distributor-direct orders require a distributor buyer"`, `"Distributor-direct orders must be fulfilled from the buyer's consignment location"`, `"Distributor-direct orders must be fulfilled from a distributor consignment location"`, `"Marketplace orders require a D2C buyer"`, `"Marketplace orders must be fulfilled from the main office"`, `"A marketplace order requires an external order id"`, `"Orders must be fulfilled from the main office"`, `"An order needs at least one line item"`, `"Kit-only or non-sellable items cannot be added to sales orders"`, `"unit_mrp must be a non-negative finite amount with at most 2 decimals"`, `"extra_discount_pct must be a finite percentage with at most 2 decimals"`, `"final_discount_pct must be between 0 and 100"`, `"Offer … is not valid on …"`, `"Offer … does not apply to product …"`, `"Offer … does not apply to buyer type …"`, `"Only pending orders can be cancelled (current status: …)"`, `"A cancellation reason is required"`, `"Only pending orders can be dispatched (current status: …)"`, `"Only pending orders can be prepared for dispatch (current status: …)"`, `"Insufficient stock: …"`, `"Combo kit … has no components to dispatch"`, `"Each allocation requires order_item_id, product_id, batch_id and quantity"`, `"Duplicate allocation for order item …, product … and batch …"`, `"Expired batch … cannot be dispatched"`, `"Component … requires … units for order item … but … were allocated"`, `"Order item … requires … units but … were allocated"`, `"Kit-only or non-sellable items cannot be mapped to marketplace SKUs"`, `"Product … is inactive and cannot be mapped"`, `"Cannot delete packaging material because it is referenced by an order dispatch. Deactivate it instead."`.
- Sprint 8 (distributor claims / house channel) domain errors pass through verbatim: `"Cannot bind the <channel> house D2C channel: <n> D2C buyers are named \"<name>\"…"`, `"House D2C marketplace accounts cannot be deleted; deactivate them instead"`, `"A house D2C channel binding cannot be changed or cleared once set"`, `"A house D2C account cannot change to another buyer type"`, `"A payment reference is required to settle distributor claims"`, `"Payment reference must be 160 characters or fewer"`, `"Distributor claims can only be settled for a distributor buyer"`, `"No pending distributor claims found for this distributor and month"`, `"A settled distributor claim cannot be modified"`, `"Distributor claim financial and order fields are immutable"`, `"Distributor claims cannot be deleted"`, `"Distributor claim settlements are append-only and cannot be modified or deleted"`, `"Selected batch % expired before dispatch; retry dispatch"`.
- Anything else (duplicate key, FK in use, RLS denial, CHECK failure) is replaced by `toSafeActionError()` with one of: `"A record with these details already exists."`, `"This record is still referenced by other data and cannot be changed."`, `"You do not have permission to perform this action."`, `"Some of the submitted values are invalid."`, `"A required field is missing."`, or the action's own fallback. Raw constraint/table/policy names are never returned.

**Behaviour the UI must respect**
- Never send `linked_location_id`; re-read the created supplier to display the auto-created warehouse (`linked_location_name`).
- Viewers cannot read `suppliers`, so supplier names may legitimately be `null` in packaging/product lists and in `listFactoryPackagingBalances()` (`supplier_id` / `supplier_name` are `null` there).
- Deactivate (`is_active = false`) instead of deleting masters that already have stock history.
- Never send `linked_location_id` for buyers; distributors auto-create a consignment location. Deactivating a distributor deactivates that location, and deleting a stock-free distributor removes it. D2C buyers never have a reorder due date.
- Opening stock must go through `initialize_opening_stock()`; direct `exec_stock_movement(..., 'opening_balance', ...)` is rejected for every role.
- Bulk imports: parse `.xlsx`/`.csv` client-side, send validated JSON rows, run with `dryRun: true` first, and render the per-row `{ rowNumber, status, message }` results. Do not attempt to parse files on the Worker.
- Purchase orders: create/edit only while `draft`; approving (Gate 1) and releasing are admin-only; the PDF is rendered client-side from `getPurchaseOrderPrintData()`. Never send `po_number`, `status`, `created_by`, `approved_by/at`, `sent_at`, `cancelled_*` or any `*_amount` — the database owns them.
- `purchase_order_items` line totals are generated; send only `item_id`, `ordered_qty`, `unit_price`, `gst_pct`, `hsn_code`. After release `received_qty` is written by `submit_grn()` only — a direct `UPDATE` is denied (`42501`) and the stored value must always equal the GRN ledger sum.
- Packaging transfers always run Main Office → manufacturer factory through `transferPackagingToFactory()`; pair the two ledger legs by the returned `transfer_id`.
- Treat `{ data, error }` as mutually exclusive: render `error` as-is, otherwise use `data`.

**Sprint 5 (Gate 2 — goods receipt)**

- **Quick Receive drawer:** call `listReceivablePurchaseOrders()` for the PO dropdown (only `sent` / `partially_received`), pre-fill `remaining_qty`, and never let a user type more than `remaining_qty` (`requires_batch = true` on product lines → collect batch number, mfg date, expiry date and batch MRP; packaging lines must not send batch fields or `packaging_wastage_qty > 0`).
- Call `previewGrnImpact()` on every edit to show destination stock deltas, the projected PO status and the per-material factory packaging deduction (`current_available`, `used_qty`, `wastage_qty`, `total_deduction`, `projected_remaining`, `shortage_qty`, `sufficient`) before the operator confirms. A `has_shortage` preview will be rejected by `submitGrn()`.
- Submitting goes through `submitGrn()` only — there is **no** direct `INSERT`/`UPDATE`/`DELETE` grant on the GRN tables, the rows are append-only, and `purchase_order_items.received_qty` has no column-level `UPDATE` grant (a direct write fails with `42501`). On success `submitGrn()` returns `{ grn_id, grn_number, po_status, detail, detail_error }` with `error: null`: if `detail` is `null` show `detail_error` but treat the receipt as **committed** and never resubmit. Render the `submit_grn` domain errors verbatim.
- **Buying → GRN History:** use `listGrns({ search, po_type, supplier_id, purchase_order_id, limit, offset })` for the table, then `getGrnDetail(grnId)` for the drawer. `packaging_deductions` is the frozen consumption snapshot: display it as stored rather than recomputing against the current BOM.
- **Transfer drawer Main Office hint:** `listPackagingBalancesAtLocation(mainOfficeLocationId)` returns the exact `available` per material at the source location (0 when no balance row exists), so the drawer can block impossible transfers client-side before the RPC rejects them.
- **`/onboarding` Recent Batches:** `listRecentBatches({ location_id?, limit? })` replaces the session-only list; it is the `opening_balance` ledger joined with location, item code/name and batch details, newest first.
- `getReorderQueue()` items now carry `last_purchase_rate` (newest non-cancelled PO rate, `null` when never ordered) — use it to pre-fill "Generate PO" instead of `0`.
- `listPurchaseOrders()` supports `offset` for paging and matches supplier names in `search`.
- Viewers can read neither the GRN tables nor the PO tables; `submit_grn` rejects them with `42501`. Editors can submit GRNs but still cannot approve/release POs or edit masters.

**Sprint 6 (multi-location inventory, distributor transfers, kit assembly, Gate 3)**

- **`/inventory` segmented tabs:** `listFinishedGoodsInventory()` (Main Office + distributor batches), `listPackagingInventory()` (Main Office + factory), `listDistributorInventory()` (consignment locations). All three are readable by `viewer`; the ledger (`listStockMovements()`), transfers, kit assembly and Gate 3 adjustments are admin/editor-only.
- `viewer` receives `supplier_id` / `supplier_name` = `null` in packaging rows and `buyer_id` / `buyer_name` = `null` in distributor rows (they cannot read `suppliers` / `buyers`). A `buyer_id` filter returns `[]` for viewers.
- Every batch row carries `days_to_expiry` and `expiry_status` (`'expired'` / `'expiring_soon'` ≤60 days / `'healthy'`); `sku_total_available` compares against `reorder_point` to drive the amber/red low-stock pills. Figma token guidance lives in `DESIGN.md`.
- **Distributor transfer drawer:** source must be an active Main Office and destination an active distributor consignment; the batch cannot be expired and pack-on-order kits must be transferred via their components. Call `transferDistributorStock()` and pair the legs by `transfer_id`; `listDistributorTransferHistory()` returns the paired history.
- **Kit assembly drawer:** call `getKitAssemblyPreview(kitProductId, quantity)` on every edit to render the FEFO-suggested component batches, the projected earliest expiry and the kit outer-packaging availability. `can_assemble: false` means the RPC will reject the request. Submit through `assemblePrepackedKits()` only: the kit is committed once the RPC returns, so `error: null` + `detail: null` means show `detail_error` but **never retry**. The kit batch inherits the earliest consumed component expiry.
- **Gate 3 drawer (RTO inspection / adjustments):** collect a mandatory inspection note; `marketplace_rto_restock` / `marketplace_rto_damaged` apply only to finished goods at the Main Office. `marketplace_rto_damaged` records a zero-delta audit row (stock is unchanged because dispatch already deducted it) — never restock or deduct it again. `listStockAdjustments()` is the audit log.
- None of the three Sprint 6 tables accepts a direct write: `INSERT`/`UPDATE`/`DELETE` fail with `42501` and the rows are append-only triggers for the table owner too. Deleting a product/packaging material referenced by a Gate 3 row or kit consumption is blocked with `23503`; deactivate instead.

**Sprint 7 (channel-agnostic orders, channel SKU mappings, FEFO dispatch, multi-channel importer)**

- **Orders list:** call `listOrders({ channel?, status?, buyer_id?, fulfilled_from_location_id?, date_from?, date_to?, search?, limit?, offset? })`. Search is literal (EAN suffixes such as `8906127050060(1)` work) and matches order number, external ids, customer name, AWB and buyer company name. `date_to` is inclusive (`< next UTC day`).
- **Create Order drawer:** call `previewOrderPricing({ buyer_id, order_date?, items })` on every edit to render the buyer's base discount, eligible offers, auto free quantity, extra discount, final discount and line totals. Submit through `createOrder()` only. The order is committed once the RPC returns: `error: null` + `detail: null` means show `detail_error` but **never resubmit**.
- **Dispatch drawer:** call `getOrderFefoSuggestions(orderId)` to show the exact FEFO batches, expanded `pack_on_order` components and packaging requirements. `can_dispatch: false` means `dispatchOrder()` will reject the request. Manual batch allocations are optional; omit them for auto-FEFO. On success `dispatchOrder()` returns `{ order_id, order_number, dispatched_at, detail, detail_error }` with `error: null` — a `null` detail is **not** a failed dispatch, so never retry.
- **Cancel:** only `pending` orders can be cancelled and the reason is mandatory. `cancelOrder(orderId, reason)` returns the updated detail.
- **Channel SKU mappings:** CRUD is admin/editor-only. `pack_multiplier` converts a marketplace bundle into base units; a mapping can never point at a `kit_only_item` / non-sellable product.
- **Multi-channel importer (Orders → Import):** parse CSV/TSV/XLSX **client-side** and send typed `rows` (max 1,000). Always run `importChannelOrdersBatch({ channel, rows, dryRun: true })` first and render the per-order statuses. `unmapped_skus` is deduplicated for a one-click "map this SKU" panel. When `pack_multiplier > 1`, the row's `unit_mrp` is treated as the **pack** price and divided by the multiplier. Duplicate `(channel, external_order_id)` rows (case-insensitive, trimmed) are reported as `duplicate` and are safe to re-run.
- **House D2C accounts:** `listHouseD2cBuyers()` returns the three provisioned accounts keyed by channel; a missing/inactive account shows `buyer_id: null` / `is_active: false`.
- **Viewers** cannot read orders, order items, dispatch allocations or channel SKU mappings, and cannot call any Sprint 7 RPC (`42501`). Editors have full order/mapping access but still cannot write the tables directly.
- B2B orders are re-priced at dispatch from the actual batches consumed (weighted average batch MRP). Marketplace orders keep the imported `unit_mrp`; free units never add to `gross_amount`.

**Sprint 8 (distributor monthly claims + B2B 30-day reorder tracker)**

- **Distributor Claims screen:** call `getMonthlyDistributorClaims({ claim_month, buyer_id?, status?, search? })`. `claim_month` accepts `YYYY-MM` (or `YYYY-MM-01`) and defaults to the current **IST** month; the response echoes `YYYY-MM`. Render `summary` (distributor count, pending/settled claim counts, signed pending/settled/overall variance) and one card per distributor with `status: 'pending' | 'settled' | 'partial'`, the per-line `items` (order number, dates, SKU, billed qty, MRP, gross, base/final/variance %, base/actual discount amounts, `rupee_variance`, settlement number + payment reference) and the distinct `settlements` headers. A row's `rupee_variance` is signed: positive means a credit owed **to** the distributor, negative a debit owed **by** them.
- **Search/status filters are display-only:** `search` and `status` narrow the rows rendered on screen, so `summary` / per-distributor totals in a filtered response are **not** authoritative. Never use a filtered `getMonthlyDistributorClaims()` response to confirm the amount of a settlement payment. Before calling `settleDistributorClaim()`, fetch an **unfiltered** read (`{ claim_month, buyer_id }` only — no `search`, no `status`) and confirm the exact `pending_count` and `pending_variance` for that distributor/month.
- **Settlement totals are stored headers:** every `settlements[]` entry inside `getMonthlyDistributorClaims()` always reflects the stored `distributor_claim_settlements` header (`claim_count`, `net_variance_amount`), independent of any active `search` / `status` filter. Per-distributor and global `pending_*` / `settled_*` / `net_variance` values remain scoped to the filtered claim rows.
- **Claim base discount is dispatch-time:** `dispatch_order()` prices distributor claims against the distributor's **current `buyers.base_discount_pct` at dispatch**, not the `order_items.base_discount_pct` captured at booking. If a distributor's terms change between booking and dispatch, the claim variance reflects the new terms.
- **Settlement is admin-only and final:** `settleDistributorClaim({ buyer_id, claim_month, payment_reference, notes? })` is enabled only for `admin`; editors can read the screen but the RPC rejects them (`42501`). Once it succeeds, `error: null` + `{ settlement_number, settled_claim_count, net_variance_amount, settled_at }` means the month is committed — reload instead of retrying. A `net_variance_amount` of `0.00` is a normal net-to-zero settlement. A second attempt for the same month returns `22023`.
- **Claim table is immutable in the UI:** there is no direct `INSERT` / `UPDATE` / `DELETE` grant; settled rows can never change. Do not offer edit/delete controls.
- **Settlement audit log:** use `listDistributorSettlements({ buyer_id?, claim_month?, limit, offset })`, newest month first, with the settling user's `full_name`.
- **B2B 30-Day Reorder Tracker:** call `getB2bReorderTracker({ buyer_type?, bucket?, area_beat?, search?, limit, offset })`. `as_of_date` is the current IST date; `counts` covers overdue / due soon / on track / never ordered; buyers are already sorted by urgency (most overdue first → soonest due → on track → never ordered) and carry `days_since_last_order`, `days_until_due` (negative = overdue), the `bucket`, and the latest dispatched order (`last_order_id`, `last_order_number`, `last_order_net_amount`). D2C / marketplace house accounts are excluded by design.
- **Status pill thresholds:** overdue (red) / due soon (amber, ≤7 days) / on track (emerald) / never ordered (muted). `viewer` cannot call any Sprint 8 action (`Admin or editor access required.`) or read either claim table.

**Sprint 9 (executive dashboard, `Cmd+K` global search, Alpha v1 polish)**

- **Dashboard screen:** call `getDashboardSummary({ trend_days })` once per load — it is a single snapshot-consistent RPC, not a fan-out. `trend_days` defaults to 30 and is validated `1–365`. Render `as_of_date` (IST) as the "as of" caption.
- **`null` means not permitted:** `viewer` receives a real `inventory` block but `procurement`, `orders` and `b2b_and_claims` are JSON `null`. Check `summary.procurement === null` and hide those cards instead of treating them as zeros. `summary.role` echoes the resolved role.
- **Inventory cards:** `low_stock_products_count`, `low_stock_packaging_count`, `out_of_stock_products_count`, `expiring_60d_count`, `expiring_90d_count`, `expired_in_stock_count` and `expiring_batches` (≤20, soonest first, each with `days_to_expiry` and `expiry_bucket`). This block never contains a supplier or buyer name, so it is safe for viewers.
- **Order cards:** `pending_dispatch_count`, `dispatched_today_count`, `dispatched_period_count`, `dispatched_period_net_revenue`, `dispatched_period_units`, `by_channel` (already sorted by revenue) and `daily_trend`. `daily_trend` always has exactly `trend_days` rows — one per calendar day, oldest first — so charts can render zero days directly without gap-filling. `b2b_revenue` + `marketplace_revenue` are subsets of `net_revenue`.
- **B2B & claims cards:** `b2b_overdue_count` / `b2b_due_soon_count` reuse the Sprint 8 tracker thresholds and exclude house D2C accounts. `pending_claims_*` is `current_claim_month`; `all_open_claims_*` spans every month, so show an "earlier months still open" hint when `all_open_claims_count > pending_claims_count`.
- **`Cmd+K` palette:** call `globalSearch({ query, limit_per_group })` after a short debounce (the RPC caps each group at `limit_per_group`, default 5, max 20). `groups` is always present with all eight keys. For a viewer, the five staff-only groups are always `[]` — hide those sections rather than showing "no results".
- **Empty query is not an error:** `globalSearch()` with a blank/whitespace query returns `error: null` and a zero-hit result (`query: ""`, `role: null`, all groups `[]`, `total_count: 0`) without hitting the database. Do not show an error toast for an empty input.
- **Literal matching:** the palette can pass the operator's typed text verbatim (including `(` `)` `*` `%` `_` `,`); `8906127050060(1)` matches its SKU exactly. Navigate with `item.href` (`/buying?view=orders&q=…`, `/orders?q=…`, `/buying?view=grns&gq=…` already carry the term) and render `item.badge` as the pill/label.
- **FEFO dispatch drawer:** `getOrderFefoSuggestions()` now returns `available_qty` on every `product_allocations[]` entry (pre-deduction availability), so show "picking X of Y" without calling `listFinishedGoodsInventory()` for a balance lookup. Manual allocations can be scoped with `listFinishedGoodsInventory({ product_id, batch_id, positive_only: true })`, which filters before the page window.
- **Order list billed/free split:** `OrderListItem.billed_quantity_total` and `.free_quantity_total` are available next to `total_quantity` / `item_count` — no change needed to existing columns.
- **Pricing preview is paisa-exact:** `previewOrderPricing()` totals now match the stored `order_items` generated columns exactly, so an order created from the preview can never show a `₹0.01` mismatch.
- **GRN History:** `listGrns()` rows now include `batch_summary` (`batch_id`, `batch_number`, `expiry_date`, deduplicated and expiry-ordered) — render it as the batch chips column instead of issuing one call per row.
- Sprint 9 validation errors pass through verbatim: `"trend_days must be between 1 and 365 (received …)"`, `"A search term must be between 1 and 120 characters"`, `"limit_per_group must be between 1 and 20 (received …)"`, `"A search term is required"`. A missing/inactive staff profile surfaces as `"You do not have permission to perform this action."`.
