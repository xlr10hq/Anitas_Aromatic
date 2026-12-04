import type { PurchaseOrderPrintData } from "@/modules/procurement/types";
import { formatDateOnly } from "@/lib/masters";

/**
 * Client-side purchase-order PDF.
 *
 * `jspdf` is imported lazily so the Worker never evaluates it; the browser
 * receives `getPurchaseOrderPrintData()` and draws the document here. Standard
 * PDF fonts do not carry the rupee glyph, so amounts use the formal `Rs.`
 * prefix (the on-screen UI keeps `₹`).
 */

const MONEY = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const QUANTITY = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 2,
});

const INK = [9, 9, 11] as const;
const MUTED = [113, 113, 122] as const;
const LINE = [228, 228, 231] as const;
const FILL = [244, 244, 245] as const;

const PAGE_WIDTH = 595.28;
const MARGIN = 40;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;

const COLUMNS = {
  index: MARGIN,
  sku: MARGIN + 24,
  item: MARGIN + 104,
  hsn: MARGIN + 268,
  qty: MARGIN + 340,
  rate: MARGIN + 408,
  gst: MARGIN + 460,
  amount: PAGE_WIDTH - MARGIN,
};

function money(value: number): string {
  return `Rs. ${MONEY.format(Number.isFinite(value) ? value : 0)}`;
}

function quantity(value: number): string {
  return QUANTITY.format(Number.isFinite(value) ? value : 0);
}

