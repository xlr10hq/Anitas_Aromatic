"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import { chunkArray, fetchAllPages } from "@/modules/shared/pagination";
import type { BuyerType } from "@/types/database";

import { DISTRIBUTOR_READ_ROLES, requireDistributorsRole } from "./auth";
import {
  addCalendarDays,
  b2bReorderTrackerFilterSchema,
  currentIstDate,
  diffCalendarDays,
  formatZodError,
  type B2bReorderTrackerFilter,
} from "./schemas";
import type {
  ActionResult,
  B2bReorderBucket,
  B2bReorderBuyerType,
  B2bReorderTrackerBuyer,
  B2bReorderTrackerResult,
} from "./types";

const B2B_BUYER_TYPES: readonly B2bReorderBuyerType[] = [
  "distributor",
  "wholesale_retailer",
  "salon",
];

const BUCKET_ORDER: Record<B2bReorderBucket, number> = {
  overdue: 0,
  due_soon: 1,
  on_track: 2,
  never_ordered: 3,
};

const BUYER_SELECT =
  "id,company_name,buyer_type,area_beat,city,state,contact_person,phone,base_discount_pct,last_order_date,next_reorder_due_date,house_channel,is_active";

type BuyerQueryRow = {
  id: string;
  company_name: string;
  buyer_type: BuyerType;
  area_beat: string | null;
  city: string | null;
  state: string | null;
  contact_person: string | null;
  phone: string | null;
  base_discount_pct: number;
  last_order_date: string | null;
  next_reorder_due_date: string | null;
  house_channel: string | null;
  is_active: boolean;
};

type DispatchedOrderRow = {
  id: string;
  order_number: string;
  buyer_id: string;
  net_amount: number;
  dispatched_at: string | null;
};

type LatestOrder = {
  id: string;
  order_number: string;
  net_amount: number;
};

function safeSearchTerm(value: string | undefined): string | null {
  const term = (value ?? "").trim().toLowerCase();
  return term.length > 0 ? term : null;
}

function compareUrgency(a: B2bReorderTrackerBuyer, b: B2bReorderTrackerBuyer): number {
  const rankDiff = BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket];

  if (rankDiff !== 0) {
    return rankDiff;
  }

  if (a.bucket === "never_ordered") {
    return a.company_name.localeCompare(b.company_name);
  }

  const aDue = a.days_until_due ?? Number.MAX_SAFE_INTEGER;
  const bDue = b.days_until_due ?? Number.MAX_SAFE_INTEGER;

  if (aDue !== bDue) {
    return aDue - bDue;
  }

  return a.company_name.localeCompare(b.company_name);
}

async function loadLatestDispatchedOrders(
  client: Awaited<ReturnType<typeof createClient>>,
  buyerIds: readonly string[],
): Promise<{ data: Map<string, LatestOrder>; error: unknown }> {
  const latest = new Map<string, LatestOrder>();

  if (buyerIds.length === 0) {
    return { data: latest, error: null };
  }

  for (const chunk of chunkArray(buyerIds, 100)) {
    const result = await fetchAllPages<DispatchedOrderRow>(() =>
      client
        .from("orders")
        .select("id,order_number,buyer_id,net_amount,dispatched_at")
        .eq("status", "dispatched")
        .in("buyer_id", chunk)
        .order("dispatched_at", { ascending: false })
        .order("id", { ascending: false }),
    );

    if (result.error) {
      return { data: latest, error: result.error };
    }

    for (const order of result.data) {
      // Rows are ordered newest-first across every page, so first wins.
      if (!latest.has(order.buyer_id)) {
        latest.set(order.buyer_id, {
          id: order.id,
          order_number: order.order_number,
          net_amount: order.net_amount,
        });
      }
    }
  }

  return { data: latest, error: null };
}

