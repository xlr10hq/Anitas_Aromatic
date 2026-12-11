import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { BuyersScreen } from "@/components/masters/buyers-screen";
import { calculateOfferPreview } from "@/components/masters/offer-drawer";
import { SuppliersScreen } from "@/components/masters/suppliers-screen";
import type { BuyerListItem, SupplierListItem } from "@/modules/masters/types";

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
  usePathname: () => "/masters/suppliers",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/modules/masters/suppliers", () => ({
  createSupplier: vi.fn(),
  updateSupplier: vi.fn(),
  toggleSupplierActive: vi.fn(),
}));

vi.mock("@/modules/masters/buyers", () => ({
  toggleBuyerActive: vi.fn(),
}));

vi.mock("@/components/masters/buyer-drawer", () => ({
  BuyerDrawer: () => null,
}));

vi.mock("@/modules/masters/offers", () => ({
  createOffer: vi.fn(),
  updateOffer: vi.fn(),
}));

const supplier = {
  id: "supplier-1",
  name: "Aroma Supplies",
  supplier_type: "manufacturer",
  gstin: "27AAAAA0000A1Z5",
  contact_name: "Rhea Shah",
  contact_email: "rhea@example.com",
  phone: "+91 98200 00000",
  lead_time_days: 14,
  linked_location_id: "loc-factory",
  linked_location_name: "Factory Warehouse",
  is_active: true,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
} as SupplierListItem;

const buyer = {
  id: "buyer-1",
  rupyz_customer_id: null,
  company_name: "Acme Traders",
  buyer_type: "distributor",
  gstin: "27BBBBB0000B1Z6",
  base_discount_pct: 15,
  payment_terms: "30 days",
  area_beat: "West",
  city: "Mumbai",
  state: "Maharashtra",
  contact_person: "Neha Kulkarni",
  phone: "+91 98200 11111",
  email: "neha@example.com",
  linked_location_id: "loc-consignment",
  linked_location_name: "Acme Consignment",
  last_order_date: null,
  next_reorder_due_date: null,
  is_active: true,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
} as BuyerListItem;

function renderSuppliers(canManage: boolean, canReadSuppliers: boolean, rows = [supplier]) {
  return render(
    <SuppliersScreen
      initialRows={rows}
      initialError={null}
      canManage={canManage}
      canReadSuppliers={canReadSuppliers}
    />,
  );
}

function renderBuyers(canManage: boolean, canRead: boolean, rows = [buyer]) {
  return render(
    <BuyersScreen
      initialRows={rows}
      initialError={null}
      canManage={canManage}
      canRead={canRead}
    />,
  );
}

describe("masters role rendering", () => {
  it("restricts suppliers and buyers for viewers", () => {
    renderSuppliers(false, false, []);
    expect(screen.getByText("Supplier data is restricted")).toBeInTheDocument();

    renderBuyers(false, false, []);
    expect(screen.getByText("Buyers are restricted for your role")).toBeInTheDocument();
  });

  it("renders editor tables without create/edit/deactivate controls", () => {
    const { unmount } = renderSuppliers(false, true);
    expect(screen.getByText("Aroma Supplies")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add Supplier" })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Edit Aroma Supplies" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /deactivate/i })).not.toBeInTheDocument();
    unmount();

    renderBuyers(false, true);
    expect(screen.getByText("Acme Traders")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add Buyer" })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Edit Acme Traders" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /deactivate/i })).not.toBeInTheDocument();
  });

  it("renders admin create/edit/deactivate controls", () => {
    const { unmount } = renderSuppliers(true, true);
    expect(screen.getByRole("button", { name: "Add Supplier" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Edit Aroma Supplies" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Deactivate" })).toBeInTheDocument();
    unmount();

    renderBuyers(true, true);
    expect(screen.getByRole("button", { name: "Add Buyer" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Edit Acme Traders" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Deactivate" })).toBeInTheDocument();
  });
});

describe("offer live calculator", () => {
  it("bills buy-x-get-y on billed units only", () => {
    const preview = calculateOfferPreview(
      {
        offer_type: "buy_x_get_y",
        buy_quantity: 10,
        get_free_quantity: 1,
        extra_discount_pct: 0,
      },
      10,
      100,
    );

    expect(preview.billedUnits).toBe(10);
    expect(preview.freeUnits).toBe(1);
    expect(preview.totalUnits).toBe(11);
    expect(preview.grossValue).toBe(1000);
    expect(preview.netPayable).toBe(1000);
    expect(preview.effectiveDiscountPct).toBeCloseTo((1 / 11) * 100, 6);
  });

  it("applies extra discount to net payable", () => {
    const preview = calculateOfferPreview(
      {
        offer_type: "extra_discount",
        buy_quantity: 0,
        get_free_quantity: 0,
        extra_discount_pct: 25,
      },
      10,
      100,
    );

    expect(preview.billedUnits).toBe(10);
    expect(preview.freeUnits).toBe(0);
    expect(preview.grossValue).toBe(1000);
    expect(preview.effectiveDiscountPct).toBe(25);
    expect(preview.netPayable).toBe(750);
  });
});
