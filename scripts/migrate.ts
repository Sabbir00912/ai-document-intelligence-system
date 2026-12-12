import { pool } from "../src/lib/db";
import { migrate } from "../src/lib/schema";

async function main() {
  // Create the database if connecting to it fails because it does not exist.
  try {
    await pool.query("SELECT 1");
  } catch (e) {
    const url = new URL(process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/care_guide_documents");
    const dbName = url.pathname.slice(1);
    url.pathname = "/postgres";
    const { Pool } = await import("pg");
    const admin = new Pool({ connectionString: url.toString() });
    await admin.query(`CREATE DATABASE "${dbName.replace(/"/g, "")}"`).catch(() => undefined);
    await admin.end();
    if (!dbName) throw e;
  }
  const { pgvector } = await migrate();
  console.log(`Migration complete. pgvector: ${pgvector ? "enabled" : "not available (array fallback)"}`);
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
