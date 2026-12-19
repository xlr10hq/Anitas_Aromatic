import { formatInr } from "@/lib/masters";

/**
 * Client-side fixtures and pure state transitions for the Rupyz Field Sales demo.
 *
 * Everything lives in browser `sessionStorage`; no server actions, migrations or
 * backend contracts are involved. The data intentionally mirrors the Quote →
 * Office Approval → WhatsApp Acceptance → Confirmed Order workflow so the
 * preview can be exercised end to end.
 */

export interface DemoApprover {
  id: string;
  name: string;
  role: string;
}

export const DEMO_APPROVERS: readonly DemoApprover[] = [
  { id: "anita-golani", name: "Anita Golani", role: "Founder" },
  { id: "devendra-ghume", name: "Devendra Ghume", role: "Sr. Accountant" },
];

export type DemoOrderFlow = "secondary_salon" | "primary_distributor";

export type DemoApprovalStage =
  | "pending_admin_approval"
  | "quote_sent_whatsapp"
  | "changes_requested"
  | "order_confirmed";

export type DemoStatusTone = "healthy" | "warning" | "critical" | "neutral";

export const RUPYZ_FLOW_LABELS: Record<DemoOrderFlow, string> = {
  secondary_salon: "Secondary → Distributor",
  primary_distributor: "Primary → Main Office",
};

export const RUPYZ_STAGE_LABELS: Record<DemoApprovalStage, string> = {
  pending_admin_approval: "Pending Admin Approval",
  quote_sent_whatsapp: "Sent on WhatsApp",
  changes_requested: "Changes Requested",
  order_confirmed: "Order Confirmed",
};

export const RUPYZ_STAGE_TONES: Record<DemoApprovalStage, DemoStatusTone> = {
  pending_admin_approval: "warning",
  quote_sent_whatsapp: "neutral",
  changes_requested: "warning",
  order_confirmed: "healthy",
};

export type DemoRepStatus = "not_started" | "on_field" | "day_ended";

export interface DemoGpsPoint {
  lat: number;
  lng: number;
}

export interface DemoSalesRep {
  id: string;
  name: string;
  territory: string;
  phone: string;
  status: DemoRepStatus;
  start_time: string | null;
  end_time: string | null;
  start_gps: DemoGpsPoint | null;
  territory_gps: DemoGpsPoint;
  scheduled_calls: number;
  completed_visits: number;
  productive_calls: number;
  lines_per_call: number;
  order_value: number;
  today_order_value: number;
  monthly_target: number;
  monthly_achieved: number;
}

export interface DemoBeat {
  id: string;
  beat_code: string;
  name: string;
  area: string;
  area_city: string;
  day: string;
  day_of_week: string;
  rep_id: string;
  rep_name: string;
  assigned_rep_name: string;
  territory: string;
  outlet_count: number;
  visited_count: number;
  customer_count: number;
  tc: number;
  pc: number;
  order_value: number;
  last_activity_date: string;
}

export type DemoOutletType = "Salon" | "Wholesale Retailer" | "Distributor";

export interface DemoOutlet {
  id: string;
  name: string;
  outlet_type: DemoOutletType;
  buyer_type: DemoOutletType;
  rupyz_customer_id: string;
  area: string;
  city: string;
  territory: string;
  contact_person: string;
  whatsapp_number: string;
  beat_id: string;
  beat_name: string;
  mapped_distributor: string | null;
  default_distributor_name: string | null;
  phone: string;
  gstin: string | null;
  lat: number;
  lng: number;
  geo_verified: boolean;
  last_order_date: string;
  reorder_cycle_days: number;
}

export interface DemoSalesTarget {
  id: string;
  rep_name: string;
  territory: string;
  month_label: string;
  target_value: number;
  achieved_value: number;
  order_count_target: number;
  order_count_achieved: number;
  active_outlets_target: number;
  active_outlets_achieved: number;
}

export type DemoPaymentMode = "UPI" | "Cheque" | "NEFT" | "Cash";
export type DemoPaymentStatus = "verified" | "pending_verification" | "bounced";

export interface DemoPaymentEntry {
  id: string;
  receipt_no: string;
  outlet_name: string;
  rep_name: string;
  payment_date: string;
  mode: DemoPaymentMode;
  reference_no: string;
  amount: number;
  status: DemoPaymentStatus;
  notes: string | null;
}

export type DemoLeadSource = "Field Visit" | "Instagram" | "Justdial" | "Referral";
export type DemoLeadStage = "new" | "contacted" | "sample_sent" | "converted";

export interface DemoLead {
  id: string;
  lead_code: string;
  business_name: string;
  contact_person: string;
  whatsapp_number: string;
  city: string;
  buyer_type: "Salon" | "Wholesale Retailer";
  source: DemoLeadSource;
  assigned_rep_name: string;
  stage: DemoLeadStage;
}

export type DemoVisitOutcome = "order_captured" | "order_booked" | "no_order" | "follow_up";
export type DemoGeofenceStatus = "in_range" | "out_of_range";

export interface DemoOutletVisit {
  id: string;
  outlet_id: string;
  outlet_name: string;
  rep_name: string;
  visit_date: string;
  check_in_at: string;
  checked_out_at: string | null;
  distance_from_outlet_m: number;
  geofence_radius_m: number;
  geofence_status: DemoGeofenceStatus;
  outcome: DemoVisitOutcome;
  no_order_reason: string | null;
  has_shelf_photo: boolean;
  notes: string | null;
  shelf_photo_caption: string;
  shelf_photo_sku_count: number;
  shelf_photo_captured_at: string;
}

export interface LogFieldOutletVisitPayload {
  outlet_id: string;
  rep_id: string;
  outcome: "no_order" | "follow_up";
  check_in_at?: string;
  distance_from_outlet_m: number;
  no_order_reason: string | null;
  has_shelf_photo: boolean;
  notes?: string | null;
}

export interface OnboardGeoTaggedOutletPayload {
  name: string;
  outlet_type: "Salon" | "Wholesale Retailer";
  phone: string;
  gstin?: string | null;
  beat_id: string;
  default_distributor_name: string;
  latitude: number;
  longitude: number;
}

export interface AddDemoCustomerPayload {
  name: string;
  contact_person: string;
  whatsapp_number: string;
  city: string;
  territory: string;
  buyer_type: "Salon" | "Wholesale Retailer";
  beat_id: string;
  default_distributor_name: string;
}

export const DEMO_DEFAULT_DISTRIBUTORS = [
  "Moksh Enterprise",
  "Deccan Beauty Corp",
] as const;

export const DEMO_NO_ORDER_REASONS = [
  "Stock Full",
  "Owner Absent",
  "Payment Pending",
  "Price Objection",
] as const;

export const DEMO_GEOFENCE_RADIUS_M = 150;

export interface DemoCatalogSku {
  sku_code: string;
  product_name: string;
  thumbnail_label: string;
  category: string;
  brand: string;
  pkg_size: string;
  hsn_code: string;
  gst_pct: number;
  mrp: number;
  buyer_price: number;
  unit_price: number;
  main_office_stock: number;
  distributor_stock: number;
  scheme_code: string | null;
  scheme_name: string | null;
  buy_qty: number | null;
  free_qty: number | null;
  is_active: boolean;
}

export interface AddDemoProductPayload {
  sku_code?: string | null;
  product_name: string;
  category: string;
  brand?: string | null;
  pkg_size: string;
  hsn_code: string;
  gst_pct?: number;
  mrp: number;
  buyer_price: number;
  main_office_stock?: number;
  distributor_stock?: number;
  scheme_code?: string | null;
  scheme_name?: string | null;
  buy_qty?: number | null;
  free_qty?: number | null;
  thumbnail_label?: string | null;
  is_active?: boolean;
}

export interface AddDemoLeadPayload {
  business_name: string;
  contact_person: string;
  whatsapp_number: string;
  city: string;
  buyer_type: "Salon" | "Wholesale Retailer";
  source: DemoLeadSource;
  assigned_rep_name: string;
}

export interface CreateDemoBeatPayload {
  name: string;
  area: string;
  city: string;
  territory: string;
  day_of_week: string;
  rep_id: string;
  beat_code?: string | null;
}

export interface RecordDemoPaymentPayload {
  outlet_name: string;
  rep_name: string;
  payment_date?: string;
  mode: DemoPaymentMode;
  reference_no: string;
  amount: number;
  notes?: string | null;
}

export const DEMO_CATALOG_SKUS: readonly DemoCatalogSku[] = [
  {
    sku_code: "AA-SER-30",
    product_name: "Vitamin C Brightening Serum 30ml",
    thumbnail_label: "VS",
    category: "Facial",
    brand: "Anita's Aromatics",
    pkg_size: "1 pcs x 1 Box",
    hsn_code: "33049990",
    gst_pct: 18,
    mrp: 1499,
    buyer_price: 1299,
    unit_price: 1299,
    main_office_stock: 84,
    distributor_stock: 26,
    scheme_code: "Scheme-013",
    scheme_name: "Buy 6 Get 1 Free",
    buy_qty: 6,
    free_qty: 1,
    is_active: true,
  },
  {
    sku_code: "AA-OIL-50",
    product_name: "Rosehip Glow Face Oil 50ml",
    thumbnail_label: "FO",
    category: "Facial",
    brand: "Anita's Aromatics",
    pkg_size: "1 pcs x 1 Box",
    hsn_code: "33049990",
    gst_pct: 18,
    mrp: 1049,
    buyer_price: 899,
    unit_price: 899,
    main_office_stock: 62,
    distributor_stock: 18,
    scheme_code: "Scheme-004",
    scheme_name: "Buy 10 Get 1 Free",
    buy_qty: 10,
    free_qty: 1,
    is_active: true,
  },
  {
    sku_code: "AA-FW-100",
    product_name: "Kumkumadi Face Wash 100ml",
    thumbnail_label: "KF",
    category: "Facial",
    brand: "Anita's Aromatics",
    pkg_size: "1 pcs x 100ml Tube",
    hsn_code: "34013090",
    gst_pct: 18,
    mrp: 649,
    buyer_price: 549,
    unit_price: 549,
    main_office_stock: 120,
    distributor_stock: 40,
    scheme_code: "Scheme-013",
    scheme_name: "Buy 6 Get 1 Free",
    buy_qty: 6,
    free_qty: 1,
    is_active: true,
  },
  {
    sku_code: "AA-CRM-50",
    product_name: "Saffron Radiance Cream 50ml",
    thumbnail_label: "SR",
    category: "Facial",
    brand: "Anita's Aromatics",
    pkg_size: "1 pcs x 1 Jar",
    hsn_code: "33049910",
    gst_pct: 18,
    mrp: 1299,
    buyer_price: 1099,
    unit_price: 1099,
    main_office_stock: 58,
    distributor_stock: 20,
    scheme_code: "Scheme-004",
    scheme_name: "Buy 10 Get 1 Free",
    buy_qty: 10,
    free_qty: 1,
    is_active: true,
  },
  {
    sku_code: "AA-KIT-GLOW",
    product_name: "Glow Ritual Combo Kit",
    thumbnail_label: "GK",
    category: "Mani - Pedi Kit",
    brand: "Anita's Aromatics",
    pkg_size: "1 Kit x 4 pcs Box",
    hsn_code: "33049990",
    gst_pct: 18,
    mrp: 2999,
    buyer_price: 2499,
    unit_price: 2499,
    main_office_stock: 24,
    distributor_stock: 8,
    scheme_code: null,
    scheme_name: null,
    buy_qty: null,
    free_qty: null,
    is_active: true,
  },
  {
    sku_code: "AA-MSK-100",
    product_name: "Multani Mitti Clay Mask 100ml",
    thumbnail_label: "MM",
    category: "Facial",
    brand: "Anita's Aromatics",
    pkg_size: "1 pcs x 1 Jar",
    hsn_code: "33049990",
    gst_pct: 18,
    mrp: 549,
    buyer_price: 449,
    unit_price: 449,
    main_office_stock: 95,
    distributor_stock: 30,
    scheme_code: "Scheme-004",
    scheme_name: "Buy 10 Get 1 Free",
    buy_qty: 10,
    free_qty: 1,
    is_active: true,
  },
  {
    sku_code: "AA-SCR-100",
    product_name: "Coffee Body Scrub 100ml",
    thumbnail_label: "CS",
    category: "Body Spa Range",
    brand: "Anita's Aromatics",
    pkg_size: "1 pcs x 100ml Jar",
    hsn_code: "33073090",
    gst_pct: 18,
    mrp: 699,
    buyer_price: 599,
    unit_price: 599,
    main_office_stock: 76,
    distributor_stock: 22,
    scheme_code: "Scheme-013",
    scheme_name: "Buy 6 Get 1 Free",
    buy_qty: 6,
    free_qty: 1,
    is_active: true,
  },
  {
    sku_code: "AA-TON-100",
    product_name: "Rose Water Hydrating Toner 100ml",
    thumbnail_label: "RT",
    category: "Body Spa Range",
    brand: "Anita's Aromatics",
    pkg_size: "1 pcs x 100ml Bottle",
    hsn_code: "33049990",
    gst_pct: 18,
    mrp: 499,
    buyer_price: 399,
    unit_price: 399,
    main_office_stock: 140,
    distributor_stock: 44,
    scheme_code: "Scheme-013",
    scheme_name: "Buy 6 Get 1 Free",
    buy_qty: 6,
    free_qty: 1,
    is_active: true,
  },
];

