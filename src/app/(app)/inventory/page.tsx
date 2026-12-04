import type { Metadata } from "next";

import { InventoryScreen } from "@/components/inventory/inventory-screen";
import { formatMasterError } from "@/lib/format-master-error";
import { getMastersAccess } from "@/lib/masters-access";
import { listPackagingMaterials } from "@/modules/masters/packaging";
import { listStorageLocations } from "@/modules/masters/locations";
import { listFactoryPackagingBalances } from "@/modules/procurement/transfers";
import type {
  ActionResult,
  FactoryPackagingBalanceGroup,
} from "@/modules/procurement/types";
import type {
  PackagingMaterialListItem,
} from "@/modules/masters/types";
import type { StorageLocationRow } from "@/types/database";

export const metadata: Metadata = {
  title: "Inventory",
};

const BALANCES_FALLBACK = "Could not load factory packaging balances. Please try again.";
const LOCATIONS_FALLBACK = "Could not load locations for the transfer drawer.";
const MATERIALS_FALLBACK = "Could not load packaging materials for the transfer drawer.";

export default async function InventoryPage() {
  const access = await getMastersAccess();
  const canTransfer = access.role === "admin" || access.role === "editor";

  const [balancesResult, locationsResult, materialsResult] = await Promise.all([
    listFactoryPackagingBalances().catch(
      (): ActionResult<FactoryPackagingBalanceGroup[]> => ({
        data: null,
        error: BALANCES_FALLBACK,
      }),
    ),
    canTransfer
      ? listStorageLocations({ is_active: true }).catch(
          (): ActionResult<StorageLocationRow[]> => ({ data: null, error: LOCATIONS_FALLBACK }),
        )
      : Promise.resolve<ActionResult<StorageLocationRow[]>>({ data: [], error: null }),
    canTransfer
      ? listPackagingMaterials({ is_active: true }).catch(
          (): ActionResult<PackagingMaterialListItem[]> => ({
            data: null,
            error: MATERIALS_FALLBACK,
          }),
        )
      : Promise.resolve<ActionResult<PackagingMaterialListItem[]>>({ data: [], error: null }),
  ]);

  const error = [
    balancesResult.error ? formatMasterError(balancesResult.error, BALANCES_FALLBACK) : null,
    locationsResult.error ? formatMasterError(locationsResult.error, LOCATIONS_FALLBACK) : null,
    materialsResult.error ? formatMasterError(materialsResult.error, MATERIALS_FALLBACK) : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <InventoryScreen
      groups={balancesResult.data ?? []}
      locations={locationsResult.data ?? []}
      packagingMaterials={materialsResult.data ?? []}
      canTransfer={canTransfer}
      initialError={error || null}
    />
  );
}
