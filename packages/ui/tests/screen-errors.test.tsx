import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  languageId,
  problemId,
  providerError,
  providerFailureForUi,
  runId,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { LoginView, RunDetailView } from "@better-judge/ui/screens";

import { projectErrorForLog } from "../src/app/safe-error.ts";
import {
  describePageError,
  describeUiError,
  formatInlineError,
} from "../src/screens/parts/error-view.ts";
import { PageQueryError } from "../src/screens/parts/page-query-error.tsx";
import { SubmitErrorBanner } from "../src/screens/workspace/submit-section.tsx";
import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

const RATE_LIMITED_LINE = "HTTP 429 on https://judge.example/cgi-bin/client by standings";

/** The judge's refusal of a standings page, with the wait it asked for, when it named one. */
const rateLimited = (waitMs: number | undefined): ReturnType<typeof providerFailureForUi> => {
  const error = providerError({ kind: "rateLimited", retryable: false }, null, {
    requestDiagnostic: {
      operation: "standings",
      resource: "https://judge.example/cgi-bin/client",
      status: 429,
    },
  });
  const isKnownWait = Number.isSafeInteger(waitMs);
  return providerFailureForUi(
    Object.assign(error, {
      retryAfterMs: waitMs,
      ...(isKnownWait && { retryAt: Date.now() + (waitMs ?? 0) }),
    }),
  );
};