export const DEMO_CATALOG = DEMO_CATALOG_SKUS;

export interface DemoOutletRoute {
  order_flow: DemoOrderFlow;
  distributor_name: string;
}

export function resolveDemoOutletRoute(outlet: DemoOutlet): DemoOutletRoute {
  if ((outlet.buyer_type ?? outlet.outlet_type) === "Distributor") {
    return { order_flow: "primary_distributor", distributor_name: "Main Office" };
  }

  const distributorName =
    outlet.default_distributor_name ??
    outlet.mapped_distributor ??
    DEMO_DEFAULT_DISTRIBUTORS[0];

  return {
    order_flow: "secondary_salon",
    distributor_name: distributorName,
  };
}

export interface MobileQuoteLinePayload {
  sku_code: string;
  billed_qty: number;
}

export interface CreateFieldQuoteFromMobilePayload {
  outlet_id: string;
  rep_id: string;
  lines: ReadonlyArray<MobileQuoteLinePayload>;
  distance_from_outlet_m?: number;
  geofence_status?: DemoGeofenceStatus;
  check_in_at?: string;
  notes?: string | null;
}

export interface DemoFieldOrderItem {
  sku_code: string;
  product_name: string;
  billed_qty: number;
  free_qty: number;
  unit_price: number;
  scheme_code?: string;
  line_total: number;
}

export interface DemoFieldOrder {
  id: string;
  quote_number: string;
  order_number: string | null;
  rupyz_order_id: string;
  order_date: string;
  rep_name: string;
  outlet_name: string;
  customer_phone: string;
  order_flow: DemoOrderFlow;
  fulfilled_by_distributor: string | null;
  items: DemoFieldOrderItem[];
  billed_units: number;
  free_units: number;
  scheme_code: string | null;
  net_amount: number;
  approval_stage: DemoApprovalStage;
  approved_by_name: string | null;
  approved_by_role: string | null;
  approved_at: string | null;
  whatsapp_quote_sent_at: string | null;
  customer_accepted_at: string | null;
  whatsapp_confirmation_sent_at: string | null;
  change_request_note: string | null;
  rep_notes: string;
}

export interface RupyzDemoState {
  salesReps: DemoSalesRep[];
  beats: DemoBeat[];
  outlets: DemoOutlet[];
  visits: DemoOutletVisit[];
  orders: DemoFieldOrder[];
  products: DemoCatalogSku[];
  targets: DemoSalesTarget[];
  payments: DemoPaymentEntry[];
  leads: DemoLead[];
}

export const RUPYZ_DEMO_STORAGE_KEY = "anita-aromatics:rupyz-demo:v4";

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function toLocalDateOnly(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function getDemoTodayDateOnly(now = new Date()): string {
  return toLocalDateOnly(now);
}

function dateOnlyDaysAgo(now: Date, days: number): string {
  const date = new Date(now);
  date.setDate(date.getDate() - days);
  return toLocalDateOnly(date);
}

function timestampTodayAt(now: Date, hours: number, minutes: number, daysAgo = 0): string {
  const date = new Date(now);
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hours, minutes, 0, 0);
  return date.toISOString();
}

interface SeedOrderItemInput {
  sku_code: string;
  product_name: string;
  billed_qty: number;
  free_qty: number;
  unit_price: number;
  scheme_code?: string;
}

interface SeedOrderInput
  extends Omit<
    DemoFieldOrder,
    "id" | "items" | "billed_units" | "free_units" | "net_amount"
  > {
  items: SeedOrderItemInput[];
}

function createSeedOrder(input: SeedOrderInput): DemoFieldOrder {
  const items: DemoFieldOrderItem[] = input.items.map((item) => ({
    ...item,
    line_total: item.billed_qty * item.unit_price,
  }));
  const billedUnits = items.reduce((total, item) => total + item.billed_qty, 0);
  const freeUnits = items.reduce((total, item) => total + item.free_qty, 0);
  const netAmount = items.reduce((total, item) => total + item.line_total, 0);

  return {
    ...input,
    id: `order-${input.quote_number.toLowerCase()}`,
    items,
    billed_units: billedUnits,
    free_units: freeUnits,
    net_amount: netAmount,
  };
}

export function formatDemoTimestamp(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  const datePart = new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
  const timePart = new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);

  return `${datePart}, ${timePart}`;
}

