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

export interface DemoSalesRep {
  id: string;
  name: string;
  territory: string;
  phone: string;
  status: "on_field" | "day_closed";
  punch_in: string;
  punch_out: string | null;
  total_calls: number;
  productive_calls: number;
  lines_per_call: number;
  order_value: number;
  monthly_target: number;
  monthly_achieved: number;
}

export interface DemoBeat {
  id: string;
  name: string;
  area: string;
  day: string;
  rep_name: string;
  outlet_count: number;
  covered_count: number;
}

export interface DemoOutlet {
  id: string;
  name: string;
  outlet_type: "Salon" | "Distributor";
  rupyz_customer_id: string;
  area: string;
  beat_id: string;
  beat_name: string;
  mapped_distributor: string | null;
  phone: string;
  lat: number;
  lng: number;
  geo_verified: boolean;
  last_order_date: string;
  reorder_cycle_days: number;
}

export interface DemoOutletVisit {
  id: string;
  outlet_id: string;
  outlet_name: string;
  rep_name: string;
  visit_date: string;
  checked_in_at: string;
  checked_out_at: string | null;
  distance_m: number;
  geofence_radius_m: number;
  outcome: "order_captured" | "no_order";
  no_order_reason: string | null;
  shelf_photo_caption: string;
  shelf_photo_sku_count: number;
  shelf_photo_captured_at: string;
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
}

