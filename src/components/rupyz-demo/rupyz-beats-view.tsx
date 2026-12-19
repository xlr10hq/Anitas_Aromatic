"use client";

import { useState } from "react";
import {
  AddCircleIcon,
  CheckCircleIcon,
  DownloadIcon,
  MagnifierIcon,
  RouteIcon,
  UploadSquareIcon,
} from "@solar-icons/react/linear";

import { Button } from "@/components/ui/button";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import {
  FormField,
  SelectInput,
  TextInput,
} from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";
import { formatDateOnly, formatInr } from "@/lib/masters";
import type {
  CreateDemoBeatPayload,
  DemoBeat,
  RupyzDemoState,
} from "@/lib/rupyz-demo";

type BeatSubTab = "list" | "plan" | "bulk" | "plan_bulk";

const BEAT_SUB_TABS: readonly { id: BeatSubTab; label: string }[] = [
  { id: "list", label: "Beat List" },
  { id: "plan", label: "Beat Plan" },
  { id: "bulk", label: "Beat Bulk Upload" },
  { id: "plan_bulk", label: "Beat Plan Bulk Upload" },
];

const DAYS_OF_WEEK = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export interface RupyzBeatPlanImportRow {
  beatId: string;
  day: string;
  repId: string;
}

export interface RupyzBeatsViewProps {
  state: RupyzDemoState;
  onCreateBeat: (payload: CreateDemoBeatPayload) => void;
  onAssignBeatPlanDay: (beatId: string, day: string, repId: string) => void;
  onImportBeats: (rows: CreateDemoBeatPayload[]) => void;
  onImportBeatPlans: (rows: RupyzBeatPlanImportRow[]) => void;
}

interface CreateBeatDrawerProps {
  state: RupyzDemoState;
  onClose: () => void;
  onCreateBeat: (payload: CreateDemoBeatPayload) => void;
  onCreated: (name: string) => void;
}