export function createInitialRupyzDemoState(): RupyzDemoState {
  const now = new Date();
  const today = toLocalDateOnly(now);
  const at = (hours: number, minutes: number, daysAgo = 0) =>
    timestampTodayAt(now, hours, minutes, daysAgo);

  const salesReps: DemoSalesRep[] = [
    {
      id: "rep-rahul-patil",
      name: "Rahul Patil",
      territory: "Mumbai West",
      phone: "+91 98220 41001",
      status: "on_field",
      start_time: at(9, 12),
      end_time: null,
      start_gps: { lat: 19.0596, lng: 72.8295 },
      territory_gps: { lat: 19.0596, lng: 72.8295 },
      scheduled_calls: 11,
      completed_visits: 3,
      productive_calls: 8,
      lines_per_call: 4.2,
      order_value: 42850,
      today_order_value: 42850,
      monthly_target: 450000,
      monthly_achieved: 318400,
    },
    {
      id: "rep-sneha-kulkarni",
      name: "Sneha Kulkarni",
      territory: "Pune Central",
      phone: "+91 98220 41002",
      status: "on_field",
      start_time: at(9, 5),
      end_time: null,
      start_gps: { lat: 18.5314, lng: 73.8446 },
      territory_gps: { lat: 18.5314, lng: 73.8446 },
      scheduled_calls: 12,
      completed_visits: 3,
      productive_calls: 9,
      lines_per_call: 3.8,
      order_value: 38620,
      today_order_value: 38620,
      monthly_target: 400000,
      monthly_achieved: 296500,
    },
    {
      id: "rep-karthik-nair",
      name: "Karthik Nair",
      territory: "Bengaluru South",
      phone: "+91 98450 41003",
      status: "not_started",
      start_time: null,
      end_time: null,
      start_gps: null,
      territory_gps: { lat: 12.9352, lng: 77.6245 },
      scheduled_calls: 10,
      completed_visits: 0,
      productive_calls: 0,
      lines_per_call: 0,
      order_value: 0,
      today_order_value: 0,
      monthly_target: 350000,
      monthly_achieved: 214900,
    },
    {
      id: "rep-amit-shah",
      name: "Amit Shah",
      territory: "Ahmedabad",
      phone: "+91 98250 41004",
      status: "day_ended",
      start_time: at(9, 2),
      end_time: at(18, 10),
      start_gps: { lat: 23.0225, lng: 72.5714 },
      territory_gps: { lat: 23.0225, lng: 72.5714 },
      scheduled_calls: 11,
      completed_visits: 2,
      productive_calls: 7,
      lines_per_call: 2.9,
      order_value: 22140,
      today_order_value: 22140,
      monthly_target: 300000,
      monthly_achieved: 248300,
    },
  ];

  const beats: DemoBeat[] = [
    {
      id: "beat-a",
      beat_code: "BT-051",
      name: "Beat A — Mumbai West",
      area: "Bandra West & Khar",
      area_city: "Bandra West & Khar, Mumbai",
      day: "Monday",
      day_of_week: "Monday",
      rep_id: "rep-rahul-patil",
      rep_name: "Rahul Patil",
      assigned_rep_name: "Rahul Patil",
      territory: "Mumbai West",
      outlet_count: 3,
      visited_count: 3,
      customer_count: 3,
      tc: 14,
      pc: 9,
      order_value: 42850,
      last_activity_date: today,
    },
    {
      id: "beat-b",
      beat_code: "BT-052",
      name: "Beat B — Pune Central",
      area: "Koregaon Park & Shivajinagar",
      area_city: "Koregaon Park & Shivajinagar, Pune",
      day: "Tuesday",
      day_of_week: "Tuesday",
      rep_id: "rep-sneha-kulkarni",
      rep_name: "Sneha Kulkarni",
      assigned_rep_name: "Sneha Kulkarni",
      territory: "Pune Central",
      outlet_count: 3,
      visited_count: 3,
      customer_count: 3,
      tc: 15,
      pc: 10,
      order_value: 38620,
      last_activity_date: today,
    },
    {
      id: "beat-c",
      beat_code: "BT-053",
      name: "Beat C — Bengaluru South",
      area: "Koramangala & HSR Layout",
      area_city: "Koramangala & HSR Layout, Bengaluru",
      day: "Wednesday",
      day_of_week: "Wednesday",
      rep_id: "rep-karthik-nair",
      rep_name: "Karthik Nair",
      assigned_rep_name: "Karthik Nair",
      territory: "Bengaluru South",
      outlet_count: 2,
      visited_count: 0,
      customer_count: 2,
      tc: 0,
      pc: 0,
      order_value: 0,
      last_activity_date: today,
    },
    {
      id: "beat-d",
      beat_code: "BT-054",
      name: "Beat D — Ahmedabad",
      area: "Prahlad Nagar & SG Highway",
      area_city: "Prahlad Nagar & SG Highway, Ahmedabad",
      day: "Thursday",
      day_of_week: "Thursday",
      rep_id: "rep-amit-shah",
      rep_name: "Amit Shah",
      assigned_rep_name: "Amit Shah",
      territory: "Ahmedabad",
      outlet_count: 2,
      visited_count: 2,
      customer_count: 2,
      tc: 11,
      pc: 8,
      order_value: 22140,
      last_activity_date: today,
    },
  ];

  const outlets: DemoOutlet[] = [
    {
      id: "outlet-glow-studio",
      name: "Glow Studio Salon",
      outlet_type: "Salon",
      buyer_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1042",
      area: "Bandra West",
      city: "Mumbai",
      territory: "Mumbai West",
      contact_person: "Meera Kapoor",
      whatsapp_number: "+91 98230 51042",
      beat_id: "beat-a",
      beat_name: "Beat A — Mumbai West",
      mapped_distributor: "Moksh Enterprise",
      default_distributor_name: "Moksh Enterprise",
      phone: "+91 98230 51042",
      gstin: "27AAECG1234K1Z5",
      lat: 19.0607,
      lng: 72.8314,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 12),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-serene-clinic",
      name: "Serene Skin & Hair Clinic",
      outlet_type: "Salon",
      buyer_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1043",
      area: "Khar West",
      city: "Mumbai",
      territory: "Mumbai West",
      contact_person: "Dr. Nisha Mehta",
      whatsapp_number: "+91 98230 51043",
      beat_id: "beat-a",
      beat_name: "Beat A — Mumbai West",
      mapped_distributor: "Deccan Beauty Corp",
      default_distributor_name: "Deccan Beauty Corp",
      phone: "+91 98230 51043",
      gstin: "27AAFCS5678L1Z2",
      lat: 19.0677,
      lng: 72.8362,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 5),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-bloom-lounge",
      name: "Bloom Beauty Lounge",
      outlet_type: "Salon",
      buyer_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1078",
      area: "Bandra Linking Road",
      city: "Mumbai",
      territory: "Mumbai West",
      contact_person: "Ritika Shah",
      whatsapp_number: "+91 98230 51078",
      beat_id: "beat-a",
      beat_name: "Beat A — Mumbai West",
      mapped_distributor: "Moksh Enterprise",
      default_distributor_name: "Moksh Enterprise",
      phone: "+91 98230 51078",
      gstin: "27AAFCB9012M1Z8",
      lat: 19.0645,
      lng: 72.8335,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 34),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-naturals-koregaon",
      name: "Naturals Koregaon Park",
      outlet_type: "Salon",
      buyer_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1109",
      area: "Koregaon Park",
      city: "Pune",
      territory: "Pune Central",
      contact_person: "Kavita Joshi",
      whatsapp_number: "+91 98230 51109",
      beat_id: "beat-b",
      beat_name: "Beat B — Pune Central",
      mapped_distributor: "Moksh Enterprise",
      default_distributor_name: "Moksh Enterprise",
      phone: "+91 98230 51109",
      gstin: "27AABCN3456P1Z1",
      lat: 18.5362,
      lng: 73.8941,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 9),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-aundh-glow",
      name: "Aundh Glow Bar",
      outlet_type: "Salon",
      buyer_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1081",
      area: "Shivajinagar",
      city: "Pune",
      territory: "Pune Central",
      contact_person: "Pooja Desai",
      whatsapp_number: "+91 98230 51081",
      beat_id: "beat-b",
      beat_name: "Beat B — Pune Central",
      mapped_distributor: "Deccan Beauty Corp",
      default_distributor_name: "Deccan Beauty Corp",
      phone: "+91 98230 51081",
      gstin: "27AAICA7821Q1Z4",
      lat: 18.5314,
      lng: 73.847,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 18),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-viman-hub",
      name: "Viman Nagar Beauty Hub",
      outlet_type: "Salon",
      buyer_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1104",
      area: "Kalyani Nagar",
      city: "Pune",
      territory: "Pune Central",
      contact_person: "Sonal Agarwal",
      whatsapp_number: "+91 98230 51104",
      beat_id: "beat-b",
      beat_name: "Beat B — Pune Central",
      mapped_distributor: "Deccan Beauty Corp",
      default_distributor_name: "Deccan Beauty Corp",
      phone: "+91 98230 51104",
      gstin: "27AAGCV4510R1Z9",
      lat: 18.5487,
      lng: 73.9066,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 41),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-koramangala-glow",
      name: "Koramangala Glow Studio",
      outlet_type: "Salon",
      buyer_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1151",
      area: "Koramangala",
      city: "Bengaluru",
      territory: "Bengaluru South",
      contact_person: "Anjali Rao",
      whatsapp_number: "+91 98450 51151",
      beat_id: "beat-c",
      beat_name: "Beat C — Bengaluru South",
      mapped_distributor: "Deccan Beauty Corp",
      default_distributor_name: "Deccan Beauty Corp",
      phone: "+91 98450 51151",
      gstin: "29AAECK8811S1Z3",
      lat: 12.9352,
      lng: 77.6245,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 14),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-hsr-studio",
      name: "HSR Skin & Hair Studio",
      outlet_type: "Salon",
      buyer_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1158",
      area: "HSR Layout",
      city: "Bengaluru",
      territory: "Bengaluru South",
      contact_person: "Deepa Iyer",
      whatsapp_number: "+91 98450 51158",
      beat_id: "beat-c",
      beat_name: "Beat C — Bengaluru South",
      mapped_distributor: "Moksh Enterprise",
      default_distributor_name: "Moksh Enterprise",
      phone: "+91 98450 51158",
      gstin: "29AAHCH2290T1Z7",
      lat: 12.9116,
      lng: 77.6474,
      geo_verified: false,
      last_order_date: dateOnlyDaysAgo(now, 36),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-prahlad-nagar-hub",
      name: "Prahlad Nagar Beauty Hub",
      outlet_type: "Salon",
      buyer_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1171",
      area: "Prahlad Nagar",
      city: "Ahmedabad",
      territory: "Ahmedabad",
      contact_person: "Hetal Mehta",
      whatsapp_number: "+91 98250 51171",
      beat_id: "beat-d",
      beat_name: "Beat D — Ahmedabad",
      mapped_distributor: "Moksh Enterprise",
      default_distributor_name: "Moksh Enterprise",
      phone: "+91 98250 51171",
      gstin: "24AAJCP5520U1Z6",
      lat: 23.0125,
      lng: 72.5102,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 18),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-sg-highway-distributors",
      name: "SG Highway Aroma Distributors",
      outlet_type: "Distributor",
      buyer_type: "Distributor",
      rupyz_customer_id: "RZ-CUST-2007",
      area: "SG Highway",
      city: "Ahmedabad",
      territory: "Ahmedabad",
      contact_person: "Rajesh Patel",
      whatsapp_number: "+91 98250 52007",
      beat_id: "beat-d",
      beat_name: "Beat D — Ahmedabad",
      mapped_distributor: null,
      default_distributor_name: null,
      phone: "+91 98250 52007",
      gstin: "24AAKCS7788V1Z0",
      lat: 23.0342,
      lng: 72.5074,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 2),
      reorder_cycle_days: 30,
    },
  ];

  const createSeedVisit = (
    input: Omit<DemoOutletVisit, "visit_date" | "geofence_radius_m" | "geofence_status">,
  ): DemoOutletVisit => ({
    ...input,
    visit_date: today,
    geofence_radius_m: DEMO_GEOFENCE_RADIUS_M,
    geofence_status:
      input.distance_from_outlet_m <= DEMO_GEOFENCE_RADIUS_M ? "in_range" : "out_of_range",
  });

  const visits: DemoOutletVisit[] = [
    createSeedVisit({
      id: "visit-01",
      outlet_id: "outlet-glow-studio",
      outlet_name: "Glow Studio Salon",
      rep_name: "Rahul Patil",
      check_in_at: at(10, 5),
      checked_out_at: at(10, 32),
      distance_from_outlet_m: 42,
      outcome: "order_captured",
      no_order_reason: null,
      has_shelf_photo: true,
      notes: "Serum and face wash shelf fully front-facing.",
      shelf_photo_caption:
        "Anita's Aromatics shelf — 6 facings, Vitamin C Serum and Kumkumadi Face Wash front-facing.",
      shelf_photo_sku_count: 6,
      shelf_photo_captured_at: at(10, 12),
    }),
    createSeedVisit({
      id: "visit-02",
      outlet_id: "outlet-serene-clinic",
      outlet_name: "Serene Skin & Hair Clinic",
      rep_name: "Rahul Patil",
      check_in_at: at(11, 10),
      checked_out_at: at(11, 35),
      distance_from_outlet_m: 58,
      outcome: "order_captured",
      no_order_reason: null,
      has_shelf_photo: true,
      notes: "Combo kit display confirmed at the treatment-room reception.",
      shelf_photo_caption:
        "Treatment-room display — Glow Ritual Combo Kit and Rosehip Face Oil visible on the retail shelf.",
      shelf_photo_sku_count: 5,
      shelf_photo_captured_at: at(11, 16),
    }),
    createSeedVisit({
      id: "visit-03",
      outlet_id: "outlet-bloom-lounge",
      outlet_name: "Bloom Beauty Lounge",
      rep_name: "Rahul Patil",
      check_in_at: at(10, 20),
      checked_out_at: at(10, 48),
      distance_from_outlet_m: 310,
      outcome: "no_order",
      no_order_reason:
        "Owner Absent — salon closed for renovation until next week.",
      has_shelf_photo: true,
      notes: "Remote check-in flagged; exterior shutter photo attached.",
      shelf_photo_caption:
        "Locked shutter — exterior visit photo captured for geo-audit trail.",
      shelf_photo_sku_count: 0,
      shelf_photo_captured_at: at(10, 24),
    }),
    createSeedVisit({
      id: "visit-04",
      outlet_id: "outlet-aundh-glow",
      outlet_name: "Aundh Glow Bar",
      rep_name: "Sneha Kulkarni",
      check_in_at: at(12, 5),
      checked_out_at: at(12, 28),
      distance_from_outlet_m: 65,
      outcome: "no_order",
      no_order_reason: "Stock Full — existing stock sufficient for the next 3 weeks.",
      has_shelf_photo: true,
      notes: "Shelf audit captured for reorder follow-up next month.",
      shelf_photo_caption:
        "Shelf audit — 4 SKUs, low serum stock, scrub jars need front-facing rotation.",
      shelf_photo_sku_count: 4,
      shelf_photo_captured_at: at(12, 11),
    }),
    createSeedVisit({
      id: "visit-05",
      outlet_id: "outlet-viman-hub",
      outlet_name: "Viman Nagar Beauty Hub",
      rep_name: "Sneha Kulkarni",
      check_in_at: at(10, 15),
      checked_out_at: at(10, 40),
      distance_from_outlet_m: 74,
      outcome: "order_captured",
      no_order_reason: null,
      has_shelf_photo: true,
      notes: "Shelf front-facing check passed.",
      shelf_photo_caption:
        "Reception shelf — 7 facings, Coffee Body Scrub and Hydrating Toner fully stocked.",
      shelf_photo_sku_count: 7,
      shelf_photo_captured_at: at(10, 21),
    }),
    createSeedVisit({
      id: "visit-06",
      outlet_id: "outlet-naturals-koregaon",
      outlet_name: "Naturals Koregaon Park",
      rep_name: "Sneha Kulkarni",
      check_in_at: at(11, 20),
      checked_out_at: at(11, 52),
      distance_from_outlet_m: 88,
      outcome: "no_order",
      no_order_reason: "Price Objection — manager requested a revised scheme sheet.",
      has_shelf_photo: true,
      notes: "Glow Ritual Kit display confirmed near billing desk.",
      shelf_photo_caption:
        "Shelf audit — 8 facings, Glow Ritual Kit display confirmed near billing desk.",
      shelf_photo_sku_count: 8,
      shelf_photo_captured_at: at(11, 27),
    }),
    createSeedVisit({
      id: "visit-07",
      outlet_id: "outlet-prahlad-nagar-hub",
      outlet_name: "Prahlad Nagar Beauty Hub",
      rep_name: "Amit Shah",
      check_in_at: at(11, 5),
      checked_out_at: at(11, 28),
      distance_from_outlet_m: 52,
      outcome: "order_captured",
      no_order_reason: null,
      has_shelf_photo: true,
      notes: "Shelf checked before distributor dispatch.",
      shelf_photo_caption:
        "Display shelf — 5 facings, Saffron Radiance Cream and Rose Water Toner fully stocked.",
      shelf_photo_sku_count: 5,
      shelf_photo_captured_at: at(11, 11),
    }),
    createSeedVisit({
      id: "visit-08",
      outlet_id: "outlet-sg-highway-distributors",
      outlet_name: "SG Highway Aroma Distributors",
      rep_name: "Amit Shah",
      check_in_at: at(12, 10),
      checked_out_at: at(12, 36),
      distance_from_outlet_m: 96,
      outcome: "follow_up",
      no_order_reason: "Payment Pending — previous invoice settlement awaited.",
      has_shelf_photo: true,
      notes: "Distributor requested a revised price list on the next visit.",
      shelf_photo_caption:
        "Distributor shelf — 6 SKUs stacked for Ahmedabad salon dispatches.",
      shelf_photo_sku_count: 6,
      shelf_photo_captured_at: at(12, 16),
    }),
  ];

  const orders: DemoFieldOrder[] = [
    createSeedOrder({
      quote_number: "QT-2026-0412",
      order_number: null,
      rupyz_order_id: "RZ-ORD-99041",
      order_date: today,
      rep_name: "Rahul Patil",
      outlet_name: "Glow Studio Salon",
      customer_phone: "+91 98230 51042",
      order_flow: "secondary_salon",
      fulfilled_by_distributor: "Moksh Enterprise",
      items: [
        {
          sku_code: "AA-SER-30",
          product_name: "Vitamin C Brightening Serum 30ml",
          billed_qty: 5,
          free_qty: 1,
          unit_price: 1299,
          scheme_code: "BUY5GET1",
        },
        {
          sku_code: "AA-OIL-50",
          product_name: "Rosehip Glow Face Oil 50ml",
          billed_qty: 5,
          free_qty: 1,
          unit_price: 899,
          scheme_code: "BUY5GET1",
        },
        {
          sku_code: "AA-FW-100",
          product_name: "Kumkumadi Face Wash 100ml",
          billed_qty: 6,
          free_qty: 0,
          unit_price: 549,
        },
      ],
      scheme_code: "BUY5GET1",
      approval_stage: "pending_admin_approval",
      approved_by_name: null,
      approved_by_role: null,
      approved_at: null,
      whatsapp_quote_sent_at: null,
      customer_accepted_at: null,
      whatsapp_confirmation_sent_at: null,
      change_request_note: null,
      rep_notes:
        "Owner wants the serum and face oil before the weekend rush. Confirm delivery through Moksh Enterprise.",
    }),
    createSeedOrder({
      quote_number: "QT-2026-0413",
      order_number: null,
      rupyz_order_id: "RZ-ORD-99042",
      order_date: today,
      rep_name: "Sneha Kulkarni",
      outlet_name: "Naturals Koregaon Park",
      customer_phone: "+91 98230 51109",
      order_flow: "secondary_salon",
      fulfilled_by_distributor: "Moksh Enterprise",
      items: [
        {
          sku_code: "AA-CRM-50",
          product_name: "Saffron Radiance Cream 50ml",
          billed_qty: 10,
          free_qty: 2,
          unit_price: 1099,
          scheme_code: "BUY10GET2",
        },
        {
          sku_code: "AA-TON-100",
          product_name: "Rose Water Hydrating Toner 100ml",
          billed_qty: 8,
          free_qty: 0,
          unit_price: 399,
        },
      ],
      scheme_code: "BUY10GET2",
      approval_stage: "pending_admin_approval",
      approved_by_name: null,
      approved_by_role: null,
      approved_at: null,
      whatsapp_quote_sent_at: null,
      customer_accepted_at: null,
      whatsapp_confirmation_sent_at: null,
      change_request_note: null,
      rep_notes:
        "Manager asked for delivery before Friday. Add two tester sachets if available at dispatch.",
    }),
    createSeedOrder({
      quote_number: "QT-2026-0409",
      order_number: null,
      rupyz_order_id: "RZ-ORD-99043",
      order_date: today,
      rep_name: "Rahul Patil",
      outlet_name: "Serene Skin & Hair Clinic",
      customer_phone: "+91 98230 51043",
      order_flow: "secondary_salon",
      fulfilled_by_distributor: "Deccan Beauty Corp",
      items: [
        {
          sku_code: "AA-KIT-GLOW",
          product_name: "Glow Ritual Combo Kit",
          billed_qty: 4,
          free_qty: 0,
          unit_price: 2499,
        },
        {
          sku_code: "AA-SER-30",
          product_name: "Vitamin C Brightening Serum 30ml",
          billed_qty: 5,
          free_qty: 1,
          unit_price: 1299,
          scheme_code: "BUY5GET1",
        },
        {
          sku_code: "AA-MSK-100",
          product_name: "Multani Mitti Clay Mask 100ml",
          billed_qty: 6,
          free_qty: 0,
          unit_price: 449,
        },
      ],
      scheme_code: "BUY5GET1",
      approval_stage: "quote_sent_whatsapp",
      approved_by_name: "Anita Golani",
      approved_by_role: "Founder",
      approved_at: at(9, 55),
      whatsapp_quote_sent_at: at(9, 56),
      customer_accepted_at: null,
      whatsapp_confirmation_sent_at: null,
      change_request_note: null,
      rep_notes:
        "Clinic owner requested the combo kit for their festive retail display. Waiting on WhatsApp confirmation.",
    }),
    createSeedOrder({
      quote_number: "QT-2026-0410",
      order_number: null,
      rupyz_order_id: "RZ-ORD-99044",
      order_date: today,
      rep_name: "Sneha Kulkarni",
      outlet_name: "Aundh Glow Bar",
      customer_phone: "+91 98230 51081",
      order_flow: "secondary_salon",
      fulfilled_by_distributor: "Deccan Beauty Corp",
      items: [
        {
          sku_code: "AA-SCR-100",
          product_name: "Coffee Body Scrub 100ml",
          billed_qty: 10,
          free_qty: 2,
          unit_price: 599,
          scheme_code: "BUY10GET2",
        },
        {
          sku_code: "AA-FW-100",
          product_name: "Kumkumadi Face Wash 100ml",
          billed_qty: 8,
          free_qty: 0,
          unit_price: 549,
        },
      ],
      scheme_code: "BUY10GET2",
      approval_stage: "quote_sent_whatsapp",
      approved_by_name: "Devendra Ghume",
      approved_by_role: "Sr. Accountant",
      approved_at: at(10, 15),
      whatsapp_quote_sent_at: at(10, 16),
      customer_accepted_at: null,
      whatsapp_confirmation_sent_at: null,
      change_request_note: null,
      rep_notes:
        "Requested two free scrub jars for the festive front-desk display. Quote sent on WhatsApp.",
    }),
    createSeedOrder({
      quote_number: "QT-2026-0408",
      order_number: null,
      rupyz_order_id: "RZ-ORD-99045",
      order_date: today,
      rep_name: "Sneha Kulkarni",
      outlet_name: "Viman Nagar Beauty Hub",
      customer_phone: "+91 98230 51104",
      order_flow: "secondary_salon",
      fulfilled_by_distributor: "Deccan Beauty Corp",
      items: [
        {
          sku_code: "AA-CRM-50",
          product_name: "Saffron Radiance Cream 50ml",
          billed_qty: 10,
          free_qty: 2,
          unit_price: 1099,
          scheme_code: "BUY10GET2",
        },
        {
          sku_code: "AA-OIL-50",
          product_name: "Rosehip Glow Face Oil 50ml",
          billed_qty: 6,
          free_qty: 0,
          unit_price: 899,
        },
      ],
      scheme_code: "BUY10GET2",
      approval_stage: "changes_requested",
      approved_by_name: "Anita Golani",
      approved_by_role: "Founder",
      approved_at: at(9, 20),
      whatsapp_quote_sent_at: at(9, 21),
      customer_accepted_at: null,
      whatsapp_confirmation_sent_at: null,
      change_request_note:
        "Customer called Anita: reduce Saffron Radiance Cream from 10 to 8 units and add 2 Rosehip Face Oils before re-sending the quote.",
      rep_notes:
        "Salon owner reviewed the WhatsApp quote and called the office with a quantity revision.",
    }),
    createSeedOrder({
      quote_number: "QT-2026-0401",
      order_number: "ORD-2026-0887",
      rupyz_order_id: "RZ-ORD-99046",
      order_date: today,
      rep_name: "Rahul Patil",
      outlet_name: "Bloom Beauty Lounge",
      customer_phone: "+91 98230 51078",
      order_flow: "secondary_salon",
      fulfilled_by_distributor: "Moksh Enterprise",
      items: [
        {
          sku_code: "AA-SER-30",
          product_name: "Vitamin C Brightening Serum 30ml",
          billed_qty: 5,
          free_qty: 1,
          unit_price: 1299,
          scheme_code: "BUY5GET1",
        },
        {
          sku_code: "AA-CRM-50",
          product_name: "Saffron Radiance Cream 50ml",
          billed_qty: 5,
          free_qty: 1,
          unit_price: 1099,
          scheme_code: "BUY5GET1",
        },
      ],
      scheme_code: "BUY5GET1",
      approval_stage: "order_confirmed",
      approved_by_name: "Anita Golani",
      approved_by_role: "Founder",
      approved_at: at(9, 10),
      whatsapp_quote_sent_at: at(9, 11),
      customer_accepted_at: at(9, 42),
      whatsapp_confirmation_sent_at: at(9, 43),
      change_request_note: null,
      rep_notes:
        "Owner confirmed for Saturday morning delivery through Moksh Enterprise.",
    }),
    createSeedOrder({
      quote_number: "QT-2026-0402",
      order_number: "ORD-2026-0888",
      rupyz_order_id: "RZ-ORD-99047",
      order_date: today,
      rep_name: "Amit Shah",
      outlet_name: "Prahlad Nagar Beauty Hub",
      customer_phone: "+91 98250 51171",
      order_flow: "secondary_salon",
      fulfilled_by_distributor: "Moksh Enterprise",
      items: [
        {
          sku_code: "AA-KIT-GLOW",
          product_name: "Glow Ritual Combo Kit",
          billed_qty: 2,
          free_qty: 0,
          unit_price: 2499,
        },
        {
          sku_code: "AA-MSK-100",
          product_name: "Multani Mitti Clay Mask 100ml",
          billed_qty: 10,
          free_qty: 2,
          unit_price: 449,
          scheme_code: "BUY10GET2",
        },
        {
          sku_code: "AA-TON-100",
          product_name: "Rose Water Hydrating Toner 100ml",
          billed_qty: 6,
          free_qty: 0,
          unit_price: 399,
        },
      ],
      scheme_code: "BUY10GET2",
      approval_stage: "order_confirmed",
      approved_by_name: "Devendra Ghume",
      approved_by_role: "Sr. Accountant",
      approved_at: at(9, 25),
      whatsapp_quote_sent_at: at(9, 26),
      customer_accepted_at: at(10, 5),
      whatsapp_confirmation_sent_at: at(10, 6),
      change_request_note: null,
      rep_notes:
        "Confirmed on WhatsApp after the morning round. Combine with the Beat D distributor dispatch.",
    }),
    createSeedOrder({
      quote_number: "QT-2026-0403",
      order_number: "ORD-2026-0889",
      rupyz_order_id: "RZ-ORD-99048",
      order_date: today,
      rep_name: "Amit Shah",
      outlet_name: "SG Highway Aroma Distributors",
      customer_phone: "+91 98250 52007",
      order_flow: "primary_distributor",
      fulfilled_by_distributor: null,
      items: [
        {
          sku_code: "AA-SER-30",
          product_name: "Vitamin C Brightening Serum 30ml",
          billed_qty: 20,
          free_qty: 4,
          unit_price: 1299,
          scheme_code: "BUY10GET2",
        },
        {
          sku_code: "AA-OIL-50",
          product_name: "Rosehip Glow Face Oil 50ml",
          billed_qty: 20,
          free_qty: 4,
          unit_price: 899,
          scheme_code: "BUY10GET2",
        },
        {
          sku_code: "AA-CRM-50",
          product_name: "Saffron Radiance Cream 50ml",
          billed_qty: 10,
          free_qty: 2,
          unit_price: 1099,
          scheme_code: "BUY10GET2",
        },
      ],
      scheme_code: "BUY10GET2",
      approval_stage: "order_confirmed",
      approved_by_name: "Anita Golani",
      approved_by_role: "Founder",
      approved_at: at(8, 50),
      whatsapp_quote_sent_at: at(8, 51),
      customer_accepted_at: at(9, 15),
      whatsapp_confirmation_sent_at: at(9, 16),
      change_request_note: null,
      rep_notes:
        "Primary distributor replenishment for Ahmedabad salons; dispatch from Main Office.",
    }),
    createSeedOrder({
      quote_number: "QT-2026-0404",
      order_number: "ORD-2026-0890",
      rupyz_order_id: "RZ-ORD-99049",
      order_date: today,
      rep_name: "Sneha Kulkarni",
      outlet_name: "Viman Nagar Beauty Hub",
      customer_phone: "+91 98230 51104",
      order_flow: "secondary_salon",
      fulfilled_by_distributor: "Deccan Beauty Corp",
      items: [
        {
          sku_code: "AA-SCR-100",
          product_name: "Coffee Body Scrub 100ml",
          billed_qty: 5,
          free_qty: 1,
          unit_price: 599,
          scheme_code: "BUY5GET1",
        },
        {
          sku_code: "AA-FW-100",
          product_name: "Kumkumadi Face Wash 100ml",
          billed_qty: 10,
          free_qty: 2,
          unit_price: 549,
          scheme_code: "BUY10GET2",
        },
        {
          sku_code: "AA-TON-100",
          product_name: "Rose Water Hydrating Toner 100ml",
          billed_qty: 4,
          free_qty: 0,
          unit_price: 399,
        },
      ],
      scheme_code: "BUY5GET1",
      approval_stage: "order_confirmed",
      approved_by_name: "Devendra Ghume",
      approved_by_role: "Sr. Accountant",
      approved_at: at(9, 30),
      whatsapp_quote_sent_at: at(9, 31),
      customer_accepted_at: at(10, 18),
      whatsapp_confirmation_sent_at: at(10, 19),
      change_request_note: null,
      rep_notes:
        "Salon accepted on WhatsApp after the scheme clarification. Confirmation sent to the owner.",
    }),
  ];

  const monthLabel = new Intl.DateTimeFormat("en-IN", {
    month: "short",
    year: "numeric",
  }).format(now);

  const products: DemoCatalogSku[] = DEMO_CATALOG_SKUS.map((sku) => ({ ...sku }));

  const targets: DemoSalesTarget[] = [
    {
      id: "target-rahul-patil",
      rep_name: "Rahul Patil",
      territory: "Mumbai West",
      month_label: monthLabel,
      target_value: 450000,
      achieved_value: 318400,
      order_count_target: 110,
      order_count_achieved: 78,
      active_outlets_target: 40,
      active_outlets_achieved: 32,
    },
    {
      id: "target-sneha-kulkarni",
      rep_name: "Sneha Kulkarni",
      territory: "Pune Central",
      month_label: monthLabel,
      target_value: 400000,
      achieved_value: 296500,
      order_count_target: 100,
      order_count_achieved: 71,
      active_outlets_target: 36,
      active_outlets_achieved: 30,
    },
    {
      id: "target-karthik-nair",
      rep_name: "Karthik Nair",
      territory: "Bengaluru South",
      month_label: monthLabel,
      target_value: 350000,
      achieved_value: 214900,
      order_count_target: 90,
      order_count_achieved: 52,
      active_outlets_target: 32,
      active_outlets_achieved: 24,
    },
    {
      id: "target-amit-shah",
      rep_name: "Amit Shah",
      territory: "Ahmedabad",
      month_label: monthLabel,
      target_value: 300000,
      achieved_value: 248300,
      order_count_target: 80,
      order_count_achieved: 58,
      active_outlets_target: 28,
      active_outlets_achieved: 25,
    },
  ];

  const payments: DemoPaymentEntry[] = [
    {
      id: "payment-3101",
      receipt_no: "RCPT-2026-3101",
      outlet_name: "Glow Studio Salon",
      rep_name: "Rahul Patil",
      payment_date: dateOnlyDaysAgo(now, 0),
      mode: "UPI",
      reference_no: "UPI-8841209451",
      amount: 14284,
      status: "verified",
      notes: "Advance collected against the Mumbai West quote.",
    },
    {
      id: "payment-3102",
      receipt_no: "RCPT-2026-3102",
      outlet_name: "Serene Skin & Hair Clinic",
      rep_name: "Rahul Patil",
      payment_date: dateOnlyDaysAgo(now, 1),
      mode: "Cheque",
      reference_no: "CHQ-440912",
      amount: 19185,
      status: "pending_verification",
      notes: "Cheque deposited at Main Office; awaiting bank clearance.",
    },
    {
      id: "payment-3103",
      receipt_no: "RCPT-2026-3103",
      outlet_name: "Naturals Koregaon Park",
      rep_name: "Sneha Kulkarni",
      payment_date: dateOnlyDaysAgo(now, 1),
      mode: "NEFT",
      reference_no: "NEFT-88210457",
      amount: 21150,
      status: "verified",
      notes: "Part payment received against festive stock.",
    },
    {
      id: "payment-3104",
      receipt_no: "RCPT-2026-3104",
      outlet_name: "Aundh Glow Bar",
      rep_name: "Sneha Kulkarni",
      payment_date: dateOnlyDaysAgo(now, 2),
      mode: "Cash",
      reference_no: "CASH-0721",
      amount: 10382,
      status: "pending_verification",
      notes: "Cash handed to office; receipt entry pending verification.",
    },
    {
      id: "payment-3105",
      receipt_no: "RCPT-2026-3105",
      outlet_name: "HSR Skin & Hair Studio",
      rep_name: "Karthik Nair",
      payment_date: dateOnlyDaysAgo(now, 3),
      mode: "UPI",
      reference_no: "UPI-7712904420",
      amount: 11882,
      status: "bounced",
      notes: "UPI collection returned — insufficient balance. Re-collect on next visit.",
    },
    {
      id: "payment-3106",
      receipt_no: "RCPT-2026-3106",
      outlet_name: "Prahlad Nagar Beauty Hub",
      rep_name: "Amit Shah",
      payment_date: dateOnlyDaysAgo(now, 0),
      mode: "Cash",
      reference_no: "CASH-0912",
      amount: 22140,
      status: "verified",
      notes: "Collected during the Ahmedabad beat round.",
    },
  ];

  const leads: DemoLead[] = [
    {
      id: "lead-071",
      lead_code: "LD-2026-071",
      business_name: "Aura Beauty Studio",
      contact_person: "Sana Qureshi",
      whatsapp_number: "+91 98330 61201",
      city: "Mumbai",
      buyer_type: "Salon",
      source: "Field Visit",
      assigned_rep_name: "Rahul Patil",
      stage: "new",
    },
    {
      id: "lead-072",
      lead_code: "LD-2026-072",
      business_name: "The Glow Room",
      contact_person: "Neha Kulkarni",
      whatsapp_number: "+91 98220 61302",
      city: "Pune",
      buyer_type: "Salon",
      source: "Instagram",
      assigned_rep_name: "Sneha Kulkarni",
      stage: "contacted",
    },
    {
      id: "lead-073",
      lead_code: "LD-2026-073",
      business_name: "Skin Theory Clinic",
      contact_person: "Dr. Arjun Rao",
      whatsapp_number: "+91 98450 61403",
      city: "Bengaluru",
      buyer_type: "Salon",
      source: "Referral",
      assigned_rep_name: "Karthik Nair",
      stage: "sample_sent",
    },
    {
      id: "lead-074",
      lead_code: "LD-2026-074",
      business_name: "Kanha Beauty Mart",
      contact_person: "Vishal Modi",
      whatsapp_number: "+91 98790 61504",
      city: "Ahmedabad",
      buyer_type: "Wholesale Retailer",
      source: "Justdial",
      assigned_rep_name: "Amit Shah",
      stage: "contacted",
    },
    {
      id: "lead-075",
      lead_code: "LD-2026-075",
      business_name: "Petal & Pine Salon",
      contact_person: "Rhea D'Souza",
      whatsapp_number: "+91 98330 61605",
      city: "Mumbai",
      buyer_type: "Salon",
      source: "Field Visit",
      assigned_rep_name: "Rahul Patil",
      stage: "sample_sent",
    },
    {
      id: "lead-076",
      lead_code: "LD-2026-076",
      business_name: "Deccan Wholesale Beauty",
      contact_person: "Suhail Khan",
      whatsapp_number: "+91 98220 61706",
      city: "Pune",
      buyer_type: "Wholesale Retailer",
      source: "Field Visit",
      assigned_rep_name: "Sneha Kulkarni",
      stage: "converted",
    },
  ];

  return {
    salesReps,
    beats,
    outlets,
    visits,
    orders,
    products,
    targets,
    payments,
    leads,
  };
}

