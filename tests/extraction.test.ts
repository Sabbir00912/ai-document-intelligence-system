import { describe, expect, it } from "vitest";
import {
  extractInvoiceFromRows, extractInvoiceFromText, parseDate, parseMoney,
} from "@/lib/extractors/invoice";

const TEXT = `INVOICE
Invoice No: INV-2026-001
Invoice Date: 2026-12-01
Supplier: Dhaka Office Supplies Ltd
Customer: Care Guide BD
Currency: BDT

Description Qty Unit Price Amount
Printer Paper A4 10 450.00 4500.00
Ballpoint Pen Box 5 300.00 1500.00

Subtotal: 6000.00
Tax: 300.00
Total: 6300.00`;

describe("invoice extraction from text", () => {
  it("extracts all header fields and line items", () => {
    const inv = extractInvoiceFromText(TEXT);
    expect(inv.invoiceNumber).toBe("INV-2026-001");
    expect(inv.invoiceDate).toBe("2026-12-01");
    expect(inv.supplierName).toBe("Dhaka Office Supplies Ltd");
    expect(inv.customerName).toBe("Care Guide BD");
    expect(inv.subtotal).toBe(6000);
    expect(inv.tax).toBe(300);
    expect(inv.total).toBe(6300);
    expect(inv.currency).toBe("BDT");
    expect(inv.lineItems).toHaveLength(2);
    expect(inv.lineItems[0]).toEqual({
      description: "Printer Paper A4", quantity: 10, unitPrice: 450, amount: 4500,
    });
  });

  it("leaves missing fields null instead of inventing values", () => {
    const inv = extractInvoiceFromText("random receipt text with no labels");
    expect(inv.invoiceNumber).toBeNull();
    expect(inv.total).toBeNull();
    expect(inv.supplierName).toBeNull();
  });

  it("parses money and dates in common formats", () => {
    expect(parseMoney("1,234.56")).toBe(1234.56);
    expect(parseMoney("Tk 2,500")).toBe(2500);
    expect(parseMoney("abc")).toBeNull();
    expect(parseDate("05/12/2026")).toBe("2026-12-05");
    expect(parseDate("5 December 2026")).toBe("2026-12-05");
    expect(parseDate("December 5, 2026")).toBe("2026-12-05");
    expect(parseDate("2026-13-40")).toBeNull();
  });
});

describe("invoice extraction from spreadsheet rows", () => {
  it("maps headers and collects line items", () => {
    const inv = extractInvoiceFromRows([
      { invoice_number: "INV-9", invoice_date: "2026-12-08", supplier_name: "Sylhet Pharma Ltd",
        customer_name: "Care Guide BD", subtotal: 12000, tax: 600, total: 12600, currency: "BDT" },
      { description: "Vitamin D3", qty: 40, unit_price: 200, amount: 8000 },
    ]);
    expect(inv?.invoiceNumber).toBe("INV-9");
    expect(inv?.total).toBe(12600);
    expect(inv?.lineItems).toHaveLength(1);
  });

  it("returns null when rows do not look like an invoice", () => {
    expect(extractInvoiceFromRows([{ foo: 1, bar: 2 }])).toBeNull();
  });
});
