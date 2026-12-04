"use client";

import { useId, useRef, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import {
  CloudUploadIcon,
  DownloadMinimalisticIcon,
  FileSpreadsheetIcon,
  RefreshIcon,
} from "@solar-icons/react/linear";

import { Button } from "@/components/ui/button";
import { InlineNotice } from "@/components/ui/inline-notice";
import { StatusPill, type StatusTone } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";
import { formatMasterError } from "@/lib/format-master-error";
import {
  IMPORT_ENTITIES,
  IMPORT_TEMPLATES,
  coerceImportRows,
  findMissingImportColumns,
  type ImportEntityId,
} from "@/lib/onboarding";
import { downloadImportTemplate, parseImportFile } from "@/lib/xlsx";
import {
  importBuyersBatch,
  importPackagingBatch,
  importProductsBatch,
  importSuppliersBatch,
} from "@/modules/onboarding/bulk-import";
import type {
  BulkImportResult,
  BulkImportSummary,
  BulkRowResult,
  BulkRowStatus,
  BuyerImportRow,
  PackagingImportRow,
  ProductImportRow,
  SupplierImportRow,
} from "@/modules/onboarding/types";

type PreviewStatus = BulkRowStatus | "queued";

type PreviewRow = {
  /** Row number in the uploaded sheet (header is row 1). */
  sheetRow: number;
  values: Record<string, unknown>;
  /** Client parse/coercion errors. These rows are never sent to the server. */
  localErrors: string[];
  status: PreviewStatus;
  message: string;
};

type BusyState = "template" | "parse" | "validate" | "import" | null;

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 500;

const STATUS_META: Record<PreviewStatus, { label: string; tone: StatusTone }> = {
  queued: { label: "Queued", tone: "neutral" },
  valid: { label: "Valid", tone: "healthy" },
  duplicate: { label: "Duplicate", tone: "warning" },
  error: { label: "Error", tone: "critical" },
  imported: { label: "Imported", tone: "healthy" },
};

function toMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Could not read that file.";
}

function displayCell(value: unknown): string {
  if (value == null || value === "") {
    return "—";
  }

  if (typeof value === "boolean") {
    return value ? "TRUE" : "FALSE";
  }

  return String(value);
}

/**
 * Per-row messages come back from the server actions and may contain raw
 * PostgREST/Postgres text. Run them through the shared sanitizer; clean domain
 * copy (validation, "not found", import status) is preserved by that helper.
 */
function sanitizeRowMessage(message: string): string {
  const trimmed = message.trim();

  return trimmed ? formatMasterError(trimmed, "This row could not be processed.") : "";
}

function runImporter(
  entity: ImportEntityId,
  rows: Array<Record<string, unknown>>,
  dryRun: boolean,
): Promise<{ data: BulkImportResult | null; error: string | null }> {
  switch (entity) {
    case "products":
      return importProductsBatch({ rows: rows as ProductImportRow[], dryRun });
    case "packaging":
      return importPackagingBatch({ rows: rows as PackagingImportRow[], dryRun });
    case "suppliers":
      return importSuppliersBatch({ rows: rows as SupplierImportRow[], dryRun });
    case "buyers":
      return importBuyersBatch({ rows: rows as BuyerImportRow[], dryRun });
  }
}

