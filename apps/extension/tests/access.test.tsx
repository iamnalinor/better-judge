// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { AppRoot } from "../src/app/app-root.tsx";
import { appSearch, parseAppAddress } from "../src/domain/app-address.ts";
import { PopupView } from "../src/popup/popup-view.tsx";

const api = vi.hoisted(() => ({
  get: vi.fn(),
  create: vi.fn(),
  openOptionsPage: vi.fn(),
  onChange: vi.fn<(handler: () => void) => void>(),
  sendMessage: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
  contains: vi.fn<() => Promise<boolean>>(),
  executeScript: vi.fn(),
  query: vi.fn(),
  request: vi.fn<() => Promise<boolean>>(),
}));

vi.mock("@wxt-dev/browser", () => {
  const change = { addListener: api.onChange, removeListener: vi.fn() };
  return {
    browser: {
      permissions: {
        getAll: vi.fn().mockResolvedValue({ origins: ["https://judge.example/*"] }),
        contains: api.contains,
        request: api.request,
        onAdded: change,
        onRemoved: change,
      },
      scripting: { executeScript: api.executeScript },
      tabs: { sendMessage: api.sendMessage, query: api.query, create: api.create },
      runtime: {
        getManifest: () => ({}),
        sendMessage: api.sendMessage,
        openOptionsPage: api.openOptionsPage,
      },
      storage: {
        local: { get: api.get, onChanged: change },
        session: { set: api.set, remove: api.remove, get: api.get },
      },
    },
  };
});
vi.mock("../src/app/judge-screens.tsx", () => ({ JudgeScreens: () => <form>Login</form> }));

beforeEach(() => {
  api.get.mockResolvedValue({});
  api.sendMessage.mockResolvedValue(true);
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
  api.contains.mockResolvedValue(true);
  if (view === "app") {
    render(<AppRoot parsed={parseAppAddress(`${search(origin)}&SID=secret`)} />);
  } else {
    api.query.mockResolvedValue([{ id: 4, url: `${origin}/cgi-bin/new-client?SID=secret` }]);
    api.executeScript.mockResolvedValue([
      { result: { kind: "contest", token: "doc", name: "", search: search(origin) } },
    ]);
    render(<PopupView />);
  }
  const link = await screen.findByRole("link", { name: "Вернуться обратно" });
  expect(link.getAttribute("href")).toBe(`${origin}/cgi-bin/new-client?contest_id=7`);
  expect(link.parentElement?.textContent).toBe("Не можем открыть этот сайт. Вернуться обратно");
  expect(screen.getByRole("heading").textContent).toBe("У judge.example:8080 нет HTTPS");
  expect(screen.queryByRole("button", { name: /Разрешить|Открыть/u })).toBeNull();
  expect(screen.queryByText("Login")).toBeNull();
  expect(api.contains).not.toHaveBeenCalled();
  expect(api.request).not.toHaveBeenCalled();
});

test("the return link retains the registration path but discards the original session", async () => {
  const origin = "http://judge.example";
  const registration = `${origin}/cgi-bin/new-register`;
  api.query.mockResolvedValue([
    { id: 4, url: `${registration}?SID=secret&contest_id=7#EJSID=secret` },
  ]);
  api.executeScript.mockResolvedValue([
    { result: { kind: "contest", token: "doc", name: "", search: search(origin) } },
  ]);
  render(<PopupView />);
  const link = await screen.findByRole("link", { name: "Вернуться обратно" });
  expect(link.getAttribute("href")).toBe(`${registration}?contest_id=7`);
  expect(api.contains).not.toHaveBeenCalled();
});

test.each(["http://localhost", "http://127.0.0.1", "http://[::1]", "https://judge.example"])(
  "the connected judge %s can show the login form",
  async (origin) => {
    api.contains.mockResolvedValue(true);
    render(<AppRoot parsed={parseAppAddress(search(origin))} />);
    expect(await screen.findByText("Login")).toBeDefined();
  },
);

test("an unverified deep link cannot offer a host permission", async () => {
  api.contains.mockResolvedValue(false);
  render(<AppRoot parsed={parseAppAddress(search("https://judge.example"))} />);
  await screen.findByText("Нет доступа к judge.example");
  expect(screen.queryByRole("button", { name: /Разрешить|Открыть/u })).toBeNull();
});

const failures: Record<string, (error: Error) => void> = {
  intent: (error) => {
    api.get.mockRejectedValue(error);
  },
  settings: (error) => {
    api.openOptionsPage.mockRejectedValue(error);
  },
  page: (error) => {
    api.query.mockResolvedValue([{ id: 1, url: "about:blank" }]);
    api.create.mockRejectedValue(error);
  },
  query: (error) => {
    api.query.mockRejectedValue(error);
  },
  inject: (error) => {
    api.executeScript.mockRejectedValue(error);
  },
  script: (error) => {
    api.executeScript.mockResolvedValue([{ error }]);
  },
  "plain script": ({ message }) => {
    api.executeScript.mockResolvedValue([{ error: { message } }]);
  },
  contains: (error) => {
    api.contains.mockRejectedValue(error);
  },
  request: (error) => {
    api.request.mockRejectedValue(error);
  },
  save: (error) => {
    api.set.mockRejectedValue(error);
    api.request.mockResolvedValue(true);
  },
  open: (error) => {
    api.sendMessage.mockResolvedValueOnce(true).mockRejectedValue(error);
  },
  "app.html": ({ message }) => {
    api.sendMessage.mockResolvedValue({ error: message });
  },
  "storage.local.get(hidden-banners)": ({ message }) => {
    api.sendMessage.mockResolvedValue({ error: message });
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
    api.query.mockResolvedValue([{ id: 1 }]);
    api.executeScript.mockResolvedValue([
      {
        result: {
          kind: "contest",
          token: "doc",
          name: "",
          search: search("https://judge.example"),
        },
      },
    ]);
    api.contains.mockResolvedValue(stage === "open");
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
    expect(api.remove).toHaveBeenCalledTimes(stage === "request" ? 1 : 0);
    const text = alert.querySelector("code")?.textContent;
    expect(text).toContain(reason);
    expect(text).not.toMatch(/secret|private/u);
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(text);
  },
);

