import {
  IMPORT_TEMPLATES,
  type ImportEntityId,
} from "@/lib/onboarding";

/**
 * Browser-only spreadsheet IO.
 *
 * `xlsx` is loaded lazily so it never enters the Worker/SSR path. Template
 * generation and parsing both run entirely in the browser (AGENTS.md workerd
 * invariant); the server only ever sees plain JSON rows.
 */

export interface ParsedImportFile {
  fileName: string;
  headers: string[];
  rows: Array<Record<string, unknown>>;
}

function columnWidth(key: string, hint: string): number {
  return Math.min(44, Math.max(14, key.length + 2, Math.min(hint.length, 40)));
}

export async function downloadImportTemplate(entity: ImportEntityId): Promise<void> {
  if (typeof window === "undefined") {
    throw new Error("Templates can only be generated in the browser.");
  }

  const XLSX = await import("xlsx");
  const template = IMPORT_TEMPLATES[entity];

  const data = [
    template.columns.map((column) => column.key),
    ...template.exampleRows.map((row) => [...row]),
  ];

  const dataSheet = XLSX.utils.aoa_to_sheet(data);
  dataSheet["!cols"] = template.columns.map((column) => ({
    wch: columnWidth(column.key, column.hint),
  }));

  const instructions = [
    ["Column", "Required", "Allowed values / notes"],
    ...template.columns.map((column) => [
      column.key,
      column.required ? "Yes" : "Optional",
      [
        column.kind === "enum" ? column.options?.join(" | ") : null,
        column.kind === "boolean" ? "TRUE or FALSE" : null,
        column.kind === "number" ? "Number" : null,
        column.kind === "date" ? "YYYY-MM-DD" : null,
        column.hint,
      ]
        .filter(Boolean)
        .join(" — "),
    ]),
    [],
    ["Row 1 is the header row and must keep these exact column names."],
    ["Delete the example rows (2+) before importing your own data."],
    ["Dates use YYYY-MM-DD (DD/MM/YYYY is also accepted)."],
    ["Booleans accept TRUE/FALSE, YES/NO or 1/0."],
  ];

  const instructionSheet = XLSX.utils.aoa_to_sheet(instructions);
  instructionSheet["!cols"] = [{ wch: 26 }, { wch: 10 }, { wch: 80 }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, dataSheet, "Data");
  XLSX.utils.book_append_sheet(workbook, instructionSheet, "Instructions");

  XLSX.writeFile(workbook, `anita-${entity}-import-template.xlsx`, {
    compression: true,
  });
}

export async function parseImportFile(file: File): Promise<ParsedImportFile> {
  const XLSX = await import("xlsx");
  const buffer = await file.arrayBuffer();
  const lowerName = file.name.toLowerCase();
  const isCsv = lowerName.endsWith(".csv") || lowerName.endsWith(".txt");

  const workbook = isCsv
    ? XLSX.read(new TextDecoder().decode(buffer), { type: "string", cellDates: true })
    : XLSX.read(buffer, { type: "array", cellDates: true });

  const sheetName = workbook.SheetNames[0];

  if (!sheetName) {
    throw new Error("The workbook has no worksheets.");
  }

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], {
    header: 1,
    raw: true,
    defval: "",
    blankrows: true,
  });

  const [rawHeaders = [], ...dataRows] = matrix;
  const headers = rawHeaders.map((value) => String(value ?? "").trim());
  const namedHeaders = headers.filter(Boolean);

  if (namedHeaders.length === 0) {
    throw new Error("No header row found. Use the downloaded template.");
  }

  const rows = dataRows.map((cells, index) => {
    const row: Record<string, unknown> = { __rowNumber: index + 2 };

    headers.forEach((header, columnIndex) => {
      if (!header) {
        return;
      }

      row[header] = cells[columnIndex] ?? "";
    });

    return row;
  });

  return { fileName: file.name, headers: namedHeaders, rows };
}
