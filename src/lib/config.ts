import path from "node:path";

export const config = {
  databaseUrl:
    process.env.DATABASE_URL ??
    "postgres://postgres@127.0.0.1:5432/care_guide_documents",
  storageDir: path.resolve(/*turbopackIgnore: true*/ 
    process.env.STORAGE_DIR ?? path.join(process.cwd(), "storage", "uploads"),
  ),
  maxFileBytes: Number(process.env.MAX_FILE_BYTES ?? 100 * 1024 * 1024),
  maxFilesPerRequest: Number(process.env.MAX_FILES_PER_REQUEST ?? 20),
  // Safety ceiling for scanned-PDF OCR. Default covers the ~1000-page
  // scenario with headroom; OCR runs in page-range chunks (see below).
  ocrMaxPages: Number(process.env.OCR_MAX_PAGES ?? 2000),
  ocrChunkPages: Number(process.env.OCR_CHUNK_PAGES ?? 25),
  ocrDpi: Number(process.env.OCR_DPI ?? 200),
  apiKey: process.env.API_KEY ?? "",
  llm: {
    baseUrl: process.env.LLM_BASE_URL ?? "",
    apiKey: process.env.LLM_API_KEY ?? "",
    model: process.env.LLM_MODEL ?? "",
  },
};

export const SUPPORTED_EXTENSIONS = [
  "pdf",
  "jpg",
  "jpeg",
  "png",
  "tif",
  "tiff",
  "xlsx",
  "xls",
  "csv",
] as const;

export function extensionOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i + 1).toLowerCase() : "";
}