// ---------------------------------------------------------------------------
// getB2bReorderTracker
// ---------------------------------------------------------------------------
export async function getB2bReorderTracker(
  filter?: B2bReorderTrackerFilter,
): Promise<ActionResult<B2bReorderTrackerResult>> {
  const parsed = b2bReorderTrackerFilterSchema.safeParse(filter ?? {});
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireDistributorsRole(supabase, DISTRIBUTOR_READ_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const asOfDate = currentIstDate();
  const searchTerm = safeSearchTerm(parsed.data.search);

  const buyersResult = await fetchAllPages<BuyerQueryRow>(() =>
    supabase
      .from("buyers")
      .select(BUYER_SELECT)
      .eq("is_active", true)
      .in("buyer_type", B2B_BUYER_TYPES)
      .is("house_channel", null)
      .order("id", { ascending: true }),
  );

  if (buyersResult.error) {
    return {
      data: null,
      error: toSafeActionError(buyersResult.error, "Could not load the B2B buyers."),
    };
  }

  const filteredBuyers = buyersResult.data.filter((buyer) => {
    // Defensive: house D2C accounts are excluded even if house_channel is stale.
    if (buyer.house_channel !== null || buyer.buyer_type === "d2c") {
      return false;
    }

    if (parsed.data.buyer_type && buyer.buyer_type !== parsed.data.buyer_type) {
      return false;
    }

    if (
      parsed.data.area_beat
      && (buyer.area_beat ?? "").toLowerCase() !== parsed.data.area_beat.toLowerCase()
    ) {
      return false;
    }

    if (searchTerm) {
      const haystack = [
        buyer.company_name,
        buyer.city,
        buyer.state,
        buyer.area_beat,
        buyer.contact_person,
        buyer.phone,
      ];

      if (!haystack.some((value) => (value ?? "").toLowerCase().includes(searchTerm))) {
        return false;
      }
    }

    return true;
  });

  const latestOrders = await loadLatestDispatchedOrders(
    supabase,
    filteredBuyers.map((buyer) => buyer.id),
  );

  if (latestOrders.error) {
    return {
      data: null,
      error: toSafeActionError(latestOrders.error, "Could not load the latest B2B orders."),
    };
  }

  const counts = { overdue: 0, due_soon: 0, on_track: 0, never_ordered: 0, total: 0 };
  const buyers: B2bReorderTrackerBuyer[] = [];

  for (const buyer of filteredBuyers) {
    let bucket: B2bReorderBucket;
    let daysSinceLastOrder: number | null = null;
    let daysUntilDue: number | null = null;

    if (!buyer.last_order_date) {
      bucket = "never_ordered";
    } else {
      const dueDate = buyer.next_reorder_due_date
        ?? addCalendarDays(buyer.last_order_date, 30);

      daysSinceLastOrder = diffCalendarDays(buyer.last_order_date, asOfDate);
      daysUntilDue = diffCalendarDays(asOfDate, dueDate);

      if (daysSinceLastOrder > 30 || daysUntilDue < 0) {
        bucket = "overdue";
      } else if (
        (daysSinceLastOrder >= 23 && daysSinceLastOrder <= 30)
        || (daysUntilDue >= 0 && daysUntilDue <= 7)
      ) {
        bucket = "due_soon";
      } else {
        bucket = "on_track";
      }
    }

    counts[bucket] += 1;
    counts.total += 1;

    const latestOrder = latestOrders.data.get(buyer.id) ?? null;

    buyers.push({
      buyer_id: buyer.id,
      company_name: buyer.company_name,
      buyer_type: buyer.buyer_type as B2bReorderBuyerType,
      area_beat: buyer.area_beat,
      city: buyer.city,
      state: buyer.state,
      contact_person: buyer.contact_person,
      phone: buyer.phone,
      base_discount_pct: buyer.base_discount_pct,
      last_order_date: buyer.last_order_date,
      next_reorder_due_date: buyer.next_reorder_due_date,
      days_since_last_order: daysSinceLastOrder,
      days_until_due: daysUntilDue,
      bucket,
      last_order_id: latestOrder?.id ?? null,
      last_order_number: latestOrder?.order_number ?? null,
      last_order_net_amount: latestOrder?.net_amount ?? null,
    });
  }

  const bucketFiltered = parsed.data.bucket
    ? buyers.filter((buyer) => buyer.bucket === parsed.data.bucket)
    : buyers;

  bucketFiltered.sort(compareUrgency);

  const limit = parsed.data.limit ?? 100;
  const offset = parsed.data.offset ?? 0;

  return {
    data: {
      as_of_date: asOfDate,
      counts,
      buyers: bucketFiltered.slice(offset, offset + limit),
    },
    error: null,
  };
}
