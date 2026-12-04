"use client";

import { useMemo, useState } from "react";
import { TicketIcon } from "@solar-icons/react/bold-duotone";
import { AddIcon, MagnifierSlashIcon, PenIcon } from "@solar-icons/react/linear";

import { ActiveIndicator, MasterBadge } from "@/components/masters/badges";
import { MastersAccessRestricted } from "@/components/masters/access-restricted";
import { OfferDrawer } from "@/components/masters/offer-drawer";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn, type DataTableTab } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineNotice } from "@/components/ui/inline-notice";
import { formatMasterError } from "@/lib/format-master-error";
import {
  BUYER_TYPE_LABELS,
  formatDateOnly,
  OFFER_TYPE_LABELS,
} from "@/lib/masters";
import { toggleOfferActive } from "@/modules/masters/offers";
import type { OfferListItem, ProductListItem } from "@/modules/masters/types";

function getSearchText(row: OfferListItem): string {
  return [
    row.title,
    OFFER_TYPE_LABELS[row.offer_type],
    row.applicable_product_name,
    row.applicable_product_sku,
    row.applicable_buyer_type ? BUYER_TYPE_LABELS[row.applicable_buyer_type] : "All buyer types",
    row.valid_from,
    row.valid_to,
  ]
    .filter(Boolean)
    .join(" ");
}

function Applicability({ row }: { row: OfferListItem }) {
  const product = row.applicable_product_name
    ? row.applicable_product_sku
      ? `${row.applicable_product_sku} · ${row.applicable_product_name}`
      : row.applicable_product_name
    : "All products";
  const buyer = row.applicable_buyer_type
    ? BUYER_TYPE_LABELS[row.applicable_buyer_type]
    : "All buyer types";

  return (
    <div className="max-w-[220px]">
      <p className="truncate text-[13px] text-ink">{product}</p>
      <p className="truncate text-[11px] text-muted">{buyer}</p>
    </div>
  );
}

function Validity({ row }: { row: OfferListItem }) {
  if (!row.valid_from && !row.valid_to) {
    return <span className="text-[13px] text-muted">Always on</span>;
  }

  return (
    <div className="tnum text-[12px] leading-5">
      <p className="text-ink">{formatDateOnly(row.valid_from)}</p>
      <p className="text-muted">to {formatDateOnly(row.valid_to)}</p>
    </div>
  );
}

export interface OffersScreenProps {
  initialRows: OfferListItem[];
  initialError: string | null;
  products: ProductListItem[];
  productError: string | null;
  canManage: boolean;
  canRead: boolean;
}

type DrawerState = { mode: "create" } | { mode: "edit"; row: OfferListItem } | null;

