# AI Prompts & AI-Assisted Development Disclosure

## Runtime extraction prompt (optional BYOK LLM adapter)

Used only when `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL` are configured.
The deterministic extractor runs first; the LLM may only fill fields left
`null`, and its JSON is schema-checked before merging
(`src/lib/extractors/llm.ts`).

System prompt:

> You extract invoice data from OCR/document text.
> Return ONLY a JSON object with keys: invoiceNumber, invoiceDate (yyyy-mm-dd),
> supplierName, customerName, subtotal, tax, total, currency, lineItems
> (array of {description, quantity, unitPrice, amount}).
> Use null for anything missing or uncertain. Never invent values.

User message: the extracted document text (truncated to 12,000 characters).
Temperature 0, `response_format: json_object`.

## AI-assisted development disclosure

This project was developed with AI assistance (code generation, test
writing and documentation drafting), directed and reviewed by the
candidate. All behavior was verified by running the automated test suite,
the labeled-dataset evaluation, a production build, and an end-to-end
smoke test against PostgreSQL; measured results are in
`evaluation/REPORT.md`. No paid AI API is required to run the system.
