/**
 * Shared result + payload shapes for the orders server actions.
 *
 * Keeping these here (instead of inside the `"use server"` modules) means the
 * frontend can import the types without pulling server-only code into a Client
 * Component bundle.
 */
import type {
  BuyerType,
  ItemType,
  KitPackingMode,
  LocationType,
  OfferType,
  OrderChannel,
  OrderStatus,
  ProductType,
} from "@/types/database";

export type ActionResult<T> = {
  data: T | null;
  error: string | null;
};

/** Importers the marketplace / Rupyz CSV-XLSX importer may write. */
export type ImportableOrderChannel = Extract<
  OrderChannel,
  "rupyz" | "shopify" | "amazon" | "flipkart"
>;

// ---------------------------------------------------------------------------
// Order list & detail
// ---------------------------------------------------------------------------
export type OrderListItem = {
  id: string;
  order_number: string;
  channel: OrderChannel;
  external_order_id: string | null;
  external_shipment_id: string | null;
  buyer_id: string;
  buyer_name: string | null;
  buyer_type: BuyerType | null;
  fulfilled_from_location_id: string;
  location_name: string | null;
  order_date: string;
  status: OrderStatus;
  buyer_discount_pct: number;
  customer_name: string | null;
  shipping_city: string | null;
  awb_number: string | null;
  notes: string | null;
  gross_amount: number;
  discount_amount: number;
  net_amount: number;
  item_count: number;
  /** Sum of `billed_quantity` across the order lines (billed vs free split). */
  billed_quantity_total: number;
  /** Sum of `free_quantity` across the order lines (billed vs free split). */
  free_quantity_total: number;
  /** Sum of `total_quantity` (billed + free) across the order lines. */
  total_quantity: number;
  created_by: string;
  created_by_name: string | null;
  dispatched_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
};

export type OrderBuyerSummary = {
  id: string;
  company_name: string;
  buyer_type: BuyerType;
  base_discount_pct: number;
  payment_terms: string | null;
  gstin: string | null;
  city: string | null;
  state: string | null;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  linked_location_id: string | null;
};

export type OrderLocationSummary = {
  id: string;
  name: string;
  location_type: LocationType;
};

export type OrderDetailLine = {
  id: string;
  product_id: string;
  sku_code: string | null;
  product_name: string | null;
  product_type: ProductType | null;
  kit_packing_mode: KitPackingMode | null;
  applied_offer_id: string | null;
  applied_offer_title: string | null;
  billed_quantity: number;
  free_quantity: number;
  total_quantity: number;
  unit_mrp: number;
  base_discount_pct: number;
  extra_discount_pct: number;
  final_discount_pct: number;
  line_gross: number;
  line_discount: number;
  line_net: number;
  created_at: string;
};

export type OrderDispatchAllocationItem = {
  id: string;
  order_item_id: string;
  item_type: ItemType;
  item_id: string;
  item_code: string | null;
  item_name: string | null;
  batch_id: string | null;
  batch_number: string | null;
  expiry_date: string | null;
  batch_mrp: number | null;
  quantity_dispatched: number;
  stock_movement_id: string;
  created_at: string;
};

export type OrderDetail = OrderListItem & {
  buyer: OrderBuyerSummary | null;
  location: OrderLocationSummary | null;
  dispatched_by: string | null;
  dispatched_by_name: string | null;
  cancelled_by: string | null;
  cancelled_by_name: string | null;
  cancellation_reason: string | null;
  lines: OrderDetailLine[];
  dispatch_allocations: OrderDispatchAllocationItem[];
};

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------
export type OrderFilter = {
  channel?: OrderChannel;
  status?: OrderStatus;
  buyer_id?: string;
  fulfilled_from_location_id?: string;
  date_from?: string;
  date_to?: string;
  search?: string;
  limit?: number;
  offset?: number;
};

// ---------------------------------------------------------------------------
// Pricing preview (Orders -> Create Order drawer)
// ---------------------------------------------------------------------------
export type OrderPricingLineInput = {
  product_id: string;
  billed_quantity: number;
  /** `null`/omitted lets the server derive the applied offer's free units. */
  free_quantity?: number | null;
  unit_mrp?: number | null;
  applied_offer_id?: string | null;
  extra_discount_pct?: number | null;
  final_discount_pct?: number | null;
};

export type PreviewOrderPricingInput = {
  buyer_id: string;
  order_date?: string;
  items: OrderPricingLineInput[];
};

export type OrderEligibleOffer = {
  id: string;
  title: string;
  offer_type: OfferType;
  applicable_product_id: string | null;
  applicable_buyer_type: BuyerType | null;
  buy_quantity: number | null;
  get_free_quantity: number;
  extra_discount_pct: number;
  valid_from: string | null;
  valid_to: string | null;
};

export type OrderPricingLinePreview = {
  product_id: string;
  sku_code: string;
  product_name: string;
  product_type: ProductType;
  is_sold_separately: boolean;
  billed_quantity: number;
  free_quantity: number;
  total_quantity: number;
  unit_mrp: number;
  applied_offer_id: string | null;
  applied_offer_title: string | null;
  base_discount_pct: number;
  extra_discount_pct: number;
  final_discount_pct: number;
  line_gross: number;
  line_discount: number;
  line_net: number;
  eligible_offers: OrderEligibleOffer[];
};

export type OrderPricingPreview = {
  buyer_id: string;
  buyer_name: string;
  buyer_type: BuyerType;
  base_discount_pct: number;
  order_date: string;
  lines: OrderPricingLinePreview[];
  totals: {
    billed_quantity: number;
    free_quantity: number;
    gross_amount: number;
    discount_amount: number;
    net_amount: number;
  };
};

