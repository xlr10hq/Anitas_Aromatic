# DESIGN.md — Anita's Aromatics ERP UI System

This file is the single source of truth for all frontend components, layouts, and styles. Read this file before creating or modifying any file in `src/app/` or `src/components/`.

## 1. Color Token Policy (Locked Until Sprint 9)
- **Never hardcode hex colors** (`#fff`, `#000`, `bg-zinc-900`, etc.) in components. Always reference the semantic CSS variables defined in `src/app/globals.css`.
- **Keep existing Light & Dark tokens intact** until the Sprint 9 visual overhaul:
  - Light Mode: `#FAFAFA` canvas, `#F4F4F5` sidebar, `#FFFFFF` card/drawer surface, `#E4E4E7` hairline border, `#09090B` primary text, `#71717A` muted text.
  - Dark Mode: `#0E0E10` canvas, `#141416` sidebar, `#18181B` card/drawer surface, `#222226` elevated surface, `#27272A` hairline border, `#FAFAFA` primary text, `#8E8E93` muted text.
- **Semantic Status Colors (Operational Signals Only):**
  - Emerald (`#10B981`): Healthy stock, approved POs, completed GRNs, settled claims.
  - Amber (`#F59E0B`): Below reorder point, batches expiring within 60 days, pending review.
  - Red (`#EF4444`): Out of stock, overdue 30-day B2B reorders, packaging shortages, validation errors.

## 2. Typography (`Plus Jakarta Sans`)
- **Primary Font:** Load `Plus Jakarta Sans` (`weights: ['400', '500', '600', '700']`) via `next/font/google` in `src/app/layout.tsx` and map to `--font-sans`.
- **Page Greetings & Headers:** Use light/regular display weights (`font-normal` or `font-medium`, `28px`–`32px`, `tracking-[-0.02em]`) paired with a `13px` muted subtitle—avoid heavy `font-extrabold` headings.
- **Numeric Precision (`tabular-nums`):** Apply `tabular-nums` to every stock quantity, batch count, GST percentage, HSN code, SKU code, and rupee (`₹`) amount so table columns align vertically.
- **Density:** Use `13px` (`text-[13px]`) for data table cells and `11px` (`text-[11px] uppercase tracking-wider`) for table column headers.

## 3. Iconography (`@solar-icons/react`)
- **Library Rule:** Import icons exclusively from `@solar-icons/react`. Never install or import `lucide-react` or other icon packs.
- **Forbidden Pattern:** Never wrap icons inside `36×36px` bordered rounded square boxes (`border rounded-lg p-2`).
- **3 Approved Icon Treatments:**
  1. **Sidebar 2×3 Module Grid:** Centered `20px` Solar icon stacked vertically above a `12px` label inside a `~72px` tall `rounded-xl` tile (subtle surface fill when inactive, solid primary fill when active, no heavy borders).
  2. **Inline Lists, Buttons & Table Actions:** Unboxed `16px` `Linear` Solar icons aligned inline to the left of text.
  3. **KPI & Card Header Badges:** Either a tiny `20×20px` (`rounded-md`) soft-tinted square badge containing a `13px` `BoldDuotone` Solar icon beside a KPI metric, or a `28×28px` (`rounded-full`) solid circle badge on card headers.

## 4. Minimal Corner Radii
Enforce this exact 4-tier radius scale across every screen — corners stay tight
and nearly square, never pillowy:
- **`rounded-2xl` (`8px`):** Outer dashboard cards, data table containers, login card, and slide-over drawers.
- **`rounded-xl` (`6px`):** Sidebar 2×3 module tiles, popovers, and the bottom-left split account switcher components.
- **`rounded-lg` (`4px`):** Search inputs, form inputs, select dropdowns, primary/secondary buttons, and interactive table rows.
- **`rounded-md` (`3px`):** Segmented filter tab containers/tabs (`All / Single / Combo`), `StatusPill` chips, and 20×20px KPI badges.
- **`rounded-full`:** Reserved strictly for true circles — staff avatars, 28px card header badges, and status dots. Never use it for rectangles, cards, buttons, inputs, or pills.

## 5. App Shell & Split Account Switcher
- **Left Sidebar Top:** Persistent **2×3 module tile grid** covering the 6 core routes:
  1. Dashboard (`/`)
  2. Inventory (`/inventory`)
  3. Buying & POs (`/procurement`)
  4. Orders & Sales (`/orders`)
  5. Distributors & B2B (`/crm`)
  6. Masters (`/masters`)
- **Left Sidebar Middle:** Compact **Quick Actions** list with unboxed `16px` `Linear` Solar icons (including `Quick Receive (Log New GRN)`).
- **Left Sidebar Footer (Two-Part Split Component):**
  - **Left (`flex-1`, `rounded-xl`, contrasting solid surface):** `32px` rounded initials/avatar badge on the left, **Staff Full Name** (`13px` medium) + **Job Title / Role** (`11px` muted) stacked in the center, and a `⌄` chevron on the right opening a popover showing active location context (`Main Office`) and **Sign Out**.
  - **Right (`44×44px`, `rounded-xl` companion square button):** Light/Dark theme toggle using Solar Sun/Moon icons.

## 6. Standardized Primitives (`src/components/ui/`)
Reuse these 3 wrappers across all modules—never build one-off tables, modals, or badges:
- **`DataTable`:** `rounded-2xl` outer surface, `rounded-md` segmented filter tabs, `rounded-lg` search input, sticky header, `tabular-nums` alignment, and empty/loading states.
- **`SlideOverDrawer`:** Right-anchored `rounded-2xl` panel (`500px`–`720px` width) with backdrop, title/subtitle header, scrollable form body, and sticky footer actions.
- **`StatusPill`:** `rounded-md` chip mapped strictly to Emerald, Amber, Red, or neutral surface tokens.
