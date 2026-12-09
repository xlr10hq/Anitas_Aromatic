/**
 * Shared result + payload shapes for the Sprint 9 unified global search
 * (`Cmd+K`) server action.
 *
 * Keeping these here (instead of inside the `"use server"` module) means the
 * frontend can import the types without pulling server-only code into a Client
 * Component bundle.
 */
import type { UserRole } from "@/types/database";

export type ActionResult<T> = {
  data: T | null;
  error: string | null;
};

/** The eight searchable groups, in palette display order. */
export type GlobalSearchGroupKey =
  | "products"
  | "packaging"
  | "locations"
  | "suppliers"
  | "buyers"
  | "purchase_orders"
  | "orders"
  | "grns";

/**
 * One search hit.
 *
 * `badge` is an enum value rendered as a pill (`product_type`,
 * `packaging_category`, `location_type`, `supplier_type`, `buyer_type`,
 * `po_status`, `order_status`, `po_type`). `href` is a ready-to-navigate app
 * path (PO/order/GRN links already carry the search term).
 */
export type GlobalSearchResultItem = {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  is_active: boolean;
  href: string;
};

/** Grouped hits. Staff-only groups are always `[]` for `viewer`. */
export type GlobalSearchGroups = {
  products: GlobalSearchResultItem[];
  packaging: GlobalSearchResultItem[];
  locations: GlobalSearchResultItem[];
  suppliers: GlobalSearchResultItem[];
  buyers: GlobalSearchResultItem[];
  purchase_orders: GlobalSearchResultItem[];
  orders: GlobalSearchResultItem[];
  grns: GlobalSearchResultItem[];
};

/**
 * Grouped search response.
 *
 * `role` is `null` only for the clean empty-query result (no RPC round trip),
 * documented in `docs/BACKEND_CONTRACT.md`.
 */
export type GlobalSearchResult = {
  /** Trimmed, control-character-stripped term as matched by the database. */
  query: string;
  role: UserRole | null;
  groups: GlobalSearchGroups;
  total_count: number;
};

/** Freshly allocated empty group map (never share a mutable instance). */
export function emptyGlobalSearchGroups(): GlobalSearchGroups {
  return {
    products: [],
    packaging: [],
    locations: [],
    suppliers: [],
    buyers: [],
    purchase_orders: [],
    orders: [],
    grns: [],
  };
}

/** Clean zero-hit result used for an empty / whitespace-only query. */
export function emptyGlobalSearchResult(query = ""): GlobalSearchResult {
  return {
    query,
    role: null,
    groups: emptyGlobalSearchGroups(),
    total_count: 0,
  };
}
