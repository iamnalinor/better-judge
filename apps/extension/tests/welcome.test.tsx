import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// @vitest-environment jsdom
import { LanguageProvider } from "@better-judge/app-shell";

import { PAGE_SCRIPT_ID, scriptMatchesFor } from "../src/background/page-scripts.ts";
import {
  ACCESS_MODE_KEY,
  ALL_SITES_ORIGINS_KEY,
  ALL_SITES_PATTERN,
} from "../src/domain/access-mode.ts";
import { setAutoOpen } from "../src/domain/auto-open.ts";
import { setBannerHidden } from "../src/domain/hidden-banners.ts";
import { WelcomeView } from "../src/welcome/welcome-view.tsx";
import { send, settle, start } from "./support/background.ts";
import { EXTENSION_URL } from "./support/fake-browser.ts";

const { contains, get, getAll, remove, request, sendMessage } = vi.hoisted(() => ({
  contains: vi.fn<({ origins }: { origins: string[] }) => Promise<boolean>>(),
  get: vi.fn<() => Promise<Record<string, unknown>>>(),
  getAll: vi.fn<() => Promise<{ origins: string[] }>>(),
  remove: vi.fn<({ origins }: { origins: string[] }) => Promise<boolean>>(),
  request: vi.fn<({ origins }: { origins: string[] }) => Promise<boolean>>(),
  sendMessage: vi.fn<(message: unknown) => Promise<unknown>>(),
}));

const OPTIONAL_ORIGINS = [
  "https://*/*",
  "http://localhost/*",
  "http://127.0.0.1/*",
  "http://[::1]/*",
];

vi.mock("@wxt-dev/browser", () => {
  const change = { addListener: vi.fn(), removeListener: vi.fn() };
  return {
    browser: {
      runtime: {
        getManifest: () => ({ optional_host_permissions: OPTIONAL_ORIGINS }),
        getURL: (path: string) => `${EXTENSION_URL}${path}`,
        sendMessage,
      },
      permissions: {
        contains,
        getAll,
        remove,
        request,
        onAdded: change,
        onRemoved: change,
      },
      storage: { local: { get, onChanged: change } },
    },
  };
});

