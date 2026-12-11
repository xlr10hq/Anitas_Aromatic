import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { DashboardScreen } from "@/components/dashboard/dashboard-screen";
import { DistributorsScreen } from "@/components/distributors/distributors-screen";
import { CommandPalette } from "@/components/layout/command-palette";
import type { DashboardSummary } from "@/modules/dashboard/types";
import type {
  B2bReorderTrackerBuyer,
  MonthlyDistributorClaimsResult,
} from "@/modules/distributors/types";
import { emptyGlobalSearchGroups } from "@/modules/search/types";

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
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/distributors/claim-detail-drawer", () => ({
  ClaimDetailDrawer: () => null,
}));
vi.mock("@/components/distributors/settle-claim-drawer", () => ({
  SettleClaimDrawer: () => null,
}));
vi.mock("@/modules/search/global-search", () => ({
  globalSearch: vi.fn(),
}));

import { globalSearch } from "@/modules/search/global-search";

const claims: MonthlyDistributorClaimsResult = {
  claim_month: "2026-12",
  summary: {
    distributor_count: 1,
    total_pending_claims: 1,
    total_settled_claims: 1,
    pending_net_variance: 50,
    settled_net_variance: -50,
    overall_net_variance: 0,
  },
  distributors: [
    {
      buyer_id: "11111111-1111-4111-8111-111111111111",
      company_name: "Acme Traders",
      gstin: "27BBBBB0000B1Z6",
      city: "Mumbai",
      base_discount_pct: 15,
      pending_count: 1,
      settled_count: 1,
      pending_variance: 50,
      settled_variance: -50,
      net_variance: 0,
      status: "partial",
      settlements: [
        {
          settlement_id: "settlement-1",
          settlement_number: "SET-2026-0001",
          claim_count: 1,
          net_variance_amount: -50,
          payment_reference: "UPI-123",
          settled_at: "2026-12-01T00:00:00Z",
        },
      ],
      items: [
        {
          id: "claim-1",
          order_id: "22222222-2222-4222-8222-222222222222",
          order_number: "ORD-2026-0001",
          order_date: "2026-12-01",
          dispatched_at: "2026-12-01T00:00:00Z",
          sku_code: "OIL-100",
          product_name: "Massage Oil",
          billed_quantity: 10,
          unit_mrp: 100,
          line_gross: 1000,
          base_discount_pct: 15,
          final_discount_pct: 20,
          variance_pct: 5,
          base_discount_amount: 150,
          actual_discount_amount: 200,
          rupee_variance: 50,
          status: "pending",
          settlement_id: null,
          settlement_number: null,
          payment_reference: null,
          settled_at: null,
        },
        {
          id: "claim-2",
          order_id: "33333333-3333-4333-8333-333333333333",
          order_number: "ORD-2026-0002",
          order_date: "2026-12-02",
          dispatched_at: "2026-12-02T00:00:00Z",
          sku_code: "OIL-100",
          product_name: "Massage Oil",
          billed_quantity: 5,
          unit_mrp: 100,
          line_gross: 500,
          base_discount_pct: 15,
          final_discount_pct: 5,
          variance_pct: -10,
          base_discount_amount: 75,
          actual_discount_amount: 25,
          rupee_variance: -50,
          status: "settled",
          settlement_id: "settlement-1",
          settlement_number: "SET-2026-0001",
          payment_reference: "UPI-123",
          settled_at: "2026-12-02T00:00:00Z",
        },
      ],
    },
  ],
};

const reorderBuyer = (
  bucket: B2bReorderTrackerBuyer["bucket"],
  id: string,
  name: string,
): B2bReorderTrackerBuyer =>
  ({
    buyer_id: id,
    company_name: name,
    buyer_type: "distributor",
    area_beat: "West",
    city: "Mumbai",
    state: "Maharashtra",
    contact_person: "Neha",
    phone: "+91 98200 11111",
    base_discount_pct: 15,
    last_order_date: "2026-11-01",
    next_reorder_due_date: "2026-12-01",
    days_since_last_order: bucket === "overdue" ? 40 : 10,
    days_until_due: bucket === "overdue" ? -10 : 20,
    bucket,
    last_order_id: "order-1",
    last_order_number: "ORD-2026-0001",
    last_order_net_amount: 1000,
  }) as B2bReorderTrackerBuyer;

const reorder = {
  as_of_date: "2026-12-11",
  counts: { overdue: 1, due_soon: 1, on_track: 1, never_ordered: 1, total: 4 },
  buyers: [
    reorderBuyer("overdue", "buyer-1", "Overdue Co"),
    reorderBuyer("due_soon", "buyer-2", "Due Soon Co"),
    reorderBuyer("on_track", "buyer-3", "On Track Co"),
    reorderBuyer("never_ordered", "buyer-4", "Never Ordered Co"),
  ],
};

