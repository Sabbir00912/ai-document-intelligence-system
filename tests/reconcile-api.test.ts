import { describe, expect, it, vi } from "vitest";
import { emptyInvoice } from "@/lib/types";

const invoice = {
  ...emptyInvoice(),
  invoiceNumber: "INV-1",
  supplierName: "Dhaka Office Supplies",
  subtotal: 100,
  tax: 5,
  total: 105,
  currency: "BDT",
};

vi.mock("@/lib/repository", () => ({
  getDocument: vi.fn(async (id: string) =>
    id === "missing"
      ? null
      : {
          id,
          originalName: id === "left" ? "invoice.pdf" : "invoice.xlsx",
          extension: id === "left" ? "pdf" : "xlsx",
          invoice,
        },
  ),
  saveReconciliation: vi.fn(async (report: object) => ({
    ...report,
    id: "rec-1",
  })),
  listReconciliations: vi.fn(async () => []),
}));

describe("POST /api/reconcile", () => {
  it("cross-verifies PDF vs Excel and stores the report", async () => {
    const { POST } = await import("@/app/api/reconcile/route");
    const res = await POST(
      new Request("http://test/api/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leftId: "left", rightId: "right" }),
      }),
    );
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.reconciliation.id).toBe("rec-1");
    expect(data.reconciliation.summary.status).toBe("matched");
    expect(data.reconciliation.left.extension).toBe("pdf");
    expect(data.reconciliation.right.extension).toBe("xlsx");
  });

  it("rejects same-document and missing-document requests", async () => {
    const { POST } = await import("@/app/api/reconcile/route");
    const same = await POST(
      new Request("http://test/api/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leftId: "left", rightId: "left" }),
      }),
    );
    expect(same.status).toBe(400);
    const missing = await POST(
      new Request("http://test/api/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leftId: "left", rightId: "missing" }),
      }),
    );
    expect(missing.status).toBe(404);
  });
});
