import { NextResponse } from "next/server";
import { config } from "./config";

export function requireApiKey(req: Request): NextResponse | null {
  if (!config.apiKey) return null; // local/demo mode; set API_KEY in production
  const provided = req.headers.get("x-api-key") ?? "";
  if (provided !== config.apiKey) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

export const badRequest = (message: string) =>
  NextResponse.json({ error: message }, { status: 400 });
export const notFound = (message = "Not found") =>
  NextResponse.json({ error: message }, { status: 404 });
