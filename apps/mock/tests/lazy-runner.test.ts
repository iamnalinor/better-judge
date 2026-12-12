import { expect, it, vi } from "vitest";

import { languageId, type RunJob, type Runner, type RunReport } from "@better-judge/contract";

import { createLazyLiveRunner } from "../src/live/lazy-runner.ts";

const job: RunJob = {
  language: {
    id: languageId("1"),
    shortName: "python",
    name: "Python",
    toolchain: { family: "python", kind: "python" },
  },
  source: "print(2 + 2)",
  tests: [{ id: "sample", input: "", expected: "4" }],
  limits: { timeMs: 1000, memoryBytes: 64 * 1024 * 1024 },
};
const report: RunReport = {
  kind: "executed",
  approximate: false,
  tests: [{ id: "sample", stdout: "4", stderr: "", expected: "4", verdict: "OK" }],
};

it("loads on the first run and shares the runner across calls", async () => {
  const run = vi.fn<Runner["run"]>().mockResolvedValue(report);
  const load = vi.fn().mockResolvedValue({ families: ["python"], run } satisfies Runner);
  const runner = createLazyLiveRunner(load);
  const signal = new AbortController().signal;

  expect(runner.families).toEqual(["c", "cpp", "python"]);
  expect(load).not.toHaveBeenCalled();
  await expect(Promise.all([runner.run(job, signal), runner.run(job)])).resolves.toEqual([
    report,
    report,
  ]);
  await expect(runner.run(job)).resolves.toEqual(report);
  expect(load).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledWith(job, signal);
});

it("reports a load failure safely and tries again on the next run", async () => {
  const run = vi.fn<Runner["run"]>().mockResolvedValue(report);
  const load = vi
    .fn()
    .mockRejectedValueOnce(new Error("Fixture module failed"))
    .mockResolvedValueOnce({ families: ["python"], run } satisfies Runner);
  const runner = createLazyLiveRunner(load);

  await expect(runner.run(job)).rejects.toThrow(
    /^Не удалось загрузить локальный раннер\. Обновите страницу и повторите запуск\.$/u,
  );
  expect(run).not.toHaveBeenCalled();
  await expect(runner.run(job)).resolves.toEqual(report);
  expect(load).toHaveBeenCalledTimes(2);
});

it("skips a job cancelled while the module is loading", async () => {
  const run = vi.fn<Runner["run"]>().mockResolvedValue(report);
  const { promise, resolve } = Promise.withResolvers<Runner>();
  const load = vi.fn().mockReturnValue(promise);
  const runner = createLazyLiveRunner(load);
  const controller = new AbortController();
  const result = runner.run(job, controller.signal);

  controller.abort();
  resolve({ families: ["python"], run });

  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(run).not.toHaveBeenCalled();
  await expect(runner.run(job)).resolves.toEqual(report);
  expect(load).toHaveBeenCalledTimes(1);
});
