import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import * as XLSX from "xlsx";
import { config } from "../config";
import type { ExtractedDocument } from "../types";
import { ocrImage, type OcrRecognizer } from "./ocr";

const execFileAsync = promisify(execFile);

export class CorruptDocumentError extends Error {}

export interface OcrChunkPlan {
  index: number;
  pageFrom: number; // 1-based, inclusive
  pageTo: number; // 1-based, inclusive
}

export interface OcrProgress {
  chunkIndex: number;
  totalChunks: number;
  pageFrom: number;
  pageTo: number;
  pagesDone: number;
  totalPages: number;
  status: "chunk_done" | "chunk_failed";
  text?: string;
  error?: string;
}

export interface ProcessOptions {
  recognize?: OcrRecognizer;
  onOcrProgress?: (p: OcrProgress) => void | Promise<void>;
  ocrMaxPages?: number;
  ocrChunkPages?: number;
  ocrDpi?: number;
}

/**
 * Plan page-range OCR chunks for a scanned PDF. A 1000-page document with
 * the default 25-page chunk becomes 40 chunks, each rendered/OCR'd and
 * cleaned up independently, so memory stays bounded by one chunk and a
 * failed chunk can be retried without redoing the whole document.
 */
export function planOcrChunks(
  totalPages: number,
  chunkPages: number,
  maxPages: number,
): OcrChunkPlan[] {
  const limit = Math.max(0, Math.min(totalPages, maxPages));
  const size = Math.max(1, chunkPages);
  const chunks: OcrChunkPlan[] = [];
  for (let from = 1, i = 0; from <= limit; from += size, i++) {
    chunks.push({ index: i, pageFrom: from, pageTo: Math.min(limit, from + size - 1) });
  }
  return chunks;
}

