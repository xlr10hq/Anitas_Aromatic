# Frontend Map — Anita's Aromatics ERP

**Owner:** Frontend track (`frontend/*` branches). Backend paths are read-only here.
**Source:** `src/app/**`, `src/components/ui/**`, `src/components/layout/**` on `main`. Update before finishing every frontend sprint.

## 1. Live Routes & Status

| Route | File | Status |
| :--- | :--- | :--- |
| `/` | `src/app/page.tsx` | Redirects to `/dashboard` |
| `/login` | `src/app/login/page.tsx` | **Live** — Supabase password sign-in, `safe-next-path` redirect |
| `/dashboard` | `src/app/(app)/dashboard/page.tsx` | **Live** — executive KPI cards (`getDashboardSummary`), 30/60/90-day dispatch trend chart, role-aware quick actions and expiring-stock panel; global search lives in the header |
| `/inventory` | `src/app/(app)/inventory/page.tsx` | **Live** — URL-backed tabs (`?tab=finished|packaging|consignment`) for Finished Goods, Packaging at Factories and Distributor Consignment; active-tab-only server queries; batch/expiry/stock pills; admin/editor drawers for distributor transfer, pre-packed kit assembly and Gate 3 stock adjustments |
| `/buying` | `src/app/(app)/buying/page.tsx` | **Live (admin/editor)** — reorder queue, purchase orders with server-backed PO search/status, GRN history with server search/type/offset paging, `LogGrnDrawer` (Gate 2) from POs/Quick Receive, GRN audit drawer, client-side PO PDF |
| `/orders` | `src/app/(app)/orders/page.tsx` | **Live (admin/editor)** — server-paged order list with status tabs + search, `CreateOrderDrawer` (buyer discount/offers/billed-free split, `?create=1&buyerId=` prefill from the B2B tracker), order detail drawer and FEFO dispatch verification with pack-on-order component expansion |
| `/distributors` | `src/app/(app)/distributors/page.tsx` | **Live (admin/editor)** — URL-backed Monthly Claims and 30-Day Reorder Follow-Ups; month/search/status claim filters, KPI cards, itemized claim detail and `SettleClaimDrawer`; reorder bucket chips, server search/offset paging and Create Reorder links into `/orders` |
| `/masters` | `src/app/(app)/masters/page.tsx` | **Live** — redirects to `/masters/locations` |
| `/masters/locations` | `src/app/(app)/masters/locations/page.tsx` | **Live** — `listStorageLocations`, create/update/toggle, type tabs + active-only filter, card grid |
| `/masters/suppliers` | `src/app/(app)/masters/suppliers/page.tsx` | **Live** — `listSuppliers`, create/update/toggle, category tabs, search; viewer sees access-restricted state |
| `/masters/packaging` | `src/app/(app)/masters/packaging/page.tsx` | **Live** — `listPackagingMaterials`, create/update/toggle, category chips, linked supplier column |
| `/masters/products` | `src/app/(app)/masters/products/page.tsx` | **Live** — `listProducts`, `getProductDetail`, `createProduct`, `updateProduct`, `toggleProductActive`, `replaceProductPackagingLinks`, `replaceKitComponents`; type tabs with counts, SKU/name search, active-only filter; create/edit drawer with packaging BOM + conditional combo-kit configurator; `loading.tsx` skeleton |
| `/masters/buyers` | `src/app/(app)/masters/buyers/page.tsx` | **Live** — `listBuyers`, `getBuyerDetail`, `createBuyer`, `updateBuyer`, `toggleBuyerActive`; type tabs with counts, buyer/GSTIN/contact search, active-only filter, distributor consignment column; create/edit drawer (admin) with auto-managed consignment card; viewers see access-restricted state |
| `/masters/offers` | `src/app/(app)/masters/offers/page.tsx` | **Live** — `listOffers`, `createOffer`, `updateOffer`, `toggleOfferActive`; offer-type tabs with counts, title/product search, active-only filter; create/edit drawer with live preview calculator (billed/free units, effective discount, net payable) |
| `/onboarding` | `src/app/(app)/onboarding/page.tsx` | **Live (admin-only)** — client-side `.xlsx`/`.csv` bulk importer for Products / Packaging / Suppliers / Buyers with dry-run validation and commit; opening stock form wired to `initialize_opening_stock`; linked from the sidebar Quick Actions |
| `/field-sales` | `src/app/(app)/field-sales/page.tsx` | **Preview (frontend-only demo)** — Rupyz Field Sales & Distribution workspace backed by `src/lib/rupyz-demo.ts` and browser `sessionStorage`: Field Orders & Quote Approvals (row-click horizontal drawer, office admin approval → WhatsApp quote → simulated customer accept/change → confirmed order, plus 1-click WhatsApp/print Distributor Load Sheet for secondary salon orders), DSR & Attendance, Beats & Geo-Tagged Outlets, Visit & Geofence Audit with shelf photo preview drawer, and an inline `.apk` Rep Mobile Simulator split-view with live SKU/scheme quote capture, attendance, visits and geo-tagged outlet onboarding that all update the manager tables live; no backend actions or schema changes |

`src/app/(app)/layout.tsx` guards every `(app)` route via `auth.getUser()` and redirects to `/login`. `src/lib/masters-access.ts` re-reads the caller's `users.role` on each masters page to decide which controls render; RLS remains the source of truth.