function replaceOrder(
  state: RupyzDemoState,
  orderId: string,
  updater: (order: DemoFieldOrder, allOrders: readonly DemoFieldOrder[]) => DemoFieldOrder,
): RupyzDemoState {
  const index = state.orders.findIndex((order) => order.id === orderId);

  if (index < 0) {
    return state;
  }

  const current = state.orders[index];
  const next = updater(current, state.orders);

  if (next === current) {
    return state;
  }

  const orders = state.orders.slice();
  orders[index] = next;

  return { ...state, orders };
}

function nextOrderNumber(orders: readonly DemoFieldOrder[]): string {
  let max = 890;

  for (const order of orders) {
    const match = order.order_number?.match(/^ORD-2026-(\d+)$/);

    if (match) {
      max = Math.max(max, Number(match[1]));
    }
  }

  return `ORD-2026-${String(max + 1).padStart(4, "0")}`;
}

/**
 * Office gate: an admin approves a pending or change-requested quote and it is
 * sent to the customer on WhatsApp.
 */
export function approveFieldQuote(
  state: RupyzDemoState,
  id: string,
  approver: DemoApprover,
): RupyzDemoState {
  const now = new Date().toISOString();

  return replaceOrder(state, id, (order) => {
    if (
      order.approval_stage !== "pending_admin_approval" &&
      order.approval_stage !== "changes_requested"
    ) {
      return order;
    }

    return {
      ...order,
      approval_stage: "quote_sent_whatsapp",
      approved_by_name: approver.name,
      approved_by_role: approver.role,
      approved_at: now,
      whatsapp_quote_sent_at: now,
      change_request_note: null,
    };
  });
}