const viewerSummary: DashboardSummary = {
  as_of_date: "2026-12-11",
  trend_days: 30,
  role: "viewer",
  inventory: {
    low_stock_products_count: 2,
    low_stock_packaging_count: 1,
    out_of_stock_products_count: 1,
    expiring_60d_count: 3,
    expiring_90d_count: 4,
    expired_in_stock_count: 1,
    expiring_batches: [],
  },
  procurement: null,
  orders: null,
  b2b_and_claims: null,
};

function distributorsProps(canSettle: boolean) {
  return {
    initialTab: "claims" as const,
    canRead: true,
    canSettle,
    claims,
    claimsError: null,
    initialMonth: "2026-12",
    initialClaimSearch: "",
    initialClaimStatus: "all" as const,
    reorder: null,
    reorderBuyers: [],
    reorderError: null,
    initialBucket: "all" as const,
    initialReorderSearch: "",
    initialReorderOffset: 0,
    reorderHasMore: false,
  };
}

describe("Sprint 8 distributor screens", () => {
  it("renders a net-to-zero claim group and admin-only settlement", () => {
    const { unmount } = render(<DistributorsScreen {...distributorsProps(true)} />);

    expect(screen.getByText("Acme Traders")).toBeInTheDocument();
    expect(screen.getAllByText("₹0.00").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Settle" })).toBeInTheDocument();
    unmount();

    render(<DistributorsScreen {...distributorsProps(false)} />);
    expect(screen.getByText("Acme Traders")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Settle" })).not.toBeInTheDocument();
  });

  it("renders the B2B urgency buckets in the reorder tracker", () => {
    render(
      <DistributorsScreen
        {...distributorsProps(true)}
        initialTab="reorder"
        reorder={reorder}
        reorderBuyers={reorder.buyers}
      />,
    );

    expect(screen.getByText("Overdue Co")).toBeInTheDocument();
    expect(screen.getByText("Due Soon Co")).toBeInTheDocument();
    expect(screen.getByText("On Track Co")).toBeInTheDocument();
    expect(screen.getByText("Never Ordered Co")).toBeInTheDocument();
    expect(screen.getAllByText("Overdue").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Due Soon").length).toBeGreaterThan(0);
    expect(screen.getAllByText("On Track").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Never Ordered").length).toBeGreaterThan(0);
  });
});

describe("Sprint 9 dashboard and command palette", () => {
  it("shows viewer inventory KPIs and restricted staff sections", () => {
    render(<DashboardScreen summary={viewerSummary} range={30} error={null} />);

    expect(screen.getByText("Low-stock SKUs")).toBeInTheDocument();
    expect(screen.getByText("Expiring in ≤60 days")).toBeInTheDocument();
    expect(screen.getAllByText("Staff only").length).toBeGreaterThan(0);
    expect(screen.getByText("Revenue trend is restricted")).toBeInTheDocument();
  });

  it("renders grouped global-search hits", async () => {
    vi.mocked(globalSearch).mockResolvedValue({
      data: {
        query: "oil",
        role: "admin",
        groups: {
          ...emptyGlobalSearchGroups(),
          products: [
            {
              id: "product-1",
              title: "OIL-100 · Massage Oil",
              subtitle: "Finished goods",
              badge: "single_product",
              is_active: true,
              href: "/masters/products?q=OIL-100",
            },
          ],
          packaging: [
            {
              id: "packaging-1",
              title: "BTL-100 · Amber Bottle",
              subtitle: "Bottle",
              badge: "bottle",
              is_active: true,
              href: "/masters/packaging?q=BTL-100",
            },
          ],
          locations: [
            {
              id: "location-1",
              title: "Main Office",
              subtitle: "Main office",
              badge: "main_office",
              is_active: true,
              href: "/masters/locations?q=Main",
            },
          ],
          purchase_orders: [
            {
              id: "po-1",
              title: "PO-2026-0001",
              subtitle: "Aroma Supplies",
              badge: "sent",
              is_active: true,
              href: "/buying?view=orders&q=PO-2026-0001",
            },
          ],
          orders: [
            {
              id: "order-1",
              title: "ORD-2026-0001",
              subtitle: "Acme Traders",
              badge: "pending",
              is_active: true,
              href: "/orders?q=ORD-2026-0001",
            },
          ],
        },
        total_count: 5,
      },
      error: null,
    });

    render(<CommandPalette open onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Search records"), {
      target: { value: "oil" },
    });

    expect(
      await screen.findByText("Products / SKUs", {}, { timeout: 2500 }),
    ).toBeInTheDocument();
    expect(screen.getByText("Packaging")).toBeInTheDocument();
    expect(screen.getByText("Locations")).toBeInTheDocument();
    expect(screen.getByText("Purchase Orders")).toBeInTheDocument();
    expect(screen.getByText("Sales Orders")).toBeInTheDocument();
    expect(screen.getByText("OIL-100 · Massage Oil")).toBeInTheDocument();
    expect(screen.getByText("PO-2026-0001")).toBeInTheDocument();
  });
});
