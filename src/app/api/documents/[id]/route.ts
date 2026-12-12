import { NextResponse } from "next/server";
import { notFound, requireApiKey } from "@/lib/http";
import { getDocument, getHistory } from "@/lib/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: Request, { params }: { params: Promise<{ id: string }> },
) {
  const denied = requireApiKey(req);
  if (denied) return denied;
  const { id } = await params;
  const doc = await getDocument(id).catch(() => null);
  if (!doc) return notFound("Document not found");
  const { storagePath: _hidden, ...safe } = doc;
  const history = await getHistory(id);
  return NextResponse.json({ document: safe, history });
}