describe("screen errors", () => {
  it.each([
    ["forbidden", "ERR_DISQUALIFIED", "Доступ запрещён"],
    ["rateLimited", "ERR_RATE_EXCEEDED", "Слишком много запросов"],
  ] as const)("shows the judge code without the internal %s name", (kind, reason, label) => {
    const error = providerError({ kind, retryable: false }, null, { reason });
    expect(formatInlineError(error)).toBe(`${label}: ${reason}`);
  });

  it.each(["sessionExpired", "notFound", "forbidden"] as const)(
    "omits bare %s from the panel and inline text",
    (kind) => {
      const error = providerError({ kind, retryable: false }, null);
      render(<PageQueryError error={error} onRetry={vi.fn()} />);
      expect(screen.getByRole("alert").querySelector("code")).toBeNull();
      expect(formatInlineError(error)).toBe(describeUiError(error).title);
    },
  );

  it.each(["Доступ запрещён", "Эта задача недоступна."])(
    "uses the forbidden title alone while preserving the concrete copyable cause (%s)",
    async (userMessage) => {
      const user = userEvent.setup();
      const error = providerError({ kind: "forbidden", retryable: false }, "fixture raw reply", {
        reason: "ERR_PROB_UNAVAILABLE, token=fixture-secret",
        userMessage,
      });
      render(<PageQueryError error={error} onRetry={vi.fn()} />);
      const panel = screen.getByRole("alert");
      // The judge's code stays; the token it named leaves the line with its separator.
      const diagnostic = "ERR_PROB_UNAVAILABLE";
      expect(screen.getByRole("heading", { name: "Нет доступа к ресурсу" })).toBeVisible();
      expect(screen.queryByText(userMessage, { exact: true })).not.toBeInTheDocument();
      expect(panel).toHaveTextContent(diagnostic);
      expect(panel).not.toHaveTextContent("fixture raw reply");
      await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
      expect(await navigator.clipboard.readText()).toBe(diagnostic);
    },
  );
  it("uses structured problem context for forbidden titles and preserves the exact cause", () => {
    const error = providerError({ kind: "forbidden", retryable: false }, "fixture raw reply", {
      reason: "ERR_PROB_UNAVAILABLE, token=fixture-secret",
      userMessage: "Эта задача недоступна.",
    });
    expect(describePageError(error, "problem")).toMatchObject({
      title: "Эта задача недоступна",
      description: "",
      summary: "ERR_PROB_UNAVAILABLE",
    });
    expect(describePageError(error)).toMatchObject({
      title: "Нет доступа к ресурсу",
      description: "",
    });
  });
  it.each([401, 403, 429, 502, 503])(
    "keeps the HTTP %i diagnostic visible and copyable",
    async (status) => {
      const user = userEvent.setup();
      const retry = vi.fn();
      const error = providerError(
        { kind: status === 403 ? "forbidden" : "protocol", retryable: false },
        "raw reply",
        {
          httpStatus: status,
          uiDiagnostic:
            "Unexpected gateway response\nAuthorization: Bearer fixture-secret\nRequest trace 42",
          requestDiagnostic: {
            operation: "contest-status-json",
            resource: "https://judge.example/cgi-bin/client",
            status,
          },
        },
      );
      render(<PageQueryError error={error} onRetry={retry} />);
      const panel = screen.getByRole("alert");
      const diagnostic = panel.querySelector("code")?.textContent;
      expect(diagnostic).toBe(
        `HTTP ${status} on https://judge.example/cgi-bin/client by contest-status-json, Unexpected gateway response\nRequest trace 42`,
      );
      expect(panel).not.toHaveTextContent(
        /fixture-secret|Authorization|raw reply|повреждённом формате|нет прав/u,
      );
      await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
      expect(await navigator.clipboard.readText()).toBe(diagnostic);
      const retryButton = screen.getByRole("button", { name: /^Повторить$/u });
      expect(retryButton.firstElementChild).toHaveAttribute("aria-hidden", "true");
      expect(retryButton.firstElementChild).toHaveAttribute("stroke", "currentColor");
      await user.click(retryButton);
      expect(retry).toHaveBeenCalledOnce();
      expect(projectErrorForLog(error)).not.toHaveProperty("uiDiagnostic");
    },
  );

  it.each([undefined, NaN, 0])(
    "shows and copies the line alone and offers a ready retry when no wait is due (%s)",
    async (waitMs) => {
      const user = userEvent.setup();
      const retry = vi.fn();
      render(<PageQueryError error={rateLimited(waitMs)} onRetry={retry} />);
      expect(screen.getByText(RATE_LIMITED_LINE, { exact: true })).toBeVisible();
      await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
      expect(await navigator.clipboard.readText()).toBe(RATE_LIMITED_LINE);
      const retryButton = screen.getByRole("button", { name: "Повторить" });
      expect(retryButton).toBeEnabled();
      await user.click(retryButton);
      expect(retry).toHaveBeenCalledOnce();
    },
  );

  it("shows the retry as busy until the repeated read settles", async () => {
    const user = userEvent.setup();
    const attempt = Promise.withResolvers<undefined>();
    const retry = vi.fn(async () => {
      await attempt.promise;
    });
    const error = providerError({ kind: "offline", retryable: true }, null);
    render(<PageQueryError error={error} onRetry={retry} />);
    const retryButton = screen.getByRole("button", { name: "Повторить" });
    await user.click(retryButton);
    expect(retryButton).toBeDisabled();
    expect(retryButton).toHaveAttribute("aria-busy", "true");
    expect(retryButton.querySelector("svg")).toHaveClass("bj-spin");
    await user.click(retryButton);
    expect(retry).toHaveBeenCalledOnce();
    await act(async () => {
      attempt.resolve(undefined);
      await attempt.promise;
    });
    expect(retryButton).toBeEnabled();
    expect(retryButton).toHaveAttribute("aria-busy", "false");
    expect(retryButton.querySelector("svg")).not.toHaveClass("bj-spin");
  });

  it("shows the retry as busy while the caller reports a pending attempt", () => {
    const error = providerError({ kind: "offline", retryable: true }, null);
    render(<PageQueryError error={error} isRetrying onRetry={vi.fn()} />);
    const retryButton = screen.getByRole("button", { name: "Повторить" });
    expect(retryButton).toBeDisabled();
    expect(retryButton).toHaveAttribute("aria-busy", "true");
  });

  it("keeps the server's wait out of the line and counts it down in the retry button", () => {
    vi.useFakeTimers();
    try {
      const retry = vi.fn();
      render(<PageQueryError error={rateLimited(3000)} onRetry={retry} />);
      expect(screen.getByText(RATE_LIMITED_LINE, { exact: true })).toBeVisible();
      expect(screen.getByRole("button", { name: "Повторить через 3 с" })).toBeDisabled();
      act(() => {
        vi.advanceTimersByTime(1500);
      });
      expect(screen.getByRole("button", { name: "Повторить через 2 с" })).toBeDisabled();
      act(() => {
        vi.advanceTimersByTime(1600);
      });
      const ready = screen.getByRole("button", { name: "Повторить" });
      expect(ready).toBeEnabled();
      fireEvent.click(ready);
      expect(retry).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("counts down from the server's moment, not from the time the panel was opened", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-13T12:00:00Z"));
      const retryAt = Date.now() + 30_000;
      vi.setSystemTime(new Date("2026-12-13T12:00:27Z"));
      render(<PageQueryError error={rateLimited(30_000)} onRetry={vi.fn()} />);
      render(
        <PageQueryError
          error={Object.assign(rateLimited(30_000), { retryAt })}
          onRetry={vi.fn()}
        />,
      );
      // The first panel started its wait now, the second shows an error that happened 27 seconds ago.
      const buttons = screen.getAllByRole("button", { name: /Повторить/u });
      expect(buttons[1]).toHaveTextContent("Повторить через 3 с");
      act(() => {
        vi.advanceTimersByTime(3200);
      });
      expect(buttons[1]).toBeEnabled();
      expect(buttons[1]).toHaveTextContent("Повторить");
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts the new wait as soon as the panel shows a refusal with a later moment", () => {
    vi.useFakeTimers();
    try {
      const view = render(<PageQueryError error={rateLimited(1000)} onRetry={vi.fn()} />);
      act(() => {
        vi.advanceTimersByTime(1200);
      });
      expect(screen.getByRole("button", { name: "Повторить" })).toBeEnabled();
      // The retry was refused again, with a longer wait.
      view.rerender(<PageQueryError error={rateLimited(5000)} onRetry={vi.fn()} />);
      expect(screen.getByRole("button", { name: "Повторить через 5 с" })).toBeDisabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("copies the browser's unfamiliar error text without substituting a generic log label", async () => {
    const user = userEvent.setup();
    const error = new TypeError("Stream reset for fixture.txt");
    render(<PageQueryError error={error} onRetry={vi.fn()} />);
    const diagnostic = "TypeError: Stream reset for fixture.txt";
    expect(screen.getByText(diagnostic)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(diagnostic);
    expect(projectErrorForLog(error)).toMatchObject({ message: "Unexpected error" });
  });

  it.each([
    [undefined, "Неверный логин или пароль"],
    ["  ", "Неверный логин или пароль"],
    ["Сервер не принял логин или пароль", "Сервер не принял логин или пароль"],
  ])("shows the login error with provider copy %s", async (userMessage, expected) => {
    const user = userEvent.setup();
    const login = vi.fn().mockRejectedValue(
      providerError({ kind: "invalidCredentials", retryable: false }, "sensitive server reply", {
        reason: "ERR_PERMISSION_DENIED",
        ...(userMessage !== undefined && { userMessage }),
      }),
    );
    const app = createContestApp({
      provider: createMockProvider({ login }),
      instance: TEST_INSTANCE,
    });
    render(
      <ContestAppProvider app={app} router={createMockRouter()}>
        <LoginView contestId="1" />
      </ContestAppProvider>,
    );
    await user.type(screen.getByLabelText("Логин"), "participant");
    await user.type(screen.getByLabelText("Пароль", { selector: "input" }), "example");
    await user.click(screen.getByRole("button", { name: "Показать пароль" }));
    await user.click(screen.getByRole("button", { name: "Войти" }));
    const diagnostic = `${expected}: ERR_PERMISSION_DENIED`;
    expect(await screen.findByText(diagnostic)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(diagnostic);
    expect(screen.queryByText(/sensitive server reply/u)).toBeNull();
    const password = screen.getByLabelText("Пароль", { selector: "input" });
    expect(password).toHaveValue("example");
    expect(password).not.toHaveFocus();
    expect(password).not.toHaveAttribute("aria-invalid");
    expect(screen.getByLabelText("Логин")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByRole("button", { name: "Скрыть пароль" })).toBeVisible();
    app.dispose();
  });

  it.each([
    {
      label: "HTTP 502",
      error: providerError({ kind: "submitOutcomeUnknown", retryable: false }, "sensitive reply", {
        httpStatus: 502,
        requestDiagnostic: {
          operation: "submit-run",
          resource: "https://judge.example/cgi-bin/new-client",
          status: 502,
        },
        reason: "MISSING_RECEIPT",
        userMessage: "Проверь посылку в разделе <Посылки>.",
      }),
    },
    {
      label: "timeout",
      error: providerError({ kind: "submitOutcomeUnknown", retryable: false }, "sensitive reply", {
        timeoutMs: 10_000,
        uiDiagnostic: "Timeout after 10000 ms",
        requestDiagnostic: {
          operation: "submit-run",
          resource: "https://judge.example/cgi-bin/new-client",
        },
      }),
    },
    {
      label: "invalid reply",
      error: providerError({ kind: "submitOutcomeUnknown", retryable: false }, "sensitive reply", {
        uiDiagnostic: "invalid reply",
        requestDiagnostic: {
          operation: "submit-run",
          resource: "https://judge.example/cgi-bin/new-client",
        },
      }),
    },
  ])(
    "explains an unknown submission result without a line that would repeat the same request ($label)",
    ({ error }) => {
      render(
        <SubmitErrorBanner
          error={describeUiError(error)}
          onCheckRuns={vi.fn()}
          onDismiss={vi.fn()}
        />,
      );
      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent("Результат отправки неизвестен");
      expect(alert).toHaveTextContent(
        "Соединение прервалось до ответа сервера — посылка могла дойти. Проверь список посылок, прежде чем отправлять повторно.",
      );
      expect(screen.getByRole("button", { name: "Проверить посылки" })).toBeVisible();
      expect(screen.queryByRole("button", { name: /Повторить/u })).toBeNull();
      expect(alert.querySelector("code")).toBeNull();
      expect(alert).not.toHaveTextContent(/sensitive reply|submit-run|judge\.example/u);
      expect(screen.queryByRole("button", { name: "Скопировать ошибку" })).toBeNull();
    },
  );

  it.each([
    "Server rejected; api_token=testA; Cookie=key=testB; Authorization=Basic testC",
    "Server rejected; api_token: testA; Cookie: key=testB; Authorization: Basic testC",
  ])("redacts tokens, Cookie and Authorization in panel and clipboard (%s)", async (raw) => {
    const user = userEvent.setup();
    const error = providerError({ kind: "protocol", retryable: false }, null, {
      reason: "ERR_OPERATION_FAILED",
      uiDiagnostic: raw,
      requestDiagnostic: {
        operation: "contest-status-json",
        resource: "https://judge.example/cgi-bin/new-client",
      },
    });
    render(<PageQueryError error={error} onRetry={vi.fn()} />);
    const expected =
      "ERR_OPERATION_FAILED on https://judge.example/cgi-bin/new-client by contest-status-json, Server rejected";
    const alert = screen.getByRole("alert");
    expect(alert.querySelector("code")?.textContent).toBe(expected);
    expect(alert).not.toHaveTextContent(/testA|testB|testC|Cookie|Authorization|api_token/u);
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(expected);
  });

  it("keeps the verdict and shows a copyable retryable error when run source fails to load", async () => {
    const user = userEvent.setup();
    const sourceError = providerError({ kind: "protocol", retryable: true }, null, {
      httpStatus: 503,
      requestDiagnostic: {
        operation: "download-run",
        resource: "https://judge.example/cgi-bin/new-client",
        status: 503,
      },
    });
    const baseRun = {
      id: runId("7"),
      problemId: problemId("1"),
      languageId: languageId("2"),
      submittedAt: 1_700_000_000_000,
      verdict: { kind: "OK" as const },
      protocolDepth: "verdict" as const,
    };
    const run = vi
      .fn()
      .mockResolvedValueOnce({ ...baseRun, sourceError })
      .mockResolvedValueOnce({ ...baseRun, source: "print(42)\n" });
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
    });
    app.setSession({ ...createMockSession(), run });
    render(
      <ContestAppProvider app={app} router={createMockRouter()}>
        <RunDetailView contestId={TEST_CONTEST_REF.contestId} runId="7" />
      </ContestAppProvider>,
    );
    expect(await screen.findByText("Не удалось загрузить исходный код")).toBeVisible();
    const expected = "HTTP 503 on https://judge.example/cgi-bin/new-client by download-run";
    expect(screen.getByText(expected)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(expected);
    await user.click(screen.getByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("42")).toBeVisible();
    expect(screen.queryByText("Не удалось загрузить исходный код")).toBeNull();
    expect(screen.getByRole("main")).toHaveTextContent("print(42)");
    app.dispose();
  });

  it("shows and copies the line beside a submission the judge refused", async () => {
    const user = userEvent.setup();
    const onCheckRuns = vi.fn();
    const error = providerError({ kind: "forbidden", retryable: false }, "sensitive reply", {
      requestDiagnostic: {
        operation: "submit-run",
        resource: "https://judge.example/cgi-bin/new-client",
        status: 403,
      },
      userMessage: "Срок сдачи задачи истёк.",
    });
    render(
      <SubmitErrorBanner
        error={describeUiError(error)}
        onCheckRuns={onCheckRuns}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.getByText("Срок сдачи задачи истёк")).toBeVisible();
    const diagnostic = "HTTP 403 on https://judge.example/cgi-bin/new-client by submit-run";
    expect(screen.getByText(diagnostic)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(diagnostic);
    expect(screen.queryByText("sensitive reply")).toBeNull();
    expect(screen.queryByRole("button", { name: "Проверить посылки" })).toBeNull();
  });

  it("copies the message of a refused submission when it has no technical line", async () => {
    const user = userEvent.setup();
    const userMessage = "Индивидуальный доступ приостановлен";
    const error = providerError({ kind: "forbidden", retryable: false }, null, { userMessage });
    render(
      <SubmitErrorBanner
        error={describeUiError(error)}
        onCheckRuns={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.getAllByText(userMessage)).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(userMessage);
  });

  it("falls back to the error kind without a user message", () => {
    const error = providerError({ kind: "contestNotRunning", retryable: false }, null, {
      reason: "CONTEST_STATE",
    });
    expect(describeUiError(error)).toMatchObject({
      title: "Контест недоступен",
      description: "Контест ещё не начался или уже завершён",
      summary: "CONTEST_STATE",
    });
  });

  it.each([
    [
      "На этом сервере недоступен API общего входа eJudge.",
      "На этом сервере недоступен API общего входа eJudge",
    ],
    [
      "Смените пароль на сайте eJudge, затем вернитесь в Better Judge.",
      "Смените пароль на сайте eJudge, затем вернитесь в Better Judge",
    ],
    [
      "Повторите запрос. Если ошибка повторится, сообщите о ней.",
      "Повторите запрос. Если ошибка повторится, сообщите о ней.",
    ],
    // One sentence loses its final period wherever the provider's copy came from.
    ["Причина от внешнего провайдера.", "Причина от внешнего провайдера"],
    ["Соединение потеряно. Повторите попытку.", "Соединение потеряно. Повторите попытку."],
    ["Подождите 1.5 с.", "Подождите 1.5 с"],
  ])(
    "formats the panel description while keeping its diagnostic: %s",
    (userMessage, description) => {
      const error = providerError({ kind: "protocol", retryable: false }, null, {
        userMessage,
        uiDiagnostic: "Synthetic diagnostic.",
      });
      expect(describeUiError(error)).toMatchObject({
        description,
        userMessage,
        summary: "Synthetic diagnostic.",
      });
      // The same copy leads an inline error, before a colon.
      expect(formatInlineError(error)).toBe(`${description}: Synthetic diagnostic.`);
    },
  );

  it("keeps a neutral title when the provider gives no precise login reason", () => {
    expect(
      describeUiError(providerError({ kind: "invalidCredentials", retryable: false }, null)).title,
    ).toBe("Не удалось войти");
  });

  it("keeps structured judge codes when httpStatus and requestDiagnostic are both present", async () => {
    const user = userEvent.setup();
    const error = providerError({ kind: "forbidden", retryable: false }, null, {
      httpStatus: 403,
      code: "ERR_PERMISSION_DENIED",
      reason: "ERR_PERMISSION_DENIED",
      requestDiagnostic: { operation: "login-json", resource: "/a", status: 403 },
      uiDiagnostic: "Upstream rejected on /a by login-json",
    });
    render(<PageQueryError error={error} onRetry={vi.fn()} />);
    const line = "HTTP 403 on /a by login-json, ERR_PERMISSION_DENIED, Upstream rejected";
    expect(screen.getByText(line)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(line);
  });

  it.each(["SID=demo", " ".repeat(3)])(
    "falls back to copying the readable reason when uiDiagnostic redacts to blank (%j)",
    async (uiDiagnostic) => {
      const user = userEvent.setup();
      const error = providerError({ kind: "forbidden", retryable: false }, null, {
        userMessage: "Доступ приостановлен.",
        uiDiagnostic,
      });
      render(<PageQueryError error={error} onRetry={vi.fn()} />);
      const expected = "Доступ приостановлен";
      expect(screen.getByRole("alert").querySelector("code")?.textContent).toBe(expected);
      await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
      expect(await navigator.clipboard.readText()).toBe(expected);
    },
  );
});

it.each([
  { userMessage: "Индивидуальный доступ приостановлен", reason: undefined, code: undefined },
  { userMessage: "Сайт не выдал разрешения", reason: undefined, code: "host_permission" },
  {
    userMessage: "Смените пароль на сайте eJudge, затем вернитесь в Better Judge",
    reason: "PASSWORD_CHANGE_REQUIRED",
    code: undefined,
  },
])(
  "preserves the concrete refusal and copies its diagnostic once ($userMessage)",
  async ({ userMessage, reason, code }) => {
    const user = userEvent.setup();
    const error = providerError({ kind: "forbidden", retryable: false }, null, {
      userMessage: `${userMessage}., SID=demo`,
      ...(code !== undefined && { code }),
      ...(reason !== undefined && { reason }),
    });
    render(<PageQueryError error={error} onRetry={vi.fn()} />);
    expect(screen.getAllByText(userMessage)).toHaveLength(1);
    const diagnostic = screen.getByRole("alert").querySelector("code")?.textContent;
    expect(diagnostic).toBe(reason ?? userMessage);
    expect(screen.getByRole("alert")).not.toHaveTextContent("demo");
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(diagnostic);
  },
);

it.each([
  ["Upstream rejected on /a by login-json", "ERR_PERMISSION_DENIED, Upstream rejected"],
  ["HTTP 403 on /a by login-json", "ERR_PERMISSION_DENIED"],
  ["OTHER_ERR_PERMISSION_DENIED", "ERR_PERMISSION_DENIED, OTHER_ERR_PERMISSION_DENIED"],
])(
  "assembles one complete diagnostic even with a matching suffix (%s)",
  async (uiDiagnostic, specifics) => {
    const user = userEvent.setup();
    const error = providerError({ kind: "forbidden", retryable: false }, null, {
      reason: "ERR_PERMISSION_DENIED",
      requestDiagnostic: { operation: "login-json", resource: "/a", status: 403 },
      uiDiagnostic,
    });
    render(<PageQueryError error={error} onRetry={vi.fn()} />);
    const line = `HTTP 403 on /a by login-json, ${specifics}`;
    expect(screen.getByText(line)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(line);
  },
);
