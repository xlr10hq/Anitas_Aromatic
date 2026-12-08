import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer, type ViteDevServer } from "vite";

import type { InventoryScreen as InventoryScreenComponent, InventoryScreenProps } from "@/components/inventory/inventory-screen";
import type { GrnHistoryPanel as GrnHistoryPanelComponent } from "@/components/buying/grn-history-panel";
import type { AssembleKitDrawer as AssembleKitDrawerComponent } from "@/components/inventory/assemble-kit-drawer";
import type { StockAdjustmentDrawer as StockAdjustmentDrawerComponent } from "@/components/inventory/stock-adjustment-drawer";
import type { TransferDistributorDrawer as TransferDistributorDrawerComponent } from "@/components/inventory/transfer-distributor-drawer";
import type { BuyingScreenProps } from "@/components/buying/buying-screen";
import type { FinishedGoodsView as FinishedGoodsViewComponent, FinishedGoodsViewProps } from "@/components/inventory/finished-goods-view";
import type { DistributorInventoryView as DistributorInventoryViewComponent, DistributorInventoryViewProps } from "@/components/inventory/distributor-inventory-view";
import type { PackagingFactoriesView as PackagingFactoriesViewComponent, PackagingFactoriesViewProps } from "@/components/inventory/packaging-factories-view";
import type { FinishedGoodsInventoryItem, PackagingInventoryItem } from "@/modules/inventory/types";
import type { GrnListItem } from "@/modules/procurement/types";
import type { ProductListItem } from "@/modules/masters/types";
import type { StorageLocationRow, UserRole } from "@/types/database";

type SearchParams = Record<string, string | string[] | undefined>;
type Page<Props> = (input: {
  searchParams: Promise<SearchParams>;
}) => Promise<{ props: Props }>;

