import { format } from "date-fns";
import { Order } from "@/context/BillingContext";

function sanitizePdfText(input: string): string {
  // Replace Rupee symbol with ASCII "Rs." for standard PDF WinAnsi Helvetica font
  const normalized = input.replace(/₹/g, "Rs.");
  let out = "";
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    const ch = normalized[i];
    if (ch === "\\" || ch === "(" || ch === ")") {
      out += `\\${ch}`;
    } else if (code >= 32 && code <= 126) {
      out += ch;
    } else if (code >= 160 && code <= 255) {
      out += ch;
    } else {
      out += " ";
    }
  }
  return out;
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = text.trim();
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word.slice(0, maxChars);
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word.slice(0, maxChars);
    }
  }
  if (current) lines.push(current);
  return lines;
}

interface PdfDrawOps {
  lines: string[];
}

function addText(
  ops: PdfDrawOps,
  x: number,
  y: number,
  text: string,
  font: "F1" | "F2" = "F1",
  size = 11,
) {
  ops.lines.push(`BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${sanitizePdfText(text)}) Tj ET`);
}

function addRightText(
  ops: PdfDrawOps,
  rightX: number,
  y: number,
  text: string,
  font: "F1" | "F2" = "F1",
  size = 11,
) {
  // Approximate average character width (~0.52 * size for Helvetica) to right-align cleanly
  const estWidth = text.length * size * 0.52;
  const x = Math.max(48, Math.round(rightX - estWidth));
  addText(ops, x, y, text, font, size);
}

function addCenteredText(
  ops: PdfDrawOps,
  pageWidth: number,
  y: number,
  text: string,
  font: "F1" | "F2" = "F1",
  size = 11,
) {
  const estWidth = text.length * size * 0.52;
  const x = Math.max(48, Math.round((pageWidth - estWidth) / 2));
  addText(ops, x, y, text, font, size);
}

function addDashedLine(ops: PdfDrawOps, x1: number, x2: number, y: number) {
  ops.lines.push(`q 0.7 w [3 3] 0 d ${x1} ${y} m ${x2} ${y} l S Q`);
}

/**
 * Generates a valid multi-page PDF 1.4 invoice matching the PH SUPPLIES printed bill layout.
 */
