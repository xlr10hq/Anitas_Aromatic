import type { Metadata } from "next";

import { PackagingScreen } from "@/components/masters/packaging-screen";
import { getMastersAccess } from "@/modules/masters/access";
import { listPackagingMaterials } from "@/modules/masters/packaging";
import { listSuppliers } from "@/modules/masters/suppliers";

export const metadata: Metadata = {
  title: "Packaging Materials",
};

export default async function PackagingMaterialsPage() {
  const [packagingResult, supplierResult, access] = await Promise.all([
    listPackagingMaterials(),
    listSuppliers(),
    getMastersAccess(),
  ]);

  return (
    <PackagingScreen
      initialRows={packagingResult.data ?? []}
      initialSuppliers={supplierResult.data ?? []}
      initialError={packagingResult.error}
      canManage={access.canManage}
    />
  );
}
