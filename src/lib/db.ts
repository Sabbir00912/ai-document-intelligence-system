import { Pool } from "pg";
import { config } from "./config";

declare global {
  var __docIntelPool: Pool | undefined;
}

export const pool =
  globalThis.__docIntelPool ??
  new Pool({ connectionString: config.databaseUrl, max: 10 });

if (process.env.NODE_ENV !== "production") globalThis.__docIntelPool = pool;

export async function query<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await pool.query(sql, params as never[]);
  return res.rows as T[];
}
