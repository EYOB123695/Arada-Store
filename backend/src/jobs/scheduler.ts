import { randomUUID } from "node:crypto";
import { log, runWithRequestId } from "../observability/log.js";
import { jobSeconds } from "../observability/metrics.js";

export interface Job {
  name: string;
  everyMs: number;
  run: () => Promise<unknown>;
}

/**
 * Runs each job again and again inside the API process. A job never overlaps with itself, and one
 * failure does not stop the next round. Every job must be safe to run on several servers at once.
 */
export function startJobs(jobs: Job[]): { stop: () => Promise<void> } {
  let stopped = false;
  const timers = new Map<string, NodeJS.Timeout>();
  const running = new Set<Promise<void>>();

  function schedule(job: Job) {
    if (stopped) return;
    timers.set(job.name, setTimeout(() => {
      const round = runOnce(job).finally(() => {
        running.delete(round);
        schedule(job);
      });
      running.add(round);
    }, job.everyMs));
  }
  jobs.forEach(schedule);

  return {
    async stop() {
      stopped = true;
      timers.forEach((timer) => clearTimeout(timer));
      await Promise.all(running);
    },
  };
}

async function runOnce(job: Job): Promise<void> {
  const stop = jobSeconds.startTimer({ task: job.name });
  try {
    // The jobs have ids too, so all lines of one round can be found together.
    await runWithRequestId(`job-${randomUUID()}`, job.run);
    stop({ result: "ok" });
  } catch (error) {
    stop({ result: "failed" });
    log.error({ err: error, job: job.name }, "job failed");
  }
}
