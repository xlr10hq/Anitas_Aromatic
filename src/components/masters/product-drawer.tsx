"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { AddIcon, TrashBinMinimalisticIcon } from "@solar-icons/react/linear";

import { Button } from "@/components/ui/button";
import { FormField, SelectInput, TextInput, ToggleField } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { cx } from "@/lib/cx";
import { formatMasterError } from "@/lib/format-master-error";
import {
  KIT_PACKING_MODE_OPTIONS,
  PRODUCT_TYPE_OPTIONS,
} from "@/lib/masters";
import {
  createProduct,
  getProductDetail,
  replaceKitComponents,
  replaceProductPackagingLinks,
  updateProduct,
} from "@/modules/masters/products";
import { createProductSchema, updateProductSchema } from "@/modules/masters/schemas";
import type {
  ActionResult,
  PackagingMaterialListItem,
  ProductDetail,
  ProductListItem,
  SupplierListItem,
} from "@/modules/masters/types";
import type { KitPackingMode, ProductType } from "@/types/database";

export interface ProductDrawerProps {
  open: boolean;
  /** `null` opens the create form; an id loads that product for editing. */
  productId: string | null;
  packagingMaterials: PackagingMaterialListItem[];
  packagingError: string | null;
  manufacturers: SupplierListItem[];
  manufacturerError: string | null;
  /** Every loaded product; the kit repeater filters these to valid children. */
  setOptions: ProductListItem[];
  onClose: () => void;
  onSaved: (product: ProductDetail, mode: "create" | "edit") => void;
}

type BomRow = {
  key: string;
  packaging_material_id: string;
  qty_per_unit: string;
};

type KitRow = {
  key: string;
  component_product_id: string;
  qty_per_kit: string;
};

type ProductCoreInput = {
  sku_code: string;
  name: string;
  product_type: ProductType;
  is_sold_separately: boolean;
  kit_packing_mode: KitPackingMode | null;
  default_mrp: number;
  reorder_point: number;
  default_manufacturer_id: string | null;
  is_active: boolean;
};

type PackagingLinkPayload = {
  packaging_material_id: string;
  qty_per_unit: number;
};

type KitComponentPayload = {
  component_product_id: string;
  qty_per_kit: number;
};

type ValidationResult =
  | {
      ok: true;
      base: ProductCoreInput;
      bom: PackagingLinkPayload[];
      kit: KitComponentPayload[];
    }
  | {
      ok: false;
      fieldErrors: Record<string, string>;
      banner: string | null;
    };

let rowSequence = 0;

function nextRowKey(prefix: string): string {
  rowSequence += 1;
  return `${prefix}-${rowSequence}`;
}

function sameBom(links: ProductDetail["packaging_links"], rows: PackagingLinkPayload[]): boolean {
  if (links.length !== rows.length) {
    return false;
  }

  const byMaterial = new Map(links.map((link) => [link.packaging_material_id, link.qty_per_unit]));

  return rows.every((row) => byMaterial.get(row.packaging_material_id) === row.qty_per_unit);
}

function sameKit(
  components: ProductDetail["kit_components"],
  rows: KitComponentPayload[],
): boolean {
  if (components.length !== rows.length) {
    return false;
  }

  const byComponent = new Map(
    components.map((component) => [component.component_product_id, component.qty_per_kit]),
  );

  return rows.every((row) => byComponent.get(row.component_product_id) === row.qty_per_kit);
}

/**
 * Create/edit slide-over for products, their packaging BOM and combo-kit
 * children. A create is one atomic RPC call; an edit reuses the same action plus
 * the dedicated BOM/kit replacement RPCs and writes merges against the loaded
 * detail so an untouched section is never rewritten.
 */
