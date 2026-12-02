import type { Metadata } from "next";

import { LocationsScreen } from "@/components/masters/locations-screen";
import { getMastersAccess } from "@/modules/masters/access";
import { listStorageLocations } from "@/modules/masters/locations";

export const metadata: Metadata = {
  title: "Storage Locations",
};

export default async function StorageLocationsPage() {
  const [result, access] = await Promise.all([
    listStorageLocations(),
    getMastersAccess(),
  ]);

  return (
    <LocationsScreen
      initialRows={result.data ?? []}
      initialError={result.error}
      canManage={access.canManage}
    />
  );
}
