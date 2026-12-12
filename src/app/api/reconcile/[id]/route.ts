import { NextResponse } from "next/server";
import { notFound, requireApiKey } from "@/lib/http";
import { getReconciliation } from "@/lib/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/reconcile/:id — one stored cross-verification report. */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = requireApiKey(req);
  if (denied) return denied;
  const { id } = await params;
  const reconciliation = await getReconciliation(id).catch(() => null);
  if (!reconciliation) return notFound("Reconciliation not found");
  return NextResponse.json({ reconciliation });
}
