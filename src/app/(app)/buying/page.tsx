import { ClipboardListIcon } from "@solar-icons/react/linear";

import { ModulePlaceholder } from "@/components/layout/module-placeholder";
import { PageHeader } from "@/components/layout/page-header";

export default function BuyingPage() {
  return (
    <div>
      <PageHeader
        title="Buying & POs"
        description="Reorder queue, purchase orders and GRN receiving. Gate 1 approvals and Gate 2 receiving will be enforced here."
      />
      <ModulePlaceholder
        icon={ClipboardListIcon}
        title="Procurement is not connected yet"
        description="PO drafting, admin approval (Gate 1) and manual GRN entry (Gate 2) arrive with the procurement server actions."
      />
    </div>
  );
}
