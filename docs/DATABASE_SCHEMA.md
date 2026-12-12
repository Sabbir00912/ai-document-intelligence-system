# Database Schema (PostgreSQL)

Migration: `src/lib/schema.ts` (`npm run db:migrate`, idempotent).
`embedding` is `vector(384)` with an IVFFlat cosine index when pgvector is
available, otherwise `double precision[]` with application-side cosine.

```mermaid
erDiagram
  documents ||--o{ processing_jobs : has
  documents ||--o{ processing_history : has
  documents ||--o{ corrections : has
  documents ||--o{ ocr_chunks : "OCR page-range chunks"
  documents ||--o{ reconciliations : "cross-verified as left/right"
  documents {
    uuid id PK
    text original_name
    text mime_type
    text extension
    bigint size_bytes
    text sha256
    text storage_path
    text status "queued|processing|completed|needs_review|failed"
    int page_count
    text extracted_text
    jsonb invoice "structured extraction result"
    jsonb validation_issues
    boolean needs_review
    text error_message
    vector embedding "384-dim (or float array fallback)"
    tsvector search_tsv
    timestamptz created_at
    timestamptz updated_at
  }
  processing_jobs {
    uuid id PK
    uuid document_id FK
    text status "queued|running|done|failed"
    int attempts
    text last_error
    timestamptz run_after
    timestamptz created_at
    timestamptz updated_at
  }
  processing_history {
    bigint id PK
    uuid document_id FK
    text event
    jsonb detail
    timestamptz created_at
  }
  corrections {
    bigint id PK
    uuid document_id FK
    text field
    jsonb old_value
    jsonb new_value
    timestamptz created_at
  }
  ocr_chunks {
    bigint id PK
    uuid document_id FK
    int chunk_index
    int page_from
    int page_to
    text status "queued|running|done|failed"
    int attempts
    text text "OCR text of this chunk"
    text last_error
  }
  reconciliations {
    uuid id PK
    uuid left_document_id FK
    uuid right_document_id FK
    text status "matched|partial_match|mismatch|insufficient_data"
    numeric score "0-100 weighted match"
    jsonb report "field + line-item comparisons"
    timestamptz created_at
  }
```

Indexes: `documents(sha256)`, `documents(status)`, GIN on `search_tsv`,
expression index on `invoice->>'invoiceNumber'`, IVFFlat on `embedding`
(pgvector only), queue index on `processing_jobs(status, run_after, created_at)`,
`ocr_chunks(document_id, chunk_index)` (unique), and
`reconciliations(left_document_id, right_document_id, created_at DESC)`.
