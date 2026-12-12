import { NextResponse } from "next/server";
import { notFound, requireApiKey } from "@/lib/http";
import { kickWorker } from "@/lib/processor";
import { addHistory, enqueueJob, getDocument } from "@/lib/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Requeue a failed (or any) document for processing. */
export async function POST(
  req: Request, { params }: { params: Promise<{ id: string }> },
) {
  const denied = requireApiKey(req);
  if (denied) return denied;
  const { id } = await params;
  const doc = await getDocument(id).catch(() => null);
  if (!doc) return notFound("Document not found");
  await enqueueJob(id);
  await addHistory(id, "reprocess_requested", {});
  kickWorker();
  return NextResponse.json({ id, status: "queued" }, { status: 202 });
}
