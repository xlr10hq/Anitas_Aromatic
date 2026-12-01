import { UsersGroupRoundedIcon } from "@solar-icons/react/linear";

import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export default function CrmPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Distributors & B2B"
        description="Distributor monthly claims and the 30-day B2B reorder tracker."
      />
      <EmptyState
        icon={<UsersGroupRoundedIcon size={16} aria-hidden />}
        title="CRM screens land in Sprint 6"
        description="Margin variances between base and final discount settle monthly here, and B2B buyers get a rolling 30-day reorder due date on every dispatch."
      />
    </div>
  );
}
