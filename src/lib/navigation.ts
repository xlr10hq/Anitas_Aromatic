import type { Icon } from "@solar-icons/react/lib/types";
import {
  BagIcon,
  BoxIcon,
  ClipboardListIcon,
  DatabaseIcon,
  UsersGroupRoundedIcon,
  WidgetIcon,
} from "@solar-icons/react/linear";

export interface NavItem {
  href: string;
  /** Full label used in lists and dialogs. */
  label: string;
  /** Short label used inside the 2x3 sidebar tiles. */
  tileLabel: string;
  description: string;
  icon: Icon;
}

/** The six persistent primary destinations from AGENTS.md §5. */
export const PRIMARY_NAV: readonly NavItem[] = [
  {
    href: "/dashboard",
    label: "Dashboard",
    tileLabel: "Dashboard",
    description: "Stock health, reorder pressure and open claims at a glance.",
    icon: WidgetIcon,
  },
  {
    href: "/inventory",
    label: "Inventory",
    tileLabel: "Inventory",
    description: "Location-wise stock balances, batches and FEFO expiry.",
    icon: BoxIcon,
  },
  {
    href: "/buying",
    label: "Buying & POs",
    tileLabel: "Buying",
    description: "Reorder queue, purchase orders and GRN receiving.",
    icon: ClipboardListIcon,
  },
  {
    href: "/orders",
    label: "Orders & Sales",
    tileLabel: "Orders",
    description: "Order capture, offers and FEFO dispatch.",
    icon: BagIcon,
  },
  {
    href: "/distributors",
    label: "Distributors & B2B",
    tileLabel: "B2B",
    description: "Monthly margin claims and the 30-day reorder tracker.",
    icon: UsersGroupRoundedIcon,
  },
  {
    href: "/masters",
    label: "Masters",
    tileLabel: "Masters",
    description: "Locations, suppliers, packaging, products, kits and buyers.",
    icon: DatabaseIcon,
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
