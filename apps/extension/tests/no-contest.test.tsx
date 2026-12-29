// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";

import { BrowserOperations } from "../src/permissions/browser-operations.tsx";
import { LoadingPage, SystemPage, UnknownPage } from "../src/popup/no-contest.tsx";
import { PopupView } from "../src/popup/popup-view.tsx";

const { create, query } = vi.hoisted(() => ({ create: vi.fn(), query: vi.fn() }));
vi.mock("@wxt-dev/browser", () => ({
  browser: {
    tabs: { create, query },
    runtime: { sendMessage: () => Promise.resolve(true) },
    scripting: { executeScript: () => Promise.resolve([{ result: null }]) },
  },
}));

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

test.each([
  ["?SID=a&contest_id=7&%73Id=b&EJSID=c&action=4#part", "?contest_id=7&action=4#part"],
  ["?q=a%20b&x=1&x=2#EJSID=secret", "?q=a%20b&x=1&x=2"],
  ["?session_id=a&token=b&password=c#/contests/7?sid=x&tab=1", "#/contests/7?tab=1"],
  ["#/login?next=%2Ftasks%3FSID%3Dsecret&lang=ru", "#/login?lang=ru"],
  ["?contest_id=7#anchor", "?contest_id=7#anchor"],
  ["?session_token=secret&lang=ru#token", "?lang=ru#token"],
])("prefills an editable address without session data from %s", async (suffix, expected) => {
  const user = userEvent.setup();
  query.mockResolvedValue([{ id: 1, url: `https://user:pass@judge.example:8443/path${suffix}` }]);
  render(<PopupView />);
  const field = await screen.findByRole("textbox", { name: "Адрес страницы участника" });
  expect(field).toHaveProperty("value", `https://judge.example:8443/path${expected}`);
  await user.clear(field);
  expect(field).toHaveProperty("value", "");
  expect(create).not.toHaveBeenCalled();
});
