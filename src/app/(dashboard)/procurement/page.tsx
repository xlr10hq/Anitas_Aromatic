import { CartLargeIcon } from "@solar-icons/react/linear";

import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export default function ProcurementPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Buying & POs"
        description="Reorder queue, admin-approved purchase orders, and GRN receiving with packaging deduction previews."
      />
      <EmptyState
        icon={<CartLargeIcon size={16} aria-hidden />}
        title="Procurement screens land in Sprint 3"
        description="Gate 1 (PO approval) and Gate 2 (GRN receiving) plug into this route. PDF generation stays client-side so Worker requests stay inside the CPU budget."
      />
    </div>
  );
}
