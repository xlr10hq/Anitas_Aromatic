import {
  Boxes,
  ClipboardList,
  Database,
  Handshake,
  LayoutDashboard,
  ReceiptText,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
}

/** The six persistent primary destinations from AGENTS.md §5. */
export const PRIMARY_NAV: readonly NavItem[] = [
  {
    href: "/dashboard",
    label: "Dashboard",
    description: "Stock health, reorder pressure and open claims at a glance.",
    icon: LayoutDashboard,
  },
  {
    href: "/inventory",
    label: "Inventory",
    description: "Location-wise stock balances, batches and FEFO expiry.",
    icon: Boxes,
  },
  {
    href: "/buying",
    label: "Buying & POs",
    description: "Reorder queue, purchase orders and GRN receiving.",
    icon: ClipboardList,
  },
  {
    href: "/orders",
    label: "Orders & Sales",
    description: "Order capture, offers and FEFO dispatch.",
    icon: ReceiptText,
  },
  {
    href: "/distributors",
    label: "Distributors & B2B",
    description: "Monthly margin claims and the 30-day reorder tracker.",
    icon: Handshake,
  },
  {
    href: "/masters",
    label: "Masters",
    description: "Locations, suppliers, packaging, products, kits and buyers.",
    icon: Database,
  },
];

export interface Workspace {
  id: string;
  label: string;
  detail: string;
}

/** Structural workspaces only — real location data arrives with the Masters sprint. */
export const WORKSPACES: readonly Workspace[] = [
  { id: "main-office", label: "Main Office", detail: "Central receiving & dispatch" },
  { id: "factory", label: "Factory Packaging", detail: "Manufacturer packaging store" },
];

/** Location chips pinned to the sidebar footer (AGENTS.md §5). */
export const LOCATION_TAGS: readonly string[] = [
  "Main Office",
  "Factory Packaging",
  "Monthly Claims",
];
