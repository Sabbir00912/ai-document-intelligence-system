import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { config, extensionOf, SUPPORTED_EXTENSIONS } from "@/lib/config";
import { badRequest, requireApiKey } from "@/lib/http";
import { kickWorker } from "@/lib/processor";
import { createDocument, listDocuments } from "@/lib/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAGIC: Record<string, (b: Buffer) => boolean> = {
  pdf: (b) => b.subarray(0, 4).toString("latin1") === "%PDF",
  jpg: (b) => b[0] === 0xff && b[1] === 0xd8,
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8,
  png: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  tif: (b) => b.subarray(0, 2).toString("latin1") === "II" || b.subarray(0, 2).toString("latin1") === "MM",
  tiff: (b) => b.subarray(0, 2).toString("latin1") === "II" || b.subarray(0, 2).toString("latin1") === "MM",
  xlsx: (b) => b[0] === 0x50 && b[1] === 0x4b, // ZIP container
  xls: (b) => b.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0])),
  csv: () => true,
};

export async function GET(req: Request) {
  const denied = requireApiKey(req);
  if (denied) return denied;
  const documents = await listDocuments();
  return NextResponse.json({ documents });
}

/** Multi-file upload: multipart form field `files` (repeatable). */
export async function POST(req: Request) {
  const denied = requireApiKey(req);
  if (denied) return denied;
  const form = await req.formData().catch(() => null);
  if (!form) return badRequest("Expected multipart/form-data with `files`.");
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (!files.length) return badRequest("No files provided in `files` field.");
  if (files.length > config.maxFilesPerRequest)
    return badRequest(`Too many files (max ${config.maxFilesPerRequest}).`);

  await fs.mkdir(config.storageDir, { recursive: true });
  const accepted = [];
  const rejected: { name: string; reason: string }[] = [];

  for (const file of files) {
    const ext = extensionOf(file.name);
    if (!(SUPPORTED_EXTENSIONS as readonly string[]).includes(ext)) {
      rejected.push({ name: file.name, reason: `Unsupported type .${ext}` });
      continue;
    }
    if (file.size === 0 || file.size > config.maxFileBytes) {
      rejected.push({ name: file.name, reason: `Size must be 1..${config.maxFileBytes} bytes` });
      continue;
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    if (!MAGIC[ext]?.(buffer)) {
      rejected.push({ name: file.name, reason: "File content does not match its extension" });
      continue;
    }
    const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
    const storedName = `${crypto.randomUUID()}.${ext}`;
    const storagePath = path.join(/*turbopackIgnore: true*/ config.storageDir, storedName);
    await fs.writeFile(storagePath, buffer);
    const doc = await createDocument({
      originalName: path.basename(file.name).slice(0, 255),
      mimeType: file.type, extension: ext, sizeBytes: file.size,
      sha256, storagePath,
    });
    accepted.push(doc);
  }
  kickWorker();
  return NextResponse.json(
    { documents: accepted, rejected },
    { status: accepted.length ? 202 : 400 },
  );
}
