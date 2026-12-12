import { emptyInvoice, type InvoiceData, type LineItem } from "../types";

const CURRENCIES: Record<string, string> = {
  "$": "USD", "€": "EUR", "£": "GBP", "৳": "BDT", "₹": "INR",
  usd: "USD", eur: "EUR", gbp: "GBP", bdt: "BDT", tk: "BDT", taka: "BDT",
  inr: "INR", rs: "INR",
};

export function parseMoney(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const cleaned = raw.replace(/[^0-9.,()-]/g, "").trim();
  if (!cleaned) return null;
  const negative = cleaned.startsWith("(") && cleaned.endsWith(")");
  let s = cleaned.replace(/[()]/g, "");
  // 1.234,56 (EU) vs 1,234.56 (US)
  if (/,\d{2}$/.test(s) && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

export function parseDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (m) {
    // Assume DD/MM/YYYY (BD/EU); swap only when first part cannot be a day-of-month pairing.
    const a = +m[1], b = +m[2], y = +m[3];
    return a > 12 ? iso(y, b, a) : iso(y, b, a);
  }
  const months: Record<string, number> = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  };
  m = s.match(/(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{4})/);
  if (m && months[m[2].slice(0, 3).toLowerCase()])
    return iso(+m[3], months[m[2].slice(0, 3).toLowerCase()], +m[1]);
  m = s.match(/([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && months[m[1].slice(0, 3).toLowerCase()])
    return iso(+m[3], months[m[1].slice(0, 3).toLowerCase()], +m[2]);
  return null;
}

function iso(y: number, mo: number, d: number): string | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d)
    return null;
  return dt.toISOString().slice(0, 10);
}

function findLabel(text: string, labels: string[]): string | null {
  for (const label of labels) {
    const re = new RegExp(
      `(?:^|\\n)\\s*${label}\\s*[:#\\-]?\\s*([^\\n]{1,120})`,
      "i",
    );
    const m = text.match(re);
    if (m && m[1].trim()) return m[1].trim();
  }
  return null;
}

function moneyNear(text: string, labels: string[]): number | null {
  for (const label of labels) {
    const re = new RegExp(
      `(?<![A-Za-z])${label}(?![A-Za-z])[^0-9\\n]{0,24}([0-9][0-9,]*\\.?[0-9]{0,2})`,
      "i",
    );
    const m = text.match(re);
    if (m) {
      const v = parseMoney(m[1]);
      if (v !== null) return v;
    }
  }
  return null;
}

export function extractLineItems(text: string): LineItem[] {
  const items: LineItem[] = [];
  const lines = text.split(/\n/).map((l) => l.trim()).filter(Boolean);
  let inTable = false;
  for (const line of lines) {
    if (/description/i.test(line) && /(qty|quantity)/i.test(line)) {
      inTable = true;
      continue;
    }
    if (inTable && /^(subtotal|tax|vat|total|grand total)\b/i.test(line)) break;
    // "Widget A  2  50.00  100.00" or "Widget A | 2 | 50 | 100"
    const m = line.match(
      /^(.{2,80}?)[\s|]+(\d+(?:\.\d+)?)[\s|]+[$€£৳₹]?([\d,]+\.\d{2})[\s|]+[$€£৳₹]?([\d,]+\.\d{2})$/,
    );
    if (m && !/^(invoice|date|total|subtotal|tax)/i.test(m[1])) {
      items.push({
        description: m[1].replace(/[|]+$/g, "").trim(),
        quantity: Number(m[2]),
        unitPrice: parseMoney(m[3]),
        amount: parseMoney(m[4]),
      });
    }
  }
  return items;
}

