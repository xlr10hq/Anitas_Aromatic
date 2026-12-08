import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer, type ViteDevServer } from "vite";

import type { InventoryScreenProps } from "@/components/inventory/inventory-screen";
import type { BuyingScreenProps } from "@/components/buying/buying-screen";
import type { FinishedGoodsView as FinishedGoodsViewComponent, FinishedGoodsViewProps } from "@/components/inventory/finished-goods-view";
import type { DistributorInventoryView as DistributorInventoryViewComponent, DistributorInventoryViewProps } from "@/components/inventory/distributor-inventory-view";
import type { PackagingFactoriesView as PackagingFactoriesViewComponent, PackagingFactoriesViewProps } from "@/components/inventory/packaging-factories-view";
import type { FinishedGoodsInventoryItem, PackagingInventoryItem } from "@/modules/inventory/types";
import type { GrnListItem } from "@/modules/procurement/types";
import type { UserRole } from "@/types/database";

type SearchParams = Record<string, string | string[] | undefined>;
type Page<Props> = (input: {
  searchParams: Promise<SearchParams>;
}) => Promise<{ props: Props }>;

const mockModule = "/__inventory-and-grn-test-actions.js";
const replacements = {
  "@/components/inventory/inventory-screen": ["InventoryScreen"],
  "@/components/buying/buying-screen": ["BuyingScreen"],
  "@/lib/masters-access": ["getMastersAccess"],
  "@/modules/inventory/balances": [
    "listFinishedGoodsInventory",
    "listPackagingInventory",
    "listDistributorInventory",
  ],
  "@/modules/masters/locations": ["listStorageLocations"],
  "@/modules/masters/packaging": ["listPackagingMaterials"],
  "@/modules/masters/products": ["listProducts"],
  "@/modules/masters/suppliers": ["listSuppliers"],
  "@/modules/procurement/grns": ["listGrns"],
  "@/modules/procurement/purchase-orders": ["listPurchaseOrders"],
  "@/modules/procurement/reorder-queue": ["getReorderQueue"],
};
const exportsToStub = Object.values(replacements).flat();

type ActionCall = [name: string, input: unknown];
type ActionFixture = {
  data: unknown[] | null;
  error: string | null;
} | Error;

let vite: ViteDevServer;
let inventoryPage: Page<InventoryScreenProps>;
let buyingPage: Page<BuyingScreenProps>;
let harness: { configure: (input: {
  role: UserRole;
  calls: ActionCall[];
  fixtures: Record<string, ActionFixture>;
}) => void };
let calls: ActionCall[];
let fixtures: Record<string, ActionFixture>;

before(async () => {
  // Load the actual TSX routes with Vite. Stub only server actions and the
  // screen boundary so assertions inspect the data the route hands to the UI.
  vite = await createServer({
    configFile: false,
    envFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, watch: null, ws: false },
    oxc: { jsx: { runtime: "automatic" } },
    resolve: {
      alias: [
        ...Object.keys(replacements).map((find) => ({ find, replacement: mockModule })),
        { find: "@", replacement: fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "") },
      ],
    },
    plugins: [{
      name: "inventory-and-grn-test-actions",
      enforce: "pre",
      resolveId(id) {
        if (id === mockModule) return id;
      },
      load(id) {
        if (id !== mockModule) return;
        const actionExports = exportsToStub
          .filter((name) => !["InventoryScreen", "BuyingScreen", "getMastersAccess"].includes(name))
          .map((name) => `export const ${name} = (input) => action(${JSON.stringify(name)}, input);`)
          .join("\n");
        return `
          let state;
          export const configure = (input) => { state = input; };
          export const InventoryScreen = () => null;
          export const BuyingScreen = () => null;
          export const getMastersAccess = async () => ({
            role: state.role,
            canManage: state.role === "admin",
          });
          async function action(name, input) {
            state.calls.push([name, input]);
            const fixture = state.fixtures[name];
            if (fixture instanceof Error) throw fixture;
            return fixture ?? { data: [], error: null };
          }
          ${actionExports}
        `;
      },
    }],
  });
  harness = await vite.ssrLoadModule(mockModule) as typeof harness;
  inventoryPage = (await vite.ssrLoadModule("/src/app/(app)/inventory/page.tsx")).default;
  buyingPage = (await vite.ssrLoadModule("/src/app/(app)/buying/page.tsx")).default;
});

after(async () => {
  await vite?.close();
});

beforeEach(() => {
  calls = [];
  fixtures = {};
  harness.configure({ role: "viewer", calls, fixtures });
});

