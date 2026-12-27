// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { AppRoot } from "../src/app/app-root.tsx";
import { appSearch, parseAppAddress } from "../src/domain/app-address.ts";
import { PopupView } from "../src/popup/popup-view.tsx";

const { contains, executeScript, query, request } = vi.hoisted(() => ({
  contains: vi.fn<() => Promise<boolean>>(),
  executeScript: vi.fn(),
  query: vi.fn(),
  request: vi.fn<() => Promise<boolean>>(),
}));

vi.mock("@wxt-dev/browser", () => {
  const change = { addListener: vi.fn(), removeListener: vi.fn() };
  return {
    browser: {
      permissions: { contains, request, onAdded: change, onRemoved: change },
      scripting: { executeScript },
      tabs: { query },
    },
  };
});
vi.mock("../src/app/judge-screens.tsx", () => ({ JudgeScreens: () => <form>Login</form> }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const search = (origin: string) =>
  appSearch({
    instance: { origin, entryPath: "/cgi-bin/new-client" },
    contestId: "7",
  });

test.each(["app", "popup"])("%s stops before permissions and login on plain HTTP", async (view) => {
  const origin = "http://judge.example:8080";
  contains.mockResolvedValue(true);
  if (view === "app") {
    render(<AppRoot parsed={parseAppAddress(`${search(origin)}&SID=secret`)} />);
  } else {
    query.mockResolvedValue([{ id: 4, url: `${origin}/cgi-bin/new-client?SID=secret` }]);
    executeScript.mockResolvedValue([{ result: search(origin) }]);
    render(<PopupView />);
  }
  const link = await screen.findByRole("link", { name: "Вернуться обратно" });
  expect(link.getAttribute("href")).toBe(`${origin}/cgi-bin/new-client?contest_id=7`);
  expect(link.parentElement?.textContent).toBe("Не можем открыть этот сайт. Вернуться обратно");
  expect(screen.getByRole("heading").textContent).toBe("У judge.example:8080 нет HTTPS");
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByText("Login")).toBeNull();
  expect(contains).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

test.each(["http://localhost", "http://127.0.0.1", "http://[::1]", "https://judge.example"])(
  "the connected judge %s can show the login form",
  async (origin) => {
    contains.mockResolvedValue(true);
    render(<AppRoot parsed={parseAppAddress(search(origin))} />);
    expect(await screen.findByText("Login")).toBeDefined();
  },
);

test("an unverified deep link cannot offer a host permission", async () => {
  contains.mockResolvedValue(false);
  render(<AppRoot parsed={parseAppAddress(search("https://judge.example"))} />);
  await screen.findByText("Нет доступа к judge.example");
  expect(screen.queryByRole("button")).toBeNull();
});
