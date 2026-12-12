"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DocumentRecord, ReconciliationReport } from "@/lib/types";

type Doc = DocumentRecord & { score?: number | null };

const FIELDS = [
  "invoiceNumber", "invoiceDate", "supplierName", "customerName",
  "subtotal", "tax", "total", "currency",
] as const;

const LABELS: Record<string, string> = {
  invoiceNumber: "Invoice number", invoiceDate: "Invoice date",
  supplierName: "Supplier", customerName: "Customer",
  subtotal: "Subtotal", tax: "Tax", total: "Total", currency: "Currency",
};

const HERO_VIDEO =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261205_061330_6f7ef758-7bc7-48b9-a65e-31c47deb6927.mp4";
const HERO_POSTER =
  "https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261205_061154_818fb339-eea3-4c90-abc3-5274eb8ef6c2.png&w=1080&q=85";
const ICON_VIDEO =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261205_061337_fd48b3f8-6b0c-40d8-91f0-27bb47dada0f.mp4";
const ICON_STILL =
  "https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261205_061158_b9af0310-4271-49f3-9dbf-bd3b6c4adfad.png&w=1600&q=85";

const FORMATS = ["PDF", "OCR", "XLSX", "CSV", "JSON", "Validation", "Semantic Search", "TIFF", "PNG", "JPG"];

const CARDS = [
  { n: "/01", title: "Always-on extraction", desc: "Invoices, receipts and spreadsheets become structured JSON — missing values stay null, never invented.", pos: "7.79%" },
  { n: "/02", title: "Validation on autopilot", desc: "Totals, tax, line items and duplicates are cross-checked, with doubtful records flagged for review.", pos: "49.29%" },
  { n: "/03", title: "Search that understands", desc: "Keyword and semantic search across every processed document, correction and audit trail.", pos: "91.43%" },
];

