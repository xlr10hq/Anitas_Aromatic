import type { Metadata } from "next";

import { MastersAccessRestricted } from "@/components/masters/access-restricted";
import { OnboardingScreen } from "@/components/onboarding/onboarding-screen";
import { PageHeader } from "@/components/layout/page-header";
import { formatMasterError } from "@/lib/format-master-error";
import { getMastersAccess } from "@/lib/masters-access";
import { listPackagingMaterials } from "@/modules/masters/packaging";
import { listProducts } from "@/modules/masters/products";
import { listStorageLocations } from "@/modules/masters/locations";
import type {
  ActionResult,
  PackagingMaterialListItem,
  ProductListItem,
} from "@/modules/masters/types";
import type { StorageLocationRow } from "@/types/database";

export const metadata: Metadata = {
  title: "Bulk Onboarding",
};

const LOCATIONS_FALLBACK = "Could not load storage locations.";
const PRODUCTS_FALLBACK = "Could not load products.";
const PACKAGING_FALLBACK = "Could not load packaging materials.";

export default async function OnboardingPage() {
  const access = await getMastersAccess();

  if (!access.canManage) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Onboarding"
          title="Bulk onboarding"
          description="Seed masters from Excel and post opening stock before the first purchase order."
        />
        <MastersAccessRestricted
          title="Bulk onboarding is admin-only"
          description="Excel imports and opening stock write to the ledger, so they are limited to admins. Ask an admin to run onboarding."
        />
      </div>
    );
  }

  const [locationsResult, productsResult, packagingResult] = await Promise.all([
    listStorageLocations({ is_active: true }).catch(
      (): ActionResult<StorageLocationRow[]> => ({ data: null, error: LOCATIONS_FALLBACK }),
    ),
    listProducts({ is_active: true }).catch(
      (): ActionResult<ProductListItem[]> => ({ data: null, error: PRODUCTS_FALLBACK }),
    ),
    listPackagingMaterials({ is_active: true }).catch(
      (): ActionResult<PackagingMaterialListItem[]> => ({ data: null, error: PACKAGING_FALLBACK }),
    ),
  ]);

  const loadError = [
    locationsResult.error ? formatMasterError(locationsResult.error, LOCATIONS_FALLBACK) : null,
    productsResult.error ? formatMasterError(productsResult.error, PRODUCTS_FALLBACK) : null,
    packagingResult.error
      ? formatMasterError(packagingResult.error, PACKAGING_FALLBACK)
      : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <OnboardingScreen
      locations={locationsResult.data ?? []}
      products={productsResult.data ?? []}
      packagingMaterials={packagingResult.data ?? []}
      loadError={loadError || null}
    />
  );
}
