import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { BuyingScreen } from "@/components/buying/buying-screen";
import { LogGrnDrawer } from "@/components/buying/log-grn-drawer";
import { PurchaseOrderDrawer } from "@/components/buying/purchase-order-drawer";
import type {
  PurchaseOrderDetail,
  PurchaseOrderListItem,
  ReceivablePurchaseOrder,
} from "@/modules/procurement/types";
import type { ProductListItem } from "@/modules/masters/types";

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
  usePathname: () => "/buying",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/modules/procurement/purchase-orders", () => ({
  approvePurchaseOrder: vi.fn(),
  cancelPurchaseOrder: vi.fn(),
  checkFactoryPackagingSufficiency: vi.fn(),
  createPurchaseOrder: vi.fn(),
  deleteDraftPurchaseOrder: vi.fn(),
  getPurchaseOrderDetail: vi.fn(),
  getPurchaseOrderPrintData: vi.fn(),
  markPurchaseOrderSent: vi.fn(),
  replaceDraftPurchaseOrderItems: vi.fn(),
  updateDraftPurchaseOrder: vi.fn(),
}));

vi.mock("@/modules/procurement/grns", () => ({
  listReceivablePurchaseOrders: vi.fn(),
  previewGrnImpact: vi.fn(),
  submitGrn: vi.fn(),
}));

vi.mock("@/modules/masters/products", () => ({
  listProducts: vi.fn(),
}));

import { getPurchaseOrderDetail } from "@/modules/procurement/purchase-orders";
import {
  listReceivablePurchaseOrders,
  previewGrnImpact,
  submitGrn,
} from "@/modules/procurement/grns";
import { listProducts } from "@/modules/masters/products";

const draftPo = {
  id: "11111111-1111-4111-8111-111111111111",
  po_number: "PO-2026-0001",
  po_type: "finished_goods",
  status: "draft",
  supplier_id: "supplier-1",
  supplier_name: "Aroma Supplies",
  delivery_location_id: "loc-main",
  delivery_location_name: "Main Office",
  order_date: "2026-12-01",
  expected_delivery_date: "2026-12-10",
  notes: null,
  subtotal_amount: 1000,
  tax_amount: 180,
  round_off_amount: 0,
  total_amount: 1180,
  item_count: 1,
  ordered_qty_total: 10,
  received_qty_total: 0,
  approved_at: null,
  sent_at: null,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
} as PurchaseOrderListItem;

const draftDetail = {
  ...draftPo,
  created_by: "user-1",
  created_by_name: "Akhil",
  approved_by: null,
  approved_by_name: null,
  cancelled_by: null,
  cancelled_at: null,
  cancellation_reason: null,
  items: [
    {
      id: "line-1",
      item_type: "product",
      item_id: "22222222-2222-4222-8222-222222222222",
      item_code: "OIL-100",
      item_name: "Massage Oil",
      unit_of_measure: "pcs",
      hsn_code: "3304",
      ordered_qty: 10,
      received_qty: 0,
      unit_price: 100,
      gst_pct: 18,
      line_subtotal: 1000,
      line_tax: 180,
      line_total: 1180,
    },
  ],
} as PurchaseOrderDetail;

const product = {
  id: "22222222-2222-4222-8222-222222222222",
  sku_code: "OIL-100",
  name: "Massage Oil",
  default_mrp: 500,
} as ProductListItem;

const receivablePo = {
  id: "11111111-1111-4111-8111-111111111111",
  po_number: "PO-2026-0001",
  po_type: "finished_goods",
  status: "sent",
  supplier_id: "supplier-1",
  supplier_name: "Aroma Supplies",
  delivery_location_id: "loc-main",
  delivery_location_name: "Main Office",
  order_date: "2026-12-01",
  expected_delivery_date: "2026-12-10",
  notes: null,
  item_count: 2,
  remaining_qty_total: 12,
  items: [
    {
      purchase_order_item_id: "33333333-3333-4333-8333-333333333333",
      item_type: "product",
      item_id: "22222222-2222-4222-8222-222222222222",
      item_code: "OIL-100",
      item_name: "Massage Oil",
      unit_of_measure: "pcs",
      ordered_qty: 10,
      received_qty: 0,
      remaining_qty: 10,
      unit_price: 100,
      requires_batch: true,
    },
    {
      purchase_order_item_id: "44444444-4444-4444-8444-444444444444",
      item_type: "packaging",
      item_id: "55555555-5555-4555-8555-555555555555",
      item_code: "BTL-100",
      item_name: "Amber Bottle",
      unit_of_measure: "pcs",
      ordered_qty: 2,
      received_qty: 0,
      remaining_qty: 2,
      unit_price: 20,
      requires_batch: false,
    },
  ],
} as ReceivablePurchaseOrder;

function buyingProps(canManage: boolean, canRead: boolean) {
  return {
    reorderQueue: [],
    purchaseOrders: canRead ? [draftPo] : [],
    grns: [],
    manufacturers: [],
    products: [],
    packagingMaterials: [],
    locations: [],
    canManage,
    canRead,
    initialError: null,
    initialPoSearch: "",
    initialPoStatus: "" as const,
    initialGrnSearch: "",
    initialGrnType: "" as const,
    initialGrnOffset: 0,
    grnHasMore: false,
    grnOffsetCapped: false,
    grnAtCap: false,
    initialView: "orders" as const,
  };
}

