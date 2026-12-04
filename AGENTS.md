# AGENTS.md — Anita's Aromatics ERP, Inventory & B2B CRM

## 1. Project Overview & Tech Stack

Custom ERP, multi-location stock ledger, procurement, and B2B CRM system for **Anita's Aromatics** (contract-manufactured aromatics & cosmetics).

* **Framework:** Next.js (App Router, React Server Components, Server Actions)
* **Hosting & Runtime (`vinext` on Cloudflare Workers):** Keep all server code `workerd`/edge-compatible (never use Node-only APIs like `fs` or `path`). Run all Purchase Order PDF generation and `.xlsx` Excel parsing strictly client-side in the browser so Worker requests stay well under the 10ms Free-tier CPU limit.
* **Database & Auth:** Supabase (PostgreSQL, Row Level Security, Storage)
* **UI & Styling:** BoardUI (React + Tailwind CSS v4) + Lucide Icons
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

### Strict Parallel Ownership (Frontend vs. Backend)

The old full-stack "3-Step Feature Loop" is replaced by two parallel tracks with disjoint write permissions. The branch prefix (`frontend/`, `backend/`, `chore/`) decides which paths a PR may touch, and `.github/workflows/branch-scope-guard.yml` fails any PR that crosses the line.

#### Frontend Track (`frontend/*` branches)

**Allowed paths ONLY:** `src/app/**`, `src/components/**`, `src/lib/**` (excluding `src/lib/supabase/**`), `DESIGN.md`, `docs/FRONTEND_MAP.md`, and UI-only dependencies in `package.json` / `package-lock.json`.

**Forbidden paths (read-only):** `supabase/**`, `src/modules/**`, `src/types/database.ts`, `src/lib/supabase/**`, `src/middleware.ts`, `docs/BACKEND_CONTRACT.md`.

**Mandatory rules:**
* Before building any UI screen, read `DESIGN.md`, `docs/FRONTEND_MAP.md`, and `docs/BACKEND_CONTRACT.md`.
* NEVER create a SQL migration (e.g., `0009_*.sql`) or edit Server Actions/types to work around a missing field or action. STOP, log the missing requirement under "Open Backend Requests" in `docs/FRONTEND_MAP.md`, and hand it to the backend owner.
* Update `docs/FRONTEND_MAP.md` before finishing every frontend sprint.

#### Backend Track (`backend/*` branches)

**Allowed paths ONLY:** `supabase/**`, `src/modules/**`, `src/types/database.ts`, `src/lib/supabase/**`, `src/middleware.ts`, `docs/BACKEND_CONTRACT.md`, and backend dependencies in `package.json` / `package-lock.json`.

**Forbidden paths (read-only):** `src/app/**`, `src/components/**`, `DESIGN.md`, `docs/FRONTEND_MAP.md`.

**Mandatory rules:**
* Never edit already-merged SQL migrations — ship the change as a new numbered migration.
* Place `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` and `REVOKE ALL ON TABLE ... FROM anon;` immediately after every `CREATE TABLE` in the same migration.
* Update `docs/BACKEND_CONTRACT.md` before finishing every backend sprint.

#### Shared / Chore Track (`chore/*` branches)

Used only for explicit repo-wide config (`AGENTS.md`, `DESIGN.md`, `.github/**`, root config).

### Sprint Branch Workflow

* **Branch before the first commit.** At the start of every sprint, create the sprint branch and switch to it *before* editing files or committing locally:
  * Backend work: `backend/sprint-<n>` — e.g. `backend/sprint-1`
  * Frontend work: `frontend/sprint-<n>` — e.g. `frontend/sprint-1`
  * A sprint that touches both tracks uses two branches and two pull requests (migrations ship with the backend PR).
* **Never commit or push directly to `main`.** `main` only receives merged pull requests.
* `main` is the only long-lived branch. Sprint branches are short-lived: cut from an up-to-date `main`, rebase/merge `main` before opening the PR, squash-merge, then delete the branch.
* At the start of sprint work run `git branch --show-current`. If it reports `main`, stop and create the sprint branch before editing files or committing.
* Meta/infrastructure changes (AGENTS.md, tooling, CI) use `chore/<topic>` and still merge via a pull request.

