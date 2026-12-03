import type { Metadata } from "next";

import { PackagingScreen } from "@/components/masters/packaging-screen";
import { formatMasterError } from "@/lib/format-master-error";
import { getMastersAccess } from "@/lib/masters-access";
import { listPackagingMaterials } from "@/modules/masters/packaging";
import { listSuppliers } from "@/modules/masters/suppliers";
import type { ActionResult, SupplierListItem } from "@/modules/masters/types";

export const metadata: Metadata = {
  title: "Packaging Materials",
};

const SUPPLIER_FALLBACK = "Could not load suppliers for the primary supplier picker.";
const PACKAGING_FALLBACK = "Could not load packaging materials. Please try again.";

export default async function PackagingMaterialsPage() {
  const access = await getMastersAccess();

  // Viewers/editors cannot create or edit packaging records, so the supplier
  // picker is only needed for admins. Fetching it for everyone would surface an
  // RLS error for viewers.
  const [packagingResult, supplierResult] = await Promise.all([
    listPackagingMaterials(),
    access.canManage
      ? listSuppliers().catch(
          (): ActionResult<SupplierListItem[]> => ({ data: null, error: SUPPLIER_FALLBACK }),
        )
      : Promise.resolve<ActionResult<SupplierListItem[]>>({ data: [], error: null }),
  ]);

  return (
    <PackagingScreen
      initialRows={packagingResult.data ?? []}
      initialSuppliers={supplierResult.data ?? []}
      initialSupplierError={
        supplierResult.error ? formatMasterError(supplierResult.error, SUPPLIER_FALLBACK) : null
      }
      initialError={
        packagingResult.error ? formatMasterError(packagingResult.error, PACKAGING_FALLBACK) : null
      }
      canManage={access.canManage}
    />
  );
}
