import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { providerError, providerFailureForUi } from "@better-judge/contract";

import { describePageError } from "../src/screens/parts/error-view.ts";
import { PageQueryError } from "../src/screens/parts/page-query-error.tsx";

it.each([
  [
    "host_permission",
    "Разреши расширению доступ к judge.example и повтори действие. Запрос не отправлен.",
    "No host permission for https://judge.example/*",
  ],
  [
    "host_permission_check_failed",
    "Не удалось проверить доступ к judge.example. Запрос не отправлен.",
    "Could not check the host permission for https://judge.example/*: Tab closed",
  ],
] as const)(
  "keeps the transport explanation and copyable cause of %s",
  async (code, userMessage, uiDiagnostic) => {
    const user = userEvent.setup();
    const error = providerFailureForUi(
      providerError({ kind: "forbidden", retryable: false }, undefined, {
        code,
        reason: code,
        notice: {
          key: code === "host_permission" ? "allowHost" : "checkHost",
          host: "judge.example",
        },
        uiDiagnostic,
      }),
    );
    expect(describePageError(error, { resource: "problem" }).description).toBe(userMessage);
    render(<PageQueryError error={error} onRetry={vi.fn()} />);
    expect(screen.getByText(userMessage)).toBeVisible();
    const line = screen.getByRole("alert").querySelector("code")?.textContent;
    expect(line).toContain(uiDiagnostic);
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(line);
  },
);
