import { describe, expect, it } from "vitest";
import { validateInvoice } from "@/lib/extractors/validation";
import { emptyInvoice, type InvoiceData } from "@/lib/types";

const good = (): InvoiceData => ({
  ...emptyInvoice(),
  invoiceNumber: "INV-1", invoiceDate: "2026-12-01",
  supplierName: "Supplier", customerName: "Customer",
  subtotal: 6000, tax: 300, total: 6300, currency: "BDT",
  lineItems: [{ description: "Paper", quantity: 10, unitPrice: 600, amount: 6000 }],
});

describe("validation", () => {
  it("passes a consistent invoice", () => {
    expect(validateInvoice(good())).toEqual([]);
  });
  it("flags missing fields for manual review", () => {
    const inv = good(); inv.invoiceNumber = null; inv.total = null;
    const codes = validateInvoice(inv).map((i) => i.code);
    expect(codes).toContain("MISSING_FIELD");
  });
  it("flags subtotal + tax != total", () => {
    const inv = good(); inv.total = 9999;
    expect(validateInvoice(inv).map((i) => i.code)).toContain("TOTAL_MISMATCH");
  });
  it("flags line-item arithmetic and subtotal mismatch", () => {
    const inv = good();
    inv.lineItems = [{ description: "Paper", quantity: 10, unitPrice: 600, amount: 5000 }];
    const codes = validateInvoice(inv).map((i) => i.code);
    expect(codes).toContain("LINE_ITEM_MISMATCH");
    expect(codes).toContain("LINE_ITEMS_SUBTOTAL_MISMATCH");
  });
  it("flags duplicates and invalid numbers", () => {
    const inv = good(); inv.tax = -5;
    const codes = validateInvoice(inv, { duplicateOf: "doc-123" }).map((i) => i.code);
    expect(codes).toContain("DUPLICATE_INVOICE");
    expect(codes).toContain("INVALID_NUMBER");
  });
});