export function generateBillPdf(order: Order): {
  blob: Blob;
  file: File;
  filename: string;
} {
  const PAGE_WIDTH = 595;
  const PAGE_HEIGHT = 842;
  const LEFT = 48;
  const RIGHT = 547;
  const BOTTOM_MARGIN = 64;

  const pages: PdfDrawOps[] = [{ lines: [] }];
  let pageIdx = 0;
  let y = PAGE_HEIGHT - 56;

  const ensureSpace = (needed: number) => {
    if (y - needed < BOTTOM_MARGIN) {
      pages.push({ lines: [] });
      pageIdx++;
      y = PAGE_HEIGHT - 56;
    }
  };

  // Header
  addCenteredText(pages[pageIdx], PAGE_WIDTH, y, "PH SUPPLIES", "F2", 18);
  y -= 20;
  addCenteredText(pages[pageIdx], PAGE_WIDTH, y, "Invoice Receipt", "F1", 11);
  y -= 14;
  addDashedLine(pages[pageIdx], LEFT, RIGHT, y);
  y -= 22;

  // Order metadata
  if (order.customerName && order.customerName !== "Guest") {
    addText(pages[pageIdx], LEFT, y, "Customer:", "F1", 11);
    addRightText(pages[pageIdx], RIGHT, y, order.customerName, "F2", 11);
    y -= 18;
  }

  addText(pages[pageIdx], LEFT, y, "Order ID:", "F1", 11);
  addRightText(
    pages[pageIdx],
    RIGHT,
    y,
    order.orderNumber || order.id,
    "F2",
    11,
  );
  y -= 18;

  const created = new Date(order.createdAt);
  addText(pages[pageIdx], LEFT, y, "Date:", "F1", 11);
  addRightText(pages[pageIdx], RIGHT, y, format(created, "dd/MM/yyyy"), "F2", 11);
  y -= 18;

  addText(pages[pageIdx], LEFT, y, "Time:", "F1", 11);
  addRightText(pages[pageIdx], RIGHT, y, format(created, "hh:mm a"), "F1", 11);
  y -= 14;

  addDashedLine(pages[pageIdx], LEFT, RIGHT, y);
  y -= 20;

  // Table header
  addText(pages[pageIdx], LEFT, y, "Item", "F2", 11);
  addRightText(pages[pageIdx], 370, y, "Qty", "F2", 11);
  addRightText(pages[pageIdx], 455, y, "Price", "F2", 11);
  addRightText(pages[pageIdx], RIGHT, y, "Total", "F2", 11);
  y -= 10;
  addDashedLine(pages[pageIdx], LEFT, RIGHT, y);
  y -= 18;

  // Items
  for (const item of order.items) {
    const nameLines = wrapText(item.product.name, 34);
    ensureSpace(nameLines.length * 15 + 10);

    const unitPrice = item.overriddenPrice ?? item.product.price;
    const lineTotal = unitPrice * item.quantity;

    addText(pages[pageIdx], LEFT, y, nameLines[0], "F1", 10);
    addRightText(pages[pageIdx], 370, y, String(item.quantity), "F1", 10);
    if (item.isOutOfStock) {
      addRightText(pages[pageIdx], RIGHT, y, "Stock Out", "F2", 10);
    } else {
      addRightText(pages[pageIdx], 455, y, `Rs. ${unitPrice}`, "F1", 10);
      addRightText(pages[pageIdx], RIGHT, y, `Rs. ${lineTotal}`, "F2", 10);
    }
    y -= 15;

    for (let i = 1; i < nameLines.length; i++) {
      addText(pages[pageIdx], LEFT, y, nameLines[i], "F1", 10);
      y -= 14;
    }
  }

  ensureSpace(44);
  y -= 4;
  addDashedLine(pages[pageIdx], LEFT, RIGHT, y);
  y -= 24;

  // Total
  addText(pages[pageIdx], LEFT, y, "TOTAL", "F2", 14);
  addRightText(pages[pageIdx], RIGHT, y, `Rs. ${order.total.toFixed(2)}`, "F2", 14);

  // Assemble PDF binary objects
  // Objects:
  // 1: Catalog
  // 2: Pages
  // 3: Font F1 (Helvetica)
  // 4: Font F2 (Helvetica-Bold)
  // 5..: alternating Page & Content stream per page
  const objects: string[] = [];
  const pageObjNums: number[] = [];

  for (let i = 0; i < pages.length; i++) {
    const pageObjNum = 5 + i * 2;
    pageObjNums.push(pageObjNum);
  }

  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pages.length} >>\nendobj\n`,
  );
  objects.push(
    `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n`,
  );
  objects.push(
    `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`,
  );

  pages.forEach((p, idx) => {
    const pageObjNum = 5 + idx * 2;
    const contentObjNum = pageObjNum + 1;
    const stream = p.lines.join("\n");
    objects.push(
      `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${contentObjNum} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
    );
  });

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += `0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) {
    bytes[i] = pdf.charCodeAt(i) & 0xff;
  }

  // Build customer-named PDF filename (preserving readable spaces, stripping invalid filename chars)
  const sanitizedCustomer = Array.from(order.customerName || "")
    .filter((ch) => ch.charCodeAt(0) >= 32 && !'\\/:*?"<>|'.includes(ch))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "");
  const baseName = sanitizedCustomer || "Customer";
  const filename = `${baseName}.pdf`;
  const blob = new Blob([bytes], { type: "application/pdf" });
  const file = new File([blob], filename, { type: "application/pdf" });

  return { blob, file, filename };
}

/**
 * Normalizes and validates a WhatsApp phone number with country code.
 * Accepts spaces, dashes, parentheses, and an optional leading "+".
 */
export function validateWhatsAppNumber(raw: string): {
  valid: boolean;
  digits: string;
  error?: string;
} {
  const digits = raw.replace(/\D/g, "");
  if (!digits) {
    return { valid: false, digits: "", error: "Please enter a WhatsApp number" };
  }
  if (digits.length < 10 || digits.length > 15) {
    return {
      valid: false,
      digits,
      error: "Enter a valid number with country code (10–15 digits)",
    };
  }
  return { valid: true, digits };
}
