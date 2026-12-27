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
  try {
    await job.run();
  } catch (error) {
    console.error(`Job ${job.name} failed`, error);
  }
}
