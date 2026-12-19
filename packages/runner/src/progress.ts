import type { RunJob, RunProgress } from "@better-judge/contract";

/** Progress goes to a host handler; its failure must not change a run or a shared load. */
export function guardProgress<T extends RunProgress>(
  handler: (progress: T) => void,
): (progress: T) => void {
  return (progress) => {
    try {
      handler(progress);
    } catch {
      // The run goes on whatever the host handler does.
    }
  };
}

export function guardJobProgress(job: RunJob): RunJob {
  return job.onProgress === undefined ? job : { ...job, onProgress: guardProgress(job.onProgress) };
}
