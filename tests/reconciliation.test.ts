import { describe, expect, it } from "vitest";
import { reconcileDocuments } from "@/lib/reconciliation";
import { emptyInvoice, type InvoiceData } from "@/lib/types";

const inv = (patch: Partial<InvoiceData>): InvoiceData => ({
  ...emptyInvoice(),
  invoiceNumber: "INV-2026-001",
  invoiceDate: "2026-12-01",
  supplierName: "Dhaka Office Supplies",
  customerName: "Care Guide BD",
  subtotal: 6000,
  tax: 300,
  total: 6300,
  currency: "BDT",
  lineItems: [
    { description: "Printer paper A4", quantity: 10, unitPrice: 450, amount: 4500 },
    { description: "Toner cartridge", quantity: 2, unitPrice: 750, amount: 1500 },
  ],
  ...patch,
});

const side = (id: string, name: string, ext: string, invoice: InvoiceData | null) => ({
  id,
  originalName: name,
  extension: ext,
  invoice,
});

describe("pairwise cross-verification", () => {
  it("PDF vs Excel with identical data matches with score 100", () => {
    const report = reconcileDocuments(
      side("a", "invoice.pdf", "pdf", inv({})),
      side("b", "invoice.xlsx", "xlsx", inv({ supplierName: "DHAKA OFFICE SUPPLIES." })),
    );
    expect(report.summary.status).toBe("matched");
    expect(report.summary.score).toBe(100);
    expect(report.summary.mismatchedFields).toBe(0);
    expect(report.summary.lineItemsMatched).toBe(2);
  });

  it("flags mismatched total/tax and reports the difference", () => {
    const report = reconcileDocuments(
      side("a", "invoice.pdf", "pdf", inv({})),
      side("b", "invoice.csv", "csv", inv({ tax: 600, total: 6600 })),
    );
    expect(report.summary.status).toBe("partial_match");
    expect(report.summary.score).toBeLessThan(100);
    const total = report.fields.find((f) => f.field === "total");
    expect(total?.status).toBe("mismatch");
    expect(total?.difference).toBe(300);
    expect(report.fields.find((f) => f.field === "invoiceNumber")?.status).toBe("match");
  });

  it("reports missing fields per side and excludes missing_both from score", () => {
    const report = reconcileDocuments(
      side("a", "a.pdf", "pdf", inv({ customerName: null, currency: null })),
      side("b", "b.pdf", "pdf", inv({ currency: null })),
    );
    expect(report.fields.find((f) => f.field === "customerName")?.status).toBe("missing_left");
    expect(report.fields.find((f) => f.field === "currency")?.status).toBe("missing_both");
    expect(report.summary.missingFields).toBe(1);
    expect(report.summary.comparableFields).toBe(7);
  });

  it("detects line items present on only one side", () => {
    const report = reconcileDocuments(
      side("a", "a.pdf", "pdf", inv({})),
      side(
        "b",
        "b.xlsx",
        "xlsx",
        inv({
          lineItems: [
            { description: "Printer paper A4", quantity: 10, unitPrice: 450, amount: 4500 },
            { description: "Office chair", quantity: 1, unitPrice: 1500, amount: 1500 },
          ],
        }),
      ),
    );
    expect(report.summary.lineItemsMatched).toBe(1);
    expect(report.lineItems.some((l) => l.status === "missing_right")).toBe(true);
    expect(report.lineItems.some((l) => l.status === "missing_left")).toBe(true);
  });

  it("completely different invoices score as mismatch", () => {
    const report = reconcileDocuments(
      side("a", "a.pdf", "pdf", inv({})),
      side(
        "b",
        "b.pdf",
        "pdf",
        inv({
          invoiceNumber: "INV-999",
          invoiceDate: "2025-01-01",
          supplierName: "Other Traders",
          customerName: "Someone Else",
          subtotal: 100,
          tax: 5,
          total: 105,
          currency: "USD",
          lineItems: [],
        }),
      ),
    );
    expect(report.summary.status).toBe("mismatch");
    expect(report.summary.score).toBeLessThan(50);
  });
});