// ---------------------------------------------------------------------------
// Create / cancel
// ---------------------------------------------------------------------------
export type CreateOrderInput = {
  channel: OrderChannel;
  buyer_id: string;
  fulfilled_from_location_id: string;
  order_date?: string;
  external_order_id?: string | null;
  external_shipment_id?: string | null;
  customer_name?: string | null;
  shipping_city?: string | null;
  awb_number?: string | null;
  notes?: string | null;
  items: OrderPricingLineInput[];
};

/**
 * The order is committed once the RPC returns, so a failed follow-up detail
 * read is reported through `detail_error` instead of turning the whole create
 * into an error (which could make the UI submit twice).
 */
export type CreateOrderResult = {
  order_id: string;
  order_number: string;
  detail: OrderDetail | null;
  detail_error: string | null;
};

// ---------------------------------------------------------------------------
// FEFO suggestions & dispatch
// ---------------------------------------------------------------------------
export type OrderFefoBatchAllocation = {
  product_id: string;
  sku_code: string;
  product_name: string;
  batch_id: string;
  batch_number: string;
  expiry_date: string;
  batch_mrp: number;
  /**
   * Stock available on this batch **before** the FEFO pick, so the dispatch
   * drawer can show "picking 5 of 12" without a second balance lookup (0019).
   */
  available_qty: number;
  quantity: number;
};

export type OrderFefoSuggestionLine = {
  order_item_id: string;
  product_id: string;
  sku_code: string;
  product_name: string;
  product_type: ProductType;
  kit_packing_mode: KitPackingMode | null;
  billed_quantity: number;
  free_quantity: number;
  total_quantity: number;
  unit_mrp: number;
  /** FEFO batch picks; for pack-on-order kits these are component products. */
  product_allocations: OrderFefoBatchAllocation[];
  shortage_qty: number;
  can_fulfil: boolean;
};

export type OrderFefoPackagingRequirement = {
  order_item_id: string;
  product_id: string;
  packaging_material_id: string;
  packaging_code: string;
  name: string;
  required_qty: number;
  available_qty: number;
  shortage_qty: number;
  sufficient: boolean;
};

export type OrderFefoSuggestion = {
  order_id: string;
  order_number: string;
  fulfilled_from_location_id: string;
  can_dispatch: boolean;
  lines: OrderFefoSuggestionLine[];
  packaging_requirements: OrderFefoPackagingRequirement[];
};

export type DispatchOrderBatchInput = {
  order_item_id: string;
  product_id: string;
  batch_id: string;
  quantity: number;
};

export type DispatchOrderInput = {
  order_id: string;
  allocations?: DispatchOrderBatchInput[] | null;
  awb_number?: string | null;
  notes?: string | null;
};

export type DispatchOrderResult = {
  order_id: string;
  order_number: string;
  dispatched_at: string;
  detail: OrderDetail | null;
  detail_error: string | null;
};

// ---------------------------------------------------------------------------
// Channel SKU mappings
// ---------------------------------------------------------------------------
export type ChannelSkuMappingListItem = {
  id: string;
  channel: OrderChannel;
  external_sku: string;
  external_listing_id: string | null;
  product_id: string;
  sku_code: string | null;
  product_name: string | null;
  product_type: ProductType | null;
  is_sold_separately: boolean | null;
  pack_multiplier: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type ChannelSkuMappingFilter = {
  channel?: OrderChannel;
  product_id?: string;
  is_active?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
};

export type CreateChannelSkuMappingInput = {
  channel: ImportableOrderChannel;
  external_sku: string;
  external_listing_id?: string | null;
  product_id: string;
  pack_multiplier?: number;
  is_active?: boolean;
};

export type UpdateChannelSkuMappingInput = Partial<CreateChannelSkuMappingInput>;

// ---------------------------------------------------------------------------
// Multi-channel CSV / XLSX order importer
// ---------------------------------------------------------------------------
export type HouseD2cBuyer = {
  channel: ImportableOrderChannel;
  buyer_id: string | null;
  company_name: string;
  buyer_type: BuyerType;
  payment_terms: string | null;
  is_active: boolean;
};

export type ChannelOrderImportRow = {
  external_order_id: string;
  external_shipment_id?: string | null;
  external_sku?: string | null;
  external_listing_id?: string | null;
  rupyz_customer_id?: string | null;
  buyer_name?: string | null;
  quantity: number;
  unit_mrp?: number | null;
  customer_name?: string | null;
  shipping_city?: string | null;
  awb_number?: string | null;
  order_date?: string | null;
  notes?: string | null;
};

export type ChannelOrderImportStatus =
  | "valid"
  | "duplicate"
  | "unmapped_sku"
  | "unmapped_buyer"
  | "error"
  | "imported";

export type ChannelOrderImportOrderResult = {
  external_order_id: string;
  status: ChannelOrderImportStatus;
  message: string;
  order_id: string | null;
  order_number: string | null;
  line_count: number;
};

export type ChannelOrderImportUnmappedSku = {
  channel: ImportableOrderChannel;
  external_sku: string | null;
  external_listing_id: string | null;
};

export type ChannelOrderImportResult = {
  orders: ChannelOrderImportOrderResult[];
  summary: {
    total_orders: number;
    valid: number;
    duplicate: number;
    unmapped_sku: number;
    unmapped_buyer: number;
    error: number;
    imported: number;
  };
  unmapped_skus: ChannelOrderImportUnmappedSku[];
};

export type ImportChannelOrdersInput = {
  channel: ImportableOrderChannel;
  rows: ChannelOrderImportRow[];
  dryRun?: boolean;
};
