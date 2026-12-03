"use client";

import { useEffect, useRef, useState } from "react";
import { AltArrowDownIcon, CheckCircleIcon, MapPointIcon } from "@solar-icons/react/linear";

import { cx } from "@/lib/cx";
import { WORKSPACES } from "@/lib/navigation";

/**
 * Multi-workspace switcher. Sprint 0 only carries the structural workspaces
 * from AGENTS.md §5; it is replaced by real `storage_locations` rows later.
 */
export function WorkspaceSwitcher() {
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState(WORKSPACES[0].id);
  const containerRef = useRef<HTMLDivElement>(null);

  const active = WORKSPACES.find((workspace) => workspace.id === activeId) ?? WORKSPACES[0];

  useEffect(() => {
    if (!open) {
      return;
    }

    function handlePointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink transition-colors hover:bg-elevated"
      >
        <MapPointIcon aria-hidden="true" size={16} className="text-muted" />
        <span className="max-w-[10rem] truncate font-medium">{active.label}</span>
        <AltArrowDownIcon
          aria-hidden="true"
          size={16}
          className={cx("text-muted transition-transform", open && "rotate-180")}
        />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label="Switch workspace"
          className="animate-pop-in absolute start-0 top-full z-40 mt-2 w-64 overflow-hidden rounded-xl border border-hairline bg-surface p-1 shadow-drawer"
        >
          <p className="px-2.5 py-2 text-[10px] font-medium uppercase tracking-wider text-muted">
            Workspace
          </p>
          {WORKSPACES.map((workspace) => {
            const isActive = workspace.id === active.id;
            return (
              <button
                key={workspace.id}
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                onClick={() => {
                  setActiveId(workspace.id);
                  setOpen(false);
                }}
                className="flex w-full items-start gap-2 rounded-control px-2.5 py-2 text-start transition-colors hover:bg-elevated"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-ink">{workspace.label}</span>
                  <span className="block truncate text-[11px] text-muted">{workspace.detail}</span>
                </span>
                {isActive ? (
                  <CheckCircleIcon aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-ink" />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
