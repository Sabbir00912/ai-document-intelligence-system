import { pool } from "./db";
import { EMBEDDING_DIM } from "./embedding";

/**
 * Idempotent migration. Uses pgvector `vector(384)` when the extension is
 * available on the server; otherwise falls back to `double precision[]`
 * with cosine similarity computed in the application (documented honestly
 * in README). The rest of the schema is identical either way.
 */
export async function migrate(): Promise<{ pgvector: boolean }> {
  const client = await pool.connect();
  try {
    let pgvector = false;
    try {
      await client.query("CREATE EXTENSION IF NOT EXISTS vector");
      pgvector = true;
    } catch {
      pgvector = false;
    }
    const embeddingType = pgvector ? `vector(${EMBEDDING_DIM})` : "double precision[]";
    await client.query(`
      CREATE TABLE IF NOT EXISTS documents (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        original_name text NOT NULL,
        mime_type text NOT NULL DEFAULT '',
        extension text NOT NULL,
        size_bytes bigint NOT NULL,
        sha256 text NOT NULL,
        storage_path text NOT NULL,
        status text NOT NULL DEFAULT 'queued'
          CHECK (status IN ('queued','processing','completed','needs_review','failed')),
        page_count integer,
        extracted_text text,
        invoice jsonb,
        validation_issues jsonb NOT NULL DEFAULT '[]'::jsonb,
        needs_review boolean NOT NULL DEFAULT false,
        error_message text,
        embedding ${embeddingType},
        search_tsv tsvector,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS documents_sha256_idx ON documents(sha256);
      CREATE INDEX IF NOT EXISTS documents_status_idx ON documents(status);
      CREATE INDEX IF NOT EXISTS documents_search_tsv_idx ON documents USING gin(search_tsv);
      CREATE INDEX IF NOT EXISTS documents_invoice_number_idx
        ON documents ((invoice->>'invoiceNumber'));
      CREATE TABLE IF NOT EXISTS processing_jobs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        status text NOT NULL DEFAULT 'queued'
          CHECK (status IN ('queued','running','done','failed')),
        attempts integer NOT NULL DEFAULT 0,
        last_error text,
        run_after timestamptz NOT NULL DEFAULT now(),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS jobs_queue_idx
        ON processing_jobs(status, run_after, created_at);
      CREATE TABLE IF NOT EXISTS processing_history (
        id bigserial PRIMARY KEY,
        document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        event text NOT NULL,
        detail jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS history_document_idx
        ON processing_history(document_id, created_at);
      CREATE TABLE IF NOT EXISTS reconciliations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        left_document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        right_document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        status text NOT NULL,
        score numeric NOT NULL,
        report jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS reconciliations_pair_idx
        ON reconciliations(left_document_id, right_document_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS ocr_chunks (
        id bigserial PRIMARY KEY,
        document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        chunk_index integer NOT NULL,
        page_from integer NOT NULL,
        page_to integer NOT NULL,
        status text NOT NULL DEFAULT 'queued'
          CHECK (status IN ('queued','running','done','failed')),
        attempts integer NOT NULL DEFAULT 0,
        text text,
        last_error text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (document_id, chunk_index)
      );
      CREATE INDEX IF NOT EXISTS ocr_chunks_document_idx
        ON ocr_chunks(document_id, chunk_index);
      CREATE TABLE IF NOT EXISTS corrections (
        id bigserial PRIMARY KEY,
        document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        field text NOT NULL,
        old_value jsonb,
        new_value jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    if (pgvector) {
      await client.query(`
        CREATE INDEX IF NOT EXISTS documents_embedding_idx
          ON documents USING ivfflat (embedding vector_cosine_ops) WITH (lists = 10);
      `).catch(() => undefined); // index needs rows on some builds; search still works
    }
    return { pgvector };
  } finally {
    client.release();
  }
}
