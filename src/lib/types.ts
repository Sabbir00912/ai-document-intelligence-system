export type DocumentStatus =
  | "queued"
  | "processing"
  | "completed"
  | "needs_review"
  | "failed";

export interface LineItem {
  description: string | null;
  quantity: number | null;
  unitPrice: number | null;
  amount: number | null;
}

export interface InvoiceData {
  invoiceNumber: string | null;
  invoiceDate: string | null; // ISO yyyy-mm-dd when parseable
  supplierName: string | null;
  customerName: string | null;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  currency: string | null;
  lineItems: LineItem[];
  /** 0..1 heuristic confidence per field; missing fields stay null, never invented. */
  confidence: Record<string, number>;
  extractionMethod: string;
}

export interface ValidationIssue {
  code: string;
  severity: "error" | "warning";
  field: string | null;
  message: string;
}

export interface ExtractedDocument {
  text: string;
  pageCount: number | null;
  sheetNames: string[];
  structuredRows: Record<string, unknown>[];
  method: string;
  warnings: string[];
}

export interface DocumentRecord {
  id: string;
  originalName: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  sha256: string;
  status: DocumentStatus;
  pageCount: number | null;
  extractedText: string | null;
  invoice: InvoiceData | null;
  validationIssues: ValidationIssue[];
  needsReview: boolean;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ComparisonStatus =
  | "match"
  | "mismatch"
  | "missing_left"
  | "missing_right"
  | "missing_both";

export interface FieldComparison {
  field: string;
  label: string;
  left: string | number | null;
  right: string | number | null;
  status: ComparisonStatus;
  weight: number;
  difference?: number | null;
}

export interface LineItemComparison {
  left: LineItem | null;
  right: LineItem | null;
  status: ComparisonStatus;
}

export interface ReconciliationReport {
  id?: string;
  left: { id: string; originalName: string; extension: string };
  right: { id: string; originalName: string; extension: string };
  fields: FieldComparison[];
  lineItems: LineItemComparison[];
  summary: {
    score: number; // 0..100 weighted match score
    status: "matched" | "partial_match" | "mismatch" | "insufficient_data";
    matchedFields: number;
    mismatchedFields: number;
    missingFields: number;
    comparableFields: number;
    lineItemsMatched: number;
    lineItemsTotal: number;
  };
  createdAt: string;
}

export const emptyInvoice = (method = "deterministic"): InvoiceData => ({
  invoiceNumber: null,
  invoiceDate: null,
  supplierName: null,
  customerName: null,
  subtotal: null,
  tax: null,
  total: null,
  currency: null,
  lineItems: [],
  confidence: {},
  extractionMethod: method,
});
