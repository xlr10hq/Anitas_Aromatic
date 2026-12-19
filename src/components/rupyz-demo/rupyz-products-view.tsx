"use client";

import { useMemo, useState } from "react";
import {
  AddCircleIcon,
  BoxIcon,
  DocumentTextIcon,
  DownloadIcon,
  MagnifierIcon,
  UploadSquareIcon,
} from "@solar-icons/react/linear";

import { Button } from "@/components/ui/button";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import {
  FormField,
  SelectInput,
  TextInput,
} from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { formatInr } from "@/lib/masters";
import type { AddDemoProductPayload, DemoCatalogSku, RupyzDemoState } from "@/lib/rupyz-demo";

const PRODUCT_CATEGORIES = ["Facial", "Mani - Pedi Kit", "Body Spa Range"] as const;

export interface RupyzProductsViewProps {
  state: RupyzDemoState;
  onAddProduct: (payload: AddDemoProductPayload) => void;
}

interface AddProductDrawerProps {
  onClose: () => void;
  onAdded: (name: string) => void;
  onAddProduct: (payload: AddDemoProductPayload) => void;
}

function AddProductDrawer({ onClose, onAdded, onAddProduct }: AddProductDrawerProps) {
  const [productName, setProductName] = useState("");
  const [category, setCategory] = useState<string>("Facial");
  const [brand, setBrand] = useState("Anita's Aromatics");
  const [skuCode, setSkuCode] = useState("");
  const [pkgSize, setPkgSize] = useState("1 pcs x 1 Box");
  const [hsnCode, setHsnCode] = useState("33049990");
  const [gstPct, setGstPct] = useState("18");
  const [mrp, setMrp] = useState("");
  const [buyerPrice, setBuyerPrice] = useState("");
  const [mainStock, setMainStock] = useState("0");
  const [distributorStock, setDistributorStock] = useState("0");
  const [schemeCode, setSchemeCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(): void {
    const name = productName.trim();
    const price = Number(buyerPrice);

    if (!name || !Number.isFinite(price) || price <= 0) {
      setError("Enter a product name and a valid buyer price.");
      return;
    }

    setError(null);

    const scheme =
      schemeCode === "Scheme-004"
        ? { scheme_code: "Scheme-004", scheme_name: "Buy 10 Get 1 Free", buy_qty: 10, free_qty: 1 }
        : schemeCode === "Scheme-013"
          ? { scheme_code: "Scheme-013", scheme_name: "Buy 6 Get 1 Free", buy_qty: 6, free_qty: 1 }
          : { scheme_code: null, scheme_name: null, buy_qty: null, free_qty: null };

    onAddProduct({
      sku_code: skuCode.trim() || null,
      product_name: name,
      category,
      brand: brand.trim() || "Anita's Aromatics",
      pkg_size: pkgSize.trim() || "1 pcs x 1 Box",
      hsn_code: hsnCode.trim() || "33049990",
      gst_pct: Number.isFinite(Number(gstPct)) ? Number(gstPct) : 18,
      mrp: Number.isFinite(Number(mrp)) && Number(mrp) > 0 ? Number(mrp) : price,
      buyer_price: price,
      main_office_stock: Math.max(0, Math.round(Number(mainStock) || 0)),
      distributor_stock: Math.max(0, Math.round(Number(distributorStock) || 0)),
      ...scheme,
      is_active: true,
    });
    onAdded(name);
    onClose();
  }

  return (
    <SlideOverDrawer
      open
      onClose={onClose}
      eyebrow="Product Catalog"
      title="Add Product"
      description="Add a field-orderable Anita's Aromatics SKU to the demo catalog."
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button leadingIcon={AddCircleIcon} onClick={handleSubmit}>
            Add Product
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label="Product Name" htmlFor="rupyz-product-name" required>
          <TextInput
            id="rupyz-product-name"
            value={productName}
            onChange={(event) => setProductName(event.target.value)}
            placeholder="e.g. Rose Glow Face Serum 30ml"
          />
        </FormField>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Category" htmlFor="rupyz-product-category">
            <SelectInput
              id="rupyz-product-category"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              {PRODUCT_CATEGORIES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Brand" htmlFor="rupyz-product-brand">
            <TextInput
              id="rupyz-product-brand"
              value={brand}
              onChange={(event) => setBrand(event.target.value)}
            />
          </FormField>
          <FormField label="SKU Code" htmlFor="rupyz-product-sku" hint="Leave blank to auto-generate">
            <TextInput
              id="rupyz-product-sku"
              value={skuCode}
              onChange={(event) => setSkuCode(event.target.value.toUpperCase())}
              placeholder="AA-NEW-01"
            />
          </FormField>
          <FormField label="Pkg. Size" htmlFor="rupyz-product-pkg">
            <TextInput
              id="rupyz-product-pkg"
              value={pkgSize}
              onChange={(event) => setPkgSize(event.target.value)}
            />
          </FormField>
          <FormField label="HSN Code" htmlFor="rupyz-product-hsn">
            <TextInput
              id="rupyz-product-hsn"
              value={hsnCode}
              onChange={(event) => setHsnCode(event.target.value)}
              inputMode="numeric"
            />
          </FormField>
          <FormField label="GST %" htmlFor="rupyz-product-gst">
            <TextInput
              id="rupyz-product-gst"
              type="number"
              min={0}
              value={gstPct}
              onChange={(event) => setGstPct(event.target.value)}
            />
          </FormField>
          <FormField label="MRP (₹)" htmlFor="rupyz-product-mrp" required>
            <TextInput
              id="rupyz-product-mrp"
              type="number"
              min={0}
              value={mrp}
              onChange={(event) => setMrp(event.target.value)}
              placeholder="1499"
            />
          </FormField>
          <FormField label="Buyer Price (₹)" htmlFor="rupyz-product-buyer" required>
            <TextInput
              id="rupyz-product-buyer"
              type="number"
              min={0}
              value={buyerPrice}
              onChange={(event) => setBuyerPrice(event.target.value)}
              placeholder="1299"
            />
          </FormField>
          <FormField label="Main Office Stock" htmlFor="rupyz-product-main-stock">
            <TextInput
              id="rupyz-product-main-stock"
              type="number"
              min={0}
              value={mainStock}
              onChange={(event) => setMainStock(event.target.value)}
            />
          </FormField>
          <FormField label="Distributor Stock" htmlFor="rupyz-product-dist-stock">
            <TextInput
              id="rupyz-product-dist-stock"
              type="number"
              min={0}
              value={distributorStock}
              onChange={(event) => setDistributorStock(event.target.value)}
            />
          </FormField>
        </div>

        <FormField label="Active Scheme" htmlFor="rupyz-product-scheme">
          <SelectInput
            id="rupyz-product-scheme"
            value={schemeCode}
            onChange={(event) => setSchemeCode(event.target.value)}
          >
            <option value="">No active scheme</option>
            <option value="Scheme-004">Scheme-004 · Buy 10 Get 1 Free</option>
            <option value="Scheme-013">Scheme-013 · Buy 6 Get 1 Free</option>
          </SelectInput>
        </FormField>
        {error ? (
          <p role="alert" className="text-[11px] leading-5 text-status-critical">
            {error}
          </p>
        ) : null}
      </div>
    </SlideOverDrawer>
  );
}

function ProductDetailsDrawer({
  product,
  onClose,
}: {
  product: DemoCatalogSku;
  onClose: () => void;
}) {
  return (
    <SlideOverDrawer
      open
      onClose={onClose}
      eyebrow="Rupyz Product List"
      title="Product Details"
      description={product.product_name}
      size="md"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-4">
        <section className="flex items-start gap-4 rounded-xl border border-hairline bg-canvas p-4">
          <span className="grid size-16 shrink-0 place-items-center rounded-2xl border border-hairline bg-surface text-[12px] font-semibold text-muted">
            {product.thumbnail_label}
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="text-[15px] font-medium leading-5 text-ink">
                {product.product_name}
              </p>
              <StatusPill
                tone={product.is_active ? "healthy" : "neutral"}
                label={product.is_active ? "Active" : "Inactive"}
              />
            </div>
            <p className="text-[11px] tabular-nums text-muted">{product.sku_code}</p>
            <p className="text-[11px] text-muted">
              {product.brand} · {product.category}
            </p>
          </div>
        </section>

        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-hairline bg-surface p-3">
            <dt className="text-[10px] uppercase tracking-wider text-muted">Pkg. Size</dt>
            <dd className="mt-1 text-[12px] text-ink">{product.pkg_size}</dd>
          </div>
          <div className="rounded-xl border border-hairline bg-surface p-3">
            <dt className="text-[10px] uppercase tracking-wider text-muted">HSN / GST</dt>
            <dd className="mt-1 text-[12px] tabular-nums text-ink">
              {product.hsn_code} · {product.gst_pct}%
            </dd>
          </div>
          <div className="rounded-xl border border-hairline bg-surface p-3">
            <dt className="text-[10px] uppercase tracking-wider text-muted">MRP</dt>
            <dd className="mt-1 text-[13px] font-medium tabular-nums text-ink">
              {formatInr(product.mrp)}
            </dd>
          </div>
          <div className="rounded-xl border border-hairline bg-surface p-3">
            <dt className="text-[10px] uppercase tracking-wider text-muted">Buyer Price</dt>
            <dd className="mt-1 text-[13px] font-medium tabular-nums text-ink">
              {formatInr(product.buyer_price)}
            </dd>
          </div>
        </dl>

        <section className="rounded-xl border border-hairline bg-canvas p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
            Active Scheme
          </p>
          {product.scheme_code ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="inline-flex rounded-full border border-status-healthy-line bg-status-healthy-soft px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-status-healthy">
                {product.scheme_code}
              </span>
              <span className="text-[12px] text-ink">{product.scheme_name}</span>
              <span className="text-[11px] tabular-nums text-muted">
                Buy {product.buy_qty} → {product.free_qty} free
              </span>
            </div>
          ) : (
            <p className="mt-2 text-[12px] text-muted">No active scheme on this SKU.</p>
          )}
        </section>

        <section className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-hairline bg-surface p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted">Main Office</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
              {product.main_office_stock}
            </p>
            <p className="text-[10px] text-muted">units live stock</p>
          </div>
          <div className="rounded-xl border border-hairline bg-surface p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted">Distributor</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
              {product.distributor_stock}
            </p>
            <p className="text-[10px] text-muted">units live stock</p>
          </div>
        </section>
      </div>
    </SlideOverDrawer>
  );
}

/** Rupyz Product List + Details / Add Product drawers. */
export function RupyzProductsView({
  state,
  onAddProduct,
}: RupyzProductsViewProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [selectedSku, setSelectedSku] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const categories = useMemo(
    () => Array.from(new Set(state.products.map((product) => product.category))),
    [state.products],
  );
  const normalizedSearch = search.trim().toLowerCase();
  const filteredProducts = state.products.filter((product) => {
    if (statusFilter === "active" && !product.is_active) {
      return false;
    }
    if (statusFilter === "inactive" && product.is_active) {
      return false;
    }
    if (categoryFilter !== "all" && product.category !== categoryFilter) {
      return false;
    }
    if (normalizedSearch) {
      return [
        product.product_name,
        product.sku_code,
        product.category,
        product.brand,
        product.hsn_code,
      ]
        .join(" ")
        .toLowerCase()
        .includes(normalizedSearch);
    }
    return true;
  });
  const selectedProduct =
    state.products.find((product) => product.sku_code === selectedSku) ?? null;

  const columns: DataTableColumn<DemoCatalogSku>[] = [
    {
      id: "product",
      header: "Product Name",
      cell: (product) => (
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-hairline bg-canvas text-[10px] font-semibold text-muted">
            {product.thumbnail_label}
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium text-ink">{product.product_name}</p>
            <p className="text-[11px] tabular-nums text-muted">
              HSN {product.hsn_code} · GST {product.gst_pct}%
            </p>
          </div>
        </div>
      ),
    },
    {
      id: "code",
      header: "Code",
      cell: (product) => (
        <span className="text-[12px] tabular-nums text-ink">{product.sku_code}</span>
      ),
    },
    {
      id: "category",
      header: "Category",
      cell: (product) => (
        <span className="inline-flex rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted">
          {product.category}
        </span>
      ),
    },
    {
      id: "brand",
      header: "Brand",
      cell: (product) => <span className="text-[12px] text-ink">{product.brand}</span>,
    },
    {
      id: "pkg",
      header: "Pkg. Size",
      cell: (product) => (
        <span className="text-[12px] text-ink">{product.pkg_size}</span>
      ),
    },
    {
      id: "mrp",
      header: "MRP",
      align: "end",
      cell: (product) => (
        <span className="tabular-nums text-ink">{formatInr(product.mrp)}</span>
      ),
    },
    {
      id: "buyerPrice",
      header: "Buyer Price",
      align: "end",
      cell: (product) => (
        <span className="font-medium tabular-nums text-ink">
          {formatInr(product.buyer_price)}
        </span>
      ),
    },
    {
      id: "view",
      header: "View",
      cell: (product) => (
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={DocumentTextIcon}
          onClick={(event) => {
            event.stopPropagation();
            setSelectedSku(product.sku_code);
          }}
        >
          View
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-normal leading-tight tracking-[-0.02em] text-ink">
            Product List
          </h2>
          <p className="text-[12px] text-muted">
            Anita&apos;s Aromatics field-orderable catalog ·{" "}
            <span className="tabular-nums">{filteredProducts.length}</span> of{" "}
            <span className="tabular-nums">{state.products.length}</span> SKUs
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={DownloadIcon}
            onClick={() =>
              setToast(
                `Demo export prepared for ${state.products.length} products (CSV download is preview-only).`,
              )
            }
          >
            Export
          </Button>
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={UploadSquareIcon}
            onClick={() =>
              setToast(
                "Product bulk upload preview is not connected in this frontend-only demo.",
              )
            }
          >
            Upload
          </Button>
          <Button
            size="sm"
            leadingIcon={AddCircleIcon}
            onClick={() => setAddOpen(true)}
          >
            + Add Product
          </Button>
        </div>
      </div>

      {toast ? (
        <InlineNotice tone="neutral" title={toast} />
      ) : null}

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-hairline bg-surface p-3">
        <div className="relative min-w-[200px] flex-1">
          <MagnifierIcon
            aria-hidden="true"
            size={16}
            className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search product, code, category or HSN"
            aria-label="Search products"
            className="h-9 w-full rounded-lg border border-hairline bg-canvas ps-9 pe-3 text-[13px] text-ink placeholder:text-muted focus:border-ink/30 focus-visible:outline-none"
          />
        </div>
        <div className="w-[140px]">
          <SelectInput
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="all">All Status</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </SelectInput>
        </div>
        <div className="w-[170px]">
          <SelectInput
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}
          >
            <option value="all">All Categories</option>
            {categories.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </SelectInput>
        </div>
      </div>

      <DataTable
        label="Rupyz product list"
        columns={columns}
        rows={filteredProducts}
        getRowId={(product) => product.sku_code}
        onRowClick={(product) => setSelectedSku(product.sku_code)}
        emptyState={
          <EmptyState
            icon={BoxIcon}
            title="No products match these filters"
            description="Try a different search, status or category, or add a new product."
          />
        }
        pageSize={10}
      />

      {selectedProduct ? (
        <ProductDetailsDrawer
          product={selectedProduct}
          onClose={() => setSelectedSku(null)}
        />
      ) : null}

      {addOpen ? (
        <AddProductDrawer
          onClose={() => setAddOpen(false)}
          onAdded={(name) => setToast(`${name} added to the product catalog.`)}
          onAddProduct={onAddProduct}
        />
      ) : null}
    </div>
  );
}
