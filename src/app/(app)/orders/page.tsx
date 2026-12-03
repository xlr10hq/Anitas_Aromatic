import { BillListIcon } from "@solar-icons/react/linear";

import { ModulePlaceholder } from "@/components/layout/module-placeholder";
import { PageHeader } from "@/components/layout/page-header";

export default function OrdersPage() {
  return (
    <div>
      <PageHeader
        title="Orders & Sales"
        description="Order capture, offer pricing and FEFO dispatch. Billed and free quantities are deducted together; pricing applies to billed quantity only."
      />
      <ModulePlaceholder
        icon={BillListIcon}
        title="Order capture is not connected yet"
        description="Pricing, offers and FEFO batch suggestions arrive with the orders server actions."
      />
    </div>
  );
}
