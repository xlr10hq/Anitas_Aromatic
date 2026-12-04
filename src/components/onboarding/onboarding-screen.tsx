import type {
  PackagingMaterialListItem,
  ProductListItem,
} from "@/modules/masters/types";
import type { StorageLocationRow } from "@/types/database";

import { BulkImportPanel } from "@/components/onboarding/bulk-import-panel";
import { OpeningStockForm } from "@/components/onboarding/opening-stock-form";
import { PageHeader } from "@/components/layout/page-header";

export interface OnboardingScreenProps {
  locations: StorageLocationRow[];
  products: ProductListItem[];
  packagingMaterials: PackagingMaterialListItem[];
  loadError: string | null;
}

/**
 * Admin workspace that pairs the browser-side Excel importer with the opening
 * stock form. Both panels talk to the onboarding server actions.
 */
export function OnboardingScreen({
  locations,
  products,
  packagingMaterials,
  loadError,
}: OnboardingScreenProps) {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Onboarding"
        title="Bulk onboarding"
        description="Seed masters from Excel and post opening stock before the first purchase order, with row-level validation before anything is written."
      />
      <BulkImportPanel />
      <OpeningStockForm
        locations={locations}
        products={products}
        packagingMaterials={packagingMaterials}
        loadError={loadError}
      />
    </div>
  );
}
