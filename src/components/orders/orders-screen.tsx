"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BillListIcon, MagnifierSlashIcon } from "@solar-icons/react/linear";

import { CreateOrderDrawer } from "@/components/orders/create-order-drawer";
import { FefoDispatchDrawer } from "@/components/orders/fefo-dispatch-drawer";
import { OrderDetailDrawer } from "@/components/orders/order-detail-drawer";
import { MastersAccessRestricted } from "@/components/masters/access-restricted";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { TextInput } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { StatusPill } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";
import { formatDateOnly, formatInr, BUYER_TYPE_LABELS } from "@/lib/masters";
import {
  ORDER_CHANNEL_LABELS,
  ORDER_PAGE_SIZE,
  ORDER_STATUS_LABELS,
  ORDER_STATUS_TABS,
  ORDER_STATUS_TONES,
  type OrderStatusTab,
} from "@/lib/orders";
import type { OrderCreateSaved } from "@/components/orders/create-order-drawer";
import type {
  BuyerListItem,
  ProductListItem,
} from "@/modules/masters/types";
import type { OrderListItem } from "@/modules/orders/types";
import type { StorageLocationRow } from "@/types/database";

export interface OrdersScreenProps {
  orders: OrderListItem[];
  products: ProductListItem[];
  buyers: BuyerListItem[];
  locations: StorageLocationRow[];
  canRead: boolean;
  canWrite: boolean;
  initialError: string | null;
  lookupError: string | null;
  initialTab: OrderStatusTab;
  initialSearch: string;
  initialOffset: number;
  hasMore: boolean;
  /** `?create=1` quick action (with optional buyer prefill). */
  initialCreateRequested: boolean;
  initialCreateBuyerId: string;
}

