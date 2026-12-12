import fs from "node:fs/promises";
import { pool } from "./db";
import { processDocument } from "./extractors/documents";
import {
  extractInvoiceFromRows,
  extractInvoiceFromText,
} from "./extractors/invoice";
import { llmFillMissing } from "./extractors/llm";
import { needsReview, validateInvoice } from "./extractors/validation";
import {
  addHistory, findDuplicateInvoice, getDocument, markFailed, saveOcrChunk, saveResult,
} from "./repository";

export async function processOneDocument(documentId: string): Promise<void> {
  const doc = await getDocument(documentId);
  if (!doc) throw new Error(`Document ${documentId} not found`);
  await addHistory(documentId, "processing_started", {});
  const started = Date.now();
  try {
    const buffer = await fs.readFile(doc.storagePath);
    const extracted = await processDocument(buffer, doc.extension, {
      // Persist each OCR chunk (text + status) and a progress history event,
      // so a ~1000-page scanned PDF is auditable and chunk-retryable.
      onOcrProgress: async (p) => {
        await saveOcrChunk(
          documentId,
          { index: p.chunkIndex, pageFrom: p.pageFrom, pageTo: p.pageTo },
          p.status === "chunk_done" ? "done" : "failed",
          p.text ?? null,
          p.error ?? null,
        ).catch(() => undefined);
        await addHistory(documentId, "ocr_progress", {
          chunk: p.chunkIndex + 1,
          totalChunks: p.totalChunks,
          pages: `${p.pageFrom}-${p.pageTo}`,
          pagesDone: p.pagesDone,
          totalPages: p.totalPages,
          status: p.status,
        }).catch(() => undefined);
      },
    });
    let invoice =
      extractInvoiceFromRows(extracted.structuredRows) ??
      extractInvoiceFromText(extracted.text);
    invoice = await llmFillMissing(extracted.text, invoice);
    const duplicateOf = await findDuplicateInvoice(
      invoice.supplierName, invoice.invoiceNumber, documentId,
    );
    const issues = validateInvoice(invoice, { duplicateOf });
    for (const w of extracted.warnings) {
      issues.push({ code: "PROCESSING_WARNING", severity: "warning", field: null, message: w });
    }
    const review = needsReview(issues);
    await saveResult(documentId, {
      status: review ? "needs_review" : "completed",
      pageCount: extracted.pageCount,
      text: extracted.text,
      invoice, issues, needsReview: review,
    });
    await addHistory(documentId, "processing_completed", {
      method: extracted.method, ms: Date.now() - started,
      issues: issues.map((i) => i.code),
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await markFailed(documentId, message);
    await addHistory(documentId, "processing_failed", { error: message });
    throw e;
  }
}

/**
 * Durable DB-backed queue worker step: claim one due job with
 * FOR UPDATE SKIP LOCKED so multiple worker processes are safe.
 * (BullMQ/Redis can replace this claim loop; the job table contract stays.)
 */
export async function runNextJob(): Promise<boolean> {
  const client = await pool.connect();
  let job: { id: string; document_id: string; attempts: number } | undefined;
  try {
    await client.query("BEGIN");
    const res = await client.query(
      `SELECT id, document_id, attempts FROM processing_jobs
        WHERE status='queued' AND run_after <= now()
        ORDER BY created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED`,
    );
    job = res.rows[0];
    if (!job) {
      await client.query("COMMIT");
      return false;
    }
    await client.query(
      `UPDATE processing_jobs SET status='running', attempts=attempts+1, updated_at=now() WHERE id=$1`,
      [job.id],
    );
    await client.query(
      `UPDATE documents SET status='processing', updated_at=now() WHERE id=$1`,
      [job.document_id],
    );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
  try {
    await processOneDocument(job.document_id);
    await pool.query(
      `UPDATE processing_jobs SET status='done', last_error=NULL, updated_at=now() WHERE id=$1`,
      [job.id],
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // Corrupt/unsupported files fail terminally; transient errors retry up to 3 attempts.
    const terminal = /could not be parsed|does not start|Unsupported|could not be decoded/i.test(message);
    if (!terminal && job.attempts + 1 < 3) {
      await pool.query(
        `UPDATE processing_jobs SET status='queued', last_error=$2,
           run_after=now() + interval '5 seconds', updated_at=now() WHERE id=$1`,
        [job.id, message.slice(0, 500)],
      );
    } else {
      await pool.query(
        `UPDATE processing_jobs SET status='failed', last_error=$2, updated_at=now() WHERE id=$1`,
        [job.id, message.slice(0, 500)],
      );
    }
  }
  return true;
}

let kicking = false;
/** In-process kick so the demo works without a separate worker process. */
export function kickWorker(): void {
  if (kicking) return;
  kicking = true;
  void (async () => {
    try {
      while (await runNextJob()) { /* drain queue */ }
    } catch (e) {
      console.error("worker kick failed", e);
    } finally {
      kicking = false;
    }
  })();
}