beforeEach(() => {
  contains.mockResolvedValue(false);
  get.mockResolvedValue({});
  getAll.mockResolvedValue({ origins: ["https://contest.solutions/*"] });
  remove.mockResolvedValue(true);
  request.mockResolvedValue(true);
  sendMessage.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("welcome screen", () => {
  test("preselects offer mode, omits contest.solutions, and changes nothing before clicking Continue", () => {
    render(<WelcomeView />);
    expect(screen.getByRole("heading", { level: 1, name: "Better Judge установлен" })).toBeTruthy();
    expect(document.body.textContent).not.toContain("contest.solutions");
    const offer = screen.getByRole("radio", { name: /Предлагать на любом eJudge/u });
    expect(offer).toHaveProperty("checked", true);
    expect(request).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
  });

  test("explains automatic detection only for modes requiring site access", async () => {
    const user = userEvent.setup();
    render(<WelcomeView />);
    const hint =
      "Браузер запросит доступ ко всем сайтам, чтобы расширение могло определять страницы eJudge автоматически";
    const status = screen.getByRole("status");
    expect(status.textContent).toContain(hint);
    await user.click(screen.getByRole("radio", { name: /Вручную/u }));
    expect(status.textContent).not.toContain(hint);
    await user.click(screen.getByRole("radio", { name: /Открывать на любом eJudge/u }));
    expect(status.textContent).toContain(hint);
  });

  test("manual mode saves without requesting host permissions", async () => {
    const user = userEvent.setup();
    render(<WelcomeView />);
    await user.click(screen.getByRole("radio", { name: /Вручную/u }));
    await user.click(screen.getByRole("button", { name: "Продолжить" }));
    expect(request).not.toHaveBeenCalled();
    expect(sendMessage).toHaveBeenCalledWith({ type: "access-mode", mode: "manual" });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("значок расширения");
  });

  test("offer and auto modes request optional_host_permissions and announce completion", async () => {
    const user = userEvent.setup();
    render(<WelcomeView />);
    await user.click(screen.getByRole("button", { name: "Продолжить" }));
    expect(request).toHaveBeenCalledExactlyOnceWith({
      origins: expect.arrayContaining(OPTIONAL_ORIGINS) as unknown,
    });
    expect(sendMessage).toHaveBeenCalledWith({
      type: "access-mode",
      mode: "offer",
      addedOrigins: expect.arrayContaining(OPTIONAL_ORIGINS) as unknown,
    });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("будет эта кнопка");

    await user.click(screen.getByRole("button", { name: "Изменить режим" }));
    await user.click(screen.getByRole("radio", { name: /Открывать на любом eJudge/u }));
    await user.click(screen.getByRole("button", { name: "Продолжить" }));
    expect(sendMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "access-mode", mode: "auto" }),
    );
  });

  test("refusal falls back to manual mode, explains it, and allows retrying", async () => {
    const user = userEvent.setup();
    request.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<WelcomeView />);
    await user.click(screen.getByRole("button", { name: "Продолжить" }));
    expect(sendMessage).toHaveBeenCalledWith({ type: "access-mode", mode: "manual" });
    expect(screen.getByRole("status").textContent).toContain("Вручную");

    await user.click(screen.getByRole("button", { name: "Продолжить" }));
    expect(sendMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "access-mode", mode: "offer" }),
    );
  });

  test("offer demo opens Better Judge by the page button and can be replayed", async () => {
    const user = userEvent.setup();
    render(<WelcomeView />);
    await user.click(screen.getByRole("button", { name: "Продолжить" }));
    await user.click(screen.getByRole("button", { name: "Открыть в Better Judge" }));
    const replay = screen.getByRole("button", { name: "Показать ещё раз" });
    expect(document.activeElement).toBe(replay);
    await user.click(replay);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Открыть в Better Judge" }),
    );
  });

  test("manual demo goes through the icon and the popup, and Escape closes the popup", async () => {
    const user = userEvent.setup();
    render(<WelcomeView />);
    await user.click(screen.getByRole("radio", { name: /Вручную/u }));
    await user.click(screen.getByRole("button", { name: "Продолжить" }));
    await user.click(screen.getByRole("button", { name: "Значок Better Judge" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "Разрешить и открыть" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Значок Better Judge" }));
    await user.click(screen.getByRole("button", { name: "Разрешить и открыть" }));
    expect(screen.getByRole("button", { name: "Показать ещё раз" })).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
  });

  test("auto demo starts in Better Judge and can show the classic page", async () => {
    const user = userEvent.setup();
    render(<WelcomeView />);
    await user.click(screen.getByRole("radio", { name: /Открывать на любом eJudge/u }));
    await user.click(screen.getByRole("button", { name: "Продолжить" }));
    await user.click(screen.getByRole("button", { name: "Как было раньше" }));
    await user.click(screen.getByRole("button", { name: "Вернуться" }));
    expect(screen.getByRole("button", { name: "Как было раньше" })).toBeTruthy();
  });

  test("blocks Continue while permissions load and explains when revoking broad access fails", async () => {
    const user = userEvent.setup();
    const pending = Promise.withResolvers<{ origins: string[] }>();
    getAll.mockReturnValueOnce(pending.promise);
    render(<WelcomeView />);
    const button = screen.getByRole("button", { name: "Продолжить" });
    expect(button).toHaveProperty("disabled", true);
    pending.resolve({ origins: ["https://contest.solutions/*", "https://*/*"] });
    await vi.waitFor(() => {
      expect(button).toHaveProperty("disabled", false);
    });
    contains.mockResolvedValue(true);
    remove.mockResolvedValue(false);
    await user.click(screen.getByRole("radio", { name: /Вручную/u }));
    await user.click(button);
    expect(screen.getByRole("status").textContent).toContain(
      "Браузер не дал отозвать доступ ко всем сайтам.",
    );
  });

  test("switching back to manual revokes only all-sites origins and keeps individually granted sites", async () => {
    const user = userEvent.setup();
    contains.mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    get.mockResolvedValue({
      [ACCESS_MODE_KEY]: "auto",
      [ALL_SITES_ORIGINS_KEY]: [ALL_SITES_PATTERN, "http://localhost/*"],
    });
    getAll.mockResolvedValue({
      origins: [
        "https://contest.solutions/*",
        "https://judge.example/*",
        ALL_SITES_PATTERN,
        "http://localhost/*",
      ],
    });
    render(<WelcomeView />);
    await user.click(screen.getByRole("radio", { name: /Вручную/u }));
    await user.click(screen.getByRole("button", { name: "Продолжить" }));
    expect(remove).toHaveBeenCalledExactlyOnceWith({
      origins: ["http://localhost/*", ALL_SITES_PATTERN],
    });
    expect(remove.mock.calls[0]?.[0].origins).not.toContain("https://judge.example/*");
  });
});

describe("background install, script matching, and mode priority", () => {
  test("opens welcome.html only on first install, not on update", async () => {
    vi.useFakeTimers();
    const { api, createdTabs } = start();
    api.runtime.onInstalled.emit({ reason: "update" });
    await settle();
    expect(createdTabs).toEqual([]);
    api.runtime.onInstalled.emit({ reason: "install" });
    await settle();
    expect(createdTabs).toEqual([{ url: `${EXTENSION_URL}/welcome.html` }]);
  });

  test("registers broad access only on eJudge participant URLs, never ordinary pages", async () => {
    vi.useFakeTimers();
    const { api, origins, scripts } = start(["https://contest.solutions/*", ALL_SITES_PATTERN]);
    await send(
      api,
      { type: "access-mode", mode: "offer", addedOrigins: [ALL_SITES_PATTERN] },
      { url: `${EXTENSION_URL}/welcome.html` },
    );
    const matches = scripts.get(PAGE_SCRIPT_ID)?.matches ?? [];
    expect(matches).toHaveLength(17);
    expect(matches).toContain("https://contest.solutions/*");
    for (const path of ["new-client", "new-register", "*/new-client", "*/new-register"]) {
      for (const suffix of ["", "?*", ".cgi", ".cgi?*"]) {
        expect(matches).toContain(`https://*/${path}${suffix}`);
      }
    }
    expect(matches).not.toContain(ALL_SITES_PATTERN);
    expect(scriptMatchesFor([ALL_SITES_PATTERN])).not.toContain(ALL_SITES_PATTERN);

    origins.delete(ALL_SITES_PATTERN);
    api.permissions.onRemoved.emit({ origins: [ALL_SITES_PATTERN] });
    await settle();
    expect(scripts.get(PAGE_SCRIPT_ID)?.matches).toEqual(["https://contest.solutions/*"]);
  });

  test("global auto opens contest.solutions immediately unless explicitly disabled", async () => {
    vi.useFakeTimers();
    const { api, local, origins } = start(["https://contest.solutions/*", ALL_SITES_PATTERN]);
    await send(
      api,
      { type: "access-mode", mode: "auto", addedOrigins: [ALL_SITES_PATTERN] },
      { url: `${EXTENSION_URL}/welcome.html` },
    );
    const other = "https://other-judge.example/cgi-bin/new-client?contest_id=1";
    const builtIn = "https://contest.solutions/cgi-bin/new-client?contest_id=1";
    expect(await send(api, "page-settings", { url: other, frameId: 0 })).toEqual([
      [{ isAutoOpen: true, isBannerHidden: false, locale: "en" }],
    ]);
    expect(await send(api, "page-settings", { url: builtIn, frameId: 0 })).toEqual([
      [{ isAutoOpen: true, isBannerHidden: false, locale: "en" }],
    ]);
    await setAutoOpen(api, "https://contest.solutions/*", false);
    expect(await send(api, "page-settings", { url: builtIn, frameId: 0 })).toEqual([
      [{ isAutoOpen: false, isBannerHidden: false, locale: "en" }],
    ]);

    await setAutoOpen(api, "https://other-judge.example/*", false);
    await setBannerHidden(api, "https://other-judge.example/*", true);
    expect(await send(api, "page-settings", { url: other, frameId: 0 })).toEqual([
      [{ isAutoOpen: false, isBannerHidden: true, locale: "en" }],
    ]);

    origins.delete(ALL_SITES_PATTERN);
    api.permissions.onRemoved.emit({ origins: [ALL_SITES_PATTERN] });
    await settle();
    expect(local.get(ACCESS_MODE_KEY)).toBe("manual");
  });
});

const LocalizedWelcome = () => {
  const [locale, setLocale] = useState<"en" | "ru">("en");
  return (
    <LanguageProvider locale={locale} onChange={setLocale}>
      <WelcomeView />
    </LanguageProvider>
  );
};
test("changing language keeps the selected mode and the open demo step", async () => {
  const user = userEvent.setup();
  render(<LocalizedWelcome />);
  await user.click(screen.getByRole("radio", { name: /Open automatically on any eJudge site/u }));
  await user.click(screen.getByRole("button", { name: "Interface language: English" }));
  await user.click(screen.getByRole("menuitemradio", { name: "Русский Russian" }));
  expect(screen.getByRole("radio", { name: /Открывать на любом eJudge/u })).toHaveProperty(
    "checked",
    true,
  );
  await user.click(screen.getByRole("button", { name: "Продолжить" }));
  await user.click(screen.getByRole("button", { name: "Как было раньше" }));
  await user.click(screen.getByRole("button", { name: "Язык интерфейса: Русский" }));
  await user.click(screen.getByRole("menuitemradio", { name: "English Английский" }));
  expect(screen.getByRole("button", { name: "Change mode" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
  expect(screen.queryByRole("radio")).toBeNull();
  expect(sendMessage).toHaveBeenCalledOnce();
});
