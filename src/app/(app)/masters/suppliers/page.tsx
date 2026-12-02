import type { Metadata } from "next";

import { SuppliersScreen } from "@/components/masters/suppliers-screen";
import { getMastersAccess } from "@/modules/masters/access";
import { listSuppliers } from "@/modules/masters/suppliers";
import type { SupplierListItem } from "@/modules/masters/types";

export const metadata: Metadata = {
  title: "Suppliers",
};

export default async function SuppliersPage() {
  const access = await getMastersAccess();

  const result = access.canReadSuppliers
    ? await listSuppliers()
    : { data: [] as SupplierListItem[], error: null };

  return (
    <SuppliersScreen
      initialRows={result.data ?? []}
      initialError={result.error}
      canManage={access.canManage}
      canReadSuppliers={access.canReadSuppliers}
    />
  );
}