function CreateBeatDrawer({
  state,
  onClose,
  onCreateBeat,
  onCreated,
}: CreateBeatDrawerProps) {
  const [name, setName] = useState("");
  const [beatCode, setBeatCode] = useState("");
  const [area, setArea] = useState("");
  const [city, setCity] = useState("Mumbai");
  const [territory, setTerritory] = useState(state.salesReps[0]?.territory ?? "");
  const [dayOfWeek, setDayOfWeek] = useState<string>("Friday");
  const [repId, setRepId] = useState(state.salesReps[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(): void {
    if (!name.trim() || !area.trim() || !city.trim() || !repId) {
      setError("Enter beat name, area, city and assigned rep.");
      return;
    }

    onCreateBeat({
      name: name.trim(),
      beat_code: beatCode.trim() || null,
      area: area.trim(),
      city: city.trim(),
      territory: territory.trim(),
      day_of_week: dayOfWeek,
      rep_id: repId,
    });
    onCreated(name.trim());
    onClose();
  }

  return (
    <SlideOverDrawer
      open
      onClose={onClose}
      eyebrow="Rupyz Beat"
      title="Create Beat"
      description="Create a territory beat and assign its field rep and plan day."
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button leadingIcon={AddCircleIcon} onClick={handleSubmit}>
            Create Beat
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label="Beat Name" htmlFor="rupyz-beat-name" required>
          <TextInput
            id="rupyz-beat-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Beat E — Navi Mumbai"
          />
        </FormField>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Beat Code" htmlFor="rupyz-beat-code" hint="Leave blank to auto-generate">
            <TextInput
              id="rupyz-beat-code"
              value={beatCode}
              onChange={(event) => setBeatCode(event.target.value.toUpperCase())}
              placeholder="BT-055"
            />
          </FormField>
          <FormField label="Area" htmlFor="rupyz-beat-area" required>
            <TextInput
              id="rupyz-beat-area"
              value={area}
              onChange={(event) => setArea(event.target.value)}
              placeholder="Vashi & Nerul"
            />
          </FormField>
          <FormField label="City" htmlFor="rupyz-beat-city" required>
            <TextInput
              id="rupyz-beat-city"
              value={city}
              onChange={(event) => setCity(event.target.value)}
            />
          </FormField>
          <FormField label="Territory" htmlFor="rupyz-beat-territory">
            <TextInput
              id="rupyz-beat-territory"
              value={territory}
              onChange={(event) => setTerritory(event.target.value)}
            />
          </FormField>
          <FormField label="Day of Week" htmlFor="rupyz-beat-day">
            <SelectInput
              id="rupyz-beat-day"
              value={dayOfWeek}
              onChange={(event) => setDayOfWeek(event.target.value)}
            >
              {DAYS_OF_WEEK.map((day) => (
                <option key={day} value={day}>
                  {day}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Assigned Rep" htmlFor="rupyz-beat-rep" required>
            <SelectInput
              id="rupyz-beat-rep"
              value={repId}
              onChange={(event) => {
                setRepId(event.target.value);
                const rep = state.salesReps.find((item) => item.id === event.target.value);
                if (rep) {
                  setTerritory(rep.territory);
                }
              }}
            >
              {state.salesReps.map((rep) => (
                <option key={rep.id} value={rep.id}>
                  {rep.name} — {rep.territory}
                </option>
              ))}
            </SelectInput>
          </FormField>
        </div>
        {error ? (
          <p role="alert" className="text-[11px] leading-5 text-status-critical">
            {error}
          </p>
        ) : null}
      </div>
    </SlideOverDrawer>
  );
}

function downloadTemplate(filename: string, lines: string[]): void {
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

interface BulkUploadPanelProps {
  mode: "beats" | "plans";
  onImportBeats: (rows: CreateDemoBeatPayload[]) => void;
  onImportBeatPlans: (rows: RupyzBeatPlanImportRow[]) => void;
}

function BulkUploadPanel({
  mode,
  onImportBeats,
  onImportBeatPlans,
}: BulkUploadPanelProps) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [imported, setImported] = useState(false);

  const isBeats = mode === "beats";
  const inputId = isBeats ? "rupyz-beat-bulk-file" : "rupyz-beat-plan-bulk-file";

  const beatRows: Array<{
    row: string;
    record: string;
    detail: string;
    status: "New" | "Duplicate" | "Invalid";
    payload?: CreateDemoBeatPayload;
  }> = [
    {
      row: "2",
      record: "Beat E — Navi Mumbai",
      detail: "Vashi & Nerul, Navi Mumbai · Mumbai West · Friday · Rahul Patil",
      status: "New",
      payload: {
        name: "Beat E — Navi Mumbai",
        area: "Vashi & Nerul",
        city: "Navi Mumbai",
        territory: "Mumbai West",
        day_of_week: "Friday",
        rep_id: "rep-rahul-patil",
      },
    },
    {
      row: "3",
      record: "Beat A — Mumbai West",
      detail: "Duplicate beat code BT-051 already in the beat list",
      status: "Duplicate",
    },
    {
      row: "4",
      record: "—",
      detail: "Missing assigned rep or day of week",
      status: "Invalid",
    },
  ];

  const planRows: Array<{
    row: string;
    record: string;
    detail: string;
    status: "New" | "Duplicate" | "Invalid";
    payload?: RupyzBeatPlanImportRow;
  }> = [
    {
      row: "2",
      record: "Beat C — Bengaluru South",
      detail: "Reassign to Friday · Karthik Nair",
      status: "New",
      payload: {
        beatId: "beat-c",
        day: "Friday",
        repId: "rep-karthik-nair",
      },
    },
    {
      row: "3",
      record: "Beat A — Mumbai West",
      detail: "Monday · Rahul Patil already matches the current plan",
      status: "Duplicate",
    },
    {
      row: "4",
      record: "BT-999 — Unknown Beat",
      detail: "Beat code or rep not found in the demo store",
      status: "Invalid",
    },
  ];

  const rows = isBeats ? beatRows : planRows;

  function handleFileChosen(name: string): void {
    setFileName(name);
    setImported(false);
  }

  function handleConfirmImport(): void {
    if (imported) {
      return;
    }

    if (isBeats) {
      const payloads = beatRows
        .filter((row) => row.status === "New" && row.payload)
        .map((row) => row.payload as CreateDemoBeatPayload);
      onImportBeats(payloads);
    } else {
      const payloads = planRows
        .filter((row) => row.status === "New" && row.payload)
        .map((row) => row.payload as RupyzBeatPlanImportRow);
      onImportBeatPlans(payloads);
    }

    setImported(true);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-medium text-ink">
            {isBeats ? "Beat Bulk Upload" : "Beat Plan Bulk Upload"}
          </h3>
          <p className="text-[12px] text-muted">
            Client-side preview dry-run — no file leaves the browser.
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={DownloadIcon}
          onClick={() =>
            isBeats
              ? downloadTemplate("rupyz-beats-template.csv", [
                  "name,area,city,territory,day_of_week,assigned_rep_name,beat_code",
                  "Beat E — Navi Mumbai,Vashi & Nerul,Navi Mumbai,Mumbai West,Friday,Rahul Patil,BT-055",
                ])
              : downloadTemplate("rupyz-beat-plans-template.csv", [
                  "beat_code,day_of_week,assigned_rep_name",
                  "BT-053,Friday,Karthik Nair",
                ])
          }
        >
          Download Sample Template
        </Button>
      </div>

      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const file = event.dataTransfer.files?.[0];
          handleFileChosen(file?.name ?? "sample-upload.csv");
        }}
        className={cx(
          "flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed p-6 text-center transition-colors",
          dragging
            ? "border-ink/30 bg-elevated"
            : "border-hairline bg-canvas",
        )}
      >
        <UploadSquareIcon aria-hidden="true" size={20} className="text-muted" />
        <p className="text-[13px] font-medium text-ink">
          Drag & drop CSV / XLSX file here
        </p>
        <p className="text-[11px] text-muted">
          {fileName ? `Loaded preview: ${fileName}` : "or choose a sample file below"}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <input
            id={inputId}
            type="file"
            accept=".csv,.xlsx"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                handleFileChosen(file.name);
              }
            }}
          />
          <label
            htmlFor={inputId}
            className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-hairline bg-surface px-3 text-[12px] font-medium text-ink transition-colors hover:bg-elevated"
          >
            Choose File
          </label>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => handleFileChosen(isBeats ? "sample-beats.csv" : "sample-beat-plans.csv")}
          >
            Use Sample CSV
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-hairline bg-surface">
        <div className="flex items-center justify-between gap-2 border-b border-hairline px-4 py-3">
          <p className="text-[12px] font-medium text-ink">Dry-run preview</p>
          <span className="text-[11px] tabular-nums text-muted">
            {rows.length} rows · 1 new
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-[12px]">
            <thead className="bg-canvas">
              <tr className="border-b border-hairline">
                <th className="px-4 py-2 text-start text-[11px] font-medium uppercase tracking-wider text-muted">
                  Row
                </th>
                <th className="px-4 py-2 text-start text-[11px] font-medium uppercase tracking-wider text-muted">
                  Record
                </th>
                <th className="px-4 py-2 text-start text-[11px] font-medium uppercase tracking-wider text-muted">
                  Details
                </th>
                <th className="px-4 py-2 text-start text-[11px] font-medium uppercase tracking-wider text-muted">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={`${row.row}-${row.record}`}
                  className="border-b border-hairline/70 last:border-b-0"
                >
                  <td className="px-4 py-2.5 tabular-nums text-ink">{row.row}</td>
                  <td className="px-4 py-2.5 font-medium text-ink">{row.record}</td>
                  <td className="px-4 py-2.5 text-muted">{row.detail}</td>
                  <td className="px-4 py-2.5">
                    <StatusPill
                      tone={
                        row.status === "New"
                          ? "healthy"
                          : row.status === "Invalid"
                            ? "critical"
                            : "warning"
                      }
                      label={row.status}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {imported ? (
        <InlineNotice tone="healthy" title="Demo import confirmed">
          Valid new rows were applied in memory and are live in the beat store.
        </InlineNotice>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          leadingIcon={CheckCircleIcon}
          disabled={imported}
          onClick={handleConfirmImport}
        >
          Confirm Demo Import
        </Button>
        {fileName ? (
          <span className="text-[11px] text-muted">Preview file: {fileName}</span>
        ) : null}
      </div>
    </div>
  );
}

function BeatPlanMatrix({
  state,
  onAssignBeatPlanDay,
}: {
  state: RupyzDemoState;
  onAssignBeatPlanDay: (beatId: string, day: string, repId: string) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-2xl border border-hairline bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
          <div>
            <h3 className="text-[13px] font-medium text-ink">Weekly Beat Plan (Mon–Sat)</h3>
            <p className="text-[11px] text-muted">
              Rep-to-beat matrix synced live with the beat planner below.
            </p>
          </div>
          <span className="text-[11px] tabular-nums text-muted">
            {state.beats.length} beats · {state.salesReps.length} reps
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-[12px]">
            <thead className="bg-canvas">
              <tr className="border-b border-hairline">
                <th className="sticky start-0 z-10 bg-canvas px-4 py-2.5 text-start text-[11px] font-medium uppercase tracking-wider text-muted">
                  Rep
                </th>
                {DAYS_OF_WEEK.map((day) => (
                  <th
                    key={day}
                    className="px-3 py-2.5 text-start text-[11px] font-medium uppercase tracking-wider text-muted"
                  >
                    {day.slice(0, 3)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {state.salesReps.map((rep) => (
                <tr
                  key={rep.id}
                  className="border-b border-hairline/70 last:border-b-0"
                >
                  <td className="sticky start-0 z-[1] bg-surface px-4 py-3">
                    <p className="font-medium text-ink">{rep.name}</p>
                    <p className="text-[11px] text-muted">{rep.territory}</p>
                  </td>
                  {DAYS_OF_WEEK.map((day) => {
                    const assigned = state.beats.filter(
                      (beat) =>
                        beat.rep_id === rep.id &&
                        (beat.day_of_week || beat.day) === day,
                    );

                    return (
                      <td key={day} className="px-3 py-2.5 align-top">
                        {assigned.length > 0 ? (
                          <div className="space-y-1">
                            {assigned.map((beat) => (
                              <div
                                key={beat.id}
                                className="rounded-xl border border-hairline bg-canvas px-2.5 py-1.5"
                              >
                                <p className="text-[11px] font-medium text-ink">
                                  {beat.name}
                                </p>
                                <p className="text-[10px] tabular-nums text-muted">
                                  {beat.beat_code}
                                </p>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] text-muted">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-2 rounded-2xl border border-hairline bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[13px] font-medium text-ink">Inline Day / Rep Assignment</h3>
          <span className="text-[11px] text-muted">
            Changes update the weekly matrix immediately.
          </span>
        </div>
        <div className="space-y-2">
          {state.beats.map((beat) => (
            <div
              key={beat.id}
              className="grid gap-2 rounded-xl border border-hairline bg-canvas p-3 sm:grid-cols-[minmax(0,1fr)_150px_190px] sm:items-center"
            >
              <div className="min-w-0">
                <p className="truncate text-[12px] font-medium text-ink">{beat.name}</p>
                <p className="text-[11px] tabular-nums text-muted">
                  {beat.beat_code} · {beat.area_city}
                </p>
              </div>
              <SelectInput
                aria-label={`Plan day for ${beat.name}`}
                value={beat.day_of_week || beat.day}
                onChange={(event) =>
                  onAssignBeatPlanDay(beat.id, event.target.value, beat.rep_id)
                }
              >
                {DAYS_OF_WEEK.map((day) => (
                  <option key={day} value={day}>
                    {day}
                  </option>
                ))}
              </SelectInput>
              <SelectInput
                aria-label={`Assigned rep for ${beat.name}`}
                value={beat.rep_id}
                onChange={(event) =>
                  onAssignBeatPlanDay(
                    beat.id,
                    beat.day_of_week || beat.day,
                    event.target.value,
                  )
                }
              >
                {state.salesReps.map((rep) => (
                  <option key={rep.id} value={rep.id}>
                    {rep.name} — {rep.territory}
                  </option>
                ))}
              </SelectInput>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Rupyz Beat module with List / Plan / Bulk Upload / Plan Bulk Upload views. */
export function RupyzBeatsView({
  state,
  onCreateBeat,
  onAssignBeatPlanDay,
  onImportBeats,
  onImportBeatPlans,
}: RupyzBeatsViewProps) {
  const [subTab, setSubTab] = useState<BeatSubTab>("list");
  const [search, setSearch] = useState("");
  const [territoryFilter, setTerritoryFilter] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const territories = Array.from(new Set(state.beats.map((beat) => beat.territory)));
  const normalizedSearch = search.trim().toLowerCase();
  const filteredBeats = state.beats.filter((beat) => {
    if (territoryFilter !== "all" && beat.territory !== territoryFilter) {
      return false;
    }
    if (normalizedSearch) {
      return [
        beat.name,
        beat.beat_code,
        beat.area_city,
        beat.assigned_rep_name,
        beat.territory,
      ]
        .join(" ")
        .toLowerCase()
        .includes(normalizedSearch);
    }
    return true;
  });

  const columns: DataTableColumn<DemoBeat>[] = [
    {
      id: "name",
      header: "Name",
      cell: (beat) => (
        <div className="space-y-0.5">
          <p className="font-medium text-ink">{beat.name}</p>
          <p className="text-[11px] tabular-nums text-muted">
            {beat.beat_code} · {beat.area_city}
          </p>
        </div>
      ),
    },
    {
      id: "rep",
      header: "Assigned Rep",
      cell: (beat) => (
        <span className="text-[12px] text-ink">
          {beat.assigned_rep_name || beat.rep_name}
        </span>
      ),
    },
    {
      id: "territory",
      header: "Territory",
      cell: (beat) => <span className="text-[12px] text-ink">{beat.territory}</span>,
    },
    {
      id: "customers",
      header: "Customers",
      align: "end",
      cell: (beat) => (
        <span className="tabular-nums text-ink">{beat.customer_count}</span>
      ),
    },
    {
      id: "tc",
      header: "TC",
      align: "end",
      cell: (beat) => <span className="tabular-nums text-ink">{beat.tc}</span>,
    },
    {
      id: "pc",
      header: "PC",
      align: "end",
      cell: (beat) => <span className="tabular-nums text-ink">{beat.pc}</span>,
    },
    {
      id: "orderValue",
      header: "Order Value (₹)",
      align: "end",
      cell: (beat) => (
        <span className="font-medium tabular-nums text-ink">
          {formatInr(beat.order_value)}
        </span>
      ),
    },
    {
      id: "lastActivity",
      header: "Last Activity",
      cell: (beat) => (
        <span className="text-[12px] tabular-nums text-ink">
          {formatDateOnly(beat.last_activity_date)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div
        role="group"
        aria-label="Beat sub-views"
        className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-full border border-hairline bg-surface p-1"
      >
        {BEAT_SUB_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={subTab === tab.id}
            onClick={() => setSubTab(tab.id)}
            className={cx(
              "whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors",
              subTab === tab.id
                ? "bg-action text-action-ink"
                : "text-muted hover:bg-elevated hover:text-ink",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {toast ? <InlineNotice tone="neutral" title={toast} /> : null}

      {subTab === "list" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-[20px] font-normal leading-tight tracking-[-0.02em] text-ink">
                Beat List (<span className="tabular-nums">{state.beats.length}</span>)
              </h2>
              <span className="inline-flex rounded-full border border-hairline bg-surface px-2.5 py-1 text-[11px] font-medium text-muted">
                Full Rupyz export: 58 beats
              </span>
            </div>
            <Button
              size="sm"
              leadingIcon={AddCircleIcon}
              onClick={() => setCreateOpen(true)}
            >
              + Create Beat
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-hairline bg-surface p-3">
            <div className="relative min-w-[200px] flex-1">
              <MagnifierIcon
                aria-hidden="true"
                size={16}
                className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search beat, code, area, rep or territory"
                aria-label="Search beats"
                className="h-9 w-full rounded-lg border border-hairline bg-canvas ps-9 pe-3 text-[13px] text-ink placeholder:text-muted focus:border-ink/30 focus-visible:outline-none"
              />
            </div>
            <div className="w-[170px]">
              <SelectInput
                aria-label="Filter beats by territory"
                value={territoryFilter}
                onChange={(event) => setTerritoryFilter(event.target.value)}
              >
                <option value="all">All Territories</option>
                {territories.map((territory) => (
                  <option key={territory} value={territory}>
                    {territory}
                  </option>
                ))}
              </SelectInput>
            </div>
          </div>

          <DataTable
            label="Rupyz beat list"
            columns={columns}
            rows={filteredBeats}
            getRowId={(beat) => beat.id}
            emptyState={
              <EmptyState
                icon={RouteIcon}
                title="No beats match these filters"
                description="Clear the search or territory filter, or create a new beat."
              />
            }
            pageSize={10}
          />
        </div>
      ) : null}

      {subTab === "plan" ? (
        <BeatPlanMatrix state={state} onAssignBeatPlanDay={onAssignBeatPlanDay} />
      ) : null}

      {subTab === "bulk" ? (
        <BulkUploadPanel
          mode="beats"
          onImportBeats={onImportBeats}
          onImportBeatPlans={onImportBeatPlans}
        />
      ) : null}

      {subTab === "plan_bulk" ? (
        <BulkUploadPanel
          mode="plans"
          onImportBeats={onImportBeats}
          onImportBeatPlans={onImportBeatPlans}
        />
      ) : null}

      {createOpen ? (
        <CreateBeatDrawer
          state={state}
          onClose={() => setCreateOpen(false)}
          onCreateBeat={onCreateBeat}
          onCreated={(name) => setToast(`${name} added to the beat store.`)}
        />
      ) : null}
    </div>
  );
}
