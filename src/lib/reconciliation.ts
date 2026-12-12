import type {
  FieldComparison,
  InvoiceData,
  LineItem,
  LineItemComparison,
  ReconciliationReport,
} from "./types";

/**
 * Pairwise cross-verification (reconciliation) of two processed documents,
 * e.g. PDF↔PDF or PDF↔Excel/CSV. Compares the extracted invoice JSON
 * field-by-field with tolerant normalisation (case/punctuation for names,
 * ±0.01 or 0.1% for money, exact ISO dates) and reports match / mismatch /
 * missing per field plus an overall score. Pure function — unit tested.
 */

const normText = (v: string | null): string | null => {
  if (v === null || v === undefined) return null;
  const s = v
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s || null;
};

const moneyEq = (a: number, b: number): boolean =>
  Math.abs(a - b) <= Math.max(0.01, Math.abs(a) * 0.001);

function compareText(
  field: string,
  label: string,
  left: string | null,
  right: string | null,
  weight: number,
): FieldComparison {
  const l = normText(left);
  const r = normText(right);
  const status =
    l === null && r === null
      ? "missing_both"
      : l === null
        ? "missing_left"
        : r === null
          ? "missing_right"
          : l === r
            ? "match"
            : "mismatch";
  return { field, label, left, right, status, weight };
}

function compareMoney(
  field: string,
  label: string,
  left: number | null,
  right: number | null,
  weight: number,
): FieldComparison {
  const status =
    left === null && right === null
      ? "missing_both"
      : left === null
        ? "missing_left"
        : right === null
          ? "missing_right"
          : moneyEq(left, right)
            ? "match"
            : "mismatch";
  const difference =
    left !== null && right !== null ? Math.round((right - left) * 100) / 100 : null;
  return { field, label, left, right, status, weight, difference };
}

function lineSimilarity(a: LineItem, b: LineItem): number {
  const da = normText(a.description);
  const db = normText(b.description);
  let score = 0;
  if (da && db) {
    if (da === db) score += 3;
    else {
      const ta = new Set(da.split(" "));
      const tb = new Set(db.split(" "));
      const shared = [...ta].filter((t) => tb.has(t)).length;
      score += (2 * shared) / Math.max(1, ta.size + tb.size);
    }
  }
  if (a.amount !== null && b.amount !== null && moneyEq(a.amount, b.amount)) score += 1.2;
  if (a.quantity !== null && b.quantity !== null && a.quantity === b.quantity) score += 0.5;
  if (a.unitPrice !== null && b.unitPrice !== null && moneyEq(a.unitPrice, b.unitPrice)) score += 0.5;
  return score;
}

function compareLineItems(left: LineItem[], right: LineItem[]): LineItemComparison[] {
  const usedRight = new Set<number>();
  const out: LineItemComparison[] = [];
  for (const li of left) {
    let best = -1;
    let bestScore = 0;
    right.forEach((ri, idx) => {
      if (usedRight.has(idx)) return;
      const s = lineSimilarity(li, ri);
      if (s > bestScore) {
        bestScore = s;
        best = idx;
      }
    });
    if (best >= 0 && bestScore >= 1.5) {
      usedRight.add(best);
      const ri = right[best];
      const amountOk =
        li.amount === null || ri.amount === null || moneyEq(li.amount, ri.amount);
      const qtyOk =
        li.quantity === null || ri.quantity === null || li.quantity === ri.quantity;
      out.push({
        left: li,
        right: ri,
        status: amountOk && qtyOk ? "match" : "mismatch",
      });
    } else {
      out.push({ left: li, right: null, status: "missing_right" });
    }
  }
  right.forEach((ri, idx) => {
    if (!usedRight.has(idx)) out.push({ left: null, right: ri, status: "missing_left" });
  });
  return out;
}

export interface ReconcileSide {
  id: string;
  originalName: string;
  extension: string;
  invoice: InvoiceData | null;
}

export function reconcileDocuments(
  left: ReconcileSide,
  right: ReconcileSide,
): ReconciliationReport {
  const a = left.invoice;
  const b = right.invoice;
  const fields: FieldComparison[] = [
    compareText("invoiceNumber", "Invoice number", a?.invoiceNumber ?? null, b?.invoiceNumber ?? null, 3),
    compareText("invoiceDate", "Invoice date", a?.invoiceDate ?? null, b?.invoiceDate ?? null, 1),
    compareText("supplierName", "Supplier", a?.supplierName ?? null, b?.supplierName ?? null, 2),
    compareText("customerName", "Customer", a?.customerName ?? null, b?.customerName ?? null, 1),
    compareMoney("subtotal", "Subtotal", a?.subtotal ?? null, b?.subtotal ?? null, 2),
    compareMoney("tax", "Tax", a?.tax ?? null, b?.tax ?? null, 1),
    compareMoney("total", "Total", a?.total ?? null, b?.total ?? null, 3),
    compareText("currency", "Currency", a?.currency ?? null, b?.currency ?? null, 1),
  ];

  const lineItems = compareLineItems(a?.lineItems ?? [], b?.lineItems ?? []);
  const lineWeight = 3;
  const lineComparable = lineItems.length > 0;
  const lineMatched = lineItems.filter((l) => l.status === "match").length;
  const lineScore = lineComparable ? lineMatched / lineItems.length : 0;

  let earned = 0;
  let possible = 0;
  for (const f of fields) {
    if (f.status === "missing_both") continue; // not comparable, excluded
    possible += f.weight;
    if (f.status === "match") earned += f.weight;
  }
  if (lineComparable) {
    possible += lineWeight;
    earned += lineWeight * lineScore;
  }

  const comparable = fields.filter((f) => f.status !== "missing_both").length;
  const score = possible ? Math.round((earned / possible) * 1000) / 10 : 0;
  const mismatches = fields.filter((f) => f.status === "mismatch").length;
  const missing = fields.filter(
    (f) => f.status === "missing_left" || f.status === "missing_right",
  ).length;

  const status: ReconciliationReport["summary"]["status"] =
    comparable === 0 && !lineComparable
      ? "insufficient_data"
      : mismatches === 0 && missing === 0 && (!lineComparable || lineScore === 1)
        ? "matched"
        : score >= 50
          ? "partial_match"
          : "mismatch";

  return {
    left: { id: left.id, originalName: left.originalName, extension: left.extension },
    right: { id: right.id, originalName: right.originalName, extension: right.extension },
    fields,
    lineItems,
    summary: {
      score,
      status,
      matchedFields: fields.filter((f) => f.status === "match").length,
      mismatchedFields: mismatches,
      missingFields: missing,
      comparableFields: comparable,
      lineItemsMatched: lineMatched,
      lineItemsTotal: lineItems.length,
    },
    createdAt: new Date().toISOString(),
  };
}
