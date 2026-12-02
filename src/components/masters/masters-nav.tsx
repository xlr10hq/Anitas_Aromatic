"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MapPin, Package, Truck, type LucideIcon } from "lucide-react";

import { cx } from "@/lib/cx";

interface MastersNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

const ITEMS: readonly MastersNavItem[] = [
  { href: "/masters/locations", label: "Storage Locations", icon: MapPin },
  { href: "/masters/suppliers", label: "Suppliers", icon: Truck },
  { href: "/masters/packaging", label: "Packaging Materials", icon: Package },
];

/** Segmented sub-navigation pinned inside the frosted masters header. */
export function MastersNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Masters sections"
      className="flex w-full max-w-full items-center gap-1 overflow-x-auto rounded-control border border-hairline bg-surface/70 p-1 backdrop-blur-xl xl:w-auto"
    >
      {ITEMS.map((item) => {
        const isActive =
          pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={cx(
              "inline-flex items-center gap-1.5 whitespace-nowrap rounded-[6px] px-3 py-1.5 text-xs font-medium transition-colors",
              isActive
                ? "bg-elevated text-ink shadow-sm ring-1 ring-hairline"
                : "text-muted hover:text-ink",
            )}
          >
            <Icon aria-hidden="true" className="size-3.5" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
