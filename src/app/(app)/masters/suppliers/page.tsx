import type { Metadata } from "next";

import { SuppliersScreen } from "@/components/masters/suppliers-screen";
import { formatMasterError } from "@/lib/format-master-error";
import { getMastersAccess } from "@/lib/masters-access";
import { listSuppliers } from "@/modules/masters/suppliers";
import type { SupplierListItem } from "@/modules/masters/types";

export const metadata: Metadata = {
  title: "Suppliers",
};

const LOAD_FALLBACK = "Could not load suppliers. Please try again.";

export default async function SuppliersPage() {
  const access = await getMastersAccess();

  // RLS hides `suppliers` from viewers; skip the doomed query and render the
  // access-restricted empty state instead.
  const result = access.canReadSuppliers
    ? await listSuppliers()
    : { data: [] as SupplierListItem[], error: null };

  return (
    <SuppliersScreen
      initialRows={result.data ?? []}
      initialError={result.error ? formatMasterError(result.error, LOAD_FALLBACK) : null}
      canManage={access.canManage}
      canReadSuppliers={access.canReadSuppliers}
    />
  );
}
