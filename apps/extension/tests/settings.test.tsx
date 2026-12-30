// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { SettingsView } from "../src/settings/settings-view.tsx";

const { get, contains, getAll, getManifest, remove, request, sendMessage, addListener } =
  vi.hoisted(() => ({
    get: vi.fn(),
    contains: vi.fn(),
    getAll: vi.fn(),
    getManifest: vi.fn(),
    remove: vi.fn(),
    request: vi.fn(),
    sendMessage: vi.fn(),
    addListener: vi.fn<(handler: (changes: object) => void) => void>(),
  }));
vi.mock("@wxt-dev/browser", () => {
  const change = { addListener: vi.fn(), removeListener: vi.fn() };
  return {
    browser: {
      runtime: {
        sendMessage,
        getManifest,
        getURL: (path: string) => `chrome-extension://test${path}`,
      },
      permissions: {
        remove,
        request,
        getAll,
        contains,
        onAdded: change,
        onRemoved: change,
      },
      storage: { local: { get, onChanged: { ...change, addListener } } },
    },
  };
});
beforeEach(() => {
  contains.mockImplementation(({ origins }: { origins: string[] }) =>
    Promise.resolve(!origins.includes("https://*/*")),
  );
  get.mockResolvedValue({});
  getAll.mockResolvedValue({ origins: ["https://judge.example/*"] });
  getManifest.mockReturnValue({});
  request.mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

test.each(["read", "write", "remove"])("shows and copies a %s failure", async (stage) => {
  const user = userEvent.setup();
  const message = `${stage} failed SID=private`;
  if (stage === "read") {
    get.mockRejectedValue(new Error(message));
  }
  remove.mockRejectedValue(new Error(message));
  sendMessage.mockResolvedValue({ error: message });
  render(<SettingsView />);
  if (stage === "write") {
    await user.click(
      await screen.findByRole("checkbox", { name: /Показывать кнопку открытия на сайте/u }),
    );
  } else if (stage === "remove") {
    await user.click(await screen.findByRole("button", { name: /Отозвать/u }));
  }
  const text = (await screen.findByRole("alert")).querySelector("code")?.textContent;
  expect(text).toContain(`${stage} failed`);
  expect(text).not.toContain("private");
  await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
  expect(await navigator.clipboard.readText()).toBe(text);
});

test("an older read cannot overwrite the confirmed checkbox", async () => {
  const slow = Promise.withResolvers<object>();
  get
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValue({ "hidden-banners": ["https://judge.example/*"] });
  render(<SettingsView />);
  await act(async () => {
    addListener.mock.calls[0]?.[0]?.({ "hidden-banners": {} });
    await Promise.resolve();
  });
  const toggle = await screen.findByRole("checkbox", {
    name: /Показывать кнопку открытия на сайте/u,
  });
  expect(toggle).toHaveProperty("checked", false);
  await act(async () => {
    slow.resolve({});
    await slow.promise;
  });
  expect(toggle).toHaveProperty("checked", false);
});

test("revocation never waits for tabs and locks the button until confirmed", async () => {
  const user = userEvent.setup();
  const decision = Promise.withResolvers<boolean>();
  remove.mockReturnValue(decision.promise);
  render(<SettingsView />);
  const button = await screen.findByRole("button", { name: /Отозвать/u });
  await user.click(button);
  expect(button).toHaveProperty("disabled", true);
  expect(remove).toHaveBeenCalledExactlyOnceWith({ origins: ["https://judge.example/*"] });
  await act(async () => {
    contains.mockResolvedValue(false);
    decision.resolve(true);
    await decision.promise;
  });
  await screen.findByText("Доступ к judge.example отозван");
});

test("a stale read failure cannot replace a newer successful read", async () => {
  const slow = Promise.withResolvers<object>();
  get.mockReturnValueOnce(slow.promise);
  render(<SettingsView />);
  await act(async () => {
    addListener.mock.calls[0]?.[0]?.({ "hidden-banners": {} });
    await Promise.resolve();
  });
  await screen.findByRole("checkbox", { name: /Показывать кнопку открытия на сайте/u });
  await act(async () => {
    slow.reject(new Error("Old failure"));
    await Promise.resolve();
  });
  expect(screen.queryByRole("alert")).toBeNull();
});

const removeRefused = async (isGranted: boolean) => {
  const user = userEvent.setup();
  remove.mockResolvedValue(false);

  render(<SettingsView />);
  const button = await screen.findByRole("button", { name: /Отозвать/u });
  contains.mockResolvedValue(isGranted);
  if (!isGranted) {
    getAll.mockResolvedValue({ origins: [] });
  }
  await user.click(button);
  return { button, user };
};

test("reports a refused removal when the permission remains", async () => {
  const { button, user } = await removeRefused(true);
  await user.click(await screen.findByRole("button", { name: "Скопировать ошибку" }));
  expect(await navigator.clipboard.readText()).toMatch(
    /permissions\.remove\(judge\.example\).*false/u,
  );
  expect(button.isConnected).toBe(true);
});

test("refreshes the list when another tab already removed access", async () => {
  await removeRefused(false);
  await screen.findByText("Пока ни одного сайта");
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a successful write to another setting or site cannot clear a failed banner write", async () => {
  const user = userEvent.setup();
  getAll.mockResolvedValue({ origins: ["https://judge.example/*", "https://other.example/*"] });
  sendMessage.mockResolvedValueOnce({ error: "quota" }).mockResolvedValue(true);
  render(<SettingsView />);
  const first = await screen.findByRole("checkbox", { name: /Показывать.*judge/u });
  await user.click(first);
  await user.click(screen.getByRole("checkbox", { name: /Открывать.*judge/u }));
  await user.click(screen.getByRole("checkbox", { name: /Показывать.*other/u }));
  await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
  expect(await navigator.clipboard.readText()).toContain(
    "storage.local.set banner (https://judge.example/*)",
  );
  await user.click(first);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a wildcard lists only known concrete sites including explicit switch-offs", async () => {
  getAll.mockResolvedValueOnce({ origins: ["https://*/*", "*://*.judge.test/*"] });
  get.mockResolvedValue({ "auto-open": { "https://course.example/*": false } });
  render(<SettingsView />);
  await screen.findByText("course.example");
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(screen.getByRole("checkbox", { name: /автоматически/u })).toHaveProperty("checked", false);
});

test("global auto applies to individual and banner-only hosts and explains covering permissions", async () => {
  contains.mockResolvedValue(true);
  getAll.mockResolvedValue({
    origins: ["https://*/*", "https://judge.example/*", "https://contest.solutions/*"],
  });
  get.mockResolvedValue({
    "access-mode": "auto",
    "hidden-banners": ["https://other.example/*"],
    "auto-open": { "https://off.example/*": false },
  });
  render(<SettingsView />);
  for (const host of ["judge.example", "other.example", "off.example", "contest.solutions"]) {
    expect(
      await screen.findByRole("checkbox", { name: `Открывать автоматически контесты на ${host}` }),
    ).toHaveProperty("checked", host !== "off.example");
  }
  expect(screen.queryByRole("button", { name: /Отозвать/u })).toBeNull();
  expect(screen.getAllByText(/Действует общий доступ/u)).toHaveLength(4);
});

test("selecting a mode requests access and saves it without a second click or success notice", async () => {
  const user = userEvent.setup();
  sendMessage.mockResolvedValue(true);
  render(<SettingsView />);
  await user.click(await screen.findByRole("radio", { name: /Открывать на любом eJudge/u }));
  expect(request).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "Применить" })).toBeNull();
  expect(sendMessage).toHaveBeenCalledWith(
    expect.objectContaining({ type: "access-mode", mode: "auto" }),
  );
  expect(document.body.textContent).not.toContain("включён");
});