export function OffersScreen({
  initialRows,
  initialError,
  products,
  productError,
  canManage,
  canRead,
}: OffersScreenProps) {
  const [rows, setRows] = useState(initialRows);
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [pendingToggleId, setPendingToggleId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const tabs = useMemo<readonly DataTableTab<OfferListItem>[]>(
    () => [
      { id: "all", label: `All Offers (${rows.length})` },
      {
        id: "buy_x_get_y",
        label: `Buy X Get Y (${rows.filter((row) => row.offer_type === "buy_x_get_y").length})`,
        predicate: (row) => row.offer_type === "buy_x_get_y",
      },
      {
        id: "extra_discount",
        label: `Extra Discount (${
          rows.filter((row) => row.offer_type === "extra_discount").length
        })`,
        predicate: (row) => row.offer_type === "extra_discount",
      },
    ],
    [rows],
  );

  const filters = [
    {
      id: "active",
      label: "Active only",
      predicate: (row: OfferListItem) => row.is_active,
    },
  ];

  if (!canRead) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Offers"
          description="Promotional offers that reduce pricing at order time, with a live preview of free units, effective discount and net payable."
        />
        <MastersAccessRestricted
          title="Offers are restricted for your role"
          description="Offer records are available to admins and editors only. Ask an admin if you need access."
        />
      </div>
    );
  }

  const columns: DataTableColumn<OfferListItem>[] = [
    {
      id: "title",
      header: "Offer",
      cell: (row) => (
        <div className="max-w-[220px]">
          <p className="truncate text-[13px] font-medium text-ink">{row.title}</p>
          {row.applicable_product_name ? (
            <p className="truncate text-[11px] text-muted">{row.applicable_product_name}</p>
          ) : null}
        </div>
      ),
    },
    {
      id: "type",
      header: "Type",
      cell: (row) => <MasterBadge>{OFFER_TYPE_LABELS[row.offer_type]}</MasterBadge>,
    },
    {
      id: "applies",
      header: "Applies To",
      cell: (row) => <Applicability row={row} />,
    },
    {
      id: "buy",
      header: "Buy Qty",
      align: "end",
      cell: (row) => (
        <span className="tnum text-[13px] text-ink">
          {row.offer_type === "buy_x_get_y" ? (row.buy_quantity ?? "—") : "—"}
        </span>
      ),
    },
    {
      id: "free",
      header: "Free Qty",
      align: "end",
      cell: (row) => (
        <span className="tnum text-[13px] text-ink">
          {row.offer_type === "buy_x_get_y" ? row.get_free_quantity : "—"}
        </span>
      ),
    },
    {
      id: "discount",
      header: "Extra Discount",
      align: "end",
      cell: (row) => (
        <span className="tnum text-[13px] text-ink">
          {row.offer_type === "extra_discount" ? `${row.extra_discount_pct}%` : "—"}
        </span>
      ),
    },
    {
      id: "validity",
      header: "Validity",
      cell: (row) => <Validity row={row} />,
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => <ActiveIndicator active={row.is_active} />,
    },
  ];

  if (canManage) {
    columns.push({
      id: "actions",
      header: "",
      align: "end",
      cell: (row) => (
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => {
              setNotice(null);
              setActionError(null);
              setDrawer({ mode: "edit", row });
            }}
            aria-label={`Edit ${row.title}`}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-canvas hover:text-ink"
          >
            <PenIcon aria-hidden="true" size={14} />
            Edit
          </button>
          <button
            type="button"
            onClick={() => handleToggle(row)}
            disabled={pendingToggleId === row.id}
            className="rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-canvas hover:text-ink disabled:opacity-50"
          >
            {pendingToggleId === row.id ? "Saving…" : row.is_active ? "Deactivate" : "Activate"}
          </button>
        </div>
      ),
    });
  }

  function openCreate() {
    setNotice(null);
    setActionError(null);
    setDrawer({ mode: "create" });
  }

  function handleSaved(saved: OfferListItem, mode: "create" | "edit") {
    setRows((current) =>
      mode === "create"
        ? [saved, ...current]
        : current.map((row) => (row.id === saved.id ? saved : row)),
    );
    setDrawer(null);
    setError(null);
    setNotice(mode === "create" ? "Offer created." : "Offer updated.");
  }

  async function handleToggle(row: OfferListItem) {
    setPendingToggleId(row.id);
    setNotice(null);
    setActionError(null);

    try {
      const result = await toggleOfferActive(row.id, !row.is_active);

      if (result.error || !result.data) {
        setActionError(
          formatMasterError(result.error, "Could not change the offer status. Please try again."),
        );
        return;
      }

      const saved = result.data;
      setRows((current) => current.map((item) => (item.id === saved.id ? saved : item)));
      setNotice(saved.is_active ? "Offer activated." : "Offer deactivated.");
    } catch (cause) {
      setActionError(
        formatMasterError(cause, "Could not change the offer status. Please try again."),
      );
    } finally {
      setPendingToggleId(null);
    }
  }

  const emptyState =
    rows.length === 0 ? (
      <EmptyState
        icon={TicketIcon}
        title="No offers yet"
        description="Create a buy-x-get-y promotion or an extra discount to use at order time."
        action={
          canManage ? (
            <Button leadingIcon={AddIcon} onClick={openCreate}>
              Add Offer
            </Button>
          ) : undefined
        }
      />
    ) : (
      <EmptyState
        icon={MagnifierSlashIcon}
        title="No offers match"
        description="Try another offer type, clear the search, or include inactive offers."
      />
    );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Offers"
        description="Promotional offers that reduce pricing at order time, with a live preview of free units, effective discount and net payable."
        actions={
          canManage ? (
            <Button leadingIcon={AddIcon} onClick={openCreate}>
              Add Offer
            </Button>
          ) : null
        }
      />

      {error ? (
        <InlineNotice tone="critical" title="Could not load offers">
          {error}
        </InlineNotice>
      ) : null}

      {notice ? <InlineNotice tone="healthy" title={notice} /> : null}

      {actionError ? (
        <InlineNotice tone="critical" title="Could not update the offer">
          {actionError}
        </InlineNotice>
      ) : null}

      {productError ? (
        <InlineNotice tone="warning" title="Product list unavailable">
          {productError} The offer table still renders; the product filter may be incomplete.
        </InlineNotice>
      ) : null}

      <DataTable
        label="Offers"
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        getSearchText={getSearchText}
        searchPlaceholder="Search by offer title or product"
        tabs={tabs}
        defaultTabId="all"
        tabVariant="segmented"
        filters={filters}
        emptyState={emptyState}
      />

      {drawer ? (
        <OfferDrawer
          key={drawer.mode === "edit" ? drawer.row.id : "new"}
          open
          offer={drawer.mode === "edit" ? drawer.row : null}
          products={products}
          productsError={productError}
          onClose={() => setDrawer(null)}
          onSaved={handleSaved}
        />
      ) : null}
    </div>
  );
}
