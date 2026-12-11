import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { CreateOrderDrawer } from "@/components/orders/create-order-drawer";
import { FefoDispatchDrawer } from "@/components/orders/fefo-dispatch-drawer";
import type {
  OrderFefoSuggestion,
  OrderListItem,
  OrderPricingPreview,
} from "@/modules/orders/types";
import type { BuyerListItem, ProductListItem } from "@/modules/masters/types";
import type { StorageLocationRow } from "@/types/database";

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
  usePathname: () => "/orders",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/modules/orders/orders", () => ({
  createOrder: vi.fn(),
  previewOrderPricing: vi.fn(),
}));

vi.mock("@/modules/orders/dispatch", () => ({
  dispatchOrder: vi.fn(),
  getOrderFefoSuggestions: vi.fn(),
}));

import { previewOrderPricing } from "@/modules/orders/orders";
import { getOrderFefoSuggestions } from "@/modules/orders/dispatch";

const BUYER = "11111111-1111-4111-8111-111111111111";
const PRODUCT = "22222222-2222-4222-8222-222222222222";
const LOCATION = "33333333-3333-4333-8333-333333333333";
const ORDER = "44444444-4444-4444-8444-444444444444";
const ITEM = "55555555-5555-4555-8555-555555555555";
const BATCH = "66666666-6666-4666-8666-666666666666";
const COMPONENT = "77777777-7777-4777-8777-777777777777";
const COMPONENT_BATCH = "88888888-8888-4888-8888-888888888888";
const PACKAGING = "99999999-9999-4999-8999-999999999999";
const KIT_ITEM = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const buyer = {
  id: BUYER,
  company_name: "Acme Traders",
  buyer_type: "wholesale_retailer",
  base_discount_pct: 15,
  payment_terms: "30 days",
  gstin: null,
  city: "Mumbai",
  state: "Maharashtra",
  contact_person: "Neha",
  phone: null,
  email: null,
  linked_location_id: null,
} as BuyerListItem;

const product = {
  id: PRODUCT,
  sku_code: "OIL-100",
  name: "Massage Oil",
  is_active: true,
  is_sold_separately: true,
  default_mrp: 100,
  product_type: "single_product",
} as ProductListItem;

const location = {
  id: LOCATION,
  name: "Main Office",
  location_type: "main_office",
  is_active: true,
} as StorageLocationRow;

const preview: OrderPricingPreview = {
  buyer_id: BUYER,
  buyer_name: "Acme Traders",
  buyer_type: "wholesale_retailer",
  base_discount_pct: 15,
  order_date: "2026-12-11",
  lines: [
    {
      product_id: PRODUCT,
      sku_code: "OIL-100",
      product_name: "Massage Oil",
      product_type: "single_product",
      is_sold_separately: true,
      billed_quantity: 10,
      free_quantity: 2,
      total_quantity: 12,
      unit_mrp: 100,
      applied_offer_id: "offer-1",
      applied_offer_title: "Buy 10 Get 2",
      base_discount_pct: 15,
      extra_discount_pct: 5,
      final_discount_pct: 20,
      line_gross: 1000,
      line_discount: 200,
      line_net: 800,
      eligible_offers: [
        {
          id: "offer-1",
          title: "Buy 10 Get 2",
          offer_type: "buy_x_get_y",
          applicable_product_id: null,
          applicable_buyer_type: null,
          buy_quantity: 10,
          get_free_quantity: 2,
          extra_discount_pct: 0,
          valid_from: null,
          valid_to: null,
        },
      ],
    },
  ],
  totals: {
    billed_quantity: 10,
    free_quantity: 2,
    gross_amount: 1000,
    discount_amount: 200,
    net_amount: 800,
  },
};

const order = {
  id: ORDER,
  order_number: "ORD-2026-0001",
  status: "pending",
  fulfilled_from_location_id: LOCATION,
  location_name: "Main Office",
  awb_number: null,
} as OrderListItem;