test("viewer sees only Main Office balances for a missing or invalid inventory tab", async () => {
  for (const params of [{}, { tab: "unknown" }]) {
    calls.length = 0;
    const { props } = await inventoryPage({ searchParams: Promise.resolve(params) });

    assert.deepEqual(calls, [
      ["listFinishedGoodsInventory", { location_type: "main_office", only_in_stock: true, limit: 500 }],
    ]);
    assert.equal(props.initialTab, "finished");
    assert.equal(props.canTransfer, false);
    assert.deepEqual([props.locations, props.products, props.packagingMaterials], [[], [], []]);
  }
});

test("inventory uses the first tab parameter and fetches only factory stock for packaging", async () => {
  const { props } = await inventoryPage({
    searchParams: Promise.resolve({ tab: ["packaging", "consignment"] }),
  });

  assert.equal(props.initialTab, "packaging");
  assert.deepEqual(calls, [
    ["listPackagingInventory", { location_type: "manufacturer", only_in_stock: true, limit: 500 }],
  ]);
  assert.deepEqual([props.finishedGoods, props.distributorRows], [[], []]);
});

for (const role of ["admin", "editor"] as const) {
  test(`${role} receives consignment inventory and the write-drawer lookups`, async () => {
    harness.configure({ role, calls, fixtures });
    const rows = [{ batch_id: "batch-1" }];
    fixtures.listDistributorInventory = { data: rows, error: null };
    const { props } = await inventoryPage({
      searchParams: Promise.resolve({ tab: "consignment" }),
    });

    assert.deepEqual(calls, [
      ["listDistributorInventory", { only_in_stock: true, limit: 500 }],
      ["listStorageLocations", { is_active: true }],
      ["listProducts", undefined],
      ["listPackagingMaterials", undefined],
    ]);
    assert.equal(props.initialTab, "consignment");
    assert.equal(props.canTransfer, true);
    assert.deepEqual(props.distributorRows, rows);
  });
}

test("inventory separates the active tab failure from sanitized drawer lookup failures", async () => {
  harness.configure({ role: "editor", calls, fixtures });
  fixtures.listPackagingInventory = new Error("internal query details");
  fixtures.listProducts = { data: null, error: 'relation "private_catalog" does not exist' };

  const { props } = await inventoryPage({
    searchParams: Promise.resolve({ tab: "packaging" }),
  });

  assert.deepEqual(props.packaging, []);
  assert.deepEqual(props.errors, {
    finished: null,
    packaging: "Could not load packaging balances.",
    consignment: null,
  });
  assert.equal(props.lookupError, "Could not load products for the inventory drawers.");
});

function receipts(count: number): Pick<GrnListItem, "id">[] {
  return Array.from({ length: count }, (_, index) => ({ id: `receipt-${index + 1}` }));
}

for (const { query, offset, capped, atCap, count, hasMore } of [
  { query: "-1", offset: 0, capped: false, atCap: false, count: 51, hasMore: true },
  { query: "1.5", offset: 0, capped: false, atCap: false, count: 50, hasMore: false },
  { query: "4950", offset: 4950, capped: false, atCap: false, count: 51, hasMore: true },
  { query: "5000", offset: 5000, capped: false, atCap: true, count: 51, hasMore: false },
  { query: "5001", offset: 5000, capped: true, atCap: true, count: 51, hasMore: false },
]) {
  test(`GRN history handles requested offset ${query} with ${count} returned rows`, async () => {
    harness.configure({ role: "editor", calls, fixtures });
    const rows = receipts(count);
    fixtures.listGrns = { data: rows, error: null };
    const { props } = await buyingPage({
      searchParams: Promise.resolve({
        view: "grns",
        goffset: query,
        gq: "  GRN-23  ",
        gtype: "packaging",
      }),
    });

    assert.deepEqual(calls.filter(([name]) => name === "listGrns"), [
      ["listGrns", { offset, limit: 51, search: "GRN-23", po_type: "packaging" }],
    ]);
    assert.equal(props.initialGrnOffset, offset);
    assert.equal(props.grnOffsetCapped, capped);
    assert.equal(props.grnAtCap, atCap);
    assert.equal(props.grnHasMore, hasMore);
    assert.equal(props.grns.length, 50);
    assert.equal(props.grns.at(-1)?.id, "receipt-50");
  });
}

