import type { Metadata } from "next";

import { PackagingScreen } from "@/components/masters/packaging-screen";
import { getMastersAccess } from "@/lib/masters-access";
import { listPackagingMaterials } from "@/modules/masters/packaging";
import { listSuppliers } from "@/modules/masters/suppliers";
import type { SupplierListItem } from "@/modules/masters/types";

export const metadata: Metadata = {
  title: "Packaging Materials",
};

export default async function PackagingMaterialsPage() {
  const access = await getMastersAccess();

  // Viewers cannot read suppliers; the packaging rows still come back with a
  // `null` default supplier, so only admins/editors need the supplier list.
  const [packagingResult, supplierRows] = await Promise.all([
    listPackagingMaterials(),
    access.canReadSuppliers
      ? listSuppliers().then((result) => result.data ?? [])
      : Promise.resolve([] as SupplierListItem[]),
  ]);

  return (
    <PackagingScreen
      initialRows={packagingResult.data ?? []}
      initialSuppliers={supplierRows}
      initialError={packagingResult.error}
      canManage={access.canManage}
    />
  );
}
