import fs from "node:fs/promises";
import path from "node:path";

/** End-to-end smoke test against a running server (BASE_URL, default :3000). */
const base = process.env.BASE_URL ?? "http://127.0.0.1:3000";

async function waitStatus(id: string): Promise<string> {
  for (let i = 0; i < 90; i++) {
    const res = await fetch(`${base}/api/documents/${id}/status`);
    const data = await res.json();
    if (["completed", "needs_review", "failed"].includes(data.status)) return data.status;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Timed out waiting for ${id}`);
}

async function main() {
  const health = await fetch(`${base}/api/health`);
  console.log("health", health.status, await health.text());

  const names = ["invoice-001.pdf", "invoice-001.png", "invoice-004.xlsx", "invoice-005.csv", "corrupt.pdf"];
  const form = new FormData();
  for (const name of names) {
    const buf = await fs.readFile(path.join(process.cwd(), "samples", name));
    form.append("files", new File([new Uint8Array(buf)], name));
  }
  const up = await fetch(`${base}/api/documents`, { method: "POST", body: form });
  const upData = await up.json();
  console.log("upload", up.status, "accepted", upData.documents?.length, "rejected", upData.rejected);
  const ids: string[] = upData.documents.map((d: { id: string }) => d.id);
  const statuses: string[] = [];
  for (const id of ids) { const st = await waitStatus(id); statuses.push(st); console.log("status", id, st); }
  const assert = (cond: boolean, msg: string) => { if (!cond) throw new Error(`SMOKE ASSERT FAILED: ${msg}`); };
  assert(statuses.slice(0, 4).every((s) => s === "completed" || s === "needs_review"), `sample docs should process, got ${statuses}`);
  assert(statuses[4] === "failed", "corrupt.pdf should fail safely");

  const detail = await (await fetch(`${base}/api/documents/${ids[0]}`)).json();
  console.log("invoice", JSON.stringify(detail.document.invoice));
  console.log("issues", JSON.stringify(detail.document.validationIssues));

  for (const mode of ["keyword", "semantic"]) {
    const s = await (await fetch(`${base}/api/search?q=${encodeURIComponent("Dhaka Office Supplies")}&mode=${mode}`)).json();
    console.log("search", mode, s.results?.length, s.results?.[0]?.originalName, s.results?.[0]?.score);
    if (!s.results?.length) throw new Error(`SMOKE ASSERT FAILED: ${mode} search returned nothing`);
  }

  // Pairwise cross-verification: PDF (ids[0]) vs XLSX (ids[2]).
  const rec = await fetch(`${base}/api/reconcile`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ leftId: ids[0], rightId: ids[2] }),
  });
  const recData = await rec.json();
  console.log("reconcile", rec.status, recData.reconciliation?.summary);
  assert(rec.status === 201, "reconcile should store a report");
  assert(typeof recData.reconciliation?.summary?.score === "number", "reconcile score");
  const recGet = await fetch(`${base}/api/reconcile/${recData.reconciliation.id}`);
  assert(recGet.status === 200, "stored reconciliation should be fetchable");

  // Semantic synonym search: words that do not appear verbatim in samples.
  const syn = await (await fetch(
    `${base}/api/search?q=${encodeURIComponent("vendor bill amount payable")}&mode=semantic`,
  )).json();
  console.log("semantic synonym search", syn.results?.length, syn.results?.[0]?.originalName, syn.results?.[0]?.score);
  assert(syn.results?.length > 0, "semantic synonym search returned nothing");

  const patch = await fetch(`${base}/api/documents/${ids[0]}/corrections`, {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerName: "Care Guide BD (verified)" }),
  });
  console.log("correction", patch.status);
  if (patch.status !== 200) throw new Error("SMOKE ASSERT FAILED: correction");

  const re = await fetch(`${base}/api/documents/${ids[ids.length - 1]}/reprocess`, { method: "POST" });
  console.log("reprocess corrupt", re.status, await waitStatus(ids[ids.length - 1]));
  console.log("SMOKE OK");
}
main().catch((e) => { console.error(e); process.exit(1); });