export const RUPYZ_DEMO_STORAGE_KEY = "anita-aromatics:rupyz-demo:v1";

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
      id: "rep-rohan-deshmukh",
      name: "Rohan Deshmukh",
      territory: "Pune West · Koregaon Park",
      phone: "+91 98220 41001",
      status: "on_field",
      punch_in: at(9, 12),
      punch_out: null,
      total_calls: 11,
      productive_calls: 8,
      lines_per_call: 4.2,
      order_value: 42850,
      monthly_target: 450000,
      monthly_achieved: 318400,
    },
    {
      id: "rep-sneha-kulkarni",
      name: "Sneha Kulkarni",
      territory: "Kalyani Nagar · Viman Nagar",
      phone: "+91 98220 41002",
      status: "on_field",
      punch_in: at(9, 5),
      punch_out: null,
      total_calls: 12,
      productive_calls: 9,
      lines_per_call: 3.8,
      order_value: 38620,
      monthly_target: 400000,
      monthly_achieved: 296500,
    },
    {
      id: "rep-imran-shaikh",
      name: "Imran Shaikh",
      territory: "Baner · Aundh",
      phone: "+91 98220 41003",
      status: "on_field",
      punch_in: at(9, 20),
      punch_out: null,
      total_calls: 10,
      productive_calls: 6,
      lines_per_call: 3.4,
      order_value: 27480,
      monthly_target: 350000,
      monthly_achieved: 214900,
    },
    {
      id: "rep-priya-nair",
      name: "Priya Nair",
      territory: "Hadapsar · Magarpatta",
      phone: "+91 98220 41004",
      status: "day_closed",
      punch_in: at(9, 2),
      punch_out: at(18, 10),
      total_calls: 11,
      productive_calls: 7,
      lines_per_call: 2.9,
      order_value: 22140,
      monthly_target: 300000,
      monthly_achieved: 248300,
    },
  ];

  const beats: DemoBeat[] = [
    {
      id: "beat-a",
      name: "Beat A — Koregaon Park",
      area: "Koregaon Park & Lane 7",
      day: "Monday",
      rep_name: "Rohan Deshmukh",
      outlet_count: 3,
      covered_count: 2,
    },
    {
      id: "beat-b",
      name: "Beat B — Baner & Aundh",
      area: "Baner Road & Aundh High Street",
      day: "Tuesday",
      rep_name: "Imran Shaikh",
      outlet_count: 3,
      covered_count: 2,
    },
    {
      id: "beat-c",
      name: "Beat C — Kalyani Nagar",
      area: "Kalyani Nagar & Viman Nagar",
      day: "Wednesday",
      rep_name: "Sneha Kulkarni",
      outlet_count: 2,
      covered_count: 2,
    },
    {
      id: "beat-d",
      name: "Beat D — Hadapsar",
      area: "Hadapsar & Magarpatta City",
      day: "Thursday",
      rep_name: "Priya Nair",
      outlet_count: 2,
      covered_count: 2,
    },
  ];

  const outlets: DemoOutlet[] = [
    {
      id: "outlet-glow-studio",
      name: "Glow Studio Salon",
      outlet_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1042",
      area: "Koregaon Park",
      beat_id: "beat-a",
      beat_name: "Beat A — Koregaon Park",
      mapped_distributor: "Pune Beauty Distributors",
      phone: "+91 98230 51042",
      lat: 18.5362,
      lng: 73.8939,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 12),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-serene-clinic",
      name: "Serene Skin & Hair Clinic",
      outlet_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1043",
      area: "Koregaon Park",
      beat_id: "beat-a",
      beat_name: "Beat A — Koregaon Park",
      mapped_distributor: "Pune Beauty Distributors",
      phone: "+91 98230 51043",
      lat: 18.538,
      lng: 73.8912,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 5),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-bloom-lounge",
      name: "Bloom Beauty Lounge",
      outlet_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1078",
      area: "Baner",
      beat_id: "beat-b",
      beat_name: "Beat B — Baner & Aundh",
      mapped_distributor: "Deccan Salon Supply",
      phone: "+91 98230 51078",
      lat: 18.559,
      lng: 73.7868,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 34),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-aundh-glow",
      name: "Aundh Glow Bar",
      outlet_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1081",
      area: "Aundh",
      beat_id: "beat-b",
      beat_name: "Beat B — Baner & Aundh",
      mapped_distributor: "Deccan Salon Supply",
      phone: "+91 98230 51081",
      lat: 18.5679,
      lng: 73.8075,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 18),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-viman-hub",
      name: "Viman Nagar Beauty Hub",
      outlet_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1104",
      area: "Viman Nagar",
      beat_id: "beat-c",
      beat_name: "Beat C — Kalyani Nagar",
      mapped_distributor: "Pune Beauty Distributors",
      phone: "+91 98230 51104",
      lat: 18.5679,
      lng: 73.9143,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 41),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-naturals-kalyani",
      name: "Naturals Kalyani Nagar",
      outlet_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1109",
      area: "Kalyani Nagar",
      beat_id: "beat-c",
      beat_name: "Beat C — Kalyani Nagar",
      mapped_distributor: "Pune Beauty Distributors",
      phone: "+91 98230 51109",
      lat: 18.5487,
      lng: 73.9066,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 9),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-magarpatta-studio",
      name: "Magarpatta Skin Studio",
      outlet_type: "Salon",
      rupyz_customer_id: "RZ-CUST-1132",
      area: "Magarpatta City",
      beat_id: "beat-d",
      beat_name: "Beat D — Hadapsar",
      mapped_distributor: "Deccan Salon Supply",
      phone: "+91 98230 51132",
      lat: 18.5089,
      lng: 73.926,
      geo_verified: false,
      last_order_date: dateOnlyDaysAgo(now, 16),
      reorder_cycle_days: 30,
    },
    {
      id: "outlet-deccan-distributors",
      name: "Deccan Aroma Distributors",
      outlet_type: "Distributor",
      rupyz_customer_id: "RZ-CUST-2007",
      area: "Hadapsar",
      beat_id: "beat-d",
      beat_name: "Beat D — Hadapsar",
      mapped_distributor: null,
      phone: "+91 98230 52007",
      lat: 18.5012,
      lng: 73.9184,
      geo_verified: true,
      last_order_date: dateOnlyDaysAgo(now, 2),
      reorder_cycle_days: 30,
    },
  ];

  const visits: DemoOutletVisit[] = [
    {
      id: "visit-01",
      outlet_id: "outlet-glow-studio",
      outlet_name: "Glow Studio Salon",
      rep_name: "Rohan Deshmukh",
      visit_date: today,
      checked_in_at: at(10, 5),
      checked_out_at: at(10, 32),
      distance_m: 42,
      geofence_radius_m: 100,
      outcome: "order_captured",
      no_order_reason: null,
      shelf_photo_caption:
        "Anita's Aromatics shelf — 6 facings, Vitamin C Serum and Kumkumadi Face Wash front-facing.",
      shelf_photo_sku_count: 6,
      shelf_photo_captured_at: at(10, 12),
    },
    {
      id: "visit-02",
      outlet_id: "outlet-serene-clinic",
      outlet_name: "Serene Skin & Hair Clinic",
      rep_name: "Rohan Deshmukh",
      visit_date: today,
      checked_in_at: at(11, 10),
      checked_out_at: at(11, 35),
      distance_m: 58,
      geofence_radius_m: 100,
      outcome: "order_captured",
      no_order_reason: null,
      shelf_photo_caption:
        "Treatment-room display — Glow Ritual Combo Kit and Rosehip Face Oil visible on the retail shelf.",
      shelf_photo_sku_count: 5,
      shelf_photo_captured_at: at(11, 16),
    },
    {
      id: "visit-03",
      outlet_id: "outlet-bloom-lounge",
      outlet_name: "Bloom Beauty Lounge",
      rep_name: "Imran Shaikh",
      visit_date: today,
      checked_in_at: at(10, 20),
      checked_out_at: at(10, 48),
      distance_m: 310,
      geofence_radius_m: 100,
      outcome: "no_order",
      no_order_reason:
        "Owner unavailable — salon closed for renovation until next week.",
      shelf_photo_caption:
        "Locked shutter — exterior visit photo captured for geo-audit trail.",
      shelf_photo_sku_count: 0,
      shelf_photo_captured_at: at(10, 24),
    },
    {
      id: "visit-04",
      outlet_id: "outlet-aundh-glow",
      outlet_name: "Aundh Glow Bar",
      rep_name: "Imran Shaikh",
      visit_date: today,
      checked_in_at: at(12, 5),
      checked_out_at: at(12, 28),
      distance_m: 65,
      geofence_radius_m: 100,
      outcome: "no_order",
      no_order_reason: "Existing stock sufficient for the next 3 weeks.",
      shelf_photo_caption:
        "Shelf audit — 4 SKUs, low serum stock, scrub jars need front-facing rotation.",
      shelf_photo_sku_count: 4,
      shelf_photo_captured_at: at(12, 11),
    },
    {
      id: "visit-05",
      outlet_id: "outlet-viman-hub",
      outlet_name: "Viman Nagar Beauty Hub",
      rep_name: "Sneha Kulkarni",
      visit_date: today,
      checked_in_at: at(10, 15),
      checked_out_at: at(10, 40),
      distance_m: 74,
      geofence_radius_m: 100,
      outcome: "order_captured",
      no_order_reason: null,
      shelf_photo_caption:
        "Reception shelf — 7 facings, Coffee Body Scrub and Hydrating Toner fully stocked.",
      shelf_photo_sku_count: 7,
      shelf_photo_captured_at: at(10, 21),
    },
    {
      id: "visit-06",
      outlet_id: "outlet-naturals-kalyani",
      outlet_name: "Naturals Kalyani Nagar",
      rep_name: "Sneha Kulkarni",
      visit_date: today,
      checked_in_at: at(11, 20),
      checked_out_at: at(11, 52),
      distance_m: 88,
      geofence_radius_m: 100,
      outcome: "no_order",
      no_order_reason: "Manager requested a revised scheme sheet before ordering.",
      shelf_photo_caption:
        "Shelf audit — 8 facings, Glow Ritual Kit display confirmed near billing desk.",
      shelf_photo_sku_count: 8,
      shelf_photo_captured_at: at(11, 27),
    },
  ];

  const orders: DemoFieldOrder[] = [
    createSeedOrder({
      quote_number: "QT-2026-0412",
      order_number: null,
      rupyz_order_id: "RZ-ORD-99041",
      order_date: today,
      rep_name: "Rohan Deshmukh",
      outlet_name: "Glow Studio Salon",
      customer_phone: "+91 98230 51042",
      order_flow: "secondary_salon",
      fulfilled_by_distributor: "Pune Beauty Distributors",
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
        "Owner wants the serum and face oil before the weekend rush. Confirm delivery through Pune Beauty Distributors.",
    }),
    createSeedOrder({
      quote_number: "QT-2026-0413",
      order_number: null,
      rupyz_order_id: "RZ-ORD-99042",
      order_date: today,
      rep_name: "Sneha Kulkarni",
      outlet_name: "Naturals Kalyani Nagar",
      customer_phone: "+91 98230 51109",
      order_flow: "secondary_salon",
      fulfilled_by_distributor: "Pune Beauty Distributors",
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
      rep_name: "Rohan Deshmukh",
      outlet_name: "Serene Skin & Hair Clinic",
      customer_phone: "+91 98230 51043",
      order_flow: "secondary_salon",
      fulfilled_by_distributor: "Pune Beauty Distributors",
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
      rep_name: "Imran Shaikh",
      outlet_name: "Aundh Glow Bar",
      customer_phone: "+91 98230 51081",
      order_flow: "secondary_salon",
      fulfilled_by_distributor: "Deccan Salon Supply",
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
      fulfilled_by_distributor: "Pune Beauty Distributors",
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
      rep_name: "Imran Shaikh",
      outlet_name: "Bloom Beauty Lounge",
      customer_phone: "+91 98230 51078",
      order_flow: "secondary_salon",
      fulfilled_by_distributor: "Deccan Salon Supply",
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
        "Owner confirmed for Saturday morning delivery through Deccan Salon Supply.",
    }),
    createSeedOrder({
      quote_number: "QT-2026-0402",
      order_number: "ORD-2026-0888",
      rupyz_order_id: "RZ-ORD-99047",
      order_date: today,
      rep_name: "Priya Nair",
      outlet_name: "Magarpatta Skin Studio",
      customer_phone: "+91 98230 51132",
      order_flow: "secondary_salon",
      fulfilled_by_distributor: "Deccan Salon Supply",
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
      rep_name: "Rohan Deshmukh",
      outlet_name: "Deccan Aroma Distributors",
      customer_phone: "+91 98230 52007",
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
        "Primary distributor replenishment for Pune West salons; dispatch from Main Office.",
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
      fulfilled_by_distributor: "Pune Beauty Distributors",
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

  return { salesReps, beats, outlets, visits, orders };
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

  const { salesReps, beats, outlets, visits, orders } = value;

  if (
    !Array.isArray(salesReps) ||
    !Array.isArray(beats) ||
    !Array.isArray(outlets) ||
    !Array.isArray(visits) ||
    !Array.isArray(orders)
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
