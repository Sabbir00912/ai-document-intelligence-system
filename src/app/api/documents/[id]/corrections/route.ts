import { NextResponse } from "next/server";
import { parseDate, parseMoney } from "@/lib/extractors/invoice";
import { validateInvoice } from "@/lib/extractors/validation";
import { badRequest, notFound, requireApiKey } from "@/lib/http";
import {
  applyCorrections, findDuplicateInvoice, getDocument,
} from "@/lib/repository";
import type { InvoiceData } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EDITABLE = [
  "invoiceNumber", "invoiceDate", "supplierName", "customerName",
  "subtotal", "tax", "total", "currency", "lineItems",
] as const;

/** PATCH manual corrections; validation re-runs and changes are audited. */
export async function PATCH(
  req: Request, { params }: { params: Promise<{ id: string }> },
) {
  const denied = requireApiKey(req);
  if (denied) return denied;
  const { id } = await params;
  const doc = await getDocument(id).catch(() => null);
  if (!doc || !doc.invoice) return notFound("Document/result not found");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return badRequest("Expected JSON body with fields to correct.");

  const invoice: InvoiceData = { ...doc.invoice, confidence: { ...doc.invoice.confidence } };
  const changes: { field: string; oldValue: unknown; newValue: unknown }[] = [];
  for (const field of EDITABLE) {
    if (!(field in body)) continue;
    const raw = body[field];
    let value: unknown;
    if (field === "subtotal" || field === "tax" || field === "total") {
      value = raw === null ? null : parseMoney(raw as string | number);
      if (raw !== null && value === null) return badRequest(`${field} is not a valid number`);
    } else if (field === "invoiceDate") {
      value = raw === null ? null : parseDate(String(raw));
      if (raw !== null && value === null) return badRequest("invoiceDate is not a valid date");
    } else if (field === "lineItems") {
      if (!Array.isArray(raw)) return badRequest("lineItems must be an array");
      value = raw;
    } else {
      value = raw === null ? null : String(raw).slice(0, 200);
    }
    changes.push({ field, oldValue: invoice[field], newValue: value });
    (invoice[field] as unknown) = value;
    invoice.confidence[field] = 1; // human-verified
  }
  if (!changes.length) return badRequest("No editable fields supplied.");
  const duplicateOf = await findDuplicateInvoice(
    invoice.supplierName, invoice.invoiceNumber, id,
  );
  const issues = validateInvoice(invoice, { duplicateOf });
  await applyCorrections(id, invoice, issues, changes);
  const updated = await getDocument(id);
  return NextResponse.json({ document: updated, validationIssues: issues });
}
