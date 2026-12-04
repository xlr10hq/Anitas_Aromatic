import type { Metadata } from "next";

import { ProductsScreen } from "@/components/masters/products-screen";
import { formatMasterError } from "@/lib/format-master-error";
import { getMastersAccess } from "@/lib/masters-access";
import { listPackagingMaterials } from "@/modules/masters/packaging";
import { listProducts } from "@/modules/masters/products";
import { listSuppliers } from "@/modules/masters/suppliers";
import type {
  ActionResult,
  PackagingMaterialListItem,
  ProductListItem,
  SupplierListItem,
} from "@/modules/masters/types";

export const metadata: Metadata = {
  title: "Products",
};

const PRODUCTS_FALLBACK = "Could not load products. Please try again.";
const PACKAGING_FALLBACK = "Could not load packaging materials for the BOM picker.";
const MANUFACTURER_FALLBACK = "Could not load manufacturers for the product form.";

export default async function ProductsPage() {
  const access = await getMastersAccess();

  // The drawer only renders for admins, so the BOM and manufacturer pickers are
  // fetched for them alone. The table's manufacturer name arrives embedded in
  // `listProducts` (editors can read suppliers via RLS; viewers get null → "—").
  const [productsResult, packagingResult, manufacturerResult] = await Promise.all([
    listProducts().catch(
      (): ActionResult<ProductListItem[]> => ({ data: null, error: PRODUCTS_FALLBACK }),
    ),
    access.canManage
      ? listPackagingMaterials({ is_active: true }).catch(
          (): ActionResult<PackagingMaterialListItem[]> => ({
            data: null,
            error: PACKAGING_FALLBACK,
          }),
        )
      : Promise.resolve<ActionResult<PackagingMaterialListItem[]>>({
          data: [],
          error: null,
        }),
    access.canManage
      ? listSuppliers({ supplier_type: "manufacturer", is_active: true }).catch(
          (): ActionResult<SupplierListItem[]> => ({
            data: null,
            error: MANUFACTURER_FALLBACK,
          }),
        )
      : Promise.resolve<ActionResult<SupplierListItem[]>>({ data: [], error: null }),
  ]);

  return (
    <ProductsScreen
      initialRows={productsResult.data ?? []}
      initialError={
        productsResult.error ? formatMasterError(productsResult.error, PRODUCTS_FALLBACK) : null
      }
      packagingMaterials={packagingResult.data ?? []}
      packagingError={
        packagingResult.error
          ? formatMasterError(packagingResult.error, PACKAGING_FALLBACK)
          : null
      }
      manufacturers={manufacturerResult.data ?? []}
      manufacturerError={
        manufacturerResult.error
          ? formatMasterError(manufacturerResult.error, MANUFACTURER_FALLBACK)
          : null
      }
      canManage={access.canManage}
    />
  );
}
