"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ClipboardListIcon } from "@solar-icons/react/bold-duotone";
import {
  AddIcon,
  BoxMinimalisticIcon,
  ClipboardAddIcon,
  MagnifierSlashIcon,
  PenIcon,
} from "@solar-icons/react/linear";

import { GrnHistoryPanel } from "@/components/buying/grn-history-panel";
import { LogGrnDrawer } from "@/components/buying/log-grn-drawer";
import { MastersAccessRestricted } from "@/components/masters/access-restricted";
import { MasterBadge } from "@/components/masters/badges";
import {
  PurchaseOrderDrawer,
  type PurchaseOrderPrefill,
} from "@/components/buying/purchase-order-drawer";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { TextInput } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { StatusPill } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";
import { formatDateOnly, formatInr } from "@/lib/masters";
import {
  PO_PAGE_LIMIT,
  PO_STATUS_LABELS,
  PO_STATUS_TABS,
  PO_STATUS_TONES,
  PO_TYPE_LABELS,
} from "@/lib/procurement";
import type {
  GrnListItem,
  PurchaseOrderDetail,
  PurchaseOrderListItem,
  ReorderQueueItem,
  SubmitGrnResult,
} from "@/modules/procurement/types";
import type {
  PackagingMaterialListItem,
  ProductListItem,
  SupplierListItem,
} from "@/modules/masters/types";
import type { PoStatus, PoType, StorageLocationRow } from "@/types/database";

type BuyingView = "reorder" | "orders" | "grns";

type DrawerState =
  | { mode: "create"; prefill: PurchaseOrderPrefill | null }
  | { mode: "detail"; poId: string; startEditing?: boolean }
  | null;

function reorderSearchText(row: ReorderQueueItem): string {
  return [
    row.code,
    row.name,
    row.default_supplier_name,
    row.location_name,
    String(row.available_qty),
  ]
    .filter(Boolean)
    .join(" ");
}

function buildPoQuery(search: string, status: PoStatus | ""): string {
  const params = new URLSearchParams();
  const trimmed = search.trim();

  if (trimmed) {
    params.set("q", trimmed);
  }

  if (status) {
    params.set("status", status);
  }

  return params.toString();
}

export interface BuyingScreenProps {
  reorderQueue: ReorderQueueItem[];
  purchaseOrders: PurchaseOrderListItem[];
  grns: GrnListItem[];
  manufacturers: SupplierListItem[];
  products: ProductListItem[];
  packagingMaterials: PackagingMaterialListItem[];
  locations: StorageLocationRow[];
  canManage: boolean;
  canRead: boolean;
  initialError: string | null;
  /** Applied server-side filters so older POs are reachable. */
  initialPoSearch: string;
  initialPoStatus: PoStatus | "";
  /** Applied server-side GRN filters/offset. */
  initialGrnSearch: string;
  initialGrnType: PoType | "";
  initialGrnOffset: number;
  grnHasMore: boolean;
  grnOffsetCapped: boolean;
  grnAtCap: boolean;
  initialView: BuyingView;
}

