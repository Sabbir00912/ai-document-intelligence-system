import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { createWorker } from "tesseract.js";

export type OcrRecognizer = (image: Buffer) => Promise<string>;

let workerPromise: ReturnType<typeof createWorker> | null = null;

async function getWorker() {
  if (!workerPromise) {
    const cachePath = path.join(process.cwd(), "storage", "tesseract-cache");
    await fs.mkdir(cachePath, { recursive: true });
    workerPromise = createWorker("eng", undefined, { cachePath });
  }
  return workerPromise;
}

/** Local OCR via Tesseract.js (WASM). Language data is cached after first run. */
export const tesseractOcr: OcrRecognizer = async (image) => {
  const worker = await getWorker();
  const { data } = await worker.recognize(image);
  return data.text ?? "";
};

/** Normalise poor-quality scans: grayscale, contrast stretch, upscale small images. */
export async function preprocessImage(input: Buffer): Promise<Buffer> {
  const img = sharp(input, { failOn: "none" });
  const meta = await img.metadata();
  let pipeline = sharp(input, { failOn: "none" }).rotate().grayscale().normalize();
  if (meta.width && meta.width < 1600) {
    pipeline = pipeline.resize({ width: 1600 });
  }
  return pipeline.png().toBuffer();
}

export async function ocrImage(
  input: Buffer,
  recognize: OcrRecognizer = tesseractOcr,
): Promise<string> {
  const prepared = await preprocessImage(input);
  return recognize(prepared);
}
