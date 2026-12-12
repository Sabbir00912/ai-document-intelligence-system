import { NextResponse } from "next/server";
import { badRequest, requireApiKey } from "@/lib/http";
import { keywordSearch, semanticSearch } from "@/lib/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/search?q=...&mode=keyword|semantic */
export async function GET(req: Request) {
  const denied = requireApiKey(req);
  if (denied) return denied;
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const mode = url.searchParams.get("mode") ?? "keyword";
  if (!q) return badRequest("Query parameter `q` is required.");
  if (mode !== "keyword" && mode !== "semantic")
    return badRequest("mode must be keyword or semantic.");
  const results = mode === "keyword" ? await keywordSearch(q) : await semanticSearch(q);
  return NextResponse.json({ q, mode, results });
}