/**
 * Customer simulation: the customer accepts the approved WhatsApp quote, which
 * generates the confirmed order number and sends the confirmation message.
 */
export function simulateCustomerAcceptQuote(
  state: RupyzDemoState,
  id: string,
): RupyzDemoState {
  const now = new Date().toISOString();

  return replaceOrder(state, id, (order, allOrders) => {
    if (order.approval_stage !== "quote_sent_whatsapp") {
      return order;
    }

    return {
      ...order,
      approval_stage: "order_confirmed",
      order_number: order.order_number ?? nextOrderNumber(allOrders),
      customer_accepted_at: now,
      whatsapp_confirmation_sent_at: now,
      change_request_note: null,
    };
  });
}

/**
 * Customer simulation: the customer calls Anita to change the quote instead of
 * accepting it, moving it back into the office re-approval queue.
 */
export function simulateCustomerRequestChanges(
  state: RupyzDemoState,
  id: string,
  note: string,
): RupyzDemoState {
  const trimmed = note.trim();

  return replaceOrder(state, id, (order) => {
    if (order.approval_stage !== "quote_sent_whatsapp") {
      return order;
    }

    return {
      ...order,
      approval_stage: "changes_requested",
      order_number: null,
      customer_accepted_at: null,
      whatsapp_confirmation_sent_at: null,
      change_request_note:
        trimmed || "Customer called Anita to adjust the quote before confirming.",
    };
  });
}

