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
  { href: "/masters/products", label: "Products", icon: BoxIcon },
];

const UPCOMING: readonly { label: string; icon: Icon }[] = [
  { label: "Buyers", icon: UsersGroupRoundedIcon },
  { label: "Offers", icon: TicketIcon },
];

/** Segmented sub-navigation for the masters directory. */
export function MastersNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Masters sections"
      className="inline-flex max-w-full items-center gap-1 overflow-x-auto whitespace-nowrap rounded-full border border-hairline bg-surface p-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
              "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors",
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
            className="inline-flex shrink-0 cursor-not-allowed items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium text-muted"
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