### Feature Module Isolation

Organize server logic by domain under `src/modules/`:

* `masters/` (locations, suppliers, packaging, products, kits, buyers, offers)
* `procurement/` (reorder queue, purchase orders, GRNs — keep PO PDF generation client-side)
* `inventory/` (stock balances, transfers, kit assembly, manual adjustments)
* `orders/` (order creation, pricing, offers, FEFO dispatch)
* `crm/` (distributor monthly claims, 30-day B2B reorder tracker)
* `rupyz/` (Phase 2 — isolated adapter for client-side Excel importer & future API webhooks)

### Strict Branch Naming Policy (Mandatory for CI Path Guard)
Every branch MUST start with one of these three prefixes so `.github/workflows/branch-scope-guard.yml` (`Enforce frontend/backend path ownership`) actively enforces boundaries:
- **Frontend work:** `frontend/sprint-N` (or `frontend/fix-<slug>` for standalone post-merge UI fixes)
- **Backend work:** `backend/sprint-N` (or `backend/fix-<slug>` for standalone post-merge backend fixes)
- **Repo-wide config/docs:** `chore/<slug>`

**NEVER** create branches with generic prefixes like `fix/*`, `feat/*`, `hotfix/*`, or unprefixed names—GitHub Actions skips path-scope enforcement on unrecognized prefixes. For Greptile PR review fixes, always commit directly to the existing open `frontend/*` or `backend/*` PR branch instead of creating a new branch.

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

## 5. UI & Design System (BoardUI — Light & Dark Mode)

Minimalist monochrome enterprise aesthetic: 95% neutral surfaces, reserving color strictly for operational status signals.

### Theme Tokens (`globals.css`)

| Token | Light Mode | Dark Mode | Usage |
| :--- | :--- | :--- | :--- |
| App Canvas | `#FAFAFA` | `#0E0E10` | Main page background |
| Sidebar Surface | `#F4F4F5` | `#141416` | Left navigation rail |
| Card / Drawer Surface | `#FFFFFF` | `#18181B` | Cards, tables, slide-over drawers |
| Elevated / Active | `#FFFFFF` | `#222226` | Active nav pill, hover states |
| Hairline Borders | `1px solid #E4E4E7` | `1px solid #27272A` | All cards, tables, inputs |
| Primary Text | `#09090B` | `#FAFAFA` | Headings, KPIs, labels |
| Muted Text | `#71717A` | `#8E8E93` | Icons, table headers, subtitles |
| Primary Action Button | `#18181B` (`#FFF` text) | `#FAFAFA` (`#09090B` text) | Submit / primary CTA |

### Semantic Status Colors (Status Signals Only)

* **Emerald (`#10B981`):** Healthy stock, settled claims, fully received GRNs
* **Amber (`#F59E0B`):** Low stock, batches expiring within 60 days, B2B reorders due within 7 days
* **Red (`#EF4444`):** Out of stock, factory packaging shortage, overdue B2B reorders

### Geometry, Typography & Layout Standards

* **Radius:** `12px` for cards/drawers, `8px` for buttons/inputs.
* **Typography:** `Inter` or `Geist Sans`. Always apply `tabular-nums` on all stock counts, batch quantities, and `₹` currency values.
* **Core Layout Patterns:**
  1. **Persistent 6-Item Left Sidebar:** Dashboard, Inventory, Buying & POs, Orders, Distributors & B2B, Masters + global `Search [/]` bar + `Quick Receive (Log New GRN)` footer button.
  2. **Segmented Data Tables:** Location/type tabs, sticky headers, searchable filters, status pills.
  3. **Slide-Over Drawers:** Right-anchored forms for creating/editing records and logging GRNs (include live stock/packaging deduction previews before confirmation).

## 6. Agent Working Guidelines

* Keep responses and diffs focused on the current sprint task; do not refactor unrelated files.
* Always run TypeScript type-checking (`tsc --noEmit`) after making changes.
* Output all database schema changes as numbered `.sql` files in `supabase/migrations/` targeting the **Testing** environment only.
* Commit-ready output: leave zero unused imports, console logs, or mock placeholder values in production paths.