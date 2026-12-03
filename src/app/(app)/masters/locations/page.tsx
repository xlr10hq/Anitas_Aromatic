import type { Metadata } from "next";

import { LocationsScreen } from "@/components/masters/locations-screen";
import { formatMasterError } from "@/lib/format-master-error";
import { getMastersAccess } from "@/lib/masters-access";
import { listStorageLocations } from "@/modules/masters/locations";

export const metadata: Metadata = {
  title: "Storage Locations",
};

const LOAD_FALLBACK = "Could not load storage locations. Please try again.";

export default async function StorageLocationsPage() {
  const [result, access] = await Promise.all([listStorageLocations(), getMastersAccess()]);

  return (
    <LocationsScreen
      initialRows={result.data ?? []}
      initialError={result.error ? formatMasterError(result.error, LOAD_FALLBACK) : null}
      canManage={access.canManage}
    />
  );
}
