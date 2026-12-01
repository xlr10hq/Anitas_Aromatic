import { BoxIcon } from "@solar-icons/react/linear";

import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export default function InventoryPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Inventory"
        description="Location-wise stock balances, transfers, kit assembly, and manual adjustments."
      />
      <EmptyState
        icon={<BoxIcon size={16} aria-hidden />}
        title="Inventory screens land in Sprint 1"
        description="The shell, primitives, and FEFO-aware data layer are ready. Location tabs, the stock ledger table, and the adjustment drawer plug in here next."
      />
    </div>
  );
}
