// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { AppRoot } from "../src/app/app-root.tsx";
import { appSearch, parseAppAddress } from "../src/domain/app-address.ts";
import { PopupView } from "../src/popup/popup-view.tsx";

const {
  get,
  create,
  openOptionsPage,
  contains,
  executeScript,
  query,
  request,
  sendMessage,
  set,
  remove,
  onRemoved,
} = vi.hoisted(() => ({
  get: vi.fn(),
  create: vi.fn(),
  openOptionsPage: vi.fn(),
  onRemoved: vi.fn<(handler: () => void) => void>(),
  sendMessage: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
  contains: vi.fn<() => Promise<boolean>>(),
  executeScript: vi.fn(),
  query: vi.fn(),
  request: vi.fn<() => Promise<boolean>>(),
}));

vi.mock("@wxt-dev/browser", () => {
  const change = { addListener: vi.fn(), removeListener: vi.fn() };
  return {
    browser: {
      permissions: {
        contains,
        request,
        onAdded: change,
        onRemoved: { ...change, addListener: onRemoved },
      },
      scripting: { executeScript },
      tabs: { query, create },
      runtime: { sendMessage, openOptionsPage },
      storage: { session: { set, remove, get } },
    },
  };
});
vi.mock("../src/app/judge-screens.tsx", () => ({ JudgeScreens: () => <form>Login</form> }));

beforeEach(() => {
  get.mockResolvedValue({});
  sendMessage.mockResolvedValue(true);
});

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
    executeScript.mockResolvedValue([
      { result: { kind: "contest", name: "", search: search(origin) } },
    ]);
    render(<PopupView />);
  }
  const link = await screen.findByRole("link", { name: "Вернуться обратно" });
  expect(link.getAttribute("href")).toBe(`${origin}/cgi-bin/new-client?contest_id=7`);
  expect(link.parentElement?.textContent).toBe("Не можем открыть этот сайт. Вернуться обратно");
  expect(screen.getByRole("heading").textContent).toBe("У judge.example:8080 нет HTTPS");
  expect(screen.queryByRole("button", { name: /Разрешить|Открыть/u })).toBeNull();
  expect(screen.queryByText("Login")).toBeNull();
  expect(contains).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

test("the return link retains the registration path but discards the original session", async () => {
  const origin = "http://judge.example";
  const registration = `${origin}/cgi-bin/new-register`;
  query.mockResolvedValue([{ id: 4, url: `${registration}?SID=secret&contest_id=7#EJSID=secret` }]);
  executeScript.mockResolvedValue([
    { result: { kind: "contest", name: "", search: search(origin) } },
  ]);
  render(<PopupView />);
  const link = await screen.findByRole("link", { name: "Вернуться обратно" });
  expect(link.getAttribute("href")).toBe(`${registration}?contest_id=7`);
  expect(contains).not.toHaveBeenCalled();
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
  expect(screen.queryByRole("button", { name: /Разрешить|Открыть/u })).toBeNull();
});

const failures: Record<string, (error: Error) => void> = {
  intent: (error) => {
    get.mockRejectedValue(error);
  },
  settings: (error) => {
    openOptionsPage.mockRejectedValue(error);
  },
  page: (error) => {
    query.mockResolvedValue([{ id: 1, url: "about:blank" }]);
    create.mockRejectedValue(error);
  },
  query: (error) => {
    query.mockRejectedValue(error);
  },
  inject: (error) => {
    executeScript.mockRejectedValue(error);
  },
  script: (error) => {
    executeScript.mockResolvedValue([{ error }]);
  },
  "plain script": ({ message }) => {
    executeScript.mockResolvedValue([{ error: { message } }]);
  },
  contains: (error) => {
    contains.mockRejectedValue(error);
  },
  request: (error) => {
    request.mockRejectedValue(error);
  },
  save: (error) => {
    set.mockRejectedValue(error);
    request.mockResolvedValue(true);
  },
  open: ({ message }) => {
    sendMessage.mockResolvedValueOnce(true).mockResolvedValue({ error: message });
  },
  background: ({ message }) => {
    sendMessage.mockResolvedValue({ error: message });
  },
};

