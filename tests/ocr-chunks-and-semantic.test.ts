import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { cosineSimilarity, embedText, tokenize } from "@/lib/embedding";
import {
  planOcrChunks,
  processPdf,
  type OcrProgress,
} from "@/lib/extractors/documents";

describe("OCR chunk planning (large scanned PDFs)", () => {
  it("plans 40 chunks of 25 pages for a 1000-page document", () => {
    const chunks = planOcrChunks(1000, 25, 2000);
    expect(chunks).toHaveLength(40);
    expect(chunks[0]).toEqual({ index: 0, pageFrom: 1, pageTo: 25 });
    expect(chunks[39]).toEqual({ index: 39, pageFrom: 976, pageTo: 1000 });
    // contiguous, no gaps/overlaps
    for (let i = 1; i < chunks.length; i++) {
      expect(chunks[i].pageFrom).toBe(chunks[i - 1].pageTo + 1);
    }
  });

  it("respects the safety ceiling and handles small documents", () => {
    expect(planOcrChunks(5000, 25, 2000)).toHaveLength(80);
    expect(planOcrChunks(3, 25, 2000)).toEqual([
      { index: 0, pageFrom: 1, pageTo: 3 },
    ]);
    expect(planOcrChunks(0, 25, 2000)).toEqual([]);
  });

  it("OCRs a multi-page scanned (image-only) PDF chunk by chunk with progress", async () => {
    // Build a 6-page image-only PDF (no text layer => scanned path).
    const png = await sharp({
      create: { width: 800, height: 1000, channels: 3, background: "#ffffff" },
    })
      .png()
      .toBuffer();
    const pdf = await PDFDocument.create();
    const img = await pdf.embedPng(png);
    for (let i = 0; i < 6; i++) {
      const page = pdf.addPage([800, 1000]);
      page.drawImage(img, { x: 0, y: 0, width: 800, height: 1000 });
    }
    const buffer = Buffer.from(await pdf.save());

    const progress: OcrProgress[] = [];
    let page = 0;
    const out = await processPdf(buffer, {
      ocrChunkPages: 2,
      recognize: async () => `Invoice page ${++page} Total: 100.00`,
      onOcrProgress: (p) => {
        progress.push(p);
      },
    });
    expect(out.pageCount).toBe(6);
    expect(out.method).toContain("pdf-ocr-chunked");
    expect(out.method).toContain("3/3 chunks");
    expect(progress).toHaveLength(3);
    expect(progress.map((p) => p.pagesDone)).toEqual([2, 4, 6]);
    expect(progress.every((p) => p.status === "chunk_done")).toBe(true);
    expect(out.text).toContain("Invoice page 6");
  }, 60000);
});

describe("semantic search (concept expansion)", () => {
  const keywordOverlap = (q: string, doc: string) => {
    const qt = new Set(tokenize(q));
    return tokenize(doc).filter((t) => qt.has(t)).length;
  };

  it("matches synonyms with zero keyword overlap (vendor bill payable ~ supplier invoice total)", () => {
    const query = "vendor bill amount payable";
    const relevant = "Supplier invoice total due for stationery";
    const unrelated = "Quantum chromodynamics lattice gauge theory seminar";
    // Keyword-only search cannot find the relevant doc: no shared tokens.
    expect(keywordOverlap(query, relevant)).toBe(0);
    const q = embedText(query);
    expect(cosineSimilarity(q, embedText(relevant))).toBeGreaterThan(
      cosineSimilarity(q, embedText(unrelated)),
    );
    expect(cosineSimilarity(q, embedText(relevant))).toBeGreaterThan(0.15);
  });

  it("ranks the semantically related document first among candidates", () => {
    const query = "client receipt for office stationery and printer ink";
    const docs = [
      "Cement brick steel construction materials delivery challan",
      "Customer invoice: paper toner cartridge folder from Dhaka Office Supplies",
      "Salary payroll bonus allowance for December staff",
      "Electricity utility power bill for the office building",
    ];
    const q = embedText(query);
    const ranked = docs
      .map((d, i) => ({ i, s: cosineSimilarity(q, embedText(d)) }))
      .sort((a, b) => b.s - a.s);
    expect(ranked[0].i).toBe(1);
  });

  it("unifies inflections via stemming", () => {
    const a = embedText("invoices payments supplies");
    const b = embedText("invoice payment supply");
    expect(cosineSimilarity(a, b)).toBeGreaterThan(0.8);
  });
});
