import fs from "node:fs/promises";
import path from "node:path";
import { processDocument } from "../src/lib/extractors/documents";
import {
  extractInvoiceFromRows, extractInvoiceFromText,
} from "../src/lib/extractors/invoice";
import { validateInvoice } from "../src/lib/extractors/validation";
import { extensionOf } from "../src/lib/config";

/**
 * Evaluation against the labeled synthetic dataset in samples/labels.json.
 * Metrics are measured, never hard-coded. Writes evaluation/report.json + REPORT.md.
 */
async function main() {
  const dir = path.join(process.cwd(), "samples");
  const labels = JSON.parse(await fs.readFile(path.join(dir, "labels.json"), "utf8")) as
    Record<string, Record<string, unknown>>;
  const fields = ["invoiceNumber", "invoiceDate", "supplierName", "customerName", "subtotal", "tax", "total", "currency"];
  const perFile: Record<string, unknown>[] = [];
  let fieldTotal = 0, fieldCorrect = 0, succeeded = 0;
  const times: number[] = [];

  for (const [file, expected] of Object.entries(labels)) {
    const started = Date.now();
    try {
      const buffer = await fs.readFile(path.join(dir, file));
      const extracted = await processDocument(buffer, extensionOf(file));
      const invoice =
        extractInvoiceFromRows(extracted.structuredRows) ??
        extractInvoiceFromText(extracted.text);
      const ms = Date.now() - started;
      times.push(ms);
      succeeded++;
      const fieldResults: Record<string, boolean> = {};
      for (const f of fields) {
        fieldTotal++;
        const ok = String(invoice[f as keyof typeof invoice] ?? "") === String(expected[f] ?? "");
        fieldResults[f] = ok;
        if (ok) fieldCorrect++;
      }
      const lineOk = invoice.lineItems.length === expected.lineItemCount;
      perFile.push({
        file, ms, method: extracted.method, fieldResults,
        lineItems: { expected: expected.lineItemCount, actual: invoice.lineItems.length, ok: lineOk },
        validationIssues: validateInvoice(invoice).map((i) => i.code),
      });
    } catch (e) {
      perFile.push({ file, error: e instanceof Error ? e.message : String(e) });
    }
  }

  // Failure scenario: corrupt file must be rejected, not crash the pipeline.
  let corruptHandled = false;
  try {
    await processDocument(await fs.readFile(path.join(dir, "corrupt.pdf")), "pdf");
  } catch { corruptHandled = true; }

  const total = Object.keys(labels).length;
  const report = {
    generatedAt: new Date().toISOString(),
    dataset: "samples/labels.json (synthetic labeled invoices)",
    documents: total,
    documentSuccessRate: total ? succeeded / total : 0,
    documentFailureRate: total ? (total - succeeded) / total : 0,
    fieldAccuracy: fieldTotal ? fieldCorrect / fieldTotal : 0,
    fieldsChecked: fieldTotal, fieldsCorrect: fieldCorrect,
    avgProcessingMs: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null,
    corruptFileHandled: corruptHandled,
    perFile,
  };
  const outDir = path.join(process.cwd(), "evaluation");
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));
  const md = `# Evaluation Report

Generated: ${report.generatedAt}
Dataset: labeled synthetic invoices in \`samples/\` (labels in \`samples/labels.json\`).

| Metric | Measured value |
|---|---|
| Documents evaluated | ${report.documents} |
| Document success rate | ${(report.documentSuccessRate * 100).toFixed(1)}% |
| Document failure rate | ${(report.documentFailureRate * 100).toFixed(1)}% |
| Field extraction accuracy | ${(report.fieldAccuracy * 100).toFixed(1)}% (${report.fieldsCorrect}/${report.fieldsChecked} fields) |
| Average processing time | ${report.avgProcessingMs} ms/document |
| Corrupt file rejected safely | ${report.corruptFileHandled ? "yes" : "no"} |

Per-file detail (method, time, per-field correctness, line items, validation
issue codes) is in \`evaluation/report.json\`. Re-run with \`npm run evaluate\`.

Note: the dataset is small and synthetic, so these numbers demonstrate the
pipeline and measurement method; they are not a claim about accuracy on
arbitrary real-world invoices.
`;
  await fs.writeFile(path.join(outDir, "REPORT.md"), md);
  console.log(md);
  process.exit(0); // Tesseract worker threads would otherwise keep the CLI alive
}
main().catch((e) => { console.error(e); process.exit(1); });