**Sprint 9 (Executive Dashboard, Global Search & UI Polish) contract notes**
- `/dashboard` is live for every role and URL-backed by `?range=30|60|90` (the `trend_days` passed to `getDashboardSummary`). `inventory` KPIs render for viewers; `procurement`, `orders` and `b2b_and_claims` are `null` for viewers and render as explicit "Staff only" cards instead of zeros.
- KPI cards: low-stock SKUs (out-of-stock critical / low-stock amber), pending PO approvals (draft POs, Gate 1, links to `/buying?view=orders&status=draft`), B2B reorders due (overdue + due soon, links to `/distributors?tab=reorder`), batch expiries (authoritative ≤60-day amber and 61–90-day watch counts from the summary, expired critical) and dispatched-period revenue (links to `/orders?tab=dispatched`). All values use `tabular-nums`.
- `DispatchTrendChart` is a client-only SVG chart (no chart dependency): daily/weekly/monthly buckets from the continuous IST `daily_trend`, a revenue line/area plus order-volume bars, hover/focus tooltips with ₹/order/B2B/marketplace values, and token-based colors for Light/Dark mode. Channel revenue is listed beside the quick actions.
- Quick actions are role-aware: admin gets Create Purchase Order, all staff get Quick Receive GRN (dispatched through the AppShell `OPEN_QUICK_RECEIVE_EVENT`), Create B2B Order (`/orders?create=1`, drawer opens without a buyer), and Monthly Claims (`/distributors?tab=claims`); viewers get View Inventory. The Expiring Stock panel lists up to the backend's 20 soonest in-stock batches with SKU, batch, location, available quantity, expiry date and expired/≤60/61–90 pills; when the list is capped (20 rows) or the summary has more batches, a footer shows “Showing top N expiring batches” with a **View all in Inventory** link.
- Global search command palette is bound to the top-header Search button plus `/` (when not typing) and Cmd/Ctrl+K. It debounces `globalSearch({ query, limit_per_group: 5 })` by 280 ms, discards out-of-order responses with a monotonic request id, and groups results into Products/SKUs, Packaging, Locations, Suppliers, Buyers, Purchase Orders, Sales Orders and GRNs. Each hit shows its metadata `StatusPill` and navigates to the backend-provided `href`; ArrowUp/ArrowDown/Enter/Escape work from the input, and an empty query shows quick module navigation.
- Route-level `loading.tsx` skeletons match the header/card/table geometry with `animate-pulse` (`motion-reduce:animate-none`) for `/dashboard`, `/inventory`, `/buying`, `/orders`, `/distributors` and `/masters`. Existing InlineNotice banners and EmptyState cards remain the feedback/empty-state pattern; no hardcoded colors were introduced (all chart and card colors use theme tokens).
- Backend Sprint 9 (0019) resolved several frontend tickets, now consumed here: `OrderListItem.billed_quantity_total`/`free_quantity_total` drive the order table split, FEFO allocations use `available_qty` instead of a capped inventory join, `previewOrderPricing` matches PostgreSQL exact-numeric rounding, and the inventory/Gate 3 drawers filter by exact `product_id` before the row cap.

**Sprint 8 (Distributor Monthly Claims & B2B 30-Day Reorder Tracker) contract notes**
- `/distributors` is admin/editor only and URL-backed (`?tab=claims|reorder`). Monthly Claims uses `?month=YYYY-MM`, `?q=` and `?status=all|pending|settled` server filters; the month input defaults to the month echoed by `getMonthlyDistributorClaims()` (current IST month when absent). KPI cards show total net variance, unsettled payable/receivable and settled claim count.
- Filtered claim totals are display-only (the contract scopes `summary` to the filters). When a search/status filter is active the screen shows a warning, and `SettleClaimDrawer` always re-reads `getMonthlyDistributorClaims({ claim_month, buyer_id })` unfiltered before enabling settlement.
- Claims are grouped per distributor with pending/settled counts, base discount, signed variances (`+` promotional credit / `-` debit), status pill and stored settlement references. `ClaimDetailDrawer` lists settlement headers and every itemized order line (base vs actual discount amounts, variance %, signed ₹, settlement reference).
- Settlement is admin-only. `SettleClaimDrawer` pins the opened billing month (and buyer) for the life of the drawer, so background filter changes cannot retarget the header, payload, or uncertain lock. It shows the authoritative pending count/net variance and pending items from a fresh unfiltered read, requires a payment transaction reference (Zod-validated, 1–160 chars) and optional notes, uses `<fieldset disabled={pending}>`, blocks close while pending, and keeps the hardened uncertain-settlement lock. After an ambiguous error the reconciliation checkbox stays disabled until the operator presses **Reload Claims Ledger**; any returned error keeps the lock, and only a confirmed settlement or explicit dismissal clears it. A successful result refreshes the month and is never retried.
- The 30-Day Reorder Follow-Ups view uses `getB2bReorderTracker` with `?bucket=overdue|due_soon|on_track`, `?rq=` server search and `?offset=` paging (50 rows). Bucket chips show `counts` (All B2B, Overdue, Due Soon, On Track) and the header shows the IST `as_of_date` plus the never-ordered count. Rows show company/type, contact with a `tel:` link, last order, next due date/timing and a bucket pill.
- Each tracker row's **Create Reorder** links to `/orders?create=1&buyerId=<id>`. `/orders` opens `CreateOrderDrawer` once with that buyer preselected (distributors default to `distributor_direct`, other B2B buyers to `in_house`), then strips the prefill params so later Create Order clicks start empty.

