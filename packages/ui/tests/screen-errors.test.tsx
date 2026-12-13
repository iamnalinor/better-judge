import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { providerError } from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { LoginView } from "@better-judge/ui/screens";

import { describeUiError } from "../src/screens/parts/error-view.ts";
import { PageQueryError } from "../src/screens/parts/page-query-error.tsx";
import { SubmitErrorBanner } from "../src/screens/workspace/submit-section.tsx";
import { createMockProvider, createMockRouter, TEST_INSTANCE } from "./support/mock-provider.ts";

describe("screen errors", () => {
  it("keeps localized read errors copyable with the safe provider detail", async () => {
    const user = userEvent.setup();
    const error = providerError({ kind: "forbidden", retryable: false }, "fixture raw reply", {
      reason: "ERR_PROB_UNAVAILABLE, token=fixture-secret",
      userMessage: "Эта задача недоступна.",
    });
    render(
      <PageQueryError error={error} onRetry={vi.fn()} operation="Не удалось открыть задачу" />,
    );
    const panel = screen.getByRole("alert");
    const diagnostic = "Не удалось открыть задачу. forbidden: ERR_PROB_UNAVAILABLE, token=[скрыто]";
    expect(panel).toHaveTextContent("Эта задача недоступна.");
    expect(panel).toHaveTextContent(diagnostic);
    expect(panel).not.toHaveTextContent("fixture raw reply");
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(diagnostic);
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
    expect(await screen.findByText(expected)).toBeVisible();
    expect(screen.queryByText(/sensitive server reply/u)).toBeNull();
    const password = screen.getByLabelText("Пароль", { selector: "input" });
    expect(password).toHaveValue("example");
    expect(password).not.toHaveFocus();
    expect(password).not.toHaveAttribute("aria-invalid");
    expect(screen.getByLabelText("Логин")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByRole("button", { name: "Скрыть пароль" })).toBeVisible();
    app.dispose();
  });

  it("shows provider copy as plain text and omits technical diagnostics when localized", async () => {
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
    expect(screen.getByText("Проверь посылку в разделе <Посылки>.")).toBeVisible();
    expect(screen.queryByText("submitOutcomeUnknown: MISSING_RECEIPT")).toBeNull();
    expect(screen.queryByText("sensitive reply")).toBeNull();
    expect(describeUiError(error).summary).toBeUndefined();
    await userEvent.click(screen.getByRole("button", { name: "Проверить посылки" }));
    expect(onCheckRuns).toHaveBeenCalledOnce();
  });

  it("falls back to the error kind without a user message", () => {
    const error = providerError({ kind: "contestNotRunning", retryable: false }, null, {
      reason: "CONTEST_STATE",
    });
    expect(describeUiError(error)).toMatchObject({
      title: "Контест недоступен",
      description: "Контест ещё не начался или уже завершён.",
      summary: "contestNotRunning: CONTEST_STATE",
    });
  });

  it("keeps a neutral title when the provider gives no precise login reason", () => {
    expect(
      describeUiError(providerError({ kind: "invalidCredentials", retryable: false }, null)).title,
    ).toBe("Не удалось войти");
  });
});
