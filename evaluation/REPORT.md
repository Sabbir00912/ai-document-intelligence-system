# Evaluation Report

Generated: 2026-12-12T05:53:18.919Z
Dataset: labeled synthetic invoices in `samples/` (labels in `samples/labels.json`).

| Metric | Measured value |
|---|---|
| Documents evaluated | 6 |
| Document success rate | 100.0% |
| Document failure rate | 0.0% |
| Field extraction accuracy | 100.0% (48/48 fields) |
| Average processing time | 700 ms/document |
| Corrupt file rejected safely | yes |

Per-file detail (method, time, per-field correctness, line items, validation
issue codes) is in `evaluation/report.json`. Re-run with `npm run evaluate`.

Note: the dataset is small and synthetic, so these numbers demonstrate the
pipeline and measurement method; they are not a claim about accuracy on
arbitrary real-world invoices.