/** Deterministic extraction. Missing/uncertain values remain null. */
export function extractInvoiceFromText(text: string): InvoiceData {
  const inv = emptyInvoice("deterministic-rules");
  const conf = inv.confidence;

  const invNo = findLabel(text, [
    "invoice\\s*(?:no\\.?|number|#)", "inv\\.?\\s*(?:no\\.?|#)", "bill\\s*(?:no\\.?|number)",
  ]);
  if (invNo) {
    inv.invoiceNumber = invNo.split(/\s{2,}/)[0].replace(/[^A-Za-z0-9/_-]/g, "") || null;
    if (inv.invoiceNumber) conf.invoiceNumber = 0.95;
  }

  const dateRaw = findLabel(text, ["invoice\\s*date", "date\\s*of\\s*issue", "date"]);
  inv.invoiceDate = parseDate(dateRaw);
  if (inv.invoiceDate) conf.invoiceDate = 0.9;

  inv.supplierName = cleanName(findLabel(text, ["supplier", "seller", "vendor", "from", "billed\\s*by"]));
  if (inv.supplierName) conf.supplierName = 0.85;
  inv.customerName = cleanName(findLabel(text, ["customer", "buyer", "bill\\s*to", "billed\\s*to", "client"]));
  if (inv.customerName) conf.customerName = 0.85;

  inv.subtotal = moneyNear(text, ["subtotal", "sub\\s*total", "net\\s*amount"]);
  if (inv.subtotal !== null) conf.subtotal = 0.9;
  inv.tax = moneyNear(text, ["tax\\s*amount", "vat", "gst", "tax"]);
  if (inv.tax !== null) conf.tax = 0.85;
  inv.total = moneyNear(text, ["grand\\s*total", "total\\s*due", "amount\\s*due", "total\\s*amount", "total"]);
  if (inv.total !== null) conf.total = 0.9;

  const cur = text.match(/\b(USD|EUR|GBP|BDT|INR|Tk|Taka)\b|([$€£৳₹])/i);
  if (cur) {
    inv.currency = CURRENCIES[(cur[1] ?? cur[2]).toLowerCase()] ?? null;
    if (inv.currency) conf.currency = 0.8;
  }

  inv.lineItems = extractLineItems(text);
  if (inv.lineItems.length) conf.lineItems = 0.8;
  return inv;
}

function cleanName(v: string | null): string | null {
  if (!v) return null;
  const s = v.replace(/\s{2,}.*$/, "").trim();
  return s.length >= 2 && s.length <= 120 ? s : null;
}

const HEADER_MAP: Record<string, keyof InvoiceData> = {
  invoice_number: "invoiceNumber", invoice_no: "invoiceNumber", invoicenumber: "invoiceNumber",
  invoice_date: "invoiceDate", date: "invoiceDate",
  supplier: "supplierName", supplier_name: "supplierName", vendor: "supplierName",
  customer: "customerName", customer_name: "customerName", buyer: "customerName",
  subtotal: "subtotal", tax: "tax", vat: "tax", total: "total", grand_total: "total",
  currency: "currency",
};

/** Extract from spreadsheet rows (first row that looks like an invoice header wins). */
export function extractInvoiceFromRows(
  rows: Record<string, unknown>[],
): InvoiceData | null {
  for (const row of rows) {
    const inv = emptyInvoice("spreadsheet-headers");
    let hits = 0;
    for (const [key, value] of Object.entries(row)) {
      const norm = key.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
      const field = HEADER_MAP[norm];
      if (!field || value === null || value === undefined || value === "") continue;
      hits++;
      if (field === "subtotal" || field === "tax" || field === "total") {
        inv[field] = parseMoney(value as string | number);
      } else if (field === "invoiceDate") {
        inv.invoiceDate =
          value instanceof Date ? value.toISOString().slice(0, 10) : parseDate(String(value));
      } else if (field !== "lineItems" && field !== "confidence" && field !== "extractionMethod") {
        (inv[field] as string | null) = String(value).trim() || null;
      }
      inv.confidence[field] = 0.95;
    }
    if (hits >= 3) {
      // Remaining rows with description/qty/price columns become line items.
      for (const r of rows) {
        const get = (names: string[]) => {
          for (const [k, v] of Object.entries(r))
            if (names.includes(k.toLowerCase().replace(/[^a-z0-9]+/g, "_"))) return v;
          return undefined;
        };
        const desc = get(["description", "item", "product", "name"]);
        const qty = get(["qty", "quantity"]);
        const price = get(["unit_price", "price", "rate"]);
        const amount = get(["amount", "line_total", "total"]);
        if (desc && (qty !== undefined || amount !== undefined)) {
          inv.lineItems.push({
            description: String(desc),
            quantity: qty === undefined ? null : Number(qty),
            unitPrice: price === undefined ? null : parseMoney(price as string | number),
            amount: amount === undefined ? null : parseMoney(amount as string | number),
          });
        }
      }
      if (inv.lineItems.length) inv.confidence.lineItems = 0.9;
      return inv;
    }
  }
  return null;
}