describe("buying role boundaries and Gate 1", () => {
  it("restricts the buying workspace for viewers", () => {
    render(<BuyingScreen {...buyingProps(false, false)} />);
    expect(screen.getByText("Buying is restricted for your role")).toBeInTheDocument();
  });

  it("shows POs to editors without create/edit controls", () => {
    render(<BuyingScreen {...buyingProps(false, true)} />);
    expect(screen.getByText("PO-2026-0001")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create PO" })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Edit draft PO-2026-0001" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View" })).toBeInTheDocument();
  });

  it("shows Create PO and draft edit triggers to admins", () => {
    render(<BuyingScreen {...buyingProps(true, true)} />);
    expect(screen.getByRole("button", { name: "Create PO" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Edit draft PO-2026-0001" }),
    ).toBeInTheDocument();
  });

  it("shows the Gate 1 approve control to admins", async () => {
    vi.mocked(getPurchaseOrderDetail).mockResolvedValue({
      data: draftDetail,
      error: null,
    });

    render(
      <PurchaseOrderDrawer
        open
        poId="11111111-1111-4111-8111-111111111111"
        manufacturers={[]}
        products={[product]}
        packagingMaterials={[]}
        locations={[]}
        canManage
        onClose={vi.fn()}
        onSaved={vi.fn()}
        onChanged={vi.fn()}
        onDeleted={vi.fn()}
      />,
    );

    expect(await screen.findByRole("button", { name: "Approve PO" })).toBeInTheDocument();
  });

  it("hides the Gate 1 approve control from editors", async () => {
    vi.mocked(getPurchaseOrderDetail).mockResolvedValue({
      data: draftDetail,
      error: null,
    });

    render(
      <PurchaseOrderDrawer
        open
        poId="11111111-1111-4111-8111-111111111111"
        manufacturers={[]}
        products={[product]}
        packagingMaterials={[]}
        locations={[]}
        canManage={false}
        onClose={vi.fn()}
        onSaved={vi.fn()}
        onChanged={vi.fn()}
        onDeleted={vi.fn()}
      />,
    );

    expect(
      await screen.findByText("Draft — awaiting Gate 1 approval"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve PO" })).not.toBeInTheDocument();
  });
});

describe("Gate 2 GRN receiving", () => {
  it("requires the confirmation toggle and hides packaging batch fields", async () => {
    vi.mocked(listReceivablePurchaseOrders).mockResolvedValue({
      data: [receivablePo],
      error: null,
    });
    vi.mocked(listProducts).mockResolvedValue({ data: [product], error: null });
    vi.mocked(previewGrnImpact).mockResolvedValue({ data: null, error: null });

    render(
      <LogGrnDrawer open initialPoId="11111111-1111-4111-8111-111111111111" onClose={vi.fn()} onSubmitted={vi.fn()} />,
    );

    await screen.findByText("Massage Oil");

    const submit = screen.getByRole("button", { name: /Post GRN/i });
    expect(submit).toBeDisabled();

    fireEvent.click(
      screen.getByLabelText("I confirm the physical count matches this receipt"),
    );

    await waitFor(() => expect(submit).toBeEnabled());

    expect(screen.getAllByLabelText(/Batch number/)).toHaveLength(1);
    expect(screen.getAllByLabelText(/Expiry date/)).toHaveLength(1);
    expect(screen.getAllByLabelText(/Packaging wastage/)).toHaveLength(1);
  });

  it("renders committed success with a detail warning and no resubmit", async () => {
    vi.mocked(listReceivablePurchaseOrders).mockResolvedValue({
      data: [receivablePo],
      error: null,
    });
    vi.mocked(listProducts).mockResolvedValue({ data: [product], error: null });
    vi.mocked(previewGrnImpact).mockResolvedValue({ data: null, error: null });
    vi.mocked(submitGrn).mockResolvedValue({
      data: {
        grn_id: "grn-1",
        grn_number: "GRN-2026-0001",
        po_status: "closed",
        detail: null,
        detail_error: "detail read failed",
      },
      error: null,
    });

    render(
      <LogGrnDrawer open initialPoId="11111111-1111-4111-8111-111111111111" onClose={vi.fn()} onSubmitted={vi.fn()} />,
    );

    await screen.findByText("Massage Oil");

    fireEvent.change(screen.getAllByLabelText(/Good qty/)[0], {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText(/Batch number/), {
      target: { value: "B-2026-001" },
    });
    fireEvent.change(screen.getByLabelText(/Expiry date/), {
      target: { value: "2027-12-31" },
    });
    fireEvent.click(
      screen.getByLabelText("I confirm the physical count matches this receipt"),
    );
    fireEvent.click(screen.getByRole("button", { name: /Post GRN/i }));

    expect(await screen.findByText("Goods receipt posted")).toBeInTheDocument();
    expect(screen.getByText(/GRN committed/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Post GRN/i })).not.toBeInTheDocument();
  });
});
