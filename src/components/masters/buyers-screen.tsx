"use client";

import { useMemo, useState } from "react";
import { UsersGroupRoundedIcon } from "@solar-icons/react/bold-duotone";
import { AddIcon, MagnifierSlashIcon, MapPointIcon, PenIcon } from "@solar-icons/react/linear";

import { ActiveIndicator, MasterBadge } from "@/components/masters/badges";
import { MastersAccessRestricted } from "@/components/masters/access-restricted";
import { BuyerDrawer } from "@/components/masters/buyer-drawer";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn, type DataTableTab } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineNotice } from "@/components/ui/inline-notice";
import { formatMasterError } from "@/lib/format-master-error";
import { BUYER_TYPE_LABELS } from "@/lib/masters";
import { toggleBuyerActive } from "@/modules/masters/buyers";
import type { BuyerListItem } from "@/modules/masters/types";

function getSearchText(row: BuyerListItem): string {
  return [
    row.company_name,
    BUYER_TYPE_LABELS[row.buyer_type],
    row.gstin,
    String(row.base_discount_pct),
    row.contact_person,
    row.phone,
    row.email,
    row.area_beat,
    row.city,
    row.state,
    row.payment_terms,
    row.linked_location_name,
  ]
    .filter(Boolean)
    .join(" ");
}

function Territory({ row }: { row: BuyerListItem }) {
  const place = [row.city, row.state].filter(Boolean).join(", ");

  return (
    <div className="max-w-[200px]">
      <p className="truncate text-[13px] text-ink">{place || "—"}</p>
      {row.area_beat ? <p className="truncate text-[11px] text-muted">{row.area_beat}</p> : null}
    </div>
  );
}

export interface BuyersScreenProps {
  initialRows: BuyerListItem[];
  initialError: string | null;
  canManage: boolean;
  canRead: boolean;
}

type DrawerState = { mode: "create" } | { mode: "edit"; row: BuyerListItem } | null;

