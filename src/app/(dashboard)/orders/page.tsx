import { Bag5Icon } from "@solar-icons/react/linear";

import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export default function OrdersPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Orders & Sales"
        description="Order creation, offer pricing, billed vs. free splits, and FEFO dispatch."
      />
      <EmptyState
        icon={<Bag5Icon size={16} aria-hidden />}
        title="Order screens land in Sprint 4"
        description="Pricing always uses batch MRP on billed quantity, while stock deduction covers billed plus free quantity. This route hosts the order drawer and dispatch queue."
      />
    </div>
  );
}
