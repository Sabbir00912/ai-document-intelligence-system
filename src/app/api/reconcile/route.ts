import { NextResponse } from "next/server";
import { badRequest, notFound, requireApiKey } from "@/lib/http";
import { reconcileDocuments } from "@/lib/reconciliation";
import {
  getDocument,
  listReconciliations,
  saveReconciliation,
} from "@/lib/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/reconcile — recent stored cross-verification reports. */
export async function GET(req: Request) {
  const denied = requireApiKey(req);
  if (denied) return denied;
  const reconciliations = await listReconciliations();
  return NextResponse.json({ reconciliations });
}

/**
 * POST /api/reconcile { leftId, rightId }
 * Pairwise cross-verification of any two processed documents
 * (PDF↔PDF, PDF↔Excel/CSV, image↔spreadsheet, ...). The report is stored
 * and returned: field-by-field match/mismatch/missing, line items, score.
 */
export async function POST(req: Request) {
  const denied = requireApiKey(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as
    | { leftId?: string; rightId?: string }
    | null;
  if (!body?.leftId || !body?.rightId)
    return badRequest("Body must include `leftId` and `rightId`.");
  if (body.leftId === body.rightId)
    return badRequest("Choose two different documents to cross-verify.");
  const [left, right] = await Promise.all([
    getDocument(body.leftId).catch(() => null),
    getDocument(body.rightId).catch(() => null),
  ]);
  if (!left) return notFound("Left document not found");
  if (!right) return notFound("Right document not found");
  if (!left.invoice || !right.invoice)
    return badRequest(
      "Both documents must finish processing before cross-verification.",
    );
  const report = reconcileDocuments(
    { id: left.id, originalName: left.originalName, extension: left.extension, invoice: left.invoice },
    { id: right.id, originalName: right.originalName, extension: right.extension, invoice: right.invoice },
  );
  const saved = await saveReconciliation(report);
  return NextResponse.json({ reconciliation: saved }, { status: 201 });
}
