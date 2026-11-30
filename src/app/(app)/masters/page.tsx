import { Database } from "lucide-react";

import { ModulePlaceholder } from "@/components/layout/module-placeholder";
import { PageHeader } from "@/components/layout/page-header";

export default function MastersPage() {
  return (
    <div>
      <PageHeader
        title="Masters"
        description="Locations, suppliers, packaging, products, kits and buyers — with auto-provisioned factory and consignment storage locations."
      />
      <ModulePlaceholder
        icon={Database}
        title="Master data is not connected yet"
        description="Supplier, buyer, product and packaging records arrive with the Masters server actions; the auto-provisioning trigger lands in the same migration."
      />
    </div>
  );
}
