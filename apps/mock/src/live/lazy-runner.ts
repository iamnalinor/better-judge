import { providerError, type Runner } from "@better-judge/contract";

export const createLazyLiveRunner = (load: () => Promise<Runner>): Runner => {
  let pending: Promise<Runner> | undefined;
  return {
    families: ["c", "cpp", "python"],
    run: async (job, signal) => {
      signal?.throwIfAborted();
      let loading: Promise<Runner> | undefined;
      let runner: Runner;
      try {
        pending ??= load();
        loading = pending;
        runner = await loading;
      } catch {
        if (pending === loading) {
          pending = undefined;
        }
        throw providerError({ kind: "protocol", retryable: true }, undefined, {
          notice: "runnerFailed",
        });
      }
      signal?.throwIfAborted();
      return await runner.run(job, signal);
    },
  };
};