function sanitizeQuantity(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.max(0, Math.trunc(value));
}

/**
 * Admin edit for a pending or change-requested quote line. Totals are
 * recomputed so the re-approved WhatsApp quote matches the edited quantities.
 */
export function updateFieldQuoteQuantities(
  state: RupyzDemoState,
  id: string,
  skuCode: string,
  billedQty: number,
  freeQty: number,
): RupyzDemoState {
  const nextBilled = sanitizeQuantity(billedQty);
  const nextFree = sanitizeQuantity(freeQty);

  return replaceOrder(state, id, (order) => {
    if (
      order.approval_stage !== "pending_admin_approval" &&
      order.approval_stage !== "changes_requested"
    ) {
      return order;
    }

    let changed = false;
    const items = order.items.map((item) => {
      if (item.sku_code !== skuCode) {
        return item;
      }

      if (item.billed_qty === nextBilled && item.free_qty === nextFree) {
        return item;
      }

      changed = true;

      return {
        ...item,
        billed_qty: nextBilled,
        free_qty: nextFree,
        line_total: nextBilled * item.unit_price,
      };
    });

    if (!changed) {
      return order;
    }

    return {
      ...order,
      items,
      billed_units: items.reduce((total, item) => total + item.billed_qty, 0),
      free_units: items.reduce((total, item) => total + item.free_qty, 0),
      net_amount: items.reduce((total, item) => total + item.line_total, 0),
    };
  });
}

/**
 * One-tap field attendance: `not_started → on_field` stamps start time and
 * territory GPS; `on_field → day_ended` stamps end time.
 */
export function toggleRepAttendance(
  state: RupyzDemoState,
  repId: string,
): RupyzDemoState {
  const now = new Date().toISOString();
  let changed = false;

  const salesReps = state.salesReps.map((rep) => {
    if (rep.id !== repId) {
      return rep;
    }

    if (rep.status === "not_started") {
      changed = true;
      return {
        ...rep,
        status: "on_field" as const,
        start_time: now,
        start_gps: { ...rep.territory_gps },
      };
    }

    if (rep.status === "on_field") {
      changed = true;
      return {
        ...rep,
        status: "day_ended" as const,
        end_time: now,
      };
    }

    return rep;
  });

  return changed ? { ...state, salesReps } : state;
}

function nextVisitId(visits: readonly DemoOutletVisit[]): string {
  let index = visits.length + 1;
  let id = `visit-${String(index).padStart(2, "0")}`;

  while (visits.some((visit) => visit.id === id)) {
    index += 1;
    id = `visit-${String(index).padStart(2, "0")}`;
  }

  return id;
}

/**
 * Logs a rep's field visit from the mobile simulator and rolls the counters
 * shown on Anita's DSR and Beat tables.
 */
export function logFieldOutletVisit(
  state: RupyzDemoState,
  payload: LogFieldOutletVisitPayload,
): RupyzDemoState {
  const outlet = state.outlets.find((item) => item.id === payload.outlet_id);
  const rep = state.salesReps.find((item) => item.id === payload.rep_id);

  if (!outlet || !rep) {
    return state;
  }

  const checkInAt = payload.check_in_at ?? new Date().toISOString();
  const rawDistance = Number.isFinite(payload.distance_from_outlet_m)
    ? Math.max(0, Math.round(payload.distance_from_outlet_m))
    : 0;
  const geofenceStatus: DemoGeofenceStatus =
    rawDistance <= DEMO_GEOFENCE_RADIUS_M ? "in_range" : "out_of_range";
  const reason = payload.no_order_reason?.trim() || null;
  const note = payload.notes?.trim() || null;
  const visit: DemoOutletVisit = {
    id: nextVisitId(state.visits),
    outlet_id: outlet.id,
    outlet_name: outlet.name,
    rep_name: rep.name,
    visit_date: getDemoTodayDateOnly(new Date(checkInAt)),
    check_in_at: checkInAt,
    checked_out_at: null,
    distance_from_outlet_m: rawDistance,
    geofence_radius_m: DEMO_GEOFENCE_RADIUS_M,
    geofence_status: geofenceStatus,
    outcome: payload.outcome,
    no_order_reason: reason,
    has_shelf_photo: payload.has_shelf_photo,
    notes: note,
    shelf_photo_caption: payload.has_shelf_photo
      ? `Shelf photo proof captured at ${outlet.name}.`
      : "No shelf photo attached to this visit.",
    shelf_photo_sku_count: 0,
    shelf_photo_captured_at: checkInAt,
  };

  const salesReps = state.salesReps.map((item) =>
    item.id === rep.id
      ? { ...item, completed_visits: item.completed_visits + 1 }
      : item,
  );
  const beats = state.beats.map((beat) =>
    beat.id === outlet.beat_id
      ? {
          ...beat,
          visited_count: beat.visited_count + 1,
          tc: beat.tc + 1,
          last_activity_date: visit.visit_date,
        }
      : beat,
  );

  return {
    ...state,
    salesReps,
    beats,
    visits: [...state.visits, visit],
  };
}

export function addDemoCustomer(
  state: RupyzDemoState,
  payload: AddDemoCustomerPayload,
): RupyzDemoState {
  const name = payload.name.trim();
  const contact = payload.contact_person.trim();
  const whatsapp = payload.whatsapp_number.trim();
  const beat = state.beats.find((item) => item.id === payload.beat_id);

  if (!name || !contact || !whatsapp || !beat) {
    return state;
  }

  const rep =
    state.salesReps.find((item) => item.id === beat.rep_id) ??
    state.salesReps[0];
  const baseGps = rep?.territory_gps ?? { lat: 19.076, lng: 72.8777 };
  const offset = ((state.outlets.length % 5) - 2) * 0.0011;
  const distributor =
    payload.default_distributor_name.trim() || DEMO_DEFAULT_DISTRIBUTORS[0];
  const outlet: DemoOutlet = {
    id: nextOutletId(state.outlets, name),
    name,
    outlet_type: payload.buyer_type,
    buyer_type: payload.buyer_type,
    rupyz_customer_id: nextRupyzCustomerId(state.outlets),
    area: payload.city.trim() || beat.area,
    city: payload.city.trim() || beat.territory,
    territory: payload.territory.trim() || beat.territory,
    contact_person: contact,
    whatsapp_number: whatsapp,
    beat_id: beat.id,
    beat_name: beat.name,
    mapped_distributor: distributor,
    default_distributor_name: distributor,
    phone: whatsapp,
    gstin: null,
    lat: Number((baseGps.lat + offset).toFixed(4)),
    lng: Number((baseGps.lng + offset).toFixed(4)),
    geo_verified: false,
    last_order_date: getDemoTodayDateOnly(),
    reorder_cycle_days: 30,
  };
  const beats = state.beats.map((item) =>
    item.id === beat.id
      ? {
          ...item,
          outlet_count: item.outlet_count + 1,
          customer_count: item.customer_count + 1,
        }
      : item,
  );

  return { ...state, beats, outlets: [...state.outlets, outlet] };
}

function nextRupyzCustomerId(outlets: readonly DemoOutlet[]): string {
  let sequence = 1099;

  while (outlets.some((outlet) => outlet.rupyz_customer_id === `RPZ-CUST-${sequence}`)) {
    sequence += 1;
  }

  return `RPZ-CUST-${sequence}`;
}

function nextOutletId(outlets: readonly DemoOutlet[], name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "outlet";
  let id = `outlet-${slug}`;
  let suffix = 2;

  while (outlets.some((outlet) => outlet.id === id)) {
    id = `outlet-${slug}-${suffix}`;
    suffix += 1;
  }

  return id;
}

/**
 * Onboards a geo-tagged outlet from the rep app, links it to the chosen beat
 * and distributor, and increments the beat's outlet count.
 */
