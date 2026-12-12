import { runNextJob } from "../src/lib/processor";

/** Standalone durable-queue worker: `npm run worker` (scale by running more). */
async function main() {
  console.log("Worker started; polling processing_jobs…");
  for (;;) {
    try {
      const did = await runNextJob();
      if (!did) await new Promise((r) => setTimeout(r, 1500));
    } catch (e) {
      console.error("worker error", e);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}
main();