**Sprint 7 (Manual Orders, Offers & FEFO Dispatch) contract notes**
- `/orders` is admin/editor only (the backend returns no orders to viewers). The list is server-paged with `?tab=all|pending|dispatched|cancelled`, `?q=` search (order number, external ids, customer, AWB, buyer name) and `?offset=` paging in `ORDER_PAGE_SIZE` (50) slices; each tab/search change resets the offset, and the `DataTable` remounts with a key on the applied filters so its client pagination never hides newer rows.
- The table shows order number/channel, date, buyer + type, the billed/free unit split (from `billed_quantity_total`/`free_quantity_total`), gross/net ₹ and a status pill, plus View and (pending-only) Dispatch actions.
- `CreateOrderDrawer` calls `previewOrderPricing()` on a 350 ms debounce and renders the server's per-line preview. Buyer selection auto-shows `base_discount_pct`; the product picker is limited to active `is_sold_separately` products; offer selects list the line's eligible `buy_x_get_y` / `extra_discount` offers and keep an explicit Clear control even when a retained offer becomes incompatible or pricing fails; the summary separates billed units, free units, physical units to deduct, gross, discount and net payable. The order date lives in state (initialized to today on open); clearing the input immediately stores today's concrete date, and the lock key, preview and payload all read that stored value.
- `CreateOrderDrawer` submits through `createOrder()` with the previewed quantities/free units, `unit_mrp`, `applied_offer_id`, `extra_discount_pct` and `final_discount_pct` (the buyer's `base_discount_pct` is applied by the RPC from the buyer record). Preview amounts use the backend's exact decimal arithmetic (0019), matching the stored generated line totals. Any returned create error keeps the reconciliation lock (a generic/transport failure may have committed on the server); only a confirmed created result or the explicit dismiss action clears it. `detail_error` is success-with-warning and is never retried. The form is wrapped in `<fieldset disabled={pending}>`, close is blocked while pending, and the uncertain-lock helper is keyed by buyer + stored order date.
- `FefoDispatchDrawer` calls `getOrderFefoSuggestions()` and shows the auto-FEFO batches (earliest expiry first) with allocated units, the allocation's own `available_qty`, amber ≤60-day expiry pills and expanded `pack_on_order` kit components. Packaging requirements show required/available/shortage; dispatch is disabled unless `can_dispatch`.
- `Verify & Dispatch Order` submits `dispatchOrder()` with no manual allocations (auto-FEFO), so the RPC deducts `billed_quantity + free_quantity`, writes the immutable allocation snapshot and updates B2B reorder tracking. A committed dispatch with `detail_error` is success-with-warning and is never retried; the uncertain lock is keyed by order id. The dispatch form (including the reconciliation checkbox and dismiss action) is locked while pending so a mid-flight dismissal cannot unmount the drawer.

**Sprint 6 (Multi-Location Inventory, Transfers & Kit Assembly) contract notes**
- `/inventory` has three URL-backed tabs (`?tab=finished|packaging|consignment`); the server fetches only the active tab's dataset, so unrelated views never wait on each other, and each tab's load error is derived from the current request's props (never carried across a tab switch). Viewers read all three; transfers, kit assembly and Gate 3 adjustments are admin/editor, and the product/location/material lookups for those drawers are skipped entirely for viewers.
- Finished Goods is scoped to the Main Office in the server query (not sliced from a combined list); it shows batch-level total/allocated/available and SKU availability, with amber ≤60-day and red expired pills and SKU health pills.
- Every mutating drawer (`TransferDistributorDrawer`, `AssembleKitDrawer`, `StockAdjustmentDrawer`, `LogGrnDrawer`) writes its `sessionStorage` in-flight lock **before** dispatching the Server Action and blocks close/backdrop/Escape while `pending`. A clean success clears the lock; a definitive rejection clears only a first attempt's in-flight marker, while a failed replacement attempt and any transport throw keep it. Ticking the reconciliation checkbox only unlocks submit for the current form session — it never deletes the marker. A separate **Confirmed already posted — dismiss lock** action clears the marker and closes the drawer so the populated form cannot be resubmitted by mistake. The helper mirrors every marker into a module-scoped Map and tracks explicitly cleared keys, so a failed write for one target never disables reads of markers persisted for another (including before a reload), and a failed remove never resurrects a stale lock. The lock is keyed by the operation target.
- `TransferDistributorDrawer` offers active products (excluding pack-on-order kits), loads that product's non-expired in-stock Main Office batches on selection (server-side SKU search plus a client-side product guard), moves one batch to an active distributor consignment and caps quantity by availability.
- `AssembleKitDrawer` debounces `getKitAssemblyPreview()` (350 ms), shows FEFO-suggested component batches, kit packaging availability and the projected earliest expiry, derives `component_batches` from those suggestions, and blocks submit unless `can_assemble`. Its uncertain lock is keyed by kit; a committed assembly with `detail_error` is success-with-warning and never retried.
- `StockAdjustmentDrawer` enforces Gate 3 with product-scoped lazy batch loading at the selected location (including zero-balance batches for RTO restocks), required inspection notes, reason codes (RTO only for finished goods at Main Office), explicit confirmation and a zero-delta explanation for `marketplace_rto_damaged`. Its Recent Adjustment Audit panel loads the latest 50 `listStockAdjustments()` rows, pins and highlights rows matching the selected item/batch, reloads automatically on an ambiguous error, and offers a manual Refresh Audit Log action; the reconciliation checkbox stays disabled (and submit stays blocked) while the log is loading or failed so an operator cannot acknowledge against a stale ledger. Its uncertain lock is keyed by location/item.
- Any active-tab query or lazy batch lookup that reaches 500 rows shows a high-visibility truncation warning; there is no silent cap.

**Sprint 5 (GRNs, Batches & Auto-Deduction) contract notes**
- GRN writes are admin/editor (`submit_grn` RPC only); viewers get `MastersAccessRestricted` on `/buying`. Only `sent` and `partially_received` POs are receivable — approved POs must be marked sent first, matching `listReceivablePurchaseOrders()`.
- `LogGrnDrawer` is shared by Buying (row/detail actions, GRN tab) and the sidebar Quick Receive button (admin/editor only). It locks the form with `<fieldset disabled={pending}>` and requires the explicit Gate 2 confirmation checkbox before posting.
- The live preview calls `previewGrnImpact()` with a 300 ms debounce and only sends lines with good/damaged quantities. It shows the destination stock delta, factory packaging used/wastage/projected/shortage, and the projected PO status (`partially_received` / `closed`).
- Product lines require batch number, expiry date and batch MRP (defaulted from the product MRP); packaging lines hide batch fields and packaging wastage because the RPC rejects them.
- `submitGrn()` may commit the RPC and still return `detail_error`; the drawer treats that as success, never allows a resubmit, and points to GRN History for the audit. A thrown transport error is treated as an **uncertain commit**: retry stays disabled until the operator confirms in GRN History that the delivery was not already logged; the gate is persisted per PO in `sessionStorage` so closing/reopening the drawer does not clear it.
- Packaging wastage is blocked when a line has 0 received and 0 damaged units; the live preview shows the same warning.
- GRN History is fetched only when its URL-backed tab (`?view=grns`) is active, so Purchase Orders and Reorder Queue never wait on `listGrns`. It uses server search (`gq`), type filter (`gtype`) and offset paging (`goffset`) capped at 5,000 rows; deeper requests show a narrow-your-filters banner and disable Next. The DataTable remounts on applied filters. The list API has no batch summary yet (ticket), so batch numbers/expiry live in the audit drawer.

**Sprint 4 (Packaging Transfers & Purchase Orders) contract notes**
- `/inventory` is readable by every role (`listFinishedGoodsInventory`, `listPackagingInventory` and `listDistributorInventory` mask supplier/buyer names for viewers); transfers, kit assembly and Gate 3 adjustments are admin/editor. `/buying` is admin/editor only — viewers get `MastersAccessRestricted`.
- PO writes are admin-only: create/edit draft, approve (Gate 1), mark sent, cancel and delete draft. Approval always confirms first and needs ≥1 line; editors can view POs and download the PDF but see no write actions.
- The PO drawer diffs draft header fields and line items against a rolling baseline. Line write-intent is recorded before the RPC, so a committed replace whose detail refetch fails is still rewritten on retry.
- Factory packaging sufficiency is debounced (450 ms) and re-runs when the manufacturer or product quantities change. It expands each product through its BOM and reports `shortage_qty` per material; packaging POs skip the check.
- The PO PDF is rendered in the browser from `getPurchaseOrderPrintData()` via lazily imported `jspdf`. Standard PDF fonts lack the rupee glyph, so the document uses the formal `Rs.` prefix while the UI keeps `₹`.
- Reorder queue is fetched for products only (`item_type: "product"`); packaging replenishment still uses the packaging master screens. `sent → partially_received/closed` needs the Sprint 5 GRN flow, so the UI stops at Sent.
- PO list search (`q`) and status are URL-backed server filters (`?q=&status=`); the backend supports `offset` and supplier-name search, though the Sprint 4 screen still fetches up to 500 matches and warns when capped. Older orders remain reachable by narrowing the search/status.

**Sprint 3 (Buyers, Offers & Onboarding) contract notes**
- Buyers/offers are readable by `admin` + `editor` only (RLS); viewers get `MastersAccessRestricted`. Writes are `requireAdmin`, so Add/Edit/Activate render for admins only.
- Buyer/offer edits send only the fields the admin changed against the opened row, so an untouched field cannot overwrite a concurrent edit. Distributor consignment locations and reorder dates are DB-managed and never sent.
- Offer updates include `offer_type` only when it changed; when supplied, the action clears the mutually exclusive buy/free/discount fields and the DB CHECK is final.
- Excel parsing and template generation run only in the browser (`xlsx` is dynamically imported). The Worker receives typed JSON rows only; imports always run `dryRun` first, then commit, and row results are mapped back to sheet row numbers.
- Opening stock is admin-only and always posts through `initialize_opening_stock()`. Pack-on-order kits are excluded from the product picker. The "recently initialized" list is session-local because no batch/ledger list action exists yet (see Open Backend Requests).

**Sprint 2 (Products) contract notes**
- The screen uses the contract's real names, not the brief's shorthand: `product_type` is `single_product` | `kit_only_item` | `combo_kit`, BOM rows use `qty_per_unit` and kit rows use `qty_per_kit`.
- Product writes are `requireAdmin` + RLS admin-only, so Edit/Deactivate/Add render for `admin` only. Editors see the read-only table (their supplier RLS grant still resolves the manufacturer name); viewers see it without supplier names.
- `updateProduct` covers core fields only. The drawer keeps two snapshots: the **opened** detail (what the admin saw) and a rolling baseline (what the current session has persisted). A BOM/kit section is written only when the admin changed it relative to the opened detail, or this drawer session already attempted a write to it. Write-intent flags are set *before* each RPC, because the write can commit even when the follow-up detail refetch fails — so a retry (including one that reverts to the opened rows) still pushes the form state. A core-only save therefore never clobbers concurrent BOM/kit edits from another admin, while a retry after a partial failure restores cleared children. Downgrading away from `combo_kit` clears children first, while the parent is still a combo kit.
- Every editable control sits inside a native `<fieldset disabled={pending}>`, so the form is inert while a save is in flight (footer actions and drawer dismissal are blocked too).
- `is_sold_separately` is locked off for `kit_only_item` (the database rejects the reverse). Switching type away from `combo_kit` clears `kit_packing_mode` and the component rows before submit.

## 2. Shared UI Primitives & Layout Components

**`src/components/ui/`**
- `button.tsx` — `Button`: `variant` (`primary|secondary|ghost`), `size` (`sm|md`), `leadingIcon`, `trailingIcon`, `fullWidth`
- `data-table.tsx` — `DataTable<T>`: `label`, `columns`, `rows`, `getRowId`, `getSearchText`, `tabs`, `tabVariant` (`segmented|pills`), `defaultTabId`, `filters`, `onRowClick` (keyboard-accessible row click with pointer styling), `emptyState`, `pageSize`, `maxHeightClassName`
- `empty-state.tsx` — `EmptyState`: `icon`, `title`, `description`, `action`, `className`
- `form-controls.tsx` — `FormField`, `TextInput`, `TextArea`, `SelectInput`, `ToggleField`
- `inline-notice.tsx` — `InlineNotice`: `tone` (`neutral|warning|critical|healthy`), `title`, `children`
- `slide-over-drawer.tsx` — `SlideOverDrawer`: `open`, `onClose`, `closeDisabled`, `title`, `description`, `eyebrow`, `size` (`md|lg`), `children`, `footer`
- `status-pill.tsx` — `StatusPill`: `tone` (`healthy|warning|critical|neutral`), `label`

**`src/components/masters/`**
- `masters-nav.tsx` — `MastersNav`: segmented sub-navigation across all six masters directories (Locations, Suppliers, Packaging, Products, Buyers, Offers)
- `locations-screen.tsx` — `LocationsScreen`: `initialRows`, `initialError`, `canManage`
- `suppliers-screen.tsx` — `SuppliersScreen`: `initialRows`, `initialError`, `canManage`, `canReadSuppliers`
- `packaging-screen.tsx` — `PackagingScreen`: `initialRows`, `initialSuppliers`, `initialSupplierError`, `initialError`, `canManage`
- `products-screen.tsx` — `ProductsScreen`: `initialRows`, `initialError`, `packagingMaterials`, `packagingError`, `manufacturers`, `manufacturerError`, `canManage`; segmented type tabs with counts, active-only filter, Edit/Activate/Deactivate for admins
- `product-drawer.tsx` — `ProductDrawer`: `open`, `productId` (`null` = create), `packagingMaterials`, `packagingError`, `manufacturers`, `manufacturerError`, `setOptions`, `onClose`, `onSaved`; hydrates edit via `getProductDetail`, BOM repeater with duplicate-select guards, conditional combo-kit packing-mode cards + component repeater, client Zod validation against `createProductSchema` / `updateProductSchema`
- `badges.tsx` — `MasterBadge` (neutral category pill), `ActiveIndicator` (StatusPill)
- `access-restricted.tsx` — `MastersAccessRestricted`: RLS-denied empty state
- `buyers-screen.tsx` / `buyer-drawer.tsx` — `BuyersScreen` (`initialRows`, `initialError`, `canManage`, `canRead`) and `BuyerDrawer` (`open`, `buyerId`), partial-payload edits, distributor consignment card
- `offers-screen.tsx` / `offer-drawer.tsx` — `OffersScreen` (`initialRows`, `initialError`, `products`, `productError`, `canManage`, `canRead`) and `OfferDrawer` (`open`, `offer`, `products`, `productsError`); exports `calculateOfferPreview` for the live calculator

**`src/components/onboarding/`**
- `onboarding-screen.tsx` — `OnboardingScreen`: composes both panels and the page header
- `bulk-import-panel.tsx` — `BulkImportPanel`: entity tabs, browser template download, drag/drop upload, client parsing + required-header check, row preview with status pills, dry-run validation, commit and summary
- `opening-stock-form.tsx` — `OpeningStockForm`: location/item pickers, product batch fields (number, mfg/expiry, MRP), quantity/notes, RPC submit, confirmation and session-local recent list

**`src/components/rupyz-demo/`**
- `field-sales-demo-screen.tsx` — `FieldSalesDemoScreen`: hybrid Rupyz demo workspace; acting admin selector (`Anita Golani` / `Devendra Ghume`), `Rep Mobile App (.apk Preview)` split-view toggle + Reset Demo, simulated-data warning notice, 4 KPI cards, segmented tabs for Field Orders & Quote Approvals (sub-filter pills, row-click quote/order table opening the horizontal slide-over drawer with Distributor Load Sheet, approval audit), DSR & Attendance, Beats & Geo-Tagged Outlets, and Visit & Geofence Audit; simulator quote/attendance/visit/outlet actions update the manager tables live via shared sessionStorage state
- `rep-mobile-simulator.tsx` — `RepMobileSimulator`: 390px `.apk` phone frame with `Anita Field .apk • Offline-Ready` status header, 4-rep switcher, one-tap Start/End Day attendance with GPS lock, Today's Beat outlet cards + inline Checked-In Outlet Sheet (42m/310m geofence toggle, mandatory no-order reason, shelf photo proof, live Capture Quote SKU/scheme builder with stock and sticky totals, Submit Quote for Office Approval), Add Outlet geo-tag form with live GPS pin, and My DSR Summary
- `quote-review-drawer.tsx` — `QuoteReviewDrawer`: itemized quote lines (editable quantities on change requests), rep notes, Distributor Load Sheet section for secondary salon orders, approval audit trail, admin approval CTA, and simulated WhatsApp quote/confirmation previews with Accept Quote / Call Anita for Changes actions; opened by row click or inline action buttons on the field orders table
- `distributor-load-sheet.tsx` — `DistributorLoadSheet`: crisp consignment dispatch load sheet (mapped distributor, outlet, address/beat, ORD/QT reference, approving admin, billed + free scheme quantities per SKU) with **Copy WhatsApp Load Sheet** copied state and print action
- `whatsapp-preview-card.tsx` — `WhatsAppPreviewCard`: token-themed simulated WhatsApp message preview card for sent quotes and order confirmations
- `shelf-photo-drawer.tsx` — `ShelfPhotoDrawer`: visit audit metadata, geofence distance/outcome, no-order reason, rep notes and simulated shelf photo proof preview

**`src/components/inventory/`**
- `inventory-screen.tsx` — `InventoryScreen`: three segmented views and the Transfer/Assemble/Adjust action triggers
- `finished-goods-view.tsx` — `FinishedGoodsView`: batch rows, expiry pills, allocated/available and SKU health
- `packaging-factories-view.tsx` — `PackagingFactoriesView`: factory tabs, packaging status, Send Packaging action
- `distributor-inventory-view.tsx` — `DistributorInventoryView`: consignment location tabs, batch expiry and balances
- `packaging-transfer-drawer.tsx` — `PackagingTransferDrawer`: Main Office → factory packaging transfer (Sprint 4)
- `transfer-distributor-drawer.tsx` — `TransferDistributorDrawer`: batch transfer to a distributor consignment with uncertain-retry guard
- `assemble-kit-drawer.tsx` — `AssembleKitDrawer`: pre-packed kit preview, FEFO allocations, batch number/mfg/MRP, assembly history detail
- `stock-adjustment-drawer.tsx` — `StockAdjustmentDrawer`: Gate 3 reason codes, notes, batch/packaging selection and confirmation
- `uncertain-submit.ts` - in-flight/reconciliation locks shared by the inventory and GRN mutating drawers; `sessionStorage`-backed with a module-level `Map` and cleared-key guard so failed writes/removes cannot hide or resurrect the wrong target

**`src/components/dashboard/`**
- `dashboard-screen.tsx` — `DashboardScreen`: KPI cards, role-aware quick actions, channel revenue, expiring-stock table and the trend range selector; viewer sees staff-only cards as restricted
- `dispatch-trend-chart.tsx` — `DispatchTrendChart`: client-only responsive SVG revenue/volume chart with daily/weekly/monthly buckets, hover/focus tooltips and token-based Light/Dark colors

**`src/components/distributors/`**
- `distributors-screen.tsx` — `DistributorsScreen`: URL-backed Monthly Claims / 30-Day Reorder Follow-Ups, month/search/status claim filters, KPI cards, reorder bucket chips + server paging, claim table and Create Reorder links
- `claim-detail-drawer.tsx` — `ClaimDetailDrawer`: distributor summary, stored settlement references and itemized base-vs-actual variance rows
- `settle-claim-drawer.tsx` — `SettleClaimDrawer`: unfiltered pending-claim verification, payment reference/notes, admin-only `settleDistributorClaim` with the uncertain-settlement lock

**`src/components/orders/`**
- `orders-screen.tsx` — `OrdersScreen`: URL-backed status tabs + debounced server search/offset paging, `DataTable`, Create Order, order detail and FEFO dispatch drawers; consumes `?create=1` (optional `&buyerId=`) once to open the create drawer, then strips the prefill params
- `create-order-drawer.tsx` — `CreateOrderDrawer`: optional pre-selected buyer (distributor → `distributor_direct`, other B2B → `in_house`), channel/buyer/location selection, buyer discount, salable-product line editor, eligible-offer select, debounced `previewOrderPricing`, billed/free/units/net summary, uncertain-create lock
- `order-detail-drawer.tsx` — `OrderDetailDrawer`: `getOrderDetail` header, per-line billed/free/net, totals and the immutable dispatch allocation snapshot; pending orders get an Open Dispatch action
- `fefo-dispatch-drawer.tsx` — `FefoDispatchDrawer`: `getOrderFefoSuggestions` FEFO batches, allocation `available_qty`, pack-on-order component expansion, packaging sufficiency and `dispatchOrder` with the uncertain-dispatch lock

**`src/components/buying/`**
- `buying-screen.tsx` — `BuyingScreen`: `reorderQueue`, `purchaseOrders`, `grns`, drawer option lists, `canManage`, `canRead`; segmented Reorder Queue / Purchase Orders / GRN History views
- `purchase-order-drawer.tsx` — `PurchaseOrderDrawer`: create/detail/edit, line-item editor, debounced packaging warning, Gate 1 approval, send/cancel/delete, PDF download, and a `onReceive` hook for sent/partially received POs
- `log-grn-drawer.tsx` — `LogGrnDrawer`: receivable PO selector, per-line good/damaged/wastage quantities, batch/expiry/MRP, live `previewGrnImpact` panel, Gate 2 acknowledgement and `submitGrn`; shared by Quick Receive
- `grn-history-panel.tsx` — `GrnHistoryPanel`: server-backed search/type/offset filters, GRN table and server pager
- `grn-detail-drawer.tsx` — `GrnDetailDrawer`: `getGrnDetail` audit view with batches, expiry, wastage and packaging movement ids

Both tables and drawers lock dismissal while a save is in flight (`closeDisabled`), and every server-action result is passed through `formatMasterError` before rendering.

**`src/lib/`**
- `masters.ts` — enum labels/options for locations, suppliers, packaging, products, buyers and offers (`BUYER_TYPE_*`, `OFFER_TYPE_*`), `formatInr` (`₹1,299.00`) and `DD MMM YYYY` formatting used by every masters screen
- `procurement.ts` — PO status labels/tones, packaging stock status helper, and `calculatePoTotals` mirroring the DB total/round-off trigger
- `orders.ts` — order status/channel labels + tones, status tabs, channel↔buyer compatibility, server page size, expiry signal for FEFO batch pills, and the create-order lock key
- `distributors.ts` — claim status labels/tones and tabs, reorder bucket labels/tones/tabs, reorder page size, signed ₹ formatting, claim-month labels and reorder timing copy
- `dashboard.ts` — dashboard range options/labels and expiry bucket labels/tones/copy
- `quick-actions.ts` — cross-screen `OPEN_QUICK_RECEIVE_EVENT` + `requestQuickReceive()` used by the dashboard and AppShell
- `inventory.ts` — inventory stock-status helper, expiry labels/tones, and Gate 3 reason labels/directions
- `po-pdf.ts` — browser-only monochrome PO PDF renderer (`jspdf` imported lazily); no PDF work on the Worker
- `onboarding.ts` — import templates/columns, header normalisation, cell coercion (number/boolean/enum/date), row errors and required-column checks
- `xlsx.ts` — browser-only template generation and `.xlsx`/`.csv` parsing; `xlsx` (new UI dependency) is imported lazily inside these helpers
- `masters-access.ts` — `getMastersAccess()` role gate for masters pages
- `format-master-error.ts` — `formatMasterError(rawError, fallback)`: strips raw PostgREST/SQL detail and maps duplicate/reference/RLS/network failures to safe copy
- `navigation.ts` — the six module tiles
- `rupyz-demo.ts` — client-side Rupyz demo fixtures/types (`DemoApprover`, `DemoSalesRep`, `DemoBeat`, `DemoOutlet`, `DemoOutletVisit`, `DemoFieldOrder`, `DemoCatalogSku`), `DEMO_CATALOG_SKUS`/`DEMO_CATALOG` with active `Scheme-004` Buy 10 Get 1 Free and `Scheme-013` Buy 6 Get 1 Free schemes, sessionStorage load/save/reset helpers, pure transitions (`approveFieldQuote`, `simulateCustomerAcceptQuote`, `simulateCustomerRequestChanges`, `updateFieldQuoteQuantities`, `toggleRepAttendance`, `logFieldOutletVisit`, `onboardGeoTaggedOutlet`, `createFieldQuoteFromMobile`) plus outlet routing and WhatsApp message builders; shared by the manager workspace and the rep mobile simulator

**`src/components/layout/`**
- `app-shell.tsx` — `AppShell`: `user`, `children`; owns the command palette + GRN drawer, collapsible sidebar preference (`anita_erp_sidebar_collapsed` in `localStorage`, loaded safely after mount for zero hydration mismatch), Ctrl/Cmd+B toggle when not typing, smooth 268px↔72px content padding transition, and `flex-1 min-w-0` main content flex wrapper
- `sidebar.tsx` — `Sidebar`: `open`, `onClose`, `user`, `onQuickReceive`, `onOpenSearch`, `collapsed`, `onToggleCollapsed`; expanded 268px BoardUI layout (brand header + collapse button, 2x3 module tile grid, Quick Receive / Search / Rupyz Field Demo / admin-only Bulk onboarding quick actions, split account switcher), and collapsed 72px icon rail (compact brand mark + expand button, 44x44px module icon tiles, 40x40px unboxed quick-action icons, stacked 32px initials account popover + 44x44px theme toggle) with accessible tooltips
- `top-header.tsx` — `TopHeader`: `onOpenMenu`, `onOpenSearch`
- `page-header.tsx` — `PageHeader`: `eyebrow`, `title`, `description`, `actions`
- `module-placeholder.tsx` — `ModulePlaceholder`: `icon`, `title`, `description`
- `command-palette.tsx` — `CommandPalette`: debounced `globalSearch` with a monotonic stale-response guard, grouped results with metadata pills, quick module navigation, and ArrowUp/ArrowDown/Enter/Escape routing; opened by `/` or Cmd/Ctrl+K
- `quick-receive-drawer.tsx` — `QuickReceiveDrawer`: `open`, `onClose`; thin wrapper around `LogGrnDrawer` for the global Gate 2 entry point
- `theme-toggle.tsx`, `workspace-switcher.tsx` — no props

`src/lib/masters.ts` holds the enum labels/options, `formatInr` and `DD MMM YYYY` formatting used by every masters screen. `src/lib/onboarding.ts` + `src/lib/xlsx.ts` own the browser-only bulk-import pipeline, `src/lib/procurement.ts` + `src/lib/po-pdf.ts` own procurement labels/totals and the browser PDF, and `src/lib/inventory.ts` owns inventory/Gate 3 labels. `src/lib/navigation.ts` owns the six module tiles.

**Sprint 4 navigation:** the existing `/inventory` and `/buying` module tiles now open live screens; no sidebar changes were needed.

**Sprint 3 navigation:** `/onboarding` is reachable from the sidebar Quick Actions ("Bulk onboarding"); Buyers and Offers are live chips in the masters sub-nav.

Reuse these before creating anything new.
## 3. Open Backend Requests

Log gaps here instead of editing backend files. Hand the row to the backend owner.

| Date | Route | Missing Field / Action | Status |
| :--- | :--- | :--- | :--- |
| 2026-12-04 | `/masters/products` | `updateProduct` accepts core fields only, so an edit writes core → BOM → kit as three separate calls. A failure after the core update succeeds can leave the BOM or kit children stale. Needed: an atomic `update_product_with_links(...)` RPC/action that also takes optional `packaging_links` / `kit_components` (the create path already has `create_product_with_links`). | Open |
| 2026-12-04 | `/masters/products` | Product writes are `requireAdmin` + RLS admin-only, but the Sprint 2 brief assumed `editor` could edit products. Confirm the intended write role: grant editors product writes, or keep the screen admin-only (current behaviour). | Open |
| 2026-12-04 | `/buying` | `getReorderQueue()` does not expose a purchase rate or last cost, so "Generate PO" pre-fills `unit_price = 0` and the buyer must type the rate. Needed: `last_purchase_rate` / `default_cost_price` on the queue item (or a products `cost_price` lookup) to suggest a rate. | Open |
| 2026-12-05 | `/buying` (GRN History) | `listGrns()` returns totals but no batch numbers, so the history table cannot show a Batches column without N+1 `getGrnDetail()` calls; batch/expiry are shown in the audit drawer instead. Needed: a batch summary (batch numbers/expiry per GRN) on `GrnListItem`. | Open |
| 2026-12-04 | `/onboarding` | No Server Action lists `batches` or `stock_movements` for a location, so "Recently initialized" is session-only. Needed: an admin/editor read action such as `listRecentBatches(locationId?)` returning product, batch number, expiry, MRP, quantity and timestamp for the last N opening balances. | Open |
| 2026-12-04 | `/onboarding` | Bulk import actions process every row sequentially inside one request; the UI caps uploads at 500 rows and shows only an indeterminate progress bar. If larger sheets are needed, add chunked/background import with per-row status polling. | Open |
| 2026-12-04 | `/masters/buyers`, `/masters/offers`, `src/modules/onboarding/*` | Buyers, offers and the bulk importers still return raw PostgREST/RPC `error.message` strings. The frontend sanitizes them with `formatMasterError`, but these actions should return safe, structured errors. | Open |
| 2026-12-03 | `src/modules/masters/*` | `locations.ts`, `packaging.ts`, `suppliers.ts` and `auth.ts` still return raw PostgREST `error.message` strings (table/constraint/RLS text). The frontend now sanitizes them with `formatMasterError`, but the server actions should return safe, structured errors in the next backend sprint. | Open |
| 2026-12-07 | `transfer_distributor_stock`, `assemble_prepacked_kits`, `adjust_stock_manually`, `submit_grn` | Accept an optional `idempotency_key` (UUID generated per form attempt) and deduplicate inside the RPC/transaction. The frontend keeps an in-flight `sessionStorage` lock per target, but only the database can guarantee deduplication across tabs, hard reloads and network drops mid-response. | Open (accepted frontend constraint) |
| 2026-12-10 | `settle_distributor_claim` | The RPC settles every row that is pending for `(buyer_id, month)` at execution time. A concurrent same-month dispatch between the drawer's unfiltered preview and submit can add new claims that are swept into the same payment reference. Needed: optional `expected_claim_ids` (or `expected_net_amount`) optimistic concurrency parameter that rejects the settlement when the pending set changed. | Open |
