"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";

import { cn } from "@/lib/cn";

import { MODULE_NAV, isModuleActive } from "./navigation";

/**
 * DESIGN.md §3.1 / §5 — the sidebar 2×3 module grid.
 * Each tile is a ~72px tall `rounded-xl` surface with a centered 20px Solar
 * Linear icon stacked above a 12px label: subtle fill when inactive, solid
 * primary fill when active, and no heavy borders.
 */
export function ModuleGrid() {
  const pathname = usePathname();

  return (
    <nav aria-label="Modules" className="grid grid-cols-3 gap-2">
      {MODULE_NAV.map(({ href, label, icon: Icon }) => {
        const isActive = isModuleActive(pathname, href);

        return (
          <Link
            key={href}
            href={href}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-xl px-1 py-2 text-center transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action/25",
              isActive
                ? "bg-action text-action-foreground"
                : "bg-surface text-muted hover:bg-elevated hover:text-ink",
            )}
          >
            <Icon size={20} aria-hidden />
            <span className="text-[12px] leading-[1.25]">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
