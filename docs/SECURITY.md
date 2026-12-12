# Security Notes

- **Upload validation**: extension allow-list, per-file size cap, per-request
  file-count cap, and magic-byte checks so content must match its extension.
- **Storage**: files are stored under random UUID names outside the public
  web root; original filenames are never used as paths (no traversal).
- **SQL**: all queries are parameterized; no string-built SQL with user input.
- **API auth**: optional `API_KEY` (`x-api-key` header) for the assessment.
  Production must add user accounts, roles, rate limiting and tenant isolation.
- **Secrets**: only via environment variables (`.env`, git-ignored);
  `.env.example` contains no real values. BYOK LLM keys are never logged
  or returned by the API.
- **Failure isolation**: corrupt/malicious documents fail their own job with
  a recorded error; they cannot crash the API or other jobs.
- **Auditability**: processing history and manual corrections (old/new
  values) are recorded per document.
- **Known gaps for production**: antivirus scanning of uploads, encryption
  at rest for stored files, signed download URLs, and per-user authorization
  on document access.