const mockModule = "/__inventory-and-grn-test-actions.js";
const navigationModule = "/__test-navigation.js";
const drawerModule = "/__test-drawer.js";
const replacements = {
  "@/components/inventory/inventory-screen": ["InventoryScreen"],
  "@/components/buying/buying-screen": ["BuyingScreen"],
  "@/lib/masters-access": ["getMastersAccess"],
  "@/modules/inventory/balances": [
    "listFinishedGoodsInventory",
    "listPackagingInventory",
    "listDistributorInventory",
  ],
  "@/modules/inventory/adjustments": ["listStockAdjustments", "adjustStockManually"],
  "@/modules/inventory/kit-assembly": ["getKitAssemblyPreview", "assemblePrepackedKits"],
  "@/modules/inventory/transfers": ["transferDistributorStock"],
  "@/modules/procurement/transfers": ["transferPackagingToFactory"],
  "@/modules/masters/locations": ["listStorageLocations"],
  "@/modules/masters/packaging": ["listPackagingMaterials"],
  "@/modules/masters/products": ["listProducts"],
  "@/modules/masters/suppliers": ["listSuppliers"],
  "@/modules/procurement/grns": ["listGrns", "getGrnDetail"],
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
        { find: "next/navigation", replacement: navigationModule },
        { find: "@/components/ui/slide-over-drawer", replacement: drawerModule },
        ...Object.keys(replacements).map((find) => ({ find, replacement: mockModule })),
        { find: "@", replacement: fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "") },
      ],
    },
    plugins: [{
      name: "inventory-and-grn-test-actions",
      enforce: "pre",
      resolveId(id) {
        if ([mockModule, navigationModule, drawerModule].includes(id)) return id;
      },
      load(id) {
        if (id === navigationModule) {
          return `
            export const usePathname = () => "/test";
            export const useRouter = () => ({
              replace: () => { throw new Error("Unexpected navigation during render"); },
              refresh: () => { throw new Error("Unexpected refresh during render"); },
            });
          `;
        }
        if (id === drawerModule) {
          // Render the form and footer directly; the shared shell uses a browser portal.
          return `
            import { createElement, Fragment } from "react";
            export const SlideOverDrawer = ({ open, children, footer }) =>
              open ? createElement(Fragment, null, children, footer) : null;
          `;
        }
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

function receipts(count: number): GrnListItem[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `receipt-${index + 1}`,
    grn_number: `GRN-${index + 1}`,
    purchase_order_id: "purchase-order",
    po_number: "PO-1",
    po_type: "packaging",
    supplier_id: "supplier",
    supplier_name: "Manufacturer",
    delivery_location_id: "factory",
    delivery_location_name: "Factory",
    received_date: "2026-01-01",
    supplier_invoice_number: null,
    notes: null,
    received_by: "receiver",
    received_by_name: "Receiving clerk",
    item_count: 1,
    received_qty_total: 1,
    damaged_qty_total: 0,
    packaging_wastage_qty_total: 0,
    created_at: "2026-01-01T10:00:00Z",
  }));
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

test("inventory renders only the selected tab's count and error and hides write controls from viewers", async () => {
  const { InventoryScreen } = await vite.ssrLoadModule(
    "/src/components/inventory/inventory-screen.tsx",
  ) as { InventoryScreen: typeof InventoryScreenComponent };

  const { props } = await inventoryPage({
    searchParams: Promise.resolve({ tab: "packaging" }),
  });
  const screenProps: InventoryScreenProps = {
    ...props,
    finishedGoods: [batch],
    packaging: Array.from({ length: 500 }, (_, index) => ({
      ...packagingRow,
      packaging_material_id: `material-${index}`,
    })),
    errors: {
      finished: "Finished goods unavailable",
      packaging: "Factory stock unavailable",
      consignment: "Consignment unavailable",
    },
    lookupError: "Product lookup unavailable",
  };

  const viewerHtml = renderToStaticMarkup(createElement(InventoryScreen, screenProps));
  const editorHtml = renderToStaticMarkup(createElement(InventoryScreen, {
    ...screenProps,
    canTransfer: true,
  }));

  assert.match(viewerHtml, /aria-pressed="true"[^>]*>Packaging at Factories \(500\+\)/);
  assert.match(viewerHtml, /Factory stock unavailable/);
  assert.doesNotMatch(viewerHtml, /Finished Goods \(1\)|SOAP-B1|Finished goods unavailable|Consignment unavailable/);
  assert.doesNotMatch(viewerHtml, /Product lookup unavailable/);
  assert.match(editorHtml, /Product lookup unavailable/);

  for (const label of ["Transfer to Distributor", "Assemble Kits", "Stock Adjustment &amp; Audit"]) {
    assert.ok(!viewerHtml.includes(label), `Viewer should not see "${label}"`);
    assert.ok(editorHtml.includes(label), `Editor should see "${label}"`);
  }
});

test("GRN history keeps Previous available at the cap and explains an offset that was clamped", async () => {
  const { GrnHistoryPanel } = await vite.ssrLoadModule(
    "/src/components/buying/grn-history-panel.tsx",
  ) as { GrnHistoryPanel: typeof GrnHistoryPanelComponent };

  for (const [offset, nextDisabled, showWarning] of [
    ["4950", false, false],
    ["5000", true, false],
    ["5050", true, true],
  ] as const) {
    harness.configure({ role: "editor", calls, fixtures });
    fixtures.listGrns = { data: receipts(51), error: null };
    const { props } = await buyingPage({
      searchParams: Promise.resolve({ view: "grns", goffset: offset }),
    });
    const html = renderToStaticMarkup(createElement(GrnHistoryPanel, {
      grns: props.grns,
      initialSearch: props.initialGrnSearch,
      initialType: props.initialGrnType,
      initialOffset: props.initialGrnOffset,
      hasMore: props.grnHasMore,
      offsetCapped: props.grnOffsetCapped,
      atCap: props.grnAtCap,
      canReceive: true,
      error: null,
      onLogGrn() {},
    }));

    assertButtonDisabled(html, "Previous", false);
    assertButtonDisabled(html, "Next", nextDisabled);
    assert.equal(html.includes("Deep paging is limited to 5,000 GRNs"), showWarning, offset);
  }
});

function assertButtonDisabled(html: string, label: string, disabled: boolean) {
  const buttons = Array.from(html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/gs))
    .filter(([, , content]) => content.replace(/<[^>]*>/g, "").trim() === label);
  assert.equal(buttons.length, 1, `Expected one "${label}" button`);
  assert.equal(/\sdisabled=""/.test(buttons[0][1]), disabled, label);
}