export function onboardGeoTaggedOutlet(
  state: RupyzDemoState,
  payload: OnboardGeoTaggedOutletPayload,
): RupyzDemoState {
  const name = payload.name.trim();
  const beat = state.beats.find((item) => item.id === payload.beat_id);

  if (
    !name ||
    !beat ||
    !Number.isFinite(payload.latitude) ||
    !Number.isFinite(payload.longitude)
  ) {
    return state;
  }

  const phone = payload.phone.trim();
  const city =
    beat.area_city.split(",").pop()?.trim() || beat.territory || "India";
  const outlet: DemoOutlet = {
    id: nextOutletId(state.outlets, name),
    name,
    outlet_type: payload.outlet_type,
    buyer_type: payload.outlet_type,
    rupyz_customer_id: nextRupyzCustomerId(state.outlets),
    area: beat.area,
    city,
    territory: beat.territory,
    contact_person: "Outlet Owner",
    whatsapp_number: phone,
    beat_id: beat.id,
    beat_name: beat.name,
    mapped_distributor: payload.default_distributor_name.trim() || null,
    default_distributor_name: payload.default_distributor_name.trim() || null,
    phone,
    gstin: payload.gstin?.trim() || null,
    lat: payload.latitude,
    lng: payload.longitude,
    geo_verified: true,
    last_order_date: getDemoTodayDateOnly(),
    reorder_cycle_days: 30,
  };
  const beats = state.beats.map((item) =>
    item.id === beat.id
      ? {
          ...item,
          outlet_count: item.outlet_count + 1,
          customer_count: item.customer_count + 1,
        }
      : item,
  );

  return {
    ...state,
    beats,
    outlets: [...state.outlets, outlet],
  };
}

function nextQuoteNumber(orders: readonly DemoFieldOrder[]): string {
  let max = 413;

  for (const order of orders) {
    const match = order.quote_number.match(/^QT-2026-(\d+)$/);

    if (match) {
      max = Math.max(max, Number(match[1]));
    }
  }

  return `QT-2026-${String(max + 1).padStart(4, "0")}`;
}

function nextRupyzOrderId(orders: readonly DemoFieldOrder[]): string {
  let sequence = 99041 + orders.length;

  while (orders.some((order) => order.rupyz_order_id === `RZ-ORD-${sequence}`)) {
    sequence += 1;
  }

  return `RZ-ORD-${sequence}`;
}

/**
 * Books a mobile quote from the rep app: applies active Buy X Get Y schemes,
 * routes the order to the mapped distributor or Main Office, logs an
 * `order_booked` visit and rolls the rep's live DSR counters.
 */
export function createFieldQuoteFromMobile(
  state: RupyzDemoState,
  payload: CreateFieldQuoteFromMobilePayload,
): RupyzDemoState {
  const outlet = state.outlets.find((item) => item.id === payload.outlet_id);
  const rep = state.salesReps.find((item) => item.id === payload.rep_id);

  if (!outlet || !rep) {
    return state;
  }

  const catalogSkus = state.products.length > 0 ? state.products : DEMO_CATALOG_SKUS;
  const catalogBySku = new Map(
    catalogSkus.map((sku) => [sku.sku_code, sku] as const),
  );
  const requestedQuantities = new Map<string, number>();

  for (const line of payload.lines) {
    if (!catalogBySku.has(line.sku_code)) {
      continue;
    }

    const qty = sanitizeQuantity(line.billed_qty);

    if (qty <= 0) {
      continue;
    }

    requestedQuantities.set(
      line.sku_code,
      (requestedQuantities.get(line.sku_code) ?? 0) + qty,
    );
  }

  const items: DemoFieldOrderItem[] = [];

  for (const [skuCode, billedQty] of requestedQuantities) {
    const sku = catalogBySku.get(skuCode);

    if (!sku || billedQty <= 0) {
      continue;
    }

    const buyQty = sku.buy_qty ?? 0;
    const schemeFreeQty = sku.free_qty ?? 0;
    const freeQty =
      buyQty > 0 && schemeFreeQty > 0
        ? Math.floor(billedQty / buyQty) * schemeFreeQty
        : 0;

    items.push({
      sku_code: sku.sku_code,
      product_name: sku.product_name,
      billed_qty: billedQty,
      free_qty: freeQty,
      unit_price: sku.unit_price,
      ...(sku.scheme_code ? { scheme_code: sku.scheme_code } : {}),
      line_total: billedQty * sku.unit_price,
    });
  }

  if (items.length === 0) {
    return state;
  }

  const now = new Date().toISOString();
  const checkInAt = payload.check_in_at ?? now;
  const orderDate = getDemoTodayDateOnly(new Date(checkInAt));
  const distanceM = Number.isFinite(payload.distance_from_outlet_m)
    ? Math.max(0, Math.round(payload.distance_from_outlet_m ?? 0))
    : 42;
  const computedGeofenceStatus: DemoGeofenceStatus =
    distanceM <= DEMO_GEOFENCE_RADIUS_M ? "in_range" : "out_of_range";
  const geofenceStatus = payload.geofence_status ?? computedGeofenceStatus;
  const route = resolveDemoOutletRoute(outlet);
  const quoteNumber = nextQuoteNumber(state.orders);
  const billedUnits = items.reduce((total, item) => total + item.billed_qty, 0);
  const freeUnits = items.reduce((total, item) => total + item.free_qty, 0);
  const netAmount = items.reduce((total, item) => total + item.line_total, 0);
  const schemeCodes = Array.from(
    new Set(
      items
        .map((item) => item.scheme_code)
        .filter((code): code is string => Boolean(code)),
    ),
  );
  const order: DemoFieldOrder = {
    id: `order-${quoteNumber.toLowerCase()}`,
    quote_number: quoteNumber,
    order_number: null,
    rupyz_order_id: nextRupyzOrderId(state.orders),
    order_date: orderDate,
    rep_name: rep.name,
    outlet_name: outlet.name,
    customer_phone: outlet.phone,
    order_flow: route.order_flow,
    fulfilled_by_distributor:
      route.order_flow === "primary_distributor" ? "Main Office" : route.distributor_name,
    items,
    billed_units: billedUnits,
    free_units: freeUnits,
    scheme_code: schemeCodes.length > 0 ? schemeCodes.join(" + ") : null,
    net_amount: netAmount,
    approval_stage: "pending_admin_approval",
    approved_by_name: null,
    approved_by_role: null,
    approved_at: null,
    whatsapp_quote_sent_at: null,
    customer_accepted_at: null,
    whatsapp_confirmation_sent_at: null,
    change_request_note: null,
    rep_notes:
      payload.notes?.trim() ||
      `Quote captured from Anita Field mobile app at ${outlet.name}.`,
  };
  const visit: DemoOutletVisit = {
    id: nextVisitId(state.visits),
    outlet_id: outlet.id,
    outlet_name: outlet.name,
    rep_name: rep.name,
    visit_date: orderDate,
    check_in_at: checkInAt,
    checked_out_at: null,
    distance_from_outlet_m: distanceM,
    geofence_radius_m: DEMO_GEOFENCE_RADIUS_M,
    geofence_status: geofenceStatus,
    outcome: "order_booked",
    no_order_reason: null,
    has_shelf_photo: false,
    notes: `Quote ${quoteNumber} booked: ${billedUnits} billed + ${freeUnits} free units.`,
    shelf_photo_caption: "Quote captured on mobile; no shelf photo attached.",
    shelf_photo_sku_count: 0,
    shelf_photo_captured_at: checkInAt,
  };

  const salesReps = state.salesReps.map((item) =>
    item.id === rep.id
      ? {
          ...item,
          completed_visits: item.completed_visits + 1,
          productive_calls: item.productive_calls + 1,
          lines_per_call: Number((item.lines_per_call + items.length).toFixed(1)),
          order_value: item.order_value + netAmount,
          today_order_value: item.today_order_value + netAmount,
        }
      : item,
  );
  const beats = state.beats.map((beat) =>
    beat.id === outlet.beat_id
      ? {
          ...beat,
          visited_count: beat.visited_count + 1,
          tc: beat.tc + 1,
          pc: beat.pc + 1,
          order_value: beat.order_value + netAmount,
          last_activity_date: orderDate,
        }
      : beat,
  );
  const targets = state.targets.map((target) =>
    target.rep_name === rep.name
      ? {
          ...target,
          achieved_value: target.achieved_value + netAmount,
          order_count_achieved: target.order_count_achieved + 1,
        }
      : target,
  );

  return {
    ...state,
    salesReps,
    beats,
    targets,
    visits: [...state.visits, visit],
    orders: [order, ...state.orders],
  };
}

export function addDemoProduct(
  state: RupyzDemoState,
  payload: AddDemoProductPayload,
): RupyzDemoState {
  const name = payload.product_name.trim();
  const buyerPrice = Number(payload.buyer_price);

  if (!name || !Number.isFinite(buyerPrice) || buyerPrice <= 0) {
    return state;
  }

  const existingCodes = new Set(state.products.map((product) => product.sku_code));
  let skuCode = payload.sku_code?.trim().toUpperCase() || "";

  if (skuCode) {
    if (existingCodes.has(skuCode)) {
      return state;
    }
  } else {
    const initials =
      name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 3)
        .map((part) => part[0])
        .join("")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "") || "SKU";
    let sequence = state.products.length + 1;
    skuCode = `AA-${initials}-${sequence}`;

    while (existingCodes.has(skuCode)) {
      sequence += 1;
      skuCode = `AA-${initials}-${sequence}`;
    }
  }

  const mrp =
    Number.isFinite(payload.mrp) && payload.mrp >= buyerPrice
      ? payload.mrp
      : Math.round(buyerPrice * 1.18);
  const schemeCode = payload.scheme_code?.trim() || null;
  const product: DemoCatalogSku = {
    sku_code: skuCode,
    product_name: name,
    thumbnail_label:
      payload.thumbnail_label?.trim().toUpperCase().slice(0, 3) ||
      name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0])
        .join("")
        .toUpperCase() ||
      "AP",
    category: payload.category.trim() || "Facial",
    brand: payload.brand?.trim() || "Anita's Aromatics",
    pkg_size: payload.pkg_size.trim() || "1 pcs x 1 Box",
    hsn_code: payload.hsn_code.trim() || "33049990",
    gst_pct: Number.isFinite(payload.gst_pct) ? (payload.gst_pct as number) : 18,
    mrp,
    buyer_price: buyerPrice,
    unit_price: buyerPrice,
    main_office_stock: Math.max(
      0,
      Math.round(Number.isFinite(payload.main_office_stock) ? (payload.main_office_stock as number) : 0),
    ),
    distributor_stock: Math.max(
      0,
      Math.round(Number.isFinite(payload.distributor_stock) ? (payload.distributor_stock as number) : 0),
    ),
    scheme_code: schemeCode,
    scheme_name: schemeCode ? payload.scheme_name?.trim() || null : null,
    buy_qty: schemeCode ? payload.buy_qty ?? null : null,
    free_qty: schemeCode ? payload.free_qty ?? null : null,
    is_active: payload.is_active ?? true,
  };

  return { ...state, products: [product, ...state.products] };
}

function nextBeatId(beats: readonly DemoBeat[], name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "beat";
  let id = `beat-${slug}`;
  let suffix = 2;

  while (beats.some((beat) => beat.id === id)) {
    id = `beat-${slug}-${suffix}`;
    suffix += 1;
  }

  return id;
}

