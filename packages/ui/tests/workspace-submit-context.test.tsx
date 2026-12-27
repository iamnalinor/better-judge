import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  problemId,
  providerError,
  runId,
  type SubmitReceipt,
} from "@better-judge/contract";

import { TEST_USER } from "./support/mock-provider.ts";
import {
  advance,
  clearDraft,
  CODE,
  contestWithDraft,
  mountWorkspace,
  prepareDraft,
  problem,
  settle,
  trackStatementScroll,
} from "./support/submission-workspace.tsx";

const click = async (name: RegExp | string): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};

const expectPendingSubmission = (): void => {
  // The dock also has a clickable status with the same label.
  const submit = screen.getByTitle("Ctrl+Shift+Enter");
  expect(submit).toHaveAccessibleName("Отправляем");
  expect(submit).toBeDisabled();
  expect(screen.getAllByRole("button", { name: "Отправляем" })).toHaveLength(2);
};

const startSubmission = async (submit: ContestSession["submit"], isOffline = false) => {
  const { app } = mountWorkspace(await contestWithDraft(submit, () => Promise.resolve([])));
  await settle();
  if (isOffline) {
    onlineManager.setOnline(false);
  }
  await click("Отправить");
  return app;
};

describe("submission context", () => {
  beforeEach(prepareDraft);
  afterEach(clearDraft);

  it("preserves the open draft and submission target when a restored variant omits A", async () => {
    const listeners = new Set<() => void>();
    let version = 0;
    const submit = vi.fn<ContestSession["submit"]>().mockResolvedValue({ runId: runId("42") });
    const base = await contestWithDraft(submit, () => Promise.resolve([]));
    const { app } = mountWorkspace({
      ...base,
      publication: {
        subscribe: (listener) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
        snapshot: () => ({ version, publishedVersion: version }),
        selectDeadlines: (loaded) => loaded,
        retry: () => Promise.resolve(),
      },
      variant: {
        load: () =>
          Promise.resolve(version === 0 ? [problem.id, problemId("2")] : [problemId("2")]),
      },
    });
    await settle();
    expect(screen.getByRole("button", { name: /^A\./u })).toBeVisible();
    act(() => {
      version += 1;
      for (const listener of listeners) {
        listener();
      }
    });
    await settle();
    expect(screen.queryByRole("button", { name: /^A\./u })).toBeNull();
    expect(screen.getByRole("button", { name: /^B\./u })).toBeVisible();
    expect(screen.getByTestId("location").textContent).toBe("/ejudge/contests/2401/problem/1");
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(CODE);
    trackStatementScroll();
    await click("Отправить");
    expect(submit.mock.calls[0]?.[0]).toMatchObject({ problemId: problem.id, source: CODE });
    app.dispose();
  });

  it.each([true, false])(
    "blocks a second send after leaving and returning (offline: %s)",
    async (isOffline) => {
      const receipt = Promise.withResolvers<SubmitReceipt>();
      const submit = vi.fn(() => receipt.promise);
      const app = await startSubmission(submit, isOffline);
      await click(/^B\./u);
      expect(screen.getByRole("button", { name: "Отправить" })).toBeVisible();
      await click(/^A\./u);
      expectPendingSubmission();
      fireEvent.keyDown(screen.getByRole("textbox", { name: "Редактор кода" }), {
        ctrlKey: true,
        shiftKey: true,
        key: "Enter",
      });
      onlineManager.setOnline(true);
      await settle();
      receipt.resolve({ runId: runId("17") });
      await settle();
      expect(submit).toHaveBeenCalledOnce();
      expect(screen.getByTestId("location").textContent).toBe("/ejudge/contests/2401/problem/1");
      app.dispose();
    },
  );

  it.each([true, false])(
    "shows a late unknown outcome only on A (already back: %s)",
    async (back) => {
      const receipt = Promise.withResolvers<SubmitReceipt>();
      const app = await startSubmission(() => receipt.promise);
      await click(/^B\./u);
      if (back) {
        await click(/^A\./u);
      }
      receipt.reject(providerError({ kind: "submitOutcomeUnknown", retryable: false }, null));
      await settle();
      if (!back) {
        await advance(360_000);
        await click(/^A\./u);
      }
      expect(screen.getByRole("alert")).toHaveTextContent("Результат отправки неизвестен");
      await click("Проверить посылки");
      expect(screen.getByTestId("location").textContent).toBe(
        "/ejudge/contests/2401/problem/1?tab=runs",
      );
      expect(screen.queryByRole("alert")).toBeNull();
      app.dispose();
    },
  );

  it("keeps independent requests and feedback for two problems", async () => {
    const first = Promise.withResolvers<SubmitReceipt>();
    const second = Promise.withResolvers<SubmitReceipt>();
    const submit = vi.fn<ContestSession["submit"]>((input) =>
      input.problemId === problem.id ? first.promise : second.promise,
    );
    const app = await startSubmission(submit);
    await click(/^B\./u);
    fireEvent.change(screen.getByRole("textbox", { name: "Редактор кода" }), {
      target: { value: "int main() {}" },
    });
    await click("Отправить");
    expect(submit).toHaveBeenCalledTimes(2);
    first.reject(providerError({ kind: "submitOutcomeUnknown", retryable: false }, null));
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
    expectPendingSubmission();
    await click(/^A\./u);
    second.resolve({ runId: runId("18") });
    await settle();
    expect(screen.getByTestId("location").textContent).toBe("/ejudge/contests/2401/problem/1");
    expect(screen.getByRole("alert")).toHaveTextContent("Результат отправки неизвестен");
    await click("Скрыть");
    await click(/^B\./u);
    expect(screen.getByRole("button", { name: "Отправлено" })).toBeVisible();
    await advance(1200);
    expect(screen.getByRole("button", { name: "Отправить" })).toBeEnabled();
    await click(/^A\./u);
    expect(screen.queryByRole("alert")).toBeNull();
    app.dispose();
  });

  it.each(["sessionExpired", "submitOutcomeUnknown"] as const)(
    "ignores a late %s after the same account has started a different session",
    async (kind) => {
      const receipt = Promise.withResolvers<SubmitReceipt>();
      const session = await contestWithDraft(
        () => receipt.promise,
        () => Promise.resolve([]),
      );
      const { app } = mountWorkspace(session);
      await settle();
      await click("Отправить");
      act(() => {
        app.setSession({ ...session });
      });
      receipt.reject(providerError({ kind, retryable: false }, null));
      await settle();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByRole("button", { name: "Отправить" })).toBeEnabled();
      app.dispose();
    },
  );

  it("explains that reauthentication did not resend the solution and waits for a new click", async () => {
    const submit = vi
      .fn<ContestSession["submit"]>()
      .mockRejectedValueOnce(providerError({ kind: "sessionExpired", retryable: false }, null))
      .mockResolvedValue({ runId: runId("17") });
    const app = await startSubmission(submit);
    expect(app.reauth.getPrompt()).not.toBeNull();
    await act(async () => {
      await app.reauth.submit({ login: TEST_USER.login, password: "example" });
    });
    await settle();
    await advance(10_000);
    expect(app.reauth.getPrompt()).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("Решение не отправлено");
    expect(screen.getByRole("alert")).toHaveTextContent("нажми «Отправить»");
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(CODE);
    expect(submit).toHaveBeenCalledOnce();
    const scroll = trackStatementScroll();
    await click("Отправить");
    expect(scroll).toHaveBeenCalledOnce();
    expect(submit).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("location").textContent).toBe(
      "/ejudge/contests/2401/problem/1?tab=runs&run=17",
    );
    app.dispose();
  });
});