async function extractPdfText(buffer: Buffer): Promise<{ text: string; pages: number }> {
  // pdfjs-dist legacy build runs in Node without a DOM canvas for text extraction.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  let doc;
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(buffer),
      standardFontDataUrl: path.join(
        process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts",
      ) + path.sep,
    }).promise;
  } catch (e) {
    throw new CorruptDocumentError(
      `PDF could not be parsed: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  const parts: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    let lastY: number | null = null;
    let line = "";
    const lines: string[] = [];
    for (const item of content.items) {
      if (!("str" in item)) continue;
      const y = Math.round(item.transform[5]);
      if (lastY !== null && Math.abs(y - lastY) > 2) {
        lines.push(line.trim());
        line = "";
      }
      line += (line && !line.endsWith(" ") ? "  " : "") + item.str;
      lastY = y;
    }
    if (line.trim()) lines.push(line.trim());
    parts.push(lines.join("\n"));
  }
  return { text: parts.join("\n\n"), pages: doc.numPages };
}

/**
 * OCR a scanned PDF in page-range chunks: render only one chunk with
 * pdftoppm, OCR its pages one at a time (deleting each image right after
 * use), report progress, then move on. Chunk failures are retried once and
 * then recorded as warnings so the rest of the document still completes.
 */
async function ocrPdfChunked(
  buffer: Buffer,
  pages: number,
  opts: ProcessOptions,
): Promise<{ text: string; warnings: string[]; chunksDone: number; totalChunks: number }> {
  const maxPages = opts.ocrMaxPages ?? config.ocrMaxPages;
  const chunkPages = opts.ocrChunkPages ?? config.ocrChunkPages;
  const dpi = opts.ocrDpi ?? config.ocrDpi;
  const chunks = planOcrChunks(pages, chunkPages, maxPages);
  const warnings: string[] = [];
  if (pages > maxPages)
    warnings.push(
      `OCR safety ceiling reached: processed first ${maxPages} of ${pages} pages (raise OCR_MAX_PAGES).`,
    );
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "docintel-"));
  const texts: string[] = [];
  let chunksDone = 0;
  let pagesDone = 0;
  try {
    const pdfPath = path.join(tmp, "input.pdf");
    await fs.writeFile(pdfPath, buffer);
    for (const chunk of chunks) {
      let lastError: unknown = null;
      let chunkText: string | null = null;
      for (let attempt = 0; attempt < 2 && chunkText === null; attempt++) {
        try {
          const prefix = path.join(tmp, `chunk${chunk.index}`);
          await execFileAsync("pdftoppm", [
            "-png", "-r", String(dpi),
            "-f", String(chunk.pageFrom), "-l", String(chunk.pageTo),
            pdfPath, prefix,
          ]);
          const files = (await fs.readdir(tmp))
            .filter((f) => f.startsWith(`chunk${chunk.index}-`) && f.endsWith(".png"))
            .sort();
          const pageTexts: string[] = [];
          for (const f of files) {
            const filePath = path.join(tmp, f);
            pageTexts.push(await ocrImage(await fs.readFile(filePath), opts.recognize));
            await fs.rm(filePath, { force: true }); // memory/disk-safe cleanup
          }
          chunkText = pageTexts.join("\n\n");
        } catch (e) {
          lastError = e;
        }
      }
      pagesDone += chunk.pageTo - chunk.pageFrom + 1;
      if (chunkText === null) {
        const message = lastError instanceof Error ? lastError.message : String(lastError);
        warnings.push(
          `OCR chunk ${chunk.index + 1}/${chunks.length} (pages ${chunk.pageFrom}-${chunk.pageTo}) failed after retry: ${message}`,
        );
        await opts.onOcrProgress?.({
          chunkIndex: chunk.index, totalChunks: chunks.length,
          pageFrom: chunk.pageFrom, pageTo: chunk.pageTo,
          pagesDone, totalPages: Math.min(pages, maxPages),
          status: "chunk_failed", error: message,
        });
      } else {
        chunksDone++;
        texts.push(chunkText);
        await opts.onOcrProgress?.({
          chunkIndex: chunk.index, totalChunks: chunks.length,
          pageFrom: chunk.pageFrom, pageTo: chunk.pageTo,
          pagesDone, totalPages: Math.min(pages, maxPages),
          status: "chunk_done", text: chunkText,
        });
      }
    }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
  return { text: texts.join("\n\n"), warnings, chunksDone, totalChunks: chunks.length };
}

export async function processPdf(
  buffer: Buffer,
  opts: ProcessOptions = {},
): Promise<ExtractedDocument> {
  if (!buffer.subarray(0, 5).toString("latin1").startsWith("%PDF")) {
    throw new CorruptDocumentError("File does not start with a PDF header.");
  }
  const { text, pages } = await extractPdfText(buffer);
  const warnings: string[] = [];
  const charsPerPage = pages ? text.replace(/\s/g, "").length / pages : 0;
  if (charsPerPage < 40) {
    // Likely scanned/image-only PDF: chunked OCR over the full page range.
    try {
      const ocr = await ocrPdfChunked(buffer, pages, opts);
      warnings.push(...ocr.warnings);
      if (ocr.text.trim()) {
        return {
          text: ocr.text, pageCount: pages, sheetNames: [], structuredRows: [],
          method: `pdf-ocr-chunked (${ocr.chunksDone}/${ocr.totalChunks} chunks)`,
          warnings,
        };
      }
      warnings.push("OCR produced no text for scanned PDF.");
    } catch (e) {
      warnings.push(
        `Scanned-PDF OCR unavailable (${e instanceof Error ? e.message : e}); ` +
          "install poppler-utils (pdftoppm) for scanned PDF OCR.",
      );
    }
  }
  return {
    text, pageCount: pages, sheetNames: [], structuredRows: [],
    method: "pdf-text", warnings,
  };
}

export async function processImage(
  buffer: Buffer,
  recognize?: OcrRecognizer,
): Promise<ExtractedDocument> {
  try {
    const text = await ocrImage(buffer, recognize);
    return {
      text, pageCount: 1, sheetNames: [], structuredRows: [],
      method: "image-ocr", warnings: text.trim() ? [] : ["OCR produced no text."],
    };
  } catch (e) {
    throw new CorruptDocumentError(
      `Image could not be decoded/OCR-processed: ${e instanceof Error ? e.message : e}`,
    );
  }
}

export function processSpreadsheet(buffer: Buffer): ExtractedDocument {
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(buffer, { type: "buffer", cellDates: true });
  } catch (e) {
    throw new CorruptDocumentError(
      `Spreadsheet could not be parsed: ${e instanceof Error ? e.message : e}`,
    );
  }
  const rows: Record<string, unknown>[] = [];
  const textParts: string[] = [];
  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName];
    const sheetRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: null,
    });
    rows.push(...sheetRows);
    textParts.push(
      `Sheet: ${sheetName}\n` +
        XLSX.utils.sheet_to_csv(sheet),
    );
  }
  return {
    text: textParts.join("\n\n"),
    pageCount: null,
    sheetNames: wb.SheetNames,
    structuredRows: rows,
    method: "spreadsheet",
    warnings: rows.length ? [] : ["Spreadsheet contains no data rows."],
  };
}

export async function processDocument(
  buffer: Buffer,
  extension: string,
  opts: ProcessOptions | OcrRecognizer = {},
): Promise<ExtractedDocument> {
  const options: ProcessOptions =
    typeof opts === "function" ? { recognize: opts } : opts;
  const recognize = options.recognize;
  switch (extension) {
    case "pdf":
      return processPdf(buffer, options);
    case "jpg":
    case "jpeg":
    case "png":
    case "tif":
    case "tiff":
      return processImage(buffer, recognize);
    case "xlsx":
    case "xls":
    case "csv":
      return processSpreadsheet(buffer);
    default:
      throw new CorruptDocumentError(`Unsupported file type: .${extension}`);
  }
}
