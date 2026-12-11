import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { InventoryScreen } from "@/components/inventory/inventory-screen";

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

vi.mock("@/components/inventory/packaging-transfer-drawer", () => ({
  PackagingTransferDrawer: () => null,
}));
vi.mock("@/components/inventory/transfer-distributor-drawer", () => ({
  TransferDistributorDrawer: () => null,
}));
vi.mock("@/components/inventory/assemble-kit-drawer", () => ({
  AssembleKitDrawer: () => null,
}));
vi.mock("@/components/inventory/stock-adjustment-drawer", () => ({
  StockAdjustmentDrawer: () => null,
}));

describe("viewer read-only inventory", () => {
  it("renders all three tabs without write triggers", () => {
    render(
      <InventoryScreen
        initialTab="finished"
        finishedGoods={[]}
        packaging={[]}
        distributorRows={[]}
        locations={[]}
        products={[]}
        packagingMaterials={[]}
        canTransfer={false}
        errors={{ finished: null, packaging: null, consignment: null }}
        lookupError={null}
      />,
    );

    expect(screen.getByRole("button", { name: /Finished Goods/ })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Packaging at Factories/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Distributor Consignment/ }),
    ).toBeInTheDocument();

    expect(
      screen.queryByRole("button", { name: "Transfer to Distributor" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Assemble Kits" })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Stock Adjustment/ }),
    ).not.toBeInTheDocument();
  });

  it("shows the write triggers for staff", () => {
    render(
      <InventoryScreen
        initialTab="finished"
        finishedGoods={[]}
        packaging={[]}
        distributorRows={[]}
        locations={[]}
        products={[]}
        packagingMaterials={[]}
        canTransfer
        errors={{ finished: null, packaging: null, consignment: null }}
        lookupError={null}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Transfer to Distributor" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Assemble Kits" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Stock Adjustment/ }),
    ).toBeInTheDocument();
  });
});
