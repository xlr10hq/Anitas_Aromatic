import type { LucideIcon } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";

export interface ModulePlaceholderProps {
  icon: LucideIcon;
  title: string;
  description: string;
}

/**
 * Standard route scaffolding for modules that arrive after the Sprint 0 shell.
 * Renders an explicit empty state instead of sample rows.
 */
export function ModulePlaceholder({ icon, title, description }: ModulePlaceholderProps) {
  return (
    <div className="rounded-card border border-hairline bg-surface">
      <EmptyState icon={icon} title={title} description={description} />
    </div>
  );
}
