import { pool, query } from "./db";
import { cosineSimilarity, embedTextAsync } from "./embedding";
import type { DocumentRecord, InvoiceData, ReconciliationReport, ValidationIssue } from "./types";

interface Row {
  id: string; original_name: string; mime_type: string; extension: string;
  size_bytes: string; sha256: string; storage_path: string; status: DocumentRecord["status"];
  page_count: number | null; extracted_text: string | null; invoice: InvoiceData | null;
  validation_issues: ValidationIssue[]; needs_review: boolean; error_message: string | null;
  created_at: Date; updated_at: Date;
}

export const toRecord = (r: Row): DocumentRecord => ({
  id: r.id, originalName: r.original_name, mimeType: r.mime_type,
  extension: r.extension, sizeBytes: Number(r.size_bytes), sha256: r.sha256,
  status: r.status, pageCount: r.page_count, extractedText: r.extracted_text,
  invoice: r.invoice, validationIssues: r.validation_issues ?? [],
  needsReview: r.needs_review, errorMessage: r.error_message,
  createdAt: new Date(r.created_at).toISOString(),
  updatedAt: new Date(r.updated_at).toISOString(),
});

export async function createDocument(input: {
  originalName: string; mimeType: string; extension: string;
  sizeBytes: number; sha256: string; storagePath: string;
}): Promise<DocumentRecord> {
  const rows = await query<Row>(
    `INSERT INTO documents (original_name, mime_type, extension, size_bytes, sha256, storage_path)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [input.originalName, input.mimeType, input.extension, input.sizeBytes, input.sha256, input.storagePath],
  );
  await enqueueJob(rows[0].id);
  await addHistory(rows[0].id, "uploaded", { name: input.originalName });
  return toRecord(rows[0]);
}

export async function enqueueJob(documentId: string): Promise<void> {
  await query(`INSERT INTO processing_jobs (document_id) VALUES ($1)`, [documentId]);
  await query(
    `UPDATE documents SET status='queued', error_message=NULL, updated_at=now() WHERE id=$1`,
    [documentId],
  );
}

export async function addHistory(
  documentId: string, event: string, detail: Record<string, unknown> = {},
): Promise<void> {
  await query(
    `INSERT INTO processing_history (document_id, event, detail) VALUES ($1,$2,$3)`,
    [documentId, event, JSON.stringify(detail)],
  );
}

export async function getDocument(id: string): Promise<(DocumentRecord & { storagePath: string }) | null> {
  const rows = await query<Row>(`SELECT * FROM documents WHERE id=$1`, [id]);
  return rows[0] ? { ...toRecord(rows[0]), storagePath: rows[0].storage_path } : null;
}

export async function listDocuments(limit = 100): Promise<DocumentRecord[]> {
  const rows = await query<Row>(
    `SELECT * FROM documents ORDER BY created_at DESC LIMIT $1`, [limit],
  );
  return rows.map(toRecord);
}

export async function findDuplicateInvoice(
  supplier: string | null, invoiceNumber: string | null, excludeId: string,
): Promise<string | null> {
  if (!invoiceNumber) return null;
  const rows = await query<{ id: string }>(
    `SELECT id FROM documents
      WHERE id <> $1 AND invoice->>'invoiceNumber' = $2
        AND ($3::text IS NULL OR lower(coalesce(invoice->>'supplierName','')) = lower($3))
        AND status IN ('completed','needs_review')
      ORDER BY created_at ASC LIMIT 1`,
    [excludeId, invoiceNumber, supplier],
  );
  return rows[0]?.id ?? null;
}

export async function saveResult(
  id: string,
  input: {
    status: DocumentRecord["status"]; pageCount: number | null; text: string;
    invoice: InvoiceData; issues: ValidationIssue[]; needsReview: boolean;
  },
): Promise<void> {
  const embedding = await embedTextAsync(
    [input.text, JSON.stringify(input.invoice)].join("\n").slice(0, 20000),
  );
  const client = await pool.connect();
  try {
    const col = await client.query(
      `SELECT data_type, udt_name FROM information_schema.columns
        WHERE table_name='documents' AND column_name='embedding'`,
    );
    const isVector = col.rows[0]?.udt_name === "vector";
    await client.query(
      `UPDATE documents SET status=$2, page_count=$3, extracted_text=$4, invoice=$5::jsonb,
         validation_issues=$6::jsonb, needs_review=$7, error_message=NULL,
         embedding=$8${isVector ? "::vector" : ""},
         search_tsv = to_tsvector('simple', coalesce($4,'') || ' ' || coalesce($5::jsonb::text,'')),
         updated_at=now()
       WHERE id=$1`,
      [
        id, input.status, input.pageCount, input.text, JSON.stringify(input.invoice),
        JSON.stringify(input.issues), input.needsReview,
        isVector ? `[${embedding.join(",")}]` : embedding,
      ],
    );
  } finally {
    client.release();
  }
}

export async function markFailed(id: string, message: string): Promise<void> {
  await query(
    `UPDATE documents SET status='failed', error_message=$2, needs_review=true, updated_at=now() WHERE id=$1`,
    [id, message.slice(0, 1000)],
  );
}

export async function applyCorrections(
  id: string, invoice: InvoiceData, issues: ValidationIssue[],
  changes: { field: string; oldValue: unknown; newValue: unknown }[],
): Promise<void> {
  await query(
    `UPDATE documents SET invoice=$2::jsonb, validation_issues=$3::jsonb, needs_review=$4,
       status=CASE WHEN status IN ('completed','needs_review')
                   THEN (CASE WHEN $4 THEN 'needs_review' ELSE 'completed' END)
                   ELSE status END,
       search_tsv = to_tsvector('simple', coalesce(extracted_text,'') || ' ' || $2::jsonb::text),
       updated_at=now() WHERE id=$1`,
    [id, JSON.stringify(invoice), JSON.stringify(issues), issues.length > 0],
  );
  for (const c of changes) {
    await query(
      `INSERT INTO corrections (document_id, field, old_value, new_value) VALUES ($1,$2,$3,$4)`,
      [id, c.field, JSON.stringify(c.oldValue ?? null), JSON.stringify(c.newValue ?? null)],
    );
  }
  await addHistory(id, "manual_correction", { fields: changes.map((c) => c.field) });
}

export interface SearchHit extends DocumentRecord { score: number | null }

export async function keywordSearch(q: string, limit = 20): Promise<SearchHit[]> {
  const rows = await query<Row & { rank: number }>(
    `SELECT *, ts_rank(search_tsv, plainto_tsquery('simple', $1)) AS rank
       FROM documents
      WHERE search_tsv @@ plainto_tsquery('simple', $1)
         OR original_name ILIKE '%' || $1 || '%'
         OR invoice->>'invoiceNumber' ILIKE '%' || $1 || '%'
      ORDER BY rank DESC, created_at DESC LIMIT $2`,
    [q, limit],
  );
  return rows.map((r) => ({ ...toRecord(r), score: r.rank }));
}

export async function semanticSearch(q: string, limit = 20): Promise<SearchHit[]> {
  const embedding = await embedTextAsync(q);
  const col = await query<{ udt_name: string }>(
    `SELECT udt_name FROM information_schema.columns
      WHERE table_name='documents' AND column_name='embedding'`,
  );
  if (col[0]?.udt_name === "vector") {
    const rows = await query<Row & { score: number }>(
      `SELECT *, 1 - (embedding <=> $1::vector) AS score
         FROM documents WHERE embedding IS NOT NULL
        ORDER BY embedding <=> $1::vector LIMIT $2`,
      [`[${embedding.join(",")}]`, limit],
    );
    return rows.map((r) => ({ ...toRecord(r), score: r.score }));
  }
  const rows = await query<Row & { embedding: number[] | null }>(
    `SELECT * FROM documents WHERE embedding IS NOT NULL ORDER BY created_at DESC LIMIT 500`,
  );
  return rows
    .map((r) => ({
      ...toRecord(r),
      score: r.embedding ? cosineSimilarity(embedding, r.embedding) : 0,
    }))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, limit);
}

export async function getHistory(id: string) {
  return query(
    `SELECT event, detail, created_at FROM processing_history
      WHERE document_id=$1 ORDER BY created_at ASC`, [id],
  );
}


export async function saveReconciliation(
  report: ReconciliationReport,
): Promise<ReconciliationReport> {
  const rows = await query<{ id: string; created_at: Date }>(
    `INSERT INTO reconciliations (left_document_id, right_document_id, status, score, report)
     VALUES ($1,$2,$3,$4,$5::jsonb) RETURNING id, created_at`,
    [
      report.left.id,
      report.right.id,
      report.summary.status,
      report.summary.score,
      JSON.stringify(report),
    ],
  );
  const saved = {
    ...report,
    id: rows[0].id,
    createdAt: new Date(rows[0].created_at).toISOString(),
  };
  await addHistory(report.left.id, "cross_verified", {
    against: report.right.id,
    againstName: report.right.originalName,
    score: report.summary.score,
    status: report.summary.status,
    reconciliationId: saved.id,
  });
  await addHistory(report.right.id, "cross_verified", {
    against: report.left.id,
    againstName: report.left.originalName,
    score: report.summary.score,
    status: report.summary.status,
    reconciliationId: saved.id,
  });
  return saved;
}

export async function getReconciliation(id: string): Promise<ReconciliationReport | null> {
  const rows = await query<{ id: string; report: ReconciliationReport; created_at: Date }>(
    `SELECT id, report, created_at FROM reconciliations WHERE id=$1`,
    [id],
  );
  if (!rows[0]) return null;
  return {
    ...rows[0].report,
    id: rows[0].id,
    createdAt: new Date(rows[0].created_at).toISOString(),
  };
}

export async function listReconciliations(limit = 20): Promise<ReconciliationReport[]> {
  const rows = await query<{ id: string; report: ReconciliationReport; created_at: Date }>(
    `SELECT id, report, created_at FROM reconciliations ORDER BY created_at DESC LIMIT $1`,
    [limit],
  );
  return rows.map((r) => ({
    ...r.report,
    id: r.id,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

/** Persist one OCR chunk result so large-PDF OCR is resumable/auditable. */
export async function saveOcrChunk(
  documentId: string,
  chunk: { index: number; pageFrom: number; pageTo: number },
  status: "done" | "failed",
  text: string | null,
  error: string | null,
): Promise<void> {
  await query(
    `INSERT INTO ocr_chunks (document_id, chunk_index, page_from, page_to, status, attempts, text, last_error, updated_at)
     VALUES ($1,$2,$3,$4,$5,1,$6,$7,now())
     ON CONFLICT (document_id, chunk_index) DO UPDATE
       SET status=EXCLUDED.status, attempts=ocr_chunks.attempts+1,
           text=EXCLUDED.text, last_error=EXCLUDED.last_error, updated_at=now()`,
    [documentId, chunk.index, chunk.pageFrom, chunk.pageTo, status, text, error],
  );
}

export async function getOcrChunks(documentId: string) {
  return query(
    `SELECT chunk_index, page_from, page_to, status, attempts, last_error, updated_at
       FROM ocr_chunks WHERE document_id=$1 ORDER BY chunk_index ASC`,
    [documentId],
  );
}