export function BulkImportPanel() {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const [entity, setEntity] = useState<ImportEntityId>("products");
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [busy, setBusy] = useState<BusyState>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [summary, setSummary] = useState<BulkImportSummary | null>(null);
  const [serverChecked, setServerChecked] = useState(false);
  const [committed, setCommitted] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const template = IMPORT_TEMPLATES[entity];
  const previewColumns = template.columns.slice(0, 3);

  function reset(): void {
    setFileName(null);
    setRows([]);
    setFileError(null);
    setActionError(null);
    setSummary(null);
    setServerChecked(false);
    setCommitted(false);
    setBusy(null);

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function switchEntity(next: ImportEntityId): void {
    setEntity(next);
    reset();
  }

  async function downloadTemplate(): Promise<void> {
    setBusy("template");
    setActionError(null);

    try {
      await downloadImportTemplate(entity);
    } catch (cause) {
      setActionError(toMessage(cause));
    } finally {
      setBusy(null);
    }
  }

  async function handleFile(file: File): Promise<void> {
    if (busy !== null) {
      return;
    }

    setFileError(null);
    setActionError(null);
    setSummary(null);
    setServerChecked(false);
    setCommitted(false);

    if (!/\.(xlsx|xls|csv|txt)$/i.test(file.name)) {
      setFileError("Upload an .xlsx, .xls or .csv file.");
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      setFileError("The file is larger than 5 MB. Split it into smaller batches.");
      return;
    }

    setBusy("parse");

    try {
      const parsed = await parseImportFile(file);
      const missing = findMissingImportColumns(entity, parsed.headers);

      if (missing.length > 0) {
        setFileError(
          `Missing required column${missing.length === 1 ? "" : "s"}: ${missing.join(
            ", ",
          )}. Start from the downloaded template.`,
        );
        setRows([]);
        setFileName(parsed.fileName);
        return;
      }

      const coerced = coerceImportRows(entity, parsed.rows);

      if (coerced.length === 0) {
        setFileError("No data rows found below the header row.");
        setRows([]);
        setFileName(parsed.fileName);
        return;
      }

      if (coerced.length > MAX_ROWS) {
        setFileError(`Import up to ${MAX_ROWS} rows at a time; this file has ${coerced.length}.`);
        setRows([]);
        setFileName(parsed.fileName);
        return;
      }

      setRows(
        coerced.map((row) => ({
          sheetRow: row.rowNumber,
          values: row.values,
          localErrors: row.errors,
          status: row.errors.length > 0 ? "error" : "queued",
          message: row.errors.length > 0 ? row.errors.join(" ") : "Ready to validate.",
        })),
      );
      setFileName(parsed.fileName);
    } catch (cause) {
      setFileError(toMessage(cause));
      setRows([]);
      setFileName(null);
    } finally {
      setBusy(null);

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];

    if (file) {
      void handleFile(file);
    }
  }

  async function runImport(dryRun: boolean): Promise<void> {
    if (rows.length === 0) {
      return;
    }

    // Rows with client parse errors never reach the server: a dropped cell
    // would otherwise let the action apply a silent default (e.g. 0% discount).
    const sendable = rows.flatMap((row, index) =>
      row.localErrors.length === 0 ? [{ index, values: row.values }] : [],
    );

    if (sendable.length === 0) {
      setActionError(
        "Every row has a client-side parse error. Fix those cells (or re-upload) before validating.",
      );
      return;
    }

    setBusy(dryRun ? "validate" : "import");
    setActionError(null);

    try {
      const result = await runImporter(
        entity,
        sendable.map((row) => row.values),
        dryRun,
      );

      if (result.error || !result.data) {
        setActionError(
          formatMasterError(result.error, "Could not process these rows. Please try again."),
        );
        return;
      }

      // Server row numbers are relative to the filtered array, so map them back
      // to the preview indexes before touching state.
      const serverByPreviewIndex = new Map<number, BulkRowResult>();
      for (const serverRow of result.data.rows) {
        const sent = sendable[serverRow.rowNumber - 2];

        if (sent) {
          serverByPreviewIndex.set(sent.index, serverRow);
        }
      }

      setRows((current) =>
        current.map((row, index) => {
          // Local parse errors always win: keep the row flagged and unsent.
          if (row.localErrors.length > 0) {
            return row;
          }

          const serverRow = serverByPreviewIndex.get(index);

          if (!serverRow) {
            return row;
          }

          return {
            ...row,
            status: serverRow.status,
            message: sanitizeRowMessage(serverRow.message),
          };
        }),
      );
      setSummary(result.data.summary);
      setServerChecked(true);

      if (!dryRun) {
        setCommitted(true);
        // Masters/opening-stock pickers elsewhere on the page use server props.
        router.refresh();
      }
    } catch (cause) {
      if (dryRun) {
        setActionError(
          formatMasterError(cause, "Could not validate these rows. Please try again."),
        );
      } else {
        const detail = formatMasterError(cause, "");
        setActionError(
          `Import failed mid-way. Some rows may already have been saved — refresh and review before retrying.${
            detail ? ` ${detail}` : ""
          }`,
        );
      }
    } finally {
      setBusy(null);
    }
  }

  const validCount = rows.filter((row) => row.status === "valid").length;
  const errorCount = rows.filter((row) => row.status === "error").length;
  const importedCount = rows.filter((row) => row.status === "imported").length;
  const skippedCount = rows.filter((row) => row.localErrors.length > 0).length;

  return (
    <section
      aria-label="Bulk Excel importer"
      className="overflow-hidden rounded-card border border-hairline bg-surface"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline px-5 py-4">
        <div className="min-w-0 space-y-1">
          <h2 className="text-[15px] font-semibold text-ink">Bulk Excel importer</h2>
          <p className="max-w-2xl text-xs leading-5 text-muted">
            Download a template, fill it in Excel, then upload the .xlsx or .csv here. Parsing
            happens in your browser; only validated rows are sent to the server.
          </p>
        </div>
        <Button
          variant="secondary"
          leadingIcon={DownloadMinimalisticIcon}
          onClick={() => void downloadTemplate()}
          disabled={busy !== null}
        >
          {busy === "template" ? "Preparing…" : "Download .xlsx Template"}
        </Button>
      </header>

      <div className="space-y-4 px-5 py-4">
        <div
          role="group"
          aria-label="Import entity"
          className="flex w-fit max-w-full flex-wrap items-center gap-1.5 rounded-full border border-hairline bg-canvas p-1"
        >
          {IMPORT_ENTITIES.map((id) => {
            const isActive = id === entity;

            return (
              <button
                key={id}
                type="button"
                aria-pressed={isActive}
                onClick={() => switchEntity(id)}
                disabled={busy !== null}
                className={cx(
                  "whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50",
                  isActive ? "bg-elevated text-ink shadow-sm" : "text-muted hover:text-ink",
                )}
              >
                {IMPORT_TEMPLATES[id].label}
              </button>
            );
          })}
        </div>

        <p className="text-[11px] leading-5 text-muted">{template.description}</p>

        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={onDrop}
          className={cx(
            "rounded-card border border-dashed px-5 py-7 text-center transition-colors",
            dragActive
              ? "border-ink/40 bg-canvas"
              : "border-hairline bg-canvas/60",
          )}
        >
          <CloudUploadIcon aria-hidden="true" size={26} className="mx-auto text-muted" />
          <p className="mt-2 text-[13px] font-medium text-ink">
            Drop your {template.label.toLowerCase()} file here
          </p>
          <p className="mt-1 text-[11px] text-muted">
            .xlsx, .xls or .csv · up to {MAX_ROWS} rows / 5 MB
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <input
              ref={fileInputRef}
              id={inputId}
              type="file"
              accept=".xlsx,.xls,.csv,.txt"
              aria-label={`Upload ${template.label} spreadsheet`}
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];

                if (file) {
                  void handleFile(file);
                }
              }}
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy !== null}
            >
              {busy === "parse" ? "Reading file…" : "Choose file"}
            </Button>
            {fileName ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                <FileSpreadsheetIcon aria-hidden="true" size={14} />
                <span className="max-w-[240px] truncate text-ink">{fileName}</span>
                <button
                  type="button"
                  onClick={reset}
                  disabled={busy !== null}
                  className="rounded px-1 text-[11px] font-medium text-muted underline underline-offset-2 hover:text-ink disabled:opacity-50"
                >
                  Remove
                </button>
              </span>
            ) : null}
          </div>
          {busy === "parse" ? (
            <div
              role="progressbar"
              aria-label="Reading spreadsheet"
              className="mx-auto mt-4 h-1.5 w-56 overflow-hidden rounded-full bg-hairline"
            >
              <div className="h-full w-1/2 animate-pulse rounded-full bg-ink/40 motion-reduce:animate-none" />
            </div>
          ) : null}
        </div>

        <details className="rounded-control border border-hairline bg-canvas px-3 py-2">
          <summary className="cursor-pointer text-[11px] font-medium text-ink">
            Template columns ({template.columns.length})
          </summary>
          <ul className="mt-2 space-y-1.5">
            {template.columns.map((column) => (
              <li key={column.key} className="text-[11px] leading-5 text-muted">
                <span className="tnum font-medium text-ink">{column.key}</span>
                {column.required ? (
                  <span className="ms-1 text-status-critical" aria-label="required">
                    *
                  </span>
                ) : null}
                <span className="ms-1">— {column.hint}</span>
                {column.options ? (
                  <span className="block ps-3 text-[10px] text-muted">
                    {column.options.join(" · ")}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </details>

        {fileError ? (
          <InlineNotice tone="critical" title="Could not use this file">
            {fileError}
          </InlineNotice>
        ) : null}

        {actionError ? (
          <InlineNotice tone="critical" title="Import failed">
            {actionError}
          </InlineNotice>
        ) : null}

        {rows.length > 0 ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="tnum text-[11px] text-muted">
                {rows.length} rows · {validCount} valid · {errorCount} errors
                {skippedCount > 0 ? ` · ${skippedCount} skipped (parse errors)` : ""}
                {importedCount > 0 ? ` · ${importedCount} imported` : ""}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void runImport(true)}
                  disabled={busy !== null || committed}
                >
                  {busy === "validate" ? "Validating…" : "Validate rows"}
                </Button>
                <Button
                  size="sm"
                  onClick={() => void runImport(false)}
                  disabled={
                    busy !== null ||
                    committed ||
                    !serverChecked ||
                    rows.every((row) => row.status !== "valid")
                  }
                >
                  {committed
                    ? "Import complete"
                    : busy === "import"
                      ? "Importing…"
                      : `Import ${validCount} valid row${validCount === 1 ? "" : "s"}`}
                </Button>
              </div>
            </div>

            {busy === "validate" || busy === "import" ? (
              <div
                role="progressbar"
                aria-label={busy === "validate" ? "Validating rows" : "Importing rows"}
                className="h-1.5 w-full overflow-hidden rounded-full bg-hairline"
              >
                <div className="h-full w-1/3 animate-pulse rounded-full bg-ink/40 motion-reduce:animate-none" />
              </div>
            ) : null}

            {summary ? (
              <InlineNotice
                tone={summary.error > 0 || summary.duplicate > 0 ? "warning" : "healthy"}
                title={committed ? "Import finished" : "Validation finished"}
              >
                <span className="tnum">
                  {summary.total} rows · {summary.valid} valid · {summary.duplicate} duplicates ·{" "}
                  {summary.error} errors · {summary.imported} imported
                </span>
                {skippedCount > 0 ? (
                  <span className="mt-1 block text-[11px]">
                    {skippedCount} row{skippedCount === 1 ? "" : "s"} with parse errors{" "}
                    {committed ? "were" : "will be"} skipped and never sent to the server.
                  </span>
                ) : null}
              </InlineNotice>
            ) : null}

            <div className="max-h-[420px] overflow-auto rounded-control border border-hairline">
              <table className="w-full min-w-[640px] border-collapse text-[13px]">
                <caption className="sr-only">Import preview for {template.label}</caption>
                <thead className="sticky top-0 z-10 bg-surface">
                  <tr className="border-b border-hairline">
                    <th
                      scope="col"
                      className="whitespace-nowrap px-3 py-2.5 text-start text-[10px] font-medium uppercase tracking-wider text-muted"
                    >
                      Row
                    </th>
                    {previewColumns.map((column) => (
                      <th
                        key={column.key}
                        scope="col"
                        className="whitespace-nowrap px-3 py-2.5 text-start text-[10px] font-medium uppercase tracking-wider text-muted"
                      >
                        {column.key}
                      </th>
                    ))}
                    <th
                      scope="col"
                      className="whitespace-nowrap px-3 py-2.5 text-start text-[10px] font-medium uppercase tracking-wider text-muted"
                    >
                      Status
                    </th>
                    <th
                      scope="col"
                      className="whitespace-nowrap px-3 py-2.5 text-start text-[10px] font-medium uppercase tracking-wider text-muted"
                    >
                      Message
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const meta = STATUS_META[row.status];

                    return (
                      <tr
                        key={row.sheetRow}
                        className={cx(
                          "border-b border-hairline/70 last:border-b-0",
                          row.status === "error" && "bg-status-critical-soft/40",
                        )}
                      >
                        <td className="tnum whitespace-nowrap px-3 py-2 text-[11px] text-muted">
                          {row.sheetRow}
                        </td>
                        {previewColumns.map((column) => (
                          <td
                            key={column.key}
                            className="max-w-[180px] truncate whitespace-nowrap px-3 py-2 text-[12px] text-ink"
                          >
                            {displayCell(row.values[column.key])}
                          </td>
                        ))}
                        <td className="whitespace-nowrap px-3 py-2">
                          <StatusPill tone={meta.tone} label={meta.label} />
                        </td>
                        <td className="max-w-[280px] px-3 py-2 text-[11px] leading-5 text-muted">
                          {row.message}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {committed ? (
              <Button variant="secondary" size="sm" leadingIcon={RefreshIcon} onClick={reset}>
                Import another file
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