export function ProductDrawer({
  open,
  productId,
  packagingMaterials,
  packagingError,
  manufacturers,
  manufacturerError,
  setOptions,
  onClose,
  onSaved,
}: ProductDrawerProps) {
  const formId = useId();
  const skuId = useId();
  const nameId = useId();
  const typeId = useId();
  const mrpId = useId();
  const reorderId = useId();
  const manufacturerFieldId = useId();
  const soldId = useId();
  const activeId = useId();
  const packingLegendId = useId();
  const isEdit = productId !== null;

  const [detail, setDetail] = useState<ProductDetail | null>(null);
  const [loading, setLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [productType, setProductType] = useState<ProductType>("single_product");
  const [isSoldSeparately, setIsSoldSeparately] = useState(true);
  const [mrp, setMrp] = useState("");
  const [reorderPoint, setReorderPoint] = useState("0");
  const [manufacturerId, setManufacturerId] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [kitPackingMode, setKitPackingMode] = useState<KitPackingMode | null>(null);
  const [bomRows, setBomRows] = useState<BomRow[]>([]);
  const [kitRows, setKitRows] = useState<KitRow[]>([]);

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const mountedRef = useRef(true);
  const savedRef = useRef(false);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  // Snapshot of what the admin actually saw when the drawer loaded. It never
  // moves during a save, so "did this admin edit the BOM/kit?" stays answerable
  // even after a core update returns newer server data.
  const openedDetailRef = useRef<ProductDetail | null>(null);
  // Set once this drawer session has *attempted* a section write, before the
  // RPC is awaited. A successful write can still be followed by a failed detail
  // refetch, so marking afterwards would leave a committed change untracked.
  const bomMutatedRef = useRef(false);
  const kitMutatedRef = useRef(false);

  const hydrate = useCallback((loaded: ProductDetail) => {
    openedDetailRef.current = loaded;
    bomMutatedRef.current = false;
    kitMutatedRef.current = false;
    setDetail(loaded);
    setSku(loaded.sku_code);
    setName(loaded.name);
    setProductType(loaded.product_type);
    setIsSoldSeparately(loaded.is_sold_separately);
    setMrp(String(loaded.default_mrp));
    setReorderPoint(String(loaded.reorder_point));
    setManufacturerId(loaded.default_manufacturer_id ?? "");
    setIsActive(loaded.is_active);
    setKitPackingMode(loaded.kit_packing_mode);
    setBomRows(
      loaded.packaging_links.map((link) => ({
        key: nextRowKey("bom"),
        packaging_material_id: link.packaging_material_id,
        qty_per_unit: String(link.qty_per_unit),
      })),
    );
    setKitRows(
      loaded.kit_components.map((component) => ({
        key: nextRowKey("kit"),
        component_product_id: component.component_product_id,
        qty_per_kit: String(component.qty_per_kit),
      })),
    );
  }, []);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!productId) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    getProductDetail(productId)
      .then((result) => {
        if (cancelled) {
          return;
        }

        if (result.error || !result.data) {
          setLoadError(formatMasterError(result.error, "Could not load this product."));
          return;
        }

        hydrate(result.data);
      })
      .catch((cause) => {
        if (cancelled) {
          return;
        }

        setLoadError(formatMasterError(cause, "Could not load this product."));
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [productId, reloadToken, hydrate]);

  const handleClose = useCallback(() => {
    if (pendingRef.current) {
      return;
    }

    onClose();
  }, [onClose]);

  // Rows can reference materials/children that are missing from the active
  // picker (e.g. a packaging material deactivated after the BOM was saved).
  // Keep a label so the select shows the real value instead of an empty one.
  const orphanMaterialLabels = useMemo(() => {
    const map = new Map<string, string>();

    for (const link of detail?.packaging_links ?? []) {
      if (!packagingMaterials.some((material) => material.id === link.packaging_material_id)) {
        map.set(
          link.packaging_material_id,
          [link.packaging_material_code, link.packaging_material_name]
            .filter(Boolean)
            .join(" · ") || "Packaging material no longer in the active list",
        );
      }
    }

    return map;
  }, [detail, packagingMaterials]);

  const orphanComponentLabels = useMemo(() => {
    const map = new Map<string, string>();

    for (const component of detail?.kit_components ?? []) {
      if (!setOptions.some((product) => product.id === component.component_product_id)) {
        map.set(
          component.component_product_id,
          [component.component_sku_code, component.component_name]
            .filter(Boolean)
            .join(" · ") || "Component product no longer in the active list",
        );
      }
    }

    return map;
  }, [detail, setOptions]);

  const kitOptions = useMemo(
    () =>
      setOptions.filter(
        (product) =>
          product.id !== productId &&
          (product.product_type === "single_product" ||
            product.product_type === "kit_only_item"),
      ),
    [setOptions, productId],
  );

  function handleTypeChange(nextType: ProductType) {
    setProductType(nextType);

    if (nextType === "kit_only_item") {
      setIsSoldSeparately(false);
    } else {
      setIsSoldSeparately(true);
    }

    if (nextType !== "combo_kit") {
      setKitPackingMode(null);
      setKitRows([]);
    }
  }

  function addBomRow() {
    setBomRows((current) => [
      ...current,
      { key: nextRowKey("bom"), packaging_material_id: "", qty_per_unit: "1" },
    ]);
  }

  function updateBomRow(key: string, patch: Partial<BomRow>) {
    setBomRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function removeBomRow(key: string) {
    setBomRows((current) => current.filter((row) => row.key !== key));
  }

  function addKitRow() {
    setKitRows((current) => [
      ...current,
      { key: nextRowKey("kit"), component_product_id: "", qty_per_kit: "1" },
    ]);
  }

  function updateKitRow(key: string, patch: Partial<KitRow>) {
    setKitRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function removeKitRow(key: string) {
    setKitRows((current) => current.filter((row) => row.key !== key));
  }

  function isMaterialTaken(materialId: string, exceptKey: string): boolean {
    return bomRows.some(
      (row) => row.key !== exceptKey && row.packaging_material_id === materialId,
    );
  }

  function isComponentTaken(componentId: string, exceptKey: string): boolean {
    return kitRows.some(
      (row) => row.key !== exceptKey && row.component_product_id === componentId,
    );
  }

  function validateForm(): ValidationResult {
    const nextFieldErrors: Record<string, string> = {};
    const banner = "Check the highlighted fields and try again.";

    if (!sku.trim()) {
      nextFieldErrors.sku_code = "SKU is required.";
    } else if (sku.trim().length > 60) {
      nextFieldErrors.sku_code = "SKU must be 60 characters or fewer.";
    }

    if (!name.trim()) {
      nextFieldErrors.name = "Product name is required.";
    } else if (name.trim().length > 200) {
      nextFieldErrors.name = "Product name must be 200 characters or fewer.";
    }

    const mrpValue = mrp.trim() === "" ? Number.NaN : Number(mrp);

    if (mrp.trim() === "") {
      nextFieldErrors.default_mrp = "MRP is required.";
    } else if (!Number.isFinite(mrpValue) || mrpValue < 0) {
      nextFieldErrors.default_mrp = "MRP must be zero or more.";
    } else if (mrpValue > 99_999_999.99) {
      nextFieldErrors.default_mrp = "MRP is too large.";
    }

    const reorderValue = reorderPoint.trim() === "" ? 0 : Number(reorderPoint);

    if (!Number.isInteger(reorderValue) || reorderValue < 0) {
      nextFieldErrors.reorder_point =
        "Reorder point must be a whole number, zero or more.";
    }

    if (productType === "kit_only_item" && isSoldSeparately) {
      nextFieldErrors.is_sold_separately = "Kit-only items cannot be sold separately.";
    }

    if (productType === "combo_kit" && !kitPackingMode) {
      nextFieldErrors.kit_packing_mode = "Choose how the kit is packed.";
    }

    const bom: PackagingLinkPayload[] = [];
    const seenMaterials = new Set<string>();
    let bomError: string | null = null;

    for (const [index, row] of bomRows.entries()) {
      if (!row.packaging_material_id) {
        bomError = `Choose a packaging material for row ${index + 1}.`;
        break;
      }

      if (seenMaterials.has(row.packaging_material_id)) {
        bomError = "Each packaging material can appear only once in the BOM.";
        break;
      }

      seenMaterials.add(row.packaging_material_id);

      const qty = Number(row.qty_per_unit);

      if (!Number.isInteger(qty) || qty < 1) {
        bomError = `Qty per unit on row ${index + 1} must be a whole number greater than zero.`;
        break;
      }

      bom.push({ packaging_material_id: row.packaging_material_id, qty_per_unit: qty });
    }

    if (bomError) {
      nextFieldErrors.packaging_links = bomError;
    }

    const kit: KitComponentPayload[] = [];
    const seenComponents = new Set<string>();
    let kitError: string | null = null;

    if (productType === "combo_kit") {
      if (kitRows.length === 0) {
        kitError = "Add at least one component product.";
      } else {
        for (const [index, row] of kitRows.entries()) {
          if (!row.component_product_id) {
            kitError = `Choose a component product for row ${index + 1}.`;
            break;
          }

          if (row.component_product_id === productId) {
            kitError = "A kit cannot contain itself.";
            break;
          }

          if (seenComponents.has(row.component_product_id)) {
            kitError = "Each component product can appear only once.";
            break;
          }

          seenComponents.add(row.component_product_id);

          const qty = Number(row.qty_per_kit);

          if (!Number.isInteger(qty) || qty < 1) {
            kitError = `Component quantity on row ${index + 1} must be a whole number, one or more.`;
            break;
          }

          kit.push({
            component_product_id: row.component_product_id,
            qty_per_kit: qty,
          });
        }
      }
    }

    if (kitError) {
      nextFieldErrors.kit_components = kitError;
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      return { ok: false, fieldErrors: nextFieldErrors, banner };
    }

    const base: ProductCoreInput = {
      sku_code: sku.trim(),
      name: name.trim(),
      product_type: productType,
      is_sold_separately: productType === "kit_only_item" ? false : isSoldSeparately,
      kit_packing_mode: productType === "combo_kit" ? kitPackingMode : null,
      default_mrp: mrpValue,
      reorder_point: reorderValue,
      default_manufacturer_id: manufacturerId || null,
      is_active: isActive,
    };

    // Final parity check against the contract's own schema.
    const schema = isEdit ? updateProductSchema : createProductSchema;
    const parsed = schema.safeParse(base);

    if (!parsed.success) {
      const zodErrors: Record<string, string> = {};

      for (const issue of parsed.error.issues) {
        const path = issue.path[0];

        if (typeof path === "string" && !zodErrors[path]) {
          zodErrors[path] = issue.message;
        }
      }

      return { ok: false, fieldErrors: zodErrors, banner };
    }

    return { ok: true, base, bom, kit };
  }

  async function saveEdit(
    base: ProductCoreInput,
    bom: PackagingLinkPayload[],
    kit: KitComponentPayload[],
  ): Promise<ActionResult<ProductDetail>> {
    if (!productId) {
      return { data: null, error: "Missing product id." };
    }

    if (!detail) {
      return { data: null, error: "Product details are still loading." };
    }

    // Rolling baseline for every diff below. Each successful write returns the
    // persisted detail, so after every step we advance the baseline (and sync
    // the drawer state). If a later step fails, the retry compares the form
    // against what actually landed in the database instead of the stale
    // pre-save snapshot — otherwise an already-cleared kit would be treated as
    // unchanged and silently stay empty.
    let baseline = detail;

    function applyBaseline(next: ProductDetail) {
      baseline = next;
      setDetail(next);
    }

    // Compare the form against what the admin actually opened, not the rolling
    // baseline. `applyBaseline(core.data)` adopts newer server rows this admin
    // never edited; diffing against those would overwrite a concurrent admin's
    // BOM/kit changes.
    const opened = openedDetailRef.current ?? detail;
    const bomDirty = !sameBom(opened.packaging_links, bom);
    const kitDirty = !sameKit(opened.kit_components, kit);

    // Clear children while the row is still a combo kit: the database trigger
    // rejects kit rows whose parent is no longer a combo kit.
    if (base.product_type !== "combo_kit" && baseline.kit_components.length > 0) {
      kitMutatedRef.current = true;
      const cleared = await replaceKitComponents(productId, []);

      if (cleared.error || !cleared.data) {
        return cleared;
      }

      applyBaseline(cleared.data);
    }

    const core = await updateProduct(productId, base);

    if (core.error || !core.data) {
      return core;
    }

    applyBaseline(core.data);

    // Once this session has attempted a section write, always rewrite that
    // section on retry. `baseline` cannot be trusted after a write whose detail
    // refetch failed, so a form reverted to the opened values must still be
    // pushed back to the database.
    if (bomDirty || bomMutatedRef.current) {
      bomMutatedRef.current = true;
      const links = await replaceProductPackagingLinks(productId, bom);

      if (links.error || !links.data) {
        return links;
      }

      applyBaseline(links.data);
    }

    if (base.product_type === "combo_kit" && (kitDirty || kitMutatedRef.current)) {
      kitMutatedRef.current = true;
      const children = await replaceKitComponents(productId, kit);

      if (children.error || !children.data) {
        return children;
      }

      applyBaseline(children.data);
    }

    return { data: baseline, error: null };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (pending || loading) {
      return;
    }

    const validation = validateForm();

    if (!validation.ok) {
      setFieldErrors(validation.fieldErrors);
      setError(validation.banner);
      return;
    }

    setFieldErrors({});
    setError(null);
    setPending(true);

    try {
      const result = isEdit
        ? await saveEdit(validation.base, validation.bom, validation.kit)
        : await createProduct({
            ...validation.base,
            packaging_links: validation.bom,
            kit_components: validation.kit,
          });

      if (!mountedRef.current || savedRef.current) {
        return;
      }

      if (result.error || !result.data) {
        setError(
          formatMasterError(result.error, "Could not save the product. Please try again."),
        );
        setPending(false);
        return;
      }

      savedRef.current = true;
      onSaved(result.data, isEdit ? "edit" : "create");
    } catch (cause) {
      if (!mountedRef.current || savedRef.current) {
        return;
      }

      setError(formatMasterError(cause, "Could not save the product. Please try again."));
      setPending(false);
    }
  }

  return (
    <SlideOverDrawer
      open={open}
      onClose={handleClose}
      closeDisabled={pending}
      size="lg"
      eyebrow="Masters · Products"
      title={isEdit ? "Edit product" : "Add product"}
      description={
        isEdit
          ? "Update product details, the packaging BOM and — for combo kits — the bundled components."
          : "Create a single product, a kit-only item or a combo kit with its BOM and components."
      }
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={pending || loading || Boolean(loadError)}
          >
            {pending ? "Saving…" : isEdit ? "Save changes" : "Add Product"}
          </Button>
        </>
      }
    >
      {loading ? (
        <div className="space-y-4" aria-busy="true">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="space-y-2">
              <div className="h-3 w-24 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
              <div className="h-9 w-full animate-pulse rounded-control bg-canvas motion-reduce:animate-none" />
            </div>
          ))}
          <span className="sr-only">Loading product details…</span>
        </div>
      ) : loadError ? (
        <div className="space-y-3">
          <InlineNotice tone="critical" title="Could not load this product">
            {loadError}
          </InlineNotice>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setReloadToken((token) => token + 1)}
          >
            Try again
          </Button>
        </div>
      ) : (
        <form id={formId} onSubmit={handleSubmit} className="space-y-5" noValidate>
          {error ? (
            <InlineNotice tone="critical" title="Could not save the product">
              {error}
            </InlineNotice>
          ) : null}

          {/* Native fieldset disabling keeps every input, select, radio, toggle
              and row button inert while a save is in flight, so no edit can be
              typed and then discarded when the drawer closes. */}
          <fieldset disabled={pending} className="m-0 min-w-0 space-y-5 border-0 p-0">

          <DrawerSection
            title="Product details"
            description="Core identity and default pricing used across purchasing, inventory and orders."
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="SKU"
                htmlFor={skuId}
                required
                error={fieldErrors.sku_code}
                hint="Unique product code, e.g. OIL-100-MASSAGE."
              >
                <TextInput
                  id={skuId}
                  value={sku}
                  onChange={(event) => setSku(event.target.value)}
                  placeholder="OIL-100-MASSAGE"
                  maxLength={60}
                  className="tnum"
                  autoFocus
                />
              </FormField>

              <FormField
                label="Product type"
                htmlFor={typeId}
                required
                hint="Kit-only items are never sold separately. Single and combo products default to sold separately."
              >
                <SelectInput
                  id={typeId}
                  value={productType}
                  onChange={(event) => handleTypeChange(event.target.value as ProductType)}
                >
                  {PRODUCT_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </SelectInput>
              </FormField>
            </div>

            <FormField
              label="Product name"
              htmlFor={nameId}
              required
              error={fieldErrors.name}
            >
              <TextInput
                id={nameId}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. 100 ml Massage Oil"
                maxLength={200}
              />
            </FormField>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="MRP (₹)"
                htmlFor={mrpId}
                required
                error={fieldErrors.default_mrp}
                hint="Default maximum retail price before discounts."
              >
                <TextInput
                  id={mrpId}
                  type="number"
                  min={0}
                  step="0.01"
                  inputMode="decimal"
                  value={mrp}
                  onChange={(event) => setMrp(event.target.value)}
                  placeholder="0.00"
                  className="tnum"
                />
              </FormField>

              <FormField
                label="Reorder point"
                htmlFor={reorderId}
                error={fieldErrors.reorder_point}
                hint="Whole units. 0 disables the low-stock alert."
              >
                <TextInput
                  id={reorderId}
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={reorderPoint}
                  onChange={(event) => setReorderPoint(event.target.value)}
                  placeholder="0"
                  className="tnum"
                />
              </FormField>
            </div>

            <FormField
              label="Primary manufacturer"
              htmlFor={manufacturerFieldId}
              hint="Optional. Only active manufacturer suppliers can be selected."
            >
              <SelectInput
                id={manufacturerFieldId}
                value={manufacturerId}
                onChange={(event) => setManufacturerId(event.target.value)}
              >
                <option value="">No default manufacturer</option>
                {detail?.default_manufacturer_id &&
                !manufacturers.some(
                  (supplier) => supplier.id === detail.default_manufacturer_id,
                ) ? (
                  <option value={detail.default_manufacturer_id}>
                    {detail.default_manufacturer_name ?? "Current manufacturer"}
                  </option>
                ) : null}
                {manufacturers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </SelectInput>
            </FormField>

            {manufacturerError ? (
              <InlineNotice tone="warning" title="Manufacturer list unavailable">
                {manufacturerError}
              </InlineNotice>
            ) : null}

            <div className="space-y-2">
              <ToggleField
                id={soldId}
                label="Sold separately"
                description={
                  productType === "kit_only_item"
                    ? "Kit-only items are hidden from every sales and order product picker by rule."
                    : "Controls whether this product appears in sales and order product pickers."
                }
                checked={isSoldSeparately}
                onCheckedChange={setIsSoldSeparately}
                disabled={productType === "kit_only_item"}
              />
              {fieldErrors.is_sold_separately ? (
                <p className="text-[11px] leading-5 text-status-critical">
                  {fieldErrors.is_sold_separately}
                </p>
              ) : null}
            </div>

            <ToggleField
              id={activeId}
              label="Active product"
              description="Inactive products stay in stock history but are unavailable for new orders."
              checked={isActive}
              onCheckedChange={setIsActive}
            />
          </DrawerSection>

          <DrawerSection
            title="Packaging BOM"
            description="Packaging deducted from the manufacturer's factory when a finished-goods GRN is received."
          >
            {packagingError ? (
              <InlineNotice tone="warning" title="Packaging list unavailable">
                {packagingError}
              </InlineNotice>
            ) : null}

            {!packagingError && packagingMaterials.length === 0 ? (
              <InlineNotice tone="neutral" title="No packaging materials yet">
                <Link
                  href="/masters/packaging"
                  className="underline underline-offset-2 hover:text-ink"
                >
                  Add packaging materials
                </Link>{" "}
                before building this product&apos;s BOM.
              </InlineNotice>
            ) : null}

            {bomRows.length > 0 ? (
              <div className="space-y-2">
                <div className="grid grid-cols-[minmax(0,1fr)_96px_36px] items-center gap-2 px-1 text-[10px] font-medium uppercase tracking-wider text-muted">
                  <span>Material</span>
                  <span>Qty / unit</span>
                  <span className="sr-only">Remove</span>
                </div>
                {bomRows.map((row, index) => (
                  <div
                    key={row.key}
                    className="grid grid-cols-[minmax(0,1fr)_96px_36px] items-start gap-2"
                  >
                    <SelectInput
                      aria-label={`Packaging material for row ${index + 1}`}
                      value={row.packaging_material_id}
                      onChange={(event) =>
                        updateBomRow(row.key, { packaging_material_id: event.target.value })
                      }
                    >
                      <option value="">Select material</option>
                      {orphanMaterialLabels.has(row.packaging_material_id) ? (
                        <option value={row.packaging_material_id}>
                          {orphanMaterialLabels.get(row.packaging_material_id)} (not in
                          active list)
                        </option>
                      ) : null}
                      {packagingMaterials.map((material) => (
                        <option
                          key={material.id}
                          value={material.id}
                          disabled={isMaterialTaken(material.id, row.key)}
                        >
                          {material.packaging_code} · {material.name} (
                          {material.unit_of_measure})
                        </option>
                      ))}
                    </SelectInput>
                    <TextInput
                      aria-label={`Qty per unit for row ${index + 1}`}
                      type="number"
                      min={1}
                      step={1}
                      inputMode="numeric"
                      className="tnum"
                      value={row.qty_per_unit}
                      onChange={(event) =>
                        updateBomRow(row.key, { qty_per_unit: event.target.value })
                      }
                    />
                    <button
                      type="button"
                      onClick={() => removeBomRow(row.key)}
                      aria-label={`Remove packaging row ${index + 1}`}
                      className="grid size-9 place-items-center rounded-control border border-hairline text-muted transition-colors hover:border-status-critical-line hover:text-status-critical disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <TrashBinMinimalisticIcon aria-hidden="true" size={15} />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}

            <Button
              variant="secondary"
              size="sm"
              leadingIcon={AddIcon}
              onClick={addBomRow}
              disabled={packagingMaterials.length === 0}
            >
              Add packaging material
            </Button>

            {fieldErrors.packaging_links ? (
              <p className="text-[11px] leading-5 text-status-critical">
                {fieldErrors.packaging_links}
              </p>
            ) : null}
          </DrawerSection>

          {productType === "combo_kit" ? (
            <DrawerSection
              title="Combo kit configuration"
              description="Choose how the kit is packed and which sellable products it bundles."
            >
              <fieldset className="space-y-1.5">
                <legend className="flex items-center gap-1 text-xs font-medium text-ink">
                  Kit packing mode
                  <span aria-hidden="true" className="text-status-critical">
                    *
                  </span>
                </legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {KIT_PACKING_MODE_OPTIONS.map((option) => {
                    const selected = kitPackingMode === option.value;

                    return (
                      <label
                        key={option.value}
                        className={cx(
                          "flex cursor-pointer items-start gap-2 rounded-lg border p-3 transition-colors",
                          selected
                            ? "border-ink/40 bg-canvas"
                            : "border-hairline bg-surface hover:bg-canvas",
                        )}
                      >
                        <input
                          type="radio"
                          name={`${packingLegendId}-mode`}
                          value={option.value}
                          checked={selected}
                          onChange={() => setKitPackingMode(option.value)}
                          className="mt-0.5 size-4 accent-[var(--ink)]"
                        />
                        <span className="min-w-0 space-y-0.5">
                          <span className="block text-xs font-medium text-ink">
                            {option.label}
                          </span>
                          <span className="block text-[11px] leading-5 text-muted">
                            {option.description}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                {fieldErrors.kit_packing_mode ? (
                  <p className="text-[11px] leading-5 text-status-critical">
                    {fieldErrors.kit_packing_mode}
                  </p>
                ) : null}
              </fieldset>

              <div className="space-y-2">
                {kitRows.length > 0 ? (
                  <div className="grid grid-cols-[minmax(0,1fr)_96px_36px] items-center gap-2 px-1 text-[10px] font-medium uppercase tracking-wider text-muted">
                    <span>Component product</span>
                    <span>Qty</span>
                    <span className="sr-only">Remove</span>
                  </div>
                ) : null}

                {kitRows.map((row, index) => (
                  <div
                    key={row.key}
                    className="grid grid-cols-[minmax(0,1fr)_96px_36px] items-start gap-2"
                  >
                    <SelectInput
                      aria-label={`Component product for row ${index + 1}`}
                      value={row.component_product_id}
                      onChange={(event) =>
                        updateKitRow(row.key, { component_product_id: event.target.value })
                      }
                    >
                      <option value="">Select component</option>
                      {orphanComponentLabels.has(row.component_product_id) ? (
                        <option value={row.component_product_id}>
                          {orphanComponentLabels.get(row.component_product_id)} (not in
                          active list)
                        </option>
                      ) : null}
                      {kitOptions.map((product) => (
                        <option
                          key={product.id}
                          value={product.id}
                          disabled={isComponentTaken(product.id, row.key)}
                        >
                          {product.sku_code} · {product.name}
                          {product.product_type === "kit_only_item" ? " — Kit-only" : ""}
                          {product.is_active ? "" : " (inactive)"}
                        </option>
                      ))}
                    </SelectInput>
                    <TextInput
                      aria-label={`Component quantity for row ${index + 1}`}
                      type="number"
                      min={1}
                      step={1}
                      inputMode="numeric"
                      className="tnum"
                      value={row.qty_per_kit}
                      onChange={(event) =>
                        updateKitRow(row.key, { qty_per_kit: event.target.value })
                      }
                    />
                    <button
                      type="button"
                      onClick={() => removeKitRow(row.key)}
                      aria-label={`Remove component row ${index + 1}`}
                      className="grid size-9 place-items-center rounded-control border border-hairline text-muted transition-colors hover:border-status-critical-line hover:text-status-critical disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <TrashBinMinimalisticIcon aria-hidden="true" size={15} />
                    </button>
                  </div>
                ))}

                {kitOptions.length === 0 ? (
                  <InlineNotice tone="neutral" title="No component products available">
                    Create at least one single product or kit-only item before adding kit
                    components. Combo kits cannot be nested.
                  </InlineNotice>
                ) : null}

                <Button
                  variant="secondary"
                  size="sm"
                  leadingIcon={AddIcon}
                  onClick={addKitRow}
                  disabled={kitOptions.length === 0}
                >
                  Add component
                </Button>

                {fieldErrors.kit_components ? (
                  <p className="text-[11px] leading-5 text-status-critical">
                    {fieldErrors.kit_components}
                  </p>
                ) : null}
              </div>
            </DrawerSection>
          ) : null}
          </fieldset>
        </form>
      )}
    </SlideOverDrawer>
  );
}

interface DrawerSectionProps {
  title: string;
  description: string;
  children: ReactNode;
}

function DrawerSection({ title, description, children }: DrawerSectionProps) {
  return (
    <section className="space-y-3 border-t border-hairline pt-5 first:border-t-0 first:pt-0">
      <div className="space-y-0.5">
        <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
        <p className="text-[11px] leading-5 text-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}