export function OrdersScreen({
  orders,
  products,
  buyers,
  locations,
  canRead,
  canWrite,
  initialError,
  lookupError,
  initialTab,
  initialSearch,
  initialOffset,
  hasMore,
  initialCreateRequested,
  initialCreateBuyerId,
}: OrdersScreenProps) {
  const router = useRouter();
  const pathname = usePathname();

  const [tab, setTab] = useState<OrderStatusTab>(initialTab);
  const [search, setSearch] = useState(initialSearch);
  const [notice, setNotice] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createBuyerPrefill, setCreateBuyerPrefill] = useState(initialCreateBuyerId);
  const prefillHandledRef = useRef(false);
  const [detailOrder, setDetailOrder] = useState<OrderListItem | null>(null);
  const [dispatchOrder, setDispatchOrder] = useState<OrderListItem | null>(null);

  const lastPushedSearchRef = useRef(initialSearch);
  const lastPushedTabRef = useRef<OrderStatusTab>(initialTab);

  useEffect(() => setTab(initialTab), [initialTab]);

  // Open the create drawer once for a reorder-tracker deep link, then strip the
  // prefill params so later "Create Order" clicks start empty.
  useEffect(() => {
    if (!canWrite || !initialCreateRequested || prefillHandledRef.current) {
      return;
    }

    prefillHandledRef.current = true;
    setCreateBuyerPrefill(initialCreateBuyerId);
    setCreateOpen(true);

    const params = new URLSearchParams(window.location.search);
    params.delete("create");
    params.delete("buyerId");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [canWrite, initialCreateRequested, initialCreateBuyerId, pathname, router]);

  useEffect(() => {
    if (!initialCreateRequested) {
      prefillHandledRef.current = false;
    }
  }, [initialCreateRequested]);

  // A server echo of our own pushed tab/search must not clobber active typing.
  useEffect(() => {
    if (
      initialSearch === lastPushedSearchRef.current &&
      initialTab === lastPushedTabRef.current
    ) {
      return;
    }

    setSearch(initialSearch);
    setTab(initialTab);
    lastPushedSearchRef.current = initialSearch;
    lastPushedTabRef.current = initialTab;
  }, [initialSearch, initialTab]);

  function pushParams(nextTab: OrderStatusTab, nextSearch: string): void {
    const params = new URLSearchParams();
    params.set("tab", nextTab);

    const trimmed = nextSearch.trim();

    if (trimmed) {
      params.set("q", trimmed);
    }

    lastPushedSearchRef.current = trimmed;
    lastPushedTabRef.current = nextTab;
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  // Debounced server-backed search; changing it always resets paging.
  useEffect(() => {
    if (search.trim() === initialSearch && tab === initialTab) {
      return;
    }

    const timer = window.setTimeout(() => {
      pushParams(tab, search);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [search, tab, initialSearch, initialTab, pathname, router]);

  function changeTab(next: OrderStatusTab): void {
    setTab(next);
    pushParams(next, search);
  }

  function goToOffset(nextOffset: number): void {
    const params = new URLSearchParams();
    params.set("tab", initialTab);

    if (initialSearch) {
      params.set("q", initialSearch);
    }

    if (nextOffset > 0) {
      params.set("offset", String(nextOffset));
    }

    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  const tabLoading = tab !== initialTab;
  const searchPending = search.trim() !== initialSearch;

  const columns: DataTableColumn<OrderListItem>[] = [
    {
      id: "order",
      header: "Order",
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="tnum w-fit rounded-md border border-hairline bg-canvas px-1.5 py-0.5 text-[11px] font-medium text-ink">
            {row.order_number}
          </span>
          <span className="text-[11px] text-muted">
            {ORDER_CHANNEL_LABELS[row.channel]}
            {row.external_order_id ? ` · ${row.external_order_id}` : ""}
          </span>
        </div>
      ),
    },
    {
      id: "date",
      header: "Order date",
      cell: (row) => (
        <span className="tnum text-[12px] text-muted">{formatDateOnly(row.order_date)}</span>
      ),
    },
    {
      id: "buyer",
      header: "Buyer",
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-[13px] text-ink">{row.buyer_name ?? "—"}</span>
          <span className="text-[11px] text-muted">
            {row.buyer_type ? BUYER_TYPE_LABELS[row.buyer_type] : "—"}
          </span>
        </div>
      ),
    },
    {
      id: "units",
      header: "Billed / free",
      align: "end",
      cell: (row) => (
        <div className="flex flex-col items-end gap-0.5">
          <span className="tnum text-[13px] font-medium text-ink">
            {row.billed_quantity_total} billed
          </span>
          <span className="tnum text-[11px] text-muted">
            +{row.free_quantity_total} free · {row.item_count}{" "}
            {row.item_count === 1 ? "line" : "lines"}
          </span>
        </div>
      ),
    },
    {
      id: "gross",
      header: "Gross",
      align: "end",
      cell: (row) => <span className="text-[12px] text-muted">{formatInr(row.gross_amount)}</span>,
    },
    {
      id: "net",
      header: "Net payable",
      align: "end",
      cell: (row) => (
        <span className="text-[13px] font-medium text-ink">{formatInr(row.net_amount)}</span>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => (
        <StatusPill tone={ORDER_STATUS_TONES[row.status]} label={ORDER_STATUS_LABELS[row.status]} />
      ),
    },
    {
      id: "actions",
      header: "",
      align: "end",
      cell: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDetailOrder(row);
            }}
          >
            View
          </Button>
          {row.status === "pending" ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setDispatchOrder(row);
              }}
            >
              Dispatch
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  function handleCreated(saved: OrderCreateSaved) {
    setNotice(
      `${saved.result.order_number} created for ${saved.buyerName} · ${saved.totalUnits} units.`,
    );
    router.refresh();
  }

  function handleDispatched(orderNumber: string, dispatchedAt: string) {
    setDispatchOrder(null);
    setNotice(
      `${orderNumber} dispatched on ${formatDateOnly(dispatchedAt)}. Batches were deducted FEFO.`,
    );
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Orders & Sales"
        description="Manual order capture with buyer discounts and offers; FEFO dispatch verifies Main Office batches and pack-on-order components before stock moves."
        actions={
          canWrite ? (
            <Button
              leadingIcon={BillListIcon}
              size="sm"
              onClick={() => {
                setNotice(null);
                setCreateBuyerPrefill("");
                setCreateOpen(true);
              }}
            >
              Create Order
            </Button>
          ) : null
        }
      />

      {!canRead ? (
        <MastersAccessRestricted
          title="Orders are restricted"
          description="Only administrators and editors can read orders. Ask an admin for access."
        />
      ) : (
        <>
          {initialError ? (
            <InlineNotice tone="critical" title="Could not load orders">
              {initialError}
            </InlineNotice>
          ) : null}

          {canWrite && lookupError ? (
            <InlineNotice tone="warning" title="Some drawer data could not load">
              {lookupError}
            </InlineNotice>
          ) : null}

          {notice ? <InlineNotice tone="healthy" title={notice} /> : null}

          {tabLoading ? (
            <div
              className="rounded-card border border-hairline bg-surface px-5 py-8 text-center"
              aria-busy="true"
            >
              <div className="mx-auto h-3 w-40 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
              <p className="mt-2 text-[12px] text-muted">Loading order queue…</p>
            </div>
          ) : null}

          {!tabLoading ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <TextInput
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search order no., buyer, customer, AWB"
                  aria-label="Search orders"
                  maxLength={200}
                  className="h-9 min-w-[240px] flex-1"
                />
                {search.trim() || tab !== "all" ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSearch("");
                      setTab("all");
                      pushParams("all", "");
                    }}
                  >
                    Clear filters
                  </Button>
                ) : null}
                {searchPending ? (
                  <span className="text-[11px] text-muted" aria-live="polite">
                    Searching…
                  </span>
                ) : null}
              </div>

              <div
                role="group"
                aria-label="Order status views"
                className="flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full border border-hairline bg-surface p-1"
              >
                {ORDER_STATUS_TABS.map((item) => {
                  const isActive = item.id === tab;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => changeTab(item.id)}
                      className={cx(
                        "whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors",
                        isActive
                          ? "bg-action text-action-ink"
                          : "text-muted hover:bg-elevated hover:text-ink",
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="[&>section>div:first-child]:hidden">
                <DataTable
                  key={`${initialTab}:${initialSearch}:${initialOffset}`}
                  label="Orders"
                  columns={columns}
                  rows={orders}
                  getRowId={(row) => row.id}
                  pageSize={ORDER_PAGE_SIZE}
                  emptyState={
                    initialError && orders.length === 0 ? (
                      <EmptyState
                        icon={MagnifierSlashIcon}
                        title="Could not load orders"
                        description={initialError}
                      />
                    ) : (
                      <EmptyState
                        icon={BillListIcon}
                        title={
                          initialSearch
                            ? "No orders match these filters"
                            : initialTab === "pending"
                              ? "Nothing is waiting to dispatch"
                              : "No orders yet"
                        }
                        description={
                          initialSearch
                            ? "Clear the search or switch to another status tab."
                            : "Create an order to start the dispatch queue."
                        }
                        action={
                          canWrite ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setNotice(null);
                                setCreateBuyerPrefill("");
                                setCreateOpen(true);
                              }}
                            >
                              Create Order
                            </Button>
                          ) : null
                        }
                      />
                    )
                  }
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="tnum text-[11px] text-muted">
                  {orders.length === 0
                    ? "No rows on this page"
                    : `Showing ${initialOffset + 1}–${initialOffset + orders.length}`}
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={initialOffset <= 0}
                    onClick={() => goToOffset(Math.max(0, initialOffset - ORDER_PAGE_SIZE))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!hasMore}
                    onClick={() => goToOffset(initialOffset + ORDER_PAGE_SIZE)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </>
          ) : null}
        </>
      )}

      {canWrite && createOpen ? (
        <CreateOrderDrawer
          open
          initialBuyerId={createBuyerPrefill}
          products={products}
          buyers={buyers}
          locations={locations}
          onClose={() => {
            setCreateOpen(false);
            setCreateBuyerPrefill("");
          }}
          onSaved={handleCreated}
        />
      ) : null}

      {detailOrder ? (
        <OrderDetailDrawer
          open
          orderId={detailOrder.id}
          onClose={() => setDetailOrder(null)}
          onDispatch={
            detailOrder.status === "pending"
              ? () => {
                  setDispatchOrder(detailOrder);
                  setDetailOrder(null);
                }
              : null
          }
        />
      ) : null}

      {dispatchOrder ? (
        <FefoDispatchDrawer
          open
          order={dispatchOrder}
          onClose={() => setDispatchOrder(null)}
          onDispatched={handleDispatched}
        />
      ) : null}
    </div>
  );
}
