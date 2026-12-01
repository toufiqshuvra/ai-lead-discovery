import { createClient } from "@supabase/supabase-js";
import { call, shutdown } from "api-anything";
import { createAIClient } from "./ai.mjs";
import { createApiCatalog } from "./catalog.mjs";
import { processResearchJob } from "./processor.mjs";
import { createRepository } from "./repository.mjs";

const required = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"];
for (const name of required) {
  if (!process.env[name]) throw new Error(`${name} is required by the worker.`);
}

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const repository = createRepository(supabase);
const ai = createAIClient();
const catalog = createApiCatalog();
const pollMs = Math.max(5000, Number(process.env.WORKER_POLL_INTERVAL_MS || 15000));
const batchSize = Math.max(1, Math.min(50, Number(process.env.WORKER_BATCH_SIZE || 5)));
let stopping = false;

async function pollOnce() {
  await repository.enqueueDueSchedules(batchSize);
  if (stopping || !ai.available()) {
    console.info("[AI] No provider available; leaving queued jobs untouched.");
    return 0;
  }
  // Claim one at a time so a quota failure does not strand an entire claimed batch.
  const jobs = await repository.claimJobs(1);
  for (const job of jobs) {
    // Finish the claimed job even when a shutdown was requested.
    const result = await processResearchJob({
      job,
      repository,
      apiCall: call,
      classify: ai.classify,
      classifyRecords: ai.classifyRecords,
      planResearch: ai.planResearch,
      catalog,
    });
    console.info(JSON.stringify({ event: "research_job_finished", jobId: job.id, workspaceId: job.workspace_id, ...result }));
  }
  return jobs.length;
}

async function main() {
  const once = process.argv.includes("--once");
  console.info(JSON.stringify({ event: "worker_started", pollMs, batchSize, once }));
  do {
    try {
      const claimed = await pollOnce();
      if (once && claimed === 0) break;
    } catch (error) {
      console.error(JSON.stringify({ event: "worker_poll_failed", message: error instanceof Error ? error.message : "Unknown worker error" }));
      if (once) process.exitCode = 1;
    }
    if (!once && !stopping) await new Promise((resolve) => setTimeout(resolve, pollMs));
  } while (!once && !stopping);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => { stopping = true; });
}

try {
  await main();
} finally {
  await shutdown();
  console.info(JSON.stringify({ event: "worker_stopped" }));
}
