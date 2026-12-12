/**
 * Local semantic embedding — no paid API, no model download.
 *
 * Concept-expanded distributional embedding, substantially beyond a plain
 * hashed bag-of-words:
 *  - light stemming (invoices->invoice, payments->payment, supplies->supply)
 *  - a curated business/finance concept thesaurus: synonyms and related
 *    terms (vendor/supplier/seller, bill/invoice/receipt, payable/total due,
 *    VAT/tax, stationery/office supplies, ...) project onto shared concept
 *    features, so a query matches documents using different words for the
 *    same thing — the core behaviour of semantic search
 *  - word bigrams (phrase features) and character trigrams (typos/OCR noise)
 *  - sublinear TF weighting, L2-normalised, 384 dims
 *
 * It is NOT a neural sentence-transformer. For transformer embeddings set
 * EMBEDDING_PROVIDER=transformer with EMBEDDING_API_URL / EMBEDDING_API_KEY /
 * EMBEDDING_MODEL pointing at any OpenAI-compatible /embeddings endpoint
 * (self-hosted or BYOK); `embedTextAsync` uses it and falls back to the
 * local embedding on any error. Storage contract stays 384 dims
 * (transformer vectors are truncated/padded + renormalised).
 */
export const EMBEDDING_DIM = 384;

const CONCEPTS: Record<string, string[]> = {
  invoice: ["invoice", "bill", "billing", "receipt", "challan", "voucher"],
  supplier: ["supplier", "vendor", "seller", "merchant", "distributor", "wholesaler"],
  customer: ["customer", "client", "buyer", "purchaser", "consumer"],
  total: ["total", "payable", "due", "amount", "grand", "balance", "outstanding"],
  tax: ["tax", "vat", "gst", "duty", "levy", "withholding"],
  payment: ["payment", "paid", "pay", "settled", "remittance", "transfer", "bkash", "nagad"],
  discount: ["discount", "rebate", "concession", "offer"],
  delivery: ["delivery", "shipping", "freight", "courier", "dispatch", "shipment", "transport"],
  office_supplies: ["stationery", "paper", "printer", "ink", "toner", "pen", "notebook", "office", "supplies", "supply", "cartridge", "folder", "stapler"],
  electronics: ["laptop", "computer", "monitor", "keyboard", "mouse", "phone", "mobile", "charger", "cable"],
  furniture: ["chair", "table", "desk", "cabinet", "shelf", "sofa", "furniture"],
  salary: ["salary", "payroll", "wage", "bonus", "allowance"],
  rent: ["rent", "lease", "rental", "tenancy"],
  utility: ["electricity", "utility", "utilities", "power", "water", "gas", "internet", "broadband"],
  food: ["rice", "oil", "sugar", "flour", "grocery", "food", "vegetable"],
  medicine: ["medicine", "pharmacy", "drug", "tablet", "medical", "hospital", "clinic", "patient"],
  construction: ["cement", "brick", "rod", "steel", "construction", "building", "concrete"],
  clothing: ["shirt", "pant", "dress", "garment", "fabric", "textile", "cloth"],
  date: ["date", "dated", "day", "month", "year", "deadline"],
  quantity: ["quantity", "qty", "unit", "piece", "pcs", "item"],
  price: ["price", "rate", "cost", "charge", "fee", "tariff"],
  order: ["order", "purchase", "procurement", "requisition"],
  bank: ["bank", "account", "cheque", "check", "deposit", "withdrawal"],
  document: ["document", "file", "record", "report", "statement", "ledger"],
};

const TOKEN_TO_CONCEPTS = new Map<string, string[]>();
for (const [concept, forms] of Object.entries(CONCEPTS)) {
  for (const form of forms) {
    const list = TOKEN_TO_CONCEPTS.get(form) ?? [];
    list.push(concept);
    TOKEN_TO_CONCEPTS.set(form, list);
  }
}

const STOP = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "for", "on", "at", "by",
  "with", "from", "is", "are", "was", "were", "be", "this", "that", "it",
  "as", "per", "no", "not",
]);

export function stem(token: string): string {
  let t = token;
  if (t.length > 4 && t.endsWith("ies")) t = `${t.slice(0, -3)}y`;
  else if (t.length > 4 && t.endsWith("ing")) t = t.slice(0, -3);
  else if (t.length > 3 && t.endsWith("ed")) t = t.slice(0, -2);
  else if (t.length > 3 && /(?:s|x|z|ch|sh)es$/.test(t)) t = t.slice(0, -2);
  else if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) t = t.slice(0, -1);
  return t;
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09FF\s.-]/g, " ")
    .split(/[\s.-]+/)
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map(stem);
}

function hashFeature(feature: string): number {
  let h = 2166136261;
  for (let i = 0; i < feature.length; i++) {
    h ^= feature.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % EMBEDDING_DIM;
}

export function embedText(text: string): number[] {
  const tokens = tokenize(text);
  const features = new Map<string, number>();
  const add = (feature: string, weight: number) =>
    features.set(feature, (features.get(feature) ?? 0) + weight);
  tokens.forEach((token, i) => {
    add(`w:${token}`, 1);
    for (const concept of TOKEN_TO_CONCEPTS.get(token) ?? []) {
      add(`c:${concept}`, 1.6);
    }
    if (i + 1 < tokens.length) add(`b:${token} ${tokens[i + 1]}`, 0.8);
    for (let j = 0; j + 3 <= token.length; j++) {
      add(`t:${token.slice(j, j + 3)}`, 0.25);
    }
  });
  const vec = new Array<number>(EMBEDDING_DIM).fill(0);
  for (const [feature, count] of features) {
    vec[hashFeature(feature)] += (1 + Math.log(count)) * Math.min(count, 2);
  }
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}

/**
 * Optional transformer adapter (OpenAI-compatible /embeddings, self-hosted
 * or BYOK). Falls back to the local concept embedding on any failure.
 */
export async function embedTextAsync(
  text: string,
  fetchFn: typeof fetch = fetch,
): Promise<number[]> {
  const provider = process.env.EMBEDDING_PROVIDER ?? "";
  const url = process.env.EMBEDDING_API_URL ?? "";
  if (provider !== "transformer" || !url) return embedText(text);
  try {
    const res = await fetchFn(`${url.replace(/\/$/, "")}/embeddings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.EMBEDDING_API_KEY
          ? { Authorization: `Bearer ${process.env.EMBEDDING_API_KEY}` }
          : {}),
      },
      body: JSON.stringify({
        model: process.env.EMBEDDING_MODEL ?? "text-embedding-3-small",
        input: text.slice(0, 8000),
      }),
    });
    if (!res.ok) return embedText(text);
    const data = (await res.json()) as { data?: { embedding?: number[] }[] };
    const raw = data.data?.[0]?.embedding;
    if (!raw?.length) return embedText(text);
    const vec = new Array<number>(EMBEDDING_DIM).fill(0);
    raw.slice(0, EMBEDDING_DIM).forEach((v, i) => (vec[i] = v));
    const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)) || 1;
    return vec.map((v) => v / norm);
  } catch {
    return embedText(text);
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}