export function createDemoBeat(
  state: RupyzDemoState,
  payload: CreateDemoBeatPayload,
): RupyzDemoState {
  const name = payload.name.trim();
  const rep = state.salesReps.find((item) => item.id === payload.rep_id);

  if (!name || !rep) {
    return state;
  }

  const existingCodes = new Set(state.beats.map((beat) => beat.beat_code));
  let beatCode = payload.beat_code?.trim().toUpperCase() || "";
  let sequence = state.beats.length + 51;

  if (!beatCode) {
    beatCode = `BT-${String(sequence).padStart(3, "0")}`;

    while (existingCodes.has(beatCode)) {
      sequence += 1;
      beatCode = `BT-${String(sequence).padStart(3, "0")}`;
    }
  } else if (existingCodes.has(beatCode)) {
    return state;
  }

  const area = payload.area.trim() || payload.city.trim() || rep.territory;
  const city = payload.city.trim() || rep.territory;
  const beat: DemoBeat = {
    id: nextBeatId(state.beats, name),
    beat_code: beatCode,
    name,
    area,
    area_city: `${area}, ${city}`,
    day: payload.day_of_week,
    day_of_week: payload.day_of_week,
    rep_id: rep.id,
    rep_name: rep.name,
    assigned_rep_name: rep.name,
    territory: payload.territory.trim() || rep.territory,
    outlet_count: 0,
    visited_count: 0,
    customer_count: 0,
    tc: 0,
    pc: 0,
    order_value: 0,
    last_activity_date: getDemoTodayDateOnly(),
  };

  return { ...state, beats: [...state.beats, beat] };
}

export function assignBeatPlanDay(
  state: RupyzDemoState,
  beatId: string,
  day: string,
  repId: string,
): RupyzDemoState {
  const rep = state.salesReps.find((item) => item.id === repId);
  const beat = state.beats.find((item) => item.id === beatId);

  if (!beat || !rep) {
    return state;
  }

  const beats = state.beats.map((item) =>
    item.id === beatId
      ? {
          ...item,
          day,
          day_of_week: day,
          rep_id: rep.id,
          rep_name: rep.name,
          assigned_rep_name: rep.name,
          territory: rep.territory,
        }
      : item,
  );

  return { ...state, beats };
}

export function recordDemoPayment(
  state: RupyzDemoState,
  payload: RecordDemoPaymentPayload,
): RupyzDemoState {
  const outletName = payload.outlet_name.trim();
  const repName = payload.rep_name.trim();
  const reference = payload.reference_no.trim();
  const amount = Number(payload.amount);

  if (!outletName || !repName || !reference || !Number.isFinite(amount) || amount <= 0) {
    return state;
  }

  let maxSequence = 3100;

  for (const payment of state.payments) {
    const match = payment.receipt_no.match(/^RCPT-2026-(\d+)$/);

    if (match) {
      maxSequence = Math.max(maxSequence, Number(match[1]));
    }
  }

  const nextSequence = maxSequence + 1;
  const entry: DemoPaymentEntry = {
    id: `payment-${nextSequence}`,
    receipt_no: `RCPT-2026-${nextSequence}`,
    outlet_name: outletName,
    rep_name: repName,
    payment_date: payload.payment_date || getDemoTodayDateOnly(),
    mode: payload.mode,
    reference_no: reference,
    amount,
    status: "pending_verification",
    notes: payload.notes?.trim() || null,
  };

  return { ...state, payments: [entry, ...state.payments] };
}

export function verifyDemoPayment(
  state: RupyzDemoState,
  id: string,
): RupyzDemoState {
  let changed = false;
  const payments = state.payments.map((payment) => {
    if (payment.id !== id || payment.status !== "pending_verification") {
      return payment;
    }

    changed = true;
    return { ...payment, status: "verified" as const };
  });

  return changed ? { ...state, payments } : state;
}

export function addDemoLead(
  state: RupyzDemoState,
  payload: AddDemoLeadPayload,
): RupyzDemoState {
  const businessName = payload.business_name.trim();
  const contactPerson = payload.contact_person.trim();
  const whatsapp = payload.whatsapp_number.trim();

  if (!businessName || !contactPerson || !whatsapp) {
    return state;
  }

  let maxSequence = 70;

  for (const lead of state.leads) {
    const match = lead.lead_code.match(/^LD-2026-(\d+)$/);

    if (match) {
      maxSequence = Math.max(maxSequence, Number(match[1]));
    }
  }

  const nextSequence = maxSequence + 1;
  const lead: DemoLead = {
    id: `lead-${nextSequence}`,
    lead_code: `LD-2026-${String(nextSequence).padStart(3, "0")}`,
    business_name: businessName,
    contact_person: contactPerson,
    whatsapp_number: whatsapp,
    city: payload.city.trim() || "Mumbai",
    buyer_type: payload.buyer_type,
    source: payload.source,
    assigned_rep_name: payload.assigned_rep_name.trim() || "Rahul Patil",
    stage: "new",
  };

  return { ...state, leads: [lead, ...state.leads] };
}

export function convertLeadToCustomer(
  state: RupyzDemoState,
  leadId: string,
): RupyzDemoState {
  const lead = state.leads.find((item) => item.id === leadId);

  if (!lead || lead.stage === "converted") {
    return state;
  }

  const leadCity = lead.city.trim().toLowerCase();
  const beat =
    state.beats.find((item) => item.area_city.toLowerCase().includes(leadCity)) ??
    state.beats.find((item) => item.rep_name === lead.assigned_rep_name) ??
    state.beats[0];

  if (!beat) {
    return state;
  }

  const rep =
    state.salesReps.find((item) => item.id === beat.rep_id) ??
    state.salesReps.find((item) => item.name === lead.assigned_rep_name) ??
    state.salesReps[0];
  const baseGps = rep?.territory_gps ?? { lat: 19.076, lng: 72.8777 };
  const offset = ((state.outlets.length % 5) - 2) * 0.0011;
  const phone = lead.whatsapp_number.trim();
  const distributor = DEMO_DEFAULT_DISTRIBUTORS[0];
  const outlet: DemoOutlet = {
    id: nextOutletId(state.outlets, lead.business_name),
    name: lead.business_name,
    outlet_type: lead.buyer_type,
    buyer_type: lead.buyer_type,
    rupyz_customer_id: nextRupyzCustomerId(state.outlets),
    area: lead.city,
    city: lead.city,
    territory: beat.territory,
    contact_person: lead.contact_person,
    whatsapp_number: phone,
    beat_id: beat.id,
    beat_name: beat.name,
    mapped_distributor: distributor,
    default_distributor_name: distributor,
    phone,
    gstin: null,
    lat: Number((baseGps.lat + offset).toFixed(4)),
    lng: Number((baseGps.lng + offset).toFixed(4)),
    geo_verified: false,
    last_order_date: getDemoTodayDateOnly(),
    reorder_cycle_days: 30,
  };
  const leads = state.leads.map((item) =>
    item.id === leadId ? { ...item, stage: "converted" as const } : item,
  );
  const beats = state.beats.map((item) =>
    item.id === beat.id
      ? {
          ...item,
          outlet_count: item.outlet_count + 1,
          customer_count: item.customer_count + 1,
        }
      : item,
  );

  return {
    ...state,
    leads,
    beats,
    outlets: [...state.outlets, outlet],
  };
}

export function buildQuoteWhatsAppMessage(order: DemoFieldOrder): string {
  const itemLines = order.items.map((item) => {
    const free = item.free_qty > 0 ? ` + ${item.free_qty} free` : "";
    const scheme = item.scheme_code ? ` [${item.scheme_code}]` : "";

    return `• ${item.product_name} (${item.sku_code}) — ${item.billed_qty} billed${free} @ ${formatInr(item.unit_price)} = ${formatInr(item.line_total)}${scheme}`;
  });

  const approver = order.approved_by_name
    ? `Approved by ${order.approved_by_name}${order.approved_by_role ? ` (${order.approved_by_role})` : ""}.`
    : "Approved by Anita's Aromatics.";

  return [
    `Hi ${order.outlet_name},`,
    "",
    `Your quote ${order.quote_number} from Anita's Aromatics is approved and ready:`,
    ...itemLines,
    "",
    `Billed units: ${order.billed_units} | Free units: ${order.free_units}`,
    order.scheme_code ? `Scheme: ${order.scheme_code}` : "Scheme: Standard pricing",
    `Net payable: ${formatInr(order.net_amount)}`,
    "",
    approver,
    "Reply YES to confirm this order.",
  ].join("\n");
}

export function buildOrderConfirmationWhatsAppMessage(order: DemoFieldOrder): string {
  const itemLines = order.items.map((item) => {
    const free = item.free_qty > 0 ? ` + ${item.free_qty} free` : "";

    return `• ${item.product_name} (${item.sku_code}) — ${item.billed_qty} billed${free}`;
  });
  const fulfilment =
    order.order_flow === "secondary_salon" && order.fulfilled_by_distributor
      ? `Fulfilment: ${order.fulfilled_by_distributor}`
      : "Fulfilment: Anita's Aromatics Main Office";

  return [
    `Hi ${order.outlet_name},`,
    "",
    `Thank you! Your order ${order.order_number ?? "—"} is confirmed against quote ${order.quote_number}.`,
    ...itemLines,
    "",
    `Billed units: ${order.billed_units} | Free units: ${order.free_units}`,
    `Net amount: ${formatInr(order.net_amount)}`,
    fulfilment,
    "We will share dispatch details shortly.",
    "",
    "— Anita's Aromatics",
  ].join("\n");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isRupyzDemoState(value: unknown): value is RupyzDemoState {
  if (!isRecord(value)) {
    return false;
  }

  const { salesReps, beats, outlets, visits, orders, products, targets, payments, leads } =
    value;

  if (
    !Array.isArray(salesReps) ||
    !Array.isArray(beats) ||
    !Array.isArray(outlets) ||
    !Array.isArray(visits) ||
    !Array.isArray(orders) ||
    !Array.isArray(products) ||
    !Array.isArray(targets) ||
    !Array.isArray(payments) ||
    !Array.isArray(leads)
  ) {
    return false;
  }

  return orders.every(
    (order) =>
      isRecord(order) &&
      typeof order.id === "string" &&
      typeof order.quote_number === "string" &&
      typeof order.approval_stage === "string" &&
      Array.isArray(order.items),
  );
}

export function saveRupyzDemoState(state: RupyzDemoState): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.sessionStorage.setItem(RUPYZ_DEMO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage can be blocked (private mode / quota); the in-memory state still works.
  }
}

export function loadRupyzDemoState(): RupyzDemoState {
  if (typeof window === "undefined") {
    return createInitialRupyzDemoState();
  }

  try {
    const raw = window.sessionStorage.getItem(RUPYZ_DEMO_STORAGE_KEY);

    if (raw) {
      const parsed: unknown = JSON.parse(raw);

      if (isRupyzDemoState(parsed)) {
        return parsed;
      }
    }
  } catch {
    // Fall through to a clean demo fixture.
  }

  const initial = createInitialRupyzDemoState();
  saveRupyzDemoState(initial);
  return initial;
}

export function resetRupyzDemoState(): RupyzDemoState {
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(RUPYZ_DEMO_STORAGE_KEY);
    } catch {
      // Ignore blocked storage and hand back a fresh in-memory fixture.
    }
  }

  return createInitialRupyzDemoState();
}
