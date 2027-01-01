import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { problemId } from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { ProblemWorkspace } from "@better-judge/ui/screens";

import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";
import { renderedToasts } from "./support/toasts.ts";

describe("workspace source upload", () => {
  it("keeps the most recently selected file and reports a read failure", async () => {
    const user = userEvent.setup();
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    const session = createMockSession();
    const initialStatus = await session.status();
    app.setSession({
      ...session,
      status: () =>
        Promise.resolve({
          ...initialStatus,
          problems: [{ id: problemId("1"), shortName: "A", viewable: true, submittable: true }],
        }),
    });
    render(
      <ContestAppProvider app={app} router={createMockRouter()}>
        <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} problemId="1" />
      </ContestAppProvider>,
    );

    const input = await screen.findByLabelText("Загрузить файл");
    const editor = screen.getByRole("textbox", { name: "Редактор кода" });
    const delayed = new File(["old"], "old.c");
    const first = Promise.withResolvers<string>();
    vi.spyOn(delayed, "text").mockReturnValue(first.promise);
    await user.upload(input, delayed);
    await user.upload(input, new File(["new\r\n"], "new.c"));

    expect(editor).toHaveValue("new\n");
    await act(async () => {
      first.resolve("old");
      await first.promise;
    });
    expect(editor).toHaveValue("new\n");

    const broken = new File(["old"], "broken.c");
    vi.spyOn(broken, "text").mockRejectedValue(
      new DOMException("Cannot read data SID=fixture-secret", "NotReadableError"),
    );
    const alert = vi.spyOn(globalThis, "alert").mockImplementation(() => undefined);
    try {
      await user.upload(input, broken);
      expect(alert).not.toHaveBeenCalled();
      expect(renderedToasts(app.toasts).map(({ title }) => title)).toEqual([
        "Не удалось прочитать файл broken.c. NotReadableError: Cannot read data SID=[скрыто]",
      ]);
      expect(renderedToasts(app.toasts)[0]?.action).toBeUndefined();
      expect(renderedToasts(app.toasts)[0]?.durationMs).toBe(0);
      expect(screen.getByText(/Не удалось прочитать файл/u)).not.toHaveClass("bj-fading-text");
      const privateFile = new File([], 'source SID="secret value" test.c');
      vi.spyOn(privateFile, "text").mockRejectedValue(new Error("Cannot read at offset 128"));
      await user.upload(input, privateFile);
      expect(renderedToasts(app.toasts).at(-1)?.title).toBe(
        "Не удалось прочитать файл source SID=[скрыто] test.c. Error: Cannot read at offset 128",
      );
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByRole("button", { name: "Скопировать ошибку" })).toBeNull();
      expect(editor).toHaveValue("new\n");
    } finally {
      alert.mockRestore();
      app.dispose();
    }
  });
});
