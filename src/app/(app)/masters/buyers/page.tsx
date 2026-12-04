import type { Metadata } from "next";

import { BuyersScreen } from "@/components/masters/buyers-screen";
import { formatMasterError } from "@/lib/format-master-error";
import { getMastersAccess } from "@/lib/masters-access";
import { listBuyers } from "@/modules/masters/buyers";
import type { ActionResult, BuyerListItem } from "@/modules/masters/types";

export const metadata: Metadata = {
  title: "Buyers",
};

const LOAD_FALLBACK = "Could not load buyers. Please try again.";

export default async function BuyersPage() {
  const access = await getMastersAccess();
  // RLS hides `buyers` from viewers; skip the doomed query and render the
  // access-restricted state instead.
  const canRead = access.role === "admin" || access.role === "editor";

  const result = canRead
    ? await listBuyers().catch(
        (): ActionResult<BuyerListItem[]> => ({ data: null, error: LOAD_FALLBACK }),
      )
    : { data: [] as BuyerListItem[], error: null };

  return (
    <BuyersScreen
      initialRows={result.data ?? []}
      initialError={result.error ? formatMasterError(result.error, LOAD_FALLBACK) : null}
      canManage={access.canManage}
      canRead={canRead}
    />
  );
}
