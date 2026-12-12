# AI-Powered Document Intelligence System

Assessment project: ingest business documents (invoices/receipts) in many
formats, extract structured invoice data, validate it, flag problems for
human review, and make everything searchable through a REST API and web UI.

**No paid API is required.** OCR runs locally (Tesseract.js/WASM), extraction
is deterministic and auditable, and an optional bring-your-own-key (BYOK)
OpenAI-compatible LLM adapter can fill fields the rules leave empty.

## Features

- **Multi-file upload**: PDF, JPG, PNG, TIFF, XLSX, XLS, CSV (magic-byte
  checked, size/count limited).
- **Document processing**: digital-PDF text extraction (pdf.js, multi-page),
  scanned-PDF OCR via poppler `pdftoppm` + Tesseract in **page-range chunks**
  (default 25 pages/chunk, safety ceiling 2000 pages — covers the ~1000-page
  scenario; each chunk is rendered, OCR'd, persisted to `ocr_chunks` with a
  progress history event, retried once on failure, and its page images are
  deleted immediately, so memory stays bounded by one chunk), image OCR with
  sharp preprocessing (rotate/grayscale/normalise/upscale), spreadsheet
  parsing with multiple sheets (SheetJS). Corrupt/unsupported files fail
  safely with a recorded error instead of crashing the pipeline.
- **Invoice extraction → JSON**: invoice number, date, supplier, customer,
  subtotal, tax, total, currency, line items, per-field confidence.
  Missing/uncertain values stay `null` — never invented.
- **Validation**: missing fields, invalid numbers, duplicate invoices
  (same supplier + number), subtotal + tax ≠ total, line-item arithmetic,
  line-items ≠ subtotal, low-confidence flags → `needs_review`.
- **Cross-verification (pairwise reconciliation)**: compare any two processed
  documents — PDF↔PDF, PDF↔Excel/CSV, image↔spreadsheet — field-by-field
  (invoice number/date, supplier, customer, subtotal, tax, total, currency,
  line items) with match/mismatch/missing status, money differences, a
  weighted match score, and stored reportable results (`reconciliations`
  table + history events). Available in the UI and via `POST /api/reconcile`.
- **REST API**: upload, list, detail + history, status polling, manual
  corrections (audited, re-validated), reprocess, keyword & semantic search,
  cross-verification, health check.
- **Background processing**: durable PostgreSQL job queue
  (`FOR UPDATE SKIP LOCKED`, retries with backoff, terminal failure for
  corrupt files). Runs in-process for the demo and as a standalone worker
  (`npm run worker`) for scale; multiple workers are safe.
- **Database & search**: PostgreSQL stores metadata, extracted text,
  structured results, validation issues, processing history and corrections.
  Keyword search uses `tsvector`/GIN. Semantic search uses pgvector
  `vector(384)` when the extension is available and falls back to a
  `double precision[]` column with application-side cosine similarity.
  Embeddings are a local **concept-expanded** representation (stemming +
  business/finance synonym thesaurus + bigrams + char trigrams), so queries
  like "vendor bill amount payable" match a "supplier invoice total due"
  with zero keyword overlap. An optional transformer adapter
  (`EMBEDDING_PROVIDER=transformer`, any OpenAI-compatible `/embeddings`
  endpoint, self-hosted or BYOK) can replace it behind the same 384-dim
  contract, with automatic fallback to the local embedding.
- **Frontend**: Next.js dashboard — multi-upload, live progress polling,
  document inspection, validation issues, manual correction form,
  reprocess, keyword/semantic search, cross-verification panel.
- **Recorded walkthrough**: [`docs/walkthrough.mp4`](docs/walkthrough.mp4)
  (32s, 1280×720 H.264, captioned) recorded from the real running app;
  re-record any time with `scripts/record-walkthrough.mjs`.
- **Tests & evaluation**: Vitest suite (extraction, validation, PDF,
  spreadsheet, OCR incl. real Tesseract, API routes, failure cases,
  embedding, LLM adapter) and a labeled synthetic dataset with a measured
  evaluation report (`evaluation/REPORT.md`).


## UI / design

The frontend follows the supplied **Nightward** design brief, adapted to this
document-intelligence product as **DocWard**: Inter typography, a thick
blackish-indigo frame (`#100c20`) holding a pale grey stage (`#e8e8e8`),
cut-out tabs with concave fillets, a nav pill, lilac/indigo/butter accents,
dark indigo panels for supported formats (marquee) and capability cards
(number tabs, butter hover crossfade), and the working workspace (upload
dropzone, progress, document list, extracted fields/JSON, validation issues,
manual corrections, reprocess, keyword/semantic search) in the same system.
Responsive down to mobile; `prefers-reduced-motion` disables the marquee,
smooth scroll and video looping.

Design assets supplied with the brief (used by link, not re-hosted):
hero loop + poster and service-icon sheet video + still from the Higgsfield
CDN URLs referenced in `src/app/page.tsx`.

## Quick start

Requirements: Node.js ≥ 20, PostgreSQL ≥ 14 (pgvector optional but
recommended), poppler-utils (`pdftoppm`) for scanned-PDF OCR.

