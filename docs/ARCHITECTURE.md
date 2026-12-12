# Architecture

```mermaid
flowchart LR
  U[User / API client] -->|multi-file upload| API[Next.js REST API]
  UI[Next.js dashboard] --> API
  API -->|validate magic bytes, size| STORE[(File storage)]
  API -->|insert document + job| DB[(PostgreSQL)]
  API -. kick .-> W[Queue worker<br/>in-process or standalone]
  W -->|claim job SKIP LOCKED| DB
  W --> PROC{Document processor}
  PROC -->|digital PDF| PDF[pdf.js text]
  PROC -->|scanned PDF| POP[pdftoppm render<br/>25-page chunks] --> OCR[Tesseract.js OCR]
  OCR -->|chunk text + progress| DB
  PROC -->|JPG/PNG/TIFF| PRE[sharp preprocess] --> OCR
  PROC -->|XLSX/XLS/CSV| XLS[SheetJS parser]
  PDF --> EXT[Invoice extraction<br/>rules + optional BYOK LLM]
  OCR --> EXT
  XLS --> EXT
  EXT --> VAL[Validation<br/>missing / duplicate / arithmetic]
  VAL -->|text, JSON, issues, embedding, tsvector| DB
  API -->|keyword tsvector / semantic pgvector| DB
  UI -->|cross-verify two docs| REC[Reconciliation<br/>field-by-field report] --> DB
```

## Flow

1. Upload validates extension, size and magic bytes, stores the file under a
   random name, inserts a `documents` row and a `processing_jobs` row, and
   returns `202` immediately.
2. A worker claims the job (`FOR UPDATE SKIP LOCKED`), marks the document
   `processing`, and runs the format-specific pipeline.
3. Extraction produces structured invoice JSON (missing = `null`);
   validation adds issues and sets `completed` or `needs_review`.
   Corrupt files end as `failed` with a recorded error; transient errors
   retry up to 3 attempts with backoff.
4. Results, extracted text, issues, history and a 384-dim concept-expanded
   embedding (stemming + synonym thesaurus; optional transformer adapter)
   are stored; keyword (`tsvector`) and semantic (pgvector / cosine
   fallback) search read from the same tables. Scanned PDFs are OCR'd in
   persisted 25-page chunks (`ocr_chunks` + `ocr_progress` history), so a
   ~1000-page document is 40 bounded, retryable chunk jobs.
5. Cross-verification (`POST /api/reconcile`) reconciles any two processed
   documents field-by-field and stores the report in `reconciliations`.
6. Manual corrections are audited in `corrections`, re-validated, and can
   move a document back to `completed`. Failed documents can be requeued.

## Scaling notes

- Stateless API + multiple worker processes against one PostgreSQL queue.
- Object storage (S3-compatible) replaces local `STORAGE_DIR` in production.
- Chunk-level OCR parallelism within one document (chunks already persist
  independently, so they can be claimed by multiple workers).
- Transformer embeddings via `EMBEDDING_PROVIDER=transformer` (implemented
  adapter, local concept embedding remains the zero-config default).
