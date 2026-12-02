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
| `/masters` | `src/app/(app)/masters/page.tsx` | Placeholder — backend masters actions exist, no UI yet |

`src/app/(app)/layout.tsx` guards every `(app)` route via `auth.getUser()` and redirects to `/login`.

## 2. Shared UI Primitives

**`src/components/ui/`**
- `button.tsx` — `Button`: `variant` (`primary|secondary|ghost`), `size` (`sm|md`), `leadingIcon`, `trailingIcon`, `fullWidth`
- `data-table.tsx` — `DataTable<T>`: `label`, `columns`, `rows`, `getRowId`, `getSearchText`, `tabs`, `defaultTabId`, `filters`, `emptyState`, `pageSize`, `maxHeightClassName` (+ column/tab/filter types)
- `empty-state.tsx` — `EmptyState`: `icon`, `title`, `description`, `action`, `className`
- `slide-over-drawer.tsx` — `SlideOverDrawer`: `open`, `onClose`, `title`, `description`, `eyebrow`, `size` (`md|lg`), `children`, `footer`
- `status-pill.tsx` — `StatusPill`: `tone` (`healthy|warning|critical`), `label`

**`src/components/layout/`**
- `app-shell.tsx` — `AppShell`: `user`, `children`
- `sidebar.tsx` — `Sidebar`: `open`, `onClose`, `user`, `onQuickReceive`
- `top-header.tsx` — `TopHeader`: `onOpenMenu`
- `page-header.tsx` — `PageHeader`: `title`, `description`, `actions`
- `module-placeholder.tsx` — `ModulePlaceholder`: `icon`, `title`, `description`
- `command-palette.tsx` — `CommandPalette`: `open`, `onClose`
- `quick-receive-drawer.tsx` — `QuickReceiveDrawer`: `open`, `onClose` (GRN form not wired)
- `theme-toggle.tsx`, `workspace-switcher.tsx` — no props

Reuse these before creating anything new.

## 3. Open Backend Requests

Log gaps here instead of editing backend files. Hand the row to the backend owner.

| Date | Route | Missing Field / Action | Status |
| :--- | :--- | :--- | :--- |
| _YYYY-MM-DD_ | _/route_ | _e.g. `listStockBalances()` exposing product, batch, location joins_ | _Open / Shipped_ |
