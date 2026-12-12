import type { InvoiceData, ValidationIssue } from "../types";

const REQUIRED: (keyof InvoiceData)[] = [
  "invoiceNumber", "invoiceDate", "supplierName", "customerName", "total",
];
const TOLERANCE = 0.02;

export function validateInvoice(
  inv: InvoiceData,
  opts: { duplicateOf?: string | null } = {},
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const field of REQUIRED) {
    if (inv[field] === null || inv[field] === undefined || inv[field] === "") {
      issues.push({
        code: "MISSING_FIELD", severity: "warning", field,
        message: `${field} could not be extracted; manual review required.`,
      });
    }
  }
  for (const field of ["subtotal", "tax", "total"] as const) {
    const v = inv[field];
    if (v !== null && (!Number.isFinite(v) || v < 0)) {
      issues.push({
        code: "INVALID_NUMBER", severity: "error", field,
        message: `${field} has an invalid value: ${v}.`,
      });
    }
  }
  if (inv.subtotal !== null && inv.tax !== null && inv.total !== null) {
    const expected = inv.subtotal + inv.tax;
    if (Math.abs(expected - inv.total) > TOLERANCE) {
      issues.push({
        code: "TOTAL_MISMATCH", severity: "error", field: "total",
        message: `subtotal (${inv.subtotal}) + tax (${inv.tax}) = ${expected.toFixed(2)}, but total is ${inv.total}.`,
      });
    }
  }
  if (inv.lineItems.length) {
    let sum = 0;
    let complete = true;
    inv.lineItems.forEach((item, i) => {
      if (item.quantity !== null && item.unitPrice !== null && item.amount !== null) {
        const expected = item.quantity * item.unitPrice;
        if (Math.abs(expected - item.amount) > TOLERANCE) {
          issues.push({
            code: "LINE_ITEM_MISMATCH", severity: "error", field: `lineItems[${i}]`,
            message: `Line ${i + 1}: quantity × unit price = ${expected.toFixed(2)}, but amount is ${item.amount}.`,
          });
        }
      }
      if (item.amount === null) complete = false;
      else sum += item.amount;
    });
    if (complete && inv.subtotal !== null && Math.abs(sum - inv.subtotal) > TOLERANCE) {
      issues.push({
        code: "LINE_ITEMS_SUBTOTAL_MISMATCH", severity: "error", field: "subtotal",
        message: `Line items sum to ${sum.toFixed(2)}, but subtotal is ${inv.subtotal}.`,
      });
    }
  }
  if (opts.duplicateOf) {
    issues.push({
      code: "DUPLICATE_INVOICE", severity: "error", field: "invoiceNumber",
      message: `Same supplier + invoice number already exists on document ${opts.duplicateOf}.`,
    });
  }
  for (const [field, c] of Object.entries(inv.confidence)) {
    if (c < 0.7) {
      issues.push({
        code: "LOW_CONFIDENCE", severity: "warning", field,
        message: `${field} extraction confidence is low (${c.toFixed(2)}).`,
      });
    }
  }
  return issues;
}

export const needsReview = (issues: ValidationIssue[]): boolean =>
  issues.length > 0;
