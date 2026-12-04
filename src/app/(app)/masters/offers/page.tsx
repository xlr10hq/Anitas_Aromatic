import type { Metadata } from "next";

import { OffersScreen } from "@/components/masters/offers-screen";
import { formatMasterError } from "@/lib/format-master-error";
import { getMastersAccess } from "@/lib/masters-access";
import { listOffers } from "@/modules/masters/offers";
import { listProducts } from "@/modules/masters/products";
import type {
  ActionResult,
  OfferListItem,
  ProductListItem,
} from "@/modules/masters/types";

export const metadata: Metadata = {
  title: "Offers",
};

const OFFERS_FALLBACK = "Could not load offers. Please try again.";
const PRODUCTS_FALLBACK = "Could not load products for the offer picker.";

export default async function OffersPage() {
  const access = await getMastersAccess();
  // RLS hides `offers` from viewers; skip the doomed query and render the
  // access-restricted state instead.
  const canRead = access.role === "admin" || access.role === "editor";

  const [offersResult, productsResult] = await Promise.all([
    canRead
      ? listOffers().catch(
          (): ActionResult<OfferListItem[]> => ({ data: null, error: OFFERS_FALLBACK }),
        )
      : Promise.resolve<ActionResult<OfferListItem[]>>({ data: [], error: null }),
    // Only the admin drawer needs the product picker.
    access.canManage
      ? listProducts().catch(
          (): ActionResult<ProductListItem[]> => ({ data: null, error: PRODUCTS_FALLBACK }),
        )
      : Promise.resolve<ActionResult<ProductListItem[]>>({ data: [], error: null }),
  ]);

  return (
    <OffersScreen
      initialRows={offersResult.data ?? []}
      initialError={
        offersResult.error ? formatMasterError(offersResult.error, OFFERS_FALLBACK) : null
      }
      products={productsResult.data ?? []}
      productError={
        productsResult.error
          ? formatMasterError(productsResult.error, PRODUCTS_FALLBACK)
          : null
      }
      canManage={access.canManage}
      canRead={canRead}
    />
  );
}
