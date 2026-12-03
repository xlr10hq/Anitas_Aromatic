"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Icon } from "@solar-icons/react/lib/types";
import {
  BoxIcon,
  MapPointIcon,
  TagHorizontalIcon,
  TicketIcon,
  TruckIcon,
  UsersGroupRoundedIcon,
} from "@solar-icons/react/linear";

import { cx } from "@/lib/cx";

interface MastersNavItem {
  href: string;
  label: string;
  icon: Icon;
}

const ITEMS: readonly MastersNavItem[] = [
  { href: "/masters/locations", label: "Storage Locations", icon: MapPointIcon },
  { href: "/masters/suppliers", label: "Suppliers", icon: TruckIcon },
  { href: "/masters/packaging", label: "Packaging Materials", icon: TagHorizontalIcon },
];

const UPCOMING: readonly { label: string; icon: Icon }[] = [
  { label: "Products", icon: BoxIcon },
  { label: "Buyers", icon: UsersGroupRoundedIcon },
  { label: "Offers", icon: TicketIcon },
];

/** Segmented sub-navigation for the masters directory. */
export function MastersNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Masters sections"
      className="flex w-full max-w-full flex-wrap items-center gap-1 overflow-x-auto rounded-full border border-hairline bg-surface p-1"
    >
      {ITEMS.map((item) => {
        const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
        const IconComponent = item.icon;

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={cx(
              "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
              isActive
                ? "bg-action text-action-ink"
                : "text-muted hover:bg-elevated hover:text-ink",
            )}
          >
            <IconComponent aria-hidden="true" size={16} />
            {item.label}
          </Link>
        );
      })}

      {UPCOMING.map((item) => {
        const IconComponent = item.icon;

        return (
          <span
            key={item.label}
            aria-disabled="true"
            title="Arrives in a later masters sprint"
            className="inline-flex cursor-not-allowed items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium text-muted"
          >
            <IconComponent aria-hidden="true" size={16} />
            {item.label}
            <span className="text-[10px] uppercase tracking-wider">Soon</span>
          </span>
        );
      })}
    </nav>
  );
}
