import type {
  KitPackingMode,
  LocationType,
  PackagingCategory,
  ProductType,
  SupplierType,
} from "@/types/database";

/**
 * Human labels for the Postgres enums used by the masters screens.
 *
 * The database keeps stable snake_case values; only the UI speaks the
 * operations language ("Factory Warehouse", "Packaging Supplier", ...).
 */
export const LOCATION_TYPE_LABELS: Record<LocationType, string> = {
  main_office: "Main Office",
  manufacturer: "Factory Warehouse",
  distributor: "Distributor Consignment",
};

export const LOCATION_TYPE_OPTIONS: ReadonlyArray<{
  value: LocationType;
  label: string;
}> = [
  { value: "main_office", label: LOCATION_TYPE_LABELS.main_office },
  { value: "manufacturer", label: LOCATION_TYPE_LABELS.manufacturer },
  { value: "distributor", label: LOCATION_TYPE_LABELS.distributor },
];

export const SUPPLIER_TYPE_LABELS: Record<SupplierType, string> = {
  manufacturer: "Manufacturer",
  packaging_supplier: "Packaging Supplier",
};

export const SUPPLIER_TYPE_OPTIONS: ReadonlyArray<{
  value: SupplierType;
  label: string;
}> = [
  { value: "manufacturer", label: SUPPLIER_TYPE_LABELS.manufacturer },
  { value: "packaging_supplier", label: SUPPLIER_TYPE_LABELS.packaging_supplier },
];

export const PACKAGING_CATEGORY_LABELS: Record<PackagingCategory, string> = {
  bottle: "Bottles",
  cap: "Caps",
  dropper: "Droppers",
  label: "Labels",
  box: "Outer Boxes",
  pouch: "Pouches",
  other: "Other",
};

export const PACKAGING_CATEGORY_OPTIONS: ReadonlyArray<{
  value: PackagingCategory;
  label: string;
}> = [
  { value: "bottle", label: PACKAGING_CATEGORY_LABELS.bottle },
  { value: "cap", label: PACKAGING_CATEGORY_LABELS.cap },
  { value: "label", label: PACKAGING_CATEGORY_LABELS.label },
  { value: "box", label: PACKAGING_CATEGORY_LABELS.box },
  { value: "dropper", label: PACKAGING_CATEGORY_LABELS.dropper },
  { value: "pouch", label: PACKAGING_CATEGORY_LABELS.pouch },
  { value: "other", label: PACKAGING_CATEGORY_LABELS.other },
];

/** Every packaging category chip requested for the packaging master. */
export const PACKAGING_FILTER_CATEGORIES = [
  { id: "bottle", label: PACKAGING_CATEGORY_LABELS.bottle },
  { id: "cap", label: PACKAGING_CATEGORY_LABELS.cap },
  { id: "dropper", label: PACKAGING_CATEGORY_LABELS.dropper },
  { id: "label", label: PACKAGING_CATEGORY_LABELS.label },
  { id: "box", label: PACKAGING_CATEGORY_LABELS.box },
  { id: "pouch", label: PACKAGING_CATEGORY_LABELS.pouch },
  { id: "other", label: PACKAGING_CATEGORY_LABELS.other },
] as const;

export const PRODUCT_TYPE_LABELS: Record<ProductType, string> = {
  single_product: "Single Product",
  kit_only_item: "Kit-Only Item",
  combo_kit: "Combo Kit",
};

export const PRODUCT_TYPE_OPTIONS: ReadonlyArray<{
  value: ProductType;
  label: string;
}> = [
  { value: "single_product", label: PRODUCT_TYPE_LABELS.single_product },
  { value: "kit_only_item", label: PRODUCT_TYPE_LABELS.kit_only_item },
  { value: "combo_kit", label: PRODUCT_TYPE_LABELS.combo_kit },
];

export const KIT_PACKING_MODE_LABELS: Record<KitPackingMode, string> = {
  pre_packed: "Pre-Packed",
  pack_on_order: "Pack on Order",
};

export const KIT_PACKING_MODE_OPTIONS: ReadonlyArray<{
  value: KitPackingMode;
  label: string;
  description: string;
}> = [
  {
    value: "pre_packed",
    label: KIT_PACKING_MODE_LABELS.pre_packed,
    description:
      "Assembled in advance as a finished batch. The kit batch inherits the earliest expiry date of its components.",
  },
  {
    value: "pack_on_order",
    label: KIT_PACKING_MODE_LABELS.pack_on_order,
    description:
      "Component stocks and kit packaging are deducted dynamically when the kit is dispatched.",
  },
];

const INR_FORMATTER = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** `₹1,299.00` for MRP and currency cells; `—` when the value is missing. */
export function formatInr(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) {
    return "—";
  }

  return INR_FORMATTER.format(value);
}

export function formatLeadTime(days: number | null): string {
  if (days == null) {
    return "—";
  }

  return `${days} ${days === 1 ? "day" : "days"}`;
}

/** `DD MMM YYYY` for cards and table cells; `—` when the value is missing. */
export function formatDate(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}
