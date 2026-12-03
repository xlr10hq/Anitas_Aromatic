# Frontend Map — Anita's Aromatics ERP

**Owner:** Frontend track (`frontend/*` branches). Backend paths are read-only here.
**Source:** `src/app/**`, `src/components/ui/**`, `src/components/layout/**` on `main`. Update before finishing every frontend sprint.

## 1. Live Routes & Status

| Route | File | Status |
| :--- | :--- | :--- |
| `/` | `src/app/page.tsx` | Redirects to `/dashboard` |
| `/login` | `src/app/login/page.tsx` | **Live** — Supabase password sign-in, `safe-next-path` redirect |
| `/dashboard` | `src/app/(app)/dashboard/page.tsx` | Static shell (module cards + status key); no live data |
| `/inventory` | `src/app/(app)/inventory/page.tsx` | Placeholder table — empty rows, no Server Actions wired |
| `/buying` | `src/app/(app)/buying/page.tsx` | Placeholder — PO/GRN not connected |
| `/orders` | `src/app/(app)/orders/page.tsx` | Placeholder — pricing/dispatch not connected |
| `/distributors` | `src/app/(app)/distributors/page.tsx` | Placeholder — claims/reorder not connected |
| `/masters` | `src/app/(app)/masters/page.tsx` | **Live** — redirects to `/masters/locations` |
| `/masters/locations` | `src/app/(app)/masters/locations/page.tsx` | **Live** — `listStorageLocations`, create/update/toggle, type tabs + active-only filter, card grid |
| `/masters/suppliers` | `src/app/(app)/masters/suppliers/page.tsx` | **Live** — `listSuppliers`, create/update/toggle, category tabs, search; viewer sees access-restricted state |
| `/masters/packaging` | `src/app/(app)/masters/packaging/page.tsx` | **Live** — `listPackagingMaterials`, create/update/toggle, category chips, linked supplier column |
| `/masters/products` | — | Upcoming (Sprint 2) — disabled chip in masters sub-nav |
| `/masters/buyers` | — | Upcoming (Sprint 3) — disabled chip in masters sub-nav |
| `/masters/offers` | — | Upcoming (Sprint 3) — disabled chip in masters sub-nav |

`src/app/(app)/layout.tsx` guards every `(app)` route via `auth.getUser()` and redirects to `/login`. `src/lib/masters-access.ts` re-reads the caller's `users.role` on each masters page to decide which controls render; RLS remains the source of truth.

## 2. Shared UI Primitives & Layout Components

**`src/components/ui/`**
- `button.tsx` — `Button`: `variant` (`primary|secondary|ghost`), `size` (`sm|md`), `leadingIcon`, `trailingIcon`, `fullWidth`
- `data-table.tsx` — `DataTable<T>`: `label`, `columns`, `rows`, `getRowId`, `getSearchText`, `tabs`, `tabVariant` (`segmented|pills`), `defaultTabId`, `filters`, `emptyState`, `pageSize`, `maxHeightClassName`
- `empty-state.tsx` — `EmptyState`: `icon`, `title`, `description`, `action`, `className`
- `form-controls.tsx` — `FormField`, `TextInput`, `TextArea`, `SelectInput`, `ToggleField`
- `inline-notice.tsx` — `InlineNotice`: `tone` (`neutral|warning|critical|healthy`), `title`, `children`
- `slide-over-drawer.tsx` — `SlideOverDrawer`: `open`, `onClose`, `closeDisabled`, `title`, `description`, `eyebrow`, `size` (`md|lg`), `children`, `footer`
- `status-pill.tsx` — `StatusPill`: `tone` (`healthy|warning|critical|neutral`), `label`

**`src/components/masters/`**
- `masters-nav.tsx` — `MastersNav`: segmented sub-navigation + disabled Sprint 2–3 directory chips
- `locations-screen.tsx` — `LocationsScreen`: `initialRows`, `initialError`, `canManage`
- `suppliers-screen.tsx` — `SuppliersScreen`: `initialRows`, `initialError`, `canManage`, `canReadSuppliers`
- `packaging-screen.tsx` — `PackagingScreen`: `initialRows`, `initialSuppliers`, `initialSupplierError`, `initialError`, `canManage`
- `badges.tsx` — `MasterBadge` (neutral category pill), `ActiveIndicator` (StatusPill)
- `access-restricted.tsx` — `MastersAccessRestricted`: RLS-denied empty state

Both tables and drawers lock dismissal while a save is in flight (`closeDisabled`), and every server-action result is passed through `formatMasterError` before rendering.

**`src/lib/`**
- `masters.ts` — enum labels/options and `DD MMM YYYY` formatting used by the three masters screens
- `masters-access.ts` — `getMastersAccess()` role gate for masters pages
- `format-master-error.ts` — `formatMasterError(rawError, fallback)`: strips raw PostgREST/SQL detail and maps duplicate/reference/RLS/network failures to safe copy
- `navigation.ts` — the six module tiles

**`src/components/layout/`**
- `app-shell.tsx` — `AppShell`: `user`, `children`; owns the command palette + GRN drawer
- `sidebar.tsx` — `Sidebar`: `open`, `onClose`, `user`, `onQuickReceive`, `onOpenSearch`; 2x3 module tile grid and split account switcher (DESIGN.md §5)
- `top-header.tsx` — `TopHeader`: `onOpenMenu`, `onOpenSearch`
- `page-header.tsx` — `PageHeader`: `eyebrow`, `title`, `description`, `actions`
- `module-placeholder.tsx` — `ModulePlaceholder`: `icon`, `title`, `description`
- `command-palette.tsx` — `CommandPalette`: `open`, `onClose`
- `quick-receive-drawer.tsx` — `QuickReceiveDrawer`: `open`, `onClose` (GRN form not wired)
- `theme-toggle.tsx`, `workspace-switcher.tsx` — no props

`src/lib/masters.ts` holds the enum labels/options and `DD MMM YYYY` formatting used by all three masters screens. `src/lib/navigation.ts` owns the six module tiles.

Reuse these before creating anything new.
## 3. Open Backend Requests

Log gaps here instead of editing backend files. Hand the row to the backend owner.

| Date | Route | Missing Field / Action | Status |
| :--- | :--- | :--- | :--- |
| 2026-12-03 | `/masters/packaging` | `listPackagingMaterials()` has no aggregated `on_hand` balance, so the Reorder Alert Level column shows the configured threshold only. Needed: `on_hand` (summed per `packaging_material_id` across channels) to map Healthy `>= reorder_point` → `healthy`, below → `warning`, `0` → `critical`. | Open |
| 2026-12-03 | `src/modules/masters/*` | `locations.ts`, `packaging.ts`, `suppliers.ts` and `auth.ts` still return raw PostgREST `error.message` strings (table/constraint/RLS text). The frontend now sanitizes them with `formatMasterError`, but the server actions should return safe, structured errors in the next backend sprint. | Open |
