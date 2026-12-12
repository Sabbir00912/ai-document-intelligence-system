# Recorded Walkthrough

**Video: [`walkthrough.mp4`](walkthrough.mp4)** — 32 seconds, 1280×720,
H.264 + AAC, caption overlays, recorded from the real running application
(hero → capabilities → workspace/upload → extracted invoice data →
validation flag → semantic synonym search → PDF↔image cross-verification
report → corrections/reprocessing). Scene screenshots are in
[`../screenshots/walkthrough/`](../screenshots/walkthrough/).

## Re-record it

```bash
npm install
npm run db:migrate
npm run samples:generate
npm run build && PORT=3100 npm run start   # terminal 1
# upload the samples once so the workspace has documents:
BASE_URL=http://127.0.0.1:3100 npm run smoke
BASE_URL=http://127.0.0.1:3100 node scripts/record-walkthrough.mjs
```

The script drives headless Chrome over CDP (set `CHROME_BIN` if needed),
captures the real UI scenes, and assembles `docs/walkthrough.mp4` with
ffmpeg. If the recording sandbox cannot reach the design-asset CDN, serve
local copies of the same poster/icon stills and pass
`WALKTHROUGH_HERO_POSTER` / `WALKTHROUGH_ICON_STILL` URLs.

## What the video shows

1. **Hero** — DocWard landing (Nightward design system).
2. **Capabilities** — extraction, validation, semantic search cards.
3. **Workspace** — multi-format upload (PDF/JPG/PNG/TIFF/XLSX/XLS/CSV),
   live status, document list.
4. **Extracted data** — invoice fields, line items, structured JSON.
5. **Validation** — a wrong-total invoice flagged `needs_review`;
   duplicate-invoice detection; manual correction form.
6. **Semantic search** — query "vendor bill amount payable" returns ranked
   results even though those exact words are not in the documents.
7. **Cross-verification** — `invoice-001.pdf` ↔ `invoice-001.png`:
   94.1% match, field-by-field table, line items 2/2 matched, stored report.
8. **Corrections / reprocessing / audit history** are available per document.
