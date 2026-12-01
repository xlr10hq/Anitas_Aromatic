# AGENTS.md — Anita's Aromatics ERP, Inventory & B2B CRM

## 1. Project Overview & Tech Stack

Custom ERP, multi-location stock ledger, procurement, and B2B CRM system for **Anita's Aromatics** (contract-manufactured aromatics & cosmetics).

* **Framework:** Next.js (App Router, React Server Components, Server Actions)
* **Hosting & Runtime (`vinext` on Cloudflare Workers):** Keep all server code `workerd`/edge-compatible (never use Node-only APIs like `fs` or `path`). Run all Purchase Order PDF generation and `.xlsx` Excel parsing strictly client-side in the browser so Worker requests stay well under the 10ms Free-tier CPU limit.
* **Database & Auth:** Supabase (PostgreSQL, Row Level Security, Storage)
* **UI & Styling:** BoardUI (React + Tailwind CSS v4) + Solar Icons (`@solar-icons/react`)
* **Validation & Types:** TypeScript (strict mode) + Zod schemas
* **Currency & Locale:** Indian Rupees (`₹` / INR), GSTIN fields, DD MMM YYYY dates

## 2. Hard Safety Rules & Access Control (Non-Negotiable)

1. **NEVER touch Production:** Only write migrations, queries, or seed scripts for the `anita-aromatics-testing` Supabase project. Never read `.env.production` or target `anita-aromatics-production`.
2. **Enforce the 3-Role RLS Structure (`user_role`):**
   * Use strictly `'admin'`, `'editor'`, and `'viewer'` for permissions (store exact staff titles like Founder, Sr. Accountant, HOD, MIS Executive, Dispatch Incharge in `users.job_title`).
   * `admin`: Complete rights across all modules (Masters, POs & approvals, Inventory, Orders, Claims, Reports, Users).
   * `editor`: Read/write access to Inventory, Orders, Dispatch, and Reports (no PO approval or Admin/User settings).
   * `viewer`: Strictly read-only access to Overall Inventory only (no POs, no Reports, no writes).
3. **Never mutate `stock_balances` directly:** All inventory changes MUST go through the atomic PostgreSQL function `exec_stock_movement()` (append-only insert into `stock_movements` + `SELECT FOR UPDATE` row-locked update to `stock_balances`, restricted to `admin` and `editor`).
4. **Enforce the 3 Mandatory Human Safety Gates:**
   * **Gate 1 (PO Release):** Purchase Orders must be explicitly approved by an `admin` user (`Draft` -> `Approved`) before release.
   * **Gate 2 (GRN Receiving):** Incoming stock only enters inventory after manual Goods Receipt Note entry (received qty, damaged qty, wastage, batch number, expiry date, batch MRP).
   * **Gate 3 (Returns & Damage):** Returned or damaged items require manual inspection and a mandatory reason code before restocking or write-off.

## 3. Development Workflow & Conventions

Follow the **3-Step Feature Loop** for every task (never bundle an entire module into one giant change):

1. **Database Rule:** SQL migration (tables, constraints, indexes, RLS policies, Postgres functions).
2. **Backend Function:** Next.js Server Action / route handler with Zod validation and typed responses.
3. **BoardUI Screen:** Connect the UI component to the server action, keeping all reusable UI primitives inside `src/components/ui/`.

### Feature Module Isolation

Organize server logic by domain under `src/modules/`:

* `masters/` (locations, suppliers, packaging, products, kits, buyers, offers)
* `procurement/` (reorder queue, purchase orders, GRNs — keep PO PDF generation client-side)
* `inventory/` (stock balances, transfers, kit assembly, manual adjustments)
* `orders/` (order creation, pricing, offers, FEFO dispatch)
* `crm/` (distributor monthly claims, 30-day B2B reorder tracker)
* `rupyz/` (Phase 2 — isolated adapter for client-side Excel importer & future API webhooks)

## 4. Core Domain Rules & Database Invariants

* **Auto-Provisioned Storage Locations:**
  * Creating a `supplier` with `supplier_type = 'Manufacturer'` MUST auto-create a linked `storage_locations` row (`Factory Warehouse`).
  * Creating a `buyer` with `buyer_type = 'Distributor'` MUST auto-create a linked `storage_locations` row (`Distributor Consignment`).
* **Packaging BOM & Factory Auto-Deduction:**
  * Products link to packaging materials via `product_packaging_links` (`qty_per_unit`).
  * Submitting a GRN for finished goods MUST atomically add `received_qty` to Main Office AND deduct `(received_qty + damaged_qty + packaging_wastage_qty) * qty_per_unit` of each linked packaging material from that manufacturer's storage location.
* **Combo Kits & Kit-Only Items:**
  * `products.product_type`: `Single Product` | `Kit-Only Item` | `Combo / Kit`.
  * Hide items where `is_sold_separately = false` from all Sales/Order product dropdowns.
  * `kit_packing_mode`: `pre_packed` (assembled ahead of time; kit batch inherits the **earliest expiry date** of its child components) vs. `pack_on_order` (deducts child items + kit packaging at order dispatch).
* **Pricing, Offers & Billed vs. Free Split:**
  * Gross pricing calculates off `batch_mrp` minus applicable discount on `billed_quantity` ONLY.
  * Stock deduction ALWAYS deducts `billed_quantity + free_quantity`.
* **FEFO Picking:** Dispatch queries must always suggest the oldest non-expired batch (`ORDER BY expiry_date ASC`) from `fulfilled_from_location_id`.
* **Distributor Monthly Claims:** On distributor order dispatch, log the margin variance between `buyers.base_discount_pct` and `order_items.final_discount_pct` into `distributor_claims`. Monthly settlements aggregate positive and negative variances into one net balance.
* **B2B 30-Day Reorder Tracker:** On dispatch, update `last_order_date` and `next_reorder_due_date` (`+ reorder_cycle_days`, default 30) strictly for B2B buyers (`Distributor`, `Wholesale Retailer`). Exclude `Direct-to-Consumer` buyers.
* **Phase 2 Rupyz Readiness:** Keep `rupyz_product_id`, `rupyz_customer_id`, and `rupyz_order_id` columns intact in master/order tables, but do not build Rupyz UI/importers until Sprint 10.

## 5. UI & Design System

* **UI Design System (`DESIGN.md`):** Before creating or editing any file in `src/app/` or `src/components/`, read `DESIGN.md` first.

## 6. Agent Working Guidelines

* Keep responses and diffs focused on the current sprint task; do not refactor unrelated files.
* Always run TypeScript type-checking (`tsc --noEmit`) after making changes.
* Output all database schema changes as numbered `.sql` files in `supabase/migrations/` targeting the **Testing** environment only.
* Commit-ready output: leave zero unused imports, console logs, or mock placeholder values in production paths.