export function BuyingScreen({
  reorderQueue,
  purchaseOrders,
  grns,
  manufacturers,
  products,
  packagingMaterials,
  locations,
  canManage,
  canRead,
  initialError,
  initialPoSearch,
  initialPoStatus,
  initialGrnSearch,
  initialGrnType,
  initialGrnOffset,
  grnHasMore,
  grnOffsetCapped,
  grnAtCap,
  initialView,
}: BuyingScreenProps) {
  const router = useRouter();
  const pathname = usePathname();

  const [view, setView] = useState<BuyingView>(initialView);
  const [queue, setQueue] = useState(reorderQueue);
  const [orders, setOrders] = useState(purchaseOrders);
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [grnDrawer, setGrnDrawer] = useState<{ poId: string | null } | null>(null);
  const [poSearch, setPoSearch] = useState(initialPoSearch);
  const [poStatus, setPoStatus] = useState<PoStatus | "">(initialPoStatus);

  // Track what this client last pushed so server echoes never clobber typing.
  const lastPushedPoSearchRef = useRef(initialPoSearch);
  const lastPushedPoStatusRef = useRef<PoStatus | "">(initialPoStatus);

  useEffect(() => setView(initialView), [initialView]);

  function changeView(next: BuyingView): void {
    setView(next);
    const params = new URLSearchParams(window.location.search);

    if (next === "reorder") {
      params.delete("view");
    } else {
      params.set("view", next);
    }

    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  // Server-load errors follow the latest props, so a failed search replaces the
  // empty-table message and a successful retry clears the banner.
  useEffect(() => setError(initialError), [initialError]);

  // `router.refresh()` after a PO write brings fresh server props; mirror them
  // so incoming quantities and the PO list stay in sync without a reload.
  useEffect(() => setQueue(reorderQueue), [reorderQueue]);
  useEffect(() => setOrders(purchaseOrders), [purchaseOrders]);

  // Browser back/forward (or an external navigation) updates the server
  // filters. A server echo of our own pushed query must not reset active typing.
  useEffect(() => {
    if (
      initialPoSearch === lastPushedPoSearchRef.current &&
      initialPoStatus === lastPushedPoStatusRef.current
    ) {
      return;
    }

    setPoSearch(initialPoSearch);
    setPoStatus(initialPoStatus);
    lastPushedPoSearchRef.current = initialPoSearch;
    lastPushedPoStatusRef.current = initialPoStatus;
  }, [initialPoSearch, initialPoStatus]);

  // Debounced URL sync: search and status filter the backend list. Only the PO
  // params are replaced; the GRN filters (`gq`/`gtype`/`goffset`) are preserved.
  useEffect(() => {
    const next = buildPoQuery(poSearch, poStatus);
    const applied = buildPoQuery(initialPoSearch, initialPoStatus);

    if (next === applied) {
      return;
    }

    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      params.delete("q");
      params.delete("status");
      const nextSearch = poSearch.trim();

      if (nextSearch) {
        params.set("q", nextSearch);
      }

      if (poStatus) {
        params.set("status", poStatus);
      }

      lastPushedPoSearchRef.current = nextSearch;
      lastPushedPoStatusRef.current = poStatus;
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    }, 350);

    return () => window.clearTimeout(timer);
  }, [poSearch, poStatus, initialPoSearch, initialPoStatus, pathname, router]);

  const ordersTruncated = orders.length >= PO_PAGE_LIMIT;
  const hasPoFilters = Boolean(poSearch.trim() || poStatus);
  const grnViewLoading = view === "grns" && initialView !== "grns";

  const reorderColumns: DataTableColumn<ReorderQueueItem>[] = [
    {
      id: "item",
      header: "Item",
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="tnum w-fit rounded-md border border-hairline bg-canvas px-1.5 py-0.5 text-[11px] font-medium text-ink">
            {row.code}
          </span>
          <span className="block max-w-[220px] truncate text-[13px] text-ink">{row.name}</span>
        </div>
      ),
    },
    {
      id: "available",
      header: "Available",
      align: "end",
      cell: (row) => (
        <span className="tnum text-[13px] font-medium text-ink">{row.available_qty}</span>
      ),
    },
    {
      id: "incoming",
      header: "Incoming PO",
      align: "end",
      cell: (row) => <span className="tnum text-[13px] text-muted">{row.incoming_po_qty}</span>,
    },
    {
      id: "reorder",
      header: "Reorder Point",
      align: "end",
      cell: (row) => <span className="tnum text-[13px] text-muted">{row.reorder_point}</span>,
    },
    {
      id: "shortfall",
      header: "Shortfall",
      align: "end",
      cell: (row) => (
        <span className="tnum text-[13px] font-semibold text-status-critical">
          {row.suggested_order_qty}
        </span>
      ),
    },
    {
      id: "manufacturer",
      header: "Default Manufacturer",
      cell: (row) => (
        <span className="block max-w-[200px] truncate text-[13px] text-muted">
          {row.default_supplier_name ?? "—"}
        </span>
      ),
    },
  ];

  if (canManage) {
    reorderColumns.push({
      id: "actions",
      header: "",
      align: "end",
      cell: (row) => {
        const disabled = !row.default_supplier_id;

        return (
          <button
            type="button"
            onClick={() => {
              if (!row.default_supplier_id) {
                return;
              }

              setNotice(null);
              setDrawer({
                mode: "create",
                prefill: {
                  supplierId: row.default_supplier_id,
                  productId: row.item_id,
                  quantity: Math.max(1, row.suggested_order_qty),
                },
              });
            }}
            disabled={disabled}
            title={
              disabled
                ? "Set a default manufacturer on this product first"
                : `Generate a purchase order for ${row.name}`
            }
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-canvas hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
          >
            <AddIcon aria-hidden="true" size={14} />
            Generate PO
          </button>
        );
      },
    });
  }

  const poColumns: DataTableColumn<PurchaseOrderListItem>[] = [
    {
      id: "po",
      header: "PO Number",
      cell: (row) => (
        <span className="tnum rounded-md border border-hairline bg-canvas px-1.5 py-0.5 text-[11px] font-medium text-ink">
          {row.po_number}
        </span>
      ),
    },
    {
      id: "type",
      header: "Type",
      cell: (row) => <MasterBadge>{PO_TYPE_LABELS[row.po_type]}</MasterBadge>,
    },
    {
      id: "supplier",
      header: "Supplier",
      cell: (row) => (
        <div className="max-w-[200px]">
          <p className="truncate text-[13px] text-ink">{row.supplier_name ?? "—"}</p>
          <p className="truncate text-[11px] text-muted">
            {row.delivery_location_name ?? "Delivery location"}
          </p>
        </div>
      ),
    },
    {
      id: "dates",
      header: "Dates",
      cell: (row) => (
        <div className="tnum text-[12px] leading-5">
          <p className="text-ink">{formatDateOnly(row.order_date)}</p>
          <p className="text-muted">
            {row.expected_delivery_date
              ? `Due ${formatDateOnly(row.expected_delivery_date)}`
              : "No due date"}
          </p>
        </div>
      ),
    },
    {
      id: "items",
      header: "Items",
      align: "end",
      cell: (row) => (
        <span className="tnum text-[13px] text-muted">
          {row.item_count} · {row.ordered_qty_total} qty
        </span>
      ),
    },
    {
      id: "total",
      header: "Total",
      align: "end",
      cell: (row) => (
        <span className="tnum text-[13px] font-medium text-ink">
          {formatInr(row.total_amount)}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => (
        <StatusPill
          tone={PO_STATUS_TONES[row.status as PoStatus]}
          label={PO_STATUS_LABELS[row.status as PoStatus]}
        />
      ),
    },
  ];

  if (canRead) {
    poColumns.push({
      id: "actions",
      header: "",
      align: "end",
      cell: (row) => (
        <div className="flex items-center justify-end gap-1">
          {row.status === "sent" || row.status === "partially_received" ? (
            <button
              type="button"
              onClick={() => {
                setNotice(null);
                setGrnDrawer({ poId: row.id });
              }}
              className="rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-canvas hover:text-ink"
            >
              Receive
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setNotice(null);
              setDrawer({ mode: "detail", poId: row.id });
            }}
            className="rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-canvas hover:text-ink"
          >
            View
          </button>
          {canManage && row.status === "draft" ? (
            <button
              type="button"
              onClick={() => {
                setNotice(null);
                setDrawer({ mode: "detail", poId: row.id, startEditing: true });
              }}
              aria-label={`Edit draft ${row.po_number}`}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-canvas hover:text-ink"
            >
              <PenIcon aria-hidden="true" size={14} />
              Edit
            </button>
          ) : null}
        </div>
      ),
    });
  }

  function handleSaved(saved: PurchaseOrderDetail) {
    setOrders((current) =>
      current.some((row) => row.id === saved.id)
        ? current.map((row) => (row.id === saved.id ? saved : row))
        : [saved, ...current],
    );
  }

  function handleChanged(saved: PurchaseOrderDetail) {
    setOrders((current) => current.map((row) => (row.id === saved.id ? saved : row)));
  }

  function handleDeleted(id: string) {
    setOrders((current) => current.filter((row) => row.id !== id));
    setNotice("Draft purchase order deleted.");
  }

  if (!canRead) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Buying & POs"
          description="Reorder queue, purchase orders and Gate 1 approval for finished-goods procurement."
        />
        <MastersAccessRestricted
          title="Buying is restricted for your role"
          description="Purchase orders and the reorder queue are available to admins and editors only."
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Buying & POs"
        description="Reorder pressure, finished-goods purchase orders and the manual admin approval gate before release."
        actions={
          <>
            {canRead ? (
              <Button
                variant="secondary"
                leadingIcon={ClipboardAddIcon}
                onClick={() => {
                  setNotice(null);
                  setGrnDrawer({ poId: null });
                }}
              >
                Log GRN
              </Button>
            ) : null}
            {canManage ? (
              <Button
                leadingIcon={AddIcon}
                onClick={() => {
                  setNotice(null);
                  setDrawer({ mode: "create", prefill: null });
                }}
              >
                Create PO
              </Button>
            ) : null}
          </>
        }
      />

      <div
        role="group"
        aria-label="Buying sections"
        className="flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full border border-hairline bg-surface p-1"
      >
        {[
          { id: "reorder" as const, label: `Reorder Queue (${queue.length})` },
          {
            id: "orders" as const,
            label: ordersTruncated
              ? `Purchase Orders (${PO_PAGE_LIMIT}+)`
              : `Purchase Orders (${orders.length})`,
          },
          {
            id: "grns" as const,
            label:
              view === "grns" || grns.length > 0
                ? `GRN History (${grns.length}${grnHasMore ? "+" : ""})`
                : "GRN History",
          },
        ].map((tab) => {
          const isActive = view === tab.id;

          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => changeView(tab.id)}
              className={cx(
                "whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors",
                isActive
                  ? "bg-action text-action-ink"
                  : "text-muted hover:bg-elevated hover:text-ink",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {error ? (
        <InlineNotice tone="critical" title="Could not load buying data">
          {error}
        </InlineNotice>
      ) : null}

      {notice ? <InlineNotice tone="healthy" title={notice} /> : null}

      {view === "reorder" ? (
        <DataTable
          label="Reorder queue"
          columns={reorderColumns}
          rows={queue}
          getRowId={(row) => `${row.item_type}-${row.item_id}`}
          getSearchText={reorderSearchText}
          searchPlaceholder="Search product, SKU or manufacturer"
          emptyState={
            error && queue.length === 0 ? (
              <EmptyState
                icon={MagnifierSlashIcon}
                title="Could not load the reorder queue"
                description={error}
                action={
                  <Button variant="secondary" size="sm" onClick={() => router.refresh()}>
                    Try again
                  </Button>
                }
              />
            ) : queue.length === 0 ? (
              <EmptyState
                icon={BoxMinimalisticIcon}
                title="No products at reorder point"
                description="Main Office availability plus incoming released POs is above every configured reorder point."
              />
            ) : (
              <EmptyState
                icon={MagnifierSlashIcon}
                title="No items match"
                description="Try a different product, SKU or manufacturer."
              />
            )
          }
        />
      ) : view === "orders" ? (
        <div className="space-y-3">
          <section
            aria-label="Purchase order filters"
            className="space-y-2 rounded-card border border-hairline bg-surface px-4 py-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <TextInput
                value={poSearch}
                onChange={(event) => setPoSearch(event.target.value)}
                placeholder="Search PO number, supplier or notes"
                aria-label="Search purchase orders"
                maxLength={200}
                className="h-9 min-w-[220px] flex-1"
              />
              {hasPoFilters ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setPoSearch("");
                    setPoStatus("");
                  }}
                >
                  Clear filters
                </Button>
              ) : null}
            </div>

            <div
              role="group"
              aria-label="Purchase order status"
              className="flex w-fit max-w-full flex-wrap items-center gap-1.5 rounded-full border border-hairline bg-canvas p-1"
            >
              <button
                type="button"
                aria-pressed={poStatus === ""}
                onClick={() => setPoStatus("")}
                className={cx(
                  "whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                  poStatus === ""
                    ? "bg-elevated text-ink shadow-sm"
                    : "text-muted hover:text-ink",
                )}
              >
                All
              </button>
              {PO_STATUS_TABS.map((tab) => {
                const isActive = poStatus === tab.id;

                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setPoStatus(tab.id)}
                    className={cx(
                      "whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                      isActive
                        ? "bg-elevated text-ink shadow-sm"
                        : "text-muted hover:text-ink",
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <p className="text-[11px] leading-5 text-muted">
              Search and status filter the server list, so orders older than the newest{" "}
              {PO_PAGE_LIMIT} remain reachable.
            </p>
          </section>

          {ordersTruncated ? (
            <InlineNotice tone="warning" title={`Showing the newest ${PO_PAGE_LIMIT} matches`}>
              Narrow the search or pick a status to reach older purchase orders.
            </InlineNotice>
          ) : null}

          {/* Filters are server-backed above, so DataTable's empty internal
              toolbar strip is hidden while its table/pagination stay in use. */}
          <div className="[&>section>div:first-child]:hidden">
            <DataTable
              key={`${initialPoStatus}:${initialPoSearch}`}
              label="Purchase orders"
              columns={poColumns}
              rows={orders}
              getRowId={(row) => row.id}
              emptyState={
                error && orders.length === 0 ? (
                  <EmptyState
                    icon={MagnifierSlashIcon}
                    title="Could not load purchase orders"
                    description={error}
                    action={
                      <Button variant="secondary" size="sm" onClick={() => router.refresh()}>
                        Try again
                      </Button>
                    }
                  />
                ) : hasPoFilters ? (
                  <EmptyState
                    icon={MagnifierSlashIcon}
                    title="No purchase orders match these filters"
                    description="Try another PO number, note or status."
                    action={
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setPoSearch("");
                          setPoStatus("");
                        }}
                      >
                        Clear filters
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState
                    icon={ClipboardListIcon}
                    title="No purchase orders yet"
                    description="Create a finished-goods PO from the reorder queue or with the Create PO button."
                    action={
                      canManage ? (
                        <Button
                          leadingIcon={AddIcon}
                          onClick={() => setDrawer({ mode: "create", prefill: null })}
                        >
                          Create PO
                        </Button>
                      ) : undefined
                    }
                  />
                )
              }
            />
          </div>
        </div>
      ) : grnViewLoading ? (
        <div
          className="rounded-card border border-hairline bg-surface px-5 py-8 text-center"
          aria-busy="true"
        >
          <div className="mx-auto h-3 w-40 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
          <p className="mt-2 text-[12px] text-muted">Loading GRN history…</p>
        </div>
      ) : (
        <GrnHistoryPanel
          grns={grns}
          initialSearch={initialGrnSearch}
          initialType={initialGrnType}
          initialOffset={initialGrnOffset}
          hasMore={grnHasMore}
          offsetCapped={grnOffsetCapped}
          atCap={grnAtCap}
          canReceive={canRead}
          error={error}
          onLogGrn={() => setGrnDrawer({ poId: null })}
        />
      )}

      {drawer ? (
        <PurchaseOrderDrawer
          key={drawer.mode === "detail" ? `po-${drawer.poId}-${drawer.startEditing ? "edit" : "view"}` : "new-po"}
          open
          poId={drawer.mode === "detail" ? drawer.poId : null}
          startEditing={drawer.mode === "detail" ? drawer.startEditing : false}
          prefill={drawer.mode === "create" ? drawer.prefill : null}
          manufacturers={manufacturers}
          products={products}
          packagingMaterials={packagingMaterials}
          locations={locations}
          canManage={canManage}
          onClose={() => setDrawer(null)}
          onSaved={handleSaved}
          onChanged={handleChanged}
          onDeleted={handleDeleted}
          onReceive={
            canRead
              ? (poId) => {
                  setDrawer(null);
                  setNotice(null);
                  setGrnDrawer({ poId });
                }
              : undefined
          }
        />
      ) : null}

      {grnDrawer ? (
        <LogGrnDrawer
          key={`grn-${grnDrawer.poId ?? "new"}`}
          open
          initialPoId={grnDrawer.poId}
          onClose={() => setGrnDrawer(null)}
          onSubmitted={(result) => {
            setNotice(
              `GRN ${result.grn_number} posted · PO is now ${
                PO_STATUS_LABELS[result.po_status]
              }.`,
            );
          }}
        />
      ) : null}
    </div>
  );
}
