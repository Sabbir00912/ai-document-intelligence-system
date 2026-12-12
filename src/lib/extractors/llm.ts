import { config } from "../config";
import type { InvoiceData } from "../types";
import { parseDate, parseMoney } from "./invoice";

/**
 * Optional BYOK LLM adapter (OpenAI-compatible chat completions).
 * The core system works fully without it; when configured it only fills
 * fields the deterministic extractor left null, and its output is
 * schema-checked before merging. Prompt is documented in docs/AI_PROMPTS.md.
 */
export const EXTRACTION_PROMPT = `You extract invoice data from OCR/document text.
Return ONLY a JSON object with keys: invoiceNumber, invoiceDate (yyyy-mm-dd),
supplierName, customerName, subtotal, tax, total, currency, lineItems
(array of {description, quantity, unitPrice, amount}).
Use null for anything missing or uncertain. Never invent values.`;

export async function llmFillMissing(
  text: string,
  current: InvoiceData,
  fetchFn: typeof fetch = fetch,
): Promise<InvoiceData> {
  const { baseUrl, apiKey, model } = config.llm;
  if (!baseUrl || !apiKey || !model) return current;
  const missing = (
    ["invoiceNumber", "invoiceDate", "supplierName", "customerName", "subtotal", "tax", "total", "currency"] as const
  ).filter((f) => current[f] === null);
  if (!missing.length && current.lineItems.length) return current;
  try {
    const res = await fetchFn(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: EXTRACTION_PROMPT },
          { role: "user", content: text.slice(0, 12000) },
        ],
      }),
    });
    if (!res.ok) return current;
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const parsed = JSON.parse(json.choices?.[0]?.message?.content ?? "{}") as Record<string, unknown>;
    const out = { ...current, confidence: { ...current.confidence } };
    for (const f of missing) {
      const v = parsed[f];
      if (v === null || v === undefined) continue;
      if (f === "subtotal" || f === "tax" || f === "total") out[f] = parseMoney(v as string | number);
      else if (f === "invoiceDate") out.invoiceDate = parseDate(String(v));
      else out[f] = String(v).slice(0, 200);
      if (out[f] !== null) out.confidence[f] = 0.75;
    }
    if (!out.lineItems.length && Array.isArray(parsed.lineItems)) {
      out.lineItems = parsed.lineItems.slice(0, 200).map((li) => {
        const o = li as Record<string, unknown>;
        return {
          description: o.description ? String(o.description).slice(0, 200) : null,
          quantity: o.quantity === null || o.quantity === undefined ? null : Number(o.quantity),
          unitPrice: parseMoney(o.unitPrice as string | number),
          amount: parseMoney(o.amount as string | number),
        };
      });
    }
    out.extractionMethod = `${current.extractionMethod}+llm-byok`;
    return out;
  } catch {
    return current; // LLM failure must never break the pipeline.
  }
}
