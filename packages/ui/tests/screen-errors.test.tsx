import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { providerError } from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { LoginView } from "@better-judge/ui/screens";

import { describeUiError } from "../src/screens/parts/error-view.ts";
import { createMockProvider, createMockRouter, TEST_INSTANCE } from "./support/mock-provider.ts";

describe("screen errors", () => {
  it("shows a denied login in the form without guessing why the server refused it", async () => {
    const user = userEvent.setup();
    const login = vi.fn().mockRejectedValue(
      providerError({ kind: "invalidCredentials", retryable: false }, "sensitive server reply", {
        reason: "ERR_PERMISSION_DENIED",
        userReason: "accessDenied",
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
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(
      await screen.findByText("Сервер отказал во входе (ERR_PERMISSION_DENIED)"),
    ).toBeVisible();
    expect(screen.queryByText(/sensitive server reply/u)).toBeNull();
    app.dispose();
  });

  it.each([
    ["contestFinished", "Контест уже завершён"],
    ["contestNotStarted", "Контест ещё не начался"],
  ] as const)("distinguishes contest state %s", (userReason, title) => {
    const error = providerError({ kind: "contestNotRunning", retryable: false }, null, {
      reason: "CONTEST_STATE",
      userReason,
    });
    expect(describeUiError(error).title).toBe(title);
  });

  it("keeps a neutral title when the provider gives no precise login reason", () => {
    expect(
      describeUiError(providerError({ kind: "invalidCredentials", retryable: false }, null)).title,
    ).toBe("Не удалось войти");
  });
});
