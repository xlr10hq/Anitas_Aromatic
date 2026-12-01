import type { IconProps } from "@solar-icons/react/lib/types";
import {
  AltArrowDownIcon,
  Bag5Icon,
  BagCheckIcon,
  BoxIcon,
  CartLargeIcon,
  CartPlusIcon,
  DocumentAddIcon,
  HomeIcon,
  SettingsIcon,
  TransferHorizontalIcon,
  UsersGroupRoundedIcon,
} from "@solar-icons/react/linear";
import type { ComponentType } from "react";

export type NavIcon = ComponentType<IconProps>;

export type ModuleNavItem = {
  href: string;
  label: string;
  icon: NavIcon;
};

/**
 * DESIGN.md §5 — the six core routes of the sidebar 2×3 module grid.
 * Order is intentional and should not be reshuffled.
 */
export const MODULE_NAV: readonly ModuleNavItem[] = [
  { href: "/", label: "Dashboard", icon: HomeIcon },
  { href: "/inventory", label: "Inventory", icon: BoxIcon },
  { href: "/procurement", label: "Buying & POs", icon: CartLargeIcon },
  { href: "/orders", label: "Orders & Sales", icon: Bag5Icon },
  { href: "/crm", label: "Distributors & B2B", icon: UsersGroupRoundedIcon },
  { href: "/masters", label: "Masters", icon: SettingsIcon },
];

export type QuickActionItem = {
  href: string;
  label: string;
  icon: NavIcon;
};

/** Compact Quick Actions list below the module grid. */
export const QUICK_ACTIONS: readonly QuickActionItem[] = [
  { href: "/procurement", label: "Quick Receive (Log New GRN)", icon: DocumentAddIcon },
  { href: "/procurement", label: "Raise Purchase Order", icon: CartPlusIcon },
  { href: "/orders", label: "New Sales Order", icon: BagCheckIcon },
  { href: "/inventory", label: "Log Stock Transfer", icon: TransferHorizontalIcon },
];

/** Shown in the account switcher popover; swap for the real location context later. */
export const ACTIVE_LOCATION_NAME = "Main Office";

export const ROLE_LABELS = {
  admin: "Administrator",
  editor: "Editor",
  viewer: "Viewer",
} as const;

/** Dashboard (`/`) only matches exactly; every other module matches its subtree. */
export function isModuleActive(pathname: string, href: string): boolean {
  if (href === "/") {
    return pathname === "/";
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}
