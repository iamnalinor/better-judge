import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { providerError, providerFailureForUi } from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { LoginView } from "@better-judge/ui/screens";

import { projectErrorForLog } from "../src/app/safe-error.ts";
import { describePageError, describeUiError } from "../src/screens/parts/error-view.ts";
import { PageQueryError } from "../src/screens/parts/page-query-error.tsx";
import { SubmitErrorBanner } from "../src/screens/workspace/submit-section.tsx";
import { createMockProvider, createMockRouter, TEST_INSTANCE } from "./support/mock-provider.ts";

describe("screen errors", () => {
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
      const diagnostic = "forbidden: ERR_PROB_UNAVAILABLE, token=[скрыто]";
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
      summary: "forbidden: ERR_PROB_UNAVAILABLE, token=[скрыто]",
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
        `contest-status-json · https://judge.example/cgi-bin/client · HTTP ${status} · Unexpected gateway response\nAuthorization: [скрыто]\nRequest trace 42`,
      );
      expect(panel).not.toHaveTextContent(
        /fixture-secret|raw reply|повреждённом формате|нет прав/u,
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

  it.each([
    [3000, " · Можно повторить через 3 с"],
    [0, " · Можно повторить сейчас"],
    [undefined, ""],
    [NaN, ""],
  ] as const)(
    "shows and copies available HTTP 429 retry information (%s)",
    async (retryAfterMs, hint) => {
      const user = userEvent.setup();
      const error = providerError({ kind: "rateLimited", retryable: false }, null, {
        requestDiagnostic: {
          operation: "standings",
          resource: "https://judge.example/cgi-bin/client",
          status: 429,
        },
      });
      const failure = providerFailureForUi(Object.assign(error, { retryAfterMs }));
      render(<PageQueryError error={failure} onRetry={vi.fn()} />);
      const text = `standings · https://judge.example/cgi-bin/client · HTTP 429${hint}`;
      expect(screen.getByText(text, { exact: true })).toBeVisible();
      await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
      expect(await navigator.clipboard.readText()).toBe(text);
    },
  );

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
    ["Сервер отказал во входе", "Сервер отказал во входе"],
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
    const diagnostic = `${expected}: invalidCredentials: ERR_PERMISSION_DENIED`;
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

  it("shows and copies the diagnostic alongside the submission warning", async () => {
    const user = userEvent.setup();
    const onCheckRuns = vi.fn();
    const error = providerError(
      { kind: "submitOutcomeUnknown", retryable: false },
      "sensitive reply",
      {
        reason: "MISSING_RECEIPT",
        userMessage: "Проверь посылку в разделе <Посылки>.",
      },
    );
    render(
      <SubmitErrorBanner
        error={describeUiError(error)}
        onCheckRuns={onCheckRuns}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.getByText(/^Проверь посылку в разделе <Посылки>\./u)).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("посылка могла дойти");
    const diagnostic = "submitOutcomeUnknown: MISSING_RECEIPT";
    expect(screen.getByText(diagnostic)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(diagnostic);
    expect(screen.queryByText("sensitive reply")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Проверить посылки" }));
    expect(onCheckRuns).toHaveBeenCalledOnce();
  });

  it("falls back to the error kind without a user message", () => {
    const error = providerError({ kind: "contestNotRunning", retryable: false }, null, {
      reason: "CONTEST_STATE",
    });
    expect(describeUiError(error)).toMatchObject({
      title: "Контест недоступен",
      description: "Контест ещё не начался или уже завершён",
      summary: "contestNotRunning: CONTEST_STATE",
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
    ["Причина от внешнего провайдера.", "Причина от внешнего провайдера."],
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
    },
  );

  it("keeps a neutral title when the provider gives no precise login reason", () => {
    expect(
      describeUiError(providerError({ kind: "invalidCredentials", retryable: false }, null)).title,
    ).toBe("Не удалось войти");
  });
});
