// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";

import { BrowserOperations } from "../src/permissions/browser-operations.tsx";
import { LoadingPage, SystemPage, UnknownPage } from "../src/popup/no-contest.tsx";

const create = vi.hoisted(() => vi.fn());
vi.mock("@wxt-dev/browser", () => ({ browser: { tabs: { create } } }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

test.each([
  ["ftp://judge.example/new-client", "Укажи адрес страницы eJudge с https://"],
  ["judge.example/", "В адресе должно быть new-client. Скопируй его со страницы входа в контест"],
  [
    "judge.example/new-client?contest_id=1e3",
    "Проверь номер контеста в адресе. Нужен один целый номер от 1 до 999999999",
  ],
])("explains the specific error in %s", async (address, message) => {
  const user = userEvent.setup();
  render(
    <BrowserOperations>
      <UnknownPage />
    </BrowserOperations>,
  );
  const input = screen.getByRole("textbox");
  await user.type(input, address);
  await user.keyboard("{Enter}");
  const error = await screen.findByText(message);
  expect(input.getAttribute("aria-describedby")).toBe(error.id);
  expect(create).not.toHaveBeenCalled();
});

test("the system page opens the promised site and waits for its tab", async () => {
  const user = userEvent.setup();
  const close = vi.fn();
  vi.stubGlobal("close", close);
  const tab = Promise.withResolvers<object>();
  create.mockReturnValue(tab.promise);
  render(
    <BrowserOperations>
      <SystemPage />
    </BrowserOperations>,
  );
  await user.click(screen.getByRole("button", { name: "Открыть contest.solutions" }));
  expect(create).toHaveBeenCalledExactlyOnceWith({ url: "https://contest.solutions" });
  expect(close).not.toHaveBeenCalled();
  tab.resolve({});
  await vi.waitFor(() => {
    expect(close).toHaveBeenCalledOnce();
  });
});

test("the loading screen offers to close the popup", async () => {
  const user = userEvent.setup();
  const close = vi.fn();
  vi.stubGlobal("close", close);
  render(<LoadingPage />);
  await user.click(screen.getByRole("button", { name: "Понятно" }));
  expect(close).toHaveBeenCalledOnce();
});

test("opens only the contest number from a short route and rejects conflicting numbers", async () => {
  const user = userEvent.setup();
  vi.stubGlobal("close", vi.fn());
  render(
    <BrowserOperations>
      <UnknownPage />
    </BrowserOperations>,
  );
  const input = screen.getByRole("textbox");
  await user.type(input, "judge.example/new-client?contest_id=8#/contests/7/problem/2{Enter}");
  await screen.findByText(/Проверь номер/u);
  expect(create).not.toHaveBeenCalled();
  await user.clear(input);
  await user.type(input, "judge.example/new-client?SID=private#/contests/7/problem/2{Enter}");
  expect(create).toHaveBeenCalledExactlyOnceWith({
    url: "https://judge.example/new-client?contest_id=7",
  });
});