test("keyboard selection of a mode requests access and saves it", async () => {
  const user = userEvent.setup();
  sendMessage.mockResolvedValue(true);
  render(<SettingsView />);
  const offer = await screen.findByRole("radio", { name: /Предлагать на любом eJudge/u });
  offer.focus();
  await user.keyboard(" ");
  expect(request).toHaveBeenCalledTimes(1);
  expect(sendMessage).toHaveBeenCalledWith(
    expect.objectContaining({ type: "access-mode", mode: "offer" }),
  );
});

test("declining access keeps the current mode selected and shows a refusal notice", async () => {
  const user = userEvent.setup();
  request.mockResolvedValue(false);
  render(<SettingsView />);
  await user.click(await screen.findByRole("radio", { name: /Открывать на любом eJudge/u }));
  expect(request).toHaveBeenCalledTimes(1);
  expect(sendMessage).not.toHaveBeenCalled();
  expect(screen.getByRole("radio", { name: /Вручную/u })).toHaveProperty("checked", true);
  expect(screen.getByText(/Доступ ко всем сайтам не выдан/u)).toBeTruthy();
});

test("built-in site uses concise label and settings omits the old autostart paragraph", async () => {
  getManifest.mockReturnValue({ host_permissions: ["https://contest.solutions/*"] });
  getAll.mockResolvedValue({ origins: ["https://contest.solutions/*"] });
  render(<SettingsView />);
  await screen.findByText("Встроено в расширение");
  expect(document.body.textContent).not.toContain("Доступ выдан при установке расширения");
  expect(document.body.textContent).not.toContain("автооткрытие включается после первого входа");
});

