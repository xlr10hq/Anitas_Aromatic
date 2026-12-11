import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

import { StockAdjustmentDrawer } from "@/components/inventory/stock-adjustment-drawer";
import type { StorageLocationRow } from "@/types/database";
import type {
  PackagingMaterialListItem,
  ProductListItem,
} from "@/modules/masters/types";
import type { FinishedGoodsInventoryItem } from "@/modules/inventory/types";

const nav = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: nav.push,
    replace: nav.replace,
    refresh: nav.refresh,
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => "/inventory",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/modules/inventory/adjustments", () => ({
  adjustStockManually: vi.fn(),
  listStockAdjustments: vi.fn(),
}));
vi.mock("@/modules/inventory/balances", () => ({
  listFinishedGoodsInventory: vi.fn(),
}));

import { listStockAdjustments } from "@/modules/inventory/adjustments";
import { listFinishedGoodsInventory } from "@/modules/inventory/balances";

const MAIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CONSIGNMENT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PRODUCT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const BATCH = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const locations = [
  {
    id: MAIN,
    name: "Main Office",
    location_type: "main_office",
    is_active: true,
  },
  {
    id: CONSIGNMENT,
    name: "Acme Consignment",
    location_type: "distributor",
    is_active: true,
  },
] as StorageLocationRow[];

const products = [
  {
    id: PRODUCT,
    sku_code: "OIL-100",
    name: "Massage Oil",
    is_active: true,
  },
] as ProductListItem[];

const packagingMaterials = [
  {
    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    packaging_code: "BTL-100",
    name: "Amber Bottle",
    is_active: true,
    unit_of_measure: "pcs",
  },
] as PackagingMaterialListItem[];

const batch = {
  batch_id: BATCH,
  batch_number: "B-2026-001",
  product_id: PRODUCT,
  sku_code: "OIL-100",
  name: "Massage Oil",
  available: 12,
  expiry_date: "2027-12-31",
  expiry_status: "healthy",
} as FinishedGoodsInventoryItem;

function renderDrawer() {
  return render(
    <StockAdjustmentDrawer
      open
      locations={locations}
      products={products}
      packagingMaterials={packagingMaterials}
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
}

describe("Gate 3 stock adjustment", () => {
  it("restricts RTO reasons to products at the Main Office", async () => {
    vi.mocked(listStockAdjustments).mockResolvedValue({ data: [], error: null });
    vi.mocked(listFinishedGoodsInventory).mockResolvedValue({
      data: [batch],
      error: null,
    });

    renderDrawer();

    const reason = screen.getByLabelText(/Audit reason code/);
    expect(
      within(reason).getAllByRole("option", { name: /Marketplace RTO/ }),
    ).toHaveLength(2);

    fireEvent.click(
      within(screen.getByRole("group", { name: "Item type" })).getByRole("button", {
        name: "Packaging",
      }),
    );
    expect(
      within(screen.getByLabelText(/Audit reason code/)).queryByRole("option", {
        name: /Marketplace RTO/,
      }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      within(screen.getByRole("group", { name: "Item type" })).getByRole("button", {
        name: "Finished goods",
      }),
    );
    fireEvent.change(screen.getByLabelText(/Storage location/), {
      target: { value: CONSIGNMENT },
    });

    expect(
      within(screen.getByLabelText(/Audit reason code/)).queryByRole("option", {
        name: /Marketplace RTO/,
      }),
    ).not.toBeInTheDocument();
  });

  it("explains the zero-delta marketplace damaged audit", () => {
    vi.mocked(listStockAdjustments).mockResolvedValue({ data: [], error: null });
    vi.mocked(listFinishedGoodsInventory).mockResolvedValue({
      data: [batch],
      error: null,
    });

    renderDrawer();

    fireEvent.change(screen.getByLabelText(/Audit reason code/), {
      target: { value: "marketplace_rto_damaged" },
    });

    expect(screen.getByText(/zero-delta audit row/i)).toBeInTheDocument();
  });

  it("keeps Commit adjustment gated by notes and the Gate 3 confirmation", () => {
    vi.mocked(listStockAdjustments).mockResolvedValue({ data: [], error: null });
    vi.mocked(listFinishedGoodsInventory).mockResolvedValue({
      data: [batch],
      error: null,
    });

    renderDrawer();

    const commit = screen.getByRole("button", { name: /Commit adjustment/i });
    expect(commit).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/Inspection notes/), {
      target: { value: "Physical count inspected and signed off." },
    });

    expect(commit).toBeDisabled();

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /I confirm the inspection and reason code are correct/,
      }),
    );

    expect(commit).toBeEnabled();
  });
});