```bash
cp .env.example .env          # adjust DATABASE_URL if needed
npm install
npm run db:migrate            # creates DB/tables; enables pgvector if present
npm run samples:generate      # (re)create labeled sample invoices
npm run build && npm run start
# open http://localhost:3000
```

Development: `npm run dev`. Standalone worker: `npm run worker`
(the web process also drains the queue in-process, so the worker is
optional for a single-node demo).

Docker (Postgres + pgvector + app):

```bash
docker compose up --build
```

## API

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/documents` | Multi-file upload (`files` form field, repeatable) → 202 |
| GET | `/api/documents` | List documents |
| GET | `/api/documents/:id` | Detail: extracted text, invoice JSON, issues, history |
| GET | `/api/documents/:id/status` | Processing status polling |
| PATCH | `/api/documents/:id/corrections` | Manual field corrections (audited + re-validated) |
| POST | `/api/documents/:id/reprocess` | Requeue processing (e.g. after failure) |
| GET | `/api/search?q=…&mode=keyword\|semantic` | Search processed documents |
| POST | `/api/reconcile` | Cross-verify two documents `{leftId, rightId}` → stored report |
| GET | `/api/reconcile` / `/api/reconcile/:id` | List / fetch stored reconciliation reports |
| GET | `/api/health` | Liveness + database check |

When `API_KEY` is set, every API route requires header `x-api-key`.
Leave it unset only for local/demo use.

Example:

```bash
curl -F files=@samples/invoice-001.pdf -F files=@samples/invoice-004.xlsx \
  http://localhost:3000/api/documents
curl "http://localhost:3000/api/search?q=Dhaka%20Office%20Supplies&mode=semantic"
```

## Configuration

See `.env.example`: `DATABASE_URL`, `STORAGE_DIR`, `MAX_FILE_BYTES`
(default 100 MB), `MAX_FILES_PER_REQUEST`, `OCR_MAX_PAGES` (scanned-PDF OCR
safety ceiling, default 2000), `OCR_CHUNK_PAGES` (default 25), `OCR_DPI`,
`API_KEY`, optional `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` (BYOK,
OpenAI-compatible), and optional `EMBEDDING_PROVIDER=transformer` +
`EMBEDDING_API_URL` / `EMBEDDING_API_KEY` / `EMBEDDING_MODEL`.

## Testing & evaluation

```bash
npm run typecheck
npm run lint
npm test            # Vitest suite
npm run evaluate    # labeled-dataset metrics → evaluation/report.json + REPORT.md
npm run smoke       # end-to-end against a running server (BASE_URL env)
```

## Project structure

```
src/app/            Next.js UI + REST API routes
src/lib/            config, db, schema/migration, repository, queue processor
src/lib/extractors/ PDF/image/spreadsheet processing, OCR, invoice rules,
                    validation, optional LLM adapter
scripts/            migrate, worker, sample generation, evaluation, smoke
samples/            labeled synthetic invoices + labels.json
tests/              Vitest suite
docs/               architecture, DB schema, AI prompts/disclosure, security,
                    walkthrough video + script
evaluation/         measured evaluation report
```

## Design decisions & honest limitations

- **Queue**: PostgreSQL-backed instead of Redis/BullMQ so the demo needs no
  extra service; the claim loop (`SKIP LOCKED`) is worker-safe and BullMQ
  can replace it without changing the job contract.
- **Embeddings**: local concept-expanded embedding (384-dim: stemming,
  synonym/concept thesaurus, bigrams, char trigrams) so semantic search
  works offline with no model download or paid API and matches synonyms
  keyword search cannot. It is still not a neural sentence-transformer;
  set `EMBEDDING_PROVIDER=transformer` to use a self-hosted/BYOK
  transformer endpoint instead (automatic local fallback). Documents
  processed before an embedding change should be reprocessed to refresh
  their vectors.
- **Extraction**: deterministic, auditable rules first; optional BYOK LLM
  only fills `null` fields and its output is schema-checked. Accuracy on
  arbitrary real-world layouts will be lower than on the labeled samples —
  see `evaluation/REPORT.md` for measured numbers and caveats.
- **Large PDFs (~1000 pages)**: text extraction is page-by-page; scanned-PDF
  OCR runs in persisted page-range chunks (`OCR_CHUNK_PAGES`, default 25;
  ceiling `OCR_MAX_PAGES`, default 2000) with per-chunk progress history,
  one retry per chunk, partial-completion warnings, and immediate temp-image
  cleanup. Verified by chunk-planning tests (1000 pages → 40 chunks) and a
  6-page image-only PDF OCR test; a full 1000-page OCR run was not executed
  in this environment (it is CPU/time-bound, ~40 chunk jobs). Multiple
  worker processes can drain documents in parallel; chunk-level parallelism
  within one document is the next scaling step.
- **Cross-verification** (PDF↔PDF, PDF↔Excel/CSV): implemented as pairwise
  reconciliation over the extracted invoice JSON with stored reports. It
  compares extracted fields, not raw page images, so extraction errors can
  surface as mismatches — which is the point of the review workflow.
- **Auth**: single optional API key for the assessment; production needs
  user accounts/roles and per-tenant isolation.