test("a page of the browser itself is not a failure", async () => {
  api.query.mockResolvedValue([{ id: 1, url: "chrome://extensions/" }]);
  api.executeScript.mockRejectedValue(new Error("Cannot access a chrome:// URL"));
  render(<PopupView />);
  await screen.findByText("Здесь нет контеста");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(api.executeScript).not.toHaveBeenCalled();
});

test("a failed write stays visible after access was granted and the prompt unmounted", async () => {
  const user = userEvent.setup();
  const saved = Promise.withResolvers<undefined>();
  api.set.mockReturnValueOnce(saved.promise);
  api.request.mockResolvedValue(true);
  api.contains.mockResolvedValueOnce(false).mockResolvedValue(true);
  api.query.mockResolvedValue([{ id: 1 }]);
  api.executeScript.mockResolvedValue([
    {
      result: {
        kind: "contest",
        token: "doc",
        name: "",
        search: search("https://judge.example:8443"),
      },
    },
  ]);
  render(<PopupView />);
  const button = await screen.findByRole("button", { name: "Разрешить и открыть" });
  expect(screen.getByText(/Разреши доступ/u).textContent).toContain("https://judge.example");
  await user.click(button);
  await act(async () => {
    api.onChange.mock.calls[0]?.[0]?.();
    await Promise.resolve();
  });
  await screen.findByRole("button", { name: "Открыть в Better Judge" });
  saved.reject(new Error("Session write failed"));
  expect((await screen.findByRole("alert")).textContent).toContain("Session write failed");
});

test("a refusal is distinct from a request failure and clears its own intent", async () => {
  const user = userEvent.setup();
  api.query.mockResolvedValue([{ id: 1 }]);
  api.executeScript.mockResolvedValue([
    {
      result: { kind: "contest", token: "doc", name: "", search: search("https://judge.example") },
    },
  ]);
  api.contains.mockResolvedValue(false);
  api.request.mockResolvedValue(false);
  render(<PopupView />);
  await user.click(await screen.findByRole("button", { name: "Разрешить и открыть" }));
  await screen.findByText("Доступ не выдан");
  expect(api.remove).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^connection-intent:/u));
  expect(screen.queryByRole("alert")).toBeNull();
});

test("an older permission check cannot restore access after revocation", async () => {
  const previous = Promise.withResolvers<boolean>();
  api.contains.mockReturnValueOnce(previous.promise).mockResolvedValue(false);
  render(<AppRoot parsed={parseAppAddress(search("https://judge.example"))} />);
  const notify = api.onChange.mock.calls[0]?.[0];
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
  api.query.mockResolvedValue([{ id: 1 }]);
  api.executeScript.mockResolvedValue([
    { result: { kind: "contest", token: "doc", name: "", search: search(origin) } },
  ]);
  api.contains.mockResolvedValue(false);
  api.get.mockResolvedValue({
    "connection-intent:old": {
      tabId,
      token: "doc",
      search: search(origin),
      expiresAt: Date.now() + 10_000,
    },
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
    api.query.mockResolvedValue([{ id: 1 }]);
    api.executeScript.mockResolvedValue([{ result: kind === "jury" ? { kind, url } : null }]);
    render(<PopupView />);
    if (kind === "manual") {
      const input = await screen.findByRole("textbox");
      await user.type(input, url);
      await user.keyboard("{Enter}");
    }
    await screen.findByText("У judge.example нет HTTPS");
    expect(api.create).not.toHaveBeenCalled();
    expect(api.contains).not.toHaveBeenCalled();
    expect(api.request).not.toHaveBeenCalled();
    expect(screen.getByRole("link").getAttribute("href")).toBe(url.split("&", 1)[0]);
  },
);

test.each(["tabs.query", "scripting.executeScript"])(
  "copies %s and focuses retry on a failed check",
  async (operation) => {
    const user = userEvent.setup();
    api.query.mockResolvedValue([{ id: 1, url: "https://judge.example/new-client?SID=private" }]);
    api.executeScript.mockResolvedValue([{ result: null }]);
    const target = operation === "tabs.query" ? api.query : api.executeScript;
    target.mockRejectedValueOnce(new Error("503 busy"));
    render(<PopupView />);
    const retry = await screen.findByRole("button", { name: "Повторить" });
    expect(document.activeElement).toBe(retry);
    await user.keyboard("{Enter}");
    await screen.findByText("Страница не похожа на eJudge");
    expect(target).toHaveBeenCalledTimes(2);
    cleanup();
    target.mockRejectedValueOnce(new Error("503 busy"));
    render(<PopupView />);
    await user.click(await screen.findByRole("button", { name: "Скопировать ошибку" }));
    const text = await navigator.clipboard.readText();
    expect(text).toContain(operation);
    expect(text).not.toContain("private");
    expect(text.includes("judge.example")).toBe(operation === "scripting.executeScript");
  },
);

test("the popup shows a background failure without internal message names", async () => {
  api.query.mockResolvedValue([]);
  api.sendMessage.mockResolvedValue({ error: "theme storage.local.set: Error: quota" });
  render(<PopupView />);
  expect(await screen.findByText("theme storage.local.set: Error: quota")).toBeDefined();
});