test.each(Object.entries(failures))(
  "shows and copies the concrete %s failure",
  async (stage, fail) => {
    const user = userEvent.setup();
    const reason = `${stage} failed`;
    const error = new Error(
      `${reason} https://judge.example/client?SID=private password=secret token=private EJSID=secret\nCookie: abc=private\nAuthorization: Bearer private`,
    );
    query.mockResolvedValue([{ id: 1 }]);
    executeScript.mockResolvedValue([
      { result: { kind: "contest", name: "", search: search("https://judge.example") } },
    ]);
    contains.mockResolvedValue(stage === "open");
    fail(error);
    render(
      stage === "contains" ? (
        <AppRoot parsed={parseAppAddress(search("https://judge.example"))} />
      ) : (
        <PopupView />
      ),
    );
    if (stage === "page" || stage === "settings") {
      await user.click(
        await screen.findByRole("button", {
          name: stage === "page" ? "Открыть contest.solutions" : "Настройки",
        }),
      );
    }
    if (["open", "request", "save"].includes(stage)) {
      await user.click(
        await screen.findByRole("button", {
          name: stage === "open" ? "Открыть в Better Judge" : "Разрешить и открыть",
        }),
      );
    }
    const alert = await screen.findByRole("alert");
    if (stage === "request") expect(remove).toHaveBeenCalledOnce();
    const text = alert.querySelector("code")?.textContent;
    expect(text).toContain(reason);
    expect(text).not.toMatch(/secret|private/u);
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(text);
  },
);

test("a page of the browser itself is not a failure", async () => {
  query.mockResolvedValue([{ id: 1, url: "chrome://extensions/" }]);
  executeScript.mockRejectedValue(new Error("Cannot access a chrome:// URL"));
  render(<PopupView />);
  await screen.findByText("Здесь нет контеста");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(executeScript).not.toHaveBeenCalled();
});

test("a refusal is distinct from a request failure and clears its own intent", async () => {
  const user = userEvent.setup();
  query.mockResolvedValue([{ id: 1 }]);
  executeScript.mockResolvedValue([
    { result: { kind: "contest", name: "", search: search("https://judge.example") } },
  ]);
  contains.mockResolvedValue(false);
  request.mockResolvedValue(false);
  render(<PopupView />);
  await user.click(await screen.findByRole("button", { name: "Разрешить и открыть" }));
  await screen.findByText("Доступ не выдан");
  expect(remove).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^connection-intent:/u));
  expect(screen.queryByRole("alert")).toBeNull();
});

test("an older permission check cannot restore access after revocation", async () => {
  const previous = Promise.withResolvers<boolean>();
  contains.mockReturnValueOnce(previous.promise).mockResolvedValue(false);
  render(<AppRoot parsed={parseAppAddress(search("https://judge.example"))} />);
  const notify = onRemoved.mock.calls[0]?.[0];
  await act(async () => {
    notify?.();
    await Promise.resolve();
  });
  await screen.findByText("Нет доступа к judge.example");
  await act(async () => {
    previous.resolve(true);
    await previous.promise;
  });
  expect(screen.queryByText("Login")).toBeNull();
});

test.each([1, 2])("a closed prompt belongs to tab %i only", async (tabId) => {
  const origin = "https://judge.example";
  query.mockResolvedValue([{ id: 1 }]);
  executeScript.mockResolvedValue([
    { result: { kind: "contest", name: "", search: search(origin) } },
  ]);
  contains.mockResolvedValue(false);
  get.mockResolvedValue({
    "connection-intent:old": { tabId, search: search(origin), expiresAt: Date.now() + 10000 },
  });
  render(<PopupView />);
  const button = await screen.findByRole("button", {
    name: tabId === 1 ? "Попробовать снова" : "Разрешить и открыть",
  });
  expect(document.activeElement).toBe(button);
  expect(Boolean(screen.queryByText("Доступ не выдан"))).toBe(tabId === 1);
});

test.each(["jury", "manual"])(
  "blocks insecure %s navigation before opening a tab",
  async (kind) => {
    const user = userEvent.setup();
    const url = "http://judge.example/new-client?contest_id=7&SID=secret";
    query.mockResolvedValue([{ id: 1 }]);
    executeScript.mockResolvedValue([{ result: kind === "jury" ? { kind, url } : null }]);
    render(<PopupView />);
    if (kind === "manual") {
      const input = await screen.findByRole("textbox");
      expect(document.activeElement).toBe(input);
      await user.type(input, url);
      await user.keyboard("{Enter}");
    }
    await screen.findByText("У judge.example нет HTTPS");
    expect(create).not.toHaveBeenCalled();
    expect(contains).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(screen.getByRole("link").getAttribute("href")).toBe(url.split("&")[0]);
  },
);
