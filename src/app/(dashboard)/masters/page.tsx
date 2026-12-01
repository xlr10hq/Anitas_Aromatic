import { SettingsIcon } from "@solar-icons/react/linear";

import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export default function MastersPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Masters"
        description="Locations, suppliers, packaging, products, kits, buyers, and offers."
      />
      <EmptyState
        icon={<SettingsIcon size={16} aria-hidden />}
        title="Master screens land in Sprint 1"
        description="Supplier and distributor storage locations are already auto-provisioned by the database. The masters tables and drawers mount on this route next."
      />
    </div>
  );
}