function formatGeneratedAt(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export async function downloadPurchaseOrderPdf(data: PurchaseOrderPrintData): Promise<void> {
  if (typeof window === "undefined") {
    throw new Error("Purchase order PDFs can only be generated in the browser.");
  }

  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4", compress: true });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const amountRight = pageWidth - MARGIN;

  const ink = () => doc.setTextColor(INK[0], INK[1], INK[2]);
  const muted = () => doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
  const hairline = (y: number) => {
    doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
    doc.setLineWidth(0.6);
    doc.line(MARGIN, y, amountRight, y);
  };

  const drawTableHeader = (y: number): number => {
    doc.setFillColor(FILL[0], FILL[1], FILL[2]);
    doc.rect(MARGIN, y - 11, CONTENT_WIDTH, 20, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    muted();
    doc.text("#", COLUMNS.index + 2, y + 2);
    doc.text("SKU", COLUMNS.sku, y + 2);
    doc.text("ITEM", COLUMNS.item, y + 2);
    doc.text("HSN", COLUMNS.hsn, y + 2);
    doc.text("QTY", COLUMNS.qty, y + 2, { align: "right" });
    doc.text("RATE", COLUMNS.rate, y + 2, { align: "right" });
    doc.text("GST", COLUMNS.gst, y + 2, { align: "right" });
    doc.text("AMOUNT", COLUMNS.amount, y + 2, { align: "right" });
    return y + 18;
  };

  const drawHeader = (pageNumber: number) => {
    ink();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(17);
    doc.text("ANITA'S AROMATICS", MARGIN, 58);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    muted();
    doc.text("Aromatics · Cosmetics · Contract Manufacturing", MARGIN, 72);

    ink();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text("PURCHASE ORDER", amountRight, 58, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    muted();
    doc.text(data.po_number, amountRight, 72, { align: "right" });
    doc.text(`Status: ${data.status.replace(/_/g, " ").toUpperCase()}`, amountRight, 84, {
      align: "right",
    });

    hairline(96);

    if (pageNumber > 1) {
      doc.setFontSize(8);
      doc.text(`${data.po_number} · continued`, MARGIN, 112);
      return 132;
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    muted();
    doc.text("SUPPLIER", MARGIN, 120);
    doc.text("DELIVER TO", 320, 120);

    ink();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.text(data.supplier.name, MARGIN, 136);
    doc.text(data.delivery_location.name, 320, 136);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    muted();
    let supplierY = 150;

    const supplierLines = [
      data.supplier.gstin ? `GSTIN: ${data.supplier.gstin}` : null,
      data.supplier.contact_name,
      data.supplier.phone,
      data.supplier.contact_email,
      data.supplier.lead_time_days != null
        ? `Lead time: ${data.supplier.lead_time_days} days`
        : null,
    ].filter((line): line is string => Boolean(line));

    for (const line of supplierLines) {
      doc.text(line, MARGIN, supplierY);
      supplierY += 12;
    }

    let deliveryY = 150;

    for (const line of [data.delivery_location.city, data.delivery_location.address].filter(
      (value): value is string => Boolean(value),
    )) {
      doc.text(doc.splitTextToSize(line, 200), 320, deliveryY);
      deliveryY += 12;
    }

    const metaY = Math.max(supplierY, deliveryY) + 8;
    hairline(metaY);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    muted();
    doc.text("ORDER DATE", MARGIN, metaY + 16);
    doc.text("EXPECTED DELIVERY", MARGIN + 120, metaY + 16);
    doc.text("PO TYPE", MARGIN + 270, metaY + 16);

    ink();
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(formatDateOnly(data.order_date), MARGIN, metaY + 30);
    doc.text(
      data.expected_delivery_date ? formatDateOnly(data.expected_delivery_date) : "Not specified",
      MARGIN + 120,
      metaY + 30,
    );
    doc.text(data.po_type === "packaging" ? "Packaging" : "Finished Goods", MARGIN + 270, metaY + 30);

    return metaY + 46;
  };

  let y = drawHeader(1);
  y = drawTableHeader(y);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);

  for (const line of data.items) {
    const itemLines = doc.splitTextToSize(
      `${line.item_name}${line.unit_of_measure ? ` (${line.unit_of_measure})` : ""}`,
      150,
    ) as string[];
    const rowHeight = Math.max(18, itemLines.length * 10 + 8);

    if (y + rowHeight > pageHeight - 170) {
      doc.addPage();
      y = drawHeader(doc.getNumberOfPages());
      y = drawTableHeader(y);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
    }

    ink();
    doc.text(String(line.line_number), COLUMNS.index + 2, y);
    doc.text(line.item_code ? line.item_code.slice(0, 16) : "—", COLUMNS.sku, y);
    doc.text(itemLines, COLUMNS.item, y);
    doc.text(line.hsn_code ? line.hsn_code.slice(0, 14) : "—", COLUMNS.hsn, y);
    doc.text(quantity(line.ordered_qty), COLUMNS.qty, y, { align: "right" });
    doc.text(money(line.unit_price), COLUMNS.rate, y, { align: "right" });
    doc.text(`${line.gst_pct}%`, COLUMNS.gst, y, { align: "right" });
    doc.text(money(line.line_total), COLUMNS.amount, y, { align: "right" });

    y += rowHeight;
    doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
    doc.setLineWidth(0.4);
    doc.line(MARGIN, y - 6, amountRight, y - 6);
  }

  y += 6;

  if (y > pageHeight - 190) {
    doc.addPage();
    y = drawHeader(doc.getNumberOfPages());
  }

  const totalsX = amountRight - 130;
  const labelX = totalsX - 90;
  const totalRows: Array<[string, string, boolean]> = [
    ["Subtotal", money(data.subtotal_amount), false],
    ["GST", money(data.tax_amount), false],
    ["Round off", money(data.round_off_amount), false],
    ["Total payable", money(data.total_amount), true],
  ];

  for (const [label, value, emphasised] of totalRows) {
    if (emphasised) {
      hairline(y - 2);
      y += 12;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
    } else {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
    }

    ink();
    doc.text(label, labelX, y);
    doc.text(value, amountRight, y, { align: "right" });
    y += emphasised ? 18 : 14;
  }

  y += 10;

  const notesBottom = pageHeight - 92;
  const noteLineHeight = 11;

  if (data.notes) {
    const noteLines = data.notes.split(/\r?\n/).flatMap((paragraph) =>
      paragraph.trim() === ""
        ? [""]
        : (doc.splitTextToSize(paragraph, CONTENT_WIDTH - 180) as string[]),
    );

    const drawNotesHeading = (top: number) => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      muted();
      doc.text("NOTES", MARGIN, top);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      ink();
    };

    if (y + 14 + noteLineHeight > notesBottom) {
      doc.addPage();
      y = drawHeader(doc.getNumberOfPages());
    }

    drawNotesHeading(y);
    let noteY = y + 14;

    for (const line of noteLines) {
      if (noteY + noteLineHeight > notesBottom) {
        doc.addPage();
        y = drawHeader(doc.getNumberOfPages());
        drawNotesHeading(y);
        noteY = y + 14;
      }

      doc.text(line, MARGIN, noteY);
      noteY += noteLineHeight;
    }

    y = noteY;
  }

  // The signature block is ~40pt tall; start a fresh page rather than let notes
  // collide with it or the footer.
  let signatureY = Math.max(y + 40, pageHeight - 150);

  if (signatureY > pageHeight - 100) {
    doc.addPage();
    y = drawHeader(doc.getNumberOfPages());
    signatureY = pageHeight - 120;
  }

  doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
  doc.setLineWidth(0.6);
  doc.line(MARGIN, signatureY, MARGIN + 190, signatureY);
  doc.line(amountRight - 190, signatureY, amountRight, signatureY);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  ink();
  doc.text("PREPARED BY", MARGIN, signatureY + 12);
  doc.text("AUTHORISED SIGNATORY", amountRight, signatureY + 12, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  muted();
  doc.text("Anita's Aromatics · Purchase", MARGIN, signatureY + 26);
  doc.text(
    data.approved_by_name
      ? `${data.approved_by_name}${data.approved_at ? ` · ${formatDateOnly(data.approved_at)}` : ""}`
      : "For Anita's Aromatics",
    amountRight,
    signatureY + 26,
    { align: "right" },
  );

  const pageCount = doc.getNumberOfPages();

  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    muted();
    doc.text(
      `Generated ${formatGeneratedAt(data.generated_at)} · ${data.po_number}`,
      MARGIN,
      pageHeight - 28,
    );
    doc.text(`Page ${page} of ${pageCount}`, amountRight, pageHeight - 28, { align: "right" });
  }

  doc.save(`${data.po_number || "purchase-order"}.pdf`);
}