const mainOffice: StorageLocationRow = {
  id: "office",
  name: "Central Office",
  location_type: "main_office",
  city: null,
  address: null,
  is_active: true,
  created_at: "2026-01-01",
  updated_at: null,
};

const activeProduct: ProductListItem = {
  id: "soap",
  sku_code: "SOAP-01",
  name: "Lavender soap",
  product_type: "single_product",
  rupyz_product_id: null,
  is_sold_separately: true,
  kit_packing_mode: null,
  default_mrp: 100,
  reorder_point: 2,
  default_manufacturer_id: null,
  default_manufacturer_name: null,
  is_active: true,
  created_at: "2026-01-01",
  updated_at: "2026-01-01",
};

test("transfer offers distributor destinations and transferable products before loading batches", async () => {
  const { TransferDistributorDrawer } = await vite.ssrLoadModule(
    "/src/components/inventory/transfer-distributor-drawer.tsx",
  ) as { TransferDistributorDrawer: typeof TransferDistributorDrawerComponent };
  const html = renderToStaticMarkup(createElement(TransferDistributorDrawer, {
    open: true,
    locations: [
      mainOffice,
      { ...mainOffice, id: "factory", location_type: "manufacturer", name: "Factory" },
      { ...mainOffice, id: "depot", location_type: "distributor", name: "North Depot" },
    ],
    products: [
      activeProduct,
      { ...activeProduct, id: "retired", is_active: false },
      { ...activeProduct, id: "on-order", product_type: "combo_kit", kit_packing_mode: "pack_on_order" },
      { ...activeProduct, id: "prepacked", product_type: "combo_kit", kit_packing_mode: "pre_packed" },
    ],
    onClose() {},
    onSaved() {},
  }));

  assert.match(html, /<input[^>]*readOnly=""[^>]*value="Central Office"/);
  assert.match(html, /<option value="depot">North Depot<\/option>/);
  assert.doesNotMatch(html, /<option value="(?:office|factory|retired|on-order)"/);
  assert.match(html, /<option value="soap"/);
  assert.match(html, /<option value="prepacked"/);
  assert.match(html, /<select[^>]*id="[^"]*-batch"[^>]*disabled=""/);
  assert.match(html, /Choose a product first/);
});

test("assembly cannot submit before a kit availability preview exists", async () => {
  const { AssembleKitDrawer } = await vite.ssrLoadModule(
    "/src/components/inventory/assemble-kit-drawer.tsx",
  ) as { AssembleKitDrawer: typeof AssembleKitDrawerComponent };
  const kit = { ...activeProduct, id: "ready-kit", product_type: "combo_kit", kit_packing_mode: "pre_packed" } as const;
  for (const kits of [[], [kit]]) {
    const html = renderToStaticMarkup(createElement(AssembleKitDrawer, {
      open: true,
      kits,
      onClose() {},
      onSaved() {},
    }));
    assertButtonDisabled(html, "Assemble kit", true);
    assert.equal(html.includes("No pre-packed combo kits"), kits.length === 0);
  }
});

test("Gate 3 requires inspection confirmation and only offers RTO for Main Office stock", async () => {
  const { StockAdjustmentDrawer } = await vite.ssrLoadModule(
    "/src/components/inventory/stock-adjustment-drawer.tsx",
  ) as { StockAdjustmentDrawer: typeof StockAdjustmentDrawerComponent };

  for (const locations of [
    [mainOffice],
    [{ ...mainOffice, id: "depot", location_type: "distributor" as const }],
  ]) {
    const html = renderToStaticMarkup(createElement(StockAdjustmentDrawer, {
      open: true,
      locations,
      products: [activeProduct],
      packagingMaterials: [],
      onClose() {},
      onSaved() {},
    }));
    assert.match(html, /Inspection notes/);
    assert.match(html, /I confirm the inspection and reason code are correct/);
    assert.match(html, /<option value="damaged_scrap"/);
    for (const reason of ["marketplace_rto_restock", "marketplace_rto_damaged"]) {
      assert.equal(html.includes(`<option value="${reason}"`), locations[0].id === mainOffice.id);
    }
    assertButtonDisabled(html, "Commit adjustment", true);
  }
});