const fefoSuggestion: OrderFefoSuggestion = {
  order_id: ORDER,
  order_number: "ORD-2026-0001",
  fulfilled_from_location_id: LOCATION,
  can_dispatch: false,
  lines: [
    {
      order_item_id: ITEM,
      product_id: PRODUCT,
      sku_code: "OIL-100",
      product_name: "Massage Oil",
      product_type: "single_product",
      kit_packing_mode: null,
      billed_quantity: 2,
      free_quantity: 0,
      total_quantity: 2,
      unit_mrp: 100,
      product_allocations: [
        {
          product_id: PRODUCT,
          sku_code: "OIL-100",
          product_name: "Massage Oil",
          batch_id: BATCH,
          batch_number: "B-2026-001",
          expiry_date: "2027-12-31",
          batch_mrp: 100,
          available_qty: 10,
          quantity: 2,
        },
      ],
      shortage_qty: 0,
      can_fulfil: true,
    },
    {
      order_item_id: KIT_ITEM,
      product_id: COMPONENT,
      sku_code: "KIT-1",
      product_name: "Gift Kit",
      product_type: "combo_kit",
      kit_packing_mode: "pack_on_order",
      billed_quantity: 1,
      free_quantity: 0,
      total_quantity: 1,
      unit_mrp: 500,
      product_allocations: [
        {
          product_id: COMPONENT,
          sku_code: "COMP-1",
          product_name: "Kit Component",
          batch_id: COMPONENT_BATCH,
          batch_number: "C-2026-001",
          expiry_date: "2027-10-31",
          batch_mrp: 200,
          available_qty: 4,
          quantity: 1,
        },
      ],
      shortage_qty: 0,
      can_fulfil: true,
    },
  ],
  packaging_requirements: [
    {
      order_item_id: KIT_ITEM,
      product_id: COMPONENT,
      packaging_material_id: PACKAGING,
      packaging_code: "BTL-100",
      name: "Amber Bottle",
      required_qty: 2,
      available_qty: 5,
      shortage_qty: 0,
      sufficient: true,
    },
  ],
};

describe("CreateOrderDrawer", () => {
  it("shows buyer discount, billed/free split and a working offer clear control", async () => {
    vi.mocked(previewOrderPricing).mockResolvedValue({ data: preview, error: null });

    render(
      <CreateOrderDrawer
        open
        initialBuyerId={BUYER}
        products={[product]}
        buyers={[buyer]}
        locations={[location]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.getByText("Buyer discount 15%")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Line 1 product/), {
      target: { value: PRODUCT },
    });

    expect(await screen.findByText("Billed 10", {}, { timeout: 2500 })).toBeInTheDocument();
    expect(screen.getByText("Free 2")).toBeInTheDocument();
    expect(screen.getByText("Physical units to deduct").parentElement).toHaveTextContent(
      "12",
    );

    const clear = screen.getByRole("button", { name: "Clear" });
    expect(clear).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Offer"), {
      target: { value: "offer-1" },
    });
    expect(clear).toBeEnabled();

    fireEvent.click(clear);
    expect(clear).toBeDisabled();
  });
});

describe("FefoDispatchDrawer", () => {
  it("renders FEFO batches, kit components and packaging, disabling dispatch when short", async () => {
    vi.mocked(getOrderFefoSuggestions).mockResolvedValue({
      data: fefoSuggestion,
      error: null,
    });

    render(
      <FefoDispatchDrawer
        open
        order={order}
        onClose={vi.fn()}
        onDispatched={vi.fn()}
      />,
    );

    expect((await screen.findAllByText(/B-2026-001/)).length).toBeGreaterThan(0);
    expect(screen.getByText(/Kit Component/)).toBeInTheDocument();
    expect(screen.getByText(/Amber Bottle/)).toBeInTheDocument();
    expect(screen.getByText(/Required 2/)).toBeInTheDocument();
    expect(screen.getByText(/Available 10/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Verify & Dispatch Order/ }),
    ).toBeDisabled();
  });

  it("enables dispatch when every line can be fulfilled", async () => {
    vi.mocked(getOrderFefoSuggestions).mockResolvedValue({
      data: { ...fefoSuggestion, can_dispatch: true },
      error: null,
    });

    render(
      <FefoDispatchDrawer
        open
        order={order}
        onClose={vi.fn()}
        onDispatched={vi.fn()}
      />,
    );

    const button = await screen.findByRole("button", {
      name: /Verify & Dispatch Order/,
    });

    await waitFor(() => expect(button).toBeEnabled());
  });
});
