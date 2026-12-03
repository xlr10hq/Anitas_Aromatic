import { LockKeyholeMinimalisticIcon } from "@solar-icons/react/linear";

import { EmptyState } from "@/components/ui/empty-state";

export interface MastersAccessRestrictedProps {
  title: string;
  description: string;
}

/** Shown when the signed-in role has no RLS read access to a master. */
export function MastersAccessRestricted({
  title,
  description,
}: MastersAccessRestrictedProps) {
  return (
    <div className="rounded-card border border-hairline bg-surface">
      <EmptyState icon={LockKeyholeMinimalisticIcon} title={title} description={description} />
    </div>
  );
}
