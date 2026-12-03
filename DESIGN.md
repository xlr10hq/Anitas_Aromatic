# DESIGN.md — Anita's Aromatics ERP UI System

This file is the single source of truth for all frontend components, layouts, and styles. Read this file before creating or modifying any file in `src/app/` or `src/components/`.

---

## 1. Color Token Policy (Locked Until Sprint 9)
- Never hardcode hex colors (`#fff`, `#000`, `bg-zinc-900`, etc.) in components. Always reference the semantic CSS variables defined in `src/app/globals.css`.
- Keep existing Light & Dark tokens intact until the Sprint 9 visual overhaul:
  - **Light Mode:** `#FAFAFA` canvas, `#F4F4F5` sidebar, `#FFFFFF` card/drawer surface, `#FFFFFF` elevated/active surface, `#E4E4E7` hairline border, `#09090B` primary text, `#71717A` muted text, `#18181B` primary action button (`#FFFFFF` text).
  - **Dark Mode:** `#0E0E10` canvas, `#141416` sidebar, `#18181B` card/drawer surface, `#222226` elevated/active surface, `#27272A` hairline border, `#FAFAFA` primary text, `#8E8E93` muted text, `#FAFAFA` primary action button (`#09090B` text).

### Semantic Status Colors (Operational Signals Only)
| Signal | Color Token | Hex Code | Operational Context / Triggers |
| :--- | :--- | :--- | :--- |
| **Healthy** | Emerald | `#10B981` | Healthy stock levels, approved POs, completed GRNs, settled claims. |
| **Warning** | Amber | `#F59E0B` | Below reorder point, batches expiring within 60 days, B2B reorders due within 7 days, pending review. |
| **Critical** | Red | `#EF4444` | Out of stock, overdue 30-day B2B reorders, factory packaging shortages, validation errors. |

---

## 2. Typography (Plus Jakarta Sans)
- **Primary Font:** Load `Plus Jakarta Sans` (weights: 400, 500, 600, 700) via `next/font/google` in `src/app/layout.tsx` and map to `--font-sans`.
- **Page Greetings & Headers:** Use light/regular display weights (`font-normal` or `font-medium`, `28px–32px`, `tracking-[-0.02em]`) paired with a `13px` muted subtitle — avoid heavy `font-extrabold` headings.
- **Numeric Precision (`tabular-nums`):** Apply `tabular-nums` (`tnum` / `inr` utilities) to every stock quantity, batch count, GST percentage, HSN code, SKU code, and rupee (`₹`) amount so table columns align vertically.
- **Density:** Use `13px` (`text-[13px]`) for data table cells and `11px` (`text-[11px] uppercase tracking-wider`) for table column headers.

---

## 3. Iconography (`@solar-icons/react`)
- **Library Rule:** Import icons exclusively from `@solar-icons/react`. Never install or import `lucide-react` or other icon packs.
- **Forbidden Pattern:** Never wrap icons inside `36x36px` bordered rounded square boxes (`border rounded-lg p-2`).

### 3 Approved Icon Treatments
| Treatment | Context | Implementation Specifications |
| :--- | :--- | :--- |
| **Module Tile** | Sidebar 2x3 Grid | Centered `20px` Solar icon stacked vertically above a `12px` label inside a `~72px` tall `rounded-xl` tile (subtle surface fill when inactive, solid primary fill when active, no heavy borders). |
| **Inline List** | Lists, Buttons & Table Actions | Unboxed `16px` Linear Solar icons aligned inline to the left of text. |
| **Badge Accent** | KPI & Card Headers | Either a tiny `20x20px` (`rounded-md`) soft-tinted square badge containing a `13px` BoldDuotone Solar icon beside a KPI metric, or a `28x28px` (`rounded-full`) solid circle badge on card headers. |

---

## 4. Hierarchical Corner Radii
Enforce this exact 4-tier radius scale across every screen:
| Radius Class | Metric | Applied UI Elements |
| :--- | :--- | :--- |
| `rounded-2xl` | `16px` | Outer dashboard cards, data table containers, login card, and slide-over drawers. |
| `rounded-xl` | `12px–14px` | Sidebar 2x3 module tiles and the bottom-left split account switcher components. |
| `rounded-lg` | `10px` | Search inputs, form inputs, select dropdowns, primary/secondary buttons, and interactive table rows. |
| `rounded-full` | `9999px` | Segmented filter tabs (`All` / `Single` / `Combo`), `StatusPill` badges, and `28px` circular card header badges. |

---

## 5. App Shell & Split Account Switcher
- **Left Sidebar Top:** Persistent 2x3 module tile grid covering the 6 core routes:
  1. Dashboard (`/dashboard`)
  2. Inventory (`/inventory`)
  3. Buying & POs (`/buying`)
  4. Orders & Sales (`/orders`)
  5. Distributors & B2B (`/distributors`)
  6. Masters (`/masters`)
- **Left Sidebar Middle:** Compact Quick Actions list with unboxed `16px` Linear Solar icons (including Quick Receive / Log New GRN).
- **Left Sidebar Footer (Two-Part Split Component):**
  - **Left Component** (`flex-1`, `rounded-xl`, contrasting solid surface): `32px` rounded initials/avatar badge on the left, Staff Full Name (`13px` medium) + Job Title / Role (`11px` muted) stacked in the center, and a chevron on the right opening a popover showing active location context (Main Office) and Sign Out.
  - **Right Component** (`44x44px`, `rounded-xl` companion square button): Light/Dark theme toggle using Solar Sun/Moon icons.

---

## 6. Standardized Primitives (`src/components/ui/`)
Reuse these 3 wrappers across all modules — never build one-off tables, modals, or badges:
- **`DataTable`:** `rounded-2xl` outer surface, `rounded-full` segmented filter tabs, `rounded-lg` search input, sticky header, `tabular-nums` alignment, pagination, and empty/loading states.
- **`SlideOverDrawer`:** Right-anchored `rounded-2xl` panel (`500px–720px` width) with blurred backdrop, title/subtitle header, scrollable form body, Escape close, focus trap, and sticky footer actions.
- **`StatusPill`:** `rounded-full` pill mapped strictly to Emerald, Amber, Red, or neutral surface tokens.