const batch: FinishedGoodsInventoryItem = {
  product_id: "product-1",
  sku_code: "SOAP-01",
  name: "Lavender soap",
  product_type: "single_product",
  is_active: true,
  batch_id: "batch-1",
  batch_number: "SOAP-B1",
  mfg_date: "2026-01-01",
  expiry_date: "2027-01-01",
  batch_mrp: 100,
  location_id: "main-office",
  location_name: "Main Office",
  location_type: "main_office",
  days_to_expiry: 60,
  expiry_status: "expiring_soon",
  on_hand: 10,
  reserved: 10,
  available: 0,
  reorder_point: 2,
  sku_total_available: 8,
  low_stock: false,
};

test("finished goods shows expiring and expired badges and distinguishes batch depletion", async () => {
  const { FinishedGoodsView } = await vite.ssrLoadModule(
    "/src/components/inventory/finished-goods-view.tsx",
  ) as { FinishedGoodsView: typeof FinishedGoodsViewComponent };
  const props: FinishedGoodsViewProps = {
    rows: [
      batch,
      { ...batch, batch_id: "batch-2", batch_number: "SOAP-B2", days_to_expiry: -1, expiry_status: "expired" },
    ],
  };
  const html = renderToStaticMarkup(createElement(FinishedGoodsView, props));

  assert.match(html, />SOAP-B1</);
  assert.match(html, />SOAP-B2</);
  assert.match(html, />Expiring soon</);
  assert.match(html, /bg-status-critical"[^>]*><\/span>Expired</);
  assert.match(html, />Low Stock</);
  assert.doesNotMatch(html, />Shortage</);
});

test("finished goods displays its truncation notice at 500 rows, but not at 499", async () => {
  const { FinishedGoodsView } = await vite.ssrLoadModule(
    "/src/components/inventory/finished-goods-view.tsx",
  ) as { FinishedGoodsView: typeof FinishedGoodsViewComponent };
  const rows = Array.from({ length: 499 }, (_, index) => ({ ...batch, batch_id: `batch-${index}` }));
  const notice = /Showing the first 500 batch rows/;

  assert.doesNotMatch(renderToStaticMarkup(createElement(FinishedGoodsView, { rows })), notice);
  assert.match(
    renderToStaticMarkup(createElement(FinishedGoodsView, {
      rows: [...rows, { ...batch, batch_id: "batch-final" }],
    })),
    notice,
  );
});

test("consignment groups batches by location and shows balances without readable buyer data", async () => {
  const { DistributorInventoryView } = await vite.ssrLoadModule(
    "/src/components/inventory/distributor-inventory-view.tsx",
  ) as { DistributorInventoryView: typeof DistributorInventoryViewComponent };
  const first = {
    ...batch,
    location_id: "north",
    location_name: "North Depot",
    buyer_id: null,
    buyer_name: null,
  };
  const props: DistributorInventoryViewProps = {
    rows: [
      first,
      { ...first, batch_id: "batch-2" },
      { ...first, location_id: "south", location_name: "South Depot", buyer_name: "South Trading" },
    ],
  };
  const html = renderToStaticMarkup(createElement(DistributorInventoryView, props));

  assert.match(html, />All consignments \(3\)</);
  assert.match(html, />North Depot \(2\)</);
  assert.match(html, />South Depot \(1\)</);
  assert.match(html, />North Depot</);
  assert.match(html, />South Trading</);
  assert.match(html, />Distributor Consignment</);
});

const packagingRow: PackagingInventoryItem = {
  packaging_material_id: "material-1",
  packaging_code: "CAP-1",
  name: "Bottle cap",
  category: "cap",
  unit_of_measure: "pcs",
  location_id: "factory-1",
  location_name: "West Factory",
  location_type: "manufacturer",
  supplier_id: "manufacturer-1",
  supplier_name: "West Manufacturing",
  reorder_point: 5,
  on_hand: 3,
  reserved: 3,
  available: 0,
  low_stock: true,
};

test("factory packaging shows the warehouse shortage and hides sending controls from viewers", async () => {
  const { PackagingFactoriesView } = await vite.ssrLoadModule(
    "/src/components/inventory/packaging-factories-view.tsx",
  ) as { PackagingFactoriesView: typeof PackagingFactoriesViewComponent };
  const props: PackagingFactoriesViewProps = {
    rows: [packagingRow],
    canTransfer: false,
    onTransfer() {},
  };
  const html = renderToStaticMarkup(createElement(PackagingFactoriesView, props));

  assert.match(html, />West Factory \(1\)</);
  assert.match(html, />West Manufacturing</);
  assert.match(html, />Shortage</);
  assert.doesNotMatch(html, /Send Packaging to Factory/);
  assert.match(
    renderToStaticMarkup(createElement(PackagingFactoriesView, { ...props, canTransfer: true })),
    /Send Packaging to Factory/,
  );
});