export function BuyersScreen({
  initialRows,
  initialError,
  canManage,
  canRead,
}: BuyersScreenProps) {
  const [rows, setRows] = useState(initialRows);
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [pendingToggleId, setPendingToggleId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const tabs = useMemo<readonly DataTableTab<BuyerListItem>[]>(
    () => [
      { id: "all", label: `All Buyers (${rows.length})` },
      {
        id: "distributor",
        label: `Distributor (${rows.filter((row) => row.buyer_type === "distributor").length})`,
        predicate: (row) => row.buyer_type === "distributor",
      },
      {
        id: "wholesale_retailer",
        label: `Wholesale Retailer (${
          rows.filter((row) => row.buyer_type === "wholesale_retailer").length
        })`,
        predicate: (row) => row.buyer_type === "wholesale_retailer",
      },
      {
        id: "d2c",
        label: `Direct-to-Consumer (D2C) (${rows.filter((row) => row.buyer_type === "d2c").length})`,
        predicate: (row) => row.buyer_type === "d2c",
      },
      {
        id: "salon",
        label: `Salon (${rows.filter((row) => row.buyer_type === "salon").length})`,
        predicate: (row) => row.buyer_type === "salon",
      },
    ],
    [rows],
  );

  const filters = [
    {
      id: "active",
      label: "Active only",
      predicate: (row: BuyerListItem) => row.is_active,
    },
  ];

  if (!canRead) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Buyers"
          description="Distributors, wholesale retailers, salons and D2C customers, with discounts, contacts and distributor consignment locations."
        />
        <MastersAccessRestricted
          title="Buyers are restricted for your role"
          description="Buyer records are available to admins and editors only. Ask an admin if you need access."
        />
      </div>
    );
  }

  const columns: DataTableColumn<BuyerListItem>[] = [
    {
      id: "company",
      header: "Company",
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="block max-w-[240px] truncate text-[13px] font-medium text-ink">
            {row.company_name}
          </span>
          {row.payment_terms ? (
            <span className="text-[11px] text-muted">{row.payment_terms}</span>
          ) : null}
        </div>
      ),
    },
    {
      id: "type",
      header: "Type",
      cell: (row) => (
        <MasterBadge>{BUYER_TYPE_LABELS[row.buyer_type]}</MasterBadge>
      ),
    },
    {
      id: "gstin",
      header: "GSTIN",
      cell: (row) => <span className="tnum text-[13px] text-muted">{row.gstin ?? "—"}</span>,
    },
    {
      id: "discount",
      header: "Base Discount",
      align: "end",
      cell: (row) => <span className="tnum text-[13px] text-ink">{row.base_discount_pct}%</span>,
    },
    {
      id: "contact",
      header: "Contact",
      cell: (row) => {
        const secondary = [row.phone, row.email].filter(Boolean).join(" · ");

        return (
          <div className="max-w-[220px]">
            <p className="truncate text-[13px] text-ink">
              {row.contact_person ?? secondary ?? "—"}
            </p>
            {row.contact_person && secondary ? (
              <p className="tnum truncate text-[11px] text-muted">{secondary}</p>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "territory",
      header: "Territory",
      cell: (row) => <Territory row={row} />,
    },
    {
      id: "consignment",
      header: "Distributor Consignment",
      cell: (row) =>
        row.linked_location_name ? (
          <span className="inline-flex max-w-[200px] items-center gap-1.5 text-[13px] text-ink">
            <MapPointIcon aria-hidden="true" size={14} className="shrink-0 text-muted" />
            <span className="truncate">{row.linked_location_name}</span>
          </span>
        ) : (
          <span className="text-[13px] text-muted">—</span>
        ),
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
            aria-label={`Edit ${row.company_name}`}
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

  function handleSaved(saved: BuyerListItem, mode: "create" | "edit") {
    setRows((current) => {
      const next =
        mode === "create"
          ? [...current, saved]
          : current.map((row) => (row.id === saved.id ? saved : row));

      return next.sort((a, b) =>
        a.company_name.localeCompare(b.company_name, undefined, { sensitivity: "base" }),
      );
    });
    setDrawer(null);
    setError(null);
    setNotice(mode === "create" ? "Buyer created." : "Buyer updated.");
  }

  async function handleToggle(row: BuyerListItem) {
    setPendingToggleId(row.id);
    setNotice(null);
    setActionError(null);

    try {
      const result = await toggleBuyerActive(row.id, !row.is_active);

      if (result.error || !result.data) {
        setActionError(
          formatMasterError(result.error, "Could not change the buyer status. Please try again."),
        );
        return;
      }

      const saved = result.data;
      setRows((current) => current.map((item) => (item.id === saved.id ? saved : item)));
      setNotice(saved.is_active ? "Buyer activated." : "Buyer deactivated.");
    } catch (cause) {
      setActionError(
        formatMasterError(cause, "Could not change the buyer status. Please try again."),
      );
    } finally {
      setPendingToggleId(null);
    }
  }

  const emptyState =
    rows.length === 0 ? (
      <EmptyState
        icon={UsersGroupRoundedIcon}
        title="No buyers yet"
        description="Add a distributor, wholesale retailer, salon or D2C buyer to start capturing orders."
        action={
          canManage ? (
            <Button leadingIcon={AddIcon} onClick={openCreate}>
              Add Buyer
            </Button>
          ) : undefined
        }
      />
    ) : (
      <EmptyState
        icon={MagnifierSlashIcon}
        title="No buyers match"
        description="Try another segment, clear the search, or include inactive buyers."
      />
    );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Buyers"
        description="Distributors, wholesale retailers, salons and D2C customers, with discounts, contacts and distributor consignment locations."
        actions={
          canManage ? (
            <Button leadingIcon={AddIcon} onClick={openCreate}>
              Add Buyer
            </Button>
          ) : null
        }
      />

      {error ? (
        <InlineNotice tone="critical" title="Could not load buyers">
          {error}
        </InlineNotice>
      ) : null}

      {notice ? <InlineNotice tone="healthy" title={notice} /> : null}

      {actionError ? (
        <InlineNotice tone="critical" title="Could not update the buyer">
          {actionError}
        </InlineNotice>
      ) : null}

      <DataTable
        label="Buyers"
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        getSearchText={getSearchText}
        searchPlaceholder="Search by company, GSTIN, contact or city"
        tabs={tabs}
        defaultTabId="all"
        tabVariant="segmented"
        filters={filters}
        emptyState={emptyState}
      />

      {drawer ? (
        <BuyerDrawer
          key={drawer.mode === "edit" ? drawer.row.id : "new"}
          open
          buyerId={drawer.mode === "edit" ? drawer.row.id : null}
          onClose={() => setDrawer(null)}
          onSaved={handleSaved}
        />
      ) : null}
    </div>
  );
}
