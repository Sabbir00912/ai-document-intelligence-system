import { describe, expect, it, vi } from "vitest";
import { cosineSimilarity, embedText } from "@/lib/embedding";
import { llmFillMissing } from "@/lib/extractors/llm";
import { emptyInvoice } from "@/lib/types";

vi.mock("@/lib/repository", () => ({
  listDocuments: vi.fn(async () => []),
  createDocument: vi.fn(),
  keywordSearch: vi.fn(async () => []),
  semanticSearch: vi.fn(async () => []),
}));
vi.mock("@/lib/processor", () => ({ kickWorker: vi.fn() }));

describe("API routes", () => {
  it("GET /api/documents returns a list", async () => {
    const { GET } = await import("@/app/api/documents/route");
    const res = await GET(new Request("http://test/api/documents"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ documents: [] });
  });

  it("POST /api/documents rejects missing files", async () => {
    const { POST } = await import("@/app/api/documents/route");
    const form = new FormData();
    const res = await POST(new Request("http://test/api/documents", { method: "POST", body: form }));
    expect(res.status).toBe(400);
  });

  it("POST /api/documents rejects unsupported file types", async () => {
    const { POST } = await import("@/app/api/documents/route");
    const form = new FormData();
    form.append("files", new File(["x"], "evil.exe"));
    const res = await POST(new Request("http://test/api/documents", { method: "POST", body: form }));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.rejected[0].reason).toMatch(/Unsupported/);
  });

  it("GET /api/search requires q and a valid mode", async () => {
    const { GET } = await import("@/app/api/search/route");
    expect((await GET(new Request("http://test/api/search"))).status).toBe(400);
    expect((await GET(new Request("http://test/api/search?q=x&mode=nope"))).status).toBe(400);
    expect((await GET(new Request("http://test/api/search?q=invoice&mode=semantic"))).status).toBe(200);
  });
});

describe("semantic embedding fallback", () => {
  it("similar texts score higher than unrelated texts", () => {
    const a = embedText("invoice from Dhaka Office Supplies for printer paper");
    const b = embedText("Dhaka Office Supplies invoice paper total");
    const c = embedText("quantum chromodynamics lattice gauge theory");
    expect(cosineSimilarity(a, b)).toBeGreaterThan(cosineSimilarity(a, c));
    expect(a).toHaveLength(384);
  });
});

describe("optional LLM adapter", () => {
  it("is a no-op without BYOK configuration", async () => {
    const inv = emptyInvoice();
    const out = await llmFillMissing("Invoice No: X", inv, vi.fn() as never);
    expect(out).toBe(inv);
  });
});
