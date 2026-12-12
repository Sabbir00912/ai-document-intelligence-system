import fs from "node:fs/promises";
import path from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import sharp from "sharp";
import * as XLSX from "xlsx";

/** Generates the labeled sample dataset in samples/ (synthetic invoices). */
const dir = path.join(process.cwd(), "samples");

const INVOICE_TEXT = [
  "INVOICE",
  "Invoice No: INV-2026-001",
  "Invoice Date: 2026-12-01",
  "Supplier: Dhaka Office Supplies Ltd",
  "Customer: Care Guide BD",
  "Currency: BDT",
  "",
  "Description Qty Unit Price Amount",
  "Printer Paper A4 10 450.00 4500.00",
  "Ballpoint Pen Box 5 300.00 1500.00",
  "",
  "Subtotal: 6000.00",
  "Tax: 300.00",
  "Total: 6300.00",
].join("\n");

const INVOICE_2_TEXT = [
  "INVOICE",
  "Invoice No: INV-2026-002",
  "Invoice Date: 05/12/2026",
  "Supplier: Chattogram Medical Store",
  "Customer: Cottage Home Care",
  "Currency: BDT",
  "",
  "Description Qty Unit Price Amount",
  "Surgical Gloves 20 250.00 5000.00",
  "Hand Sanitizer 10 180.00 1800.00",
  "",
  "Subtotal: 6800.00",
  "Tax: 340.00",
  "Total: 7140.00",
].join("\n");

// Deliberately inconsistent totals for validation testing.
const BAD_TEXT = INVOICE_TEXT
  .replace("INV-2026-001", "INV-2026-003")
  .replace("Total: 6300.00", "Total: 9999.00");

async function makePdf(file: string, pages: string[]) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    const page = pdf.addPage([595, 842]);
    text.split("\n").forEach((line, i) => {
      page.drawText(line, { x: 50, y: 780 - i * 22, size: 12, font });
    });
  }
  await fs.writeFile(path.join(dir, file), await pdf.save());
}

function svgInvoice(text: string): Buffer {
  const lines = text.split("\n").map((l, i) =>
    `<text x="60" y="${90 + i * 42}" font-family="DejaVu Sans, Arial" font-size="30" fill="#111">${l.replace(/&/g, "&amp;")}</text>`,
  ).join("");
  return Buffer.from(
    `<svg width="1400" height="${160 + text.split("\n").length * 42}" xmlns="http://www.w3.org/2000/svg">` +
    `<rect width="100%" height="100%" fill="white"/>${lines}</svg>`,
  );
}

async function main() {
  await fs.mkdir(dir, { recursive: true });
  await makePdf("invoice-001.pdf", [INVOICE_TEXT]);
  await makePdf("invoice-002-multipage.pdf", [INVOICE_2_TEXT, "Page 2: delivery note. Goods received in good condition."]);
  await makePdf("invoice-003-bad-total.pdf", [BAD_TEXT]);
  await sharp(svgInvoice(INVOICE_TEXT)).png().toFile(path.join(dir, "invoice-001.png"));
  await sharp(svgInvoice(INVOICE_2_TEXT)).tiff().toFile(path.join(dir, "invoice-002.tiff"));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{
    invoice_number: "INV-2026-004", invoice_date: "2026-12-08",
    supplier_name: "Sylhet Pharma Ltd", customer_name: "Care Guide BD",
    subtotal: 12000, tax: 600, total: 12600, currency: "BDT",
  }]), "Invoice");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
    { description: "Vitamin D3", qty: 40, unit_price: 200, amount: 8000 },
    { description: "Calcium Tablets", qty: 20, unit_price: 200, amount: 4000 },
  ]), "LineItems");
  XLSX.writeFile(wb, path.join(dir, "invoice-004.xlsx"));

  await fs.writeFile(path.join(dir, "invoice-005.csv"), [
    "invoice_number,invoice_date,supplier_name,customer_name,subtotal,tax,total,currency",
    "INV-2026-005,2026-12-09,Khulna Traders,Cottage Home Care,2500,125,2625,BDT",
    "",
  ].join("\n"));

  await fs.writeFile(path.join(dir, "corrupt.pdf"), Buffer.from("%PDF-1.4 this is not a real pdf body at all {{{"));

  const labels = {
    "invoice-001.pdf": { invoiceNumber: "INV-2026-001", invoiceDate: "2026-12-01", supplierName: "Dhaka Office Supplies Ltd", customerName: "Care Guide BD", subtotal: 6000, tax: 300, total: 6300, currency: "BDT", lineItemCount: 2 },
    "invoice-002-multipage.pdf": { invoiceNumber: "INV-2026-002", invoiceDate: "2026-12-05", supplierName: "Chattogram Medical Store", customerName: "Cottage Home Care", subtotal: 6800, tax: 340, total: 7140, currency: "BDT", lineItemCount: 2 },
    "invoice-001.png": { invoiceNumber: "INV-2026-001", invoiceDate: "2026-12-01", supplierName: "Dhaka Office Supplies Ltd", customerName: "Care Guide BD", subtotal: 6000, tax: 300, total: 6300, currency: "BDT", lineItemCount: 2 },
    "invoice-002.tiff": { invoiceNumber: "INV-2026-002", invoiceDate: "2026-12-05", supplierName: "Chattogram Medical Store", customerName: "Cottage Home Care", subtotal: 6800, tax: 340, total: 7140, currency: "BDT", lineItemCount: 2 },
    "invoice-004.xlsx": { invoiceNumber: "INV-2026-004", invoiceDate: "2026-12-08", supplierName: "Sylhet Pharma Ltd", customerName: "Care Guide BD", subtotal: 12000, tax: 600, total: 12600, currency: "BDT", lineItemCount: 2 },
    "invoice-005.csv": { invoiceNumber: "INV-2026-005", invoiceDate: "2026-12-09", supplierName: "Khulna Traders", customerName: "Cottage Home Care", subtotal: 2500, tax: 125, total: 2625, currency: "BDT", lineItemCount: 0 },
  };
  await fs.writeFile(path.join(dir, "labels.json"), JSON.stringify(labels, null, 2));
  console.log(`Samples written to ${dir}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