test("switching to manual revokes broad access without a success notice and reports refusal", async () => {
  const user = userEvent.setup();
  contains.mockResolvedValue(true);
  get.mockResolvedValue({ "access-mode": "auto" });
  remove.mockResolvedValue(false);
  render(<SettingsView />);
  const manual = await screen.findByRole("radio", { name: /Вручную/u });
  await user.click(manual);
  expect(screen.getByText("Браузер не дал отозвать доступ ко всем сайтам.")).toBeTruthy();

  contains.mockResolvedValue(false);
  remove.mockResolvedValue(true);
  sendMessage.mockResolvedValue(true);
  await user.click(manual);
  expect(sendMessage).toHaveBeenCalledWith({ type: "access-mode", mode: "manual" });
  expect(screen.queryByText(/отозван|сохранён/u)).toBeNull();
});

test("settings footer groups privacy and welcome links below the sites", () => {
  render(<SettingsView />);
  const footer = document.querySelector("footer");
  expect(screen.getByRole("link", { name: "Политика конфиденциальности" }).closest("footer")).toBe(
    footer,
  );
  expect(
    screen.getByRole("link", { name: "Открыть приветственную страницу" }).closest("footer"),
  ).toBe(footer);
  expect(footer).toBeTruthy();
});

test("temporary localhost grants never appear while a mode change is being saved", async () => {
  const user = userEvent.setup();
  const saved = Promise.withResolvers<boolean>();
  sendMessage.mockReturnValueOnce(saved.promise);
  render(<SettingsView />);
  await screen.findByText("judge.example");
  await user.click(screen.getByRole("radio", { name: /Открывать на любом eJudge/u }));
  contains.mockResolvedValue(true);
  getAll.mockResolvedValue({
    origins: ["https://judge.example/*", "http://localhost/*", "https://*/*"],
  });
  await act(async () => {
    addListener.mock.calls[0]?.[0]?.({ "access-mode": {} });
    await Promise.resolve();
  });
  expect(screen.queryByText("http://localhost")).toBeNull();
  get.mockResolvedValue({ "access-mode": "auto", "all-sites-origins": ["http://localhost/*"] });
  await act(async () => {
    saved.resolve(true);
    await saved.promise;
  });
  expect(screen.queryByText("http://localhost")).toBeNull();
  expect(screen.getByRole("checkbox", { name: /Открывать автоматически/u })).toHaveProperty(
    "checked",
    true,
  );
});

test("desynced broad permission in manual mode offers an actionable revoke button", async () => {
  const user = userEvent.setup();
  let isBroad = true;
  contains.mockImplementation(({ origins }: { origins: string[] }) =>
    Promise.resolve(origins.includes("https://*/*") ? isBroad : true),
  );
  getAll.mockResolvedValue({ origins: ["https://*/*", "https://judge.example/*"] });
  get.mockResolvedValue({ "access-mode": "manual" });
  remove.mockImplementation(() => {
    isBroad = false;
    return Promise.resolve(true);
  });
  sendMessage.mockResolvedValue(true);
  render(<SettingsView />);
  const revokeAll = await screen.findByRole("button", { name: "Отозвать общий доступ" });
  await user.click(revokeAll);
  expect(remove).toHaveBeenCalledWith({ origins: ["https://*/*"] });
  expect(sendMessage).toHaveBeenCalledWith({ type: "access-mode", mode: "manual" });
});