function Arrow({ dark = false }: { dark?: boolean }) {
  return (
    <span className={`arrow-circle${dark ? " dark" : ""}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12h13M13 6l6 6-6 6" />
      </svg>
    </span>
  );
}

function LayersIcon() {
  return (
    <svg className="layers" viewBox="0 0 75 80" aria-hidden="true">
      <defs>
        <linearGradient id="lg-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fbf3b8" /><stop offset="1" stopColor="#efdc84" /></linearGradient>
        <linearGradient id="lg-m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#8c87ec" /><stop offset="1" stopColor="#6b66d4" /></linearGradient>
        <linearGradient id="lg-t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#c4c1fb" /><stop offset="1" stopColor="#9e99f0" /></linearGradient>
      </defs>
      <polygon points="2,58 37.5,72 73,58 73,63 37.5,77 2,63" fill="#e2cd6c" />
      <polygon points="37.5,44 73,58 37.5,72 2,58" fill="url(#lg-b)" />
      <polygon points="2,42 37.5,56 73,42 73,47 37.5,61 2,47" fill="#5b56c2" />
      <polygon points="37.5,28 73,42 37.5,56 2,42" fill="url(#lg-m)" />
      <polygon points="2,22 37.5,36 73,22 73,27 37.5,41 2,27" fill="#8a85e6" />
      <polygon points="37.5,8 73,22 37.5,36 2,22" fill="url(#lg-t)" />
    </svg>
  );
}

/** Seamless loop pair: crossfades at frame 100 (4.0s) per the brief. */
function HeroLoop() {
  const aRef = useRef<HTMLVideoElement>(null);
  const bRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const videos = [aRef.current, bRef.current];
    if (!videos[0] || !videos[1]) return;
    const [a, b] = videos as [HTMLVideoElement, HTMLVideoElement];
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const v of [a, b]) {
      v.playbackRate = 1.04;
      v.addEventListener("loadedmetadata", () => { v.playbackRate = 1.04; });
    }
    if (reduced) { a.pause(); b.pause(); return; }
    let active = a, idle = b, fading = false, raf = 0;
    const E = 4.0, X = 0.2;
    active.currentTime = 0; idle.currentTime = 0;
    void active.play().catch(() => undefined);
    const tick = () => {
      if (!fading) {
        if (active.paused && !active.ended) void active.play().catch(() => undefined);
        if (active.currentTime >= E || active.ended) {
          fading = true;
          idle.currentTime = 0;
          idle.style.zIndex = "2";
          void idle.play().catch(() => undefined);
        }
      } else {
        const w = Math.min(1, idle.currentTime / X);
        idle.style.opacity = String(w);
        if (idle.currentTime >= X || active.ended) {
          active.pause(); active.currentTime = 0;
          active.style.opacity = "0"; active.style.zIndex = "1";
          idle.style.opacity = "1";
          [active, idle] = [idle, active];
          fading = false;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <>
      <video ref={aRef} className="hero-video" src={HERO_VIDEO} poster={HERO_POSTER}
        muted playsInline preload="auto" crossOrigin="anonymous" aria-hidden="true" />
      <video ref={bRef} className="hero-video idle" src={HERO_VIDEO}
        muted playsInline preload="auto" crossOrigin="anonymous" aria-hidden="true" />
    </>
  );
}

export default function Home() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [selected, setSelected] = useState<Doc | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"keyword" | "semantic">("keyword");
  const [form, setForm] = useState<Record<string, string>>({});
  const [drag, setDrag] = useState(false);
  const [calm, setCalm] = useState(true);
  const [openCard, setOpenCard] = useState<number | null>(null);
  const [compareLeft, setCompareLeft] = useState("");
  const [compareRight, setCompareRight] = useState("");
  const [report, setReport] = useState<ReconciliationReport | null>(null);
  const [comparing, setComparing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/documents");
    if (res.ok) {
      const data = await res.json();
      setDocs(data.documents);
      setSelected((prev) =>
        prev ? data.documents.find((d: Doc) => d.id === prev.id) ?? prev : prev,
      );
    }
  }, []);

  useEffect(() => {
    let alive = true;
    fetch("/api/documents")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (alive && data) setDocs(data.documents); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!docs.some((d) => d.status === "queued" || d.status === "processing")) return;
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [docs, load]);

  const [formForId, setFormForId] = useState<string | null>(null);
  if (selected?.invoice && formForId !== selected.id) {
    setFormForId(selected.id);
    const next: Record<string, string> = {};
    for (const f of FIELDS) next[f] = String(selected.invoice[f] ?? "");
    setForm(next);
  }

  async function uploadFiles(files: FileList | File[] | null | undefined) {
    if (!files?.length) return;
    setBusy(true); setMessage("");
    const body = new FormData();
    for (const f of Array.from(files)) body.append("files", f);
    const res = await fetch("/api/documents", { method: "POST", body });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (fileRef.current) fileRef.current.value = "";
    setMessage(
      res.ok
        ? `Accepted ${data.documents?.length ?? 0} file(s)` +
            (data.rejected?.length ? `; rejected: ${data.rejected.map((r: {name:string;reason:string}) => `${r.name} (${r.reason})`).join(", ")}` : "")
        : data.error ?? "Upload failed",
    );
    await load();
  }

  async function search() {
    if (!query.trim()) return void load();
    const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&mode=${mode}`);
    const data = await res.json();
    if (res.ok) setDocs(data.results);
    setMessage(res.ok ? `${data.results.length} result(s) for “${query}” (${mode})` : data.error);
  }

  async function saveCorrections() {
    if (!selected) return;
    setBusy(true);
    const res = await fetch(`/api/documents/${selected.id}/corrections`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    setMessage(res.ok ? "Corrections saved and re-validated." : data.error ?? "Save failed");
    await load();
  }

  async function reprocess() {
    if (!selected) return;
    await fetch(`/api/documents/${selected.id}/reprocess`, { method: "POST" });
    setMessage("Reprocessing queued.");
    await load();
  }

  async function crossVerify() {
    if (!compareLeft || !compareRight || compareLeft === compareRight) {
      setMessage("Choose two different processed documents to cross-verify.");
      return;
    }
    setComparing(true);
    const res = await fetch("/api/reconcile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leftId: compareLeft, rightId: compareRight }),
    });
    const data = await res.json().catch(() => ({}));
    setComparing(false);
    if (res.ok) {
      setReport(data.reconciliation);
      setMessage(
        `Cross-verification saved: ${data.reconciliation.summary.score}% match (${data.reconciliation.summary.status.replace("_", " ")}).`,
      );
    } else {
      setMessage(data.error ?? "Cross-verification failed");
    }
  }

  const inv = selected?.invoice;
  const counts = {
    total: docs.length,
    done: docs.filter((d) => d.status === "completed").length,
    review: docs.filter((d) => d.status === "needs_review").length,
    active: docs.filter((d) => d.status === "queued" || d.status === "processing").length,
  };

  return (
    <main id="top">
      {/* ---------- Hero ---------- */}
      <header className="hero-frame">
        <div className="stage">
          <HeroLoop />
          <div className="tab tab-logo" aria-hidden="true" />
          <div className="tab tab-right" aria-hidden="true" />
          <div className="tab tab-calm" aria-hidden="true" />
          <span className="fillet f1" /><span className="fillet f2" /><span className="fillet f3" />
          <span className="fillet f4" /><span className="fillet f5" /><span className="fillet f6" />

          <a className="logo" href="#top" aria-label="DocWard home">
            <span className="logo-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 1.5c.6 5.6 4.9 9.9 10.5 10.5-5.6.6-9.9 4.9-10.5 10.5C11.4 16.9 7.1 12.6 1.5 12 7.1 11.4 11.4 7.1 12 1.5z" /></svg>
            </span>
            DOCWARD
          </a>

          <nav className="nav-pill" aria-label="Primary">
            <a href="#capabilities">Capabilities</a>
            <a href="#formats">Formats</a>
            <a href="#workspace">Workspace</a>
            <a href="#workspace">Contact us</a>
          </nav>

          <div className="hero-actions">
            <span className="pill pill-ghost">English
              <svg className="chev" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"><path d="M2 3.5l3 3 3-3" /></svg>
            </span>
            <a className="pill pill-connect" href="#workspace"><Arrow />Let&rsquo;s Connect</a>
          </div>

          <div className="headline">
            <h1 aria-label="Calm Documents for Busy Teams.">
              <span className="h-line">Calm Documents</span>
              <span className="h-line h-row"><LayersIcon />for Busy Teams.</span>
            </h1>
            <a className="cta-row" href="#workspace">
              <Arrow dark /><span>Open Workspace</span><span className="cta-rule" aria-hidden="true" />
            </a>
            <div className="full-rule" aria-hidden="true" />
            <p className="hero-copy">
              DocWard turns invoices, scans and spreadsheets into validated,
              searchable data — quietly, accurately, and without the busywork.
            </p>
          </div>

          <div className="calm-mode">
            <span className="calm-label">Calm mode</span>
            <button type="button" aria-pressed={calm} onClick={() => setCalm(true)}>On</button>
            <button type="button" aria-pressed={!calm} onClick={() => setCalm(false)}>Off</button>
          </div>
        </div>
      </header>

      {/* ---------- Formats marquee ---------- */}
      <section className="panel" id="formats" aria-labelledby="formats-title">
        <div className="panel-head">
          <h2 id="formats-title">Every format, cushioned</h2>
          <div className="hairline" aria-hidden="true" />
          <p>
            Digital PDFs, scanned pages, photos, spreadsheets and CSV exports
            flow through one calm pipeline: extract, validate, review, search.
          </p>
          <a className="panel-link" href="#workspace"><Arrow />Start processing</a>
        </div>
        <div className="marquee" aria-label="Supported formats and capabilities">
          <div className="marquee-track">
            {[0, 1, 2, 3].map((set) => (
              <div className="marquee-set" key={set} aria-hidden={set > 0}>
                {FORMATS.map((f) => (
                  <div className="format-card" key={`${set}-${f}`}>
                    <span className="format-star" aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 1.5c.6 5.6 4.9 9.9 10.5 10.5-5.6.6-9.9 4.9-10.5 10.5C11.4 16.9 7.1 12.6 1.5 12 7.1 11.4 11.4 7.1 12 1.5z" /></svg>
                    </span>
                    <span>{f}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- Capability cards ---------- */}
      <section className="panel" id="capabilities" aria-labelledby="cap-title">
        <div className="panel-head">
          <h2 id="cap-title">How can DocWard help?</h2>
          <div className="hairline short" aria-hidden="true" />
          <p>
            From always-on extraction to proactive validation, you get the
            visibility and control to trust every number that enters your systems.
          </p>
          <a className="panel-link" href="#workspace"><Arrow />Workspace</a>
        </div>
        <div className="cards">
          {CARDS.map((c, i) => (
            <article key={c.n} tabIndex={0}
              className={`cap-card${openCard === i ? " on" : ""}`}
              aria-label={`${c.title}. ${c.desc}`}
              onClick={() => setOpenCard(openCard === i ? null : i)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpenCard(openCard === i ? null : i); }
              }}>
              <div className="face face-base">
                <span className="num-tab">{c.n}</span>
                <h3>{c.title}</h3>
                <span className="learn"><span className="learn-dot lilac"><Arrow /></span>Learn more</span>
              </div>
              <div className="face face-fill" aria-hidden="true">
                <span className="num-tab">{c.n}</span>
                <h3>{c.title}</h3>
                <p>{c.desc}</p>
                <span className="learn"><span className="learn-dot ink"><Arrow /></span>Learn more</span>
              </div>
              <div className="cap-icon" aria-hidden="true"
                style={{ backgroundImage: `url("${ICON_STILL}")`, backgroundPosition: `${c.pos} 49.85%` }} />
            </article>
          ))}
        </div>
        <video className="icon-feed" src={ICON_VIDEO} muted playsInline preload="auto"
          crossOrigin="anonymous" aria-hidden="true" tabIndex={-1} />
      </section>

      {/* ---------- Workspace ---------- */}
      <section className="panel workspace" id="workspace" aria-labelledby="ws-title">
        <div className="panel-head">
          <h2 id="ws-title">Your quiet workspace</h2>
          <div className="hairline" aria-hidden="true" />
          <p>Upload documents, watch them settle into structured data, review anything flagged, and search it all.</p>
        </div>

        <div className="stats" role="status" aria-label="Document counts">
          <div><strong>{counts.total}</strong><span>Documents</span></div>
          <div><strong>{counts.done}</strong><span>Completed</span></div>
          <div><strong>{counts.review}</strong><span>Needs review</span></div>
          <div><strong>{counts.active}</strong><span>Processing</span></div>
        </div>

        {message && <p className="notice" role="status">{message}</p>}

        <div className="ws-grid">
          <div className="ws-col">
            <div className={`ws-card dropzone${drag ? " dragging" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); void uploadFiles(e.dataTransfer.files); }}>
              <h3>Upload documents</h3>
              <p className="ws-muted">Drag &amp; drop, or choose files. PDF, JPG, PNG, TIFF, XLSX, XLS, CSV.</p>
              <label className="file-label" htmlFor="file-input">Choose files</label>
              <input id="file-input" ref={fileRef} type="file" multiple className="file-input"
                accept=".pdf,.jpg,.jpeg,.png,.tif,.tiff,.xlsx,.xls,.csv"
                onChange={(e) => void uploadFiles(e.target.files)} />
              <button type="button" className="btn-primary" disabled={busy}
                onClick={() => fileRef.current?.click()}>
                {busy ? "Working…" : "Upload & process"}
              </button>
            </div>

            <div className="ws-card">
              <h3>Search processed documents</h3>
              <label htmlFor="search-q">Search query</label>
              <input id="search-q" value={query} onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") void search(); }}
                placeholder="Invoice number, supplier, keyword…" />
              <div className="row">
                <label className="sr-only" htmlFor="search-mode">Search mode</label>
                <select id="search-mode" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
                  <option value="keyword">Keyword</option>
                  <option value="semantic">Semantic</option>
                </select>
                <button type="button" className="btn-primary" onClick={() => void search()}>Search</button>
                <button type="button" className="btn-ghost" onClick={() => { setQuery(""); void load(); }}>Reset</button>
              </div>
            </div>

            <div className="ws-card">
              <h3>Documents ({docs.length})</h3>
              {docs.length === 0 && <p className="ws-muted">No documents yet. Upload a sample invoice to begin.</p>}
              <ul className="doc-list">
                {docs.map((d) => (
                  <li key={d.id}>
                    <button type="button"
                      className={`doc${selected?.id === d.id ? " active" : ""}`}
                      aria-pressed={selected?.id === d.id}
                      onClick={() => setSelected(d)}>
                      <span className="doc-top">
                        <strong>{d.originalName}</strong>
                        <span className={`badge ${d.status}`}>{d.status.replace("_", " ")}</span>
                      </span>
                      <span className="ws-muted">
                        {d.extension.toUpperCase()} · {(d.sizeBytes / 1024).toFixed(1)} KB
                        {d.pageCount ? ` · ${d.pageCount} page(s)` : ""}
                        {d.invoice?.invoiceNumber ? ` · #${d.invoice.invoiceNumber}` : ""}
                        {typeof d.score === "number" ? ` · score ${d.score.toFixed(3)}` : ""}
                      </span>
                      {(d.status === "queued" || d.status === "processing") && (
                        <span className="progress" aria-hidden="true"><span /></span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="ws-card detail">
            {!selected && (
              <div className="empty">
                <LayersIcon />
                <p>Select a document to inspect extracted data, validation errors and corrections.</p>
              </div>
            )}
            {selected && (
              <>
                <div className="row spread">
                  <h3 className="detail-title">{selected.originalName}</h3>
                  <span className={`badge ${selected.status}`}>{selected.status.replace("_", " ")}</span>
                </div>
                {selected.errorMessage && <p className="issue error">{selected.errorMessage}</p>}
                {inv && (
                  <>
                    <dl className="kv">
                      {FIELDS.map((f) => (
                        <div key={f} className="kv-row">
                          <dt>{LABELS[f]}</dt><dd>{String(inv[f] ?? "—")}</dd>
                        </div>
                      ))}
                      <div className="kv-row"><dt>Method</dt><dd>{inv.extractionMethod}</dd></div>
                    </dl>
                    {inv.lineItems.length > 0 && (
                      <div className="table-wrap">
                        <table>
                          <thead><tr><th>Description</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead>
                          <tbody>
                            {inv.lineItems.map((li, i) => (
                              <tr key={i}><td>{li.description ?? "—"}</td><td>{li.quantity ?? "—"}</td>
                                <td>{li.unitPrice ?? "—"}</td><td>{li.amount ?? "—"}</td></tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
                <h3 className="section-h">Validation</h3>
                {selected.validationIssues.length === 0 && <p className="ws-muted">No issues found.</p>}
                {selected.validationIssues.map((issue, i) => (
                  <div key={i} className={`issue ${issue.severity}`}>
                    <strong>{issue.code}</strong> — {issue.message}
                  </div>
                ))}
                {inv && (
                  <>
                    <h3 className="section-h">Manual correction</h3>
                    <div className="form-grid">
                      {FIELDS.map((f) => (
                        <div key={f}>
                          <label htmlFor={`corr-${f}`}>{LABELS[f]}</label>
                          <input id={`corr-${f}`} value={form[f] ?? ""}
                            onChange={(e) => setForm({ ...form, [f]: e.target.value })} />
                        </div>
                      ))}
                    </div>
                    <div className="row">
                      <button type="button" className="btn-primary" onClick={() => void saveCorrections()} disabled={busy}>Save corrections</button>
                      <button type="button" className="btn-ghost" onClick={() => void reprocess()}>Reprocess document</button>
                    </div>
                  </>
                )}
                {!inv && (
                  <button type="button" className="btn-ghost" onClick={() => void reprocess()}>
                    Reprocess document
                  </button>
                )}
                <h3 className="section-h">Extracted text</h3>
                <pre>{selected.extractedText || "—"}</pre>
                <h3 className="section-h">Structured JSON</h3>
                <pre>{JSON.stringify(inv, null, 2)}</pre>
              </>
            )}
          </div>
        </div>

        {/* ---------- Cross-verification ---------- */}
        <div className="ws-card reconcile" id="cross-verify">
          <h3>Cross-verify two documents</h3>
          <p className="ws-muted">
            Pairwise reconciliation — PDF↔PDF, PDF↔Excel/CSV, or any two
            processed documents. Field-by-field match, mismatch and missing
            values with a weighted match score; every report is stored.
          </p>
          <div className="reconcile-controls">
            <div>
              <label htmlFor="compare-left">First document</label>
              <select id="compare-left" value={compareLeft}
                onChange={(e) => setCompareLeft(e.target.value)}>
                <option value="">Select document…</option>
                {docs.filter((d) => d.invoice).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.originalName} ({d.extension.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
            <span className="reconcile-vs" aria-hidden="true">↔</span>
            <div>
              <label htmlFor="compare-right">Second document</label>
              <select id="compare-right" value={compareRight}
                onChange={(e) => setCompareRight(e.target.value)}>
                <option value="">Select document…</option>
                {docs.filter((d) => d.invoice).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.originalName} ({d.extension.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
            <button type="button" className="btn-primary" disabled={comparing}
              onClick={() => void crossVerify()}>
              {comparing ? "Verifying…" : "Cross-verify"}
            </button>
          </div>

          {report && (
            <div className="reconcile-report">
              <div className="row spread">
                <p className="reconcile-score">
                  <strong>{report.summary.score}%</strong> match ·{" "}
                  {report.summary.status.replace("_", " ")} ·{" "}
                  {report.summary.matchedFields} matched,{" "}
                  {report.summary.mismatchedFields} mismatched,{" "}
                  {report.summary.missingFields} missing
                </p>
                <span className={`badge ${report.summary.status === "matched" ? "completed" : "needs_review"}`}>
                  {report.left.originalName} ↔ {report.right.originalName}
                </span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Field</th><th>{report.left.originalName}</th>
                      <th>{report.right.originalName}</th><th>Result</th></tr>
                  </thead>
                  <tbody>
                    {report.fields.map((f) => (
                      <tr key={f.field}>
                        <td>{f.label}</td>
                        <td>{f.left ?? "—"}</td>
                        <td>{f.right ?? "—"}</td>
                        <td><span className={`cmp ${f.status}`}>
                          {f.status.replace("_", " ")}
                          {f.status === "mismatch" && f.difference != null
                            ? ` (Δ ${f.difference})` : ""}
                        </span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {report.lineItems.length > 0 && (
                <>
                  <h3 className="section-h">
                    Line items ({report.summary.lineItemsMatched}/{report.summary.lineItemsTotal} matched)
                  </h3>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>First document</th><th>Second document</th><th>Result</th></tr></thead>
                      <tbody>
                        {report.lineItems.map((l, i) => (
                          <tr key={i}>
                            <td>{l.left ? `${l.left.description ?? "—"} · ${l.left.quantity ?? "—"} × ${l.left.unitPrice ?? "—"} = ${l.left.amount ?? "—"}` : "—"}</td>
                            <td>{l.right ? `${l.right.description ?? "—"} · ${l.right.quantity ?? "—"} × ${l.right.unitPrice ?? "—"} = ${l.right.amount ?? "—"}` : "—"}</td>
                            <td><span className={`cmp ${l.status}`}>{l.status.replace("_", " ")}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </section>

      <footer className="footer">
        <span>DOCWARD — calm document intelligence.</span>
        <a href="#top">Back to top</a>
      </footer>
    </main>
  );
}
