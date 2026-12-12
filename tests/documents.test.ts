import fs from "node:fs/promises";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  CorruptDocumentError, processDocument, processSpreadsheet,
} from "@/lib/extractors/documents";
import { extractInvoiceFromRows, extractInvoiceFromText } from "@/lib/extractors/invoice";

const sample = (name: string) => fs.readFile(path.join(process.cwd(), "samples", name));

beforeAll(async () => {
  // Ensure samples exist even on a fresh clone.
  try { await fs.access(path.join(process.cwd(), "samples", "labels.json")); }
  catch { await import("../scripts/generate-samples"); }
});

describe("document processing", () => {
  it("extracts text and invoice fields from a digital PDF", async () => {
    const out = await processDocument(await sample("invoice-001.pdf"), "pdf");
    expect(out.method).toBe("pdf-text");
    expect(out.pageCount).toBe(1);
    expect(extractInvoiceFromText(out.text).invoiceNumber).toBe("INV-2026-001");
  });

  it("handles multi-page PDFs", async () => {
    const out = await processDocument(await sample("invoice-002-multipage.pdf"), "pdf");
    expect(out.pageCount).toBe(2);
    expect(out.text).toContain("delivery note");
  });

  it("parses XLSX with multiple sheets", async () => {
    const out = await processDocument(await sample("invoice-004.xlsx"), "xlsx");
    expect(out.sheetNames).toEqual(["Invoice", "LineItems"]);
    const inv = extractInvoiceFromRows(out.structuredRows);
    expect(inv?.invoiceNumber).toBe("INV-2026-004");
    expect(inv?.lineItems).toHaveLength(2);
  });

  it("parses CSV", async () => {
    const out = processSpreadsheet(await sample("invoice-005.csv"));
    expect(extractInvoiceFromRows(out.structuredRows)?.total).toBe(2625);
  });

  it("rejects corrupt PDF and unsupported types", async () => {
    await expect(processDocument(await sample("corrupt.pdf"), "pdf"))
      .rejects.toBeInstanceOf(CorruptDocumentError);
    await expect(processDocument(Buffer.from("hello"), "exe"))
      .rejects.toBeInstanceOf(CorruptDocumentError);
    await expect(processDocument(Buffer.from("not a pdf"), "pdf"))
      .rejects.toBeInstanceOf(CorruptDocumentError);
  });

  it("OCR pipeline accepts an injected recognizer (image preprocessing path)", async () => {
    const out = await processDocument(
      await sample("invoice-001.png"), "png",
      async () => "Invoice No: INV-OCR-1\nTotal: 100.00",
    );
    expect(out.method).toBe("image-ocr");
    expect(extractInvoiceFromText(out.text).invoiceNumber).toBe("INV-OCR-1");
  });

  it("real Tesseract OCR reads the sample invoice image", async () => {
    const out = await processDocument(await sample("invoice-001.png"), "png");
    expect(out.text.toLowerCase()).toContain("invoice");
    const inv = extractInvoiceFromText(out.text);
    expect(inv.total).toBe(6300);
  }, 120000);
});
